// 番茄钟（CYR-89）的页面走查：真的时间、真的点击和按键，走一遍「开始专注 → 到点时正在答题停在答完休息 → 答完才开休息 →
// 弹窗开着按键不落到做题 → Esc 回去 → 跳过休息 → 下一轮 → 暂停后刷新 → 结束」，再看存储读坏、写不进去、沉浸、每秒不写盘、手机宽度。
// 专注、休息都设成 1 分钟，整趟要真的等五分钟左右。
// 用法（服务要先用一份新建的空 --data 起好，地址带 ?fakevoice，每跑一次都换一份 --data）：
//   node <dongxiao-fankui 的 scripts/cdp.mjs> tools/pomodoro_walk.mjs <输出文件夹> "http://127.0.0.1:<端口>/?fakevoice"
// 打印的「全过」是 true 才算过；每一项的名字和结果都在 checks 里，截图在输出文件夹。
export default async (p) => {
  // 只在这个走查的浏览器里：数番茄钟写了几次本机存储（同时识别新档案服务的 p.<档案编号>.pomo* 与旧服务的裸键）；sessionStorage 里 pwThrow=1 时让番茄钟的键写不进去（模拟存储满了）
  await p.send('Page.addScriptToEvaluateOnNewDocument', {source: `(() => {
    const set = Storage.prototype.setItem;
    const isPomoKey = k => /^(?:p\\.[^.]+\\.)?pomo(?:Settings|Timer|Daily)$/.test(String(k));
    window.__pw = [];
    Storage.prototype.setItem = function (k, v) {
      if (this === window.localStorage && isPomoKey(k)) { window.__pw.push([k, Date.now()]); if (sessionStorage.getItem('pwThrow') === '1') throw new DOMException('full', 'QuotaExceededError'); }
      return set.call(this, k, v);
    };
  })();`});
  // 无界面浏览器放着二十来秒就把页面报成在后台（document.hidden），番茄钟在后台时到点只停在 pending、不开休息。走查要的是前台，打开焦点模拟让它一直算前台
  await p.send('Emulation.setFocusEmulationEnabled', {enabled: true});
  const checks = {};
  const ok = (name, v, info) => { checks[name] = info === undefined ? !!v : {ok: !!v, info}; };
  const ev = s => p.eval(s);
  const st = () => ev(`(() => { const d = document.getElementById('pomoDialog'), o = document.getElementById('pomoOpen'), vis = id => { const n = document.getElementById(id); return !!n && !n.hidden && n.getClientRects().length > 0; };
    return {open: d.open, phase: o.dataset.phase, dphase: d.dataset.phase, paused: o.getAttribute('data-paused'), label: document.getElementById('pomoLabel').textContent, clock: document.getElementById('pomoClock').textContent,
      clockShown: vis('pomoClock'), openShown: vis('pomoOpen'), prog: o.style.getPropertyValue('--pomo-progress'), title: document.getElementById('pomoTitle').textContent,
      start: vis('pomoStart') ? document.getElementById('pomoStart').textContent : null, pause: vis('pomoPause') ? document.getElementById('pomoPause').textContent : null,
      skip: vis('pomoSkip') ? document.getElementById('pomoSkip').textContent : null, stop: vis('pomoStop') ? document.getElementById('pomoStop').textContent : null,
      settings: document.getElementById('pomoOptions').open && vis('pomoSettings'), storage: vis('pomoStorage') ? document.getElementById('pomoStorage').textContent : '', count: document.getElementById('pomoCount').textContent,
      dur: document.getElementById('pomoDuration').textContent, est: document.getElementById('pomoEstimate').textContent, imm: document.body.classList.contains('pomo-immersive'),
      writes: (window.__pw || []).length, hid: document.hidden, cur: window.__cur ? window.__cur() : null, err: document.body.dataset.err || ''}; })()`);
  const key = async (k, code, vk, text) => {
    await p.send('Input.dispatchKeyEvent', {type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text});
    await p.send('Input.dispatchKeyEvent', {type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk});
  };
  const waitFor = async (expr, ms = 15000) => { for (let t = 0; t < ms; t += 200) { if (await ev(expr)) return true; await p.sleep(200); } return false; };
  const setMin = (id, v) => ev(`(() => { const n = document.getElementById('${id}'); n.value = '${v}'; n.dispatchEvent(new Event('input', {bubbles: true})); n.dispatchEvent(new Event('change', {bubbles: true})); })()`);
  const answerRight = () => ev(`(() => { const c = window.__cur(); if (c.type === 'choice') { const b = [...document.querySelectorAll('.opt')].find(x => x.dataset.v === c.answer); b.click(); return 'choice'; }
    const i = document.getElementById('inBox'); i.focus(); i.value = c.accept || c.answer; document.getElementById('inForm').requestSubmit(); return 'input'; })()`);
  const lastRec = () => ev(`fetch('/api/state').then(r => r.json()).then(j => { const l = j.log || []; return l.length ? {n: l.length, ms: l[l.length - 1].ms, item: l[l.length - 1].item} : {n: 0}; })`);

  await p.goto(p.url);
  await waitFor(`typeof window.__cur === 'function' && !!document.querySelector('#go')`);
  await p.sleep(800);
  const pomoPrefix = await ev(`fetch('/api/state').then(r => r.json()).then(j => (j && j.profile && j.profile.id ? 'p.' + j.profile.id + '.' : ''))`);
  const pk = k => `${pomoPrefix}${k}`;
  let s = await st();
  ok('开机：#pomoOpen 露出来、空闲、写着番茄钟、不显示时间、没写存储', s.openShown && s.phase === 'idle' && s.label === '番茄钟' && !s.clockShown && s.writes === 0 && s.prog === '0%', s);
  await p.shot('01-home-idle');

  // 打开弹窗：只有开始、设置看得见；分钟数不合规矩不让开始
  await p.click('#pomoOpen'); await p.sleep(300); s = await st();
  ok('空闲时只显示开始、专注时长和统计摘要', s.open && s.start === '开始专注' && !s.pause && !s.skip && !s.stop && !s.settings && /分钟$/.test(s.est) &&
    await ev("!pomoOptions.open && !pomoStats.open && pomoTime.textContent === '25:00'"), s);
  await p.shot('02-dialog-idle');
  await p.click('#pomoOptions summary');
  ok('计时设置可展开', (await st()).settings);
  await setMin('pomoWork', '0'); await p.click('#pomoOptions summary'); await p.click('#pomoStart'); await p.sleep(200); s = await st();
  const inval = await ev(`document.getElementById('pomoWork').validationMessage`);
  ok('专注填 0：不开始、那一格报错', s.open && s.phase === 'idle' && !!inval, {inval, phase: s.phase});
  await setMin('pomoWork', '1'); await setMin('pomoShort', '1'); await setMin('pomoLong', '1');
  await ev(`(() => { const c = document.getElementById('pomoImmersive'); if (!c.checked) c.click(); })()`);
  const set0 = await ev(`localStorage.getItem(${JSON.stringify(pk('pomoSettings'))})`);
  ok('设置存进 pomoSettings（1、1、1、沉浸开）', JSON.stringify(JSON.parse(set0)) === JSON.stringify({work: 1, short: 1, long: 1, immersive: true}), {key: pk('pomoSettings'), set0});
  await p.click('#pomoStart'); await p.sleep(400); s = await st();
  ok('开始专注：弹窗关上、进 work、标签「专注」、时间 00:5x 或 01:00', !s.open && s.phase === 'work' && s.label === '专注' && s.clockShown && /^(01:00|00:5\d)$/.test(s.clock), s);
  const tStart = Date.now();
  ok('主界面不是做题页：沉浸不生效', !s.imm);

  // 进今天的课表，停在一道没答的题上等专注到点
  await p.click('#go');
  await waitFor(`window.__cur().view === 'play' && !!window.__cur().id && !document.querySelector('.opt.ok, .opt.no, #inBox.ok, #inBox.no')`, 20000);
  await p.sleep(2500);   // 启动画面放完
  s = await st();
  ok('做题页专注中：body 带 pomo-immersive', s.imm && s.phase === 'work', s);
  await p.shot('03-play-work-immersive');
  const w0 = s.writes;
  await p.sleep(20000); s = await st();
  ok('专注走着的 20 秒里一次都没写存储', s.writes === w0, {before: w0, after: s.writes});
  const qid = s.cur.id;
  const left = 60000 - (Date.now() - tStart) + 1500;
  await p.sleep(Math.max(0, left)); s = await st();
  ok('到点时正在答题：停在 pending、标签「答完休息」、不弹窗、题还在、沉浸撤掉', s.phase === 'pending' && s.label === '答完休息' && !s.open && s.cur.id === qid && s.cur.view === 'play' && !s.imm, s);
  await p.shot('04-pending');
  // 答完：先留一会儿看对错，再打开休息；自动下一题停下
  const kind = await answerRight(); await p.sleep(500); s = await st();
  ok('答完 0.5 秒：还没弹窗，反馈在', !s.open && await ev(`!!document.querySelector('.opt.ok, #inBox.ok')`), {kind, s});
  await p.sleep(1300); s = await st();
  ok('答完 1.8 秒：弹出短休，倒计时在走，有「跳过休息」「结束」', s.open && s.phase === 'short' && s.title === '短休' && s.skip === '跳过休息' && s.stop === '结束' && s.clockShown && /^(01:00|00:5\d)$/.test(s.clock), s);
  await p.shot('05-rest-dialog');
  const rec1 = await lastRec();
  ok('答的那一题照常存上了', rec1.item === qid, rec1);
  await p.sleep(2500); s = await st();
  ok('弹窗底下没有自动换到下一题', s.cur.id === qid && await ev(`!document.getElementById('next').hidden`), s.cur);
  // 弹窗开着按 2、回车、P：都不落到做题页
  await key('2', 'Digit2', 50, '2'); await key('Enter', 'Enter', 13, '\r'); await key('p', 'KeyP', 80, 'p'); await p.sleep(400);
  const rec2 = await lastRec(); s = await st();
  ok('弹窗开着按 2、回车、P：没换题、没多存一条', s.cur.id === qid && rec2.n === rec1.n && s.open, {rec1, rec2, open: s.open});
  await key('Escape', 'Escape', 27); await p.sleep(400); s = await st();
  ok('Esc：只关弹窗，还在做题页同一题，休息照走、标签「短休」', !s.open && s.cur.view === 'play' && s.cur.id === qid && s.phase === 'short' && s.label === '短休', s);
  await key('Enter', 'Enter', 13, '\r'); await p.sleep(900); s = await st();
  ok('关上以后回车照常进下一题', s.cur.id !== qid && s.cur.view === 'play', s.cur);
  // 弹窗开着 5 秒不算进底下那道没答的题的用时
  const q2 = s.cur.id;
  await p.click('#pomoOpen'); await p.sleep(5000); await key('Escape', 'Escape', 27); await p.sleep(200);
  await answerRight(); await p.sleep(600);
  const rec3 = await lastRec();
  ok('开着弹窗的 5 秒不算进答题用时', rec3.item === q2 && rec3.ms < 4000, rec3);
  // 休完：停在 ready，明确下一轮和结束
  await p.click('#pomoOpen'); await p.sleep(300);
  await p.click('#pomoSkip'); await p.sleep(300); s = await st();
  await p.click('#pomoOptions summary'); s = await st();
  ok('跳过休息：ready、「开始下一轮」「结束」、设置看得见、今天 1 轮', s.phase === 'ready' && s.start === '开始下一轮' && s.stop === '结束' && !s.skip && s.settings && s.count === '1' && s.label === '下一轮', s);
  await p.shot('06-ready');
  await p.click('#pomoStart'); await p.sleep(300); s = await st();
  ok('开始下一轮：关弹窗、work', !s.open && s.phase === 'work', s);
  // 第二轮：到点停在 pending，答完马上按回车进了下一题，休息照样在 1.2 秒后打开（不再等下一题答完）
  const endOf = () => ev(`JSON.parse(localStorage.getItem(${JSON.stringify(pk('pomoTimer'))})).endAt`);
  let endAt = await endOf();
  await waitFor(`window.__cur().view === 'play' && !document.querySelector('.opt.ok, .opt.no, #inBox.ok, #inBox.no')`, 5000);
  await waitFor(`Date.now() > ${endAt} + 800`, 70000); s = await st();
  ok('第二轮到点：pending', s.phase === 'pending' && !s.open, s);
  const qa = s.cur.id;
  await answerRight(); await p.sleep(250); await key('Enter', 'Enter', 13, '\r'); await p.sleep(400); s = await st();
  const qb = s.cur.id;
  ok('答完马上回车：进了下一题、还没弹窗', qb !== qa && !s.open, {qa, qb, open: s.open});
  await p.sleep(1200); s = await st();
  ok('答完 1.8 秒：休息照样弹出来（不等下一题），下一题留在底下没答', s.open && s.phase === 'short' && s.cur.id === qb, s);
  await p.sleep(4000); await key('Escape', 'Escape', 27); await p.sleep(200);
  await answerRight(); await p.sleep(700);
  const rec4 = await lastRec();
  ok('盖在下一题上的弹窗开了 5 秒多，不算进那一题的用时', rec4.item === qb && rec4.ms < 3500, rec4);
  // 第三轮：到点前 0.7 秒答对，自动下一题不跳过去，休息在答完 1.2 秒后打开、反馈留着
  await p.click('#pomoOpen'); await p.sleep(200); await p.click('#pomoSkip'); await p.sleep(200); await p.click('#pomoStart'); await p.sleep(300);
  endAt = await endOf();
  await key('Enter', 'Enter', 13, '\r'); await p.sleep(900);   // 上一题答完了，进下一题
  await waitFor(`window.__cur().view === 'play' && !document.querySelector('.opt.ok, .opt.no, #inBox.ok, #inBox.no')`, 5000);
  await waitFor(`Date.now() > ${endAt} - 700`, 70000);
  const qc = (await st()).cur.id;
  await answerRight(); await p.sleep(2200); s = await st();
  ok('到点前 0.7 秒答对：没自动跳到下一题、休息弹出来、反馈还在', s.open && s.phase === 'short' && s.cur.id === qc && await ev(`!!document.querySelector('.opt.ok, #inBox.ok')`), {qc, s});
  await p.click('#pomoSkip'); await p.sleep(200); s = await st();
  ok('三轮都只各记一次', s.count === '3', s.count);
  await p.click('#pomoStart'); await p.sleep(300);
  await p.sleep(3000);
  await p.click('#pomoOpen'); await p.sleep(200); await p.click('#pomoPause'); await p.sleep(200); s = await st();
  ok('暂停：data-paused、标签「已暂停」、按钮「继续」', s.paused === 'true' && s.label === '已暂停' && s.pause === '继续', s);
  const clk = s.clock;
  await p.goto(p.url); await waitFor(`typeof window.__cur === 'function'`); await p.sleep(1500); s = await st();
  ok('刷新以后还是停着、剩余时间不变', s.phase === 'work' && s.paused === 'true' && s.clock === clk, {clk, s});
  await p.click('#pomoOpen'); await p.sleep(200); await p.click('#pomoPause'); await p.sleep(2200); s = await st();
  ok('继续：时间接着走', s.paused === null && s.clock !== clk, s);
  await p.click('#pomoStop'); await p.sleep(300); s = await st();
  const daily = JSON.parse(await ev(`localStorage.getItem(${JSON.stringify(pk('pomoDaily'))})`));
  const td = Object.values(daily.days)[0] || {};
  ok('结束：回 idle、弹窗关上；今天 3 轮、专注 3 分钟多（第四轮只记实际走的几秒）', s.phase === 'idle' && !s.open && td.n === 3 && td.ms >= 180000 && td.ms < 195000, {s, daily});
  // 进行中写了几次（只在状态变的时候写）
  ok('整趟写存储的次数不多（每秒不写）', s.writes > 0 && s.writes < 40, s.writes);

  // 读坏的记录：重置并在弹窗里说一句
  await ev(`localStorage.setItem(${JSON.stringify(pk('pomoTimer'))}, '{bad'); true`);
  await p.goto(p.url); await waitFor(`typeof window.__cur === 'function'`); await p.sleep(800);
  await p.click('#pomoOpen'); await p.sleep(300); s = await st();
  ok('pomoTimer 读坏：idle、提示「读不了」、已换成干净的', s.phase === 'idle' && /读不了/.test(s.storage) && JSON.parse(await ev(`localStorage.getItem(${JSON.stringify(pk('pomoTimer'))})`)).phase === 'idle', s);
  await p.shot('07-storage-bad');
  // 写不进去：照常计时，提示刷新会丢
  await ev(`sessionStorage.setItem('pwThrow', '1'); true`);
  await p.goto(p.url); await waitFor(`typeof window.__cur === 'function'`); await p.sleep(800);
  await p.click('#pomoOpen'); await p.sleep(200); await p.click('#pomoStart'); await p.sleep(300);
  await p.click('#pomoOpen'); await p.sleep(300); s = await st();
  ok('写不进去：照样开始计时、提示「存不进去」', s.phase === 'work' && /存不进去/.test(s.storage), s);
  await p.click('#pomoStop'); await p.sleep(200);
  await ev(`sessionStorage.removeItem('pwThrow'); true`);

  // 手机宽度：按钮看得见、页面不横向溢出；弹窗截一张
  await p.goto(p.url, 390, 844, true); await waitFor(`typeof window.__cur === 'function'`); await p.sleep(1200); s = await st();
  const ov = await ev(`[document.body.scrollWidth - document.body.clientWidth, document.documentElement.scrollWidth - innerWidth]`);
  ok('手机宽度：#pomoOpen 看得见、不横向溢出', s.openShown && ov[0] <= 0 && ov[1] <= 0, {ov});
  await p.shot('08-mobile-home');
  await p.click('#pomoOpen'); await p.sleep(400); await p.shot('09-mobile-dialog');
  await key('Escape', 'Escape', 27); await p.sleep(300); s = await st();
  ok('手机宽度 Esc 关弹窗、还在主界面', !s.open && s.cur.view === 'home', s.cur);
  s = await st();
  ok('整趟页面没有报错', !s.err, s.err);
  const all = Object.values(checks).every(v => (typeof v === 'object' ? v.ok : v));
  return {全过: all, checks};
};
