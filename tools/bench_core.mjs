// 量核心在页面两个时刻的耗时：「答一题以后的重算」和「回主界面」。只读仓库的题库和配置，不写任何文件。
// 用法：node tools/bench_core.mjs [--old <旧的 core.js>] [--sizes 437,10000,100000] [--runs 5] [--seed 1]
//   --old 给了就先量旧的、再量仓库里现在的 app/core.js，打一张对照表。改之前的那份用 git show main:app/core.js > <临时文件> 存出来。
//
// 记录是造的（固定种子）：用仓库里的题库（content/，3140 道，不读 content-private/），从 2025-01-01 起每天
//   摸底一组（40 道，摸完为止）、到期的复习（最多 250，答对 0.85）、新题 60（答对 0.78）、答错的当天重做一次、做过的题里抽 10 道加练。
//   排程是这里自己写的简化版（间隔 1、3、7、16、35、80、180 天，答错回到明天），只用来造出像样的分布，不用核心排课，造十万条也只要几秒。
//   题库只有 3140 道，十万条要造三百多天，后面几乎全是复习。最后一天是「今天」，只做了前 20 题。
//
// 两个时刻照 app/app.js 里实际调用的核心函数（2026-11-14 读代码列的；页面里实测的调用次数见汇报）：
//   答一题以后（answer → recompute → renderTop）：replay(全部, content.items)、pointStats、buildPlan(pool(), 挑题的那一份)、sessionState、streak。
//   回主界面（renderHome），按最多的情况（今天的课表做完了，自选和加练都要算）：
//     streak、wordStats 两次、自选练习「弱项」「全部」两个范围各一次 buildDrill（size: Infinity）、buildPlacement、
//     加练第 1 到 4 组各一次 buildDrill 加 drillState（页面找到第一组还有题的就停，这里四组都算，按最多的情况）。
//   pool() 在页面里每次都是新过滤出来的数组，这里也每次新过滤一份。
// 每个时刻量 runs 次（每次之前先追加一条新作答，和页面一样），报中位数。
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const coreFrom = src => { const m = {exports: {}}; new Function('module', 'exports', src)(m, m.exports); return m.exports; };

export function bank(Core) {
  const dir = path.join(ROOT, 'content');
  const packs = readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(readFileSync(path.join(dir, f), 'utf8')));
  return {items: Core.mergePacks(packs).items, cfg: JSON.parse(readFileSync(path.join(ROOT, 'config.json'), 'utf8'))};
}

// 造 n 条记录（大约；最后一天截在 n 条附近，今天只做前 20 题）
export function makeLog(Core, items, n, seed = 1) {
  let s = seed >>> 0;
  const R = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const IV = [1, 3, 7, 16, 35, 80, 180], st = new Map(), log = [], byId = new Map(items.map(i => [i.id, i]));
  const probes = items.filter(i => i.probe), fresh = items.filter(i => !i.probe && !i.covered);
  let pi = 0, fi = 0, t = Date.UTC(2025, 0, 1, 1);
  for (let day = 0; log.length < n; day++) {
    const d = Core.addDays('2025-01-01', day), start = log.length, last = log.length >= n - 22;   // 差不多够了：这一天当今天，只做 20 题
    const add = r => { log.push(r); return r; };
    const ans = (it, ok, more) => {
      add(Object.assign({t: t += 9000, d, item: it.id, ok, ans: ok ? it.answer : 'x', ms: Math.round(3000 + R() * 12000)}, more || {}));
      if (more && (more.drill || more.place)) return;
      const x = st.get(it.id) || {i: -1, due: d};
      x.i = ok ? Math.min(IV.length - 1, x.i + 1) : -1; x.due = Core.addDays(d, ok ? IV[x.i] : 1); st.set(it.id, x);
      if (!ok) add({t: t += 9000, d, item: it.id, ok: true, ans: it.answer, ms: 3000});
    };
    const todayList = [];
    for (let k = 0; k < 40 && pi < probes.length; k++) todayList.push([probes[pi++], 'place']);
    const due = []; for (const [id, x] of st) if (x.due <= d) due.push(id);
    for (const id of due.slice(0, 250)) todayList.push([byId.get(id) || null, 'rev']);
    for (let k = 0; k < 60 && fi < fresh.length; k++) todayList.push([fresh[fi++], 'new']);
    const lim = last ? 20 : Infinity; let c = 0;
    for (const [it, kind] of todayList) {
      if (!it) continue;
      if (kind === 'place') { if (!last && log.length < n - 22) { add({t: t += 5000, d, item: it.id, ok: R() < 0.55, ans: 'x', ms: 4000, place: 1}); st.set(it.id, {i: -1, due: Core.addDays(d, 1)}); } continue; }
      if (c++ >= lim || (!last && log.length >= n - 22)) break;
      ans(it, R() < (kind === 'rev' ? 0.85 : 0.78));
    }
    if (!last && log.length < n - 22) { const seen = [...st.keys()]; for (let k = 0; k < 10 && seen.length; k++) { const it = byId.get(seen[Math.floor(R() * seen.length)]); if (it) ans(it, R() < 0.7, {drill: 1}); } }
    t = Math.max(t, Date.UTC(2025, 0, 2 + day, 1));
    if (last) return {log, today: d, todayStart: start};
  }
  return {log, today: log[log.length - 1].d};
}

const median = a => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };

// 照页面的样子跑：开机整理一次、重算一次，然后答一题、重算；回主界面。返回两个时刻的毫秒数（中位数）和开机整理的毫秒数
export function measure(Core, items, cfg, raw, today, runs = 5) {
  const eng = cfg.engine || null, pool = () => items.filter(() => true);
  const t0 = performance.now();
  const tidy = Core.tidyLog(raw, {today});
  const log = tidy.log, pick = typeof Core.pickLog === 'function' ? Core.pickLog(tidy, today) : log;
  const add = r => { log.push(r); if (pick !== log) pick.push(r); };
  const tidyMs = performance.now() - t0;
  let state, plan, sess;
  const recompute = () => {
    state = Core.replay(log, undefined, eng, items);
    Core.pointStats([], items, state, today);
    plan = Core.buildPlan(pool(), pick, today, cfg, 0);
    sess = Core.sessionState(plan, log, today, eng);
    Core.streak(log, today);
  };
  const home = () => {
    Core.streak(log, today); Core.wordStats(items, state);
    for (const scope of ['weak', 'all']) Core.buildDrill(pool(), pick, today, cfg, {scope, size: Infinity});
    Core.buildPlacement(pool(), pick, today, cfg);
    for (let r = 0; r < 4; r++) Core.drillState(Core.buildDrill(pool(), pick, today, cfg, {round: r}), log, today);
    Core.wordStats(items, state);
  };
  recompute(); home();   // 开机
  const A = [], H = [];
  for (let k = 0; k < runs; k++) {
    const q = sess.phases.flatMap(p => p.queue), it = q[k % Math.max(1, q.length)] || items[k];
    add({t: Date.now() + k * 1000 + 1e12, d: today, item: it.id, ok: k % 3 > 0, ans: 'a', ms: 5000});
    let s0 = performance.now(); recompute(); A.push(performance.now() - s0);
    s0 = performance.now(); home(); H.push(performance.now() - s0);
  }
  return {answer: median(A), home: median(H), tidy: tidyMs, n: raw.length};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = {sizes: '437,10000,100000', runs: '5', seed: '1'};
  for (let i = 0; i < args.length; i += 2) opt[args[i].replace(/^--/, '')] = args[i + 1];
  const New = coreFrom(readFileSync(path.join(ROOT, 'app', 'core.js'), 'utf8'));
  const Old = opt.old ? coreFrom(readFileSync(opt.old, 'utf8')) : null;
  const {items, cfg} = bank(New);
  const sizes = opt.sizes.split(',').map(Number), runs = +opt.runs;
  console.log(`题库 ${items.length} 道；每个时刻量 ${runs} 次取中位数；毫秒。`);
  console.log(Old ? '条数      答一题(旧)  答一题(新)  回主界面(旧)  回主界面(新)  开机整理(新)' : '条数      答一题  回主界面  开机整理');
  for (const n of sizes) {
    const g = makeLog(New, items, n, +opt.seed);
    // 两边各用一份新的核心实例，免得一边记住的东西影响另一边
    const fresh = src => coreFrom(src);
    const b = measure(fresh(readFileSync(path.join(ROOT, 'app', 'core.js'), 'utf8')), items, cfg, g.log.slice(), g.today, runs);
    const f = v => v.toFixed(0).padStart(10);
    if (Old) {
      const a = measure(fresh(readFileSync(opt.old, 'utf8')), items, cfg, g.log.slice(), g.today, runs);
      console.log(`${String(g.log.length).padEnd(8)}${f(a.answer)}  ${f(b.answer)}  ${f(a.home)}    ${f(b.home)}    ${f(b.tidy)}`);
    } else console.log(`${String(g.log.length).padEnd(8)}${f(b.answer)}${f(b.home)}${f(b.tidy)}`);
  }
}
