# 日语训练台

Cyrus 每天用的日语学习工具，目标是 2027 年 12 月考过 N2（考试日期暂定 2027-12-05，官方未公布）并能流利口说。
他目前约 N5 到 N4，在上「中級日語」课。Claude Code 的角色是后台教练：把课堂笔记和他找来的资料做成题目，读作答记录看他哪里弱。

## 怎么跑

- 双击 `启动.bat`，或 `python server.py`。只用 Python 标准库，只监听 127.0.0.1，默认端口 8765。
- 测试：`node --test tests/core.test.mjs`、`python tests/server_test.py`、`node tools/validate.mjs`。
- 测试和试跑一律加 `--data <临时文件夹>`，不要往真正的进度里写。

## 文件

| 位置 | 内容 |
|---|---|
| `app/core.js` | 纯逻辑：复习排程、熟练度、每日课表、内容检查。浏览器和 Node 共用 |
| `app/app.js`、`style.css`、`index.html` | 页面。动效关键帧和时长是 Cyrus 确认过的，不要改 |
| `app/audio/` | 录好的配音 |
| `server.py` | 本地服务：给页面、读题库、追加作答记录 |
| `content/*.json` | 题库，一个文件一个来源 |
| `config.json` | 每天新题数、复习上限、考试日期 |
| `style-sample/index.html` | 已确认的动效样张，带效果回放，调动效时先在这里试 |

## 进度记录在哪

- 作答记录是追加式日志 `reviews.jsonl`，是唯一的事实来源，所有状态从它重算。
- 它**不在工作树里**。固定放在主文件夹的 `progress/`（`C:\Users\qjuna\Desktop\日文学习\progress\`），已被 git 忽略。
- 在工作树里开会话时，要读进度就去主文件夹读。不要删、不要改写这个文件。

## 加题目（最常做的事）

1. 读他给的来源（Obsidian 笔记在 `C:\Users\qjuna\Documents\课堂笔记\语言学习\`，语法知识点在 `语法/日语/`，素材在 `0 素材/日语/`）。
2. 在 `content/` 新建或追加一个 JSON。格式照 `content/class-grammar.json`：
   - `points`：知识点。`id` 永久不变；`group` 是地图上的分组；`level` 是大致的 JLPT 级别；`note` 是出处笔记。
   - `items`：题目。`id` 永久不变、不能重用（进度按 id 记）。`skill` 是 `vocab` 或 `grammar`；`mode` 是 `recog`（看得懂）或 `prod`（写得出）；
     `type` 是 `choice`（要 `options` 和 `answer`）或 `input`（要 `answer` 和 `accept`）。`why` 是解释，`src` 是出处。
     题干或选项是中文时加 `"qz": true`、`"oz": true`。
3. 只出来源里有依据的内容，每题标 `src`。不要凭记忆扩充。
4. **每题只能有一个正确答案**。で 和 を、は 和 が 这类两边都可能说得通的，要么给足上下文，要么换掉会有争议的干扰项。读音题的干扰项不能是这个词的另一个合法读音。
5. 跑 `node tools/validate.mjs`，再让一个新的子代理对照来源审一遍答案。
6. 笔记里的笔误不要照抄，改正后在回复里告诉他。

## 页面和文字的规矩

- 给他看的页面按 `paiban-wenan` skill：英文等宽字只当读数、字号三档、不解释页面怎么用、不用 AI 腔。
- 风格参考过《明日方舟》卫戍协议的一个主题，只学了动效手感和用色方式。不照搬它的界面、美术、事件名和语音。
- 配色是霓虹（粉、紫、青）。先不要看板角色，只有语音和字幕。

## 配音

- 已定：ElevenLabs 声音「amuro」（voice_id `9wuWjGIR6FYAWDzxx9um`），模型 `eleven_v4`，台词前加 `[calm] [softly]`。
- 现在只有 `app/audio/perfect.mp3` 一句，其余台词走浏览器日语语音。新音频放进 `app/audio/`，在 `app/app.js` 的 `CLIPS` 登记。
- 2026-11-12 他的 ElevenLabs 免费额度被停用，原因未确定。恢复之前不要调用；恢复之后一次只生成一句。

## 还没做

- 听力和口说（原计划第二版、第三版）。
- 题库目前只有六份笔记的内容，约 200 题，单词很少。他会边学边加。
