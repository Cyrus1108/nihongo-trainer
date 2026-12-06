import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)('../app/core.js');
const {KANA, KANA_CELLS} = Core;
const rowCheck = (row, hira, romaji) => {
  assert.equal(row.cells.length, hira.length, row.name);
  for (let i = 0; i < hira.length; i++) {
    const c = row.cells[i];
    if (hira[i] === null || hira[i] === ' ') {
      assert.equal(c.empty, true);
      continue;
    }
    assert.equal(c.hira, hira[i], `${row.name} ${i}`);
    assert.deepEqual(c.romaji, romaji[i], `${c.hira}`);
  }
};

test('清音逐格：46 格含空位，ん在あ段位置', () => {
  const exp = [
    ['あいうえお', [['a'], ['i'], ['u'], ['e'], ['o']]],
    ['かきくけこ', [['ka'], ['ki'], ['ku'], ['ke'], ['ko']]],
    ['さしすせそ', [['sa'], ['shi', 'si'], ['su'], ['se'], ['so']]],
    ['たちつてと', [['ta'], ['chi', 'ti'], ['tsu', 'tu'], ['te'], ['to']]],
    ['なにぬねの', [['na'], ['ni'], ['nu'], ['ne'], ['no']]],
    ['はひふへほ', [['ha'], ['hi'], ['fu', 'hu'], ['he'], ['ho']]],
    ['まみむめも', [['ma'], ['mi'], ['mu'], ['me'], ['mo']]],
    ['や ゆ よ', [['ya'], [], ['yu'], [], ['yo']]],
    ['らりるれろ', [['ra'], ['ri'], ['ru'], ['re'], ['ro']]],
    ['わ   を', [['wa'], [], [], [], ['wo', 'o']]],
    ['ん    ', [['n', 'nn'], [], [], [], []]],
  ];
  for (let i = 0; i < exp.length; i++) rowCheck(KANA.seion[i], exp[i][0], exp[i][1]);
  assert.equal(KANA_CELLS.filter(c => KANA.seion.some(r => r.cells.includes(c))).length, 46);
});

test('浊音与半浊音逐格：25 格', () => {
  const chars = ['がぎぐげご', 'ざじずぜぞ', 'だぢづでど', 'ばびぶべぼ', 'ぱぴぷぺぽ'];
  const rom = [
    ['ga', 'gi', 'gu', 'ge', 'go'],
    ['za', 'ji', 'zu', 'ze', 'zo'],
    ['da', 'ji', 'zu', 'de', 'do'],
    ['ba', 'bi', 'bu', 'be', 'bo'],
    ['pa', 'pi', 'pu', 'pe', 'po'],
  ];
  // 有训令式写法的三格：じ 收 zi，ぢ 收 di，づ 收 du
  const alt = (i, j, x) => {
    if (i === 1 && j === 1) return ['ji', 'zi'];
    if (i === 2 && j === 1) return ['ji', 'di'];
    if (i === 2 && j === 2) return ['zu', 'du'];
    return [x];
  };
  for (let i = 0; i < 5; i++) rowCheck(KANA.dakuon[i], chars[i], rom[i].map((x, j) => alt(i, j, x)));
  assert.equal(KANA.dakuon.flatMap(r => r.cells).filter(c => !c.empty).length, 25);
});

test('拗音逐格：33 格，行名按基础行书写', () => {
  const rows = [
    ['か行', 'きゃきゅきょ', ['kya', 'kyu', 'kyo']],
    ['さ行', 'しゃしゅしょ', ['sha', 'shu', 'sho']],
    ['た行', 'ちゃちゅちょ', ['cha', 'chu', 'cho']],
    ['な行', 'にゃにゅにょ', ['nya', 'nyu', 'nyo']],
    ['は行', 'ひゃひゅひょ', ['hya', 'hyu', 'hyo']],
    ['ま行', 'みゃみゅみょ', ['mya', 'myu', 'myo']],
    ['ら行', 'りゃりゅりょ', ['rya', 'ryu', 'ryo']],
    ['が行', 'ぎゃぎゅぎょ', ['gya', 'gyu', 'gyo']],
    ['ざ行', 'じゃじゅじょ', ['ja', 'ju', 'jo']],
    ['ば行', 'びゃびゅびょ', ['bya', 'byu', 'byo']],
    ['ぱ行', 'ぴゃぴゅぴょ', ['pya', 'pyu', 'pyo']],
  ];
  for (let i = 0; i < 11; i++) {
    const [name, chars, roman] = rows[i], row = KANA.yoon[i];
    assert.equal(row.name, name);
    assert.equal(row.cells.length, 3);
    for (let j = 0; j < 3; j++) {
      const h = chars.slice(j * 2, j * 2 + 2);
      assert.equal(row.cells[j].hira, h);
      assert.equal(row.cells[j].romaji[0], roman[j]);
      assert.equal(row.cells[j].kata, h.split('').map(ch => String.fromCharCode(ch.charCodeAt(0) + 0x60)).join(''));
    }
  }
  assert.equal(KANA.yoon.flatMap(r => r.cells).length, 33);
});

test('每个假名的片假名码位都比平假名大0x60', () => {
  for (const c of KANA_CELLS) {
    assert.equal(c.kata.length, c.hira.length);
    for (let i = 0; i < c.hira.length; i++) assert.equal(c.hira.charCodeAt(i) + 0x60, c.kata.charCodeAt(i), c.hira);
  }
});

test('训令式别名与大小写、头尾空白判分', () => {
  const at = h => KANA_CELLS.find(c => c.hira === h);
  const pairs = [['し', 'si'], ['ち', 'ti'], ['つ', 'tu'], ['ふ', 'hu'], ['じ', 'zi'], ['じゃ', 'zya'], ['を', 'o'], ['ん', 'nn'], ['ぢ', 'di'], ['づ', 'du']];
  for (const [h, s] of pairs) {
    const c = at(h);
    assert.ok(c);
    assert.equal(Core.checkKana(c, ` ${s.toUpperCase()} `), true, h);
  }
  assert.equal(Core.checkKana(at('を'), 'wo'), true);
  assert.equal(Core.checkKana(at('ん'), 'n'), true);
  assert.equal(Core.checkKana(at('し'), ' shi x '), false);
});

test('全角英文字母照收（输入法全角模式），错的和空的照样拒', () => {
  const at = h => KANA_CELLS.find(c => c.hira === h);
  const right = [['か', 'ｋａ'], ['し', 'ＳＨＩ'], ['し', 'ｓｉ'], ['つ', 'Ｔｓｕ'], ['ん', '　ｎｎ　'], ['きゃ', 'ｋｙａ'], ['じゃ', 'ＺＹＡ'], ['を', 'ｏ']];
  const wrong = [['か', 'ｋｉ'], ['か', 'ｋａａ'], ['し', 'ＳＨＩ　Ｘ'], ['し', 'ｓ　ｈｉ'], ['か', '　'], ['か', '']];
  for (const [h, s] of right) assert.equal(Core.checkKana(at(h), s), true, `${h} ${s}`);
  for (const [h, s] of wrong) assert.equal(Core.checkKana(at(h), s), false, `${h} ${JSON.stringify(s)}`);
});

test('随机抽格数量与固定随机源可复现', () => {
  for (const mode of ['few', 'half', 'all']) {
    const a = Core.pickKana(KANA_CELLS, mode, () => 0.375), b = Core.pickKana(KANA_CELLS, mode, () => 0.375);
    assert.deepEqual(a, b);
    assert.equal(new Set(a).size, a.length);
    assert.equal(a.length, {few: 26, half: 52, all: 104}[mode]);
  }
});

test('输入法常用的七种打法照收，平片假名同格且不改动 romaji（D-page1-4）', () => {
  const atHira = h => KANA_CELLS.find(c => c.hira === h);
  const atKata = k => KANA_CELLS.find(c => c.kata === k);
  const seven = [
    ['じゃ', 'ジャ', 'jya'],
    ['じゅ', 'ジュ', 'jyu'],
    ['じょ', 'ジョ', 'jyo'],
    ['ちゃ', 'チャ', 'cya'],
    ['ちゅ', 'チュ', 'cyu'],
    ['ちょ', 'チョ', 'cyo'],
    ['ん', 'ン', "n'"],
  ];
  for (const [h, k, s] of seven) {
    const ch = atHira(h), ck = atKata(k);
    assert.ok(ch && ck && ch === ck, `${h}/${k}`);
    assert.equal(Core.checkKana(ch, s), true, `${h} -> ${s}`);
    assert.equal(Core.checkKana(ck, ` ${s.toUpperCase()} `), true, `${k} -> ${s.toUpperCase()}`);
    assert.equal(ch.romaji.includes(s), false, `${h} 的 romaji 不应加入 ${s}`);
  }
  assert.equal(Core.checkKana(atHira('じゃ'), 'ｊｙａ'), true);
  assert.equal(Core.checkKana(atHira('ん'), 'ｎ＇'), true);
  assert.equal(Core.checkKana(atHira('ちゃ'), 'ＣＹＡ'), true);

  // 每一格的 romaji 和改之前（5ed691c）一模一样（内容和先后不变）
  const BEFORE_ALSO = '5ed691c51b83cc2477fbcc4d108c21e031d3d0f9';
  const coreAt = rev => {
    const src = execFileSync('git', ['show', `${rev}:app/core.js`], {cwd: ROOT, encoding: 'utf8'});
    const m = {exports: {}};
    new Function('module', 'exports', src)(m, m.exports);
    return m.exports;
  };
  const OldCore = coreAt(BEFORE_ALSO);
  assert.equal(KANA_CELLS.length, 104);
  assert.equal(KANA_CELLS.length, OldCore.KANA_CELLS.length);
  for (let i = 0; i < KANA_CELLS.length; i++) {
    assert.equal(KANA_CELLS[i].id, OldCore.KANA_CELLS[i].id, `格序号 ${i}`);
    assert.deepEqual(KANA_CELLS[i].romaji, OldCore.KANA_CELLS[i].romaji, `格 ${KANA_CELLS[i].hira} 的 romaji`);
  }
});
