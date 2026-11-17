// 把 OpenJLPT 的一级词表做成单词题库。只用 Node 自带的模块。
//
//   node tools/build_open_vocab.mjs --level n5 --src "<素材库的 日语 文件夹>" [--report <文件>] [--check]
//   node tools/build_open_vocab.mjs --level n4 --src "…" --skeleton     换级别时先生成待填的释义表
//
// 读：<src>/OpenJLPT/vocab/<level>.json、<src>/OpenJLPT/vocab/n*.json（取汉字的别的读法）、
//     <src>/JMdict/jmdict-eng-3.6.2.json、tools/data/open-<level>-zh.json（中文释义表）、content/ 里别的题库（去重）。
//     释义表每一行可选的 ex：Tatoeba 编号（用来源里这个词的那一句例句）或 false（不要例句）；不写用第一句。--zh <文件> 换一份释义表。
//     tools/data/open-<level>-ex-zh.json（例句的中文，{Tatoeba 编号: 中文}；没有这个文件就不写中文，--ex-zh <文件> 换一份）。
// 写：content/open-<level>.json（--out <文件> 写到别处）。同样的输入写出一模一样的文件。--check 只和 content/ 那一份比对、不写，不一样就退出码 1。
// 任何一道题过不了「只有一个正确答案」的检查，就报错退出，不写文件。
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)(path.join(root, 'app', 'core.js'));

/* ---------- 参数 ---------- */
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const LEVEL = (arg('level') || '').toLowerCase();
const SRC = arg('src');
if (!/^n[1-5]$/.test(LEVEL) || !SRC) {
  console.error('用法：node tools/build_open_vocab.mjs --level n5 --src "<素材库的 日语 文件夹>" [--report <文件>] [--check]');
  process.exit(2);
}
const LV = LEVEL.toUpperCase();
const PACK = `open-${LEVEL}`;
const OUT = path.join(root, 'content', `${PACK}.json`);
// --zh <文件>：换一份释义表（试跑用，比如试每个词的 ex）；默认 tools/data/open-<级别>-zh.json
const ZH = arg('zh') ? path.resolve(arg('zh')) : path.join(root, 'tools', 'data', `${PACK}-zh.json`);
// 例句的中文：默认 tools/data/open-<级别>-ex-zh.json（没有这个文件就当没有中文），--ex-zh 可以换一份（试跑用）
const EX_ZH_ARG = arg('ex-zh');
const EX_ZH = EX_ZH_ARG ? path.resolve(EX_ZH_ARG) : path.join(root, 'tools', 'data', `${PACK}-ex-zh.json`);
// --out：写到别处（试跑用）。added 仍从 content/ 里那一份取，--check 也仍和 content/ 里那一份比
const EX_ZH_LABEL = EX_ZH_ARG ? EX_ZH : path.relative(root, EX_ZH);
const WRITE_TO = arg('out') ? path.resolve(arg('out')) : null;
// 输出里不放当天日期，重跑才会一个字节不变：沿用已有文件里的 added，第一次生成时用 --added 给
const ADDED = arg('added') || (existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')).added : null);
if (!ADDED && !argv.includes('--skeleton')) { console.error('第一次生成要加 --added <日期>，例如 --added 2026-11-13'); process.exit(2); }
const GROUP_SIZE = 40;

/* ---------- 文字工具 ---------- */
const KANJI = /[㐀-鿿々〆ヶ]/;
const hasKanji = s => KANJI.test(s);
const hira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const isKata = s => /^[ァ-ヶー・]+$/.test(s);
function fnv(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const shuffle = (arr, seed) => Core.seededShuffle(arr, seed);
const ROWS = {
  a: 'あかさたなはまやらわがざだばぱぁゃ', i: 'いきしちにひみりぎじぢびぴぃ', u: 'うくすつぬふむゆるぐずづぶぷぅゅ',
  e: 'えけせてねへめれげぜでべぺぇ', o: 'おこそとのほもよろをごぞどぼぽぉょ',
};
const vowelOf = c => Object.keys(ROWS).find(v => ROWS[v].includes(c));
const VOWEL_ROWS = ['あいうえお', 'かきくけこ', 'がぎぐげご', 'さしすせそ', 'ざじずぜぞ', 'たちつてと', 'だでど', 'なにぬねの', 'はひふへほ', 'ばびぶべぼ', 'ぱぴぷぺぽ', 'まみむめも', 'やゆよ', 'らりるれろ'];
const SMALL = 'ゃゅょぁぃぅぇぉ';
const VOICE = [['か', 'が'], ['き', 'ぎ'], ['く', 'ぐ'], ['け', 'げ'], ['こ', 'ご'], ['さ', 'ざ'], ['し', 'じ'], ['す', 'ず'], ['せ', 'ぜ'], ['そ', 'ぞ'],
  ['た', 'だ'], ['て', 'で'], ['と', 'ど'], ['は', 'ば', 'ぱ'], ['ひ', 'び', 'ぴ'], ['ふ', 'ぶ', 'ぷ'], ['へ', 'べ', 'ぺ'], ['ほ', 'ぼ', 'ぽ']];
const UNVOICED = 'かきくけこさしすせそたちつてとぱぴぷぺぽ';
const YOON_BASE = 'きぎしじちにひびぴみり';
// 拆成音拍：小写的 ゃゅょ 跟前一个字算一拍。
const morae = s => { const m = []; for (const c of s) { if (SMALL.includes(c) && m.length) m[m.length - 1] += c; else m.push(c); } return m; };
function plausible(s) {
  if (!s || 'っんゃゅょーぁぃぅぇぉ'.includes(s[0])) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = s[i + 1];
    if ('ゃゅょ'.includes(c) && !YOON_BASE.includes(s[i - 1])) return false;
    if (c === 'っ' && (!n || !UNVOICED.includes(n) || s[i - 1] === 'ん')) return false;
    if (c === 'ん' && n === 'ん') return false;
  }
  return true;
}

/* ---------- 读数据 ---------- */
const readJSON = f => JSON.parse(readFileSync(f, 'utf8'));
const vocabDir = path.join(SRC, 'OpenJLPT', 'vocab');
const list = readJSON(path.join(vocabDir, `${LEVEL}.json`));
const allLevels = readdirSync(vocabDir).filter(f => /^n[1-5]\.json$/.test(f)).sort().map(f => readJSON(path.join(vocabDir, f)));
const jm = readJSON(path.join(SRC, 'JMdict', 'jmdict-eng-3.6.2.json'));
if (argv.includes('--skeleton')) {
  // 换级别时先生成一份待填的释义表：zh 留空，kana 按 OpenJLPT 的写法和 JMdict 第一个义项的 uk 先猜一个，要人逐条改
  if (existsSync(ZH)) { console.error(`${path.relative(root, ZH)} 已经有了，不覆盖`); process.exit(2); }
  const ids = new Set(list.map(x => String(x.jmdict_id))), J = new Map(jm.words.filter(w => ids.has(w.id)).map(w => [w.id, w]));
  const rows = list.map(x => { const w = J.get(String(x.jmdict_id)), uk = !!w && (w.sense[0].misc || []).includes('uk');
    return {oid: x.id, jmdict_id: x.jmdict_id, word: x.word, reading: x.reading, zh: '', kana: !hasKanji(x.word) || uk, meaningItem: !hasKanji(x.word) || uk, en: x.meanings.join('; ')}; });
  writeFileSync(ZH, '[\n' + rows.map(e => '  ' + JSON.stringify(e)).join(',\n') + '\n]\n');
  console.log(`写出待填的 ${path.relative(root, ZH)}（${rows.length} 条）。填好 zh、核对 kana 和 meaningItem、删掉 en 之后再生成题库。`);
  process.exit(0);
}
if (!existsSync(ZH)) { console.error(`没有中文释义表 ${path.relative(root, ZH)}。先加 --skeleton 生成一份待填的，译完、复核完再生成题库。`); process.exit(2); }
const zhTable = readJSON(ZH);
const zhByOid = new Map(zhTable.map(z => [z.oid, z]));
// avoid 是按中文意思记的：改了某个词的中文，别处 avoid 里的旧写法就失效了，所以这里查一遍
{ const zs = new Set(zhTable.filter(z => !z.skip).map(z => z.zh));
  const stale = zhTable.flatMap(z => (z.avoid || []).filter(a => !zs.has(a) && !/^[ぁ-ゖァ-ヺー]+$/.test(a)).map(a => `${z.word} 的 avoid「${a}」`));
  if (stale.length) { console.error('释义表里 avoid 写的中文意思表里没有（多半是改过措辞）：\n' + stale.join('\n')); process.exit(2); } }
// 例句的中文：{Tatoeba 编号（字符串）: 中文}。文件不存在（或是 {}）时和没有这一步一模一样；--ex-zh 指定的文件必须存在
let exZh = {};
if (EX_ZH_ARG && !existsSync(EX_ZH)) { console.error(`没有例句中文文件 ${EX_ZH}`); process.exit(2); }
if (existsSync(EX_ZH)) {
  exZh = readJSON(EX_ZH);
  if (!exZh || typeof exZh !== 'object' || Array.isArray(exZh)) { console.error(`${EX_ZH_LABEL} 要是一个对象：{Tatoeba 编号: 中文}`); process.exit(2); }
  const bad = Object.keys(exZh).filter(k => typeof exZh[k] !== 'string' || !exZh[k].trim());
  if (bad.length) { console.error(`${EX_ZH_LABEL} 里这些编号的中文不是非空的字符串：${bad.join('、')}`); process.exit(2); }
}

const byId = new Map();
const legalByKanji = new Map();
const homographs = new Map();        // 写法 → 用这个写法的所有词条       // 写法 → 这个写法在整部 JMdict 里所有合法读音（平假名），同形词全算
for (const w of jm.words) {
  byId.set(w.id, w);
  for (const k of w.kanji) {
    let hs = homographs.get(k.text); if (!hs) homographs.set(k.text, hs = []); hs.push(w);
    let set = legalByKanji.get(k.text); if (!set) legalByKanji.set(k.text, set = new Set());
    for (const r of w.kana) if (r.appliesToKanji.includes('*') || r.appliesToKanji.includes(k.text)) set.add(hira(r.text));
  }
}

// 汉字的别的读法：取四个级别例句注音里单个汉字的 {字|读音}，加上「一个汉字 + 送假名」的词的读音。
const kanjiReadings = new Map();
const addKR = (k, r) => { r = hira(r); if (!/^[ぁ-ゖ]+$/.test(r)) return; let s = kanjiReadings.get(k); if (!s) kanjiReadings.set(k, s = new Set()); s.add(r); };
for (const lv of allLevels) for (const x of lv) {
  for (const e of x.examples || []) for (const m of (e.furigana || '').matchAll(/\{([^|}]+)\|([^}]+)\}/g)) if ([...m[1]].length === 1 && hasKanji(m[1])) addKR(m[1], m[2]);
  const mm = /^([㐀-鿿])([ぁ-ゖ]*)$/.exec(x.word || '');
  if (mm && x.reading && hira(x.reading).endsWith(mm[2]) && hira(x.reading).length > mm[2].length) addKR(mm[1], hira(x.reading).slice(0, hira(x.reading).length - mm[2].length));
}

// 题库里已经有的词：写法 → 已知读音；开放词表生成的题另记 JMdict 编号（下りる 和 N5 的 降りる 是同一个词条）。
// 只算比这一级容易的开放词表（做 N4 时算 N5，做 N5 时不看 N4），这样重新生成容易的一级时结果不受难的一级影响。
const existing = new Map(), existingJm = new Map();
const lvNum = Number(LEVEL.slice(1));
const counts = f => { const m = /^open-n(\d)\.json$/.exec(f); return !m || Number(m[1]) > lvNum; };
for (const f of readdirSync(path.join(root, 'content')).filter(f => f.endsWith('.json') && f !== `${PACK}.json` && counts(f)).sort()) {
  for (const it of readJSON(path.join(root, 'content', f)).items || []) {
    const jm = /^n\d-(\d+)-/.exec(it.id); if (jm && it.skill === 'vocab' && !existingJm.has(Number(jm[1]))) existingJm.set(Number(jm[1]), {word: it.word || it.q, file: f});
    if (it.skill !== 'vocab') continue;
    const key = it.word || it.q;
    let e = existing.get(key); if (!e) existing.set(key, e = {readings: new Set(), file: f});
    if (!it.qz && /读法/.test(it.hint || '')) e.readings.add(hira(it.answer));   // 读音选择和读音输入题的答案
    if (!hasKanji(key)) e.readings.add(hira(key));
  }
}

/* ---------- 词性 ---------- */
function posClass(p) {
  const t = p.find(x => !x.startsWith('aux')) || p[0] || '';
  if (t.startsWith('v')) return 'v';
  if (t === 'adj-i' || t === 'adj-ix') return 'ai';
  if (t === 'adj-na' || t === 'adj-f') return 'na';
  if (t === 'pn') return 'pn';
  if (t === 'adj-pn') return 'adjpn';
  if (t.startsWith('adv')) return 'adv';
  if (t === 'num') return 'num';
  if (t === 'int' || t === 'exp') return 'exp';
  if (t === 'conj') return 'conj';
  if (t === 'prt') return 'prt';
  return 'n';
}
const POS_ZH = {v: '动词', ai: 'い形容词', na: 'な形容词', pn: '代词', adjpn: '连体词', adv: '副词', num: '数词', exp: '寒暄或固定说法', conj: '接续词', prt: '助词', n: '名词'};
const POS_WIDE = {pn: 'f', adjpn: 'f', adv: 'f', conj: 'f', prt: 'f', exp: 'f'};

/* ---------- 第一步：逐词对照，决定出不出题 ---------- */
const report = {skipped: [], kanaDiff: [], kana: [], meaning: [], dupIds: [], catFallback: []};
const idCount = new Map(); for (const x of list) idCount.set(x.jmdict_id, (idCount.get(x.jmdict_id) || 0) + 1);
const words = [];
/* 例句：释义表一行上的 ex 可选。不写用来源的第一句；写 Tatoeba 编号（数字）用来源里这个词编号是它的那一句；写 false 不要例句。
   来源里这个词没有这个编号、或者写了别的东西：停下报错。exPicks 记下另挑了的词，给 --report */
const exPicks = [];
function pickEx(x, z, label) {
  const first = (x.examples || [])[0] || null;
  if (!Object.prototype.hasOwnProperty.call(z, 'ex')) return first;
  if (z.ex === false) { exPicks.push({label, oid: x.id, from: first, to: null}); return null; }
  if (typeof z.ex !== 'number' || !Number.isInteger(z.ex)) { console.error(`释义表里 ${label}（${x.id}）的 ex 写的是 ${JSON.stringify(z.ex)}：只能写 Tatoeba 编号（数字）或 false`); process.exit(2); }
  const e = (x.examples || []).find(e => e.tatoeba_id === z.ex);
  if (!e) { console.error(`释义表里 ${label}（${x.id}）的 ex 是 ${z.ex}，来源里这个词的例句没有这个编号（有的是 ${(x.examples || []).map(e => e.tatoeba_id).join('、') || '无'}）`); process.exit(2); }
  exPicks.push({label, oid: x.id, from: first, to: e});
  return e;
}
for (const x of list) {
  const z = zhByOid.get(x.id);
  const label = `${x.word}（${x.reading}）`;
  const skip = why => report.skipped.push({oid: x.id, jmdict_id: x.jmdict_id, word: label, why});
  if (!z) { skip('中文释义表里没有这个词'); continue; }
  if (z.skip) { skip(z.skip); continue; }
  const w = byId.get(String(x.jmdict_id));
  if (!w) { skip(`JMdict 里没有 ${x.jmdict_id}`); continue; }
  const kanaForms = w.kana.map(k => k.text);
  if (!kanaForms.includes(x.reading)) { skip(`来源对不上：OpenJLPT 读音 ${x.reading}，JMdict ${x.jmdict_id} 只有 ${kanaForms.join('、')}`); continue; }
  if (!hasKanji(x.word) && x.word !== x.reading && !kanaForms.includes(x.word)) { skip(`来源对不上：OpenJLPT 写法 ${x.word} 不在 JMdict ${x.jmdict_id} 里`); continue; }
  const kanjiForm = z.kana ? null : (z.form || x.word);
  let kEntry = null;
  if (kanjiForm) {
    kEntry = w.kanji.find(k => k.text === kanjiForm);
    if (!kEntry) { skip(`来源对不上：写法 ${kanjiForm} 不在 JMdict ${x.jmdict_id} 里`); continue; }
    const rd = w.kana.find(k => k.text === x.reading);
    if (!(rd.appliesToKanji.includes('*') || rd.appliesToKanji.includes(kanjiForm))) { skip(`来源对不上：JMdict 里 ${kanjiForm} 不读 ${x.reading}`); continue; }
  }
  // 写假名的词，释义表里的 kanaForm 可以换一种 JMdict 里有的假名写法（すり → スリ）
  if (z.kanaForm && !kanaForms.includes(z.kanaForm)) { skip(`释义表的 kanaForm ${z.kanaForm} 不在 JMdict ${x.jmdict_id} 里`); continue; }
  const q = kanjiForm || z.kanaForm || (hasKanji(x.word) ? x.reading : x.word);
  // 自动判断平时写不写假名：只看第一个义项的 uk 和这个写法上的冷僻标记，和释义表不一致的列出来
  const xk = w.kanji.find(k => k.text === x.word);
  const uk = (w.sense[0].misc || []).includes('uk');
  const auto = !hasKanji(x.word) ? (uk || !w.kanji.length) : (uk || !!(xk && xk.tags.some(t => ['rK', 'oK', 'iK', 'sK'].includes(t))));
  if (auto !== z.kana) report.kanaDiff.push({word: label, jm: auto ? '写假名' : '写汉字', table: z.kana ? '写假名' : '写汉字', q, note: z.note || ''});
  const ex = existing.get(q) || existing.get(x.word);
  if (ex) {
    const same = ex.readings.size === 0 || ex.readings.has(hira(x.reading));
    skip(same ? `已有（${ex.file}）` : `已有同写法的词，但读音不同（${ex.file} 里是 ${[...ex.readings].join('、')}），按词计数会并成一个，先不出`);
    continue;
  }
  const ej = existingJm.get(x.jmdict_id);
  if (ej) { skip(`已有（${ej.file} 里的 ${ej.word}，同一个 JMdict 词条）`); continue; }
  if (!String(z.zh || '').trim()) { console.error(`释义表里 ${x.word}（${x.id}）还没有中文意思`); process.exit(2); }
  const common = (kEntry ? kEntry.common : false) || w.kana.find(k => k.text === x.reading).common;
  words.push({x, z, w, q, kanji: !!kanjiForm, common,
    pos: posClass(x.pos), en: x.meanings.join('; '), enUse: z.enFix || x.meanings.join('; '), ex: pickEx(x, z, label),
    idBase: idCount.get(x.jmdict_id) > 1 ? `${LEVEL}-${x.jmdict_id}-${x.id.slice(0, 4)}` : `${LEVEL}-${x.jmdict_id}`});
  if (idCount.get(x.jmdict_id) > 1) report.dupIds.push(`${label} → ${words[words.length - 1].idBase}`);
}

// 写了 ex、但这个词没有出题的（跳过了）：只提醒
{ const used = new Set(words.map(w => w.x.id)), idle = zhTable.filter(z => Object.prototype.hasOwnProperty.call(z, 'ex') && !used.has(z.oid));
  if (idle.length) console.log(`提醒：释义表里写了 ex、但没有出题的词 ${idle.length} 个：${idle.map(z => z.word + '（' + z.oid + '）').join('、')}`); }

/* ---------- 第二步：排先后、分知识点 ---------- */
// 这份 JMdict（jmdict-simplified）没有 nf01–nf48 频率标记，只有「常用」与否。
// 所以先放常用的，同档按 JMdict 编号和 OpenJLPT 编号的固定哈希排：顺序稳定，又不会按五十音把读音相近的词挤在一组。
// 以后拿到带频率的数据，只改这个函数；题目 id 不依赖先后，改的只是题目挂在哪个知识点上。
function orderKey(wd) { return [wd.common ? 0 : 1, fnv(`${wd.x.jmdict_id}:${wd.x.id}`), wd.x.id]; }
words.sort((a, b) => { const ka = orderKey(a), kb = orderKey(b); for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1; return 0; });
const points = [];
words.forEach((wd, i) => {
  const g = Math.floor(i / GROUP_SIZE) + 1, pid = `${LEVEL}w-${String(g).padStart(2, '0')}`;
  if (!points.some(p => p.id === pid)) points.push({id: pid, name: `${LV} 单词 第 ${g} 组`, group: `${LV} 单词`, level: LV, note: `OpenJLPT ${LV} 词表`});
  wd.pid = pid;
});

/* ---------- 第三步：出题 ---------- */
const errs = [];
const fail = (wd, msg) => errs.push(`${wd.q}（${wd.x.reading}，${wd.x.id}）：${msg}`);
// 来源的英文明显写错时（释义表里的 enFix），不照抄，写明按 JMdict 的释义译
const zhNote0 = wd => wd.z.enFix ? `来源的英文释义有误（「${wd.en}」），中文意思是按 JMdict 的释义「${wd.z.enFix}」译的，不是来源里原有的。`
  : `中文意思是照英文释义「${wd.en}」译的，不是来源里原有的。`;
// 题目卡上显示的出处要短；编号是给核对的人看的，放 prov（页面不显示）
const src = () => `OpenJLPT ${LV}`;
// 例句的中文（tools/data/open-<级别>-ex-zh.json，按 Tatoeba 编号）：有就写进 ex.zh，并在 prov 里写明是本项目译的
const exZhOf = wd => (wd.ex && Object.prototype.hasOwnProperty.call(exZh, String(wd.ex.tatoeba_id)) ? exZh[String(wd.ex.tatoeba_id)] : null);
const EX_ZH_NOTE = '例句的中文是本项目照日语译的，不是来源里原有的。';
const zhNote = wd => zhNote0(wd) + `JMdict ${wd.x.jmdict_id}` + (wd.ex ? `，例句 Tatoeba ${wd.ex.tatoeba_id}` : '') + '。' + (exZhOf(wd) ? EX_ZH_NOTE : '');
const exField = wd => wd.ex ? {ex: {ja: wd.ex.ja, furigana: wd.ex.furigana, tatoeba: wd.ex.tatoeba_id, ...(exZhOf(wd) ? {zh: exZhOf(wd)} : {})}} : {};

// 写法拆成汉字段和假名段，假名段照抄，只改汉字段的读音。
function align(form, reading) {
  const segs = form.match(/[㐀-鿿々〆ヶ]+|[^㐀-鿿々〆ヶ]+/g);
  const re = new RegExp('^' + segs.map(s => hasKanji(s) ? '(.+?)' : hira(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('') + '$');
  const m = re.exec(hira(reading));
  if (!m) return null;
  let gi = 1; return segs.map(s => hasKanji(s) ? {k: true, text: s, rd: m[gi++]} : {k: false, text: hira(s), orig: s});
}
// 多个汉字的一段，试着按已知读音逐字切开（切得开才能换其中一个字的读法）
function splitByChars(text, rd) {
  const chars = [...text];
  const go = (i, rest) => {
    if (i === chars.length) return rest === '' ? [] : null;
    const opts = [...(kanjiReadings.get(chars[i]) || [])].sort((a, b) => b.length - a.length || byStr(a, b));
    for (const o of opts) for (const v of [o, o.replace(/[つくきち]$/, 'っ')]) {
      if (rest.startsWith(v) && v) { const r = go(i + 1, rest.slice(v.length)); if (r) return [v, ...r]; }
      const vv = [...v]; if (i > 0 && vv.length) { // 连浊：第一个字变浊音
        const p = VOICE.find(g => g[0] === vv[0]); if (p) for (const d of p.slice(1)) { const v2 = d + vv.slice(1).join(''); if (rest.startsWith(v2)) { const r = go(i + 1, rest.slice(v2.length)); if (r) return [v2, ...r]; } }
      }
    }
    return null;
  };
  return go(0, rd);
}
function mutations(rd) {
  const out = {long: [], voice: [], sokuon: [], yoon: [], n: [], vowel: []}, m = morae(rd);
  const join = (a, i, rep) => a.slice(0, i).join('') + rep + a.slice(i + 1).join('');
  m.forEach((mo, i) => {
    const c = mo[0], next = m[i + 1];
    const g = VOICE.find(p => p.includes(c));
    if (g) for (const d of g) if (d !== c) out.voice.push(join(m, i, d + mo.slice(1)));
    const v = mo.length > 1 ? vowelOf(mo[mo.length - 1]) : vowelOf(c);
    // 加长音：不给单独的元音拍加（ううすい、おおうい 一眼假），后面已经是同一个元音的也不加
    const bare = 'あいうえお'.includes(c), nextSame = (next && 'あいうえお'.includes(next) && vowelOf(next) === v) || next === 'ん' || next === 'っ';
    if (!bare && !nextSame && (v === 'o' || v === 'u') && next !== 'う' && c !== 'っ' && c !== 'ん') out.long.push(join(m, i, mo + 'う'));
    if (!bare && !nextSame && v === 'e' && next !== 'い') out.long.push(join(m, i, mo + 'い'));
    if (next === 'う' && (v === 'o' || v === 'u')) out.long.push(join(m, i + 1, ''));
    if (next === 'い' && v === 'e') out.long.push(join(m, i + 1, ''));
    if (i > 0 && UNVOICED.includes(c) && m[i - 1] !== 'っ') out.sokuon.push(join(m, i, 'っ' + mo));
    if (c === 'っ') out.sokuon.push(join(m, i, ''));
    if (mo.length > 1 && 'ゃゅょ'.includes(mo[1])) out.yoon.push(join(m, i, c));
    // きや → きゃ：把后面的大字 や ゆ よ 并成小字
    if (mo.length === 1 && YOON_BASE.includes(c) && next && 'やゆよ'.includes(next)) out.yoon.push(m.slice(0, i).join('') + c + 'ゃゅょ'['やゆよ'.indexOf(next)] + m.slice(i + 2).join(''));
    if (c === 'ん') out.n.push(join(m, i, ''));
    // 最后的补充：同一行换个元音（ね→な、の），只在前面几类凑不满时才用得上
    const row = mo.length === 1 && VOWEL_ROWS.find(r => r.includes(c));
    if (row) for (const d of row) if (d !== c) out.vowel.push(join(m, i, d));
    if (mo.length === 2 && 'ゃゅょ'.includes(mo[1])) for (const d of 'ゃゅょ') if (d !== mo[1]) out.vowel.push(join(m, i, c + d));
  });
  return out;
}
// 单拍、变形不够的词（目、手、木），用别的单个汉字的词的读音补。
const singleKanjiPool = [...new Set(words.filter(w => w.kanji && /^[㐀-鿿]$/.test(w.q)).map(w => hira(w.x.reading)))].sort(byStr);

function readingDistractors(wd, id) {
  const R = hira(wd.x.reading), legal = legalByKanji.get(wd.q) || new Set([R]);
  const segs = align(wd.q, R);
  if (!segs) { fail(wd, '写法和读音对不齐（送假名不一致）'); return null; }
  // 假名段照原样拼回去（消しゴム 的 ゴム 是片假名，错选项也要写片假名）
  const tail = segs[segs.length - 1].k ? '' : segs[segs.length - 1].orig;
  const cats = {alt: [], long: [], voice: [], sokuon: [], yoon: [], n: [], pool: [], vowel: []};
  const build = (si, rd) => segs.map((s, j) => s.k ? (j === si ? rd : s.rd) : s.orig).join('');
  segs.forEach((s, si) => {
    if (!s.k) return;
    const chars = [...s.text];
    // 注音有时把送假名的头一个字也算进汉字（{終|おわ}る），这种读法接上送假名会重字（おわわる），不要
    const nextKana = segs[si + 1] && !segs[si + 1].k ? segs[si + 1].text[0] : '';
    if (chars.length === 1) { for (const r of [...(kanjiReadings.get(s.text) || [])].sort(byStr)) if (!nextKana || !r.endsWith(nextKana)) cats.alt.push(build(si, r)); }
    else { const parts = splitByChars(s.text, s.rd); if (parts) chars.forEach((ch, ci) => { for (const r of [...(kanjiReadings.get(ch) || [])].sort(byStr)) if (r !== parts[ci]) cats.alt.push(build(si, parts.map((p, pi) => pi === ci ? r : p).join(''))); }); }
    const mu = mutations(s.rd); for (const k of Object.keys(mu)) for (const r of mu[k]) cats[k].push(build(si, r));
  });
  if (segs.filter(s => s.k).length === 1 && [...segs.find(s => s.k).text].length === 1) {
    const si = segs.findIndex(s => s.k), len = morae(segs[si].rd).length;
    if (len <= 2) for (const r of singleKanjiPool) if (morae(r).length === len) cats.pool.push(build(si, r));
  }
  // avoid：释义表里人工排除的错选项（JMdict 不收活用形，比如 入れる 的 はいれる 正是 入る 的可能形）
  const ok = c => hira(c) !== R && !legal.has(hira(c)) && !(wd.z.avoid || []).includes(c) && plausible(c) && c.endsWith(tail);
  const order = ['alt', 'long', 'voice', 'sokuon', 'yoon', 'n', 'pool', 'vowel'];
  const lists = order.map(k => shuffle([...new Set(cats[k].filter(ok))].sort(byStr), id + k));
  // 分三档取：先在「别的读法、长短音、清浊、促音、拗音」里轮流取；不够再用「去掉ん、换元音」；还不够才拿别的单字词的读音补
  const picked = [], tiers = [[0, 1, 2, 3, 4], [5, 7], [6]];
  for (const tier of tiers) { const ls = tier.map(t => lists[t]);
    while (picked.length < 3 && ls.some(l => l.length))
      for (const l of ls) { while (l.length && picked.includes(l[0])) l.shift(); if (l.length && picked.length < 3) picked.push(l.shift()); } }
  if (picked.length < 3) { fail(wd, `读音错选项凑不满三个（只有 ${picked.join('、') || '无'}）`); return null; }
  return picked;
}

// 意思题的错选项：同词性的别的词，中文字面不重合，英文释义不重合
const STOP = new Set('to a an the of be is in on at for or and as one some something someone (humble) (honorable) used objects thing person'.split(' '));
const enWords = wd => new Set(`${wd.enUse}; ${wd.w.sense.slice(0, 3).flatMap(s => s.gloss.map(g => g.text)).join('; ')}`.toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^a-z]+/).filter(t => t && !STOP.has(t)));
const zhChars = s => new Set([...s].filter(c => !'（）；·…的个了地得'.includes(c)));
const overlap = (a, b) => { for (const t of a) if (b.has(t)) return true; return false; };
const meaningPool = words.map(w => ({wd: w, zc: zhChars(w.z.zh), ew: enWords(w), cat: w.z.cat || null}));
// 有几类的词，中文都带同一个字（星期一、五号、红色），英文都带 day：同类相比时这些字和词不算重合，不然同类的词全被当成近义。
// 只对这里写明的几类这样做，别的类照常比（汽车 和 出租车 共用「车」，仍然不放在一起）。
const CAT_GENERIC = {'星期': {zc: '星期', ew: []}, '几号': {zc: '号天', ew: ['day', 'days', 'month', 'th']}, '颜色': {zc: '色', ew: ['colour', 'color']}};
const catCommon = new Map(Object.entries(CAT_GENERIC).map(([c, g]) => [c, {zc: new Set([...g.zc]), ew: new Set(g.ew)}]));
const CATS = [...new Set(words.map(w => w.z.cat).filter(Boolean))].sort(byStr);
const minus = (set, drop) => new Set([...set].filter(t => !drop.has(t)));
// 两个词的意思是不是太近：中文字面或英文释义有重合，或者释义表里 avoid 写了对方的中文
function tooClose(a, b) {
  if ((a.wd.z.avoid || []).includes(b.wd.z.zh) || (b.wd.z.avoid || []).includes(a.wd.z.zh) || a.wd.z.zh === b.wd.z.zh) return true;
  // hyper：泛指一类东西的词（乗り物「交通工具」、品物「物品」），和同类的词互为上位、下位概念，不放进同一道题
  if (a.cat && a.cat === b.cat && (a.wd.z.hyper || b.wd.z.hyper)) return true;
  const cc = a.cat && a.cat === b.cat ? catCommon.get(a.cat) : null;
  return cc ? overlap(minus(a.zc, cc.zc), b.zc) || overlap(minus(a.ew, cc.ew), b.ew) : overlap(a.zc, b.zc) || overlap(a.ew, b.ew);
}
// 意思题的错选项：先从同一类里挑（星期配星期、几号配几号）；同类里排掉近义的不够三个，再用同词性的补
// 错选项彼此也不能太近（「婴儿」和「婴儿（较旧说法）」一起出，等于一起排除）。
// 只对 N4 及更难的级别这样挑：N5 已经合并进他的题库，不改它的选项。
const SPREAD = lvNum < 5;
function meaningDistractors(wd, id) {
  const me = meaningPool.find(m => m.wd === wd);
  const ok = m => m.wd !== wd && !tooClose(me, m);
  const pick = [];
  if (me.cat) pick.push(...shuffle(meaningPool.filter(m => ok(m) && m.cat === me.cat).map(m => m.wd.z.zh).sort(byStr), id + 'cat'));
  const nCat = pick.length;
  // 同类不够三个才用同词性补（N4 起，同类里彼此太近被跳过的，也用同词性补）
  if (pick.length < 3 || SPREAD) {
    let cand = meaningPool.filter(m => ok(m) && m.wd.pos === wd.pos);
    if (cand.length - pick.length < 3 && POS_WIDE[wd.pos]) cand = meaningPool.filter(m => ok(m) && POS_WIDE[m.wd.pos] === POS_WIDE[wd.pos]);
    pick.push(...shuffle(cand.map(m => m.wd.z.zh).filter(z => !pick.includes(z)).sort(byStr), id));
  }
  const byZh = new Map(meaningPool.map(m => [m.wd.z.zh, m])), out = [];
  for (const z of pick) if (out.length < 3 && (!SPREAD || !out.some(o => tooClose(byZh.get(o), byZh.get(z))))) out.push(z);
  if (me.cat && out.some(z => pick.indexOf(z) >= nCat)) report.catFallback.push(`${wd.q}（${me.cat}，同类只有 ${nCat} 个可用${SPREAD && nCat >= 3 ? '，彼此太近的跳过后不够' : ''}）`);
  if (out.length < 3) { fail(wd, `意思题错选项不够（只有 ${out.length} 个）`); return null; }
  return out;
}

// 「看中文写日语」的对手：假名数、开头（必要时连结尾）、平片假名、词性都一样，意思又沾边（中文字面或英文释义有重合）的别的词。
// 释义表里的 rivalOk 是人工看过、中文已经分得开的对手（おじいさん/おばあさん）。
const hintKey = w => [...hira(w.kanji ? w.x.reading : w.q)];
function rivals(wd, withLast) {
  const k = hintKey(wd), zc = zhChars(wd.z.zh), ew = enWords(wd);
  return words.filter(o => { const ok = hintKey(o);
    return o !== wd && !(wd.z.rivalOk || []).includes(o.q) && ok.length === k.length && ok[0] === k[0] && (!withLast || ok[ok.length - 1] === k[k.length - 1]) &&
      isKata(o.q) === isKata(wd.q) && o.pos === wd.pos && (overlap(zhChars(o.z.zh), zc) || overlap(enWords(o), ew)); });
}
// 提示：几个假名、什么开头、平假名还是片假名、词性；有对手时再给结尾；例句里刚好有这个词就挖空
function kanaHint(wd) {
  const k = wd.q, ch = [...k], n = ch.length, script = isKata(k) ? '片假名' : '平假名';
  const extra = /[ゃゅょっァィゥェォャュョッー]/.test(k) ? '，小字和长音符号各算一个' : '';
  const last = rivals(wd, false).length ? `、「${ch[n - 1]}」结尾` : '';
  // 释义表里的 hintPos 改写提示上的词性（词表的词性标注偏了时，例如 ちゃん 是接尾词）；acceptExtra 的写法也写进提示，提示和收的答案对得上
  const alt = (wd.z.acceptExtra || []).length ? `；写成 ${wd.z.acceptExtra.join('、')} 也算对` : '';
  let h = `写出日语（${n} 个假名${extra}，「${ch[0]}」开头${last}，${script}，${wd.z.hintPos || POS_ZH[wd.pos]}${alt}）`;
  // 挖空只给三个假名以上的词（ある、なる 这种短词在例句里常是别的意思的同一串字），前后紧挨着片假名的不挖（プログラム 里的 グラム），
  // 释义表里 noCloze 的不挖（例句里这个词是别的意思，比如 どうも「似乎」）
  const at = wd.ex ? wd.ex.ja.indexOf(k) : -1, around = at < 0 ? '' : (wd.ex.ja[at - 1] || '') + (wd.ex.ja[at + k.length] || '');
  if (n >= 3 && !wd.z.noCloze && at >= 0 && wd.ex.ja.split(k).length === 2 && !/[ァ-ヶー]/.test(around) && wd.ex.ja !== k + '。') h += `。例：${wd.ex.ja.replace(k, '＿＿')}`;
  return h;
}

// 解释里列出的「也读」：这个词条里适用于这个写法、不是冷僻标记的读音，加上别的同形词条里标为常用的读音。
function acceptReadings(wd) {
  const out = new Set();
  for (const w of homographs.get(wd.q) || []) {
    const k = w.kanji.find(k => k.text === wd.q);
    for (const r of w.kana) { if (!(r.appliesToKanji.includes('*') || r.appliesToKanji.includes(wd.q))) continue;
      if (r.tags.some(t => ['ok', 'ik', 'rk', 'sk'].includes(t))) continue;
      if (w.id === String(wd.x.jmdict_id) || (r.common && k.common)) out.add(hira(r.text)); }
  }
  return [...out].sort(byStr);
}
const items = [];
for (const wd of words) {
  const R = wd.x.reading, base = {points: [wd.pid], skill: 'vocab'}, gloss = wd.kanji ? `${wd.q}（${R}），${wd.z.zh}。` : `${wd.q}，${wd.z.zh}。`;
  // why 只放帮他记住这道题的话；中文意思从哪来的说明给核对的人看，放 prov（页面不显示）
  const why = gloss, common = {why, prov: zhNote(wd), src: src(wd), ...exField(wd)};
  if (wd.kanji) {
    // 收下这个写法在 JMdict 里的所有合法读音（和读音错选项要躲开的是同一套）；解释里只列常用的
    const others = acceptReadings(wd).filter(r => r !== hira(R));
    const allLegal = [...(legalByKanji.get(wd.q) || [])].filter(r => r !== hira(R)).sort(byStr), rare = allLegal.length > others.length;
    const idR = `${wd.idBase}-r`, ds = readingDistractors(wd, idR);
    if (ds) items.push({id: idR, ...base, mode: 'recog', type: 'choice', q: wd.q, word: wd.q, hint: '读法', options: shuffle([R, ...ds], idR), answer: R, covered: 1, ...common});
    items.push({id: `${wd.idBase}-w`, ...base, mode: 'prod', type: 'input', q: wd.q, word: wd.q, hint: '用假名写出读法', answer: R, accept: [R, ...allLegal],
      probe: 1, why: gloss + (others.length ? `这个写法也读 ${others.join('、')}，写哪个都算对。` : '') + (rare ? '写成词典里收的少见读法也算对。' : ''), prov: zhNote(wd), src: src(wd), ...exField(wd)});
  }
  if (wd.z.meaningItem) {
    const idM = `${wd.idBase}-m`, ds = meaningDistractors(wd, idM);
    if (ds) items.push({id: idM, ...base, mode: 'recog', type: 'choice', q: wd.q, word: wd.q, hint: '意思', options: shuffle([wd.z.zh, ...ds], idM), answer: wd.z.zh, oz: true,
      ...(wd.kanji ? {} : {probe: 1}), ...common});
  }
  if (!wd.kanji) {
    // 片假名词只收片假名（平假名判分时会折算成同一个）；平假名词另收 JMdict 里适用于这个读音的通行汉字写法；
    // 释义表里的 acceptExtra 是人工加的别的通行写法（コンピュータ 也收 コンピューター）
    const accept = isKata(wd.q) ? [wd.q] : [wd.q, ...wd.w.kanji.filter(k => !k.tags.some(t => ['rK', 'oK', 'iK', 'sK'].includes(t)) &&
      wd.w.kana.some(r => r.text === R && (r.appliesToKanji.includes('*') || r.appliesToKanji.includes(k.text)))).map(k => k.text)];
    items.push({id: `${wd.idBase}-j`, ...base, mode: 'prod', type: 'input', q: wd.z.zh, qz: true, word: wd.q, hint: kanaHint(wd), answer: wd.q, accept: [...new Set([...accept, ...(wd.z.acceptExtra || [])])], ...common});
  }
  (wd.kanji ? (wd.z.meaningItem ? report.meaning : null) : report.kana)?.push(`${wd.q}${wd.kanji ? '（' + R + '）' : ''} ${wd.z.zh}`);
}

/* ---------- 第四步：每题只有一个正确答案 ---------- */
const seen = new Set(), zhSeen = new Map(), qSeen = new Map();
for (const wd of words) {
  if (zhSeen.has(wd.z.zh)) fail(wd, `中文意思「${wd.z.zh}」和 ${zhSeen.get(wd.z.zh)} 一样，看中文分不开`); zhSeen.set(wd.z.zh, wd.q);
  if (qSeen.has(wd.q)) fail(wd, `写法和 ${qSeen.get(wd.q)} 重复`); qSeen.set(wd.q, wd.x.id);
}
const jItems = items.filter(i => i.id.endsWith('-j'));
for (const it of items) {
  if (seen.has(it.id)) errs.push(`${it.id}：id 重复`); seen.add(it.id);
  if (it.type === 'choice') {
    if (it.options.length !== 4 || new Set(it.options.map(Core.norm)).size !== 4) errs.push(`${it.id}：选项不是四个不同的`);
    if (it.options.filter(o => o === it.answer).length !== 1) errs.push(`${it.id}：正确答案不是刚好一个`);
  }
  if (it.hint === '读法') {
    const wd = words.find(w => w.q === it.q), legal = legalByKanji.get(it.q), segs = align(it.q, it.answer);
    const tail = segs && !segs[segs.length - 1].k ? segs[segs.length - 1].orig : '';
    if (!wd.w.kana.some(k => k.text === it.answer)) errs.push(`${it.id}：正确读音不在 JMdict ${wd.x.jmdict_id} 里`);
    for (const o of it.options) if (o !== it.answer) {
      if (legal.has(hira(o))) errs.push(`${it.id}：错选项 ${o} 是 ${it.q} 的合法读音`);
      if (!o.endsWith(tail)) errs.push(`${it.id}：错选项 ${o} 的送假名和正确答案不同`);
    }
  }
  if (it.hint === '意思') {
    const me = meaningPool.find(m => m.wd.q === it.q);
    for (const o of it.options) if (o !== it.answer) { const m = meaningPool.find(p => p.wd.z.zh === o);
      if (tooClose(me, m)) errs.push(`${it.id}：错选项 ${o} 和正确答案太近`); }
  }
}
// 中文写日语：给了结尾还有对手，提示就锁不住
for (const it of jItems) { const me = words.find(w => w.q === it.word);
  for (const o of rivals(me, true)) errs.push(`${it.id}：提示锁不住，${o.q}（${o.z.zh}）也符合`); }
// 例句的中文用上了哪些编号（按最后出了题的词算）；文件里有、这一级没有词用到的只提醒，不算错
const exZhUsed = new Set(words.filter(wd => exZhOf(wd)).map(wd => String(wd.ex.tatoeba_id)));
const exZhUnused = Object.keys(exZh).filter(k => !exZhUsed.has(k)).sort((a, b) => Number(a) - Number(b) || byStr(a, b));
// order：题库之间的先后（app/core.js 的 mergePacks 用）。容易的级别在前：N5 10、N4 20、N3 30、N2 40、N1 50
const pack = {pack: PACK, order: (6 - Number(String(LV).replace(/\D/g, ''))) * 10, title: `${LV} 单词（OpenJLPT 词表）`,
  source: `OpenJLPT ${LV} 词表（Jonathan Waller 的 JLPT 词表，经 JMdict 校对），读音按 JMdict 3.6.2 复核，例句出自 Tatoeba。来源只有英文释义，中文意思是照英文译的，每道题的解释里写明了。${exZhUsed.size ? '例句的中文是本项目照日语译的，不是来源里原有的。' : ''}由 tools/build_open_vocab.mjs 生成，不要手改。`,
  added: ADDED, license: 'CC BY-SA 4.0（https://creativecommons.org/licenses/by-sa/4.0/）',
  attribution: 'Contains data from OpenJLPT (https://github.com/evanclan/OpenJLPT, CC BY-SA 4.0), which uses JMdict and KANJIDIC2 (EDRDG, https://www.edrdg.org/edrdg/licence.html), Jonathan Waller\'s JLPT lists (https://www.tanos.co.uk/jlpt/, CC BY), and Tatoeba (https://tatoeba.org, CC BY 2.0 FR). 中文释义为本项目照英文译出，同样按 CC BY-SA 4.0 提供。' + (exZhUsed.size ? ' The Chinese translations of the example sentences were made by this project from the Japanese and are likewise provided under CC BY-SA 4.0.' : ''),
  points, items};
errs.push(...Core.validateContent([pack]));

/* ---------- 输出 ---------- */
const lines = ['{'];
for (const k of ['pack', 'order', 'title', 'source', 'added', 'license', 'attribution']) lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(pack[k])},`);
lines.push('  "points": [', pack.points.map(p => '    ' + JSON.stringify(p)).join(',\n'), '  ],');
lines.push('  "items": [', pack.items.map(p => '    ' + JSON.stringify(p)).join(',\n'), '  ]', '}', '');
const text = lines.join('\n');

const count = t => items.filter(i => i.id.endsWith('-' + t)).length;
const sum = [`${LV}：词表 ${list.length} 条，出题 ${words.length} 个词，${items.length} 道题（读音选择 ${count('r')}、读音输入 ${count('w')}、意思选择 ${count('m')}、中文写日语 ${count('j')}），知识点 ${points.length} 个`,
  `跳过 ${report.skipped.length} 个词；写假名的词 ${report.kana.length} 个；写汉字又加了意思题的 ${report.meaning.length} 个`];
console.log(sum.join('\n'));
if (Object.keys(exZh).length) console.log(`例句的中文：用上 ${exZhUsed.size} 句（${items.filter(i => i.ex && i.ex.zh).length} 道题）`);
if (exZhUnused.length) console.log(`提醒：例句中文文件里有、这一级没有词用到的编号 ${exZhUnused.length} 个：${exZhUnused.join('、')}`);
// 一个词另挑（或不要）例句以后，「看中文写日语」那道题的 hint 原来是什么、现在是什么
function exPickLine(c) {
  const wd = words.find(w => w.x.id === c.oid), id = wd && `${wd.idBase}-j`, it = id && items.find(i => i.id === id);
  const head = `- ${c.label} · ${c.oid}：${c.from ? 'Tatoeba ' + c.from.tatoeba_id : '无例句'} → ${c.to ? 'Tatoeba ' + c.to.tatoeba_id + '「' + c.to.ja + '」' : '不要例句'}`;
  if (!wd) return head + '（这个词没有出题）';
  if (!it) return head + '；hint 没有带动（这个词没有「看中文写日语」的题）';
  // 临时换回原来的例句算一遍（不能用副本：rivals 拿 o !== wd 认自己，副本会把自己当成对手）
  const keep = wd.ex; wd.ex = c.from; const was = kanaHint(wd); wd.ex = keep;
  return was === it.hint ? head + `；${id} 的 hint 没变` : head + `；${id} 的 hint 原来「${was}」，现在「${it.hint}」`;
}
const rep = arg('report');
if (rep) {
  const md = ['# 生成报告：' + PACK, '', ...sum.map(s => '- ' + s), '',
    `## 跳过的词（${report.skipped.length}）`, ...report.skipped.map(s => `- ${s.word} · ${s.oid} · JMdict ${s.jmdict_id}：${s.why}`), '',
    `## 自动判断和释义表不一致的「写不写假名」（${report.kanaDiff.length}，以释义表为准）`, ...report.kanaDiff.map(d => `- ${d.word}：JMdict 标记看是${d.jm}，释义表定为${d.table}，出题写作 ${d.q}${d.note ? '。' + d.note : ''}`), '',
    `## 出题时改了写法的（以释义表为准）`, ...zhTable.filter(z => !z.skip && (z.form || (z.kana && hasKanji(z.word)))).map(z => `- ${z.word}（${z.reading}）→ ${z.kana ? z.reading + '（改写假名）' : z.form + (hasKanji(z.word) ? '（换成通行写法）' : '（改写汉字）')}${z.note ? '。' + z.note : ''}`), '',
    `## 意思题的类别（${CATS.length} 类，动词和形容词不分类，按词性挑）`, ...CATS.map(c => `- ${c}：${words.filter(w => w.z.cat === c).length} 个词`), '',
    `## 同类不够、退回同词性补的意思题（${report.catFallback.length}）`, ...report.catFallback.map(s => '- ' + s), '',
    `## 来源英文释义有误、改按 JMdict 译的（${words.filter(w => w.z.enFix).length}）`, ...words.filter(w => w.z.enFix).map(w => `- ${w.q}：来源「${w.en}」，按 JMdict「${w.z.enFix}」`), '',
    `## 同一个 JMdict 编号出现两次的（${report.dupIds.length}）`, ...report.dupIds.map(s => '- ' + s), '',
    `## 判成写假名的词（${report.kana.length}）`, report.kana.join('；'), '',
    `## 写汉字、另加意思题的词（${report.meaning.length}）`, report.meaning.join('；'), '',
    `## 另挑了例句的词（${exPicks.filter(c => c.to).length}）`, ...exPicks.filter(c => c.to).map(exPickLine), '',
    `## 不要例句的词（${exPicks.filter(c => !c.to).length}）`, ...exPicks.filter(c => !c.to).map(exPickLine), '',
    `## 例句的中文（${exZhUsed.size} 句用上了；中文文件里有、这一级没有词用到的 ${exZhUnused.length} 个编号）`, ...exZhUnused.map(id => '- 没用到：Tatoeba ' + id), ''];
  writeFileSync(rep, md.join('\n'));
}
if (errs.length) { console.error(`\n有 ${errs.length} 个问题，没有写文件：\n` + errs.map(e => ' - ' + e).join('\n')); process.exit(1); }
if (argv.includes('--check')) {
  // git 在 Windows 上可能把换行改成 CRLF，比对时不算这个差别
  const same = existsSync(OUT) && readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') === text;
  console.log(same ? `${path.relative(root, OUT)} 和重新生成的一字不差` : `${path.relative(root, OUT)} 和重新生成的不一样`);
  process.exit(same ? 0 : 1);
}
writeFileSync(WRITE_TO || OUT, text);
console.log(`写出 ${WRITE_TO || path.relative(root, OUT)}`);
