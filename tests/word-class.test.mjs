// CYR-92 单词词类标注：wordClassLabel 的单元测试。
// 函数插在 app/app.js 的闭包里，测试从 app.js 里按 「==word-class start==」「==word-class end==」两行标记截出那一段来跑；
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function loadSrc() {
  const app = readFileSync(path.join(root, 'app/app.js'), 'utf8');
  const a = app.indexOf('// ==word-class start=='), b = app.indexOf('// ==word-class end==');
  assert.ok(a >= 0 && b > a, 'app/app.js 里找不到 word-class 那一段的起止标记');
  return app.slice(a, b);
}
const {wordClassLabel, wordClass, WC_LEX} = new Function(loadSrc() + '\nreturn {wordClassLabel, wordClass, WC_LEX};')();
const contentDir = path.join(root, 'content');
const verbTable = JSON.parse(readFileSync(path.join(contentDir, 'verbs-table.json'), 'utf8')).verbTable;

test('三类动词和例外', () => {
  const cases = [
    ['書く', '第一类动词'], ['飲む', '第一类动词'], ['食べる', '第二类动词'], ['見る', '第二类动词'], ['起きる', '第二类动词'],
    ['する', '第三类动词'], ['来る', '第三类动词'], ['勉強する', '第三类动词'], ['コピーする', '第三类动词'], ['持って来る', '第三类动词'],
  ];
  for (const [w, want] of cases) assert.equal(wordClassLabel(w), want, w);
  for (const w of ['帰る', '入る', '知る', '切る', '走る', '要る', '滑る', '参る'])
    assert.match(wordClassLabel(w), /^第一类动词（例外：/, w);
  assert.match(wordClassLabel('行く'), /行って/);
  assert.match(wordClassLabel('ある'), /ない/);
  assert.match(wordClassLabel('いらっしゃる'), /います/);
});

test('同形异义：汉字写法分得开，只有假名时看意思，分不出就两类都写', () => {
  assert.equal(wordClassLabel('着る'), '第二类动词');
  assert.match(wordClassLabel('切る'), /^第一类动词/);
  assert.equal(wordClassLabel('変える'), '第二类动词');
  assert.match(wordClassLabel('帰る'), /^第一类动词/);
  assert.equal(wordClassLabel('いる', {zh: '（人、动物）在'}), '第二类动词');
  assert.match(wordClassLabel('いる', {zh: '需要'}), /^第一类动词（例外/);
  assert.match(wordClassLabel('いる'), /^看写法：要る是第一类动词，居る是第二类动词$/);
  assert.match(wordClassLabel('かえる'), /帰る是第一类动词/);
  assert.match(wordClassLabel('きる', {zh: '穿（上衣）'}), /^第二类动词$/);
  assert.equal(wordClassLabel('為る', {reading: 'なる'}), '第一类动词');
  assert.equal(wordClassLabel('為る', {reading: 'する'}), '第三类动词');
  assert.match(wordClassLabel('為る'), /^看写法：/);
});

test('形容词：いい、い结尾的な形容词', () => {
  assert.equal(wordClassLabel('高い'), 'い形容词');
  assert.equal(wordClassLabel('おいしい'), 'い形容词');
  assert.match(wordClassLabel('いい'), /^い形容词（例外：.*よくない/);
  assert.equal(wordClassLabel('静か'), 'な形容词');
  assert.equal(wordClassLabel('悪い'), 'い形容词');
  assert.equal(wordClassLabel('召し上がる'), '第一类动词');
  for (const w of ['きれい', '有名', '嫌い']) assert.match(wordClassLabel(w), /^な形容词（例外：以「い」音结尾/, w);
  assert.match(wordClassLabel('同じ'), /^な形容词（例外/);
});

test('不是动词形容词、或词表没有的词：不标，不按词尾猜', () => {
  for (const w of ['春', '夜', '靴', 'ビル', 'テニス', 'くつ', 'はる', '', null, '机', 'ぐるぐる']) assert.equal(wordClassLabel(w), '', String(w));
  // 词尾像动词、像い形容词的名词
  for (const w of ['以内', 'お祝い', 'におい', '僕', '熱', 'お見舞い', 'ぶどう']) assert.equal(wordClassLabel(w), '', w);
});

test('词表内部不冲突，和 verbs-table.json 的 cls 一致', () => {
  const map = {u: '第一类动词', ru: '第二类动词', suru: '第三类动词', kuru: '第三类动词'};
  const miss = [], bad = [];
  for (const v of verbTable.verbs) {
    for (const w of [v.w, ...(v.k || [])]) {
      const homo = /^[ぁ-ゖ]+$/.test(w) && wordClass(w)?.cls === 'ambig';
      const got = homo ? wordClassLabel(w, {zh: v.zh}) : wordClassLabel(w, {reading: v.r});
      if (!got) miss.push(w);
      else if (!got.startsWith(map[v.cls])) bad.push(`${w}:${v.cls}→${got}`);
      // 传了 verbTable 时以它为准
      assert.ok(wordClassLabel(v.w, {verbTable, reading: v.r, zh: v.zh}).startsWith(map[v.cls]), v.w);
    }
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(miss, [], '动词表里的词，自带词表也要有');
});

test('覆盖率：公开题库里提示写了动词/形容词的词全部标得出，且类别对得上', () => {
  const POS = {'动词': /^第[一二三]类动词|^看写法/, 'い形容词': /^い形容词/, 'な形容词': /^な形容词/};
  const seen = new Map();
  for (const f of readdirSync(contentDir)) {
    const j = JSON.parse(readFileSync(path.join(contentDir, f), 'utf8'));
    for (const it of j.items || []) {
      if (!it.word || !it.hint) continue;
      for (const p of Object.keys(POS)) if (it.hint.includes('，' + p)) seen.set(it.word, {re: POS[p], zh: it.qz ? it.q : it.answer});
    }
  }
  assert.ok(seen.size >= 30, '提示里带词性的词太少，题库格式可能变了');
  const bad = [];
  for (const [w, {re, zh}] of seen) { const got = wordClassLabel(w, {zh}); if (!re.test(got)) bad.push(`${w}→${got || '（空）'}`); }
  assert.deepEqual(bad, []);
});
