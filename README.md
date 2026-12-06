# Nihongo Trainer · 日语训练台

A personal Japanese-learning system I use every day, aiming at JLPT N2 by December 2027.
It turns my class notes, handouts and open word lists into drills, schedules reviews with spaced repetition,
and reads my answer history to find what I am weak at.

It is also an experiment in **building software with a team of AI models**: one model plans and decides,
other models write the code, and separate models that took no part in the work review it before anything is merged.
533 commits in the first three and a half weeks (2026-11-12 → 2026-12-06).

![Home screen](docs/screenshots/home-desktop.png)

## What it does

- **Daily schedule.** Every day the engine builds a plan: reviews that are due, a capped number of new items,
  warm-up for items about to be forgotten, and grammar. The home screen shows what is left and how many minutes it should take.
- **Spaced repetition with a placement test.** A placement round ("摸底") probes N5/N4 words I may already know,
  so known words skip the beginner queue and the daily plan focuses on what is actually new or weak.
- **Weak-point drills.** Items I missed recently, and items that keep failing, are pulled into short focused sets.
- **Grammar knowledge pages.** 60+ grammar points with explanations, colour-coded examples and furigana over every kanji.
- **Listening and dialogue listening** with natural voice recordings (ElevenLabs), 1,400+ audio clips.
- **Progress you can see.** Weekly gains, words that flipped from wrong to right, and a plan line that says how far ahead or behind the N2 target I am.
- **Phone app.** A thin Android shell around the same web app, with two-way sync to the desktop through Supabase.

| Quiz | Grammar page | Progress |
|---|---|---|
| ![Quiz](docs/screenshots/quiz.png) | ![Grammar](docs/screenshots/grammar.png) | ![Progress](docs/screenshots/progress.png) |

## How it is built: a team of models

| Role | Who | What they do |
|---|---|---|
| Lead / product manager | Claude in Claude Code: mostly Fable 5.2; on 2026-12-05 an Opus 5.5 session took over as coordinator, and commits on 12-06 carry both signatures (the repo has no record of why) | Decides what to build next, writes task specs, checks results, merges |
| Coders | Claude Opus 5.5 (high or medium); Gemini Neon (high) for suitable code (not in `app/app.js`, checkable by a script, not touching the answer log or the next day's schedule); Codex as a fallback | Write the code from a written spec, in their own worktree |
| Visual work | Gemini Neon (high) | Design mockups and screenshots, reading images and video |
| Reviewers | A fresh model that did not take part (often Gemini Neon); Devin as a second code reader, never the only gate | Reads the change cold, runs the tests, tries to break it, screenshots the result |
| Light work | Sonnet, Haiku, Gemini Hydrogen | Research, scraping open word lists, checking translations |
| Tracking | Linear + a Hermes agent | My comments on Linear issues wake an agent that replies and forwards the request to the lead |

Workers are launched through Orca orchestration; each gets a spec file, works in an isolated
git worktree, and reports back. The lead does not write production code itself.

Ground rules that keep this safe on a codebase I use daily:

- **Feature flags, default off.** Anything that changes which questions I get tomorrow ships behind a switch in `config.json`
  and is turned on only after it has been checked; I am told in plain words when it is.
- **Tests before merge.** Unit tests for the scheduling core, a fake Supabase backend for sync tests, a content validator,
  and an in-browser self-test (`?selftest`) that plays through a whole day's schedule in a headless browser.
- **Independent review.** A change is treated as an unreviewed draft until a model that did not write it has read it.
- **Never touch real progress in tests.** Every test run uses a throw-away `--data` folder.

`CLAUDE.md` is the lead's working manual: the rules, decisions, lessons learned and the reasons behind them. It is in Chinese.
`docs/` holds the goals and acceptance criteria for each round of work (`*-目标与验收.md`) and the research behind them.

## Documentation

[`docs/README.md`](docs/README.md) is the entry point to the full documentation, written in Chinese:
the big picture ([全局观](docs/README.md)), how the code works ([架构](docs/架构.md)),
how the look, motion and sound were decided ([设计](docs/设计.md)),
where the project started and why each major decision was made ([历程与决策](docs/历程与决策.md)),
and how the lead and the other models split and check the work ([协作方式](docs/协作方式.md)).

## Architecture

| Part | Tech |
|---|---|
| Local server | `server.py`, Python standard library only, listens on 127.0.0.1:8765; serves the app, stores answers as append-only JSONL, makes daily backups |
| Scheduling engine | `app/core.js`, plain JavaScript, shared by the desktop page, the phone build and the Node tests |
| UI | `app/app.js`, `app/index.html`, `app/style.css`; no framework, no build step |
| Content | `content/*.json`, one file per source (class grammar, class listening, handouts, open N5/N4 word lists, …) |
| Sync | Supabase (Postgres + row-level security); append-only review log with cursors, so the phone and desktop never overwrite each other |
| Android | `android/`, a small Java WebView shell that loads the same web app and pulls new content |
| Tools | `tools/`, Node scripts for validation, audio registration, phone build, progress stats and load simulation |

## Run it

```bash
python server.py            # then open http://127.0.0.1:8765
python server.py --data /tmp/try --port 8799   # try it without touching real progress
```

Tests:

```bash
node --test tests/core.test.mjs
python tests/server_test.py
node tools/validate.mjs
```

## Content sources

- Open word lists and grammar: [OpenJLPT](https://github.com/evanclan/OpenJLPT) (CC BY-SA 4.0, building on the
  [tanos.co.uk](https://www.tanos.co.uk/jlpt/) lists) and JMdict ([EDRDG licence](https://www.edrdg.org/edrdg/licence.html));
  Chinese translations were added and cross-checked by separate models.
- Class notes, class handouts and textbook-based exercises (日本語 GOGOGO, いろどり, TRY! N3) are used for my own study only;
  all rights to that material belong to its authors and publishers.
- Font subset: Shippori Mincho (SIL OFL).

Built and used by [@Cyrus1108](https://github.com/Cyrus1108).
