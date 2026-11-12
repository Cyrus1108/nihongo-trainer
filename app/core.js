// 纯逻辑：复习排程、熟练度、每日课表、内容检查。浏览器和 Node 共用，不碰页面也不碰文件。
// 作答记录（追加式日志）是唯一的事实来源，所有状态都从日志重算。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const INTERVALS = [1, 3, 7, 16, 35, 80, 180];   // 答对后下一次复习隔几天
  const MATURE = 21;                               // 间隔到这个天数算完全熟
  const LEVELS = [0, 0.1, 0.3, 0.75];              // L1 到 L4 的熟练度下限
  const SKILLS = ['vocab', 'grammar'];
  const MODES = ['recog', 'prod'];                 // recog 看得懂，prod 自己写得出
  const TYPES = ['choice', 'input'];

  /* ---------- 日期：一律用本地日历日，格式 YYYY-MM-DD ---------- */
  const pad = n => String(n).padStart(2, '0');
  const localDay = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const parts = day => day.split('-').map(Number);
  function addDays(day, n) { const [y, m, d] = parts(day); return localDay(new Date(y, m - 1, d + n)); }
  function dayDiff(a, b) { const u = s => { const [y, m, d] = parts(s); return Date.UTC(y, m - 1, d); }; return Math.round((u(b) - u(a)) / 864e5); }

  /* ---------- 排程 ---------- */
  function nextInterval(cur) { for (const v of INTERVALS) if (v > cur) return v; return INTERVALS[INTERVALS.length - 1]; }

  // 从日志重算每道题的状态。同一天里只有第一次作答会改排程，之后的重做只记次数。
  // beforeDay 给了的话，只算这一天之前的记录（用来得到“今天开始时”的状态）。
  function replay(log, beforeDay) {
    const st = new Map();
    for (const r of log) {
      if (beforeDay && r.d >= beforeDay) continue;
      let s = st.get(r.item);
      if (!s) st.set(r.item, s = {interval: 0, due: null, reps: 0, lapses: 0, lastDay: null, tries: 0});
      s.tries++;
      if (s.lastDay === r.d) continue;
      s.lastDay = r.d;
      if (r.ok) { s.interval = nextInterval(s.interval); s.reps++; }
      else { s.interval = 0; s.lapses++; }
      s.due = addDays(r.d, Math.max(1, s.interval));
    }
    return st;
  }

  /* ---------- 熟练度 ---------- */
  const itemMastery = s => (s ? Math.min(1, s.interval / MATURE) : 0);
  function levelOf(m) { let lv = 1; for (let i = 1; i < LEVELS.length; i++) if (m >= LEVELS[i]) lv = i + 1; return lv; }
  function levelProgress(m) {
    const lv = levelOf(m), lo = LEVELS[lv - 1], hi = lv < LEVELS.length ? LEVELS[lv] : 1;
    return hi > lo ? Math.max(0, Math.min(1, (m - lo) / (hi - lo))) : 1;
  }

  // 每个知识点的统计：总体、看得懂（recog）、写得出（prod）分开算。
  function pointStats(points, items, state, today) {
    const blank = () => ({n: 0, seen: 0, sum: 0, m: 0});
    const out = new Map(points.map(p => [p.id, {id: p.id, n: 0, seen: 0, due: 0, sum: 0, m: 0, level: 1, recog: blank(), prod: blank()}]));
    for (const it of items) {
      const s = state.get(it.id), m = itemMastery(s);
      for (const pid of it.points) {
        const o = out.get(pid); if (!o) continue;
        o.n++; o.sum += m;
        if (s) { o.seen++; if (s.due <= today) o.due++; }
        const k = it.mode === 'prod' ? o.prod : o.recog;
        k.n++; k.sum += m; if (s) k.seen++;
      }
    }
    for (const o of out.values()) {
      o.m = o.n ? o.sum / o.n : 0; o.level = levelOf(o.m);
      for (const k of [o.recog, o.prod]) k.m = k.n ? k.sum / k.n : 0;
    }
    return out;
  }

  /* ---------- 每日课表 ---------- */
  // 新题的出场顺序：按第一个知识点分组，同时只打开 width 个知识点轮流出题，
  // 一个知识点出完了才打开下一个。这样一个知识点几天内就能学完，不会每个知识点只碰一题。
  function focusOrder(list, width) {
    const map = new Map();
    for (const it of list) { const k = it.points[0]; if (!map.has(k)) map.set(k, []); map.get(k).push(it); }
    const waiting = [...map.values()], active = waiting.splice(0, Math.max(1, width)), out = [];
    while (active.length) {
      for (let i = 0; i < active.length;) {
        const g = active[i];
        out.push(g.shift());
        if (g.length) i++;
        else if (waiting.length) { active[i] = waiting.shift(); i++; }
        else active.splice(i, 1);
      }
    }
    return out;
  }

  // 今天的课表只看“今天开始时”的状态，所以同一天里怎么刷新都是同一份。
  // extra 是「再来一组」多加的新题数。
  function buildPlan(items, log, today, cfg, extra) {
    const before = replay(log, today);
    const tried = new Set(); for (const r of log) if (r.d === today) tried.add(r.item);

    const due = items.filter(i => { const s = before.get(i.id); return s && s.due <= today; });
    due.sort((a, b) => (before.get(a.id).due < before.get(b.id).due ? -1 : before.get(a.id).due > before.get(b.id).due ? 1 : 0));
    const review = due.slice(0, cfg.reviewCap);
    for (const i of due.slice(cfg.reviewCap)) if (tried.has(i.id)) review.push(i);

    const unseen = items.filter(i => !before.has(i.id));
    const target = Math.max(0, cfg.newPerDay + (extra || 0));
    const width = cfg.focus || 3;
    const vAll = focusOrder(unseen.filter(i => i.skill === 'vocab'), width);
    const gAll = focusOrder(unseen.filter(i => i.skill !== 'vocab'), width);
    let nV = Math.min(vAll.length, Math.round(target / 3));
    const nG = Math.min(gAll.length, target - nV);
    nV = Math.min(vAll.length, target - nG);
    const newV = vAll.slice(0, nV), newG = gAll.slice(0, nG);
    const have = new Set([...newV, ...newG].map(i => i.id));
    for (const i of unseen) if (tried.has(i.id) && !have.has(i.id)) (i.skill === 'vocab' ? newV : newG).push(i);

    const phases = [
      {key: 'review', name: '热身', items: review},
      {key: 'vocab', name: '单词', items: newV},
      {key: 'grammar', name: '文法', items: newG},
    ].filter(p => p.items.length);
    return {phases, total: phases.reduce((n, p) => n + p.items.length, 0), moreNew: unseen.length - newV.length - newG.length};
  }

  // 课表加上今天的作答记录，得到现在做到哪里。答错的题排到本阶段最后，答对一次才算过。
  function sessionState(plan, log, today) {
    const todays = log.filter(r => r.d === today);
    const seen = new Map();
    todays.forEach((r, idx) => {
      const p = seen.get(r.item) || {cleared: false, lastIdx: -1};
      p.lastIdx = idx; if (r.ok) p.cleared = true; seen.set(r.item, p);
    });
    const phases = plan.phases.map(ph => {
      const fresh = [], retry = []; let cleared = 0;
      for (const it of ph.items) {
        const p = seen.get(it.id);
        if (!p) fresh.push(it); else if (p.cleared) cleared++; else retry.push([p.lastIdx, it]);
      }
      retry.sort((a, b) => a[0] - b[0]);
      return {key: ph.key, name: ph.name, total: ph.items.length, cleared, queue: fresh.concat(retry.map(x => x[1]))};
    });
    const cur = phases.findIndex(p => p.queue.length);
    let combo = 0; for (let i = todays.length - 1; i >= 0 && todays[i].ok; i--) combo++;
    const firstTry = new Map(); for (const r of todays) if (!firstTry.has(r.item)) firstTry.set(r.item, r.ok);
    const firstOk = [...firstTry.values()].filter(Boolean).length;
    return {
      phases, cur,
      total: plan.total, cleared: phases.reduce((n, p) => n + p.cleared, 0),
      combo, answered: todays.length, distinct: firstTry.size, firstOk,
      wrongItems: [...firstTry].filter(([, ok]) => !ok).map(([id]) => id),
      done: plan.total > 0 && cur === -1,
    };
  }

  // 连续天数：到今天为止（今天还没做就到昨天为止）连续有作答记录的天数。
  function streak(log, today) {
    const days = new Set(log.map(r => r.d));
    let d = days.has(today) ? today : addDays(today, -1), n = 0;
    while (days.has(d)) { n++; d = addDays(d, -1); }
    return n;
  }

  /* ---------- 判分 ---------- */
  const norm = s => String(s).normalize('NFKC').replace(/[\s。．.、,，！!？?「」]/g, '');
  function checkAnswer(item, given) {
    if (item.type === 'choice') return given === item.answer;
    const g = norm(given);
    return g !== '' && item.accept.some(a => norm(a) === g);
  }

  // 固定种子的洗牌：同一道题同一天同一次尝试，选项顺序不变。
  function seededShuffle(arr, seed) {
    let h = 2166136261; for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    const rnd = () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* ---------- 内容 ---------- */
  function mergePacks(packs) {
    const points = [], items = [], groups = [];
    for (const p of packs) {
      for (const pt of p.points || []) { points.push(Object.assign({pack: p.pack}, pt)); if (!groups.includes(pt.group)) groups.push(pt.group); }
      for (const it of p.items || []) items.push(Object.assign({pack: p.pack}, it));
    }
    return {points, items, groups};
  }

  // 返回错误清单，空数组表示内容没问题。
  function validateContent(packs) {
    const errs = [], pointIds = new Set(), itemIds = new Set();
    const str = v => typeof v === 'string' && v.trim() !== '';
    for (const p of packs) {
      const where = `题库 ${p.pack || '（没有 pack 名）'}`;
      if (!str(p.pack)) errs.push(`${where}：缺少 pack`);
      for (const pt of p.points || []) {
        if (!str(pt.id) || !str(pt.name) || !str(pt.group)) errs.push(`${where}：知识点缺少 id、name 或 group（${JSON.stringify(pt)}）`);
        if (pointIds.has(pt.id)) errs.push(`${where}：知识点 id 重复 ${pt.id}`);
        pointIds.add(pt.id);
      }
    }
    for (const p of packs) for (const it of p.items || []) {
      const w = `题目 ${it.id || JSON.stringify(it).slice(0, 40)}`;
      if (!str(it.id)) { errs.push(`${w}：缺少 id`); continue; }
      if (itemIds.has(it.id)) errs.push(`${w}：id 重复`);
      itemIds.add(it.id);
      if (!Array.isArray(it.points) || !it.points.length) errs.push(`${w}：没有挂知识点`);
      else for (const pid of it.points) if (!pointIds.has(pid)) errs.push(`${w}：知识点 ${pid} 不存在`);
      if (!SKILLS.includes(it.skill)) errs.push(`${w}：skill 只能是 ${SKILLS.join(' / ')}`);
      if (!MODES.includes(it.mode)) errs.push(`${w}：mode 只能是 ${MODES.join(' / ')}`);
      if (!TYPES.includes(it.type)) errs.push(`${w}：type 只能是 ${TYPES.join(' / ')}`);
      if (!str(it.q)) errs.push(`${w}：缺少题干 q`);
      if (!str(it.why)) errs.push(`${w}：缺少解释 why`);
      if (!str(it.src)) errs.push(`${w}：缺少出处 src`);
      if (!str(it.answer)) errs.push(`${w}：缺少 answer`);
      if (it.type === 'choice') {
        const o = it.options;
        if (!Array.isArray(o) || o.length < 2 || o.length > 4) errs.push(`${w}：选项要 2 到 4 个`);
        else {
          if (new Set(o).size !== o.length) errs.push(`${w}：选项有重复`);
          if (o.filter(x => x === it.answer).length !== 1) errs.push(`${w}：正确答案必须刚好是选项里的一个`);
        }
      }
      if (it.type === 'input') {
        if (!Array.isArray(it.accept) || !it.accept.length) errs.push(`${w}：输入题要有 accept`);
        else if (!it.accept.some(a => norm(a) === norm(it.answer))) errs.push(`${w}：answer 不在 accept 里`);
      }
    }
    return errs;
  }

  return {INTERVALS, MATURE, LEVELS, localDay, addDays, dayDiff, nextInterval, replay, itemMastery, levelOf, levelProgress,
          pointStats, focusOrder, buildPlan, sessionState, streak, norm, checkAnswer, seededShuffle, mergePacks, validateContent};
});
