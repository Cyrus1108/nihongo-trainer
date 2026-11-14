// 试装时连进模拟器里 WebView 量东西用。只用 Node 自带的 WebSocket 和 fetch，只连本机转发的端口。
// 用法：node android/probe.mjs <命令> [参数]
//   eval "<表达式>"         在页面里算（会等 Promise），打印 JSON
//   shot <文件.png>         截一屏页面
//   tap "<CSS 选择器>"      用调试协议发一次真的触摸（touchStart/touchEnd），点在那个元素的正中
//   key <键名>              发一次 keydown/keyup（比如 Escape、Enter）
// 环境变量：ADB（adb.exe 的位置）、SERIAL（默认 emulator-5580）、PORT（本机端口，默认 9333）
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const ADB = process.env.ADB || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe');
const SERIAL = process.env.SERIAL || 'emulator-5580', PORT = +(process.env.PORT || 9333);
const adb = (...a) => execFileSync(ADB, ['-s', SERIAL, ...a], {encoding: 'utf8'});

async function connect() {
  const pid = adb('shell', 'pidof', 'app.nihongo.trainer').trim();
  if (!pid) throw new Error('应用没在跑');
  const sock = adb('shell', 'cat', '/proc/net/unix').split('\n').map(l => (l.match(/@(webview_devtools_remote_\d+)/) || [])[1]).find(s => s === 'webview_devtools_remote_' + pid);
  if (!sock) throw new Error('找不到 webview_devtools_remote_' + pid);
  adb('forward', 'tcp:' + PORT, 'localabstract:' + sock);
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const page = list.find(p => p.type === 'page' && /app\.local/.test(p.url)) || list[0];
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const wait = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, d => d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result)); ws.send(JSON.stringify({id: i, method, params})); });
  return {send, close: () => ws.close(), pid, url: page.url};
}
const evaluate = async (c, expr) => {
  const r = await c.send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true});
  if (r.exceptionDetails) return {exception: r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text};
  return r.result.value;
};

const [cmd, arg] = process.argv.slice(2);
const c = await connect();
try {
  if (cmd === 'eval') console.log(JSON.stringify(await evaluate(c, arg), null, 1));
  else if (cmd === 'shot') { const r = await c.send('Page.captureScreenshot', {format: 'png'}); writeFileSync(arg, Buffer.from(r.data, 'base64')); console.log('写了 ' + arg); }
  else if (cmd === 'tap') {
    const r = await evaluate(c, `(()=>{const e=document.querySelector(${JSON.stringify(arg)});if(!e)return null;const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2,w:b.width,h:b.height,text:(e.innerText||'').slice(0,40)}})()`);
    if (!r) { console.log('找不到 ' + arg); process.exit(1); }
    await c.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: r.x, y: r.y}]});
    await new Promise(s => setTimeout(s, 60));
    await c.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    console.log('点了', JSON.stringify(r));
  } else if (cmd === 'key') {
    const codes = {Escape: 27, Enter: 13};
    for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', {type, key: arg, code: arg, windowsVirtualKeyCode: codes[arg] || 0});
    console.log('按了 ' + arg);
  } else console.log('不认识的命令');
} finally { c.close(); }
