// 页面自检：打开页面后快进时间，把当天的课表整份做一遍，打印结果里要紧的几项。
// 用法（服务要先用一份干净的 --data 起好，每跑一次都换一份，不然数字翻倍、会有好几项不过）：
//   node <dongxiao-fankui 的 scripts/cdp.mjs> tools/selftest_vt.mjs <输出文件夹> "http://127.0.0.1:<端口>/?selftest"
//   地址换成 /?selftest&placement 是在测试进度上强制打开摸底。
// 地址带 ?selftest 时浏览器语音一句不念。要 cdp.mjs 给场景 p.send（2026-11-13 加的）。
//
// 地址换成 /?fakevoice&replay 是另一项：不快进，在真的时间里走一遍学习页「重听」真的放录音的那条路（声音静掉）。
// 快进的自检等不到录音放完的通知（录音按真的时间放，快进的兜底定时器总是先到），所以放完、暂停这两条路在这里走。
// 「全过」是 true 才算过。
export default async (p) => {
  if (/[?&]replay(?:[&=#]|$)/.test(p.url)) return replayReal(p);
  await p.goto(p.url);   // 先让页面真的加载出来，再开快进
  await p.send('Emulation.setVirtualTimePolicy', {policy: 'pauseIfNetworkFetchesPending', budget: 260000});
  let st = '';
  for (let i = 0; i < 300; i++) {
    await p.sleep(500);
    try { st = await p.eval(`(document.body && document.body.dataset.selftest) || ''`); } catch (e) { /* 页面还在换 */ }
    if (st) break;
  }
  if (!st) return {没有结果: true, state: await p.eval(`document.body ? JSON.stringify({err: document.body.dataset.err || '', sfx: document.body.dataset.sfx || '', ready: document.readyState, txt: document.body.innerText.slice(0, 120)}) : '没有 body，' + document.readyState + ' ' + location.href`)};
  const o = JSON.parse(st), pick = {};
  for (const k of ['ok', 'done', 'cleared', 'planned', 'total', 'wrong', 'spoke', 'sfx', 'readOk', 'linesOk', 'clipPick', 'skipOk', 'phaseOk', 'fails', 'error', 'place', 'drill', 'know', 'ruby', 'weakRows', 'show', 'replay', 'replayReal', 'markContrast', 'exZh', 'knownLast', 'placeDay']) if (k in o) pick[k] = o[k];
  pick.err = await p.eval(`document.body.dataset.err || ''`);
  return pick;
};

async function replayReal(p) {
  await p.goto(p.url);
  for (let i = 0; i < 60; i++) { await p.sleep(500); if (await p.eval('typeof window.__replay === "function"')) break; }
  const st = async () => JSON.parse(await p.eval('JSON.stringify(Object.assign(window.__replay(), {pressed: (document.querySelector("#lPin [data-replay]") || {}).ariaPressed || ""}))'));
  const btn = `document.querySelector('#lPin [data-replay]').click()`;
  // 用 te-01（答完放录好的整句）。__replay 返回它要放的录音，没有录音时是空字符串，就停下说明
  const out = {id: 'te-01', src: await p.eval(`window.__replay('te-01', true)`)};
  if (!out.src) return {全过: false, 原因: 'te-01 没有录音，换一道题'};
  await p.sleep(800);
  await p.eval(btn);
  let s = await st(), t = 0;
  out.started = s.on && s.pressed === 'true' && !s.paused && s.src.endsWith(out.src);
  while (s.on && t < 15000) { await p.sleep(100); t += 100; s = await st(); }
  out.dur = s.dur; out.endedMs = s.on ? -1 : t;
  // 放完：喇叭恢复、录音是自己放完的（ended），而且比兜底的「时长加 3 秒」早
  out.endedOk = !s.on && s.pressed === 'false' && s.ended && t < s.dur * 1000 + 3000;
  await p.eval(btn); await p.sleep(300);
  const before = await st();
  await p.eval(`window.__replay('pause')`); await p.sleep(200);
  const after = await st();
  out.pauseOk = before.on && before.pressed === 'true' && !after.on && after.pressed === 'false';
  out.全过 = out.started && out.endedOk && out.pauseOk;
  out.err = await p.eval(`document.body.dataset.err || ''`);
  return out;
}
