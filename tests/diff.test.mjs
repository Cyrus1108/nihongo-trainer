// CYR-65 答错比对：node --test tests/diff.test.mjs
// AnsDiff 住在 app/app.js 的闭包里，这里按 begin/end 标记把那一段抠出来，配上真的 Core 和 app.js 同一个 esc 跑。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(import.meta.url);
const appJs = join(here, '../app/app.js');
const BEGIN = '/* ---- CYR-65 答错比对 begin ---- */', END = '/* ---- CYR-65 答错比对 end ---- */';
function source() {
  const s = readFileSync(appJs, 'utf8'), a = s.indexOf(BEGIN), b = s.indexOf(END);
  assert.ok(a >= 0 && b > a);
  return s.slice(a, b + END.length);
}
const Core = req('../app/core.js');
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const AnsDiff = new Function('Core', 'esc', `${source()}\nreturn AnsDiff;`)(Core, esc);

const inp = (accept, extra = {}) => Object.assign({id: 'x', type: 'input', accept, answer: accept[0]}, extra);
const ops = r => r.parts.map(p => p.op).join(',');

test('ワ 打成 フ：标出那个字，提示 wa', () => {
  const r = AnsDiff.compare(inp(['ワイン']), 'フイン');
  assert.equal(ops(r), 'sub,eq,eq');
  assert.deepEqual(r.hints.map(h => [h.g, h.t, h.key]), [['フ', 'ワ', 'wa']]);
  const h = AnsDiff.html(inp(['ワイン']), 'フイン');
  assert.match(h, /<mark class="qd-sub">フ<\/mark>イン/);
  assert.match(h, /「<span lang="ja">フ<\/span>」应为「<span lang="ja">ワ<\/span>」，打 <kbd lang="en">wa<\/kbd>/);
});

test('平假名答案打成片假名不算错；平片混着只比真不一样的字', () => {
  assert.equal(AnsDiff.compare(inp(['わいん']), 'ワイン'), null);
  const r = AnsDiff.compare(inp(['たべます']), 'タベマス。');
  assert.equal(r, null);
  const r2 = AnsDiff.compare(inp(['たべます']), 'たべまう');
  assert.deepEqual(r2.hints.map(h => [h.t, h.key]), [['す', 'su']]);
});

test('多打、漏打、替换都标出来', () => {
  const ins = AnsDiff.compare(inp(['がっこう']), 'がっここう');
  assert.equal(ins.hints.length, 1); assert.equal(ins.hints[0].op, 'ins');
  const del = AnsDiff.compare(inp(['がっこう']), 'がこう');
  assert.equal(del.hints.length, 1); assert.equal(del.hints[0].op, 'del'); assert.equal(del.hints[0].t, 'っ');
  assert.equal(del.hints[0].key, 'kko');   // 促音：双写下一个音的辅音
  assert.match(AnsDiff.html(inp(['がっこう']), 'がこう'), /<mark class="qd-del" aria-label="漏打的字">‸<\/mark>/);
});

test('键位：拗音、ん、长音、浊音、外来音', () => {
  const k = (t, i) => AnsDiff.romajiAt(Array.from(t), i);
  assert.equal(k('きゃく', 0), 'kya'); assert.equal(k('きゃく', 1), 'kya');
  assert.equal(k('しゃしん', 0), 'sha'); assert.equal(k('ちょっと', 2), 'tto');
  assert.equal(k('ほんや', 1), 'nn'); assert.equal(k('ほんだ', 1), 'n');
  assert.equal(k('こーひー', 1), '-'); assert.equal(k('ぱん', 0), 'pa');
  assert.equal(k('ふぁいる', 0), 'fa'); assert.equal(k('てぃー', 1), 'thi');
  assert.equal(k('本', 0), '');   // 汉字没有键位
});

test('CYR-81 的差一点（清浊音）第二次还错时照样标出', () => {
  const it = inp(['かぎ']);
  assert.equal(Core.nearMiss(it, 'かき'), true);
  const r = AnsDiff.compare(it, 'かき');
  assert.deepEqual(r.hints.map(h => [h.g, h.t, h.key]), [['き', 'ぎ', 'gi']]);
});

test('多个写法挑最近的；kanjiOk 开着时汉字写法也拿来比', () => {
  const r = AnsDiff.compare(inp(['いきます', 'ゆきます']), 'ゆきまし');
  assert.equal(r.target, 'ゆきます');
  const it = inp(['ほん'], {word: '本屋'});
  assert.equal(AnsDiff.compare(it, '本家', {kanjiOk: true}).target, '本屋');
  assert.equal(AnsDiff.compare(it, '本家'), null);   // 关着时：汉字和假名差太多，不比
});

test('不比的情况：选择题、空、答对、差太多、太长', () => {
  assert.equal(AnsDiff.html({type: 'choice', answer: 'a', options: ['a']}, 'b'), '');
  assert.equal(AnsDiff.compare(inp(['ねこ']), ''), null);
  assert.equal(AnsDiff.compare(inp(['ねこ']), ' 。'), null);
  assert.equal(AnsDiff.compare(inp(['ねこ']), 'ねこ'), null);
  assert.equal(AnsDiff.compare(inp(['ありがとう']), 'すみません'), null);
  assert.equal(AnsDiff.compare(inp(['あ'.repeat(10)]), 'い'.repeat(AnsDiff.MAX_LEN + 1)), null);
  const long = 'あいうえおかきくけこ'.repeat(6);   // 正好 60 字：还比
  assert.equal(AnsDiff.compare(inp([long]), long.slice(0, -1) + 'ん').dist, 1);
  assert.equal(AnsDiff.compare(null, 'x'), null);
  assert.equal(AnsDiff.compare(inp(['ねこ']), null), null);
});

test('标点和空格不参加比对，原样留在他的字里', () => {
  const r = AnsDiff.compare(inp(['たべました']), 'た べ ま し た た。');
  assert.equal(r.hints.length, 1); assert.equal(r.hints[0].op, 'ins');
  assert.equal(r.parts.map(p => p.g ?? '').join(''), 'た べ ま し た た。');
});

test('转义：题库和输入里的 < & " \' 不变成标签', () => {
  const it = inp(['<b>&"']);
  const h = AnsDiff.html(it, '<i>&"\'');
  assert.ok(!/<b>|<i>/.test(h.replace(/<(\/?)(span|mark|kbd)\b[^>]*>/g, '')));
  assert.match(h, /&lt;/); assert.match(h, /&amp;/); assert.match(h, /&quot;|&#39;/);
  assert.equal(AnsDiff.giveUpHTML(), '<span class="q-giveup" lang="zh-Hans">这道今天先放过</span>');
});

test('表情、扩展区汉字按整字比，不截半个', () => {
  const r = AnsDiff.compare(inp(['𠮷やさん']), '吉やさん');
  assert.deepEqual(r.hints.map(h => [h.g, h.t]), [['吉', '𠮷']]);
});

test('答错满 RETRY_MAX 条（正好那一下）才说「这道今天先放过」', () => {
  const d = '2026-12-13', w = (extra = {}) => Object.assign({d, item: 'x', ok: false}, extra);
  const log = [w()];
  assert.equal(AnsDiff.giveUp(log, log[0]), false);
  log.push(w({dk: 1}));   // 「不知道」也算一条答错
  assert.equal(AnsDiff.giveUp(log, log[1]), false);
  log.push(w());
  assert.equal(Core.RETRY_MAX, 3);
  assert.equal(AnsDiff.giveUp(log, log[2]), true);
  log.push(w());
  assert.equal(AnsDiff.giveUp(log, log[3]), false);   // 不重复说
  // 别的天、别的题、答对、加练和正式分开数、摸底不说
  const mixed = [w({d: '2026-12-12'}), w({item: 'y'}), w({drill: 1}), {d, item: 'x', ok: true}, w(), w()];
  assert.equal(AnsDiff.giveUp(mixed, mixed[5]), false);
  assert.equal(AnsDiff.giveUp(mixed, mixed[5], {mixDrill: true}), true);
  const pl = [w(), w(), w({place: 1})];
  assert.equal(AnsDiff.giveUp(pl, pl[2]), false);
  assert.equal(AnsDiff.giveUp(pl, {d, item: 'x', ok: true}), false);
});

test('一个字的答案打错也给键位', () => {
  const r = AnsDiff.compare(inp(['ね']), 'ぬ');
  assert.deepEqual(r.hints.map(h => [h.g, h.t, h.key]), [['ぬ', 'ね', 'ne']]);
});
