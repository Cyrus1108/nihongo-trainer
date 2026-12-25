// 做出手机版要发布的那一份：同一份页面、题库和录音，加上 tools/phone/ 里的接线，进度改存到 claude.ai 给这个网页的数据库。
// 用法：node tools/build_phone.mjs --out <输出文件夹> [--engine '<JSON>'] [--test-seed <合成的记录>]
//   --engine     一段 JSON 对象，各项盖到打出来的 state.json 的 config.engine 上（只盖给的那几项，别的照 config.json）。
//                仓库里的 config.json 不动。
//   --test-seed  只给本机走查（tools/phone_walk.mjs）：一份合成的 jsonl 记录写进 seed-log.json。这样做出来的是「只在本机测」的一份：
//                多一个 .local-test-only，不写 files-1.json、files-2.json（照发布清单发不出去）。每一行都要是一条记录，
//                文件在真的进度文件夹里（主文件夹的 progress/、~/.nihongo-trainer/real-progress.txt 记着的）就停下
//   不给 --test-seed 时 seed-log.json 一律是 []：发布出去的页面谁都能打开，不带任何人的记录（CYR-93）。
//   --log 已经不收了（以前必须给，把电脑上的记录整份发到网上），给了直接停下
// 只读项目里的文件，只写输出文件夹。不带 content-private/（只限私人使用的素材不能传到网上）。配置照白名单带（和 android/make_web.mjs 一样）。
// 输出：index.html（要发布的页面）、local.html（本机核对用，外面套了发布时会套的壳）、state.json、seed-log.json、audio/、assets/（图和字体，放第一次）、
//       files-1.json 和 files-2.json（两次发布各带哪些文件；读法的录音连同它的登记表放第二次）。写完把种子和配置读回来再查一遍。
// 发布前可以再查一次：node android/check_apk.mjs --web <输出文件夹>
// 输出文件夹：要么不存在，要么是空的，要么是上一次自己做出来的（有 files-1.json 或 .local-test-only），并且里面每一个文件都是这个脚本会写的
//   （见下面的 OWN_TOP、OWN_DIRS、ownAudio）。有一个不是就停下，一个都不删。写完再数一遍：多一个、少一个都停下。
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = {};
const usage = "用法：node tools/build_phone.mjs --out <输出文件夹> [--engine '<JSON>'] [--test-seed <合成的记录>]";
for (let i = 0; i < args.length; i++) {
  if (!args[i].startsWith('--')) { console.error(`看不懂的参数：${args[i]}\n${usage}`); process.exit(2); }
  const k = args[i].replace(/^--/, '');
  if (args[i + 1] !== undefined && !args[i + 1].startsWith('--')) opt[k] = args[++i]; else opt[k] = undefined;
}
if ('log' in opt) { console.error('--log 不再收：发布的页面不带个人记录（seed-log.json 一律是 []）。本机走查要种子，用 --test-seed <合成的记录>\n' + usage); process.exit(2); }
for (const k of Object.keys(opt)) if (!['out', 'engine', 'test-seed'].includes(k)) { console.error(`不认识的参数 --${k}\n${usage}`); process.exit(2); }
if (!opt.out) { console.error(usage); process.exit(2); }
if ('test-seed' in opt && !opt['test-seed']) { console.error('--test-seed 后面要给一个文件'); process.exit(2); }
const testSeed = opt['test-seed'] ? path.resolve(opt['test-seed']) : null;
const out = path.resolve(opt.out);
if (out === root || root.startsWith(out + path.sep) || out.startsWith(path.join(root, 'app')) || out.startsWith(path.join(root, 'content'))) { console.error('输出文件夹不能是项目本身或它的 app、content'); process.exit(2); }
const read = f => readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const fail = m => { console.error(m); process.exit(1); };
// --engine：先读懂再往下做，写坏了在写任何文件之前停下
let engineOver = null;
if ('engine' in opt) {
  if (typeof opt.engine !== 'string' || !opt.engine.trim()) fail('--engine 后面要跟一段 JSON，比如 --engine \'{"firstGap":3}\'');
  try { engineOver = JSON.parse(opt.engine); } catch (e) { fail(`--engine 不是合法的 JSON（${e.message}）：${opt.engine}`); }
  if (!engineOver || typeof engineOver !== 'object' || Array.isArray(engineOver)) fail(`--engine 要是一个 JSON 对象（{…}），收到的是：${opt.engine}`);
}

/* ---------- 页面 ---------- */
const html = read('app/index.html');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script src="core.js">'));
if (!body.includes('id="screen"') || html.indexOf('<script src="core.js">') < 0) fail('app/index.html 的样子变了，找不到页面主体');
// 页面里对着「本机服务」说的两句话，手机上换个说法。每句必须正好出现一次，页面改了这里会停下来提醒
let app = read('app/app.js');
for (const [a, b] of [
  // 停下来的原因由 phone.js 记在 window.__phone.last，原样印出来（2026-11-14：原来只印一句猜的「可能是网络不好」，真正的原因看不到）
  ["halt('连不上本地服务', '请双击「启动.bat」重新打开。')", "halt('读不到网上的进度', ((window.__phone && window.__phone.last) || '没有拿到原因') + '。请关掉这一页再打开；还是这样，就把这一屏截图发到对话里。')"],
  // phone.js 读不到网上的进度时回 503 并带上原因，页面走的是这一句（2026-11-14 加的「服务回了错误就印原话」）。手机上没有黑色窗口，换成和上一句一样的说法
  ["halt('读不到进度', `服务说：${stateErr}。关掉黑色窗口，再双击「启动.bat」。`)", "halt('读不到网上的进度', `${stateErr}。请关掉这一页再打开；还是这样，就把这一屏截图发到对话里。`)"],
  // 这一句在页面的模板字符串里，所以能带上原因。没存上的作答只在这一页的内存里，关掉就没了
  ['条作答还没存进文件。本地服务可能已经关了，请重新双击「启动.bat」，再点重试。', '条作答还没存上${window.__phone && window.__phone.last ? "（" + window.__phone.last + "）" : ""}。这一页先不要关，等一下再点重试。'],
]) { if (app.split(a).length !== 2) fail(`app/app.js 里找不到这句话，或者不止一处：${a}`); app = app.replace(a, b); }
const inline = s => s.replace(/<\/script/gi, '<\\/script');
const page = `<title>日语训练台</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
${read('app/style.css')}
${read('tools/phone/phone.css')}
</style>
${body.trim()}
<script>
${inline(read('tools/phone/phone.js'))}
</script>
<script>
${inline(read('app/core.js'))}
</script>
<script>
${inline(app)}
</script>
`;
if (page.indexOf('<title>') > 100) fail('标题不在最前面');

/* ---------- 题库、配置、录音登记 ---------- */
const packs = readdirSync(path.join(root, 'content')).filter(f => f.endsWith('.json')).sort().map(f => {
  const p = JSON.parse(read('content/' + f)); if (!p.pack) p.pack = f.replace(/\.json$/, ''); return p;
});
// 配置只带页面用得到的几样（白名单，和 android/make_web.mjs 一样）：本机的路径和设置以后新加的也不会顺手带出去。顺序照 config.json
const KEEP_CFG = ['newPerDay', 'reviewCap', 'focus', 'share', 'engine', 'examDate', 'examDateTentative', 'plan'];
const cfgAll = JSON.parse(read('config.json')), config = {};
for (const k of Object.keys(cfgAll)) if (KEEP_CFG.includes(k)) config[k] = cfgAll[k];
const cfgLeft = Object.keys(cfgAll).filter(k => !KEEP_CFG.includes(k));
if (engineOver) config.engine = Object.assign({}, config.engine && typeof config.engine === 'object' ? config.engine : {}, engineOver);
const clips = {};
const clipIndex = JSON.parse(read('app/audio/items/index.json'));
for (const [id, v] of Object.entries(clipIndex)) {
  if (v && typeof v.file === 'string' && typeof v.text === 'string' && /^[\w.-]+\.mp3$/.test(v.file) && existsSync(path.join(root, 'app/audio/items', v.file))) clips[id] = {file: 'audio/items/' + v.file, text: v.text};
}
const state = {config, packs, clips, accepts: ['plays', 'slow', 'drill', 'place']};

/* ---------- 种子记录：默认是空的；只有本机走查给了 --test-seed 才带一份合成的 ---------- */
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
if (testSeed) {
  const nf = norm(testSeed);
  const real = realDirs().find(d => { const nd = norm(d); return nf === nd || nf.startsWith(nd.replace(/[\\/]+$/, '') + path.sep); });
  if (real) fail(`--test-seed 的文件在真的进度文件夹里（${real}），不读。走查只用合成的记录`);
  let text;
  try { text = readFileSync(testSeed, 'utf8'); } catch (e) { fail(`--test-seed 的文件读不了（${e.code || e.message}）`); }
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
// 不用 fs.rmSync / cpSync：Node 24.6 在 Windows 上碰到带中文的路径，rmSync 不删也不报错，最后一级是中文时整个进程直接以 127 退出；
// cpSync 拷文件夹会在别处写出乱码名字的文件夹再退出（2026-12-13 复现，CYR-93）。这里只用逐个文件的 unlink、rmdir、copyFile。
// 全面升级的图和字体：style.css 里的 url(assets/…) 要跟着发布。照 android/make_web.mjs：整个 app/assets/ 连子文件夹照原样拷，只拷这些扩展名（大小写不分）
const ASSET_EXT = new Set(['.woff2', '.woff', '.ttf', '.otf', '.webp', '.jpg', '.jpeg', '.gif', '.avif', '.ico', '.wav', '.ogg', '.svg', '.png']);
// 这个脚本会写的文件：顶层这几个，audio/ 底下照 copy() 的规矩拷的录音和登记表，assets/ 底下照 ASSET_EXT 拷的图和字体
const OWN_TOP = ['index.html', 'local.html', 'state.json', 'seed-log.json', 'files-1.json', 'files-2.json', '.local-test-only'];
const OWN_DIRS = ['audio', 'audio/sfx', 'audio/lines', 'audio/items', 'audio/read'];
const ownAudio = rel => /^audio\/(perfect\.mp3|(sfx|items)\/[^/]+\.mp3|(lines|read)\/([^/]+\.mp3|index\.json))$/i.test(rel);
const ownAsset = rel => rel.startsWith('assets/') && ASSET_EXT.has(path.extname(rel).toLowerCase());
// 列出文件夹里的一切（不跟进链接和 junction：它们指到别处，算不是自己做的）
const listTree = d => { const all = []; (function walk(dir) { for (const f of readdirSync(dir)) { const p = path.join(dir, f), st = lstatSync(p); const e = {p, rel: path.relative(d, p).split(path.sep).join('/'), dir: st.isDirectory(), link: st.isSymbolicLink()}; all.push(e); if (e.dir && !e.link) walk(p); } })(d); return all; };
const isOwn = e => !e.link && (e.dir ? OWN_DIRS.includes(e.rel) || e.rel === 'assets' || e.rel.startsWith('assets/') : OWN_TOP.includes(e.rel) || ownAudio(e.rel) || ownAsset(e.rel));
const names = list => list.slice(0, 6).join('、') + (list.length > 6 ? ` 等 ${list.length} 个` : '');
if (existsSync(out)) {
  if (!lstatSync(out).isDirectory()) fail(`--out 给的不是文件夹：${out}`);
  const all = listTree(out);
  if (all.length) {
    if (!existsSync(path.join(out, 'files-1.json')) && !existsSync(path.join(out, '.local-test-only'))) fail(`输出文件夹里已经有别的东西，换一个空的：${out}`);
    const foreign = all.filter(e => !isOwn(e)).map(e => e.rel);
    if (foreign.length) fail(`输出文件夹里有不是这个脚本做的东西，一个都没删。换一个空的文件夹，或者先自己挪走：${names(foreign)}`);
    for (const e of all) if (!e.dir) unlinkSync(e.p);
    for (const e of all.filter(e => e.dir).reverse()) rmdirSync(e.p);   // 先子后父
    const left = readdirSync(out);
    if (left.length) fail(`上一次的输出没清干净（${names(left)}），没往里写`);
  }
}
mkdirSync(out, {recursive: true});
// 本机走查的那一份先放标记：写到一半停了，下次也认得出是自己做的
if (testSeed) writeFileSync(path.join(out, '.local-test-only'), '这一份带了合成的测试种子，只在本机走查用，不发布（没有 files-1.json、files-2.json）\n');
writeFileSync(path.join(out, 'index.html'), page);
// 发布时会套上的壳（和 Artifact 的说明里写的一样），本机核对时用它，免得没有 doctype 版面走样
writeFileSync(path.join(out, 'local.html'), '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:light;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style></head><body>' + page + '</body></html>');
writeFileSync(path.join(out, 'state.json'), JSON.stringify(state));
writeFileSync(path.join(out, 'seed-log.json'), JSON.stringify(seed));
const first = ['state.json', 'seed-log.json'], second = [];
const copy = (rel, list, keep) => {
  const src = path.join(root, 'app', rel);
  for (const f of readdirSync(src).sort()) {
    if (!keep(f) || lstatSync(path.join(src, f)).isDirectory()) continue;
    mkdirSync(path.join(out, rel), {recursive: true});
    copyFileSync(path.join(src, f), path.join(out, rel, f));
    list.push(rel + '/' + f);
  }
};
copy('audio', first, f => f === 'perfect.mp3');
copy('audio/sfx', first, f => f.endsWith('.mp3'));
copy('audio/lines', first, f => f.endsWith('.mp3') || f === 'index.json');
copy('audio/items', first, f => f.endsWith('.mp3') && Object.values(clips).some(c => c.file === 'audio/items/' + f));
copy('audio/read', second, f => f.endsWith('.mp3') || f === 'index.json');
const copyAssets = rel => {
  const src = path.join(root, 'app', rel);
  if (!existsSync(src)) return;
  for (const f of readdirSync(src).sort()) {
    const from = path.join(src, f);
    if (lstatSync(from).isDirectory()) { copyAssets(rel + '/' + f); continue; }
    if (!ASSET_EXT.has(path.extname(f).toLowerCase())) continue;
    mkdirSync(path.join(out, rel), {recursive: true});
    copyFileSync(from, path.join(out, rel, f));
    first.push(rel + '/' + f);
  }
};
copyAssets('assets');
if (!testSeed) {
  writeFileSync(path.join(out, 'files-1.json'), JSON.stringify(first));
  writeFileSync(path.join(out, 'files-2.json'), JSON.stringify(second));
}

/* ---------- 写完读回来查：种子、配置、本机的路径（只看构建参数不算数） ---------- */
{
  let back = null, st = null;
  try { back = JSON.parse(readFileSync(path.join(out, 'seed-log.json'), 'utf8')); } catch (e) { }
  if (!Array.isArray(back)) fail('写出去的 seed-log.json 读不回来，或者不是一列记录');
  if (!testSeed && back.length) fail(`写出去的 seed-log.json 里有 ${back.length} 条记录，不是空的`);
  if (back.length !== seed.length) fail('写出去的 seed-log.json 和要写的条数不一样');
  if (back.length && existsSync(path.join(out, 'files-1.json'))) fail('带了测试种子的输出里有发布清单 files-1.json');
  try { st = JSON.parse(readFileSync(path.join(out, 'state.json'), 'utf8')); } catch (e) { }
  if (!st || typeof st !== 'object' || !st.config) fail('写出去的 state.json 读不回来');
  const extra = Object.keys(st.config).filter(k => !KEEP_CFG.includes(k));
  if (extra.length) fail(`state.json 的配置里有白名单以外的：${extra.join('、')}`);
  const leftVals = [];
  (function walk(v) { if (typeof v === 'string') { if (v.length >= 8) leftVals.push(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(cfgLeft.map(k => cfgAll[k]));
  const texts = ['index.html', 'local.html', 'state.json'].map(f => readFileSync(path.join(out, f), 'utf8'));
  const leaked = leftVals.filter(v => texts.some(t => t.includes(v) || t.includes(JSON.stringify(v).slice(1, -1))));
  if (leaked.length) fail(`配置里没带的值出现在做出来的页面或 state.json 里（${leaked.length} 个，值不打印）`);
  if (texts.some(t => /[A-Za-z]:[\\/]+Users[\\/]/i.test(t))) fail('做出来的页面或 state.json 里有本机用户文件夹的路径（X:\\Users\\…）');
  // 文件一个不多一个不少：上一次的发布清单、.local-test-only、不再有的录音都不许留下（删不掉却不报错时也在这里停下）
  const want = new Set(['index.html', 'local.html', ...first, ...second, ...(testSeed ? ['.local-test-only'] : ['files-1.json', 'files-2.json'])]);
  const have = listTree(out).filter(e => !e.dir).map(e => e.rel);
  const missing = [...want].filter(f => !have.includes(f)), surplus = have.filter(f => !want.has(f));
  if (missing.length) fail(`输出里少了：${names(missing)}`);
  if (surplus.length) fail(`输出里多了（上一次留下的，或者不该有的）：${names(surplus)}`);
  // 录音、登记表、图和字体逐个和 app/ 里的比（内容一样才算拷上了）
  const diff = [...first, ...second].filter(f => /^(audio|assets)\//.test(f) && !readFileSync(path.join(out, f)).equals(readFileSync(path.join(root, 'app', f))));
  if (diff.length) fail(`拷出来的和 app/ 里的不一样：${names(diff)}`);
  // 页面里 url(assets/…) 引到的图和字体，第一次发布都要带上（不然发出去的页面背景是空的）
  const refs = [...new Set([...page.matchAll(/url\(\s*['"]?(assets\/[^'")\s?#]+)/g)].map(m => m[1]))];
  const unref = refs.filter(r => !first.includes(r));
  if (unref.length) fail(`页面引到的这些文件 app/ 里没有，或者没拷上：${names(unref)}`);
  if (!testSeed) {
    const m1 = JSON.parse(readFileSync(path.join(out, 'files-1.json'), 'utf8')), m2 = JSON.parse(readFileSync(path.join(out, 'files-2.json'), 'utf8'));
    if (JSON.stringify(m1) !== JSON.stringify(first) || JSON.stringify(m2) !== JSON.stringify(second)) fail('写出去的发布清单读回来对不上');
  }
}

const kb = f => Math.round(readFileSync(path.join(out, f)).length / 1024);
console.log(`页面 ${kb('index.html')} KB，题库和配置 ${kb('state.json')} KB（${packs.length} 个题库，${packs.reduce((n, p) => n + (p.items || []).length, 0)} 道题），${seed.length ? `合成的测试种子 ${seed.length} 条` : '种子记录是空的'}`);
console.log(testSeed ? `带了测试种子：只在本机走查用，没写发布清单。输出在 ${out}` : `第一次发布带 ${first.length} 个文件，第二次带 ${second.length} 个（读法的录音）。输出在 ${out}`);
if (engineOver) console.log(`config.engine 盖了 ${Object.keys(engineOver).join('、') || '（空的，什么都没盖）'}：${JSON.stringify(config.engine)}`);
