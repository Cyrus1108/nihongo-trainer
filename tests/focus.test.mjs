// 专注范围核心逻辑测试：node --test tests/focus.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)('../app/core.js');

const mk = (id, point, skill = 'grammar', extra = {}) =>
  Object.assign({id, points: [point], skill, mode: 'recog', type: 'choice', q: id, options: ['a', 'b'], answer: 'a', why: 'w', src: 's'}, extra);
const word3 = (w, point) => [
  mk(`${w}-p`, point, 'vocab', {word: w, probe: 1}),
  mk(`${w}-c`, point, 'vocab', {word: w, covered: 1}),
  mk(`${w}-m`, point, 'vocab', {word: w}),
];
const rx = (d, item, ok, more = {}) => Object.assign({t: 1e12, d, item, ok, ans: ok ? 'a' : 'b', ms: 3000}, more);
const ids = p => p.phases.flatMap(ph => ph.items.map(i => i.id));
const planSig = p => p.phases.map(ph => `${ph.key}:${ph.items.map(i => i.id).join(',')}`).join('|');

const D1 = '2026-11-10', D2 = '2026-11-11', D3 = '2026-11-12', D4 = '2026-11-13', D5 = '2026-11-14', D6 = '2026-11-15', D7 = '2026-11-16';
const baseCfg = (engine = {}) => ({
  newPerDay: 20, reviewCap: 100, focus: 3,
  share: {vocab: 0.5, listening: 0.2},
  engine: Object.assign({weak: true, drill: 'schedule', drillSize: 10, placement: true, probeWait: true, firstGap: 3}, engine),
});

test('focusPickOn 开关默认关，只有写 true 才开；buildFocus 本身不看这个开关', () => {
  assert.equal(Core.focusPickOn(null), false);
  assert.equal(Core.focusPickOn({}), false);
  assert.equal(Core.focusPickOn({focusPick: false}), false);
  assert.equal(Core.focusPickOn({focusPick: 1}), false);
  assert.equal(Core.focusPickOn({focusPick: true}), true);
  const items = [mk('g1', 'p1'), mk('g2', 'p1')];
  const g = Core.buildFocus(items, [], D1, baseCfg({focusPick: false}), {points: ['p1'], size: 10});
  assert.deepEqual(ids(g), ['g1', 'g2']);
});

test('lesson 字段校验：允许非空字符串，拒绝空字符串和非字符串；mergePacks 保留 lesson', () => {
  const mkPack = lesson => ({
    pack: 'p',
    points: [Object.assign({id: 'p1', name: '点1', group: '组1', level: 'N4'}, lesson === undefined ? {} : {lesson})],
    items: [mk('i1', 'p1')],
  });
  assert.deepEqual(Core.validateContent([mkPack(undefined)]), []);
  assert.deepEqual(Core.validateContent([mkPack('第33课')]), []);
  assert.ok(Core.validateContent([mkPack('')]).some(e => e.includes('lesson')));
  assert.ok(Core.validateContent([mkPack('   ')]).some(e => e.includes('lesson')));
  assert.ok(Core.validateContent([mkPack(33)]).some(e => e.includes('lesson')));
  const merged = Core.mergePacks([mkPack('第33课')]);
  assert.equal(merged.points[0].lesson, '第33课');
});

test('focusCatalog：按课、级别（N5->N4->N3）、分组归类；同名分组跨级别合并；只讲不出题的知识点不列', () => {
  const points = [
    {id: 'p3', name: 'N3点', group: 'TRY N3 第7课', lesson: 'TRY N3 第7课', level: 'N3'},
    {id: 'p5v', name: '动词N5', group: '动词变化', level: 'N5'},
    {id: 'p4v', name: '动词N4', group: '动词变化', level: 'N4'},
    {id: 'p33', name: '第33课点', group: '第33课', lesson: '第33课', level: 'N4'},
    {id: 'k-date', name: '日期的念法', group: '数字和日期', level: 'N5'},
  ];
  const items = [mk('i1', 'p3'), mk('i2', 'p5v'), mk('i3', 'p4v'), mk('i4', 'p33')];
  const cat = Core.focusCatalog(points, items);
  assert.deepEqual(cat.lessons.map(l => [l.name, l.points]), [['TRY N3 第7课', ['p3']], ['第33课', ['p33']]]);
  assert.deepEqual(cat.levels.map(l => [l.name, l.points]), [['N5', ['p5v']], ['N4', ['p4v', 'p33']], ['N3', ['p3']]]);
  assert.deepEqual(cat.groups.map(g => [g.name, g.points.map(p => p.id)]), [
    ['TRY N3 第7课', ['p3']],
    ['动词变化', ['p5v', 'p4v']],
    ['第33课', ['p33']],
  ]);
  assert.ok(!cat.pointIds.includes('k-date'));
});

test('不给范围或给空范围一道不出', () => {
  const items = [mk('g1', 'p1'), mk('g2', 'p2')];
  const cfg = baseCfg();
  for (const opts of [undefined, {}, {points: []}, {points: new Set()}, {points: ['not-exist']}]) {
    const g = Core.buildFocus(items, [], D1, cfg, opts);
    assert.equal(g.total, 0);
    assert.deepEqual(g.phases, []);
    assert.deepEqual(g.kinds, {});
    assert.deepEqual(g.tiers, [0, 0, 0, 0]);
  }
});

test('四档先后、每一档的记录标记、档内排序（上次错/弱项/难题/lapses）', () => {
  // 同一技能（grammar）下放满四档，验证顺序与 kinds
  const items = [
    mk('t4-hi', 'pS'),  // 第四档：间隔大（7天），没错过
    mk('t4-lo', 'pS'),  // 第四档：间隔小（3天），没错过
    mk('t3-a', 'pS'),   // 第三档：新题1
    mk('t3-b', 'pS'),   // 第三档：新题2
    mk('t2-low', 'pS'), // 第二档：没到期，错过1次
    mk('t2-hi', 'pW'),  // 第二档：没到期，反复错（难题 + 弱项 + 更多 lapses）
    mk('t1-ok', 'pS'),  // 第一档：今天到期，上次答对
    mk('t1-ng', 'pW'),  // 第一档：今天到期，上次答错
  ];
  let t = 1e12;
  const add = (arr, d, id, ok) => arr.push(rx(d, id, ok, {t: t += 1000}));
  const log = [];
  // D1..D5 制造 pW 弱项与 t2-hi 难题；today = D6 (2026-11-15)
  // t1-ok: D2 对(firstGap=3 -> due D5 <= D6) -> 第一档，上次对
  add(log, D2, 't1-ok', true);
  // t1-ng: D4 对 -> D5 错(interval=0, due D6 <= D6) + 同天重做对 -> 第一档，上次错
  add(log, D4, 't1-ng', true);
  add(log, D5, 't1-ng', false);
  add(log, D5, 't1-ng', true);
  // t2-low: D2 错(lapses=1) -> D3 对(1->D4) -> D4 对(3->D7 > D6) -> 第二档，1次lapse
  add(log, D2, 't2-low', false);
  add(log, D3, 't2-low', true);
  add(log, D4, 't2-low', true);
  // t2-hi: D1 对 -> D2 错(l1) -> D3 对 -> D4 错(l2) -> D5 错(l3) -> D5? 不，要今天没到期：改为早几天
  // 改到 D1 之前让今天(D7)没到期：用 today = D7 (2026-11-16)
  const log2 = [];
  t = 1e12;
  // 让 t1-ok 到期(D4对 firstGap=3 -> due D7)，上次对
  add(log2, D4, 't1-ok', true);
  // 让 t1-ng 到期(D6错 -> due D7，同天重做对)，上次错
  add(log2, D5, 't1-ng', true);
  add(log2, D6, 't1-ng', false);
  add(log2, D6, 't1-ng', true);
  // 让 t2-low 没到期(D3错 -> D4对(1->D5) -> D5对(3->2026-11-17 > D7))，lapses=1
  add(log2, D3, 't2-low', false);
  add(log2, D4, 't2-low', true);
  add(log2, D5, 't2-low', true);
  // 让 t2-hi 没到期且 lapses=3 + leech：
  // 2026-11-01 对 -> 11-02 错(l1) -> 11-03 对 -> 11-04 错(l2) -> 11-05 对 -> 11-06 错(l3) -> 11-14 对(1->11-15) -> 11-15 对(3->11-18 > D7)
  add(log2, '2026-11-01', 't2-hi', true);
  add(log2, '2026-11-02', 't2-hi', false);
  add(log2, '2026-11-03', 't2-hi', true);
  add(log2, '2026-11-04', 't2-hi', false);
  add(log2, '2026-11-05', 't2-hi', true);
  add(log2, '2026-11-06', 't2-hi', false);
  add(log2, '2026-11-14', 't2-hi', true);
  add(log2, '2026-11-15', 't2-hi', true);
  // t4-hi: D2 对(3->D5) -> D5 对(7->2026-11-21 > D7)，interval=7，从未错
  add(log2, D2, 't4-hi', true);
  add(log2, D5, 't4-hi', true);
  // t4-lo: D5 对(3->2026-11-17 > D7)，interval=3，从未错
  add(log2, D5, 't4-lo', true);

  const g = Core.buildFocus(items, log2, D7, baseCfg(), {points: ['pS', 'pW'], size: 20});
  assert.deepEqual(ids(g), ['t1-ng', 't1-ok', 't2-hi', 't2-low', 't3-a', 't3-b', 't4-lo', 't4-hi']);
  assert.deepEqual(g.tiers, [2, 2, 2, 2]);
  assert.equal(g.kinds['t1-ng'], 'normal');
  assert.equal(g.kinds['t1-ok'], 'normal');
  assert.equal(g.kinds['t2-hi'], 'drill');
  assert.equal(g.kinds['t2-low'], 'drill');
  assert.equal(g.kinds['t3-a'], 'normal');
  assert.equal(g.kinds['t3-b'], 'normal');
  assert.equal(g.kinds['t4-lo'], 'drill');
  assert.equal(g.kinds['t4-hi'], 'drill');

  // 截取前 3 道：先按四档截，只拿到 t1-ng, t1-ok, t2-hi
  const g3 = Core.buildFocus(items, log2, D7, baseCfg(), {points: ['pS', 'pW'], size: 3});
  assert.deepEqual(ids(g3), ['t1-ng', 't1-ok', 't2-hi']);
  assert.equal(g3.total, 3);
});

test('截取后再按技能分阶段（vocab -> grammar -> listening），阶段内保持档的先后', () => {
  const items = [
    mk('l-new', 'p1', 'listening', {audio: 'a', script: 's'}),
    mk('g-new', 'p1', 'grammar'),
    mk('v-new', 'p1', 'vocab'),
    mk('l-due', 'p1', 'listening', {audio: 'a', script: 's'}),
    mk('g-due', 'p1', 'grammar'),
    mk('v-t2', 'p1', 'vocab'),
  ];
  let t = 1e12;
  const log = [
    rx(D1, 'l-due', false, {t: t += 1000}),  // D2 到期 -> Tier 1
    rx(D1, 'g-due', true, {t: t += 1000}),   // D4 到期 (firstGap=3) -> today=D4 时 Tier 1
    rx(D1, 'v-t2', false, {t: t += 1000}),   // D2 对(1->D3) -> D3 对(3->D6 > D4) -> Tier 2
    rx(D2, 'v-t2', true, {t: t += 1000}),
    rx(D3, 'v-t2', true, {t: t += 1000}),
  ];
  // 全部 6 题在四档里顺序是：[l-due(T1), g-due(T1), v-t2(T2), l-new(T3), g-new(T3), v-new(T3)]
  // 截取前 5 道：丢掉 v-new，剩下 l-due, g-due, v-t2, l-new, g-new
  // 再按 SKILLS 分阶段：vocab([v-t2]) -> grammar([g-due, g-new]) -> listening([l-due, l-new])
  const g = Core.buildFocus(items, log, D4, baseCfg(), {points: ['p1'], size: 5});
  assert.deepEqual(g.phases.map(p => [p.key, p.items.map(i => i.id)]), [
    ['vocab', ['v-t2']],
    ['grammar', ['g-due', 'g-new']],
    ['listening', ['l-due', 'l-new']],
  ]);
});

test('摸底规则：没摸底的词只出摸底题且记 place；认得的词 covered 不出；probeWait 等着的摸底题不出', () => {
  const items = [
    ...word3('猫', 'pV'),   // 没摸过底
    ...word3('犬', 'pV'),   // 摸底答对（认得）
    ...word3('鳥', 'pV'),   // 摸底答错（probeWait 等着：别的题还没学）
    ...word3('魚', 'pV'),   // 摸底答错，且别的题昨天学过 -> 今天摸底题已到期，不再等
  ];
  let t = 1e12;
  const log = [
    rx(D1, '犬-p', true, {place: 1, t: t += 1000}),
    rx(D1, '鳥-p', false, {place: 1, t: t += 1000}),
    rx(D1, '魚-p', false, {place: 1, t: t += 1000}),
    rx(D2, '魚-m', true, {t: t += 1000}),   // D2 学了魚-m，魚-p 在 D3 到期
  ];
  const g = Core.buildFocus(items, log, D3, baseCfg({placement: true, probeWait: true}), {points: ['pV'], size: 50});
  const got = ids(g);
  // 猫：只出 猫-p（place），猫-c、猫-m 不出
  assert.ok(got.includes('猫-p'));
  assert.equal(g.kinds['猫-p'], 'place');
  assert.ok(!got.includes('猫-c') && !got.includes('猫-m'));
  // 犬：犬-c (covered) 不出；犬-p (not due, Tier 4, drill)；犬-m (Tier 3, normal)
  assert.ok(!got.includes('犬-c'));
  assert.equal(g.kinds['犬-m'], 'normal');
  assert.equal(g.kinds['犬-p'], 'drill');
  // 鳥：鳥-p 在 probeWait 里等着（due === null）-> 不出；鳥-c 和 鳥-m 可作为新题出
  assert.ok(!got.includes('鳥-p'));
  assert.ok(got.includes('鳥-c') && got.includes('鳥-m'));
  // 魚：魚-p 已到期（D3）-> Tier 1 normal；魚-c 新题 normal；魚-m 没到期（firstGap=3 -> D5）Tier 4 drill
  assert.equal(g.kinds['魚-p'], 'normal');
  assert.equal(g.kinds['魚-c'], 'normal');
  assert.equal(g.kinds['魚-m'], 'drill');
  // 魚-p 在 Tier 1，排在 Tier 3 的 猫-p 前面
  assert.ok(got.indexOf('魚-p') < got.indexOf('猫-p'));
});

test('摸底认得词的其余题在 placeOpen 日期前可作为专注新题提前出', () => {
  const items = word3('犬', 'pV');
  const log = [rx(D1, '犬-p', true, {place: 1})];
  const g = Core.buildFocus(items, log, D2, baseCfg({placement: true}), {points: ['pV'], size: 10});
  assert.ok(ids(g).includes('犬-m'));
  assert.equal(g.kinds['犬-m'], 'normal');
  assert.ok(!ids(g).includes('犬-c'));
});

test('今天已经答过的题（普通、加练、摸底）一律不再出', () => {
  const items = [mk('g1', 'p1'), mk('g2', 'p1'), mk('g3', 'p1'), mk('g4', 'p1'), ...word3('猫', 'p1')];
  let t = 1e12;
  const log = [
    rx(D1, 'g2', true, {t: t += 1000}),
    rx(D2, 'g1', true, {t: t += 1000}),                  // 今天普通答过
    rx(D2, 'g2', true, {drill: 1, t: t += 1000}),        // 今天加练答过
    rx(D2, '猫-p', true, {place: 1, t: t += 1000}),      // 今天摸底答过（且认得 -> 猫-c 也 hidden）
  ];
  const g = Core.buildFocus(items, log, D2, baseCfg(), {points: ['p1'], size: 50});
  const got = ids(g);
  assert.ok(!got.includes('g1'));
  assert.ok(!got.includes('g2'));
  assert.ok(!got.includes('猫-p'));
  assert.ok(!got.includes('猫-c'));
  assert.ok(got.includes('g3') && got.includes('g4') && got.includes('猫-m'));
});

test('focusState：混合普通/加练/摸底记录；摸底题答错不重问，普通和加练答错排到队尾', () => {
  const items = [mk('g1', 'p1'), mk('g2', 'p1'), ...word3('猫', 'p1')];
  let t = 1e12;
  const log = [
    rx(D1, 'g2', true, {t: t += 1000}),   // D1 对(firstGap=3 -> D4)，D2 时没到期 -> Tier 4 drill
  ];
  const g = Core.buildFocus(items, log, D2, baseCfg(), {points: ['p1'], size: 10});
  assert.equal(g.kinds['猫-p'], 'place');
  assert.equal(g.kinds['g1'], 'normal');
  assert.equal(g.kinds['g2'], 'drill');

  // 摸底题 猫-p 答错 -> 直接过，不重问
  log.push(rx(D2, '猫-p', false, {place: 1, t: t += 1000}));
  let fs = Core.focusState(g, log, D2);
  assert.equal(fs.cleared, 1);
  assert.equal(fs.phases[0].queue.length, 0);
  assert.equal(fs.placeUnknown, 1);
  assert.deepEqual(fs.wrongItems, ['猫-p']);

  // 普通题 g1 答错 -> 排到 grammar 阶段队尾
  log.push(rx(D2, 'g1', false, {t: t += 1000}));
  fs = Core.focusState(g, log, D2);
  assert.equal(fs.cleared, 1);
  assert.deepEqual(fs.phases[1].queue.map(i => i.id), ['g2', 'g1']);

  // 加练题 g2 答对，g1 重做答对 -> 全组完成
  log.push(rx(D2, 'g2', true, {drill: 1, t: t += 1000}));
  log.push(rx(D2, 'g1', true, {t: t += 1000}));
  fs = Core.focusState(g, log, D2);
  assert.equal(fs.done, true);
  assert.equal(fs.cleared, 3);
  assert.equal(fs.distinct, 3);
  assert.equal(fs.firstOk, 1);
  assert.deepEqual(fs.wrongItems, ['猫-p', 'g1']);
});

test('做完一组专注后今天课表（题目集合与先后）不变，且课表里已做的算做过；新题答过后第二天不再当新题出', () => {
  // 场景：今天的课表包含到期的复习题（d1, d2）和计划内的新题（n1, n2）；另有一道没到期的题（m1 -> drill）和未摸底词（猫-p -> place）
  const items = [
    mk('d1', 'p1'), mk('d2', 'p1'),
    mk('m1', 'p1'),
    mk('n1', 'p1'), mk('n2', 'p1'), mk('n3', 'p1'),
    ...word3('猫', 'p1'),
  ];
  let t = 1e12;
  const log = [
    rx(D1, 'd1', false, {t: t += 1000}),  // D2 到期，D3 也到期
    rx(D1, 'd2', false, {t: t += 1000}),
    rx(D2, 'm1', true, {t: t += 1000}),   // firstGap=3 -> D5 到期（D3 没到期 -> drill）
  ];
  const cfg = baseCfg({firstGap: 3, oneWord: true, newFirst: 0, placePerDay: 0});
  const day0 = Core.buildPlan(items, log, D3, cfg, 0);
  const sig0 = planSig(day0);

  // 做一组专注：选 p1（会挑出 d1, d2 [normal], n1, n2, n3 [normal], 猫-p [place], m1 [drill]）
  // 这里 newPerDay=20，所以 n1, n2, n3 都在 day0 里
  const fg = Core.buildFocus(items, log, D3, cfg, {points: ['p1'], size: 7});
  const logAfter = log.slice();
  for (const ph of fg.phases) {
    for (const it of ph.items) {
      const k = fg.kinds[it.id];
      const rec = rx(D3, it.id, true, Object.assign({t: t += 1000}, k === 'drill' ? {drill: 1} : k === 'place' ? {place: 1} : {}));
      logAfter.push(rec);
    }
  }
  const day1 = Core.buildPlan(items, logAfter, D3, cfg, 0);
  assert.equal(planSig(day1), sig0, '做完专注后今天课表的题目集合和先后不变');

  const ds = Core.sessionState(day1, logAfter, D3, cfg.engine);
  assert.equal(ds.done, true, '专注里做过的到期题和课表内新题，在课表进度里算做过，不再重问');

  // 第二天（D4）：n1/n2/n3 昨天用普通记录答对（firstGap=3 -> due D6），今天不再当新题出，也不到期
  const dayNext = Core.buildPlan(items, logAfter, D4, cfg, 0);
  const nextIds = ids(dayNext);
  for (const nid of ['n1', 'n2', 'n3']) {
    assert.ok(!nextIds.includes(nid), `${nid} 昨天用普通记录答对后第二天不再当新题出`);
  }
  const stNext = Core.replay(logAfter, D4, cfg.engine, items);
  assert.equal(stNext.get('n1').interval, 3);
  assert.equal(stNext.get('n1').due, D6);
  // m1 用 drill: 1 提前答对，间隔不升级（仍是 3，due 仍是 D5）
  assert.equal(stNext.get('m1').interval, 3);
  assert.equal(stNext.get('m1').due, D5);
});

test('新题不在今天课表里时，普通记录答过后第二天同样进入排程、不再当新题出', () => {
  // newPerDay = 2，只排 n1, n2；p2 的 n3, n4 不在今天课表里
  const items = [mk('n1', 'p1'), mk('n2', 'p1'), mk('n3', 'p2'), mk('n4', 'p2')];
  const cfg = Object.assign(baseCfg({firstGap: 3}), {newPerDay: 2});
  const fg = Core.buildFocus(items, [], D1, cfg, {points: ['p2'], size: 2});
  assert.deepEqual(ids(fg), ['n3', 'n4']);
  assert.equal(fg.kinds['n3'], 'normal');
  assert.equal(fg.kinds['n4'], 'normal');
  // n3 答对(firstGap=3 -> due D4)，n4 答错(due D2)
  const log = [rx(D1, 'n3', true, {t: 1000}), rx(D1, 'n4', false, {t: 2000}), rx(D1, 'n4', true, {t: 3000})];
  const d2 = Core.buildPlan(items, log, D2, cfg, 0);
  const rev = (d2.phases.find(p => p.key === 'review') || {items: []}).items.map(i => i.id);
  const fresh = d2.phases.filter(p => p.key !== 'review').flatMap(p => p.items.map(i => i.id));
  assert.deepEqual(rev, ['n4'], 'n4 昨天答错，今天进复习');
  assert.ok(!fresh.includes('n3') && !fresh.includes('n4'), 'n3 和 n4 第二天都不再当新题出');
  assert.deepEqual(fresh, ['n1', 'n2']);
});

test('按分钟数（opts.minutes）混技能截取与 short 标志', () => {
  const items = [
    ...Array.from({length: 10}, (_, i) => mk(`v${i}`, 'p1', 'vocab')),       // 12s each -> 120s
    ...Array.from({length: 20}, (_, i) => mk(`g${i}`, 'p1', 'grammar')),     // 13s each -> 260s
  ];
  // 5 分钟 = 300s：10 道 vocab (120s) + 13 道 grammar (169s) = 289s (再加 1 道 = 302s > 300s) -> 23 题
  const g5 = Core.buildFocus(items, [], D1, baseCfg(), {points: ['p1'], minutes: 5});
  assert.equal(g5.total, 23);
  assert.equal(g5.short, false);
  // 只有 5 题（60s < 300s）-> short = true
  const gShort = Core.buildFocus(items.slice(0, 5), [], D1, baseCfg(), {points: ['p1'], minutes: 5});
  assert.equal(gShort.total, 5);
  assert.equal(gShort.short, true);
});

test('真实题库：TRY N3 第7课与第18课带 lesson 字段，内容检查通过，k-date 不进 focusCatalog', () => {
  const dir = path.join(ROOT, 'content');
  const packs = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
    const p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    p.pack = p.pack || f.replace(/\.json$/, '');
    return p;
  });
  assert.deepEqual(Core.validateContent(packs), []);
  const m = Core.mergePacks(packs);
  const cat = Core.focusCatalog(m.points, m.items);
  const tryLesson = cat.lessons.find(l => l.name === 'TRY N3 第7课');
  const l18Lesson = cat.lessons.find(l => l.name === '第18课');
  assert.ok(tryLesson && tryLesson.points.length === 10);
  assert.ok(l18Lesson && l18Lesson.points.length === 2);
  assert.ok(!cat.pointIds.includes('k-date'));
});

// ---------- 做完一组专注以后今天的课表（主导定的四条口径，页面自检 fp-day-kept 查的是同样四条）----------
// 1 之前没做的题，除了专注里刚做过的、和专注里做过的单词同一个词的，一道不少，相对先后和阶段不变；
// 2 新出现的题要么是专注里刚做过的，要么是没做过的题（新题或到期复习），后者不超过因为「同一个词」被拿掉的题数；
// 3 还要做的题数不增加；4 之前已经做完的题，之后仍然在课表里、仍然算做完。
const dayView = (items, log, today, cfg) => {
  const plan = Core.buildPlan(items, log, today, cfg, 0);
  const sess = Core.sessionState(plan, log, today, cfg.engine);
  const flat = plan.phases.flatMap(ph => ph.items.map(i => ({id: i.id, key: ph.key, it: i})));
  const remain = sess.phases.flatMap(p => p.queue.map(i => i.id)), rs = new Set(remain);
  return {plan, flat, ids: new Set(flat.map(x => x.id)), remain, rs, done: flat.filter(x => !rs.has(x.id)).map(x => x.id), cleared: sess.cleared};
};
// 照专注挑出来的一组和它的档位写记录（全答对）：普通的不带标记，加练带 drill: 1，摸底带 place: 1
const focusRecs = (g, today, t0) => {
  let t = t0;
  return g.phases.flatMap(ph => ph.items).map(it => rx(today, it.id, true, Object.assign({t: t += 1000}, g.kinds[it.id] === 'drill' ? {drill: 1} : g.kinds[it.id] === 'place' ? {place: 1} : {})));
};
// 「同一个词」的豁免只在 oneWord 开着时给；关着时同一个词的题少了，第 1 条就不过
const dayRules = (b, a, did, items, cfg) => {
  const byId = new Map(items.map(i => [i.id, i]));
  const didIds = new Set(did.map(r => r.item));
  const didWords = new Set([...didIds].map(id => byId.get(id)).filter(it => it.skill === 'vocab').map(Core.wordKey));
  const ow = !!(cfg.engine && cfg.engine.oneWord === true);
  const sameWord = it => ow && it.skill === 'vocab' && didWords.has(Core.wordKey(it));
  const keep0 = b.flat.filter(x => b.rs.has(x.id) && !didIds.has(x.id) && !sameWord(x.it)), keepSet = new Set(keep0.map(x => x.id));
  const added = a.flat.filter(x => !b.ids.has(x.id));
  const droppedSame = b.flat.filter(x => b.rs.has(x.id) && !didIds.has(x.id) && sameWord(x.it) && !a.ids.has(x.id)).map(x => x.id);
  return {
    seq0: keep0.map(x => `${x.key}:${x.id}`), seq1: a.flat.filter(x => keepSet.has(x.id)).map(x => `${x.key}:${x.id}`),
    addedDone: added.filter(x => didIds.has(x.id)).map(x => x.id), addedOther: added.filter(x => !didIds.has(x.id)).map(x => x.id), droppedSame,
    remain: [b.remain.length, a.remain.length], lostDone: b.done.filter(id => !a.ids.has(id) || a.rs.has(id)), cleared: [b.cleared, a.cleared],
  };
};
// 第 1 条一道都没查到就是空查，默认算失败；只有明说「专注把课表剩下的题都做掉了」的场景（empty1）才允许
const assertRules = (r, msg, {empty1 = false} = {}) => {
  if (empty1) assert.deepEqual(r.seq0, [], `${msg}：这个场景课表里没做的题应当都在专注里做掉了`);
  else assert.ok(r.seq0.length > 0, `${msg}：第 1 条至少要查到一道没做过的题，不然是空查`);
  assert.deepEqual(r.seq1, r.seq0, `${msg}：第 1 条，没做过的题一道不少、先后和阶段不变`);
  assert.ok(r.addedOther.length <= r.droppedSame.length, `${msg}：第 2 条，多出的没做过的题 ${r.addedOther} 不超过同一个词拿掉的 ${r.droppedSame}`);
  assert.ok(r.remain[1] <= r.remain[0], `${msg}：第 3 条，还要做的题数 ${r.remain[0]} -> ${r.remain[1]} 不增加`);
  assert.deepEqual(r.lostDone, [], `${msg}：第 4 条，之前做完的仍然算做完`);
  assert.ok(r.cleared[1] >= r.cleared[0], `${msg}：第 4 条，进度数不倒退`);
};
// 新题名额 2 道、一次只开一个知识点（focus: 1），所以 pA 的题先进课表，pB 的新题都在课表外
const smallCfg = (engine = {}, more = {}) => Object.assign({newPerDay: 2, reviewCap: 100, focus: 1, share: {vocab: 0, listening: 0}, engine: Object.assign({firstGap: 3, newFirst: 0}, engine)}, more);

test('专注做了今天课表以外的新题：课表只多出这些做过的题，没做过的题先后不变，还要做的题数不增加', () => {
  const items = [mk('d1', 'pA'), mk('n1', 'pA'), mk('n2', 'pA'), mk('n3', 'pA'), mk('m1', 'pB'), mk('m2', 'pB'), mk('m3', 'pB')];
  const log = [rx(D1, 'd1', false, {t: 1000})];   // d1 今天（D2）到期
  for (const ow of [false, true]) {
    const cfg = smallCfg({oneWord: ow});
    const b = dayView(items, log, D2, cfg);
    assert.equal(planSig(b.plan), 'review:d1|grammar:n1,n2');
    const g = Core.buildFocus(items, log, D2, cfg, {points: ['pB'], size: 2});
    assert.deepEqual(ids(g), ['m1', 'm2']);
    assert.deepEqual([g.kinds.m1, g.kinds.m2], ['normal', 'normal'], '课表外的新题在专注里是普通题（不带标记）');
    const did = focusRecs(g, D2, 2000), a = dayView(items, log.concat(did), D2, cfg);
    assert.equal(planSig(a.plan), 'review:d1|grammar:n1,n2,m1,m2', '只在阶段末尾多出做过的 m1、m2');
    const r = dayRules(b, a, did, items, cfg);
    assert.deepEqual(r.addedDone, ['m1', 'm2']);
    assert.deepEqual(r.addedOther, []);
    assert.deepEqual(r.remain, [3, 3]);
    assert.deepEqual(a.remain, ['d1', 'n1', 'n2']);
    assertRules(r, `oneWord=${ow}`);
  }
});

test('开着 oneWord，专注做了某个词课表外的一道、课表里同一个词的另一道是到期复习：另一道今天不出，由下一道到期复习顶上，还要做的题数不增加', () => {
  // y1、x1 是同一个词 w；y1、r1、r2 昨天答错今天到期，复习上限 2 道；x1 是课表外的新题
  const items = [mk('y1', 'pA', 'vocab', {word: 'w'}), mk('r1', 'pA'), mk('r2', 'pA'), mk('n1', 'pA'), mk('n2', 'pA'), mk('n3', 'pA'), mk('x1', 'pX', 'vocab', {word: 'w'})];
  const log = [rx(D1, 'y1', false, {t: 1000}), rx(D1, 'r1', false, {t: 2000}), rx(D1, 'r2', false, {t: 3000})];
  const cfg = smallCfg({oneWord: true}, {reviewCap: 2});
  const b = dayView(items, log, D2, cfg);
  assert.equal(planSig(b.plan), 'review:y1,r1|grammar:n1,n2');
  const g = Core.buildFocus(items, log, D2, cfg, {points: ['pX'], size: 10});
  assert.deepEqual(ids(g), ['x1']);
  assert.equal(g.kinds.x1, 'normal');
  const did = focusRecs(g, D2, 5000), a = dayView(items, log.concat(did), D2, cfg);
  assert.equal(planSig(a.plan), 'review:r1,r2|vocab:x1|grammar:n1,n2');
  const r = dayRules(b, a, did, items, cfg);
  assert.ok(!a.ids.has('y1'), '同一个词的 y1 今天不出（还在到期，之后的日子再出）');
  assert.deepEqual(r.droppedSame, ['y1']);
  assert.deepEqual(r.addedDone, ['x1']);
  assert.deepEqual(r.addedOther, ['r2'], '顶上来的是原来排在复习上限之外的到期复习 r2，不是新题');
  assert.deepEqual(r.remain, [4, 4]);
  assertRules(r, '另一道是到期复习');
});

test('开着 oneWord，课表里同一个词的另一道是新题：另一道今天不出，空出的新题名额由一道没做过的新题顶上，数目不超过拿掉的，还要做的题数不增加', () => {
  // y1、x1 是同一个词 w；新题名额 2 道、只出单词：课表是 y1、a1，x1 在课表外
  const items = [mk('y1', 'pA', 'vocab', {word: 'w'}), mk('a1', 'pA', 'vocab', {word: 'a'}), mk('z1', 'pA', 'vocab', {word: 'z'}), mk('z2', 'pA', 'vocab', {word: 'z2'}), mk('x1', 'pX', 'vocab', {word: 'w'})];
  const cfg = smallCfg({oneWord: true}, {share: {vocab: 1, listening: 0}});
  const b = dayView(items, [], D1, cfg);
  assert.equal(planSig(b.plan), 'vocab:y1,a1');
  const g = Core.buildFocus(items, [], D1, cfg, {points: ['pX'], size: 10});
  assert.deepEqual(ids(g), ['x1']);
  const did = focusRecs(g, D1, 1000), a = dayView(items, did, D1, cfg);
  assert.equal(planSig(a.plan), 'vocab:a1,z1,x1');
  const r = dayRules(b, a, did, items, cfg);
  assert.deepEqual(r.droppedSame, ['y1'], '同一个词的 y1 今天不出（仍是没学过的题，之后的日子再出）');
  assert.deepEqual(r.addedDone, ['x1']);
  assert.deepEqual(r.addedOther, ['z1'], '顶上来的是下一道没做过的新题 z1，只有一道');
  assert.deepEqual(r.remain, [2, 2]);
  assertRules(r, '另一道是新题');
});

test('关着 oneWord 的对照：同样两种形状都只多出专注里做过的那一道', () => {
  {
    const items = [mk('y1', 'pA', 'vocab', {word: 'w'}), mk('r1', 'pA'), mk('r2', 'pA'), mk('n1', 'pA'), mk('n2', 'pA'), mk('n3', 'pA'), mk('x1', 'pX', 'vocab', {word: 'w'})];
    const log = [rx(D1, 'y1', false, {t: 1000}), rx(D1, 'r1', false, {t: 2000}), rx(D1, 'r2', false, {t: 3000})];
    const cfg = smallCfg({oneWord: false}, {reviewCap: 2});
    const b = dayView(items, log, D2, cfg);
    const g = Core.buildFocus(items, log, D2, cfg, {points: ['pX'], size: 10});
    const did = focusRecs(g, D2, 5000), a = dayView(items, log.concat(did), D2, cfg);
    assert.equal(planSig(a.plan), 'review:y1,r1|vocab:x1|grammar:n1,n2');
    const r = dayRules(b, a, did, items, cfg);
    assert.deepEqual([r.addedDone, r.addedOther, r.droppedSame], [['x1'], [], []]);
    assert.ok(r.seq0.includes('review:y1') && r.seq1.includes('review:y1'), 'oneWord 关着时同一个词的 y1 不豁免，照样由第 1 条查着、仍在课表里');
    // 假如关着 oneWord 时 y1 从课表里少了，第 1 条要查出来（不能被「同一个词」放过）
    const aNoY = Object.assign({}, a, {flat: a.flat.filter(x => x.id !== 'y1'), ids: new Set([...a.ids].filter(id => id !== 'y1'))});
    const rNoY = dayRules(b, aNoY, did, items, cfg);
    assert.notDeepEqual(rNoY.seq1, rNoY.seq0, '关着 oneWord，同一个词的题少了算第 1 条失败');
    assert.deepEqual(rNoY.droppedSame, [], '关着 oneWord 时不算「因为同一个词被拿掉」');
    assertRules(r, '到期复习那种形状，oneWord 关着');
  }
  {
    const items = [mk('y1', 'pA', 'vocab', {word: 'w'}), mk('a1', 'pA', 'vocab', {word: 'a'}), mk('z1', 'pA', 'vocab', {word: 'z'}), mk('z2', 'pA', 'vocab', {word: 'z2'}), mk('x1', 'pX', 'vocab', {word: 'w'})];
    const cfg = smallCfg({oneWord: false}, {share: {vocab: 1, listening: 0}});
    const b = dayView(items, [], D1, cfg);
    const g = Core.buildFocus(items, [], D1, cfg, {points: ['pX'], size: 10});
    const did = focusRecs(g, D1, 1000), a = dayView(items, did, D1, cfg);
    assert.equal(planSig(a.plan), 'vocab:y1,a1,x1');
    const r = dayRules(b, a, did, items, cfg);
    assert.deepEqual([r.addedDone, r.addedOther, r.droppedSame], [['x1'], [], []]);
    assert.ok(r.seq0.includes('vocab:y1') && r.seq1.includes('vocab:y1'), 'oneWord 关着时同一个词的 y1 不豁免，照样由第 1 条查着、仍在课表里');
    assertRules(r, '新题那种形状，oneWord 关着');
  }
});

test('课表做到一半再做专注：之前做完的仍然算做完，进度数不倒退；专注做掉的课表题也算做完', () => {
  const items = [mk('d1', 'pA'), mk('n1', 'pA'), mk('n2', 'pA'), mk('n3', 'pA'), mk('m1', 'pB'), mk('m2', 'pB'), mk('m3', 'pB')];
  const log = [rx(D1, 'd1', false, {t: 1000})];
  const cfg = smallCfg({oneWord: true});
  // 先在课表里做 d1、n1（普通记录）
  const half = log.concat([rx(D2, 'd1', true, {t: 2000}), rx(D2, 'n1', true, {t: 3000})]);
  const b = dayView(items, half, D2, cfg);
  assert.deepEqual(b.done, ['d1', 'n1']);
  assert.deepEqual(b.remain, ['n2']);
  // 专注范围 pA、pB 各 2 道：今天答过的 d1、n1 不再出，出 n2（课表里的）、n3（课表外的）、m1、m2（课表外的）
  const g = Core.buildFocus(items, half, D2, cfg, {points: ['pA', 'pB'], size: 4});
  assert.deepEqual(ids(g), ['n2', 'n3', 'm1', 'm2']);
  const did = focusRecs(g, D2, 4000), a = dayView(items, half.concat(did), D2, cfg);
  assert.equal(planSig(a.plan), 'review:d1|grammar:n1,n2,n3,m1,m2');
  assert.deepEqual(a.remain, [], '课表里剩下的 n2 在专注里做掉了，课表做完');
  assert.equal(a.cleared, 6);
  const r = dayRules(b, a, did, items, cfg);
  assert.deepEqual(r.lostDone, []);
  assert.deepEqual(r.addedDone, ['n3', 'm1', 'm2']);
  assertRules(r, '做到一半再做专注', {empty1: true});   // 剩下的 n2 在专注里做掉了，第 1 条本来就没有可查的题；这条测的是第 4 条
  assert.equal(Core.sessionState(a.plan, half.concat(did), D2, cfg.engine).done, true);
});
