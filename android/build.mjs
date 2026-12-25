// 安卓 App 的壳，一条命令打出签好名的安装包。不用 Gradle、不联网，只用本机 Android SDK 里现成的工具和 JDK 17。
// 用法（在仓库根目录或任何地方）：
//   node android/build.mjs [--version-code <数字>] [--test [--test-seed <合成的记录>]] [--debug] [--sync <文件>]
//   --version-code  覆盖安装时要比上一次大（默认 1）
//   --test          测试版：页面的 ?selftest 才起作用（会往 App 的记录里写假作答，只装在模拟器里）。测试版一定是调试版
//   --test-seed     只给本机测试：一份合成的 jsonl 记录打进测试版的 seed-log.json。没有 --test 就停下；正式版、调试版没有办法带记录。
//                   文件在真的进度文件夹里（主文件夹的 progress/、~/.nihongo-trainer/real-progress.txt 记着的）也停下
//   安装包里的 seed-log.json 默认一律是 []：这个包谁都能装，不带任何人的记录，记录靠同步（CYR-93）。
//   --log 已经不收了：以前会把电脑上的记录打进包，包给了别人记录就跟着过去。给了直接停下
//   --debug         带 debuggable：电脑能连进 WebView 量东西（android/probe.mjs 要它）。默认是正式版（给他装的那一份）
//   --sync          同步的设置文件（JSON）。只读里面的 url 和 key 两项，写进安装包的 assets/sync-config.json；别的（续期令牌之类）一概不读进安装包。
//                   不给就和以前一样：不同步、清单里没有联网权限、页面上不出现同步那一行。正式版的 url 必须是 https；
//                   测试版、调试版装上以后只连本机（10.0.2.2），地址是别的就一个请求都不发（docs/同步的约定.md 12.1）
//   不带值的参数（--test、--debug）当作「是」；不认识的参数直接报错，不悄悄打出别的版本
// 构建完自动跑 android/check_apk.mjs：包里没有令牌、没有只限私人使用的素材、seed-log.json 是空的（测试版给了 --test-seed 才许有）、
// state.json 的配置只有白名单里的、清单里的权限和明文对得上。不过就停下
// 环境变量：KS_PASS（必填，签名口令）、KS（签名文件，默认 ~/.android/debug.keystore）、KS_ALIAS（默认 androiddebugkey）、
//           ANDROID_SDK（默认 %LOCALAPPDATA%\Android\Sdk）。
// 步骤：做页面（android/make_web.mjs）→ 放进 build/assets/www → aapt2 编译、链接资源 → javac → d8 → aapt add → zipalign → apksigner。
// 输出：android/build/nihongo-trainer.apk。build/ 整个被 .gitignore 忽略。
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, unlinkSync, rmdirSync, mkdirSync, mkdtempSync, readdirSync, statSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) {
  const k = args[i].replace(/^--/, '');
  if (!args[i].startsWith('--')) { console.error(`看不懂的参数：${args[i]}`); process.exit(2); }
  if (args[i + 1] !== undefined && !args[i + 1].startsWith('--')) opt[k] = args[++i]; else opt[k] = '1';
}
if ('log' in opt) { console.error('--log 不再收：安装包不带个人记录（seed-log.json 一律是 []），记录靠同步。本机测试要种子，用 --test --test-seed <合成的记录>'); process.exit(2); }
for (const k of Object.keys(opt)) if (!['version-code', 'test', 'test-seed', 'debug', 'sync'].includes(k)) { console.error(`不认识的参数 --${k}（--release 已经不用了：默认就是正式版）`); process.exit(2); }
const on = v => v !== undefined && v !== '0' && v !== 'false';
const debug = on(opt.debug) || on(opt.test), test = on(opt.test);
// 合成的种子只给测试版：正式版、调试版没有任何开关能带记录
if (opt['test-seed'] !== undefined && !test) { console.error('--test-seed 只给测试版（--test）用：正式版、调试版的安装包不带记录'); process.exit(2); }
if (opt['test-seed'] === '1' && !existsSync('1')) { console.error('--test-seed 后面要给一个文件'); process.exit(2); }
const testSeed = opt['test-seed'] !== undefined ? path.resolve(opt['test-seed']) : null;
if (testSeed && !existsSync(testSeed)) { console.error('找不到 --test-seed 的文件：' + testSeed); process.exit(2); }
const versionCode = String(parseInt(opt['version-code'] || '1', 10));
const mode = test ? 'test' : debug ? 'debug' : 'release';

/* ---------- 0. 同步的设置（--sync <文件>）：只读 url 和 key 两项，别的一概不碰、不打包 ---------- */
// 电脑上现成的 sync.json 里还有续期令牌：那些值只在内存里留着，构建完拿来查「安装包里搜不到」，不打印
let sync = null, syncSecrets = [];
if (opt.sync !== undefined) {
  if (opt.sync === '1' && !existsSync(opt.sync)) { console.error('--sync 后面要给一个文件'); process.exit(2); }
  let j;
  try { j = JSON.parse(readFileSync(path.resolve(opt.sync), 'utf8').replace(/^﻿/, '')); } catch (e) { console.error(`--sync 的文件读不了或不是 JSON（${e.message}）`); process.exit(2); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) { console.error('--sync 的文件里不是一组设置'); process.exit(2); }
  let u;
  try { u = new URL(String(j.url)); } catch (e) { console.error('--sync 的文件里 url 不对'); process.exit(2); }
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.search || u.hash || !['', '/'].includes(u.pathname) || /\s/.test(String(j.url))) { console.error('--sync 的 url 要 https:// 开头，只写到域名'); process.exit(2); }
  if (typeof j.key !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(j.key)) { console.error('--sync 的文件里没有公开密钥（key）'); process.exit(2); }
  const local = ['10.0.2.2', '127.0.0.1', 'localhost'].includes(u.hostname);
  if (mode === 'release' && u.protocol !== 'https:') { console.error('正式版只用 https，--sync 的 url 是 http'); process.exit(2); }
  if (mode !== 'release' && !local) console.log(`注意：${mode === 'test' ? '测试版' : '调试版'}只连本机，这个安装包装上以后一个同步请求都不会发（状态里写「测试版不同步」）`);
  sync = {url: String(j.url).replace(/\/+$/, ''), key: j.key, build: mode};
  (function walk(v, k) {   // 除了 url、key，文件里所有的字符串值都当成「不许进安装包的」
    if (typeof v === 'string') { if (!['url', 'key'].includes(k) && v !== j.key && v.replace(/\/+$/, '') !== String(j.url).replace(/\/+$/, '') && v.length >= 8) syncSecrets.push(v); }   // 和地址、公开密钥一样的值（authUrl）本来就在包里，不算
    else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) walk(vv, kk);
  })(j, '');
  j = null;
}

const SDK = process.env.ANDROID_SDK || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
const BT = path.join(SDK, 'build-tools', '35.0.0');
const JAR = path.join(SDK, 'platforms', 'android-35', 'android.jar');
const KS = process.env.KS || path.join(os.homedir(), '.android', 'debug.keystore');
if (!process.env.KS_PASS) { console.error('先设好环境变量 KS_PASS（签名文件的口令）再跑'); process.exit(2); }
for (const f of [BT, JAR, KS]) if (!existsSync(f)) { console.error('找不到 ' + f); process.exit(2); }
const exe = n => path.join(BT, n + '.exe');

const build = path.join(here, 'build');
const run = (cmd, argv, cwd) => { console.log('>', path.basename(cmd), argv.slice(0, 12).map(a => a.length > 60 ? '…' + a.slice(-40) : a).join(' ') + (argv.length > 12 ? ` …（共 ${argv.length} 个参数）` : '')); execFileSync(cmd, argv, {cwd: cwd || here, stdio: 'inherit'}); };

// 只清自己的 build/。不用 fs.rmSync：试装时量到它在这个带中文的路径上不报错也不删（纯英文的临时文件夹里正常），Node 24.6
const rm = d => { if (!existsSync(d)) return; for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) rm(p); else unlinkSync(p); } rmdirSync(d); };
rm(build);
mkdirSync(build, {recursive: true});

/* ---------- 1. 页面那一份 ---------- */
const parent = path.join(os.tmpdir(), 'nihongo-android-build'); mkdirSync(parent, {recursive: true});   // 每次一个新的子文件夹，旧的不自动删
const web = path.join(mkdtempSync(path.join(parent, 'web-')), 'www');
run(process.execPath, [path.join(here, 'make_web.mjs'), '--out', web, ...(test ? ['--test', '1'] : []), ...(testSeed ? ['--test-seed', testSeed] : [])], repo);
const www = path.join(build, 'assets', 'www');
// 不用 fs.cpSync：试装时在这个带中文的路径上量到它什么都没拷，同样的调用放在纯英文的临时文件夹里正常
const files = d => readdirSync(d).flatMap(f => { const p = path.join(d, f); return statSync(p).isDirectory() ? files(p) : [p]; });
for (const f of files(web)) { if (path.basename(f) === '.android-web') continue; const to = path.join(www, path.relative(web, f)); mkdirSync(path.dirname(to), {recursive: true}); copyFileSync(f, to); }
rm(path.dirname(web));   // 临时的那一份拷完就删（测试版给了 --test-seed 时里面有合成的记录）
if (existsSync(path.dirname(web))) { console.error('临时文件夹删不掉：' + path.dirname(web)); process.exit(1); }

if (sync) writeFileSync(path.join(build, 'assets', 'sync-config.json'), JSON.stringify(sync));   // 在 www/ 外面：页面读不到，只有壳读
// 这个壳是第几版（android/shell_version.txt）。发布的内容写着要求壳至少是第几版，壳比它低就不换（Content.java）。壳和接线（android.js）对不上时改这个数
const shellVersion = parseInt(readFileSync(path.join(here, 'shell_version.txt'), 'utf8'), 10);
if (!(shellVersion >= 1)) { console.error('android/shell_version.txt 里要是 1 以上的整数'); process.exit(1); }
writeFileSync(path.join(build, 'assets', 'shell.json'), JSON.stringify({shell: shellVersion}));

/* ---------- 2. 清单和资源（给了 --sync 才有联网权限和明文的规矩） ---------- */
// aapt2、aapt、zipalign 打不开带中文的绝对路径（「日文学习」），所以都在 android/ 里用相对路径跑
const res = path.join(build, 'res');
for (const f of files(path.join(here, 'res'))) { const to = path.join(res, path.relative(path.join(here, 'res'), f)); mkdirSync(path.dirname(to), {recursive: true}); copyFileSync(f, to); }
let manifest = readFileSync(path.join(here, 'AndroidManifest.xml'), 'utf8');
if (sync) {
  // 正式版一律不许明文；可调试的只对模拟器里宿主机的回环（10.0.2.2）和本机放行明文，给本机的假后端用
  const local = mode === 'release' ? '' : '\n    <domain-config cleartextTrafficPermitted="true">\n        <domain includeSubdomains="false">10.0.2.2</domain>\n        <domain includeSubdomains="false">127.0.0.1</domain>\n        <domain includeSubdomains="false">localhost</domain>\n    </domain-config>';
  mkdirSync(path.join(res, 'xml'), {recursive: true});
  writeFileSync(path.join(res, 'xml', 'network_security_config.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<network-security-config>\n    <base-config cleartextTrafficPermitted="false" />${local}\n</network-security-config>\n`);
  const a = manifest.split('<application').length, b = manifest.split('<queries>').length;
  if (a !== 2 || b !== 2) { console.error('AndroidManifest.xml 的样子变了，找不到 <application 或 <queries>'); process.exit(1); }
  manifest = manifest.replace('<queries>', '<!-- 同步：只有 Sync.java 往打进包的那一个后端发请求，页面本身不联网（壳的拦截器只放行 app.local） -->\n    <uses-permission android:name="android.permission.INTERNET" />\n    <queries>')
    .replace('<application', `<application\n        android:usesCleartextTraffic="${mode === 'release' ? 'false' : 'true'}"\n        android:networkSecurityConfig="@xml/network_security_config"`);
}
writeFileSync(path.join(build, 'AndroidManifest.xml'), manifest);
run(exe('aapt2'), ['compile', '--dir', 'build/res', '-o', 'build/res.zip']);
run(exe('aapt2'), ['link', '-o', 'build/unsigned.apk', '-I', JAR, '--manifest', 'build/AndroidManifest.xml',
  '--version-code', versionCode, '--version-name', '0.' + versionCode + (test ? '-test' : debug ? '-debug' : ''), ...(debug ? ['--debug-mode'] : []), 'build/res.zip']);

/* ---------- 3. 代码 ---------- */
const srcs = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith('.java')) srcs.push(p); } })(path.join(here, 'src'));
const classes = path.join(build, 'classes');
run('javac', ['-source', '8', '-target', '8', '-bootclasspath', JAR, '-Xlint:-options', '-encoding', 'UTF-8', '-d', classes, ...srcs]);
const cls = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith('.class')) cls.push(p); } })(classes);
const dex = path.join(build, 'dex');
mkdirSync(dex, {recursive: true});
run('java', ['-cp', path.join(BT, 'lib', 'd8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', '26', '--lib', JAR, '--output', dex, ...cls]);

/* ---------- 4. 打包、对齐、签名 ---------- */
// assets 和 classes.dex 用 aapt add 放进去：aapt2 的 -A 在 Windows 上会把条目名写成 assets/www\index.html，安卓读不到。
// 条目名用正斜杠。-0 mp3 本想让 mp3 不再压缩，实测 aapt add 不理它，mp3 照样被 deflate（读得出来，只是多花一点解压）
copyFileSync(path.join(dex, 'classes.dex'), path.join(build, 'classes.dex'));
const entries = ['classes.dex', ...files(path.join(build, 'assets')).map(f => path.relative(build, f).split(path.sep).join('/'))];
run(exe('aapt'), ['add', '-0', 'mp3', '-0', 'png', 'unsigned.apk', ...entries], build);
run(exe('zipalign'), ['-f', '-p', '4', 'build/unsigned.apk', 'build/aligned.apk']);
const apk = path.join(build, 'nihongo-trainer.apk');
// 签名：默认用这台电脑现成的调试签名。口令不写在仓库里，从环境变量 KS_PASS 拿；
// 调试签名的口令是安卓通用的默认值（安卓官方文档里写着），照规矩也不写进仓库。
// 换正式签名时另给 KS（签名文件位置）和 KS_ALIAS。
run('java', ['-jar', path.join(BT, 'lib', 'apksigner.jar'), 'sign', '--ks', KS, '--ks-pass', 'env:KS_PASS', '--key-pass', 'env:KS_PASS',
  '--ks-key-alias', process.env.KS_ALIAS || 'androiddebugkey', '--out', apk, path.join(build, 'aligned.apk')]);
run('java', ['-jar', path.join(BT, 'lib', 'apksigner.jar'), 'verify', apk]);

/* ---------- 5. 自动检查：没有令牌、没有只限私人使用的素材、清单对得上 ---------- */
const chk = spawnSync(process.execPath, [path.join(here, 'check_apk.mjs'), apk, '--mode', mode, ...(sync ? ['--sync-url', sync.url] : []), ...(testSeed ? ['--allow-test-seed'] : [])],
  {input: JSON.stringify({secrets: syncSecrets, key: sync ? sync.key : null}), encoding: 'utf8', cwd: here});
process.stdout.write(chk.stdout || ''); process.stderr.write(chk.stderr || '');
syncSecrets = [];
if (chk.status !== 0) { console.error('安装包没通过检查，别装、别发：' + apk); process.exit(1); }
console.log(`安装包：${apk}（${(statSync(apk).size / 1048576).toFixed(2)} MB，versionCode ${versionCode}${test ? '，测试版' : ''}${debug ? '，调试版' : '，正式版'}${sync ? `，同步到 ${sync.url}` : '，不同步'}${testSeed ? '，带合成的测试种子' : '，种子记录是空的'}）`);
