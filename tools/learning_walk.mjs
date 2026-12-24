// 仅用全新 --data 目录运行。cdp.mjs tools/learning_walk.mjs <绝对输出目录> http://127.0.0.1:<端口>/?fakevoice
import assert from 'node:assert/strict';
export default async function learningWalk(p) {
  const ev = s => p.eval(s);
  const wait = async s => {
    for (let i = 0; i < 60; i++) {
      if (await ev(s)) return;
      await p.sleep(150);
    }
    throw Error(s);
  };
  await p.reduce();
  const url = p.url + '&notebook&view=map';
  await p.goto(url, 390, 844, true);
  await wait(`document.querySelector('.card[data-id="k-date"]')`);
  assert.ok(await ev("fetch('/api/state').then(r=>r.json()).then(s=>s.testMode && !s.log.length)"));
  await ev(`document.querySelector('.card[data-id="k-date"]').click()`);
  await wait("document.querySelector('.date-read')");
  const count = await ev(`(() => {
    const all = [...document.querySelectorAll('.date-read')];
    for (const b of all) {
      b.click();
      if (b.ariaPressed !== 'true' || document.body.dataset.replayText !== b.dataset.reading) return -1;
      b.click();
      if (b.ariaPressed !== 'false') return -1;
    }
    return all.length;
  })()`);
  assert.equal(count, 20);
  const word = async () => {
    await wait("typeof __replay === 'function'");
    await ev("__replay('n5-1381820-w',false)");
    await wait("document.querySelector('.facts')?.innerText.includes('な形容词')");
    await p.sleep(300);
  };
  await word();
  await p.click('.notebook summary');
  await p.sleep(250);
  await ev(`document.querySelector('.notebook textarea').value = 'この町は静かです'; document.querySelector('.notebook input').value='静かな町' `);
  await p.click('.notebook [data-check]');
  assert.ok(await ev(`document.querySelector('[data-hint]').innerText.includes('句子')`));
  await ev("document.querySelector('.notebook textarea').value += '。'");
  await p.click('.notebook [data-check]');
  for (const style of ['star','highlight','underline','bold']) await p.click(`.notebook [data-style="${style}"]`);
  await p.click('.notebook [data-save]');
  assert.ok(await ev(`document.querySelector('.notebook [data-status]').innerText.includes('已保存在本机')`));
  assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth'));
  await p.shot('notebook');
  await p.goto(url, 390, 844, true);
  await word();
  assert.ok(await ev(`document.querySelector('.notebook textarea').value === 'この町は静かです。' &&
    document.querySelectorAll('.notebook [aria-pressed=true]').length === 4`));
  await p.goto(p.url);
  await word();
  assert.ok(await ev(`!document.querySelector('.notebook') && !document.body.dataset.err`));
  assert.ok(await ev("fetch('/api/state').then(r=>r.json()).then(s=>!s.log.length)"));
  return {dates: count, word: true, notebook: true, answers: 0};
}
