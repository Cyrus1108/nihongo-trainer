// 给「答完念一遍」批量配音：单词的读法、文法的整句，向 ElevenLabs 的接口一句一句要录音，存进 app/audio/read/ 并登记到 index.json。
//
// 这个脚本由 Cyrus 自己运行。密钥不写进任何文件，也不打印：
//   环境变量 ELEVENLABS_API_KEY 里有就用它；没有就在运行时问一次，贴上去按回车（不显示，用完就没了）。
// 规矩（照 CLAUDE.md「配音」）：一次只发一句；出错就停，不重试；已经录过的不再录（所以可以分几次跑、中途停了再接着跑）。
//
// 用法：
//   node tools/tts_read.mjs --dry        只数一数要录多少句、多少字，不联网
//   node tools/tts_read.mjs --try        先录 6 句试试（3 个单词读法、3 句文法整句），并打印录之前和之后帐号用掉的字数，看清是怎么计费的
//   node tools/tts_read.mjs              把剩下的全录完（一千四百句大约四十分钟；中途可以关掉，下次接着录）
//   --ask                                不用电脑里存着的那把密钥，运行时另外贴一把（存着的那把不是这个帐号的、或者失效了的时候用）
//   --limit N                            只录前 N 句
//   --only word 或 --only sentence       只录单词读法，或只录文法整句
//   --log <作答记录>                      他做过的题排在前面先录。不写就自己去主文件夹的 progress/reviews.jsonl 找（只读）
//   --list <文件>                         把要念的清单写成 JSON（核对用），不联网
//   --out <文件夹>                        录音放哪（默认 app/audio/read，测试时换成临时文件夹）
//
// 声音：amuro（voice_id 在下面），模型 eleven_v4。单词读法不带语气标记（一个词才三四个字，标记比词还贵）；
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
const dry = flag('--dry'), only = val('--only'), listFile = val('--list');
const limit = val('--limit') ? Math.max(1, parseInt(val('--limit'), 10) || 1) : Infinity;

// ---------- 念什么 ----------
const packs = readdirSync(path.join(root, 'content')).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(readFileSync(path.join(root, 'content', f), 'utf8')));
const items = Core.mergePacks(packs).items;
// 下面两个范围里的字：假名是 U+3040 到 U+30FF，汉字是 U+4E00 到 U+9FFF（和 app/app.js 的 KANA、JA_TEXT 是同一个范围）
const KANA = /^[぀-ヿー・]+$/, JA_TEXT = /^[぀-ヿ一-鿿々ー・、。？！「」〜～0-9０-９\s]+$/;
const isJa = t => /[぀-ヿ]/.test(t) && JA_TEXT.test(t);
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
const want = new Map();   // 要念的文字 -> {kind, met}
for (const it of items) {
  const text = leadOf(it).trim(); if (!text) continue;
  const kind = it.skill === 'vocab' ? 'word' : 'sentence', old = want.get(text);
  want.set(text, {kind: old && old.kind === 'sentence' ? 'sentence' : kind, met: (old && old.met) || seen.has(it.id)});
}
let list = [...want].map(([text, v]) => ({text, ...v})).filter(x => !only || x.kind === only);
list = [...list.filter(x => x.met), ...list.filter(x => !x.met)];
const sayOf = x => (x.kind === 'sentence' ? TAG : '') + x.text;

// ---------- 已经录了哪些 ----------
const dir = path.resolve(val('--out') || path.join(root, 'app/audio/read')), indexFile = path.join(dir, 'index.json');
const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : {};
const done = t => index[t] && existsSync(path.join(dir, index[t].file));
const todo = list.filter(x => !done(x.text));
const chars = a => a.reduce((n, x) => n + [...sayOf(x)].length, 0);
const count = (a, k) => a.filter(x => x.kind === k).length;
console.log(`题库里要念的：单词读法 ${count(list, 'word')} 句，文法整句 ${count(list, 'sentence')} 句，其中他做过的题里有 ${list.filter(x => x.met).length} 句。已经录了 ${list.length - todo.length} 句。`);
console.log(`还没录的：单词读法 ${count(todo, 'word')} 句，文法整句 ${count(todo, 'sentence')} 句，连语气标记共 ${chars(todo)} 个字。`);
if (listFile) { writeFileSync(listFile, JSON.stringify(list.map(x => ({text: x.text, kind: x.kind, met: x.met, said: sayOf(x), done: !!done(x.text)})), null, 1), 'utf8'); console.log(`清单写在 ${listFile}`); }
if (dry || listFile || !todo.length) process.exit(0);

const batch = flag('--try') ? [...todo.filter(x => x.kind === 'word').slice(0, 3), ...todo.filter(x => x.kind === 'sentence').slice(0, 3)] : todo.slice(0, limit);
if (chars(batch) > CAP && !flag('--over')) { console.error(`这一次要发出去 ${chars(batch)} 个字，超过 ${CAP}。先停下来，和 Claude 说一声再跑。`); process.exit(3); }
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
const used = async () => {   // 帐号这个月用掉了多少字（看计费用；查不到不算错）
  try { const r = await fetch(`${API}/user/subscription`, {headers: {'xi-api-key': key}}); if (!r.ok) return null; const j = await r.json(); return typeof j.character_count === 'number' ? {used: j.character_count, limit: j.character_limit} : null; } catch (e) { return null; }
};
const saveIndex = () => {
  const tmp = indexFile + '.tmp';
  writeFileSync(tmp, JSON.stringify(Object.fromEntries(Object.keys(index).sort().map(k => [k, index[k]])), null, 1) + '\n', 'utf8');
  renameSync(tmp, indexFile);
};
mkdirSync(dir, {recursive: true});
const before = await used();
console.log(before ? `开始前：帐号这个月用了 ${before.used} / ${before.limit} 字。` : '开始前：查不到帐号的用量（密钥没有开「读取用量」的权限也会这样，不影响录音）。');
console.log(`这一次录 ${batch.length} 句，共 ${chars(batch)} 个字。`);
let ok = 0, sent = 0;
for (const x of batch) {
  const said = sayOf(x), at = `第 ${ok + 1} 句「${x.text}」`;
  let r;
  try {
    r = await fetch(`${API}/text-to-speech/${VOICE}?output_format=${FORMAT}`, {method: 'POST', headers: {'xi-api-key': key, 'Content-Type': 'application/json'}, body: JSON.stringify({text: said, model_id: MODEL})});
  } catch (e) { console.error(`${at}发不出去：${hide(e.message)}。停在这里，没有重试。`); break; }
  if (!r.ok) { console.error(`${at}被拒了（${r.status}）：${hide((await r.text()).slice(0, 400))}\n停在这里，没有重试。把上面这段话贴给 Claude。`); break; }
  const bytes = Buffer.from(await r.arrayBuffer());
  const isMp3 = bytes.subarray(0, 3).toString('latin1') === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
  if (!isMp3 || bytes.length < 1000) { console.error(`${at}拿到的不是 MP3（${bytes.length} 字节）。停在这里，没有重试。`); break; }
  const name = createHash('sha1').update(x.text, 'utf8').digest('hex').slice(0, 12) + '.mp3';
  writeFileSync(path.join(dir, name), bytes);
  index[x.text] = {file: name, said, kind: x.kind};
  saveIndex();
  ok++; sent += [...said].length;
  if (batch.length <= 10) console.log(`录好：${said}  →  ${path.join(dir, name)}`);
  else if (ok % 25 === 0 || ok === batch.length) console.log(`录好 ${ok} / ${batch.length}（刚才这一句：${x.text}）`);
  await new Promise(res => setTimeout(res, 350));   // 一句一句来，中间歇一下
}
const after = await used();
console.log(`这次录好 ${ok} 句，发出去 ${sent} 个字。还剩 ${todo.length - ok} 句没录。`);
if (before && after) console.log(`结束后：帐号这个月用了 ${after.used} / ${after.limit} 字，这次多用了 ${after.used - before.used}。`);
process.exitCode = ok < batch.length ? 1 : 0;   // 不直接 process.exit：Windows 上刚联过网就强行退出，Node 会报一个内部错误
