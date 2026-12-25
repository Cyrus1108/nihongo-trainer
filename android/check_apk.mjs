// 查一个做好的安装包：没有令牌、没有只限私人使用的素材、没有个人记录、同步设置和清单对得上。build.mjs 构建完自动跑它，也可以单独跑。
// 用法：node android/check_apk.mjs <安装包> [--mode release|debug|test] [--sync-url <打进包的地址>] [--secrets-from <文件>] [--allow-test-seed]
//       node android/check_apk.mjs --web <文件夹> [--allow-test-seed] [--secrets-from <文件>]
//   --mode            这个包应当是哪一种（默认 release）。正式版不许可调试、不许明文
//   --sync-url        应当打进包的同步地址；不给就是「不同步」：包里不许有同步设置、清单里不许有联网权限
//   --secrets-from    一个 JSON 文件（比如电脑上的 sync.json），除了 url、key，里面所有的字符串值都不许出现在包里。值不打印
//   --allow-test-seed 只认 --mode test（和 --web 的测试输出）：seed-log.json 可以有合成的记录，但每一条都要读得懂、state.json 要标着测试版。
//                     正式版、调试版没有这个开关：给了直接停下（不给正式包留绕过的口子）
//   --web             查一份做好的页面文件夹（android/make_web.mjs 或 tools/build_phone.mjs 的输出），不查清单
//   标准输入（build.mjs 用）：{"secrets": [...], "key": "<公开密钥>"}，和 --secrets-from 一样，只是不落盘
// 页面那一份（安装包里的 assets/www/，或 --web 的文件夹）查的是做出来的文件本身，不看当初的构建参数：
//   seed-log.json 一定要在、要是 JSON 的一列；没开 --allow-test-seed 就必须是 []（缺了、坏了、有记录都不过）；
//   state.json 的 config 只有白名单里的几项；config.json 里没带的值（本机的路径之类）和 X:\Users\… 这样的路径一个都搜不到
// 只读，不改安装包。查到不对的退出码 1，参数不对退出码 2。
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = {}, pos = [];
for (let i = 0; i < args.length; i++) {
  if (!args[i].startsWith('--')) { pos.push(args[i]); continue; }
  const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : '1';
}
const usage = '用法：node android/check_apk.mjs <安装包> [--mode release|debug|test] [--sync-url <地址>] [--secrets-from <文件>] [--allow-test-seed]\n      node android/check_apk.mjs --web <文件夹> [--allow-test-seed] [--secrets-from <文件>]';
for (const k of Object.keys(opt)) if (!['mode', 'sync-url', 'secrets-from', 'allow-test-seed', 'web'].includes(k)) { console.error('不认识的参数 --' + k + '\n' + usage); process.exit(2); }
const webDir = opt.web !== undefined ? opt.web : null;
const apk = webDir ? null : pos[0];
if (pos.length > (webDir ? 0 : 1)) { console.error('多给了参数：' + pos.slice(webDir ? 0 : 1).join(' ') + '\n' + usage); process.exit(2); }
if (webDir) {
  if (webDir === '1' || !existsSync(webDir) || !statSync(webDir).isDirectory()) { console.error('--web 后面要给一个做好的页面文件夹\n' + usage); process.exit(2); }
  if (opt.mode || opt['sync-url']) { console.error('--web 只查页面那一份，不收 --mode、--sync-url'); process.exit(2); }
} else if (!apk || !existsSync(apk)) { console.error(usage); process.exit(2); }
const mode = opt.mode || 'release';
if (!['release', 'debug', 'test'].includes(mode)) { console.error('--mode 只能是 release、debug、test'); process.exit(2); }
const allowSeed = opt['allow-test-seed'] !== undefined;
if (allowSeed && opt['allow-test-seed'] !== '1') { console.error('--allow-test-seed 后面不带值'); process.exit(2); }
if (allowSeed && !webDir && mode !== 'test') { console.error('--allow-test-seed 只给 --mode test：正式版、调试版的安装包不许带记录'); process.exit(2); }

let secrets = [], key = null;
if (!process.stdin.isTTY) {
  try { const s = readFileSync(0, 'utf8'); if (s.trim()) { const j = JSON.parse(s); secrets = (j.secrets || []).filter(x => typeof x === 'string'); key = typeof j.key === 'string' ? j.key : null; } } catch (e) { }
}
if (opt['secrets-from']) {
  const j = JSON.parse(readFileSync(opt['secrets-from'], 'utf8').replace(/^﻿/, ''));
  // 地址和公开密钥本来就要打进包：和它们一样的值（比如 authUrl）不算
  (function walk(v, k) { if (typeof v === 'string') { if (!['url', 'key'].includes(k) && v !== j.key && v.replace(/\/+$/, '') !== String(j.url).replace(/\/+$/, '') && v.length >= 8) secrets.push(v); } else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) walk(vv, kk); })(j, '');
  if (typeof j.key === 'string') key = key || j.key;
}

/* ---------- 读 zip（安装包就是 zip）；--web 时读文件夹 ---------- */
const entries = [];
let buf;
if (webDir) {
  const walk = d => readdirSync(d).flatMap(f => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  for (const f of walk(webDir)) entries.push({name: 'assets/www/' + path.relative(webDir, f).split(path.sep).join('/'), data: readFileSync(f)});
  buf = Buffer.alloc(0);
} else {
buf = readFileSync(apk);
let eocd = -1;
for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
if (eocd < 0) { console.error('不是 zip'); process.exit(1); }
const count = buf.readUInt16LE(eocd + 10);
let p = buf.readUInt32LE(eocd + 16);
for (let n = 0; n < count; n++) {
  if (buf.readUInt32LE(p) !== 0x02014b50) { console.error('zip 的目录坏了'); process.exit(1); }
  const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), loff = buf.readUInt32LE(p + 42);
  const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
  const lnl = buf.readUInt16LE(loff + 26), lxl = buf.readUInt16LE(loff + 28);
  const raw = buf.slice(loff + 30 + lnl + lxl, loff + 30 + lnl + lxl + csize);
  let data;
  try { data = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : null; } catch (e) { data = null; }
  entries.push({name, data});
  p += 46 + nlen + xlen + clen;
}
}

const fails = [], oks = [];
const check = (ok, what) => (ok ? oks : fails).push(what);

/* ---------- 1. 条目名 ---------- */
const PRIVATE = /content-private|paudio|いろどり|irodori|(^|\/)_ab\//i;
check(!entries.some(e => PRIVATE.test(e.name)), '没有只限私人使用的素材（content-private、paudio、いろどり、_ab/）');
check(!entries.some(e => /(^|\/)(sync\.json|reviews\.jsonl|flags\.jsonl)$/i.test(e.name)), '没有 sync.json、reviews.jsonl、flags.jsonl 这类本机文件');
check(entries.every(e => e.data), `每个条目都解得开（共 ${entries.length} 个）`);

/* ---------- 2. 令牌 ---------- */
const hit = secrets.filter(s => buf.includes(Buffer.from(s, 'utf8')) || entries.some(e => e.data && e.data.includes(Buffer.from(s, 'utf8'))));
check(hit.length === 0, `给的文件里 ${secrets.length} 个不许进包的值（令牌之类），包里一个都搜不到` + (hit.length ? `（搜到 ${hit.length} 个，值不打印）` : ''));
// 认得出样子的令牌：Supabase 的续期令牌、JWT 形状的访问令牌（公开密钥要是旧式的 anon 也是 JWT，不算）
const jwt = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const jwts = new Set();
for (const e of entries) if (e.data) for (const m of e.data.toString('latin1').matchAll(jwt)) if (m[0] !== key) jwts.add(e.name);
check(jwts.size === 0, '包里没有别的 JWT 形状的令牌' + (jwts.size ? `（在 ${[...jwts].join('、')}）` : ''));

/* ---------- 3. 页面那一份：种子记录、配置、本机的路径（查做出来的文件，不看构建参数） ---------- */
// 和 android/make_web.mjs、tools/build_phone.mjs 的 KEEP_CFG 一样（tests/package-privacy.test.mjs 核对三处一致）
const KEEP_CFG = ['newPerDay', 'reviewCap', 'focus', 'share', 'engine', 'examDate', 'examDateTentative', 'plan'];
const www = n => entries.find(e => e.name === 'assets/www/' + n);
const parse = e => { if (!e || !e.data) return undefined; try { return JSON.parse(e.data.toString('utf8').replace(/^\uFEFF/, '')); } catch (x) { return undefined; } };
const seedE = www('seed-log.json'), seedJ = parse(seedE);
const stateE = www('state.json'), stateJ = parse(stateE);
const okRec = r => r && typeof r === 'object' && !Array.isArray(r) && typeof r.item === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(String(r.d)) && typeof r.t === 'number';
const testMarked = !!(stateJ && stateJ.testMode === true) || (webDir ? !!www('.local-test-only') : false);
check(!!seedE, '页面那一份里有 seed-log.json');
check(Array.isArray(seedJ), 'seed-log.json 读得懂，是 JSON 的一列' + (seedE && !Array.isArray(seedJ) ? '（坏了或者不是一列）' : ''));
if (!allowSeed) check(Array.isArray(seedJ) && seedJ.length === 0, 'seed-log.json 是空的 []（不带任何人的记录）' + (Array.isArray(seedJ) && seedJ.length ? `（里面有 ${seedJ.length} 条）` : ''));
else {
  check(Array.isArray(seedJ) && seedJ.every(okRec), `测试种子的每一条都是记录（item、d、t）（共 ${Array.isArray(seedJ) ? seedJ.length : 0} 条）`);
  check(!Array.isArray(seedJ) || !seedJ.length || testMarked, '带了测试种子的那一份标着测试版（state.json 的 testMode，或手机版的 .local-test-only）');
  if (webDir) check(!Array.isArray(seedJ) || !seedJ.length || (!www('files-1.json') && !www('files-2.json')), '带了测试种子的手机版输出没有发布清单（files-1.json、files-2.json）');
}
check(stateJ && typeof stateJ === 'object' && !Array.isArray(stateJ) && stateJ.config && typeof stateJ.config === 'object', '页面那一份里有读得懂的 state.json');
const extraCfg = stateJ && stateJ.config && typeof stateJ.config === 'object' ? Object.keys(stateJ.config).filter(k => !KEEP_CFG.includes(k)) : [];
check(extraCfg.length === 0, 'state.json 的配置只有白名单里的几项' + (extraCfg.length ? `（多了 ${extraCfg.join('、')}）` : ''));
if (!webDir) check(!!(stateJ && stateJ.testMode) === (mode === 'test'), mode === 'test' ? 'state.json 标着测试版（testMode）' : 'state.json 没有标测试版（testMode）');
// 本机配置里没带进去的值（backupMirror、privateAudio 之类的路径），原样和 JSON 转义过的都不许出现
let cfgLocal = [];
try {
  const all = JSON.parse(readFileSync(path.join(here, '..', 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
  (function walk(v) { if (typeof v === 'string') { if (v.length >= 8) cfgLocal.push(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(Object.keys(all).filter(k => !KEEP_CFG.includes(k)).map(k => all[k]));
} catch (e) { }
const pageTexts = entries.filter(e => e.data && /^assets\/www\/[^/]+\.(html|json|js)$/i.test(e.name)).map(e => e.data.toString('utf8'));
const cfgHit = cfgLocal.filter(v => pageTexts.some(t => t.includes(v) || t.includes(JSON.stringify(v).slice(1, -1))));
check(cfgHit.length === 0, `config.json 里没带的 ${cfgLocal.length} 个值（本机的路径之类）页面那一份里一个都搜不到` + (cfgHit.length ? `（搜到 ${cfgHit.length} 个，值不打印）` : ''));
check(!pageTexts.some(t => /[A-Za-z]:[\\/]+Users[\\/]/i.test(t)), '页面那一份里没有本机用户文件夹的路径（X:\\Users\\…）');

if (!webDir) {
/* ---------- 4. 同步设置 ---------- */
const cfg = entries.find(e => e.name === 'assets/sync-config.json');
if (opt['sync-url']) {
  let j = null;
  try { j = JSON.parse(cfg.data.toString('utf8')); } catch (e) { }
  check(!!j && JSON.stringify(Object.keys(j).sort()) === '["build","key","url"]', '同步设置 assets/sync-config.json 只有 url、key、build 三项');
  check(!!j && j.url === opt['sync-url'] && j.build === mode && (!key || j.key === key), `同步设置的地址是 ${opt['sync-url']}，build 是 ${mode}`);
  check(!entries.some(e => e.name.startsWith('assets/www/') && e.data && e.data.includes(Buffer.from('sync-config'))), '页面那一份（assets/www）里不引同步设置');
} else check(!cfg, '没给同步设置：包里没有 assets/sync-config.json');

/* ---------- 5. 清单（用 SDK 的 aapt 读，在安装包所在的文件夹里用相对路径跑：aapt 打不开带中文的绝对路径） ---------- */
const BT = path.join(process.env.ANDROID_SDK || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'), 'build-tools', '35.0.0');
const aapt = a => execFileSync(path.join(BT, 'aapt.exe'), a, {cwd: path.dirname(path.resolve(apk)), encoding: 'utf8'});
const base = path.basename(apk);
const badging = aapt(['dump', 'badging', base]);
const tree = aapt(['dump', 'xmltree', base, 'AndroidManifest.xml']);
const internet = /uses-permission: name='android\.permission\.INTERNET'/.test(badging);
const debuggable = /application-debuggable/.test(badging);
check(internet === !!opt['sync-url'], opt['sync-url'] ? '有联网权限（INTERNET）' : '没有联网权限（和不同步时一样）');
check(debuggable === (mode !== 'release'), mode === 'release' ? '不可调试（正式版）' : '可调试（测试版、调试版）');
if (opt['sync-url']) {
  const clear = (tree.match(/usesCleartextTraffic\(0x[0-9a-f]+\)=\(type 0x12\)(0x[0-9a-f]+)/) || [])[1];
  const nscRef = /networkSecurityConfig\(0x[0-9a-f]+\)=@0x[0-9a-f]+/.test(tree);
  const nsc = entries.some(e => e.name === 'res/xml/network_security_config.xml') ? aapt(['dump', 'xmltree', base, 'res/xml/network_security_config.xml']) : '';
  const permits = [...nsc.matchAll(/cleartextTrafficPermitted(?:\(0x[0-9a-f]+\))?=\(type 0x12\)(0x[0-9a-f]+)/g)].map(m => m[1]);
  check(nscRef && nsc.includes('base-config'), '清单引了 network security config');
  if (mode === 'release') {
    check(clear === '0x0', '正式版：清单里 usesCleartextTraffic 是 false');
    check(permits.length > 0 && permits.every(v => v === '0x0') && !nsc.includes('domain-config'), '正式版：network security config 里没有任何放行明文的地方');
  } else {
    const domains = [...nsc.matchAll(/C: "([^"]+)"/g)].map(m => m[1]).sort();
    check(JSON.stringify(domains) === JSON.stringify(['10.0.2.2', '127.0.0.1', 'localhost']), `可调试的：明文只放行本机（${domains.join('、')}）`);
  }
} else check(!/networkSecurityConfig/.test(tree), '没给同步设置：清单里没有 network security config');
}

for (const o of oks) console.log('过    ' + o);
for (const f of fails) console.log('不过  ' + f);
secrets = [];
process.exit(fails.length ? 1 : 0);
