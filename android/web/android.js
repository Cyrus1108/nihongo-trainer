// 安卓 App 的接线。只放进安装包里的那一份页面，电脑上的页面不引它（照 tools/phone/phone.js 的办法，但页面本身不连网）。
// 页面原来向本机服务要三样：/api/state（题库、配置、进度）、/api/review（存一条作答）、/api/flag（存一条「这题有问题」），
// 加上同步的三个：/api/sync、/api/sync/login、/api/sync/now。同步由壳里的 Sync.java 做（联网、令牌、游标都在那边），这里只发起和等结果，
// 构建时没给 --sync 的安装包里状态是 {"on": false}，页面不出现那一行。
// 这里把这三样接到 App 自己的文件上（壳里的 Native，见 MainActivity.java 的 Bridge）：
//   题库和配置       读安装包里的 state.json
//   进度             App 自己的 reviews.jsonl：追加式，一行一条，写法和电脑上的一样（json.dumps 的样子、字段先后照 server.py 的 clean_review）
//   标记             App 自己的 flags.jsonl，同样只追加
// 规矩：
//   1. 文件里的先后就是到达的先后，原样交给页面，这里不排序、不去重（「晚到的记录」靠文件里的先后认，整理交给 Core.tidyLog）。
//   2. 安装包带来的电脑记录（seed-log.json）里，文件里还没有的，开机时按它原来的先后追加到文件末尾，就当它们是现在到的。
//      所以覆盖安装一个带着更新记录的安装包，只会补上没有的，不会改写、不会重复。
//   3. 写不进、读不到，回 503 并带上真正的原因（window.__android.last），页面原样印出来，不猜。
//   4. WebView 里没有浏览器语音（试装量过：'speechSynthesis' in window 是 false）。这里用安卓自带的语音（TextToSpeech）
//      补一个同名的 speechSynthesis，页面的代码不用改。日语语音用不了时，getVoices() 是空的，并在主界面写明原因。
(() => {
  'use strict';
  document.documentElement.lang = 'zh-Hans';
  const N = window.Native;
  const real = window.fetch.bind(window);
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  const DAY_MS = 86400000, T_MIN = Date.UTC(2020, 0, 1);
  const COUNTS = ['plays', 'slow', 'drill', 'place'];
  const FLAG_KINDS = ['answer', 'audio', 'unclear'];
  const report = {last: '', wrote: 0, failed: 0, seeded: 0, seedSkipped: 0, badLog: 0, badFlags: 0, tts: 'init'};   // 给核对用
  window.__android = report;
  const reply = (obj, status) => new Response(JSON.stringify(obj), {status: status || 200, headers: {'Content-Type': 'application/json; charset=utf-8'}});
  const fail = (msg, status) => { report.last = msg; return reply({error: msg}, status || 503); };
  const bad = msg => fail(msg, 400);

  // 和 Python 的 json.dumps(rec, ensure_ascii=False) 写出来的一样：键值之间「: 」，项之间「, 」，键的先后照传进来的
  const pyLine = o => '{' + Object.keys(o).map(k => JSON.stringify(k) + ': ' + JSON.stringify(o[k])).join(', ') + '}\n';
  const isNum = x => typeof x === 'number' && isFinite(x);
  const goodT = t => isNum(t) && t >= T_MIN && t <= Date.now() + DAY_MS;
  const keyOf = r => `${r.t}|${r.item}`;
  // 和 server.py 对齐的几样：is_day 要是真的日子；长度和截断按字（码位）算，不按 UTF-16 码元；有孤立代理字符的整条拒收（Python 存不成 UTF-8）
  const isDay = d => {
    if (typeof d !== 'string' || !DAY.test(d)) return false;
    const y = +d.slice(0, 4), m = +d.slice(5, 7), dd = +d.slice(8);
    if (y < 1) return false;
    const x = new Date(Date.UTC(2000, m - 1, dd)); x.setUTCFullYear(y);
    return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === dd;
  };
  const chars = str => Array.from(str);
  const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  const goodItem = x => typeof x === 'string' && x.length > 0 && chars(x).length <= 100;
  const noLone = rec => { for (const v of Object.values(rec)) if (typeof v === 'string' && LONE.test(v)) throw new Error('里面有存不成 UTF-8 的字符'); return rec; };

  // 照 server.py 的 clean_review：只收认识的字段，类型不对就拒收
  function cleanReview(b) {
    if (!b || typeof b !== 'object') throw new Error('不是对象');
    if (!goodItem(b.item)) throw new Error('item 不对');
    if (!isDay(b.d)) throw new Error('d 不对');
    if (typeof b.ok !== 'boolean') throw new Error('ok 不对');
    if (!goodT(b.t)) throw new Error('t 不对');
    const rec = {t: Math.trunc(b.t), d: b.d, item: b.item, ok: b.ok};
    if (typeof b.ans === 'string') rec.ans = chars(b.ans).slice(0, 200).join('');
    if (isNum(b.ms) && b.ms >= 0 && b.ms <= DAY_MS) rec.ms = Math.trunc(b.ms);
    for (const k of COUNTS) { const n = b[k]; if (Number.isInteger(n) && n >= 0 && n <= 999) rec[k] = n; }
    return noLone(rec);
  }
  function cleanFlag(b) {
    if (!b || typeof b !== 'object') throw new Error('不是对象');
    if (!goodItem(b.item)) throw new Error('item 不对');
    if (!isDay(b.d)) throw new Error('d 不对');
    if (!goodT(b.t)) throw new Error('t 不对');
    if (!FLAG_KINDS.includes(b.kind)) throw new Error('kind 不对');
    const rec = {t: Math.trunc(b.t), d: b.d, item: b.item, kind: b.kind};
    if (typeof b.ans === 'string') rec.ans = chars(b.ans).slice(0, 200).join('');
    return noLone(rec);
  }

  // 壳那一头：read 回 {ok, text} 或 {ok:false, error}；append 回空字符串表示写好了（已经 fsync），否则是原因
  function nativeRead(name) {
    if (!N) throw new Error('找不到 App 的存储接口（页面不是在安卓 App 里打开的）');
    const r = JSON.parse(N.read(name));
    if (!r.ok) throw new Error(`${name} 读不了：${r.error}`);
    return r.text;
  }
  function nativeAppend(name, text) {
    if (!N) throw new Error('找不到 App 的存储接口（页面不是在安卓 App 里打开的）');
    const err = N.append(name, text);
    if (err) throw new Error(`${name} 写不进：${err}`);
  }
  // 文件里没有的才追加：读、比、写在壳里同一把锁里做完（Activity 重建时新旧两个页面同时补种子，也只补一份）
  function nativeAppendMissing(name, text) {
    if (!N) throw new Error('找不到 App 的存储接口（页面不是在安卓 App 里打开的）');
    const r = JSON.parse(N.appendMissing(name, text));
    if (!r.ok) throw new Error(`${name} 写不进：${r.error}`);
    return r.added | 0;
  }
  // 逐行读，读不了的行跳过、记个数（和 server.py 一样逐行容错）。先后原样保留
  function parseLines(text, k) {
    const out = [];
    report[k] = 0;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try { const r = JSON.parse(line); if (r && typeof r === 'object') out.push(r); else report[k]++; } catch (e) { report[k]++; }
    }
    return out;
  }
  const getJson = async name => {
    let r;
    try { r = await real(name); } catch (e) { throw new Error(`安装包里的 ${name} 读不到（${e && e.message || e}）`); }
    if (!r.ok) throw new Error(`安装包里的 ${name} 读不到（${r.status}）`);
    try { return await r.json(); } catch (e) { throw new Error(`安装包里的 ${name} 坏了（${e && e.message || e}）`); }
  };

  /* ---------- 同步（壳里的 Sync.java 做，docs/同步的约定.md 12.1）：这里只发起、等结果、把状态交给页面 ---------- */
  // 令牌和游标都在壳里，这里拿不到；口令只在登录那一下经过，交给壳以后就不留
  const SYNC_WAIT = 5000;
  const hasSync = !!(N && typeof N.syncStatus === 'function');
  const sleep = ms => new Promise(res => setTimeout(res, ms));
  function syncStatus() {
    if (!hasSync) return {on: false};
    try { const s = JSON.parse(N.syncStatus()); return s && typeof s === 'object' ? s : {on: false}; } catch (e) { return {on: false}; }
  }
  // 等壳里那一轮做完，最多 ms 毫秒；没做完也照常往下走（那一轮在壳里接着做，结果下次显示）
  async function syncWait(ticket, ms) {
    if (!ticket || ticket === '0') return true;
    const end = Date.now() + ms;
    while (Date.now() < end) {
      try { if (N.syncDone(ticket)) return true; } catch (e) { return true; }
      await sleep(100);
    }
    return false;
  }
  function syncStart(kind) { if (!hasSync) return '0'; try { return String(N.syncStart(kind)); } catch (e) { return '0'; } }

  async function syncLogin(body) {
    // 和 server.py 一样先看一眼像不像
    const email = body && body.email, password = body && body.password;
    if (!(typeof email === 'string' && email.trim().length >= 3 && email.trim().length <= 254 && email.includes('@') && !/[\u0000-\u001f]/.test(email))) return bad('记录格式不对：邮箱不对');
    if (!(typeof password === 'string' && password.length > 0 && password.length <= 1024)) return bad('记录格式不对：口令不对');
    if (!syncStatus().on) return reply({error: '没开同步'}, 404);
    let lid, round;
    try { [lid, round] = String(N.syncLogin(email.trim(), password)).split('|'); } catch (e) { return reply({ok: false, error: '登录交不给 App', sync: syncStatus()}); }
    body.password = null;
    // 登录那一个请求最多 5 秒，再留一点。前面有一轮正在做（比如第一次把九百多条推上去）时，登录排在它后面，等不到就照实说
    const end = Date.now() + SYNC_WAIT + 2000;
    let res = '';
    while (Date.now() < end) { try { res = N.syncLoginResult(lid); } catch (e) { res = ''; } if (res) break; await sleep(100); }
    if (!res) return reply({ok: false, error: '登录排在正在做的那一轮同步后面，还没轮到。过一会儿看这一行登没登录上', sync: syncStatus()});
    let j; try { j = JSON.parse(res); } catch (e) { j = {ok: false, error: '登录的结果读不懂'}; }
    if (!j.ok) return reply({ok: false, error: j.error || '没登录上', sync: syncStatus()});
    await syncWait(round, SYNC_WAIT);   // 登录以后接着推、拉一轮，最多等 5 秒
    return reply({ok: true, error: null, sync: syncStatus()});
  }
  async function syncNow() {
    if (!syncStatus().on) return reply({error: '没开同步'}, 404);
    await syncWait(syncStart('full'), SYNC_WAIT);
    return reply({ok: true, error: null, sync: syncStatus()});
  }

  /* ---------- 内容是哪一版（壳里的 Content.java，docs/同步的约定.md 第 15 节）：写在同步那一行底下 ---------- */
  // 页面（app.js）不改：这里在 #syncLine 后面加一行小字，隔两秒照壳里说的更新一次。同步那一行不出现时它也不出现
  function contentText() {
    let c; try { c = JSON.parse(N.contentStatus()); } catch (e) { return ''; }
    const p2 = n => String(n).padStart(2, '0');
    const when = s => { const d = new Date(s); return isNaN(d) ? '' : `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())} 发布`; };
    const parts = [c.seq > 0 ? `内容 · 第 ${c.seq} 版（${when(c.published)}）` : '内容 · 安装包自带'];
    if (c.pendingSeq > c.seq) parts.push(`有新版本（第 ${c.pendingSeq} 版），下次打开换上`);
    if (c.needSeq > Math.max(c.seq, c.pendingSeq)) parts.push(`第 ${c.needSeq} 版要重新安装 App 才能用（要求 App 至少是第 ${c.needMin} 版，这个是第 ${c.shell} 版）`);
    if (c.error) parts.push(c.error);
    if (c.note) parts.push(c.note);
    return parts.join(' · ');
  }
  if (N && typeof N.contentStatus === 'function') setInterval(() => {
    const line = document.getElementById('syncLine');
    if (!line) return;
    let el = document.getElementById('contentLine');
    if (!el) { el = document.createElement('p'); el.id = 'contentLine'; el.className = 'k'; el.style.margin = '4px 0 0'; line.insertAdjacentElement('afterend', el); }
    const t = contentText();
    if (el.textContent !== t) el.textContent = t;
    report.content = t;
  }, 2000);

  async function state() {
    const [base, seed] = await Promise.all([getJson('state.json'), getJson('seed-log.json')]);
    // 安装包带来的电脑记录，文件里没有的按原来的先后补到末尾（壳里一步做完），再读文件
    const have = new Set(parseLines(nativeRead('reviews.jsonl'), 'badLog').map(keyOf));
    const add = [];
    report.seedSkipped = 0;
    for (const r of Array.isArray(seed) ? seed : []) {
      let c; try { c = cleanReview(r); } catch (e) { report.seedSkipped++; continue; }
      const k = keyOf(c); if (have.has(k)) continue; have.add(k); add.push(c);
    }
    if (add.length) report.seeded += nativeAppendMissing('reviews.jsonl', add.map(pyLine).join(''));
    // 出今天的课表之前先对一次：离上一轮超过 60 秒（或者打开 App 时那一轮还在做）就等它，最多 5 秒。拉下来的已经追加进文件
    report.syncWaited = await syncWait(syncStart('before'), SYNC_WAIT);
    const log = parseLines(nativeRead('reviews.jsonl'), 'badLog');
    const flags = parseLines(nativeRead('flags.jsonl'), 'badFlags');
    const errs = [];
    if (report.badLog) errs.push(`记录文件里有 ${report.badLog} 行读不了，没算进去（文件没动）。`);
    if (report.badFlags) errs.push(`标记文件里有 ${report.badFlags} 行读不了，没算进去（文件没动）。`);
    if (report.seedSkipped) errs.push(`安装包带来的电脑记录里有 ${report.seedSkipped} 条收不了（日期或时间不对，比如手机的时钟和记录差得很远），没补进去。`);
    await ttsSettled;
    const notes = [];
    if (report.tts === 'timeout') notes.push(SLOW_NOTE);
    else if (report.tts !== 'ok') notes.push(failNote());
    return Object.assign({}, base, {
      log, flags, errors: [], progressDir: '这台手机的 App 里', testMode: !!base.testMode, sync: syncStatus(),
      backup: {dir: null, last: null,
        error: errs.join(' ') || null,
        mirror: null, mirrorLast: null, mirrorError: notes.join(' ') || null},
    });
  }

  function review(body) {
    let rec;
    try { rec = cleanReview(body); } catch (e) { return bad('记录格式不对：' + e.message); }
    try { nativeAppend('reviews.jsonl', pyLine(rec)); report.wrote++; return reply({ok: true}); }
    catch (e) { report.failed++; return fail(String(e && e.message || e)); }
  }
  function flag(body) {
    let rec;
    try { rec = cleanFlag(body); } catch (e) { return bad('标记格式不对：' + e.message); }
    try { nativeAppend('flags.jsonl', pyLine(rec)); return reply({ok: true}); }
    catch (e) { return fail(String(e && e.message || e)); }
  }

  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const body = () => { try { return JSON.parse((init && init.body) || 'null'); } catch (e) { return null; } };
    try {
      if (path === '/api/state') return state().then(s => reply(s), e => fail(String(e && e.message || e)));
      if (path === '/api/review') return Promise.resolve(review(body()));
      if (path === '/api/flag') return Promise.resolve(flag(body()));
      if (path === '/api/sync') return Promise.resolve(reply(syncStatus()));
      if (path === '/api/sync/login') { const b = body(); if (init) init.body = null; return syncLogin(b); }
      if (path === '/api/sync/now') return syncNow();
    } catch (e) { return Promise.resolve(fail(String(e && e.message || e))); }
    return real(input, init);
  };

  /* ---------- 切到别的 App 时停声音：壳的 onPause 调 window.__androidPause ---------- */
  // 页面的声音多半是 new Audio() 出来的，不在 DOM 里，所以在 play() 上记下正在放的，停了、放完就划掉
  const playing = new Set();
  const play0 = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    playing.add(this);
    const drop = () => playing.delete(this);
    this.addEventListener('pause', drop, {once: true}); this.addEventListener('ended', drop, {once: true});
    return play0.apply(this, arguments);
  };
  // 停下以后补一个 ended：页面答完要等录音放完才跳题，只停不报，回来时会一直等
  window.__androidPause = () => { for (const a of [...playing]) { try { a.pause(); a.dispatchEvent(new Event('ended')); } catch (e) {} } playing.clear(); };

  /* ---------- 语音：安卓自带的 TextToSpeech 装成 speechSynthesis ---------- */
  const SLOW_NOTE = '手机上的日语语音开机时还没准备好，准备好以后没录音的单词读法才会念出来。';
  const failNote = () => `没录音的单词读法答完不念：${report.ttsWhy || report.tts}。录好的听力、台词和音效照常。`;
  let ttsDone;
  const ttsSettled = new Promise(res => { ttsDone = res; });
  setTimeout(() => { if (report.tts === 'init') { report.tts = 'timeout'; } ttsDone(); }, 4000);
  // 哪天 WebView 自己带上了浏览器语音也不用它：页面专挑名字带 Natural、Online、Google 的，正是要联网的那种。一律走安卓那条路（只用离线的）
  const define = (k, v) => { try { Object.defineProperty(window, k, {value: v, configurable: true, writable: true}); } catch (e) { try { window[k] = v; } catch (x) {} } };
  if (!N || typeof N.ttsInfo !== 'function') {
    report.tts = 'none'; report.ttsWhy = '找不到 App 的语音接口';
    ttsDone(); return;
  }
  // 编号带上这一页的随机串：页面重载（过半夜、Activity 重建）以后，壳里还排着的旧句子报「念完」，不会对到新页面里同号的那一句
  const SID = Math.random().toString(36).slice(2, 10) || 'x';
  try { N.ttsStop(); } catch (e) {}   // 上一页没念完的先清掉

  const listeners = new Set();
  const pending = new Map();
  let voices = [], seq = 0;
  function fire(u, kind) { const f = u && u['on' + kind]; if (typeof f === 'function') { try { f.call(u, {type: kind, utterance: u}); } catch (e) {} } }
  // 壳在语音引擎准备好（或失败）时、每句念完或出错时调这里
  window.__androidTts = {
    ready() {
      let info; try { info = JSON.parse(N.ttsInfo()); } catch (e) { info = {status: 'fail', why: String(e)}; }
      report.tts = info.status; report.ttsWhy = info.why || ''; report.ttsEngine = info.engine || '';
      voices = info.status === 'ok' ? [{name: '安卓 ' + (info.voice || info.engine || ''), lang: 'ja-JP', voiceURI: 'android-ja', localService: true, default: true}] : [];
      for (const f of [...listeners]) { try { f({type: 'voiceschanged'}); } catch (e) {} }
      // 开机时等不及、主界面上已经写了「还没准备好」：现在有了结果，把那一句换成真的（好了就去掉，坏了写原因）
      // 页面可能还没把说明写上去（开机还在算课表），过一会儿再看两次
      const fixNote = () => {
        const el = document.getElementById('note');
        if (!el || !el.textContent.includes(SLOW_NOTE)) return;
        el.textContent = el.textContent.replace(SLOW_NOTE, info.status === 'ok' ? '' : failNote()).trim();
        el.hidden = !el.textContent;
      };
      fixNote(); setTimeout(fixNote, 2000); setTimeout(fixNote, 8000);
      ttsDone();
    },
    ev(id, kind) {
      const u = pending.get(id); if (!u) return;
      if (kind === 'start') return fire(u, 'start');
      pending.delete(id);
      fire(u, kind === 'end' ? 'end' : 'error');
    },
  };
  class Utterance {
    constructor(text) { this.text = String(text == null ? '' : text); this.lang = ''; this.voice = null; this.rate = 1; this.pitch = 1; this.volume = 1; this.onend = this.onerror = this.onstart = null; }
  }
  define('SpeechSynthesisUtterance', Utterance);
  define('speechSynthesis', {
    getVoices: () => voices.slice(),
    addEventListener(t, f, o) {
      if (t !== 'voiceschanged' || typeof f !== 'function') return;
      if (o && o.once) { const g = e => { listeners.delete(g); f(e); }; listeners.add(g); } else listeners.add(f);
    },
    removeEventListener(t, f) { listeners.delete(f); },
    speak(u) {
      if (!(u instanceof Utterance)) return;
      const id = SID + '_' + (++seq);
      pending.set(id, u);
      let ok = false;
      try { ok = !!N.ttsSpeak(id, u.text, +u.rate || 1, Math.max(0, Math.min(1, +u.volume || 0))); } catch (e) { ok = false; }
      if (!ok) { pending.delete(id); setTimeout(() => fire(u, 'error'), 0); }
    },
    cancel() { pending.clear(); try { N.ttsStop(); } catch (e) {} },   // 和浏览器一样，被取消的不再报念完
    pause() {}, resume() {},
    get speaking() { return pending.size > 0; },
    get pending() { return pending.size > 0; },
  });
  try { if (N.ttsInfo && JSON.parse(N.ttsInfo()).status !== 'init') window.__androidTts.ready(); } catch (e) {}
})();
