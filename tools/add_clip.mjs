// 把一句录好的听力配音收进 app/audio/items/，并登记到 index.json。
// 用法：node tools/add_clip.mjs "<录的时候念的那句话>" "<音频的下载地址，或本机文件路径>"
// 文件名用这句话的哈希，所以同一句话只存一份；题库里 audio 和这句话一模一样的听力题都登记上。
// 只登记不生成：生成要一句一句来（见 CLAUDE.md「配音」），这个脚本一次也只收一句。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [text, from] = process.argv.slice(2);
if (!text || !from) { console.error('用法：node tools/add_clip.mjs "<那句话>" "<下载地址或文件路径>"'); process.exit(2); }

const ids = [];
for (const f of readdirSync(path.join(root, 'content')).filter(f => f.endsWith('.json')).sort()) {
  const pack = JSON.parse(readFileSync(path.join(root, 'content', f), 'utf8'));
  for (const it of pack.items || []) if (it.skill === 'listening' && it.audio === text) ids.push(it.id);
}
if (!ids.length) { console.error(`题库里没有哪道听力题的 audio 是「${text}」，没有登记。`); process.exit(1); }

const bytes = /^https?:/.test(from) ? Buffer.from(await (await fetch(from)).arrayBuffer()) : readFileSync(from);
const isMp3 = bytes.subarray(0, 3).toString('latin1') === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
if (!isMp3 || bytes.length < 2000) { console.error(`拿到的不是 MP3（${bytes.length} 字节），没有登记。`); process.exit(1); }

const dir = path.join(root, 'app/audio/items'), name = createHash('sha1').update(text, 'utf8').digest('hex').slice(0, 12) + '.mp3';
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, name), bytes);
const indexFile = path.join(dir, 'index.json'), index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : {};
for (const id of ids) index[id] = { file: name, text };
writeFileSync(indexFile, JSON.stringify(Object.fromEntries(Object.keys(index).sort().map(k => [k, index[k]])), null, 1) + '\n', 'utf8');
console.log(`存了 ${name}（${bytes.length} 字节），登记到 ${ids.join('、')}；登记表现在有 ${Object.keys(index).length} 道题。`);
