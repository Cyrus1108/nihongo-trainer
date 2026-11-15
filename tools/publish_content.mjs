// 把现在的页面、题库、录音发布给安卓 App（docs/同步的约定.md 第 15 节）。自己不联网、不碰令牌：只去叫开着的本机服务的 POST /api/publish，
// 由服务照装进安装包的那一份（android/make_web.mjs）做出网页、只传后端还没有的文件、插一行发布记录，这里把结果印出来。
// 用法：node tools/publish_content.mjs [--port 8765] [--min-shell <数字>]
//   --port       本机服务的端口（默认 8765）
//   --min-shell  要求的安卓壳最低版本（默认是 android/shell_version.txt 里的，由服务读）
// 服务要开着、同步要登录着。退出码：发成了或没改动 0，没发成 1，参数不对 2。
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) {
  if (!args[i].startsWith('--')) { console.error('看不懂的参数：' + args[i]); process.exit(2); }
  opt[args[i].slice(2)] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : '1';
}
for (const k of Object.keys(opt)) if (!['port', 'min-shell'].includes(k)) { console.error('不认识的参数 --' + k); process.exit(2); }
const port = +(opt.port || 8765);
if (!Number.isInteger(port) || port < 1 || port > 65535) { console.error('--port 不对'); process.exit(2); }
const body = {};
if (opt['min-shell'] !== undefined) {
  body.minShell = Number(opt['min-shell']);
  if (!Number.isInteger(body.minShell) || body.minShell < 1) { console.error('--min-shell 要是 1 以上的整数'); process.exit(2); }
}
let r;
try {
  r = await fetch(`http://127.0.0.1:${port}/api/publish`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(15 * 60 * 1000)});
} catch (e) {
  console.error(`连不上 127.0.0.1:${port} 上的服务（${e.cause && e.cause.code || e.message}）。先双击「启动.bat」。`);
  process.exit(1);
}
let j = null;
try { j = await r.json(); } catch (e) { }
if (!r.ok || !j) { console.error(`服务回了 ${r.status}：${(j && j.error) || '读不懂的回应'}`); process.exit(1); }
const mb = n => (n / 1048576).toFixed(2) + ' MB';
if (!j.ok) { console.error('没发成：' + j.error); process.exit(1); }
if (j.unchanged) console.log(`没有改动（${j.files} 个文件，${mb(j.bytes)}），和第 ${j.release && j.release.seq} 版一样，没有发新版本。`);
else console.log(`发布了第 ${j.release ? j.release.seq : '?'} 版：${j.files} 个文件（${mb(j.bytes)}），新传了 ${j.uploaded} 个，后端已有 ${j.had} 个` +
  (j.release && j.release.minShell ? `，要求壳至少是第 ${j.release.minShell} 版` : '') + '。App 下次打开时在后台下载，再下一次打开换上。');
