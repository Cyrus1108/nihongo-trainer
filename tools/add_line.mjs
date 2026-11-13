// 把一句录好的台词配音收进 app/audio/lines/，并登记到 index.json（{台词的日语原文: 文件名}）。
// 用法：node tools/add_line.mjs "<台词的日语原文>" "<音频的下载地址，或本机文件路径>"
// 台词必须是 app/app.js 的 LINES 里现有的一句，一个字都不能差。只登记不生成；生成要一句一句来（见 CLAUDE.md「配音」）。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [text, from] = process.argv.slice(2);
if (!text || !from) { console.error('用法：node tools/add_line.mjs "<台词>" "<下载地址或文件路径>"'); process.exit(2); }
const app = readFileSync(path.join(root, 'app/app.js'), 'utf8');
const lines = [...app.slice(app.indexOf('const LINES = {'), app.indexOf('const lineN = {}')).matchAll(/ja: '([^']+)'/g)].map(m => m[1]);
if (process.argv.includes('--list')) { console.log(JSON.stringify(lines)); process.exit(0); }
if (!lines.includes(text)) { console.error(`台词表里没有「${text}」这一句，没有登记。`); process.exit(1); }

const bytes = /^https?:/.test(from) ? Buffer.from(await (await fetch(from)).arrayBuffer()) : readFileSync(from);
const isMp3 = bytes.subarray(0, 3).toString('latin1') === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
if (!isMp3 || bytes.length < 2000) { console.error(`拿到的不是 MP3（${bytes.length} 字节），没有登记。`); process.exit(1); }

const dir = path.join(root, 'app/audio/lines'), name = createHash('sha1').update(text, 'utf8').digest('hex').slice(0, 12) + '.mp3';
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, name), bytes);
const indexFile = path.join(dir, 'index.json'), index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : {};
index[text] = name;
for (const k of Object.keys(index)) if (!lines.includes(k)) delete index[k];   // 台词改过以后，旧的登记顺手清掉
writeFileSync(indexFile, JSON.stringify(Object.fromEntries(Object.keys(index).sort().map(k => [k, index[k]])), null, 1) + '\n', 'utf8');
console.log(`存了 ${name}（${bytes.length} 字节）；台词表 ${lines.length} 句，已录 ${Object.keys(index).length} 句。`);
