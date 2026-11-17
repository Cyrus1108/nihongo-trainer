// 比新旧两版核心：同一份记录，分别用旧的和新的 app/core.js 算，逐项比。只读，不写任何东西。
// 用法：node tools/compare_core.mjs --old <旧的 core.js 文件> --log <一份 jsonl 记录> [--today YYYY-MM-DD] [--raw-order] [--late-check] [--engine '<JSON>']
//   --today      今天是哪天（默认是记录里最晚的日期）。
//   --engine     一段 JSON 对象，盖到 config.json 的 engine 上，两边都用它算（比如 '{"firstGap":3}'）。不给时照 config.json。
//   --raw-order  不过整理（tidyLog），记录按文件里的先后原样交给两边（旧版没有 tidyLog 时也是这样）。
//   --late-check 把 --log 当成「今天晚到的记录已经追加在后面」的文件，检查：
//                (a) 新版今天的课表、加练、自选、摸底 == 旧版在「去掉晚到记录」的那份上算出来的（去掉哪些，这里照规则原文另算，不用新版的结果）；
//                (b) 新版明天起的课表 == 旧版在全部记录上算出来的。
// 题库用仓库里的 content/（不读 content-private/），配置用 config.json。
// 比的是：今天起 14 天每天的课表（每个阶段的题目 id 和先后）、今天课表的进度、现在的状态、今天开始时的状态、知识点统计、
// 加练前四组、自选练习各个范围和技能、学习页「练这 N 题」、摸底、难题、弱项。旧版没有的函数跳过并说明。
// 也可以 import：tests/core.test.mjs 用 compareCores 做随机对照，和这里是同一套比法。
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 从源码新建一份核心（每次都是新的实例，模块里记住的东西不串）
export function coreFrom(src) { const m = {exports: {}}; new Function('module', 'exports', src)(m, m.exports); return m.exports; }
export const coreFile = f => coreFrom(readFileSync(f, 'utf8'));

export function repoContent(Core) {
  const dir = path.join(ROOT, 'content');
  const packs = readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(readFileSync(path.join(dir, f), 'utf8')));
  const m = Core.mergePacks(packs);
  return {items: m.items, points: m.points, cfg: JSON.parse(readFileSync(path.join(ROOT, 'config.json'), 'utf8'))};
}

/* ---------- 把结果换成能逐字比的样子 ---------- */
const byKey = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
const planOf = p => p && {
  phases: p.phases.map(ph => ({key: ph.key, name: ph.name, ids: ph.items.map(i => i.id)})),
  total: p.total, moreNew: p.moreNew, note: p.note, left: p.left, points: p.points,
};
const stateOf = st => ({
  entries: [...st].sort(byKey).map(([k, v]) => [k, Object.assign({}, v)]),
  place: st.place ? {words: [...st.place.words].sort(byKey), hidden: [...st.place.hidden].sort()} : null,
});
const sessOf = s => s && Object.assign({}, s, {phases: s.phases.map(ph => Object.assign({}, ph, {queue: ph.queue.map(i => i.id)}))});
const mapOf = m => [...m].sort(byKey);
const leechOf = list => list.map(x => Object.assign({}, x, {item: x.item && x.item.id}));

// 照规则原文另算「去掉今天晚到的」：按文件里的先后，去掉坏的和重复的以后，排在第一条日期是今天的记录后面、日期比今天早的。
// 坏的、重复的照 tidyLog 文档里写的口径（这里另写一遍，不调新版）。返回 {kept: 文件先后、只去掉晚到的, late: 晚到的条数}
const DAY = /^\d{4}-\d{2}-\d{2}$/;
function realDay(d) {
  if (typeof d !== 'string' || !DAY.test(d)) return false;
  const [y, m, dd] = d.split('-').map(Number), dt = new Date(Date.UTC(2000, m - 1, dd)); dt.setUTCFullYear(y);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === dd;
}
export function dropLate(raw, today) {
  const seen = new Set(), kept = []; let first = false, late = 0;
  for (const r of raw) {
    const bad = !r || typeof r !== 'object' || Array.isArray(r) || typeof r.item !== 'string' || !r.item || !realDay(r.d) ||
      typeof r.ok !== 'boolean' || typeof r.t !== 'number' || !Number.isFinite(r.t);
    if (bad) continue;
    const k = Math.trunc(r.t) + '|' + r.item;
    if (seen.has(k)) continue;
    seen.add(k);
    if (r.d > today) continue;
    if (r.d === today) first = true;
    else if (first) { late++; continue; }
    kept.push(r);
  }
  return {kept, late};
}

/* ---------- 一边（一版核心）怎么拿记录 ----------
   全部记录：tidyLog 的 log（没有 tidyLog 或 --raw-order 时是原样的记录）。
   挑题的那一份：有 pickLog 就照它（今天去掉晚到的），没有就和全部一样。这就是页面在这一版上实际交给各个函数的。 */
function side(Core, raw, today, rawOrder) {
  if (rawOrder || typeof Core.tidyLog !== 'function') {
    const all = raw.filter(r => r && typeof r === 'object');
    return {all, pick: () => all, late: null};
  }
  const tidy = Core.tidyLog(raw, {today});
  return {all: tidy.log, pick: d => (typeof Core.pickLog === 'function' ? Core.pickLog(tidy, d) : tidy.log), late: 'late' in tidy ? tidy.late : null};
}

const has = (C, f) => typeof C[f] === 'function';
const SCOPES = ['weak', 'all', 'week'], SKILLS = [undefined, 'vocab', 'grammar', 'listening'];

// 一版核心在一份记录上算出来的所有项：[[名字, 结果 或 undefined(这一版没有)], …]。plansFrom 是第几天起算课表（late-check 的 (b) 从明天起）
function results(C, items, points, cfg, logs, today, o = {}) {
  const out = [], eng = cfg.engine || null, put = (k, f, need) => out.push([k, need.every(n => has(C, n)) ? f() : undefined]);
  const days = o.days || 14, from = o.from || 0;
  if (!o.only || o.only === 'plan') {
    for (let i = from; i < from + days; i++) {
      const d = C.addDays(today, i);
      put(`课表 ${d}`, () => planOf(C.buildPlan(items, logs.pick(d), d, cfg, 0)), ['buildPlan']);
    }
  }
  if (o.only === 'plan') return out;
  if (!o.pickOnly) {
    put('今天课表的进度', () => sessOf(C.sessionState(C.buildPlan(items, logs.pick(today), today, cfg, 0), logs.all, today, eng)), ['buildPlan', 'sessionState']);
    put('现在的状态', () => stateOf(C.replay(logs.all, undefined, eng, items)), ['replay']);
    put('今天开始时的状态', () => stateOf(C.replay(logs.all, today, eng, items)), ['replay']);
    put('知识点统计', () => mapOf(C.pointStats(points, items, C.replay(logs.all, undefined, eng, items), today)), ['replay', 'pointStats']);
  }
  for (let r = 0; r < 4; r++) put(`加练第 ${r + 1} 组`, () => planOf(C.buildDrill(items, logs.pick(today), today, cfg, {round: r})), ['buildDrill']);
  for (const scope of SCOPES) for (const skill of SKILLS) {
    put(`自选 ${scope}${skill ? ' ' + skill : ''}`, () => planOf(C.buildDrill(items, logs.pick(today), today, cfg, {scope, skill, size: Infinity})), ['buildDrill']);
  }
  { // 学习页「练这 N 题」：拿第一个有题的文法知识点、第一个单词知识点各试一次
    const pid = (skill) => { const it = items.find(i => i.skill === skill); return it && it.points[0]; };
    for (const skill of ['grammar', 'vocab']) {
      const p = pid(skill); if (!p) continue;
      const ids = items.filter(i => i.points.includes(p)).map(i => i.id);
      put(`练这 N 题 ${p}`, () => planOf(C.buildDrill(items, logs.pick(today), today, cfg, {ids, size: Infinity})), ['buildDrill']);
    }
  }
  put('摸底', () => planOf(C.buildPlacement(items, logs.pick(today), today, cfg)), ['buildPlacement']);
  if (!o.pickOnly) {
    put('难题', () => leechOf(C.leeches(items, logs.all, today, {all: true}, eng)), ['leeches']);
    put('弱项', () => C.weakness(items, logs.all, today, eng), ['weakness']);
  }
  return out;
}

function diff(A, B) {
  const res = {total: 0, diffs: [], skipped: []};
  const mb = new Map(B);
  for (const [k, va] of A) {
    const vb = mb.get(k);
    if (va === undefined || vb === undefined) { res.skipped.push(`${k}（${va === undefined ? '旧版' : '新版'}没有这个函数）`); continue; }
    res.total++;
    if (JSON.stringify(va) !== JSON.stringify(vb)) res.diffs.push(k);
  }
  return res;
}

/* 比两版。Old、New 是核心；raw 是记录（文件里的先后）。返回 {total, diffs, skipped, notes}。
   lateCheck 时比的是 (a)(b) 两组，名字前面带 (a)、(b)。 */
export function compareCores({Old, New, items, points, cfg, raw, today, rawOrder = false, lateCheck = false}) {
  if (!lateCheck) {
    const r = diff(results(Old, items, points, cfg, side(Old, raw, today, rawOrder), today), results(New, items, points, cfg, side(New, raw, today, rawOrder), today));
    const lo = side(Old, raw, today, rawOrder).late, ln = side(New, raw, today, rawOrder).late;
    r.notes = [`晚到的记录：旧版认出 ${lo === null ? '（不认）' : lo} 条，新版认出 ${ln === null ? '（不认）' : ln} 条`];
    return r;
  }
  // (a) 新版今天挑题的结果 vs 旧版在「去掉晚到」那份上的结果（那份照规则原文另算）
  const {kept, late} = dropLate(raw, today);
  const nNew = side(New, raw, today, false);
  const oldA = side(Old, kept, today, false);
  const a = diff(results(Old, items, points, cfg, oldA, today, {days: 1, pickOnly: true}), results(New, items, points, cfg, nNew, today, {days: 1, pickOnly: true}));
  // (b) 新版明天起 13 天的课表 vs 旧版在全部记录上（也就是到了明天，全部按时到达时）
  const oldB = side(Old, raw, today, false);
  const b = diff(results(Old, items, points, cfg, oldB, today, {only: 'plan', from: 1, days: 13}), results(New, items, points, cfg, nNew, today, {only: 'plan', from: 1, days: 13}));
  const notes = [`照规则另算出的晚到记录 ${late} 条；新版认出 ${nNew.late === null ? '（不认）' : nNew.late} 条`];
  return {total: a.total + b.total + 1, diffs: a.diffs.map(x => '(a) ' + x).concat(b.diffs.map(x => '(b) ' + x), nNew.late === late ? [] : ['晚到的条数']),
          skipped: a.skipped.concat(b.skipped), notes};
}

/* ---------- 命令行 ---------- */
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2), opt = {};
  for (let i = 0; i < args.length; i++) {
    const k = args[i].replace(/^--/, '');
    if (k === 'raw-order' || k === 'late-check') opt[k] = true; else opt[k] = args[++i];
  }
  if (!opt.old || !opt.log) { console.error('用法：node tools/compare_core.mjs --old <旧的 core.js> --log <记录.jsonl> [--today YYYY-MM-DD] [--raw-order] [--late-check]'); process.exit(2); }
  const Old = coreFile(opt.old), New = coreFile(path.join(ROOT, 'app', 'core.js'));
  const raw = []; let unreadable = 0;
  for (const l of readFileSync(opt.log, 'utf8').split(/\r?\n/)) { if (!l.trim()) continue; try { raw.push(JSON.parse(l)); } catch { unreadable++; } }
  const today = opt.today || raw.reduce((m, r) => (r && typeof r.d === 'string' && r.d > m ? r.d : m), '0000-00-00');
  if (!DAY.test(today)) { console.error(`--today 要写成 YYYY-MM-DD：${today}`); process.exit(2); }
  const {items, points, cfg} = repoContent(New);
  if (opt.engine !== undefined) {   // 两边都用这份开关算（旧版不认的开关等于没开）
    let over; try { over = JSON.parse(opt.engine); } catch (e) { console.error(`--engine 不是合法的 JSON（${e.message}）：${opt.engine}`); process.exit(2); }
    if (!over || typeof over !== 'object' || Array.isArray(over)) { console.error(`--engine 要是一个 JSON 对象：${opt.engine}`); process.exit(2); }
    cfg.engine = Object.assign({}, cfg.engine || {}, over);
    console.log(`config.engine 盖了 ${Object.keys(over).join('、')}：${JSON.stringify(cfg.engine)}`);
  }
  const t0 = Date.now();
  const r = compareCores({Old, New, items, points, cfg, raw, today, rawOrder: !!opt['raw-order'], lateCheck: !!opt['late-check']});
  console.log(`记录 ${raw.length} 条${unreadable ? `（另有 ${unreadable} 行读不懂，跳过）` : ''}，今天 ${today}，题库 ${items.length} 道${opt['raw-order'] ? '，不过整理' : ''}${opt['late-check'] ? '，晚到的两种比法' : ''}。`);
  for (const n of r.notes) console.log(n);
  if (r.skipped.length) console.log(`跳过 ${r.skipped.length} 项：${r.skipped.join('；')}`);
  console.log(`一共比了 ${r.total} 项，不一样的 ${r.diffs.length} 项。${r.diffs.length ? '不一样的是：' + r.diffs.join('；') : ''}（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
  process.exit(r.diffs.length ? 1 : 0);
}
