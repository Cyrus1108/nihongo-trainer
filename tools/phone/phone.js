// 手机版的接线。只在发布到 claude.ai 的那一份里用，电脑上的页面不引它。
// 页面原来向本机服务要三样：/api/state（题库、配置、进度）、/api/review（存一条作答）、/api/flag（存一条「这题有问题」）。
// 这里把这三样接到别处：
//   题库和配置       读一起发布的 state.json
//   电脑上的进度     读一起发布的 seed-log.json（发布那一刻电脑上记录的副本）
//   手机上答的       存进这个网页自带的数据库（claude.ai 的 db，规则设成只有主人能读写）
// 规矩：
//   1. 每次打开页面只写自己的文档（log/<日期>_<这次打开的随机串>），别的文档只读不写。两个地方同时开着也不会互相盖掉。
//   2. 读不到网上的进度（超时、出错、只拿到上次留下的副本）就不给状态，页面停在说明上，不拿残缺的记录排课表。
//      停下来的原因记在 window.__phone.last，页面把它原样印出来，不猜「可能是网络不好」。
//   3. 每条作答先记在这台手机的浏览器里（发件箱），确认存进数据库以后才划掉；下次打开会把没存上的补存。
//   4. 数据库根本用不了（比如没登录）：这台手机从没存上过才允许只存本机，并在页面上写明；存上过就不开课表，免得两边对不上。
(() => {
  'use strict';
  document.documentElement.lang = 'zh-Hans';
  const real = window.fetch.bind(window);
  const OUT = 'phone.outbox.v1', EVER = 'phone.everStored.v1';
  const READ_MS = 10000, WRITE_MS = 8000, DOC_MAX = 900;   // 一份文档最多放 900 条（数据库一份文档上限 256KB）
  const KEEP = ['t', 'd', 'item', 'ok', 'ans', 'ms', 'plays', 'slow', 'drill', 'place'];   // 和 server.py 的 clean_review 收的字段一样
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  const keyOf = r => `${r.t}|${r.item}`;
  const sid = Math.random().toString(36).slice(2, 10) || 'x';
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };
  const valid = r => !!r && typeof r === 'object' && typeof r.item === 'string' && DAY.test(String(r.d)) && typeof r.t === 'number';
  const clean = r => { const o = {}; for (const k of KEEP) if (r[k] !== undefined && r[k] !== null) o[k] = r[k]; return o; };
  const within = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + '超过 ' + ms / 1000 + ' 秒没有回应')), ms))]);
  const reply = (obj, status) => new Response(JSON.stringify(obj), {status: status || 200, headers: {'Content-Type': 'application/json; charset=utf-8'}});
  const getJson = async name => { const r = await real(name); if (!r.ok) throw new Error(`${name} 读不到（${r.status}）`); return r.json(); };

  let outbox = ls.get(OUT, []); if (!Array.isArray(outbox)) outbox = [];
  outbox = outbox.filter(valid);
  let db = null, mode = 'none';          // 'cloud' 存网上；'local' 只存这台手机
  const stored = new Set();              // 确认已经在数据库里的记录
  const mine = new Map();                // 这次打开自己写的文档：id -> {kind, d, recs, writing, dirty}
  const report = {mode, sid, wrote: 0, failed: 0, last: ''};   // 给核对用：window.__phone
  window.__phone = report;

  // 这条记录该进这次打开的哪一份文档（同一天满了就开下一份）
  function docFor(kind, d) {
    for (let n = 0; ; n++) {
      const id = `${d}_${sid}${n ? '_' + n : ''}`, key = kind + '/' + id;
      let m = mine.get(key);
      if (!m) { m = {kind, id, d, recs: [], writing: null, dirty: false}; mine.set(key, m); }
      if (m.recs.length < DOC_MAX) return m;
    }
  }
  // 把一份文档存上去。同一份一次只写一趟，写的时候又来了新的，就等这一趟完了再写一趟
  function push(m) {
    if (m.writing) { m.dirty = true; return m.writing; }
    m.writing = (async () => {
      do {
        m.dirty = false;
        const recs = m.recs.slice();
        await within(db.doc(`${m.kind}/${m.id}`).set({d: m.d, recs}), WRITE_MS, '存进度');
        if (m.kind === 'log') {
          for (const r of recs) stored.add(keyOf(r));
          outbox = outbox.filter(r => !stored.has(keyOf(r))); ls.set(OUT, outbox);
          ls.set(EVER, true);
        }
        report.wrote++;
      } while (m.dirty);
    })().finally(() => { m.writing = null; });
    return m.writing;
  }

  // 读一个集合里所有的记录，只认网上确认过的那一份（fromCache 是 false）。
  // 两条路一起问：读一次（get）和监听（onSnapshot）。再次打开时数据库可能先交回上次留下的副本，
  // 读一次的那条路就只有这份副本，监听的那条路随后才收到确认过的。哪条路先拿到确认过的就用哪份，然后退订。
  // 交回来的记录是冻结的，不能往上面加东西，所以抄一份再用。
  // 两条路互不连累：读一次的那条路 2026-11-14 在他手机上跑通过，监听那条路没在真的页面里跑过。
  // 监听用不了或报错，只要读一次交回确认过的，照样算读到；两条路都没指望了，或者等满时间，才算读不到。
  function readAll(kind) {
    return new Promise((resolve, reject) => {
      let stop = null, done = false, cached = false, subDead = '', getErr = '', getOver = false;
      const say = e => String(e && (e.code || e.message) || e);
      const end = (fn, v) => { if (done) return; done = true; clearTimeout(timer); try { if (typeof stop === 'function') stop(); } catch (e) {} fn(v); };
      const giveUp = () => { if (!done && subDead && getOver) end(reject, new Error(subDead + (getErr ? `，读一次也报错（${getErr}）` : cached ? '，读一次只交回上次留下的副本' : ''))); };
      const take = snap => {
        if (done) return;
        try {
          if (snap.metadata && snap.metadata.fromCache) { cached = true; return; }
          if (snap.size >= 1000) return end(reject, new Error('网上的记录分得太散了，要先整理'));
          const out = [];
          for (const doc of snap.docs) { const b = doc.data() || {}; for (const r of Array.isArray(b.recs) ? b.recs : []) if (r && typeof r === 'object') out.push(Object.assign({}, r)); }
          end(resolve, out);
        } catch (e) { end(reject, e); }
      };
      const timer = setTimeout(() => end(reject, new Error((cached ? `数据库 ${READ_MS / 1000} 秒里只交回上次留下的副本，网上的那一份没到` : `数据库 ${READ_MS / 1000} 秒没有回应`) + (getErr ? `（读一次时报错：${getErr}）` : ''))), READ_MS);
      let q;
      try { q = db.collection(kind).limit(1000); } catch (e) { return end(reject, e); }
      try {
        stop = q.onSnapshot(take, e => { subDead = `数据库报错（${say(e)}）`; giveUp(); });
        if (done && typeof stop === 'function') stop();   // 回调比退订的把手先到，在这里补退订
      } catch (e) { subDead = `数据库的监听用不了（${say(e)}）`; }
      Promise.resolve().then(() => q.get()).then(take, e => { getErr = say(e); }).then(() => { getOver = true; giveUp(); });
    });
  }

  async function state() {
    const [base, seed] = await Promise.all([getJson('state.json'), getJson('seed-log.json')]);
    let cloud = [], flags = [], note = null;
    db = window.claude && typeof window.claude.use === 'function' ? await window.claude.use('db').catch(() => null) : null;
    if (db) {
      cloud = (await readAll('log')).filter(valid);
      try { flags = (await readAll('flags')).filter(r => r && typeof r.item === 'string' && DAY.test(String(r.d))); } catch (e) { flags = []; }
      for (const r of cloud) stored.add(keyOf(r));
      mode = 'cloud';
      // 上次没存上的，放进这次的文档补存。存不上也不拦着开课表：它们还在发件箱里，下一条作答会连它们一起再存
      outbox = outbox.filter(r => !stored.has(keyOf(r))); ls.set(OUT, outbox);
      const touched = new Set();
      for (const r of outbox) { const m = docFor('log', r.d); m.recs.push(r); touched.add(m); }
      for (const m of touched) push(m).catch(e => { report.failed++; report.last = String(e && e.message || e); });
    } else {
      if (ls.get(EVER, false)) throw new Error('这次打开，页面没有拿到网上的数据库');
      mode = 'local';
      note = '进度现在只存在这台手机的浏览器里，没有存到网上。多半是没登录 claude.ai，登录后重新打开就会补存。';
    }
    report.mode = mode;
    const seen = new Set(), all = [];
    for (const r of seed.concat(cloud, outbox)) { if (!valid(r)) continue; const k = keyOf(r); if (seen.has(k)) continue; seen.add(k); all.push(r); }
    // 按时间排，同一时刻的保持原来的先后。先后记在旁边，不写到记录上
    const log = all.map((r, i) => [r, i]).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(x => x[0]);
    return Object.assign({}, base, {
      log, flags, errors: [], progressDir: mode === 'cloud' ? 'claude.ai' : '这台手机', testMode: false,
      backup: {dir: null, last: null, error: null, mirror: null, mirrorLast: null, mirrorError: note},
    });
  }

  async function review(body) {
    const rec = clean(body);
    if (!valid(rec) || typeof rec.ok !== 'boolean') return reply({error: '记录格式不对'}, 400);
    outbox.push(rec);
    const kept = ls.set(OUT, outbox);
    if (mode === 'cloud') {
      const m = docFor('log', rec.d); m.recs.push(rec);
      try { await push(m); }
      catch (e) {
        report.failed++; report.last = String(e && e.message || e);
        if (!kept) { outbox = outbox.filter(r => r !== rec); m.recs = m.recs.filter(r => r !== rec); return reply({error: '没存上：' + report.last}, 503); }
      }
      return reply({ok: true});
    }
    return kept ? reply({ok: true}) : reply({error: '这台手机的浏览器存不了东西'}, 503);
  }

  async function flag(body) {
    if (!body || typeof body.item !== 'string' || !DAY.test(String(body.d))) return reply({error: '标记格式不对'}, 400);
    if (mode !== 'cloud') return reply({error: '现在没有连上网上的数据库，标记存不了'}, 503);
    const m = docFor('flags', body.d); m.recs.push(body);
    try { await push(m); return reply({ok: true}); }
    catch (e) { m.recs = m.recs.filter(r => r !== body); return reply({error: '没存上'}, 503); }
  }

  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const body = () => { try { return JSON.parse((init && init.body) || 'null'); } catch (e) { return null; } };
    if (path === '/api/state') return state().then(s => reply(s), e => { report.last = String(e && e.message || e); return reply({error: report.last}, 503); });
    if (path === '/api/review') return review(body());
    if (path === '/api/flag') return flag(body());
    return real(input, init);
  };
})();
