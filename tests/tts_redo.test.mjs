// tools/tts_read.mjs 的 --redo（只把某个词改成给汉字重录）。
// 绝不碰真的 ElevenLabs：每个子进程的环境里都拿掉 ELEVENLABS_API_KEY，TTS_API 指到这里起的本机假接口（127.0.0.1，9000 以上的空闲端口），
// 密钥用一把假的从 stdin 喂进去。每次都带 --log <空文件>，不然脚本会去主文件夹读真的作答记录。
// 临时文件放 TTS_TEST_TMP（不写就用系统的临时文件夹）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

delete process.env.ELEVENLABS_API_KEY;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(root, 'tools/tts_read.mjs');
const base = process.env.TTS_TEST_TMP || os.tmpdir();
mkdirSync(base, {recursive: true});
const FAKE_KEY = 'fake-key-for-tests';
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(2000, 7)]);   // 脚本只认 ID3 开头、1000 字节以上的
const OLD = Buffer.from('KANA-ORIGINAL-TAKE'), OLD2 = Buffer.from('KANA-ORIGINAL-SHINBUN');
const sha = t => createHash('sha1').update(t, 'utf8').digest('hex').slice(0, 12);
const pad = n => String(n).padStart(2, '0');
const today = (d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)(new Date());

// 本机假接口：收到什么都记下来，回一段假的 mp3
const seen = [];
let status = 200;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    let json = null; try { json = JSON.parse(body); } catch (e) { /* 记原样 */ }
    seen.push({method: req.method, url: req.url, key: req.headers['xi-api-key'], body: json});
    if (status !== 200) { res.writeHead(status, {'Content-Type': 'text/plain'}); res.end('fake error'); return; }
    res.writeHead(200, {'Content-Type': 'audio/mpeg'}); res.end(MP3);
  });
});
const listen = async () => {
  for (let i = 0; i < 50; i++) {
    const port = 9000 + Math.floor(Math.random() * 50000);
    const ok = await new Promise(res => { server.once('error', () => res(false)); server.listen(port, '127.0.0.1', () => res(true)); });
    if (ok) return port;
  }
  throw new Error('找不到空闲端口');
};
const port = await listen();
const API = `http://127.0.0.1:${port}/v1`;
// 和脚本里认假接口的写法一样：对不上的话脚本会把它当成真的接口，测试先停下
assert.match(API, /^http:\/\/127\.0\.0\.1:\d+\/v1$/);
test.after(() => server.close());

let n = 0;
const fresh = () => {
  const d = mkdtempSync(path.join(base, `redo-${n++}-`));
  const out = path.join(d, 'read'), log = path.join(d, 'empty.jsonl');
  mkdirSync(out, {recursive: true});
  writeFileSync(log, '');
  // 正式文件夹里先放好「うんどう」假名那一遍和登记，另放一个已经换过的「うんどうかい」
  writeFileSync(path.join(out, sha('うんどう') + '.mp3'), OLD);
  writeFileSync(path.join(out, sha('うんどうかい') + '.mp3'), OLD);
  writeFileSync(path.join(out, sha('しんぶん') + '.mp3'), OLD2);
  writeFileSync(path.join(out, 'index.json'), JSON.stringify({
    'うんどう': {file: sha('うんどう') + '.mp3', said: 'うんどう', kind: 'word'},
    'うんどうかい': {file: sha('うんどうかい') + '.mp3', said: '運動会', kind: 'word', note: '旧的'},
    'しんぶん': {file: sha('しんぶん') + '.mp3', said: 'しんぶん', kind: 'word'},
  }, null, 1));
  return {d, out, log};
};
const run = (argv, {out, log}) => new Promise(res => {
  const env = {...process.env, TTS_API: API};
  delete env.ELEVENLABS_API_KEY;
  const p = spawn(process.execPath, [SCRIPT, ...argv, '--out', out, '--log', log], {cwd: root, env});
  let stdout = '', stderr = '';
  p.stdout.on('data', c => { stdout += c; }); p.stderr.on('data', c => { stderr += c; });
  p.stdin.end(FAKE_KEY + '\n');
  p.on('close', code => res({code, stdout, stderr}));
});
const index = out => JSON.parse(readFileSync(path.join(out, 'index.json'), 'utf8'));

test('正常重录：--redo うんどう 只发一句「運動」，登记表改了，原文件挪进 _ab/', async () => {
  seen.length = 0; status = 200;
  const t = fresh();
  const r = await run(['--redo', 'うんどう'], t);
  console.log(r.stdout.trim());
  assert.equal(r.code, 0, r.stderr);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].method, 'POST');
  assert.equal(seen[0].key, FAKE_KEY);
  assert.deepEqual(seen[0].body, {text: '運動', model_id: 'eleven_v4'});
  const name = sha('うんどう') + '.mp3';
  const e = index(t.out)['うんどう'];
  assert.deepEqual(e, {file: name, said: '運動', kind: 'word', note: `假名那一遍中间停了，换成了给汉字录的这一遍（${today}）`});
  assert.deepEqual(readFileSync(path.join(t.out, name)), MP3);
  assert.deepEqual(readFileSync(path.join(t.out, '_ab', sha('うんどう') + '.kana.mp3')), OLD);
  assert.equal(index(t.out)['うんどうかい'].note, '旧的');   // 别的条目不动
  assert.ok(!existsSync(path.join(t.out, '_ab', 'index.json')), '_ab/ 的登记表不动');
  assert.ok(!r.stdout.includes(FAKE_KEY) && !r.stderr.includes(FAKE_KEY), '密钥不打印');
  rmSync(t.d, {recursive: true, force: true});
});

test('一个读法对多种写法（かく：書く、描く）：不发请求，退出码不是 0', async () => {
  seen.length = 0; status = 200;
  const t = fresh(), before = readFileSync(path.join(t.out, 'index.json'), 'utf8');
  const r = await run(['--redo', 'かく'], t);
  assert.notEqual(r.code, 0);
  assert.equal(seen.length, 0);
  assert.match(r.stderr, /書く/); assert.match(r.stderr, /描く/);
  assert.equal(readFileSync(path.join(t.out, 'index.json'), 'utf8'), before);
  // 和一个能录的写在一起也一句都不发
  const r2 = await run(['--redo', 'うんどう', '--redo', 'かく'], t);
  assert.notEqual(r2.code, 0);
  assert.equal(seen.length, 0);
  assert.equal(readFileSync(path.join(t.out, 'index.json'), 'utf8'), before);
  rmSync(t.d, {recursive: true, force: true});
});

test('和 --only、--limit、--ab、--try 一起写：报错，不发请求', async () => {
  seen.length = 0; status = 200;
  const t = fresh();
  for (const extra of [['--only', 'word'], ['--limit', '3'], ['--ab', '2'], ['--try']]) {
    const r = await run(['--redo', 'うんどう', ...extra], t);
    assert.notEqual(r.code, 0, extra.join(' '));
    assert.match(r.stderr, new RegExp(extra[0]));
  }
  assert.equal(seen.length, 0);
  assert.equal(index(t.out)['うんどう'].said, 'うんどう');
  rmSync(t.d, {recursive: true, force: true});
});

test('--dry --redo うんどう：不发请求，打印要重录的词、交出去的字、要覆盖的文件', async () => {
  seen.length = 0; status = 200;
  const t = fresh();
  const r = await run(['--dry', '--redo', 'うんどう'], t);
  console.log(r.stdout.trim());
  assert.equal(r.code, 0, r.stderr);
  assert.equal(seen.length, 0);
  const name = sha('うんどう') + '.mp3';
  assert.ok(r.stdout.includes('重录「うんどう」'));
  assert.ok(r.stdout.includes('「運動」'));
  assert.ok(r.stdout.includes(path.join(t.out, name)));
  assert.ok(r.stdout.includes(path.join(t.out, '_ab', sha('うんどう') + '.kana.mp3')));
  assert.equal(index(t.out)['うんどう'].said, 'うんどう');
  assert.deepEqual(readFileSync(path.join(t.out, name)), OLD);
  rmSync(t.d, {recursive: true, force: true});
});

test('不能重录的几种：没有汉字写法、题库里没有、已经换过、文法也念的、没录过的、_ab/ 里已经留过；都不发请求', async () => {
  seen.length = 0; status = 200;
  const t = fresh();
  for (const w of ['チャンス', 'ありえないよみかた', 'うんどうかい', 'おれる', 'ひとり']) {
    const r = await run(['--redo', w], t);
    assert.notEqual(r.code, 0, w);
    assert.ok(r.stderr.includes(`「${w}」`), w);
  }
  mkdirSync(path.join(t.out, '_ab'), {recursive: true});
  writeFileSync(path.join(t.out, '_ab', sha('うんどう') + '.kana.mp3'), Buffer.from('EARLIER'));
  const r = await run(['--redo', 'うんどう'], t);
  assert.notEqual(r.code, 0);
  assert.deepEqual(readFileSync(path.join(t.out, '_ab', sha('うんどう') + '.kana.mp3')), Buffer.from('EARLIER'));
  assert.equal(seen.length, 0);
  rmSync(t.d, {recursive: true, force: true});
});

test('假接口回错：停下，原文件和登记表都不动', async () => {
  seen.length = 0; status = 500;
  const t = fresh(), before = readFileSync(path.join(t.out, 'index.json'), 'utf8');
  const r = await run(['--redo', 'うんどう'], t);
  status = 200;
  assert.notEqual(r.code, 0);
  assert.equal(seen.length, 1);
  assert.equal(readFileSync(path.join(t.out, 'index.json'), 'utf8'), before);
  assert.deepEqual(readFileSync(path.join(t.out, sha('うんどう') + '.mp3')), OLD);
  assert.ok(!existsSync(path.join(t.out, '_ab', sha('うんどう') + '.kana.mp3')));
  rmSync(t.d, {recursive: true, force: true});
});

test('写两次 --redo（うんどう、しんぶん）：按顺序各发一句，两条登记、两份留底都对', async () => {
  seen.length = 0; status = 200;
  const t = fresh();
  const r = await run(['--redo', 'うんどう', '--redo', 'しんぶん'], t);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(seen.map(s => s.body.text), ['運動', '新聞']);
  const ix = index(t.out), note = `假名那一遍中间停了，换成了给汉字录的这一遍（${today}）`;
  assert.deepEqual(ix['うんどう'], {file: sha('うんどう') + '.mp3', said: '運動', kind: 'word', note});
  assert.deepEqual(ix['しんぶん'], {file: sha('しんぶん') + '.mp3', said: '新聞', kind: 'word', note});
  assert.deepEqual(readFileSync(path.join(t.out, '_ab', sha('うんどう') + '.kana.mp3')), OLD);
  assert.deepEqual(readFileSync(path.join(t.out, '_ab', sha('しんぶん') + '.kana.mp3')), OLD2);
  assert.deepEqual(readFileSync(path.join(t.out, sha('しんぶん') + '.mp3')), MP3);
  rmSync(t.d, {recursive: true, force: true});
});

test('超过上限（TTS_CAP=1）：停下，不发请求', async () => {
  seen.length = 0; status = 200;
  const t = fresh();
  process.env.TTS_CAP = '1';
  const r = await run(['--redo', 'うんどう'], t);
  delete process.env.TTS_CAP;
  assert.equal(r.code, 3, r.stderr);
  assert.equal(seen.length, 0);
  assert.equal(index(t.out)['うんどう'].said, 'うんどう');
  rmSync(t.d, {recursive: true, force: true});
});
