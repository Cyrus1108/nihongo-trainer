// 做出装进安卓 App 的那一份页面：同一份 app/ 的页面、content/ 的题库和 app/audio/ 的录音，加上 android/web/android.js 这层接线。
// 照 tools/build_phone.mjs 的办法，但接线换成 App 自己的文件和安卓的语音，不连网。不带 content-private/ 和いろどり的录音。
// 用法：node android/make_web.mjs --out <输出文件夹> [--test 1 [--test-seed <合成的记录>]]
// 只允许测试版带合成记录，默认种子为空。
//   --test  测试版：state.json 里 testMode 为真，页面的 ?selftest、?fakevoice 才起作用（自检会往 App 的记录里写一整天的假作答，只装在模拟器里）
// 只读项目里的文件，只写输出文件夹（要么不存在，要么是空的，要么是上一次自己做出来的）。
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, unlinkSync, rmdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const fail = m => { console.error(m); process.exit(1); };   // 要在第一次用它之前定义（const 在定义之前用会抛错、印一整段调用栈）
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); if (args[i + 1] !== undefined && !args[i + 1].startsWith('--')) opt[k] = args[++i]; else opt[k] = '1'; }
const usage = '用法：node android/make_web.mjs --out <输出文件夹> [--test 1 [--test-seed <合成的记录>]]';
if ('log' in opt) { console.error('--log 不再收：公用的包不带个人记录（seed-log.json 一律是 []），记录靠同步。本机测试要种子，用 --test 1 --test-seed <合成的记录>\n' + usage); process.exit(2); }
for (const k of Object.keys(opt)) if (!['out', 'test', 'test-seed'].includes(k)) { console.error(`不认识的参数 --${k}\n${usage}`); process.exit(2); }
if (!opt.out || opt.out === '1') { console.error(usage); process.exit(2); }
const test = opt.test !== undefined && opt.test !== '0' && opt.test !== 'false';
if (opt['test-seed'] !== undefined && !test) { console.error('--test-seed 只给测试版（--test 1）用：正式的包和发布的内容不带记录'); process.exit(2); }
if (opt['test-seed'] === '1' && !existsSync('1')) { console.error('--test-seed 后面要给一个文件'); process.exit(2); }
const out = path.resolve(opt.out);
if (out === root || root.startsWith(out + path.sep) || out.startsWith(path.join(root, 'app')) || out.startsWith(path.join(root, 'content'))) { console.error('输出文件夹不能是项目本身或它的 app、content'); process.exit(2); }
const read = f => readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');

/* ---------- 页面 ---------- */
const html = read('app/index.html');
const bodyAt = html.indexOf('<body>'), coreAt = html.indexOf('<script src="core.js">');
if (bodyAt < 0 || coreAt < 0 || coreAt < bodyAt) fail('app/index.html 的样子变了，找不到 <body> 或 <script src="core.js">');
const body = html.slice(bodyAt + 6, coreAt);
if (!body.includes('id="screen"') || /<head[\s>]/i.test(body)) fail('app/index.html 的样子变了，找不到页面主体');
// 页面里对着「本机服务」说的话，App 里换个说法。每句必须正好出现一次，页面改了这里会停下来提醒。
// 原因都由 android.js 记在 window.__android.last（或接口回的原话），原样印出来，不猜。
const WHY = '((window.__android && window.__android.last) || "没有拿到原因")';
let app = read('app/app.js');
for (const [a, b] of [
  // fetch 本身抛错（android.js 正常情况下不会让它抛，抛了就是接线没装上）
  ["halt('连不上本地服务', '请双击「启动.bat」重新打开。')", `halt('读不到进度', ${WHY} + '。请把这一屏截图发到对话里。')`],
  // android.js 读不到题库或记录时回 503 并带上原因，页面走的是这一句
  ["halt('读不到进度', `服务说：${stateErr}。关掉黑色窗口，再双击「启动.bat」。`)", "halt('读不到进度', `${stateErr}。请把这一屏截图发到对话里。`)"],
  // 存作答失败：没存上的还在这一页的内存里，重试会再写
  // 原因由 android.js 放在回复的 error 里，页面拿它当 cause；这里不再重复，也不说「服务」
  ["cause = `服务回了 ${r.status}${why ? `：${why}` : ''}。`;", "cause = `${why || `存不进（${r.status}）`}。`;"],
  ['条作答还没存进文件。本地服务可能已经关了，请重新双击「启动.bat」，再点重试。', '条作答还没存进 App 的记录文件。这一页先不要关，再点重试。'],
  // 存标记失败
  ["showAlert('这题的标记没记上。本地服务可能已经关了，请重新双击「启动.bat」再标一次。', false)", `showAlert('这题的标记没记上（' + ${WHY} + '）。', false)`],
  // 被拒收的作答（android.js 回 400）：App 里没有「服务」
  ["parts.push(`有 ${rejected.length} 条作答被服务拒收，没有存进文件${whys.length ? `（服务说：${whys.join('；')}）` : ''}。`);",
   "parts.push(`有 ${rejected.length} 条作答格式不对，没有存进 App 的记录文件${whys.length ? `（${whys.join('；')}）` : ''}。`);"],
  // 没有日语语音时的说明：App 里不是换浏览器能解决的，原因由 android.js 另外写在主界面上
  ["notes.push('这个浏览器没有日语语音，没录配音的听力题今天不出。换 Chrome 或 Edge 打开通常会有。')", "notes.push('没录配音的听力题今天不出。')"],
]) { if (app.split(a).length !== 2) fail(`app/app.js 里找不到这句话，或者不止一处：${a}`); app = app.split(a).join(b); }
// 剩下提到「启动.bat」的几句只在 accepts 不全时出现；App 的 state.json 里 accepts 是全的，走不到
const inline = s => s.replace(/<\/script/gi, '<\\/script');
const page = `<!doctype html>
<html lang="zh-Hans"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="connect-src 'self'; form-action 'none'">
<!-- 页面本身只向 app.local 要东西（壳的拦截器也只放行它）；WebSocket 不经过拦截器，装了联网权限以后靠这一句挡住往外连 -->

<title>日语训练台</title>
<style>
[hidden]{display:none!important}
${read('app/style.css')}
</style>
</head><body>
${body.trim()}
<script>
${inline(readFileSync(path.join(here, 'web', 'android.js'), 'utf8').replace(/\r\n/g, '\n'))}
</script>
<script>
${inline(read('app/core.js'))}
</script>
<script>
${inline(app)}
</script>
</body></html>
`;

/* ---------- 题库、配置、录音登记 ---------- */
// 只限私人使用的题库放 content-private/。放回了 content/（11-14 以前叫 content/private-*.json）就会被并进 state.json，
// 发布时按路径查的那道闸看不出来：文件名带 private 的一律停下
const privatePacks = readdirSync(path.join(root, 'content')).filter(f => f.endsWith('.json') && /private/i.test(f));
if (privatePacks.length) fail(`content/ 里有只限私人使用的题库，不做：${privatePacks.join('、')}。挪回 content-private/ 再做`);
const packs = readdirSync(path.join(root, 'content')).filter(f => f.endsWith('.json')).sort().map(f => {
  const p = JSON.parse(read('content/' + f)); if (!p.pack) p.pack = f.replace(/\.json$/, ''); return p;
});
// 配置只带页面用得到的几样（白名单）：本机的路径和设置（backupMirror、privateAudio、browser……），以后新加的也不会顺手带进安装包
const KEEP_CFG = ['newPerDay', 'reviewCap', 'focus', 'share', 'engine', 'examDate', 'examDateTentative', 'plan'];
const cfgAll = JSON.parse(read('config.json')), config = {};
for (const k of KEEP_CFG) if (k in cfgAll) config[k] = cfgAll[k];
const cfgLeft = Object.keys(cfgAll).filter(k => !KEEP_CFG.includes(k));
const clips = {};
const clipIndex = JSON.parse(read('app/audio/items/index.json'));
for (const [id, v] of Object.entries(clipIndex)) {
  if (v && typeof v.file === 'string' && typeof v.text === 'string' && /^[\w.-]+\.mp3$/.test(v.file) && existsSync(path.join(root, 'app/audio/items', v.file))) clips[id] = {file: 'audio/items/' + v.file, text: v.text};
}
const state = {config, packs, clips, accepts: ['plays', 'slow', 'drill', 'place']};
if (test) state.testMode = true;

/* ---------- 种子记录：默认是空的；只有测试版给了 --test-seed 才带一份合成的 ---------- */
// 真的进度文件夹：主文件夹的 progress/，和服务记在 real-progress.txt 里的（server.py 的 REAL_RECORD，环境变量只给测试用）
const realDirs = () => {
  const dirs = [path.join(root, 'progress')];
  // 独立工作树也要保护主仓库，首次启动前可能还没有进度位置记录。
  const git = path.join(root, '.git');
  if (existsSync(git) && statSync(git).isFile()) {
    const link = /^gitdir: (.+)$/.exec(readFileSync(git, 'utf8').trim());
    if (!link) fail('无法确认主仓库位置，拒绝读取测试种子');
    const admin = path.resolve(root, link[1]);
    if (path.basename(path.dirname(admin)) === 'worktrees') {
      dirs.push(path.resolve(admin, '../../..', 'progress'));
    }
  }
  const rec = process.env.NIHONGO_REAL_RECORD || path.join(os.homedir(), '.nihongo-trainer', 'real-progress.txt');
  try { for (const l of readFileSync(rec, 'utf8').split(/\r?\n/)) if (l.trim()) dirs.push(l.trim()); } catch (e) { }
  return dirs;
};
const norm = f => { let r; try { r = realpathSync.native(f); } catch (e) { r = path.resolve(f); } return process.platform === 'win32' ? r.toLowerCase() : r; };
const seed = [];
if (opt['test-seed'] !== undefined) {
  const file = path.resolve(opt['test-seed']), nf = norm(file);
  const real = realDirs().find(d => { const nd = norm(d); return nf === nd || nf.startsWith(nd.replace(/[\\/]+$/, '') + path.sep); });
  if (real) fail(`--test-seed 的文件在真的进度文件夹里（${real}），不读。测试只用合成的记录`);
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { fail(`--test-seed 的文件读不了（${e.code || e.message}）`); }
  let n = 0;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    n++;
    if (!line.trim()) continue;
    let r = null;
    try { r = JSON.parse(line); } catch (e) { }
    if (!r || typeof r !== 'object' || Array.isArray(r) || typeof r.item !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.d)) || typeof r.t !== 'number') fail(`--test-seed 的第 ${n} 行不是一条记录（要有 item、d、t），没做`);
    seed.push(r);
  }
}

/* ---------- 写出去 ---------- */
// 不用 fs.rmSync / cpSync：试装时量到它们在这个带中文的路径上什么都不做（Node 24.6）
const rm = d => { if (!existsSync(d)) return; for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) rm(p); else unlinkSync(p); } rmdirSync(d); };
if (existsSync(out)) {
  if (readdirSync(out).length && !existsSync(path.join(out, '.android-web'))) fail(`输出文件夹里已经有别的东西，换一个空的：${out}`);
  rm(out);
}
mkdirSync(out, {recursive: true});
writeFileSync(path.join(out, '.android-web'), '这个文件夹是 android/make_web.mjs 做出来的，下次会整个清掉重做\n');
writeFileSync(path.join(out, 'index.html'), page);
writeFileSync(path.join(out, 'state.json'), JSON.stringify(state));
writeFileSync(path.join(out, 'seed-log.json'), JSON.stringify(seed));
let n = 0;
const copy = (rel, keep) => {
  const src = path.join(root, 'app', rel);
  for (const f of readdirSync(src).sort()) {
    if (statSync(path.join(src, f)).isDirectory() || !keep(f)) continue;
    mkdirSync(path.join(out, rel), {recursive: true});
    copyFileSync(path.join(src, f), path.join(out, rel, f)); n++;
  }
};
copy('audio', f => f === 'perfect.mp3');
copy('audio/sfx', f => f.endsWith('.mp3'));
copy('audio/lines', f => f.endsWith('.mp3') || f === 'index.json');
copy('audio/items', f => f.endsWith('.mp3') && Object.values(clips).some(c => c.file === 'audio/items/' + f));
copy('audio/read', f => f.endsWith('.mp3') || f === 'index.json');   // 不带 _ab/（对照用的）
// 全面升级的字体和图：字体放 app/assets/fonts/，图放 app/assets/img/。整个 app/assets/ 连子文件夹照原样拷，
// 只拷这些扩展名（大小写不分，和 server.py 的 MIME 对得上）；没有 app/assets/ 时什么都不做
const ASSET_EXT = new Set(['.woff2', '.woff', '.ttf', '.otf', '.webp', '.jpg', '.jpeg', '.gif', '.avif', '.ico', '.wav', '.ogg', '.svg', '.png']);
let na = 0;   // 素材（字体、图）单独数，不算进录音
const copyTree = rel => {
  const src = path.join(root, 'app', rel);
  if (!existsSync(src)) return;
  for (const f of readdirSync(src).sort()) {
    const from = path.join(src, f);
    if (statSync(from).isDirectory()) { copyTree(path.join(rel, f)); continue; }
    if (!ASSET_EXT.has(path.extname(f).toLowerCase())) continue;
    mkdirSync(path.join(out, rel), {recursive: true});
    copyFileSync(from, path.join(out, rel, f)); na++;
  }
};
copyTree('assets');

/* ---------- 写完读回来查：种子、配置、本机的路径（只看构建参数不算数） ---------- */
{
  let back = null, st = null;
  try { back = JSON.parse(readFileSync(path.join(out, 'seed-log.json'), 'utf8')); } catch (e) { }
  if (!Array.isArray(back)) fail('写出去的 seed-log.json 读不回来，或者不是一列记录');
  if (opt['test-seed'] === undefined && back.length) fail(`写出去的 seed-log.json 里有 ${back.length} 条记录，不是空的`);
  if (back.length !== seed.length) fail('写出去的 seed-log.json 和要写的条数不一样');
  try { st = JSON.parse(readFileSync(path.join(out, 'state.json'), 'utf8')); } catch (e) { }
  if (!st || typeof st !== 'object' || !st.config) fail('写出去的 state.json 读不回来');
  const extra = Object.keys(st.config).filter(k => !KEEP_CFG.includes(k));
  if (extra.length) fail(`state.json 的配置里有白名单以外的：${extra.join('、')}`);
  if (!!st.testMode !== test) fail('state.json 的 testMode 和要做的版本对不上');
  // config.json 里没带的几项（本机的路径之类），值一个都不许出现在页面和 state.json 里（原样的和 JSON 转义过的都查）
  const leftVals = [];
  (function walk(v) { if (typeof v === 'string') { if (v.length >= 8) leftVals.push(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(cfgLeft.map(k => cfgAll[k]));
  const texts = ['index.html', 'state.json'].map(f => readFileSync(path.join(out, f), 'utf8'));
  const leaked = leftVals.filter(v => texts.some(t => t.includes(v) || t.includes(JSON.stringify(v).slice(1, -1))));
  if (leaked.length) fail(`配置里没带的值出现在做出来的页面或 state.json 里（${leaked.length} 个，值不打印）`);
  if (texts.some(t => /[A-Za-z]:[\\/]+Users[\\/]/i.test(t))) fail('做出来的页面或 state.json 里有本机用户文件夹的路径（X:\\Users\\…）');
}

const kb = f => Math.round(readFileSync(path.join(out, f)).length / 1024);
console.log(`页面 ${kb('index.html')} KB，题库和配置 ${kb('state.json')} KB（${packs.length} 个题库，${packs.reduce((s, p) => s + (p.items || []).length, 0)} 道题），${seed.length ? `合成的测试种子 ${seed.length} 条` : '种子记录是空的'}，录音 ${n} 个${na ? `，素材 ${na} 个` : ''}${test ? '，测试版' : ''}。配置没带的：${cfgLeft.join('、') || '无'}。输出在 ${out}`);
