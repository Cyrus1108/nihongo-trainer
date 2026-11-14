// 检查 content/ 里的题库：node tools/validate.mjs
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)(path.join(root, 'app', 'core.js'));
// content-private/ 是用只限私人使用的素材做的题。服务只有指定了录音的文件夹才读它，但内容检查每次都查，免得打开时才发现坏了。
const packs = [], errs = [];
let extra = 0;
for (const [name, dir] of [['content', path.join(root, 'content')], ['content-private', path.join(root, 'content-private')]]) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    try {
      const p = JSON.parse(readFileSync(path.join(dir, f), 'utf8')); p.pack = p.pack || f.replace(/\.json$/, ''); packs.push(p);
      if (name === 'content-private') {
        extra += (p.items || []).length;
        for (const it of p.items || []) if (it.skill === 'listening' && typeof it.clip !== 'string') errs.push(`${f} 的 ${it.id}：私人题库里的听力题要有 clip（录音在素材库里的相对路径）`);
      }
    } catch (e) { errs.push(`${name}/${f} 不是合法的 JSON：${e.message}`); }
  }
}
errs.push(...Core.validateContent(packs));
const {points, items} = Core.mergePacks(packs);
// 只讲知识、不出题的页（content/know.json）：下面没有题，列的是题库里已有的词（learn.words，validateContent 查过找得到）
const pageOnly = p => p.learn && Array.isArray(p.learn.words) && p.learn.words.length > 0;
for (const p of points) if (!pageOnly(p) && !items.some(i => i.points.includes(p.id))) errs.push(`知识点 ${p.id} 下面没有题目`);
const by = (k) => items.reduce((m, i) => (m[i[k]] = (m[i[k]] || 0) + 1, m), {});
console.log(`题库 ${packs.length} 个 · 知识点 ${points.length} 个 · 题目 ${items.length} 道` + (extra ? `（其中 ${extra} 道在 content-private，平时不出）` : ''));
console.log('按技能', by('skill'), '按方式', by('mode'), '按题型', by('type'));
if (errs.length) { console.error(`\n有 ${errs.length} 个问题：\n` + errs.map(e => ' - ' + e).join('\n')); process.exit(1); }
console.log('内容检查通过');
