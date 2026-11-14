// 把手机上答的题并回电脑的作答记录。只追加，不改写、不删、不重排。
//
// 用法：
//   1. 主导会话先用 ArtifactData 把网页数据库的 log 存成文件夹（list，collection 是 log，带 out_dir）。
//   2. 先只看：node tools/phone_merge.mjs --dump <存下来的 log 文件夹> --log <reviews.jsonl>
//      打印要追加哪几条，什么都不写。
//   3. 真的追加：再加 --write --backup <放备份的文件夹>
//      先把整份记录复制一份到备份文件夹并逐字节核对，再追加，追加完重读一遍核对：原来的内容一个字节没变、多出来的正是这几条。
//
// 规矩：
//   - 和电脑上已有的按「时间|题目」去重，所以同一份数据并两次不会重复。
//   - 字段只收服务认得的那些（和 server.py 的 clean_review 一样），一行的写法也和服务写的一样。
//   - 手机上的记录要是比电脑上最后一条还早（电脑上后来又做过题），就不写，照实报出来：往中间插要改写文件，这个脚本不做。
//   - 往真的进度里写之前要他点头（见 CLAUDE.md）。测试和试跑用记录的副本。
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); if (k === 'write') opt.write = true; else opt[k] = args[++i]; }
const stop = (m, code = 2) => { console.error(m); process.exit(code); };
if (!opt.dump || !opt.log) stop('用法：node tools/phone_merge.mjs --dump <网页数据库存下来的 log 文件夹> --log <reviews.jsonl> [--write --backup <放备份的文件夹>]');
if (!existsSync(opt.dump)) stop('找不到存下来的文件夹：' + opt.dump);
if (!existsSync(opt.log)) stop('找不到作答记录：' + opt.log);
if (opt.write && !opt.backup) stop('要写入就得给 --backup <放备份的文件夹>');

const DAY = /^\d{4}-\d{2}-\d{2}$/, COUNTS = ['plays', 'slow', 'drill', 'place'];
const keyOf = r => `${r.t}|${r.item}`;
// 和 server.py 的 clean_review 一样：不合格的整条不要，认识的字段才留
function clean(b) {
  if (!b || typeof b !== 'object') return null;
  if (typeof b.item !== 'string' || !b.item.length || b.item.length > 100) return null;
  if (typeof b.d !== 'string' || !DAY.test(b.d) || typeof b.ok !== 'boolean' || typeof b.t !== 'number' || !Number.isFinite(b.t)) return null;
  const r = { t: Math.trunc(b.t), d: b.d, item: b.item, ok: b.ok };
  if (typeof b.ans === 'string') r.ans = b.ans.slice(0, 200);
  if (typeof b.ms === 'number' && Number.isFinite(b.ms)) r.ms = Math.trunc(b.ms);
  for (const k of COUNTS) if (Number.isInteger(b[k]) && b[k] >= 0 && b[k] <= 999) r[k] = b[k];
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
for (const r of add) console.log(`  ${r.d} ${hm(r.t)}  ${r.item}  ${r.ok ? '对' : '错'}  ${JSON.stringify(r.ans ?? '')}${r.place ? '  摸底' : ''}${r.drill ? '  加练' : ''}`);
if (early.length) {
  console.log(`\n其中 ${early.length} 条比电脑上最后一条（${hm(lastT)}）还早：电脑上后来又做过题。往中间插要改写文件，这个脚本不做。`);
  if (opt.write) stop('没有写入。', 3);
}
if (!opt.write) { console.log('\n只是看，什么都没写。'); process.exit(0); }
if (!add.length) { console.log('\n没有要追加的，什么都没写。'); process.exit(0); }

/* ---------- 写 ---------- */
mkdirSync(opt.backup, { recursive: true });
const now = new Date(), p2 = n => String(n).padStart(2, '0');
const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}${p2(now.getSeconds())}`;
const bak = path.join(opt.backup, `reviews-并回之前-${stamp}.jsonl`);
copyFileSync(opt.log, bak);
if (!readFileSync(bak).equals(before)) stop('备份和原来的记录不一样，没有写入：' + bak, 1);
// 写之前再看一眼：读进来以后文件要是变了（他正在做题），就停
if (!readFileSync(opt.log).equals(before)) stop('读进来以后记录又变了（可能正在做题），没有写入。过一会儿再跑。', 4);
const tail = before.length && before[before.length - 1] !== 0x0a ? '\n' : '';
appendFileSync(opt.log, tail + add.map(line).join('\n') + '\n', 'utf8');

const after = readFileSync(opt.log);
const head = after.subarray(0, before.length);
const added = after.subarray(before.length).toString('utf8').split('\n').filter(l => l.trim());
const same = head.equals(before) && added.length === add.length && added.every((l, i) => { try { return JSON.stringify(JSON.parse(l)) === JSON.stringify(add[i]); } catch (e) { return false; } });
if (!same) stop(`追加以后核对不上。原来的备份在 ${bak}，先别动，查清再说。`, 1);
console.log(`\n追加了 ${add.length} 条，现在一共 ${kept + add.length} 条。原来的内容一个字节没变。`);
console.log(`并回之前的整份记录备份在：${bak}`);
console.log(`要撤回：把那份备份复制回来盖掉 ${opt.log}（先确认这期间电脑上没做过新题）。`);
