// 检查 content/ 里的题库：node tools/validate.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)(path.join(root, 'app', 'core.js'));
const dir = path.join(root, 'content');
const packs = [], errs = [];
for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  try { const p = JSON.parse(readFileSync(path.join(dir, f), 'utf8')); p.pack = p.pack || f.replace(/\.json$/, ''); packs.push(p); }
  catch (e) { errs.push(`${f} 不是合法的 JSON：${e.message}`); }
}
errs.push(...Core.validateContent(packs));
const {points, items} = Core.mergePacks(packs);
for (const p of points) if (!items.some(i => i.points.includes(p.id))) errs.push(`知识点 ${p.id} 下面没有题目`);
const by = (k) => items.reduce((m, i) => (m[i[k]] = (m[i[k]] || 0) + 1, m), {});
console.log(`题库 ${packs.length} 个 · 知识点 ${points.length} 个 · 题目 ${items.length} 道`);
console.log('按技能', by('skill'), '按方式', by('mode'), '按题型', by('type'));
if (errs.length) { console.error(`\n有 ${errs.length} 个问题：\n` + errs.map(e => ' - ' + e).join('\n')); process.exit(1); }
console.log('内容检查通过');
