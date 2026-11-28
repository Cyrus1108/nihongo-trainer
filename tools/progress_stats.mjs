// 进步读数统计：node tools/progress_stats.mjs <作答记录.jsonl> [--today YYYY-MM-DD] [--content 题库文件夹] [--config config.json]
// 只读：读作答记录与 content/，经 app/core.js（Core.tidyLog / dailyStats / wordStats / pointStats / streak）算出 JSON 并打印到标准输出，不写任何文件，不读 content-private/ 或 progress/。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)(path.join(root, 'app', 'core.js'));

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i];
  else opt.log = opt.log || args[i];
}
if (!opt.log) {
  console.error('用法：node tools/progress_stats.mjs <作答记录.jsonl> [--today YYYY-MM-DD] [--content 题库文件夹] [--config config.json]');
  process.exit(2);
}
if (!existsSync(opt.log)) { console.error(`找不到作答记录：${opt.log}`); process.exit(1); }
const today = opt.today || Core.localDay(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) { console.error(`--today 要写成 YYYY-MM-DD：${today}`); process.exit(2); }

let cfg = {};
const cfgPath = opt.config || path.join(root, 'config.json');
if (existsSync(cfgPath)) { try { cfg = JSON.parse(readFileSync(cfgPath, 'utf8')); } catch { cfg = {}; } }
const eng = cfg.engine || null;

// 只读 content/，不读 content-private/
const dir = opt.content || path.join(root, 'content');
const packs = readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
  const p = JSON.parse(readFileSync(path.join(dir, f), 'utf8'));
  p.pack = p.pack || f.replace(/\.json$/, '');
  return p;
});
const { points, items } = Core.mergePacks(packs);
const itemById = new Map(items.map(i => [i.id, i]));

const raw = [];
let bad = 0;
for (const line of readFileSync(opt.log, 'utf8').split(/\r?\n/)) {
  if (!line.trim()) continue;
  try { raw.push(JSON.parse(line)); } catch { bad++; }
}
const tidy = Core.tidyLog(raw, { today });
const log = tidy.log;
const state = Core.replay(log, undefined, eng, items);

const weekdayOf = d => {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(y, m - 1, dd).getDay(); // 0=日..6=六
};
const mondayOf = d => {
  const w = weekdayOf(d);
  return Core.addDays(d, w === 0 ? -6 : 1 - w);
};
const displayQ = it => {
  if (!it) return '';
  if (it.skill === 'listening' && it.script) return it.script;
  return String(it.q || '');
};

// 1. 每天（从第一条记录那天到 today，没来的天也有一格）
const dailyMap = new Map(Core.dailyStats(log, eng).map(x => [x.d, x]));
const firstDay = log.length ? log[0].d : today;
const spanDays = Math.max(0, Core.dayDiff(firstDay, today));
const days = [];
for (let i = 0; i <= spanDays; i++) {
  const d = Core.addDays(firstDay, i);
  const x = dailyMap.get(d);
  if (!x) {
    days.push({
      d, came: false, answers: 0, fresh: 0, review: 0,
      distinct: 0, firstOk: 0, firstOkRate: null, ms: 0, minutes: 0,
    });
  } else {
    days.push({
      d, came: true, answers: x.answers, fresh: x.fresh, review: x.review,
      distinct: x.distinct, firstOk: x.firstOk,
      firstOkRate: x.distinct ? Math.round(1000 * x.firstOk / x.distinct) / 1000 : null,
      ms: x.ms, minutes: Math.round(x.ms / 60000),
    });
  }
}

// 2. 翻盘的题：首次作答（当天第一次）答错，后来隔至少 1 天再出现时当天第一次就答对；每题按最早翻盘那一天计一次
const firstPerDayByItem = new Map();
for (const r of log) {
  let dm = firstPerDayByItem.get(r.item);
  if (!dm) firstPerDayByItem.set(r.item, dm = new Map());
  if (!dm.has(r.d)) dm.set(r.d, r);
}
const allComebacks = [];
let cbFromPlace = 0, cbFromDrill = 0;
for (const [id, dm] of firstPerDayByItem) {
  const ds = [...dm.keys()].sort();
  if (ds.length < 2) continue;
  const f0 = dm.get(ds[0]);
  if (f0.ok) continue;
  for (let i = 1; i < ds.length; i++) {
    const fi = dm.get(ds[i]);
    if (fi.ok && Core.dayDiff(ds[0], ds[i]) >= 1) {
      const it = itemById.get(id);
      if (Core.isPlace(f0)) cbFromPlace++;
      if (Core.isDrill(f0) || Core.isDrill(fi)) cbFromDrill++;
      allComebacks.push({
        item: id,
        q: it ? displayQ(it) : id,
        answer: it ? String(it.answer || '') : '',
        skill: it ? it.skill : '',
        wrongDay: ds[0],
        rightDay: ds[i],
        gap: Core.dayDiff(ds[0], ds[i]),
        rightT: fi.t,
      });
      break;
    }
  }
}
allComebacks.sort((a, b) => b.rightDay.localeCompare(a.rightDay) || b.rightT - a.rightT);

// 按自然周（周一起）汇总每周来了几天、新学多少、翻盘多少
const weekMap = new Map();
for (const day of days) {
  const wk = mondayOf(day.d);
  let w = weekMap.get(wk);
  if (!w) weekMap.set(wk, w = { weekStart: wk, from: day.d, to: day.d, came: 0, answers: 0, fresh: 0, comebacks: 0, minutes: 0 });
  w.to = day.d;
  if (day.came) w.came++;
  w.answers += day.answers;
  w.fresh += day.fresh;
  w.minutes += day.minutes;
}
for (const cb of allComebacks) {
  const wk = mondayOf(cb.rightDay);
  const w = weekMap.get(wk);
  if (w) w.comebacks++;
}
const weeks = [...weekMap.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));

// 近 7 天（today-6 到 today，与 coach.mjs「这一周」口径一致）
const week7From = Core.addDays(today, -6);
const last7Days = [];
const dayByDate = new Map(days.map(x => [x.d, x]));
for (let i = 0; i < 7; i++) {
  const d = Core.addDays(week7From, i);
  const x = dayByDate.get(d);
  last7Days.push({
    d, weekday: weekdayOf(d),
    came: x ? x.came : false,
    fresh: x ? x.fresh : 0,
    answers: x ? x.answers : 0,
  });
}
const thisWeekComebacks = allComebacks.filter(cb => cb.rightDay >= week7From && cb.rightDay <= today);
const todayRow = dayByDate.get(today) || { d: today, came: false, answers: 0, fresh: 0, review: 0, distinct: 0, firstOk: 0, firstOkRate: null, ms: 0, minutes: 0 };

// 3. 词的四个数
const ws = Core.wordStats(items, state);
const wg = Core.wordGroups(items);
const itemToWord = new Map();
for (const [k, list] of wg) for (const it of list) itemToWord.set(it.id, k);
const lastDayByItem = new Map();
const retained3dWords = new Set();
const longestCandidates = [];
for (const r of log) {
  const prev = lastDayByItem.get(r.item);
  if (prev && r.ok) {
    const gap = Core.dayDiff(prev, r.d);
    if (gap >= 1) {
      const it = itemById.get(r.item);
      longestCandidates.push({
        item: r.item,
        q: it ? displayQ(it) : r.item,
        answer: it ? String(it.answer || '') : '',
        prevDay: prev,
        day: r.d,
        gap,
        t: r.t,
      });
    }
    if (gap >= 3) {
      const wk = itemToWord.get(r.item);
      if (wk) retained3dWords.add(wk);
    }
  }
  lastDayByItem.set(r.item, r.d);
}
// 同时附带排程间隔 >= 3 天的口径数，方便核对（主数 retained3d 按真实间隔 >= 3 天还答对）
let wordsInterval3All = 0;
const pl = state.place;
for (const [k, list] of wg) {
  if (pl && pl.pc.probe.has(k) && pl.known(k)) continue;
  if (list.every(i => { const s = state.get(i.id); return s && s.interval >= 3; })) wordsInterval3All++;
}

// 4. 文法：各等级的知识点各几个（用 Core.pointStats）
const ps = Core.pointStats(points, items, state, today);
const grammarPoints = points.filter(p => items.some(i => i.skill === 'grammar' && i.points.includes(p.id)));
const byLevel = { 1: 0, 2: 0, 3: 0, 4: 0 };
let grammarSeen = 0, grammarUnseen = 0;
for (const p of grammarPoints) {
  const o = ps.get(p.id);
  byLevel[o.level] = (byLevel[o.level] || 0) + 1;
  if (o.seen > 0) grammarSeen++; else grammarUnseen++;
}

// 5. 隔得最久还记得的：答对作答中离上次作答隔最久的 5 次（按每道题取其最长一次，避免同题占多行）
longestCandidates.sort((a, b) => b.gap - a.gap || b.day.localeCompare(a.day) || b.t - a.t);
const seenLong = new Set(), longestRecall = [];
for (const x of longestCandidates) {
  if (seenLong.has(x.item)) continue;
  seenLong.add(x.item);
  longestRecall.push({ item: x.item, q: x.q, answer: x.answer, prevDay: x.prevDay, day: x.day, gap: x.gap });
  if (longestRecall.length >= 5) break;
}

const out = {
  meta: {
    today,
    firstDay,
    totalRecords: log.length,
    activeDays: days.filter(x => x.came).length,
    dropped: { bad: bad + tidy.dropped.bad, dup: tidy.dropped.dup, future: tidy.dropped.future },
    unknownItems: [...new Set(log.filter(r => !itemById.has(r.item)).map(r => r.item))].length,
  },
  current: {
    streak: Core.streak(log, today),
    learnedWords: ws.learned,
  },
  thisWeek: {
    from: week7From,
    to: today,
    todayFresh: todayRow.fresh,
    cameDays: last7Days.filter(x => x.came).length,
    days: last7Days,
    comebacks: thisWeekComebacks.length,
  },
  days,
  weeks,
  comebacks: {
    total: allComebacks.length,
    fromPlace: cbFromPlace,
    fromDrill: cbFromDrill,
    byWeek: weeks.map(w => ({ weekStart: w.weekStart, from: w.from, to: w.to, count: w.comebacks })),
    recent: allComebacks.slice(0, 8).map(({ rightT, ...rest }) => rest),
  },
  words: {
    collected: ws.collected,
    seen: ws.started,
    placed: ws.placed || 0,
    retained3d: retained3dWords.size,
    interval3dAll: wordsInterval3All,
    learned: ws.learned,
  },
  grammar: {
    total: grammarPoints.length,
    seen: grammarSeen,
    unseen: grammarUnseen,
    byLevel: [1, 2, 3, 4].map(lv => ({ level: lv, count: byLevel[lv] })),
  },
  longestRecall,
};

console.log(JSON.stringify(out, null, 2));
