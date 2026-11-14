// 核对「日期的念法」那一页（content/know.json 的 k-date）：从页上的表和规律生成 1 到 31 号的念法，逐个对 JMdict 的词条，打印对不上的。
// 只读，不联网，不写任何东西。
// 用法：node tools/check_dates.mjs [--jmdict <jmdict-eng-3.6.2.json 的路径>]
//   默认读素材库：C:\Users\qjuna\Documents\课堂笔记\语言学习\0 素材\日语\JMdict\jmdict-eng-3.6.2.json
// 念法从哪来：
//   - 表里写出来的那几天（「一日 ついたち」这种一组，中文写着「N 号」），照表；
//   - 表里没写的日子照「数字后面加にち」生成。数字的念法脚本只带最普通的那一套（いち、に、さん、ご、ろく、はち，十位 じゅう、にじゅう、さんじゅう）；
//     个位是 7 和 9 时念什么，从表里 17 号、19 号的例子取（脚本自己不写），这样页上写错了这里会对不上。
// 对的标准：JMdict 里有一个词条，汉字写法就是这一天（如「十五日」），释义里有「…day of the month」，读法列表里有这个念法，而且没有标成不规范（ik）。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const jmPath = args.includes('--jmdict') ? args[args.indexOf('--jmdict') + 1]
  : 'C:\\Users\\qjuna\\Documents\\课堂笔记\\语言学习\\0 素材\\日语\\JMdict\\jmdict-eng-3.6.2.json';

const know = JSON.parse(readFileSync(path.join(ROOT, 'content', 'know.json'), 'utf8'));
const pt = know.points.find(p => p.id === 'k-date');
if (!pt) { console.error('know.json 里没有 k-date'); process.exit(2); }
const KN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const kanjiOf = n => (n <= 10 ? KN[n] : (n >= 20 ? KN[Math.floor(n / 10)] : '') + '十' + KN[n % 10]) + '日';

// 1. 表里写出来的：{日子: {kanji, kana}}
// 表的每一行：第一栏是中文（「N 号」或一段说明），第二栏是一串「漢字 かな」。几号从汉字认；第一栏是「N 号」的，要和汉字对得上
const dayOf = new Map(); for (let n = 1; n <= 31; n++) dayOf.set(kanjiOf(n), n);
const listed = new Map(), problems = [];
for (const row of pt.learn.rule.rows) {
  const head = /^(\d+) 号$/.exec(String(row[0]));
  for (const cell of row) {
    if (!Array.isArray(cell)) continue;
    for (const u of cell) {
      const ja = Array.isArray(u) ? u[0] : u, [kanji, kana] = String(ja).split(' '), n = dayOf.get(kanji);
      if (!n || !kana) { problems.push(`表里有一组认不出是几号：${ja}`); continue; }
      if (head && +head[1] !== n) problems.push(`表里写着 ${head[1]} 号，念法那一格却是「${ja}」`);
      if (listed.has(n)) problems.push(`表里 ${n} 号写了两次`);
      listed.set(n, {kanji, kana});
    }
  }
}
// 2. 个位 7、9 的念法从表里 17、19 号的例子取
const onesFrom = n => { const x = listed.get(n); const m = x && /^じゅう(.+)にち$/.exec(x.kana); return m ? m[1] : null; };
const ONES = {1: 'いち', 2: 'に', 3: 'さん', 5: 'ご', 6: 'ろく', 8: 'はち', 7: onesFrom(17), 9: onesFrom(19)};
const TENS = {1: 'じゅう', 2: 'にじゅう', 3: 'さんじゅう'};
if (!ONES[7] || !ONES[9]) problems.push('表里没有 17 号或 19 号的例子，7、9 念什么取不到');
// 数「要死背几天」时不用表：每个数字把常见的几种念法都试一遍（4 よん・よ・し，7 なな・しち，9 きゅう・く），
// JMdict 里只要有一个不是不规范的「数字＋にち」，这一天就算能照规律念。1 到 10 号也这样试，不预先当成要死背
const PLAIN = {1: ['いち'], 2: ['に'], 3: ['さん'], 4: ['よん', 'よ', 'し'], 5: ['ご'], 6: ['ろく'], 7: ['なな', 'しち'], 8: ['はち'], 9: ['きゅう', 'く']};
const plainOf = n => { if (n === 10) return ['じゅうにち']; const t = Math.floor(n / 10), o = n % 10, tens = t ? [TENS[t]] : [''], ones = o ? PLAIN[o] : ['']; return tens.flatMap(a => ones.map(b => a + b + 'にち')); };
const byRule = n => { const t = Math.floor(n / 10), o = n % 10; if (!TENS[t] || (o && !ONES[o])) return null; return TENS[t] + (o ? ONES[o] : '') + 'にち'; };

// 3. JMdict：汉字写法是这一天、释义说的是「几号」的词条
const jm = JSON.parse(readFileSync(jmPath, 'utf8'));
const want = new Map(); for (let n = 1; n <= 31; n++) want.set(kanjiOf(n), n);
const entries = new Map();   // 日子 -> [{id, readings: [{text, ik}], month, days}]
for (const w of jm.words) {
  const ks = w.kanji.filter(k => want.has(k.text));
  if (!ks.length) continue;
  const glosses = w.sense.map(s => s.gloss.map(g => g.text).join(' / '));
  const month = glosses.some(g => /day of the month|the first of the month/.test(g) && !/last day/.test(g));
  if (!month) continue;
  for (const k of ks) {
    const n = want.get(k.text);
    const readings = w.kana.filter(r => r.appliesToKanji.includes('*') || r.appliesToKanji.includes(k.text)).map(r => ({text: r.text, ik: (r.tags || []).includes('ik')}));
    if (!entries.has(n)) entries.set(n, []);
    entries.get(n).push({id: w.id, readings, days: glosses.some(g => /\bdays?\b/.test(g) && !/day of the month/.test(g)), glosses});
  }
}

// 4. 逐天对
const rows = [];
let memo = 0; const both = [];   // both：照规律也念得通（JMdict 列着），页上却教了别的念法的日子
for (let n = 1; n <= 31; n++) {
  const kanji = kanjiOf(n), mine = listed.has(n) ? listed.get(n).kana : byRule(n), how = listed.has(n) ? '表' : '规律';
  const es = entries.get(n) || [];
  const hit = es.find(e => e.readings.some(r => r.text === mine && !r.ik));
  const plain = plainOf(n), ruleHit = es.flatMap(e => e.readings.filter(r => plain.includes(r.text) && !r.ik).map(r => `${r.text}（JMdict ${e.id}）`));
  if (!ruleHit.length) memo++;
  else if (!plain.includes(mine)) both.push(`${n} 号页上教「${mine}」，但 JMdict 也列着 ${ruleHit.join('、')}`);
  const others = [...new Set(es.flatMap(e => e.readings.filter(r => r.text !== mine).map(r => r.text + (r.ik ? '（不规范）' : ''))))];
  rows.push(`${String(n).padStart(2)} 号 ${kanji}　${mine}（${how}）　${hit ? `对上 JMdict ${hit.id}` : '对不上'}${others.length ? `　JMdict 另列：${others.join('、')}` : ''}`);
  if (!es.length) problems.push(`${n} 号：JMdict 里找不到汉字写成「${kanji}」、释义是几号的词条`);
  else if (!hit) problems.push(`${n} 号：页上念「${mine}」，JMdict ${es.map(e => e.id).join('、')} 列的是 ${es.flatMap(e => e.readings.map(r => r.text + (r.ik ? '（不规范）' : ''))).join('、')}`);
  if (n > 1 && !es.some(e => e.days)) problems.push(`${n} 号：「是什么」说这些念法也当几天讲，JMdict 的词条里没有「N days」这一项`);
}
// 「一共 N 天要死背」：照上面逐天试出来的数对背法
const tipN = +((/一共 (\d+) 天/.exec(pt.learn.tip) || [])[1]);
if (tipN !== memo + both.length) problems.push(`背法说要死背 ${tipN} 天，照 JMdict 数出来没有「数字＋にち」念法的 ${memo} 天，加上两种都列着、页上教别的念法的 ${both.length} 天`);

console.log(rows.join('\n'));
console.log(`\n7 念「${ONES[7]}」、9 念「${ONES[9]}」（从表里 17、19 号的例子取）。`);
console.log(`照 JMdict，「几号」的词条里一个「数字＋にち」念法都没有的有 ${memo} 天；两种都列着、页上教的不是「数字＋にち」的有 ${both.length} 天${both.length ? '（' + both.join('；') + '）' : ''}。合起来 ${memo + both.length} 天，背法写的是 ${tipN} 天。`);
if (problems.length) { console.log(`\n对不上的 ${problems.length} 处：\n` + problems.map(p => ' - ' + p).join('\n')); process.exit(1); }
console.log('\n31 天都对上了，没有对不上的。');
