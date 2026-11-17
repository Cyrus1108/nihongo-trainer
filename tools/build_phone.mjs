// 做出手机版要发布的那一份：同一份页面、题库和录音，加上 tools/phone/ 里的接线，进度改存到 claude.ai 给这个网页的数据库。
// 用法：node tools/build_phone.mjs --out <输出文件夹> --log <作答记录的副本> [--engine '<JSON>']
//   --engine  一段 JSON 对象，各项盖到打出来的 state.json 的 config.engine 上（只盖给的那几项，别的照 config.json）。
//             仓库里的 config.json 不动。不给时打出来的和不认这个参数时逐字节一样。
// 只读项目里的文件，只写输出文件夹。不带 content-private/（只限私人使用的素材不能传到网上）。
// 输出：index.html（要发布的页面）、local.html（本机核对用，外面套了发布时会套的壳）、state.json、seed-log.json、audio/、
//       files-1.json 和 files-2.json（两次发布各带哪些文件；读法的录音连同它的登记表放第二次）。
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i += 2) opt[args[i].replace(/^--/, '')] = args[i + 1];
if (!opt.out || !opt.log) { console.error('用法：node tools/build_phone.mjs --out <输出文件夹> --log <作答记录的副本>'); process.exit(2); }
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
const config = JSON.parse(read('config.json'));
for (const k of ['backupMirror', 'backupDir', 'privateAudio', 'browser']) delete config[k];   // 本机的路径和设置不带出去
if (engineOver) config.engine = Object.assign({}, config.engine && typeof config.engine === 'object' ? config.engine : {}, engineOver);
const clips = {};
const clipIndex = JSON.parse(read('app/audio/items/index.json'));
for (const [id, v] of Object.entries(clipIndex)) {
  if (v && typeof v.file === 'string' && typeof v.text === 'string' && /^[\w.-]+\.mp3$/.test(v.file) && existsSync(path.join(root, 'app/audio/items', v.file))) clips[id] = {file: 'audio/items/' + v.file, text: v.text};
}
const state = {config, packs, clips, accepts: ['plays', 'slow', 'drill', 'place']};

/* ---------- 电脑上的进度（发布那一刻的副本） ---------- */
const seed = [];
let bad = 0;
for (const line of readFileSync(opt.log, 'utf8').split(/\r?\n/)) {
  if (!line.trim()) continue;
  try { const r = JSON.parse(line); if (r && typeof r.item === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(String(r.d)) && typeof r.t === 'number') seed.push(r); else bad++; } catch (e) { bad++; }
}

/* ---------- 写出去 ---------- */
// 只清掉上一次自己做出来的输出（里面有 files-1.json）；文件夹里是别的东西就停下，不删
if (existsSync(out)) {
  if (readdirSync(out).length && !existsSync(path.join(out, 'files-1.json'))) fail(`输出文件夹里已经有别的东西，换一个空的：${out}`);
  rmSync(out, {recursive: true, force: true});
}
mkdirSync(out, {recursive: true});
writeFileSync(path.join(out, 'index.html'), page);
// 发布时会套上的壳（和 Artifact 的说明里写的一样），本机核对时用它，免得没有 doctype 版面走样
writeFileSync(path.join(out, 'local.html'), '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:light;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style></head><body>' + page + '</body></html>');
writeFileSync(path.join(out, 'state.json'), JSON.stringify(state));
writeFileSync(path.join(out, 'seed-log.json'), JSON.stringify(seed));
const first = ['state.json', 'seed-log.json'], second = [];
const copy = (rel, list, keep) => {
  const src = path.join(root, 'app', rel);
  for (const f of readdirSync(src).sort()) {
    if (!keep(f)) continue;
    mkdirSync(path.join(out, rel), {recursive: true});
    cpSync(path.join(src, f), path.join(out, rel, f));
    list.push(rel + '/' + f);
  }
};
copy('audio', first, f => f === 'perfect.mp3');
copy('audio/sfx', first, f => f.endsWith('.mp3'));
copy('audio/lines', first, f => f.endsWith('.mp3') || f === 'index.json');
copy('audio/items', first, f => f.endsWith('.mp3') && Object.values(clips).some(c => c.file === 'audio/items/' + f));
copy('audio/read', second, f => f.endsWith('.mp3') || f === 'index.json');
writeFileSync(path.join(out, 'files-1.json'), JSON.stringify(first));
writeFileSync(path.join(out, 'files-2.json'), JSON.stringify(second));

const kb = f => Math.round(readFileSync(path.join(out, f)).length / 1024);
console.log(`页面 ${kb('index.html')} KB，题库和配置 ${kb('state.json')} KB（${packs.length} 个题库，${packs.reduce((n, p) => n + (p.items || []).length, 0)} 道题），电脑上的记录 ${seed.length} 条${bad ? `（另有 ${bad} 行读不了，没带）` : ''}`);
console.log(`第一次发布带 ${first.length} 个文件，第二次带 ${second.length} 个（读法的录音）。输出在 ${out}`);
if (engineOver) console.log(`config.engine 盖了 ${Object.keys(engineOver).join('、') || '（空的，什么都没盖）'}：${JSON.stringify(config.engine)}`);
