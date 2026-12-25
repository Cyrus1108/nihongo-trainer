// 学习时长估算（CYR-69 第一阶段）测试：node --test tests/study-time.test.mjs
// 只用合成记录，不读 progress/ 也不读题库。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)('../app/core.js');
const { studyTime, STUDY_GAP } = Core;

const T0 = 1765584000000;   // 合成的起点，只当数字用（studyTime 不拿 t 去对 d）
let seq = 0;
const rec = (d, t, extra = {}) => Object.assign({item: `i${++seq}`, d, ok: true, t}, extra);
const zeroDay = d => ({d, totalMs: 0, placeMs: 0, drillMs: 0, otherMs: 0});
const dayOf = (res, d) => res.days.find(x => x.d === d);
const deepFreeze = o => { if (o && typeof o === 'object') { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };

test('导出：Node 和浏览器都能拿到 studyTime，常量是两分钟', () => {
  assert.equal(typeof studyTime, 'function');
  assert.equal(STUDY_GAP, 120000);
  const ctx = {self: {}};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'app', 'core.js'), 'utf8'), ctx);
  assert.equal(typeof ctx.self.Core.studyTime, 'function');
  const r = ctx.self.Core.studyTime([rec('2026-12-13', T0), rec('2026-12-13', T0 + 5000)], '2026-12-13');
  assert.equal(r.todayMs, 5000);
});

test('空记录、只有一条、非数组：全是 0，形状照旧', () => {
  for (const log of [[], undefined, null, 'x', {}, [rec('2026-12-13', T0)]]) {
    const r = studyTime(log, '2026-12-13');
    assert.equal(r.todayMs, 0); assert.equal(r.weekMs, 0);
    assert.deepEqual(r.days.map(x => x.d), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
    assert.deepEqual(r.days, r.days.map(x => zeroDay(x.d)));
    assert.deepEqual(r.weeks, [{start: '2026-11-16', totalMs: 0}, {start: '2026-11-23', totalMs: 0}, {start: '2026-11-30', totalMs: 0}, {start: '2026-12-07', totalMs: 0}]);
  }
});

test('边界：差 0 和差 120000 都算，120001 不算，负的不会出现（整理后有序）', () => {
  const d = '2026-12-13';
  const log = [rec(d, T0), rec(d, T0), rec(d, T0 + 120000), rec(d, T0 + 240001), rec(d, T0 + 240002)];
  const r = studyTime(log, d);
  // 0 + 120000 + (120001 不算) + 1
  assert.equal(r.todayMs, 120001);
  assert.equal(dayOf(r, d).otherMs, 120001);
});

test('第一条、跨日不算；不另加 ms', () => {
  const log = [
    rec('2026-12-12', T0, {ms: 99999}),
    rec('2026-12-12', T0 + 30000, {ms: 99999}),
    rec('2026-12-13', T0 + 60000, {ms: 99999}),   // 跨日：和前一条只差 30 秒也不算
    rec('2026-12-13', T0 + 70000, {ms: 99999}),
  ];
  const r = studyTime(log, '2026-12-13');
  assert.equal(dayOf(r, '2026-12-12').totalMs, 30000);
  assert.equal(r.todayMs, 10000);
});

test('分类：区间归后一条；place===1 优先，其次 drill===1，其余（含 drill:2、place:true）记其他', () => {
  const d = '2026-12-13';
  const log = [
    rec(d, T0, {place: 1}),                  // 第一条：不算
    rec(d, T0 + 1000, {place: 1, drill: 1}), // 1000 → 摸底
    rec(d, T0 + 3000, {drill: 1}),           // 2000 → 加练
    rec(d, T0 + 7000),                       // 4000 → 其他
    rec(d, T0 + 15000, {place: 1}),          // 8000 → 摸底（前一条是其他，归后一条）
    rec(d, T0 + 31000, {drill: 2}),          // 16000 → 其他（不是 1）
    rec(d, T0 + 63000, {place: true}),       // 32000 → 其他（不是 1）
    rec(d, T0 + 63100, {drill: 1, place: 0}),// 100 → 加练
  ];
  const r = studyTime(log, d);
  assert.deepEqual(dayOf(r, d), {d, totalMs: 63100, placeMs: 9000, drillMs: 2100, otherMs: 52000});
});

test('乱序和重复：先过 tidyLog，结果与有序、去重后的相同', () => {
  const d = '2026-12-13';
  const a = rec(d, T0), b = rec(d, T0 + 40000, {drill: 1}), c = rec(d, T0 + 50000), e = rec('2026-12-12', T0 + 1000), f = rec('2026-12-12', T0 + 61000);
  const sorted = studyTime([e, f, a, b, c], d);
  const shuffled = studyTime([c, a, f, b, e, {...b}, {...a}], d);   // 重复：同一 t 同一 item
  assert.deepEqual(shuffled, sorted);
  assert.equal(sorted.todayMs, 50000);
  assert.equal(dayOf(sorted, d).drillMs, 40000);
  assert.equal(dayOf(sorted, '2026-12-12').totalMs, 60000);
});

test('不同题同一刻：差 0，算进去但是 0', () => {
  const d = '2026-12-13';
  const r = studyTime([rec(d, T0), rec(d, T0 + 10), rec(d, T0 + 10, {drill: 1})], d);
  assert.equal(r.todayMs, 10);
});

test('非法记录丢掉：不让它隔开前后两条', () => {
  const d = '2026-12-13';
  const log = [rec(d, T0), null, 5, [], {item: '', d, ok: true, t: T0 + 1}, {item: 'x', d: '2026-02-30', ok: true, t: T0 + 2},
    {item: 'x', d, ok: 'yes', t: T0 + 3}, {item: 'x', d, ok: true, t: NaN}, {item: 'x', d, ok: true, t: '1'}, rec(d, T0 + 20000)];
  assert.equal(studyTime(log, d).todayMs, 20000);
});

test('未来的记录不算，也不隔开今天的', () => {
  const d = '2026-12-13';
  const log = [rec(d, T0), rec('2026-12-14', T0 + 1000), rec('2027-01-01', T0 + 2000), rec(d, T0 + 30000)];
  const r = studyTime(log, d);
  assert.equal(r.todayMs, 30000);
  assert.equal(r.days.at(-1).d, d);
});

test('today 不合法：返回全 0 和空数组，不抛错', () => {
  for (const t of [undefined, null, '', '2026-13-01', '2026-02-29', '2026/12/13', 20261213, '2026-12-1']) {
    assert.deepEqual(studyTime([rec('2026-12-13', T0), rec('2026-12-13', T0 + 1)], t), {todayMs: 0, weekMs: 0, days: [], weeks: []});
  }
});

test('今天是周一：本周只有今天，前三周各 7 天', () => {
  const today = '2026-12-14';   // 周一
  const log = [];
  const put = (d, ms) => { log.push(rec(d, T0 + log.length * 1e7), rec(d, T0 + log.length * 1e7 + ms)); };
  put('2026-11-23', 1000);   // 前三周的周一
  put('2026-11-22', 7);      // 更早一周的周日：不在 weeks 里
  put('2026-11-29', 2000);   // 前三周的周日
  put('2026-12-07', 4000);
  put('2026-12-13', 8000);   // 上周日
  put('2026-12-14', 16000);  // 今天
  const r = studyTime(log, today);
  assert.deepEqual(r.weeks, [{start: '2026-11-23', totalMs: 3000}, {start: '2026-11-30', totalMs: 0}, {start: '2026-12-07', totalMs: 12000}, {start: '2026-12-14', totalMs: 16000}]);
  assert.equal(r.weekMs, 16000);
  assert.equal(r.todayMs, 16000);
  assert.deepEqual(r.days.map(x => x.d), ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
  assert.equal(r.days.reduce((s, x) => s + x.totalMs, 0), 8000 + 16000);
});

test('今天是周日：本周就是近 7 天', () => {
  const today = '2026-12-13';
  const log = [rec('2026-12-07', T0), rec('2026-12-07', T0 + 500), rec('2026-12-13', T0 + 1e7), rec('2026-12-13', T0 + 1e7 + 700)];
  const r = studyTime(log, today);
  assert.equal(r.weeks[3].start, '2026-12-07');
  assert.equal(r.weekMs, 1200);
  assert.equal(r.weekMs, r.days.reduce((s, x) => s + x.totalMs, 0));
});

test('跨月：12-01（周二）往回 7 天落到 11 月', () => {
  const r = studyTime([rec('2026-11-25', T0), rec('2026-11-25', T0 + 900)], '2026-12-01');
  assert.deepEqual(r.days.map(x => x.d), ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01']);
  assert.equal(r.days[0].totalMs, 900);
  assert.deepEqual(r.weeks.map(w => w.start), ['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
  assert.equal(r.weeks[2].totalMs, 900);
  assert.equal(r.weekMs, 0);
});

test('跨年：2027-01-01（周五）的周一在 2026 年；闰年 2028-03-01', () => {
  const log = [rec('2026-12-28', T0), rec('2026-12-28', T0 + 300), rec('2027-01-01', T0 + 1e7), rec('2027-01-01', T0 + 1e7 + 400)];
  const r = studyTime(log, '2027-01-01');
  assert.deepEqual(r.days.map(x => x.d), ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
  assert.deepEqual(r.weeks.map(w => w.start), ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
  assert.equal(r.weekMs, 700);
  assert.equal(r.todayMs, 400);
  const leap = studyTime([], '2028-03-01');   // 周三
  assert.deepEqual(leap.days.map(x => x.d).slice(-3), ['2028-02-28', '2028-02-29', '2028-03-01']);
  assert.equal(leap.weeks[3].start, '2028-02-28');
});

test('不改输入：冻结的记录也能算，算完数组和对象原样', () => {
  const d = '2026-12-13';
  const log = [rec(d, T0 + 5000, {drill: 1}), rec(d, T0), rec(d, T0 + 5000, {drill: 1}), null];
  log[2].item = log[0].item;   // 做一对重复
  const before = JSON.stringify(log);
  deepFreeze(log);
  const r1 = studyTime(log, d), r2 = studyTime(log, d);
  assert.equal(JSON.stringify(log), before);
  assert.deepEqual(r1, r2);
  assert.equal(r1.todayMs, 5000);
});

// 另写一份直白的算法，随机记录对拍：守恒（三类之和 = 合计；本周 = 本周各天之和）和逐日的数
function naive(log, today) {
  const ok = r => r && typeof r === 'object' && !Array.isArray(r) && typeof r.item === 'string' && r.item && typeof r.ok === 'boolean' &&
    typeof r.t === 'number' && Number.isFinite(r.t) && typeof r.d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.d);
  // 和 tidyLog 一样：先去重（留先出现的，未来的也参与去重），再丢掉日期比今天晚的
  const seen = new Set(), rows = [];
  log.forEach((r, i) => { if (!ok(r)) return; const k = Math.trunc(r.t) + '|' + r.item; if (seen.has(k)) return; seen.add(k); if (r.d <= today) rows.push({r, i}); });
  rows.sort((a, b) => (a.r.d < b.r.d ? -1 : a.r.d > b.r.d ? 1 : a.r.t - b.r.t || a.i - b.i));
  const by = {};
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1].r, b = rows[i].r, g = b.t - a.t;
    if (a.d !== b.d || g < 0 || g > 120000) continue;
    const x = by[b.d] || (by[b.d] = {p: 0, dr: 0, o: 0});
    if (b.place === 1) x.p += g; else if (b.drill === 1) x.dr += g; else x.o += g;
  }
  return by;
}

test('随机对拍：守恒、逐日一致、本周等于各天之和', () => {
  let s = 12345;
  const rnd = n => { s = (s * 1103515245 + 12345) % 2147483648; return s % n; };
  const days = ['2026-11-20', '2026-11-30', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-10', '2026-12-12', '2026-12-13', '2026-12-14'];
  for (let round = 0; round < 200; round++) {
    const log = [];
    const n = rnd(60);
    for (let i = 0; i < n; i++) {
      const extra = {};
      const k = rnd(6);
      if (k === 0) extra.place = 1; else if (k === 1) extra.drill = 1; else if (k === 2) { extra.place = 1; extra.drill = 1; } else if (k === 3) extra.drill = 2;
      log.push({item: 'q' + rnd(8), d: days[rnd(days.length)], ok: rnd(2) === 0, t: T0 + rnd(10) * 60000 + rnd(3) * 1000, ...extra});
      if (rnd(20) === 0) log.push(null);
    }
    const today = '2026-12-13';
    const r = studyTime(log, today), ref = naive(log, today);
    for (const x of r.days) {
      assert.equal(x.totalMs, x.placeMs + x.drillMs + x.otherMs);
      const e = ref[x.d] || {p: 0, dr: 0, o: 0};
      assert.deepEqual([x.placeMs, x.drillMs, x.otherMs], [e.p, e.dr, e.o], `round ${round} day ${x.d}`);
    }
    assert.equal(r.weekMs, r.days.filter(x => x.d >= '2026-12-07').reduce((a, x) => a + x.totalMs, 0));
    assert.equal(r.todayMs, r.days[6].totalMs);
    for (const w of r.weeks) {
      let sum = 0;
      for (const [d, e] of Object.entries(ref)) if (d >= w.start && d <= Core.addDays(w.start, 6)) sum += e.p + e.dr + e.o;
      assert.equal(w.totalMs, sum, `round ${round} week ${w.start}`);
    }
  }
});
