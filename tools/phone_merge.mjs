// 把手机上答的题并回电脑的作答记录。只追加，不改写、不删、不重排。
//
// 用法：
//   1. 主导会话先用 ArtifactData 把网页数据库的 log 存成文件夹（list，collection 是 log，带 out_dir）。
//   2. 先只看：node tools/phone_merge.mjs --dump <存下来的 log 文件夹> --log <reviews.jsonl>
//      打印要追加哪几条，什么都不写，也不去问服务。
//   3. 真的追加：再加 --write --backup <放备份的文件夹> [--via <服务地址>]
//      先把整份记录复制一份到备份文件夹并逐字节核对，再追加，追加完重读一遍核对：原来的内容一个字节没变、多出来的正是这几条。
//
// 谁来写（只有一个写入口，2026-11-14 起）：
//   - 带 --write 时先看服务在不在听（默认 http://127.0.0.1:8765，--via 可以换）。在听，就必须经过它的 POST /api/merge 写，
//     由服务在它自己的锁里追加；不许绕过它直接写文件（服务开着时别的进程往同一个文件追加，整行会被盖掉且不留痕迹）。
//     服务的进度文件夹和 --log 不是同一个文件，就停下不写。服务是旧的（没有 /api/merge），也停下，等重启。
//     按大小分批送（每批不超过 1MB），--batch <条数> 可以让每批更小。服务开着时页面可能正在存题，核对时这些行照实报出来、原样留着。
//   - 没有服务在听（连接被拒），才直接追加到文件（原来的做法）。
//
// 规矩：
//   - 和电脑上已有的按「时间|题目」去重，所以同一份数据并两次不会重复。
//   - 字段只收服务认得的那些（和 server.py 的 clean_review 一样），一行的写法也和服务写的一样。
//   - 手机上的记录比电脑上最后一条还早时：
//     经过服务写照样写（页面会按时间重排），照实打印有几条比最后一条早；直接写文件时不写，照实报出来。
//   - 测试和试跑用记录的副本，并且一定带 --via 指到测试服务或没人用的端口，不要去碰 8765 上他正在用的服务。
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

// 停下时不直接 process.exit：fetch 用过以后在 Windows 上立刻退出会让 Node 崩掉（libuv 的断言），改成抛出、在最外面设退出码
class Stop extends Error { constructor(m, code) { super(m); this.code = code; } }
const stop = (m, code = 2) => { throw new Stop(m, code); };
const done = m => { throw new Stop(m, 0); };
main().catch(e => { if (!(e instanceof Stop)) throw e; (e.code ? console.error : console.log)(e.message); process.exitCode = e.code; });

async function main() {
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); if (k === 'write') opt.write = true; else opt[k] = args[++i]; }
if (!opt.dump || !opt.log) stop('用法：node tools/phone_merge.mjs --dump <网页数据库存下来的 log 文件夹> --log <reviews.jsonl> [--write --backup <放备份的文件夹> [--via <服务地址>]]');
if (!existsSync(opt.dump)) stop('找不到存下来的文件夹：' + opt.dump);
if (!existsSync(opt.log)) stop('找不到作答记录：' + opt.log);
if (opt.write && !opt.backup) stop('要写入就得给 --backup <放备份的文件夹>');
const VIA = String(opt.via || 'http://127.0.0.1:8765').replace(/\/+$/, '');
const BATCH_BYTES = 1 << 20;   // 每次送给服务的正文不超过 1MB（服务的上限是 2MB）

const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, COUNTS = ['plays', 'slow', 'drill', 'place'];
const DAY_MS = 86400000, T_MIN = Date.UTC(2020, 0, 1);
const keyOf = r => `${Math.trunc(r.t)}|${r.item}`;
const realDay = s => { if (typeof s !== 'string' || s.length !== 10 || !DAY.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };
const wellFormed = s => typeof s.isWellFormed === 'function' ? s.isWellFormed() : !/\p{Surrogate}/u.test(s);
// 和 server.py 的 clean_review 一样：不合格的整条不要，认识的字段才留
function clean(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  if (typeof b.item !== 'string' || !b.item.length || b.item.length > 100) return null;   // 长度按 UTF-16 算，和 Python 差在四字节的字上，题目 id 里没有这种字
  if (!realDay(b.d) || typeof b.ok !== 'boolean') return null;
  if (typeof b.t !== 'number' || !Number.isFinite(b.t) || b.t < T_MIN || b.t > Date.now() + DAY_MS) return null;
  const r = { t: Math.trunc(b.t), d: b.d, item: b.item, ok: b.ok };
  // 和服务一样：按字（码点）截到 200 个字，不会截出半个字；原来就有的半个字换成 U+FFFD，整条照收
  if (typeof b.ans === 'string') r.ans = Array.from(b.ans).slice(0, 200).join('').replace(/\p{Surrogate}/gu, '�');
  if (typeof b.ms === 'number' && Number.isFinite(b.ms) && b.ms >= 0 && b.ms <= DAY_MS) r.ms = Math.trunc(b.ms);
  for (const k of COUNTS) if (Number.isInteger(b[k]) && b[k] >= 0 && b[k] <= 999) r[k] = b[k];
  if (!wellFormed(r.item) || (r.ans !== undefined && !wellFormed(r.ans))) return null;   // 存不成 UTF-8 的字
  return r;
}
// 和 Python 的 json.dumps(rec, ensure_ascii=False) 同一个写法：键之间是「, 」，键和值之间是「: 」
const line = r => '{' + Object.keys(r).map(k => `${JSON.stringify(k)}: ${JSON.stringify(r[k])}`).join(', ') + '}';

/* ---------- 读 ---------- */
const before = readFileSync(opt.log);
const have = new Set();
let lastT = -Infinity, kept = 0, badLines = 0;
for (const l of before.toString('utf8').split(/\r?\n/)) {
  if (!l.trim()) continue;
  try { const r = JSON.parse(l); have.add(keyOf(r)); if (typeof r.t === 'number' && r.t > lastT) lastT = r.t; kept++; } catch (e) { badLines++; }
}
let docs = 0, cloud = 0, bad = 0;
const fresh = new Map();
for (const f of readdirSync(opt.dump).filter(f => f.endsWith('.json')).sort()) {
  let body; try { body = JSON.parse(readFileSync(path.join(opt.dump, f), 'utf8')); } catch (e) { stop(`${f} 读不了，先查清再并`, 1); }
  docs++;
  for (const raw of Array.isArray(body.recs) ? body.recs : []) {
    cloud++;
    const r = clean(raw);
    if (!r) { bad++; continue; }
    if (!have.has(keyOf(r)) && !fresh.has(keyOf(r))) fresh.set(keyOf(r), r);
  }
}
const add = [...fresh.values()].map((r, i) => [r, i]).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(x => x[0]);
const early = add.filter(r => r.t <= lastT);

/* ---------- 报 ---------- */
const hm = t => new Date(t).toTimeString().slice(0, 8);
console.log(`网上 ${docs} 份文档、${cloud} 条记录${bad ? `（${bad} 条格式不对，不要）` : ''}。电脑上现有 ${kept} 条${badLines ? `（另有 ${badLines} 行读不了，原样留着）` : ''}。`);
console.log(`电脑上已经有的 ${cloud - bad - add.length} 条，要追加 ${add.length} 条${add.length ? `，${add[0].d} ${hm(add[0].t)} 到 ${add[add.length - 1].d} ${hm(add[add.length - 1].t)}，对 ${add.filter(r => r.ok).length} 错 ${add.filter(r => !r.ok).length}` : ''}。`);
if (add.length <= 200) for (const r of add) console.log(`  ${r.d} ${hm(r.t)}  ${r.item}  ${r.ok ? '对' : '错'}  ${JSON.stringify(r.ans ?? '')}${r.place ? '  摸底' : ''}${r.drill ? '  加练' : ''}`);
else console.log(`  （超过 200 条，不逐条列出）`);
if (early.length) console.log(`\n其中 ${early.length} 条比电脑上最后一条（${hm(lastT)}）还早：电脑上后来又做过题。`);
if (!opt.write) done('\n只是看，什么都没写。');
if (!add.length) done('\n没有要追加的，什么都没写。');

/* ---------- 谁来写：服务在不在听 ---------- */
async function probe() {
  try {
    const r = await fetch(VIA + '/api/state', { signal: AbortSignal.timeout(20000) });
    let body = null; try { body = await r.json(); } catch (e) {}
    return { up: true, status: r.status, body };
  } catch (e) {
    const code = e?.cause?.code;
    if (code === 'ECONNREFUSED') return { up: false };
    stop(`问不到 ${VIA} 上有没有服务（${code || e.name}），不知道该不该直接写文件，没有写入。`, 5);
  }
}
const sameFile = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const svc = await probe();
if (svc.up) {
  if (svc.status !== 200 || !svc.body || typeof svc.body.progressDir !== 'string')
    stop(`${VIA} 上有服务在听，但读状态时回的是 ${svc.status}${svc.body?.error ? `：${svc.body.error}` : ''}。服务开着时不能直接写文件，没有写入。`, 5);
  const target = path.join(svc.body.progressDir, 'reviews.jsonl');
  if (!sameFile(target, opt.log))
    stop(`${VIA} 上的服务写的是 ${target}，和 --log 给的 ${opt.log} 不是同一个文件，没有写入。\n要并进那个服务的记录，--log 给它的那份；要并进一份副本，--via 指到一个没人用的端口。`, 5);
  if (early.length) console.log(`经过服务写：这 ${early.length} 条照样写进去，页面会按时间排。`);
} else if (early.length) {
  stop(`${VIA} 上没有服务在听，要直接写文件。往中间插要改写文件，直接写时不做：没有写入。开着服务再并，就会经过服务写进去。`, 3);
}

/* ---------- 备份 ---------- */
mkdirSync(opt.backup, { recursive: true });
const now = new Date(), p2 = n => String(n).padStart(2, '0');
const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}${p2(now.getSeconds())}`;
const bak = path.join(opt.backup, `reviews-并回之前-${stamp}.jsonl`);
copyFileSync(opt.log, bak);
const saved = readFileSync(bak);
// 服务开着时页面可能正在存题，备份可以比读进来时长，但必须以读进来的内容开头；直接写时要一模一样
const savedOk = svc.up ? saved.subarray(0, before.length).equals(before) : saved.equals(before);
if (!savedOk) stop('备份和原来的记录对不上，没有写入：' + bak, 1);

/* ---------- 写 ---------- */
let others = 0;   // 经过服务写时，这期间页面上另外存下的行
if (svc.up) {
  // 按大小分批送；服务在一把锁里逐批追加，并且再按文件里已有的去重
  const batches = []; let cur = [], size = 0;
  const perBatch = Number(opt.batch) > 0 ? Math.trunc(Number(opt.batch)) : Infinity;   // --batch <条数>：每批最多几条（测试用）
  for (const r of add) { const n = Buffer.byteLength(line(r)) + 2; if (cur.length && (size + n > BATCH_BYTES || cur.length >= perBatch)) { batches.push(cur); cur = []; size = 0; } cur.push(r); size += n; }
  if (cur.length) batches.push(cur);
  let added = 0, dup = 0, rej = 0;
  for (const [i, b] of batches.entries()) {
    let res;
    try {
      const r = await fetch(VIA + '/api/merge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recs: b }), signal: AbortSignal.timeout(30000) });
      if (r.status === 404) stop(`${VIA} 上的服务是旧的，没有 /api/merge，什么都没写。重启服务（关掉窗口、重新双击「启动.bat」）再并。`, 5);
      res = await r.json().catch(() => null);
      if (!r.ok || !res) throw new Error(`回的是 ${r.status}${res?.error ? `：${res.error}` : ''}`);
    } catch (e) {
      stop(`送第 ${i + 1} 批（共 ${batches.length} 批）时出错：${e.message}。前 ${i} 批已经写进去了（共 ${added} 条）；再跑一次会自动跳过写过的。原来的备份在 ${bak}。`, 1);
    }
    added += res.added; dup += res.dup; rej += res.bad;
  }
  if (added !== add.length || dup || rej) stop(`服务说写进 ${added} 条、重复 ${dup} 条、不合格 ${rej} 条，和要追加的 ${add.length} 条对不上（这期间记录可能变过）。原来的备份在 ${bak}，先别动，查清再说。`, 1);
} else {
  // 写之前再看一眼：读进来以后文件要是变了（他正在做题），就停
  if (!readFileSync(opt.log).equals(before)) stop('读进来以后记录又变了（可能正在做题），没有写入。过一会儿再跑。', 4);
  const tail = before.length && before[before.length - 1] !== 0x0a ? '\n' : '';
  appendFileSync(opt.log, tail + add.map(line).join('\n') + '\n', 'utf8');
}

/* ---------- 核对 ---------- */
const after = readFileSync(opt.log);
const headOk = after.subarray(0, saved.length).equals(saved);   // 备份下来的那一份，一个字节没变
const extra = after.subarray(before.length).toString('utf8').split('\n').filter(l => l.trim());
const want = new Map(add.map(r => [keyOf(r), JSON.stringify(r)]));
const ours = [];
for (const l of extra) {
  let r = null; try { r = JSON.parse(l); } catch (e) {}
  if (r && typeof r.t === 'number' && want.has(keyOf(r))) ours.push(JSON.stringify(r)); else others++;
}
const same = headOk && ours.length === add.length && ours.every((s, i) => s === JSON.stringify(add[i]))
  && (svc.up || others === 0);
if (!same) stop(`追加以后核对不上。原来的备份在 ${bak}，先别动，查清再说。`, 1);
console.log(`\n${svc.up ? `经过 ${VIA} 的服务` : '直接'}追加了 ${add.length} 条。原来的内容一个字节没变，` +
  (others ? `这次并的 ${add.length} 条一条不差都在；这期间页面上另外存下了 ${others} 条（不是这次并的），原样留着。` : `多出来的正是这 ${add.length} 条。`));
console.log(`并回之前的整份记录备份在：${bak}`);
console.log(`要撤回：把那份备份复制回来盖掉 ${opt.log}（先确认这期间电脑上没做过新题，或者把这期间新做的题另外留好）。`);
}
