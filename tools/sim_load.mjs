// 拿一份记录的副本往后模拟：假设每天把课表做完，看复习量、用时怎么变，到期没轮到的题积了多少，新题哪天断档。
// 只读：不写任何进度，模拟出来的作答只在内存里。先把记录复制到临时文件夹再跑。
// 用法：node tools/sim_load.mjs <记录的副本> [--days 56] [--new 每天新题] [--cap 复习上限] [--prev 复习答对的比例 0.85]
//        [--pnew 新题第一次答对的比例 0.78] [--groups 每天摸几组底 2] [--known 摸底认得的比例 0.52] [--seed 1] [--start 起始日期]
// 没给 --new、--cap 就用 config.json 里的。答对的比例是假设的，结果只能看趋势。
// --engine '<JSON>'：一段 JSON 对象，盖到 config.json 的 engine 上再算（比如 '{"firstGap":3,"oneWord":true}'）。不给时照 config.json。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)(path.join(root, 'app', 'core.js'));
const [logFile, ...rest] = process.argv.slice(2);
if (!logFile) { console.error('用法：node tools/sim_load.mjs <记录的副本> [--days 56] [--new 60] [--cap 250] [--prev 0.85]'); process.exit(2); }
const opt = {days: 56, new: null, cap: null, prev: 0.85, pnew: 0.78, groups: 2, known: 0.52, seed: 1, start: null, private: 0};
for (let i = 0; i < rest.length; i += 2) { const k = rest[i].replace(/^--/, ''), v = rest[i + 1]; opt[k] = v !== undefined && v !== '' && !isNaN(+v) ? +v : v; }

const readPacks = d => readdirSync(d).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(readFileSync(path.join(d, f), 'utf8')));
const cfg = JSON.parse(readFileSync(path.join(root, 'config.json'), 'utf8'));
const packs = readPacks(path.join(root, 'content'));
// 用私人素材做的题（content-private/）：和服务一样，只有 config.json 的 privateAudio 指到一个在的文件夹时才算进来；--private 1 是强制算进来，用来看打开以后的样子
const privDir = path.join(root, 'content-private');
if (existsSync(privDir) && (opt.private || (typeof cfg.privateAudio === 'string' && cfg.privateAudio && existsSync(cfg.privateAudio)))) packs.push(...readPacks(privDir));
const items = Core.mergePacks(packs).items;
if (opt.new !== null) cfg.newPerDay = opt.new;
if (opt.cap !== null) cfg.reviewCap = opt.cap;
if (opt.engine !== undefined) {
  let over; try { over = JSON.parse(String(opt.engine)); } catch (e) { console.error(`--engine 不是合法的 JSON（${e.message}）：${opt.engine}`); process.exit(2); }
  if (!over || typeof over !== 'object' || Array.isArray(over)) { console.error(`--engine 要是一个 JSON 对象：${opt.engine}`); process.exit(2); }
  cfg.engine = Object.assign({}, cfg.engine || {}, over);
  console.log(`config.engine 盖了 ${Object.keys(over).join('、')}：${JSON.stringify(cfg.engine)}`);
}
// 和页面一样先过 Core.tidyLog（丢掉坏的、去掉重复的、按 (d, t) 排好，日期比今天还晚的不算）；读不懂的行跳过
const raw = []; let unreadable = 0;
for (const l of readFileSync(logFile, 'utf8').split(/\r?\n/)) { if (!l.trim()) continue; try { raw.push(JSON.parse(l)); } catch { unreadable++; } }
const tidy = Core.tidyLog(raw, {today: Core.localDay(new Date())}), log = tidy.log, pick = tidy.pick;
// 挑题（课表、摸底）走 Core.pickLog：模拟的第一天如果就是今天，今天晚到的记录不进挑题，第二天起算进去。模拟出来的作答两份都进。
// 统计（到期多少、拖了几天）照旧看全部。
const recs = d => Core.pickLog(tidy, d);
const push = r => { log.push(r); if (pick !== log) pick.push(r); };
{ const {bad, dup, future} = tidy.dropped; if (unreadable + bad + dup + future) console.log(`记录里读不了的 ${unreadable + bad} 条、重复的 ${dup} 条、日期比今天还晚的 ${future} 条，都没算进来。`); }

// 固定种子的随机数：同样的参数每次结果一样
let seed = opt.seed >>> 0;
const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const start = opt.start || log.reduce((m, r) => (r.d > m ? r.d : m), '0000-00-00');
const rows = [];
let t = Date.now(), dryAt = null;
for (let i = 0; i < opt.days; i++) {
  const d = Core.addDays(start, i);
  let placed = 0;
  for (let g = 0; g < opt.groups; g++) {   // 摸底：一天几组，答过就算过
    const grp = Core.buildPlacement(items, recs(d), d, cfg);
    if (!grp.phases.length) break;
    const done = new Set(log.filter(r => r.d === d).map(r => r.item));
    for (const it of grp.phases[0].items) { if (done.has(it.id)) continue; push({t: t++, d, item: it.id, ok: rnd() < opt.known, place: 1, ms: 5000}); placed++; }
  }
  const plan = Core.buildPlan(items, recs(d), d, cfg, 0);
  // 今天开始时真正到期的有多少（不管上限），拖了三天以上的有多少，拖得最久的几天
  const st0 = Core.replay(log, d, cfg.engine, items); let dueAll = 0, late = 0, worst = 0;
  for (const [, s] of st0) if (s.due && s.due <= d) { dueAll++; const k = Core.dayDiff(s.due, d); if (k >= 3) late++; if (k > worst) worst = k; }
  const done = new Set(log.filter(r => r.d === d && !r.place && !r.drill).map(r => r.item));
  let rev = 0, fresh = 0, answers = 0, sec = 0;
  for (const ph of plan.phases) for (const it of ph.items) {
    const isRev = ph.key === 'review';
    if (isRev) rev++; else fresh++;
    if (done.has(it.id)) continue;
    const ok = rnd() < (isRev ? opt.prev : opt.pnew);
    push({t: t++, d, item: it.id, ok, ms: 8000}); answers++; sec += Core.SEC[it.skill] || 13;
    if (!ok) { push({t: t++, d, item: it.id, ok: true, ms: 8000}); answers++; sec += Core.SEC[it.skill] || 13; }   // 当天答对一次才放过
  }
  if (!fresh && dryAt === null && i > 0) dryAt = d;
  rows.push({d, rev, fresh, placed, answers, min: Math.round((sec + placed * 6) / 60), left: plan.moreNew, dueAll, late, worst});
}

const pad = (v, n) => String(v).padStart(n);
console.log(`设定：每天新题 ${cfg.newPerDay}，复习上限 ${cfg.reviewCap}，复习答对 ${opt.prev}，新题第一次答对 ${opt.pnew}，每天摸底 ${opt.groups} 组、认得 ${opt.known}。从 ${start} 起 ${opt.days} 天。`);
console.log('答对的比例是假设的，结果只能看趋势。');
console.log('');
console.log('日期        到期  做的复习 新题 摸底 作答 分钟  拖三天以上 最久拖几天 还没出的新题');
rows.forEach((r, i) => { if (i < 14 || i % 7 === 0) console.log(`${r.d} ${pad(r.dueAll, 5)} ${pad(r.rev, 8)} ${pad(r.fresh, 4)} ${pad(r.placed, 4)} ${pad(r.answers, 4)} ${pad(r.min, 4)} ${pad(r.late, 10)} ${pad(r.worst, 10)} ${pad(r.left, 8)}`); });
console.log('');
for (let k = 0; k * 7 < rows.length; k++) {
  const s = rows.slice(k * 7, k * 7 + 7), avg = f => Math.round(s.reduce((a, r) => a + f(r), 0) / s.length);
  console.log(`第 ${k + 1} 周　到期平均 ${avg(r => r.dueAll)}、最多 ${Math.max(...s.map(r => r.dueAll))}；做的复习平均 ${avg(r => r.rev)}；每天约 ${avg(r => r.min)} 分钟`);
}
console.log('');
console.log(`新题第一次断档：${dryAt || '这段时间里没有断'}。碰到复习上限的天数：${rows.filter(r => r.rev >= cfg.reviewCap).length}。到期最多的一天：${Math.max(...rows.map(r => r.dueAll))} 题。`);
