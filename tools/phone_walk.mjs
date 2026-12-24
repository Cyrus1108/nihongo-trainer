// 手机版读进度、存进度的走查。假的数据库照 claude.ai 文档里写的样子做：交回来的东西是冻结的；再次打开可能先给上次留下的副本，
// 确认过的那一份随后才到。假的语音一句不念，只数次数。不碰真的进度，不联网。
//
// 用法（三步，文件夹一律写完整的绝对路径）：
//   1. node tools/build_phone.mjs --out <文件夹>/out-new
//      种子记录默认是空的（CYR-93：发布的页面不带任何人的记录；--log 已经不收）。题目照空记录的当天课表挑。
//      想带一份合成的记录走：加 --test-seed <合成的 jsonl>（只在本机走查，做出来的没有发布清单）。不要拿真的记录，真的进度文件夹里的它也不读。
//      想对照改动之前的版本：在上一版的工作树里同样做一份到 <文件夹>/out-old（没有这一份就只走新版）
//   2. 在 <文件夹> 里放一个空白页 blank.html，起一个只听本机的静态服务：python -m http.server <端口> --bind 127.0.0.1 --directory <文件夹>
//      端口别用 8765（他真的服务）和 8791（tests/server_test.py 用的）
//   3. node <dongxiao-fankui 的 cdp.mjs> tools/phone_walk.mjs <截图文件夹> http://127.0.0.1:<端口>
// 页面一律带 ?fakevoice 打开；假的语音一句不念，fetch、XHR、WebSocket、EventSource、sendBeacon 往本机以外的地址一律拦下并记在「外网」里，
// 页面自己要的资源（图、字体、录音）也查一遍来源。有一条就算没过。
// 结果里「全过」是 true 才算过。有两种情况要真的等满 10 秒，整趟约一分半。
//
// 2026-11-14 写这份的起因：上一份走查用的假数据库交回的是普通对象、只读一次也不给副本，五种情况全过，
// 发布以后他在手机上答完第一题再打开就一直停在「读不到网上的进度」。假的东西要照文档写的样子做，不照自己代码以为的样子做。
import { createRequire } from 'node:module';

const FAKE = `(() => {
  // 走查不许连外网：往别处的请求拦下来、记下来；页面自己要的资源（图、字体、录音）也查来源
  const ext = [], errs = [];
  window.__external = ext; window.__errors = errs;
  const local = u => { try { const x = new URL(String(u), location.href); return x.origin === location.origin || x.protocol === 'data:' || x.protocol === 'blob:' || x.protocol === 'about:'; } catch (e) { return true; } };
  const of = window.fetch.bind(window);
  window.fetch = (input, init) => { const u = typeof input === 'string' ? input : (input && input.url) || String(input); if (!local(u)) { ext.push(String(u)); return Promise.reject(new TypeError('走查不许连外网')); } return of(input, init); };
  const xo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u, ...r) { if (!local(u)) { ext.push(String(u)); throw new Error('走查不许连外网'); } return xo.call(this, m, u, ...r); };
  for (const k of ['WebSocket', 'EventSource']) { const C = window[k]; if (C) window[k] = function (u, ...r) { if (!local(u)) { ext.push(String(u)); throw new Error('走查不许连外网'); } return new C(u, ...r); }; }
  if (navigator.sendBeacon) { const sb = navigator.sendBeacon.bind(navigator); navigator.sendBeacon = (u, d) => { if (!local(u)) { ext.push(String(u)); return false; } return sb(u, d); }; }
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (!local(e.name)) ext.push(e.name); }).observe({type: 'resource', buffered: true}); } catch (e) {}
  // 没接住的错误只记下来印在结果里（数据库报错那几种情况本来就会有），不算没过
  addEventListener('error', e => errs.push(String(e.message || (e.target && (e.target.src || e.target.href)) || 'error')), true);
  addEventListener('unhandledrejection', e => errs.push('rejection: ' + String(e.reason && (e.reason.message || e.reason.code) || e.reason)));
  const said = [];
  const synth = { speak(u) { said.push(u && u.text); }, cancel() {}, pause() {}, resume() {}, getVoices() { return []; }, speaking: false, pending: false, paused: false, addEventListener() {}, removeEventListener() {} };
  try { Object.defineProperty(window, 'speechSynthesis', { get: () => synth, configurable: true }); } catch (e) {}
  window.__said = said;
  const mode = localStorage.getItem('__fake.mode') || 'fresh';
  const loadCloud = () => { try { return JSON.parse(localStorage.getItem('__fake.cloud') || '{}'); } catch (e) { return {}; } };
  const freeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); } return o; };
  const calls = { mode, get: 0, sub: 0, unsub: 0, set: [], use: 0 };
  window.__fake = calls;
  const snapOf = (kind, fromCache) => {
    const c = loadCloud();
    const meta = Object.freeze({ fromCache, hasPendingWrites: false });
    const docs = Object.keys(c).filter(p => p.startsWith(kind + '/')).sort().map(p => { const body = freeze(JSON.parse(JSON.stringify(c[p]))); return Object.freeze({ id: p.slice(kind.length + 1), exists: true, data: () => body, metadata: meta }); });
    return Object.freeze({ docs: Object.freeze(docs), size: docs.length, empty: !docs.length, docChanges: () => [], metadata: meta });
  };
  const db = Object.freeze({
    collection(kind) {
      const q = {
        limit() { return q; },
        get() {
          calls.get++;
          if (mode === 'silent') return new Promise(() => {});
          if (mode === 'error') return Promise.reject({ code: 'unavailable', message: 'x' });
          const cache = mode === 'cacheFirst' || mode === 'cacheOnly' || mode === 'subErrorCache';
          return new Promise(res => setTimeout(() => res(snapOf(kind, cache)), cache ? 5 : 60));
        },
        onSnapshot(next, error) {
          if (mode === 'noSub') throw new TypeError('onSnapshot is not part of this runtime');
          calls.sub++;
          let live = true;
          if (mode === 'error') setTimeout(() => live && error({ code: 'unavailable', message: 'x' }), 40);
          else if (mode === 'subError' || mode === 'subErrorCache') setTimeout(() => live && error({ code: 'capability_removed', message: 'x' }), 5);
          else if (mode === 'cacheFirst') { next(snapOf(kind, true)); setTimeout(() => live && next(snapOf(kind, false)), 300); }
          else if (mode === 'cacheOnly') setTimeout(() => live && next(snapOf(kind, true)), 5);
          else if (mode === 'silent') {}
          else if (mode === 'syncFresh') next(snapOf(kind, false));
          else setTimeout(() => live && next(snapOf(kind, false)), 80);
          return () => { if (live) { live = false; calls.unsub++; } };
        },
      };
      return q;
    },
    doc(path) {
      return { set(body) { return new Promise((res, rej) => setTimeout(() => {
        if (mode === 'noWrite') return rej({ code: 'unavailable', message: 'x' });
        const c = loadCloud(); c[path] = JSON.parse(JSON.stringify(body)); localStorage.setItem('__fake.cloud', JSON.stringify(c)); calls.set.push(path); res();
      }, 30)); } };
    },
  });
  window.claude = Object.freeze({ use(name) { calls.use++; return new Promise(res => setTimeout(() => res(name === 'db' && mode !== 'null' ? db : null), 20)); } });
})();`;

export default async (p) => {
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE });
  const now = new Date(), day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  // 挑两道「今天的课表里有、今天还没答过、不是听力」的题：多一条它的记录，主界面的「N 题做完」正好多 1。
  // 不能写死题目：种子换成真记录的副本以后，写死的那道今天可能已经答过，数字就不会变（2026-11-14 遇到过）。
  const [stateJson, seedLog] = await Promise.all(['state.json', 'seed-log.json'].map(f => fetch(`${p.url}/out-new/${f}`).then(r => r.json())));
  const Core = createRequire(import.meta.url)('../app/core.js');
  const bank = Core.mergePacks(stateJson.packs).items, tidyAll = Core.tidyLog ? Core.tidyLog(seedLog, { today: day }) : null, tidySeed = tidyAll ? tidyAll.log : seedLog, pickSeed = tidyAll && Core.pickLog ? Core.pickLog(tidyAll, day) : tidySeed;
  const doneToday = new Set(tidySeed.filter(r => r.d === day).map(r => r.item)), picks = [];
  (function walk(v) { if (!v) return; if (Array.isArray(v)) return v.forEach(walk); if (typeof v === 'object') { if (typeof v.id === 'string' && v.skill) { if (v.skill !== 'listening' && !doneToday.has(v.id) && !picks.includes(v.id)) picks.push(v.id); } else Object.values(v).forEach(walk); } })(Core.buildPlan(bank, pickSeed, day, stateJson.config, 0));
  if (picks.length < 2) throw new Error('今天的课表里挑不出两道还没答过的题，换一份记录的副本再跑');
  // 「网上已经有一条手机上答的」
  const REAL = { [`log/${day}_earlier0`]: { d: day, recs: [{ ans: 'x', d: day, item: picks[0], ms: 14495, ok: true, t: now.getTime() - 600000 }] } };
  const out = [];
  // 每种情况：先到空白页摆好「网上有什么、这台手机存上过没有、数据库怎么表现」，再打开页面
  const open = async (build, mode, { cloud = {}, ever = false, keep = false, wait = 1500 } = {}) => {
    await p.goto(p.url + '/blank.html', 390, 844, true);
    await p.eval(`(() => { ${keep ? '' : `localStorage.clear(); localStorage.setItem('__fake.cloud', ${JSON.stringify(JSON.stringify(cloud))}); ${ever ? `localStorage.setItem('phone.everStored.v1', 'true');` : ''}`} localStorage.setItem('__fake.mode', ${JSON.stringify(mode)}); })()`);
    await p.goto(p.url + '/' + build + '/local.html?fakevoice', 390, 844, true);
    await p.sleep(wait);
  };
  const look = () => p.eval(`(() => { const t = document.getElementById('tCard'), txt = t ? t.innerText.split(/[ \\n\\t]+/).join(' ').trim() : '';
    // 今天做完几题，照主界面课表卡片现在的三种样子读（app.js renderHome）：做到一半写「做完 已做/总数」，做完了写「N 题做完」，
    // 还没开始（fresh）不写做完，算 0。卡片是别的样子（停住、还在读、空的）就是 null，算没过
    const m = txt.match(/做完 ([0-9]+)\\/[0-9]+/) || txt.match(/([0-9]+) 题做完/);
    const fresh = !m && txt.indexOf('今天的课表 ') === 0 && /[0-9]+ 新题 [0-9]+ 复习/.test(txt) && !/做完|做到一半/.test(txt);
    return { 卡片: txt.slice(0, 120), 停住: txt.indexOf('读不到网上的进度') === 0, 做完: m ? +m[1] : fresh ? 0 : null, 原因: window.__phone.last, 存哪: window.__phone.mode, 页面报错: document.body.dataset.err || '',
      读: window.__fake.get, 听: window.__fake.sub, 退订: window.__fake.unsub, 写了: window.__fake.set.slice(), 念了: window.__said.length,
      溢出: document.documentElement.scrollWidth > innerWidth, 发件箱: JSON.parse(localStorage.getItem('phone.outbox.v1') || '[]').length,
      外网: window.__external.slice(), 没接住的错误: window.__errors.slice(0, 5) }; })()`);
  // want：{开: 今天做完几题} 或 {停: 原因里要有的字}
  const run = async (name, build, mode, opt, want) => {
    await open(build, mode, opt); const r = await look();
    const tidy = r.念了 === 0 && !r.溢出 && !r.页面报错 && r.听 === r.退订 && r.外网.length === 0;
    const 过 = tidy && ('停' in want ? r.停住 && r.写了.length === 0 && (r.原因.includes(want.停) || (want.旧 && r.卡片.includes('可能是网络不好'))) : !r.停住 && r.做完 === want.开);
    out.push({ 情况: name, 过, ...r }); return r;
  };

  // 没有东西时今天做完几题：电脑上的记录里今天的那几条
  await open('out-new', 'null'); const base = (await look()).做完 || 0;

  // 改动之前的版本（有这一份才走）：照文档的样子，网上有记录以后再打开就停住
  await p.goto(p.url + '/blank.html', 390, 844, true);
  if (await p.eval(`fetch('/out-old/local.html').then(r => r.ok)`)) {
    await run('旧版 第一次打开，网上是空的', 'out-old', 'fresh', { wait: 4000 }, { 开: base });
    await run('旧版 网上有一条手机答的', 'out-old', 'fresh', { cloud: REAL, ever: true }, { 停: 'not extensible', 旧: 1 });
    await run('旧版 再次打开先给副本', 'out-old', 'cacheFirst', { ever: true }, { 停: '副本', 旧: 1 });
  }

  await run('第一次打开，网上是空的', 'out-new', 'fresh', {}, { 开: base });
  await run('网上有一条手机答的', 'out-new', 'fresh', { cloud: REAL, ever: true }, { 开: base + 1 });
  await run('再次打开先给副本，随后给确认的', 'out-new', 'cacheFirst', { cloud: REAL, ever: true }, { 开: base + 1 });
  await run('回调比退订的把手先到', 'out-new', 'syncFresh', { cloud: REAL, ever: true }, { 开: base + 1 });
  // 监听那条路坏了，读一次的那条路照样算数
  await run('监听报错，读一次给确认的', 'out-new', 'subError', { cloud: REAL, ever: true }, { 开: base + 1 });
  await run('监听根本用不了，读一次给确认的', 'out-new', 'noSub', { cloud: REAL, ever: true }, { 开: base + 1 });
  await run('监听报错，读一次只给副本', 'out-new', 'subErrorCache', { cloud: REAL, ever: true }, { 停: 'capability_removed' });
  await run('只给副本', 'out-new', 'cacheOnly', { cloud: REAL, ever: true, wait: 11500 }, { 停: '只交回上次留下的副本' });
  await p.shot('halt-390');
  await run('数据库不回应', 'out-new', 'silent', { cloud: REAL, ever: true, wait: 11500 }, { 停: '没有回应' });
  await run('数据库报错', 'out-new', 'error', { cloud: REAL, ever: true }, { 停: 'unavailable' });
  await run('没拿到数据库，这台手机存上过', 'out-new', 'null', { cloud: REAL, ever: true }, { 停: '没有拿到网上的数据库' });
  await run('没拿到数据库，这台手机从没存上过', 'out-new', 'null', {}, { 开: base });

  // 存一条：写在自己的文档里，原来的文档不动；再打开读得回来
  const post = () => p.eval(`fetch('/api/review', {method: 'POST', body: JSON.stringify({t: Date.now(), d: ${JSON.stringify(day)}, item: ${JSON.stringify(picks[1])}, ok: true, ans: 'x', ms: 1000})}).then(r => r.status)`);
  await open('out-new', 'fresh', { cloud: REAL, ever: true });
  const s1 = await post(); await p.sleep(200);
  const a1 = await look(), cloud1 = JSON.parse(await p.eval(`localStorage.getItem('__fake.cloud')`)), k0 = Object.keys(REAL)[0];
  out.push({ 情况: '存一条', 过: s1 === 200 && a1.外网.length === 0 && a1.写了.length === 1 && a1.写了[0] !== k0 && JSON.stringify(cloud1[k0]) === JSON.stringify(REAL[k0]) && Object.keys(cloud1).length === 2 && a1.发件箱 === 0, 回应: s1, 写了: a1.写了 });
  await run('存完再打开（先给副本）', 'out-new', 'cacheFirst', { keep: true }, { 开: base + 2 });

  // 写不进：留在手机里，页面不报错；数据库好了以后补存
  await open('out-new', 'noWrite', { cloud: REAL, ever: true });
  const s2 = await post(); await p.sleep(300);
  const a2 = await look();
  out.push({ 情况: '写不进时存一条', 过: s2 === 200 && a2.外网.length === 0 && a2.写了.length === 0 && a2.发件箱 === 1, 回应: s2, 发件箱: a2.发件箱 });
  const r3 = await run('数据库好了再打开', 'out-new', 'fresh', { keep: true }, { 开: base + 2 });
  out.push({ 情况: '补存', 过: r3.写了.length === 1 && r3.发件箱 === 0, 写了: r3.写了 });

  return { 全过: out.every(r => r.过), 没过的: out.filter(r => !r.过), 各项: out.map(r => `${r.过 ? '过' : '没过'} ${r.情况}${r.做完 != null ? `（做完 ${r.做完}）` : ''}${r.原因 ? '（' + r.原因 + '）' : ''}`) };
};
