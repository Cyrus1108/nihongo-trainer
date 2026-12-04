任务：修「专注范围」评审挑出来的毛病（主导：Fable，2026-12-05 派；你是写的人）

这是一件一口气能做完的活：八处修正，都在两个文件里。没有时间限制，可以做很多步；做完再交，不要因为条目多而停下。

一、在哪
- 工作树 `C:\Users\qjuna\orca\workspaces\日文学习\focus-1205`，分支 `Cyrus1108/focus-1205`，从 `af7d330` 接着做。先读这里的 `CLAUDE.md` 的「怎么跑」一节。
- 这段代码是另一个模型写的，你来修。它的汇报在 `C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\汇报.md`，评审全文在 `C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus-clean\评审.md`（先读评审，下面的编号和它的「建议修」对应）。
- 你的临时文件只许放 `C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus-fix\`（自己新建）。

二、用户的原话和主导定的口径
- 用户（经 Hermes 转达，逐字）：「做完要用 skill 做过 code review……确认代码干净、没有太多不必要的依赖、没有严重的模糊，才算完成。」
- 这个功能有开关 `engine.focusPick`（`config.json` 里没写就是关着）。**口径写死：开关关着时，页面和核心的行为必须和 `b8f4a3e`（main）一模一样。** 你觉得口径有漏洞就在汇报里说，不要自己改规则。

三、只许动的文件
`app/core.js`、`app/app.js`、`app/style.css`、`tests/focus.test.mjs`、`tests/core.test.mjs`（只在第 3 条需要时）。别的一律不动。不改 `config.json`（不打开开关）、不改 `server.py`、`android/`、题库。

四、要修的八处（每处：现在错在哪、应该怎样、哪些必须照旧）

1. 开关关着时共用函数变了（必须修）
   - 现在：`app/app.js` 的 `byTime` 新加了 `&& customTotal(s) > 0`，原有的「弱项、本周课堂、全部」也走它；`showGroupSummary` 里 `sess.distinct ? 百分比 : '–'` 也作用于原有的自选和加练结算。
   - 应该：这两处的新行为只在专注范围（`isFocusSel(s)`、`mode === 'focusPick'`）生效；原有的范围和结算走回 `b8f4a3e` 的写法。
   - 照旧：专注范围里这两处现在的行为不变。

2. `fixSel` 悄悄改掉上次选的范围（必须修）
   - 现在：`app/app.js` 的 `fixSel` 里，新的 `avail` 对原有范围在 `drillOpen()` 为假时一律给 0。开着专注范围、今天课表做到一半回主界面时，上次选的「全部 · 听力」这类会被改成专注范围，课表做完也不改回来。
   - 应该：原有范围的 `avail` 只看那个范围里有没有题；能不能进由 `customOpen`、`drillPartOpen` 管。上次选的范围不因为「现在暂时不能进」被换掉。
   - 照旧：开关关着时 `fixSel` 的结果和 `b8f4a3e` 一样；存着的范围在题库里真的没有了，照旧换成第一个有题的。

3. `focusState` 和 `sessionOf` 是同一件事写了两遍
   - 现在：`app/core.js` 的 `focusState` 把 `sessionOf` 的统计（fresh、retry、cleared、combo、distinct、firstOk、wrongItems、placeKnown、placeUnknown）又写了一遍，区别只有「专注里摸底题也计入 distinct、firstOk」。
   - 应该：给 `sessionOf` 加一个可选的选项（不给时和现在逐字一样的结果），`focusState` 只负责挑出这一组的记录再调它。
   - 照旧：`sessionOf` 不给新选项时结果一点不变（用 `tools/compare_core.mjs` 证明，见第五节）；`focusState` 对外交出的东西不变，`tests/focus.test.mjs` 13 条照旧过。**如果你发现不改变现有结果就合不起来，停下这一条，在汇报里写清楚差在哪，不要硬合。**

4. 字段名和用途对不上
   - 现在：`buildFocus` 返回的 `moreNew` 其实是「范围里还剩几道没放进这一组的题」，页面别处的 `plan.moreNew` 是「再来一组还能加几道新题」，同名不同义；页面没读它。`avail`、`availTiers`、`tiers` 页面不读，只有测试和自检的报错信息读。
   - 应该：`moreNew` 没人读就删掉，有人读就改成对得上意思的名字；`avail`、`availTiers`、`tiers` 上面加一行注释写明给测试和排错用。

5. 专注范围会提前放出摸底认得的词的其余题（**不改行为，只写明**）
   - 主导定了：故意放开。他明确勾了这个范围、说的是「这一次只做它」，所以摸底认得的词其余的题在专注里可以提前出。
   - 要做的：在 `focusBase` 上方「不出的」那段注释里写明这一条是故意的和原因；`tests/focus.test.mjs` 加一条测试把这个行为钉住（摸底认得的词、还没到 `placeOpen` 的日子，它其余的题在专注里会作为新题出）。

6. 勾选以后键盘焦点丢了
   - 现在：每次勾选、展开都整块重写 `fpicks.innerHTML`，焦点掉回页面；再按空格或回车会直接进下一步。
   - 应该：重绘以后把焦点放回刚才那个按钮（按 `data-ftype`、`data-fv`、`data-fexp` 找回来）。用键盘能连着勾好几项。
   - 照旧：鼠标点的行为不变；「鼠标点过的按钮不留焦点、接着按回车落到确认键」这条原有的规矩，你先看 `b8f4a3e` 里是怎么做的，别和它打架，拿不准就在汇报里说。

7. 重复的小处
   - 一次渲染里 `focusPlanFor` 被 `selText`、`lenText`、`byTime`、`short`、`customTotal`、`minText`、`optOff` 各调一次：改成算一次（记住这一次渲染的结果）再用。长度的解析（`'5m'`、`+len || 10`）在 `focusPlanFor` 和 `wantOf` 各写了一遍：并成一处。
   - 照旧：页面上显示的数一个不变。

8. 主导看截图看到的两处（只在专注范围里）
   - 390 宽「挑范围」那一步，底部那行总结折成几行，和上面的列表叠在一起。应该：不叠（列表给它让出位置，或者那一行在窄屏只留最要紧的一截）。截图在 `C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus\shots\04-pick-scope-390.png`。
   - 选了「5 分钟」而范围里题不够时，提示写「只有 22 题，约 5 分钟」，读着怪。应该：题不够时只说有几题、约几分钟（照实算出来的分钟数）。先看现在是怎么拼出来的，改成读得通的一句；新的文案原文列进汇报。

五、做完的样子，和怎么证明（每一项贴实际输出的最后几行）
1. `node --test tests/core.test.mjs`（约一分钟）、`node --test tests/focus.test.mjs`、`node tools/validate.mjs`。
2. `node tools/compare_core.mjs`（先看它开头的用法）：比 `b8f4a3e` 的 `app/core.js` 和你改完的；记录用 `C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus-review\reviews-copy.jsonl`（副本，只读，不许写），带 `--today 2026-12-05`。要「不一样的 0 项」。旧版的 core.js 用 `git show b8f4a3e:app/core.js` 存到你的临时文件夹。
3. 三种页面自检都过：`?selftest`、`?selftest&placement`、`?selftest&focus`。做法见 `CLAUDE.md`「怎么跑」：`node C:\Users\qjuna\.claude\skills\dongxiao-fankui\scripts\cdp.mjs tools/selftest_vt.mjs <输出文件夹> "http://127.0.0.1:<端口>/?selftest"`；**每跑一次换一份干净的 `--data`**。
4. 第 1、2 条要有证明「开关关着时和 `b8f4a3e` 一样」：读 diff 逐处说明就行（`git diff b8f4a3e -- app/app.js` 里，开关关着也会走到的改动还剩哪些，逐条列出来说明为什么不改变行为）。
5. 第 6 条：自检 `&focus` 里加一项，用键盘（发键盘事件）连着勾两项，核对第二下勾上了、没有跳到下一步。
6. 第 8 条：390×844 重截「挑范围」那一步，自己看过，量底部那一行和列表不相叠；1280 也截一张。地址带 `?fakevoice`，开关只在测试服务的 `--data` 那份配置上打开（看原来的汇报里是怎么在测试进度上打开的，照做），不改仓库的 `config.json`。
7. 提交：核心和测试一次、页面一次，中文提交说明。**不合并、不推送、不变基。**

六、安全的规矩
- 真的进度 `C:\Users\qjuna\projects\日文学习\progress\` 不许读写。
- 测试服务一律 `python server.py --data <你临时文件夹里的新文件夹> --no-open --port <8961 到 8969>`，不带 `--data` 不许起。8765、8791 不许用。
- 自动打开页面，地址一律带 `?selftest` 或 `?fakevoice`。
- 只许按你自己起的进程编号关进程，起的时候就记下编号（PowerShell 里别拿 `$PID` 当变量名）；不许按名字或关键字批量关。跑过的关进程命令原样列进汇报。
- 不联网、不装新工具、不加任何依赖。不加 `console.log`，不留注释掉的整块代码。

七、汇报
写到 `C:\Users\qjuna\.claude\jobs\8741b048\tmp\focus-fix\汇报.md`，七项：
1. 八处各改了什么、为什么这么改（没改的写原因）。
2. 量到的数和证据的完整路径；哪些截图是你亲眼看过的。
3. 每一项测试、对比、自检的实际数字。
4. 提交编号。
5. 你替他定了的事（包括新文案的原文）。
6. 没验证的。
7. 你看到的漏洞，和这份说明哪里不清楚、让你多花工夫或只能猜。
全部写完以后，在同一个文件夹建一个空文件 `完成.txt`。卡住时：先把不受影响的做完，把试过什么、卡在哪写进汇报，再建 `完成.txt`。没做完不要说成做完。没有人会在聊天里回你。
