// 进步读数统计：node tools/progress_stats.mjs <作答记录.jsonl> [--today YYYY-MM-DD] [--content 题库文件夹] [--config config.json]
// 只读：读作答记录与 content/，交给 app/core.js 的 Core.tidyLog / Core.progress 算出 JSON 并打印到标准输出，
// 不写任何文件，不读 content-private/ 或 progress/。算数全在核心的 progress 里（页面和 App 也用那一份）。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Core = createRequire(import.meta.url)(path.join(root, 'app', 'core.js'));

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i];
  else opt.log = opt.log || args[i];
}
if (!opt.log) {
  console.error('用法：node tools/progress_stats.mjs <作答记录.jsonl> [--today YYYY-MM-DD] [--content 题库文件夹] [--config config.json]');
  process.exit(2);
}
if (!existsSync(opt.log)) { console.error(`找不到作答记录：${opt.log}`); process.exit(1); }
const today = opt.today || Core.localDay(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) { console.error(`--today 要写成 YYYY-MM-DD：${today}`); process.exit(2); }

let cfg = {};
const cfgPath = opt.config || path.join(root, 'config.json');
if (existsSync(cfgPath)) { try { cfg = JSON.parse(readFileSync(cfgPath, 'utf8')); } catch { cfg = {}; } }
const eng = cfg.engine || null;

// 只读 content/，不读 content-private/
const dir = opt.content || path.join(root, 'content');
const packs = readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
  const p = JSON.parse(readFileSync(path.join(dir, f), 'utf8'));
  p.pack = p.pack || f.replace(/\.json$/, '');
  return p;
});
const { items } = Core.mergePacks(packs);

const raw = [];
let bad = 0;
for (const line of readFileSync(opt.log, 'utf8').split(/\r?\n/)) {
  if (!line.trim()) continue;
  try { raw.push(JSON.parse(line)); } catch { bad++; }
}
const tidy = Core.tidyLog(raw, { today });
const out = Core.progress(items, tidy.log, today, {
  engine: eng,
  dropped: { bad: bad + tidy.dropped.bad, dup: tidy.dropped.dup, future: tidy.dropped.future },
});

console.log(JSON.stringify(out, null, 2));
