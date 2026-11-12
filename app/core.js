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
  const SKILLS = ['vocab', 'grammar', 'listening'];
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
    // 新题按技能分配：单词约三成、听力约四分之一，其余给文法；哪一类不够，名额让给别的类。
    const pools = {}; for (const k of SKILLS) pools[k] = focusOrder(unseen.filter(i => i.skill === k), width);
    const share = Object.assign({vocab: 0.3, listening: 0.25}, cfg.share || {});
    const want = {vocab: Math.round(target * share.vocab), listening: Math.round(target * share.listening)};
    want.grammar = Math.max(0, target - want.vocab - want.listening);
    const take = {}; let left = 0;
    for (const k of SKILLS) { take[k] = Math.min(pools[k].length, want[k]); left += want[k] - take[k]; }
    for (const k of ['grammar', 'vocab', 'listening']) { const add = Math.max(0, Math.min(left, pools[k].length - take[k])); take[k] += add; left -= add; }
    const fresh = {}, have = new Set();
    for (const k of SKILLS) { fresh[k] = pools[k].slice(0, take[k]); for (const i of fresh[k]) have.add(i.id); }
    for (const i of unseen) if (tried.has(i.id) && !have.has(i.id) && fresh[i.skill]) fresh[i.skill].push(i);

    const phases = [
      {key: 'review', name: '热身', items: review},
      {key: 'vocab', name: '单词', items: fresh.vocab},
      {key: 'grammar', name: '文法', items: fresh.grammar},
      {key: 'listening', name: '听力', items: fresh.listening},
    ].filter(p => p.items.length);
    const picked = fresh.vocab.length + fresh.grammar.length + fresh.listening.length;
    return {phases, total: phases.reduce((n, p) => n + p.items.length, 0), moreNew: unseen.length - picked};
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
  // 判分前先统一写法：全角半角、片假名折成平假名、去掉空格和标点。
  const norm = s => String(s).normalize('NFKC').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[\s。．.、,，！!？?「」]/g, '');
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
      if (it.skill === 'listening' && (!str(it.audio) || !str(it.script))) errs.push(`${w}：听力题要有 audio（念出来的文字）和 script（答完后显示的原文）`);
      if (it.type === 'input') {
        if (!Array.isArray(it.accept) || !it.accept.length) errs.push(`${w}：输入题要有 accept`);
        else if (!it.accept.some(a => norm(a) === norm(it.answer))) errs.push(`${w}：answer 不在 accept 里`);
      }
    }
    return errs;
  }

  /* ---------- 对照计划 ----------
     计划只按词汇量算，因为只有词汇量有公开的各级估算数字可以对照。
     plan = {start, baselineWords, milestones: [{name, date, words}]}，words 是累计词汇量。 */
  const LEARNED_AT = 7;   // 一个词的所有题都隔 7 天以上还答对，才算学会

  // 一个词可能有好几道题（读法、意思、听写），按词来数，不按题数。
  function wordStats(items, state) {
    const words = new Map();
    for (const it of items) if (it.skill === 'vocab') { const k = it.word || it.q; if (!words.has(k)) words.set(k, []); words.get(k).push(it); }
    let learned = 0, started = 0;
    for (const list of words.values()) {
      if (list.some(i => state.has(i.id))) started++;
      if (list.every(i => { const s = state.get(i.id); return s && s.interval >= LEARNED_AT; })) learned++;
    }
    return {collected: words.size, started, learned};
  }
  function planPoints(plan) {
    return [{date: plan.start, words: plan.baselineWords}].concat(plan.milestones.map(m => ({date: m.date, words: m.words})));
  }
  // 计划线：各个里程碑之间按直线走。
  function planValue(plan, day) {
    const pts = planPoints(plan);
    if (day <= pts[0].date) return pts[0].words;
    for (let i = 1; i < pts.length; i++) {
      if (day <= pts[i].date) {
        const span = dayDiff(pts[i - 1].date, pts[i].date) || 1;
        return pts[i - 1].words + (pts[i].words - pts[i - 1].words) * dayDiff(pts[i - 1].date, day) / span;
      }
    }
    return pts[pts.length - 1].words;
  }
  // 计划线在哪一天到达这个数。
  function planDayFor(plan, value) {
    const pts = planPoints(plan);
    if (value <= pts[0].words) return pts[0].date;
    for (let i = 1; i < pts.length; i++) {
      if (value <= pts[i].words) {
        const span = dayDiff(pts[i - 1].date, pts[i].date);
        return addDays(pts[i - 1].date, Math.round(span * (value - pts[i - 1].words) / ((pts[i].words - pts[i - 1].words) || 1)));
      }
    }
    return pts[pts.length - 1].date;
  }
  // value 是现在的累计数。days 为正是超前几天，为负是落后几天。
  function planStatus(plan, value, today) {
    const next = plan.milestones.find(m => m.date >= today) || plan.milestones[plan.milestones.length - 1];
    const daysLeft = Math.max(1, dayDiff(today, next.date));
    return {
      target: Math.round(planValue(plan, today)),
      days: dayDiff(today, planDayFor(plan, value)),
      next, daysLeft,
      gap: Math.max(0, next.words - value),
      perDay: Math.max(0, next.words - value) / daysLeft,
    };
  }

  // 页面上「对照计划」要用的全部数字。w 是 wordStats 的结果。
  // 学会要一周才能确认，所以拿七天前的计划数来比；开始后的头七天不判。
  // enoughUntil：题库里现有的词，按计划能用到哪一天；poolShort 表示已经不够用了。
  function planReport(plan, w, today) {
    const collected = plan.baselineWords + w.collected, learned = plan.baselineWords + w.learned;
    const lagDay = addDays(today, -LEARNED_AT);
    const st = planStatus(plan, learned, today);
    const enoughUntil = planDayFor(plan, collected);
    return {
      collected, learned, targetToday: st.target,
      days: lagDay < plan.start ? 0 : dayDiff(lagDay, planDayFor(plan, learned)),
      warmup: lagDay < plan.start,
      enoughUntil, poolShort: enoughUntil < today,
      next: st.next, daysLeft: st.daysLeft, gap: st.gap, perDay: st.perDay,
    };
  }

  return {LEARNED_AT, wordStats, planValue, planDayFor, planStatus, planReport,
          INTERVALS, MATURE, LEVELS, localDay, addDays, dayDiff, nextInterval, replay, itemMastery, levelOf, levelProgress,
          pointStats, focusOrder, buildPlan, sessionState, streak, norm, checkAnswer, seededShuffle, mergePacks, validateContent};
});
