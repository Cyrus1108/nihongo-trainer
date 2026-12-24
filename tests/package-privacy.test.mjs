// 公用的包不带个人记录（CYR-93）：android/build.mjs、android/make_web.mjs、tools/build_phone.mjs 默认做出来的 seed-log.json 一律是 []，
// --log 一律不收；合成的种子只有测试版（安卓 --test、手机版只在本机走查的那一份）才许带；android/check_apk.mjs 查做出来的文件本身，
// 缺了、坏了、有记录都不过，正式版、调试版没有放行的开关。
// 带中文的路径（仓库本身就在上面）：Node 24.6 的 fs.rmSync / cpSync 在那里不删、往别处写乱码名字的文件夹、或者整个进程以 127 退出（2026-12-13 复现）。
//   有几项把仓库和输出都放在带中文的路径上：同一个输出文件夹来回做发布版和走查版不留残留；文件夹里有别人的东西时一个都不删；录音、图和字体照清单都在、内容一样。
// 用法：node --test tests/package-privacy.test.mjs
//   每次在临时文件夹里搭一份最小的项目（页面和接线拷仓库里现在的，题库和配置用合成的），不写仓库里的任何文件，不读 progress/。
//   本机有 Android SDK（build-tools 35.0.0、android-35）和 JDK 时，再真的打两个安装包（正式版、带合成种子的测试版），
//   签名用这次新生成的临时签名文件。没有就跳过这一组（会印出来）。
// 环境变量（都可以不给）：
//   PACKAGE_PRIVACY_TMP          临时文件夹放在哪（默认系统的临时文件夹）。跑完删掉自己建的那一个；PACKAGE_PRIVACY_KEEP=1 时留着
//   PACKAGE_PRIVACY_ANDROID_SRC  打安装包用的 Java 源码文件夹（默认仓库的 android/src；别人正在改 Sync.java 时可以指到一份拷出来的）
//   PACKAGE_PRIVACY_SKIP_APK=1   不打安装包，只跑不用 SDK 的那些
//   ANDROID_SDK                  同 build.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, copyFileSync, unlinkSync, rmdirSync, symlinkSync, lstatSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = mkdtempSync(path.join(process.env.PACKAGE_PRIVACY_TMP || os.tmpdir(), 'pkg-privacy-'));
// 不用 fs.cpSync / rmSync：仓库在带中文的路径上，Node 24.6 在那里不删也不报错，或者整个进程以 127 退出（见上）
const files = d => readdirSync(d).flatMap(f => { const p = path.join(d, f); return statSync(p).isDirectory() ? files(p) : [p]; });
const copyTree = (from, to) => { for (const f of files(from)) { const t = path.join(to, path.relative(from, f)); mkdirSync(path.dirname(t), {recursive: true}); copyFileSync(f, t); } };
const copy = (rel, root) => { const t = path.join(root, rel); mkdirSync(path.dirname(t), {recursive: true}); copyFileSync(path.join(repo, rel), t); };
// 不跟进链接和 junction（下面有一项故意建了指到别处的 junction）：只删链接本身
const rm = d => { if (!existsSync(d)) return; for (const f of readdirSync(d)) { const p = path.join(d, f), st = lstatSync(p); if (st.isDirectory() && !st.isSymbolicLink()) rm(p); else unlinkSync(p); } rmdirSync(d); };
test.after(() => { if (process.env.PACKAGE_PRIVACY_KEEP !== '1') rm(base); else console.log('留着临时文件夹：' + base); });

const realRecord = path.join(base, 'real-record', 'real-progress.txt');   // 不读这台电脑上真的那份记录
const ENV = {...process.env, NIHONGO_REAL_RECORD: realRecord, TEMP: base, TMP: base, TMPDIR: base};
delete ENV.KS_PASS; delete ENV.KS; delete ENV.KS_ALIAS;
const run = (cwd, script, args, env = {}) => spawnSync(process.execPath, [script, ...args], {cwd, env: {...ENV, ...env}, encoding: 'utf8', timeout: 600000});

// 合成的配置：白名单里的几项，加上三项不许带出去的（路径是编的）
const LOCAL_MIRROR = 'G:\\合成网盘\\备份文件夹', LOCAL_AUDIO = 'C:\\Users\\synthetic-user\\素材\\合成录音';
const CONFIG = {newPerDay: 10, reviewCap: 50, focus: 3, share: {vocab: 0.5}, engine: {weak: true}, examDate: '2027-12-05', examDateTentative: true,
  browser: 'chrome', backupMirror: LOCAL_MIRROR, privateAudio: LOCAL_AUDIO, plan: {start: '2026-11-12'}};
const KEEP = ['newPerDay', 'reviewCap', 'focus', 'share', 'engine', 'examDate', 'examDateTentative', 'plan'];
const PACK = {pack: 'synthetic', order: 10, items: [{id: 'syn-1', skill: 'vocab', type: 'choice', q: '合成', answer: 'a', choices: ['a', 'b']}]};
// 合成的记录（用户 A 的样子），一个独特的答案当记号：做出来的东西里不该出现它
const MARK = 'SYNTHETIC-USER-A-ANSWER-7f3c';
const seedLines = n => Array.from({length: n}, (_, i) => JSON.stringify({t: 1765600000000 + i, d: '2026-12-13', item: 'syn-1', ok: i % 2 === 0, ans: MARK})).join('\n') + '\n';

// 合成的录音（相对 app/）：内容各不相同，拷出来以后逐字节比。带 ✗ 的不该被拷出去
const AUDIO = Object.fromEntries([
  'audio/perfect.mp3', 'audio/other.mp3✗', 'audio/sfx/点击.mp3', 'audio/sfx/readme.txt✗', 'audio/lines/l1.mp3', 'audio/lines/index.json',
  'audio/items/i1.mp3', 'audio/items/i2.mp3✗', 'audio/read/r1.mp3', 'audio/read/index.json', 'audio/read/_ab/r1.mp3✗', 'audio/gogogo_4_J_mp3/t1.mp3✗',
].map(k => [k.replace('✗', ''), 'SYN-AUDIO ' + k]));
const ITEM_INDEX = {'syn-1': {file: 'i1.mp3', text: '合成'}, 'syn-gone': {file: 'missing.mp3', text: '没有这个文件'}};
// 合成的图和字体（相对 app/）：页面的 style.css 里 url(assets/…) 引到的每个根都有；带合成录音的根再多这几样
const ASSETS_EXTRA = Object.fromEntries(['assets/fonts/合成.woff2', 'assets/img/notes.txt✗', 'assets/img/sub/深.PNG'].map(k => [k.replace('✗', ''), 'SYN-ASSET ' + k]));
const ASSET_EXT = ['.woff2', '.woff', '.ttf', '.otf', '.webp', '.jpg', '.jpeg', '.gif', '.avif', '.ico', '.wav', '.ogg', '.svg', '.png'];
// app/assets/ 里该拷出去的（照文件夹的先后，子文件夹照原样）
const assetList = (root, rel = 'assets') => { const d = path.join(root, 'app', rel); if (!existsSync(d)) return []; return readdirSync(d).sort().flatMap(f => statSync(path.join(d, f)).isDirectory() ? assetList(root, rel + '/' + f) : ASSET_EXT.includes(path.extname(f).toLowerCase()) ? [rel + '/' + f] : []); };
// 照 build_phone 的规矩，这套合成录音和图该进哪一次发布（源里少了的不算）
const phoneLists = root => {
  const ok = f => !f.startsWith('audio/') || existsSync(path.join(root, 'app', f));
  return {first: [...['state.json', 'seed-log.json', 'audio/perfect.mp3', 'audio/sfx/点击.mp3', 'audio/lines/index.json', 'audio/lines/l1.mp3', 'audio/items/i1.mp3'].filter(ok), ...assetList(root)],
    second: ['audio/read/index.json', 'audio/read/r1.mp3'].filter(ok)};
};

let nRoot = 0;
// 最小的项目：make_web、build_phone、check_apk、build.mjs 照「自己所在的仓库」找文件，所以整套放在一个新的根下
// parent：放在哪个文件夹底下（默认 base）；name：根的名字（默认 root-<n>）；audio：放一套合成的录音（见 AUDIO）
function makeRoot({apk = false, packExtra = null, parent = base, name = null, audio = false} = {}) {
  const root = path.join(parent, name || 'root-' + (++nRoot));
  if (name) ++nRoot;
  for (const rel of ['android/make_web.mjs', 'android/check_apk.mjs', 'android/build.mjs', 'android/web/android.js',
    'app/index.html', 'app/app.js', 'app/style.css', 'app/core.js', 'tools/build_phone.mjs', 'tools/phone/phone.js', 'tools/phone/phone.css']) copy(rel, root);
  for (const d of ['audio', 'audio/sfx', 'audio/lines', 'audio/items', 'audio/read']) mkdirSync(path.join(root, 'app', d), {recursive: true});
  writeFileSync(path.join(root, 'app/audio/items/index.json'), audio ? JSON.stringify(ITEM_INDEX) : '{}');
  const refs = [...readFileSync(path.join(root, 'app/style.css'), 'utf8').matchAll(/url\(\s*['"]?(assets\/[^'")\s?#]+)/g)].map(m => m[1]);
  const synth = {...Object.fromEntries(refs.map(r => [r, 'SYN-ASSET ' + r])), ...(audio ? {...AUDIO, ...ASSETS_EXTRA} : {})};
  for (const [rel, text] of Object.entries(synth)) { const f = path.join(root, 'app', rel); mkdirSync(path.dirname(f), {recursive: true}); writeFileSync(f, text); }
  mkdirSync(path.join(root, 'content'), {recursive: true});
  writeFileSync(path.join(root, 'content/synthetic.json'), JSON.stringify(packExtra ? {...PACK, ...packExtra} : PACK));
  writeFileSync(path.join(root, 'config.json'), JSON.stringify(CONFIG, null, 2));
  if (apk) {
    for (const rel of ['android/AndroidManifest.xml', 'android/shell_version.txt']) copy(rel, root);
    copyTree(path.join(repo, 'android/res'), path.join(root, 'android/res'));
    copyTree(process.env.PACKAGE_PRIVACY_ANDROID_SRC ? path.resolve(process.env.PACKAGE_PRIVACY_ANDROID_SRC) : path.join(repo, 'android/src'), path.join(root, 'android/src'));
  }
  return root;
}
const tmpFile = (name, text) => { const f = path.join(base, 'in-' + (++nRoot) + '-' + name); writeFileSync(f, text); return f; };
const outDir = name => path.join(base, 'out-' + (++nRoot) + '-' + name);
const readJson = f => JSON.parse(readFileSync(f, 'utf8'));
const lines = r => (r.stdout || '') + (r.stderr || '');
// check_apk 的结论：退出码，加上「不过」的那几行
const notPassed = r => (r.stdout || '').split(/\r?\n/).filter(l => l.startsWith('不过')).join('\n');

function assertCleanWeb(dir, {phone = false} = {}) {
  assert.equal(readFileSync(path.join(dir, 'seed-log.json'), 'utf8'), '[]', 'seed-log.json 逐字是 []');
  const st = readJson(path.join(dir, 'state.json'));
  assert.deepEqual(Object.keys(st.config), KEEP, '配置只有白名单里的几项，顺序照 config.json');
  assert.ok(!st.testMode, '不是测试版');
  for (const f of ['index.html', 'state.json', ...(phone ? ['local.html'] : [])]) {
    const t = readFileSync(path.join(dir, f), 'utf8');
    for (const v of [LOCAL_MIRROR, LOCAL_AUDIO, JSON.stringify(LOCAL_MIRROR).slice(1, -1), JSON.stringify(LOCAL_AUDIO).slice(1, -1), MARK]) assert.ok(!t.includes(v), `${f} 里没有本机配置的值、没有合成记录的记号`);
  }
}

/* ======================= make_web.mjs（装进安装包、发布的内容都用它） ======================= */
test('工作树打包也拒绝主仓库 progress 里的测试种子', () => {
  const root = makeRoot(), main = makeRoot();
  const file = path.join(main, 'progress', 'reviews.jsonl');
  mkdirSync(path.dirname(file));
  writeFileSync(file, seedLines(1));
  writeFileSync(path.join(root, '.git'), 'gitdir: ' + path.relative(root, path.join(main, '.git', 'worktrees', 'demo')) + '\n');
  for (const [script, flags] of [['android/make_web.mjs', ['--test', '1']], ['tools/build_phone.mjs', []]]) {
    const out = outDir('linked');
    const r = run(root, script, ['--out', out, ...flags, '--test-seed', file]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /真的进度文件夹/);
    assert.ok(!existsSync(out));
  }
});

test('make_web：默认不带记录，seed-log.json 是 []，配置照白名单，check_apk --web 过', () => {
  const root = makeRoot(), out = outDir('web');
  const r = run(root, 'android/make_web.mjs', ['--out', out]);
  assert.equal(r.status, 0, lines(r));
  assert.match(r.stdout, /种子记录是空的/);
  assertCleanWeb(out);
  const c = run(root, 'android/check_apk.mjs', ['--web', out]);
  assert.equal(c.status, 0, lines(c));
  assert.match(c.stdout, /过 {4}seed-log\.json 是空的 \[\]/);
});

test('make_web：--log 一律不收（带不带 --test 都一样），什么都不写，记录里的东西不出现在输出里', () => {
  const root = makeRoot(), log = tmpFile('a.jsonl', seedLines(3));
  for (const extra of [[], ['--test', '1']]) {
    const out = outDir('web-log');
    const r = run(root, 'android/make_web.mjs', ['--out', out, '--log', log, ...extra]);
    assert.equal(r.status, 2, lines(r));
    assert.match(r.stderr, /--log 不再收/);
    assert.ok(!existsSync(out), '没有输出文件夹');
    assert.ok(!lines(r).includes(MARK));
  }
});

test('make_web：--test-seed 只给测试版；坏行、真的进度文件夹里的文件都停下，什么都不写', () => {
  const root = makeRoot(), seed = tmpFile('a.jsonl', seedLines(2));
  const cases = [
    [['--test-seed', seed], 2, /只给测试版/],
    [['--test', '0', '--test-seed', seed], 2, /只给测试版/],
    [['--test', '1', '--test-seed'], 2, /后面要给一个文件/],
    [['--test', '1', '--test-seed', tmpFile('bad.jsonl', seedLines(1) + '{"item": "x"}\n')], 1, /第 2 行不是一条记录/],
    [['--test', '1', '--test-seed', tmpFile('broken.jsonl', '{"t":1,"d":"2026-12-13","item":"a"\n')], 1, /第 1 行不是一条记录/],
    [['--test', '1', '--test-seed', path.join(base, 'no-such-file.jsonl')], 1, /读不了/],
    [['--unknown', 'x'], 2, /不认识的参数/],
  ];
  for (const [args, code, msg] of cases) {
    const out = outDir('web-bad');
    const r = run(root, 'android/make_web.mjs', ['--out', out, ...args]);
    assert.equal(r.status, code, args.join(' ') + '\n' + lines(r));
    assert.match(r.stderr, msg);
    assert.ok(!existsSync(out), '没有输出文件夹：' + args.join(' '));
  }
  // 主文件夹的 progress/ 里的
  mkdirSync(path.join(root, 'progress'), {recursive: true});
  const inProgress = path.join(root, 'progress', 'reviews.jsonl');
  writeFileSync(inProgress, seedLines(2));
  // real-progress.txt 记着的文件夹里的（这里用测试自己的一份记录，不碰电脑上真的那份）
  const realDir = path.join(base, 'pretend-real-progress');
  mkdirSync(realDir, {recursive: true}); mkdirSync(path.dirname(realRecord), {recursive: true});
  writeFileSync(realRecord, realDir + '\n');
  const inReal = path.join(realDir, 'reviews.jsonl');
  writeFileSync(inReal, seedLines(2));
  for (const f of [inProgress, inReal]) {
    const out = outDir('web-real');
    const r = run(root, 'android/make_web.mjs', ['--out', out, '--test', '1', '--test-seed', f]);
    assert.equal(r.status, 1, lines(r));
    assert.match(r.stderr, /在真的进度文件夹里/);
    assert.ok(!existsSync(out));
  }
  unlinkSync(realRecord);
});

test('make_web：测试版带合成种子，check_apk 不开 --allow-test-seed 就不过，开了才过', () => {
  const root = makeRoot(), out = outDir('web-test'), seed = tmpFile('a.jsonl', seedLines(5));
  const r = run(root, 'android/make_web.mjs', ['--out', out, '--test', '1', '--test-seed', seed]);
  assert.equal(r.status, 0, lines(r));
  assert.equal(readJson(path.join(out, 'seed-log.json')).length, 5);
  assert.equal(readJson(path.join(out, 'state.json')).testMode, true);
  const strict = run(root, 'android/check_apk.mjs', ['--web', out]);
  assert.equal(strict.status, 1);
  assert.match(notPassed(strict), /seed-log\.json 是空的 \[\].*里面有 5 条/);
  const allowed = run(root, 'android/check_apk.mjs', ['--web', out, '--allow-test-seed']);
  assert.equal(allowed.status, 0, lines(allowed));
  // 测试版不给种子：照样是空的
  const out2 = outDir('web-test-empty');
  assert.equal(run(root, 'android/make_web.mjs', ['--out', out2, '--test', '1']).status, 0);
  assert.equal(readFileSync(path.join(out2, 'seed-log.json'), 'utf8'), '[]');
});

test('make_web：做出来的东西里出现本机配置的值或 X:\\Users\\… 的路径就停下（写完读回来查的那一步）', () => {
  for (const [extra, what] of [[{note: LOCAL_AUDIO}, '本机配置的值'], [{note: 'D:\\Users\\someone\\notes'}, 'Users 路径']]) {
    const root = makeRoot({packExtra: extra}), out = outDir('web-leak');
    const r = run(root, 'android/make_web.mjs', ['--out', out]);
    assert.equal(r.status, 1, what + '\n' + lines(r));
    assert.match(r.stderr, /配置里没带的值|本机用户文件夹的路径/);
    assert.ok(!r.stderr.includes(LOCAL_AUDIO), '值不打印');
  }
});

/* ======================= tools/build_phone.mjs（手机网页版：只能空种子发布） ======================= */
test('build_phone：不用再给 --log；默认 seed-log.json 是 []，发布清单带着它，配置照白名单，check_apk --web 过', () => {
  const root = makeRoot(), out = outDir('phone');
  const r = run(root, 'tools/build_phone.mjs', ['--out', out]);
  assert.equal(r.status, 0, lines(r));
  assertCleanWeb(out, {phone: true});
  assert.ok(readJson(path.join(out, 'files-1.json')).includes('seed-log.json'));
  assert.ok(!existsSync(path.join(out, '.local-test-only')));
  const c = run(root, 'android/check_apk.mjs', ['--web', out]);
  assert.equal(c.status, 0, lines(c));
  // --engine 照旧能用
  const out2 = outDir('phone-engine');
  const e = run(root, 'tools/build_phone.mjs', ['--out', out2, '--engine', '{"firstGap":3}']);
  assert.equal(e.status, 0, lines(e));
  assert.deepEqual(readJson(path.join(out2, 'state.json')).config.engine, {weak: true, firstGap: 3});
});

test('build_phone：--log、不认识的参数都停下，什么都不写', () => {
  const root = makeRoot(), log = tmpFile('a.jsonl', seedLines(3));
  for (const [args, msg] of [[['--log', log], /--log 不再收/], [['--seed', log], /不认识的参数/], [['stray'], /看不懂的参数/], [['--test-seed'], /后面要给一个文件/]]) {
    const out = outDir('phone-bad');
    const r = run(root, 'tools/build_phone.mjs', ['--out', out, ...args]);
    assert.equal(r.status, 2, args.join(' ') + '\n' + lines(r));
    assert.match(r.stderr, msg);
    assert.ok(!existsSync(out));
    assert.ok(!lines(r).includes(MARK));
  }
  const r = run(root, 'tools/build_phone.mjs', ['--log', log]);   // 原来的用法（只给 --log）：同样停下
  assert.equal(r.status, 2);
});

test('build_phone：--test-seed 做出只在本机走查的一份（.local-test-only，没有发布清单），check_apk 不开放行就不过', () => {
  const root = makeRoot(), out = outDir('phone-test'), seed = tmpFile('a.jsonl', seedLines(4));
  const r = run(root, 'tools/build_phone.mjs', ['--out', out, '--test-seed', seed]);
  assert.equal(r.status, 0, lines(r));
  assert.equal(readJson(path.join(out, 'seed-log.json')).length, 4);
  assert.ok(existsSync(path.join(out, '.local-test-only')));
  assert.ok(!existsSync(path.join(out, 'files-1.json')) && !existsSync(path.join(out, 'files-2.json')));
  assert.ok(!readJson(path.join(out, 'state.json')).testMode, '手机版不打开页面的测试开关');
  assert.equal(run(root, 'android/check_apk.mjs', ['--web', out]).status, 1);
  const ok = run(root, 'android/check_apk.mjs', ['--web', out, '--allow-test-seed']);
  assert.equal(ok.status, 0, lines(ok));
  // 同一个输出文件夹再做一份正式的：认得出是自己做的，清掉重做，种子回到 []
  const again = run(root, 'tools/build_phone.mjs', ['--out', out]);
  assert.equal(again.status, 0, lines(again));
  assert.equal(readFileSync(path.join(out, 'seed-log.json'), 'utf8'), '[]');
  assert.ok(!existsSync(path.join(out, '.local-test-only')) && existsSync(path.join(out, 'files-1.json')));
  // 真的进度文件夹里的文件不读
  mkdirSync(path.join(root, 'progress'), {recursive: true});
  writeFileSync(path.join(root, 'progress', 'reviews.jsonl'), seedLines(1));
  const out3 = outDir('phone-real');
  const real = run(root, 'tools/build_phone.mjs', ['--out', out3, '--test-seed', path.join(root, 'progress', 'reviews.jsonl')]);
  assert.equal(real.status, 1);
  assert.match(real.stderr, /在真的进度文件夹里/);
  assert.ok(!existsSync(out3));
});

/* ======================= 带中文的路径（仓库本身就在带中文的路径上） ======================= */
// Node 24.6 在 Windows 上：fs.rmSync 碰到带中文的路径不删也不报错，最后一级是中文时整个进程以 127 退出；
// fs.cpSync 拷文件夹会在别处写出乱码名字的文件夹再退出（2026-12-13 复现，CYR-93）。下面几项的仓库和输出都放在带中文、带空格和全角括号的路径上
const zhDir = name => { const d = path.join(base, '中文 路径（' + name + '）'); mkdirSync(d, {recursive: true}); return d; };
const treeOf = d => files(d).map(f => path.relative(d, f).split(path.sep).join('/')).sort();
const snapshot = d => Object.fromEntries(files(d).map(f => [path.relative(d, f), readFileSync(f).toString('base64')]));
function assertPhoneOut(root, out, {test: isTest}) {
  const {first, second} = phoneLists(root);
  assert.deepEqual(treeOf(out), ['index.html', 'local.html', ...first, ...second, ...(isTest ? ['.local-test-only'] : ['files-1.json', 'files-2.json'])].sort(), '文件一个不多一个不少');
  for (const f of [...first, ...second].filter(f => /^(audio|assets)\//.test(f))) assert.ok(readFileSync(path.join(out, f)).equals(readFileSync(path.join(root, 'app', f))), '内容和 app/ 里的一样：' + f);
  if (!isTest) {
    assert.deepEqual(readJson(path.join(out, 'files-1.json')), first);
    assert.deepEqual(readJson(path.join(out, 'files-2.json')), second);
  }
}

test('build_phone（中文路径）：同一个输出文件夹 发布版→走查版→发布版，发布清单和 .local-test-only 没有残留，录音照清单都在', () => {
  const zh = zhDir('切换'), root = makeRoot({parent: zh, name: '仓库', audio: true}), out = path.join(zh, '输出（同一个）'), seed = path.join(zh, '合成种子.jsonl');
  writeFileSync(seed, seedLines(3));
  const build = args => { const r = run(root, 'tools/build_phone.mjs', ['--out', out, ...args]); assert.equal(r.status, 0, args.join(' ') + '\n' + lines(r)); return r; };
  const check = extra => run(root, 'android/check_apk.mjs', ['--web', out, ...extra]);

  build([]);
  assertPhoneOut(root, out, {test: false});
  assertCleanWeb(out, {phone: true});
  assert.equal(check([]).status, 0);

  build(['--test-seed', seed]);
  assertPhoneOut(root, out, {test: true});
  assert.equal(readJson(path.join(out, 'seed-log.json')).length, 3);
  assert.equal(check([]).status, 1, '带种子的那一份不开放行不过');
  assert.equal(check(['--allow-test-seed']).status, 0);

  // 源里少了一个录音和一张图、又改了一个录音：再做发布版时少了的不许留在输出里，改了的要是新的
  unlinkSync(path.join(root, 'app/audio/sfx/点击.mp3'));
  unlinkSync(path.join(root, 'app/assets/img/sub/深.PNG'));
  writeFileSync(path.join(root, 'app/audio/read/r1.mp3'), 'SYN-AUDIO changed');
  build([]);
  assertPhoneOut(root, out, {test: false});
  assert.ok(!readJson(path.join(out, 'files-1.json')).includes('audio/sfx/点击.mp3'));
  assert.ok(!existsSync(path.join(out, 'assets/img/sub')), '源里空了的子文件夹不留在输出里');
  assertCleanWeb(out, {phone: true});
  assert.equal(check([]).status, 0);

  // 再反过来一次：走查版里没有发布清单
  build(['--test-seed', seed]);
  assertPhoneOut(root, out, {test: true});
});

test('build_phone（中文路径）：输出文件夹里有一个不是它做的东西就停下，一个文件都不删', () => {
  const zh = zhDir('别人的东西'), root = makeRoot({parent: zh, name: '仓库', audio: true}), seed = path.join(zh, '合成种子.jsonl');
  writeFileSync(seed, seedLines(2));
  const outside = path.join(zh, '外面的文件夹');
  mkdirSync(outside, {recursive: true}); writeFileSync(path.join(outside, '别删.mp3'), 'outside');
  const W = (d, f, text) => { mkdirSync(path.dirname(path.join(d, f)), {recursive: true}); writeFileSync(path.join(d, f), text); };
  const cases = [
    ['发布版旁边多了一份自己的笔记', [], d => W(d, '我的笔记.txt', '别删')],
    ['走查版的录音文件夹里多了一个别的文件', ['--test-seed', seed], d => W(d, 'audio/sfx/自己的.wav', 'x')],
    ['多了一个子文件夹', [], d => W(d, '备份/旧的.json', '[]')],
    ['audio 底下多了不认识的文件夹', [], d => W(d, 'audio/read/_ab/r1.mp3', 'x')],
    ['顶层多了一个 mp3', [], d => W(d, 'perfect.mp3', 'x')],
    ['assets 底下多了一个不是图和字体的文件', [], d => W(d, 'assets/img/说明.txt', 'x')],
  ];
  let junction = false;
  try { const probe = path.join(zh, '探链接'); symlinkSync(outside, probe, 'junction'); unlinkSync(probe); junction = true; } catch (e) { console.log('这台机器建不了 junction，跳过那一种：' + e.code); }
  if (junction) cases.push(['audio/read 是指到外面的 junction', [], d => { const p = path.join(d, 'audio', 'read'); for (const f of readdirSync(p)) unlinkSync(path.join(p, f)); rmdirSync(p); symlinkSync(outside, p, 'junction'); }]);
  cases.forEach(([what, args, change], i) => {
    const out = path.join(zh, '输出-' + i);
    assert.equal(run(root, 'tools/build_phone.mjs', ['--out', out, ...args]).status, 0, what);
    change(out);
    const before = snapshot(out), outBefore = snapshot(outside);
    for (const again of [[], ['--test-seed', seed]]) {
      const r = run(root, 'tools/build_phone.mjs', ['--out', out, ...again]);
      assert.equal(r.status, 1, what + '\n' + lines(r));
      assert.match(r.stderr, /不是这个脚本做的东西，一个都没删/, what);
      assert.deepEqual(snapshot(out), before, what + '：一个文件都没动');
      assert.deepEqual(snapshot(outside), outBefore, what + '：外面的文件夹没动');
    }
  });
  // 没有自己的标记却有东西：照旧停下，不删
  const plain = path.join(zh, '别人的文件夹');
  W(plain, '别的.txt', 'x'); W(plain, 'index.html', '<p>别人的</p>');
  const plainBefore = snapshot(plain);
  const r1 = run(root, 'tools/build_phone.mjs', ['--out', plain]);
  assert.equal(r1.status, 1); assert.match(r1.stderr, /已经有别的东西/); assert.deepEqual(snapshot(plain), plainBefore);
  // --out 指着一个文件
  const file = path.join(zh, '是文件.txt'); writeFileSync(file, '别动');
  const r2 = run(root, 'tools/build_phone.mjs', ['--out', file]);
  assert.equal(r2.status, 1, lines(r2)); assert.match(r2.stderr, /不是文件夹/); assert.equal(readFileSync(file, 'utf8'), '别动');
  // 种子不对：停在动手之前，上一次的输出原样
  const out3 = path.join(zh, '输出-种子坏了');
  assert.equal(run(root, 'tools/build_phone.mjs', ['--out', out3]).status, 0);
  const before3 = snapshot(out3);
  const r3 = run(root, 'tools/build_phone.mjs', ['--out', out3, '--test-seed', tmpFile('bad.jsonl', '{"t":"1","d":"2026-12-13","item":"syn-1"}\n')]);
  assert.equal(r3.status, 1); assert.match(r3.stderr, /第 1 行不是一条记录/); assert.deepEqual(snapshot(out3), before3);
});

test('build_phone：页面 url(assets/…) 引到的图 app/ 里没有就停下（发出去背景会是空的）', () => {
  const root = makeRoot({audio: true}), out = outDir('phone-asset');
  const ref = [...readFileSync(path.join(root, 'app/style.css'), 'utf8').matchAll(/url\(\s*['"]?(assets\/[^'")\s?#]+)/g)].map(m => m[1])[0];
  assert.ok(ref, 'style.css 里还引着 assets/ 底下的图；不引了这一项就没用了，要改');
  assert.equal(run(root, 'tools/build_phone.mjs', ['--out', out]).status, 0);
  assert.ok(readJson(path.join(out, 'files-1.json')).includes(ref), '引到的图在第一次发布的清单里');
  unlinkSync(path.join(root, 'app', ref));
  const r = run(root, 'tools/build_phone.mjs', ['--out', out]);
  assert.equal(r.status, 1, lines(r));
  assert.match(r.stderr, /页面引到的这些文件 app\/ 里没有/);
  assert.ok(r.stderr.includes(ref));
});

test('make_web（中文路径）：同一个输出文件夹 正式→测试带种子→正式，没有残留，录音都在', () => {
  const zh = zhDir('安卓页面'), root = makeRoot({parent: zh, name: '仓库', audio: true}), out = path.join(zh, '输出（安卓）'), seed = path.join(zh, '合成种子.jsonl');
  writeFileSync(seed, seedLines(2));
  const audio = ['audio/perfect.mp3', 'audio/sfx/点击.mp3', 'audio/lines/index.json', 'audio/lines/l1.mp3', 'audio/items/i1.mp3', 'audio/read/index.json', 'audio/read/r1.mp3'];
  const expect = () => ['.android-web', 'index.html', 'state.json', 'seed-log.json', ...audio.filter(f => existsSync(path.join(root, 'app', f))), ...assetList(root)].sort();
  const build = args => { const r = run(root, 'android/make_web.mjs', ['--out', out, ...args]); assert.equal(r.status, 0, lines(r)); };
  build([]);
  assert.deepEqual(treeOf(out), expect()); assertCleanWeb(out);
  for (const f of audio) assert.ok(readFileSync(path.join(out, f)).equals(readFileSync(path.join(root, 'app', f))), f);
  build(['--test', '1', '--test-seed', seed]);
  assert.deepEqual(treeOf(out), expect());
  assert.equal(readJson(path.join(out, 'state.json')).testMode, true);
  assert.equal(readJson(path.join(out, 'seed-log.json')).length, 2);
  assert.equal(run(root, 'android/check_apk.mjs', ['--web', out, '--allow-test-seed']).status, 0);
  unlinkSync(path.join(root, 'app/audio/lines/l1.mp3'));
  build([]);
  assert.deepEqual(treeOf(out), expect()); assertCleanWeb(out);
  assert.equal(run(root, 'android/check_apk.mjs', ['--web', out]).status, 0);
});

// 看着像记录、其实不是的种子（一行一条，每一行都要有 item 字符串、d 是 YYYY-MM-DD、t 是数字）
const FAKE_SEEDS = [
  ['t 是字符串', '{"t":"1765600000000","d":"2026-12-13","item":"syn-1"}\n'],
  ['d 不是日期的样子', '{"t":1,"d":"2026/12/13","item":"syn-1"}\n'],
  ['item 是数字', '{"t":1,"d":"2026-12-13","item":1}\n'],
  ['一行是一列', '[{"t":1,"d":"2026-12-13","item":"syn-1"}]\n'],
  ['一行是 null', 'null\n'],
  ['一行是数字', '42\n'],
  ['整份是一个 JSON 数组', '[\n{"t":1,"d":"2026-12-13","item":"syn-1"}\n]\n'],
  ['前面几行对、最后一行坏了', seedLines(2) + '{"t":1,"d":"2026-12-13"}\n'],
];
test('假种子：make_web、build_phone 都在动手之前停下，不建输出；中文路径上的真进度文件夹照样认得出', () => {
  const zh = zhDir('假种子'), root = makeRoot({parent: zh, name: '仓库'});
  for (const [what, text] of FAKE_SEEDS) {
    const seed = path.join(zh, '种子-' + (++nRoot) + '.jsonl'); writeFileSync(seed, text);
    for (const [script, extra] of [['android/make_web.mjs', ['--test', '1']], ['tools/build_phone.mjs', []]]) {
      const out = path.join(zh, '输出-' + (++nRoot));
      const r = run(root, script, ['--out', out, ...extra, '--test-seed', seed]);
      assert.equal(r.status, 1, `${script} ${what}\n${lines(r)}`);
      assert.match(r.stderr, /行不是一条记录/, `${script} ${what}`);
      assert.ok(!existsSync(out), `${script} ${what}：没有输出文件夹`);
    }
  }
  // real-progress.txt 记着一个带中文的文件夹（大小写不同也算同一个）
  const realDir = path.join(zh, '真的进度（假装）');
  mkdirSync(realDir, {recursive: true}); mkdirSync(path.dirname(realRecord), {recursive: true});
  writeFileSync(path.join(realDir, '作答.jsonl'), seedLines(1));
  for (const recorded of [realDir, realDir.toUpperCase()]) {
    writeFileSync(realRecord, recorded + '\n');
    for (const [script, extra] of [['android/make_web.mjs', ['--test', '1']], ['tools/build_phone.mjs', []]]) {
      const out = path.join(zh, '输出-' + (++nRoot));
      const r = run(root, script, ['--out', out, ...extra, '--test-seed', path.join(realDir, '作答.jsonl')]);
      assert.equal(r.status, 1, script + '\n' + lines(r));
      assert.match(r.stderr, /在真的进度文件夹里/);
      assert.ok(!existsSync(out));
    }
  }
  unlinkSync(realRecord);
});

test('check_apk --web（中文路径）：手机版走查那一份，种子里有假记录、标记没了、多了发布清单，放行也不过', () => {
  const zh = zhDir('查手机版'), root = makeRoot({parent: zh, name: '仓库', audio: true}), seed = path.join(zh, '合成种子.jsonl');
  writeFileSync(seed, seedLines(2));
  const good = path.join(zh, '走查那一份');
  assert.equal(run(root, 'tools/build_phone.mjs', ['--out', good, '--test-seed', seed]).status, 0);
  const W = (d, f, text) => writeFileSync(path.join(d, f), text);
  const cases = [
    ['种子里有 null', d => W(d, 'seed-log.json', '[null]'), /每一条都是记录/],
    ['种子里有一列', d => W(d, 'seed-log.json', '[[]]'), /每一条都是记录/],
    ['t 是字符串', d => W(d, 'seed-log.json', '[{"t":"1","d":"2026-12-13","item":"syn-1"}]'), /每一条都是记录/],
    ['没有 .local-test-only', d => unlinkSync(path.join(d, '.local-test-only')), /标着测试版/],
    ['多了 files-2.json', d => W(d, 'files-2.json', '[]'), /没有发布清单/],
  ];
  for (const [what, change, expect] of cases) {
    const d = path.join(zh, '变体-' + (++nRoot)); copyTree(good, d); change(d);
    const r = run(root, 'android/check_apk.mjs', ['--web', d, '--allow-test-seed']);
    assert.equal(r.status, 1, what + '\n' + lines(r));
    assert.match(notPassed(r), expect, what);
  }
  assert.equal(run(root, 'android/check_apk.mjs', ['--web', good, '--allow-test-seed']).status, 0, '没动过的那一份放行就过');
  assert.match(notPassed(run(root, 'android/check_apk.mjs', ['--web', good])), /是空的 \[\].*里面有 2 条/, '不放行不过');
});

/* ======================= check_apk.mjs --web：拒绝和漏检 ======================= */
test('check_apk --web：缺了、坏了、有记录、没标测试版、配置多了、漏出本机路径，都不过（看文件本身，不看参数）', () => {
  const root = makeRoot(), good = outDir('web-good');
  assert.equal(run(root, 'android/make_web.mjs', ['--out', good]).status, 0);
  const variant = (name, change) => { const d = outDir(name); copyTree(good, d); change(d); return d; };
  const W = (d, f, text) => writeFileSync(path.join(d, f), text);
  const st = d => readJson(path.join(d, 'state.json'));
  const cases = [
    ['没有 seed-log.json', d => unlinkSync(path.join(d, 'seed-log.json')), [], /页面那一份里有 seed-log\.json/],
    ['坏的 seed-log.json', d => W(d, 'seed-log.json', '[{"t":1'), [], /读得懂，是 JSON 的一列/],
    ['不是一列', d => W(d, 'seed-log.json', '{}'), [], /读得懂，是 JSON 的一列/],
    ['空文件', d => W(d, 'seed-log.json', ''), [], /读得懂，是 JSON 的一列/],
    ['有一条记录', d => W(d, 'seed-log.json', '[' + seedLines(1).trim() + ']'), [], /是空的 \[\]/],
    ['放行了但没标测试版', d => W(d, 'seed-log.json', '[' + seedLines(1).trim() + ']'), ['--allow-test-seed'], /标着测试版/],
    ['放行了但记录不像记录', d => { W(d, 'seed-log.json', '[{"x":1}]'); W(d, 'state.json', JSON.stringify({...st(d), testMode: true})); }, ['--allow-test-seed'], /每一条都是记录/],
    ['放行了、标了测试版，却带着发布清单', d => { W(d, 'seed-log.json', '[' + seedLines(1).trim() + ']'); W(d, '.local-test-only', 'x'); W(d, 'files-1.json', '[]'); }, ['--allow-test-seed'], /没有发布清单/],
    ['没有 state.json', d => unlinkSync(path.join(d, 'state.json')), [], /读得懂的 state\.json/],
    ['配置多了一项', d => { const s = st(d); s.config.backupMirror = 'x'; W(d, 'state.json', JSON.stringify(s)); }, [], /白名单里的几项.*backupMirror/],
    ['state.json 里漏出本机配置的值', d => { const s = st(d); s.packs[0].note = LOCAL_MIRROR; W(d, 'state.json', JSON.stringify(s)); }, [], /config\.json 里没带的/],
    ['页面里有 Users 路径', d => W(d, 'index.html', readFileSync(path.join(d, 'index.html'), 'utf8') + '<!-- E:/Users/somebody/x -->'), [], /本机用户文件夹的路径/],
    ['页面里有 JWT 形状的令牌', d => W(d, 'state.json', JSON.stringify({...st(d), tok: 'eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.c2lnbmF0dXJlMTIz'})), [], /JWT/],
    ['有 reviews.jsonl', d => W(d, 'reviews.jsonl', seedLines(1)), [], /reviews\.jsonl/],
  ];
  for (const [what, change, extra, expect] of cases) {
    const d = variant('v', change);
    const r = run(root, 'android/check_apk.mjs', ['--web', d, ...extra]);
    assert.equal(r.status, 1, what + '\n' + lines(r));
    assert.match(notPassed(r), expect, what + '\n' + lines(r));
  }
  assert.equal(run(root, 'android/check_apk.mjs', ['--web', good]).status, 0, '没动过的那一份照样过');
});

test('check_apk：放行开关只认测试版，正式版、调试版给了直接停下；参数不对也停下', () => {
  const root = makeRoot(), dummy = tmpFile('dummy.apk', 'not a zip');
  for (const args of [[dummy, '--allow-test-seed'], [dummy, '--mode', 'release', '--allow-test-seed'], [dummy, '--mode', 'debug', '--allow-test-seed'],
    [dummy, '--mode', 'test', '--allow-test-seed', 'yes'], [dummy, '--mode', 'other'], [dummy, '--bypass'], [dummy, 'extra'],
    ['--web', base, '--mode', 'release'], ['--web', path.join(base, 'nope')], ['--web']]) {
    const r = run(root, 'android/check_apk.mjs', args);
    assert.equal(r.status, 2, args.join(' ') + '\n' + lines(r));
  }
});

/* ======================= build.mjs 的参数（不用 SDK：都在动手之前停下） ======================= */
test('build.mjs：--log 不收；--test-seed 只跟 --test；都在动手之前停下，不建 build/', () => {
  const root = makeRoot(), seed = tmpFile('a.jsonl', seedLines(2));
  const cases = [
    [['--log', seed], /--log 不再收/], [['--sync', seed, '--log', seed], /--log 不再收/], [['--test', '--log', seed], /--log 不再收/],
    [['--test-seed', seed], /只给测试版/], [['--debug', '--test-seed', seed], /只给测试版/], [['--test', '0', '--test-seed', seed], /只给测试版/],
    [['--test', '--test-seed'], /后面要给一个文件/], [['--test', '--test-seed', path.join(base, 'no-such.jsonl')], /找不到 --test-seed/], [['--personal-seed', seed], /不认识的参数/],
  ];
  for (const [args, msg] of cases) {
    const r = run(root, 'android/build.mjs', args, {KS_PASS: 'unused-synthetic'});
    assert.equal(r.status, 2, args.join(' ') + '\n' + lines(r));
    assert.match(r.stderr, msg, args.join(' '));
    assert.ok(!existsSync(path.join(root, 'android', 'build')), '没建 build/');
  }
});

test('三处白名单一样：make_web、build_phone、check_apk', () => {
  const list = f => { const m = readFileSync(path.join(repo, f), 'utf8').match(/const KEEP_CFG = (\[[^\]]*\]);/); assert.ok(m, f); return JSON.parse(m[1].replace(/'/g, '"')); };
  const a = list('android/make_web.mjs');
  assert.deepEqual(a, KEEP);
  assert.deepEqual(list('tools/build_phone.mjs'), a);
  assert.deepEqual(list('android/check_apk.mjs'), a);
});

/* ======================= 真的打安装包（要本机的 SDK 和 JDK） ======================= */
const SDK = process.env.ANDROID_SDK || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
const BT = path.join(SDK, 'build-tools', '35.0.0');
const hasTool = (c, arg) => spawnSync(c, [arg], {encoding: 'utf8'}).status === 0;   // keytool 不认 -version
const apkSkip = process.env.PACKAGE_PRIVACY_SKIP_APK === '1' ? 'PACKAGE_PRIVACY_SKIP_APK=1'
  : !existsSync(path.join(BT, 'aapt2.exe')) || !existsSync(path.join(SDK, 'platforms', 'android-35', 'android.jar')) ? '没有 Android SDK（build-tools 35.0.0、android-35）'
  : !hasTool('javac', '-version') || !hasTool('java', '-version') || !hasTool('keytool', '-help') ? '没有 JDK（javac、keytool）' : false;

// 读安装包（zip）里的一个条目；没有回 undefined
function zipEntry(apk, name) {
  const buf = readFileSync(apk);
  let e = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  let p = buf.readUInt32LE(e + 16);
  for (let n = buf.readUInt16LE(e + 10); n > 0; n--) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), loff = buf.readUInt32LE(p + 42);
    if (buf.slice(p + 46, p + 46 + nlen).toString('utf8') === name) {
      const at = loff + 30 + buf.readUInt16LE(loff + 26) + buf.readUInt16LE(loff + 28), raw = buf.slice(at, at + csize);
      return method === 0 ? raw : inflateRawSync(raw);
    }
    p += 46 + nlen + xlen + clen;
  }
  return undefined;
}
// 改安装包里的 seed-log.json（aapt remove / add，在安装包所在的文件夹里用相对路径跑）。签名会失效，check_apk 不查签名
function tamper(apk, name, seedText, stateChange) {
  const dir = path.join(base, 'tamper-' + (++nRoot)); mkdirSync(path.join(dir, 'assets', 'www'), {recursive: true});
  const to = path.join(dir, name); copyFileSync(apk, to);
  const aapt = (...a) => execFileSync(path.join(BT, 'aapt.exe'), a, {cwd: dir, stdio: 'pipe'});
  aapt('remove', name, 'assets/www/seed-log.json');
  if (seedText !== null) { writeFileSync(path.join(dir, 'assets', 'www', 'seed-log.json'), seedText); aapt('add', name, 'assets/www/seed-log.json'); }
  if (stateChange) {
    const st = JSON.parse(zipEntry(apk, 'assets/www/state.json').toString('utf8')); stateChange(st);
    aapt('remove', name, 'assets/www/state.json');
    writeFileSync(path.join(dir, 'assets', 'www', 'state.json'), JSON.stringify(st)); aapt('add', name, 'assets/www/state.json');
  }
  return to;
}

test('安装包：正式版不带记录过检查；测试版带合成种子要放行才过；改过的包缺、坏、有记录都不过', {skip: apkSkip}, () => {
  const root = makeRoot({apk: true});
  const ks = path.join(base, 'throwaway.keystore'), pass = 'synthetic-' + process.pid + '-' + Date.now();
  execFileSync('keytool', ['-genkeypair', '-keystore', ks, '-storepass', pass, '-keypass', pass, '-alias', 'throwaway', '-keyalg', 'RSA', '-keysize', '2048',
    '-validity', '2', '-dname', 'CN=package-privacy-test', '-noprompt'], {stdio: 'pipe'});
  const env = {KS: ks, KS_PASS: pass, KS_ALIAS: 'throwaway'};
  const apk = path.join(root, 'android', 'build', 'nihongo-trainer.apk');
  const keep = name => { const to = path.join(base, name); copyFileSync(apk, to); return to; };

  // 正式版：不给任何记录
  const rel = run(root, 'android/build.mjs', ['--version-code', '3'], env);
  assert.equal(rel.status, 0, lines(rel));
  assert.match(rel.stdout, /种子记录是空的/);
  assert.match(rel.stdout, /过 {4}seed-log\.json 是空的 \[\]/);
  const release = keep('release.apk');
  assert.equal(zipEntry(release, 'assets/www/seed-log.json').toString('utf8'), '[]');
  assert.ok(!JSON.parse(zipEntry(release, 'assets/www/state.json').toString('utf8')).testMode);
  // 做页面的临时文件夹拷完删了
  const parent = path.join(base, 'nihongo-android-build');
  assert.ok(!existsSync(parent) || readdirSync(parent).length === 0, '做页面的临时文件夹删了');
  const again = run(root, 'android/check_apk.mjs', [release]);
  assert.equal(again.status, 0, lines(again));

  // 测试版带合成种子
  const seed = tmpFile('a.jsonl', seedLines(6));
  const tst = run(root, 'android/build.mjs', ['--version-code', '4', '--test', '--test-seed', seed], env);
  assert.equal(tst.status, 0, lines(tst));
  assert.match(tst.stdout, /带合成的测试种子/);
  const testApk = keep('test.apk');
  assert.equal(JSON.parse(zipEntry(testApk, 'assets/www/seed-log.json').toString('utf8')).length, 6);
  assert.equal(run(root, 'android/check_apk.mjs', [testApk, '--mode', 'test', '--allow-test-seed']).status, 0);
  const strict = run(root, 'android/check_apk.mjs', [testApk, '--mode', 'test']);
  assert.equal(strict.status, 1);
  assert.match(notPassed(strict), /是空的 \[\]/);
  const asRelease = run(root, 'android/check_apk.mjs', [testApk]);   // 测试版的包冒充正式版：种子、测试标记、可调试都不过
  assert.equal(asRelease.status, 1);
  assert.match(notPassed(asRelease), /是空的 \[\]/);
  assert.match(notPassed(asRelease), /没有标测试版/);
  assert.match(notPassed(asRelease), /不可调试/);
  assert.equal(run(root, 'android/check_apk.mjs', [testApk, '--allow-test-seed']).status, 2, '正式版没有放行开关');
  assert.equal(run(root, 'android/check_apk.mjs', [testApk, '--mode', 'debug', '--allow-test-seed']).status, 2, '调试版没有放行开关');

  // 改过的正式版：缺了、坏了、有记录、被标成测试版、漏出本机路径
  const cases = [
    ['缺了 seed-log.json', tamper(release, 'missing.apk', null), /页面那一份里有 seed-log\.json/],
    ['坏的 seed-log.json', tamper(release, 'broken.apk', '[{'), /读得懂，是 JSON 的一列/],
    ['有记录', tamper(release, 'filled.apk', '[' + seedLines(2).trim().split('\n').join(',') + ']'), /是空的 \[\].*里面有 2 条/],
    ['state.json 被标成测试版', tamper(release, 'marked.apk', '[]', s => { s.testMode = true; }), /没有标测试版/],
    ['state.json 漏出本机配置', tamper(release, 'leak.apk', '[]', s => { s.config.privateAudio = LOCAL_AUDIO; }), /白名单里的几项/],
  ];
  for (const [what, file, expect] of cases) {
    const r = run(root, 'android/check_apk.mjs', [file]);
    assert.equal(r.status, 1, what + '\n' + lines(r));
    assert.match(notPassed(r), expect, what + '\n' + lines(r));
  }
  const untouched = tamper(release, 'same.apk', '[]');   // 只是重放一次空的：照样过（说明上面不过是因为内容，不是因为改过包）
  assert.equal(run(root, 'android/check_apk.mjs', [untouched]).status, 0);
});
