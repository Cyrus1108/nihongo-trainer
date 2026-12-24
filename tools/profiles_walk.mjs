// 学习者档案（CYR-96）的浏览器端到端走查：
// 覆盖单人旧设置迁移、访客登录明确选择（默认 new 不自动并入 / 继续当访客 / adopt / elsewhere）、
// 退出同步与锁定边界说明、A→B→A 切换与存储隔离、番茄钟安全停表与 closedAt 结算、
// 同浏览器双标签页失效清空与暂存作答并回、多档案选择页、五主题与 390px 窄屏/150% 缩放无溢出，
// 以及可选的恢复页（PW_RECOVERY_URL）和旧服务兼容（PW_LEGACY_URL）。
//
// 用法（服务须用新建临时 --data、--no-open、端口 18918 启动，页面地址带 ?fakevoice）：
//   node <cdp.mjs> tools/profiles_walk.mjs <输出文件夹> "http://127.0.0.1:18918/?fakevoice"
// 可选环境变量：
//   PW_EA / PW_PA / PW_EB / PW_PB / PW_EC / PW_PC   本机 FakeSupabase 合成账号
//   PW_RECOVERY_URL                 指向索引损坏临时服务的 /?fakevoice（验证 503 恢复页）
//   PW_LEGACY_URL                   指向无档案字段旧服务模拟的 /?fakevoice（验证旧服务/手机兼容）
//   PW_READONLY_URL                 指向 profiles.json 只读临时服务的 /?fakevoice（验证 500 索引写不进时原档案与番茄钟可用）
export default async (p) => {
  await p.send('Emulation.setFocusEmulationEnabled', {enabled: true});
  const env = process.env;
  const EA = env.PW_EA || '', PA = env.PW_PA || '', EB = env.PW_EB || '', PB = env.PW_PB || '';
  const EC = env.PW_EC || '', PC = env.PW_PC || '';
  const REC_URL = env.PW_RECOVERY_URL || '';
  const LEG_URL = env.PW_LEGACY_URL || '';
  const RO_URL = env.PW_READONLY_URL || '';
  const checks = {};
  const ok = (name, cond, info) => { checks[name] = info === undefined ? !!cond : {ok: !!cond, info}; console.log(`[walk] ${cond ? 'PASS' : 'FAIL'} ${name}${cond || info === undefined ? '' : ` ${JSON.stringify(info)}`}`); };
  const ev = s => p.eval(s);
  const waitFor = async (expr, ms = 15000) => {
    for (let t = 0; t < ms; t += 150) {
      try { if (await ev(expr)) return true; } catch (e) {}
      await p.sleep(150);
    }
    return false;
  };
  const waitHome = () => waitFor(`typeof window.__cur === 'function' && window.__cur().view === 'home' && !document.getElementById('go').disabled`);
  const waitChooser = () => waitFor(`!document.getElementById('vProfiles').hidden && !document.getElementById('profList').hidden`);
  const overflow = () => ev(`[document.body.scrollWidth - document.body.clientWidth, document.documentElement.scrollWidth - innerWidth]`);
  const answerOneAndHome = async () => {
    await p.click('#go');
    await waitFor(`window.__cur && window.__cur().view === 'play' && !!window.__cur().id && !document.querySelector('.opt.ok, .opt.no, #inBox.ok, #inBox.no')`, 15000);
    await p.sleep(1700);
    const qid = await ev(`(() => { const c = window.__cur(); if (!c || !c.id) return ''; if (c.type === 'choice') { const b = [...document.querySelectorAll('.opt')].find(x => x.dataset.v === c.answer); b.click(); return c.id; } const i = document.getElementById('inBox'); i.focus(); i.value = c.accept || c.answer; document.getElementById('inForm').requestSubmit(); return c.id; })()`);
    await p.sleep(1200);
    await p.click('#back');
    await waitHome();
    return qid;
  };

  // 1. 预置旧单人未加前缀的设置与设备级主题，核对首次打开 legacy 档案时复制迁移且保留原键
  await p.goto(p.url);
  await waitHome();
  const baseState = await ev(`fetch('/api/state').then(r => r.json())`);
  const pa = baseState.profile && baseState.profile.id;
  const today = await ev(`Core.localDay(new Date())`);
  await ev(`(() => {
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem('theme', 'kaifu');
    localStorage.setItem('dayMin', JSON.stringify({d: ${JSON.stringify(today)}, m: 30}));
    localStorage.setItem('customSel', JSON.stringify({scope: 'all', skill: 'grammar', len: '20'}));
    localStorage.setItem('verbTableOptions', JSON.stringify({forms: ['masu', 'te'], classes: ['u', 'ru'], gaps: 'all'}));
    localStorage.setItem('kanaTableOptions', JSON.stringify({script: 'kata', mode: 'cover', amount: 'few'}));
    localStorage.setItem('pomoSettings', JSON.stringify({work: 1, short: 1, long: 1, immersive: false}));
    sessionStorage.setItem('extra', JSON.stringify({d: ${JSON.stringify(today)}, n: 60}));
  })()`);
  await p.goto(p.url);
  await waitHome();
  await p.sleep(400);
  const mig = await ev(`(() => {
    const pid = ${JSON.stringify(pa)};
    return {
      profBtnShown: !document.getElementById('profBtn').hidden,
      profNow: document.getElementById('profNow').textContent,
      profTag: document.getElementById('profTag').textContent,
      pomoShown: !document.getElementById('pomoOpen').hidden,
      pDayMin: localStorage.getItem('p.' + pid + '.dayMin'),
      oldDayMin: localStorage.getItem('dayMin'),
      pVerb: localStorage.getItem('p.' + pid + '.verbTableOptions'),
      pKana: localStorage.getItem('p.' + pid + '.kanaTableOptions'),
      pPomo: localStorage.getItem('p.' + pid + '.pomoSettings'),
      pExtra: sessionStorage.getItem('p.' + pid + '.extra'),
      pTheme: localStorage.getItem('p.' + pid + '.theme'),
      devTheme: localStorage.getItem('theme'),
      day30Pressed: document.querySelector('#hTimeList [data-m="30"]').getAttribute('aria-pressed'),
      err: document.body.dataset.err || '',
    };
  })()`);
  ok('旧单人设置迁移与设备级主题：legacy 档案复制旧键、原键留存、主题不加前缀、默认自由学习',
    mig.profBtnShown && mig.profNow === '本机档案' && mig.profTag === '访客' && mig.pomoShown &&
    mig.pDayMin === mig.oldDayMin && !!mig.pVerb && !!mig.pKana && !!mig.pPomo && !!mig.pExtra &&
    mig.pTheme === null && mig.devTheme === 'kaifu' && mig.day30Pressed === 'true' && !mig.err, mig);
  await p.shot('01-home-single-kaifu');

  // 2. 访客有记录后登录：默认保留访客并新建（不自动并入）、继续当访客、new 新建登录、退出同步、elsewhere、adopt
  const qA1 = await answerOneAndHome();
  ok('访客 A 答完 1 题', !!qA1, qA1);

  let pb = '', pc = '';
  if (EA && PA && EB && PB) {
    await p.click('#syncLine');
    await p.sleep(250);
    const guestUI = await ev(`({
      choiceShown: !document.getElementById('syncChoice').hidden,
      newChecked: document.getElementById('syncChoiceNew').checked,
      adoptChecked: document.getElementById('syncChoiceAdopt').checked,
      adoptWarn: document.getElementById('syncChoice').textContent.includes('撤不回'),
      noLockNote: document.getElementById('syncNote').textContent.includes('不提供锁定或保密'),
      logoutHidden: document.getElementById('syncLogout').hidden,
    })`);
    ok('访客首次登录前明确选择：默认保留访客新建、不默认并入、标明并入不可撤回与无锁定保密',
      guestUI.choiceShown && guestUI.newChecked && !guestUI.adoptChecked && guestUI.adoptWarn && guestUI.noLockNote && guestUI.logoutHidden, guestUI);
    await p.shot('02-guest-login-choice');

    // 继续当访客
    await p.click('#syncKeepGuest');
    await p.sleep(200);
    ok('点「继续当访客」收起表单、留在访客档案', await ev(`document.getElementById('syncForm').hidden && document.getElementById('profTag').textContent === '访客'`));

    // 默认 choice=new 用账号 B 登录
    await p.click('#syncLine'); await p.sleep(200);
    const guestProfileCountBefore = await ev(`fetch('/api/profiles').then(r => r.json()).then(j => j.profiles.length)`);
    await ev(`(() => {
      document.getElementById('syncEmail').value = ${JSON.stringify(EB)};
      document.getElementById('syncPass').value = ${JSON.stringify(PB)};
      document.getElementById('syncNewName').value = '学习者B';
    })()`);

    // 新建登录请求断网后仍留在原访客档案；随后 review 持续失败且原档案 stash 写满，必须保住内存作答并留在原页。
    const beforeGuestFailure = await ev(`fetch('/api/state').then(r => r.json())`);
    await ev(`(() => {
      window.__loginFailCount = 0;
      window.__reviewOffline = false;
      window.__stashFull = false;
      window.__walkFetch = window.fetch.bind(window);
      window.fetch = (u, o) => {
        const url = String(u);
        if (url.includes('/api/sync/login')) { window.__loginFailCount++; return Promise.reject(new TypeError('Failed to fetch')); }
        if (url.includes('/api/review') && window.__reviewOffline) return Promise.resolve(new Response(JSON.stringify({error: '测试断网'}), {status: 503, headers: {'Content-Type': 'application/json'}}));
        return window.__walkFetch(u, o);
      };
      const origSet = Storage.prototype.setItem;
      const stashKey = 'p.' + ${JSON.stringify(pa)} + '.stash';
      Storage.prototype.setItem = function(k, v) {
        if (this === window.localStorage && k === stashKey && window.__stashFull) throw new DOMException('测试存储已满', 'QuotaExceededError');
        return origSet.call(this, k, v);
      };
    })()`);
    await p.click('#syncGo');
    await waitFor(`document.getElementById('syncMsg').textContent.includes('Failed to fetch')`, 5000);
    const loginOffline = await ev(`(async () => {
      const s = await window.__walkFetch('/api/state').then(r => r.json());
      return {msg: document.getElementById('syncMsg').textContent, id: s.profile && s.profile.id, name: document.getElementById('profNow').textContent, n: window.__loginFailCount};
    })()`);
    // 登录失败后在同一原档案答题，故意让 review 网络失败，再令原档案的 stash 写入触发配额错误。
    const pendingItem = await ev(`(async () => {
      window.__reviewOffline = true;
      window.__stashFull = true;
      document.getElementById('syncForm').hidden = true;
      document.getElementById('go').click();
      for (let i = 0; i < 100; i++) { await new Promise(r => setTimeout(r, 150)); const c = window.__cur && window.__cur(); if (c && c.view === 'play' && c.id) break; }
      await new Promise(r => setTimeout(r, 1600));
      const c = window.__cur();
      if (c.type === 'choice') [...document.querySelectorAll('.opt')].find(x => x.dataset.v === c.answer).click();
      else { const inp = document.getElementById('inBox'); inp.focus(); inp.value = c.accept || c.answer; document.getElementById('inForm').requestSubmit(); }
      await new Promise(r => setTimeout(r, 350));
      return c.id;
    })()`);
    await ev(`(() => {
      document.getElementById('syncForm').hidden = false;
      document.getElementById('syncEmail').value = ${JSON.stringify(EB)};
      document.getElementById('syncPass').value = ${JSON.stringify(PB)};
      document.getElementById('syncNewName').value = '学习者B';
    })()`);
    await p.click('#syncGo');
    await waitFor(`document.getElementById('syncMsg').textContent.includes('未能暂存')`, 10000);
    const guestFailObs = await ev(`(async () => {
      const s = await window.__walkFetch('/api/state').then(r => r.json());
      const u = new Event('beforeunload', {cancelable: true});
      const left = window.dispatchEvent(u);
      return {
        profile: s.profile && s.profile.id, name: document.getElementById('profNow').textContent,
        countShown: document.getElementById('syncMsg').textContent, stillOnPage: !document.getElementById('syncForm').hidden,
        notSavedToDisk: !s.log.some(r => r.item === ${JSON.stringify(pendingItem)}), stashRaw: localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.stash'),
        loginCalls: window.__loginFailCount, leaveBlocked: !left, pendingCount: window.__pendingCount(),
      };
    })()`);
    ok('访客 choice=new：断网与原档案暂存写满时保留身份和未存作答、阻止离页且不误报/不切档/不发登录请求',
      loginOffline.id === pa && loginOffline.n === 1 && guestFailObs.profile === pa && guestFailObs.name === '本机档案' &&
      guestFailObs.countShown.includes('1 条') && guestFailObs.countShown.includes('保留本页') && guestFailObs.countShown.includes('未能暂存') &&
      guestFailObs.stillOnPage && guestFailObs.notSavedToDisk && guestFailObs.stashRaw === null && guestFailObs.loginCalls === 1 && guestFailObs.leaveBlocked && guestFailObs.pendingCount === 1,
      {loginOffline, pendingItem, guestFailObs, previousLogCount: beforeGuestFailure.log.length});
    // 恢复页面请求与原档案存储后重试同一提交；作答只落进访客原档案一次，再创建一个空的新档案。
    await ev(`(() => {
      window.__reviewOffline = false; window.__stashFull = false; window.fetch = window.__walkFetch;
      document.getElementById('syncEmail').value = ${JSON.stringify(EB)};
      document.getElementById('syncPass').value = ${JSON.stringify(PB)};
      document.getElementById('syncNewName').value = '学习者B';
    })()`);
    await p.click('#syncGo');
    await waitFor(`document.getElementById('profNow') && document.getElementById('profNow').textContent === '学习者B' && typeof window.__cur === 'function'`, 15000);
    await p.sleep(500);
    const stB = await ev(`fetch('/api/state').then(r => r.json())`);
    const profileCountAfterNew = await ev(`fetch('/api/profiles').then(r => r.json()).then(j => j.profiles.length)`);
    pb = stB.profile && stB.profile.id;
    const bCheck = await ev(`({
      now: document.getElementById('profNow').textContent,
      tag: document.getElementById('profTag').textContent,
      dayAll: document.querySelector('#hTimeList [data-m="0"]').getAttribute('aria-pressed'),
      theme: localStorage.getItem('theme'),
      pomoPhase: document.getElementById('pomoOpen').dataset.phase,
    })`);
    ok('访客选默认新建并用账号 B 登录：切到空白「学习者B」、不含访客 A 记录、设置独立、主题保留设备级',
      !!pb && pb !== pa && stB.log.length === 0 && profileCountAfterNew === guestProfileCountBefore + 1 && stB.profile.kind === 'known' && bCheck.now === '学习者B' &&
      bCheck.tag === '已绑定账号' && bCheck.dayAll === 'true' && bCheck.theme === 'kaifu' && bCheck.pomoPhase === 'idle',
      {pb, logLen: stB.log.length, guestProfileCountBefore, profileCountAfterNew, bCheck});

    // B 答 1 题并退出同步
    const qB1 = await answerOneAndHome();
    await p.click('#syncLine'); await p.sleep(250);
    const hasLogout = await ev(`!document.getElementById('syncLogout').hidden`);
    await p.click('#syncLogout');
    await waitFor(`document.getElementById('syncLine').textContent.includes('已经退出同步') || document.getElementById('syncLine').textContent.includes('没登录')`, 10000);
    const lo = await ev(`({
      line: document.getElementById('syncLine').textContent,
      msg: document.getElementById('syncMsg').textContent,
      logoutHidden: document.getElementById('syncLogout').hidden,
    })`);
    const stBAfterLo = await ev(`fetch('/api/state').then(r => r.json())`);
    ok('退出同步：断开云端同步、明确区别于锁定保密、本机记录保留',
      hasLogout && (lo.line.includes('已经退出同步') || lo.line.includes('没登录')) && lo.msg.includes('已退出同步') && lo.msg.includes('不是锁定保密') &&
      lo.logoutHidden && stBAfterLo.log.some(r => r.item === qB1), {lo, qB1, n: stBAfterLo.log.length});
    await p.shot('03-sync-logout');

    // 原账号 B 重登
    await ev(`(() => { document.getElementById('syncEmail').value = ${JSON.stringify(EB)}; document.getElementById('syncPass').value = ${JSON.stringify(PB)}; })()`);
    await p.click('#syncGo');
    await waitFor(`!document.getElementById('syncLine').textContent.includes('要重新登录') && !document.getElementById('syncLine').textContent.includes('没登录')`, 10000);
    ok('退出同步后原账号 B 重新登录成功', await ev(`!document.getElementById('syncLine').textContent.includes('要重新登录') && !document.getElementById('syncLine').textContent.includes('没登录')`));

    // 从弹窗新建空白访客档案 C（不自动打开），切到 C 后用 B 登录触发 elsewhere
    await p.click('#profBtn'); await p.sleep(300);
    await p.shot('04-prof-dialog-desktop');
    await p.click('#profDlgNewForm summary');
    await ev(`document.getElementById('profDlgNewName').value = '访客C'`);
    await p.click('#profDlgNewGo');
    await waitFor(`document.getElementById('profDlgMsg').textContent.includes('访客C')`, 8000);
    const dlgAfterNew = await ev(`({
      stillB: document.getElementById('profNow').textContent === '学习者B',
      cBtn: !![...document.querySelectorAll('#profDlgList .prof-dlg-item')].find(x => x.textContent.includes('访客C')),
      noLock: document.getElementById('profDialog').textContent.includes('不提供锁定或保密'),
    })`);
    ok('弹窗新建空白访客档案：不自动打开，列表刷新且标明无锁定保密', dlgAfterNew.stillB && dlgAfterNew.cBtn && dlgAfterNew.noLock, dlgAfterNew);

    pc = await ev(`([...document.querySelectorAll('#profDlgList .prof-dlg-item')].find(x => x.textContent.includes('访客C')) || {}).dataset.pid || ''`);
    await p.click(`#profDlgList [data-pid="${pc}"]`);
    await waitFor(`document.getElementById('profNow') && document.getElementById('profNow').textContent === '访客C'`, 12000);
    await p.sleep(400);
    await p.click('#syncLine'); await p.sleep(200);
    await ev(`(() => { document.getElementById('syncEmail').value = ${JSON.stringify(EB)}; document.getElementById('syncPass').value = ${JSON.stringify(PB)}; })()`);
    await p.click('#syncGo');
    await waitFor(`!document.getElementById('syncAlt').hidden && document.getElementById('syncAlt').textContent.includes('学习者B')`, 10000);
    const ew = await ev(`({msg: document.getElementById('syncMsg').textContent, alt: document.getElementById('syncAlt').textContent})`);
    ok('已有绑定拒绝（elsewhere）：给出提示并提供直达切换按钮', !!ew.msg && ew.alt.includes('学习者B'), ew);
    await p.shot('05-elsewhere-refusal');

    // 切回访客 A，显式选择 adopt 用账号 A 登录
    await p.click('#profBtn'); await p.sleep(250);
    await p.click(`#profDlgList [data-pid="${pa}"]`);
    await waitFor(`document.getElementById('profNow') && document.getElementById('profNow').textContent === '本机档案'`, 12000);
    await p.sleep(400);
    const guestAfterNew = await ev(`fetch('/api/state').then(r => r.json())`);
    ok('选择 new 后原访客档案仍保留原有及断网期间作答、没有搬入新档案',
      guestAfterNew.profile.id === pa && guestAfterNew.log.some(r => r.item === qA1) && guestAfterNew.log.filter(r => r.item === pendingItem).length === 1,
      {profile: guestAfterNew.profile && guestAfterNew.profile.id, qA1Count: guestAfterNew.log.filter(r => r.item === qA1).length, pendingCount: guestAfterNew.log.filter(r => r.item === pendingItem).length});
    await p.click('#syncLine'); await p.sleep(200);
    await p.click('#syncChoiceAdopt'); await p.sleep(150);
    await ev(`(() => { document.getElementById('syncEmail').value = ${JSON.stringify(EA)}; document.getElementById('syncPass').value = ${JSON.stringify(PA)}; })()`);
    await p.click('#syncGo');
    await waitFor(`document.getElementById('profTag').textContent === '已绑定账号'`, 10000);
    ok('访客显式选择 adopt 并入账号 A 成功', await ev(`document.getElementById('profTag').textContent === '已绑定账号'`) && guestAfterNew.log.some(r => r.item === pendingItem));
  } else {
    // 无假后端账号时：仍然创建档案 B 以测切换和存储隔离
    await p.click('#profBtn'); await p.sleep(250);
    await p.click('#profDlgNewForm summary');
    await ev(`document.getElementById('profDlgNewName').value = '学习者B'`);
    await p.click('#profDlgNewGo');
    await waitFor(`document.getElementById('profDlgMsg').textContent.includes('学习者B')`, 8000);
    pb = await ev(`([...document.querySelectorAll('#profDlgList .prof-dlg-item')].find(x => x.textContent.includes('学习者B')) || {}).dataset.pid || ''`);
    await p.click('#profDlgClose'); await p.sleep(200);
  }

  // 3. A→B→A 切换：番茄钟安全停表、存储分开、closedAt 结算
  await p.click('#pomoOpen'); await p.sleep(250);
  await ev(`(() => { const w = document.getElementById('pomoWork'); w.value = '1'; w.dispatchEvent(new Event('change', {bubbles: true})); })()`);
  await p.click('#pomoStart'); await p.sleep(2200);
  const pomoRunningA = await ev(`document.getElementById('pomoOpen').dataset.phase === 'work' && !document.getElementById('pomoOpen').hasAttribute('data-paused')`);
  await p.click('#profBtn'); await p.sleep(250);
  await p.click(`#profDlgList [data-pid="${pb}"]`);
  await waitFor(`document.getElementById('profNow') && document.getElementById('profNow').textContent === '学习者B'`, 12000);
  await p.sleep(400);
  const aTimerPaused = await ev(`(() => { const x = JSON.parse(localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.pomoTimer') || 'null'); return !!x && x.phase === 'work' && x.paused === true && x.left > 0 && x.left < 60000; })()`);
  await p.click('#hTimeList [data-m="15"]'); await p.sleep(200);
  const bIsolated = await ev(`({
    bDay15: document.querySelector('#hTimeList [data-m="15"]').getAttribute('aria-pressed') === 'true',
    aDayStill30: JSON.parse(localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.dayMin') || '{}').m === 30,
    bPomoIdle: document.getElementById('pomoOpen').dataset.phase === 'idle',
  })`);
  ok('A→B 切换：A 番茄钟安全暂停、A/B 练习时长与番茄钟分开保存', pomoRunningA && aTimerPaused && bIsolated.bDay15 && bIsolated.aDayStill30 && bIsolated.bPomoIdle, {pomoRunningA, aTimerPaused, bIsolated});

  // 模拟 A 切走前未暂停（例如崩溃或别处直接切走）：写入一个 savedAt 早于 closedAt 的运行中计时器，切回 A 后应按 closedAt 结算暂停
  const aClosedAt = await ev(`fetch('/api/profiles').then(r => r.json()).then(j => (j.profiles.find(x => x.id === ${JSON.stringify(pa)}) || {}).closedAt || 0)`);
  await ev(`(() => {
    const ca = ${JSON.stringify(aClosedAt)};
    const t0 = ca - 120000;
    const raw = {v: 1, phase: 'work', id: 'closed-test', dur: 1500000, endAt: t0 + 1500000, left: 0, paused: false, segAt: t0, cycle: 0, doneAt: 0, savedAt: ca - 1000};
    localStorage.setItem('p.' + ${JSON.stringify(pa)} + '.pomoTimer', JSON.stringify(raw));
  })()`);
  await p.click('#profBtn'); await p.sleep(250);
  await p.click(`#profDlgList [data-pid="${pa}"]`);
  await waitFor(`document.getElementById('profNow') && document.getElementById('profNow').textContent === '本机档案'`, 12000);
  await p.sleep(400);
  const backA = await ev(`(() => {
    const t = JSON.parse(localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.pomoTimer') || 'null');
    return {
      paused: !!t && t.paused === true,
      leftOk: !!t && t.left === 1380000,
      day30: document.querySelector('#hTimeList [data-m="30"]').getAttribute('aria-pressed') === 'true',
      aHasQ1: fetch('/api/state').then(r => r.json()).then(j => j.log.some(r => r.item === ${JSON.stringify(qA1)})),
    };
  })()`);
  const aHasQ1 = await ev(`fetch('/api/state').then(r => r.json()).then(j => j.log.some(r => r.item === ${JSON.stringify(qA1)}))`);
  ok('B→A 切回：未停表计时按 closedAt 精准暂停（不算入切走时间）、A 设置与记录原样恢复',
    backA.paused && backA.leftOk && backA.day30 && aHasQ1, {...backA, aHasQ1});

  // 停掉番茄钟，准备双标签页 U9 测试
  await p.click('#pomoOpen'); await p.sleep(200); await p.click('#pomoStop'); await p.sleep(200);

  // 4. U9：同浏览器双标签页打开 A，标签页 2 留一条未写入作答；标签页 1 切到 B → 标签页 2 立即停用、清空旧显示、转存 p.<A>.stash；重开 A 自动补存
  const stBeforeTab = await ev(`fetch('/api/state').then(r => r.json())`);
  const oldTokA = stBeforeTab.open;
  const tab2Ready = await ev(`new Promise(res => {
    const w = window.open(location.href, '_blank');
    window.__tab2 = w;
    if (!w) return res(false);
    const t0 = Date.now();
    const poll = () => {
      try {
        if (w.document && w.document.getElementById('go') && !w.document.getElementById('go').disabled && typeof w.__cur === 'function') return res(true);
      } catch (e) {}
      if (Date.now() - t0 > 12000) return res(false);
      setTimeout(poll, 150);
    };
    poll();
  })`);
  let stashedItem = '';
  let tab2Stale = null;
  if (tab2Ready) {
    // 让标签页 2 进做题页，挂起 /api/review，答一题使 pending 含未写入作答
    stashedItem = await ev(`(async () => {
      const w = window.__tab2;
      const origFetch = w.fetch.bind(w);
      w.fetch = (u, o) => {
        if (String(u).includes('/api/review')) return new Promise(() => {});
        return origFetch(u, o);
      };
      w.document.getElementById('go').click();
      for (let i = 0; i < 80; i++) {
        await new Promise(r => setTimeout(r, 150));
        const c = w.__cur && w.__cur();
        if (c && c.view === 'play' && c.id) break;
      }
      await new Promise(r => setTimeout(r, 1700));
      const c = w.__cur();
      if (c.type === 'choice') {
        const b = [...w.document.querySelectorAll('.opt')].find(x => x.dataset.v === c.answer);
        b.click();
      } else {
        const inp = w.document.getElementById('inBox');
        inp.focus(); inp.value = c.accept || c.answer;
        w.document.getElementById('inForm').requestSubmit();
      }
      await new Promise(r => setTimeout(r, 300));
      return c.id;
    })()`);
    // 在标签页 1 里切到 B（先不要重载完就丢引用：直接通过弹窗切走前观察，或在标签页 2 切走后检测）
    // 注意：window.__tab2 挂在标签页 1 的 window 上，标签页 1 location.reload() 会释放引用；
    // 所以先由标签页 2 触发切换到 B 不如：我们让标签页 1 留在当前页观察，而在标签页 2 里切到 B，这样标签页 1 就是「旧标签页」，可以直接截屏并查它清空显示！
    // 等等：上面已经在标签页 2 挂起了未写入作答；我们反过来：用标签页 1 的 pending 做未写入作答，标签页 2 调 /api/profile/open 切到 B 并写 activeOpen！
    await ev(`(() => { try { window.__tab2.close(); } catch (e) {} window.__tab2 = null; })()`);
  }
  // 用标签页 1 当旧标签页（方便直接截图、查 DOM 与 stash），在标签页 2 里执行真实切换 A→B！
  const tab1PendingId = await ev(`(async () => {
    const origFetch = window.fetch.bind(window);
    window.__origFetch = origFetch;
    window.fetch = (u, o) => {
      if (String(u).includes('/api/review')) return new Promise(() => {});
      return origFetch(u, o);
    };
    document.getElementById('go').click();
    for (let i = 0; i < 80; i++) {
      await new Promise(r => setTimeout(r, 150));
      const c = window.__cur && window.__cur();
      if (c && c.view === 'play' && c.id) break;
    }
    await new Promise(r => setTimeout(r, 1700));
    const c = window.__cur();
    if (c.type === 'choice') {
      const b = [...document.querySelectorAll('.opt')].find(x => x.dataset.v === c.answer);
      b.click();
    } else {
      const inp = document.getElementById('inBox');
      inp.focus(); inp.value = c.accept || c.answer;
      document.getElementById('inForm').requestSubmit();
    }
    await new Promise(r => setTimeout(r, 300));
    return c.id;
  })()`);
  const switchedInTab2 = await ev(`new Promise(res => {
    const w = window.open(location.origin + '/?fakevoice', '_blank');
    if (!w) return res(false);
    const t0 = Date.now();
    const poll = async () => {
      try {
        if (w.document && w.document.getElementById('profBtn') && !w.document.getElementById('profBtn').hidden) {
          w.document.getElementById('profBtn').click();
          await new Promise(r => setTimeout(r, 300));
          const btn = w.document.querySelector('#profDlgList [data-pid="${pb}"]');
          if (btn) { btn.click(); setTimeout(() => { try { w.close(); } catch (e) {} res(true); }, 1200); return; }
        }
      } catch (e) {}
      if (Date.now() - t0 > 12000) { try { w.close(); } catch (e) {} return res(false); }
      setTimeout(poll, 200);
    };
    poll();
  })`);
  await waitFor(`!document.getElementById('vProfiles').hidden && document.getElementById('profTitle').textContent === '档案已经切换'`, 8000);
  tab2Stale = await ev(`({
    title: document.getElementById('profTitle').textContent,
    notice: document.getElementById('profNotice').textContent,
    pomoHidden: document.getElementById('pomoOpen').hidden,
    profBtnHidden: document.getElementById('profBtn').hidden,
    qCleared: document.getElementById('qText').textContent === '',
    tCleared: document.getElementById('tCard').innerHTML === '',
    stash: JSON.parse(localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.stash') || '[]'),
  })`);
  ok('双标签页 U9：另一标签页切走后旧页立即停用、清空旧显示、隐藏番茄钟并把未写入作答转存 p.<A>.stash',
    switchedInTab2 && tab2Stale.title === '档案已经切换' && tab2Stale.pomoHidden && tab2Stale.profBtnHidden &&
    tab2Stale.qCleared && tab2Stale.tCleared && tab2Stale.stash.some(r => r.item === tab1PendingId), {tab1PendingId, tab2Stale});
  await p.shot('06-stale-invalidated');

  // 验证迟到/旧凭证读状态与写入均 409 且不污染 B
  const stale409 = await ev(`(async () => {
    const f = window.__origFetch || fetch;
    const r1 = await f('/api/state?open=' + encodeURIComponent(${JSON.stringify(oldTokA)}));
    const r2 = await f('/api/review', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Profile': ${JSON.stringify(oldTokA)}},
      body: JSON.stringify({t: Date.now(), d: ${JSON.stringify(today)}, item: 'stale-should-fail', ok: true, ans: 'x', ms: 500})});
    const stNow = await (await f('/api/state')).json();
    return {s1: r1.status, s2: r2.status, curId: stNow.profile && stNow.profile.id, bHasStale: stNow.log.some(r => r.item === 'stale-should-fail' || r.item === ${JSON.stringify(tab1PendingId)})};
  })()`);
  ok('旧凭证和迟到请求不能读写新档案 B（状态与写入均 409，B 无 A 的暂存题）',
    stale409.s1 === 409 && stale409.s2 === 409 && stale409.curId === pb && !stale409.bHasStale, stale409);

  // CDP 重载前核对失效标签页没有残留的内存队列；若之前的暂存确实失败，走同一“重试暂存”入口恢复后再重载。
  const pendingAfterStale = await ev(`window.__pendingCount()`);
  if (pendingAfterStale > 0 && await ev(`!document.getElementById('profRetryStash').hidden`)) {
    await p.click('#profRetryStash');
    await waitFor(`window.__pendingCount() === 0`, 5000);
  }
  const stalePendingCleared = await ev(`window.__pendingCount() === 0`);
  const staleDialogWasOpen = await ev(`!!document.getElementById('profDialog').open`);
  if (staleDialogWasOpen) await ev(`document.getElementById('profDialog').close(); true`);
  const staleDialogClosed = await ev(`!document.getElementById('profDialog').open`);
  ok('失效标签页重载前已确认队列清空且档案弹窗关闭，必要时经原档案重试入口暂存',
    stalePendingCleared && staleDialogClosed, {pendingAfterStale, stalePendingCleared, staleDialogWasOpen, staleDialogClosed});
  if (!stalePendingCleared || !staleDialogClosed) return {全过: false, checks, blockedBeforeReload: true};

  // 刷新进 B，再切回 A，核对 p.<A>.stash 自动并回并落盘后清空
  await ev(`location.reload(); true`);
  await p.sleep(900);
  await waitFor(`document.getElementById('profNow') && document.getElementById('profNow').textContent === '学习者B'`, 12000);
  await p.click('#profBtn'); await p.sleep(250);
  await p.click(`#profDlgList [data-pid="${pa}"]`);
  await waitFor(`document.getElementById('profNow') && document.getElementById('profNow').textContent === '本机档案'`, 12000);
  await p.sleep(1500);
  const stashMerged = await ev(`(async () => {
    const st = await (await fetch('/api/state')).json();
    return {
      onDisk: st.log.some(r => r.item === ${JSON.stringify(tab1PendingId)}),
      stashLeft: localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.stash'),
    };
  })()`);
  ok('重开 A 时自动补存 p.<A>.stash 到磁盘并清空暂存', stashMerged.onDisk && stashMerged.stashLeft === null, stashMerged);

  // 4b. 真实双标签页暂存写失败补修验证：A 断网待写 + 只让 p.<A>.stash 写失败 + B 切走 A → A 隐藏个人内容、停表、保留队列与离页警告、不误报成功、不误写 B；恢复后重试暂存成功才允许刷新，重开 A 只补回一次
  const tBeforeFail = Date.now();
  await p.click('#pomoOpen'); await p.sleep(200);
  await p.click('#pomoStart'); await p.sleep(400);
  const pomoOnBeforeFail = await ev(`document.getElementById('pomoOpen').dataset.phase === 'work'`);
  const failBeforeLog = await ev(`fetch('/api/state').then(r => r.json()).then(j => j.log)`);
  const failItem = await ev(`(async () => {
    const origFetch = window.fetch.bind(window);
    window.__origFetch = origFetch;
    window.fetch = (u, o) => String(u).includes('/api/review') ? new Promise(() => {}) : origFetch(u, o);
    const origSet = Storage.prototype.setItem;
    const sk = 'p.' + ${JSON.stringify(pa)} + '.stash';
    window.__failStash = true;
    Storage.prototype.setItem = function(k, v) {
      if (this === window.localStorage && k === sk && window.__failStash) throw new DOMException('full', 'QuotaExceededError');
      return origSet.call(this, k, v);
    };
    document.getElementById('go').click();
    for (let i = 0; i < 80; i++) {
      await new Promise(r => setTimeout(r, 150));
      const c = window.__cur && window.__cur();
      if (c && c.view === 'play' && c.id) break;
    }
    await new Promise(r => setTimeout(r, 1700));
    const c = window.__cur();
    if (c.type === 'choice') [...document.querySelectorAll('.opt')].find(x => x.dataset.v === c.answer).click();
    else { const inp = document.getElementById('inBox'); inp.focus(); inp.value = c.accept || c.answer; document.getElementById('inForm').requestSubmit(); }
    await new Promise(r => setTimeout(r, 300));
    return c.id;
  })()`);
  const failBeforeCountA = failBeforeLog.filter(r => r.item === failItem).length;
  const switchedFailTab2 = await ev(`new Promise(res => {
    const w = window.open(location.origin + '/?fakevoice', '_blank');
    if (!w) return res(false);
    const t0 = Date.now();
    const poll = async () => {
      try {
        if (w.document && w.document.getElementById('profBtn') && !w.document.getElementById('profBtn').hidden) {
          w.document.getElementById('profBtn').click();
          await new Promise(r => setTimeout(r, 300));
          const btn = w.document.querySelector('#profDlgList [data-pid="${pb}"]');
          if (btn) { btn.click(); setTimeout(() => { try { w.close(); } catch (e) {} res(true); }, 1200); return; }
        }
      } catch (e) {}
      if (Date.now() - t0 > 12000) { try { w.close(); } catch (e) {} return res(false); }
      setTimeout(poll, 200);
    };
    poll();
  })`);
  await waitFor(`!document.getElementById('vProfiles').hidden && document.getElementById('profTitle').textContent === '档案已经切换'`, 8000);
  const failObs = await ev(`(async () => {
    const bu = new Event('beforeunload', {cancelable: true});
    const buNotBlocked = window.dispatchEvent(bu);
    const f = window.__origFetch || fetch;
    const stBNow = await (await f('/api/state')).json();
    return {
      pomoHidden: document.getElementById('pomoOpen').hidden,
      profBtnHidden: document.getElementById('profBtn').hidden,
      syncHidden: document.getElementById('syncBox').hidden,
      qCleared: document.getElementById('qText').textContent === '',
      tCleared: document.getElementById('tCard').innerHTML === '',
      notice: document.getElementById('profNotice').textContent,
      retryShown: !document.getElementById('profRetryStash').hidden && !document.getElementById('profRetryStash').disabled,
      reloadDisabled: document.getElementById('profReload').disabled,
      beforeunloadBlocked: !buNotBlocked,
      stashRaw: localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.stash'),
      curServerId: stBNow.profile && stBNow.profile.id,
      bGotFailItem: stBNow.log.some(r => r.item === ${JSON.stringify(failItem)} && r.t >= ${tBeforeFail}),
    };
  })()`);
  await p.shot('06b-stale-stash-fail');
  ok('双标签页暂存写失败：A 立即隐藏个人内容并停表、不误报已暂存、保留离页警告、禁用刷新、提供重试暂存入口、不误写 B',
    pomoOnBeforeFail && switchedFailTab2 && failObs.pomoHidden && failObs.profBtnHidden && failObs.syncHidden &&
    failObs.qCleared && failObs.tCleared && !failObs.notice.includes('已暂存') && failObs.notice.includes('未能暂存') &&
    failObs.notice.includes('保留本页') && failObs.retryShown && failObs.reloadDisabled && failObs.beforeunloadBlocked &&
    failObs.stashRaw === null && failObs.curServerId === pb && !failObs.bGotFailItem, {failItem, failObs});

  // 存储仍满时重复点击重试暂存：继续拒绝误报、继续锁定刷新与保留离页警告
  await p.click('#profRetryStash'); await p.sleep(200);
  const stillFail = await ev(`(() => {
    const bu = new Event('beforeunload', {cancelable: true});
    const buNotBlocked = window.dispatchEvent(bu);
    return {
      notice: document.getElementById('profNotice').textContent,
      retryShown: !document.getElementById('profRetryStash').hidden,
      reloadDisabled: document.getElementById('profReload').disabled,
      beforeunloadBlocked: !buNotBlocked,
      stashRaw: localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.stash'),
    };
  })()`);
  ok('存储仍满时重复点重试暂存：仍不误报成功、不清空队列、不解锁刷新',
    !stillFail.notice.includes('已暂存') && stillFail.notice.includes('未能暂存') && stillFail.retryShown &&
    stillFail.reloadDisabled && stillFail.beforeunloadBlocked && stillFail.stashRaw === null, stillFail);

  // 恢复 p.<A>.stash 写入能力后点击重试暂存：成功落盘到原档案、解锁刷新、解除离页警告、不误写 B
  await ev(`window.__failStash = false; true`);
  await p.click('#profRetryStash'); await p.sleep(250);
  const recObs = await ev(`(async () => {
    const bu = new Event('beforeunload', {cancelable: true});
    const buNotBlocked = window.dispatchEvent(bu);
    const f = window.__origFetch || fetch;
    const stBNow = await (await f('/api/state')).json();
    const arr = JSON.parse(localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.stash') || '[]');
    return {
      notice: document.getElementById('profNotice').textContent,
      retryHidden: document.getElementById('profRetryStash').hidden,
      reloadEnabled: !document.getElementById('profReload').disabled,
      beforeunloadCleared: buNotBlocked,
      stashCount: arr.filter(r => r.item === ${JSON.stringify(failItem)}).length,
      bGotFailItem: stBNow.log.some(r => r.item === ${JSON.stringify(failItem)} && r.t >= ${tBeforeFail}),
    };
  })()`);
  await p.shot('06c-stale-stash-recovered');
  ok('恢复空间后重试暂存到原档案成功：写进 p.<A>.stash、解锁刷新、清除离页警告、B 仍无污染',
    recObs.notice.includes('已成功暂存') && recObs.retryHidden && recObs.reloadEnabled && recObs.beforeunloadCleared &&
    recObs.stashCount === 1 && !recObs.bGotFailItem, recObs);

  // 点刷新进入 B，再切回 A，核对 failItem 只补回一次且清空暂存，再次刷新仍只一次
  await p.click('#profReload');
  await waitFor(`document.getElementById('profNow') && document.getElementById('profNow').textContent === '学习者B'`, 12000);
  await p.click('#profBtn'); await p.sleep(250);
  await p.click(`#profDlgList [data-pid="${pa}"]`);
  await waitFor(`document.getElementById('profNow') && document.getElementById('profNow').textContent === '本机档案'`, 12000);
  await p.sleep(1500);
  const replay1 = await ev(`(async () => {
    const st = await (await fetch('/api/state')).json();
    return {
      count: st.log.filter(r => r.item === ${JSON.stringify(failItem)}).length,
      stashLeft: localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.stash'),
    };
  })()`);
  await p.goto(p.url);
  await waitHome(); await p.sleep(600);
  const replay2 = await ev(`fetch('/api/state').then(r => r.json()).then(st => st.log.filter(r => r.item === ${JSON.stringify(failItem)}).length)`);
  ok('重开 A 只补回一次并清空暂存，再刷新无重复写入',
    replay1.count === failBeforeCountA + 1 && replay1.stashLeft === null && replay2 === failBeforeCountA + 1,
    {failBeforeCountA, replay1, replay2});

  // 停掉 A 残留暂停番茄钟
  await p.click('#pomoOpen'); await p.sleep(200);
  if (await ev(`!document.getElementById('pomoStop').hidden`)) { await p.click('#pomoStop'); await p.sleep(200); }
  else { await p.click('#pomoClose'); await p.sleep(200); }

  // 4c. 当前页主动切换/主动关闭在未写入时阻止，且文案区分暂存失败与暂存成功
  const activeItem = await ev(`(async () => {
    const origFetch = window.fetch.bind(window);
    window.__origFetch = origFetch;
    window.fetch = (u, o) => String(u).includes('/api/review') ? Promise.reject(new TypeError('offline')) : origFetch(u, o);
    const origSet = Storage.prototype.setItem;
    const sk = 'p.' + ${JSON.stringify(pa)} + '.stash';
    window.__failStash = true;
    Storage.prototype.setItem = function(k, v) {
      if (this === window.localStorage && k === sk && window.__failStash) throw new DOMException('full', 'QuotaExceededError');
      return origSet.call(this, k, v);
    };
    document.getElementById('go').click();
    for (let i = 0; i < 80; i++) {
      await new Promise(r => setTimeout(r, 150));
      const c = window.__cur && window.__cur();
      if (c && c.view === 'play' && c.id) break;
    }
    await new Promise(r => setTimeout(r, 1700));
    const c = window.__cur();
    if (c.type === 'choice') [...document.querySelectorAll('.opt')].find(x => x.dataset.v === c.answer).click();
    else { const inp = document.getElementById('inBox'); inp.focus(); inp.value = c.accept || c.answer; document.getElementById('inForm').requestSubmit(); }
    await new Promise(r => setTimeout(r, 400));
    return c.id;
  })()`);
  await p.click('#back'); await waitHome(); await p.sleep(200);
  await p.click('#profBtn'); await p.sleep(250);
  await p.click(`#profDlgList [data-pid="${pb}"]`); await p.sleep(400);
  const swFailMsg = await ev(`({msg: document.getElementById('profDlgMsg').textContent, stillA: document.getElementById('profNow').textContent === '本机档案', pomoShown: !document.getElementById('pomoOpen').hidden})`);
  await p.click('#profDlgCloseProfile'); await p.sleep(400);
  const clFailMsg = await ev(`({msg: document.getElementById('profDlgMsg').textContent, stillA: document.getElementById('profNow').textContent === '本机档案'})`);
  await ev(`window.__failStash = false; true`);
  await p.click(`#profDlgList [data-pid="${pb}"]`); await p.sleep(400);
  const swOkMsg = await ev(`({msg: document.getElementById('profDlgMsg').textContent, stashHas: JSON.parse(localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.stash') || '[]').some(r => r.item === ${JSON.stringify(activeItem)})})`);
  await p.click('#profDlgClose'); await p.sleep(200);
  await ev(`window.fetch = window.__origFetch; true`);
  await p.click('#alertBtn');
  await waitFor(`document.getElementById('alert').hidden`, 10000);
  const afterActiveRetry = await ev(`({stashLeft: localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.stash'), alertHidden: document.getElementById('alert').hidden})`);
  ok('主动切换与关闭在未写入时继续阻止，文案区分暂存失败与暂存成功，重试保存后自动清暂存',
    swFailMsg.stillA && swFailMsg.pomoShown && swFailMsg.msg.includes('未能暂存') && !swFailMsg.msg.includes('已暂存') &&
    clFailMsg.stillA && clFailMsg.msg.includes('未能暂存') && !clFailMsg.msg.includes('已暂存') &&
    swOkMsg.msg.includes('已暂存本机') && swOkMsg.stashHas && afterActiveRetry.alertHidden && afterActiveRetry.stashLeft === null,
    {swFailMsg, clFailMsg, swOkMsg, afterActiveRetry});

  // 4d. 原暂存损坏时重开不静默覆盖，并给出提示
  await ev(`localStorage.setItem('p.' + ${JSON.stringify(pa)} + '.stash', '{bad-json'); true`);
  await p.goto(p.url);
  await waitHome(); await p.sleep(400);
  const corruptKeep = await ev(`({alert: document.getElementById('alertText').textContent, raw: localStorage.getItem('p.' + ${JSON.stringify(pa)} + '.stash')})`);
  await ev(`localStorage.removeItem('p.' + ${JSON.stringify(pa)} + '.stash'); true`);
  ok('原有暂存内容损坏时重开告警且保留原内容不静默覆盖',
    corruptKeep.alert.includes('异常') && corruptKeep.raw === '{bad-json', corruptKeep);

  // 4e. choice=new 已建档但首次认证失败后，pendingCreatedId 重试仍遇 review 断网与原档案暂存写满。
  // 修复后应先保住原访客作答，恢复时复用唯一已建目标档案，并只把作答补进原档案一次。
  if (EC && PC) {
    await p.click('#profBtn'); await p.sleep(250);
    await p.click('#profDlgNewForm summary');
    await ev(`document.getElementById('profDlgNewName').value = '断网重试访客'`);
    await p.click('#profDlgNewGo');
    await waitFor(`document.getElementById('profDlgMsg').textContent.includes('断网重试访客')`, 8000);
    const retryGuestId = await ev(`([...document.querySelectorAll('#profDlgList .prof-dlg-item')].find(x => x.textContent.includes('断网重试访客')) || {}).dataset.pid || ''`);
    await p.click(`#profDlgList [data-pid="${retryGuestId}"]`);
    await waitFor(`document.getElementById('profNow').textContent === '断网重试访客'`, 12000);
    await answerOneAndHome();
    const retryCountBefore = await ev(`fetch('/api/profiles').then(r => r.json()).then(j => j.profiles.length)`);
    await p.click('#syncLine'); await p.sleep(200);
    await ev(`(() => {
      document.getElementById('syncEmail').value = ${JSON.stringify(EC)};
      document.getElementById('syncPass').value = 'deliberately-wrong-synthetic-password';
      document.getElementById('syncNewName').value = '断网重试目标';
    })()`);
    await p.click('#syncGo');
    await waitFor(`document.getElementById('syncMsg').textContent.includes('新空档案已建好')`, 10000);
    const retryCountCreated = await ev(`fetch('/api/profiles').then(r => r.json()).then(j => j.profiles.length)`);
    const createdTargetId = await ev(`fetch('/api/profiles').then(r => r.json()).then(j => (j.profiles.find(x => x.name === '断网重试目标') || {}).id || '')`);

    await ev(`(() => {
      window.__retryReviewOffline = true;
      window.__retryStashFull = true;
      window.__retryFetch = window.fetch.bind(window);
      window.fetch = (u, o) => String(u).includes('/api/review') && window.__retryReviewOffline
        ? Promise.resolve(new Response(JSON.stringify({error: '测试断网'}), {status: 503, headers: {'Content-Type': 'application/json'}}))
        : window.__retryFetch(u, o);
      const origSet = Storage.prototype.setItem;
      const sk = 'p.' + ${JSON.stringify(retryGuestId)} + '.stash';
      Storage.prototype.setItem = function(k, v) {
        if (this === window.localStorage && k === sk && window.__retryStashFull) throw new DOMException('测试存储已满', 'QuotaExceededError');
        return origSet.call(this, k, v);
      };
    })()`);
    const retryPendingItem = await ev(`(async () => {
      document.getElementById('syncForm').hidden = true;
      document.getElementById('go').click();
      for (let i = 0; i < 100; i++) { await new Promise(r => setTimeout(r, 150)); const c = window.__cur && window.__cur(); if (c && c.view === 'play' && c.id) break; }
      await new Promise(r => setTimeout(r, 1600));
      const c = window.__cur();
      if (c.type === 'choice') [...document.querySelectorAll('.opt')].find(x => x.dataset.v === c.answer).click();
      else { const inp = document.getElementById('inBox'); inp.focus(); inp.value = c.accept || c.answer; document.getElementById('inForm').requestSubmit(); }
      await new Promise(r => setTimeout(r, 300));
      return c.id;
    })()`);
    await ev(`(() => {
      document.getElementById('syncForm').hidden = false;
      document.getElementById('syncEmail').value = ${JSON.stringify(EC)};
      document.getElementById('syncPass').value = ${JSON.stringify(PC)};
    })()`);
    await p.click('#syncGo');
    await waitFor(`document.getElementById('syncMsg').textContent.includes('未能暂存')`, 10000);
    const retryBlocked = await ev(`(async () => {
      const s = await window.__retryFetch('/api/state').then(r => r.json());
      return {id: s.profile && s.profile.id, name: document.getElementById('profNow').textContent,
        msg: document.getElementById('syncMsg').textContent, stash: localStorage.getItem('p.' + ${JSON.stringify(retryGuestId)} + '.stash'),
        wrote: s.log.some(r => r.item === ${JSON.stringify(retryPendingItem)})};
    })()`);
    await ev(`(() => {
      window.__retryReviewOffline = false; window.__retryStashFull = false; window.fetch = window.__retryFetch;
      document.getElementById('syncEmail').value = ${JSON.stringify(EC)};
      document.getElementById('syncPass').value = ${JSON.stringify(PC)};
    })()`);
    await p.click('#syncGo');
    await waitFor(`document.getElementById('profNow').textContent === '断网重试目标'`, 15000);
    await p.sleep(400);
    const retryTargetState = await ev(`fetch('/api/state').then(r => r.json())`);
    const retryCountRecovered = await ev(`fetch('/api/profiles').then(r => r.json()).then(j => j.profiles.length)`);
    await p.click('#profBtn'); await p.sleep(250);
    await p.click(`#profDlgList [data-pid="${retryGuestId}"]`);
    await waitFor(`document.getElementById('profNow').textContent === '断网重试访客'`, 12000);
    const retryGuestState = await ev(`fetch('/api/state').then(r => r.json())`);
    ok('pendingCreatedId 重试：断网与暂存写满时留在访客；恢复后只补存一次并复用已建档案，不上传访客作答',
      retryBlocked.id === retryGuestId && retryBlocked.name === '断网重试访客' && retryBlocked.msg.includes('1 条') &&
      retryBlocked.msg.includes('保留本页') && retryBlocked.msg.includes('未能暂存') && retryBlocked.stash === null && !retryBlocked.wrote &&
      retryTargetState.profile.id === createdTargetId && retryTargetState.log.length === 0 && retryCountCreated === retryCountBefore + 1 &&
      retryCountRecovered === retryCountCreated && retryGuestState.profile.id === retryGuestId &&
      retryGuestState.log.filter(r => r.item === retryPendingItem).length === 1,
      {retryGuestId, createdTargetId, retryPendingItem, retryBlocked, retryCountBefore, retryCountCreated, retryCountRecovered,
        targetLogCount: retryTargetState.log.length, guestPendingCount: retryGuestState.log.filter(r => r.item === retryPendingItem).length});
    await p.click('#profBtn'); await p.sleep(250);
    await p.click(`#profDlgList [data-pid="${pa}"]`);
    await waitFor(`document.getElementById('profNow').textContent === '本机档案'`, 12000);
  }

  // 5. 关闭档案回选择页 + 五主题与 150% 缩放 + 390px 窄屏无溢出截图
  await p.click('#profBtn'); await p.sleep(250);
  await p.click('#profDlgCloseProfile');
  await waitChooser();
  await p.sleep(400);
  const chooserCheck = await ev(`({
    title: document.getElementById('profTitle').textContent,
    cards: document.querySelectorAll('#profList .prof-card').length,
    pomoHidden: document.getElementById('pomoOpen').hidden,
    noLock: document.getElementById('profFoot').textContent.includes('不提供锁定或保密'),
  })`);
  ok('关闭档案回到选择页：列出全部档案、隐藏番茄钟、标明无锁定保密',
    chooserCheck.title === '选择学习者档案' && chooserCheck.cards >= 2 && chooserCheck.pomoHidden && chooserCheck.noLock, chooserCheck);

  // 五主题选择页截图与无横向溢出校验
  const themeOverflows = {};
  for (const [th, file] of [['kaifu', '07-chooser-kaifu'], ['densha', '08-chooser-densha'], ['shiki', '09-chooser-shiki'], ['toshi', '10-chooser-toshi'], ['none', '11-chooser-none']]) {
    await p.goto(`${p.url}&theme=${th}`, 1280, 860, false);
    await waitChooser(); await p.sleep(300);
    themeOverflows[th] = await overflow();
    await p.shot(file);
  }
  ok('选择页在五套主题下（桌面 1280x860）均无横向溢出', Object.values(themeOverflows).every(([a, b]) => a <= 0 && b <= 0), themeOverflows);

  // 150% 缩放（逻辑宽约 853px，deviceScaleFactor 1.5）选择页截图
  await p.send('Emulation.setDeviceMetricsOverride', {width: 853, height: 600, deviceScaleFactor: 1.5, mobile: false});
  await p.goto(`${p.url}&theme=kaifu`, 853, 600, false);
  await p.send('Emulation.setDeviceMetricsOverride', {width: 853, height: 600, deviceScaleFactor: 1.5, mobile: false});
  await waitChooser(); await p.sleep(300);
  const ov150 = await overflow();
  await p.shot('12-chooser-150pct');
  ok('选择页 150% 缩放无横向溢出', ov150[0] <= 0 && ov150[1] <= 0, ov150);

  // 390px 手机宽度：选择页 → 打开 A → 主界面 → 弹窗 → 同步表单，全部核对无横向溢出
  await p.goto(`${p.url}&theme=kaifu`, 390, 844, true);
  await waitChooser(); await p.sleep(300);
  const ovMobChooser = await overflow();
  await p.shot('13-chooser-mobile');
  await p.click(`#profList [data-pid="${pa}"]`);
  await waitHome(); await p.sleep(400);
  const ovMobHome = await overflow();
  await p.shot('14-home-mobile');
  await p.click('#profBtn'); await p.sleep(300);
  const ovMobDlg = await overflow();
  await p.shot('15-dialog-mobile');
  await p.click('#profDlgClose'); await p.sleep(200);
  let ovMobSync = [0, 0];
  if (await ev(`!document.getElementById('syncBox').hidden`)) {
    await p.click('#syncLine'); await p.sleep(250);
    await ev(`document.getElementById('syncForm').scrollIntoView({block: 'center'})`); await p.sleep(150);
    ovMobSync = await overflow();
    await p.shot('16-sync-mobile');
    await p.click('#syncLine');
  }
  ok('手机宽度 390px（选择页、主界面、切换弹窗、同步表单）全部无横向溢出',
    [ovMobChooser, ovMobHome, ovMobDlg, ovMobSync].every(([a, b]) => a <= 0 && b <= 0),
    {ovMobChooser, ovMobHome, ovMobDlg, ovMobSync});

  // 6. 恢复页（503 recovery）验证
  if (REC_URL) {
    await p.goto(REC_URL, 1280, 860, false);
    await waitFor(`!document.getElementById('vProfiles').hidden && document.getElementById('profTitle').textContent.includes('暂停打开')`, 10000);
    await p.sleep(300);
    const rec = await ev(`({
      title: document.getElementById('profTitle').textContent,
      notice: document.getElementById('profNotice').textContent,
      pomoHidden: document.getElementById('pomoOpen').hidden,
      listHidden: document.getElementById('profList').hidden,
      reloadShown: !document.getElementById('profActions').hidden,
      err: document.body.dataset.err || '',
    })`);
    ok('恢复页（503 recovery）：不打开任何档案、隐藏番茄钟与列表、展示损坏原因、无报错',
      rec.title.includes('暂停打开') && !!rec.notice && rec.pomoHidden && rec.listHidden && rec.reloadShown && !rec.err, rec);
    await p.shot('17-recovery');
  }

  // 7. 旧服务兼容（无 profile/profiles 字段）：隐藏档案入口，使用原键名，不发 X-Profile
  if (LEG_URL) {
    await p.send('Page.addScriptToEvaluateOnNewDocument', {source: `(() => {
      const orig = window.fetch.bind(window);
      window.__legacyXProf = 0;
      window.fetch = (u, o) => {
        if (o && o.headers && (o.headers['X-Profile'] || o.headers['x-profile'])) window.__legacyXProf++;
        return orig(u, o);
      };
    })();`});
    await p.goto(LEG_URL, 1280, 860, false);
    await waitHome(); await p.sleep(400);
    await p.click('#hTimeList [data-m="45"]'); await p.sleep(200);
    const leg = await ev(`({
      profBtnHidden: document.getElementById('profBtn').hidden,
      pomoShown: !document.getElementById('pomoOpen').hidden,
      dayMinRaw: localStorage.getItem('dayMin'),
      xProfCount: window.__legacyXProf || 0,
      err: document.body.dataset.err || '',
    })`);
    ok('旧服务/手机兼容：缺少新接口字段时隐藏档案入口、不带 X-Profile、沿用原存储键、番茄钟照常',
      leg.profBtnHidden && leg.pomoShown && JSON.parse(leg.dayMinRaw || '{}').m === 45 && leg.xProfCount === 0 && !leg.err, leg);
  }

  // 8. 500 索引写不进：切换、关闭、新建回 500 后原档案与番茄钟仍正常可用
  if (RO_URL) {
    await p.goto(RO_URL, 1280, 860, false);
    await waitHome(); await p.sleep(400);
    const roState0 = await ev(`fetch('/api/state').then(r => r.json())`);
    const roCur = roState0.profile && roState0.profile.id;
    const roOther = (roState0.profiles || []).find(x => x.id !== roCur);
    const roLog0 = (roState0.log || []).length;
    await p.click('#pomoOpen'); await p.sleep(200);
    await ev(`(() => { const w = document.getElementById('pomoWork'); w.value = '1'; w.dispatchEvent(new Event('change', {bubbles: true})); })()`);
    await p.click('#pomoStart'); await p.sleep(1500);
    await p.click('#profBtn'); await p.sleep(250);
    if (roOther) { await p.click(`#profDlgList [data-pid="${roOther.id}"]`); await p.sleep(500); }
    const roSw = await ev(`({msg: document.getElementById('profDlgMsg').textContent, stillOpen: document.getElementById('profDialog').open, cur: document.getElementById('profNow').textContent, pomoShown: !document.getElementById('pomoOpen').hidden})`);
    await p.click('#profDlgCloseProfile'); await p.sleep(500);
    const roCl = await ev(`({msg: document.getElementById('profDlgMsg').textContent, cur: document.getElementById('profNow').textContent, pomoShown: !document.getElementById('pomoOpen').hidden})`);
    await p.click('#profDlgNewForm summary');
    await ev(`document.getElementById('profDlgNewName').value = '只读新建测试'`);
    await p.click('#profDlgNewGo'); await p.sleep(500);
    const roNew = await ev(`({msg: document.getElementById('profDlgMsg').textContent, cur: document.getElementById('profNow').textContent})`);
    await p.shot('18-readonly-500');
    await p.click('#profDlgClose'); await p.sleep(200);
    // 核对原档案的番茄钟可继续计时且能正常答题写盘
    await p.click('#pomoOpen'); await p.sleep(200);
    const clkBefore = await ev(`document.getElementById('pomoClock').textContent`);
    if (await ev(`!document.getElementById('pomoPause').hidden`)) { await p.click('#pomoPause'); }
    else if (await ev(`!document.getElementById('pomoStart').hidden`)) { await p.click('#pomoStart'); }
    await p.sleep(2200);
    const pomoOk = await ev(`({phase: document.getElementById('pomoOpen').dataset.phase, paused: document.getElementById('pomoOpen').getAttribute('data-paused'), clk: document.getElementById('pomoClock').textContent})`);
    if (await ev(`document.getElementById('pomoDialog').open`)) { await p.click('#pomoStop'); await p.sleep(200); }
    else { await p.click('#pomoOpen'); await p.sleep(200); await p.click('#pomoStop'); await p.sleep(200); }
    const qRo = await answerOneAndHome();
    const roLog1 = await ev(`fetch('/api/state').then(r => r.json()).then(j => j.log.length)`);
    ok('500 索引写不进：切换/关闭/新建报错但不失效，原档案照常答题写盘且番茄钟可用',
      !!roOther && !!roSw.msg && roSw.pomoShown && !!roCl.msg && roCl.pomoShown && !!roNew.msg &&
      roSw.cur === roState0.profile.name && pomoOk.phase === 'work' && pomoOk.paused === null && pomoOk.clk !== clkBefore &&
      !!qRo && roLog1 === roLog0 + 1,
      {roSw, roCl, roNew, clkBefore, pomoOk, qRo, roLog0, roLog1});
  }

  const pageErr = await ev(`document.body.dataset.err || ''`);
  ok('整趟走查页面无未捕获错误', !pageErr, pageErr);
  const all = Object.values(checks).every(v => (typeof v === 'object' ? v.ok : v));
  return {全过: all, checks};
};
