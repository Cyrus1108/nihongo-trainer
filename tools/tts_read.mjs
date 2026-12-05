// 给「答完念一遍」批量配音：单词的读法、文法的整句，向 ElevenLabs 的接口一句一句要录音，存进 app/audio/read/ 并登记到 index.json。
//
// 这个脚本由 Cyrus 自己在终端里运行。密钥不写进任何文件，也不打印：
//   环境变量 ELEVENLABS_API_KEY 里有就用它；没有就在运行时问一次，贴上去按回车（不显示，用完就没了）。
// 规矩（照 CLAUDE.md「配音」）：一次只发一句；出错就停，不重试；已经录过的不再录（所以可以分几次跑、中途停了再接着跑）。
//
// 用法：
//   node tools/tts_read.mjs --dry        只数一数要录多少句、多少字，不联网
//   node tools/tts_read.mjs --try        先录 6 句试试（3 个单词读法、3 句文法整句）
//   node tools/tts_read.mjs              把剩下的全录完（一千四百句大约四十分钟；中途可以关掉，下次接着录）
//   --only word 或 --only sentence       只录单词读法，或只录文法整句
//   --limit N                            只录前 N 句
//   --ab N                               对照：挑前 N 个写得出汉字的词，假名录一遍（照常登记），汉字再录一遍（放 _ab/，不登记进正式的表）。
//                                        只写 --ab 就只做对照；和 --only、--limit 一起写就两样都做
//   --redo <读法>                         只把这个词改成给汉字重录（假名那一遍中间停了的时候用），可以写好几次：--redo うんどう --redo ...
//                                        交出去的是这个词在题库里唯一的汉字写法；录好的覆盖正式文件夹里的同名文件，原来那个改名成 <名字>.kana.mp3 留在 _ab/，
//                                        登记表那一条的 said 改成汉字、加一条 note。一个读法对着几种写法、没有汉字写法、还没录过的，一句都不发。
//                                        不能和 --only、--limit、--ab、--try、--list 一起写。加 --dry 只打印要重录什么，不联网
//   --ask                                不用电脑里存着的那把密钥，运行时另外贴一把（存着的那把不是这个帐号的、或者失效了的时候用）
//   --log <作答记录>                      他做过的题排在前面先录。不写就自己去主文件夹的 progress/reviews.jsonl 找（只读）
//   --list <文件>                         把要念的清单写成 JSON（核对用），不联网
//   --out <文件夹>                        录音放哪（默认 app/audio/read，测试时换成临时文件夹）
//
// 声音：amuro（voice_id 在下面），模型 eleven_v4。单词读法不带语气标记（一个词才三四个字）；
// 文法整句前面加 TAG（2026-11-14 他说要带一点中气，不要全是温文尔雅）。登记表里记下当时发出去的原话。
//
// 念什么，要和页面 app/app.js 里的 readingOf、sentenceOf、leadOf 一样（那边改了这里也要改）。登记表按「要念的文字」登记，页面照同样的文字去找。
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)(path.join(root, 'app/core.js'));
const VOICE = '9wuWjGIR6FYAWDzxx9um', MODEL = 'eleven_v4', FORMAT = 'mp3_44100_128', TAG = '[confident] ';
// 一次要发出去的字数超过这个数就先停下来（开工单：点数预计超过一万要先问他）。TTS_CAP 只能把它调小，测试用
const CAP = Math.min(10000, Number(process.env.TTS_CAP) || 10000);
// 测试时可以把接口换成本机的假服务；只认 127.0.0.1，免得密钥被带到别处
const FAKE = /^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(process.env.TTS_API || '');
const API = FAKE ? process.env.TTS_API : 'https://api.elevenlabs.io/v1';

const args = process.argv.slice(2), flag = n => args.includes(n), val = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const num = n => val(n) ? Math.max(1, parseInt(val(n), 10) || 1) : 0;
const dry = flag('--dry'), only = val('--only'), listFile = val('--list'), limit = num('--limit'), ab = num('--ab');
// --redo 可以写好几次，所以不能用 val（它只认第一个）
const redo = [];
for (let i = 0; i < args.length; i++) if (args[i] === '--redo') {
  const v = args[i + 1];
  if (!v || v.startsWith('--')) { console.error('--redo 后面要写一个读法，例如 --redo うんどう。什么都没发。'); process.exit(5); }
  if (!redo.includes(v.trim())) redo.push(v.trim());
}
if (redo.length) {
  const clash = ['--only', '--limit', '--ab', '--try', '--list'].filter(flag);
  if (clash.length) { console.error(`--redo 不能和 ${clash.join('、')} 一起写（不猜你的意思）。什么都没发。`); process.exit(5); }
}

// ---------- 念什么 ----------
const packs = readdirSync(path.join(root, 'content')).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(readFileSync(path.join(root, 'content', f), 'utf8')));
const items = Core.mergePacks(packs).items;
// 下面两个范围里的字：假名是 U+3040 到 U+30FF，汉字是 U+4E00 到 U+9FFF（和 app/app.js 的 KANA、JA_TEXT 是同一个范围）
const KANA = /^[぀-ヿー・]+$/, JA_TEXT = /^[぀-ヿ一-鿿々ー・、。？！「」〜～0-9０-９\s]+$/;
const isJa = t => /[぀-ヿ]/.test(t) && JA_TEXT.test(t);
const hasKanji = t => /[一-鿿々]/.test(t);
const readingOf = it => {
  if (KANA.test(it.answer)) return it.answer;
  const w = it.word || (it.qz ? '' : it.q);
  const sib = w && items.find(x => x.skill === 'vocab' && (x.word || (x.qz ? '' : x.q)) === w && KANA.test(x.answer));
  return sib ? sib.answer : it.qz ? '' : it.q;
};
const sentenceOf = it => {
  if (it.q.includes('（　）') && !it.qz) return it.oz ? '' : it.q.replace('（　）', it.answer);
  if (!it.oz && isJa(it.answer)) return (it.accept || []).find(a => KANA.test(a)) || it.answer;
  if (!it.qz && isJa(it.q)) return it.q;
  const m = it.q.match(/「([^」]+)」/); return m && isJa(m[1]) ? m[1] : '';
};
const leadOf = it => {
  if (typeof it.say === 'string') return it.say;
  if (it.skill === 'listening') return '';   // 听力题已经有自己的录音
  return (it.skill === 'vocab' ? readingOf(it) : sentenceOf(it)).replace(/[〜～]/g, '').replace(/—+/g, ' ');
};

// 他做过的题排在前面先录。记录只读，不写。在工作树里跑时，记录在主文件夹。
const findLog = () => {
  const here = path.join(root, 'progress/reviews.jsonl'); if (existsSync(here)) return here;
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
    const main = path.join(path.dirname(common), 'progress/reviews.jsonl'); return existsSync(main) ? main : '';
  } catch (e) { return ''; }
};
const logFile = val('--log') || findLog(), seen = new Set();
if (logFile) for (const l of readFileSync(logFile, 'utf8').split('\n')) { if (l.trim()) try { seen.add(JSON.parse(l).item); } catch (e) { /* 跳过读不出来的行 */ } }
const want = new Map();   // 要念的文字 -> {kind, met, forms}
for (const it of items) {
  const text = leadOf(it).trim(); if (!text) continue;
  const kind = it.skill === 'vocab' ? 'word' : 'sentence', old = want.get(text) || {kind, met: false, forms: []};
  // 这个读法对应的词怎么写（带汉字的才记）。同一个读法对着好几种写法的（はし：橋、箸），对照时不用
  const form = kind === 'word' && typeof it.say !== 'string' ? (it.word || (it.qz ? '' : it.q)) : '';
  if (form && hasKanji(form) && JA_TEXT.test(form) && !old.forms.includes(form)) old.forms.push(form);
  want.set(text, {kind: old.kind === 'sentence' ? 'sentence' : kind, met: old.met || seen.has(it.id), forms: old.forms});
}
let list = [...want].map(([text, v]) => ({text, ...v})).filter(x => !only || x.kind === only);
list = [...list.filter(x => x.met), ...list.filter(x => !x.met)];
const sayOf = x => (x.kind === 'sentence' ? TAG : '') + x.text;

// ---------- 已经录了哪些 ----------
const dir = path.resolve(val('--out') || path.join(root, 'app/audio/read')), abDir = path.join(dir, '_ab');
const book = d => { const file = path.join(d, 'index.json'); return {dir: d, file, index: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}}; };
const main = book(dir), side = book(abDir);
const done = (b, t) => b.index[t] && existsSync(path.join(b.dir, b.index[t].file));
const todo = list.filter(x => !done(main, x.text));
const len = s => [...s].length, chars = a => a.reduce((n, j) => n + len(j.said), 0);
const count = (a, k) => a.filter(x => x.kind === k).length;
console.log(`题库里要念的：单词读法 ${count(list, 'word')} 句，文法整句 ${count(list, 'sentence')} 句，其中他做过的题里有 ${list.filter(x => x.met).length} 句。已经录了 ${list.length - todo.length} 句。`);
console.log(`还没录的：单词读法 ${count(todo, 'word')} 句，文法整句 ${count(todo, 'sentence')} 句，连语气标记共 ${todo.reduce((n, x) => n + len(sayOf(x)), 0)} 个字。`);
if (listFile) { writeFileSync(listFile, JSON.stringify(list.map(x => ({text: x.text, kind: x.kind, met: x.met, said: sayOf(x), forms: x.forms, done: !!done(main, x.text)})), null, 1), 'utf8'); console.log(`清单写在 ${listFile}`); }
// ---------- --redo：只把某几个词改成给汉字重录 ----------
// 文件名还是按假名算（页面按要念的文字找录音）；原来假名那一遍改名留在 _ab/。先全部核对，有一个不行就一句都不发
const fileOf = t => createHash('sha1').update(t, 'utf8').digest('hex').slice(0, 12) + '.mp3';
const kanaOf = name => name.replace(/\.mp3$/, '') + '.kana.mp3';
const pad = n => String(n).padStart(2, '0');
const today = (d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)(new Date());   // 本地日期（toISOString 是 UTC，早上八点前会差一天）
const redoJobs = [];
if (redo.length) {
  const bad = [];
  for (const t of redo) {
    const x = want.get(t), name = fileOf(t), cur = main.index[t];
    if (!x) bad.push(`「${t}」：题库里没有要念这个读法的题。`);
    else if (x.kind !== 'word') bad.push(`「${t}」：文法题也念这几个字，登记的是整句那一种（带语气标记），不在这里改。`);
    else if (!x.forms.length) bad.push(`「${t}」：题库里没有带汉字的写法，没有汉字可以交出去。`);
    else if (x.forms.length > 1) bad.push(`「${t}」：一个读法对着好几种写法（${x.forms.join('、')}），不知道该交哪一个。`);
    else if (!cur || !existsSync(path.join(dir, cur.file))) bad.push(`「${t}」：${dir} 里还没有它的录音，没有可以换的。`);
    else if (cur.file !== name) bad.push(`「${t}」：登记表里的文件名是 ${cur.file}，不是按读法算出来的 ${name}，先查清楚再换。`);
    else if (cur.said === x.forms[0]) bad.push(`「${t}」：已经是给汉字「${x.forms[0]}」录的了。`);
    else if (existsSync(path.join(abDir, kanaOf(name)))) bad.push(`「${t}」：${path.join(abDir, kanaOf(name))} 已经有了（以前留下的假名那一遍），不覆盖它。`);
    else redoJobs.push({text: t, said: x.forms[0], kind: 'word', book: main, redo: true, name});
  }
  if (bad.length) { console.error(`这一次不重录，什么都没发：\n${bad.map(s => '  ' + s).join('\n')}`); process.exit(6); }
  for (const j of redoJobs) console.log(`重录「${j.text}」：交出去的字是「${j.said}」，覆盖 ${path.join(dir, j.name)}，原来那个改名留成 ${path.join(abDir, kanaOf(j.name))}`);
}
if (dry || listFile) process.exit(0);

// ---------- 这一次录哪些 ----------
const job = (x, said, b) => ({text: x.text, said, kind: x.kind, book: b});
const usual = redo.length ? [] : flag('--try') ? [...todo.filter(x => x.kind === 'word').slice(0, 3), ...todo.filter(x => x.kind === 'sentence').slice(0, 3)]
  : ab && !only && !limit ? [] : limit ? todo.slice(0, limit) : todo;
const jobs = [...usual.map(x => job(x, sayOf(x), main)), ...redoJobs];
if (ab) {
  // 对照：同一个词，假名一遍（正式的，照常登记），汉字一遍（放 _ab/）。只挑读法和写法一对一的词
  const pick = [...want].map(([text, v]) => ({text, ...v})).filter(x => x.kind === 'word' && x.forms.length === 1);
  const first = [...pick.filter(x => x.met), ...pick.filter(x => !x.met)].slice(0, ab);
  for (const x of first) {
    if (!done(main, x.text) && !jobs.some(j => j.book === main && j.text === x.text)) jobs.push(job(x, x.text, main));
    if (!done(side, x.text)) jobs.push(job(x, x.forms[0], side));
  }
  console.log(`对照：挑了 ${first.length} 个词，假名和汉字各录一遍（汉字那一遍放 ${abDir}）。`);
}
if (!jobs.length) { console.log('这一次没有要录的。'); process.exit(0); }
if (chars(jobs) > CAP && !flag('--over')) { console.error(`这一次要发出去 ${chars(jobs)} 个字，超过 ${CAP}。先停下来，和 Claude 说一声再跑。`); process.exit(3); }
// 真的接口只在他自己的终端里跑。他的电脑里本来就存着密钥（环境变量），Claude 的自动测试一不小心就会真的花掉点数，所以不在终端里就不发。
if (!FAKE && !process.stdout.isTTY && !flag('--here')) { console.error('这个脚本要在终端里由你自己运行（不在终端里就什么都不发）。'); process.exit(4); }

// ---------- 密钥 ----------
const askKey = () => new Promise(res => {
  const tty = !!process.stdin.isTTY; let muted = false, got = false;
  const out = new Writable({write(chunk, enc, cb) { if (!muted) process.stdout.write(chunk, enc); cb(); }});
  const rl = createInterface({input: process.stdin, output: out, terminal: tty});
  rl.question(tty ? '贴上 ElevenLabs 的密钥再按回车（不会显示出来，也不会存下来）：' : '', a => { got = true; rl.close(); if (tty) process.stdout.write('\n'); res(a.trim()); });
  muted = true;   // 问完这一句就不再回显，贴上去的密钥不会出现在屏幕上
  rl.on('close', () => { if (!got) res(''); });
});
const envKey = flag('--ask') ? '' : (process.env.ELEVENLABS_API_KEY || '').trim(), key = envKey || await askKey();
if (!key) { console.error('没有拿到密钥，什么都没发。'); process.exit(2); }
if (envKey) console.log('密钥：用的是电脑里已经存着的那一把（环境变量 ELEVENLABS_API_KEY）。');
const hide = s => String(s).split(key).join('***');

// ---------- 录 ----------
const save = b => {
  const tmp = b.file + '.tmp';
  writeFileSync(tmp, JSON.stringify(Object.fromEntries(Object.keys(b.index).sort().map(k => [k, b.index[k]])), null, 1) + '\n', 'utf8');
  renameSync(tmp, b.file);
};
console.log(`这一次录 ${jobs.length} 句，共 ${chars(jobs)} 个字。`);
let ok = 0, sent = 0;
for (const j of jobs) {
  const at = `第 ${ok + 1} 句「${j.said}」`;
  let r;
  try {
    r = await fetch(`${API}/text-to-speech/${VOICE}?output_format=${FORMAT}`, {method: 'POST', headers: {'xi-api-key': key, 'Content-Type': 'application/json'}, body: JSON.stringify({text: j.said, model_id: MODEL})});
  } catch (e) { console.error(`${at}发不出去：${hide(e.message)}。停在这里，没有重试。`); break; }
  if (!r.ok) { console.error(`${at}被拒了（${r.status}）：${hide((await r.text()).slice(0, 400))}\n停在这里，没有重试。把上面这段话贴给 Claude。`); break; }
  const bytes = Buffer.from(await r.arrayBuffer());
  const isMp3 = bytes.subarray(0, 3).toString('latin1') === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
  if (!isMp3 || bytes.length < 1000) { console.error(`${at}拿到的不是 MP3（${bytes.length} 字节）。停在这里，没有重试。`); break; }
  const name = fileOf(j.text);
  mkdirSync(j.book.dir, {recursive: true});
  let kept = '';
  if (j.redo) {
    // 录音已经拿到了才动原来的文件：先把假名那一遍改名挪进 _ab/，再写新的
    kept = path.join(abDir, kanaOf(name));
    if (existsSync(kept)) { console.error(`${at}：${kept} 已经有了，不覆盖它。停在这里，原来的文件没动。`); break; }
    mkdirSync(abDir, {recursive: true});
    renameSync(path.join(j.book.dir, name), kept);
  }
  writeFileSync(path.join(j.book.dir, name), bytes);
  j.book.index[j.text] = j.redo ? {...j.book.index[j.text], file: name, said: j.said, kind: j.kind, note: `假名那一遍中间停了，换成了给汉字录的这一遍（${today}）`}
    : {file: name, said: j.said, kind: j.kind};
  save(j.book);
  ok++; sent += len(j.said);
  if (jobs.length <= 10) console.log(`录好：${j.said}  →  ${path.join(j.book.dir, name)}${kept ? `（原来那个留在 ${kept}）` : ''}`);
  else if (ok % 25 === 0 || ok === jobs.length) console.log(`录好 ${ok} / ${jobs.length}（刚才这一句：${j.said}）`);
  await new Promise(res => setTimeout(res, 350));   // 一句一句来，中间歇一下
}
console.log(`这次录好 ${ok} 句，发出去 ${sent} 个字。正式的还剩 ${[...want.keys()].filter(t => !done(main, t)).length} 句没录。`);
process.exitCode = ok < jobs.length ? 1 : 0;   // 不直接 process.exit：Windows 上刚联过网就强行退出，Node 会报一个内部错误
