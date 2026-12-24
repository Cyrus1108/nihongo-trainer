// 句型辞典「失败 / 迟到」走查：旧服务 404、连不上、5xx、坏回应、离线，以及换页、离开学习页、去做题、切换档案、别的标签页作废档案时迟到的辞典回应。
// 只用合成场景，不读、不写个人进度；走完核对每份档案的作答、错题、标记、设置和首页题量不变。同一份 --data 可以反复跑（档案 B 有就沿用）。
// 用法（服务用全新的 --data、--no-open，带 --sentence-dict）：
//   python server.py --no-open --data <全新目录> --port <端口> --sentence-dict <素材库根目录>
//   node <dongxiao-fankui 的 scripts/cdp.mjs> tools/patterns_fallback_walk.mjs <输出文件夹> "http://127.0.0.1:<端口>/?fakevoice"
// 做法：从输出文件夹里 cdp.mjs 建的 .browser-profile-<端口> 认出调试端口，另开第二条调试连接，只对这一页的
// /api/whoami、/api/patterns*、/api/profile/open 做拦截（改状态码、断开、延时），离线用断网仿真；同时收页面异常和 console.error。
// 页面脚本包在闭包里，操作全走真实按钮（地图卡片、返回键、#go、档案对话框），只借 ?fakevoice 给的 window.__cur().view。
// 「没有条目的页」不写死（对照表会继续补：t3-80 在 2026-12-14 有了条目）：开跑时从地图上能点到的卡片里现挑一个接口确认条目为空的知识点，
// 先挑 TRY N3（t3-），不挑正在补对照的 N4 文法（x4-）和 GOGOGO（g31-～g33-）；挑不出来就判失败。失败就重试的约定（2026-12-14）：/api/whoami 第一次连不上或 5xx、/api/patterns 回 5xx，都不出入口、不自动重试；
// 离开再进这一页时重新问，恢复了就出入口。旧服务（404）和正常的空结果照旧不出入口，学习页照常可用。
// 反证：环境变量 PFW_MUTANT=page 或 profile，只在这个测试浏览器里改送来的 app.js（拿掉换页或换档案的判断），仓库文件不动；应当报 caught: true。
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';

export default async function fallbackWalk(p) {
  const outDir = path.resolve(process.argv[3]);
  const prof = readdirSync(outDir).find(n => /^\.browser-profile-\d+$/.test(n));
  assert.ok(prof, '找不到这一次的浏览器配置文件夹');
  const port = +prof.split('-').pop();
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const tgt = targets.find(t => t.type === 'page');
  const ws = new WebSocket(tgt.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const wait = new Map();
  const cdp = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, {res, rej}); ws.send(JSON.stringify({id: i, method, params})); });

  // ---- 拦截规则 ----
  let rules = [];   // [{re, act: 'continue'|'fulfill'|'fail', delay, status, ctype, body, reason}]
  const hits = [];  // 每一次被拦下的请求：{url, act, t}
  const errors = [];   // 页面异常和 console.error
  const t0 = Date.now();
  ws.onmessage = async ev => {
    const m = JSON.parse(ev.data);
    if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300));
    if (m.method !== 'Fetch.requestPaused') return;
    const {requestId, request} = m.params;
    const r = rules.find(x => x.re.test(request.url)) || {act: 'continue'};
    hits.push({url: request.url.replace(/^https?:\/\/[^/]+/, ''), act: r.act + (r.delay ? `+${r.delay}ms` : ''), t: Date.now() - t0});
    if (r.delay) await new Promise(res => setTimeout(res, r.delay));
    try {
      if (r.act === 'fail') await cdp('Fetch.failRequest', {requestId, errorReason: r.reason || 'ConnectionRefused'});
      else if (r.act === 'mutate') {
        const src = await (await fetch(request.url)).text();
        const body = r.edit(src);
        await cdp('Fetch.fulfillRequest', {requestId, responseCode: 200, responseHeaders: [{name: 'Content-Type', value: 'text/javascript; charset=utf-8'}, {name: 'Cache-Control', value: 'no-store'}], body: Buffer.from(body).toString('base64')});
      }
      else if (r.act === 'fulfill') await cdp('Fetch.fulfillRequest', {requestId, responseCode: r.status, responseHeaders: [{name: 'Content-Type', value: r.ctype || 'application/json; charset=utf-8'}, {name: 'Cache-Control', value: 'no-store'}], body: Buffer.from(r.body ?? '').toString('base64')});
      else await cdp('Fetch.continueRequest', {requestId});
    } catch (e) { /* 页面已经换掉、请求已经没了 */ }
  };
  await cdp('Runtime.enable');
  const MUTANT = process.env.PFW_MUTANT || process.env.FB3_MUTANT || '';   // 反证：只在这个测试浏览器里改送来的 app.js，仓库文件不动
  await cdp('Fetch.enable', {patterns: [{urlPattern: '*/api/whoami*'}, {urlPattern: '*/api/patterns*'}, {urlPattern: '*/api/profile/open*'}, ...(MUTANT ? [{urlPattern: '*/app.js*'}] : [])]});
  await p.send('Network.enable');

  const ev = s => p.eval(s);
  const until = async (s, ms = 9000) => { for (let t = 0; t < ms; t += 120) { try { if (await ev(s)) return true; } catch (e) {} await p.sleep(120); } return false; };
  const out = {checks: {}};
  const ck = (name, cond, info) => { out.checks[name] = cond ? 'PASS' : 'FAIL ' + JSON.stringify(info ?? ''); console.error(`[patterns_fallback] ${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' ' + JSON.stringify(info ?? '')}`); };
  const J = x => JSON.stringify(x);
  // 页面脚本包在闭包里：只看界面和 ?fakevoice 给的 window.__cur().view，操作都走真实按钮
  const V = `(window.__cur ? window.__cur().view : '')`;
  const snap = () => ev(`fetch('/api/state', {cache: 'no-store'}).then(r => r.json()).then(s => JSON.stringify({p: s.profile && s.profile.id, testMode: s.testMode, log: s.log, errors: s.errors, flags: s.flags, config: s.config}))`);
  const ready = () => until(`typeof window.__cur === 'function' && ['home', 'map'].includes(${V}) && document.body.innerText.length > 20`, 15000);
  const fresh = async () => { await p.goto(p.url + '&view=map', 1280, 860); assert.ok(await ready(), '页面没起来'); await p.sleep(300); };
  const panels = () => ev(`[...document.querySelectorAll('[data-pdict]')].map(e => e.dataset.pdict)`);
  const dictHits = re => hits.filter(h => re.test(h.url)).length;
  const names = {};
  // 从地图点卡片进学习页；在学习页上就先按「返回」回地图（页面不刷新，没回来的请求还挂着）
  const open = async id => {
    for (let i = 0; i < 4 && (await ev(V)) !== 'map'; i++) {
      const v = await ev(V);
      if (v === 'home') await p.click('#eMap'); else await p.click('#back');
      await until(`${V} !== ${J(v)}`, 3000);
    }
    assert.ok(await until(`${V} === 'map' && !!document.querySelector('.card[data-id="${id}"]')`), '地图上没有 ' + id);
    await ev(`document.querySelector('.card[data-id="${id}"]').click(), true`);
    assert.ok(await until(`${V} === 'learn' && !!document.querySelector('#learn .lhead h1')`), id + ' 学习页没打开');
    names[id] ??= await ev(`document.querySelector('#learn .lhead h1').textContent`);
  };
  const back = async () => { const v = await ev(V); await p.click('#back'); await until(`${V} !== ${J(v)} || true`, 1500); await p.sleep(250); };
  // 学习页本身完整：标题是这一页、至少一节内容、页面没进错误态
  const learnOk = id => ev(`${V} === 'learn' && !document.getElementById('viewLearn').hidden && document.querySelector('#learn .lhead h1')?.textContent === ${J(names[id] ?? '?')} && document.querySelectorAll('#learn .lsec').length > 0 && !(document.body.dataset.err || '')`);
  const homeCount = async () => { await p.goto(p.url, 1280, 860); assert.ok(await ready()); await p.sleep(500); return ev(`(document.body.innerText.match(/\\d+\\s*(题|道)/g) || []).join(',')`); };
  const toHome = async () => { for (let i = 0; i < 4 && (await ev(V)) !== 'home'; i++) { await p.click('#back'); await p.sleep(450); } return (await ev(V)) === 'home'; };
  // 档案对话框里点名字切换（真实按钮）
  const switchTo = async name => {
    await p.click('#profBtn');
    assert.ok(await until(`document.getElementById('profDialog').open && [...document.querySelectorAll('#profDlgList .prof-dlg-item')].some(b => b.textContent.includes(${J(name)}))`), '档案对话框没打开');
    await ev(`[...document.querySelectorAll('#profDlgList .prof-dlg-item')].find(b => b.textContent.includes(${J(name)})).click(), true`);
  };
  // 有这个名字的档案就沿用，没有才新建；返回编号
  const ensureProfile = name => ev(`fetch('/api/state', {cache: 'no-store'}).then(r => r.json()).then(async s => {
      const has = (s.profiles || []).find(x => x.name === ${J(name)}); if (has) return has.id;
      const r = await fetch('/api/profile/new', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Profile': s.open}, body: JSON.stringify({name: ${J(name)}})});
      const j = await r.json(); return ((j.profiles || []).find(x => x.name === ${J(name)}) || {}).id || '';
    })`);
  const onProfile = name => until(`document.getElementById('profNow').textContent === ${J(name)} && typeof window.__cur === 'function' && ['home', 'map'].includes(${V})`, 15000);
  const set = (...r) => { rules = r; };
  const errMark = () => errors.length;
  // 某个知识点的条目请求（只认这个 id，不会把 t3-6 算成 t3-67）
  const pointRe = id => new RegExp('point=' + encodeURIComponent(id).replace(/[.*+?^${}()|[\]\\-]/g, '\\$&') + '(?:&|$)');
  // 地图上能点到、接口确认没有条目的知识点（挑的时候不拦截）
  const pickEmpty = async (except = []) => {
    const saved = rules; rules = [];
    await fresh();
    const ids = await ev(`[...document.querySelectorAll('.card[data-id]')].map(e => e.dataset.id)`);
    const ok = ids.filter(i => !except.includes(i) && !/^(x4|g3\d)-/.test(i));
    let found = null;
    for (const id of [...ok.filter(i => /^t3-/.test(i)), ...ok.filter(i => !/^t3-/.test(i))]) {
      const r = await ev(`fetch('/api/patterns?point=' + encodeURIComponent(${J(id)}), {cache: 'no-store'}).then(async r => ({s: r.status, n: r.ok ? ((await r.json()).entries || [null]).length : -1}))`);
      if (r.s === 200 && r.n === 0) { found = id; break; }
    }
    rules = saved; hits.length = 0;
    return found;
  };
  const EMPTY = await pickEmpty(['t3-81', 't3-84']);
  assert.ok(EMPTY, '地图上挑不出接口确认没有条目的知识点');
  out.emptyPoint = EMPTY;

  if (MUTANT) {
    const GUARD = "if (seq !== pdSeq || !list.length || learnTop() !== t || view !== 'learn' || tok !== openToken || profileInvalidated || profileSwitching || reloading) return;";
    let CUT = {page: "if (!list.length || view !== 'learn' || tok !== openToken || profileInvalidated || profileSwitching || reloading) return;",
      profile: "if (seq !== pdSeq || !list.length || learnTop() !== t || view !== 'learn') return;"}[MUTANT === 'page' ? 'page' : 'profile'];
    if (process.env.PFW_CUT || process.env.FB3_CUT) CUT = process.env.PFW_CUT || process.env.FB3_CUT;
    assert.ok(CUT, 'FB3_MUTANT 只认 page、profile');
    const appRule = {re: /\/app\.js/, act: 'mutate', edit: src => { assert.equal(src.split(GUARD).length, 2, '守卫那一行对不上'); return src.replace(GUARD, CUT); }};
    const res = {mutant: MUTANT};
    if (MUTANT === 'page') {
      rules = [appRule, {re: /\/api\/patterns\?point=t3-81/, act: 'continue', delay: 2500}];
      await fresh(); await open('t3-81'); await p.sleep(300); await open(EMPTY); await p.sleep(3200);
      res.panelsOnT380 = await panels();
      res.caught = res.panelsOnT380.includes('t3-81');   // 字段名沿用旧报告；现在停的是 EMPTY 那一页
      res.appMutated = hits.some(h => /app\.js mutate/.test(h.url + ' ' + h.act));
    } else {
      rules = [appRule];
      await fresh();
      assert.ok((await ensureProfile('fallback3-' + MUTANT)), '建不出反证用的档案');
      rules = [appRule, {re: /\/api\/patterns\?point=t3-81/, act: 'continue', delay: 1200}, {re: /\/api\/profile\/open/, act: 'continue', delay: 3000}];
      await open('t3-81'); await p.sleep(150); await switchTo('fallback3-' + MUTANT); await p.sleep(1800);
      res.panelsWhileSwitching = await panels();
      res.mid = await ev(`({v: ${V}, msg: document.getElementById('profDlgMsg').textContent, dlg: document.getElementById('profDialog').open})`);
      res.hits = hits.map(h => h.url + ' ' + h.act + ' @' + h.t);
      res.caught = res.panelsWhileSwitching.length > 0;
      res.appMutated = hits.some(h => /app\.js mutate/.test(h.url + ' ' + h.act));
      await p.shot('mutant-profile');
      await onProfile('fallback3-' + MUTANT);
    }
    try { await cdp('Fetch.disable'); ws.close(); } catch (e) {}
    return res;
  }

  // ---- 开始：测试进度、基线 ----
  await fresh();
  assert.ok(await ev(`fetch('/api/state').then(r => r.json()).then(s => s.testMode === true)`), '只能在 --data 测试进度上跑');
  const before = await snap(); const countBefore = await homeCount();
  out.baseline = {profile: JSON.parse(before).p, homeCount: countBefore};
  // 先确认辞典是接上的：t3-81、t3-84 有条目，EMPTY（开跑时现挑）没有
  set();
  await open('t3-81');
  ck('base-panel', await until(`!!document.querySelector('[data-pdict="t3-81"]')`), await panels());

  // ---- 1. 旧服务 A：没有 /api/whoami，也没有 /api/patterns（都 404） ----
  const nf = {act: 'fulfill', status: 404, body: '{"error": "没有这个文件"}'};
  set({re: /\/api\/whoami/, ...nf}, {re: /\/api\/patterns/, ...nf});
  await fresh(); hits.length = 0; let e0 = errMark();
  await open('t3-81'); await p.sleep(1200);
  ck('old404-noWhoami: 无入口', (await panels()).length === 0, await panels());
  ck('old404-noWhoami: 学习页完整', await learnOk('t3-81'));
  ck('old404-noWhoami: 不去问条目', dictHits(/\/api\/patterns/) === 0, hits);
  await open('t3-84'); await p.sleep(600);
  ck('old404-noWhoami: 换页可用且无入口', (await learnOk('t3-84')) && (await panels()).length === 0);
  await back();
  ck('old404-noWhoami: 返回地图可用', (await ev(V)) === 'map');
  await open('t3-81');
  await p.sleep(400);
  ck('old404-noWhoami: 再进可用', (await learnOk('t3-81')) && (await panels()).length === 0, await ev(`({v: ${V}, hid: document.getElementById('viewLearn').hidden, h1: document.querySelector('#learn .lhead h1')?.textContent, want: ${J(names['t3-81'] ?? '?')}, n: document.querySelectorAll('#learn .lsec').length, err: document.body.dataset.err || '', pd: document.querySelectorAll('[data-pdict]').length})`));
  ck('old404-noWhoami: 无异常', errors.length === e0, errors.slice(e0));
  await p.shot('1-old404-noWhoami');

  // ---- 2. 旧服务 B：认得 /api/whoami，但没有 /api/patterns（404 JSON；再试 404 HTML） ----
  for (const [tag, ctype, body] of [['json', 'application/json; charset=utf-8', '{"error": "没有这个文件"}'], ['html', 'text/html; charset=utf-8', '<h1>404</h1>']]) {
    set({re: /\/api\/patterns/, act: 'fulfill', status: 404, ctype, body});
    await fresh(); hits.length = 0; e0 = errMark();
    await open('t3-81'); await p.sleep(1000);
    ck(`old404-${tag}: 无入口`, (await panels()).length === 0, await panels());
    ck(`old404-${tag}: 学习页完整`, await learnOk('t3-81'));
    ck(`old404-${tag}: 问过一次`, dictHits(/\/api\/patterns\?/) === 1, hits);
    ck(`old404-${tag}: 无异常`, errors.length === e0, errors.slice(e0));
  }
  await p.shot('2-old404-patterns');

  // ---- 3. 请求失败（连不上）：不出入口、不报错；恢复后再进这一页会重新问 ----
  set({re: /\/api\/patterns/, act: 'fail', reason: 'ConnectionRefused'});
  await fresh(); hits.length = 0; e0 = errMark();
  await open('t3-81'); await p.sleep(1000);
  ck('fail: 无入口', (await panels()).length === 0, await panels());
  ck('fail: 学习页完整', await learnOk('t3-81'));
  ck('fail: 无异常', errors.length === e0, errors.slice(e0));
  await p.shot('3-fail');
  set();
  await open(EMPTY); await p.sleep(300); await open('t3-81');
  ck('fail→恢复: 再进同一页会重新问并出入口', await until(`!!document.querySelector('[data-pdict="t3-81"]')`), {panels: await panels(), hits});
  out.failRetryHits = dictHits(/point=t3-81/);

  // ---- 4. 服务回 500：不出入口；恢复后再进这一页（看会不会重新问） ----
  set({re: /\/api\/patterns/, act: 'fulfill', status: 500, body: '{"error": "内部错误"}'});
  await fresh(); hits.length = 0; e0 = errMark();
  await open('t3-81'); await p.sleep(1000);
  ck('500: 无入口', (await panels()).length === 0, await panels());
  ck('500: 学习页完整', await learnOk('t3-81'));
  ck('500: 无异常', errors.length === e0, errors.slice(e0));
  await p.sleep(2500);
  ck('500: 停在这一页不自动重试', dictHits(/point=t3-81/) === 1, hits);
  set();
  await open(EMPTY); await p.sleep(300); await open('t3-81');
  const ok500 = await until(`!!document.querySelector('[data-pdict="t3-81"]')`, 5000);
  out.after500 = {panelsAfterRecover: await panels(), t381Requests: dictHits(/point=t3-81/)};
  ck('500→恢复: 5xx 不留空结果，再进同一页重新问并出入口', ok500 && dictHits(/point=t3-81/) === 2, out.after500);
  for (const code of [502, 503]) {
    set({re: /\/api\/patterns\?point=t3-84/, act: 'fulfill', status: code, body: '{"error": "x"}'});
    await fresh();   // 每种状态码重开页面：上一轮恢复后 t3-84 的条目已经在内存里了
    await open('t3-84'); await p.sleep(700);
    const no = (await panels()).length === 0;
    set();
    await open(EMPTY); await p.sleep(200); await open('t3-84');
    ck(`${code}→恢复: 不出入口，再进出入口`, no && await until(`!!document.querySelector('[data-pdict="t3-84"]')`, 5000), {panels: await panels(), hits});
  }

  // ---- 4b. /api/whoami 第一次就失败（5xx、连不上）：不出入口、不自动重试；再进这一页重新探测，恢复了就出入口 ----
  for (const [tag, rule] of [['whoami500', {act: 'fulfill', status: 500, body: '{"error": "x"}'}], ['whoami503', {act: 'fulfill', status: 503, body: '{"error": "x"}'}], ['whoamiFail', {act: 'fail', reason: 'ConnectionRefused'}]]) {
    set({re: /\/api\/whoami/, ...rule});
    await fresh(); hits.length = 0; e0 = errMark();
    await open('t3-81'); await p.sleep(2500);
    ck(`${tag}: 无入口、学习页完整`, (await panels()).length === 0 && (await learnOk('t3-81')), await panels());
    ck(`${tag}: 不去问条目、不自动重探`, dictHits(/\/api\/patterns/) === 0 && dictHits(/\/api\/whoami/) === 1, hits);
    set();
    await open(EMPTY); await p.sleep(200); await open('t3-81');
    ck(`${tag}→恢复: 再进同一页重新探测并出入口`, await until(`!!document.querySelector('[data-pdict="t3-81"]')`, 5000), {panels: await panels(), hits});
    ck(`${tag}: 无异常`, errors.length === e0, errors.slice(e0));
  }

  // ---- 4c. 旧服务 404 与正常空结果：不出入口、照常可用，再进也不反复去问 ----
  set({re: /\/api\/whoami/, act: 'fulfill', status: 404, body: '{"error": "没有这个文件"}'});
  await fresh(); hits.length = 0; e0 = errMark();
  await open('t3-81'); await p.sleep(600); await open(EMPTY); await p.sleep(300); await open('t3-81'); await p.sleep(800);
  ck('whoami404: 再进仍无入口、学习页完整', (await panels()).length === 0 && (await learnOk('t3-81')), await panels());
  ck('whoami404: 从不去问条目', dictHits(/\/api\/patterns/) === 0, hits);
  out.whoami404Probes = dictHits(/\/api\/whoami/);   // 记录：旧服务时一共探测了几次（不作断言）
  set();
  await fresh(); hits.length = 0; e0 = errMark();
  await open(EMPTY); await p.sleep(800); await open('t3-84'); await until(`!!document.querySelector('[data-pdict="t3-84"]')`); await open(EMPTY); await p.sleep(800);
  ck('正常空结果: 无入口、学习页完整', (await panels()).length === 0 && (await learnOk(EMPTY)), await panels());
  ck('正常空结果: 再进不重问', dictHits(pointRe(EMPTY)) === 1, hits);
  ck('正常空结果: 无异常', errors.length === e0, errors.slice(e0));

  // ---- 5. 坏回应：JSON 头但正文坏；正文夹带路径、状态、多余字段和 HTML ----
  set({re: /\/api\/patterns\?point=t3-81/, act: 'fulfill', status: 200, body: '{"entries": [ oops'});
  await fresh(); hits.length = 0; e0 = errMark();
  await open('t3-81'); await p.sleep(900);
  ck('badjson: 无入口', (await panels()).length === 0, await panels());
  ck('badjson: 学习页完整且无异常', (await learnOk('t3-81')) && errors.length === e0, errors.slice(e0));
  const junk = {entries: [
    {key: 'うちに', scan: 62, printedPage: 63, section: '右栏', summary: '正常一条<img src=x onerror="window.__pwn=1">', status: '页图已核', path: 'C:\\Users\\x\\秘密.png'},
    {key: 'x', scan: 9999, printedPage: 1, section: '', summary: '页号越界'},
    {key: 'y', scan: '62', printedPage: 1, section: '', summary: '页号是字符串'},
  ]};
  set({re: /\/api\/patterns\?point=t3-81/, act: 'fulfill', status: 200, body: J(junk)});
  await fresh(); hits.length = 0; e0 = errMark();
  await open('t3-81');
  ck('junk: 只画合格的那一条', await until(`document.querySelectorAll('[data-pd-entry]').length === 1`), await ev(`document.querySelectorAll('[data-pd-entry]').length`));
  await ev(`document.querySelector('[data-pdict] summary').click(), true`); await p.sleep(250);
  ck('junk: 不露路径和内部状态、HTML 不执行', await ev(`!/[A-Z]:\\\\|秘密|页图已核|status/.test(document.querySelector('[data-pdict]').innerText) && !window.__pwn && !document.querySelector('[data-pdict] img')`));
  ck('junk: 无异常', errors.length === e0, errors.slice(e0));

  // ---- 6. 离线（浏览器断网仿真） ----
  set();
  await fresh(); hits.length = 0; e0 = errMark();
  await open('t3-84');   // 在线时先问过 whoami
  ck('offline-pre: 在线有入口', await until(`!!document.querySelector('[data-pdict="t3-84"]')`));
  await p.send('Network.emulateNetworkConditions', {offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1});
  await open('t3-81'); await p.sleep(1200);
  ck('offline: 无入口', !(await panels()).includes('t3-81'), await panels());
  ck('offline: 学习页完整', await learnOk('t3-81'));
  await open('t3-84'); await p.sleep(500);
  ck('offline: 已读过的页（内存里）照旧有入口', (await panels()).includes('t3-84'), await panels());
  await back(); await p.sleep(300);
  ck('offline: 无异常', errors.length === e0, errors.slice(e0));
  await p.shot('6-offline');
  await p.send('Network.emulateNetworkConditions', {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1});
  await open(EMPTY); await p.sleep(200); await open('t3-81');
  ck('offline→在线: 再进同一页会重新问并出入口', await until(`!!document.querySelector('[data-pdict="t3-81"]')`), await panels());
  // 一开始就断网：whoami 探测失败后，这一页内存里记住了「不可用」（观察项）
  await fresh(); e0 = errMark();
  await p.send('Network.emulateNetworkConditions', {offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1});
  await open('t3-81'); await p.sleep(1000);
  ck('offline-first: 无入口、学习页完整', (await panels()).length === 0 && (await learnOk('t3-81')));
  await p.send('Network.emulateNetworkConditions', {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1});
  await open(EMPTY); await p.sleep(200); await open('t3-81');
  const okOff = await until(`!!document.querySelector('[data-pdict="t3-81"]')`, 5000);
  out.offlineFirstThenOnline = {panels: await panels()};
  ck('offline-first→在线: 再进同一页重新探测并出入口', okOff, out.offlineFirstThenOnline);
  ck('offline-first: 无异常', errors.length === e0, errors.slice(e0));

  // ---- 7. 迟到：换到别的学习页 ----
  set({re: /\/api\/patterns\?point=t3-81/, act: 'continue', delay: 2500});
  await fresh(); hits.length = 0; e0 = errMark();
  await open('t3-81'); await p.sleep(300);
  await open(EMPTY);   // 没有条目的页
  await p.sleep(3200);
  ck('late→无条目页: 不泄露', (await panels()).length === 0 && (await learnOk(EMPTY)), await panels());
  await p.shot('7a-late-other-page');
  await fresh(); hits.length = 0;
  await open('t3-81'); await p.sleep(300);
  await open('t3-84');   // 有条目的页（这一条不延时）
  await until(`!!document.querySelector('[data-pdict="t3-84"]')`);
  await p.sleep(3000);
  ck('late→有条目页: 只有本页一块', J(await panels()) === J(['t3-84']), await panels());
  ck('late→有条目页: 无异常', errors.length === e0, errors.slice(e0));

  // ---- 8. 迟到：离开又回到同一页（同一个未完成的请求，只画一块） ----
  await fresh(); hits.length = 0;
  await open('t3-81'); await p.sleep(300);
  await open(EMPTY); await p.sleep(300);
  await open('t3-81');
  await p.sleep(3200);
  ck('late→回到原页: 恰好一块', J(await panels()) === J(['t3-81']), await panels());
  ck('late→回到原页: 只问一次', dictHits(/point=t3-81/) === 1, hits);

  // ---- 9. 迟到：离开学习页回地图；再去做题 ----
  await fresh(); hits.length = 0; e0 = errMark();
  await open('t3-81'); await p.sleep(300);
  await back();
  await p.sleep(3200);
  ck('late→离开学习页: 不画', (await panels()).length === 0 && (await ev(V)) !== 'learn', {panels: await panels(), view: await ev(V)});
  await fresh(); hits.length = 0;
  await open('t3-81'); await p.sleep(300);
  assert.ok(await toHome(), '回不到主界面');
  await p.click('#go');
  const playing = await until(`window.__cur && window.__cur().view === 'play' && !!window.__cur().id`, 9000);
  await p.sleep(3000);
  ck('late→去做题: 做题页可用且不画', playing && (await panels()).length === 0, {playing, panels: await panels()});
  await p.shot('9-late-play');
  ck('late→去做题: 无异常', errors.length === e0, errors.slice(e0));

  // ---- 10. 迟到：切换档案（真切换：/api/profile/open 延时 3 秒，辞典回应在切换途中到） ----
  await fresh();
  const aId = JSON.parse(await snap()).p;
  const aName = await ev(`document.getElementById('profNow').textContent`);
  const bId = await ensureProfile('fallback3-B');
  assert.ok(bId, '没建出档案 B');
  const beforeA = await snap();
  set({re: /\/api\/patterns\?point=t3-81/, act: 'continue', delay: 1200}, {re: /\/api\/profile\/open/, act: 'continue', delay: 3000});
  hits.length = 0; e0 = errMark();
  await open('t3-81'); await p.sleep(150);
  await switchTo('fallback3-B');
  await p.sleep(1800);   // 辞典回应已到，档案还在切换途中
  const mid = await ev(`({msg: document.getElementById('profDlgMsg').textContent, now: document.getElementById('profNow').textContent, panels: [...document.querySelectorAll('[data-pdict]')].length})`);
  ck('late→切换档案途中: 不画', /正在保存并切换/.test(mid.msg) && mid.now === aName && mid.panels === 0, mid);
  await p.shot('10-switching');
  ck('late→切换档案途中: 辞典回应确实已到', hits.some(h => /point=t3-81/.test(h.url)), hits);
  assert.ok(await onProfile('fallback3-B'), '没切到 B');
  await p.sleep(500);
  ck('切换后 B: 服务端当前档案是 B', JSON.parse(await snap()).p === bId);
  ck('切换后 B: 无入口残留', (await panels()).length === 0, await panels());
  const beforeB = await snap();
  set();
  await open('t3-81');
  ck('切换后 B: 辞典照常可用', await until(`!!document.querySelector('[data-pdict="t3-81"]')`));
  await p.shot('10-profile-B');

  // ---- 11. 迟到：同一浏览器另一标签页把档案作废（storage 事件） ----
  set({re: /\/api\/patterns\?point=t3-84/, act: 'continue', delay: 2500});
  await fresh(); hits.length = 0; e0 = errMark();
  await open('t3-84'); await p.sleep(300);
  const popped = await ev(`(() => { const w = window.open('/api/whoami', 'fb3pop'); if (!w) return false; return new Promise(res => { const go = () => { try { w.localStorage.setItem('activeOpen', 'closed:' + Date.now()); w.close(); res(true); } catch (e) { res('err ' + e.message); } }; setTimeout(go, 600); }); })()`);
  await p.sleep(3200);
  const inv = await ev(`({view: ${V}, chooser: !document.getElementById('vProfiles')?.hidden, panels: document.querySelectorAll('[data-pdict]').length})`);
  ck('late→别的标签页作废档案: 不画', popped === true && inv.view === 'profiles' && inv.panels === 0, {popped, inv});
  ck('late→别的标签页作废档案: 辞典回应确实已到', hits.some(h => /point=t3-84/.test(h.url)), hits);
  await p.shot('11-invalidated');
  // 回到 B 的正常状态（刷新），B 的进度不变
  set();
  await fresh();
  ck('作废后刷新: 回到 B', JSON.parse(await snap()).p === bId);
  ck('B 进度不变', (await snap()) === beforeB);

  // ---- 收尾：切回 A，A 的进度和首页题量不变 ----
  await switchTo(aName);
  assert.ok(await onProfile(aName), '没切回 A');
  await p.sleep(500);
  const afterA = await snap();
  ck('A 进度不变（作答、错题、标记、设置）', afterA === before && afterA === beforeA, {same0: afterA === before, sameA: afterA === beforeA});
  ck('首页题量不变', (await homeCount()) === countBefore, {before: countBefore, after: await homeCount()});
  ck('全程无页面异常', errors.length === 0, errors);
  out.errors = errors;
  out.fails = Object.entries(out.checks).filter(([, v]) => v !== 'PASS').map(([k]) => k);
  out.ok = out.fails.length === 0;
  try { await cdp('Fetch.disable'); ws.close(); } catch (e) {}
  return out;
}
