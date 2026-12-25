// 句型辞典走查：学习页底部的「查辞典」和「看原页」弹窗。只用合成场景，不读、不写个人进度，可以反复跑。
// 服务要先用一份全新的 --data 起好；接了辞典就带 --sentence-dict（素材库根目录），想测「没配辞典」就不带：
//   python server.py --no-open --data <全新目录> --port <端口> [--sentence-dict <素材库根目录>]
//   node <dongxiao-fankui 的 scripts/cdp.mjs> tools/patterns_walk.mjs <输出文件夹> "http://127.0.0.1:<端口>/?fakevoice"
// 地址再加 &theme=none 可以在无主题下看同一流程。
// 服务给不出 t3-81 的条目时，自动改测「没配辞典」：学习页不出入口、不报错。
// 「没有对照的知识点」不写死（对照表会继续补，2026-12-14 起 t3-80 也有了条目）：每次从地图上能点到的卡片里现挑一个、
// 接口确认条目为空的知识点；先挑 TRY N3（t3-），不挑正在补对照的 N4 文法（x4-）和 GOGOGO（g31-～g33-）。挑不出来就判失败，不跳过。
// 原页的扫描页号也从接口读，不写死书页。
// 走完以后作答记录、错题、标记、设置和首页的今日题量必须和走之前一样。
import assert from 'node:assert/strict';

export default async function patternsWalk(p) {
  const ev = s => p.eval(s);
  const wait = async (s, n = 60) => {
    for (let i = 0; i < n; i++) {
      if (await ev(s)) return true;
      await p.sleep(150);
    }
    return false;
  };
  const api = q => ev(`fetch(${JSON.stringify(q)}, {cache: 'no-store'}).then(async r => ({status: r.status, type: r.headers.get('content-type') || '', cache: r.headers.get('cache-control') || '', body: /json/.test(r.headers.get('content-type') || '') ? await r.json() : null}))`);
  const snap = () => ev(`fetch('/api/state', {cache: 'no-store'}).then(r => r.json()).then(s => JSON.stringify([s.testMode, s.log, s.errors, s.flags, s.config]))`);
  const pageImgs = () => ev(`performance.getEntriesByType('resource').filter(e => e.name.includes('/api/patterns/page/')).length`);
  const homeCount = async () => {
    await p.goto(p.url, 1280, 860);
    await wait(`document.body && document.body.innerText.length > 20`);
    await p.sleep(400);
    return ev(`(document.body.innerText.match(/\\d+\\s*(题|道)/g) || []).join(',')`);
  };
  const openPoint = async (id, w = 1280, h = 860, mobile = false) => {
    await p.goto(p.url + '&view=map', w, h, mobile);
    assert.ok(await wait(`document.querySelector('.card[data-id="${id}"]')`), '地图上没有 ' + id);
    await ev(`document.querySelector('.card[data-id="${id}"]').click()`);
    assert.ok(await wait(`document.querySelector('.lhead')`), id + ' 学习页没打开');
  };
  // 地图上能点到、接口确认没有条目的知识点（排除 except 里的、x4-、g31-～g33-；t3- 优先）
  const pickEmpty = async (except = []) => {
    await p.goto(p.url + '&view=map', 1280, 860);
    assert.ok(await wait(`document.querySelectorAll('.card[data-id]').length > 0`), '地图上没有卡片');
    const ids = await ev(`[...document.querySelectorAll('.card[data-id]')].map(e => e.dataset.id)`);
    const ok = ids.filter(i => !except.includes(i) && !/^(x4|g3\d)-/.test(i));
    for (const id of [...ok.filter(i => /^t3-/.test(i)), ...ok.filter(i => !/^t3-/.test(i))]) {
      const r = await api('/api/patterns?point=' + encodeURIComponent(id));
      if (r.status === 200 && Array.isArray(r.body?.entries) && r.body.entries.length === 0) return id;
    }
    return null;
  };
  const panelFor = async id => { await wait(`document.querySelector('[data-pdict="${id}"]')`, 25); return ev(`!!document.querySelector('[data-pdict="${id}"]')`); };
  const out = {};

  await p.goto(p.url, 1280, 860);
  assert.ok(await ev(`fetch('/api/state').then(r => r.json()).then(s => s.testMode === true)`), '只能在 --data 测试进度上跑');
  const before = await snap(), countBefore = await homeCount();

  // 接口：只给五个字段；坏 id、坏页号不给东西
  const one = await api('/api/patterns?point=t3-81');
  assert.equal(one.status, 200);
  const dict = one.body.entries.length > 0;
  out.mode = dict ? '已接辞典' : '没配辞典';
  assert.equal((await api('/api/patterns?point=no-such-point')).body.entries.length, 0);
  assert.equal((await api('/api/patterns?point=' + encodeURIComponent('../x'))).status, 400);
  for (const bad of ['0', '851', '0062', '62a', '..%2F..%2Fx']) assert.equal((await api('/api/patterns/page/' + bad)).status, 404, '页号 ' + bad);

  if (!dict) {
    assert.equal((await api('/api/patterns/page/1')).status, 404);
    await openPoint('t3-81');
    assert.equal(await panelFor('t3-81'), false, '没配辞典也出了入口');
    assert.equal(await ev(`document.body.dataset.err || ''`), '');
    await p.shot('none-t3-81');
  } else {
    for (const e of one.body.entries) assert.deepEqual(Object.keys(e).sort(), ['key', 'printedPage', 'scan', 'section', 'summary']);
    const two = await api('/api/patterns?point=g31-ndesu');
    assert.ok(two.body.entries.length >= 2, 'g31-ndesu 应有 んです 和 のです 两条');
    const s81 = one.body.entries[0].scan, s84 = ((await api('/api/patterns?point=t3-84')).body.entries[0] || {}).scan;
    assert.ok(Number.isInteger(s81) && s81 >= 1 && s81 < 850 && Number.isInteger(s84), 't3-81、t3-84 的扫描页号不对');
    out.scans = {t381: s81, t384: s84};
    const png = await api('/api/patterns/page/' + s81);
    assert.equal(png.status, 200); assert.match(png.type, /image\/png/); assert.match(png.cache, /no-store/);

    // 单条：默认收起，没点「看原页」不读页图
    await openPoint('t3-81');
    assert.ok(await panelFor('t3-81'), 't3-81 没有「查辞典」');
    assert.equal(await ev(`document.querySelector('[data-pdict]').open`), false, '默认应该收起');
    assert.equal(await pageImgs(), 0, '没点就读了页图');
    await ev(`document.querySelector('[data-pdict]').scrollIntoView({block: 'center'})`);
    await p.shot('desk-collapsed');
    await ev(`document.querySelector('[data-pdict] summary').click()`);
    await p.sleep(250);
    assert.equal(await ev(`document.querySelectorAll('[data-pd-entry]').length`), one.body.entries.length, '面板条数和接口不一致');
    assert.ok(await ev(`!/[A-Z]:[\\\\/]|\\/Users\\/|status|页图已核/.test(document.querySelector('[data-pdict]').innerText)`), '面板里露出了路径或内部状态');
    await p.shot('desk-open');

    // 看原页：翻页、放大、回到原页、关闭，焦点回到按钮
    await p.click('[data-pd-open]');
    const dlg = `document.querySelector('[data-pd-reader]')`;
    assert.ok(await wait(`${dlg} && ${dlg}.dataset.pdState === 'ok'`), '原页没读出来');
    assert.equal(await ev(`${dlg}.dataset.pdAt`), String(s81));
    await p.shot('desk-reader');
    await p.click('[data-pd-next]'); assert.ok(await wait(`${dlg}.dataset.pdAt === '${s81 + 1}' && ${dlg}.dataset.pdState === 'ok'`));
    await p.click('[data-pd-prev]'); assert.ok(await wait(`${dlg}.dataset.pdAt === '${s81}'`));
    await p.click('[data-pd-next]'); await p.click('[data-pd-home]'); assert.ok(await wait(`${dlg}.dataset.pdAt === '${s81}'`));
    await p.click('[data-pd-zoom]'); assert.equal(await ev(`document.querySelector('[data-pd-zoom]').ariaPressed`), 'true');
    await p.click('[data-pd-close]');
    assert.ok(await wait(`${dlg}.dataset.pdState === 'closed' && !${dlg}.open`));
    assert.ok(await ev(`document.activeElement && document.activeElement.matches('[data-pd-open]')`), '关闭后焦点没回到「看原页」');

    // 按住 Esc（真实按键，带自动重复）：第一下关弹窗，没松开前的重复不把学习页退掉；焦点回「看原页」、页面不跳；松开再按一次才返回（2026-12-14）
    const esc = (type, autoRepeat = false) => p.send('Input.dispatchKeyEvent', {type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, autoRepeat});
    const inLearn = () => ev(`!document.getElementById('viewLearn').hidden && !!document.querySelector('.lhead')`);
    await p.click('[data-pd-open]');
    assert.ok(await wait(`${dlg}.open && ${dlg}.dataset.pdState === 'ok'`), '再开原页没读出来');
    const y0 = await ev('Math.round(scrollY)');
    await esc('rawKeyDown'); await p.sleep(300);
    assert.ok(await ev(`!${dlg}.open`), 'Esc 按下没关上弹窗');
    for (let i = 0; i < 3; i++) { await esc('rawKeyDown', true); await p.sleep(40); }
    await esc('keyUp'); await p.sleep(300);
    assert.ok(await inLearn(), '按住 Esc 把学习页也退掉了');
    assert.ok(await ev(`document.activeElement && document.activeElement.matches('[data-pd-open]')`), '按住 Esc 关闭后焦点没回到「看原页」');
    assert.equal(await ev('Math.round(scrollY)'), y0, '按住 Esc 关闭后页面位置变了');
    await esc('rawKeyDown'); await esc('keyUp'); await p.sleep(400);
    assert.equal(await inLearn(), false, '松开后再按 Esc 没有返回');
    out.heldEsc = 'ok';

    // 双条
    await openPoint('g31-ndesu');
    assert.ok(await panelFor('g31-ndesu'));
    await ev(`document.querySelector('[data-pdict] summary').click()`);
    await p.sleep(250);
    out.twoEntries = await ev(`document.querySelectorAll('[data-pd-entry]').length`);
    assert.ok(out.twoEntries >= 2);
    await ev(`document.querySelector('[data-pdict]').scrollIntoView({block: 'start'})`);
    await p.shot('desk-two');

    // 没有对照的知识点：不出入口
    const empty = await pickEmpty(['t3-81', 't3-84', 'g31-ndesu']);
    assert.ok(empty, '地图上挑不出接口确认没有条目的知识点');
    out.emptyPoint = empty;
    await openPoint(empty);
    assert.equal(await panelFor(empty), false, empty + ' 接口没有条目，不该有入口');
    assert.ok(await ev(`!!document.querySelector('.lhead') && !document.body.dataset.err`), empty + ' 学习页不完整');

    // 手机宽度：不横向溢出，弹窗能开能关
    await openPoint('t3-84', 390, 844, true);
    assert.ok(await panelFor('t3-84'));
    await ev(`document.querySelector('[data-pdict] summary').click()`);
    await p.sleep(250);
    assert.ok(await ev(`document.documentElement.scrollWidth <= innerWidth`), '手机宽度横向溢出');
    await ev(`document.querySelector('[data-pdict]').scrollIntoView({block: 'center'})`);
    await p.shot('mobile-open');
    await p.click('[data-pd-open]');
    assert.ok(await wait(`${dlg} && ${dlg}.dataset.pdState === 'ok' && ${dlg}.dataset.pdAt === '${s84}'`));
    assert.ok(await ev(`(() => { const b = document.querySelector('[data-pd-close]').getBoundingClientRect(); return b.right <= innerWidth && b.top >= 0; })()`), '手机上关闭按钮出了屏幕');
    await p.shot('mobile-reader');
    await ev(`document.querySelector('[data-pd-reader]').close()`);
  }

  // 走完：作答、错题、标记、设置都不变，首页题量不变
  assert.equal(await snap(), before, '走查改动了测试进度');
  const countAfter = await homeCount();
  assert.equal(countAfter, countBefore, '首页的题量变了');
  out.homeCount = countAfter || '(首页没有题量数字)';
  out.stateSame = true;
  out.ok = true;
  return out;
}
