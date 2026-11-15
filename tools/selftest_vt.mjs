// 页面自检：打开页面后快进时间，把当天的课表整份做一遍，打印结果里要紧的几项。
// 用法（服务要先用一份干净的 --data 起好，每跑一次都换一份，不然数字翻倍、会有好几项不过）：
//   node <dongxiao-fankui 的 scripts/cdp.mjs> tools/selftest_vt.mjs <输出文件夹> "http://127.0.0.1:<端口>/?selftest"
//   地址换成 /?selftest&placement 是在测试进度上强制打开摸底。
// 地址带 ?selftest 时浏览器语音一句不念。要 cdp.mjs 给场景 p.send（2026-11-13 加的）。
export default async (p) => {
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
  for (const k of ['ok', 'done', 'cleared', 'planned', 'total', 'wrong', 'spoke', 'sfx', 'readOk', 'linesOk', 'clipPick', 'skipOk', 'phaseOk', 'fails', 'error', 'place', 'drill', 'know', 'ruby', 'weakRows', 'show', 'replay', 'markContrast']) if (k in o) pick[k] = o[k];
  pick.err = await p.eval(`document.body.dataset.err || ''`);
  return pick;
};
