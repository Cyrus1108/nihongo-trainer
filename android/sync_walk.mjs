// 在模拟器里驱动 App 的页面，核对同步用（只有可调试的安装包连得进，和 probe.mjs 同一个连法）。只连本机转发的端口。
// 用法：node android/sync_walk.mjs <命令> [参数]
//   look                    主界面上的东西：同步那一行的字、表单开没开、今天的课表那一块的字、页面要过几次状态、接线记下的数
//   login <邮箱>            点开同步那一行，填邮箱和口令（口令从环境变量 FAKE_PASS 拿，不放在命令行里），点登录，等表单的回应
//   now                     点「现在同步」（表单要先开着；没开就先点开那一行）
//   answer <N>              从主界面开始今天的课表（或接着做），真的点选项、提交输入框，答 N 题，回主界面
//   reload                  页面重新加载，等主界面
//   calls                   壳里发过几个同步请求（只有可调试的包回数）
// 环境变量：ADB、SERIAL（默认 emulator-5580）、PORT（默认 9333）。所有 adb 命令都带 -s SERIAL。
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const ADB = process.env.ADB || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe');
const SERIAL = process.env.SERIAL || 'emulator-5580', PORT = +(process.env.PORT || 9333);
if (!/^emulator-\d+$/.test(SERIAL)) { console.error('SERIAL 必须是模拟器（emulator-开头），不碰真机'); process.exit(2); }
const adb = (...a) => execFileSync(ADB, ['-s', SERIAL, ...a], {encoding: 'utf8'});
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function connect() {
  let pid = '';
  for (let i = 0; i < 40 && !pid; i++) { try { pid = adb('shell', 'pidof', 'app.nihongo.trainer').trim(); } catch (e) { } if (!pid) await sleep(500); }
  if (!pid) throw new Error('应用没在跑');
  let sock;
  for (let i = 0; i < 40 && !sock; i++) { sock = adb('shell', 'cat', '/proc/net/unix').split('\n').map(l => (l.match(/@(webview_devtools_remote_\d+)/) || [])[1]).find(s => s === 'webview_devtools_remote_' + pid); if (!sock) await sleep(500); }
  if (!sock) throw new Error('找不到 webview_devtools_remote_' + pid);
  adb('forward', 'tcp:' + PORT, 'localabstract:' + sock);
  let page;
  for (let i = 0; i < 40 && !page; i++) { try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); page = list.find(p => p.type === 'page' && /app\.local/.test(p.url)); } catch (e) { } if (!page) await sleep(500); }
  if (!page) throw new Error('找不到页面');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const wait = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, d => d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result)); ws.send(JSON.stringify({id: i, method, params})); });
  return {send, close: () => ws.close()};
}
const ev = async (c, expr) => {
  const r = await c.send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true});
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
  return r.result.value;
};
const until = async (c, expr, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await ev(c, expr)) return true; } catch (e) { } await sleep(150); } return false; };
// 主界面：左上角的「返回」藏着、启动画面藏着、右下角的确认键露着（和壳的返回键判断同一个办法）
const HOME = `(()=>{const b=document.getElementById('back'),l=document.getElementById('launch'),g=document.getElementById('go');return !!(b&&b.hidden&&(!l||l.hidden)&&g&&g.offsetHeight>0)})()`;
const LOOK = `(()=>{const t=id=>{const e=document.getElementById(id);return e?e.innerText.trim():null};const vis=id=>{const e=document.getElementById(id);return !!(e&&e.getClientRects().length)};
  return {syncShown: vis('syncBox'), syncLine: t('syncLine'), formOpen: vis('syncForm'), msg: t('syncMsg'), nowShown: vis('syncNow'), go: t('goTxt'),
    today: (document.querySelector('#vHome .today, .today, #tCard')||{}).innerText||'', note: t('note'), android: window.__android && {wrote: __android.wrote, failed: __android.failed, seeded: __android.seeded, last: __android.last, syncWaited: __android.syncWaited}}})()`;

const [cmd, arg] = process.argv.slice(2);
const c = await connect();
try {
  await until(c, HOME, 30000);
  if (cmd === 'look') console.log(JSON.stringify(await ev(c, LOOK), null, 1));
  else if (cmd === 'reload') { await c.send('Page.enable'); await c.send('Page.reload', {ignoreCache: true}); await sleep(1500); console.log('回到主界面：' + await until(c, HOME, 30000)); console.log(JSON.stringify(await ev(c, LOOK), null, 1)); }
  else if (cmd === 'calls') console.log(await ev(c, `Native.syncHttpCalls()`));
  else if (cmd === 'shot') {   // 整页截图（同步那一行在主界面最底下，出了问题时在最上面）
    const {writeFileSync} = await import('node:fs');
    const m = await c.send('Page.getLayoutMetrics');
    const r = await c.send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true, clip: {x: 0, y: 0, width: m.cssContentSize.width, height: m.cssContentSize.height, scale: 1}});
    writeFileSync(arg, Buffer.from(r.data, 'base64'));
    console.log('写了 ' + arg);
  }
  else if (cmd === 'login' || cmd === 'now') {
    if (!(await ev(c, `!!document.getElementById('syncForm').getClientRects().length`))) await ev(c, `document.getElementById('syncLine').click(), true`);
    if (cmd === 'login') {
      if (!process.env.FAKE_PASS) throw new Error('先在环境变量 FAKE_PASS 里放假口令');
      await ev(c, `(()=>{const e=document.getElementById('syncEmail'),p=document.getElementById('syncPass');e.value=${JSON.stringify(arg)};p.value=${JSON.stringify(process.env.FAKE_PASS)};return true})()`);
      await ev(c, `document.getElementById('syncGo').click(), true`);
    } else await ev(c, `document.getElementById('syncNow').click(), true`);
    await sleep(400);
    await until(c, `!document.getElementById('syncGo').disabled`, 20000);
    await sleep(300);
    await until(c, HOME, 30000);   // 拉下来了别的设备的记录时页面会重新加载
    await sleep(800);
    console.log(JSON.stringify(await ev(c, LOOK), null, 1));
  } else if (cmd === 'answer') {
    const n = +arg || 1;
    const before = await ev(c, `__android.wrote`);
    await ev(c, `document.getElementById('go').click(), true`);
    let done = 0;
    for (let k = 0; k < n * 4 && done < n; k++) {
      // 启动画面：按一个数字键跳过（这一下不算作答）
      if (await ev(c, `(()=>{const l=document.getElementById('launch');return !!(l&&!l.hidden)})()`)) { await ev(c, `document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'9',bubbles:true,cancelable:true})), true`); await sleep(300); continue; }
      const ready = await until(c, `(()=>{const o=document.getElementById('opts'),f=document.getElementById('inForm');return (!o.hidden&&[...o.querySelectorAll('.opt')].some(b=>!b.disabled))||(!f.hidden&&!document.getElementById('inBox').disabled)})()`, 8000);
      if (!ready) { await sleep(300); continue; }
      const w0 = await ev(c, `__android.wrote`);
      await ev(c, `(()=>{const o=document.getElementById('opts');if(!o.hidden){const b=[...o.querySelectorAll('.opt')].find(b=>!b.disabled);b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));return 'opt'}
        const i=document.getElementById('inBox');i.value='テスト';document.getElementById('inForm').requestSubmit();return 'in'})()`);
      if (await until(c, `__android.wrote>${w0}`, 8000)) done++;
      await sleep(300);
      // 答错了要点「下一题」；答对了会自己跳（听力题答对不跳，也点）
      await ev(c, `(()=>{const n=document.getElementById('next');if(n&&!n.hidden&&n.offsetHeight){n.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));return 1}return 0})()`);
      await sleep(1300);
    }
    // 回主界面（返回键的那一下）
    for (let k = 0; k < 4 && !(await ev(c, HOME)); k++) { await ev(c, `document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,bubbles:true,cancelable:true})), true`); await sleep(800); }
    console.log(`答了 ${(await ev(c, `__android.wrote`)) - before} 题`);
    console.log(JSON.stringify(await ev(c, LOOK), null, 1));
  } else console.log('不认识的命令');
} finally { c.close(); }
