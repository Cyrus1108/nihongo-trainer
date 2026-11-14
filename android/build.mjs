// 安卓 App 的壳，一条命令打出签好名的安装包。不用 Gradle、不联网，只用本机 Android SDK 里现成的工具和 JDK 17。
// 用法（在仓库根目录或任何地方）：
//   node android/build.mjs [--version-code <数字>] [--log <作答记录的副本>] [--test] [--debug]
//   --version-code  覆盖安装时要比上一次大（默认 1）
//   --log           带进安装包的「电脑上的记录」（seed-log.json）。不给就用一份空的。不要直接指向 progress/ 里的文件，先拷一份
//   --test          测试版：页面的 ?selftest 才起作用（会往 App 的记录里写假作答，只装在模拟器里）。测试版一定是调试版
//   --debug         带 debuggable：电脑能连进 WebView 量东西（android/probe.mjs 要它）。默认是正式版（给他装的那一份）
//   不带值的参数（--test、--debug）当作「是」；不认识的参数直接报错，不悄悄打出别的版本
// 环境变量：KS_PASS（必填，签名口令）、KS（签名文件，默认 ~/.android/debug.keystore）、KS_ALIAS（默认 androiddebugkey）、
//           ANDROID_SDK（默认 %LOCALAPPDATA%\Android\Sdk）。
// 步骤：做页面（android/make_web.mjs）→ 放进 build/assets/www → aapt2 编译、链接资源 → javac → d8 → aapt add → zipalign → apksigner。
// 输出：android/build/nihongo-trainer.apk。build/ 整个被 .gitignore 忽略。
import { execFileSync } from 'node:child_process';
import { existsSync, unlinkSync, rmdirSync, mkdirSync, mkdtempSync, readdirSync, statSync, copyFileSync } from 'node:fs';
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
for (const k of Object.keys(opt)) if (!['version-code', 'log', 'test', 'debug'].includes(k)) { console.error(`不认识的参数 --${k}（--release 已经不用了：默认就是正式版）`); process.exit(2); }
const on = v => v !== undefined && v !== '0' && v !== 'false';
const debug = on(opt.debug) || on(opt.test), test = on(opt.test);
const versionCode = String(parseInt(opt['version-code'] || '1', 10));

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
run(process.execPath, [path.join(here, 'make_web.mjs'), '--out', web, ...(opt.log ? ['--log', path.resolve(opt.log)] : []), ...(test ? ['--test', '1'] : [])], repo);
const www = path.join(build, 'assets', 'www');
// 不用 fs.cpSync：试装时在这个带中文的路径上量到它什么都没拷，同样的调用放在纯英文的临时文件夹里正常
const files = d => readdirSync(d).flatMap(f => { const p = path.join(d, f); return statSync(p).isDirectory() ? files(p) : [p]; });
for (const f of files(web)) { if (path.basename(f) === '.android-web') continue; const to = path.join(www, path.relative(web, f)); mkdirSync(path.dirname(to), {recursive: true}); copyFileSync(f, to); }
rm(path.dirname(web));   // 临时的那一份里有 seed-log.json（整份作答记录），拷完就删
if (existsSync(path.dirname(web))) { console.error('临时文件夹删不掉：' + path.dirname(web)); process.exit(1); }

/* ---------- 2. 资源 ---------- */
// aapt2、aapt、zipalign 打不开带中文的绝对路径（「日文学习」），所以都在 android/ 里用相对路径跑
run(exe('aapt2'), ['compile', '--dir', 'res', '-o', 'build/res.zip']);
run(exe('aapt2'), ['link', '-o', 'build/unsigned.apk', '-I', JAR, '--manifest', 'AndroidManifest.xml',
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
console.log(`安装包：${apk}（${(statSync(apk).size / 1048576).toFixed(2)} MB，versionCode ${versionCode}${test ? '，测试版' : ''}${debug ? '，调试版' : '，正式版'}）`);
