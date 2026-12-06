import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const Core = createRequire(import.meta.url)('../app/core.js');
const v = (w, r, cls) => ({w, r, cls});
const cases = [
  ['書く', 'かく', 'u', 'masu', '書きます'],
  ['飲む', 'のむ', 'u', 'nai', '飲まない'],
  ['買う', 'かう', 'u', 'nai', '買わない'],
  ['話す', 'はなす', 'u', 'te', '話して'],
  ['泳ぐ', 'およぐ', 'u', 'ta', '泳いだ'],
  ['待つ', 'まつ', 'u', 'pot', '待てる'],
  ['死ぬ', 'しぬ', 'u', 'vol', '死のう'],
  ['遊ぶ', 'あそぶ', 'u', 'ba', '遊べば'],
  ['休む', 'やすむ', 'u', 'imp', '休め'],
  ['行く', 'いく', 'u', 'te', '行って'],
  ['食べる', 'たべる', 'ru', 'pass', '食べられる'],
  ['見る', 'みる', 'ru', 'caus', '見させる'],
  ['する', 'する', 'suru', 'pot', 'できる'],
  ['勉強する', 'べんきょうする', 'suru', 'nai', '勉強しない'],
  ['来る', 'くる', 'kuru', 'masu', '来ます'],
  ['来る', 'くる', 'kuru', 'nai', '来ない'],
  ['帰る', 'かえる', 'u', 'pot', '帰れる'],
  ['切る', 'きる', 'u', 'nai', '切らない'],
  ['走る', 'はしる', 'u', 'te', '走って'],
  ['知る', 'しる', 'u', 'nai', '知らない'],
  ['入る', 'はいる', 'u', 'masu', '入ります'],
  ['要る', 'いる', 'u', 'nai', '要らない'],
  ['ある', 'ある', 'u', 'nai', 'ない'],
];
for (const [w, r, c, k, want] of cases) test(`${w} ${k}`, () => assert.equal(Core.conj(v(w, r, c), k).w[0], want));

test('来る读音按活用交替', () => {
  const reads = {masu: 'きます', nai: 'こない', te: 'きて', pot: 'こられる', ba: 'くれば', imp: 'こい'};
  for (const [k, r] of Object.entries(reads)) assert.equal(Core.conj(v('来る', 'くる', 'kuru'), k).r[0], r);
});

test('使役被动一类有两种，す结尾只有一种', () => {
  assert.deepEqual(Core.conj(v('書く', 'かく', 'u'), 'cpass').w, ['書かせられる', '書かされる']);
  assert.deepEqual(Core.conj(v('話す', 'はなす', 'u'), 'cpass').w, ['話させられる']);
});

test('辞书形原样返回', () => assert.deepEqual(Core.conj(v('書く', 'かく', 'u'), 'dict'), {w: ['書く'], r: ['かく']}));

test('未知活用形拒绝', () => assert.throws(() => Core.conj(v('書く', 'かく', 'u'), 'bad')));

const pool = JSON.parse(readFileSync(new URL('../content/verbs-table.json', import.meta.url), 'utf8')).verbTable.verbs;

test('出表固定随机源可复现、互不重复且至多八行', () => {
  const rand = () => 0.37, opts = {forms: ['masu', 'te'], classes: ['u', 'ru', 'suru', 'kuru'], gaps: 'half', random: rand};
  const a = Core.makeConjTable(pool, opts), b = Core.makeConjTable(pool, opts);
  assert.deepEqual(a, b);
  assert.ok(a.rows.length <= 8);
  // 按写法加读音判重：词表里 開く 有 あく、ひらく 两个词条，同一张表里两个都出现不算重复
  assert.equal(new Set(a.rows.map(x => `${x.verb.w}|${x.verb.r}`)).size, a.rows.length);
});

test('出表不选择范围以外的类别，词少时按实际数量出', () => {
  const small = pool.filter(v => v.w === '帰る');
  const t = Core.makeConjTable(small, {forms: ['masu'], classes: ['u'], gaps: 'half', random: () => 0});
  assert.equal(t.rows.length, 1);
  assert.equal(t.rows[0].verb.w, '帰る');
  assert.equal(Core.makeConjTable(small, {forms: ['masu'], classes: ['ru'], random: () => 0}).rows.length, 0);
});

test('辞书形不作为空格列，默认练五种形', () => {
  const t = Core.makeConjTable(pool, {random: () => 0.2});
  assert.deepEqual(t.forms, ['masu', 'te', 'ta', 'nai', 'pot']);
  assert.ok(t.rows.every(row => row.cells.every(c => c.form !== 'dict')));
});

test('少、一半、全空档位只随机可用格，skip格不参与空格统计', () => {
  const x = pool.find(v => v.skip?.length);
  assert.ok(x);
  for (const gaps of ['few', 'half', 'all']) {
    const t = Core.makeConjTable([x], {forms: ['masu', 'pot'], classes: [x.cls], gaps, random: () => 0.1});
    const row = t.rows[0];
    for (const c of row.cells.filter(c => c.skip)) assert.equal(c.blank, false);
    assert.equal(t.blankCount, row.cells.filter(c => c.blank).length);
    if (gaps === 'all') assert.equal(t.blankCount, row.cells.filter(c => !c.skip).length);
  }
});

test('判分接受汉字、假名、片假名和内部空格，首尾空白不影响答案', () => {
  const c = Core.conj({w: '書く', r: 'かく', cls: 'u'}, 'te');
  for (const s of ['書いて', 'かいて', 'カイテ', '  書 い て  ']) assert.equal(Core.checkConj(c, s), true);
  assert.equal(Core.checkConj(c, '書かれて'), false);
});

test('判分接受使役被动两种形式，不接受空答案', () => {
  const c = Core.conj({w: '書く', r: 'かく', cls: 'u'}, 'cpass');
  assert.equal(Core.checkConj(c, '書かせられる'), true);
  assert.equal(Core.checkConj(c, '書かされる'), true);
  assert.equal(Core.checkConj(c, '  '), false);
});

test('词表里每个词：12 种形都变得出，类别和不出的形都认得，读音里没有汉字', () => {
  assert.ok(pool.length > 0);
  assert.equal(Core.FORM_KEYS.length, 12);
  for (const verb of pool) {
    assert.ok(['u', 'ru', 'suru', 'kuru'].includes(verb.cls), `${verb.w} 的类别 ${verb.cls}`);
    for (const k of verb.skip || []) assert.ok(k !== 'dict' && Core.FORM_KEYS.includes(k), `${verb.w} 的 skip 里有 ${k}`);
    for (const k of Core.FORM_KEYS) {
      const out = Core.conj(verb, k);
      assert.ok(out.w.length > 0 && out.w.length === out.r.length, `${verb.w} ${k}`);
      assert.ok([...out.w, ...out.r].every(x => typeof x === 'string' && x.length > 0), `${verb.w} ${k}`);
      assert.ok(!/[㐀-鿿々]/.test(out.r.join('')), `${verb.w} ${k} 的读音 ${out.r}`);
    }
  }
});

const seeded = s => () => {
  s = (s * 16807) % 2147483647;
  return (s - 1) / 2147483646;
};

test('只选一种形时每一行都空一格（少、一半、全空三档）', () => {
  for (const gaps of ['few', 'half', 'all']) {
    for (const form of ['masu', 'pot', 'cpass']) {
      for (let s = 1; s <= 30; s++) {
        const t = Core.makeConjTable(pool, {forms: [form], gaps, random: seeded(s)});
        assert.ok(t.rows.length > 0);
        for (const row of t.rows) {
          const playable = row.cells.filter(c => !c.skip);
          assert.equal(playable.length, 1, `${row.verb.w} ${form}`);
          assert.equal(playable[0].blank, true, `${row.verb.w} ${form} ${gaps}`);
        }
        assert.equal(t.blankCount, t.rows.length);
      }
    }
  }
});

test('只选两种形、其中一种被 skip 的那一行也有空，skip 的格子不挖', () => {
  const xs = pool.filter(v => v.skip?.includes('pot') && !v.skip.includes('masu'));
  assert.ok(xs.length > 0);
  for (const gaps of ['few', 'half', 'all']) {
    for (const v of xs) {
      const t = Core.makeConjTable([v], {forms: ['masu', 'pot'], classes: [v.cls], gaps, random: () => 0.3});
      const row = t.rows[0];
      assert.equal(row.cells.find(c => c.form === 'masu').blank, true, `${v.w} ${gaps}`);
      assert.equal(row.cells.find(c => c.form === 'pot').blank, false);
      assert.equal(t.blankCount, 1);
    }
  }
});

test('两格以上的行：各档空几格和原来一样，同一格不重复', () => {
  const v = pool.find(x => !x.skip?.length && x.cls === 'u'), forms = Core.FORM_KEYS.slice(1);
  for (let n = 2; n <= forms.length; n++) {
    for (const [gaps, d] of [['few', 0.25], ['half', 0.5], ['all', 1]]) {
      for (let s = 1; s <= 5; s++) {
        const t = Core.makeConjTable([v], {forms: forms.slice(0, n), classes: [v.cls], gaps, random: seeded(s * 7 + n)});
        const row = t.rows[0], want = d === 1 ? n : Math.min(Math.max(1, Math.round(n * d)), n - 1);
        assert.equal(row.cells.filter(c => c.blank).length, want, `n=${n} ${gaps}`);
        assert.equal(new Set(row.cells.map(c => c.form)).size, n);
      }
    }
  }
});

test('判分去掉和做题页一样的句读，只填标点或空白仍然判错（J-judge-4）', () => {
  const c = Core.conj({w: '書く', r: 'かく', cls: 'u'}, 'te');
  for (const s of ['書いて。', '書いて．', '書いて.', '書いて、', '書いて,', '書いて，', '書いて！', '書いて!', '書いて？', '書いて?', '「書いて」', 'かいて。', '「カイテ？」']) {
    assert.equal(Core.checkConj(c, s), true, `应判对：${s}`);
  }
  for (const bad of ['。', '、', '？', '「」', '  。！？「」  ', '']) {
    assert.equal(Core.checkConj(c, bad), false, `应判错：${JSON.stringify(bad)}`);
  }
});

test('假名写的动词也收 JMdict 里的汉字写法，显示和读音仍只用假名（J-judge-5）', () => {
  const byW = w => pool.find(v => v.w === w);
  const cases = [
    ['あびる', [
      ['te', ['浴びて'], 'あびて'],
      ['masu', ['浴びます'], 'あびます'],
    ]],
    ['もらう', [
      ['te', ['貰って'], 'もらって'],
      ['nai', ['貰わない'], 'もらわない'],
    ]],
    ['かける', [
      ['te', ['掛けて', '懸けて'], 'かけて'],
      ['ta', ['掛けた', '懸けた'], 'かけた'],
    ]],
    ['いる', [
      ['te', ['居て'], 'いて'],
      ['masu', ['居ます'], 'います'],
    ]],
    ['ほめる', [
      ['te', ['褒めて', '誉めて', '賞めて', '称めて', '讃めて'], 'ほめて'],
      ['masu', ['褒めます', '誉めます'], 'ほめます'],
    ]],
  ];
  for (const [w, formCases] of cases) {
    const verb = byW(w);
    assert.ok(verb, `词表里找不到 ${w}`);
    const forms = formCases.map(([f]) => f);
    const tbl = Core.makeConjTable([verb], {forms, classes: [verb.cls], gaps: 'all', random: () => 0});
    assert.equal(tbl.rows.length, 1, w);
    for (const [form, kanjiAnswers, kanaAnswer] of formCases) {
      const cell = tbl.rows[0].cells.find(c => c.form === form);
      assert.ok(cell, `${w} ${form}`);
      // 表上显示的字和读音仍只用假名
      assert.deepEqual(cell.w, [kanaAnswer], `${w} ${form} cell.w`);
      assert.deepEqual(cell.r, [kanaAnswer], `${w} ${form} cell.r`);
      assert.equal(Core.checkConj(cell, kanaAnswer), true, `${w} ${form} 假名`);
      for (const ans of kanjiAnswers) {
        assert.equal(Core.checkConj(cell, ans), true, `${w} ${form} 汉字 ${ans}`);
        assert.equal(Core.checkConj(cell, `${ans}。`), true, `${w} ${form} 汉字带句号 ${ans}`);
        assert.equal(Core.checkConj(Core.conj(verb, form), ans), true, `直接 conj ${w} ${form} ${ans}`);
      }
    }
  }
});
