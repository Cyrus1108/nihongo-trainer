// 离线审计答题出声：公开题库里每道题「出题时放的」和「答完念的」走录音还是浏览器语音，录音文件在不在、坏没坏。
// 不放声音、不联网、不读 content-private 和作答记录。判定照 app/app.js 的真函数：从源码里原样抠出
// KANA、JA_TEXT、isJa、readingOf、sentenceOf、readClip、leadOf、pickClip，放进 vm 里跑，不另写一套。
// 用法：node tools/voice_audit.mjs [--json] [--text "要定位的句子"]   默认定位「大きい声で読んでください。」
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'app');
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const ti = args.indexOf('--text');
const TARGET = ti >= 0 ? args[ti + 1] : '大きい声で読んでください。';

// ---- 公开题库（只读 content/，和服务一样跳过读不了的文件） ----
const items = [];
for (const f of fs.readdirSync(path.join(ROOT, 'content')).filter(f => f.endsWith('.json')).sort()) {
  let j; try { j = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', f), 'utf8')); } catch { continue; }
  for (const it of (Array.isArray(j) ? j : j.items || [])) if (it && it.id) items.push({...it, _file: f});
}
const readJson = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return {}; } };
const readIdx = readJson(path.join(APP, 'audio/read/index.json'));
const itemIdx = readJson(path.join(APP, 'audio/items/index.json'));
// 服务（server.py read_clips）给页面的 clips 是 {id: {file: 'audio/items/xx.mp3', text}}，只含文件在的。这里先全给，后面单独查文件
const itemClips = Object.fromEntries(Object.entries(itemIdx).map(([id, c]) => [id, {...c, file: `audio/items/${c.file}`}]));

// ---- 从 app.js 抠函数 ----
const src = fs.readFileSync(path.join(APP, 'app.js'), 'utf8');
function grab(re, name) { const m = src.match(re); if (!m) throw new Error(`app.js 里找不到 ${name}，函数改了名或改了写法，审计工具要跟着改`); return m[0]; }
const fnSrc = name => {   // 从「function name(」起，数大括号到配对的那一个
  const i = src.indexOf(`function ${name}(`); if (i < 0) throw new Error(`app.js 里找不到 function ${name}`);
  let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; }
  return src.slice(i, j + 1);
};
const code = [
  grab(/const KANA = .*;/, 'KANA'), grab(/const JA_TEXT = .*;/, 'JA_TEXT'), grab(/const isJa = .*;/, 'isJa'),
  grab(/const READ_GAIN = .*;/, 'READ_GAIN'), grab(/const CLIP_GAIN = .*;/, 'CLIP_GAIN'),
  fnSrc('readingOf'), fnSrc('sentenceOf'), fnSrc('readClip'), fnSrc('leadOf'), fnSrc('pickClip'),
  'this.out = {leadOf, pickClip, readClip};',
].join('\n');
const box = {content: {items}, readClips: readIdx, itemClips};
vm.runInNewContext(code, box);
const {leadOf, pickClip} = box.out;

// ---- mp3 检查：只读文件头和帧头，量时长，不解码不放 ----
const BR = {1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]};
const SR = {3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000]};
const mp3Memo = new Map();
function mp3(rel) {
  if (mp3Memo.has(rel)) return mp3Memo.get(rel);
  const p = path.join(APP, rel); let r;
  if (!fs.existsSync(p)) r = {state: 'missing'};
  else {
    const b = fs.readFileSync(p);
    let o = 0;
    if (b.length > 10 && b.toString('latin1', 0, 3) === 'ID3') o = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127));
    let frames = 0, secs = 0, bad = 0;
    while (o + 4 <= b.length) {
      if (b[o] !== 0xff || (b[o + 1] & 0xe0) !== 0xe0) { if (frames === 0 && o < 4096) { o++; continue; } bad++; break; }
      const ver = (b[o + 1] >> 3) & 3, layer = (b[o + 1] >> 1) & 3, bi = b[o + 2] >> 4, si = (b[o + 2] >> 2) & 3, pad = (b[o + 2] >> 1) & 1;
      if (layer !== 1 || ver === 1 || bi === 0 || bi === 15 || si === 3) { bad++; break; }   // 只认 Layer III
      const rate = SR[ver][si], kbps = BR[ver === 3 ? 1 : 2][bi], spf = ver === 3 ? 1152 : 576;
      const len = Math.floor((ver === 3 ? 144 : 72) * kbps * 1000 / rate) + pad;
      if (o + len > b.length + 1) break;   // 最后一帧被截了一点：不算坏
      frames++; secs += spf / rate; o += len;
    }
    r = !b.length ? {state: 'empty'} : frames < 3 ? {state: 'corrupt', bytes: b.length} : {state: 'ok', bytes: b.length, secs: +secs.toFixed(2), frames, tailJunk: bad > 0};
  }
  mp3Memo.set(rel, r); return r;
}

// ---- 逐题 ----
const morae = t => [...String(t).replace(/[\s、。？！「」・ー〜～,.!?]/g, '')].length || 1;
const rows = [];
for (const it of items) {
  const row = {id: it.id, file: it._file, skill: it.skill};
  if (it.skill === 'listening') {   // 出题时 speakQ：pickClip 有就放录音，没有就浏览器语音念 it.audio（带 clip 的不念）
    const s = pickClip(it, itemClips), reg = itemClips[it.id];
    row.q = {text: it.audio, src: s, chk: s ? mp3(s) : null, stale: !!reg && !s};
  }
  const l = leadOf(it);
  if (l) row.lead = {text: l.text, src: l.src, chk: l.src ? mp3(l.src) : null, noTts: !!l.noTts};
  rows.push(row);
}
const kind = v => !v ? 'none' : v.src ? (v.chk.state === 'ok' ? 'clip' : 'clip-' + v.chk.state) : 'tts';
const tally = key => rows.filter(r => key !== 'q' || r.skill === 'listening').reduce((m, r) => { const k = kind(r[key]); m[k] = (m[k] || 0) + 1; return m; }, {});

// 时长离群：同一份登记表里，每个字花的时间超过中位数 2.2 倍的，疑似念了两遍或拖长（门槛是估的，只作线索）
function outliers(idx, dir) {
  const list = Object.entries(idx).map(([k, c]) => {
    const text = dir === 'read' ? k : c.text, m = mp3(`audio/${dir}/${c.file}`);
    return m.state === 'ok' ? {key: k, text, file: c.file, secs: m.secs, per: m.secs / morae(text)} : null;
  }).filter(Boolean);
  const per = list.map(x => x.per).sort((a, b) => a - b), med = per[per.length >> 1] || 0;
  return {median: +med.toFixed(3), list: list.filter(x => morae(x.text) >= 6 && x.per > med * 2.2).sort((a, b) => b.per / 1 - a.per).map(x => ({...x, per: +x.per.toFixed(3), x: +(x.per / med).toFixed(2)}))};
}
const regState = (idx, dir) => Object.entries(idx).reduce((m, [, c]) => { const s = mp3(`audio/${dir}/${c.file}`).state; m[s] = (m[s] || 0) + 1; return m; }, {});
const orphans = dir => { const used = new Set(Object.values(dir === 'read' ? readIdx : itemIdx).map(c => c.file)); return fs.readdirSync(path.join(APP, 'audio', dir)).filter(f => f.endsWith('.mp3') && !used.has(f)); };
// 读法表里有、题库现在已经不念的文字
const leadTexts = new Set(rows.map(r => r.lead && r.lead.text && String(r.lead.text).trim()).filter(Boolean));
const unusedRead = Object.keys(readIdx).filter(k => !leadTexts.has(k.trim()));

// 定位目标句
const bare = t => String(t || '').replace(/\s+/g, '');
const hit = rows.filter(r => bare(r.q && r.q.text) === bare(TARGET) || bare(r.lead && r.lead.text) === bare(TARGET));
const where = hit.map(r => {
  const it = items.find(x => x.id === r.id), seq = [];
  if (r.q) seq.push(`出题自动放一次（app.js speakQ，第一次手势后 350ms）：${r.q.src || '浏览器语音'}`);
  if (r.lead) seq.push(`答完 lead=leadOf(it) 再放一次（say/sayLead → playLead）：${r.lead.src || '浏览器语音'}`);
  return {id: r.id, file: r.file, skill: r.skill, type: it.type, q: r.q, lead: r.lead, sequence: seq};
});
const sameFile = [...new Set(hit.flatMap(r => [r.q && r.q.src, r.lead && r.lead.src]).filter(Boolean))];
const regHits = {
  items: Object.entries(itemIdx).filter(([, c]) => bare(c.text) === bare(TARGET)).map(([id, c]) => ({id, ...c})),
  read: Object.entries(readIdx).filter(([k]) => bare(k) === bare(TARGET)).map(([k, c]) => ({text: k, ...c})),
};
// 目标句的文件在离群表里吗：录音本身是不是念了两遍
const outItems = outliers(itemIdx, 'items'), outRead = outliers(readIdx, 'read');
const fileHint = [...regHits.items.map(c => ({reg: 'items', ...c, mp3: mp3(`audio/items/${c.file}`)})), ...regHits.read.map(c => ({reg: 'read', ...c, mp3: mp3(`audio/read/${c.file}`)}))];
// 同一句别的长度相近的录音，给个对照
const peer = Object.entries(itemIdx).filter(([, c]) => Math.abs(morae(c.text) - morae(TARGET)) <= 2 && bare(c.text) !== bare(TARGET))
  .map(([id, c]) => ({id, text: c.text, secs: mp3(`audio/items/${c.file}`).secs})).filter(x => x.secs);

const report = {
  items: items.length,
  listeningQuestion: tally('q'), afterAnswerLead: tally('lead'),
  staleListening: rows.filter(r => r.q && r.q.stale).map(r => r.id),
  registry: {items: {entries: Object.keys(itemIdx).length, files: regState(itemIdx, 'items'), orphans: orphans('items')},
    read: {entries: Object.keys(readIdx).length, files: regState(readIdx, 'read'), orphans: orphans('read'), unusedTexts: unusedRead.length}},
  broken: rows.flatMap(r => ['q', 'lead'].filter(k => r[k] && r[k].src && r[k].chk.state !== 'ok').map(k => ({id: r.id, where: k, src: r[k].src, state: r[k].chk.state}))),
  longPerChar: {items: outItems, read: outRead},
  target: {text: TARGET, items: where, registries: fileHint, sharedFile: sameFile, peers: peer},
};
if (asJson) { console.log(JSON.stringify(report, null, 1)); process.exit(0); }
const p = (...a) => console.log(...a);
p(`公开题库 ${report.items} 题（content/*.json，不含 content-private）`);
p(`听力题出题时：`, report.listeningQuestion, ` 录音登记了但文字对不上而退回的：${report.staleListening.length}`, report.staleListening.join(' '));
p(`答完念的（leadOf）：`, report.afterAnswerLead, '（clip=放录音，tts=浏览器语音，none=不念，clip-missing/corrupt=录音坏了退回浏览器语音）');
p(`登记表 items：${report.registry.items.entries} 条`, report.registry.items.files, `没登记的文件 ${report.registry.items.orphans.length}`);
p(`登记表 read：${report.registry.read.entries} 条`, report.registry.read.files, `没登记的文件 ${report.registry.read.orphans.length}，题库已不念的文字 ${report.registry.read.unusedTexts}`);
p(`坏的或缺的录音：${report.broken.length}`, report.broken.slice(0, 20));
p(`每字时长中位数 items ${outItems.median}s、read ${outRead.median}s；超过 2.2 倍的（疑似念两遍或拖长）：items ${outItems.list.length}、read ${outRead.list.length}`);
for (const x of [...outItems.list, ...outRead.list].slice(0, 15)) p(`  ${x.file} ${x.secs}s ×${x.x} ${x.text}`);
p(`\n定位「${TARGET}」：`);
for (const w of where) { p(`  ${w.id}（${w.file}，${w.skill}/${w.type}）`); w.sequence.forEach(s => p(`    - ${s}`)); }
for (const f of fileHint) p(`  登记表 ${f.reg}：${f.file}`, f.said ? `said=${f.said}` : '', f.mp3);
p(`  对照（items 里字数相近的）：`, peer.map(x => `${x.id} ${x.secs}s`).join('，'));
