# 「专注范围」任务汇报

任务说明：`C:\Users\qjuna\.claude\jobs\8741b048\tmp\spec-A-专注范围.md`
执行分支：`Cyrus1108/focus-1205`（基于 `b8f4a3e`）
汇报时间：2026-12-05

---

## 一、改了什么、为什么（按文件）

### 1. 题库（仅加 `lesson` 字段，其余未动一字）
- `content/try-n3-07.json`：给全部 10 个知识点（`t3-62`～`t3-71`）增加 `"lesson": "TRY N3 第7课"`。
- `content/class-grammar.json`：给分组为「第18课」的 2 个知识点（`l18-weather`、`l18-expr`）增加 `"lesson": "第18课"`。

### 2. 核心与测试
- `app/core.js`：
  - `validateContent`：支持校验知识点可选字段 `lesson`（出现时必须是非空字符串）。
  - `focusPickOn(eng)`：开关读取辅助函数（`eng.focusPick === true` 才算开；`buildFocus` 等核心函数不看此开关，仅页面入口看）。
  - `focusCatalog(points, items)`：按「课（`lesson`）」「级别（`level`，按 N5→N4→N3→N2→N1 排序）」「分组（`group`，同名跨级别合并）」归类，自动排除一道题都没有的知识点（如 `k-date`），不写死课名。
  - `focusBase` + `buildFocus(items, log, today, cfg, opts)`：按四档排成一列（一档到期复习 → 二档未到期答错过 → 三档未学新题/未摸底词摸底题 → 四档未到期未错过凑数），排除今天已答过（含普通、加练、摸底）、`probeWait` 仍在等的摸底题、认得词的 `covered` 题、未摸底词的非摸底题；先截前 N 道（或按 `opts.minutes` 混技能截 5 分钟），再按 `SKILLS`（`vocab`、`grammar`、`listening`）分阶段，阶段内保持档的先后；返回每题固定在本组开始时的记录标记 `kinds`（`'normal'` / `'drill'` / `'place'`）与 `probes`、`tiers`。
  - `focusState(group, log, today)`：追踪专注这一组的进度（兼容同一组内混合普通、`drill: 1`、`place: 1` 三种记录；摸底题答过即过不重问，其余答错排到本阶段队尾；全部题目计入本组 `distinct` / `firstOk` / `wrongItems`）。
  - 原有 `buildPlan`、`replay`、`stepOne`、`buildDrill`、`buildPlacement`、`sessionState` 等函数一字未改，保证开关关着时与 `main` 逐项一致。
- `tests/core.test.mjs`：把 `'focusPick'` 加进 `realCfgOld()` 的开关剥离名单。
- `tests/focus.test.mjs`（新增）：13 个单元测试，覆盖开关行为、`lesson` 校验、`focusCatalog`、空范围/未给范围、四档先后与档内排序、先截取后按技能分阶段、摸底与 `probeWait`/`covered` 过滤、今日已答过滤、`focusState` 混合记录、课表不变与次日排程、按分钟数截取、真实题库校验。

### 3. 页面与样式
- `app/index.html`：在 `#vSteps .picks-box` 中增加 `<div class="fpicks" id="fpicks" hidden></div>`；给 `#lockin` 内标题标签加 `id="lkKind"` 以区分「自选练习」与「专注范围」。
- `app/style.css`：增加 `.picks.four`（四张卡片时 2×2 排布）、`#vSteps.focus-step` 以及 `.fpicks` / `.fp-sec` / `.fp-chip` / `.fp-grp` / `.fp-pt` 样式。仅使用现有三档字号（`--fs-title` / `--fs-body` / `--fs-read`）、现有色板变量和现有按下过渡（`transform .12s var(--ease)`），未新增 `@keyframes`，未改动任何已有动效时长。
- `app/app.js`：
  - 新增模式 `'focusPick'` 及 `focusKind(it)`（按开组时 `group.kinds[it.id]` 逐题固定 `'normal' | 'drill' | 'place'`）。
  - 自选练习入口 `eCustom`：开关 `focusPick` 打开且专注范围有题可出时，不受「今天课表做到一半」和「学过的题今天都到期」限制（进去后原有三张卡片仍按原条件置灰）；课表半程时做完一组专注回主界面，课表保持「继续」且进度不丢。
  - 自选练习第一步新增卡片「专注范围」；选中后第二步进入「2/3 挑范围」（课、级别、分组及分组内展开单选知识点），勾选结果存 `localStorage.focusSel` 并自动清理题库已删项；未勾或总可出题数为 0 时右下角「下一步」置灰；左下摘要实时显示「一共 N 题」和范围名（单选显原名、多选显「第一项 等 N 项」）。
  - 第三步复用「选长度」（10 题、20 题、5 分钟）→ 确认锁定 → 启动画面（标题「专注范围」）→ 阶段条按技能着色 → 结算（「这一组专注范围做完了」、做题数、首答正确率、答错的题、知识点卡片、「再来一组」续出剩余题）。
  - 在 `boot()` 增加测试模式专用 `&focus` 参数（强制开 `focusPick: true`），在 `selfTest()` 末尾增加完整 `&focus` 端到端自检，并适配 `?selftest&focus` 下的入口与第一步卡片数量断言。

### 4. 所有 `inDrill()` 出现处的逐处处理（按说明第 2.4 条）
`app/app.js` 中共有 4 处出现 `inDrill`：
1. **定义（`const inDrill = () => mode === 'drill' || mode === 'custom' || mode === 'focus';`）**：保持不含 `'focusPick'`，因为专注不是整组一刀切加练；新增 `focusKind(it)` 逐题查本组开始时定好的标记。
2. **`recompute()`**：原来 `if (mode === 'place') ... else if (inDrill()) ... else ...`；新增 `else if (mode === 'focusPick') { plan = group; sess = Core.focusState(group, log, today); }`，让专注这一组的进度正确汇总普通、`drill: 1`、`place: 1` 三种记录。
3. **`answer()` 存记录**：原来 `if (isPl) rec.place = 1; else if (inDrill()) rec.drill = 1;`；改为 `const fk = focusKind(it); const isPl = mode === 'place' || inPlanPlace(it) || fk === 'place'; if (isPl) rec.place = 1; else if (inDrill() || fk === 'drill') rec.drill = 1;`。同时 `isPl` 为真时沿用摸底规则（不播连对断掉台词、不放知识点晋升横幅）。
4. **`answerAfterMidnight()` 跨半夜存记录**：同 `answer()`，按 `focusKind(it)` 逐题决定写 `place: 1`、`drill: 1` 或普通记录。

### 5. 新增界面文案清单（原文，已照 `paiban-wenan` 第五节自查）
- 入口/步骤卡片：`专注范围`、`自己挑课、级别或知识点`
- 步骤名：`挑范围`
- 区块标题：`课`、`级别`、`分组`
- 展开/收起按钮：`展开`、`收起`
- 读数与状态：`N 题`、`已选 M/K`、`一共 N 题`、`还没选范围`、`未选`、`今天没有能练的题`、`XXX 等 N 项`
- 结算标题：`这一组专注范围做完了`
- 自查结论：无英文替代中文标签（`N5`/`N4`/`N3` 与数字均作为 `.read` 系统读数，与地图页一致）；字号严格三档；中文无额外字距；无 `→`/`>`/`//`/表情符号；无解释页面怎么用的废话。

### 6. 手机 App 发布与桌面依赖核查（按说明第 6.3 条，只读未改）
已核查 `tools/publish_content.mjs`、`android/make_web.mjs`、`android/web/android.js`：
- `tools/publish_content.mjs` 调本地服务 `/api/publish`，由 `android/make_web.mjs` 直接打包 `app/index.html`、`app/style.css`、`app/core.js`、`app/app.js`、`content/*.json` 与白名单配置 `config.json`（含 `engine`）。
- 结论：**合并并运行 `node tools/publish_content.mjs` 发布后，手机 App 会自动获得全部改动**（待 `config.json` 打开 `engine.focusPick` 即可露面）。
- 桌面专有依赖检查：**无**。专注范围只依赖 `localStorage`（WebView 支持，与 `customSel`、`dayMin` 相同）及已有的 `drill`、`place` 记录字段（`android/web/android.js` 的 `COUNTS` 和 `android/make_web.mjs` 的 `accepts` 均已包含 `['plays', 'slow', 'drill', 'place']`）。
- 已实际试跑 `node android/make_web.mjs --out C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\android-check` 通过（`app/app.js` 里的 7 处文案替换全部命中未破坏，生成页面 493 KB、题库和配置 2098 KB、录音 300 个）。

---

## 二、量到的数、证据完整路径，及「亲眼看过 vs 脚本输出」

### 1. 真实记录副本对照（脚本输出）
- 副本路径：`C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\reviews-copy.jsonl`（从原件只读复制，148,164 字节，1344 条记录，最后一天 `2026-12-01`）
- 旧版核心参照：`C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\core-main.js`（`git show main:app/core.js`）
- `tools/compare_core.mjs --old ... --log ... --today 2026-12-05` 输出：
  - **记录 1344 条，今天 2026-12-05，题库 3287 道。一共比了 39 项，不一样的 0 项（0.2 秒）。**
- 统计脚本：`C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\real_counts.mjs` 在 `2026-12-05` 量得的各范围可出题数与四档分布（脚本输出，全部与主导参考数吻合：TRY N3 第7课共 47 题做过 9 题、动词变化 60 题全到期、N4 文法 90 题全未做、N5 单词 1225 题做过 180 题）：

| 维度 | 名称 | 题库 | 可出 | 一档(到期) | 二档(错未到) | 三档(新/摸底) | 四档(凑数) |
|---|---|---:|---:|---:|---:|---:|---:|
| 课 | TRY N3 第7课 | 47 | 47 | 9 | 0 | 38 (摸 0) | 0 |
| 课 | 第18课 | 9 | 9 | 0 | 0 | 9 (摸 0) | 0 |
| 级别 | N5 | 1525 | 977 | 291 | 0 | 642 (摸 408) | 44 |
| 级别 | N4 | 1705 | 987 | 203 | 0 | 784 (摸 596) | 0 |
| 级别 | N3 | 57 | 57 | 9 | 0 | 48 (摸 0) | 0 |
| 分组 | TRY N3 第7课 | 47 | 47 | 9 | 0 | 38 (摸 0) | 0 |
| 分组 | 会话讲义 | 10 | 10 | 0 | 0 | 10 (摸 0) | 0 |
| 分组 | 动词变化 | 60 | 60 | 60 | 0 | 0 (摸 0) | 0 |
| 分组 | 自他动词 | 12 | 12 | 12 | 0 | 0 (摸 0) | 0 |
| 分组 | 助词 | 23 | 23 | 23 | 0 | 0 (摸 0) | 0 |
| 分组 | は与が | 29 | 29 | 29 | 0 | 0 (摸 0) | 0 |
| 分组 | 普通体 | 37 | 37 | 4 | 0 | 33 (摸 0) | 0 |
| 分组 | 第18课 | 9 | 9 | 0 | 0 | 9 (摸 0) | 0 |
| 分组 | 听力 | 67 | 67 | 67 | 0 | 0 (摸 0) | 0 |
| 分组 | 单词 | 366 | 366 | 168 | 0 | 198 (摸 0) | 0 |
| 分组 | N5 单词 | 1225 | 677 | 133 | 0 | 500 (摸 408) | 44 |
| 分组 | N4 单词 | 1314 | 596 | 0 | 0 | 596 (摸 596) | 0 |
| 分组 | N4 文法 | 90 | 90 | 0 | 0 | 90 (摸 0) | 0 |
| 合计 | 全部（不含 `k-date`） | 3287 | 2021 | 503 | 0 | 1474 (摸 1004) | 44 |

（注：N5 单词 1225 题 = 133 一档 + 44 四档 + 3 道 `probeWait` `due===null` 排除 + 46 道认得词 `covered` 排除 + 408 道未摸底词摸底题 + 92 道已摸底词未学新题 + 499 道未摸底词其余题排除。）

### 2. 截图完整路径与版面测量（全部 5 张截图已用图片读取亲眼看过）
截图脚本：`C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\shots.mjs`（地址 `http://127.0.0.1:8924/?fakevoice&focus`，数据为 `reviews-copy.jsonl` 的临时副本）：
1. 自选练习第一步带新卡片（1280×860）：`C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\shots\01-step1-focus-card-1280.png` — `innerWidth=1280, scrollWidth=1265, overflow=false, checked=3, overlaps=0`（**亲眼看过**：三张卡片等宽对齐，专注范围显示 2021 题）
2. 挑范围（1280×860）：`C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\shots\02-pick-scope-1280.png` — `innerWidth=1280, scrollWidth=1265, overflow=false, checked=25, overlaps=0`（**亲眼看过**：课/级别/分组三块清晰，「动词变化」展开并勾「て形・た形」，左下显示「专注范围 · TRY N3 第7课 等 2 项 · 10 题」「一共 59 题」）
3. 挑范围（1280×860，缩放 1.5）：`C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\shots\03-pick-scope-scale15.png` — `innerWidth=1280, scrollWidth=1265, overflow=false, checked=25, overlaps=0`（**亲眼看过**：文字与边框清晰无错位）
4. 挑范围（390×844 手机宽度）：`C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\shots\04-pick-scope-390.png` — `innerWidth=390, scrollWidth=390, overflow=false, checked=25, overlaps=0`（**亲眼看过**：无横向溢出，展开知识点单列排布整齐）
5. 专注结算页（1280×860）：`C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\shots\05-focus-summary-1280.png` — `title="这一组专注范围做完了", sum="10道题做完100%第一次就答对", cards=3, moreHidden=false, overflow=false, err=""`（**亲眼看过**：两栏排布、3 张知识点卡、再来一组与回主界面按钮正常）

**区分说明**：
- **亲眼看过的**：上述全部 5 张 PNG 截图、`st-focus3-data\reviews.jsonl` 末尾 12 条落盘记录文本。
- **仅脚本输出的**：各项自动化测试输出、`compare_core.mjs` 比对结果、`real_counts.mjs` 统计表、`mutate_check.mjs` 变异结果、三种页面自检 JSON、DOM 盒模型测量数。

---

## 三、每一项测试的实际数字

1. `node --test tests/core.test.mjs`：**124/124 通过**（0 失败，耗时 90.7s；含所有旧版核心回归对照）。
2. `node --test tests/focus.test.mjs`：**13/13 通过**（0 失败，耗时 0.12s）。
3. `python tests/server_test.py`：**195/195 通过**（0 失败）。
4. `node tools/validate.mjs`：**通过**（题库 11 个 · 知识点 99 个 · 题目 3304 道，其中 17 道在 `content-private`）。
5. 变异测试（`C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\mutate_check.mjs`，在临时副本中跑，未动仓库代码）：**共测 7 种破坏，抓到 7 种，没抓到 0 种**：
   - 破坏四档先后（三档排到一、二档前）→ 抓到（3 fail）
   - 破坏第二档标记（误记为 normal）→ 抓到（1 fail）
   - 破坏第一档标记（误记为 drill）→ 抓到（3 fail）
   - 破坏摸底题标记（未摸底词摸底题误记为 normal）→ 抓到（2 fail）
   - 破坏未摸底词过滤（允许非摸底题混入）→ 抓到（2 fail）
   - 破坏今日已答过滤（今天答过仍能出）→ 抓到（1 fail）
   - 破坏阶段拆分（不按技能分阶段）→ 抓到（2 fail）
6. 页面自检（全部使用独立干净的 `--data` 文件夹，无界面 Edge via `cdp.mjs` + `tools/selftest_vt.mjs`）：
   - `http://127.0.0.1:8921/?selftest`：**`ok: true`，`err: ""`，0 失败**（`cleared: 60/60`, `place.ok: true`, `drill.ok: true`, `spoke: 71`）。
   - `http://127.0.0.1:8922/?selftest&placement`：**`ok: true`，`err: ""`，0 失败**（`cleared: 60/60`, `place.ok: true`, `drill.ok: true`, `spoke: 71`）。
   - `http://127.0.0.1:8923/?selftest&focus`：**`ok: true`，`err: ""`，0 失败**（`cleared: 60/60`, 另有专注范围 10 题端到端实测：落盘 11 条记录 = 3 条 `place: 1` + 2 条 `drill: 1` + 6 条普通记录含 1 次答错重做，今日课表签名完全一致，半程课表可进专注且返回仍为「继续」）。
   - 自检落盘证据：`C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\st-focus3-data\reviews.jsonl`。

---

## 四、提交编号和分支名

- 分支名：`Cyrus1108/focus-1205`（未合并、未推送、未动 `main`）
- 提交列表（由旧到新，基于 `b8f4a3e`）：
  1. `f7d3729` — 题库：为 TRY N3 第7课与第18课知识点补充 lesson 字段
  2. `99bead4` — 核心与测试：新增专注范围四档挑题、lesson 校验及单元测试
  3. `af7d330` — 页面：自选练习新增专注范围入口、挑范围步骤与 &focus 自检

---

## 五、我替他定了的事（说明没写、自行拿主意的）

1. **第二档（没到期但答错过）的判定与排序**：判定条件为 `s.lapses > 0 || hard.has(it.id) || wrongs > 0`（历史上有任一次答错、或进了难题名单 `leeches`、或 `lapses > 0` 归第二档；从未答错归第四档）。第二档内排序依次为：难题名单 (`leeches`) 优先 → 所属知识点弱项等级/分数高优先 → `lapses` 多优先 → 历史错次多优先 → 间隔短优先 → 题库原先后。
2. **第一档（今天到期）的「上次答错」判定与排序**：因同一天答错后会重做到答对、最后一条记录多为 `ok: true`，所以用 `s.interval === 0 || lastEvOk.get(it.id) === false` 判定「上次答错」（覆盖正常答错重做和 `drill: 'schedule'` 归零）。第一档内排序依次为：上次答错优先 → 难题优先 → 弱项等级/分数高优先 → 到期日早优先 → `lapses` 多优先 → 题库先后。
3. **第四档（凑数）排序**：弱项知识点优先 → 间隔短（相对不熟）优先 → 题库先后。
4. **`probeWait` 还在等的摸底题边界**：若 `st.place.wait.has(id)` 且 `s.due === null || s.due > today` 则排除；若该词别的题已学过且该摸底题 `s.due <= today`（今天已到期、在今天课表热身里），则不再算「还在等」，按第一档到期复习出（普通记录）。
5. **专注范围里的摸底题不重问，但计入结算题数与正确率**：按「照现有摸底规则算」，摸底题在 `focusState` 中答一次即过（答错不重问），但与组内其他题一起计入结算的「道题做完」「第一次就答对」「答错的题」，避免专选 N5/N4 单词时结算出现「0 道题做完」。
6. **级别的展示顺序**：`focusCatalog` 将级别按 `N5 → N4 → N3 → N2 → N1` 固定排序（其余未知级别排后），而非按题库 `order` 首次出现顺序（否则 `N3` 会排在 `N5` 前面）。
7. **「5 分钟」在混技能专注下的截断口径**：在 `buildFocus` 中支持 `opts.minutes`，按四档排好的顺序逐题累加 `secOf(it.skill)` 至不超过 300 秒（至少取 1 题）；全部候选总时长不足 300 秒时 `short: true` 并按现有格式显示「只有 N 题，约 M 分钟」。
8. **整组勾选与单点勾选的联动**：勾选整组时自动吸收并清除该组下的零散单点（避免标签重复计数）；整组勾选状态下展开取消其中某一个知识点时，自动转为勾选其余可出题的知识点；当某组全部可出题知识点都被单独勾满时，自动归并为整组勾选。
9. **已保存但今天可出 0 题的选项**：仍显示为虚线灰态（`.off`），但允许点一下取消勾选，防止用户被锁死在 0 题旧选择上；未勾选且 0 题的格子保持 `disabled` 点不了。
10. **开关判断严格度**：`focusPickOn(eng)` 使用 `eng.focusPick === true`（与 `oneWordOn`、`probeWaitOn` 口径一致）。
11. **`localStorage` 存储键**：使用独立键 `focusSel`（JSON `{lessons, levels, groups, points}`），`customSel` 继续存 `{scope, skill, len}`；`scope` 支持 `'focus'`。
12. **四张卡片排布与键盘快捷键**：当「本周课堂」生效且 `focusPick` 打开时，第一步共有 4 张卡片，自动切为 2×2（`.picks.four`），第一步数字快捷键放开到 `1`–`4`；第二步在「挑范围」时禁用数字键误触。
13. **服务 `accepts` 保护**：若 `placement` 开着且服务 `accepts` 不含 `'place'`（旧服务未重启），同样禁用专注范围并提示重启服务，防止 `place: 1` 被旧服务丢掉。

---

## 六、没验证的

1. **真机与安卓 App 实跑**：仅验证了 `android/make_web.mjs` 打包无误，未在安卓模拟器或真机 WebView 中实跑。
2. **真实语音、音效与手感**：自动化跑页均带 `?selftest` 或 `?fakevoice`，未在真实扬声器下验证音效节奏与日语语音。
3. **系统「减少动画」（`prefers-reduced-motion: reduce`）**：未单独在减少动画模式下截图走查「挑范围」屏。
4. **真鼠标、实体键盘与中文输入法**：所有操作均通过脚本派发事件验证，未做人工交互与 IME 组合输入实测。
5. **跨半夜在专注中途作答（`answerAfterMidnight`）**：代码已同步按 `focusKind(it)` 补齐标记逻辑，但未构造跨日时钟实测。
6. **主界面 150% 真机缩放与浏览器 Chrome**：截图使用无界面 Edge 的 `deviceScaleFactor: 1.5`，未在真机 150% DPI 的 Chrome 中核对。
7. **「本周课堂」生效时的 4 卡片第一步截图**：当前 `config.json` 无 `engine.lessons`，截图时第一步是 3 张卡片；4 张卡片的 2×2 样式未单独截图。

---

## 七、我看到的漏洞（只说不改），与说明里不清楚/需猜测的地方

### A. 看到的漏洞与五个开关连带作用（按说明第 6.1 条，只说不改）

1. **【硬冲突 / 高优先级漏洞】专注里答「不在今天课表里的新题」或「超过 `reviewCap`/`minutes` 的到期题」会改变今天 `buildPlan` 的题目集合！**
   - 根因：`app/core.js` 的 `buildPlan` 为了保住「再来一组（`extra`）」和「中途改短分钟数（`dayMin`）」的已答题，把今天**所有**不带 `drill`、不带 `place` 的记录都收进 `tried`（第 418–423 行），随后：
     - 第 523 行：`for (const i of unseen) if (tried.has(i.id) && !have.has(i.id) && fresh[i.skill]) fresh[i.skill].push(i);` —— 凡是今天以普通作答做过的**课表外新题**（比如今天课表 60 题不含「N4 文法」或「第18课」，用户在专注里做了 10 道「N4 文法」），重算 `dayPlan` 时这 10 道题会被**追加进今天课表**，`dayPlan.total` 从 60 涨成 70！而且如果今天课表原本一题没做（`fresh`），做完这组专注后回主界面，今天课表会变成「做到一半（10/70）」、确认键变成「继续」。
     - 第 444 行（`cutReview`）：同理，若在专注里做了排在 `reviewCap`（或 `dayMin` 时间预算）之后的到期题，也会被追加进今天课表的 `review`。
   - 为什么不能私自改 `buildPlan`：`tests/core.test.mjs:145` 明确断言 `Core.buildPlan(items, log.concat(rec(D1, 'v3', true)), D1, cfg, 0)` 必须保留课表外已做新题 `v3`，且不改 `server.py` 就不存在新字段能区分「来自再来一组/改短时间」和「来自专注范围」的普通记录。因此这是一个规则层的结构冲突：如果要求不改记录格式又不改 `buildPlan`，就只有「课表内到期题 + 课表内新题 + `drill` 题 + `place` 题」能保证 `dayPlan` 集合严格不变，课表外新题必然触发第 523 行追加。

2. **五个开关的逐一连带作用核查（说明第 6.1 条）**：
   - **`oneWord: true`（有副作用）**：`buildPlan` 第 436、442、483 行会把今天所有普通作答的单词题放进 `triedWords`。若某词 W 有两道题（W-1 在今天课表里，W-2 不在），用户在专注里用普通作答做了 W-2，重算今天课表时 `oneEach` 会把原本在课表里的 W-1 **踢掉**，换上 W-2（或让后面另一个词顶上来），直接改变今天课表的题目集合和先后。
   - **`newFirst`（有副作用）**：`buildPlan` 第 523 行把 `tried` 追加进 `fresh` 发生在第 535 行 `newFirst` 拆分 `first`（「新的」）**之前**。平时 `fresh` 够长时追加在末尾不影响 `first`，但若原本 `fresh` 某技能题数不足 `nf`（例如 `dayMin` 预算紧或 `newPerDay` 较小），或 `oneWord` 变动了 `pools.vocab`，专注里的普通新题就可能改变 `first` 阶段的题目。
   - **`placePerDay`（轻微副作用）**：若 `placePerDay > 0` 且用户当天改短了 `dayMin`（导致 `placeItems` 截断得比 `fullProbes` 少），用户在专注里摸了落在 `fullProbes` 里、但被 `dayMin` 截掉的那几道摸底题（记 `place: 1`），`buildPlan` 第 528 行（`triedPlace`）会把它拉回今天的 `placeItems`，使课表摸底题变多。`placePerDay` 关着（当前 `config.json`）时无影响。
   - **`firstGap`（无异常）**：专注里未学新题以普通记录首次答对时，`isNew = true`，照常按 `firstGap`（当前 3 天）定间隔；首次答错仍为明天；摸底题优先走 `placeSkip`（16–30 天）不被 `firstGap` 覆盖。行为符合预期。
   - **`placeNote` / `placeOpen` / `probeWait`（可控但需知晓）**：
     - 认得的词在等待期（`ws.first.d + placeGap`）之前，其非 `covered` 题在 `buildPlan` 里被 `placeOpen` 挡住，但在专注里属于三档可提前练；首次答对时 `placeSkip` 仍给它 16–30 天间隔，且当天因 `placeOpen` 为假不会被第 523 行拉进今天课表。
     - 摸底题在专注里答错后（`probeWait: true`），若用户当天立刻再开第二组专注，该词已算「摸过底」（`pl.words.has(w)` 为真），第二组会放出该词的其余题；若答了其余题（普通记录），`waitNote` 会让摸底题在明天到期回来。逻辑自洽，但与课表「明天才开始学不认得的词」节奏略有不同。

3. **其他观察到的小漏洞（只说不改）**：
   - **结算页晋升数联动**：`showSummary`（今日课表结算）通过比较当天开始与现在的 `pointStats` 算「个知识点晋升」（只排除了 `isPlace` 记录）。如果用户当天在专注范围里用普通作答把某个知识点升了级，之后做完今天课表时，这个晋升也会被算进今日课表结算的「个知识点晋升」里。
   - **390px 窄屏底部渐变遮挡**：手机宽度下「挑范围」长列表滚到顶部时，`.foot.over::before` 透明渐变底会轻微盖住靠近确认键的那一行底部文字（这是全站 `.foot.over` 已有行为，向下滚动即可露出）。
   - **选长度时 5 分钟的 `short` 提示**：当范围里总题数按秒算刚好不到 300 秒（比如 22 道文法题 = 286 秒），「5 分钟」卡片显示「只有 22 题，约 5 分钟」，文案上「只有 22 题」和「约 5 分钟」略显得像题其实够 5 分钟（因为 `Math.round(286/60) === 5`）。

### B. 这份说明哪里不清楚、让我多花工夫或只能猜
1. **「不加新记录字段 + 新题记普通作答」与「做完专注今天课表题目集合和先后不变」的冲突**：说明里直接把两条都写死了，未提及 `buildPlan` 第 523 行的 `tried` 回填机制和 `tests/core.test.mjs:145` 的既有测试，导致必须逐行核查 `buildPlan` 并在自检里精心构造「课表内新题」的测试数据来同时满足两端，并把课表外新题的冲突单列进漏洞。
2. **「`probeWait` 开着时还在等的摸底题」**：`core.js` 里 `st.place.wait` 包含两类题——`due === null`（真在等）和「别的题学过、已定出 `due` 且今天已到期」的题（仍留在 `wait` 集合直到它自己有一次非 `place` 作答）。说明没明确已到期的那一半是否算「还在等」，我按业务语义定为：只有 `due === null || due > today` 才排除，今天已到期的照一档复习出。
3. **专注范围里摸底题答错是否重问、以及算不算结算的「做了几题 / 第一次就答对」**：说明写了「照现有摸底的规则算」又写了「结算页的数照现有的出」。若完全照课表内摸底（`sessionOf` 把摸底从 `distinct` 剔除），全选 N5/N4 单词时结算会显示「0 道题做完」，我因此定为「不重问，但计入本组结算数」。
4. **「2/3 挑范围」勾选 0 题项的回显与取消**：如果上次存进 `localStorage` 的某课今天刚好全答完（剩 0 题），而规则又说「0 道的灰着、点不了」，用户下次进来会无法取消勾选。我因此定为「未勾且 0 道禁止点；已勾但今天剩 0 道显示灰态并允许点一次取消」。

---

## 附：本轮运行过的「关进程」命令完整清单

- **收到主导新规（05:55）之前**：**没跑过**（一条 `taskkill` / `Stop-Process` / `kill` / `pkill` 都没跑过）。
- **收到主导新规之后（均严格按启动时记录的精确测试服务 PID 停止，无按名/按关键字批量关进程命令）**：
  1. `Stop-Process -Id 24652 -Force -ErrorAction SilentlyContinue`（端口 8921，`?selftest` 临时测试服务）
  2. `Stop-Process -Id 11740 -Force -ErrorAction SilentlyContinue`（端口 8922，`?selftest&placement` 临时测试服务）
  3. `Stop-Process -Id 8848 -Force -ErrorAction SilentlyContinue`（端口 8923，`?selftest&focus` 首次运行临时测试服务）
  4. `Stop-Process -Id 15192 -Force -ErrorAction SilentlyContinue`（端口 8923，`?selftest&focus` 第二次运行临时测试服务）
  5. `Stop-Process -Id 23892 -Force -ErrorAction SilentlyContinue`（端口 8923，`?selftest&focus` 第三次运行临时测试服务）
  6. `Stop-Process -Id 28144 -Force -ErrorAction SilentlyContinue`（端口 8924，`?fakevoice&focus` 截图临时测试服务）
- （注：无界面 Edge 的启动与退出由既有脚本 `C:\Users\qjuna\.claude\skills\dongxiao-fankui\scripts\cdp.mjs` 自行负责；全部跑完后只读查询命令行含 `.browser-profile-` 的 `msedge.exe` 进程，残留数量为 **0**。）
