// 教练周报：node tools/coach.mjs <作答记录.jsonl> [--today YYYY-MM-DD] [--content 题库文件夹] [--config config.json]
// 只读：读作答记录、题库和配置，把这一周的弱项、难题、留存、到期量打印出来，不写任何文件。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)(path.join(root, 'app', 'core.js'));

/* ---------- 参数 ---------- */
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i];
  else opt.log = opt.log || args[i];
}
if (!opt.log) {
  console.error('用法：node tools/coach.mjs <作答记录.jsonl> [--today YYYY-MM-DD] [--content 题库文件夹] [--config config.json]');
  process.exit(2);
}
if (!existsSync(opt.log)) { console.error(`找不到作答记录：${opt.log}`); process.exit(1); }
const today = opt.today || Core.localDay(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) { console.error(`--today 要写成 YYYY-MM-DD：${today}`); process.exit(2); }

/* ---------- 读题库、配置、记录（都只读） ---------- */
let cfg = {};
const cfgPath = opt.config || path.join(root, 'config.json');
if (existsSync(cfgPath)) { try { cfg = JSON.parse(readFileSync(cfgPath, 'utf8')); } catch { cfg = {}; } }
const eng = cfg.engine || null;
const dir = opt.content || path.join(root, 'content');
const readPacks = d => readdirSync(d).filter(f => f.endsWith('.json')).sort().map(f => {
  const p = JSON.parse(readFileSync(path.join(d, f), 'utf8')); p.pack = p.pack || f.replace(/\.json$/, ''); return p;
});
const packs = readPacks(dir);
// 用私人素材做的题（content-private/）：和服务一样，只有 config.json 的 privateAudio 指到一个在的文件夹时才算进来
const privDir = path.join(root, 'content-private');
if (!opt.content && typeof cfg.privateAudio === 'string' && cfg.privateAudio && existsSync(cfg.privateAudio) && existsSync(privDir)) packs.push(...readPacks(privDir));
const {points, items} = Core.mergePacks(packs);
const pointById = new Map(points.map(p => [p.id, p])), itemById = new Map(items.map(i => [i.id, i]));

let bad = 0;
const raw = [];
for (const line of readFileSync(opt.log, 'utf8').split(/\r?\n/)) {
  if (!line.trim()) continue;
  try { raw.push(JSON.parse(line)); } catch { bad++; }
}
// 和页面一样先过 Core.tidyLog：丢掉坏的、去掉重复的、按 (d, t) 排好；比 --today 晚的不算
const tidy = Core.tidyLog(raw, {today});
bad += tidy.dropped.bad;
const upto = tidy.log, dupN = tidy.dropped.dup;
const unknownIds = new Set(upto.filter(r => !itemById.has(r.item)).map(r => r.item));

/* ---------- 写法 ---------- */
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const md = d => d.slice(5);
const wd = d => { const [y, m, dd] = d.split('-').map(Number); return WEEK[new Date(y, m - 1, dd).getDay()]; };
const pct = (a, b) => (b ? `${Math.round(100 * a / b)}%` : '—');
const minutes = ms => `${Math.round(ms / 60000)} 分钟`;
const SKILL = {vocab: '单词', grammar: '文法', listening: '听力'};
const MODE = {recog: '看得懂', prod: '写得出'};
const pname = id => { const p = pointById.get(id); return p ? `${p.name}（${p.group}）` : id; };
const iname = it => {
  const q = String(it.q).replace(/\s+/g, ' ');
  const short = q.length > 24 ? q.slice(0, 24) + '…' : q;
  return `${short}${it.hint ? '〔' + it.hint + '〕' : ''}（${SKILL[it.skill] || it.skill}·${MODE[it.mode] || it.mode}）`;
};
const out = [];
const say = (s = '') => out.push(s);

/* ---------- 开头 ---------- */
const from = Core.addDays(today, -6);
say(`日语训练台周报　${from} 到 ${today}`);
if (!upto.length) {
  say('记录里还没有作答。');
  console.log(out.join('\n'));
  process.exit(0);
}
say(`记录一共 ${upto.length} 条，从 ${upto[0].d} 开始，练过 ${new Set(upto.map(r => r.d)).size} 天。` +
    (bad ? `有 ${bad} 行读不懂，跳过了。` : '') + (dupN ? `有 ${dupN} 条重复的只算一次。` : '') +
    (unknownIds.size ? `有 ${unknownIds.size} 道题在题库里已经找不到（${[...unknownIds].slice(0, 5).join('、')}${unknownIds.size > 5 ? ' 等' : ''}），不算进弱项、难题、留存和到期量。` : ''));
// 今天晚到的（排在今天第一条后面、日期更早的，多半是同步进来的）：统计里都算了，今天的课表不看，明天起算进课表
if (tidy.late) say(`今天有 ${tidy.late} 条晚到的记录（日期比今天早、排在今天的作答后面），这一份统计都算进去了；今天的课表不看它们，明天起算进课表。`);

/* ---------- 这一周 ---------- */
say('');
say('【这一周】');
const daily = new Map(Core.dailyStats(upto, eng).map(x => [x.d, x]));   // 摸底开着时，摸底的作答不算新学
const sum = {answers: 0, drill: 0, place: 0, ms: 0, untimed: 0, fresh: 0, review: 0, distinct: 0, firstOk: 0}, missed = [];
for (let i = 0; i < 7; i++) {
  const d = Core.addDays(from, i), x = daily.get(d);
  if (!x) { missed.push(`${md(d)} ${wd(d)}`); continue; }
  for (const k in sum) sum[k] += x[k] || 0;
  const side = [x.drill ? `加练 ${x.drill} 次` : '', x.place ? `摸底 ${x.place} 次` : ''].filter(Boolean).join('、');
  say(`${md(d)} ${wd(d)}　作答 ${x.answers} 次${side ? `（其中${side}）` : ''}，新学 ${x.fresh} 题，复习 ${x.review} 题，` +
      `第一次就答对 ${pct(x.firstOk, x.distinct)}，用时约 ${minutes(x.ms)}${x.untimed ? `（另有 ${x.untimed} 次没记用时）` : ''}`);
}
const came = 7 - missed.length;
if (!came) say('这一周一次都没练。');
else {
  if (missed.length) say(`没练的：${missed.join('、')}`);
  say(`合计：练了 ${came} 天，新学 ${sum.fresh} 题，复习 ${sum.review} 题，用时约 ${minutes(sum.ms)}，平均每天 ${minutes(sum.ms / came)}。`);
}
say(`用时每题最多算 ${Core.ENGINE.MS_CAP / 1000} 秒，走开的那几分钟不算进去。`);

/* ---------- 留存 ---------- */
say('');
say('【留存】到期复习时，当天第一次就答对的比例');
const ret = Core.retention(items, upto, today, eng);
const cell = x => (x.n ? `${x.n} 题对 ${x.ok}（${pct(x.ok, x.n)}）` : '还没有到期复习');
for (const k of ['vocab', 'grammar', 'listening', 'all']) {
  say(`${k === 'all' ? '合计' : SKILL[k]}　近 7 天 ${cell(ret[k].d7)}；近 30 天 ${cell(ret[k].d30)}`);
}
if (ret.all.d30.n && ret.all.d30.n < 30) say('到期复习还不到 30 题，比例只能参考。');

/* ---------- 各级留存 ----------
   每一级间隔到期时答对多少。哪一级明显偏低，就是那一级的间隔对他偏长。只统计，不改排程。
   口径和上面的留存一样（到期的题、当天第一次作答、加练和摸底那一组不算），只是按「来复习前排在哪一级」分开。 */
{
  const lv = new Map(), LADDER = new Set(Core.INTERVALS), pon = Core.placeOn(eng);
  const firstRec = new Map(); for (const r of upto) if (!firstRec.has(r.item)) firstRec.set(r.item, r);
  for (const d of [...new Set(upto.map(r => r.d))].sort()) {
    const st = Core.replay(upto, d, eng, items), seen = new Set();
    for (const r of upto) {
      if (r.d !== d || Core.isDrill(r) || (pon && Core.isPlace(r)) || seen.has(r.item)) continue;
      seen.add(r.item);
      const s = st.get(r.item); if (!s || !s.due || s.due > d || !itemById.has(r.item)) continue;
      const f = firstRec.get(r.item), placed = pon && Core.isPlace(f);
      // 摸底时认得、直接放到 16 到 30 天后的题：只答对过一次，间隔却已经在 16 天以上。
      // 摸底时不认得、还一次都没答对过的题：这是第一次学，不是「学过又答错」，单列一行，免得把下面那一行冲掉。
      const key = s.reps === 1 && s.interval >= 16 ? 'place' : placed && !f.ok && s.reps === 0 ? 'miss' : LADDER.has(s.interval) ? s.interval : 0;
      const x = lv.get(key) || {n: 0, ok: 0}; x.n++; if (r.ok) x.ok++; lv.set(key, x);
    }
  }
  say('');
  say('【各级留存】隔了几天来复习，当天第一次就答对的比例（按次数算，同一道题几天里来了几次就算几次）');
  if (!lv.size) say('还没有到期复习。');
  const name = k => (k === 'place' ? '摸底认得后第一次复习（隔 16 到 30 天）' : k === 'miss' ? '摸底不认得，之后还没答对过' : k === 0 ? '上一次答错，隔天重来' : `隔 ${k} 天那一级`);
  for (const k of [0, ...Core.INTERVALS, 'miss', 'place']) {
    const x = lv.get(k); if (x) say(`${name(k)}　${x.n} 次对 ${x.ok}（${pct(x.ok, x.n)}）${x.n < 30 ? '　不到 30 次，只能参考' : ''}`);
  }
  if (lv.size) say('哪一级明显低于八成五，那一级的间隔对他偏长；高于九成五则偏短。每一级满 30 次再看。');
}

/* ---------- 题型和答错的类别 ----------
   近 30 天、当天第一次作答（加练不算）。今天的课表和摸底分开列：摸底是没学过就先问，正确率本来就低。
   答错的类别是照他答的字粗分的，只用来看趋势。 */
{
  const since = Core.addDays(today, -29), firstSeen = new Set(), acc = new Map(), kinds = new Map();
  let dunno = 0, dkClick = 0, kanji = 0, wrong = 0;
  const hira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const clean = s => hira(String(s ?? '').normalize('NFKC').trim().replace(/[\s。、．.]/g, ''));
  const kana = s => /^[ぁ-ゖー]+$/.test(s);
  const unvoice = s => s.normalize('NFD').replace(/[゙゚]/g, '').normalize('NFC');
  const noSoku = s => s.replace(/っ/g, ''), noLong = s => s.replace(/[ーう]/g, '');
  const DUNNO = ['しらな', 'しらね', 'しらん', 'しりませ', 'したない', 'わから', '知ら', '分から', '不知道', '不会', '忘了'];
  const typed = (a, goods) => {   // 打字题答错，错在哪
    if (!a) return '没答';
    if (DUNNO.some(w => a.startsWith(w))) { dunno++; return '打的是「不知道」一类的话'; }
    const gs = goods.map(clean).filter(kana);
    // 只有答案本身是假名的题（问读音）才算「该打假名却打了汉字」；变形题的答案本来就带汉字
    if (kana(clean(goods[0])) && /[一-龯々]/.test(a)) { kanji++; return '打的是汉字，没打假名'; }
    if (!gs.length || !kana(a)) return null;
    if (gs.some(g => a !== g && unvoice(a) === unvoice(g))) return '只差清浊音';
    if (gs.some(g => noSoku(a) === noSoku(g))) return '只差促音';
    if (gs.some(g => noLong(a) === noLong(g))) return '只差长音';
    return '别的假名写错';
  };
  for (const r of upto) {
    const it = itemById.get(r.item); if (!it || r.d < since || Core.isDrill(r)) continue;
    const k1 = r.d + '|' + r.item; if (firstSeen.has(k1)) continue; firstSeen.add(k1);
    const where = Core.placeOn(eng) && Core.isPlace(r) ? '摸底' : '课表';
    const key = `${where}　${SKILL[it.skill] || it.skill} ${it.type === 'input' ? '打字' : '选择'}`;
    const x = acc.get(key) || {n: 0, ok: 0}; x.n++; if (r.ok) x.ok++; acc.set(key, x);
    if (r.ok) continue;
    wrong++;
    const ansClean = clean(r.ans);
    const goods = [it.answer].concat(it.accept || []).filter(v => typeof v === 'string');
    let kd;
    if (r.dk || ansClean === '不知道') {
      dunno++;
      if (r.dk) dkClick++;
      kd = '打的是「不知道」一类的话';
    } else {
      kd = (it.type === 'input' ? typed(ansClean, goods) : null) ||
        (it.type === 'choice'
          ? (it.skill === 'grammar' ? '文法选错' : it.skill === 'listening' ? '听力选错' : kana(clean(it.answer)) ? '读音选错' : '意思选错')
          : it.skill === 'grammar' ? '变形写错' : '别的打字错');
    }
    kinds.set(kd, (kinds.get(kd) || 0) + 1);
  }
  say('');
  say('【题型】近 30 天，当天第一次作答的正确率');
  if (!acc.size) say('还没有作答。');
  for (const [k, x] of [...acc].sort((a, b) => (a[0] < b[0] ? -1 : 1))) say(`${k}　${x.n} 次对 ${x.ok}（${pct(x.ok, x.n)}）`);
  if (wrong) {
    say('');
    say(`【答错的类别】近 30 天答错 ${wrong} 次（当天第一次作答），照他答的字粗分`);
    for (const [k, v] of [...kinds].sort((a, b) => b[1] - a[1])) say(`${k}　${v} 次`);
    if (kanji) say(`其中 ${kanji} 次打的是汉字：多半是输入法转换了，不一定是不会读，现在照样算答错。`);
    if (dunno) {
      say(`其中 ${dunno} 次是「不知道」一类。`);
      say(`其中点的是「不知道」键 ${dkClick} 次`);
    }
  }
}

/* ---------- 弱项 ---------- */
say('');
say('【弱项】按最近的作答算，近的分量大');
const weak = Core.weakness(items, upto, today, eng);   // 摸底开着时，摸底的作答不算
const by = s => weak.filter(w => w.status === s);
const line = (w, i) => `${i + 1}. ${pname(w.id)}　${w.reason}`;
if (by('weak').length) by('weak').forEach((w, i) => say(line(w, i)));
else say('还没有看得出来的弱项。');
if (by('watch').length) { say('要留意：'); by('watch').forEach((w, i) => say('   ' + line(w, i))); }
const solid = by('solid'), unknown = by('unknown');
if (solid.length) say(`稳的 ${solid.length} 个：${solid.map(w => pointById.get(w.id)?.name || w.id).join('、')}`);
if (unknown.length) {
  const tried = unknown.filter(w => w.n > 0);
  say(`还看不出来的 ${unknown.length} 个（作答不到 ${Core.ENGINE.MIN_ANSWERS} 次，或者复习过的不到 ${Core.ENGINE.MIN_REPEAT} 次）` +
      (tried.length ? `，其中练过的：${tried.map(w => `${pointById.get(w.id)?.name || w.id}（${w.n} 次）`).join('、')}` : '') + '。');
}

/* ---------- 难题 ---------- */
say('');
say('【难题】怎么练都记不住的题');
const hard = Core.leeches(items, upto, today, null, eng);
if (!hard.length) say('没有。（标准：答对过又答错 3 次以上，或者错了 3 次以上、而且错的占四成以上）');
for (const h of hard.slice(0, 15)) {
  say(`- ${h.id}　${iname(h.item)}　答 ${h.n} 次错 ${h.misses} 次${h.lapses ? `，其中答对过又错 ${h.lapses} 次` : ''}`);
  say(`  最近：${h.recent.map(r => `${md(r.d)} ${r.ans == null ? '（没记）' : r.ans || '（空）'} ${r.ok ? '对' : '错'}`).join('；')}`);
  if (h.common) say(`  常答成：${h.common.ans}（${h.common.n} 次）`);
}
if (hard.length > 15) say(`另有 ${hard.length - 15} 道没列出来。`);

/* ---------- 摸底 ---------- */
const ps = Core.placementStats(items, upto, eng);
if (ps) {
  say('');
  say('【摸底】每个词只问一道题，认得的两到四周后再出，不认得的先学');
  say(`有摸底题的词 ${ps.words} 个：摸过 ${ps.probed} 个，还剩 ${ps.left} 个没摸。`);
  if (ps.probed) {
    say(`摸底时认得 ${ps.known} 个${ps.lost ? `（其中 ${ps.lost} 个后来复习答错了，已经改回照普通的词学）` : ''}，不认得 ${ps.unknown} 个${ps.other ? `；另有 ${ps.other} 个是摸底关着时当普通题做的` : ''}。`);
    const ws = Core.wordStats(items, Core.replay(upto, undefined, eng, items));
    say(`学会的词 ${ws.learned} 个，不含摸底认得的 ${ws.placed} 个：计划的起点词汇量本来就假设他认得这些词，再加就重复算了。`);
    say('摸底的作答不算新学、不算弱项和难题、不算答题速度；之后对这些题的复习照常算。');
  }
}

/* ---------- 到期量 ---------- */
say('');
say('【到期量】未来 14 天每天有多少题到期');
const fc = Core.forecast(items, upto, today, 14, eng);
say(`今天还没做的到期题：${fc.today}`);
for (let i = 0; i < fc.days.length; i += 7) say(fc.days.slice(i, i + 7).map(x => `${md(x.d)} ${wd(x.d)} ${x.n}`).join('　'));
if (cfg.reviewCap) {
  const over = fc.days.filter(x => x.n > cfg.reviewCap);
  say(over.length ? `超过复习上限 ${cfg.reviewCap} 的日子：${over.map(x => md(x.d)).join('、')}` : `没有哪天超过复习上限 ${cfg.reviewCap}。`);
}
say('这里只按现在的记录算，以后答错的题会再加进来。');

/* ---------- 开关 ---------- */
say('');
const lessons = [...Core.activeLessons(eng, today)];
say(`出题开关：摸底 ${Core.placeOn(eng) ? '开' : '关'}；按弱项排先后 ${eng && eng.weak ? '开' : '关'}；本周课堂 ${lessons.length ? lessons.map(pname).join('、') : '没设'}；加练记录${Core.drillMode(eng) === 'schedule' ? '当成正式复习' : '只计入统计'}。`);

console.log(out.join('\n'));
