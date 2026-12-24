// 页面：读题库和作答记录，出今天的课表，答题，存记录，画知识点地图。
// 排程和统计全在 core.js；这里的动效时长和关键帧照搬已确认的样张，不要改。
(() => {
'use strict';
window.addEventListener('error', e => { document.body.dataset.err = (document.body.dataset.err || '') + e.message + ';'; });
window.addEventListener('unhandledrejection', e => { const x = e.reason; document.body.dataset.err = (document.body.dataset.err || '') + (x && x.message ? x.message : String(x)) + ';'; });

const $ = id => document.getElementById(id), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
// 有实体键盘的设备：和键帽 .kbd 同一个条件（style.css 的 (hover:hover) and (pointer:fine)）。每次现问，不存（外接键盘、换屏时会变）。
// 这类设备上输入题露出来时光标不进输入框，按 Enter 才进（2026-12-07 CYR-58）；触摸设备照旧自动对焦
const KBD_MQ = matchMedia('(hover:hover) and (pointer:fine)');
const hasKbd = () => KBD_MQ.matches;
const IN_HOLD = '按 Enter 开始输入';   // 输入框空着、光标不在里面时占位的字（只在有实体键盘的设备上）
const EASE = 'cubic-bezier(.2,.8,.2,1)', SPRING = 'cubic-bezier(.3,1.6,.5,1)', OUT = 'cubic-bezier(.6,0,.9,.3)';
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

const vDone = $('vDone'), barDone = $('barDone'), vCombo = $('vCombo'), vStreak = $('vStreak'), vDays = $('vDays'), kDays = $('kDays'),
      tSfx = $('tSfx'), tVoice = $('tVoice'), alertEl = $('alert'), alertText = $('alertText'), alertBtn = $('alertBtn'),
      phasesEl = $('phases'), qBox = $('q'), qTag = $('qTag'), qNo = $('qNo'), qText = $('qText'), qHint = $('qHint'),
      opts = $('opts'), inForm = $('inForm'), inBox = $('inBox'), dkRow = $('dkRow'), dkHint = $('dkHint'), dkBtn = $('dkBtn'), sumEl = $('sum'), weakEl = $('weak'), qWhy = $('qWhy'),
      moreBtn = $('more'), toHomeBtn = $('toHome'), nextBtn = $('next'), voice = $('voice'), vJa = $('vJa'), vZh = $('vZh'),
      cardsEl = $('cards'), endSide = $('endSide'), wList = $('wList'), vLines = $('vLines'), vPrev = $('vPrev'), learnEl = $('learn'), lHdr = $('lHdr'), lName = $('lName'), goWhy = $('goWhy'), mapSum = $('mapSum'), mapGroups = $('mapGroups'), fx = $('fx'), banner = $('banner'), flash = $('flash'),
      plate = $('plate'), edge = $('edge'), bTitle = $('bTitle'), bJa = $('bJa'), bTag = $('bTag'), seal = $('seal'),
      stage = document.querySelector('#viewTrain .stage'),
      voiceName = $('voiceName'), noteEl = $('note'), listenEl = $('listen'), playBtn = $('play'), slowBtn = $('slow'), qScript = $('qScript'),
      planBox = $('planBox'), planSum = $('planSum'), planNote = $('planNote'),
      nDone = $('nDone'), nTotal = $('nTotal'), nCombo = $('nCombo'), dDone = $('dDone'), dCombo = $('dCombo'),
      flagBox = $('flagBox'), flagBtn = $('flag'), flagDone = $('flagDone'),
      // 主界面、自选练习、启动画面（照主界面样张 style-sample/home.html）
      back = $('back'), backTxt = $('backTxt'), go = $('go'), goTxt = $('goTxt'), goFill = $('goFill'), foot = $('foot'), screenEl = $('screen'),
      sum3 = $('sum3'), sumMin = $('sumMin'), tCard = $('tCard'), entriesEl = $('entries'), eCustom = $('eCustom'), eMap = $('eMap'), mTables = $('mTables'),
      ePlace = $('ePlace'), eDrill = $('eDrill'), hStreak = $('hStreak'), dStreak = $('dStreak'), vPlan = $('vPlan'),
      syncBox = $('syncBox'), syncLine = $('syncLine'), syncForm = $('syncForm'), syncEmail = $('syncEmail'), syncPass = $('syncPass'),
      syncGo = $('syncGo'), syncNow = $('syncNow'), syncLogout = $('syncLogout'), syncMsg = $('syncMsg'),
      syncChoice = $('syncChoice'), syncChoiceTitle = $('syncChoiceTitle'), syncChoiceNew = $('syncChoiceNew'), syncChoiceAdopt = $('syncChoiceAdopt'),
      syncNewRow = $('syncNewRow'), syncNewName = $('syncNewName'), syncKeepGuest = $('syncKeepGuest'), syncAlt = $('syncAlt'), syncNote = $('syncNote'),
      profBtn = $('profBtn'), profNow = $('profNow'), profTag = $('profTag'), profHdrNote = $('profHdrNote'),
      profTitle = $('profTitle'), profDesc = $('profDesc'), profNotice = $('profNotice'), profList = $('profList'),
      profNewForm = $('profNewForm'), profNewName = $('profNewName'), profNewGo = $('profNewGo'), profNewMsg = $('profNewMsg'),
      profActions = $('profActions'), profRetryStash = $('profRetryStash'), profReload = $('profReload'), profFoot = $('profFoot'),
      profDialog = $('profDialog'), profDlgClose = $('profDlgClose'), profDlgNotice = $('profDlgNotice'),
      profDlgList = $('profDlgList'), profDlgNewForm = $('profDlgNewForm'), profDlgNewName = $('profDlgNewName'),
      profDlgNewGo = $('profDlgNewGo'), profDlgMsg = $('profDlgMsg'), profDlgCloseProfile = $('profDlgCloseProfile'),
      hWeak = $('hWeak'), hWeakList = $('hWeakList'), hTime = $('hTime'), hTimeList = $('hTimeList'),
      pStrip = $('pStrip'), wkChart = $('wkChart'), wordTotal = $('wordTotal'), wordFunnel = $('wordFunnel'), wordPlaced = $('wordPlaced'),
      gramTotal = $('gramTotal'), gramStack = $('gramStack'), gramCards = $('gramCards'),
      endProg = $('endProg'), cbList = $('cbList'), longRow = $('longRow'),
      sNo = $('sNo'), sName = $('sName'), picks = $('picks'), fpicks = $('fpicks'), lockin = $('lockin'), lkKind = $('lkKind'), lkBg = $('lkBg'), lkTitle = $('lkTitle'), lkMin = $('lkMin'),
      launchEl = $('launch'), lVeil = $('lVeil'), lPlate = $('lPlate'), lFlash = $('lFlash'), lStripe = $('lStripe'), lTitle = $('lTitle'), lNums = $('lNums'), lChips = $('lChips');
// 错题诊所的两个入口（2026-12-05）：主界面一个（和摸底、加练同一种按钮，排在它们后面），结算一个（和「再来一组」同一种按钮，排在它前面）。
// index.html 不动，照现成的样子在这里造出来；平时都藏着，开了才露出来
eDrill.insertAdjacentHTML('afterend', '<button class="entry in x" id="eClinic" type="button" hidden><span class="e-name" id="eClinicName"><span class="nw">错题</span><span class="nw">诊所</span></span><span class="e-meta"><span class="read" id="eClinicA"></span></span></button>');
moreBtn.insertAdjacentHTML('beforebegin', '<button class="btn" id="toClinic" type="button" hidden></button>');
const eClinic = $('eClinic'), toClinicBtn = $('toClinic');

/* ---------- 台词 ----------
   同一个场合有几种说法（v），轮着来：每天从不同的一句开始，同一句不连着出现（pickLine）。2026-11-13 他要的：换阶段、通关、结束多一些变化。
   台词是自己写的，句子尽量短、用他现在看得懂的说法。改了哪一句的日语，那一句的配音就要重录（配音按日语原文登记）。 */
const LINES = {
  start:   {t: '开局', acc: 'hot', v: [
    {ja: '今日も始めましょう。', zh: '今天也开始吧。'},
    {ja: 'おかえりなさい。今日も一緒に頑張りましょう。', zh: '欢迎回来。今天也一起加油。'},
    {ja: '準備はいいですか。では、始めます。', zh: '准备好了吗？那么，开始。'},
    {ja: '今日も少しずつ進みましょう。', zh: '今天也一点一点往前走。'}]},
  phase:   {
    review:    {v: [{ja: 'まずは復習です。', zh: '先复习。'}, {ja: '前に習ったことを思い出しましょう。', zh: '想一想之前学过的。'}, {ja: '復習から始めます。', zh: '从复习开始。'}]},
    vocab:     {v: [{ja: '次は単語です。', zh: '接下来是单词。'}, {ja: '新しい単語を覚えましょう。', zh: '来记新单词。'}, {ja: '単語の時間です。', zh: '单词时间。'}]},
    grammar:   {v: [{ja: '次は文法です。', zh: '接下来是文法。'}, {ja: '文法を練習しましょう。', zh: '来练文法。'}, {ja: 'ここからは文法です。', zh: '从这里开始是文法。'}]},
    listening: {v: [{ja: '次は聴解です。', zh: '接下来是听力。'}, {ja: 'よく聞いてください。', zh: '请仔细听。'}, {ja: '聴解の時間です。', zh: '听力时间。'}]}},
  // 摸底和加练：开头一句、做完一句。摸底一个词只问一次，答错直接下一题
  group:   {place: {t: '摸底', v: [{ja: '知っている単語を確かめましょう。', zh: '看看哪些词已经认得。'}, {ja: 'どのくらい知っているか、見てみましょう。', zh: '看看认得多少。'}]},
            drill: {t: '加练', v: [{ja: '苦手なところを練習しましょう。', zh: '练一练弱的地方。'}, {ja: 'もう一度、弱いところを練習します。', zh: '再练一次弱的地方。'}]}},
  groupDone: {t: '这一组做完了', acc: 'ok', v: [{ja: 'お疲れさまでした。', zh: '辛苦了。'}, {ja: 'このセットは終わりです。よくできました。', zh: '这一组结束了。做得好。'}]},
  streak:  {5:  {t: '连对五题', v: [{ja: '五問連続で正解。その調子です。', zh: '连续答对五题，保持这个状态。'}, {ja: '五問連続です。いいですね。', zh: '连续五题。不错。'}]},
            10: {t: '连对十题', v: [{ja: '十問連続で正解。すばらしいです。', zh: '连续答对十题，太棒了。'}, {ja: '十問連続です。とても調子がいいですね。', zh: '连续十题。状态很好。'}]},
            20: {t: '连对二十题', v: [{ja: '二十問連続で正解。見事です。', zh: '连续答对二十题，漂亮。'}, {ja: '二十問連続。本当にすごいです。', zh: '连续二十题。真厉害。'}]},
            // 2026-11-14 他说连对到后面就没有反馈了。100 以后每满 50 再用 100 这一句（streakSlot）
            40: {t: '连对四十题', v: [{ja: '四十問連続です。集中が続いていますね。', zh: '连对 40 题。专注一直没断。'}]},
            50: {t: '连对五十题', v: [{ja: '五十問連続です。本物の力がついています。', zh: '连对 50 题。到这一步是真本事了。'}]},
            75: {t: '连对七十五题', v: [{ja: '七十五問連続です。もう止まりませんね。', zh: '连对 75 题。停不下来了。'}]},
            100: {t: '连对一百题', v: [{ja: '百問連続です。見事としか言えません。', zh: '连对 100 题。只能说漂亮。'}]}},
  // 连对断掉时（断掉的那一串在 10 以上）换掉平常的答错台词。键是那一档的下限；摸底一组里不用
  broke:   {10: {v: [{ja: '惜しいです。でも、ここまでよく続きました。', zh: '可惜。不过能连到这里已经很好。'}, {ja: '途切れましたね。気にしないで、次に行きましょう。', zh: '断了。别在意，看下一题。'}]},
            30: {v: [{ja: '長い連続でしたね。見事です。また一から積み上げましょう。', zh: '连了很久，很漂亮。再从一开始累起来。'}, {ja: 'ここまで続くとは思いませんでした。少し休んで、もう一度やりましょう。', zh: '没想到能连这么久。歇一下，再来一次。'}]}},
  levelup: {v: [{ja: 'レベルアップしました。', zh: '升级了。'}, {ja: '一つ上のレベルになりました。', zh: '升了一级。'}, {ja: '力がついてきましたね。', zh: '越来越有实力了。'}]},
  perfect: {t: '全对', acc: 'ok', seal: '全問正解', v: [
    {ja: '全問正解です。お見事！その調子で、次も頑張りましょう。', zh: '全部答对，漂亮！保持这个状态，下一组也加油。', clip: 'perfect'},
    {ja: '全部正解でした。すばらしいです。', zh: '全部答对了。太棒了。'},
    {ja: '一つも間違えませんでした。完璧です。', zh: '一道都没错。完美。'}]},
  done:    {t: '今日完成', acc: 'ok', seal: '本日完了', v: [
    {ja: '今日の分は終わりです。お疲れさまでした。', zh: '今天的份做完了，辛苦了。'},
    {ja: '今日もよく頑張りました。また明日。', zh: '今天也很努力。明天见。'},
    {ja: 'これで今日は終わりです。ゆっくり休んでください。', zh: '今天到这里。好好休息。'}]},
  wrong:   {v: [{ja: '惜しい。もう一度見てみましょう。', zh: '可惜，再看一遍。'},
            {ja: '大丈夫です。次はできますよ。', zh: '没关系，下次就会了。'},
            {ja: 'ここは、もう一度覚えましょう。', zh: '这里再记一遍。'},
            {ja: '間違えても大丈夫です。覚えていきましょう。', zh: '错了也没关系。慢慢记。'},
            {ja: 'もう少しです。答えを確認しましょう。', zh: '差一点。确认一下答案。'}]},
};
// 这个场合这次说哪一句。name 用来各记各的先后；返回的对象带着这个场合的 t、acc、seal 和这一句的 ja、zh、clip
const lineN = {};
function pickLine(name, slot) {
  const v = slot && slot.v; if (!v || !v.length) return slot;
  if (!(name in lineN)) { let h = 0; for (const c of `${Core.localDay(new Date())}|${name}`) h = (h * 31 + c.charCodeAt(0)) >>> 0; lineN[name] = h % v.length; }
  return {...slot, ...v[lineN[name]++ % v.length]};
}
// 连对到 n 题时出哪一档：有这个数就用它；100 以后每满 50（150、200……）用 100 那一句，标题写实际的数
const zhNum = n => {   // 一万以内的数写成中文：150 是一百五十，1050 是一千零五十
  if (n >= 10000) return String(n);
  const d = '零一二三四五六七八九', u = ['千', '百', '十', ''], s = String(n).padStart(4, '0');
  let o = '', z = false;
  for (let i = 0; i < 4; i++) { const c = +s[i]; if (!c) { if (o) z = true; continue; } if (z) { o += '零'; z = false; } o += d[c] + u[i]; }
  return o.replace(/^一十/, '十') || '零';
};
const streakSlot = n => (LINES.streak[n] ? {key: n, slot: LINES.streak[n]} : n > 100 && n % 50 === 0 ? {key: 100, slot: {...LINES.streak[100], t: `连对${zhNum(n)}题`}} : null);
// 答错时的台词：连对断掉的那一串在 10 以上换成「断掉了」那几句，不然平常那几句
const wrongLine = (broke, place) => (!place && broke >= 30 ? pickLine('broke.30', LINES.broke[30]) : !place && broke >= 10 ? pickLine('broke.10', LINES.broke[10]) : pickLine('wrong', LINES.wrong));
const allLines = () => { const out = []; (function walk(o) { if (!o || typeof o !== 'object') return; if (typeof o.ja === 'string') out.push(o.ja); for (const k of Object.keys(o)) walk(o[k]); })(LINES); return out; };

/* ---------- 音效 ---------- */
let gesture = false, ac = null;
const on = b => b.getAttribute('aria-pressed') === 'true';
function ctx() {
  if (!gesture || !on(tSfx)) return null;
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { return null; }
  return ac;
}
function tone(f, t0, d, type = 'triangle', g = .06, f2) {
  const a = ctx(); if (!a) return;
  const o = a.createOscillator(), v = a.createGain(), t = a.currentTime + t0;
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + .008); v.gain.exponentialRampToValueAtTime(.0001, t + d);
  o.connect(v).connect(a.destination); o.start(t); o.stop(t + d + .02);
}
function noise(d, g, f1, f2) {
  const a = ctx(); if (!a) return;
  const n = Math.max(1, a.sampleRate * d | 0), buf = a.createBuffer(1, n, a.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) ch[i] = Math.random() * 2 - 1;
  const s = a.createBufferSource(), flt = a.createBiquadFilter(), v = a.createGain(), t = a.currentTime;
  s.buffer = buf; flt.type = 'bandpass'; flt.frequency.setValueAtTime(f1, t); flt.frequency.exponentialRampToValueAtTime(f2, t + d);
  v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(.0001, t + d);
  s.connect(flt).connect(v).connect(a.destination); s.start(t);
}
const synth = {   // 旧的一套合成音。只在下面的录好的音效没读齐时整套顶上，两套不混着用
  tick()  { tone(1400, 0, .04, 'square', .02); },
  ok()    { tone(660, 0, .12); tone(990, .08, .2); },
  no()    { tone(180, 0, .2, 'sawtooth', .05, 90); },
  whoosh(){ noise(.28, .05, 300, 5000); },
  stamp() { tone(120, 0, .18, 'sine', .14, 50); noise(.06, .08, 1500, 700); },
  up()    { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .07, .22)); },
  go()    { [523, 784, 1047].forEach((f, i) => tone(f, i * .06, .2 + i * .04)); },   // 启动画面（照主界面样张）
};

/* ---------- 音效（录好的，2026-11-13 他在音效样张里听过以后定的） ----------
   按下、数字变化、答对、答错、横幅退场、连对、升级、全对和今天完成：ElevenLabs 第二版（SFX v3），他从每个音效的四个版本里选的那个。
   换阶段和启动画面：ElevenLabs 第一版，三个层（往上扫、低频的一下、余音）按时间叠起来。
   每一处的响度、快慢、时间都照 style-sample/sound.html 里对应的那一行，他听到的就是这个；要改先在样张里改给他听。
   文件在 audio/sfx/。换版本就是把样张文件夹里的那个文件复制过来盖掉同名的。 */
const SFX_VOL = 3;   // 整体音量。和台词、读法叠在一起太响或太轻，改这一个数。2026-11-13 他说照样张的响度（1）在正式页面里很小声，先调到 3（响约 9.5 分贝），各个音效之间的比例不变
const SFX_FILES = {tap: 1, ding: 1, combo: 1, levelup: 1, fanfare: 1, close: 1, bonk: 1, riser: 0, impact: 0, tail: 0};   // 1：生成出来原样的文件，读进来时去掉开头的空白、把音量拉齐；0：已经裁好拉齐的层
const LADDER = [0, 2, 4, 7, 9];   // 答对越连越高：连对第几次，音高几个半音，到最后一格封顶
const rung = n => Math.pow(2, LADDER[Math.min(Math.max(n, 1), LADDER.length) - 1] / 12);
const VOICE_VOL = .7;   // 人声（台词、读法、听力题的录音和浏览器语音）的音量。2026-11-13 他说音效调响以后人声盖住了音效，从 1 降到 .7（约轻 3 分贝）
let sfxBuf = null;   // 十个文件都读到了才有。少一个就整套不用，退回合成音
let sfxFailed = false;   // loadSfx 确定读不齐了才是 true。还在读的时候两套都不出声（不先放合成音、读齐了再换录音，两套混着出）
const sy = name => { if (sfxFailed) synth[name](); };
(function loadSfx() {   // 页面一打开就读，不等它：解码不用等他点一下，出声才要
  try {
    const dec = new OfflineAudioContext(1, 1, 44100);
    Promise.all(Object.keys(SFX_FILES).map(async n => {
      const r = await fetch(`audio/sfx/${n}.mp3`); if (!r.ok) throw new Error(n);
      const buf = await dec.decodeAudioData(await r.arrayBuffer());
      if (!SFX_FILES[n]) return [n, {buf, from: 0, norm: 1}];
      const ch = buf.getChannelData(0); let peak = 0;
      for (let i = 0; i < ch.length; i++) { const v = Math.abs(ch[i]); if (v > peak) peak = v; }
      if (peak < .001) throw new Error(n);
      let i0 = 0; while (i0 < ch.length && Math.abs(ch[i0]) < peak * .03) i0++;
      return [n, {buf, from: Math.max(0, i0 / buf.sampleRate - .004), norm: .9 / peak}];
    })).then(list => { sfxBuf = Object.fromEntries(list); document.body.dataset.sfx = 'el'; }, () => { sfxFailed = true; document.body.dataset.sfx = 'synth'; });
  } catch (e) { sfxFailed = true; document.body.dataset.sfx = 'synth'; }
})();
// 放一个文件：t0 多久以后，g 多响，rate 放快放慢（音高跟着变），skip 再往后跳过多少秒，dur 只放这么长，bus 接到哪（长的音效接到一条能整条淡掉的线上）
function hit(name, t0, g, rate = 1, skip = 0, dur = 0, bus) {
  const a = ctx(), L = sfxBuf && sfxBuf[name]; if (!a || !L) return;
  const src = a.createBufferSource(), v = a.createGain(), t = a.currentTime + t0, lv = g * L.norm * SFX_VOL;
  src.buffer = L.buf; src.playbackRate.value = rate; v.gain.setValueAtTime(lv, t);
  if (dur) { v.gain.setValueAtTime(lv, t + dur * .7); v.gain.linearRampToValueAtTime(0, t + dur); }
  src.connect(v).connect(bus || a.destination);
  if (dur) src.start(t, L.from + skip, dur * rate + .02); else src.start(t, L.from + skip);
  if (stubVoice) document.body.dataset.sfxLog = (document.body.dataset.sfxLog || '') + `${name}@${t0} g${g} x${rate}${skip ? ' s' + skip : ''}${dur ? ' d' + dur : ''}${bus ? ' L' : ''};`;   // 测试时记下放了什么，供测试脚本读取
}
// 长的音效（横幅和启动画面的那一段）同一时间只留一段：新的一段开始，或者他跳过了横幅、启动画面，上一段在 80 毫秒里淡掉
let longBus = null;
function cutLong() {
  const b = longBus; longBus = null; if (!b || !ac) return;
  const t = ac.currentTime;
  try { b.gain.setValueAtTime(b.gain.value, t); b.gain.linearRampToValueAtTime(0, t + .08); } catch (e) {}
  if (stubVoice) document.body.dataset.sfxLog = (document.body.dataset.sfxLog || '') + 'cut;';
}
function longSfx(play) {
  const a = ctx(); if (!a) return;
  cutLong();
  const b = a.createGain(); b.connect(a.destination); longBus = b; play(b);
}
const panelIn = b => { hit('riser', 0, .04, 1, .15, 0, b); hit('impact', .28, .14, 1, 0, 0, b); hit('impact', .28, .06, 3, 0, 0, b); hit('tail', .3, .03, 1, 0, 0, b); };   // 换阶段（面板打开）
const sfx = {
  tick()        { if (!sfxBuf) return sy('tick'); hit('tap', 0, .045, 1, 0, .15); hit('tap', .09, .016, 1.4, 0, .1); },   // 按下按钮、选项：按下一声，松开时再轻轻一下
  num()         { if (!sfxBuf) return sy('tick'); hit('tap', 0, .02, 1.8, 0, .08); hit('tap', .08, .02, 2.2, 0, .08); },   // 数字变化
  // 答对：n 是连对第几次。这一下已经有连对或升级的横幅在响（jingle）就不再叠一声
  ok(n, jingle) { if (!sfxBuf) return sy('ok'); if (!jingle) hit('ding', 0, .075, rung(n)); },
  no()          { if (!sfxBuf) return sy('no'); hit('bonk', 0, .08); },
  // 横幅进场：全对和今天完成、升级、连对各有一段；别的横幅是面板打开
  banner(e)     {
    if (!sfxBuf) { sy('whoosh'); if (e.chime) sy('up'); return; }
    longSfx(b => e.seal ? hit('fanfare', 0, .24, 1, 0, 0, b) : e.chime === 'levelup' ? hit('levelup', 0, .17, 1, 0, 0, b) : e.chime ? hit('combo', 0, .15, 1, 0, 0, b) : panelIn(b));
  },
  stamp()       { if (!sfxBuf) sy('stamp'); },             // 盖章那一下：全对的那一段从横幅一开始就在响，这里不另外出声
  bannerOut()   { if (sfxBuf) hit('close', 0, .025); },      // 横幅退场（旧的一套没有这一声）
  launch()      {                                            // 启动画面
    if (!sfxBuf) return sy('whoosh');
    longSfx(b => { hit('riser', 0, .05, .85, 0, 0, b); hit('impact', .55, .16, 1, 0, 0, b); hit('impact', .55, .07, 3, 0, 0, b); hit('tail', .57, .03, 1, 0, 0, b); });
  },
  launchHit()   { if (!sfxBuf) sy('go'); },                // 旧的一套在启动画面两成处的那一下
  cut: cutLong,
};

/* ---------- 语音与字幕：先放录好的配音，没有就用浏览器日语语音，再没有就只出字幕 ----------
   已定配音：ElevenLabs 声音「amuro」(voice_id 9wuWjGIR6FYAWDzxx9um)，模型 eleven_v4，台词前加 [calm] [softly]。
   新录的音频放进 app/audio/，在 CLIPS 里登记对应的台词。 */
const CLIPS = {perfect: 'audio/perfect.mp3'};
const clips = {};
const clipsReady = Promise.all(Object.entries(CLIPS).map(([k, src]) => new Promise(res => {
  const a = new Audio(); a.preload = 'auto'; a.volume = VOICE_VOL;
  a.addEventListener('loadeddata', () => { clips[k] = a; res(true); }, {once: true});
  a.addEventListener('error', () => res(false), {once: true});
  a.src = src;
})));
const hasClips = Object.keys(CLIPS).length > 0;
// 台词的配音（ElevenLabs 录的）：audio/lines/index.json 是 {台词的日语原文: 文件名}，开机时读进来。没有录的那几句照旧用浏览器语音
let lineClips = {};
const lineCache = new Map();
function lineAudio(ja) {
  const f = lineClips[ja]; if (typeof f !== 'string' || !/^[0-9a-f]{12}\.mp3$/.test(f)) return null;
  let a = lineCache.get(f);
  if (!a) { a = new Audio(); a.preload = 'auto'; a.volume = VOICE_VOL; a.src = `audio/lines/${f}`; lineCache.set(f, a); }
  return a.error ? null : a;   // 文件坏了就当没有
}
let jaVoice = null, voiceT = 0, playing = null;
// 音效、语音两个开关是图标按钮：开没开看 aria-pressed，字写在 aria-label 和 title 里（读屏和鼠标悬停读得到），不往按钮里写字
const setLabel = (b, t) => { b.setAttribute('aria-label', t); b.title = t; };
function setToggle(b, name, v) { b.setAttribute('aria-pressed', v); setLabel(b, `${name} ${v ? '开' : '关'}`); }
function pickVoice() {
  try {
    const js = speechSynthesis.getVoices().filter(v => /^ja/i.test(v.lang));
    // 先挑听起来自然的：Edge 的 Natural，其次带 Online 的，再其次 Chrome 的 Google 语音，最后才是系统自带的旧语音
    jaVoice = js.find(v => /natural/i.test(v.name)) || js.find(v => /online/i.test(v.name)) || js.find(v => /google/i.test(v.name)) || js[0] || null;
  } catch (e) { jaVoice = null; }
  if (jaVoice || hasClips) { tVoice.disabled = false; setToggle(tVoice, '语音', on(tVoice)); }
  else { tVoice.disabled = true; setLabel(tVoice, '没有日语语音'); }
  voiceName.textContent = voiceName.title = jaVoice ? jaVoice.name.replace(/^Microsoft\s+/, '').replace(/\s*-\s*Japanese.*$/i, '').slice(0, 32) : '';   // 显示在用哪个语音，方便你告诉我听到的是什么
}
if ('speechSynthesis' in window) {
  pickVoice();
  if (speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', pickVoice);
} else if (!hasClips) { tVoice.disabled = true; setLabel(tVoice, '没有日语语音'); }
// 语音列表是晚到的。等它到了（最多等一会儿）再排今天的课表，不然听力题会一会儿有一会儿没有。
const voicesReady = new Promise(res => {
  if (!('speechSynthesis' in window)) return res();
  let done = false;
  const fin = () => { if (!done) { done = true; pickVoice(); res(); } };
  try { if (speechSynthesis.getVoices().length) return fin(); } catch (e) { return fin(); }
  if (speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', fin, {once: true});
  setTimeout(fin, 1500);
});
let voiceSeq = 0;   // 每停一次声音加一，排在后面的声音靠它知道自己是不是已经被打断
let leadUntil = 0;  // 答完先念的那一段大概念到什么时候（估的上限）；念完的通知一到、或者被打断，就清零。自动下一题靠它等
let leadU = null;   // 留住正在念的那一句，免得没念完就被浏览器回收、收不到念完的通知
function hush() {
  voiceSeq++; leadUntil = 0;
  replayStop();   // 学习页「重听这一句」的喇叭跟着停下、恢复原样
  if (playing) { playing.pause(); playing = null; }
  if ('speechSynthesis' in window) { try { speechSynthesis.cancel(); } catch (e) {} }
}
function speakJa(text, rate) {
  // 自检和走查用的是假语音：浏览器自带的语音一句都不念。无界面的 Edge 里有联网的语音（七海 Online），念了就是把题目的字交给微软（2026-11-13 发现）
  if (stubVoice) { document.body.dataset.spoke = (+document.body.dataset.spoke || 0) + 1; return null; }
  try { const u = new SpeechSynthesisUtterance(text); u.voice = jaVoice; u.lang = jaVoice.lang; u.rate = rate || 1; u.volume = VOICE_VOL; speechSynthesis.speak(u); return u; } catch (e) { return null; }
}
/* 答完题，念一遍正确的说法（2026-11-13 他要的：先是单词题，当天又要求文法题和听力题也加上）。跟「语音」开关走。
   单词题念读法：交给语音的是假名，不是汉字。汉字是让语音自己挑读法，一日、明日 这类它挑错了，他就照着错的学了。
   文法题念整句：把答案填回空里；没有空的念答案，答案是中文的念题干里的日语。整句只能连汉字交给语音，靠上下文挑读法。
   听力题再放一遍题目的声音。题目里写了 say 的，照 say 念（空字符串就是不念），用来改个别念不对的。 */
const KANA = /^[\u3040-\u30ffー・]+$/;
const JA_TEXT = /^[\u3040-\u30ff\u4e00-\u9fff々ー・、。？！「」〜～0-9０-９\s]+$/;
const isJa = t => /[\u3040-\u30ff]/.test(t) && JA_TEXT.test(t);   // 有假名，而且没有夹着别的符号、字母：当作能直接念的日语
function readingOf(it) {
  if (KANA.test(it.answer)) return it.answer;                       // 读音题、看中文写日语：答案本身就是读法
  const w = it.word || (it.qz ? '' : it.q);                         // 意思题：借同一个词别的题的读法
  const sib = w && content.items.find(x => x.skill === 'vocab' && (x.word || (x.qz ? '' : x.q)) === w && KANA.test(x.answer));
  return sib ? sib.answer : it.qz ? '' : it.q;                      // 借不到就念题干里的词；题干是中文就不念
}
function sentenceOf(it) {
  if (it.q.includes('（　）') && !it.qz) return it.oz ? '' : it.q.replace('（　）', it.answer);   // 填空：把答案填回去念整句
  if (!it.oz && isJa(it.answer)) return (it.accept || []).find(a => KANA.test(a)) || it.answer;   // 变形、选说法：念答案，有假名写法就用假名
  if (!it.qz && isJa(it.q)) return it.q;                                                         // 题干是一句日语、问的是意思：念题干
  const m = it.q.match(/「([^」]+)」/); return m && isJa(m[1]) ? m[1] : '';                        // 题干是中文：念里面引的那句日语，没有就不念
}
// 读法和整句的配音（ElevenLabs 录的，tools/tts_read.mjs）：audio/read/index.json 是 {要念的文字: {file, said, kind}}，开机时读进来。
// 按要念的文字去找；没录的、文件放不出来的，照旧用浏览器语音。这批录音比听力和台词的录音响约 4 分贝，放的时候压下来（READ_GAIN）。
let readClips = {};
const READ_GAIN = .65;
// 带 clip 的听力题（いろどり 的真人对话录音）比 app/audio/items/ 的听力录音响：2026-11-14 用 ffmpeg volumedetect 整条量，17 条对话平均 -18.1 分贝，59 条听力录音平均 -24.5 分贝，差 6.4 分贝，约乘 0.48。
// 对话录音开头有约 3 秒空白，整条量会把它算轻了。去掉静音只量说话的部分：对话 -16.7，听力 -24.0，差 7.4 分贝，约乘 0.43。耳朵听的是说话的部分，所以取 .45。
// 出题时放（speakQ）和答完重放（leadOf）都乘它；不带 clip 的题不乘。没有人听过压完以后的响度，他说太轻或太响就改这一个数
const CLIP_GAIN = .45;
function readClip(text) {
  const c = readClips[String(text).trim()];
  return c && typeof c.file === 'string' && /^[0-9a-f]{12}\.mp3$/.test(c.file) ? `audio/read/${c.file}` : null;
}
// 答完先出声的那一段：{text, rate, src, gain}。src 是录好的配音，gain 是放它时的音量倍数。没有可念的返回 null
function leadOf(it) {
  const read = (text, rate) => { const src = readClip(text); return {text, rate, src, gain: src ? READ_GAIN : 1}; };
  if (typeof it.say === 'string') return it.say ? read(it.say, 1) : null;
  if (it.skill === 'listening') return {text: it.audio, rate: 1, src: pickClip(it, itemClips), gain: it.clip ? CLIP_GAIN : 1, noTts: !!it.clip};   // 成段的对话只放录音
  const text = (it.skill === 'vocab' ? readingOf(it) : sentenceOf(it)).replace(/[〜～]/g, '').replace(/—+/g, ' ');   // 〜 和破折号语音念不了
  return text ? read(text, it.skill === 'vocab' ? .9 : 1) : null;
}
let lead = null;   // 排在下一句台词前面先念的那一段。答完题放进来，say 念台词之前先念它；这次作答没有台词，就由 sayLead 单独念
function playLead(l, then) {
  const k = voiceSeq, done = () => { if (k !== voiceSeq) return; leadUntil = 0; if (then) then(); };
  leadUntil = Date.now() + Math.min(8000, 800 + l.text.length * 280);
  // 念出错（断网、App 里的语音报错）只发 error、不发 end：两个都接上，不然后面那句台词不放、自动跳题要等估的上限
  const tts = () => { leadU = jaVoice && !l.noTts ? speakJa(l.text, l.rate) : null; if (leadU) leadU.onend = leadU.onerror = done; else done(); };
  if (stubVoice) document.body.dataset.leadSrc = l.src || '';   // 测试时记下这一段放的是哪个录音（空着就是交给浏览器语音）
  if (l.src) {   // 录好的配音；放不出来就退回浏览器语音
    // 录音有多长，要等它读进来才知道；按字数估的会偏短（两个字的词估 1.4 秒，录音自己就有 1.3 秒，还要加上读文件的时间），
    // 自动跳题照估的走，就会在录音放完之前换题，下一题的声音把它打断（2026-11-14 他在听写单词上遇到的）。
    // 所以先按上限等；长度一到手改成「这么长再加一点余量」；放完的通知一到，done 把它清零，马上可以跳
    leadUntil = Date.now() + 8000;
    qAudio.onloadedmetadata = () => { const d = qAudio.duration; if (k === voiceSeq && isFinite(d) && d > 0) leadUntil = Date.now() + Math.min(8000, d * 1000 + 600); };
    qAudio.onended = done; qAudio.onerror = () => { if (k !== voiceSeq) return; playing = null; tts(); };
    qAudio.volume = VOICE_VOL * (l.gain || 1);
    qAudio.src = l.src; qAudio.defaultPlaybackRate = qAudio.playbackRate = 1; playing = qAudio; qAudio.play().catch(() => {});
    return;
  }
  tts();
}
function sayLead() {
  const first = lead; lead = null;
  if (!first) return;
  hush();
  if (gesture && on(tVoice)) playLead(first);
}
// 新内容出现把下面的东西挤开时，让被挤开的滑到新位置（只动 transform）。slideFrom 先记下位置，回头调用它返回的函数
function slideFrom(nodes) {
  const vis = nodes.filter(n => n && !n.hidden), before = vis.map(n => n.getBoundingClientRect().top);
  return () => { if (RM) return; vis.forEach((n, i) => { const d = before[i] - n.getBoundingClientRect().top; if (Math.abs(d) > 1) n.animate([{transform: `translateY(${d}px)`}, {transform: 'none'}], {duration: 320, easing: EASE}); }); };
}
const inCard = () => [...qBox.querySelectorAll('.q-meta, .q-text, .q-hint, .listen, .q-script, .q-why, .opts, .inform, .dk-row, .sum, .weak, .cards, .endprog, .q-foot')];
// 字幕条在题目卡顶上，平时显示「上一题」（对错、题干和答案、去它的学习页），台词来了先让给台词。
// 台词的计时结束后再留 SUB_HOLD，换回上一题；换到下一题时那一句还在念（音柱还在动），也等它念完再换。
const SUB_HOLD = 1500;
let subT = 0, lastAns = null, prevRec = null;   // lastAns：刚答的那一题；prevRec：字幕条上显示的「上一题」（换到下一题时才换成 lastAns）
function prevHTML(r) {
  const it = itemById.get(r.id), pt = it && pointById.get(it.points[0]);
  if (!it || !pt) return '';
  const pg = pageOf(it);
  const m = readMean(it);   // 读法题在答案后面接上意思（只在这一条加，学习页、结算的题目列表照旧）
  return `<span class="mk ${r.ok ? 'ok' : 'no'}">${r.ok ? '〇' : '✕'}</span><span class="pv-l"><span class="pv-q">${lineHTML(it)}${m ? `<span class="pv-m" lang="zh-Hans">${esc(m)}</span>` : ''}</span>
    <span class="pv-s">${r.ok ? '<span class="k">上一题 · 答对</span>' : `<span class="k">上一题 · ${r.dk ? '你点了不知道' : `你答了「<span lang="${ansLang(it)}">${esc(r.ans)}</span>」`}</span>`}<span class="go-l">学「${pageNameHTML(pg)}」</span></span></span><kbd class="kbd" aria-hidden="true">R</kbd>`;
}
function clearSub() {   // 台词收起：有上一题就换成上一题，没有就空着
  clearTimeout(subT); subT = 0;
  clearTimeout(voiceT); voiceT = 0; voice.classList.remove('on');   // 音柱跟着收：不然字收了、音柱还在跳，框里只剩音柱
  vJa.textContent = ''; vZh.textContent = '';
  const html = prevRec ? prevHTML(prevRec) : '';
  const was = vPrev.hidden ? '' : vPrev.innerHTML;
  voice.classList.toggle('pv', !!html); vPrev.hidden = !html; vLines.hidden = !!html;
  if (html && html !== was) { const fall = slideFrom(inCard()); vPrev.innerHTML = html; fall(); vPrev.animate([{opacity: 0, transform: 'translateY(6px)'}, {opacity: 1, transform: 'none'}], {duration: 260, easing: EASE}); }
}
function say(ja, zh, key) {
  clearTimeout(subT); subT = 0;
  const fall = slideFrom(inCard());   // 窄屏时台词折行会把字幕条撑高，下面的东西滑下去
  voice.classList.remove('pv'); vPrev.hidden = true; vLines.hidden = false;
  vJa.textContent = ja; vZh.textContent = zh; fall();
  [vJa, vZh].forEach((n, i) => n.animate([{opacity: 0, transform: 'translateY(6px)'}, {opacity: 1, transform: 'none'}], {duration: 260, delay: i * 60, easing: EASE, fill: 'backwards'}));
  const clip = clips[key] || lineAudio(ja);
  const dur = clip && isFinite(clip.duration) ? clip.duration * 1000 : Math.min(4200, Math.max(1300, ja.length * 150));
  voice.classList.add('on'); clearTimeout(voiceT);
  voiceT = setTimeout(() => { voice.classList.remove('on'); subT = setTimeout(clearSub, SUB_HOLD); }, dur);
  if (cur && cur.item.skill === 'listening' && !locked) return;   // 听力题还没答，台词只出字幕，不抢题目的声音
  const first = lead; lead = null;
  hush();
  if (!gesture || !on(tVoice)) return;
  const line = () => { if (clip) { clip.currentTime = 0; clip.play().catch(() => {}); playing = clip; } else if (jaVoice) speakJa(ja); };
  if (!first) return line();
  if (first.src || clip || !jaVoice) playLead(first, line);   // 有一边是录好的配音：等前一段完了再接，中途被打断就不接了
  else { playLead(first); speakJa(ja); }                       // 两边都是浏览器语音：它自己会排队，台词接在后面
}
// 听力题的声音。优先级最高，不受「语音」开关影响；可以重复播放，也可以慢速。
// 有录好的配音就放配音，没有或者放不出来就用浏览器自带的日语语音。
let canListen = false, stubVoice = false;
// 录好的配音：服务端从 app/audio/items/index.json 读出来的 {题目 id: {file: 'audio/items/xx.mp3', text: 录的时候念的那句话}}，只含文件真的在的
let itemClips = {};
let accepts = new Set();   // 服务认得的可选字段（plays、slow、drill、place）；旧服务不报，就是空的
const qAudio = new Audio(); qAudio.preload = 'auto'; qAudio.volume = VOICE_VOL;
// 这道听力题放哪个录音：返回文件地址；返回 null 就用浏览器语音念 item.audio。
// 录音是照当时的 item.audio 生成的，登记表里记着那句话。只有它和题目现在的 audio 一样（不算空白）才放：
// 以后为了纠正读音改了 audio，旧录音就对不上，自动退回浏览器语音，直到重录。标点、假名和汉字的差别都算不同。
function pickClip(item, clips) {
  const c = clips && clips[item.id];
  if (!c || typeof c.file !== 'string' || typeof c.text !== 'string') return null;
  const bare = t => String(t).replace(/\s+/g, '');
  return bare(c.text) === bare(item.audio) ? c.file : null;
}
// 这道听力题出得了声。带 clip 的题是成段的真人对话（录音在仓库外的素材库里）：只放录音，没有录音就不出，不让浏览器语音一个声音去念整段对话
const canHear = it => (it.clip ? !!pickClip(it, itemClips) : !!jaVoice || stubVoice || !!pickClip(it, itemClips));
function speakTts(text, rate) { if (jaVoice) speakJa(text, rate); }
function speakQ(rate) {
  if (!cur || cur.item.skill !== 'listening') return;
  hush();
  cur.plays++; if (rate < 1) cur.slow++;   // 答题前听了几次、其中慢速几次，随作答一起记下
  const it = cur.item, text = it.audio, src = pickClip(it, itemClips);
  voice.classList.add('on'); clearTimeout(voiceT);
  // 念完以后和台词一样，再留一会儿换回上一题。这里把 say() 排的那个计时取消了，不自己排一个的话，旧台词会一直挂到下一题
  voiceT = setTimeout(() => { voice.classList.remove('on'); clearTimeout(subT); subT = setTimeout(clearSub, SUB_HOLD); }, Math.min(it.clip ? 40000 : 9000, Math.max(1500, text.length * 190 / rate)));
  qAudio.volume = VOICE_VOL * (it.clip ? CLIP_GAIN : 1);   // 读法的录音会把它压低，这里调回来；成段的对话压一档。放在测试的 return 前面，测试才读得到
  if (stubVoice) { document.body.dataset.heard = text; document.body.dataset.heardClip = src || ''; return; }   // 测试时没有真语音，把要念的文字和要放的录音记下来供测试脚本读取
  if (!src) { if (!it.clip) speakTts(text, rate); return; }   // 带 clip 的题不退回浏览器语音
  qAudio.onerror = () => { if (cur && cur.item === it && playing === qAudio) { playing = null; if (!it.clip) speakTts(text, rate); } };   // 文件坏了或被删了：退回浏览器语音（成段的对话除外）
  qAudio.src = src; qAudio.defaultPlaybackRate = qAudio.playbackRate = rate;   // 慢速是放慢录音，音高不变
  playing = qAudio; qAudio.play().catch(() => {});
}

/* ---------- 事件横幅：进场、停留、退场，任何输入都能跳过 ---------- */
let bAnims = [], bTimers = [];
function skipBanner() { bTimers.forEach(clearTimeout); bTimers = []; bAnims.forEach(a => a.cancel()); bAnims = []; }
// 横幅还在台上：它的动效还有一段在播。播完的动效停在最后一帧（全都看不见了），被跳过的已经取消、清掉；不另记时长，跟着动效本身走
function bannerOn() { return bAnims.some(a => a.playState === 'running'); }
// e：{t 标题, tHtml 标题的写死的 HTML（只有诊所横幅用，有它就不用 t）, ja, zh, acc 'hot'|'ok', tag 读数, roll 会变的读数 [前缀, 旧值, 新值, 后缀], seal 四字印章, short 短横幅, clip 配音名, chime 响哪一段奖励音：'levelup' 升级、'combo' 连对}
function fire(e) {
  skipBanner();
  const acc = e.acc || 'hot';
  const T = RM ? 1000 : (e.short ? 1500 : 2100);
  const bv = acc === 'hot' ? ['banner-hot', 'banner-hot2', 'on-banner-hot'] : [acc, `${acc}2`, `on-${acc}`];   // 奖励横幅用自己的一组变量（主题，2026-12-07）；不设主题时它们就是 --hot、--hot2、--on-hot
  banner.style.setProperty('--acc', `var(--${bv[0]})`);
  banner.style.setProperty('--acc2', `var(--${bv[1]})`);
  banner.style.setProperty('--on', `var(--${bv[2]})`);
  banner.style.setProperty('--tag-c', acc === 'hot' || acc === 'ok' ? `var(--banner-tag-${acc})` : `var(--${acc})`);   // 右上角小标签的字色：只有设了主题时样式表才读它
  if (e.tHtml) bTitle.innerHTML = e.tHtml; else bTitle.textContent = e.t || '';   // tHtml 只有诊所横幅用，是写死的字
  bJa.textContent = e.ja || ''; bJa.hidden = !e.ja;
  if (e.roll && String(e.roll[1]) !== String(e.roll[2])) {   // 读数先显示旧值，落定约 0.35 秒后当面变成新值
    const [pre, from, to, post] = e.roll, n = document.createElement('b');
    n.className = 'n'; n.textContent = from;
    bTag.textContent = pre; bTag.append(n, post);
    bTimers.push(setTimeout(() => {
      roll(n, to); sfx.num();
      // 读数很小又在角上，变的那一下放大一次。有印章的横幅不放大，会钻到印章底下
      if (!RM && !e.seal) bTag.animate([{transform: 'scale(1)'}, {transform: 'scale(1.7)', offset: .3, easing: SPRING}, {transform: 'scale(1.7)', offset: .62, easing: EASE}, {transform: 'scale(1)'}], {duration: 560});
    }, T * .3 + (RM ? 0 : 350)));
  } else bTag.textContent = e.roll ? e.roll[0] + e.roll[2] + e.roll[3] : (e.tag || '');
  seal.hidden = !e.seal; seal.innerHTML = e.seal ? [...e.seal].map(c => `<b>${esc(c)}</b>`).join('') : '';
  const A = (node, kf) => bAnims.push(node.animate(kf, {duration: T, fill: 'both', easing: 'linear'}));
  A(flash, [{opacity: 0}, {opacity: .12, offset: .04}, {opacity: 0, offset: .2}, {opacity: 0}]);
  A(plate, [{transform: 'scaleY(0)', easing: EASE}, {transform: 'scaleY(1)', offset: .14}, {transform: 'scaleY(1)', offset: .86, easing: OUT}, {transform: 'scaleY(0)'}]);
  A(edge,  [{transform: 'translateX(-100%)', easing: EASE}, {transform: 'translateX(-100%)', offset: .04, easing: EASE}, {transform: 'translateX(0)', offset: .2}, {transform: 'translateX(0)', offset: .84, easing: OUT}, {transform: 'translateX(-100%)'}]);
  A(bTitle,[{opacity: 0, transform: 'translateX(-56px)'}, {opacity: 0, transform: 'translateX(-56px)', offset: .07, easing: EASE}, {opacity: 1, transform: 'translateX(0)', offset: .24}, {opacity: 1, transform: 'translateX(8px)', offset: .82, easing: OUT}, {opacity: 0, transform: 'translateX(72px)', offset: .94}, {opacity: 0, transform: 'translateX(72px)'}]);
  A(bJa,   [{opacity: 0, transform: 'translateX(-40px)'}, {opacity: 0, transform: 'translateX(-40px)', offset: .12, easing: EASE}, {opacity: 1, transform: 'translateX(0)', offset: .3}, {opacity: 1, transform: 'translateX(5px)', offset: .82, easing: OUT}, {opacity: 0, transform: 'translateX(56px)', offset: .94}, {opacity: 0, transform: 'translateX(56px)'}]);
  A(bTag,  [{opacity: 0, transform: 'translateX(30px)'}, {opacity: 0, transform: 'translateX(30px)', offset: .16, easing: EASE}, {opacity: 1, transform: 'translateX(0)', offset: .3}, {opacity: 1, transform: 'translateX(0)', offset: .84}, {opacity: 0, transform: 'translateX(0)'}]);
  if (e.seal) {
    A(seal, [{opacity: 0, transform: 'scale(2.6) rotate(-26deg)'}, {opacity: 0, transform: 'scale(2.6) rotate(-26deg)', offset: .26, easing: 'cubic-bezier(.5,0,.9,.4)'}, {opacity: 1, transform: 'scale(.94) rotate(-9deg)', offset: .34, easing: SPRING}, {opacity: 1, transform: 'scale(1) rotate(-9deg)', offset: .42}, {opacity: 1, transform: 'scale(1) rotate(-9deg)', offset: .86}, {opacity: 0, transform: 'scale(.9) rotate(-9deg)'}]);
    bTimers.push(setTimeout(() => { sfx.stamp(); if (!RM) stage.animate([{transform: 'translateY(0)'}, {transform: 'translateY(3px)'}, {transform: 'translateY(0)'}], {duration: 160}); }, T * .33));
  }
  sfx.banner(e);
  bTimers.push(setTimeout(() => sfx.bannerOut(), T * .86));   // 退场的一声：和横幅开始收起对着；他跳过横幅时连这一声一起取消
  if (!e.silent) say(e.ja, e.zh, e.clip);
}

/* ---------- 小反馈 ---------- */
const BURST = ['var(--burst-1)', 'var(--burst-2)', 'var(--burst-3)', 'var(--burst-4)'];
function burst(node, count = 14, colors = BURST) {   // 阶段伸缩时用 8 颗、阶段的颜色（照主界面样张）
  if (RM || !node) return;
  const r = node.getBoundingClientRect(), cx = r.left + r.width / 2 - 4, cy = r.top + r.height / 2 - 4;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i'); p.className = 'pt';
    p.style.cssText = `left:${cx}px;top:${cy}px;background:${colors[i % colors.length]}`;
    fx.appendChild(p);
    const ang = Math.random() * Math.PI * 2, d = 60 + Math.random() * 100;
    p.animate([{transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1}, {transform: `translate(${Math.cos(ang) * d}px,${Math.sin(ang) * d}px) scale(0) rotate(200deg)`, opacity: 0}],
      {duration: 520 + Math.random() * 280, easing: EASE}).onfinish = () => p.remove();
  }
}
// 数字当面变化：旧数字向上滑走，新数字从下面弹进来，一共约 0.22 秒。
// 换数字用定时器，不等动画结束的通知（自检快进时间时动画不前进）。
function put(n, v) { n._k = (n._k || 0) + 1; n._v = String(v); n.textContent = v; }
function roll(n, v) {
  if (RM) return put(n, v);
  const k = (n._k = (n._k || 0) + 1);
  n._v = String(v);   // 记住最终要显示的值：上一次还没滚完又来一次时，按这个比较
  n.animate([{transform: 'translateY(0)', opacity: 1}, {transform: 'translateY(-70%)', opacity: 0}], {duration: 70, easing: 'cubic-bezier(.5,0,1,.6)', fill: 'forwards'});
  setTimeout(() => {
    if (n._k !== k) return;
    n.getAnimations().forEach(a => a.cancel());
    n.textContent = v;
    n.animate([{transform: 'translateY(70%)', opacity: 0}, {transform: 'translateY(0)', opacity: 1}], {duration: 150, easing: SPRING});
  }, 70);
}
function setNum(n, v) { v = String(v); if ((n._v === undefined ? n.textContent : n._v) === v) return; roll(n, v); }
// 数字旁的增减量：贴在数字右边，弹出来以后停 2.4 秒再淡掉；期间又有变化就原地换成新的
const dState = new WeakMap();
function hideDelta(chip) { const s = dState.get(chip); if (s) { clearTimeout(s.t); if (s.fade) s.fade.cancel(); } chip.hidden = true; }
function delta(chip, n) {
  if (!n) return;
  hideDelta(chip);
  chip.textContent = (n > 0 ? '+' : '-') + Math.abs(n);
  chip.className = `delta ${n > 0 ? 'up' : 'down'}`; chip.hidden = false;
  if (!RM) chip.animate([{transform: 'translateX(-8px) scale(.6)', opacity: 0}, {transform: 'none', opacity: 1}], {duration: 180, easing: SPRING});
  const s = {fade: null, t: 0};
  s.t = setTimeout(() => {
    if (RM) { chip.hidden = true; return; }
    s.fade = chip.animate([{opacity: 1}, {opacity: 0}], {duration: 220, easing: 'ease-in', fill: 'forwards'});
    s.t = setTimeout(() => { s.fade.cancel(); chip.hidden = true; }, 220);
  }, 2400);
  dState.set(chip, s);
}
function shake() {
  if (RM) return;
  qBox.animate([0, -10, 9, -7, 5, -3, 0].map(x => ({transform: `translateX(${x}px)`})), {duration: 380, easing: 'ease-out'});
}

/* PROFILE-CORE BEGIN（纯逻辑：不碰页面、不读时钟、不碰全局存储。tests/profiles.test.mjs 按这一行和 END 那一行抠出来测） */
const ProfileCore = (() => {
  const LS_KEYS = ['customSel', 'focusSel', 'dayMin', 'verbTableOptions', 'kanaTableOptions', 'pomoSettings', 'pomoTimer', 'pomoDaily'];
  const SS_KEYS = ['extra', 'drill'];
  const NAME_MAX = 40;
  const STASH_MAX = 2000;
  const keyFor = (pid, key) => (pid ? `p.${pid}.${key}` : key);
  const stashKey = pid => (pid ? `p.${pid}.stash` : '');
  const migratedKey = pid => (pid ? `p.${pid}.migrated` : '');
  function kindLabel(kind) {
    if (kind === 'known') return '已绑定账号';
    if (kind === 'none') return '访客';
    if (kind === 'unknown') return '归属未确认';
    if (kind === 'conflict') return '归属冲突';
    return '本机档案';
  }
  function validateName(raw) {
    if (typeof raw !== 'string') return {ok: false, name: '', error: '档案名字要 1 到 40 个字'};
    if (raw !== raw.trim()) return {ok: false, name: '', error: '档案名字前后不能带空格'};
    const chars = Array.from(raw);
    if (!chars.length || chars.length > NAME_MAX) return {ok: false, name: '', error: `档案名字要 1 到 ${NAME_MAX} 个字`};
    for (const c of chars) { const cp = c.codePointAt(0); if (cp < 32 || cp === 127) return {ok: false, name: '', error: '档案名字不能带控制字符'}; }
    return {ok: true, name: raw, error: ''};
  }
  // 首次打开旧单人档案（legacy: true）时把不带前缀的旧设置复制进 p.<id>.*，不删原键（回滚旧版仍可读）
  function migrateLegacy(pid, isLegacy, ls, ss) {
    if (!pid || !isLegacy || !ls) return {copied: [], skipped: true};
    const mk = migratedKey(pid);
    if (ls.getItem(mk) === '1') return {copied: [], skipped: true};
    const copied = [];
    for (const k of LS_KEYS) {
      const dst = keyFor(pid, k);
      if (ls.getItem(dst) !== null) continue;
      const old = ls.getItem(k);
      if (old !== null) { ls.setItem(dst, old); copied.push(k); }
    }
    if (ss) {
      for (const k of SS_KEYS) {
        const dst = keyFor(pid, k);
        if (ss.getItem(dst) !== null) continue;
        const old = ss.getItem(k);
        if (old !== null) { ss.setItem(dst, old); copied.push('session:' + k); }
      }
    }
    ls.setItem(mk, '1');
    return {copied, skipped: false};
  }
  const validRec = r => !!r && typeof r === 'object' && !Array.isArray(r) && typeof r.item === 'string' && r.item.length > 0 && typeof r.d === 'string' && typeof r.t === 'number' && Number.isFinite(r.t) && typeof r.ok === 'boolean';
  const recKey = r => `${Math.trunc(r.t)}|${r.item}`;
  function mergeStash(existing, incoming) {
    const out = [], seen = new Set();
    for (const list of [existing, incoming]) {
      if (!Array.isArray(list)) continue;
      for (const r of list) {
        if (!validRec(r)) continue;
        const k = recKey(r);
        if (seen.has(k)) continue;
        seen.add(k); out.push(r);
      }
    }
    return out;
  }
  function dropStashed(stashed, doneKeys) {
    if (!Array.isArray(stashed) || !stashed.length) return [];
    const drop = doneKeys instanceof Set ? doneKeys : new Set(doneKeys || []);
    return stashed.filter(r => validRec(r) && !drop.has(recKey(r)));
  }
  function inspectStash(pid, ls) {
    const k = stashKey(pid);
    if (!k) return {ok: false, reason: 'no_profile', items: [], invalid: 0, raw: null, empty: false};
    if (!ls || typeof ls.getItem !== 'function') return {ok: false, reason: 'unavailable', items: [], invalid: 0, raw: null, empty: false};
    let raw;
    try { raw = ls.getItem(k); } catch (e) { return {ok: false, reason: 'read_error', items: [], invalid: 0, raw: null, empty: false}; }
    if (raw === null) return {ok: true, reason: '', items: [], invalid: 0, raw: null, empty: true};
    let parsed;
    try { parsed = JSON.parse(raw); } catch (e) { return {ok: false, reason: 'corrupt', items: [], invalid: 0, raw, empty: false}; }
    if (!Array.isArray(parsed)) return {ok: false, reason: 'corrupt', items: [], invalid: 0, raw, empty: false};
    const items = [], seen = new Set();
    let invalid = 0;
    for (const r of parsed) {
      if (!validRec(r)) { invalid++; continue; }
      const rk = recKey(r);
      if (seen.has(rk)) continue;
      seen.add(rk); items.push(r);
    }
    if (invalid > 0) return {ok: false, reason: 'corrupt', items, invalid, raw, empty: false};
    return {ok: true, reason: '', items, invalid: 0, raw, empty: items.length === 0};
  }
  function saveStash(pid, incoming, ls, max = STASH_MAX) {
    const k = stashKey(pid);
    if (!k) return {ok: false, reason: 'no_profile', saved: 0, total: 0, pending: 0};
    const cleanIn = mergeStash([], incoming);
    if (!cleanIn.length) return {ok: true, reason: '', saved: 0, total: 0, pending: 0};
    if (!ls || typeof ls.getItem !== 'function' || typeof ls.setItem !== 'function') {
      return {ok: false, reason: 'unavailable', saved: 0, total: 0, pending: cleanIn.length};
    }
    const cur = inspectStash(pid, ls);
    if (!cur.ok) {
      return {ok: false, reason: cur.reason, saved: 0, total: cur.items.length, pending: cleanIn.length, invalid: cur.invalid};
    }
    const curKeys = new Set(cur.items.map(recKey));
    if (cleanIn.every(r => curKeys.has(recKey(r)))) {
      return {ok: true, reason: '', saved: cleanIn.length, total: cur.items.length, pending: 0, already: true};
    }
    const merged = mergeStash(cur.items, cleanIn);
    if (merged.length > max) {
      return {ok: false, reason: 'limit', limit: max, saved: 0, total: merged.length, pending: cleanIn.length};
    }
    const payload = JSON.stringify(merged);
    try { ls.setItem(k, payload); } catch (e) {
      return {ok: false, reason: 'write_error', saved: 0, total: cur.items.length, pending: cleanIn.length};
    }
    try {
      if (ls.getItem(k) !== payload) return {ok: false, reason: 'verify_error', saved: 0, total: cur.items.length, pending: cleanIn.length};
    } catch (e) {
      return {ok: false, reason: 'verify_error', saved: 0, total: cur.items.length, pending: cleanIn.length};
    }
    return {ok: true, reason: '', saved: cleanIn.length, total: merged.length, pending: 0};
  }
  function pruneStash(pid, doneKeys, ls) {
    const k = stashKey(pid);
    if (!k) return {ok: false, reason: 'no_profile', left: 0};
    if (!ls || typeof ls.getItem !== 'function' || typeof ls.setItem !== 'function' || typeof ls.removeItem !== 'function') {
      return {ok: false, reason: 'unavailable', left: 0};
    }
    const cur = inspectStash(pid, ls);
    if (!cur.ok) return {ok: false, reason: cur.reason, left: cur.items.length};
    if (cur.empty) return {ok: true, reason: '', left: 0};
    const left = dropStashed(cur.items, doneKeys);
    if (left.length === cur.items.length) return {ok: true, reason: '', left: left.length};
    try {
      if (!left.length) {
        ls.removeItem(k);
        if (ls.getItem(k) !== null) return {ok: false, reason: 'verify_error', left: cur.items.length};
      } else {
        const payload = JSON.stringify(left);
        ls.setItem(k, payload);
        if (ls.getItem(k) !== payload) return {ok: false, reason: 'verify_error', left: cur.items.length};
      }
      return {ok: true, reason: '', left: left.length};
    } catch (e) {
      return {ok: false, reason: 'write_error', left: cur.items.length};
    }
  }
  function stashFailReason(reason, limit = STASH_MAX) {
    if (reason === 'limit') return `暂存队列已超过 ${limit} 条上限，未自动截断旧记录`;
    if (reason === 'corrupt') return '本机原有暂存内容异常，为免覆盖旧记录未自动改写';
    if (reason === 'read_error') return '读取本机原有暂存失败，为免覆盖旧记录未自动改写';
    if (reason === 'unavailable') return '浏览器本机存储不可用';
    if (reason === 'write_error' || reason === 'verify_error') return '本机存储空间已满或写入失败';
    return '无法写入本机暂存';
  }
  function unsavedBlockMessage(action, count, stashRes) {
    const act = action || '切换';
    if (stashRes && stashRes.ok) {
      return `当前档案还有 ${count} 条作答没存上，已暂存本机，请先重试保存后再${act}。`;
    }
    const why = stashFailReason(stashRes && stashRes.reason, stashRes && stashRes.limit);
    return `当前档案还有 ${count} 条作答没存上，且未能暂存到本机（${why}）。请保留本页，恢复服务或存储后重试保存，再${act}。`;
  }
  // 重新打开档案时，若番茄钟仍在走且最后写入早于 closedAt，则按 closedAt 那一刻暂停/结算（不把别人用电脑的时间算进专注）
  function settleClosedPomo(timer, rawSavedAt, closedAt, settings, Pomo) {
    if (!timer || !Pomo || !(typeof closedAt === 'number' && Number.isFinite(closedAt) && closedAt > 0)) return null;
    if (timer.paused || (timer.phase !== 'work' && timer.phase !== 'short' && timer.phase !== 'long')) return null;
    const savedAt = typeof rawSavedAt === 'number' && Number.isFinite(rawSavedAt) && rawSavedAt > 0 ? rawSavedAt : 0;
    const inferred = timer.segAt || (timer.endAt && timer.dur ? timer.endAt - timer.dur : 0);
    const lastWrite = savedAt || inferred;
    if (!(lastWrite > 0 && lastWrite <= closedAt)) return null;
    if (closedAt < timer.endAt) return Pomo.pause(timer, closedAt);
    if (timer.phase === 'work') return Pomo.advance(timer, settings, closedAt, true);
    return Pomo.skipRest(timer);
  }
  const needsGuestChoice = (profile, logLen, flagCount) => !!(profile && profile.kind === 'none' && ((logLen | 0) > 0 || (flagCount | 0) > 0));
  const isInvalidation = (status, body) => !!((status === 409 && body && (body.kind === 'profile' || body.kind === 'recovery')) || (status === 503 && body && body.kind === 'recovery'));
  const activeOpenMatches = (myToken, newVal) => !(myToken && typeof newVal === 'string' && newVal.length > 0 && newVal !== myToken);
  return {LS_KEYS, SS_KEYS, NAME_MAX, STASH_MAX, keyFor, stashKey, migratedKey, kindLabel, validateName, migrateLegacy, validRec, recKey, mergeStash, dropStashed, inspectStash, saveStash, pruneStash, stashFailReason, unsavedBlockMessage, settleClosedPomo, needsGuestChoice, isInvalidation, activeOpenMatches};
})();
/* PROFILE-CORE END */

/* ---------- 档案运行时状态（CYR-96） ---------- */
let profileMode = false, curProfile = null, openToken = '', profileList = [], profileNote = '';
let profileInvalidated = false, profileSwitching = false, reloading = false, profViewMode = 'chooser';
let staleProfileId = '', staleProfileName = '', staleBaseError = '', staleIsRecovery = false, staleRetryCount = 0;
let forceGuestChoice = false, pendingCreatedId = '', pendingCreatedName = '', unknownNewMode = false;
const stashedKeys = new Set();
const pKey = k => (curProfile ? ProfileCore.keyFor(curProfile.id, k) : k);
function safeLS() { try { return window.localStorage; } catch (e) { return null; } }
function readStashState(pid) { return ProfileCore.inspectStash(pid, safeLS()); }
function stashRecords(pid, recs) {
  const res = ProfileCore.saveStash(pid, recs, safeLS());
  if (res.ok && curProfile && curProfile.id === pid && Array.isArray(recs)) {
    for (const r of recs) if (ProfileCore.validRec(r)) stashedKeys.add(ProfileCore.recKey(r));
  }
  return res;
}
function profileUrl(path) {
  if (!openToken) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}open=${encodeURIComponent(openToken)}`;
}
function profileHeaders(tok = openToken) {
  const h = {'Content-Type': 'application/json'};
  if (tok) h['X-Profile'] = tok;
  return h;
}

/* ---------- 数据 ---------- */
let cfg = null, content = {points: [], items: [], groups: []}, verbPool = [], pointById = new Map(), log = [], today = '';
let bootItems = 0;   // 开机时题库合起来有几道（滤掉用不了的之前），自检拿它查「一道都没滤掉」
// 两份记录（见 Core.tidyLog）：log 是全部，报告现状和统计用；pickRecs 是给今天挑题用的（去掉今天晚到的，多半是同步进来的更早的记录），
// 今天的课表、加练、自选、学习页的「练这 N 题」、摸底都只看它，所以今天的课表不会做到一半被换掉。没有晚到的时候两个是同一个数组。
// 开机以后新答的题两份都要进，一律经过 addRec。
let pickRecs = log;
function addRec(rec) { log.push(rec); if (pickRecs !== log) pickRecs.push(rec); }
let state = new Map(), stats = new Map(), plan = {phases: [], total: 0, moreNew: 0}, sess = null, extra = 0;
let tablesPage = 'list', verbTableNow = null, verbAttempts = new Map(), verbReveal = false;
const KANA_CHOICES = {script: ['hira', 'kata', 'both'], mode: ['show', 'cover', 'type'], amount: ['few', 'half', 'all']};
// 读存下的选项：每一项单独看，认不得的那一项用默认（和动词表同一个口径）
function getKanaOptions() {
  const defaults = {script: 'hira', mode: 'show', amount: 'half'};
  let x = null;
  try { x = JSON.parse(localStorage.getItem(pKey('kanaTableOptions')) || 'null'); } catch (_) {}
  if (!x || typeof x !== 'object') return defaults;
  const pick = k => (KANA_CHOICES[k].includes(x[k]) ? x[k] : defaults[k]);
  return {script: pick('script'), mode: pick('mode'), amount: pick('amount')};
}
let kanaOptions = {script: 'hira', mode: 'show', amount: 'half'};
let kanaSelected = new Set(), kanaRevealed = new Set(), kanaAttempts = new Map();
const tablesTitle = $('tablesTitle'), tablesStage = $('tablesStage');
const VERB_FORMS = Core.FORMS.filter(f => f.key !== 'dict');   // 开关和表头的先后、形的名字都照 Core.FORMS
const VERB_CLASSES = ['u', 'ru', 'suru', 'kuru'];
const verbDefaults = () => ({forms: ['masu', 'te', 'ta', 'nai', 'pot'], classes: VERB_CLASSES.slice(), gaps: 'half'});
// 读存下的选项：认不得的形、类别丢掉，丢完是空的就用默认；不是 JSON、档位不对也用默认。
// 存坏了（别的版本写的、以后改了形的键名）不能让这一屏点不开：坏的形会让 Core.makeConjTable 抛错，坏的类别会出一张空表
function getVerbOptions() {
  const defaults = verbDefaults();
  let x = null;
  try { x = JSON.parse(localStorage.getItem(pKey('verbTableOptions')) || 'null'); } catch (_) {}
  if (!x || typeof x !== 'object') return defaults;
  const forms = Array.isArray(x.forms) ? VERB_FORMS.map(f => f.key).filter(k => x.forms.includes(k)) : [];
  const classes = Array.isArray(x.classes) ? VERB_CLASSES.filter(c => x.classes.includes(c)) : [];
  return {
    forms: forms.length ? forms : defaults.forms,
    classes: classes.length ? classes : defaults.classes,
    gaps: ['few', 'half', 'all'].includes(x.gaps) ? x.gaps : defaults.gaps,
  };
}
let verbOptions = verbDefaults();
function saveVerbOptions() { try { localStorage.setItem(pKey('verbTableOptions'), JSON.stringify(verbOptions)); } catch (e) {} }
function verbProgress() {
  const cells = verbTableNow?.rows.flatMap((r, ri) => r.cells
    .map((c, ci) => [c, ri * verbTableNow.forms.length + ci])
    .filter(([c]) => c.blank)) || [];
  let filled = 0, correct = 0;
  cells.forEach(([, i]) => {
    const a = verbAttempts.get(i);
    if (a?.value.trim()) filled++;
    if (a?.ok) correct++;
  });
  return {filled, correct, total: cells.length};
}
function verbTableNext() {
  const make = () => {
    // 列的先后照 Core.FORMS 排，不照点开关的先后：取消一种形再点回来，它还在原来那一列
    const forms = VERB_FORMS.map(f => f.key).filter(k => verbOptions.forms.includes(k));
    return Core.makeConjTable(verbPool, {forms, classes: verbOptions.classes, gaps: verbOptions.gaps, rows: 8});
  };
  try {
    verbTableNow = make();
  } catch (_) {   // 选项坏了、出表抛错：退回默认选项重出一次
    verbOptions = verbDefaults();
    verbTableNow = make();
  }
  verbAttempts = new Map();
  verbReveal = false;
  renderVerbTable();
}
// 一格的答案：有两种说法的（使役被动）都列出来，用「／」隔开；写法里有汉字、又和读音不同的，读音标在汉字上方
// （Core.rubyParts 拆送假名，读音只落在汉字上；拆不开就整个词标）。给出的格子和亮出来的订正都用它，还没答的空格子不用
function verbFormHTML(cell) {
  return cell.w.map((w, i) => {
    const r = cell.r[i];
    if (!r || w === r || !/[㐀-鿿々〆ヶ]/.test(w)) return esc(w);
    const parts = Core.rubyParts(w, r);
    return parts ? parts.map(([k, y]) => (y ? `<ruby>${esc(k)}<rt>${esc(y)}</rt></ruby>` : esc(k))).join('') : `<ruby>${esc(w)}<rt>${esc(r)}</rt></ruby>`;
  }).join('／');
}
const verbAnswerHTML = cell => { const h = verbFormHTML(cell); return `<span class="vt-answer${rbCls(h)}">${h}</span>`; };
function verbCellHTML(cell, index, verb) {
  if (cell.skip) return '<span class="vt-skip">—</span>';
  if (!cell.blank) {
    const h = verbFormHTML(cell);
    return `<span class="vt-given${rbCls(h)}">${h}</span>`;
  }
  const a = verbAttempts.get(index);
  if (a?.ok) return `<span class="vt-cell"><span class="vt-ok">${esc(a.value)}</span></span>`;
  const label = `${verb.w} 的 ${verbFormName(cell.form)}`;   // 读屏念「書く 的 て形」，不念内部的键
  const inp = `<input class="vt-input" data-vcell="${index}" aria-label="${esc(label)}" value="${esc(a?.value || '')}" autocomplete="off" autocapitalize="off">`;
  const correction = a?.checked || verbReveal ? verbAnswerHTML(cell) : '';
  const state = a?.checked ? 'is-no' : '';
  return `<span class="vt-cell ${state}">${inp}${correction}</span>`;
}
// 一排开关按钮：items 是 [值, 名字]，isOn(值) 定按下没有
const verbToggles = (attr, items, isOn) => items
  .map(([v, n]) => `<button class="btn vt-toggle" type="button" data-${attr}="${v}" aria-pressed="${isOn(v)}">${n}</button>`)
  .join('');
const verbFormName = k => Core.FORMS.find(f => f.key === k)?.name || k;
// 三类（する、来る）合成一个开关，data-vclass 里用逗号连着
const VERB_CLASS_TOGGLES = [['u', '一类'], ['ru', '二类'], ['suru,kuru', '三类']];
function verbRowHTML(row, ri, forms) {
  const cells = row.cells.map(cell => `<td>${verbCellHTML(cell, ri * forms.length + forms.indexOf(cell.form), row.verb)}</td>`).join('');
  return `<tr><th scope="row" class="vt-dict"><span class="vt-word">${esc(row.verb.w)}</span><span class="vt-zhread">${esc(row.verb.r)} · ${esc(row.verb.zh)}</span></th>${cells}</tr>`;
}
function renderVerbTable() {
  if (!verbTableNow) return;
  const progress = verbProgress();
  const forms = verbTableNow.forms;
  const formButtons = verbToggles('vform', VERB_FORMS.map(f => [f.key, f.name]), k => verbOptions.forms.includes(k));
  const classButtons = verbToggles('vclass', VERB_CLASS_TOGGLES, v => v.split(',').some(x => verbOptions.classes.includes(x)));
  const gapButtons = verbToggles('vgap', [['few', '少'], ['half', '一半'], ['all', '全空']], v => verbOptions.gaps === v);
  const head = `<tr><th>${verbFormName('dict')}</th>${forms.map(k => `<th>${verbFormName(k)}</th>`).join('')}</tr>`;
  const body = verbTableNow.rows.map((row, ri) => verbRowHTML(row, ri, forms)).join('');
  tablesTitle.textContent = '动词变化表';
  tablesStage.innerHTML = `<section class="vt-tools sub-card in">
    <div class="vt-options" role="group" aria-label="变化形"><span class="vt-label">变化形</span><div class="vt-choice-row">${formButtons}</div></div>
    <div class="vt-options" role="group" aria-label="动词类别"><span class="vt-label">动词类别</span><div class="vt-choice-row">${classButtons}</div></div>
    <div class="vt-options vt-actions" role="group" aria-label="空格"><span class="vt-label">空格</span><div class="vt-choice-row">${gapButtons}</div><div class="vt-action-buttons"><button class="btn" id="vtNew" type="button">换一张</button><button class="btn" id="vtReveal" type="button">对答案</button><span class="vt-readout" id="vtCount">填了 <b>${progress.filled}</b> 格 · 对了 <b>${progress.correct}</b> 格</span></div></div>
  </section>
  <div class="vt-scroll"><table class="rule vt-table"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
  tablesStage.querySelectorAll('[data-vform]').forEach(el => el.addEventListener('click', () => {
    const k = el.dataset.vform;
    if (verbOptions.forms.includes(k)) {
      if (verbOptions.forms.length === 1) return;
      verbOptions.forms = verbOptions.forms.filter(x => x !== k);
    } else verbOptions.forms.push(k);
    sfx.tick();
    saveVerbOptions();
    verbTableNext();
  }));
  tablesStage.querySelectorAll('[data-vclass]').forEach(el => el.addEventListener('click', () => {
    const group = el.dataset.vclass.split(',');
    if (group.every(x => verbOptions.classes.includes(x))) {
      if (verbOptions.classes.length === group.length) return;
      verbOptions.classes = verbOptions.classes.filter(x => !group.includes(x));
    } else verbOptions.classes = [...new Set([...verbOptions.classes, ...group])];
    sfx.tick();
    saveVerbOptions();
    verbTableNext();
  }));
  tablesStage.querySelectorAll('[data-vgap]').forEach(el => el.addEventListener('click', () => {
    verbOptions.gaps = el.dataset.vgap;
    sfx.tick();
    saveVerbOptions();
    verbTableNext();
  }));
  $('vtNew').addEventListener('click', () => {
    sfx.tick();
    verbTableNext();
  });
  $('vtReveal').addEventListener('click', () => {
    sfx.tick();
    verbReveal = true;
    renderVerbTable();
  });
  // 空着离开、空着按回车都等于没答：不判、不记、不亮订正（想看答案走「对答案」）；填了字离开或按回车才判
  tablesStage.querySelectorAll('[data-vcell]').forEach(el => {
    el.addEventListener('compositionstart', () => { el.dataset.composing = '1'; });
    el.addEventListener('compositionend', () => { el.dataset.composing = ''; });
    el.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || el.dataset.composing === '1') return;
      e.preventDefault();
      if (!el.value.trim()) return;
      gradeVerbCell(el);
    });
    el.addEventListener('blur', () => { if (el.value.trim()) gradeVerbCell(el); });
  });
}
function gradeVerbCell(el) {
  if (!el.isConnected) return;
  const i = Number(el.dataset.vcell), n = verbTableNow.forms.length;
  const cell = verbTableNow.rows[Math.floor(i / n)]?.cells[i % n];
  if (!cell) return;
  const value = el.value, ok = Core.checkConj(cell, value);
  verbAttempts.set(i, {value, ok, checked: true});
  const box = el.closest('.vt-cell');
  box.classList.toggle('is-no', !ok && !!value.trim());
  if (!ok && value.trim() && !box.querySelector('.vt-answer')) box.insertAdjacentHTML('beforeend', verbAnswerHTML(cell));
  if (ok) {
    box.querySelector('.vt-answer')?.remove();   // 先答错、再改对：红色的订正拿掉，和重画出来的一样
    const s = document.createElement('span');
    s.className = 'vt-ok';
    s.textContent = value;
    el.replaceWith(s);
  }
  const p = verbProgress(), count = $('vtCount');
  if (count) count.innerHTML = `填了 <b>${p.filled}</b> 格 · 对了 <b>${p.correct}</b> 格`;
}
function renderTables() {
  if (tablesPage === 'list') {
    tablesTitle.textContent = '对照表';
    tablesStage.innerHTML = '<div class="picks two">' +
      '<button class="pick" id="pickVerbTable" type="button"><span class="p-name">动词变化表</span><span class="p-desc">动词变化</span></button>' +
      '<button class="pick" id="pickKanaTable" type="button"><span class="p-name">五十音表</span><span class="p-desc">五十音</span></button>' +
      '</div>';
    tablesStage.querySelector('#pickVerbTable').addEventListener('click', () => {
      sfx.tick();
      tablesPage = 'verb';
      verbTableNext();
    });
    tablesStage.querySelector('#pickKanaTable').addEventListener('click', () => {
      sfx.tick();
      tablesPage = 'kana';
      renewKana();
    });
  } else if (tablesPage === 'verb') renderVerbTable();
  else renderKanaTable();
}
function saveKanaOptions() { try { localStorage.setItem(pKey('kanaTableOptions'), JSON.stringify(kanaOptions)); } catch (e) {} }
function renewKana() {
  kanaSelected = new Set(Core.pickKana(Core.KANA_CELLS, kanaOptions.amount));
  kanaRevealed = new Set();
  kanaAttempts = new Map();
  renderKanaTable();
}
function kanaGlyph(cell) {
  if (kanaOptions.script === 'both') return `<span class="kt-both"><b>${esc(cell.hira)}</b><b>${esc(cell.kata)}</b></span>`;
  return esc(kanaOptions.script === 'kata' ? cell.kata : cell.hira);
}
function kanaProgress() {
  let filled = 0, correct = 0;
  for (const a of kanaAttempts.values()) {
    if (a.value.trim()) filled++;
    if (a.ok) correct++;
  }
  return {filled, correct};
}
function kanaCellHTML(cell, label) {
  if (!cell || cell.empty) return '<span class="kt-empty" aria-hidden="true"></span>';
  const selected = kanaSelected.has(cell.id), a = kanaAttempts.get(cell.id);
  const glyph = `<span class="kt-glyph">${kanaGlyph(cell)}</span>`;
  if (kanaOptions.mode === 'cover' && selected) {
    const open = kanaRevealed.has(cell.id);
    const inner = open ? `${glyph}<span class="kt-romaji">${esc(cell.romaji[0])}</span>` : '<span class="kt-cover" aria-hidden="true"></span>';
    return `<button class="kt-cell" type="button" data-kcover="${esc(cell.id)}" aria-label="${esc(label)}" aria-pressed="${open}">${inner}</button>`;
  }
  if (kanaOptions.mode === 'type' && selected) {
    if (a?.ok) return `<span class="kt-cell">${glyph}<span class="kt-confirm">${esc(a.value)}</span></span>`;
    const input = `<input class="kt-input" data-kinput="${esc(cell.id)}" value="${esc(a?.value || '')}" aria-label="${esc(label)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">`;
    const answer = a?.checked ? `<span class="kt-answer">${esc(cell.romaji.join(' / '))}</span>` : '';
    const state = a?.checked ? 'is-no' : '';
    return `<span class="kt-cell ${state}">${glyph}${input}${answer}</span>`;
  }
  return `<span class="kt-cell">${glyph}<span class="kt-romaji">${esc(cell.romaji[0])}</span></span>`;
}
function kanaGridHTML(title, rows, cols) {
  const heads = cols === 5 ? ['あ段', 'い段', 'う段', 'え段', 'お段'] : ['ゃ', 'ゅ', 'ょ'];
  const head = `<div class="kt-row kt-head" role="row"><span role="columnheader"></span>${heads.map(x => `<span role="columnheader">${x}</span>`).join('')}</div>`;
  const body = rows.map(row => {
    const slots = row.cells.map((c, i) => `<span class="kt-slot" role="cell">${kanaCellHTML(c, `${row.name} ${heads[i] || ''}`)}</span>`).join('');
    return `<div class="kt-row" role="row"><span class="kt-rowname" role="rowheader">${row.name}</span>${slots}</div>`;
  }).join('');
  return `<section class="kt-section"><h2>${title}</h2><div class="kt-grid" style="--cols:${cols}" role="table" aria-label="${title}">${head}${body}</div></section>`;
}
// 一排开关按钮：items 是 [值, 名字]，current 是现在选的那个值
const kanaToggles = (attr, items, current) => items
  .map(([v, n]) => `<button class="btn vt-toggle" data-${attr}="${v}" aria-pressed="${current === v}" type="button">${n}</button>`)
  .join('');
// 「遮多少」那一组：「看」不遮，不出；「遮住」多一个「全部翻开」
function kanaAmountHTML() {
  if (kanaOptions.mode === 'show') return '';
  const amounts = kanaToggles('kamount', [['few', '少'], ['half', '一半'], ['all', '全部']], kanaOptions.amount);
  const openAll = kanaOptions.mode === 'cover' ? '<button class="btn" id="ktOpenAll" type="button">全部翻开</button>' : '';
  return `<div class="kt-control-group"><span class="kt-label">遮多少</span><div class="kt-choice-row">${amounts}<button class="btn" id="ktRenew" type="button">换一批</button>${openAll}</div></div>`;
}
function kanaCountHTML(progress) {
  if (kanaOptions.mode !== 'type') return '';
  return `<span class="vt-readout kt-readout" id="ktCount">打了 <b>${progress.filled}</b> 格 · 对了 <b>${progress.correct}</b> 格</span>`;
}
function renderKanaTable() {
  const progress = kanaProgress(), seion = Core.KANA.seion;
  const scripts = kanaToggles('kscript', [['hira', '平假名'], ['kata', '片假名'], ['both', '两种并排']], kanaOptions.script);
  const modes = kanaToggles('kmode', [['show', '看'], ['cover', '遮住'], ['type', '打罗马字']], kanaOptions.mode);
  tablesTitle.textContent = '五十音表';
  tablesStage.innerHTML = `<section class="kt-tools sub-card"><div class="kt-controls">
    <div class="kt-control-group"><span class="kt-label">假名</span><div class="kt-choice-row">${scripts}</div></div>
    <div class="kt-control-group"><span class="kt-label">用法</span><div class="kt-choice-row">${modes}</div></div>
    ${kanaAmountHTML()}
    ${kanaCountHTML(progress)}
    </div></section>
    ${kanaGridHTML('清音', seion, 5)}${kanaGridHTML('浊音和半浊音', Core.KANA.dakuon, 5)}${kanaGridHTML('拗音', Core.KANA.yoon, 3)}`;
  tablesStage.querySelectorAll('[data-kscript]').forEach(b => b.addEventListener('click', () => {
    kanaOptions.script = b.dataset.kscript;
    saveKanaOptions();
    renderKanaTable();
  }));
  tablesStage.querySelectorAll('[data-kmode]').forEach(b => b.addEventListener('click', () => {
    kanaOptions.mode = b.dataset.kmode;
    saveKanaOptions();
    renewKana();
  }));
  tablesStage.querySelectorAll('[data-kamount]').forEach(b => b.addEventListener('click', () => {
    kanaOptions.amount = b.dataset.kamount;
    saveKanaOptions();
    renewKana();
  }));
  $('ktRenew')?.addEventListener('click', () => {
    sfx.tick();
    renewKana();
  });
  $('ktOpenAll')?.addEventListener('click', () => {
    kanaRevealed = new Set(kanaSelected);
    renderKanaTable();
  });
  tablesStage.querySelectorAll('[data-kcover]').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.kcover;
    if (kanaRevealed.has(id)) kanaRevealed.delete(id);
    else kanaRevealed.add(id);
    renderKanaTable();
    tablesStage.querySelector(`[data-kcover="${CSS.escape(id)}"]`)?.focus();
  }));
  // 空着离开等于没答：不判、不亮答案（按 Tab 走一遍不等于全看了）；填了字离开或按回车才判
  tablesStage.querySelectorAll('[data-kinput]').forEach(inp => {
    inp.addEventListener('compositionstart', () => { inp.dataset.composing = '1'; });
    inp.addEventListener('compositionend', () => { inp.dataset.composing = ''; });
    inp.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || inp.dataset.composing === '1') return;
      e.preventDefault();
      gradeKana(inp);
    });
    inp.addEventListener('blur', () => { if (inp.value.trim()) gradeKana(inp); });
  });
}
function gradeKana(inp) {
  if (!inp.isConnected) return;
  const id = inp.dataset.kinput, cell = Core.KANA_CELLS.find(c => c.id === id);
  if (!cell) return;
  const value = inp.value, ok = Core.checkKana(cell, value);
  kanaAttempts.set(id, {value, ok, checked: true});
  const box = inp.closest('.kt-cell');
  // 空着按回车等于「这一格不知道」：照样判错、亮出答案，格子也变红，和重画出来的一样（空着离开不走到这里，见 blur）
  box.classList.toggle('is-no', !ok);
  if (ok) {
    box.querySelector('.kt-answer')?.remove();   // 先答错、再改对：红色的答案拿掉，和重画出来的一样
    const s = document.createElement('span');
    s.className = 'kt-confirm';
    s.textContent = value;
    inp.replaceWith(s);
  } else if (!box.querySelector('.kt-answer')) {
    const answer = document.createElement('span');
    answer.className = 'kt-answer';
    answer.textContent = cell.romaji.join(' / ');
    box.append(answer);
  }
  const p = kanaProgress(), count = $('ktCount');
  if (count) count.innerHTML = `打了 <b>${p.filled}</b> 格 · 对了 <b>${p.correct}</b> 格`;
}
// mode：'day' 今天的课表；'place' 摸底的一组；'drill' 加练的一组；'custom' 自选练习的一组（就是按他选的范围和技能来的加练，记录同样带 drill: 1）；
// 'focus' 学习页「练这 N 题」的一组（也是加练，记录带 drill: 1）；'focusPick' 专注范围的一组（按这一组开始时的档位逐题决定普通、drill: 1 或 place: 1）；
// 'clinic' 错题诊所的一组（一道一道先看学习页再练，答错不重问，开始问这一道时按 Core.clinicState 定 normal 或 drill: 1）。
// 是不是加练一律问 inDrill()（不含 focusPick 和 clinic）。
// 做一组时 plan 和 sess 换成这一组的，今天课表的留在 dayPlan、daySess。
let mode = 'day', group = null, dayPlan = plan, daySess = null, drillRound = 0, groupFired = false;
let clinicRun = null;   // 错题诊所这一趟：{items, idx, step, curKind, results, done}。step 为真：现在看的学习页是诊所自己打开的那一道
const inDrill = () => mode === 'drill' || mode === 'custom' || mode === 'focus';
// 正在看诊所自己打开的那一道的学习页（或从它点进去的页）：确认键是「练这一道」，返回回主界面。做题时从上一题那一条进的学习页不算，照旧
// 诊所打开那一下的横幅标题。CLINIC_BANNER 是纯文字（自检比它）；CLINIC_BANNER_HTML 是写死的同一句，「错题诊所」包在 .nw 里，窄屏折行只折在冒号后面
// 只有这一个横幅用 tHtml，里面只放写死的字，不拼题库或作答里的内容
const CLINIC_BANNER = '隐藏关卡：错题诊所';
const CLINIC_BANNER_HTML = '隐藏关卡：<span class="nw">错题诊所</span>';
const inClinicStep = () => mode === 'clinic' && !!clinicRun && !clinicRun.done && !!clinicRun.step;
const clinicKind = () => (mode === 'clinic' && clinicRun ? clinicRun.curKind : null);
const focusKind = it => (mode === 'focusPick' && group && group.kinds && it ? group.kinds[it.id] || 'normal' : null);
const inPlanPlace = it => !!(mode === 'day' && it && Array.isArray(dayPlan.probes) && dayPlan.probes.includes(it.id));
// view：现在在哪一屏，'home' 主界面、'steps' 自选练习的三步、'map' 知识点地图、'play' 做题页
let autoAdv = false;   // 答对以后正在等自动跳到下一题
let itemById = new Map();
let cur = null, locked = false, advT = 0, lastPhase = null, summaryFired = false, view = 'home', wrongN = 0, ready = false;
let dkArmed = false;   // 输入题空着按了一次回车，等着再按一次算不知道
function disarmDk() { dkArmed = false; dkHint.hidden = true; }
// 差一点，再打一次（CYR-81，engine.nearRetry 开着时）：输入题只差清浊音、促音、长音时，第一次提交不存、不判错，留着字让他当场再打一次。
// 一道题只给一次，记在 cur.near 上；提示出来后原样再交（统一写法后一样）的不算第二次，记在 cur.nearGiven 上；换题、离开做题页、在输入框里按 Esc、过了半夜，提示清掉、次数重新算（这一下当作没答过，什么都不存）。
// 提示在这里建，不改 index.html；放在「不知道」那一行的左边，和「再按一次回车算不知道」同一个位置
const nearHint = document.createElement('span');
nearHint.className = 'near-hint'; nearHint.lang = 'zh-Hans'; nearHint.hidden = true; nearHint.setAttribute('role', 'status');
nearHint.textContent = '差一点，再打一次';
dkRow.prepend(nearHint);
function clearNear() { nearHint.hidden = true; inBox.classList.remove('near'); if (cur) { cur.near = false; cur.nearDay = ''; cur.nearGiven = ''; } }
// 判分的附加规则：engine.kanjiOk 开着时，打出题目自己 word 的汉字写法也算对。关着时不传参数，Core.checkAnswer 和原来一模一样
const judgeOpts = () => (Core.kanjiOkOn(cfg && cfg.engine) ? {kanjiOk: true} : undefined);
const pending = []; let flushing = false;
let dayOver = false;   // 过了半夜答了一题、等着重载（answerAfterMidnight）
// 今天能做多少分钟（2026-11-24 换掉「只做 15 分钟」）：0 是「全部」，课表和以前一模一样；别的数交给 Core.buildPlan 按时间分配。
// 存在这台设备的 localStorage（dayMin：{d 哪一天, m 几分钟}），只管那一天：第二天回到「全部」。读不到就当「全部」
const TIME_OPTS = [15, 30, 45, 60, 0];
let dayMin = 0;

// 内容检查（Core.validateContent）只报错、不剔题，所以出题时会出事的这里拦下：skill、mode、type 不在名单里，听力题没有要念的字或原文
const USE_SKILL = ['vocab', 'grammar', 'listening'], USE_MODE = ['recog', 'prod'], USE_TYPE = ['choice', 'input'];
function usable(it, ids) {
  return it && typeof it.id === 'string' && Array.isArray(it.points) && it.points.length && it.points.every(p => ids.has(p)) &&
    typeof it.q === 'string' && typeof it.answer === 'string' &&
    USE_SKILL.includes(it.skill) && USE_MODE.includes(it.mode) && USE_TYPE.includes(it.type) &&
    (it.skill !== 'listening' || (typeof it.audio === 'string' && typeof it.script === 'string')) &&
    ((it.type === 'choice' && Array.isArray(it.options) && it.options.includes(it.answer)) ||
     (it.type === 'input' && Array.isArray(it.accept) && it.accept.length));
}
const pool = () => content.items.filter(i => i.skill !== 'listening' || canHear(i));   // 出不了声的听力题不排：没有日语语音、也没有录好的配音
// 服务不认得 place 时，课表里不出摸底阶段（当作 placePerDay 没开），免得旧服务把 place 字段丢掉
function planCfg() {
  return Core.placePerDayOf(cfg.engine) > 0 && !accepts.has('place')
    ? Object.assign({}, cfg, {engine: Object.assign({}, cfg.engine, {placePerDay: 0})})
    : cfg;
}
function clinicNow() {
  if (!accepts.has('drill') || !Core.clinicOf(cfg && cfg.engine)) {
    return {n: 0, wrongs: 0, open: false, openedAt: null, items: [], kinds: {}};
  }
  return Core.clinicState(pool(), log, today, cfg);
}
function clinicSess() {
  const r = clinicRun;
  if (!r) return {phases: [], cur: -1, total: 0, cleared: 0, combo: 0, answered: 0, distinct: 0, firstOk: 0, wrongItems: [], done: false};
  let combo = 0; for (let i = r.results.length - 1; i >= 0 && r.results[i].ok; i--) combo++;
  const firstOk = r.results.filter(x => x.ok).length;
  const queue = r.done || !r.items[r.idx] ? [] : [r.items[r.idx]];
  return {
    phases: [{key: 'clinic', name: '错题诊所', total: r.items.length, cleared: r.results.length, queue}],
    cur: queue.length ? 0 : -1,
    total: r.items.length, cleared: r.results.length, combo,
    answered: r.results.length, distinct: r.results.length, firstOk,
    wrongItems: r.results.filter(x => !x.ok).map(x => x.id),
    done: r.items.length > 0 && r.done,
  };
}
function recompute() {
  // 加练记录算不算进排程由 engine.drill 定；摸底的规则要题库，只在 engine.placement 开着时才起作用。没配置时和以前一样
  const pcfg = planCfg();
  state = Core.replay(log, undefined, cfg.engine, content.items);
  stats = Core.pointStats(content.points, content.items, state, today);
  dayPlan = Core.buildPlan(pool(), pickRecs, today, pcfg, extra, dayMin);   // 挑题：不看今天晚到的；dayMin 是 0 时和不给一样
  daySess = Core.sessionState(dayPlan, log, today, pcfg.engine);   // 课表外的摸底和加练记录不算进今天课表的进度
  if (mode === 'place') { plan = group; sess = Core.placeState(group, log, today); }
  else if (mode === 'focusPick') { plan = group; sess = Core.focusState(group, log, today); }
  else if (mode === 'clinic' && clinicRun) { plan = group; sess = clinicSess(); }
  else if (inDrill()) { plan = group; sess = Core.drillState(group, log, today); }
  else { plan = dayPlan; sess = daySess; }
}
// 入口上的数：还剩几个词没摸底、加练凑得出几题。加练要把整份记录过几遍，记录条数没变就用上一次的结果
let drillMemo = {n: -1, plans: new Map()};
function drillPlan(round) {
  if (drillMemo.n !== log.length) drillMemo = {n: log.length, plans: new Map()};
  if (!drillMemo.plans.has(round)) drillMemo.plans.set(round, Core.buildDrill(pool(), pickRecs, today, cfg, {round}));
  return drillMemo.plans.get(round);
}
// 下一组加练：从现在这一组往后找，第一组今天还有没做完的题。挑题不看今天加练的记录，所以做完的组还会挑出同样的题，要跳过。
// 返回 {round, plan, left 还没做的题数}，没有就是 null。
function nextDrill() {
  if (!accepts.has('drill')) return null;   // 同上：旧服务不认得 drill 就不给加练
  for (let r = drillRound; r < drillRound + 4; r++) {
    const pl = drillPlan(r); if (!pl.total) return null;
    const left = Core.drillState(pl, log, today).phases.reduce((n, p) => n + p.queue.length, 0);
    if (left) return {round: r, plan: pl, left};
  }
  return null;
}
// 服务认得 place 才给摸底：没重启的旧服务会把这个字段丢掉，存下来的就成了普通作答，以后补不回来；摸底并进课表（placePerDay）后主界面不再单独留摸底入口
function placeLeft() { return Core.placeOn(cfg.engine) && !Core.placePerDayOf(cfg.engine) && accepts.has('place') ? Core.buildPlacement(pool(), pickRecs, today, cfg).left : 0; }
// 加练和自选练习只在今天课表一题都没答时和做完以后给（做到一半答错的题还排在今天的队尾，不该先拿去加练）
const drillOpen = () => daySess.answered === 0 || daySess.done || !dayPlan.total;

/* ---------- 自选练习：按他选的范围和技能来的加练；另含专注范围（开关 engine.focusPick） ----------
   原有三项只从学过的题里出，作答带 drill: 1；专注范围（focus）按四档挑题，逐题决定普通、drill: 1 或 place: 1，挑题在 Core.buildFocus。 */
const SCOPES = {weak: {name: '弱项', desc: '答错过、还没稳住的题'}, week: {name: '本周课堂', desc: '这周课上讲到的知识点'}, all: {name: '全部', desc: '学过的所有题'}, focus: {name: '专注范围', desc: '自己挑课、级别或知识点'}};
const SKILL_OPTS = [{v: 'vocab', name: '单词', desc: '读音、意思、写法'}, {v: 'grammar', name: '文法', desc: '助词、活用、句型'}, {v: 'listening', name: '听力', desc: '听一句，选意思'}];
const LEN_OPTS = [{v: '10', name: '10 题'}, {v: '20', name: '20 题'}, {v: '5m', name: '5 分钟'}];
const SKILL_NAME = {vocab: '单词', grammar: '文法', listening: '听力'};
let sel = {scope: 'weak', skill: 'vocab', len: '10'}, selSaved = false;   // 第一次的默认；之后停在上次选的（按档案存在这个浏览器里）
let customScopeFallback = null;   // 半程课表时临时选中的专注范围；离开自选流程后还原用户保存的范围
// 专注范围上次勾了什么，按档案存在这个浏览器的 localStorage（focusSel）；题库里已经没有的知识点自动去掉
let focusSel = {lessons: [], levels: [], groups: [], points: []};
const normFocusSel = x => ({
  lessons: Array.isArray(x && x.lessons) ? [...new Set(x.lessons.filter(v => typeof v === 'string'))] : [],
  levels: Array.isArray(x && x.levels) ? [...new Set(x.levels.filter(v => typeof v === 'string'))] : [],
  groups: Array.isArray(x && x.groups) ? [...new Set(x.groups.filter(v => typeof v === 'string'))] : [],
  points: Array.isArray(x && x.points) ? [...new Set(x.points.filter(v => typeof v === 'string'))] : [],
});
const saveFocusSel = () => { try { localStorage.setItem(pKey('focusSel'), JSON.stringify(focusSel)); } catch (e) {} };
function loadProfilePrefs() {
  kanaOptions = getKanaOptions();
  verbOptions = getVerbOptions();
  sel = {scope: 'weak', skill: 'vocab', len: '10'}; selSaved = false;
  try { const x = JSON.parse(localStorage.getItem(pKey('customSel')) || 'null'); if (x && SCOPES[x.scope] && SKILL_NAME[x.skill] && LEN_OPTS.some(o => o.v === x.len)) { sel = x; selSaved = true; } } catch (e) {}
  focusSel = {lessons: [], levels: [], groups: [], points: []};
  try { const x = JSON.parse(localStorage.getItem(pKey('focusSel')) || 'null'); if (x && typeof x === 'object') focusSel = normFocusSel(x); } catch (e) {}
  extra = 0; dayMin = 0; drillRound = 0;
  try { const x = JSON.parse(sessionStorage.getItem(pKey('extra')) || 'null'); if (x && x.d === today) extra = x.n | 0; } catch (e) {}
  try { const x = JSON.parse(localStorage.getItem(pKey('dayMin')) || 'null'); if (x && x.d === today && TIME_OPTS.includes(x.m)) dayMin = x.m; } catch (e) {}
  try { const x = JSON.parse(sessionStorage.getItem(pKey('drill')) || 'null'); if (x && x.d === today) drillRound = x.n | 0; } catch (e) {}
}
let focusExpanded = new Set(), lastFocusRun = null, focusCatMemo = {items: null, cat: null}, focusPlanMemo = {records: null, items: null, engine: null, today: null, length: -1, lastT: null, lastItem: null, lastOk: null, table: new Map()};
const focusOn = () => Core.focusPickOn(cfg && cfg.engine);
function focusCat() {
  if (focusCatMemo.items !== content.items) focusCatMemo = {items: content.items, cat: Core.focusCatalog(content.points, content.items)};
  return focusCatMemo.cat;
}
function cleanFocusSel(fs = focusSel) {
  const cat = focusCat();
  const lSet = new Set(cat.lessons.map(l => l.name));
  const vSet = new Set(cat.levels.map(l => l.name));
  const gSet = new Set(cat.groups.map(g => g.name));
  const pSet = new Set(cat.pointIds);
  fs.lessons = fs.lessons.filter(x => lSet.has(x));
  fs.levels = fs.levels.filter(x => vSet.has(x));
  fs.groups = fs.groups.filter(x => gSet.has(x));
  const gChecked = new Set(fs.groups);
  const ptGrp = new Map();
  for (const g of cat.groups) for (const p of g.points) ptGrp.set(p.id, g.name);
  fs.points = fs.points.filter(id => pSet.has(id) && !gChecked.has(ptGrp.get(id)));
  return fs;
}
function focusPointIds(fs = focusSel) {
  const cat = focusCat(), out = new Set();
  const lSet = new Set(fs.lessons), vSet = new Set(fs.levels), gSet = new Set(fs.groups), pSet = new Set(cat.pointIds);
  for (const l of cat.lessons) if (lSet.has(l.name)) for (const id of l.points) out.add(id);
  for (const l of cat.levels) if (vSet.has(l.name)) for (const id of l.points) out.add(id);
  for (const g of cat.groups) if (gSet.has(g.name)) for (const p of g.points) out.add(p.id);
  for (const id of fs.points) if (pSet.has(id)) out.add(id);
  return [...out];
}
const focusCountOf = pts => (pts && pts.length ? Core.buildFocus(pool(), pickRecs, today, cfg, {points: pts, size: Infinity}).total : 0);
const focusAllCount = () => focusCountOf(focusCat().pointIds);
const focusScopeReady = () => focusOn() && accepts.has('drill') && (!Core.placeOn(cfg.engine) || accepts.has('place')) && focusAllCount() > 0;
function focusPlanFor(fs = focusSel, len = sel.len) {
  const pts = focusPointIds(fs);
  const parsed = parseLen(len, sel.skill);
  const last = pickRecs[pickRecs.length - 1];
  if (focusPlanMemo.records !== pickRecs || focusPlanMemo.items !== content.items || focusPlanMemo.engine !== cfg.engine || focusPlanMemo.today !== today ||
      focusPlanMemo.length !== pickRecs.length || focusPlanMemo.lastT !== (last && last.t) || focusPlanMemo.lastItem !== (last && last.item) || focusPlanMemo.lastOk !== (last && last.ok))
    focusPlanMemo = {records: pickRecs, items: content.items, engine: cfg.engine, today, length: pickRecs.length, lastT: last && last.t, lastItem: last && last.item, lastOk: last && last.ok, table: new Map()};
  // pool() 跟着 canHear 变（日语语音晚到、录音登记表变了），键里带一个便宜的记号：题数加头尾两道的 id
  const items = pool(), mark = `${items.length}:${items.length ? items[0].id : ''}:${items.length ? items[items.length - 1].id : ''}`;
  const key = `${pts.slice().sort().join(',')}|${len}|${mark}`;
  if (focusPlanMemo.table.has(key)) return focusPlanMemo.table.get(key);
  const value = Core.buildFocus(items, pickRecs, today, cfg, {points: pts, ...(parsed.minutes ? {minutes: parsed.minutes} : {size: parsed.size})});
  focusPlanMemo.table.set(key, value);
  return value;
}
function focusScopeLabel(fs = focusSel) {
  const cat = focusCat(), labels = [];
  const lSet = new Set(fs.lessons), vSet = new Set(fs.levels), gSet = new Set(fs.groups), pSet = new Set(fs.points);
  for (const l of cat.lessons) if (lSet.has(l.name)) labels.push(l.name);
  for (const l of cat.levels) if (vSet.has(l.name)) labels.push(l.name);
  for (const g of cat.groups) {
    if (gSet.has(g.name)) labels.push(g.name);
    else for (const p of g.points) if (pSet.has(p.id)) labels.push(p.name);
  }
  if (!labels.length) return '';
  return labels.length === 1 ? labels[0] : `${labels[0]} 等 ${labels.length} 项`;
}
// 每个范围里每种技能有几道能练的题。和真正开始时挑题用的是同一个函数；记录条数没变就用上一次的结果
let poolMemo = {n: -1, by: {}};
function scopePool(scope) {
  if (poolMemo.n !== log.length) poolMemo = {n: log.length, by: {}};
  if (!poolMemo.by[scope]) {
    const c = {vocab: 0, grammar: 0, listening: 0, total: 0};
    c.ids = new Set();
    for (const it of Core.buildDrill(pool(), pickRecs, today, cfg, {scope, size: Infinity}).phases.flatMap(p => p.items)) { c[it.skill]++; c.total++; c.ids.add(it.id); }
    poolMemo.by[scope] = c;
  }
  return poolMemo.by[scope];
}
const drillScopeKeys = () => ['weak'].concat(Core.activeLessons(cfg.engine, today).size ? ['week'] : [], ['all']);   // 本周课堂只在有正在生效的课时出现
const scopeKeys = () => drillScopeKeys().concat(focusOn() ? ['focus'] : []);
const isFocusSel = (s = sel) => s.scope === 'focus' && focusOn();
const poolOf = (scope, skill) => scopePool(scope)[skill];
function parseLen(len, skill) { return len === '5m' ? {minutes: 5, size: Core.itemsIn(5, skill)} : {minutes: 0, size: +len || 10}; }
const wantOf = s => parseLen(s.len, s.skill).size;   // 这个长度要几题
const short = s => (isFocusSel(s) ? focusPlanFor(focusSel, s.len).short : poolOf(s.scope, s.skill) < wantOf(s));                    // 这个范围里的题不够
const customTotal = (s = sel) => (isFocusSel(s) ? focusPlanFor(focusSel, s.len).total : Math.min(wantOf(s), poolOf(s.scope, s.skill)));
const byTime = s => s.len === '5m' && !short(s) && (!isFocusSel(s) || customTotal(s) > 0);      // 专注范围需有题；旧范围保持原规则
const lenText = (s = sel) => {
  if (isFocusSel(s) && !customTotal(s)) return (LEN_OPTS.find(o => o.v === s.len) || LEN_OPTS[0]).name;
  return byTime(s) ? '5 分钟' : `${customTotal(s)} 题`;
};
const minText = (s = sel) => {
  if (isFocusSel(s)) {
    const fp = focusPlanFor(focusSel, s.len);
    if (!fp.total) return '一共 0 题';
    return byTime(s) ? `约 ${fp.total} 题` : `约 ${Core.minutesFor(fp.phases.flatMap(p => p.items))} 分钟`;
  }
  return byTime(s) ? `约 ${customTotal(s)} 题` : `约 ${Core.minutesOf(customTotal(s), s.skill)} 分钟`;
};
const selText = (s = sel) => {
  if (isFocusSel(s)) {
    const lb = focusScopeLabel();
    return lb ? `专注范围 · ${lb} · ${lenText(s)}` : `专注范围 · ${lenText(s)}`;
  }
  return `${SCOPES[s.scope].name} · ${SKILL_NAME[s.skill]} · ${lenText(s)}`;
};
// 选的东西在这个范围里没题了（比如上次选的听力，今天弱项里没有听力题），换成第一个有题的
// 换过了就不再是上次存的那一个：主界面不写「上次」
function fixSel() {
  const before = JSON.stringify(sel);
  fixSel0();
  if (JSON.stringify(sel) !== before) selSaved = false;
}
function fixSel0() {
  if (focusOn()) cleanFocusSel();
  const ks = scopeKeys();
  const avail = k => (focusOn()
    ? (k === 'focus' ? (focusScopeReady() ? focusAllCount() : 0) : scopePool(k).total)
    : scopePool(k).total);
  if (!ks.includes(sel.scope) || !avail(sel.scope)) sel.scope = ks.find(k => avail(k) > 0) || ks[0];
  if (sel.scope !== 'focus' && !poolOf(sel.scope, sel.skill)) sel.skill = (SKILL_OPTS.find(o => poolOf(sel.scope, o.v)) || SKILL_OPTS[0]).v;
}
const drillPartOpen = () => accepts.has('drill') && drillOpen() && drillScopeKeys().some(k => scopePool(k).total > 0);   // 旧服务不认得 drill，会把字段丢掉
const customOpen = () => drillPartOpen() || focusScopeReady();
const customPlan = s => Core.buildDrill(pool(), pickRecs, today, cfg, {scope: s.scope, skill: s.skill, size: customTotal(s)});

/* ---------- 开始一组：今天的课表、摸底、加练、自选练习都先放启动画面 ---------- */
// 过了半夜，重新出今天的课表。还有没存上的作答（或过了半夜答的那一题正等着存）时只拦住、不重载：重载会把它们丢掉，存上以后再重载
const midnight = () => {
  if (dayOver && midSeen) midSeen();   // 过了半夜答的那一题还等着他看：他已经离开那一题、要开始别的了，存上就重载
  if (dayOver || pending.length) { if (Core.localDay(new Date()) !== today || dayOver) { showAlert('过了半夜。还有作答没存上，存上以后换成今天的课表。'); if (!afterFlush) afterFlush = () => { if (!pending.length) location.reload(); }; return true; } return false; }
  if (Core.localDay(new Date()) !== today) { location.reload(); return true; }
  return false;
};
const queueOf = s => s.phases.flatMap(p => p.queue);
function startDay() {
  if (!ready || midnight() || !content.items.length) return;
  let title = '今天的课表';
  if (daySess.done || !dayPlan.total) {   // 做完以后：再来一组新题，算在今日进度里
    if (dayPlan.moreNew <= 0) return;
    extra += cfg.newPerDay; summaryFired = false; title = '再来一组';
    try { sessionStorage.setItem(pKey('extra'), JSON.stringify({d: today, n: extra})); } catch (e) {}
  }
  mode = 'day'; group = null; clinicRun = null; lastPhase = null;
  recompute();
  if (!plan.total) return;
  const q = queueOf(sess);
  const rv = sess.phases.filter(p => p.key === 'review' || p.key === 'rescue').reduce((n, p) => n + p.queue.length, 0);
  const plN = sess.phases.filter(p => p.key === 'place').reduce((n, p) => n + p.queue.length, 0);
  const fresh = q.length - rv - plN;
  const nums = sess.answered === 0 ? [[fresh, '新题'], [rv, '复习']].concat(plN ? [[plN, '摸底']] : []) : [[q.length, '题还没做']];
  nums.push([Core.minutesFor(q), '分钟左右']);
  const l = sess.answered === 0 && title === '今天的课表' ? pickLine('start', LINES.start) : null;
  startPlay({title, nums, chips: sess.phases.filter(p => p.queue.length).map(p => ({key: p.key, name: p.name, n: p.queue.length})),
             banner: l && {t: l.t, ja: l.ja, zh: l.zh, acc: 'hot', tag: today}});
}
function startGroup(kind) {
  if (!ready || midnight()) return;
  let g, title, nums, chips, line;
  if (kind === 'drill') {
    const dr = nextDrill(); if (!dr) return;
    drillRound = dr.round; g = dr.plan;
    try { sessionStorage.setItem(pKey('drill'), JSON.stringify({d: today, n: drillRound})); } catch (e) {}
  } else if (kind === 'custom') {
    if (!drillPartOpen()) return;
    g = customPlan(sel);
    try { localStorage.setItem(pKey('customSel'), JSON.stringify(sel)); selSaved = true; } catch (e) {}
  } else if (kind === 'focusPick') {
    if (!focusScopeReady()) return;
    cleanFocusSel();
    const run = mode === 'focusPick' && lastFocusRun ? lastFocusRun : {sel: normFocusSel(focusSel), len: sel.len, label: focusScopeLabel()};
    g = focusPlanFor(run.sel, run.len);
    if (!g || !g.total) return;
    lastFocusRun = run;
    if (customScopeFallback === null) {
      try { localStorage.setItem(pKey('customSel'), JSON.stringify(sel)); selSaved = true; } catch (e) {}
    }
    saveFocusSel();
  } else g = Core.buildPlacement(pool(), pickRecs, today, cfg);
  if (!g || !g.total) return;
  group = g; mode = kind; clinicRun = null; lastPhase = null; groupFired = false;
  recompute();
  const q = queueOf(sess); if (!q.length) { mode = 'day'; group = null; recompute(); return; }
  if (kind === 'custom') {
    const s = {...sel}, n = q.length;
    title = '自选练习';
    nums = byTime(s) && n === g.total ? [[5, '分钟'], [n, '题左右']] : [[n, '题'], [Core.minutesFor(q), '分钟左右']];
    chips = [{name: SCOPES[s.scope].name}, {key: s.skill, name: SKILL_NAME[s.skill], n}];
    line = s.scope === 'weak' ? pickLine('group.drill', LINES.group.drill) : pickLine('group.custom', LINES.start);   // 全部、本周课堂不是练弱项，用开局那几句
  } else if (kind === 'focusPick') {
    const run = lastFocusRun, n = q.length;
    const isByTime = run && run.len === '5m' && !g.short && n === g.total;
    title = '专注范围';
    nums = isByTime ? [[5, '分钟'], [n, '题左右']] : [[n, '题'], [Core.minutesFor(q), '分钟左右']];
    chips = (run && run.label ? [{name: run.label}] : []).concat(g.phases.map(p => ({key: p.key, name: p.name, n: p.items.length})));
    line = pickLine('group.custom', LINES.start);
  } else {
    const isPlace = kind === 'place';
    title = isPlace ? '摸底' : '加练';
    nums = [[q.length, isPlace ? '个词' : '题'], [Core.minutesFor(q), '分钟左右']];
    chips = isPlace ? [{key: 'place', name: '摸底', n: q.length}] : SKILL_OPTS.map(o => ({key: o.v, name: o.name, n: q.filter(i => i.skill === o.v).length})).filter(c => c.n);
    line = pickLine(`group.${kind}`, LINES.group[kind]);
  }
  startPlay({title, nums, chips, banner: {t: kind === 'custom' ? '自选练习' : kind === 'focusPick' ? '专注范围' : line.t, ja: line.ja, zh: line.zh, acc: 'hot', tag: `${q.length} 题`, short: true}});
}
// 错题诊所：先进第一道题所属的学习页（该题置顶），点「练这一道」时现算到期记法并只问这一道
function startClinic() {
  if (!ready || midnight() || launching) return;
  const cs = clinicNow();
  if (!cs.open || !cs.items.length) return;
  clearTimeout(advT); autoAdv = false; pendAdv = false; hush(); stopAnnounce(); skipBanner(); stopCount(); disarmDk();
  const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur();
  mode = 'clinic';
  clinicRun = {items: cs.items.slice(), idx: 0, step: true, curKind: null, results: [], done: false};
  group = {phases: [{key: 'clinic', name: '错题诊所', items: clinicRun.items.slice()}], total: clinicRun.items.length};
  lastPhase = null; groupFired = false; cur = null; locked = false;
  recompute();
  const first = clinicRun.items[0];
  openPage(pageOf(first), {id: first.id});   // 置顶这一道。openPage 自己记下从哪一屏进来（主界面或结算）
}
function startClinicItem() {
  if (!ready || midnight() || !inClinicStep()) return;
  const it = clinicRun.items[clinicRun.idx];
  if (!it) return;
  recompute();
  // 到期判断在开始问这道题时现算（Core.clinicState 的 kinds），不在点入口时一次定死。
  // 这一道已经不在 kinds 里（理论上走不到：诊所这一趟里别的地方答不了题）时，用同一个判法现算
  const csNow = clinicNow();
  const answeredIt = log.some(r => r.d === today && r.item === it.id);
  const s = state.get(it.id);
  clinicRun.curKind = csNow.kinds[it.id] || (!answeredIt && (!s || (s.due && s.due <= today)) ? 'normal' : 'drill');
  clinicRun.step = false;
  navSeq++; clearTimeout(navT);
  clearTimeout(advT); autoAdv = false; pendAdv = false; hush(); stopAnnounce(); skipBanner(); stopCount(); disarmDk();
  const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur();
  learnStack = [];
  sfx.tick();
  view = 'play'; chrome(); showView('play');
  phaseKey = '';
  hideDelta(dDone); hideDelta(dCombo);
  lastAns = prevRec = null; clearSub();
  renderTop(); showCurrent();
}
// 做到一半回主界面：作答都已经存了，进度不丢；再进来时今天的课表接着做，摸底、加练接着那一组，自选练习挑没做过的，错题诊所跳过已做过的
function goHome() {
  if (dayOver && midSeen) midSeen();   // 过了半夜答的那一题：没按「下一题」直接回主界面，也算看过了，存上就重载
  clearTimeout(advT); hush(); stopAnnounce(); skipBanner(); stopCount(); disarmDk();
  clearTimeout(voiceT); voiceT = 0; voice.classList.remove('on');   // 声音已经停了，音柱别带进下一组
  if (mode !== 'day') { mode = 'day'; group = null; clinicRun = null; recompute(); }
  cur = null; locked = false; lastPhase = null;
  nav('home', {dir: -1});
}
// 提示条分两段拼：存作答的情况（没存上的、被拒收的）在前，别的提示在后。别的提示换掉时，存作答那一段和重试键不跟着没；
// 重试键只看还有没有没存上的。
let alertInfo = '', saveFailMsg = '';
const rejected = [];   // 服务回 400 拒收的作答：{rec, why}。不再重试，只在提示里写明
function renderAlert() {
  const parts = [];
  if (pending.length && saveFailMsg) parts.push(saveFailMsg);
  if (rejected.length) {
    const whys = [...new Set(rejected.map(x => x.why).filter(Boolean))].slice(0, 2);
    parts.push(`有 ${rejected.length} 条作答被服务拒收，没有存进文件${whys.length ? `（服务说：${whys.join('；')}）` : ''}。`);
  }
  if (alertInfo) parts.push(alertInfo);
  alertText.textContent = parts.join(' ');
  alertBtn.hidden = !(pending.length && saveFailMsg);
  alertEl.hidden = !parts.length;
}
function showAlert(text) { alertInfo = text; renderAlert(); }
const SAVE_WAIT = 10000;   // 存一条作答最多等 10 秒，没有回应算失败、留在队里
// POST 一份 JSON，超时算失败。手机版的 fetch 是 phone.js 包的、不理 signal，所以另用定时器兜着
async function postJson(url, obj, tok = openToken) {
  if (profileInvalidated || reloading) throw Object.assign(new Error('invalidated'), {invalidated: true});
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = 0;
  const late = new Promise((_, rej) => { timer = setTimeout(() => { if (ac) ac.abort(); rej(Object.assign(new Error('timeout'), {timeout: true})); }, SAVE_WAIT); });
  try {
    return await Promise.race([fetch(url, {method: 'POST', headers: profileHeaders(tok), body: JSON.stringify(obj), signal: ac ? ac.signal : undefined}), late]);
  } finally { clearTimeout(timer); }
}
async function errorOf(r) { try { const j = await r.json(); return j && typeof j.error === 'string' ? j.error.slice(0, 200) : ''; } catch (e) { return ''; } }
async function jsonOf(r) { try { return await r.json(); } catch (e) { return null; } }
let flushP = null, afterFlush = null;   // afterFlush：队列停下来以后要做的事（过了半夜等这一题存上再重载）
function flush() {
  if (!flushP) flushP = runFlush().finally(() => { flushP = null; if (afterFlush && !profileInvalidated && !reloading) afterFlush(); });
  return flushP;
}
function clearStashedRec(rec) {
  if (!curProfile || !stashedKeys.size || !rec) return;
  const k = ProfileCore.recKey(rec);
  if (!stashedKeys.has(k)) return;
  const res = ProfileCore.pruneStash(curProfile.id, [k], safeLS());
  if (res.ok) stashedKeys.delete(k);
}
function removePendingItem(item) {
  if (pending[0] === item) pending.shift();
  else { const idx = pending.indexOf(item); if (idx >= 0) pending.splice(idx, 1); }
}
async function runFlush() {
  flushing = true;
  while (pending.length) {
    if (profileInvalidated || reloading) { flushing = false; return; }
    const reqTok = openToken;
    const item = pending[0];
    let r, cause = '';
    try { r = await postJson('/api/review', item, reqTok); }
    catch (e) {
      if (profileInvalidated || reloading || (e && e.invalidated)) { flushing = false; return; }
      cause = e && e.timeout ? `等了 ${SAVE_WAIT / 1000} 秒没有回应。` : '';
    }
    if (profileInvalidated || reloading || reqTok !== openToken) { flushing = false; return; }
    if (r && (r.status === 409 || r.status === 503)) {
      const j = await jsonOf(r);
      if (profileInvalidated || reloading || reqTok !== openToken) { flushing = false; return; }
      if (ProfileCore.isInvalidation(r.status, j)) { flushing = false; invalidateProfile(j); return; }
      r = {ok: false, status: r.status, json: async () => j};
    }
    if (r && r.status === 400) {   // 这条记录被拒收：拿出来，后面的照常存
      removePendingItem(item);
      clearStashedRec(item);
      rejected.push({rec: item, why: await errorOf(r)});
      continue;
    }
    if (r && r.ok) { removePendingItem(item); clearStashedRec(item); continue; }
    if (r) { const why = await errorOf(r); cause = `服务回了 ${r.status}${why ? `：${why}` : ''}。`; }
    saveFailMsg = `${cause}有 ${pending.length} 条作答还没存进文件。本地服务可能已经关了，请重新双击「启动.bat」，再点重试。`;
    flushing = false; renderAlert(); return;
  }
  saveFailMsg = ''; flushing = false; renderAlert();
}
function save(rec) { if (profileInvalidated || reloading) return; pending.push(rec); flush(); }
addEventListener('beforeunload', e => { if (pending.length) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- 顶栏和阶段条 ---------- */
function renderTop(live) {   // live：这次变化是刚答的一题引起的，数字滚动；打开页面、加练时直接写上
  const set = live ? setNum : put;
  $('kDone').textContent = mode === 'day' ? '今日进度' : '这一组';   // 做摸底、加练时顶上显示这一组的进度
  $('kDoneS').textContent = mode === 'day' ? '今日' : '这一组';     // 手机宽度（版面乙）用的短标签
  set(nDone, sess.cleared); put(nTotal, sess.total);
  barDone.style.transform = `scaleX(${sess.total ? sess.cleared / sess.total : 0})`;
  set(nCombo, sess.combo); vCombo.classList.toggle('lit', sess.combo > 0);
  vStreak.textContent = Core.streak(log, today);
  vDays.textContent = Math.max(0, Core.dayDiff(today, cfg.examDate));
  kDays.textContent = cfg.examDateTentative ? '距离考试（暂定）' : '距离考试';
  renderPCard();   // 答完那一题（answer 里先 locked 再调这里）知识点卡换成答完的样子，等级和进度也跟着更新
}
/* 做题页的知识点卡（2026-12-05 版面 7a、乙）：这道题属于哪个知识点，分组名、等级、进度。
   答之前不剧透：只写分组名、等级、级别和进度，不写读音、意思、答案，也不出去学习页的链接（学习页的名字可能就是答案）。
   答完（locked）多一块：单词写读法和意思，别的写知识点名；再出「学「…」」，和「上一题」走同一个 openPage，带着这一题的作答置顶。 */
const pCardEl = $('pCard');
function renderPCard() {
  const it = cur && cur.item, p = it && pointById.get(it.points[0]);
  if (!p) { pCardEl.hidden = true; pCardEl.innerHTML = ''; return; }
  const s = stats.get(p.id), lv = s ? s.level : 1, pg = pageOf(it), word = pg.kind === 'w', done = locked;
  let note = '';
  if (done && word) {
    const f = wordFacts(pg.id);
    note = `<b lang="ja">${esc(pg.id)}${f.read ? `（${esc(f.read)}）` : ''}</b>${f.mean ? `<span class="k" lang="zh-Hans">${esc(f.mean)}</span>` : ''}`;
  } else if (done) note = `<b lang="zh-Hans">${esc(p.name)}</b>`;
  pCardEl.innerHTML = `<div class="pk-hd"><span class="pk-lv lv${lv}">L${lv}</span><span class="k">${word ? '当前单词' : '当前知识点'}</span><span class="read">${esc(p.level || '')}</span></div>
    <strong class="pk-t">${esc(p.group || p.name)}</strong>
    <i class="pk-bar"><b style="transform:scaleX(${s ? Core.levelProgress(s.m) : 0})"></b></i>${note ? `<div class="pk-note">${note}</div>` : ''}${
    // 去学习页的链接答完才出：答前点进去就看得到答案，回来再答照样算第一次答对（2026-12-05 协调者定的）
    done ? `<button class="pk-go" type="button"><span>学「${pageNameHTML(pg)}」</span><span aria-hidden="true">→</span></button>` : ''}`;
  pCardEl.dataset.item = it.id; pCardEl.dataset.done = done ? '1' : '';
  pCardEl.hidden = false;
}
pCardEl.addEventListener('click', e => {
  if (!e.target.closest('.pk-go') || !cur || !locked || cur.item.id !== pCardEl.dataset.item) return;
  openPage(pageOf(cur.item), lastAns && lastAns.id === cur.item.id ? lastAns : undefined);
});
/* 阶段条（2026-11-13 夜里照他画的改成三段）：做完的阶段靠左排，正在做的占中间一段、带「做了几题/共几题」和一条进度，还没到的排在右边。
   每个阶段一个颜色（热身黄、单词粉、文法紫、听力蓝、结算用底色的反色，绿色和橙红留给对错）。
   底色是当前那一格自己的，不再另外放一块色块去对齐：那样错位过两次，盖住了下一个阶段的名字，原因一直没找到。
   换阶段：下一格从右边滑到中间并展开、上一格缩回去滑到左边（450，靠 CSS 过渡），这时只有名字；再写「共 N 题」并弹一下（300 带回弹），停 900；换成进度。 */
const HUE = {first: ['var(--phase-warm)', 'var(--on-phase-warm)'], rescue: ['var(--phase-warm)', 'var(--on-phase-warm)'], review: ['var(--phase-warm)', 'var(--on-phase-warm)'], vocab: ['var(--phase-vocab)', 'var(--on-phase-vocab)'], grammar: ['var(--phase-grammar)', 'var(--on-phase-grammar)'],
             listening: ['var(--phase-listen)', 'var(--on-phase-listen)'], place: ['var(--phase-place)', 'var(--on-phase-place)'], end: ['var(--phase-end)', 'var(--on-phase-end)']};
// 加练（几种题混在一起）没有自己的颜色，用原来的粉色
let phaseKey = '', phaseIdx = -1, annT = [], announcing = false;
const barNames = () => plan.phases.map(p => p.name).concat(plan.total ? ['结算'] : []);
const keyAt = k => (k < sess.phases.length ? sess.phases[k].key : 'end');
const phTotal = k => (k < sess.phases.length ? sess.phases[k].total : 0);
const phDone = k => (k < sess.phases.length ? sess.phases[k].cleared : 0);
function stopAnnounce() { annT.forEach(clearTimeout); annT = []; announcing = false; }
// 当前阶段后面那一格。kind：'progress' 进度、'count' 换阶段时的「共 N 题」
function phChip(li, k, kind) {
  const old = li.querySelector('.pc'); if (old) old.remove();
  const pc = document.createElement('span'), n = document.createElement('b'), rest = document.createElement('span');
  pc.className = 'pc read'; n.className = 'n';
  if (kind === 'count') n.textContent = `共 ${phTotal(k)} 题`;
  else { put(n, phDone(k)); rest.textContent = `/${phTotal(k)}`; }
  pc.append(n, rest); li.append(pc);
  return pc;
}
// 把每一格摆到它那一段里。位置和宽度是算出来写在每一格上的，换阶段时靠 CSS 过渡滑过去。
// 中间一段的位置固定（从条的三成六处起，占两成七，最窄 170）；两边放不下时那一边的格子挤成只剩小菱形
function layBar() {
  const W = phasesEl.clientWidth, lis = [...phasesEl.children]; if (!W || !lis.length || phaseIdx < 0) return;
  const gap = 6, curW = Math.round(Math.min(340, Math.max(170, W * .27))), curX = Math.round(Math.min(W * .36, W - curW));
  const pack = (list, x0, room) => {
    const nat = list.map(li => 43 + 16 * [...(li.firstChild ? li.firstChild.textContent : '')].length);   // 两边的留白、菱形、名字（一个字 16）
    const tight = nat.reduce((a, b) => a + b, 0) + gap * Math.max(0, list.length - 1) > room;
    const w = tight ? Math.max(14, Math.floor((room - gap * Math.max(0, list.length - 1)) / list.length)) : 0;
    let x = x0;
    list.forEach((li, j) => { const ww = tight ? w : nat[j]; li.classList.toggle('tight', tight); li.style.width = `${ww}px`; li.style.transform = `translateX(${x}px)`; x += ww + gap; });
  };
  pack(lis.slice(0, phaseIdx), 0, curX - gap);
  pack(lis.slice(phaseIdx + 1), curX + curW + gap, W - curX - curW - gap);
  const cur = lis[phaseIdx];
  if (cur) { cur.classList.remove('tight'); cur.style.width = `${curW}px`; cur.style.transform = `translateX(${curX}px)`; }
}
// 当前那一格底下的进度条：做了几分之几
function fillBar() {
  const li = phasesEl.children[phaseIdx]; if (!li) return;
  li.style.setProperty('--p', phTotal(phaseIdx) ? Math.min(1, phDone(phaseIdx) / phTotal(phaseIdx)) : 0);
}
function paintHue() {
  const hue = HUE[keyAt(phaseIdx)];
  for (const [k, v] of [['--pc', hue && hue[0]], ['--pon', hue && hue[1]]]) v ? VIEWS.play.style.setProperty(k, v) : VIEWS.play.style.removeProperty(k);
}
function drawBar(bare) {
  const names = barNames();
  [...phasesEl.children].forEach((li, k) => {
    li.classList.toggle('done', k < phaseIdx); li.classList.toggle('cur', k === phaseIdx);
    li.innerHTML = `<span class="nm">${esc(names[k])}</span>`;
    if (!bare && k === phaseIdx && phTotal(k)) phChip(li, k, 'progress');
  });
  paintHue(); fillBar(); layBar();
}
// 不带滑动地摆一次：第一次画、窗口变大小时用
function still(draw) { phasesEl.classList.add('still'); draw(); void phasesEl.offsetWidth; phasesEl.classList.remove('still'); }
function setPhase(i) {
  const changed = i !== phaseIdx && phaseIdx >= 0;
  stopAnnounce();
  if (!changed || !phTotal(i)) { phaseIdx = i; drawBar(false); return; }
  const li = phasesEl.children[i], sparks = [HUE[keyAt(i)] ? HUE[keyAt(i)][0] : 'var(--hot)', 'var(--solid)'];
  announcing = true;
  phaseIdx = i; drawBar(true);   // 这一格从右边滑到中间并展开，上一个阶段缩回去滑到左边
  annT.push(setTimeout(() => {
    const pc = phChip(li, i, 'count');
    if (!RM) {
      pc.animate([{opacity: 0, transform: 'translateX(-8px)'}, {opacity: 1, transform: 'none'}], {duration: 180, easing: EASE});
      li.animate([{scale: '1'}, {scale: '1.07'}, {scale: '1'}], {duration: 300, easing: SPRING});   // 宣布「共 N 题」时弹一下
    }
    burst(li, 8, sparks);
  }, RM ? 0 : 450));
  annT.push(setTimeout(() => {
    const pc = phChip(li, i, 'progress'); fillBar();   // 写的是这一刻的进度：宣布期间答了题也对得上
    if (!RM) pc.animate([{opacity: 0, transform: 'translateY(4px)'}, {opacity: 1, transform: 'none'}], {duration: 160, easing: EASE});
    announcing = false;
  }, RM ? 0 : 450 + 900));
}
// 每次显示题目时调用。只在做题页看得见时画（藏着的时候量不到宽度）
function renderPhases() {
  if (VIEWS.play.hidden) return;
  const names = barNames(), key = `${mode}|${names.join('|')}`;
  const at = sess.cur === -1 ? names.length - 1 : sess.cur;
  if (key !== phaseKey) { stopAnnounce(); phasesEl.innerHTML = names.map(() => '<li></li>').join(''); phaseKey = key; phaseIdx = at; still(() => drawBar(false)); return; }
  if (at !== phaseIdx) return setPhase(at);
  const n = phasesEl.children[phaseIdx] && phasesEl.children[phaseIdx].querySelector('.pc .n');
  if (n && !announcing) setNum(n, phDone(phaseIdx));
  fillBar();
}
addEventListener('resize', () => { if (ready && !VIEWS.play.hidden && phasesEl.children.length) { stopAnnounce(); still(() => drawBar(false)); } });

/* ---------- 卡牌 ---------- */
function cardHTML(p, s, full) {
  // 只讲知识、不出题的页（content/know.json）：没有题就没有等级，不画 L1 和进度条，只写这一页列了几个词
  if (pageOnly(p.id)) {
    const n = learnWords(p).length;
    return `<article class="card tap lv1" data-id="${esc(p.id)}" role="button" tabindex="0">
    <div class="row"><span class="read">${esc(p.level || '')}</span></div>
    <strong>${esc(p.name)}</strong>${full ? `<span class="k meta">${n ? `${n} 个词` : '讲解'}</span>` : ''}<i class="glow"></i><i class="shine"></i></article>`;
  }
  const duo = full ? `<div class="duo">${[['看得懂', s.recog], ['写得出', s.prod]].filter(([, k]) => k.n).map(([name, k]) =>
      `<span class="k">${name}</span><i class="bar"><b style="transform:scaleX(${k.m})"></b></i>`).join('')}</div>
      <span class="k meta">${s.n} 题 · 到期 ${s.due}</span>`
    : `<i class="bar"><b style="transform:scaleX(${Core.levelProgress(s.m)})"></b></i>`;
  return `<article class="card tap lv${s.level}" data-id="${esc(p.id)}" data-lv="${s.level}" role="button" tabindex="0">
    <div class="row"><span class="lv">L${s.level}</span><span class="read">${esc(p.level || '')}</span></div>
    <strong>${esc(p.name)}</strong>${duo}<i class="glow"></i><i class="shine"></i></article>`;
}
let cardsKey = '';
function todaysPoints() {
  const seen = new Set(), out = [];
  for (const ph of plan.phases) for (const it of ph.items) for (const pid of it.points) if (!seen.has(pid) && pointById.has(pid)) { seen.add(pid); out.push(pointById.get(pid)); }
  return out;
}
function renderCards() {
  const pts = todaysPoints(), key = pts.map(p => p.id).join('|');
  if (key !== cardsKey) { cardsEl.innerHTML = pts.map(p => cardHTML(p, stats.get(p.id), false)).join(''); cardsKey = key; return; }
  for (const p of pts) setCard(p.id);
}
const cardOf = id => cardsEl.querySelector(`[data-id="${CSS.escape(id)}"]`);
function setCard(id) {
  const c = cardOf(id), s = stats.get(id); if (!c || !s || pageOnly(id)) return;
  c.dataset.lv = s.level; c.className = `card tap lv${s.level}`; c.querySelector('.lv').textContent = `L${s.level}`;
  c.querySelector('.bar b').style.transform = `scaleX(${Core.levelProgress(s.m)})`;
}
function feedCard(id) {
  const c = cardOf(id); if (!c) return;
  setCard(id);
  c.animate([{transform: 'scale(1)'}, {transform: 'scale(1.04)', easing: SPRING}, {transform: 'scale(1)'}], {duration: 320});
}
function levelUpCard(id) {
  const c = cardOf(id); if (!c) return;
  const lv = c.querySelector('.lv'), b = c.querySelector('.bar b');
  b.style.transform = 'scaleX(1)';
  c.animate([{transform: 'translateY(0) scale(1)', easing: SPRING}, {transform: 'translateY(-14px) scale(1.07)', offset: .3}, {transform: 'translateY(-14px) scale(1.07)', offset: .72, easing: EASE}, {transform: 'translateY(0) scale(1)'}], {duration: RM ? 400 : 1150});
  c.querySelector('.glow').animate([{opacity: 0}, {opacity: .45, offset: .3}, {opacity: 0}], {duration: 900});
  c.querySelector('.shine').animate([{transform: 'translateX(-130%) skewX(-20deg)'}, {transform: 'translateX(330%) skewX(-20deg)'}], {duration: 700, delay: 260, easing: EASE});
  setTimeout(() => {
    setCard(id);
    lv.animate([{transform: 'translateY(100%)', opacity: 0}, {transform: 'translateY(0)', opacity: 1}], {duration: 320, easing: SPRING});
  }, 340);
}

// 结算先显示晋升的知识点，完整卡片和每道错题按需展开。
function showCards(ups) {
  qBox.classList.add('end'); endSide.hidden = false;
  renderWrongs();
  const all = $('allPoints');
  all.hidden = !cardsEl.childElementCount;
  all.querySelector('summary').textContent = `练过的知识点（${cardsEl.childElementCount}）`;
  const promoted = ups.map(id => pointById.get(id)).filter(Boolean);
  if (promoted.length) {
    weakEl.hidden = false;
    weakEl.insertAdjacentHTML('beforeend', '<h2>本组晋升</h2>' + promoted.map(p =>
      `<button type="button" class="btn" data-promoted="${esc(p.id)}">${esc(p.name)}</button>`).join(''));
  }
  for (const id of ups) { const c = cardOf(id); if (c && !c.querySelector('.up')) c.querySelector('.row').insertAdjacentHTML('beforeend', '<span class="up">晋升</span>'); }
}

/* ---------- 题目面板 ---------- */
function clearPanel() {
  $('relearn').hidden = true; $('relearn').replaceChildren();
  weakEl.replaceChildren();
  $('allPoints').open = endProg.open = false;
  clearTimeout(advT); stopCount(); disarmDk(); clearNear();
  for (const n of [qTag, listenEl, opts, inForm, dkRow, sumEl, weakEl, qScript, qWhy, toClinicBtn, moreBtn, toHomeBtn, nextBtn, flagBox, endSide, endProg]) n.hidden = true;   // 知识点卡片和「本周进步」做题时收起，结算时才出来
  qBox.classList.remove('end', 'has-prog', 'lsn', 'lsn-done');   // lsn：这一题是听力题；lsn-done：听力题答完了（只在宽于 760 时有样子，见 style.css 的 listen-1）
  qNo.textContent = ''; qHint.textContent = ''; qWhy.className = 'q-why'; qScript.className = 'q-script';
}
function message(title, hint) {
  clearPanel(); cur = null;
  qText.lang = 'zh-Hans'; qText.textContent = title; qHint.textContent = hint || '';
}
function enter(nodes) {
  nodes.forEach((n, i) => n.animate([{opacity: 0, transform: 'translateY(14px)'}, {opacity: 1, transform: 'none'}], {duration: RM ? 1 : 320, delay: i * 50, easing: EASE, fill: 'backwards'}));
}
// 只在进入当天的第一道正式作答前讲解。无需额外写入学习记录。
function teachProbe(it) {
  const word = Core.wordKey(it), f = wordFacts(word), pane = $('relearn');
  const meaning = f.mean || it.why || it.answer;
  qTag.hidden = false; qTag.textContent = '摸底生词';
  qText.lang = 'ja'; qText.textContent = word;
  qHint.textContent = [f.read, meaning].filter(Boolean).join('　');
  pane.innerHTML = (f.ex ? `<p class="ex-ja" lang="ja">${exJaHTML(f.ex)}</p><p class="k">${esc(exZh(f.ex) || '')}</p>` : '') +
    '<button type="button" class="btn go">练这个词</button>';
  pane.hidden = false;
  pane.querySelector('button').onclick = () => {
    if (launching || !ready || view !== 'play' || shown !== 'play' || !cur?.learning || cur.item !== it || midnight()) return;
    showCurrent(it.id);
  };
}
function showCurrent(taughtId) {
  if (dayOver) return;   // 过了半夜、等着重载：不再出题
  locked = false; cur = null;
  prevRec = lastAns; autoAdv = false;
  if (!voice.classList.contains('on') && !subT) clearSub();   // 台词还在念、或者念完还在留着：等它自己换回上一题
  renderPhases(); renderCards(); renderPCard();   // cur 还是空的：结算、题库空时知识点卡收起
  if (!content.items.length) return message('题库是空的', 'content 文件夹里还没有题目。');
  if (sess.cur === -1) return mode === 'day' ? showSummary() : showGroupSummary();
  const ph = sess.phases[sess.cur], it = ph.queue[0];
  if (lastPhase !== null && lastPhase !== sess.cur && (LINES.phase[ph.key] || ph.key === 'first' || ph.key === 'place' || ph.key === 'rescue')) {
    // first 用现成的开局台词；place 用现成的摸底台词；rescue 用原样的复习台词；复习不在第一个时，从现成的复习台词里挑不带「先 / 从复习开始」的，不新写日语台词
    const slot = ph.key === 'first' ? LINES.start
      : ph.key === 'place' ? LINES.group.place
      : ph.key === 'rescue' ? LINES.phase.review
      : ph.key === 'review' && sess.cur > 0 ? {v: LINES.phase.review.v.filter(x => !/^先|^从/.test(x.zh))}
      : LINES.phase[ph.key];
    const l = pickLine(`phase.${ph.key}`, slot);
    const was = lastPhase >= 0 && lastPhase < sess.phases.length ? lastPhase + 1 : sess.cur + 1;   // 上一个阶段是第几个；找不到就不滚
    fire({t: ph.name, ja: l.ja, zh: l.zh, acc: 'hot', roll: ['', was, sess.cur + 1, `/${plan.phases.length + 1}`], short: true});
  }
  lastPhase = sess.cur;
  const tries = log.filter(r => r.d === today && r.item === it.id).length;
  cur = {item: it, shownAt: Date.now(), plays: 0, slow: 0};
  clearPanel();
  if (mode === 'day' && plan.relearn?.includes(it.id) && taughtId !== it.id && !tries) {
    cur.learning = true;
    return teachProbe(it);
  }
  const pt = pointById.get(it.points[0]);
  qTag.textContent = pt ? pt.name : ''; qTag.hidden = !pt;
  qNo.innerHTML = `<span class="k" lang="ja">${esc(typeof it.src === 'string' ? it.src : '')}</span>`;   // 出处写坏了（不是字符串）就空着，不出 undefined   // 第几题/共几题挪到了阶段条上
  qText.lang = it.qz ? 'zh-Hans' : 'ja'; qText.textContent = it.q; qHint.textContent = it.hint || '';
  if (it.skill === 'listening') { listenEl.hidden = false; qBox.classList.add('lsn'); clearSub(); }   // 听力题不出上一句台词的字幕，免得和题目的声音对不上
  if (!launching) armQ();   // 启动画面盖着时先不计时、不出声，等它退场（revealPlay）
  dkRow.hidden = false; dkBtn.disabled = false;
  if (it.type === 'choice') {
    const order = Core.seededShuffle(it.options, `${it.id}|${today}|${tries}`);
    const long = order.some(o => o.length > 8);
    opts.innerHTML = order.map((o, i) => `<button class="opt${long ? ' long' : ''}" lang="${it.oz ? 'zh-Hans' : 'ja'}" data-v="${esc(o)}"><span class="read">${i + 1}</span><span>${esc(o)}</span></button>`).join('');
    opts.hidden = false;
    enter([qText, qHint, opts, dkRow]);
  } else {
    inBox.value = ''; inBox.readOnly = false; inBox.className = 'inbox'; inForm.hidden = false; $('inGo').hidden = false;
    inBox.placeholder = hasKbd() ? IN_HOLD : '';
    enter([qText, qHint, inForm, dkRow]);
    // 有实体键盘：光标不进输入框（R、P 照常能用），按 Enter 才进。上一道输入题留在框里的光标也拿走（同一个输入框，换题时焦点不会自己走）
    if (hasKbd()) { if (document.activeElement === inBox) inBox.blur(); }
    else if (view === 'play' && !launching) inBox.focus({preventScroll: true});
  }
  renderPCard();   // 这一题没答时的知识点卡
}
// 题目真正露出来的那一刻：从这时起算用时（ms），听力题这时才自动播放
function armQ() {
  if (!cur || cur.learning || locked) return;
  const it = cur.item;
  cur.shownAt = Date.now();
  if (it.skill === 'listening' && gesture) setTimeout(() => { if (cur && cur.item === it && !locked && !launching && view === 'play') speakQ(1); }, 350);   // 第一次点击之前浏览器不让出声，那时靠「播放」按钮
  if (it.type === 'input' && view === 'play' && !hasKbd()) inBox.focus({preventScroll: true});   // 有实体键盘的设备不自动对焦，按 Enter 才进
}
/* ---- CYR-65 答错比对 begin ---- */
// 输入题答错时：把他打的字和最接近的那个正确写法逐字对一遍，标出不一样的字（打错的、多打的、漏打的），
// 旁边写键盘上怎么打（ワ 打成 フ → 提示 wa）。同一道题今天答错满 RETRY_MAX 条、不再重问时，换成「这道今天先放过」。
// 只读 Core（norm、RETRY_MAX、isDrill）和 esc，不碰任何状态；所有字都过 esc，题库和输入里的 < & " 不会变成标签。
// 比对的键：NFKC、片假名折成平假名、小写；空格和标点（judge 本来就不管的那些）不参加比对，在他的字里原样显示。
// CYR-81「差一点」那一次不判错，不走这里；第二次还错才出比对（清浊音、促音、长音的差别照样标出来）。
const AnsDiff = (() => {
  const MAX_LEN = 60;          // 两边任一超过这么多字就不比（O(n·m) 的表，60×60 足够一道题）
  const MAX_HINTS = 3;         // 旁边最多写几处键位，多的写「还有 N 处」
  const SKIP_RE = /^[\s。．.、,，！!？?「」]$/u;   // 和 Core 判分去掉的标点一致
  const KANJI_RE = /[㐀-䶿一-鿿豈-﫿々〆]/;
  const hira = c => c.replace(/[ァ-ヶ]/g, x => String.fromCharCode(x.charCodeAt(0) - 0x60));
  const keyOf = c => hira(c.normalize('NFKC')).toLowerCase();
  const chars = s => Array.from(String(s == null ? '' : s).normalize('NFKC'));

  // 平假名 → 键盘上打的字（IME 的打法：ん 打 nn，小字 x 开头）
  const R = {};
  const rows = [
    ['あいうえお', ['a', 'i', 'u', 'e', 'o']], ['かきくけこ', ['ka', 'ki', 'ku', 'ke', 'ko']], ['さしすせそ', ['sa', 'shi', 'su', 'se', 'so']],
    ['たちつてと', ['ta', 'chi', 'tsu', 'te', 'to']], ['なにぬねの', ['na', 'ni', 'nu', 'ne', 'no']], ['はひふへほ', ['ha', 'hi', 'fu', 'he', 'ho']],
    ['まみむめも', ['ma', 'mi', 'mu', 'me', 'mo']], ['やゆよ', ['ya', 'yu', 'yo']], ['らりるれろ', ['ra', 'ri', 'ru', 're', 'ro']],
    ['わをん', ['wa', 'wo', 'nn']], ['がぎぐげご', ['ga', 'gi', 'gu', 'ge', 'go']], ['ざじずぜぞ', ['za', 'ji', 'zu', 'ze', 'zo']],
    ['だぢづでど', ['da', 'di', 'du', 'de', 'do']], ['ばびぶべぼ', ['ba', 'bi', 'bu', 'be', 'bo']], ['ぱぴぷぺぽ', ['pa', 'pi', 'pu', 'pe', 'po']],
    ['ぁぃぅぇぉ', ['xa', 'xi', 'xu', 'xe', 'xo']], ['ゃゅょゎ', ['xya', 'xyu', 'xyo', 'xwa']], ['ゔ', ['vu']], ['ゐゑ', ['wyi', 'wye']], ['っ', ['xtu']],
  ];
  for (const [ks, rs] of rows) Array.from(ks).forEach((k, i) => { R[k] = rs[i]; });
  // 拗音和外来音：两个假名合起来打
  const PAIR = {ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo', てぃ: 'thi', でぃ: 'dhi', うぃ: 'wi', うぇ: 'we', うぉ: 'who', ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo',
    しぇ: 'she', じぇ: 'je', ちぇ: 'che', とぅ: 'twu', どぅ: 'dwu'};
  const SMALL_Y = {ゃ: 'a', ゅ: 'u', ょ: 'o'};
  const YOON = {し: 'sh', じ: 'j', ち: 'ch'};   // しゃ sha、じゃ ja、ちゃ cha；其余 き+ゃ → kya
  function pairAt(t, i) {   // t 是键（平假名），i 和 i+1 能合起来打就返回打法
    const a = t[i], b = t[i + 1];
    if (!a || !b) return '';
    if (PAIR[a + b]) return PAIR[a + b];
    if (SMALL_Y[b] && R[a] && R[a].length >= 2 && R[a].endsWith('i')) return (YOON[a] || R[a].slice(0, -1) + 'y') + SMALL_Y[b];
    return '';
  }
  // 正确写法 t（键的数组）第 i 个字在键盘上怎么打；看前后文（拗音、促音）。打不出来的（汉字、别的字）返回 ''
  function romajiAt(t, i) {
    const c = t[i];
    if (c === 'ー') return '-';
    if (c === 'っ') {   // 促音：双写下一个音的辅音
      const nx = pairAt(t, i + 1) || R[t[i + 1]] || '';
      return /^[bcdfghjkmpqrstvwxyz]/.test(nx) && !nx.startsWith('n') ? nx[0] + nx : 'xtu';
    }
    if (pairAt(t, i)) return pairAt(t, i);
    if (i > 0 && SMALL_Y[c] && pairAt(t, i - 1)) return pairAt(t, i - 1);
    if (i > 0 && PAIR[t[i - 1] + c]) return PAIR[t[i - 1] + c];
    if (c === 'ん') return /^[aiueoyn]/.test(R[t[i + 1]] || '') ? 'nn' : 'n';
    if (R[c]) return R[c];
    if (/^[a-z0-9]$/.test(c)) return c;
    return '';
  }

  // 编辑距离 + 回溯，得到逐字的 eq / sub / ins（他多打的）/ del（他漏打的）
  function align(g, t) {
    const n = g.length, m = t.length, d = [];
    for (let i = 0; i <= n; i++) { d.push(new Array(m + 1).fill(0)); d[i][0] = i; }
    for (let j = 0; j <= m; j++) d[0][j] = j;
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (g[i - 1] === t[j - 1] ? 0 : 1));
    const ops = [];
    let i = n, j = m;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (g[i - 1] === t[j - 1] ? 0 : 1)) { ops.push({op: g[i - 1] === t[j - 1] ? 'eq' : 'sub', gi: i - 1, ti: j - 1}); i--; j--; }
      else if (i > 0 && d[i][j] === d[i - 1][j] + 1) { ops.push({op: 'ins', gi: i - 1, ti: j}); i--; }
      else { ops.push({op: 'del', gi: i, ti: j - 1}); j--; }
    }
    return {dist: d[n][m], ops: ops.reverse()};
  }

  // 拿哪一个写法来比：accept 里（kanjiOk 开着而且他打了汉字时，加上题目的 word）键最接近的那个；一样近取排在前面的
  function targetsOf(item, gStr, opts) {
    const out = (Array.isArray(item.accept) ? item.accept : []).filter(a => typeof a === 'string');
    if (opts && opts.kanjiOk && typeof item.word === 'string' && KANJI_RE.test(item.word) && KANJI_RE.test(gStr)) out.push(item.word);
    return out;
  }

  /* 比一道输入题：返回 null（不用比：不是输入题、没打字、答对了、太长、差太多）或
     {target 拿来比的写法, dist, parts: [{op, g?, t?}]（按他打的顺序，标点 op 'skip'）, hints: [{op, g?, t?, key}]} */
  function compare(item, given, opts) {
    if (!item || item.type !== 'input') return null;
    const gAll = chars(given);
    const gIdx = [], gKeys = [];
    gAll.forEach((c, i) => { if (!SKIP_RE.test(c)) { gIdx.push(i); gKeys.push(keyOf(c)); } });
    if (!gKeys.length || gKeys.length > MAX_LEN) return null;
    let best = null;
    for (const a of targetsOf(item, gAll.join(''), opts)) {
      const tChars = chars(a).filter(c => !SKIP_RE.test(c));
      if (!tChars.length || tChars.length > MAX_LEN) continue;
      const tKeys = tChars.map(keyOf);
      const r = align(gKeys, tKeys);
      if (r.dist === 0) return null;   // 统一写法后一样：其实是对的，不比
      if (!best || r.dist < best.dist) best = {target: a, tChars, tKeys, dist: r.dist, ops: r.ops};
    }
    // 差太多（比出来几乎全是红的，没用）就不比，只出正确答案：差的字数超过 max(2, 一半)，或者一个字都对不上（一个字的答案除外）
    if (!best || best.dist > Math.max(2, Math.ceil(best.tKeys.length / 2))) return null;
    if (best.tKeys.length > 1 && !best.ops.some(o => o.op === 'eq')) return null;
    // 按他打的顺序排出来；标点照原样插回去
    const parts = [], hints = [];
    let gp = 0;
    const flushSkip = upto => { while (gp < upto) { parts.push({op: 'skip', g: gAll[gp]}); gp++; } };
    for (const o of best.ops) {
      if (o.op === 'del') {
        if (o.gi < gIdx.length) flushSkip(gIdx[o.gi]); else flushSkip(gAll.length);
        const p = {op: 'del', t: best.tChars[o.ti], key: romajiAt(best.tKeys, o.ti)};
        parts.push(p); hints.push(p);
        continue;
      }
      flushSkip(gIdx[o.gi]);
      const p = {op: o.op, g: gAll[gp]};
      if (o.op === 'sub') { p.t = best.tChars[o.ti]; p.key = romajiAt(best.tKeys, o.ti); }
      parts.push(p); gp++;
      if (o.op !== 'eq') hints.push(p);
    }
    flushSkip(gAll.length);
    return {target: best.target, dist: best.dist, parts, hints};
  }

  const kbd = k => (k ? `，打 <kbd lang="en">${esc(k)}</kbd>` : '');
  const hintHTML = h => (h.op === 'sub' ? `<span class="qd-h">「<span lang="ja">${esc(h.g)}</span>」应为「<span lang="ja">${esc(h.t)}</span>」${kbd(h.key)}</span>`
    : h.op === 'del' ? `<span class="qd-h">漏了「<span lang="ja">${esc(h.t)}</span>」${kbd(h.key)}</span>`
    : `<span class="qd-h">多打了「<span lang="ja">${esc(h.g)}</span>」</span>`);
  // 接在 qWhy 里 pickedHTML 的位置；不用比时返回 ''
  function html(item, given, opts) {
    const r = compare(item, given, opts);
    if (!r) return '';
    const row = r.parts.map(p => (p.op === 'eq' || p.op === 'skip' ? esc(p.g)
      : p.op === 'sub' ? `<mark class="qd-sub">${esc(p.g)}</mark>`
      : p.op === 'ins' ? `<mark class="qd-ins">${esc(p.g)}</mark>`
      : '<mark class="qd-del" aria-label="漏打的字">‸</mark>')).join('');
    const shown = r.hints.slice(0, MAX_HINTS).map(hintHTML).join('');
    const more = r.hints.length > MAX_HINTS ? `<span class="qd-h">还有 ${r.hints.length - MAX_HINTS} 处</span>` : '';
    return `<span class="q-diff"><span class="qd-row" lang="ja">${row}</span><span class="qd-keys" lang="zh-Hans">${shown}${more}</span></span>`;
  }

  /* 这一条（已经 addRec 进 log 的答错记录 rec）是不是让这道题今天答错满 RETRY_MAX 条、离开队列、不再重问。
     数法照 Core.sessionOf：同一天、同一道、答错（「不知道」也算）；正式和加练分开数（opts.mixDrill 时一起数，专注一组就是混着数的）。
     摸底题（place）本来就只问一次，不说这句。正好第 RETRY_MAX 条时才说（之后不会再出这道题；万一再出，也不重复说） */
  function giveUp(log, rec, opts) {
    if (!rec || rec.ok || rec.place) return false;
    const mix = !!(opts && opts.mixDrill), drill = Core.isDrill(rec);
    let n = 0;
    for (const r of log) if (r && r.d === rec.d && r.item === rec.item && !r.ok && (mix || Core.isDrill(r) === drill)) n++;
    return n === Core.RETRY_MAX;
  }
  const GIVE_UP = {ja: 'この問題は今日はここまで。', zh: '这道今天先放过'};
  const giveUpHTML = () => `<span class="q-giveup" lang="zh-Hans">${esc(GIVE_UP.zh)}</span>`;

  return {compare, html, romajiAt, giveUp, giveUpHTML, GIVE_UP, MAX_LEN};
})();
/* ---- CYR-65 答错比对 end ---- */

const feedbackPreview = new URLSearchParams(location.search).has('feedback');
function feedbackHTML(it, given, dk, rec) {
  if (!feedbackPreview) return dk ? '' : pickedHTML(it, given);
  const hint = dk ? '' : AnsDiff.html(it, given, judgeOpts()) || pickedHTML(it, given);
  const answered = rec.d === today ? log : log.concat(rec);
  return hint + (AnsDiff.giveUp(answered, rec, {mixDrill: focusKind(it) != null}) ? AnsDiff.giveUpHTML() : '');
}
function answer(given, dk = false) {
  if (locked || !cur || cur.learning || view !== 'play' || profileInvalidated || profileSwitching || reloading) return;   // 不在做题页（比如正看着学习页）或档案已失效/切换中时，什么路径都不许存下一条作答
  const nowDay = Core.localDay(new Date());
  if (cur.near && cur.nearDay !== nowDay) clearNear();   // 给过「差一点」以后过了半夜：前一次当作没答过，次数重新算
  // 提示出来以后原样再交（统一写法后和给提示的那一次一样，比如反射性地又按了一下回车）：当作没交，不算第二次。交几次都一样（2026-12-11 复核）
  if (!dk && cur.near && Core.norm(given) === cur.nearGiven) return showNear(nowDay, given);
  if (!dk && !cur.near && cur.item.type === 'input' && Core.nearRetryOn(cfg.engine) && Core.nearMiss(cur.item, given, judgeOpts())) return showNear(nowDay, given);
  if (nowDay !== today) return answerAfterMidnight(given, nowDay, dk);   // 过了半夜：这一题记在新的一天，存上以后再重新出今天的课表
  locked = true; disarmDk(); dkRow.hidden = true;
  const it = cur.item, ok = dk ? false : Core.checkAnswer(it, given, judgeOpts());
  const before = it.points.map(pid => (stats.get(pid) ? stats.get(pid).level : 1));
  const cleared0 = sess.cleared, combo0 = sess.combo;
  // 按字截（不按 UTF-16）：截在表情、扩展区汉字的半中间，服务会拒收整条
  const rec = {t: Date.now(), d: today, item: it.id, ok, ans: dk ? '不知道' : Array.from(String(given)).slice(0, 200).join(''), ms: Date.now() - cur.shownAt};
  if (dk && accepts.has('dk')) rec.dk = 1;
  if (cur.near && accepts.has('near')) rec.near = 1;   // 这一题给过「差一点」、这是第二次（ok 是第二次的结果）。旧服务不认得就不写，照 dk
  nearHint.hidden = true; inBox.classList.remove('near');
  lastAns = {id: it.id, ans: rec.ans, ok, dk: !!dk};   // 换到下一题时，字幕条上显示它
  if (it.skill === 'listening') { rec.plays = cur.plays; rec.slow = cur.slow; }
  const fk = focusKind(it), ckKind = clinicKind();
  const isPl = mode === 'place' || inPlanPlace(it) || fk === 'place';
  if (isPl) rec.place = 1; else if (inDrill() || fk === 'drill' || ckKind === 'drill') rec.drill = 1;   // 课表内摸底题与专注摸底题写 place: 1；加练、专注和诊所没到期的题写 drill: 1
  if (mode === 'day') answeredThisVisit = true;
  const clinicBefore = clinicNow();
  if (mode === 'clinic' && clinicRun && !clinicRun.done) {
    clinicRun.results.push({id: it.id, ok});
    clinicRun.idx++;
    if (clinicRun.idx >= clinicRun.items.length) clinicRun.done = true;
  }
  addRec(rec); save(rec);
  recompute(); renderTop(true);
  const clNow = clinicNow();
  // 横幅只在今天正式答错数刚到 N 的那一下出（之前不到 N、现在开着）。诊所做完以后又冒出新的顽固题，只出入口，不再出横幅
  const clinicOpened = Core.clinicBanner(clinicBefore, clNow);
  delta(dDone, sess.cleared - cleared0);                         // 今日进度旁边的 +1
  if (sess.combo < combo0) delta(dCombo, sess.combo - combo0);   // 连对断了：红色的 -N

  lead = leadOf(it);
  if (stubVoice) document.body.dataset.read = lead ? lead.text : '';   // 测试时没有真语音，把要念的文字记下来供测试脚本读取
  let target = qBox;
  if (it.type === 'choice') {
    for (const b of $$('.opt')) {
      b.disabled = true;
      const v = b.dataset.v;
      b.classList.add(v === it.answer ? 'ok' : !dk && v === given ? 'no' : 'dim');
      if (!dk && v === given) target = b;
    }
  } else {
    inBox.readOnly = true; inBox.classList.add(ok ? 'ok' : 'no'); $('inGo').hidden = true; target = inBox;
  }
  const fall = slideFrom([opts, inForm, qBox.querySelector('.q-foot')]);   // 解释和原文出在选项上面，选项被往下推：滑过去，不跳
  const bigAns = t => [...String(t)].length <= 12;                          // 正确答案短的用标题那一档的字，长句子用正文
  if (ok) {
    burst(target);   // 答对的那一声在下面：要先知道这一下有没有连对或升级的横幅
    vCombo.animate([{transform: 'scale(1)'}, {transform: 'scale(1.5)', easing: SPRING}, {transform: 'scale(1)'}], {duration: 360});
    // 读法题答对：题干的词右边划出它的意思（2026-11-14 他要的）。换到下一题时 qText 整个重写，它跟着没了
    const m = readMean(it);
    if (m) {
      const s = document.createElement('span'); s.className = 'q-mean'; s.lang = 'zh-Hans'; s.textContent = m;
      qText.append(s);
      if (!RM) s.animate([{opacity: 0, transform: 'translateX(-14px)'}, {opacity: 1, transform: 'none'}], {duration: 320, easing: EASE});
    }
  } else {
    sfx.no(); shake();
    const l = wrongLine(combo0, isPl); say(l.ja, l.zh);   // 连对 10 以上断掉的，换成「断掉了」那几句；摸底答错照旧
    const whyH = rubyHTML(it.why || '');
    qWhy.innerHTML = `<b lang="${it.type === 'choice' && it.oz ? 'zh-Hans' : 'ja'}"${bigAns(it.answer) ? ' class="big"' : ''}>${esc(it.answer)}</b><span class="why${rbCls(whyH)}">${whyH}</span>${feedbackHTML(it, given, dk, rec)}`;
    qWhy.hidden = false;
    qWhy.animate([{opacity: 0, transform: 'translateY(8px)'}, {opacity: 1, transform: 'none'}], {duration: 280, easing: EASE});
  }

  let leveled = false;
  it.points.forEach((pid, i) => {
    const s = stats.get(pid); if (!s) return;
    if (s.level > before[i] && !isPl) {   // 摸底一组四十题差不多都在同一个知识点里，全对会连着晋升两次，摸底（含课表内摸底）时不放
      levelUpCard(pid);
      if (!leveled) {
        leveled = true;
        const p = pointById.get(pid);
        const lv = pickLine('levelup', LINES.levelup);
        fire({t: `${p.name} 晋升`, ja: lv.ja, zh: lv.zh, acc: 'hot', roll: ['L', before[i], s.level, ''], chime: 'levelup'});
      }
    } else if (ok) feedCard(pid); else setCard(pid);
  });
  let jingle = leveled;
  const ss = ok && !leveled && streakSlot(sess.combo);
  if (ss) {
    const l = pickLine(`streak.${ss.key}`, ss.slot);
    fire({t: l.t, ja: l.ja, zh: l.zh, acc: 'hot', roll: ['x', sess.combo - 1, sess.combo, ''], chime: 'combo'}); jingle = true;
  }
  if (ok) sfx.ok(sess.combo, jingle);
  if (it.skill === 'listening') {
    paintScript(it); qScript.hidden = false;
    qBox.classList.add('lsn-done');   // 宽于 760 时选项降到正文那一档、排两栏：要在 fall() 之前改，选项变矮时是滑过去的
  }
  fall();
  sayLead();   // 上面没有哪句台词把它带着念出来（答对又没有横幅）：单独念
  if (clinicOpened) fire({t: CLINIC_BANNER, tHtml: CLINIC_BANNER_HTML, ja: '', acc: 'hot', tag: `${clNow.items.length} 道`, short: true, silent: true});
  nextBtn.textContent = '下一题'; nextBtn.hidden = false;
  cur.given = rec.ans; showFlag(it);
  // 答对自动下一题。正确的说法还在念，就等它念完。
  // 整句的听力题答完要留时间看原文，不自动跳；听的是单个词的（原文写成「词（读法）」，比如 喫茶店（きっさてん））没有整句要看，照样自动跳（2026-11-14 他在手机上提的）
  if (ok && (it.skill !== 'listening' || oneWord(it))) {
    const go = () => { if (Date.now() < leadUntil) advT = setTimeout(go, 120); else advance(); };
    advT = setTimeout(go, RM ? 500 : 1000); autoAdv = true;
  }
  if (pomoAfterAnswer) pomoAfterAnswer();   // 番茄钟到点了在等这一题：它会停下自动下一题，留一会儿看对错再打开休息
}
const oneWord = it => /^[^（）。、？！?!\s]+（[^（）]+）$/.test(it.script || '');   // 听力题的原文是不是单个词：一个词加括号里的读法，没有句读
/* 听力题答完的原文（2026-12-05 CYR-33 他选的 listen-1）。
   原来的样子（日语整段、下面中文整段）一直画在最前面，760 及以下只看得到它，和改之前一模一样。
   配得上的再在后面加一块逐句对照（.lt），并给原文框加 pair：宽于 760 时只显示这一块（一句一行，左日语、右灰色中文；对话每行前面一个 A、B 小方块）。
   配对的规矩：script、zh（有 furi 的连 furi）按换行分句，句数一样、每一句的说话人（全角的「Ａ：」「Ｂ：」）也对得上；
   要么每一句都有说话人，要么都没有。哪一条对不上就不配（返回 null），这一道照旧整段显示，不硬配 */
const SPK = /^([ＡＢ])：/;
function scriptPairs(it) {
  if (!it || !it.script || !it.zh) return null;
  const ja = String(it.script).split('\n'), zh = String(it.zh).split('\n'), fu = it.furi ? String(it.furi).split('\n') : null;
  if (ja.length !== zh.length || (fu && fu.length !== ja.length)) return null;
  const rows = [];
  for (let i = 0; i < ja.length; i++) {
    const a = ja[i].match(SPK), b = zh[i].match(SPK), f = fu ? fu[i].match(SPK) : null, s = a ? a[1] : '';
    if ((b ? b[1] : '') !== s || (fu && (f ? f[1] : '') !== s) || (i && !rows[0].spk !== !s)) return null;
    const cut = (t, m) => (m ? t.slice(m[0].length) : t);
    const r = {spk: s, ja: cut(ja[i], a), zh: cut(zh[i], b), furi: fu ? cut(fu[i], f) : ''};
    if (!r.ja.trim() || !r.zh.trim()) return null;
    rows.push(r);
  }
  return rows;
}
function paintScript(it) {
  const big = t => [...String(t)].length <= 12;   // 短的（单个词）用标题那一档的字，和原来一样
  // 原文：句子的题带 furi（{漢字|かな}），读音标在汉字上方；没有 furi 的（单个词、成段的对话）照原样
  const sH = it.furi ? furi(it.furi) : esc(it.script);
  let html = `<b lang="ja" class="${big(it.script) ? 'big' : ''}${rbCls(sH)}">${sH}</b><span>${esc(it.zh || '')}</span>`;
  const rows = scriptPairs(it);
  if (rows) {
    const one = rows.length === 1 && !rows[0].spk && big(it.script);
    html += `<span class="lt${rows[0].spk ? ' dlg' : ''}">${rows.map(r => {
      const jH = r.furi ? furi(r.furi) : esc(r.ja);
      const spk = r.spk ? `<span class="spk${r.spk === 'Ｂ' ? ' b' : ''}">${r.spk === 'Ｂ' ? 'B' : 'A'}</span>` : '';
      return `<span class="lr">${spk}<span class="lj${one ? ' big' : ''}${rbCls(jH)}" lang="ja">${jH}</span><span class="lz" lang="zh-Hans">${esc(r.zh)}</span></span>`;
    }).join('')}</span>`;
  }
  qScript.innerHTML = html;
  qScript.className = rows ? 'q-script pair' : 'q-script';
}
function advance() {
  clearTimeout(advT);
  if (dayOver && midSeen) return midSeen();   // 过了半夜答的那一题：按了回车、「下一题」，存上了就重载
  if (!ready || dayOver) return;
  if (mode === 'clinic' && clinicRun) {
    if (clinicRun.done) return showCurrent();
    const nextIt = clinicRun.items[clinicRun.idx];
    locked = false; cur = null; autoAdv = false; pendAdv = false;
    clinicRun.step = true;
    openPage(pageOf(nextIt), {id: nextIt.id});
    return;
  }
  showCurrent();
}
// 过了半夜还在做前一天的课表时答的一题：照实际的日期（新的一天）存下去，不再出下一题；确认存上（或被服务拒收）以后重载。
// 没存上（服务关了、超时）时先不重载，重载会把没存上的这条丢掉；提示条上有重试，重试存上了再重载。
function answerAfterMidnight(given, nowDay, dk = false) {
  locked = true; dayOver = true; clearTimeout(advT); autoAdv = false; disarmDk(); dkRow.hidden = true;
  const it = cur.item, ok = dk ? false : Core.checkAnswer(it, given, judgeOpts());
  const rec = {t: Date.now(), d: nowDay, item: it.id, ok, ans: dk ? '不知道' : Array.from(String(given)).slice(0, 200).join(''), ms: Date.now() - cur.shownAt};   // 按字截，同 answer()
  if (dk && accepts.has('dk')) rec.dk = 1;
  if (cur.near && accepts.has('near')) rec.near = 1;   // 同 answer()
  nearHint.hidden = true; inBox.classList.remove('near');
  if (it.skill === 'listening') { rec.plays = cur.plays; rec.slow = cur.slow; }
  const fk = focusKind(it), ckKind = clinicKind();
  if (mode === 'place' || inPlanPlace(it) || fk === 'place') rec.place = 1; else if (inDrill() || fk === 'drill' || ckKind === 'drill') rec.drill = 1;
  // 和 answer() 一样标出对错；答错时出正确答案和解释。存上了还要等他看到：答对等 1.5 秒，答错等他按回车或「下一题」（和平时一样：答对自动跳、答错等他）
  for (const b of $$('.opt')) {
    b.disabled = true;
    const v = b.dataset.v;
    b.classList.add(v === it.answer ? 'ok' : !dk && v === given ? 'no' : 'dim');
  }
  inBox.readOnly = true; $('inGo').hidden = true;
  if (it.type !== 'choice') inBox.classList.add(ok ? 'ok' : 'no');
  if (!ok) {
    const whyH = rubyHTML(it.why || '');
    qWhy.innerHTML = `<b lang="${it.type === 'choice' && it.oz ? 'zh-Hans' : 'ja'}"${[...String(it.answer)].length <= 12 ? ' class="big"' : ''}>${esc(it.answer)}</b><span class="why${rbCls(whyH)}">${whyH}</span>${feedbackHTML(it, given, dk, rec)}`;
    qWhy.hidden = false;
  }
  if (it.skill === 'listening') { paintScript(it); qScript.hidden = false; qBox.classList.add('lsn-done'); }   // 听力题照 answer() 出原文和中文（2026-12-06 补修二）
  // 「这题有问题」照常出，标记里带他答的字。答对时那 1.5 秒放在 advT 上：点「这题有问题」会停掉它（和 answer() 的自动跳一样），
  // 所以答对也出「下一题」，标完了按它或回车再走
  cur.given = rec.ans; cur.flagDay = nowDay; showFlag(it);   // 标记的日期和这一题的作答记在同一天（新的一天，2026-12-06 补修三）
  nextBtn.textContent = '下一题'; nextBtn.hidden = false;
  showAlert(ok ? '过了半夜。这一题记在新的一天，存上以后换成今天的课表。' : '过了半夜。这一题记在新的一天，看完按回车或「下一题」，存上以后换成今天的课表。');
  let saved = false, seen = false;
  const go = () => { if (saved && seen) location.reload(); };
  midSeen = () => { seen = true; go(); };
  if (ok) advT = setTimeout(midSeen, 1500);
  addRec(rec);
  afterFlush = () => { if (!pending.includes(rec)) { saved = true; go(); } };
  save(rec);
}
// 判出「差一点」（或提示出来后原样再交）：不存、不锁题、不出解释、不扣连对、不出声。字留在框里，框保持可写，光标放进框里、移到最后，有没有实体键盘都能直接接着打
function showNear(day, given) {
  cur.near = true; cur.nearDay = day; cur.nearGiven = Core.norm(given);   // 记下给提示的那一次（统一写法后），原样再交的不算第二次
  nearHint.hidden = false; dkRow.hidden = false; inBox.classList.add('near');
  inBox.readOnly = false;
  inBox.focus({preventScroll: true});
  const n = inBox.value.length;
  try { inBox.setSelectionRange(n, n); } catch (e) { /* 不支持选区的输入框：光标在哪就在哪 */ }
}
let midSeen = null;   // 过了半夜答的那一题：他看过了（答对过了 1.5 秒，或按了回车、「下一题」）。存上了再加上这一下才重载

/* ---------- 这题有问题 ---------- */
// 答完以后可以一键标出：答案不对、念错了、题目看不懂。记到 progress/flags.jsonl，和作答记录分开，不影响排程。
const flagged = new Set(), flagChoices = $$('[data-flag]');
const flagKey = id => `${today}|${id}`;
function showFlag(it) {
  const did = flagged.has(flagKey(it.id));
  flagBox.hidden = false; flagBtn.hidden = did; flagDone.hidden = !did;
  flagChoices.forEach(b => { b.hidden = true; });
}
flagBtn.addEventListener('click', () => {
  if (!cur) return;
  clearTimeout(advT); autoAdv = false;   // 正要标问题，先别自动跳到下一题
  sfx.tick(); flagBtn.hidden = true;
  flagChoices.forEach(b => { b.hidden = b.dataset.flag === 'audio' && cur.item.skill !== 'listening'; });
});
flagChoices.forEach(b => b.addEventListener('click', async () => {
  if (!cur || profileInvalidated || profileSwitching || reloading) return;
  const reqTok = openToken;
  const it = cur.item, rec = {t: Date.now(), d: cur.flagDay || today, item: it.id, kind: b.dataset.flag, ans: cur.given || ''};   // flagDay：过了半夜答的那一题
  flagChoices.forEach(x => { x.hidden = true; });
  try {
    const r = await postJson('/api/flag', rec, reqTok);   // 和存作答一样最多等 10 秒，服务卡住不回也会说没记上
    if (profileInvalidated || reloading || reqTok !== openToken) return;
    if (r.status === 409 || r.status === 503) {
      const j = await jsonOf(r);
      if (profileInvalidated || reloading || reqTok !== openToken) return;
      if (ProfileCore.isInvalidation(r.status, j)) { invalidateProfile(j); return; }
      throw new Error(String(r.status));
    }
    if (!r.ok) throw new Error(String(r.status));
    flagged.add(flagKey(it.id));
    if (cur && cur.item === it) flagDone.hidden = false;
  } catch (e) {
    if (profileInvalidated || reloading || reqTok !== openToken) return;
    if (cur && cur.item === it) flagBtn.hidden = false;
    showAlert('这题的标记没记上。本地服务可能已经关了，请重新双击「启动.bat」再标一次。', false);
  }
}));

// 结算的「今天答错过」：今天课表里第一次就答错的题所在的知识点（2026-11-15 他要一个知识点一行）。
// 次数是今天课表里这些题答错的记录条数（答错后重问又错也算），加练、摸底的不算。错得多的排前面，一样多的照第一次答错的先后
function weakRows() {
  const inPlan = new Set(plan.phases.flatMap(ph => ph.items.map(i => i.id)));
  const order = [...new Set(sess.wrongItems.map(id => itemById.get(id)).filter(Boolean).map(i => i.points[0]).filter(pid => pointById.has(pid)))];
  const n = new Map(order.map(pid => [pid, 0]));
  for (const r of log) {
    if (r.d !== today || r.ok !== false || !inPlan.has(r.item) || Core.isDrill(r) || r.place) continue;
    const it = itemById.get(r.item), pid = it && it.points[0];
    if (n.has(pid)) n.set(pid, n.get(pid) + 1);
  }
  return order.map((pid, k) => [pointById.get(pid), n.get(pid), k]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(([p, c]) => [p, c]);
}
function renderClinicBtn() {
  const cs = clinicNow();
  toClinicBtn.hidden = !cs.open;
  if (cs.open) toClinicBtn.textContent = `错题诊所 · ${cs.items.length} 道`;
}
function showSummary() {
  cur = null; clearPanel();
  qText.lang = 'zh-Hans';
  if (!plan.total) { qText.textContent = '今天没有要做的题'; qHint.textContent = '没有到期的复习，也没有新题了。'; renderClinicBtn(); toHomeBtn.hidden = false; return; }
  qNo.innerHTML = `<span class="read">${today}</span>`;
  qText.textContent = '今天的课表做完了';
  const startStats = Core.pointStats(content.points, content.items, Core.replay(log, today, cfg.engine, content.items), today);
  const hasTodayPlace = log.some(r => r.d === today && Core.isPlace(r));
  const endStats = hasTodayPlace
    ? Core.pointStats(content.points, content.items, Core.replay(log.filter(r => !(r.d === today && Core.isPlace(r))), undefined, cfg.engine, content.items), today)
    : stats;
  const ups = content.points.filter(p => endStats.get(p.id).level > startStats.get(p.id).level), promoted = ups.length;
  const tomorrow = Core.addDays(today, 1);
  let dueTomorrow = 0; for (const s of state.values()) if (s.due <= tomorrow) dueTomorrow++;
  const pct = sess.distinct ? Math.round(100 * sess.firstOk / sess.distinct) : 0;
  const rows = [
    [sess.distinct, '道题做完', ''],
    [sess.distinct ? `${pct}%` : '–', '第一次就答对', sess.distinct ? (pct >= 80 ? 'good' : 'bad') : ''],
    [promoted, '个知识点晋升', promoted ? 'good' : ''],
    [dueTomorrow, '道题明天到期', ''],
  ];
  const pk = sess.placeKnown || 0, pu = sess.placeUnknown || 0;
  if (pk + pu > 0) {
    const tail = pu > 0 ? ` · 两到四周后再考（另 ${pu} 个不认得，明天开始学）` : ' · 两到四周后再考（0 个不认得）';
    rows.splice(1, 0, [pk, `个词摸底认得${tail}`, pk ? 'good' : '']);
  }
  const pi = planInfo(); if (pi) rows.push(pi.row);
  const justDone = !summaryFired && sess.answered > 0 && answeredThisVisit && lastPhase !== null;   // 刚做完最后一题才数数字；回头再看、从加练回来时直接显示
  sumEl.innerHTML = rows.map(([n, t, c]) => `<li><span class="n ${c}">${n}</span><span>${t}</span></li>`).join('');
  sumEl.hidden = false;
  const weak = weakRows();
  if (weak.length) {
    const row = ([p, n]) => `<li><span class="nm">${esc(p.name)}</span><span class="c"><span class="read">${n}</span> 次</span></li>`;
    weakEl.innerHTML = `<h2>今天答错过</h2><ul>${weak.slice(0, 3).map(row).join('')}</ul>` +
      (weak.length > 3 ? `<details class="end-more"><summary>其余 ${weak.length - 3} 个知识点</summary><ul>${weak.slice(3).map(row).join('')}</ul></details>` : '');
    weakEl.hidden = false;
  }
  renderEndProgress(progressData());
  renderClinicBtn();
  moreBtn.hidden = plan.moreNew <= 0; toHomeBtn.hidden = false;   // 出路：错题诊所（开着才有）、再来一组，或者回主界面（地图在主界面上）
  if (justDone && !RM) { enter([qText, endProg]); countRows(rows); } else enter([qText, sumEl, endProg]);
  showCards(ups.map(p => p.id));
  if (justDone) {
    summaryFired = true;
    const perfect = sess.distinct > 0 && sess.wrongItems.length === 0 && !(sess.placeUnknown > 0);
    const l = perfect ? pickLine('perfect', LINES.perfect) : pickLine('done', LINES.done);
    fire({t: l.t, ja: l.ja, zh: l.zh, acc: l.acc, seal: l.seal, clip: l.clip, roll: ['', sess.cleared - 1, sess.cleared, `/${sess.total}`]});
  }
}
// 摸底或加练的一组做完：摸底写认得几个、不认得几个、还剩几个；加练写做了几题、第一次就答对多少
function showGroupSummary() {
  cur = null; clearPanel();
  qText.lang = 'zh-Hans';
  qNo.innerHTML = `<span class="read">${today}</span>`;
  let rows, more;
  if (mode === 'place') {
    const left = placeLeft();
    qText.textContent = '这一组摸底做完了';
    rows = [[sess.known, '个词认得 · 两到四周后再考一次', 'good'], [sess.unknown, '个词不认得 · 明天开始学', sess.unknown ? 'bad' : ''], [left, '个词还没摸']];
    more = left > 0;
  } else {
    const pct = sess.distinct ? Math.round(100 * sess.firstOk / sess.distinct) : 0;
    const likeFocus = mode === 'focusPick' || mode === 'clinic';
    qText.textContent = mode === 'clinic' ? '这一组错题诊所做完了' : mode === 'focusPick' ? '这一组专注范围做完了' : mode === 'custom' ? '这一组自选练习做完了' : '这一组加练做完了';
    rows = [[sess.distinct, '道题做完', ''], [likeFocus && !sess.distinct ? '–' : `${pct}%`, '第一次就答对', likeFocus && !sess.distinct ? '' : (pct >= 80 ? 'good' : 'bad')]];
    more = mode === 'clinic' ? false
      : mode === 'focusPick' ? !!(lastFocusRun && focusCountOf(focusPointIds(lastFocusRun.sel)) > 0)
      : mode === 'custom' ? drillPartOpen() && poolOf(sel.scope, sel.skill) > 0
      : mode === 'focus' ? false : !!nextDrill();   // 练这 N 题、错题诊所：这一组做完没有「再来一组」
  }
  sumEl.innerHTML = rows.map(([n, t, c]) => `<li><span class="n ${c || ''}">${n}</span><span>${t}</span></li>`).join('');
  sumEl.hidden = false;
  renderClinicBtn();
  moreBtn.hidden = !more; toHomeBtn.hidden = false;
  const justDone = !groupFired && sess.answered > 0;
  if (justDone && !RM) { enter([qText]); countRows(rows); } else enter([qText, sumEl]);
  showCards([]);
  if (justDone) {
    groupFired = true;
    const l = pickLine('groupDone', LINES.groupDone);
    fire({t: l.t, ja: l.ja, zh: l.zh, acc: l.acc, roll: ['', sess.cleared - 1, sess.cleared, `/${sess.total}`]});
  }
}
// 结算的数字一行一行出来，每行从 0 数到结果。只有整数和百分比会数，「–」这类原样显示。
let sumT = [];
function stopCount() { sumT.forEach(clearTimeout); sumT = []; }
function countRows(rows) {
  stopCount();
  [...sumEl.children].forEach((li, i) => {
    const n = li.firstChild, at = i * 380, m = /^(\d+)(%?)$/.exec(String(rows[i][0]));
    li.animate([{opacity: 0, transform: 'translateY(14px)'}, {opacity: 1, transform: 'none'}], {duration: 320, delay: at, easing: EASE, fill: 'backwards'});
    if (!m) return;
    const to = +m[1], unit = m[2], steps = Math.min(to, 8);
    n.textContent = `0${unit}`;
    for (let k = 1; k <= steps; k++) sumT.push(setTimeout(() => {
      n.textContent = `${Math.round(to * k / steps)}${unit}`;
      if (k === steps) n.animate([{transform: 'scale(1)'}, {transform: 'scale(1.18)', easing: SPRING}, {transform: 'scale(1)'}], {duration: 240});
    }, at + 200 + k * 45));
  });
}
let answeredThisVisit = false;

/* ---------- 对照计划 ---------- */
// 只按词汇量对照（只有词汇量有公开的各级估算）。row 是一行「数字 + 结论」，结算和地图都用。
function planInfo() {
  if (!cfg.plan) return null;
  const r = Core.planReport(cfg.plan, Core.wordStats(content.items, state), today);
  let row;
  if (r.warmup) row = ['–', '开始还不到七天，学会的词先不对照计划', ''];
  else if (r.days >= 2) row = [r.days, '天 · 学会的词超前计划', 'good'];
  else if (r.days <= -2) row = [-r.days, '天 · 学会的词落后计划', 'warn'];
  else row = ['0', '天 · 学会的词跟上计划', 'good'];
  return {r, row};
}
function renderPlan() {
  const pi = planInfo();
  planBox.hidden = !pi;
  if (!pi) return;
  const {r, row} = pi, p = cfg.plan;
  const gPts = content.points.filter(pt => content.items.some(i => i.skill === 'grammar' && i.points[0] === pt.id));
  const gDone = gPts.filter(pt => stats.get(pt.id).level >= 4).length;
  const rows = [
    row,
    [r.learned, `个词学会（含起点 ${p.baselineWords}）· 计划今天 ${r.targetToday} 个`, ''],
    [r.collected, r.poolShort ? `个词在题库里 · 已经不够用，按计划今天要有 ${r.targetToday} 个` : `个词在题库里（含起点）· 按计划够用到 ${r.enoughUntil}`, r.poolShort ? 'warn' : ''],
    [(Math.ceil(r.perDay * 10) / 10).toFixed(1), `个词每天要新学会 · 到 ${r.next.name}（${r.next.date}）还差 ${r.gap} 个`, ''],
    [`${gDone}/${gPts.length}`, '个文法知识点到了 L4 · 文法没有可对照的公开数字，只看掌握了多少', ''],
  ];
  const ps = Core.placementStats(content.items, log, cfg.engine);   // 摸底开着时才有
  if (ps && ps.probed) rows.splice(2, 0, [ps.known, `个词摸底时认得 · 起点已经算过，不再算进学会 · 摸了 ${ps.probed}/${ps.words} 个，不认得 ${ps.unknown} 个`, '']);
  planSum.innerHTML = rows.map(([n, t, c]) => `<li><span class="n ${c}">${n}</span><span>${esc(t)}</span></li>`).join('');
  planNote.textContent = `词汇量是各级的常见估算 · 起点 ${p.baselineWords} · ` + p.milestones.map(m => `${m.name} ${m.words}`).join(' · ');
}

/* ---------- 地图 ---------- */
function renderMap() {
  renderPlan();
  const taught = content.points.filter(p => !pageOnly(p.id)), mastered = taught.filter(p => stats.get(p.id).level >= 4).length;   // 不出题的页没有等级，不算进分母
  let seen = 0, due = 0;
  for (const it of content.items) { const s = state.get(it.id); if (s) { seen++; if (s.due <= today) due++; } }
  const rows = [
    [`${mastered}/${taught.length}`, '个知识点到了 L4（已掌握）'],
    [`${seen}/${content.items.length}`, '道题学过'],
    [due, '道题今天到期'],
  ];
  mapSum.innerHTML = rows.map(([n, t]) => `<li><span class="n">${n}</span><span>${t}</span></li>`).join('');
  mapGroups.innerHTML = content.groups.map(g => {
    const pts = content.points.filter(p => p.group === g), lv = pts.filter(p => !pageOnly(p.id));
    const done = lv.filter(p => stats.get(p.id).level >= 4).length;
    return `<section class="group"><h2>${esc(g)}${lv.length ? `<span class="read">${done}/${lv.length}</span>` : ''}</h2>
      <div class="grid">${pts.map(p => cardHTML(p, stats.get(p.id), true)).join('')}</div></section>`;
  }).join('');
}
/* ---------- 学习页：一个知识点的文法重点、变化规则、容易搞混，加上它的练习题 ----------
   讲解存在题库的 points[].learn（篇幅由内容检查管）；没有 learn 的知识点只有标题和题。
   从地图、结算的卡片，做题时字幕条上的「上一题」，结算右边答错的题进来；返回回到来的地方，做题的进度不丢。 */
const ansLang = it => (it.oz ? 'zh-Hans' : 'ja');
// 讲解里日语写在「」里，换成日语字体。八个字以内的连同引号不从中间折行（不然会折成「な／い」）
const jaMark = t => esc(t).replace(/「([^」]*)」/g, (m, s) => ([...s].length <= 8 ? `<span class="w">「<span lang="ja">${s}</span>」</span>` : `「<span lang="ja">${s}</span>」`));
// 一道题写成一行：有空的把答案填回去；中文题干后面接答案；听力题写原文；变形、读法题写成「题干　考什么　答案」
// rb：听力句子的原文带上注音（furi）。只在学习页的题目列表和「刚才那一题」用：逐词的读音从解释里挪到了原文上，
// 学习页不画就一处都看不到读音了。字幕条的「上一题」是定高、不折行的一条，结算右边答错的题是一行一题，这两处不加
// rb 时文法题也用只管显示的 qShow、aShow：读音标在汉字上方，名词修饰这类题再用颜色标出成分（2026-11-15）。
// btn：重听的喇叭（「刚才那一题」才给），接在要念的那一段后面：句子的题放在句子末尾（跟着句子折行），念答案的放在答案后面
function lineHTML(it, rb, btn = '') {
  const show = rb && it.skill !== 'listening';
  const aIn = show ? showHTML(it.aShow || it.answer) : esc(it.answer);
  const a = `<b class="a${rbCls(aIn)}" lang="${ansLang(it)}">${aIn}</b>`;
  const span = (lang, h, b = '') => `<span lang="${lang}"${rbCls(h) ? ' class="rb"' : ''}>${h}${b}</span>`;
  if (it.skill === 'listening') {
    // 成段的对话只印第一句（去掉「Ａ：」），不然六行的原文会把只有两行高的「上一题」和题目列表撑破
    const ja = it.clip ? String(it.script || '').split('\n')[0].replace(/^[Ａ-Ｚ]：/, '') + '…' : it.script || it.audio || '';
    const jaH = rb && it.furi && !it.clip ? furi(it.furi) : esc(ja);
    return `${span('ja', jaH, btn)}<span class="k">${esc(it.q)}</span>${a}`;
  }
  const q = show ? it.qShow || it.q : it.q;
  if (!it.qz && it.q.includes('（　）')) {
    if (show) return span('ja', showHTML(q, a), btn);   // 答案填回空里；空被哪种成分包着，答案就在那一层里面
    const [x, y] = it.q.split('（　）'); return `<span lang="ja">${esc(x)}${a}${esc(y)}${btn}</span>`;
  }
  // 题干是中文：念的是日语的答案时喇叭跟着答案，念的是题干里「」的日语时喇叭在题干末尾
  if (it.qz) return !it.oz && isJa(it.answer) ? `${span('zh-Hans', show ? showHTML(q) : esc(q))}${a}${btn}` : `${span('zh-Hans', show ? showHTML(q) : esc(q), btn)}${a}`;
  const k = `<span class="k">${esc((it.hint || '').replace(/^用假名写出|^写出/, ''))}</span>`;
  return !it.oz && isJa(it.answer) ? `${span('ja', show ? showHTML(q) : esc(q))}${k}${a}${btn}` : `${span('ja', show ? showHTML(q) : esc(q), btn)}${k}${a}`;   // 念答案的（变形、读法）喇叭跟着答案
}
const missesOf = id => log.filter(r => r.item === id && r.ok === false);
const pointOf = it => (it ? pointById.get(it.points[0]) : null);
/* 单词的页：一个词的所有题（2026-11-14 第三段）。同一个词靠 Core.wordKey 认（有 word 看 word，没有看题干），和对照计划、摸底同一个口径。
   读法：这个词的读音题的答案（词本身全是假名的不写）。意思：先用意思题的答案，再用「看中文写日语」的题干；
   这两种题都没有的词（多是只出了读音题的汉字词），用这个词的题的解释第一句「词（读法），意思。」里的意思；拆不出来就不写这一行。 */
let wordMemo = null;   // 题库读进来以后就不变，按词分好记住
const wordsOf = () => wordMemo || (wordMemo = Core.wordGroups(content.items));
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// ==word-class start== CYR-92 查看单词时标明词类：第一类／第二类／第三类动词（含例外）、い形容词、な形容词
// 用法：wordClassLabel(word, {reading, zh, verbTable})
//   word      题目里的 it.word（日语原形，可带汉字，也可只有假名）
//   reading   可选，读音（平假名或片假名）。只有假名的同形词（いる、かえる、きる…）靠它和 zh 分辨
//   zh        可选，中文意思（如 it.answer）。同形异义的假名词用来分辨，比如「いる」写“需要”就是要る
//   verbTable 可选，content/verbs-table.json 的 verbTable（{verbs:[{w,r,cls,k}]}），传了就以它为准补充动词
// 返回：标签字符串，如「第一类动词」「第一类动词（例外：…）」「い形容词」；不是动词/形容词或词表里没有的词返回 ''（不猜）。
// 不按词尾猜：动词和形容词都来自下面逐词核对过的词表（content/ 公开题库里出现的全部动词、形容词，加少量常用词），
// 只有「〜する」「〜来る」结尾的复合动词按规则归第三类——这两个结尾本身就决定了变法。
const WC_LABEL = {v1: '第一类动词', v2: '第二类动词', v3: '第三类动词', ai: 'い形容词', na: 'な形容词'};
const WC_LEX = (() => {
  const m = new Map();
  const add = (cls, s, note) => s.trim().split(/\s+/).forEach(w => m.set(w, note ? {cls, note} : {cls}));
  // 第一类（五段）
  add('v1', `会う 合う 洗う 言う 歌う 買う 使う 違う 手伝う 笑う 拾う 払う 吸う 通う 向かう 行う 落ち着く 伺う もらう かまう 思う 習う 貰う
 書く 聞く 歩く 働く 置く 着く 付く 空く 開く 沸く 焼く 泣く 鳴く 動く 続く 驚く 履く 咲く 引く 弾く 吹く 磨く 乾く 渇く すく いただく 頂く 戴く 叩く 届く 抱く 描く 招く 除く
 泳ぐ 急ぐ 騒ぐ 脱ぐ
 話す 出す 返す 貸す 消す 押す 渡す 差す 探す 捜す 直す 落とす 起こす 壊す 写す 足す 沸かす 申す 致す 引っ越す 思い出す 引き出す 降り出す なくす 無くす 動かす 回す 指す
 待つ 持つ 立つ 打つ 勝つ 役に立つ 育つ
 死ぬ
 遊ぶ 呼ぶ 飛ぶ 運ぶ 選ぶ 喜ぶ 並ぶ 学ぶ
 飲む 読む 住む 休む 済む 止む やむ 踏む 包む 噛む 盗む 込む 混む 進む 楽しむ 頼む 編む 生む 産む 望む
 分かる わかる 終わる 始まる 止まる 泊まる 閉まる 曲がる 上がる 下がる 集まる 決まる 変わる 見つかる かかる 掛かる 助かる 座る 取る 撮る 降る 乗る 登る 売る 作る 送る 残る 祈る 踊る 渡る 曇る 鳴る 貼る 張る 太る 怒る 謝る 眠る 通る 光る 戻る 寄る 移る 飾る 回る 直る 治る 触る 釣る 塗る なる 成る やる 困る 守る 頑張る 亡くなる なくなる 無くなる 終る 叱る 断る 起こる 写る 映る 被る 計る 測る 量る
 ご覧になる おいでになる お休みになる`);
  // 第一类里的例外
  add('v1', '帰る', '例外：「え段＋る」，按第一类变化');
  add('v1', '入る はいる 要る 知る 切る 走る 滑る 減る 喋る しゃべる 照る 蹴る 握る 限る 参る 混じる 焦る 茂る 湿る 散る 嘲る 遮る 覆る 甦る 蘇る', '例外：「い段/え段＋る」，按第一类变化');
  add('v1', '行く いく ゆく', '例外：て形是「行って」，不是「行いて」');
  add('v1', 'ある 有る 在る', '例外：ない形是「ない」，不是「あらない」');
  add('v1', 'いらっしゃる おっしゃる なさる くださる 下さる', '例外：ます形是「〜います」，不是「〜ります」');
  add('v1', '問う', '例外：て形是「問うて」');
  // 第二类（一段）
  add('v2', `食べる 見る 寝る 起きる 着る 出る 居る 似る 煮る 得る 経る
 やめる 辞める 止める 伝える 始める 痩せる 迎える 倒れる 負ける 調べる ほめる 褒める 下げる 足りる 壊れる いじめる 生きる 捕まえる 揺れる 植える 建てる 片付ける 捨てる 差し上げる 届ける 慣れる 増える 取り替える 暮れる 決める 受ける 汚れる 過ぎる 尋ねる 落ちる 申し上げる 訪ねる 続ける 乗り換える 漬ける 知らせる 集める 割れる 逃げる 変える 替える 換える 代える 焼ける 立てる 比べる くれる 呉れる 投げる 冷える 連れる 育てる 見つける 考える 別れる 濡れる 間違える 浴びる あびる 降りる 下りる 生まれる 産まれる つける 付ける 点ける 勤める 務める 見せる 消える 借りる 晴れる 忘れる できる 出来る 締める 答える 出かける 出掛ける 閉める 入れる 教える 疲れる あげる 上げる 開ける 覚える 遅れる 着替える 数える 感じる 信じる 閉じる 案じる かける 掛ける 欠ける 越える 超える 見える 聞こえる 生える 抱える 与える 加える 支える 混ぜる 並べる 留める 預ける 助ける 避ける 分ける 溶ける 解ける 流れる 離れる 伸びる 延びる いる`);
  // 第三类
  add('v3', 'する 来る くる');
  // い形容词
  add('ai', `大きい 小さい 高い 安い 長い 短い 新しい 古い 多い 少ない 早い 速い 遅い 近い 遠い 広い 狭い 重い 軽い 強い 弱い 暑い 寒い 熱い 厚い 冷たい 暖かい 温かい 涼しい ぬるい
 明るい 暗い 白い 黒い 赤い 青い 黄色い 丸い 太い 細い 浅い 深い 薄い 堅い 硬い 固い 柔らかい 細かい 甘い 辛い 苦い 痛い 眠い 怖い 恐い 汚い 危ない 低い 若い
 おいしい 美味しい まずい 不味い うまい 上手い 旨い 面白い おもしろい つまらない 楽しい 嬉しい うれしい 悲しい 寂しい 恥ずかしい 忙しい 欲しい 難しい 易しい 優しい 正しい 美しい 厳しい 珍しい 詳しい 親しい 激しい
 すばらしい 素晴らしい すごい 凄い ひどい 酷い うるさい かわいい 可愛い おかしい よろしい 宜しい 偉い 狡い ずるい くさい 臭い 痒い 酸っぱい 眩しい`);
  add('ai', 'いい 良い よい', '例外：「いい」变化时用「よ」：よくない、よかった');
  // な形容词
  add('na', `静か 便利 不便 簡単 大事 大切 残念 無理 安全 危険 熱心 立派 十分 変 確か 盛ん 特別 普通 自由 必要 複雑 丁寧 適当 急 本当 結構 別 大丈夫 丈夫 一生懸命 だめ 駄目 まっすぐ 真っ直ぐ
 いろいろ 色々 にぎやか 賑やか ソフト 大変 嫌 邪魔 好き 大好き 上手 下手 元気 暇 親切 失礼 素敵 得意 苦手 真面目 まじめ 様々 楽 ハンサム 健康 平気 迷惑 正直 心配 反対`);
  add('na', 'きれい 綺麗 有名 嫌い 大嫌い ていねい', '例外：以「い」音结尾，接名词时加「な」');
  add('na', '同じ', '例外：接名词不加「な」：同じ人');
  // verbs-table.json 里列的其他写法
  add('v1', '召し上がる');
  add('ai', '悪い');
  add('v1', '掛る 懸かる 懸る はく 穿く 佩く 帯く 遣る 折る 構う 間に合う');
  add('v2', '懸ける 苛める 虐める 折れる ぬれる 誉める 賞める 称める 讃める');
  return m;
})();
// 只有假名、会碰上同形异义的动词：读音一样、类别不同。zh 里出现前面的字就取那一类
const WC_KANA_HOMO = {
  'いる': [[/需要|要/, 'v1', '要る', '例外：「い段＋る」，按第一类变化'], [/在|有|居/, 'v2', '居る']],
  'かえる': [[/回|归/, 'v1', '帰る', '例外：「え段＋る」，按第一类变化'], [/换|变|改/, 'v2', '変える・替える']],
  'きる': [[/切|剪|砍|挂断/, 'v1', '切る', '例外：「い段＋る」，按第一类变化'], [/穿/, 'v2', '着る']],
  'ねる': [[/睡|躺/, 'v2', '寝る'], [/揉|推敲/, 'v1', '練る']],
  'へる': [[/减|少/, 'v1', '減る', '例外：「え段＋る」，按第一类变化'], [/经/, 'v2', '経る']],
  'しる': [[/知|懂/, 'v1', '知る', '例外：「い段＋る」，按第一类变化']],
};
// 汉字写法相同、读音不同类别也不同的词：按读音分
const WC_BY_READING = {'為る': {'する': 'v3', 'なる': 'v1'}};
const wcKata = s => String(s || '').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
function wordClass(word, opts = {}) {
  const w = String(word || '').trim().replace(/[〜～]/g, '');
  if (!w) return null;
  const kana = wcKata(w), zh = String(opts.zh || '');
  // 假名同形词：有意思就分辨，分不出来就两类都写上，不挑一个猜
  const homo = Object.hasOwn(WC_KANA_HOMO, kana) && kana === w ? WC_KANA_HOMO[kana] : null;
  if (homo) {
    const hit = zh && homo.find(([re]) => re.test(zh));
    if (hit) return {cls: hit[1], note: hit[3] || '', kanji: hit[2]};
    if (homo.length > 1) return {cls: 'ambig', note: homo.map(h => `${h[2]}是${WC_LABEL[h[1]]}`).join('，')};
  }
  if (Object.hasOwn(WC_BY_READING, w)) {
    const r = WC_BY_READING[w], cls = r[wcKata(opts.reading)];
    if (cls) return {cls, note: ''};
    return {cls: 'ambig', note: Object.entries(r).map(([k, c]) => `读${k}是${WC_LABEL[c]}`).join('，')};
  }
  const vt = opts.verbTable && opts.verbTable.verbs;
  if (vt) {
    const rd = wcKata(opts.reading);
    const v = vt.find(x => x.w === w && (!rd || !x.r || x.r === rd)) || vt.find(x => (x.k || []).includes(w));
    if (v) {
      const cls = {u: 'v1', ru: 'v2', suru: 'v3', kuru: 'v3'}[v.cls];
      const lex = WC_LEX.get(w);
      if (cls) return {cls, note: lex && lex.cls === cls ? lex.note || '' : ''};
    }
  }
  const e = WC_LEX.get(w);
  if (e) return {cls: e.cls, note: e.note || ''};
  // 复合的第三类：「勉強する」「コピーする」「持って来る」——结尾的する/来る本身决定变法（「愛する」这类一字汉语＋する也按第三类教）
  if (w.length > 2 && /する$/.test(w)) return {cls: 'v3', note: ''};
  if (w.length > 2 && /(?:て|で)(来る|くる)$/.test(w)) return {cls: 'v3', note: ''};
  return null;
}
function wordClassLabel(word, opts = {}) {
  const c = wordClass(word, opts);
  if (!c) return '';
  if (c.cls === 'ambig') return `看写法：${c.note}`;
  return WC_LABEL[c.cls] + (c.note ? `（${c.note}）` : '');
}
// ==word-class end==

function wordFacts(w) {
  const list = wordsOf().get(w) || [];
  const read = KANA.test(w) ? '' : ((list.find(i => !i.qz && KANA.test(i.answer) && i.answer !== w) || {}).answer || '');
  let mean = (list.find(i => i.oz) || {}).answer || (list.find(i => i.qz) || {}).q || '';
  if (!mean) {
    const re = new RegExp(`^${reEsc(w)}(?:（[^）]*）)?，([^。]+)。`);
    for (const i of list) { const m = re.exec(i.why || ''); if (m) { mean = m[1]; break; } }
  }
  // 例句：ex 里有 ja 就算有（来源那句没注音时没有 furigana，2026-11-17 起照样出，只是不带读音）
  const ex = (list.find(i => i.ex && (typeof i.ex.furigana === 'string' || (typeof i.ex.ja === 'string' && i.ex.ja))) || {}).ex || null;
  return {list, read, mean, ex};
}
// 读法题（题干就是那个词，答案是读音：看汉字选读音、看汉字打读音）的中文意思，和词页上「意思」那一行同一个来源。别的题、查不到意思的词是空的
const readMean = it => (it && it.skill === 'vocab' && !it.qz && !it.oz && it.q === Core.wordKey(it) && wordsOf().has(it.q) ? wordFacts(it.q).mean : '');
// 读法选择题答错时，他选的那串假名是题库里哪个词、什么意思（2026-11-14 他要的）。只从题库里找：读法正好是这串假名的词，
// 意思和词页同一个来源；最多列两个，找不到就不写。按读法分好记住（题库读进来以后就不变）
let readMemo = null;
function wordsByRead() {
  if (readMemo) return readMemo;
  readMemo = new Map();
  for (const w of wordsOf().keys()) {
    const f = wordFacts(w), r = f.read || (KANA.test(w) ? w : '');
    if (!r || !f.mean) continue;
    if (!readMemo.has(r)) readMemo.set(r, []);
    readMemo.get(r).push({w, mean: f.mean});
  }
  return readMemo;
}
function pickedHTML(it, given) {
  if (!it || it.skill !== 'vocab' || it.type !== 'choice' || it.qz || it.oz || it.q !== Core.wordKey(it)) return '';
  const g = String(given);
  if (g === it.answer) return '';
  const hits = (wordsByRead().get(g) || []).filter(x => x.w !== it.q).slice(0, 2);
  if (!hits.length) return '';
  // 全是假名的词就是这串假名本身，只写意思（不然成了「のど 是「のど」」）。意思里本来就有「；」，两个词之间用句号分开
  const one = x => (x.w === g ? esc(x.mean) : `「<span lang="ja">${esc(x.w)}</span>」，${esc(x.mean)}`);
  return `<span class="q-pick">你选的 <span lang="ja">${esc(g)}</span> 是${hits.map(one).join('。也可能是')}。</span>`;
}
// 一道题属于哪一页：单词题进这个词的页，别的进它的知识点
const pageOf = it => (it.skill === 'vocab' && wordsOf().has(Core.wordKey(it)) ? {kind: 'w', id: Core.wordKey(it)} : {kind: 'p', id: it.points[0]});
const pageNameHTML = pg => (pg.kind === 'w' ? `<span lang="ja">${esc(pg.id)}</span>` : esc(pointById.get(pg.id).name));
// 一个知识点的题都是单词题：地图上单词的卡片。这种页列词，不列题
const pointItems = pid => content.items.filter(i => i.points.includes(pid));
const isWordPoint = pid => { const l = pointItems(pid); return l.length > 0 && l.every(i => i.skill === 'vocab'); };
/* 只讲知识、不出题的页（2026-11-15，content/know.json，比如「日期的念法」）：自己没有题，讲解里 learn.words 列着题库里已有的词。
   页上一个词一行（点进词页），「练这 N 题」把这些词的题算进来；词页上有回到这一页的链接。题库里已经没有的词跳过 */
const learnWords = p => (p && p.learn && Array.isArray(p.learn.words) ? p.learn.words.filter(w => typeof w === 'string' && wordsOf().has(w)) : []);
let pageOnlyMemo = null;   // 题库读进来以后就不变：下面一道题都没有的知识点
const pageOnly = pid => (pageOnlyMemo || (pageOnlyMemo = new Set(content.points.filter(p => !content.items.some(i => i.points.includes(p.id))).map(p => p.id)))).has(pid);
const pointsOfWord = w => content.points.filter(p => learnWords(p).includes(w));
// 例句的注音：{漢字|かな} 写成 ruby；读音以 # 开头的是来源里标了不注的
const furi = s => esc(s).replace(/\{([^|}]+)\|([^}]+)\}/g, (_, k, r) => (r.startsWith('#') ? k : `<ruby>${k}<rt>${r}</rt></ruby>`));
/* 解释里的「漢字（かな）」：读音标到汉字上方，括号不要了（2026-11-15 他要的）。题库里的 why 一个字不动，只改显示；
   送假名对得上的只标在汉字上，对不上的原样留着括号（Core.rubySplit）。带了注音的那一块加 rb，行距要拉开 */
const rubyHTML = s => Core.rubySplit(s).map(x => (typeof x === 'string' ? esc(x) : x.map(([k, r]) => (r ? `<ruby>${esc(k)}<rt>${esc(r)}</rt></ruby>` : esc(k))).join(''))).join('');
const rbCls = h => (h.includes('<ruby') ? ' rb' : '');
/* 学习页上只管显示的 qShow、aShow、whyShow（Core.showParts 拆）：{漢字|かな} 画成 ruby（# 是故意不注），⟦m:⟧ ⟦n:⟧ ⟦v:⟧ 是成分，
   画成 seg-m（修饰名词的那一串，浅色的底）、seg-n（名词的字色）、seg-v（动词的字色）。blank 是填回空里的答案；普通的字照 rubyHTML（解释里的「漢字（かな）」） */
const showHTML = (s, blank) => Core.showParts(s).map(p => (p[0] === 'text' ? rubyHTML(p[1])
  : p[0] === 'furi' ? (p[2] === '#' ? esc(p[1]) : `<ruby>${esc(p[1])}<rt>${esc(p[2])}</rt></ruby>`)
  : p[0] === 'open' ? `<span class="seg seg-${p[1]}">` : p[0] === 'close' ? '</span>' : blank !== undefined ? blank : '（　）')).join('');
/* 「文法重点」的 whatShow（2026-12-08，CYR-70）：⟦p:…⟧ 句型画成主题主色的字加浅底，⟦e:…⟧ 解释画成 --hot2 的字。
   原文 what 一个字不动；whatShow 写坏了（Core.whatShowErrs 有错）照没有这个字段画。只管显示：不念、不进记录 */
const whatLines = l => (l.whatShow !== undefined && !Core.whatShowErrs(l).length
  ? l.whatShow.map(s => Core.whatParts(s).map((p, i, a) => (p[0] === 'text' ? jaMark(p[1])
    // 句型八个字以内（不算「」）整块不折行，免得「て形」断成两行；更长的照常折，浅底每段带边（box-decoration-break）
    : p[0] === 'open' ? `<span class="wt wt-${p[1]}${p[1] === 'p' && a[i + 1] && a[i + 1][0] === 'text' && [...a[i + 1][1].replace(/[「」]/g, '')].length <= 8 ? ' w' : ''}">` : '</span>')).join(''))
  : l.what.map(jaMark));
const whyShowHTML = it => (it.whyShow ? showHTML(it.whyShow) : rubyHTML(it.why || ''));

let learnFrom = 'map', learnStack = [], pendAdv = false;   // pendAdv：进学习页时正等着自动跳到下一题，回来再跳
const learnTop = () => learnStack[learnStack.length - 1] || null;
// 进学习页。pg 是 {kind: 'p' 知识点 | 'w' 单词, id}；pin 是置顶的那一题 {id, ans, ok}
function openPage(pg, pin) {
  if (!pg || (pg.kind === 'w' ? !wordsOf().has(pg.id) : !pointById.has(pg.id)) || launching) return;
  // 先把这一页画出来，画成了才改「从哪来」「等着跳的那一题」：画到一半抛错的话，什么都不动，还停在原来那一屏
  const fresh = view !== 'learn', stack0 = learnStack, from0 = learnFrom;
  if (fresh) { learnFrom = view; learnStack = []; } else learnStack = learnStack.slice();
  learnStack.push({kind: pg.kind, id: pg.id, pin: pin || null});
  try { renderLearn(); } catch (e) {
    learnStack = stack0; learnFrom = from0;
    console.error('学习页画不出来', e);
    return;
  }
  sfx.tick();
  if (fresh) {
    if (view === 'play') {
      // 做题做到一半：答对正在等自动跳的，先不跳，回来时再跳到下一题。
      // 在这里就跳的话，换阶段的横幅、最后一题之后的结算，都会在看不见的地方放掉（2026-11-14 复核时发现）
      if (autoAdv) { clearTimeout(advT); autoAdv = false; pendAdv = true; }
      hush(); skipBanner(); disarmDk();
      // 焦点别留在藏起来的输入框里，不然在学习页里打字、按回车会落到那道看不见的题上
      const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur();
    }
  }
  if (view === 'learn') { scrollTo(0, 0); enterView('learn', 1); } else nav('learn');
}
const openLearn = (pid, pin) => openPage({kind: 'p', id: pid}, pin);
function learnBack() {
  learnStack.pop();
  if (learnTop()) { renderLearn(); scrollTo(0, 0); enterView('learn', -1); return; }
  if (inClinicStep()) { goHome(); return; }   // 诊所打开的那一道的学习页：返回就是离开诊所，回主界面（做过的不丢）
  // 诊所里答对、等着自动跳的时候去了别的学习页：回来时照诊所的走法，下一道先进它的学习页（不直接出题）
  if (learnFrom === 'play' && pendAdv && mode === 'clinic' && clinicRun && !clinicRun.done) { pendAdv = false; return advance(); }
  nav(learnFrom, {dir: -1});
  if (learnFrom !== 'play') return;
  const adv = pendAdv; pendAdv = false;
  if (adv) showCurrent();   // 进来之前等着跳的那一下，现在跳。它自己会计时、放听力题的声音
  // 做题页要等退场动画完了才真的露出来：这时再对准焦点（只在触摸设备上）、重新计时（早了的话输入框还藏着，焦点落不上去）。
  // 刚跳过题的不能再整个 armQ 一遍：下一题是听力题时会把声音放两遍、plays 记成 2
  setTimeout(() => {
    if (view !== 'play') return;
    if (!adv) return armQ();
    renderPhases();   // 上面跳题时做题页还藏着，阶段条没画（藏着量不到宽度）：露出来了补画一次，跨阶段、进结算时才对得上
    if (cur && !locked) { cur.shownAt = Date.now(); if (cur.item.type === 'input' && !hasKbd()) inBox.focus({preventScroll: true}); }   // 有实体键盘的设备不自动对焦
  }, RM ? 0 : OUT_MS + 40);
}
/* 讲解表的版面（2026-12-08，CYR-55「例句排版过于密集」）。只改怎么画，题库一个字不动。
   带例句栏的表：有一栏的每一格都是一串日语，至少一半的格里有带中文的组（[日语, 中文]），并且其中最长的日语超过 6 个字
   （按空格拆开数，「買う 買って 買った」这种变化串算三个短词）。合这个条件的栏有几个取最后一个。
   这种表在电脑宽度上例句另起一行写中文、两组以上的加序号（a. b. c.，CSS 计数器画的，不进文字、不念）；手机宽度上一行一张卡。
   第一栏是日语大字的那五张（p-place 这类，他认可过的）电脑宽度上一点不动，只在手机宽度上成卡。别的表（变化表、只列短词的、整张中文的）照旧是表 */
const RULE_SHORT = 6;
const rulePairs = c => Array.isArray(c) ? c.filter(u => Array.isArray(u) && u[1]) : [];
const ruleLong = c => Math.max(0, ...rulePairs(c).map(u => Math.max(0, ...String(u[0]).split(' ').map(w => [...w].length))));
function ruleShape(rule) {
  const n = rule.rows.length; let ex = -1;
  for (let k = 0; k < rule.head.length; k++) {
    const cells = rule.rows.map(r => r[k]);
    if (!cells.every(Array.isArray)) continue;
    if (cells.filter(c => rulePairs(c).length).length * 2 >= n && Math.max(0, ...cells.map(ruleLong)) > RULE_SHORT) ex = k;
  }
  const big = Number.isInteger(rule.big) ? rule.big : undefined;
  const jaBig = big !== undefined && n > 0 && rule.rows.every(r => Array.isArray(r[big]));
  return {ex, big, jaBig, head: rule.head};
}
// 手机卡里例句加粗的字：第一栏的日语（一串日语就是每一组；一段字里「」引的；没有「」时整段只由假名、汉字、〜～・／组成、有假名、每串汉字后面紧跟假名的才算），
// 去掉首尾的「〜」「～」和空白，有「・」「／」的拆开，不到 2 个字的不找。只照原样找，不按活用形去变
const RULE_KANA = /[぀-ゟ゠-ヿ]/;
function ruleTerms(c) {
  let js = [];
  if (Array.isArray(c)) js = c.map(u => String(Array.isArray(u) ? u[0] : u));
  else {
    const s = String(c), q = [...s.matchAll(/「([^」]*)」/g)].map(m => m[1]);
    if (q.length) js = q;
    else if (/^[぀-ゟ゠-ヿ一-鿿々〜～／\s？！]+$/.test(s) && RULE_KANA.test(s) &&
      [...s.matchAll(/[一-鿿々]+/g)].every(m => RULE_KANA.test(s[m.index + m[0].length] || ''))) js = [s];
  }
  const out = [];
  for (const j of js) for (const part of j.split(/[・／]/)) {
    const t = part.replace(/^[〜～\s]+|[〜～\s]+$/g, '');
    if ([...t].length >= 2 && !out.includes(t)) out.push(t);
  }
  return out.sort((a, b) => b.length - a.length);   // 长的先找
}
function ruleHit(w, terms) {
  if (!terms || !terms.length) return esc(w);
  let out = '', i = 0;
  while (i < w.length) {
    const t = terms.find(x => w.startsWith(x, i));
    if (t) { out += `<b class="hit">${esc(t)}</b>`; i += t.length; } else { out += esc(w[i]); i += 1; }
  }
  return out;
}
// 对照表的一格。big 是这张表里用大字的那一栏（一行里最要紧的那一个，比如助词本身）；没指定时第二栏加粗。
// 一格是一段中文，或者一串日语；日语的每一组可以带中文意思（[日语, 中文]），带了就一组占一行。
// sh 是 ruleShape 的结果，terms 是这一行第一栏里要在例句里加粗的字（只在手机卡里变粗）
function ruleCell(c, k, big, sh, terms, dateRow = false) {
  const cls = [k === big ? 'big' : big === undefined && k === 1 && Array.isArray(c) ? 'hi' : ''];   // 加粗只给日语的格子，一整句中文不加粗
  const ext = !!sh && sh.ex >= 0;
  if (k === big && !Array.isArray(c)) cls.push('zb');   // 大字那一栏放的是中文：改成正文加粗，八个字以内不折行
  if (ext && k === sh.ex) { cls.push('xc'); if (ruleLong(c) > RULE_SHORT) cls.push(rulePairs(c).length >= 2 ? 'xl xn' : 'xl'); }
  else if (ext && k === 0) cls.push('rh', Array.isArray(c) ? 'rhj' : 'rhz');   // 手机卡的第一行
  const lab = ext && k !== sh.ex && k !== 0 && sh.head[k] ? ` data-h="${esc(sh.head[k])}"` : '';   // 手机卡里这一行前面的标签（表头）
  if (!Array.isArray(c)) return `<td class="${cls.filter(Boolean).join(' ')}${[...c].length <= (cls.includes('zb') ? 8 : 10) ? ' s' : ''}"${lab}>${jaMark(c)}</td>`;   // 十个字以内的格子不折行（不然「一类动词」会折成两行）
  const hit = ext && k === sh.ex ? terms : null;
  return `<td class="${cls.filter(Boolean).join(' ')}"${lab}>${c.map(u => {
    const [ja, zh] = Array.isArray(u) ? u : [u, ''];
    const words = f => String(ja).split(' ').map(w => `<span${[...w].length <= 8 ? ' class="w"' : ''}>${f(w)}</span>`).join('');   // 八个字以内的词不拆开，整句可以折行
    const plain = words(esc), bold = hit ? words(w => ruleHit(w, hit)) : plain;
    // 有要加粗的字时另画一份带 <b> 的（jh，只在手机卡里露出来），电脑宽度照旧是原样那一份（jp）：
    // <b> 把一串字切成几段，浏览器折行的位置会变（x4-te-miru 的「作っ／てみたいです」），电脑上那五张日语大字的表要一点不变
    const j = bold === plain ? `<span class="j" lang="ja">${plain}</span>` : `<span class="j jp" lang="ja">${plain}</span><span class="j jh" lang="ja">${bold}</span>`;
    const reading = dateRow && k === 1 && /日 ([ぁ-ゖ]+)$/.exec(ja);
    const audio = reading ? `<button class="btn ico replay date-read" type="button" data-reading="${reading[1]}" aria-pressed="false" aria-label="朗读${reading[1]}">${SPEAKER}</button>` : '';
    return `<span class="u${zh ? ' pair' : ''}">${j}${audio}${zh ? `<span class="z">${esc(zh)}</span>` : ''}</span>`;
  }).join('')}</td>`;
}
function ruleTable(rule, dateRow = false) {
  const sh = ruleShape(rule), big = sh.big, ext = sh.ex >= 0;
  const cls = ['rule', big !== undefined ? 'keyed' : '', ext ? 'ext' : '', ext && !sh.jaBig ? 'exw' : '', ext && sh.jaBig ? 'jbig' : '',
    ext ? `x${rule.head.length}e${sh.ex}` : ''].filter(Boolean).join(' ');
  return `<table class="${cls}"><thead><tr>${rule.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rule.rows.map(r => {
    const terms = ext && sh.ex !== 0 ? ruleTerms(r[0]) : null;
    return `<tr>${r.map((c, k) => ruleCell(c, k, big, sh, terms, dateRow)).join('')}</tr>`;
  }).join('')}</tbody></table>`;
}
function exHTML(it, m) {
  const last = m[m.length - 1];
  const rec = last ? `<p class="rec"><span class="miss">答错过 ${m.length} 次</span><span class="said">${esc(String(last.d).slice(5))} ${last.dk ? '你点了不知道' : `你答了「<b lang="${ansLang(it)}">${esc(last.ans || '')}</b>」`}</span></p>` : '';
  const whyH = whyShowHTML(it);   // 解释空着的（原文上标了读音的听力题）不留空行
  const btn = REPLAY_IN_LIST ? replayBtnHTML(it) : '';
  return `<li class="ex${m.length ? ' missed' : ''}" data-item="${esc(it.id)}"><p class="line">${lineHTML(it, true, btn)}</p>${whyH ? `<p class="why${rbCls(whyH)}">${whyH}</p>` : ''}${rec}</li>`;
}
/* 做题做到一半进来的学习页：这一组里还要出、今天还没答过的题先遮住答案（2026-12-06）。
   不然看完回去再答，记下的就是「第一次就答对」（知识点卡上去学习页的链接答完才出，是同一个道理）。
   遮哪些：这一组还排着的题（各阶段的 queue，含当前这一题）里，在这一组里还没答过的。答错了、等着重问的不遮
   （答错时页面本来就亮出了正确答案）。置顶的「刚才那一题」永远不遮。
   怎么认「在这一组里答过」：sess.wrongItems。还排着又答过的题，只能是在这一组里第一次就答错、一直没答对的（答对过就不排了；
   同一道题当天答错满 3 条（RETRY_MAX）也不排了；摸底题答过就不排），正好都在 wrongItems 里。今天课表里答过、现在又排进加练或自选的题，在那一组里还没答过，照样遮。
   不遮：从地图、主界面、结算进来的（结算时这一组已经没有排着的题）；错题诊所（本来就是先看学习页再答）。 */
function maskedIds(pinId) {
  if (learnFrom !== 'play' || mode === 'clinic' || !sess) return null;
  const q = queueOf(sess); if (!q.length) return null;
  const tried = new Set(sess.wrongItems || []);
  const out = new Set(q.filter(i => !tried.has(i.id) && i.id !== pinId).map(i => i.id));
  return out.size ? out : null;
}
/* 上面遮住的题里，单词题是哪些词（2026-12-06 补修）。加练、自选、「练这 N 题」不按词去重，同一组里可以同时排着一个词的几道题：
   这些词在学习页上出现的地方，读法、意思都写「答完再看」。这个词的词页上，「练习题」里它的每一道题都遮（不只排着的那几道，
   别的题的答案就是读法或意思）；别的页上列这个词的那一行（词组的页、知识页的词表），读法、意思那两格遮，词本身照旧。 */
function maskedWords(mask) {
  if (!mask) return null;
  const out = new Set();
  for (const id of mask) { const it = itemById.get(id); if (it && it.skill === 'vocab' && wordsOf().has(Core.wordKey(it))) out.add(Core.wordKey(it)); }
  return out.size ? out : null;
}
const MASK_TXT = '答完再看';
// 遮住的题：只出题干（和做题页上看到的一样，不带读音、不填答案；听力题只有题目说明），下面一行「答完再看」。
// 单词题里题干是中文（qz，看中文写日语）的，题干就是同一个词选意思那道题的答案、词页上遮住的那个意思：题干换成「答完再看」，
// 提示也不出（「来自英语 …」、挖空的例句也透出意思）（2026-12-06 补修二、补修三）。文法题、听力题照旧出题干和提示
function maskHTML(it) {
  const zhWord = it.skill === 'vocab' && it.qz;
  const hint = it.hint && !zhWord ? `<span class="k">${esc(it.hint)}</span>` : '';
  const q = zhWord ? `<span lang="zh-Hans">${MASK_TXT}</span>` : `<span lang="${it.qz ? 'zh-Hans' : 'ja'}">${esc(it.q)}</span>`;
  return `<li class="ex masked" data-item="${esc(it.id)}" data-masked="1"><p class="line">${q}${hint}</p>${zhWord ? '' : `<p class="k">${MASK_TXT}</p>`}</li>`;   // 题干已经换成「答完再看」的，下面不再写一遍
}
const pinHTML = (pinIt, pin, misses = []) => {
  if (typeof pin.ok === 'boolean') {
    return `<section class="pin in" id="lPin" data-item="${esc(pinIt.id)}"><span class="k">刚才那一题</span><p class="line">${lineHTML(pinIt, true, replayBtnHTML(pinIt, true))}</p>
    <p class="said ${pin.ok ? 'ok' : 'no'}">${pin.ok ? '你答对了' : pin.dk ? '你点了不知道' : `你答了「<span lang="${ansLang(pinIt)}">${esc(pin.ans || '')}</span>」`}</p>${pinWhy(pinIt)}</section>`;
  }
  const head = inClinicStep() ? `错题诊所 · 第 ${clinicRun.idx + 1}/${clinicRun.items.length} 道` : '这一道题';
  const last = misses[misses.length - 1];
  const said = last ? `<p class="said no">答错过 ${misses.length} 次 · 最近一次${last.dk ? '你点了不知道' : `你答了「<span lang="${ansLang(pinIt)}">${esc(last.ans || '')}</span>」`}</p>` : '';
  return `<section class="pin in" id="lPin" data-item="${esc(pinIt.id)}"><span class="k">${esc(head)}</span><p class="line">${lineHTML(pinIt, true, replayBtnHTML(pinIt, true))}</p>${said}${pinWhy(pinIt)}</section>`;
};
const pinWhy = it => { const h = whyShowHTML(it); return h ? `<p class="why${rbCls(h)}">${h}</p>` : ''; };
/* ---------- 重听这一句（2026-11-15 他要的）：学习页「刚才那一题」那一行旁边的喇叭 ----------
   放的和「答完念一遍」是同一条路（leadOf）：有录音放录音，没有的用浏览器语音，音量照原来的常数。leadOf 说没有可念的就不出喇叭。
   是他自己点的，不看右上角「语音」开关。正在放时再点一下是停。和别的声音不叠：别的声音一响都先 hush()，hush() 会把这里一起停下、喇叭恢复原样；
   离开学习页、换到别的学习页也停。什么时候算放完：录音看结束、暂停、出错；浏览器语音看念完的通知，再加按字数估的定时器兜底（最多 8 秒）。
   测试进度上（stubVoice）一句都不交给浏览器语音，要放的字记在 body 的 data-replay-text 上。题目列表的每一行先不放，REPLAY_IN_LIST 打开就有 */
const REPLAY_IN_LIST = false;
const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="f" d="M4 9.5h3.2L12 5.6v12.8l-4.8-3.9H4z"/><path class="s w1" d="M15.6 9.2a4 4 0 0 1 0 5.6"/><path class="s w2" d="M18.3 6.6a7.6 7.6 0 0 1 0 10.8"/></svg>';
// cap：带键帽 P（只给「刚才那一题」那一个喇叭：学习页上按 P 点的就是它。2026-12-07 CYR-47）
const replayBtnHTML = (it, cap = false) => (leadOf(it) ? `<button class="btn ico replay" type="button" data-replay="${esc(it.id)}" aria-pressed="false" aria-label="重听这一句" title="重听这一句">${SPEAKER}${cap ? '<kbd class="kbd" aria-hidden="true">P</kbd>' : ''}</button>` : '');
let replayOn = null, replayT = 0, replayK = 0;   // replayOn：正在放的那个喇叭；replayK：这一次放的编号，旧的结束通知认得出自己过期了
// 兜底的定时器：放完的通知万一没来，到点也把喇叭恢复原样。只是兜底，宁长勿短，短了会在还在念的时候先复位。
// 浏览器语音按字数估（照念的速度放宽），不像 playLead 那样封顶 8 秒：整句可以念十几秒。
// 录音等读到时长再改成「时长加 3 秒」；时长读不到时用 REPLAY_MAX（最长的对话录音是 23 秒）
const REPLAY_MAX = 60000;
const replayEst = l => Math.min(REPLAY_MAX, 1500 + l.text.length * 300 / (l.rate || 1));
let replayReal = false;   // 只给页面自检用：测试进度上也真的放录音（自检先把声音静掉），好走到录音的结束、暂停那条路
function replayStop() {   // 只把喇叭恢复原样；声音由调用的人停（hush 里会调用这里）
  clearTimeout(replayT); replayT = 0; replayK++;
  if (!replayOn) return;
  replayOn.setAttribute('aria-pressed', 'false'); replayOn = null;
  if (stubVoice) document.body.dataset.replayOn = '';
}
function replayPlay(btn) {
  const it = itemById.get(btn.dataset.replay), text = btn.dataset.reading;
  const src = text && readClip(text);
  const l = text ? {text, rate: .9, src, gain: src ? READ_GAIN : 1} : it && leadOf(it);
  const again = btn === replayOn;
  hush();   // 先停下别的声音（连同正在放的这一句）
  if (again || !l) return;
  replayOn = btn; btn.setAttribute('aria-pressed', 'true');
  const k = ++replayK, end = () => { if (k === replayK) replayStop(); };
  const est = replayEst(l);
  if (stubVoice) { document.body.dataset.replayText = l.text; document.body.dataset.replaySrc = l.src || ''; document.body.dataset.replayOn = text || it.id; }
  if (stubVoice && !(replayReal && l.src)) { replayT = setTimeout(end, est); return; }   // 测试进度上什么都不放（浏览器语音一句不交出去），按估的时长当作在放；放的是哪个录音记在 data-replay-src
  playLead(l, end);
  if (l.src) {
    const p = () => { qAudio.removeEventListener('pause', p); end(); };
    const fit = () => {   // 读到时长：兜底的定时器改成「这么长再加 3 秒」
      qAudio.removeEventListener('loadedmetadata', fit);
      const d = qAudio.duration;
      if (k === replayK && isFinite(d) && d > 0) { clearTimeout(replayT); replayT = setTimeout(end, Math.min(REPLAY_MAX, d * 1000 / (qAudio.playbackRate || 1) + 3000)); }
    };
    qAudio.addEventListener('pause', p); qAudio.addEventListener('loadedmetadata', fit);
    replayT = setTimeout(end, REPLAY_MAX);
  } else replayT = setTimeout(end, est);
}
// 学习页上的题：这一页的所有题 id（「练这 N 题」从里面挑）
// 「相关」：一排链接，点了进那个知识点的页。label：要不要在前面写「相关」两个字
const seeHTML = (ids, label = true) => (ids.length ? `<p class="see">${label ? '<span class="k">相关</span>' : ''}${ids.map(id => `<button class="link" type="button" data-see="${esc(id)}">${esc(pointById.get(id).name)}</button>`).join('')}</p>` : '');
// 知识点页把讲解里列的词（learn.words）的题也算进来
const pageIds = t => [...new Set((t.kind === 'w' ? (wordsOf().get(t.id) || [])
  : pointItems(t.id).concat(...learnWords(pointById.get(t.id)).map(w => wordsOf().get(w)))).map(i => i.id))];
// 例句的日语：有 furigana 照旧画注音；没有就原样显示 ja（只转义，不当标记解析，句子里碰巧有 { | } 也不会变成注音）
const exJaHTML = ex => (typeof ex.furigana === 'string' ? furi(ex.furigana) : esc(ex.ja));
// 例句的中文：题库里 ex.zh 是非空的字符串才算有（旧题库没有这一项）
const exZh = ex => (ex && typeof ex.zh === 'string' && ex.zh.trim() ? ex.zh : '');
// 点「看意思」：键换成那句中文，另起一行排在日语下面。点开以后不收回去；不加动效
function showExZh(btn) {
  const t = learnTop(), z = t && t.kind === 'w' ? exZh(wordFacts(t.id).ex) : '';
  if (!z) return;
  sfx.tick();
  const p = document.createElement('p');
  p.className = 'ex-zh'; p.lang = 'zh-Hans'; p.textContent = z;
  btn.replaceWith(p);
}
// CYR-48、52、50。只在预览入口出现。草稿不进入作答、同步、语音或判分。
function punctuationHint(sentence) {
  const s = sentence.trim();
  if (!s) return '先写一句日语。';
  const pairs = {'「':'」', '『':'』', '（':'）', '(':')'}, stack = [];
  for (const ch of s) {
    if (pairs[ch]) stack.push(pairs[ch]);
    else if ('」』）)'.includes(ch) && stack.pop() !== ch) return `检查「${ch}」前面的引号或括号。`;
  }
  if (stack.length) return `还少一个 ${stack.pop()}`;
  if (/[，,]/.test(s)) return '日语句中停顿通常用「、」。';
  if (/[、。]{2,}/.test(s)) return '检查相邻的标点，有没有多打一个？';
  if (!/[。！？?!」』]$/.test(s)) return '完整的句子可以在结尾加「。」。';
  return '常见标点和括号未见异常。还需自己核对用词和文法。';
}
function attachNotebook(page) {
  if (!curProfile || !new URLSearchParams(location.search).has('notebook')) return;
  const key = pKey(`notebook.${page.kind}.${page.id}`), panel = document.createElement('details');
  panel.className = 'notebook';
  panel.innerHTML = `<summary>造句与笔记</summary>
    <div class="note-body">
      <label>用「${esc(page.kind === 'w' ? page.id : pointById.get(page.id).name)}」造一句话
        <textarea lang="ja" rows="2" maxlength="500" autocomplete="off" spellcheck="false"></textarea>
      </label>
      <div class="note-tools"><button type="button" class="btn" data-check>检查标点</button><span class="k" role="status" data-hint></span></div>
      <label>摘记<input type="text" maxlength="240" autocomplete="off" spellcheck="false" placeholder="记下用法，或粘贴例句"></label>
      <div class="note-tools">
        <button type="button" class="btn" aria-pressed="false" data-style="highlight">高亮</button>
        <button type="button" class="btn" aria-pressed="false" data-style="bold">加粗</button>
        <button type="button" class="btn" aria-pressed="false" data-style="underline">下划线</button>
        <button type="button" class="btn" aria-pressed="false" data-style="star">☆ 星标</button>
      </div>
      <div class="note-tools"><button type="button" class="btn" data-save>保存到本机</button>
        <span class="k" data-status role="status">仅保存在当前浏览器的这份档案里，不同步。</span>
      </div>
    </div>`;
  const get = sel => panel.querySelector(sel);
  panel.ontoggle = () => {
    if (panel.open && panel.getBoundingClientRect().bottom > innerHeight - 112)
      panel.scrollIntoView({block: 'start'});
  };
  const sentence = get('textarea'), excerpt = get('input'), status = get('[data-status]');
  const controls = [...panel.querySelectorAll('[data-style]')];
  const apply = (btn, value) => {
    btn.setAttribute('aria-pressed', String(value));
    excerpt.classList.toggle(btn.dataset.style, value);
    if (btn.dataset.style === 'star') {
      btn.textContent = value ? '★ 星标' : '☆ 星标';
      get('summary').textContent = value ? '★ 造句与笔记' : '造句与笔记';
    }
  };
  let initial;
  try {
    initial = localStorage.getItem(key);
    if (initial !== null) {
      const saved = JSON.parse(initial);
      if (typeof saved.sentence !== 'string' || typeof saved.excerpt !== 'string' || !Array.isArray(saved.styles)) throw Error();
      sentence.value = saved.sentence; excerpt.value = saved.excerpt;
      controls.forEach(btn => apply(btn, saved.styles.includes(btn.dataset.style)));
    }
  } catch {
    status.textContent = '本机笔记读取失败，暂时无法保存。';
    get('[data-save]').disabled = true;
  }
  const dirty = () => { if (!get('[data-save]').disabled) status.textContent = '尚未保存，离开本页会丢失修改。'; };
  for (const btn of controls) btn.onclick = () => { apply(btn, btn.getAttribute('aria-pressed') !== 'true'); dirty(); };
  panel.oninput = () => { get('[data-hint]').textContent = ''; dirty(); };
  get('[data-check]').onclick = () => { get('[data-hint]').textContent = punctuationHint(sentence.value); };
  get('[data-save]').onclick = () => {
    if (!curProfile || profileInvalidated || profileSwitching || reloading || !panel.isConnected) return;
    const styles = controls.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.style);
    const value = JSON.stringify({sentence: sentence.value, excerpt: excerpt.value, styles});
    try {
      if (initial !== localStorage.getItem(key)) { status.textContent = '另一页已改过笔记，请先复制草稿再重新打开。'; return; }
      localStorage.setItem(key, value); initial = value;
      status.textContent = '已保存在本机，不同步。';
    } catch { status.textContent = '保存失败，请先复制草稿。'; }
  };
  learnEl.querySelector('.lhead').after(panel);
}

/* ---------- 句型辞典（2026-12-14，《日本语句型辞典》接入计划第一批） ----------
   已核对过的文法知识点，学习页最底下多一块默认收起的「查辞典」：用法提示、出处、页码，点「看原页」在弹窗里看扫描页。
   只在电脑上本机服务开着辞典时出现：服务是本机地址、/api/whoami 认得是本训练台、/api/patterns 给了条目才画；
   App、手机网页、旧服务（404）、没配辞典（空数组）、连不上，一律什么都不画，也不报错。
   条目和页图只放在这一页的内存里，不进 localStorage、不进记录、不进同步。页图只在点「看原页」以后才读。
   做题做到一半进来、这一组还有没答的题时（和遮答案同一个条件），诊所里还没出题的那一步，都不画，免得提示答案。 */
const PD_MAX = 850;
let pdProbe = null, pdSeq = 0, pdKeys = null, pdCloseNow = () => {};
let pdEscHeld = false;   // 看原页弹窗是被这一次按下的 Esc 关掉的、还没松开：自动重复的那几下不落到学习页的「返回」（2026-12-14）
let pdAsked = 0;   // 过了 attachPatterns 门口、真的去问条目的次数；页面自检用它核对做题中途进学习页时一次都不问
const pdCache = new Map();   // 知识点 id -> Promise<条目>；读失败的不留，下次进这一页再问
// 临时失败（连不上、HTTP 5xx、说是 JSON 却解析不了）：这一次不出入口，结果不记下，下次进学习页再问一次；不轮询、不自动重试。
// 404（旧服务）、不是 JSON（不是本训练台）、正常的空结果照旧记下，这一页里不再问
const pdTransient = r => { if (r && r.status >= 500) throw new Error('pd ' + r.status); return r; };
function pdAllowed() {
  if (window.__android || window.__phone || window.Native) return Promise.resolve(false);   // App、手机网页：不出
  if (location.protocol !== 'http:' || !/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname)) return Promise.resolve(false);   // 只认本机服务
  if (!pdProbe) {
    // 认人失败是临时的：清掉这次探测再往外抛，等着它的条目请求也一起不记缓存；下次进学习页重新探测
    const probe = fetch('/api/whoami', {cache: 'no-store', credentials: 'same-origin'}).then(pdTransient)
      .then(r => (r.ok && /json/i.test(r.headers.get('content-type') || '') ? r.json() : null)).then(j => !!(j && j.app === 'nihongo'))
      .catch(e => { if (pdProbe === probe) pdProbe = null; throw e; });
    pdProbe = probe;
  }
  return pdProbe;
}
// 只收认得的字段，长度设上限；页号要是 1 到 850 的整数。别的字段（状态、路径之类）一概不留
function pdClean(j) {
  if (!j || !Array.isArray(j.entries)) return [];
  const s = (v, n) => (typeof v === 'string' && v.trim() && [...v].length <= n ? v.trim() : '');
  const int = v => (Number.isInteger(v) && v >= 1 && v <= PD_MAX ? v : 0);
  return j.entries.slice(0, 6).map(e => (e && typeof e === 'object' ? {
    key: s(e.key, 40), scan: int(e.scan), printed: Number.isInteger(e.printedPage) && e.printedPage > 0 && e.printedPage < 2000 ? e.printedPage : 0,
    section: s(e.section, 80), summary: s(e.summary, 240)} : null)).filter(e => e && e.key && e.scan && e.summary);
}
function pdEntries(pid) {
  if (pdCache.has(pid)) return pdCache.get(pid);
  const p = pdAllowed().then(ok => (ok ? fetch('/api/patterns?point=' + encodeURIComponent(pid), {cache: 'no-store', credentials: 'same-origin'}) : null))
    .then(pdTransient)
    .then(r => (r && r.ok && /json/i.test(r.headers.get('content-type') || '') ? r.json() : null))
    .then(pdClean)
    .catch(() => { if (pdCache.get(pid) === p) pdCache.delete(pid); return []; });   // 临时失败：只删自己这一份，这次静默不出
  pdCache.set(pid, p);
  return p;
}
const pdPageTxt = e => (e.printed ? `书页 ${e.printed}` : `扫描第 ${e.scan} 页`) + (e.section ? ` · ${e.section}` : '');
function attachPatterns(t, mask) {
  const seq = ++pdSeq;
  if (t.kind !== 'p' || mask || inClinicStep() || !pointById.has(t.id)) return;
  pdAsked++;
  const tok = openToken, pid = t.id;
  pdEntries(pid).then(list => {
    // 等回来的时候已经换了页、换了档案、离开了学习页：什么都不画
    if (seq !== pdSeq || !list.length || learnTop() !== t || view !== 'learn' || tok !== openToken || profileInvalidated || profileSwitching || reloading) return;
    if (learnEl.querySelector('[data-pdict]')) return;
    const panel = document.createElement('details');
    panel.className = 'pdict';
    panel.dataset.pdict = pid;
    panel.innerHTML = `<summary>查辞典<span class="k">日本语句型辞典</span></summary><div class="pd-body">${list.map((e, i) => `
      <div class="pd-ent" data-pd-entry="${i}">
        <p class="pd-key"><span lang="ja">${esc(e.key)}</span></p>
        <p>${jaMark(e.summary)}</p>
        <p class="k pd-src">${esc(pdPageTxt(e))}</p>
        <button class="btn pd-open" type="button" data-pd-open="${e.scan}" data-pd-printed="${e.printed || ''}">看原页</button>
      </div>`).join('')}</div>`;
    panel.addEventListener('toggle', () => {
      // 展开后底下的内容被底栏盖住时往上挪（底部留的 120px 写在 CSS 的 scroll-margin 里）；比一屏还高时先对准标题
      if (!panel.open) return;
      const r = panel.getBoundingClientRect();
      if (r.bottom > innerHeight - 112) panel.scrollIntoView({block: r.height > innerHeight - 160 ? 'start' : 'end', behavior: RM ? 'auto' : 'smooth'});
    });
    panel.addEventListener('click', ev => {
      const b = ev.target.closest('[data-pd-open]'); if (!b) return;
      pdOpen(+b.dataset.pdOpen, +b.dataset.pdPrinted || 0, b);
    });
    learnEl.append(panel);
  });
}
// 看原页的弹窗：第一次点开时才建。上一页、下一页、放大、回到原页、关闭；Esc 由 <dialog> 自己关
let pdDlg = null;
function pdOpen(scan, printed, opener) {
  if (!Number.isInteger(scan) || scan < 1 || scan > PD_MAX) return;
  if (!pdDlg) pdDlg = pdBuild();
  pdDlg.open0(scan, printed, opener);
}
function pdBuild() {
  const dlg = document.createElement('dialog');
  dlg.className = 'pd-dlg';
  dlg.dataset.pdReader = '';
  dlg.setAttribute('aria-labelledby', 'pdTitle');
  dlg.innerHTML = `<div class="pd-bar">
      <h2 id="pdTitle">原页 <span class="pd-num" data-pd-page></span></h2>
      <button class="btn pd-x" type="button" data-pd-close aria-label="关闭">关闭</button>
    </div>
    <div class="pd-tools" role="toolbar" aria-label="翻页和放大">
      <button class="btn" type="button" data-pd-prev>上一页</button>
      <button class="btn" type="button" data-pd-next>下一页</button>
      <button class="btn" type="button" data-pd-zoom aria-pressed="false">放大</button>
      <button class="btn" type="button" data-pd-home>回到原页</button>
    </div>
    <div class="pd-view" data-pd-view tabindex="0" aria-label="扫描页">
      <p class="k pd-msg" role="status" data-pd-status></p>
      <img data-pd-img alt="" decoding="async" draggable="false">
    </div>`;
  document.body.append(dlg);
  const q = s => dlg.querySelector(s);
  const img = q('[data-pd-img]'), st = q('[data-pd-status]'), view0 = q('[data-pd-view]'), num = q('[data-pd-page]');
  const prev = q('[data-pd-prev]'), next = q('[data-pd-next]'), zoom = q('[data-pd-zoom]'), home = q('[data-pd-home]');
  let at = 0, origin = 0, originPrinted = 0, opener = null, loadSeq = 0;
  const setZoom = on => {
    dlg.classList.toggle('zoomed', on); zoom.setAttribute('aria-pressed', String(on)); zoom.textContent = on ? '缩小' : '放大';
  };
  const go = n => {
    if (!Number.isInteger(n) || n < 1 || n > PD_MAX) return;
    at = n;
    const seq = ++loadSeq;
    num.textContent = n === origin && originPrinted ? `书页 ${originPrinted}` : `扫描第 ${n} 页`;
    prev.disabled = n <= 1; next.disabled = n >= PD_MAX; home.disabled = n === origin;
    dlg.dataset.pdAt = String(n); dlg.dataset.pdState = 'loading';
    st.textContent = '正在读取这一页…'; st.hidden = false;
    img.hidden = true; img.alt = `日本语句型辞典 扫描第 ${n} 页`;
    img.onload = () => { if (seq !== loadSeq) return; dlg.dataset.pdState = 'ok'; st.hidden = true; img.hidden = false; };
    img.onerror = () => { if (seq !== loadSeq) return; dlg.dataset.pdState = 'error'; img.hidden = true; st.textContent = '这一页读不出来。可以翻到别的页，或关掉再试。'; st.hidden = false; };
    img.src = '/api/patterns/page/' + n;
    view0.scrollTo(0, 0);
  };
  dlg.open0 = (scan, printed, from) => {
    origin = scan; originPrinted = printed || 0; opener = from || null;
    setZoom(false);
    if (!dlg.open) { try { dlg.showModal(); } catch (e) { return; } }
    go(scan);
    q('[data-pd-close]').focus({preventScroll: true});
  };
  const close = () => { if (dlg.open) dlg.close(); };
  dlg.addEventListener('close', () => {
    loadSeq++; img.onload = img.onerror = null; img.removeAttribute('src'); img.hidden = true;   // 关上就放掉这张图
    dlg.dataset.pdState = 'closed';
    const o = opener; opener = null;
    if (o && o.isConnected) o.focus({preventScroll: true});
  });
  dlg.addEventListener('click', e => { if (e.target === dlg) close(); });   // 点弹窗外面的暗处也关
  q('[data-pd-close]').onclick = close;
  prev.onclick = () => go(at - 1);
  next.onclick = () => go(at + 1);
  home.onclick = () => go(origin);
  zoom.onclick = () => setZoom(!dlg.classList.contains('zoomed'));
  // 弹窗开着时按键都归它：← → 翻页，+ − 放大缩小，Home 回到原页。别的键不落到底下的学习页、做题页
  pdKeys = e => {
    if (!dlg.open) return false;
    gesture = true;
    if (e.key === 'Escape') pdEscHeld = true;   // Esc 照旧由 <dialog> 自己关；只记下「这一下还按着」
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return true;
    const k = e.key;
    if (k === 'ArrowLeft' && !prev.disabled) { e.preventDefault(); go(at - 1); }
    else if (k === 'ArrowRight' && !next.disabled) { e.preventDefault(); go(at + 1); }
    else if (k === '+' || k === '=') { e.preventDefault(); setZoom(true); }
    else if (k === '-' || k === '_') { e.preventDefault(); setZoom(false); }
    else if (k === 'Home' && at !== origin) { e.preventDefault(); go(origin); }
    return true;
  };
  addEventListener('keyup', e => { if (e.key === 'Escape') pdEscHeld = false; });
  addEventListener('blur', () => { pdEscHeld = false; });
  pdCloseNow = close;
  return dlg;
}

function renderLearn() {
  pdCloseNow();   // 换页时看原页的弹窗先关上
  if (replayOn) hush();   // 换到别的学习页：正在重听的那一句停下
  const t = learnTop(); if (!t) return;
  const miss = new Map();   // 题目 id -> 答错的那几条记录。整份记录只过一遍，不是每道题过一遍
  for (const r of log) if (r.ok === false) { const a = miss.get(r.item); if (a) a.push(r); else miss.set(r.item, [r]); }
  const pinIt = t.pin && itemById.get(t.pin.id), pin = pinIt ? pinHTML(pinIt, t.pin, miss.get(pinIt.id) || []) : '';
  const mask = maskedIds(pinIt && pinIt.id), mw = maskedWords(mask);   // 做题做到一半进来时，这一组还没答过的题、还有没答过的题的词先遮住
  // allMasked：这一页是那个还有题没答的词的词页，它的题一道都不露答案（「刚才那一题」另在上面，照旧带答案）
  const itemsSec = (list, allMasked) => `<section class="lsec in" data-sec="items"><h2>练习题</h2><ul class="exs">${list.filter(i => !pinIt || i.id !== pinIt.id).map(i => (allMasked || (mask && mask.has(i.id)) ? maskHTML(i) : exHTML(i, miss.get(i.id) || []))).join('')}</ul></section>`;
  const out = [];
  if (t.kind === 'w') {
    const f = wordFacts(t.id), p = pointOf(f.list[0]), missN = f.list.filter(i => miss.has(i.id)).length;
    lName.textContent = '单词'; lHdr.textContent = p && p.level ? p.level : '';
    const pos = wordClassLabel(t.id, {reading: f.read, zh: f.mean, verbTable: {verbs: verbPool}});
    const facts = [f.read && ['读法', f.read, 'ja'], f.mean && ['意思', f.mean, ''], pos && ['词类', pos, '']].filter(Boolean);
    const hide = !!mw && mw.has(t.id);   // 这个词在这一组里还有没答过的题：读法、意思、例句、这个词的每一道题先收起
    out.push(`<section class="lhead in"><span class="tag">${esc(p ? p.name : '单词')}</span><h1 lang="ja">${esc(t.id)}</h1>
      ${facts.length ? `<dl class="facts${hide ? ' masked' : ''}">${facts.map(([k, v, l]) => `<dt>${k}</dt>${hide ? `<dd><span class="k">${MASK_TXT}</span></dd>` : `<dd${l ? ` lang="${l}"` : ''}>${esc(v)}</dd>`}`).join('')}</dl>` : ''}
      <p class="k">共 ${f.list.length} 道题 · 答错过 ${missN} 道</p>${seeHTML(pointsOfWord(t.id).map(x => x.id))}</section>`);
    if (pin) out.push(pin);
    // 例句的中文（2026-11-17 他要的）：先只给日语，点「看意思」才出中文。每次进这一页都整份重画，所以总是收起的；点之前中文不进页面
    if (f.ex && hide) out.push(`<section class="lsec in" data-sec="ex" data-masked="1"><h2>例句</h2><p class="k">${MASK_TXT}</p></section>`);   // 例句带注音，会露出读法
    else if (f.ex) out.push(`<section class="lsec in" data-sec="ex"><h2>例句</h2><p class="ex-ja" lang="ja">${exJaHTML(f.ex)}</p>${exZh(f.ex) ? '<button class="btn ex-zh-btn" type="button" data-exzh>看意思<kbd class="kbd" aria-hidden="true">S</kbd></button>' : ''}</section>`);   // 键帽 S：学习页上按 S 等于点它（2026-12-07 CYR-49）
    out.push(itemsSec(f.list, hide));
  } else {
    const p = pointById.get(t.id), s = stats.get(t.id) || {level: 1};
    // 讲解写坏了（内容检查会报，但页面不该因此点不动）：当作没有讲解，只出练习题
    // 表格的每一格要是非空的字或一组（ruleCell 拿 [...c] 数字，数字会抛错）；see 要是一组 id（不然 filter 抛错）
    const str = x => typeof x === 'string' && x !== '';
    const cell = c => str(c) || (Array.isArray(c) && c.length > 0 && c.every(u => typeof u === 'string' || (Array.isArray(u) && u.length > 0 && u.every(x => typeof x === 'string'))));
    const ok = v => v && Array.isArray(v.what) && v.what.every(x => typeof x === 'string') &&
      (!v.rule || (Array.isArray(v.rule.head) && Array.isArray(v.rule.rows) && v.rule.rows.every(r => Array.isArray(r) && r.every(cell)))) &&
      (!v.warn || (Array.isArray(v.warn) && v.warn.every(x => typeof x === 'string'))) &&
      (v.see === undefined || (Array.isArray(v.see) && v.see.every(x => typeof x === 'string'))) && (v.tip === undefined || typeof v.tip === 'string');
    const l = ok(p.learn) ? p.learn : null;
    const list = pointItems(t.id), lw = l ? learnWords(p) : [], all = pageIds(t), missN = all.filter(id => miss.has(id)).length;
    lName.textContent = '知识点'; lHdr.textContent = pageOnly(t.id) ? p.level || '' : `${p.level ? p.level + ' · ' : ''}L${s.level}`;   // 不出题的页没有等级
    out.push(`<section class="lhead in"><span class="tag">${esc(p.group)}</span><h1>${esc(p.name)}</h1>
      <p class="k">共 ${all.length} 道题 · 答错过 ${missN} 道</p></section>`);
    if (pin) out.push(pin);
    if (l) {
      out.push(`<section class="lsec in" data-sec="what"><h2>${pageOnly(t.id) ? '重点' : '文法重点'}</h2>${whatLines(l).map(x => `<p>${x}</p>`).join('')}</section>`);
      if (l.rule) out.push(`<section class="lsec in" data-sec="rule"><h2>${esc(l.rule.title || '变化规则')}</h2>
        ${ruleTable(l.rule, p.id === 'k-date')}
        ${l.tip ? `<p class="note tip">${jaMark(l.tip)}</p>` : ''}</section>`);
      const see = (l.see || []).filter(id => pointById.has(id));
      // 没有「容易搞混」的文字、只有相关的知识点时（で 的五种用法），这一节的标题就写「相关知识点」，不挂一个空的「容易搞混」
      if ((l.warn && l.warn.length) || see.length) out.push(`<section class="lsec in" data-sec="warn"><h2>${l.warn && l.warn.length ? '容易搞混' : '相关知识点'}</h2>${(l.warn || []).map(x => `<p class="note">${jaMark(x)}</p>`).join('')}
        ${seeHTML(see, !!(l.warn && l.warn.length))}</section>`);
    }
    // 一个词一行（写法、读法、意思、答错过几次），点一行进这个词的页
    const wordsSec = (h, words) => `<section class="lsec in" data-sec="words"><h2>${h}</h2><div class="wlist">${words.map(w => {
        const f = wordFacts(w), m = f.list.reduce((n, i) => n + (miss.get(i.id) || []).length, 0);
        const hid = !!mw && mw.has(w) && !!(f.read || f.mean);   // 这个词这一组里还有没答的题：读法、意思换成一格「答完再看」，词本身照旧
        const facts = hid ? `<span class="k">${MASK_TXT}</span>` : `${f.read ? `<span lang="ja">${esc(f.read)}</span>` : ''}${f.mean ? `<span class="k">${esc(f.mean)}</span>` : ''}`;
        return `<button class="wrow wd${m ? ' missed' : ''}" type="button" data-w="${esc(w)}"${hid ? ' data-masked="1"' : ''}><span class="wq"><b lang="ja">${esc(w)}</b>${facts}</span>
          <span class="go-l">${m ? `答错过 ${m} 次` : ''}</span></button>`;
      }).join('')}</div></section>`;
    if (isWordPoint(t.id)) out.push(wordsSec('本组单词', [...new Set(list.map(i => Core.wordKey(i)))]));   // 单词的一组：词的先后照题库
    else {
      if (lw.length) out.push(wordsSec('本页单词', lw));   // 讲解里列的词，先后照讲解
      if (list.length || !lw.length) out.push(itemsSec(list));
    }
  }
  learnEl.innerHTML = out.join('');
  if (!mask) attachNotebook(t);
  attachPatterns(t, mask);   // 句型辞典：有核对过的条目才在最底下补一块（异步，换页后迟到的不画）
  if (view === 'learn') chrome();   // 学习页之间互跳不经过 nav：右下角的「练这 N 题」要跟着这一页刷新
}
// 结算右边上面那一块：这一组第一次就答错的题，点一行进它的学习页（单词题进这个词的页），那一题排在最上面
function renderWrongs() {
  const ids = (sess.wrongItems || []).filter(id => itemById.has(id) && pointOf(itemById.get(id)));
  wList.hidden = !ids.length;
  const groups = new Map();
  for (const id of ids) {
    const point = pointOf(itemById.get(id));
    if (!groups.has(point.id)) groups.set(point.id, []);
    groups.get(point.id).push(id);
  }
  const row = id => {
    const it = itemById.get(id), m = log.filter(r => r.item === id && r.d === today && r.ok === false), last = m[m.length - 1], ans = last ? last.ans || '' : '', isDk = !!(last && last.dk);
    return `<button class="wrow" type="button" data-i="${esc(id)}" data-ans="${esc(ans)}"${isDk ? ' data-dk="1"' : ''}><span class="wq">${lineHTML(it)}</span><span class="go-l">学「${pageNameHTML(pageOf(it))}」</span>
      <span class="wp">${isDk ? '你点了不知道' : `你答了「<span lang="${ansLang(it)}">${esc(ans)}</span>」`}</span></button>`;
  };
  wList.innerHTML = ids.length ? `<details class="end-more"><summary>错题回顾（${ids.length}）</summary>` +
    [...groups].map(([pid, items]) => `<details class="end-group"><summary>${esc(pointById.get(pid).name)}（${items.length}）</summary>${items.map(row).join('')}</details>`).join('') + '</details>' : '';
}
weakEl.addEventListener('click', e => {
  const btn = e.target.closest('[data-promoted]');
  if (btn) openLearn(btn.dataset.promoted);
});

/* 学习页右下角「练这 N 题」（2026-11-14 第三段）：这一页的题里他做过的，口径和自选练习一样（Core.buildDrill 的 ids）：
   学过的、今天没到期的、今天没加练过的。作答带 drill: 1，算不算进排程照 engine.drill。没做过的题不出，不动每天的新题。
   和自选练习一样，只在今天的课表一题没答或做完以后给；从做到一半的一组进来时也不给（先把那一组做完）。 */
function practicable() {   // 现在能练的题：和自选练习「全部」同一次挑题，记录条数没变就用上一次的结果
  return scopePool('all').ids;
}
function pracOf(t) {   // 这一页能练几题；练不了时为什么
  if (!t) return {n: 0, why: ''};
  if (!accepts.has('drill')) return {n: 0, why: '要重新双击「启动.bat」以后才能练'};   // 旧服务认不得 drill，会把它丢掉
  if (!drillOpen()) return {n: 0, why: '先做完今天的课表'};
  if (learnFrom === 'play' && (cur || pendAdv)) return {n: 0, why: '先做完正在做的这一组'};
  const ids = pageIds(t), ok = practicable(), n = ids.filter(id => ok.has(id)).length;
  if (n) return {n, why: ''};
  const done = ids.filter(id => state.has(id));
  if (!done.length) return {n: 0, why: '这里的题你还没做过'};
  if (done.every(id => state.get(id).due <= today)) return {n: 0, why: '做过的题今天都要复习，在今天的课表里'};
  return {n: 0, why: '做过的题今天到期或练过了'};   // 有的到期、有的练过、有的听力题现在听不了：不说成「都练过了」
}
function startPractice() {
  const t = learnTop(), p = pracOf(t);
  if (!p.n || !ready || midnight()) return;
  const g = Core.buildDrill(pool(), pickRecs, today, cfg, {ids: pageIds(t), size: Infinity});
  if (!g.total) return;
  const name = t.kind === 'w' ? t.id : pointById.get(t.id).name, was = {mode, group, clinicRun};
  group = g; mode = 'focus'; clinicRun = null;
  recompute();
  const q = queueOf(sess); if (!q.length) { mode = was.mode; group = was.group; clinicRun = was.clinicRun; recompute(); return; }   // 挑不出题就留在学习页，什么都不动
  // 离开学习页：做题页那边停着的结算放下，和回主界面一样（作答都已经存了）
  clearTimeout(advT); autoAdv = false; pendAdv = false; hush(); stopAnnounce(); skipBanner(); stopCount(); disarmDk();
  learnStack = []; cur = null; locked = false; lastPhase = null; groupFired = false;
  const l = pickLine('group.focus', LINES.start);
  startPlay({title: '练这几题', nums: [[q.length, '题'], [Core.minutesFor(q), '分钟左右']],
             chips: [{name, ja: t.kind === 'w'}].concat(SKILL_OPTS.map(o => ({key: o.v, name: o.name, n: q.filter(i => i.skill === o.v).length})).filter(c => c.n)),
             banner: {t: '练这几题', ja: l.ja, zh: l.zh, acc: 'hot', tag: `${q.length} 题`, short: true}});
}

const cardClick = e => { const c = e.target.closest('.card.tap'); if (c && c.dataset.id) openLearn(c.dataset.id); };
mapGroups.addEventListener('click', cardClick);
cardsEl.addEventListener('click', cardClick);
wList.addEventListener('click', e => { const b = e.target.closest('.wrow'); if (!b) return; const it = itemById.get(b.dataset.i); openPage(pageOf(it), {id: it.id, ans: b.dataset.ans, ok: false, dk: b.dataset.dk === '1'}); });
function openPrev() {
  const r = prevRec, it = r && itemById.get(r.id);
  if (it) openPage(pageOf(it), r);
}
vPrev.addEventListener('click', openPrev);
learnEl.addEventListener('click', e => {
  const rp = e.target.closest('button[data-replay],button[data-reading]'); if (rp) return replayPlay(rp);
  const xz = e.target.closest('button[data-exzh]'); if (xz) return showExZh(xz);
  const s = e.target.closest('[data-see]'); if (s) return openLearn(s.dataset.see);
  const w = e.target.closest('[data-w]'); if (w) openPage({kind: 'w', id: w.dataset.w});
});

/* ---------- 几屏：主界面、自选练习的三步、知识点地图、做题页（照主界面样张 style-sample/home.html） ----------
   逻辑上的状态（在哪一屏、第几步）在点下去的那一刻就改，画面晚 160 毫秒跟上；中途又点了，就以最后一次为准。换内容用定时器，不等动画结束。 */
const LAUNCH_MS = 1500;   // 启动画面（照小过场）
const OUT_MS = 160;       // 换屏时旧内容退场
const SHIFT = 24;         // 换步时内容横移的距离（px）
const AUTO_MS = 1200;     // 最后一步确认后，自动开始前可以取消的时间
const VIEWS = {home: $('vHome'), steps: $('vSteps'), map: $('viewMap'), tables: $('viewTables'), progress: $('viewProg'), play: $('viewTrain'), learn: $('viewLearn'), profiles: $('vProfiles')};
let shown = null, navSeq = 0, navT = 0, step = 0, lockedIn = false, lockT = 0, fillAnim = null;
const footOver = () => foot.classList.toggle('over', document.documentElement.scrollHeight > innerHeight + 2);
new ResizeObserver(footOver).observe(screenEl); addEventListener('resize', footOver);
const inItems = v => $$(`#${VIEWS[v].id} .in`).filter(n => !n.closest('[hidden]')).concat(v === 'home' ? $$('[data-v="home"] .in') : []);
function leave(v, dir) {
  if (RM) return;
  inItems(v).forEach(n => n.animate([{opacity: 1, transform: 'none'}, {opacity: 0, transform: `translateX(${-SHIFT * dir}px)`}], {duration: OUT_MS, easing: OUT, fill: 'forwards'}));
}
function enterView(v, dir) {
  const list = inItems(v);
  list.forEach(n => n.getAnimations().forEach(a => a.cancel()));
  const from = v === 'steps' ? `translateX(${SHIFT * dir}px)` : 'translateY(14px)';
  list.forEach((n, i) => n.animate([{opacity: 0, transform: RM ? 'none' : from}, {opacity: 1, transform: 'none'}], {duration: 320, delay: RM ? 0 : i * 50, easing: EASE, fill: 'backwards'}));
  return 320 + (RM ? 0 : Math.max(0, list.length - 1) * 50);
}
function showView(v) {
  for (const [k, el] of Object.entries(VIEWS)) { if (k !== v && !el.hidden) el.getAnimations({subtree: true}).forEach(a => a.cancel()); el.hidden = k !== v; }
  // 按屏分的元素（data-v 写的是屏的名字）。选项按钮也有 data-v，放的是选项的字，不能算进来：
  // 算进来的话，从学习页回到做题页时选项全被藏掉（2026-11-14 他在手机上发现的）
  $$('[data-v]:not(.opt)').forEach(el => { el.hidden = el.dataset.v !== v; });
  if (shown !== v) scrollTo(0, 0);   // 换屏时回到顶上，左上角的返回总在同一个位置（做题时升级会把知识点卡牌滚进视野）
  shown = v;
  if (v === 'home') renderHome();
  if (v === 'steps') renderSteps();
  if (v === 'map') renderMap();
  if (v === 'tables') renderTables();
  if (v === 'progress') renderProgress();
  footOver();
}
let streakRoll = null;   // 回到主界面时连续天数要不要当面加一：{from, to}
function nav(v, {dir = 1, instant = false} = {}) {
  if (v === 'home' && customScopeFallback !== null) { sel.scope = customScopeFallback; customScopeFallback = null; }
  const seq = ++navSeq; clearTimeout(navT);
  if (v !== 'learn') { pdSeq++; pdCloseNow(); }   // 离开学习页：句型辞典迟到的条目不画，看原页的弹窗关上
  if (v !== 'learn' && replayOn) hush();   // 离开学习页：正在重听的那一句停下，喇叭恢复原样
  if (v !== 'play') { disarmDk(); clearNear(); }   // 离开做题页：清掉「再按一次回车算不知道」和「差一点」（这一下当作没答过，回来重新算）
  const from = shown; view = v; chrome();
  if (pomoOnView) pomoOnView();
  const swap = () => {
    if (seq !== navSeq) return;
    showView(v);
    const dur = enterView(v, dir);
    if (v === 'home' && streakRoll) {   // 先看见旧的天数，落定 0.35 秒后当面加一
      const r = streakRoll; streakRoll = null;
      setTimeout(() => { if (shown !== 'home') return; setNum(hStreak, r.to); delta(dStreak, r.to - r.from); }, dur + (RM ? 0 : 350));
    }
  };
  if (instant || RM || !from) return swap();
  leave(from, dir);
  navT = setTimeout(swap, OUT_MS);
}
// 顶部和底部跟着逻辑状态马上变：返回键、确认键上的字、左下的摘要
function chrome() {
  back.hidden = view === 'home' || view === 'profiles';
  backTxt.textContent = lockedIn ? '取消' : '返回';
  foot.hidden = !(view === 'home' || view === 'steps' || view === 'learn');
  screenEl.classList.toggle('nofoot', foot.hidden);
  if (view === 'profiles') {
    goWhy.hidden = true; sum3.hidden = sumMin.hidden = true; return;
  }
  if (view === 'home') {
    const d = dayState();
    const noMore = (d === 'done' || d === 'none') && !(dayPlan.moreNew > 0);   // 做完了、题库里也没有新题了（选了时间时：这个时间里放不下新题了）
    goTxt.textContent = noMore ? (dayMin && d === 'done' ? '今天完成' : '没有新题了') : d === 'done' || d === 'none' ? '再来一组' : d === 'half' ? '继续' : '开始';
    go.disabled = !ready || noMore || !content.items.length;
  } else if (view === 'learn') {
    if (inClinicStep()) {
      goTxt.textContent = '练这一道'; go.disabled = !ready;
      goWhy.textContent = '';
    } else {
      const p = pracOf(learnTop());
      goTxt.textContent = `练这 ${p.n} 题`; go.disabled = !ready || !p.n;
      goWhy.textContent = p.n ? '' : p.why;   // 灰着时左下角写一句为什么
    }
  } else {
    goTxt.textContent = step < 2 ? '下一步' : '开始';
    if (view === 'steps' && focusOn() && step === 0) go.disabled = optOff('scope', sel.scope);
    else if (view === 'steps' && isFocusSel() && step === 1) go.disabled = !focusCountOf(focusPointIds());
    else if (view === 'steps' && isFocusSel() && step === 2) go.disabled = !focusPlanFor(focusSel, sel.len).total;
    else go.disabled = false;
  }
  goWhy.hidden = view !== 'learn' || !goWhy.textContent;
  sum3.hidden = sumMin.hidden = view !== 'steps';
  if (view === 'steps') renderSum();
}

/* ---------- 主界面 ---------- */
// 今天的课表现在的样子：'fresh' 还没开始、'half' 做到一半、'done' 做完了、'none' 没有要做的题
const dayState = () => (!ready ? 'wait' : !dayPlan.total ? 'none' : daySess.done ? 'done' : daySess.answered ? 'half' : 'fresh');
let bootMsg = ['正在读取', ''];
function dayMinutes() {   // 今天的课表实际用了几分钟：今天计进课表进度的作答的用时，每题最多算一分钟（和 dailyStats 一样）
  const pon = Core.placeOn(cfg.engine), cap = Core.ENGINE.MS_CAP;
  const planProbes = Array.isArray(dayPlan.probes) && dayPlan.probes.length ? new Set(dayPlan.probes) : null;
  let ms = 0; for (const r of log) if (r.d === today && !Core.isDrill(r) && (!(pon && Core.isPlace(r)) || (planProbes && planProbes.has(r.item))) && typeof r.ms === 'number' && r.ms >= 0) ms += Math.min(r.ms, cap);
  return Math.max(1, Math.round(ms / 60000));
}
const hueOf = k => (k === 'first' || k === 'rescue' || k === 'review' ? 'var(--phase-warm-dot)' : HUE[k] ? HUE[k][0] : 'var(--hot)');   // 黄色的小菱形画在白底上：主题里用压深的那个黄（不设主题时就是 --lv3）
const chipHTML = c => `<span class="chip" style="--dc:${c.key ? hueOf(c.key) : 'var(--line)'}">${esc(c.name)}${c.n != null ? `<span class="read">${esc(c.n)}</span>` : ''}</span>`;
const numHTML = (n, k, sub) => `<span class="t-num"><b class="n">${esc(n)}</b><span class="k">${esc(k)}${sub ? `<span class="sub"> · ${esc(sub)}</span>` : ''}</span></span>`;
let homeStreak = null;
function renderHome() {
  $('today').textContent = today;
  if (!ready) {
    tCard.disabled = true; entriesEl.hidden = true; pStrip.hidden = true;
    tCard.innerHTML = `<span class="t-head"><span class="t-name">${esc(bootMsg[0])}</span></span><span class="t-nums"><span class="k">${esc(bootMsg[1])}</span></span><span></span>`;
    chrome(); return;
  }
  entriesEl.hidden = false;
  renderProgStrip(progressData());
  $('hExam').textContent = Math.max(0, Core.dayDiff(today, cfg.examDate));
  $('kExam').textContent = cfg.examDateTentative ? '距离考试（暂定）' : '距离考试';
  const st = Core.streak(log, today);
  if (homeStreak !== null && st > homeStreak) { put(hStreak, homeStreak); streakRoll = {from: homeStreak, to: st}; } else put(hStreak, st);
  homeStreak = st; hideDelta(dStreak);
  // 对照计划：超前、落后几天，或者几天后开始（学会要一周才能确认，头七天不判）
  const pi = planInfo(); $('hPlan').hidden = !pi;
  if (pi) {
    const r = pi.r;
    if (r.warmup) { vPlan.className = 'v plan wait'; vPlan.innerHTML = `<b class="n">${Core.dayDiff(Core.addDays(today, -Core.LEARNED_AT), cfg.plan.start)}</b><span class="unit">天后开始</span>`; }
    else if (r.days >= 2 || r.days <= -2) { vPlan.className = `v plan ${r.days > 0 ? 'good' : 'warn'}`; vPlan.innerHTML = `<span class="unit">${r.days > 0 ? '超前' : '落后'}</span><b class="n">${Math.abs(r.days)}</b><span class="unit">天</span>`; }
    else { vPlan.className = 'v plan good'; vPlan.innerHTML = '<span class="unit">跟上计划</span>'; }
  }
  // 今天的课表
  const d = dayState(), s = daySess;
  tCard.disabled = !content.items.length || ((d === 'none' || d === 'done') && !(dayPlan.moreNew > 0));
  if (!content.items.length) tCard.innerHTML = `<span class="t-head"><span class="t-name">题库是空的</span></span><span class="t-nums"><span class="k">content 文件夹里还没有题目。</span></span><span></span>`;
  else if (d === 'none') tCard.innerHTML = `<span class="t-head"><span class="t-name">今天的课表</span><span class="t-state">没有要做的题</span></span><span class="t-nums">${numHTML(0, '到期的复习')}${numHTML(dayPlan.moreNew, '道新题还没学')}</span><span></span>`;
  else {
    const chips = s.phases.map(p => chipHTML({key: p.key, name: p.name, n: d === 'fresh' ? p.total : `${p.cleared}/${p.total}`})).join('');
    let nums, tag = '';
    if (d === 'done') {
      const pct = s.distinct ? Math.round(100 * s.firstOk / s.distinct) : 0;
      nums = numHTML(s.distinct, '题做完') + numHTML(s.distinct ? `${pct}%` : '–', '第一次就答对') + numHTML(dayMinutes(), '分钟');
      tag = '<span class="t-state">做完了</span>';
    } else {
      const q = queueOf(s), isRv = p => p.key === 'review' || p.key === 'rescue';
      const rvN = s.phases.filter(isRv).reduce((n, p) => n + p.queue.length, 0);
      const plN = s.phases.filter(p => p.key === 'place').reduce((n, p) => n + p.queue.length, 0), fresh = q.length - rvN - plN;
      if (d === 'fresh') nums = numHTML(fresh, '新题') + numHTML(rvN, '复习') + (plN ? numHTML(plN, '摸底') : '') + numHTML(Core.minutesFor(q), '分钟左右');
      else {   // 做到一半：复习、新题、摸底分开写，各还剩几题、做了几题，底下一条整份的进度
        const rv = s.phases.filter(isRv), pl = s.phases.filter(p => p.key === 'place'), nw = s.phases.filter(p => !isRv(p) && p.key !== 'place');
        const done = ps => ps.reduce((n, p) => n + p.cleared, 0), all = ps => ps.reduce((n, p) => n + p.total, 0);
        const part = (ps, k) => (all(ps) ? numHTML(all(ps) - done(ps), k, `做完 ${done(ps)}`) : '');
        nums = part(rv, '复习还剩') + part(nw, '新题还剩') + part(pl, '摸底还剩') + numHTML(Core.minutesFor(q), '分钟左右')
          + `<span class="t-prog"><i style="--p:${(s.cleared / Math.max(1, s.total)).toFixed(3)}"></i><span class="k">做完 <span class="read">${s.cleared}/${s.total}</span></span></span>`;
        tag = '<span class="t-state">做到一半</span>';
      }
    }
    tCard.innerHTML = `<span class="t-head"><span class="t-name">今天的课表</span>${tag}</span><span class="t-nums">${nums}</span><span class="t-chips">${chips}</span>`;
  }
  // 自选练习、地图、摸底、加练
  const open = customOpen();
  eCustom.disabled = !open;
  // 「要先重启服务」只在真的进不去时写：按钮亮着、点得进去的时候不叫他去重启
  if (!open && (!accepts.has('drill') || (focusOn() && Core.placeOn(cfg.engine) && !accepts.has('place')))) { $('eCustomA').textContent = '要先重启服务'; $('eCustomB').textContent = ''; }
  else if (!open && !focusOn() && !drillOpen()) { $('eCustomA').textContent = '今天的课表做完后可以练'; $('eCustomB').textContent = ''; }
  else if (!open) { $('eCustomA').textContent = focusOn() ? '今天没有能练的题' : (state.size ? '学过的题今天都到期了，先做今天的课表' : '还没有学过的题'); $('eCustomB').textContent = ''; }   // 今天到期还没做的题留给课表
  else {
    fixSel();
    // 课表做到一半、开着专注范围：点进去临时选中的是专注范围（openCustom），这里就写专注范围，不写「上次」存的那个
    const tmpFocus = focusOn() && !drillOpen() && sel.scope !== 'focus' && focusScopeReady();
    $('eCustomA').textContent = tmpFocus ? selText({...sel, scope: 'focus'}) : selSaved ? `上次 ${selText()}` : selText();
    if (focusOn() && !drillOpen()) $('eCustomB').textContent = `专注范围 ${focusAllCount()} 题`;
    else $('eCustomB').textContent = scopeKeys().map(k => `${SCOPES[k].name} ${k === 'focus' ? focusAllCount() : scopePool(k).total} 题`).join(' · ');
  }
  const taught = content.points.filter(p => !pageOnly(p.id)), mastered = taught.filter(p => stats.get(p.id).level >= 4).length;
  $('eMapA').textContent = `${taught.length} 个知识点 · ${mastered} 个到了 L4`;
  $('eMapB').innerHTML = `${Core.wordStats(content.items, state).collected} 个词 · <span class="nw">对照表</span>`;   // 对照表的入口在地图里；窄屏折行时「对照表」三个字不拆开
  const left = placeLeft(), dr = drillOpen() ? nextDrill() : null, cl = clinicNow();
  ePlace.hidden = !left; eDrill.hidden = !dr; eClinic.hidden = !cl.open;
  if (left) { $('ePlaceA').textContent = `还剩 ${left} 个词`; $('ePlaceB').textContent = `一组 ${Math.min(left, Math.max(1, Math.floor(cfg.engine.placeSize) || 40))} 个`; }
  if (dr) { const q = queueOf(Core.drillState(dr.plan, log, today)); $('eDrillA').textContent = `${dr.left} 题`; $('eDrillB').textContent = `约 ${Core.minutesFor(q)} 分钟`; }
  // 入口照摸底、加练的写法：标题只写名字（窄格子里不折成三行），道数放到下面那行。结算那一行的按钮照旧写「错题诊所 · N 道」
  // 窄格子（缩放 1.5 下和摸底并排）里折行：几段各包一个 .nw，名字只折成「错题 / 诊所」，下面那行只在「·」和「，」后面折，不剩一个字的行。插进去的只有道数（数字）
  if (cl.open) $('eClinicA').innerHTML = `<span class="nw">${cl.items.length} 道 ·</span> <span class="nw">先看讲解，</span><span class="nw">再练一道</span>`;
  const extras = [left ? ePlace : null, dr ? eDrill : null, cl.open ? eClinic : null].filter(Boolean);
  for (const b of [ePlace, eDrill, eClinic]) b.classList.remove('solo');
  if (extras.length === 1) extras[0].classList.add('solo');
  else if (extras.length === 3) extras[2].classList.add('solo');
  entriesEl.classList.toggle('more', extras.length > 0);
  paintWeak(weakList(log));
  paintTime();
  chrome();
  syncRefresh();
}
// 今天能做多少分钟：五个一样宽的按钮，选中的那个是实心的（现成的 .btn[aria-pressed]）。今天的课表做完了也在，改长了接着做
function paintTime() {
  hTime.hidden = !ready || !content.items.length;
  for (const b of $$('[data-m]', hTimeList)) b.setAttribute('aria-pressed', String(+b.dataset.m === dayMin));
}
function setDayMin(m) {
  if (!TIME_OPTS.includes(m) || m === dayMin || mode !== 'day') return;
  dayMin = m;
  try { localStorage.setItem(pKey('dayMin'), JSON.stringify({d: today, m})); } catch (e) {}
  recompute();
  if (!daySess.done) summaryFired = false;   // 改长以后又没做完：再做完时照常放「今天完成」的横幅、数结算的数
  renderHome();
}
/* 主界面「建议先回顾」：弱项评分里够格的（弱项或要留意，而且理由的第一句说的那段时间里答错过）文法知识点，最多三个，分数高的在前。
   只看文法：单词的知识点是按笔记出处分的，听力的知识点也不是一个可以回头学的规则。理由只写评分理由的第一句（近几天几次里错几次）。
   没有够格的就不出这一块。按内容判断，不按位置藏东西。记录条数和日子没变就用上一次的结果 */
let weakMemo = {key: '', list: []};
function weakList(lg) {
  const key = `${today}|${lg.length}|${content.items.length}`;
  if (lg === log && weakMemo.key === key) return weakMemo.list;
  const gram = new Set(content.items.filter(i => i.skill === 'grammar').flatMap(i => i.points));
  const list = Core.weakness(content.items, lg, today, cfg.engine)
    .filter(w => (w.status === 'weak' || w.status === 'watch') && w.parts && /里错/.test(w.parts[0]) && gram.has(w.id) && pointById.has(w.id) && !pageOnly(w.id))
    .slice(0, 3).map(w => ({id: w.id, name: pointById.get(w.id).name, why: w.parts[0]}));
  if (lg === log) weakMemo = {key, list};
  return list;
}
function paintWeak(list) {
  hWeak.hidden = !list.length;
  hWeakList.innerHTML = list.map(w => `<button class="hw" type="button" data-p="${esc(w.id)}"><span class="hw-n">${esc(w.name)}</span><span class="k">${esc(w.why)}</span></button>`).join('');
}

/* ---------- 看得见的进步（甲：主界面顶条；乙：结算页「本周进步」；丙：一整页「我的进步」） ----------
   数据一律来自 Core.progress(content.items, log, today, {engine: cfg.engine})，用全部整理后的 log（不用 pickRecs）。
   只在回主界面、进结算、进「我的进步」时算，每答一题不算；记录和配置没变时复用上次结果。 */
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const mdOf = d => String(d || '').slice(5);
let progMemo = null;
function progressData() {
  const last = log.length ? log[log.length - 1].t : 0;
  const engKey = cfg.engine ? JSON.stringify(cfg.engine) : '';
  if (progMemo && progMemo.log === log && progMemo.len === log.length && progMemo.last === last &&
      progMemo.today === today && progMemo.items === content.items && progMemo.engKey === engKey) return progMemo.data;
  const data = Core.progress(content.items, log, today, {engine: cfg.engine});
  progMemo = {log, len: log.length, last, today, items: content.items, engKey, data};
  return data;
}
function renderProgStrip(data) {
  const tw = data.thisWeek;
  const dots = tw.days.map(x =>
    `<span class="pstrip-dot${x.came ? ' on' : ''}" title="${esc(mdOf(x.d))} · ${x.came ? `${x.answers} 次` : '未练'}">${WD[x.weekday]}</span>`
  ).join('');
  const cbHTML = tw.comebacks > 0
    ? `<span class="v purp">${tw.comebacks}</span><span class="k">道</span>`
    : `<span class="k">本周还没有</span>`;
  pStrip.innerHTML =
    `<span class="pstrip-item"><span class="k">今天新学</span><span class="v">${tw.todayFresh}</span><span class="k">道</span></span>` +
    `<span class="pstrip-week"><span class="k">本周学习</span><span class="v lit">${tw.cameDays}</span><span class="read">/7</span><span class="pstrip-dots" aria-label="近七天学习">${dots}</span></span>` +
    `<span class="pstrip-item"><span class="k">本周翻盘</span>${cbHTML}</span>`;
  pStrip.hidden = false;
}
function renderEndProgress(data) {
  const recent5 = (data.comebacks && data.comebacks.recent || []).slice(0, 5);
  if (!recent5.length) {
    cbList.innerHTML = '<li class="p-empty">本周还没有</li>';
  } else {
    cbList.innerHTML = recent5.map(x => {
      const it = itemById.get(x.item);
      const qLang = it && it.qz ? 'zh-Hans' : 'ja';
      const aLang = it ? ansLang(it) : (/[\u3040-\u30ff]/.test(String(x.answer || '')) ? 'ja' : 'zh-Hans');
      return `<li class="cb-row">` +
        `<div class="cb-q"><span class="qtext" lang="${qLang}">${esc(x.q)}</span><span class="ans" lang="${aLang}">${esc(x.answer)}</span></div>` +
        `<div class="cb-dates"><span class="p-num">${esc(mdOf(x.wrongDay))}</span> <span class="m-no">错</span>，<span class="p-num">${esc(mdOf(x.rightDay))}</span> <span class="m-ok">对</span></div>` +
      `</li>`;
    }).join('');
  }
  const lr = data.longestRecall || [];
  if (!lr.length) {
    longRow.innerHTML = '<span class="k">隔得最久还记得的</span><span class="p-empty">本周还没有</span>';
  } else {
    const top = lr[0], topIt = itemById.get(top.item), topLang = topIt && topIt.qz ? 'zh-Hans' : 'ja';
    const rest = lr.slice(1).map(x => `<span class="lm-i">${esc(x.q)}（<span class="p-num">${x.gap}</span>天）</span>`).join(' · ');
    longRow.innerHTML =
      `<span class="k">隔得最久还记得的</span>` +
      `<span class="long-main"><span class="qtext" lang="${topLang}">${esc(top.q)}</span><span class="gap">隔 <span class="p-num">${top.gap}</span> 天</span></span>` +
      (rest ? `<span class="long-more">${rest}</span>` : '');
  }
  endProg.hidden = false;
  qBox.classList.add('has-prog');
}
function renderProgress() {
  const data = progressData();
  const wks = data.weeks || [];
  if (!wks.length || !data.meta.totalRecords) {
    wkChart.innerHTML = '<div class="p-empty">本周还没有</div>';
  } else {
    const maxFresh = Math.max(1, ...wks.map(w => w.fresh));
    const maxCb = Math.max(1, ...wks.map(w => w.comebacks));
    wkChart.innerHTML = wks.map(w => {
      const pCame = Math.round(100 * w.came / 7);
      const pFresh = Math.round(100 * w.fresh / maxFresh);
      const pCb = Math.round(100 * w.comebacks / maxCb);
      return `<div class="wk-row">` +
        `<div class="wk-lbl"><span class="read">${esc(mdOf(w.from))}～${esc(mdOf(w.to))}</span><span class="k"><span class="p-num">${w.minutes}</span> 分钟</span></div>` +
        `<div class="wk-bars">` +
          `<div class="b-line"><span class="k">学习</span><div class="b-track"><div class="b-fill came" style="width:${pCame}%"></div></div><span class="b-val">${w.came}<span class="u">天</span></span></div>` +
          `<div class="b-line"><span class="k">新学</span><div class="b-track"><div class="b-fill fresh" style="width:${pFresh}%"></div></div><span class="b-val">${w.fresh}<span class="u">道</span></span></div>` +
          `<div class="b-line"><span class="k">翻盘</span><div class="b-track"><div class="b-fill cb" style="width:${pCb}%"></div></div><span class="b-val">${w.comebacks}<span class="u">道</span></span></div>` +
        `</div></div>`;
    }).join('');
  }
  const wd = data.words, base = Math.max(1, wd.seen);
  wordTotal.innerHTML = `题库共 <span class="p-num">${wd.collected}</span> 词`;
  const steps = [
    {cls: '', label: '见过', val: wd.seen, pct: wd.seen ? 100 : 0},
    {cls: 's-1d', label: '隔天还答对过', val: wd.retained1d, pct: Math.round(100 * wd.retained1d / base)},
    {cls: 's-3d', label: '隔三天以上还答对过', val: wd.retained3d, pct: Math.round(100 * wd.retained3d / base)},
    {cls: 's-7d', label: '隔一周以上还答对过', val: wd.retained7d, pct: Math.round(100 * wd.retained7d / base)},
  ];
  wordFunnel.innerHTML = steps.map(s =>
    `<div class="f-step ${s.cls}"><span class="k">${s.label}</span><span class="v">${s.val}</span><div class="f-bar"><b style="width:${s.pct}%"></b></div></div>`
  ).join('');
  const placedPct = Math.round(100 * wd.placed / base);
  wordPlaced.innerHTML =
    `<div class="f-step s-placed"><span class="k">摸底时本来就认得</span><span class="v">${wd.placed}</span><div class="f-bar"><b style="width:${placedPct}%"></b></div></div>`;
  const gr = data.grammar, lvMap = new Map((gr.byLevel || []).map(x => [x.level, x.count]));
  gramTotal.innerHTML = `共 <span class="p-num">${gr.total}</span> 个知识点 · 已练 <span class="p-num">${gr.seen}</span>`;
  const lvOrder = [
    {lv: 4, cls: 'lv4', name: 'L4', sub: '稳固'},
    {lv: 3, cls: 'lv3', name: 'L3', sub: '较熟'},
    {lv: 2, cls: 'lv2', name: 'L2', sub: '在练'},
    {lv: 1, cls: 'lv1', name: 'L1', sub: `含未练 ${gr.unseen}`},
  ];
  gramStack.innerHTML = lvOrder.map(x => {
    const c = lvMap.get(x.lv) || 0;
    return c ? `<div class="g-seg ${x.cls}" style="flex:${c} 0 0"></div>` : '';
  }).join('');
  gramCards.innerHTML = lvOrder.map(x => {
    const c = lvMap.get(x.lv) || 0;
    return `<div class="g-card ${x.cls}"><span class="lv">${x.name}</span><span class="v">${c}</span><span class="sub">${x.sub}</span></div>`;
  }).join('');
}
function openProgress() {
  if (view !== 'home' || !ready || launching) return;
  sfx.tick();
  clearTimeout(syncT);
  if (!syncForm.hidden) syncShowForm(false);
  const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur();
  nav('progress');
}
function leaveProgress() {
  const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur();
  nav('home', {dir: -1});
}

/* ---------- 同步那一行（docs/同步的约定.md） ----------
   只在服务说有同步这回事（状态里 sync.on 是真）时出现。手机网页版、安卓 App 的接线不给这个字段，旧的服务也不给，所以在那里不露面。
   同步由服务做，页面只显示它说的情况、把邮箱和口令交给它一次。口令交出去以后马上清掉，不存。 */
let syncSt = null, syncAt = 0, syncT = 0;
const syncOn = s => !!(s && typeof s === 'object' && s.on === true);
function syncClock(ms) {   // 今天的只写几点几分，别的日子带上月日
  const d = new Date(ms), p = n => String(n).padStart(2, '0'), hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
  return Core.localDay(d) === today ? hm : `${p(d.getMonth() + 1)}-${p(d.getDate())} ${hm}`;
}
function syncText(s) {   // [那一行的字, 是不是出了问题]
  const err = typeof s.error === 'string' ? s.error : '';
  if (s.kind === 'config') return [`同步设置读不了：${err}`, true];
  if (s.kind === 'test' || s.kind === 'other') return [`同步不上：${err}`, true];   // 测试进度、同一份记录上另一个服务在同步：和登没登录无关
  if (s.needLogin) return [`同步 · ${err.startsWith('要重新登录') ? err : `要重新登录${err ? `（${err}）` : ''}`}`, true];
  if (!s.login) return ['同步 · 没登录', false];
  if (err) return [`同步不上：${err}${s.last ? ` · 上次同步 ${syncClock(s.last)}` : ''}`, true];
  const busy = s.busy ? ' · 正在同步' : '';   // 正在同步：接在那一句后面，不盖掉上次同步到几点
  const warn = typeof s.warn === 'string' && s.warn ? s.warn : '';
  if (!s.last) return [`${s.busy ? '同步 · 正在同步' : '同步 · 还没同步过'}${warn ? ` · ${warn}` : ''}`, !!warn];   // 还没同步过也要说 sync.json 写不进
  // 收不了、推不了的几条，sync.json 写不进：照实接在后面，和出错一样醒目
  const more = [s.badPull > 0 ? `后端有 ${s.badPull} 条收不了` : '', s.badPush > 0 ? `本机有 ${s.badPush} 条推不了` : '', warn].filter(Boolean);
  return [`同步 · 已同步到 ${syncClock(s.last)}${s.pushed ? ` · 推 ${s.pushed} 条` : ''}${s.pulled ? ` · 拉 ${s.pulled} 条` : ''}${more.map(x => ` · ${x}`).join('')}${busy}`, more.length > 0];
}
function syncNoteText() {
  if (!profileMode || !curProfile) return '';
  if (syncSt && syncSt.login) return '退出同步只断开云端同步，本机记录仍保留在当前档案；切换或关闭档案不提供锁定或保密。';
  if (curProfile.kind === 'unknown' || curProfile.kind === 'conflict') return '这份档案的旧记录归属未确认，不能直接用密码绑定；如需登录其他账号，请新建空档案。';
  return '切换或关闭档案只用于分开保存进度，不提供锁定或保密。';
}
function syncShowChoice() {
  if (!profileMode || !curProfile || !syncSt || syncSt.login) return false;
  if (unknownNewMode && (curProfile.kind === 'unknown' || curProfile.kind === 'conflict')) return true;
  return curProfile.kind === 'none' && (forceGuestChoice || ProfileCore.needsGuestChoice(curProfile, log.length, flagged.size));
}
function renderSyncAlt(opts = {}) {
  if (!syncAlt) return;
  syncAlt.innerHTML = '';
  const btns = [];
  if (opts.elsewhere) {
    const p = profileList.find(x => x.id === opts.elsewhere);
    const label = p ? `切到已绑定档案「${p.name}」` : '切到已绑定档案';
    btns.push({text: label, act: () => safeSwitchProfile(opts.elsewhere, syncSay)});
  }
  if (pendingCreatedId && (!opts.elsewhere || opts.elsewhere !== pendingCreatedId)) {
    btns.push({text: `打开已建档案「${pendingCreatedName || '新档案'}」`, act: () => safeSwitchProfile(pendingCreatedId, syncSay)});
  }
  if (profileMode && curProfile && (curProfile.kind === 'unknown' || curProfile.kind === 'conflict') && !unknownNewMode) {
    btns.push({text: '新建空档案并用其他账号登录', act: () => { unknownNewMode = true; renderSync(); syncSay('请输入邮箱、密码和新档案名。'); syncNewName.focus(); }});
  }
  for (const b of btns) {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'btn'; el.textContent = b.text;
    el.addEventListener('click', b.act);
    syncAlt.append(el);
  }
  syncAlt.hidden = !btns.length;
}
function renderSync() {
  syncBox.hidden = !syncOn(syncSt);
  if (syncBox.hidden) return;
  const [t, bad] = syncText(syncSt);
  syncLine.textContent = t; syncLine.classList.toggle('bad', bad);
  syncBox.classList.toggle('bad', bad);   // 手机宽度下出了问题的那一行挪到主界面最上面：放在底下，长的原话会被右下角的确认键挡住
  syncNow.hidden = !syncSt.login;
  if (syncLogout) syncLogout.hidden = !(profileMode && curProfile && syncSt.login);
  if (!syncEmail.value && typeof syncSt.email === 'string') syncEmail.value = syncSt.email;
  if (syncChoice) {
    const showChoice = syncShowChoice();
    syncChoice.hidden = !showChoice;
    syncForm.classList.toggle('has-choice', showChoice);
    if (showChoice) {
      const onlyNew = !!(unknownNewMode && curProfile && (curProfile.kind === 'unknown' || curProfile.kind === 'conflict'));
      const adoptRow = syncChoiceAdopt && syncChoiceAdopt.closest('.sync-opt');
      if (adoptRow) adoptRow.hidden = onlyNew;
      if (onlyNew) syncChoiceNew.checked = true;
      syncChoiceTitle.textContent = onlyNew ? '新建空白档案并用其他账号登录（原档案保持不变）：' : '这份访客档案已有学习记录，登录前请先选择：';
      if (syncNewRow) syncNewRow.hidden = !syncChoiceNew.checked;
    }
  }
  if (syncNote) {
    const nt = syncNoteText();
    syncNote.textContent = nt;
    syncNote.hidden = !nt;
  }
  if (syncAlt && !syncAlt.children.length && profileMode && curProfile && (curProfile.kind === 'unknown' || curProfile.kind === 'conflict') && !unknownNewMode) renderSyncAlt();
}
// 回到主界面时问一次服务现在的情况（服务只报它记着的，不联网）。正在同步就过两秒再问
// after：是登录、现在同步那一轮的后续（syncAfter 排的），问到的结果照 syncAfter 的规矩走（还忙就再排一次，拉到了就刷新）
function syncRefresh(after = false) {
  renderSync();
  if (profileInvalidated || reloading || (profileMode && !openToken)) return;
  if (!syncOn(syncSt) || Date.now() - syncAt < 1500) return;
  const reqTok = openToken;
  syncAt = Date.now(); clearTimeout(syncT);
  fetch(profileUrl('/api/sync')).then(async r => {
    if (profileInvalidated || reloading || reqTok !== openToken) return null;
    if (r.status === 409) {
      const j = await jsonOf(r);
      if (profileInvalidated || reloading || reqTok !== openToken) return null;
      if (ProfileCore.isInvalidation(409, j)) { invalidateProfile(j); return null; }
      return null;
    }
    return r.ok ? r.json() : null;
  }).then(j => {
    if (profileInvalidated || reloading || reqTok !== openToken) return;
    if (!syncOn(j)) return syncStop();              // 问不到（服务关了、回的不对）：不留在「正在同步」
    if (after || syncFollow) return syncAfter(j);   // 回主界面时的普通一问清掉了 syncAfter 排的那一下：问到的照样按 syncAfter 走
    syncSt = j; renderSync();
    if (j.busy) syncLater(false);
  }).catch(() => { if (!profileInvalidated && !reloading && reqTok === openToken) syncStop(); });
}
// 服务还在忙：只在主界面上过 2 秒再问；不在主界面（排的时候、到点的时候）就停（2026-12-06 补修二）
function syncLater(after) {
  clearTimeout(syncT);
  if (view !== 'home' || profileInvalidated) return syncStop(true);
  syncT = setTimeout(() => { if (view !== 'home' || profileInvalidated) return syncStop(true); syncAt = 0; syncRefresh(after); }, 2000);
}
// 不再接着问了（离开了主界面、问不到一次）：那一行不留「正在同步」。服务卡住时带的 warn 照旧显示、标红。
// left：是因为离开了主界面才停的。只停问，「这一轮是登录、现在同步跟着的」（syncFollow）留着（2026-12-06 补修三）：回到主界面时那一问
// 照 syncAfter 走，还在忙就接着问，做完了、拉下了记录就刷新页面；syncAt 归零，回来时那一问照常去问。
// 问不到的那一种：跟着的那一轮也算完了（之后照普通那一问走、不刷新页面），syncAt 不归零，照旧隔 1.5 秒以上才再问
function syncStop(left = false) {
  clearTimeout(syncT);
  if (left) syncAt = 0; else syncFollow = false;
  if (syncSt && syncSt.busy) syncSt = {...syncSt, busy: false};
  renderSync();
}
function syncShowForm(open) {
  syncForm.hidden = !open; syncLine.setAttribute('aria-expanded', String(open));
  if (!open) { forceGuestChoice = false; unknownNewMode = false; }
  if (open) {
    if (syncChoiceNew) syncChoiceNew.checked = true;
    renderSync();
    renderSyncAlt();
    if (!syncSt.login) (syncEmail.value ? syncPass : syncEmail).focus();
  }
}
function syncSay(t) { syncMsg.textContent = t || ''; syncMsg.hidden = !t; }
// 登录或现在同步以后拉下来了别的设备的记录：刷新一下页面，算进来（今天的课表照晚到的规矩不变）。还有没存上的作答时不刷新
// 服务还在同步（busy）时，这一轮拉了几条还不算数：不刷新，2 秒后再问一次服务，同步完了照这里的规矩再看要不要刷新
let syncFollow = false;   // 登录、现在同步以后服务还在忙：这一轮还没完，之后不管是谁去问服务，问到的都照 syncAfter 走
function syncAfter(s) {
  if (profileInvalidated) return;
  if (syncOn(s)) syncSt = s;
  renderSync();
  if (s && s.busy) { syncFollow = true; return syncLater(true); }   // 不在主界面时 syncLater 当场就停
  syncFollow = false;
  if (s && s.pulled > 0 && !pending.length && view === 'home') syncReload();
}
function syncReload() { location.reload(); }
async function syncPostRaw(path, body, tok = openToken) {
  if (profileInvalidated || (reloading && tok !== openToken)) return {status: 409, ok: false, data: {kind: 'profile', error: '档案已经切换'}, invalidated: true};
  const r = await fetch(path, {method: 'POST', headers: profileHeaders(tok), body: JSON.stringify(body)});
  let j = null; try { j = await r.json(); } catch (e) {}
  if (reloading && tok !== openToken) return {status: r.status, ok: false, data: j, invalidated: true};
  if (ProfileCore.isInvalidation(r.status, j)) {
    invalidateProfile(j);
    return {status: r.status, ok: false, data: j, invalidated: true};
  }
  return {status: r.status, ok: r.ok, data: j, invalidated: false};
}
async function syncPost(path, body) {
  const res = await syncPostRaw(path, body);
  if (res.invalidated) throw new Error((res.data && res.data.error) || '档案已经切换');
  if (!res.ok) throw new Error((res.data && res.data.error) || `本地服务回了 ${res.status}`);
  return res.data;
}
function setSyncBusy(on) {
  syncGo.disabled = syncNow.disabled = !!on;
  if (syncLogout) syncLogout.disabled = !!on;
  if (syncKeepGuest) syncKeepGuest.disabled = !!on;
}
async function refreshProfileMeta() {
  if (!profileMode || profileInvalidated) return;
  const reqTok = openToken;
  try {
    const r = await fetch('/api/profiles');
    if (profileInvalidated || reqTok !== openToken) return;
    if (r.status === 503) { const j = await jsonOf(r); if (ProfileCore.isInvalidation(503, j)) invalidateProfile(j); return; }
    if (!r.ok) return;
    const j = await jsonOf(r);
    if (!j || !Array.isArray(j.profiles)) return;
    profileList = j.profiles;
    if (curProfile) {
      const hit = profileList.find(x => x.id === curProfile.id);
      if (hit) curProfile = hit;
    }
    renderProfileBtn();
    renderSync();
  } catch (e) {}
}
if (syncChoiceNew && syncChoiceAdopt) {
  const updChoice = () => { if (syncNewRow) syncNewRow.hidden = !syncChoiceNew.checked; };
  syncChoiceNew.addEventListener('change', updChoice);
  syncChoiceAdopt.addEventListener('change', updChoice);
}
if (syncKeepGuest) {
  syncKeepGuest.addEventListener('click', () => {
    syncPass.value = ''; syncSay(''); renderSyncAlt(); syncShowForm(false); syncLine.focus();
  });
}
syncLine.addEventListener('click', () => { if (syncOn(syncSt) && !profileInvalidated) { syncShowForm(syncForm.hidden); syncSay(''); } });
syncForm.addEventListener('keydown', e => { if (e.key === 'Escape') { syncShowForm(false); syncLine.focus(); } });   // 表单浮在上面，Esc 收起
syncForm.addEventListener('submit', async e => {
  e.preventDefault();
  if (profileInvalidated || profileSwitching || reloading) return;
  const email = syncEmail.value.trim(), password = syncPass.value;
  if (!email || !password) return syncSay('要填邮箱和密码。');
  const reqTok = openToken;
  // 若之前 choice=new 建好了一个空档案但登录失败：重试时直接打开它再登录，不重复建第二份
  if (profileMode && pendingCreatedId && syncShowChoice() && syncChoiceNew.checked) {
    const targetId = pendingCreatedId;
    profileSwitching = true;
    let openedTarget = false;
    setSyncBusy(true); syncSay('正在打开已建档案并登录');
    try {
      if (pomoBeforeSwitch) pomoBeforeSwitch();
      if (pending.length) {
        await flush();
        if (profileInvalidated || reloading || reqTok !== openToken) return;
        if (pending.length) {
          const sr = stashRecords(curProfile.id, pending);
          syncSay(ProfileCore.unsavedBlockMessage('切换', pending.length, sr));
          if (pomoBind) pomoBind(curProfile);
          return;
        }
      }
      const op = await syncPostRaw('/api/profile/open', {id: targetId}, reqTok);
      if (op.invalidated || profileInvalidated || reqTok !== openToken) return;
      if (!op.ok || !op.data || !op.data.open) {
        if (pomoBind) pomoBind(curProfile);
        return syncSay((op.data && op.data.error) || `打不开已建档案（${op.status}）`);
      }
      openedTarget = true;
      reloading = true;
      const newTok = op.data.open;
      openToken = newTok; curProfile = null;
      clearTimeout(syncT); syncFollow = false;
      try { localStorage.setItem('activeOpen', newTok); } catch (ex) {}
      const lg = await syncPostRaw('/api/sync/login', {email, password}, newTok);
      if (lg.invalidated) return;
      if (!lg.ok || !lg.data || !lg.data.ok) {
        const msg = (lg.data && lg.data.error) || '没登录上';
        try { sessionStorage.setItem(ProfileCore.keyFor(targetId, 'loginMsg'), JSON.stringify({msg, email, elsewhere: lg.data && lg.data.elsewhere || ''})); } catch (ex) {}
      }
      location.reload();
      return;
    } catch (x) {
      if (openedTarget) {
        try { sessionStorage.setItem(ProfileCore.keyFor(targetId, 'loginMsg'), JSON.stringify({msg: `没登录上：${x.message}`, email, elsewhere: ''})); } catch (ex) {}
        location.reload();
        return;
      }
      if (pomoBind && curProfile && !profileInvalidated) pomoBind(curProfile);
      syncSay(`没登录上：${x.message}`);
    } finally {
      syncPass.value = '';
      if (!reloading) { profileSwitching = false; setSyncBusy(false); }
    }
    return;
  }
  const payload = {email, password};
  if (syncShowChoice()) {
    const choice = syncChoiceAdopt.checked ? 'adopt' : 'new';
    payload.choice = choice;
    if (choice === 'new') {
      const v = ProfileCore.validateName((syncNewName.value || '').trim());
      if (!v.ok) { syncSay(v.error); syncNewName.focus(); return; }
      payload.name = v.name;
    }
  }
  const isNewSwitch = payload.choice === 'new';
  if (isNewSwitch) profileSwitching = true;
  setSyncBusy(true); syncSay(isNewSwitch ? '正在新建档案并登录' : '正在登录');
  try {
    if (isNewSwitch) {
      if (pomoBeforeSwitch) pomoBeforeSwitch();
      if (pending.length) {
        await flush();
        if (profileInvalidated || reloading || reqTok !== openToken) return;
        if (pending.length) {
          const sr = stashRecords(curProfile.id, pending);
          if (pomoBind) pomoBind(curProfile);
          return syncSay(ProfileCore.unsavedBlockMessage('切换', pending.length, sr));
        }
      }
    }
    const res = await syncPostRaw('/api/sync/login', payload, reqTok);
    if (res.invalidated || profileInvalidated || reloading || reqTok !== openToken) return;
    const j = res.data;
    if (res.status === 409 && j && j.need === 'choice') {
      forceGuestChoice = true;
      if (syncChoiceNew) syncChoiceNew.checked = true;
      if (pomoBind && curProfile && isNewSwitch) pomoBind(curProfile);
      renderSync();
      return syncSay(j.error || '这份访客档案已有记录，登录前请先选择新建或并入。');
    }
    if (!res.ok || !j) {
      if (pomoBind && curProfile && isNewSwitch) pomoBind(curProfile);
      return syncSay((j && j.error) || `本地服务回了 ${res.status}`);
    }
    if (Array.isArray(j.profiles)) profileList = j.profiles;
    if (isNewSwitch) {
      if (j.ok && j.switched && j.open) {
        reloading = true; openToken = ''; curProfile = null;
        clearTimeout(syncT); syncFollow = false;
        try { localStorage.setItem('activeOpen', j.open); } catch (ex) {}
        location.reload();
        return;
      }
      if (j.ok && !j.switched) {
        invalidateProfile({error: '新档案已登录，但当前档案在别处已切换，请重新打开页面。'});
        return;
      }
      if (pomoBind && curProfile) pomoBind(curProfile);
      if (j.created && !j.elsewhere) { pendingCreatedId = j.created; pendingCreatedName = payload.name || '新档案'; }
      renderSyncAlt({elsewhere: j.elsewhere || ''});
      const extra = j.created && !j.elsewhere ? '（新空档案已建好；修改密码再点登录会直接用这份空档案，不会重复新建。）' : '';
      return syncSay((j.error || '没登录上') + extra);
    }
    if (!j.ok) {
      syncAfter(j.sync);
      renderSyncAlt({elsewhere: j.elsewhere || ''});
      return syncSay(j.error || '没登录上');
    }
    forceGuestChoice = false; pendingCreatedId = ''; pendingCreatedName = ''; unknownNewMode = false;
    syncSay(''); renderSyncAlt(); syncShowForm(false); syncAfter(j.sync); refreshProfileMeta();
  } catch (x) {
    if (!profileInvalidated && !reloading && reqTok === openToken) {
      if (pomoBind && curProfile && isNewSwitch) pomoBind(curProfile);
      syncSay(`没登录上：${x.message}`);
    }
  } finally {
    syncPass.value = '';
    if (!reloading) { if (isNewSwitch) profileSwitching = false; setSyncBusy(false); }
  }
});
syncNow.addEventListener('click', async () => {
  if (profileInvalidated || profileSwitching || reloading) return;
  const reqTok = openToken;
  setSyncBusy(true); syncSay('正在同步');
  try {
    const j = await syncPost('/api/sync/now', {});
    if (profileInvalidated || reloading || reqTok !== openToken) return;
    syncSay(''); syncAfter(j.sync);
  } catch (x) { if (!profileInvalidated && !reloading && reqTok === openToken) syncSay(`没同步上：${x.message}`); }
  finally { if (!reloading) setSyncBusy(false); }
});
if (syncLogout) {
  syncLogout.addEventListener('click', async () => {
    if (profileInvalidated || profileSwitching || reloading || !profileMode || !curProfile) return;
    const reqTok = openToken;
    setSyncBusy(true); syncSay('正在退出同步');
    try {
      const res = await syncPostRaw('/api/sync/logout', {}, reqTok);
      if (res.invalidated || profileInvalidated || reloading || reqTok !== openToken) return;
      const j = res.data;
      if (!res.ok || !j || !j.ok) return syncSay((j && j.error) || `没退出（${res.status}）`);
      if (syncOn(j.sync)) syncSt = j.sync;
      syncPass.value = '';
      renderSync();
      syncSay('已退出同步。本机记录仍保留在当前档案，原账号可重新登录；切换或关闭档案不是锁定保密。');
      refreshProfileMeta();
    } catch (x) { if (!profileInvalidated && !reloading && reqTok === openToken) syncSay(`没退出：${x.message}`); }
    finally { if (!reloading) setSyncBusy(false); }
  });
}

/* ---------- 学习者档案界面：顶栏入口、选择页、恢复页、失效页、切换弹窗（CYR-96） ---------- */
function renderProfileBtn() {
  if (!profBtn) return;
  const show = profileMode && !!curProfile && !profileInvalidated;
  profBtn.hidden = !show;
  if (!show) return;
  profNow.textContent = curProfile.name || '本机档案';
  profBtn.setAttribute('aria-label', `学习者档案，${profNow.textContent}，${ProfileCore.kindLabel(curProfile.kind)}`);
  profTag.textContent = ProfileCore.kindLabel(curProfile.kind);
  profTag.dataset.kind = curProfile.kind || 'none';
}
function renderProfileCards(container, list, {forDialog = false, onPick} = {}) {
  container.innerHTML = '';
  for (const p of list) {
    const b = document.createElement('button');
    b.type = 'button';
    const isCur = !!(curProfile && p.id === curProfile.id);
    const miss = !!p.missing;
    if (forDialog) {
      b.className = 'prof-dlg-item';
      if (isCur) b.dataset.cur = 'true';
      b.disabled = isCur || miss || profileSwitching;
      const meta = [ProfileCore.kindLabel(p.kind), miss ? '文件夹缺失' : ''].filter(Boolean).join(' · ');
      b.innerHTML = `<span class="prof-dlg-item-main"><span class="prof-dlg-item-name">${esc(p.name)}</span><span class="k">${esc(meta)}</span></span>` +
        `<span class="prof-dlg-item-act">${isCur ? '当前使用' : miss ? '打不开' : '切换'}</span>`;
    } else {
      b.className = 'prof-card in';
      b.disabled = miss || profileSwitching;
      const badgeCls = miss ? 'prof-badge miss' : 'prof-badge';
      const badgeTxt = miss ? '文件夹缺失' : ProfileCore.kindLabel(p.kind);
      const metas = [p.legacy ? '原单人档案' : '独立档案', p.sync ? '已配同步地址' : '仅本机'].join(' · ');
      b.innerHTML = `<span class="prof-card-top"><span class="prof-card-name">${esc(p.name)}</span><span class="${badgeCls}" data-kind="${esc(p.kind || 'none')}">${esc(badgeTxt)}</span></span>` +
        `<span class="prof-card-meta"><span>${esc(metas)}</span></span>`;
    }
    const avatar = document.createElement('span');
    avatar.className = 'prof-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = Array.from(p.name || '访')[0];
    b.prepend(avatar);
    b.dataset.pid = p.id;
    if (!b.disabled && onPick) b.addEventListener('click', () => onPick(p.id));
    container.append(b);
  }
}
function showProfileChooser(msg = '') {
  profViewMode = 'chooser';
  ready = false;
  if (profBtn) profBtn.hidden = true;
  if (profHdrNote) profHdrNote.textContent = `共 ${profileList.length} 份档案`;
  profTitle.textContent = '选择学习者档案';
  profDesc.textContent = profileList.length ? '' : '先新建一份访客档案。';
  profNewForm.querySelector('details').open = !profileList.length;
  const note = msg || profileNote;
  profNotice.textContent = note;
  profNotice.className = 'prof-notice';
  profNotice.hidden = !note;
  profList.hidden = !profileList.length;
  renderProfileCards(profList, profileList, {forDialog: false, onPick: id => safeSwitchProfile(id, t => { profNotice.textContent = t; profNotice.className = 'prof-notice'; profNotice.hidden = !t; })});
  profNewForm.hidden = false;
  profNewMsg.hidden = true;
  if (profRetryStash) profRetryStash.hidden = true;
  profReload.disabled = false;
  profReload.classList.add('prof-btn-primary');
  profActions.hidden = true;
  profFoot.hidden = false;
  nav('profiles', {instant: true});
}
function showRecovery(body) {
  profViewMode = 'recovery';
  profileInvalidated = true;
  ready = false; curProfile = null; openToken = '';
  if (pomoSuspend) pomoSuspend();
  if (profBtn) profBtn.hidden = true;
  clearPersonalDisplay();
  const prob = body && body.recovery && body.recovery.problem ? body.recovery.problem : '';
  const err = body && body.error ? body.error : '档案索引需要检查。';
  if (profHdrNote) profHdrNote.textContent = '已暂停打开';
  profTitle.textContent = '档案需要检查，已暂停打开';
  profDesc.textContent = '为了避免展示或混入他人的记录，本次没有打开任何档案，没有读取个人进度，也没有同步或写入文件。';
  profNotice.textContent = prob && !err.includes(prob) ? `${prob}。${err}` : err;
  profNotice.className = 'prof-notice';
  profNotice.hidden = false;
  profList.hidden = true;
  profNewForm.hidden = true;
  if (profRetryStash) profRetryStash.hidden = true;
  profReload.disabled = false;
  profReload.classList.add('prof-btn-primary');
  profActions.hidden = false;
  profReload.textContent = '重新检查';
  profFoot.hidden = false;
  nav('profiles', {instant: true});
}
function clearPersonalDisplay() {
  $('relearn').hidden = true; $('relearn').replaceChildren();
  log = []; pickRecs = []; state = new Map(); stats = new Map();
  cur = null; locked = false; lastAns = prevRec = null; syncSt = null;
  pStrip.innerHTML = ''; pStrip.hidden = true;
  tCard.innerHTML = ''; entriesEl.hidden = true;
  hWeakList.innerHTML = ''; hWeak.hidden = true; hTime.hidden = true;
  syncEmail.value = ''; syncPass.value = ''; syncForm.hidden = true; syncBox.hidden = true;
  qText.textContent = ''; qHint.textContent = ''; opts.innerHTML = ''; qWhy.innerHTML = ''; qScript.innerHTML = '';
  if (pCardEl) { pCardEl.innerHTML = ''; pCardEl.hidden = true; }
  vPrev.innerHTML = ''; vPrev.hidden = true; vJa.textContent = ''; vZh.textContent = '';
  sumEl.innerHTML = ''; wList.innerHTML = ''; cardsEl.innerHTML = '';
  mapGroups.innerHTML = ''; learnEl.innerHTML = ''; wkChart.innerHTML = '';
  if (tablesStage) tablesStage.innerHTML = '';
  alertInfo = ''; saveFailMsg = ''; renderAlert();
  noteEl.textContent = ''; noteEl.hidden = true;
}
function renderInvalidatedState(stashRes) {
  const stillPending = pending.length;
  profViewMode = staleIsRecovery ? 'recovery' : 'invalidated';
  if (profHdrNote) profHdrNote.textContent = stillPending ? '未存作答待暂存' : (staleIsRecovery ? '已暂停' : '页面已停用');
  profTitle.textContent = staleIsRecovery ? '档案需要检查，已暂停打开' : '档案已经切换';
  const pname = staleProfileName ? `「${staleProfileName}」` : '';
  const parts = [];
  if (staleBaseError) parts.push(staleBaseError);
  if (stillPending > 0) {
    profDesc.textContent = staleIsRecovery
      ? '档案索引出现异常，这一页已隐藏个人内容并停表，不会向任何档案发数据。请先保留本页，恢复存储空间后重试暂存到原档案。'
      : '另一处已经切换或关闭了档案，当前页面已隐藏个人内容并停表，不会向当前新档案发送数据。请先保留本页，恢复存储空间后重试暂存到原档案。';
    const why = ProfileCore.stashFailReason(stashRes && stashRes.reason, stashRes && stashRes.limit);
    parts.push(`原档案${pname}还有 ${stillPending} 条未写入作答未能暂存到本机：${why}。请保留本页；恢复存储后点下方按钮重试暂存到原档案，成功后再刷新。`);
    profNotice.textContent = parts.join(' ');
    profNotice.className = 'prof-notice';
    profNotice.hidden = false;
    if (profRetryStash) {
      profRetryStash.textContent = `重试暂存到原档案${pname}`;
      profRetryStash.hidden = !staleProfileId;
      profRetryStash.disabled = !staleProfileId;
    }
    profReload.disabled = true;
    profReload.classList.remove('prof-btn-primary');
    profReload.textContent = '暂存成功后可重新打开页面';
  } else {
    profDesc.textContent = staleIsRecovery
      ? '档案索引出现异常，这一页已停用，不会再读写任何进度。'
      : '另一处已经切换或关闭了档案，当前页面已清空旧内容并安全停用，不会读写新档案。';
    if (stashRes && stashRes.ok && stashRes.saved > 0) {
      const tot = stashRes.total > stashRes.saved ? `（共 ${stashRes.total} 条）` : '';
      if (staleRetryCount > 0) {
        parts.push(`原档案${pname}的 ${stashRes.saved} 条未写入作答已成功暂存到本机${tot}，重新打开原档案时会自动补存。现在可以重新打开页面。`);
      } else {
        parts.push(`原档案${pname}有 ${stashRes.saved} 条未写入作答已暂存在本机${tot}，重新打开原档案时会自动补存。`);
      }
    }
    profNotice.textContent = parts.join(' ') || '请重新打开页面以加载当前档案。';
    profNotice.className = (stashRes && stashRes.ok && staleRetryCount > 0) ? 'prof-notice info' : 'prof-notice';
    profNotice.hidden = false;
    if (profRetryStash) profRetryStash.hidden = true;
    profReload.disabled = false;
    profReload.classList.add('prof-btn-primary');
    profReload.textContent = '重新打开页面';
  }
  profList.hidden = true;
  profNewForm.hidden = true;
  profActions.hidden = false;
  profFoot.hidden = false;
}
function retryStaleStash() {
  if (!profileInvalidated || !staleProfileId || !pending.length) return;
  staleRetryCount++;
  const res = stashRecords(staleProfileId, pending);
  if (res.ok) {
    pending.length = 0;
    stashedKeys.clear();
    renderInvalidatedState(res);
    if (profReload && !profReload.disabled) profReload.focus();
  } else {
    renderInvalidatedState(res);
  }
}
function invalidateProfile(info) {
  if (profileInvalidated) return;
  profileInvalidated = true;
  ready = false;
  const pid = curProfile ? curProfile.id : '';
  const pname = curProfile ? curProfile.name : '';
  staleProfileId = pid;
  staleProfileName = pname;
  staleBaseError = info && info.error ? info.error : '';
  staleIsRecovery = !!(info && info.kind === 'recovery');
  staleRetryCount = 0;
  afterFlush = null; midSeen = null;
  clearTimeout(advT); autoAdv = false; pendAdv = false;
  clearTimeout(syncT); syncFollow = false;
  clearTimeout(navT); navSeq++;
  clearTimeout(lockT); if (fillAnim) { fillAnim.cancel(); fillAnim = null; }
  if (L) { L.timers.forEach(clearTimeout); L.anims.forEach(a => a.cancel()); launchEl.hidden = true; launching = false; L = null; }
  hush(); stopAnnounce(); skipBanner(); stopCount(); disarmDk(); clearNear();
  if (pomoSuspend) pomoSuspend();
  if (profDialog && profDialog.open) { try { profDialog.close(); } catch (e) {} }
  openToken = ''; curProfile = null;
  if (profBtn) profBtn.hidden = true;
  clearPersonalDisplay();
  let stashRes = null;
  if (pending.length) {
    if (pid) {
      stashRes = stashRecords(pid, pending);
      if (stashRes.ok) { pending.length = 0; stashedKeys.clear(); }
    } else {
      stashRes = {ok: false, reason: 'no_profile', saved: 0, total: 0, pending: pending.length};
    }
  }
  renderInvalidatedState(stashRes);
  nav('profiles', {instant: true});
}
async function safeSwitchProfile(targetId, sayFn) {
  if (profileSwitching || profileInvalidated || reloading || !targetId) return;
  if (curProfile && targetId === curProfile.id) return;
  const say = sayFn || (t => { if (profDlgMsg) { profDlgMsg.textContent = t || ''; profDlgMsg.hidden = !t; } });
  const reqTok = openToken;
  const hadCur = curProfile;
  profileSwitching = true;
  say('正在保存并切换档案…');
  try {
    if (hadCur) {
      if (pomoBeforeSwitch) pomoBeforeSwitch();
      clearTimeout(advT); autoAdv = false; hush(); skipBanner();
      if (pending.length) {
        await flush();
        if (profileInvalidated || reloading || reqTok !== openToken) return;
        if (pending.length) {
          const sr = stashRecords(hadCur.id, pending);
          if (pomoBind) pomoBind(hadCur);
          say(ProfileCore.unsavedBlockMessage('切换', pending.length, sr));
          return;
        }
      }
    }
    const res = await syncPostRaw('/api/profile/open', {id: targetId}, reqTok);
    if (res.invalidated || profileInvalidated || reloading || reqTok !== openToken) return;
    if (!res.ok || !res.data || !res.data.ok) {
      if (hadCur && pomoBind) pomoBind(hadCur);
      if (res.data && Array.isArray(res.data.profiles)) profileList = res.data.profiles;
      say((res.data && res.data.error) || `切换失败（${res.status}）`);
      return;
    }
    reloading = true; openToken = ''; curProfile = null;
    clearTimeout(syncT); syncFollow = false;
    try { localStorage.setItem('activeOpen', res.data.open || ('open:' + Date.now())); } catch (e) {}
    location.reload();
  } catch (e) {
    if (hadCur && pomoBind && !profileInvalidated && !reloading) pomoBind(hadCur);
    say(`切换失败：${e.message}`);
  } finally { if (!reloading) profileSwitching = false; }
}
async function safeCloseProfile(sayFn) {
  if (profileSwitching || profileInvalidated || reloading || !curProfile) return;
  const say = sayFn || (t => { if (profDlgMsg) { profDlgMsg.textContent = t || ''; profDlgMsg.hidden = !t; } });
  const reqTok = openToken;
  const hadCur = curProfile;
  profileSwitching = true;
  say('正在保存并关闭档案…');
  try {
    if (pomoBeforeSwitch) pomoBeforeSwitch();
    clearTimeout(advT); autoAdv = false; hush(); skipBanner();
    if (pending.length) {
      await flush();
      if (profileInvalidated || reloading || reqTok !== openToken) return;
      if (pending.length) {
        const sr = stashRecords(hadCur.id, pending);
        if (pomoBind) pomoBind(hadCur);
        say(ProfileCore.unsavedBlockMessage('关闭', pending.length, sr));
        return;
      }
    }
    const res = await syncPostRaw('/api/profile/close', {}, reqTok);
    if (res.invalidated || profileInvalidated || reloading || reqTok !== openToken) return;
    if (!res.ok || !res.data || !res.data.ok) {
      if (pomoBind) pomoBind(hadCur);
      say((res.data && res.data.error) || `关闭档案失败（${res.status}）`);
      return;
    }
    reloading = true; openToken = ''; curProfile = null;
    clearTimeout(syncT); syncFollow = false;
    try { localStorage.setItem('activeOpen', 'closed:' + Date.now()); } catch (e) {}
    location.reload();
  } catch (e) {
    if (pomoBind && !profileInvalidated && !reloading) pomoBind(hadCur);
    say(`关闭档案失败：${e.message}`);
  } finally { if (!reloading) profileSwitching = false; }
}
async function createNewProfile(inputEl, msgEl, btnEl, inDialog) {
  if (profileSwitching || profileInvalidated || reloading) return;
  const v = ProfileCore.validateName((inputEl.value || '').trim());
  if (!v.ok) { msgEl.textContent = v.error; msgEl.hidden = false; inputEl.focus(); return; }
  const reqTok = openToken;
  btnEl.disabled = true; msgEl.textContent = '正在新建…'; msgEl.hidden = false;
  try {
    const res = await syncPostRaw('/api/profile/new', {name: v.name}, reqTok);
    if (res.invalidated || profileInvalidated || reqTok !== openToken) return;
    if (!res.ok || !res.data || !res.data.ok) {
      msgEl.textContent = (res.data && res.data.error) || `新建失败（${res.status}）`;
      return;
    }
    if (Array.isArray(res.data.profiles)) profileList = res.data.profiles;
    inputEl.value = '';
    const create = inputEl.closest('details');
    create.open = false;
    create.querySelector('summary').focus();
    msgEl.textContent = `已新建「${v.name}」，点击档案即可打开。`;
    if (inDialog) renderProfDialog();
    else {
      profList.hidden = !profileList.length;
      if (profHdrNote) profHdrNote.textContent = `共 ${profileList.length} 份档案`;
      renderProfileCards(profList, profileList, {forDialog: false, onPick: id => safeSwitchProfile(id, t => { profNotice.textContent = t; profNotice.hidden = !t; })});
    }
  } catch (e) {
    if (!profileInvalidated && reqTok === openToken) msgEl.textContent = `新建失败：${e.message}`;
  } finally { btnEl.disabled = false; }
}
function renderProfDialog() {
  if (!profDialog || !curProfile) return;
  profDlgNotice.textContent = profileNote || '';
  profDlgNotice.hidden = !profileNote;
  renderProfileCards(profDlgList, profileList, {forDialog: true, onPick: id => safeSwitchProfile(id)});
}
async function openProfDialog() {
  if (!profDialog || !profileMode || !curProfile || profileInvalidated) return;
  if (profDlgMsg) { profDlgMsg.textContent = ''; profDlgMsg.hidden = true; }
  profDlgNewForm.querySelector('details').open = false;
  renderProfDialog();
  if (!profDialog.open && typeof profDialog.showModal === 'function') {
    try { profDialog.showModal(); } catch (e) { return; }
  }
  await refreshProfileMeta();
  if (profDialog.open && curProfile && !profileInvalidated) renderProfDialog();
}
if (profBtn) profBtn.addEventListener('click', () => openProfDialog());
if (profDlgClose) profDlgClose.addEventListener('click', () => { if (profDialog && profDialog.open) profDialog.close(); });
if (profDlgCloseProfile) profDlgCloseProfile.addEventListener('click', () => safeCloseProfile());
if (profNewForm) profNewForm.addEventListener('submit', e => { e.preventDefault(); createNewProfile(profNewName, profNewMsg, profNewGo, false); });
if (profDlgNewForm) profDlgNewForm.addEventListener('submit', e => { e.preventDefault(); createNewProfile(profDlgNewName, profDlgMsg, profDlgNewGo, true); });
if (profRetryStash) profRetryStash.addEventListener('click', () => retryStaleStash());
if (profReload) profReload.addEventListener('click', () => { if (profileInvalidated && pending.length) return; location.reload(); });
addEventListener('storage', e => {
  if (e.key !== 'activeOpen' || !profileMode || !openToken || profileInvalidated || reloading) return;
  if (!ProfileCore.activeOpenMatches(openToken, e.newValue)) {
    invalidateProfile({error: '同一浏览器的另一标签页已切换或关闭档案。'});
  }
});

/* ---------- 自选练习的三步（含专注范围：选范围 -> 选内容（课、级别、分组和知识点） -> 选长度） ---------- */
const STEPS = () => [
  {key: 'scope', name: '选范围', opts: scopeKeys().map(k => ({v: k, name: SCOPES[k].name, desc: SCOPES[k].desc}))},
  isFocusSel() ? {key: 'focus', name: '选内容', opts: []} : {key: 'skill', name: '选技能', opts: SKILL_OPTS},
  {key: 'len', name: '选长度', opts: LEN_OPTS},
];
const optOff = (key, v) => (key === 'scope' ? (v === 'focus' ? !focusScopeReady() : (focusOn() ? (!drillOpen() || !scopePool(v).total) : !scopePool(v).total)) : key === 'skill' ? !poolOf(sel.scope, v) : key === 'len' && isFocusSel() ? !focusPlanFor(focusSel, v).total : false);
function stepDesc(key, o) {
  if (key === 'scope') {
    if (o.v === 'focus') return [o.desc, focusAllCount() ? `${focusAllCount()} 题` : '今天没有能练的题'];
    if (focusOn() && !drillOpen()) return [o.desc, '今天的课表做完后可以练'];
    return [o.desc, scopePool(o.v).total ? `${scopePool(o.v).total} 题` : state.size ? '这个范围现在没有题' : '还没有学过的题'];   // 学过别的题、只是这个范围里没有：不说「还没有学过」
  }
  if (key === 'skill') return [o.desc, poolOf(sel.scope, o.v) ? `${poolOf(sel.scope, o.v)} 题` : '这个范围里没有学过的题'];
  const s = {...sel, len: o.v};   // 卡片上写的和选中后左下角写的是同一句；题不够时两处都改说实际有几题
  if (isFocusSel(s) && s.len === '5m' && short(s)) return ['', `范围内有 ${customTotal(s)} 题，实际${minText(s)}`];
  return ['', short(s) ? `只有 ${customTotal(s)} 题，${minText(s)}` : minText(s)];
}
function renderFocusPicker() {
  cleanFocusSel();
  const cat = focusCat();
  const lSet = new Set(focusSel.lessons), vSet = new Set(focusSel.levels), gSet = new Set(focusSel.groups), pSet = new Set(focusSel.points);
  const chipHTML = (type, name, pts, on) => {
    const n = focusCountOf(pts), off = n === 0;
    return `<button class="fp-chip${on ? ' on' : ''}${off ? ' off' : ''}" type="button" data-ftype="${type}" data-fv="${esc(name)}" aria-pressed="${on}"${lockedIn || (off && !on) ? ' disabled' : ''}><span>${esc(name)}</span><span class="read">${n} 题</span></button>`;
  };
  const parts = [];
  if (cat.lessons.length) {
    parts.push(`<section class="fp-sec in"><h2>课</h2><div class="fp-chips">${cat.lessons.map(l => chipHTML('lesson', l.name, l.points, lSet.has(l.name))).join('')}</div></section>`);
  }
  if (cat.levels.length) {
    parts.push(`<section class="fp-sec in"><h2>级别</h2><div class="fp-chips">${cat.levels.map(l => chipHTML('level', l.name, l.points, vSet.has(l.name))).join('')}</div></section>`);
  }
  if (cat.groups.length) {
    const rows = cat.groups.map(g => {
      const gPts = g.points.map(p => p.id), n = focusCountOf(gPts), off = n === 0;
      const gOn = gSet.has(g.name);
      const subChecked = gOn ? g.points.length : g.points.filter(p => pSet.has(p.id)).length;
      const part = !gOn && subChecked > 0;
      const exp = focusExpanded.has(g.name);
      const ptsHTML = g.points.map(p => {
        const pn = focusCountOf([p.id]), pOff = pn === 0, pOn = gOn || pSet.has(p.id);
        return `<button class="fp-pt${pOn ? ' on' : ''}${pOff ? ' off' : ''}" type="button" data-ftype="point" data-fv="${esc(p.id)}" data-fg="${esc(g.name)}" aria-pressed="${pOn}"${lockedIn || (pOff && !pOn) ? ' disabled' : ''}><span class="fp-pt-nm">${esc(p.name)}</span><span class="fp-pt-m">${p.level ? `<span class="read">${esc(p.level)}</span>` : ''}<span class="read">${pn} 题</span></span></button>`;
      }).join('');
      return `<div class="fp-grp${gOn ? ' on' : ''}${part ? ' part' : ''}">` +
        `<div class="fp-ghd">` +
          `<button class="fp-gtog${off ? ' off' : ''}" type="button" data-ftype="group" data-fv="${esc(g.name)}" aria-pressed="${gOn}"${lockedIn || (off && !gOn && !part) ? ' disabled' : ''}>` +
            `<span class="fp-gnm">${esc(g.name)}</span>` +
            `<span class="fp-gmeta">${part ? `<span class="read">已选 ${subChecked}/${g.points.length}</span>` : ''}<span class="read">${n} 题</span></span>` +
          `</button>` +
          `<button class="fp-gexp" type="button" data-fexp="${esc(g.name)}" aria-expanded="${exp}">${exp ? '收起' : '展开'}</button>` +
        `</div>` +
        `<div class="fp-pts"${exp ? '' : ' hidden'}>${ptsHTML}</div>` +
      `</div>`;
    }).join('');
    parts.push(`<section class="fp-sec in"><h2>分组</h2><div class="fp-groups">${rows}</div></section>`);
  }
  fpicks.innerHTML = parts.join('');
}
function restoreFocusPick(type, value) {
  const b = [...fpicks.querySelectorAll('[data-ftype], [data-fexp]')].find(x =>
    type === 'expand' ? x.dataset.fexp === value : x.dataset.ftype === type && x.dataset.fv === value);
  if (b && !b.disabled) b.focus();
}
function toggleFocusItem(type, val, grpName) {
  if (lockedIn || view !== 'steps' || shown !== 'steps' || step !== 1 || !isFocusSel()) return;
  cleanFocusSel();
  const cat = focusCat();
  const tog = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); };
  if (type === 'lesson') tog(focusSel.lessons, val);
  else if (type === 'level') tog(focusSel.levels, val);
  else if (type === 'group') {
    const g = cat.groups.find(x => x.name === val);
    if (!g) return;
    const gIds = new Set(g.points.map(p => p.id));
    const idx = focusSel.groups.indexOf(val);
    if (idx >= 0) {
      focusSel.groups.splice(idx, 1);
      focusSel.points = focusSel.points.filter(id => !gIds.has(id));
    } else {
      focusSel.groups.push(val);
      focusSel.points = focusSel.points.filter(id => !gIds.has(id));
    }
  } else if (type === 'point') {
    const g = cat.groups.find(x => x.name === grpName);
    if (!g) return;
    const gIdx = focusSel.groups.indexOf(grpName);
    if (gIdx >= 0) {
      focusSel.groups.splice(gIdx, 1);
      for (const p of g.points) if (p.id !== val && focusCountOf([p.id]) > 0 && !focusSel.points.includes(p.id)) focusSel.points.push(p.id);
    } else {
      tog(focusSel.points, val);
      const selectable = g.points.filter(p => focusCountOf([p.id]) > 0);
      if (selectable.length && g.points.every(p => focusSel.points.includes(p.id) || focusCountOf([p.id]) === 0)) {
        const gIds = new Set(g.points.map(p => p.id));
        focusSel.points = focusSel.points.filter(id => !gIds.has(id));
        if (!focusSel.groups.includes(grpName)) focusSel.groups.push(grpName);
      }
    }
  }
  saveFocusSel();
  sfx.tick();
  renderFocusPicker();
  chrome();
  footOver();
}
function renderSteps() {
  const s = STEPS()[step], isFP = s.key === 'focus';
  VIEWS.steps.classList.toggle('focus-step', isFP);
  picks.hidden = isFP; fpicks.hidden = !isFP;
  if (isFP) { renderFocusPicker(); return; }
  picks.classList.toggle('two', s.opts.length === 2);
  picks.classList.toggle('four', s.opts.length === 4);
  picks.innerHTML = s.opts.map((o, i) => {
    const [d, n] = stepDesc(s.key, o), off = optOff(s.key, o.v);
    return `<button class="pick in${sel[s.key] === o.v ? ' on' : ''}${off ? ' off' : ''}" data-i="${i}" type="button"${lockedIn || off ? ' disabled' : ''}><span class="read p-key">${i + 1}</span><span class="p-name">${esc(o.name)}</span>${d ? `<span class="p-desc">${esc(d)}</span>` : ''}<span class="read p-n">${esc(n)}</span></button>`;
  }).join('');
}
function renderSum() {
  fixSel();
  if (isFocusSel()) {
    const pts = focusPointIds(), avail = focusCountOf(pts), lb = focusScopeLabel();
    const lenLbl = step < 2 ? (LEN_OPTS.find(o => o.v === sel.len) || LEN_OPTS[0]).name : lenText();
    const vals = {scope: SCOPES.focus.name, skill: lb || '未选', len: lenLbl};
    $$('.n', sum3).forEach((n, i) => {
      setNum(n, vals[n.dataset.s]);
      n.classList.toggle('cur', i === step && !lockedIn); n.classList.toggle('later', i > step && !lockedIn);
    });
    sumMin.textContent = step === 1 ? (pts.length ? `一共 ${avail} 题` : '还没选内容') : step === 0 ? `${focusAllCount()} 题` : minText();
    return;
  }
  const vals = {scope: SCOPES[sel.scope].name, skill: SKILL_NAME[sel.skill], len: lenText()};
  $$('.n', sum3).forEach((n, i) => {
    setNum(n, vals[n.dataset.s]);
    n.classList.toggle('cur', i === step && !lockedIn); n.classList.toggle('later', i > step && !lockedIn);
  });
  sumMin.textContent = minText();
}
function pick(i) {
  if (lockedIn || view !== 'steps' || shown !== 'steps') return;
  const s = STEPS()[step], o = s.opts[i]; if (!o || optOff(s.key, o.v)) return;
  sel[s.key] = o.v;
  if (s.key === 'scope' && focusOn()) {
    const confirmingTemporaryFocus = customScopeFallback !== null && o.v === 'focus';
    if (!confirmingTemporaryFocus) {
      customScopeFallback = null;
      try { localStorage.setItem(pKey('customSel'), JSON.stringify(sel)); selSaved = true; } catch (e) {}
    }
  }
  $$('.pick', picks).forEach((b, k) => b.classList.toggle('on', k === i));
  sfx.tick(); chrome();
}
function toStep(i, dir) {
  step = i; setNum(sNo, i + 1); setNum(sName, STEPS()[i].name);
  nav('steps', {dir}); sfx.tick();
}
function openCustom() {
  if (!customOpen()) return;
  fixSel();
  customScopeFallback = null;
  if (focusOn() && !drillOpen() && sel.scope !== 'focus' && focusScopeReady()) {
    customScopeFallback = sel.scope;
    sel.scope = 'focus';
  }
  step = 0; put(sNo, 1); put(sName, STEPS()[0].name); nav('steps'); sfx.tick();
}
// 最后一步按下开始：选择区被盖住，左上角的返回变成取消；确认键里的线走满（1.2 秒）就开始，再按一次立刻开始
function lockIn() {
  if (midnight()) return;
  if (focusOn() && !drillOpen() && !isFocusSel()) return;
  if (isFocusSel() && !focusPlanFor(focusSel, sel.len).total) return;
  lockedIn = true; chrome();
  lkKind.textContent = isFocusSel() ? '专注范围' : '自选练习';
  lkTitle.textContent = selText(); lkMin.textContent = minText();
  lockin.hidden = false; $$('.pick', picks).forEach(b => { b.disabled = true; });
  if (!RM) {
    lkBg.animate([{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}], {duration: 280, easing: EASE});
    [...lockin.children].slice(1).forEach((n, i) => n.animate([{opacity: 0, transform: 'translateY(6px)'}, {opacity: 1, transform: 'none'}], {duration: 260, delay: 120 + i * 60, easing: EASE, fill: 'backwards'}));
  }
  sfx.tick();
  fillAnim = goFill.animate([{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}], {duration: AUTO_MS, easing: 'linear', fill: 'forwards'});
  lockT = setTimeout(startCustom, AUTO_MS);
}
function unlock() {
  lockedIn = false; clearTimeout(lockT); if (fillAnim) { fillAnim.cancel(); fillAnim = null; }
  lockin.hidden = true; renderSteps(); chrome();
}
function startCustom() {
  if (!lockedIn) return;
  const kind = isFocusSel() ? 'focusPick' : 'custom';
  unlock();
  startGroup(kind);
}

/* ---------- 启动画面 ----------
   盖住整页，任何点击或按键都让它立刻结束。跳过用的那一下只用来跳过，不会穿透到底下的题目，也不算作答。
   到 14% 时底下换成做题页（这时题目还没开始计时），到 86% 时露出来：指示块滑进来、放开局横幅、题目开始计时。 */
let L = null, launching = false;
function launch(o) {
  if (launching) endLaunch();
  skipBanner(); hush();
  launching = true; L = {anims: [], timers: [], o, swapped: false, revealed: false};
  lTitle.textContent = o.title;
  lNums.innerHTML = o.nums.map(([n, k]) => `<span class="l-num"><b>${esc(n)}</b><span>${esc(k)}</span></span>`).join('');
  lChips.innerHTML = o.chips.map(c => `<li class="chip" style="--dc:${c.key ? hueOf(c.key) : 'var(--line)'}"${c.ja ? ' lang="ja"' : ''}>${esc(c.name)}${c.n != null ? `<span class="read">${esc(c.n)}</span>` : ''}</li>`).join('');
  launchEl.hidden = false;
  const D_ = RM ? 1000 : LAUNCH_MS, A = (node, kf) => L.anims.push(node.animate(kf, {duration: D_, fill: 'both', easing: 'linear'}));
  // 一个元素：a 到 b 毫秒进场，c 到 d 毫秒退场
  const io = (node, a, b, c, d, from, mid, to) => A(node, [{offset: 0, ...from}, {offset: a / D_, ...from, easing: EASE}, {offset: b / D_, ...mid}, {offset: c / D_, ...mid, easing: OUT}, {offset: d / D_, ...to}, {offset: 1, ...to}]);
  const nums = [...lNums.children], chips = [...lChips.children];
  if (RM) {   // 减少动画：1 秒，只淡入淡出，不位移不缩放，没有闪光
    const f = n => io(n, 0, 140, 860, 1000, {opacity: 0}, {opacity: 1}, {opacity: 0});
    io(lVeil, 0, 140, 880, 1000, {opacity: 0}, {opacity: 1}, {opacity: 0});
    A(lPlate, [{transform: 'scaleX(1)', opacity: 0}, {transform: 'scaleX(1)', opacity: 1, offset: .14}, {transform: 'scaleX(1)', opacity: 1, offset: .86}, {transform: 'scaleX(1)', opacity: 0}]);
    A(lStripe, [{transform: 'none', opacity: 0}, {transform: 'none', opacity: 1, offset: .14}, {transform: 'none', opacity: 1, offset: .86}, {transform: 'none', opacity: 0}]);
    [lTitle, ...nums, ...chips].forEach(f);
  } else {
    io(lVeil, 0, 210, 1320, 1500, {opacity: 0}, {opacity: 1}, {opacity: 0});
    io(lPlate, 60, 300, 1260, 1500, {transform: 'translateX(0) scaleX(0)'}, {transform: 'translateX(0) scaleX(1)'}, {transform: 'translateX(101%) scaleX(1)'});
    io(lStripe, 150, 390, 1230, 1440, {transform: 'translateX(-101%)'}, {transform: 'translateX(0)'}, {transform: 'translateX(101%)'});
    A(lFlash, [{opacity: 0}, {opacity: 0, offset: .19}, {opacity: .5, offset: .21}, {opacity: 0, offset: .38}, {opacity: 0}]);
    io(lTitle, 105, 360, 1230, 1410, {opacity: 0, transform: 'translateX(-56px)'}, {opacity: 1, transform: 'translateX(0)'}, {opacity: 0, transform: 'translateX(72px)'});
    nums.forEach((n, i) => io(n, 330 + i * 50, 650 + i * 50, 1240 + i * 20, 1400 + i * 20, {opacity: 0, transform: 'translateY(14px)'}, {opacity: 1, transform: 'none'}, {opacity: 0, transform: 'translateY(-8px)'}));
    chips.forEach((n, i) => io(n, 480 + i * 60, 760 + i * 60, 1260 + i * 20, 1400 + i * 20, {opacity: 0, transform: 'scaleX(0)'}, {opacity: 1, transform: 'scaleX(1)'}, {opacity: 0, transform: 'scaleX(1)'}));
  }
  L.timers.push(setTimeout(lSwap, D_ * .14), setTimeout(lReveal, D_ * .86), setTimeout(endLaunch, D_), setTimeout(() => sfx.launchHit(), D_ * .2));
  sfx.launch();
}
function lSwap() { if (!L || L.swapped) return; L.swapped = true; L.o.swap(); }
function lReveal() { if (!L || L.revealed) return; L.revealed = true; launching = false; L.o.reveal(); launching = true; }
function endLaunch(skipped) {   // skipped：他按键或点击跳过的（不是到时间自己结束），启动的那一段声音跟着淡掉
  if (!L) return;
  if (skipped === true) sfx.cut();
  const l = L; l.timers.forEach(clearTimeout);
  lSwap();
  l.anims.forEach(a => a.cancel());
  launchEl.hidden = true; launching = false; L = null;
  if (!l.revealed) { l.revealed = true; l.o.reveal(); }
}
// 开始一组：启动画面，底下换成做题页，退场时放开局横幅
function startPlay(o) {
  sfx.tick(); clearTimeout(advT);
  launch({title: o.title, nums: o.nums, chips: o.chips, swap: enterPlay, reveal: () => revealPlay(o.banner)});
}
function enterPlay() {
  stopAnnounce(); skipBanner(); clearTimeout(advT);
  if (lockedIn) unlock();
  view = 'play'; chrome(); showView('play');
  phaseKey = '';
  hideDelta(dDone); hideDelta(dCombo);
  lastAns = prevRec = null; pendAdv = false; clearSub();   // 新的一组：字幕条上不留上一组的题
  renderTop(); showCurrent();
}
function revealPlay(banner) {
  if (view !== 'play') return;
  const li = phasesEl.children[phaseIdx];   // 启动画面退场时，当前阶段那一格滑进来
  if (li && !RM) li.animate([{translate: '56px 0', opacity: 0}, {translate: '0 0', opacity: 1}], {duration: 450, easing: EASE});
  armQ();
  if (banner) fire(banner);
}

/* ---------- 两个固定角落：右下角确认，左上角返回 ---------- */
function primary() {
  if (launching) return endLaunch();
  if (!ready) return;
  if (view === 'home') return startDay();
  if (view === 'learn') return inClinicStep() ? startClinicItem() : startPractice();
  if (view === 'steps') {
    if (go.disabled) return;
    if (focusOn() && step === 0 && optOff('scope', sel.scope)) return;
    if (lockedIn) { clearTimeout(lockT); return startCustom(); }
    if (step < 2) return toStep(step + 1, 1);
    return lockIn();
  }
}
function backAct() {
  if (launching) return endLaunch();
  if (view === 'steps') {
    if (lockedIn) { sfx.tick(); return unlock(); }
    if (step > 0) return toStep(step - 1, -1);
    sfx.tick(); return nav('home', {dir: -1});
  }
  if (view === 'map') { sfx.tick(); return nav('home', {dir: -1}); }
  if (view === 'tables') { sfx.tick(); return tablesPage !== 'list' ? (tablesPage = 'list', renderTables()) : nav('map', {dir: -1}); }   // 从地图进来的，回地图
  if (view === 'progress') { sfx.tick(); return leaveProgress(); }
  if (view === 'learn') { sfx.tick(); return learnBack(); }
  if (view === 'play') { sfx.tick(); return goHome(); }
}

/* ---------- 输入 ---------- */
go.addEventListener('click', primary);
back.addEventListener('click', backAct);
tCard.addEventListener('click', () => { if (view === 'home') startDay(); });
eCustom.addEventListener('click', () => { if (view === 'home') openCustom(); });
eMap.addEventListener('click', () => { if (view === 'home') { sfx.tick(); nav('map'); } });
mTables.addEventListener('click', () => { if (view === 'map') { sfx.tick(); tablesPage = 'list'; nav('tables'); } });   // 对照表的入口在知识点地图最上面（主界面放不下，2026-12-05 主导定的）
pStrip.addEventListener('click', openProgress);
hWeakList.addEventListener('click', e => { const b = e.target.closest('.hw'); if (b && view === 'home') openPage({kind: 'p', id: b.dataset.p}); });
hTimeList.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b && view === 'home' && ready) { sfx.tick(); setDayMin(+b.dataset.m); } });
ePlace.addEventListener('click', () => { if (view === 'home') startGroup('place'); });
eDrill.addEventListener('click', () => { if (view === 'home') startGroup('drill'); });
eClinic.addEventListener('click', () => { if (view === 'home') startClinic(); });
picks.addEventListener('click', e => { const b = e.target.closest('.pick'); if (b) pick(+b.dataset.i); });
fpicks.addEventListener('click', e => {
  const exp = e.target.closest('[data-fexp]');
  if (exp) {
    const g = exp.dataset.fexp;
    if (focusExpanded.has(g)) focusExpanded.delete(g); else focusExpanded.add(g);
    const restore = e.detail === 0;
    sfx.tick(); renderFocusPicker(); if (restore) restoreFocusPick('expand', g); footOver(); return;
  }
  const b = e.target.closest('[data-ftype]');
  if (b && !b.disabled) {
    const {ftype, fv} = b.dataset, restore = e.detail === 0;
    toggleFocusItem(ftype, fv, b.dataset.fg);
    if (restore) restoreFocusPick(ftype, fv);
  }
});
opts.addEventListener('click', e => { const b = e.target.closest('.opt'); if (b && !b.disabled) answer(b.dataset.v); });
let composing = false;
inBox.addEventListener('compositionstart', () => { composing = true; disarmDk(); });
inBox.addEventListener('compositionend', () => { composing = false; });
inBox.addEventListener('input', () => { if (dkArmed) disarmDk(); });
// 光标离开输入框（鼠标点出去、按 Esc 出框，切到别的窗口也会有这一下）：那一次空回车作废、提示收起，回到框里重新数（2026-12-07）
inBox.addEventListener('blur', () => { if (dkArmed) disarmDk(); });
// 单按什么都不做的键：修饰键、几个锁定键
const LONE_KEYS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock']);
// 按钮看得见又能点（自己或外层没被藏起来、没停用）：快捷键「等于点它一下」之前先问这个
const btnShown = b => !!b && !b.disabled && b.getClientRects().length > 0;
// 输入框算不算空着：规范化（判对错用的那一套）以后是空串就算，只打了「、」「。」这类标点和空格的也一样，不交，走「再按一次回车算不知道」
const blankIn = v => Core.norm(v) === '';
inBox.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || composing) return;
  // 按住回车时自动重复的那几下：不让浏览器拿它去提交表单（不然答完的反馈一闪，就被下一下当成「下一题」跳过去）
  if (e.repeat) { e.preventDefault(); return; }
  // 带 Alt、Ctrl、Meta 的回车也不交给浏览器提交表单：交答案、答完进下一题都只认不带修饰键的回车（和数字键一样）
  if (e.altKey || e.ctrlKey || e.metaKey) { e.preventDefault(); return; }
  if (view !== 'play' || !cur || locked || !blankIn(inBox.value)) return;
  // 只有键盘回车才走「再按一次回车算不知道」；空着点「确定」不触发（浏览器隐式提交时 submitter 也会是「确定」，不能靠 submitter 区分）
  e.preventDefault();
  if (dkArmed) { disarmDk(); answer('不知道', true); }
  else { dkArmed = true; dkHint.hidden = false; }
});
inForm.addEventListener('submit', e => {
  e.preventDefault();
  if (view !== 'play' || !cur) return;
  if (locked) return advance();
  if (composing) return;
  const v = inBox.value.trim(); if (blankIn(v)) return;
  disarmDk();
  answer(v);
});
dkBtn.addEventListener('click', () => { if (view === 'play' && cur && !locked) answer('不知道', true); });
nextBtn.addEventListener('click', () => { sfx.tick(); advance(); });
playBtn.insertAdjacentHTML('beforeend', '<kbd class="kbd" aria-hidden="true">P</kbd>');
slowBtn.insertAdjacentHTML('beforeend', '<kbd class="kbd" aria-hidden="true">S</kbd>');   // 键帽：S 慢速、0 不知道（2026-12-07 CYR-62）
dkBtn.insertAdjacentHTML('beforeend', '<kbd class="kbd" aria-hidden="true">0</kbd>');
playBtn.addEventListener('click', () => speakQ(1));
slowBtn.addEventListener('click', () => speakQ(0.7));
toClinicBtn.addEventListener('click', () => { if (view === 'play') startClinic(); });
moreBtn.addEventListener('click', () => (mode === 'day' ? startDay() : startGroup(mode)));   // 「再来一组」：今天的课表加新题；摸底、加练、自选练习换下一组
toHomeBtn.addEventListener('click', () => { sfx.tick(); goHome(); });
alertBtn.addEventListener('click', flush);
tSfx.addEventListener('click', () => { setToggle(tSfx, '音效', !on(tSfx)); sfx.tick(); });
tVoice.addEventListener('click', () => { setToggle(tVoice, '语音', !on(tVoice)); if (!on(tVoice)) hush(); });
// 任何点击或按键：先让正在播的横幅和启动画面让位。
// 按下鼠标跳过启动画面时，同一下的 click 不再落到底下；按键跳过时，这个键不往下传（不会答题、不会翻页），并吞掉空格松开时浏览器补发的那个 click
let swallowPtr = 0, swallowUntil = 0;
addEventListener('pointerdown', e => {
  gesture = true;
  if (launching) { swallowPtr = performance.now() + 1000; e.preventDefault(); endLaunch(true); return; }
  skipBanner(); sfx.cut();   // 他一有动作，横幅让位，还在响的那一段长音效也跟着淡掉（页面自己清横幅时不切，不然换页会把启动的声音切掉）
}, true);
addEventListener('click', e => {
  const t = performance.now(), stop = () => { e.stopPropagation(); e.preventDefault(); };
  if (t < swallowPtr) { swallowPtr = 0; return stop(); }
  if (t < swallowUntil && e.detail === 0) return stop();
  if (launching) { stop(); endLaunch(true); return; }
  // 鼠标点过的按钮不留焦点：不然接着按回车，又点了一次那个按钮，而不是右下角的确认（用 Tab 移过去的焦点照旧留着）
  const b = e.detail > 0 && e.target.closest && e.target.closest('button');
  if (b) setTimeout(() => { if (document.activeElement === b) b.blur(); }, 0);
}, true);
// 主界面「主题」菜单开着时的按键（文件末尾主题那一段设成一个函数）：返回真就是这一下按键归菜单，下面的主按键处理不再往下走（CYR-77）
let themeKeys = null;
// 番茄钟（文件末尾那一段）设的三个钩子：弹窗开着时的按键归它；答完一题告诉它；换屏告诉它（沉浸、答完休息要看在哪一屏）。旧页面没有番茄钟的元素时都是 null
let pomoKeys = null, pomoAfterAnswer = null, pomoOnView = null;
let pomoBind = null, pomoBeforeSwitch = null, pomoSuspend = null;
const profKeys = e => {
  if (profDialog && profDialog.open) { gesture = true; return true; }
  return profileInvalidated;
};
addEventListener('keydown', e => {
  if (LONE_KEYS.has(e.key)) return;   // 单按这几个键：什么都不做（不收横幅、不切音效）
  if (pomoKeys && pomoKeys(e)) return;   // 番茄钟的弹窗开着：按键都归弹窗（Esc 由弹窗自己关），不落到底下的做题、翻页、返回
  if (profKeys(e)) return;   // 档案弹窗开着或页面已因切换停用：按键不落到底下
  if (pdKeys && pdKeys(e)) return;   // 句型辞典看原页的弹窗开着：按键归弹窗
  // 做题页上按住 Esc 不放：自动重复的那几下一律不做任何事（不然第一下出框，后面几下把页面返回掉）。只有新按下的那一下算（2026-12-07）
  // 看原页弹窗里按住 Esc 也一样：第一下关弹窗，没松开之前的自动重复不把学习页退掉；松开再按一次才是返回（2026-12-14）
  if (e.key === 'Escape' && e.repeat && (view === 'play' || pdEscHeld)) { e.preventDefault(); return; }
  gesture = true;
  if (launching) { e.preventDefault(); e.stopPropagation(); swallowUntil = performance.now() + 400; endLaunch(true); return; }
  const bannerUp = bannerOn();   // 收横幅之前先记下它还在不在台上：0 在横幅还在时只收横幅（CYR-73）
  skipBanner(); sfx.cut();
  // 主题菜单开着时：回车、空格只选中焦点所在的那一项或只关菜单，Esc 只关菜单，上下键在几项之间移动，都不走到 primary()、backAct()（CYR-77）
  if (themeKeys && themeKeys(e)) return;
  if (e.isComposing || e.keyCode === 229 || !ready) return;
  const t = e.target, tag = t && t.tagName, typing = tag === 'INPUT' || tag === 'TEXTAREA' || !!(t && t.isContentEditable), onBtn = !!(t && t.closest && t.closest('button'));
  const bare = !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !composing;
  const mod = e.ctrlKey || e.metaKey || e.altKey;   // 带 Alt、Ctrl、Win 的回车、空格：不前进、不点卡片，也不拦（浏览器和系统的快捷键照常）
  if (typing && t.closest('.notebook')) {
    if (e.key === 'Escape') { e.preventDefault(); t.blur(); }
    return;
  }
  // 有实体键盘、光标在没答的输入题框里：Esc 只让光标离开输入框（打的字留着，「再按一次回车算不知道」收起），不离开做题页；再按一次才是返回
  if (e.key === 'Escape' && !composing && hasKbd() && t === inBox && view === 'play' && cur && !locked && !inBox.readOnly) { e.preventDefault(); disarmDk(); clearNear(); inBox.blur(); return; }
  if (e.key === 'Escape') { if (!composing) { e.preventDefault(); backAct(); } return; }
  // 焦点在按钮、链接或能点的卡上按住回车、空格：自动重复的那几下拦下，浏览器（和下面卡片那一行）不连着点。第一下照常
  if (e.repeat && (e.key === 'Enter' || e.key === ' ') && t && t.closest && t.closest('button, a[href], [role="button"], .card.tap, summary')) { e.preventDefault(); return; }
  if ((e.key === 'Enter' || e.key === ' ') && t && t.matches && t.matches('.card.tap')) { if (!mod) { e.preventDefault(); t.click(); } return; }   // 用 Tab 移到卡片上，回车进学习页
  if (view === 'play') {
    if (t?.closest?.('summary')) return;
    if (cur?.learning) {
      if (!onBtn && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        if (bare) $('relearn').querySelector('button')?.click();
      }
      return;
    }
    // 输入题答完以后输入框设成只读、焦点还留在上面：只放开 R、P 和 S（S 和 P 认的条件一样），回车、空格、数字键仍按打字拦截，避免和 inForm 的 submit 重复推进
    const roIn = t === inBox && inBox.readOnly;
    const roKey = roIn && (e.key === 'r' || e.key === 'R' || e.key === 'p' || e.key === 'P' || e.key === 's' || e.key === 'S');
    if (typing && !roKey) return;                               // 打字时不抢按键
    if (e.key === ' ' && !onBtn) e.preventDefault();            // 做题页上的空格一律不滚动页面（输入框里、按钮上除外）
    // 数字键只认新按下、不带 Alt/Ctrl/Meta 的那一下（bare）：按住不放时自动重复的那几下，会在自动跳到的下一题上照答。
    // 做题页要真的露出来（shown）才认：从学习页回来的退场动画那 160 毫秒里，题目还藏着
    if (/^[1-4]$/.test(e.key) && bare && shown === 'play' && cur && cur.item.type === 'choice' && !locked) {
      const b = $$('.opt')[+e.key - 1]; if (b) answer(b.dataset.v);
    } else if (e.key === 'Enter' && bare && hasKbd() && shown === 'play' && !onBtn && cur && cur.item.type === 'input' && !locked && !inBox.readOnly) {
      // 有实体键盘、光标不在输入框里、输入题还没答：Enter 让光标进输入框。这一下不交答案，也不算「空着按回车」
      // （拦下默认动作：不然这个回车落到刚对焦的输入框上，浏览器会拿它提交表单）
      e.preventDefault(); inBox.focus({preventScroll: true});
    } else if ((e.key === 'Enter' || e.key === ' ') && !onBtn && (!nextBtn.hidden || !toHomeBtn.hidden)) {
      e.preventDefault(); if (!bare || shown !== 'play') return;   // 自动重复的、带 Alt/Ctrl/Meta 的也吞掉（空格不滚动页面），只是不前进
      if (!nextBtn.hidden) advance(); else goHome();   // 结算时确认就是回主界面
    } else if (bare && (e.key === 'r' || e.key === 'R') && shown === 'play' && !vPrev.hidden && prevRec) {
      e.preventDefault(); openPrev();                           // 回看上一题（和点上一题那一条走同一个函数）
    } else if (bare && (e.key === 'p' || e.key === 'P') && shown === 'play' && cur && cur.item.skill === 'listening') {
      e.preventDefault(); speakQ(1);                            // 听力题再听一次
    } else if (bare && (e.key === 's' || e.key === 'S') && shown === 'play' && cur && cur.item.skill === 'listening' && btnShown(slowBtn)) {
      // S：等于点一下「慢速」，认的条件和上面的 P 一样；「慢速」不显示或停用时不做也不拦（2026-12-07 CYR-62）
      e.preventDefault(); speakQ(0.7);
    } else if (bare && e.key === '0' && shown === 'play' && cur && !locked && btnShown(dkBtn)) {
      // 0（主键盘和开着 NumLock 的小键盘都是这个键）：题还没答、「不知道」看得见时，等于点它一下（2026-12-07 CYR-62）。
      // 横幅还盖着题目时，这一下只收横幅、不答题：0 是确定的答错，看不见题就记下一条删不掉的错（CYR-73）。数字键 1 到 4 照旧收了接着答
      e.preventDefault(); if (!bannerUp) answer('不知道', true);
    }
  } else if (view === 'learn') {
    if (!typing && bare && (e.key === 'r' || e.key === 'R') && shown === 'learn' && learnFrom === 'play' && !inClinicStep()) {
      e.preventDefault(); backAct();                            // 从做题页进来的学习页：按 R 返回（和 Esc、返回键走同一个函数）
    } else if (!typing && bare && (e.key === 'p' || e.key === 'P') && shown === 'learn') {
      // P：「刚才那一题」那张卡上的喇叭，等于点它一下（正在放时再按是停，和点一样走 replayPlay）。没有喇叭时不做也不拦（2026-12-07 CYR-47、49）
      const rp = learnEl.querySelector('#lPin button[data-replay]');
      if (rp) { e.preventDefault(); replayPlay(rp); }
    } else if (!typing && bare && (e.key === 's' || e.key === 'S') && shown === 'learn') {
      // S：单词页例句的「看意思」还没点开时，等于点它一下；点开以后键就没了，再按什么都不做（2026-12-07 CYR-49）
      const xz = learnEl.querySelector('button[data-exzh]');
      if (xz) { e.preventDefault(); showExZh(xz); }
    }
  } else if (view === 'home' || view === 'steps') {
    if (typing) return;                                         // 在同步的登录框里打字：回车、空格不开始今天的课表
    // 换屏那 160 毫秒（这一屏还没真的露出来）：回车、数字键都不认，回车、空格的默认动作照样拦下
    if (shown !== view) { if ((e.key === 'Enter' || e.key === ' ') && !mod) e.preventDefault(); return; }
    if (view === 'steps' && !(step === 1 && isFocusSel()) && /^[1-4]$/.test(e.key)) { if (bare) pick(+e.key - 1); return; }   // 同上：只认新按下的那一下
    if ((e.key === 'Enter' || e.key === ' ') && !onBtn && !mod) { e.preventDefault(); if (!e.repeat) primary(); }   // 前进只认不带修饰键的那一下（和数字键一样）
  }
}, true);


/* ---------- 启动 ---------- */
// 读到数据之前主界面的大块上写着现在的情况；读不到、开机出错时也写在那里
function halt(t, h) { ready = false; bootMsg = [t, h]; renderHome(); }
async function boot() {
  today = Core.localDay(new Date());
  nav('home', {instant: true});
  if (location.protocol === 'file:') return halt('请双击「启动.bat」打开', '直接打开这个文件读不到题库，也存不了进度。');
  let data, stateErr = '';
  // 读得久（服务卡在别的事上，比如往网盘复制备份）：不放弃，15 秒以后在「正在读取」底下加一句，读到了照常往下走
  const slowT = setTimeout(() => { if (!ready && bootMsg[0] === '正在读取') { bootMsg = ['正在读取', '还在读取进度。超过一分钟还是这样，就关掉重新打开。']; renderHome(); } }, 15000);
  let r;
  try { r = await fetch('/api/state'); }
  catch (e) { clearTimeout(slowT); return halt('连不上本地服务', '请双击「启动.bat」重新打开。'); }
  if (!r.ok) {
    const errBody = await jsonOf(r);
    if (r.status === 503 && errBody && errBody.kind === 'recovery') { clearTimeout(slowT); return showRecovery(errBody); }
    stateErr = errBody && typeof errBody.error === 'string' ? errBody.error.slice(0, 200) : '';
    if (!stateErr) { clearTimeout(slowT); return halt('读不到进度', `本地服务回了 ${r.status}。关掉重新打开再试一次。`); }
  } else {
    try { data = await r.json(); }
    catch (e) { clearTimeout(slowT); return halt('读不到进度', '读到的进度不完整。关掉重新打开再试一次。'); }
  }
  clearTimeout(slowT);
  if (stateErr) return halt('读不到进度', `服务说：${stateErr}。关掉黑色窗口，再双击「启动.bat」。`);
  const hasProfiles = Object.prototype.hasOwnProperty.call(data, 'profile') && Array.isArray(data.profiles);
  profileMode = hasProfiles;
  profileList = hasProfiles ? data.profiles : [];
  profileNote = hasProfiles && typeof data.profileNote === 'string' ? data.profileNote : '';
  if (profileMode && !data.profile) {
    curProfile = null; openToken = '';
    if (pomoSuspend) pomoSuspend();
    return showProfileChooser();
  }
  curProfile = profileMode ? data.profile : null;
  openToken = profileMode && typeof data.open === 'string' ? data.open : '';
  if (profileMode && curProfile) {
    try { ProfileCore.migrateLegacy(curProfile.id, !!curProfile.legacy, localStorage, sessionStorage); } catch (e) {}
    if (openToken) {
      try { if (localStorage.getItem('activeOpen') !== openToken) localStorage.setItem('activeOpen', openToken); } catch (e) {}
    }
  }
  loadProfilePrefs();
  cfg = data.config;
  const errs = (data.errors || []).concat(Core.validateContent(data.packs));
  const merged = Core.mergePacks(data.packs), ids = new Set(merged.points.map(p => p.id));
  verbPool = (data.packs || []).flatMap(p => p.verbTable && Array.isArray(p.verbTable.verbs) ? p.verbTable.verbs : []);
  bootItems = merged.items.length;
  merged.items = merged.items.filter(it => usable(it, ids));
  content = merged; pointById = new Map(content.points.map(p => [p.id, p])); itemById = new Map(content.items.map(i => [i.id, i]));
  // 记录先过整理：坏的丢掉、重复的只算一次、日期比今天还晚的先不算，再按 (日期, 时间) 排好。排程只看先后
  const diskLog = Array.isArray(data.log) ? data.log : [];
  let stashedToSave = [], stashWarn = '', stashClean = true;
  if (profileMode && curProfile) {
    const si = readStashState(curProfile.id);
    const onDisk = new Set(diskLog.filter(ProfileCore.validRec).map(ProfileCore.recKey));
    if (si.ok) {
      if (si.items.length) {
        const already = [];
        for (const x of si.items) {
          const k = ProfileCore.recKey(x);
          if (onDisk.has(k)) already.push(k);
          else stashedToSave.push(x);
        }
        if (already.length) ProfileCore.pruneStash(curProfile.id, already, safeLS());
      }
    } else {
      stashClean = false;
      if (si.reason === 'corrupt') {
        if (si.items.length) {
          stashedToSave = si.items.filter(x => !onDisk.has(ProfileCore.recKey(x)));
          stashWarn = `本机暂存作答有 ${si.invalid} 条格式异常，已保留原内容未自动改写${stashedToSave.length ? `，其余 ${stashedToSave.length} 条有效作答正在补存` : ''}。`;
        } else {
          stashWarn = '本机暂存作答内容异常，未能自动读取，已保留原内容未覆盖。';
        }
      } else if (si.reason === 'read_error' || si.reason === 'unavailable') {
        stashWarn = '无法读取本机暂存作答，已保留原内容未覆盖。';
      }
    }
  }
  const tidy = Core.tidyLog(stashedToSave.length ? diskLog.concat(stashedToSave) : diskLog, {today});
  log = tidy.log; pickRecs = Core.pickLog(tidy, today);
  for (const f of data.flags || []) flagged.add(`${f.d}|${f.item}`);
  itemClips = data.clips && typeof data.clips === 'object' ? data.clips : {};
  accepts = new Set(Array.isArray(data.accepts) ? data.accepts : []);
  syncSt = syncOn(data.sync) ? data.sync : null;   // 旧的服务、手机的接线都不给这个字段：那一行不出现
  try { const r = await fetch('audio/lines/index.json'); if (r.ok) { const j = await r.json(); if (j && typeof j === 'object') lineClips = j; } } catch (e) {}
  for (const ja of Object.keys(lineClips)) lineAudio(ja);   // 先读进来，换阶段时不用等
  try { const r = await fetch('audio/read/index.json'); if (r.ok) { const j = await r.json(); if (j && typeof j === 'object') readClips = j; } } catch (e) {}   // 读法和整句的录音；一千多个文件不预读，用到才读
  const warns = [];
  if (errs.length) warns.push(`题库有 ${errs.length} 个问题，有问题的题已跳过。第一个是：${errs[0]}`);
  if (data.backup && data.backup.error) warns.push(data.backup.error);
  if (stashWarn) warns.push(stashWarn);
  { const {bad, dup, future} = tidy.dropped;
    if (bad) warns.push(`作答记录里有 ${bad} 条读不了，没算进去。`);
    if (dup) warns.push(`有 ${dup} 条作答是重复的，只算了一次。`);
    if (future) warns.push(`有 ${future} 条作答的日期比今天还晚，先不算，到了那一天再算。`); }
  if (warns.length) showAlert(warns.join(' '));
  const params = new URLSearchParams(location.search);
  // 「样张 · 这里答的题不算数」只在测试进度（testMode）下出现，避免正式进度上误导
  if (data.testMode && params.has('themes') && !document.querySelector('.th-note')) {
    const note = document.createElement('div');
    note.className = 'th-note'; note.textContent = '样张 · 这里答的题不算数';
    document.body.prepend(note);
  }
  // 自检时可以加 &placement 打开摸底、加 &newfirst 打开先出新题，不用改 config.json；只在测试进度文件夹上有效
  if (data.testMode && params.has('relearn')) cfg.engine = {...cfg.engine, placement: true, placeRelearn: true};
  if (data.testMode && params.has('placement')) cfg.engine = Object.assign({}, cfg.engine, {placement: true});
  if (data.testMode && params.has('newfirst')) {
    const v = parseInt(params.get('newfirst'), 10);
    cfg.engine = Object.assign({}, cfg.engine, {newFirst: v >= 1 ? v : 10});
  }
  if (data.testMode && params.has('placeday')) {
    const v = parseInt(params.get('placeday'), 10);
    cfg.engine = Object.assign({}, cfg.engine, {placement: true, placePerDay: v >= 1 ? v : 15});
  }
  if (data.testMode && params.has('focus')) cfg.engine = Object.assign({}, cfg.engine, {focusPick: true});
  if (data.testMode && params.has('rescue')) cfg.engine = Object.assign({}, cfg.engine, {rescueFirst: 20, pointCap: 3});
  if (data.testMode && params.has('clinic')) cfg.engine = Object.assign({}, cfg.engine, {clinic: 3});
  await voicesReady;
  stubVoice = !!data.testMode && (params.has('selftest') || params.has('fakevoice'));   // 测试用的浏览器没有语音，假装有一个
  if (stubVoice) window.__sfx = sfx;   // 只在测试进度上：让测试脚本能单独触发每一种音效，看它放的是哪个文件
  // 同样只在测试进度上：念一段（不给文字就只看现在的状态），看放的是不是录音、音量压了没有、放完有没有清掉等待
  if (stubVoice) window.__lead = text => { if (text) { hush(); const src = readClip(text); playLead({text, rate: 1, src, gain: src ? READ_GAIN : 1}); } return {src: document.body.dataset.leadSrc || '', vol: +qAudio.volume.toFixed(3), cur: qAudio.currentSrc, ended: qAudio.ended, err: !!qAudio.error, until: leadUntil}; };
  // 同样只在测试进度上：「重听」真的放录音的那条路。自检的时间是快进的，录音按真的时间放，放完的通知等不到，
  // 所以另有一个不快进的走查（?fakevoice）用它：__replay(题目 id, true) 打开那道题的学习页、静音、让喇叭真的放录音；不给 id 只看现在的状态
  if (stubVoice) window.__replay = (id, real) => {
    if (id === 'pause') { qAudio.pause(); return true; }
    if (id) { const it = itemById.get(id); if (!it) return null; replayReal = !!real; qAudio.muted = !!real; openPage(pageOf(it), {id, ans: 'x', ok: false}); return (leadOf(it) || {}).src || ''; }
    return {on: !!replayOn, ct: +qAudio.currentTime.toFixed(2), dur: qAudio.duration, ended: qAudio.ended, paused: qAudio.paused, src: qAudio.currentSrc};
  };
  // 同样只在测试进度上：现在是哪一屏、哪一道题（截图脚本要挑着某几道题答错，页面里的变量它够不着）
  if (stubVoice) window.__cur = () => ({view, id: cur && cur.item ? cur.item.id : '', type: cur && cur.item ? cur.item.type : '', answer: cur && cur.item ? cur.item.answer : '', accept: cur && cur.item && cur.item.accept ? cur.item.accept[0] : ''});
  if (stubVoice) window.__pendingCount = () => pending.length;   // 只供本地合成走查看未存队列，不暴露记录内容
  canListen = content.items.some(i => i.skill === 'listening' && canHear(i));
  const notes = [];
  if (!jaVoice && !stubVoice && content.items.some(i => i.skill === 'listening' && !canHear(i))) notes.push('这个浏览器没有日语语音，没录配音的听力题今天不出。换 Chrome 或 Edge 打开通常会有。');
  // 没有日语语音时语音开关照样亮着（台词、听力有录好的配音），可答完念的读法和整句没录音的就不念：照实说一句（App 里也说得通，不提浏览器）
  if (!jaVoice && !stubVoice) notes.push('没录音的读法和整句不念。');
  if (data.backup && data.backup.mirrorError) notes.push(data.backup.mirrorError);
  if (Core.placeOn(cfg.engine) && !accepts.has('place')) notes.push('摸底要先重启服务：关掉黑色窗口，再双击「启动.bat」。');
  if (profileNote) notes.push(profileNote);
  if (stashedToSave.length) notes.push(`正在补存上次暂存的 ${stashedToSave.length} 条作答。`);
  if (notes.length) { noteEl.textContent = notes.join(' '); noteEl.hidden = false; }
  recompute(); ready = true;
  if (stashedToSave.length) {
    for (const rec of stashedToSave) { if (stashClean) stashedKeys.add(ProfileCore.recKey(rec)); pending.push(rec); }
    flush();
  }
  if (pomoBind) pomoBind(curProfile);
  renderProfileBtn();
  renderTop();
  nav(params.get('view') === 'map' ? 'map' : 'home', {instant: true});   // 打开页面先到主界面；开局横幅改在点了开始、启动画面退场时放
  if (profileMode && curProfile) {
    try {
      const lmKey = ProfileCore.keyFor(curProfile.id, 'loginMsg');
      const lmRaw = sessionStorage.getItem(lmKey);
      if (lmRaw) {
        sessionStorage.removeItem(lmKey);
        const lm = JSON.parse(lmRaw);
        if (lm && syncOn(syncSt)) {
          if (lm.email) syncEmail.value = lm.email;
          syncShowForm(true);
          syncSay(lm.msg || '');
          if (lm.elsewhere) renderSyncAlt({elsewhere: lm.elsewhere});
        }
      }
    } catch (e) {}
  }
  if (params.has('selftest')) {
    if (data.testMode) selfTest();
    else showAlert('自检会写入一整天的假作答，只能在用 --data 指定的测试进度文件夹上运行。', false);
  }
}

// 只在地址带 ?selftest、而且服务是用 --data 指定测试文件夹启动时才运行。
// 用真实的点击、按键和表单提交把今天的题做完，中途模拟一次存档失败，用来在无界面浏览器里检查整条流程。
async function selfTest() {
  const out = {};
  const focusChecks = [];
  const tick = ms => new Promise(r => setTimeout(r, ms));
  const click = n => n.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, detail: 1}));   // detail 1：和真的鼠标点击一样（detail 0 是空格松开时浏览器补发的，跳过启动画面后会被吞掉）
  const press = (k, target) => (target || document.body).dispatchEvent(new KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true}));
  const pressKey = (k, opts = {}, target) => {
    const {keyCode, ...rest} = opts;
    const ev = new KeyboardEvent('keydown', Object.assign({key: k, bubbles: true, cancelable: true}, rest));
    if (keyCode !== undefined) Object.defineProperty(ev, 'keyCode', {get: () => keyCode});
    (target || document.body).dispatchEvent(ev);
    return ev;
  };
  const prevKeyDone = {none: false, main: false, input: false, readonly: false, readonlyEdit: false, readonlyListen: false, pend: false, listen: false, mapLearn: false};
  const settle = async () => { for (let i = 0; i < 100 && (pending.length || flushing); i++) await tick(50); };
  // 收尾查「都存上了没有」之前：等存作答的队列真的排空。页面里的时钟是快进的虚拟时间，不能拿它数「等了多久」，
  // 所以真实时间取服务回应的 Date 头（只到秒）。等的是存作答的请求本身（flushP），定时器只是每隔一会儿再看一眼；
  // 最多等 10 秒真实时间。队列停了却还有没存上的（服务拒收、断开、超时），不等，照实报出来
  const realNow = async () => { try { const r = await fetch('/api/sync', {cache: 'no-store'}); return Date.parse(r.headers.get('Date')) || 0; } catch (e) { return 0; } };
  const drainSaves = async () => {
    const t0 = await realNow(), v0 = performance.now();
    let t = t0, rounds = 0;
    while (pending.length && flushP && (!t0 || t - t0 <= 10000) && rounds < 400) {
      await Promise.race([flushP, tick(250)]); rounds++;
      if (pending.length && flushP) t = await realNow();
    }
    t = await realNow();
    return {left: pending.length, flushing: !!flushP, failed: saveFailMsg, waitedRealS: t0 && t ? Math.round((t - t0) / 1000) : -1, waitedVirtMs: Math.round(performance.now() - v0), rounds};
  };
  // 2026-12-06 代码审查第 1 批的几项：按住数字键、从学习页回来补跳后的阶段条、做到一半偷看学习页。结果另外记在 out.fix1a
  const fix1a = out.fix1a = {};
  try {
    const ck1a = (name, ok, got) => { fix1a[name] = {ok: !!ok, got: String(got === undefined ? '' : got).slice(0, 300)}; ck(name, ok, got); };
    const f1a = {hold: false, phase: false, backGap: false, mod: false, inRepeat: false, maskPrev: false, maskWrong: false, maskWord: false, maskDrill: false, wrongId: ''};
    out.total = plan.total; out.cards = cardsEl.children.length;
    const used = {click: 0, key: 0, form: 0, nextBtn: 0, enter: 0, listen: 0, slow: 0, down: 0, read: 0, readG: 0, readL: 0, clip: 0, furi: 0, whyRuby: 0};
    const readBad = [];
    const checkRead = it => {   // 每次作答之后调用：单词题念读法，文法题念整句或答案，听力题再放一遍
      const r = document.body.dataset.read || '';
      if (it.skill === 'listening') { if (r !== it.audio) readBad.push(`${it.id} 念的是「${r}」`); else used.readL++; return; }
      if (it.skill === 'grammar') {
        const cloze = it.q.includes('（　）') && !it.qz && !it.oz;
        if (/[（）〜～]/.test(r) || (cloze && r !== it.q.replace('（　）', it.answer)) || (r && !/[\u3040-\u30ff]/.test(r))) readBad.push(`${it.id} 念的是「${r}」`);
        else if (r) used.readG++;
        return;
      }
      const fromAnswer = KANA.test(it.answer);
      if (!r || (fromAnswer ? r !== it.answer : !(KANA.test(r) || r === it.q))) readBad.push(`${it.id} 念的是「${r}」`);
      else used.read++;
    };
    let n = 0, wrongChoice = false, wrongTyped = false, digitIgnored = null, saveFail = null, slowItem = null, flaggedItem = null, kbdSubmit = false;
    // 版面 7a、乙（2026-12-05）：每道题答之前，知识点卡上不能有这道题的读音、意思、答案；答完要有答完的那一块。
    // 位置在第一次碰到的题上量一次：7a 量阶段条和题目卡同宽、右栏上沿和阶段条齐、右栏从上到下的先后；乙量读数在一行、知识点卡在题目卡和上一题之间
    const lay = {bad: [], pre: 0, post: 0, pos: null, gPre: 0, gPost: 0, cPre: 0, cPost: 0, cPos: []};   // gPre、gPost：摸底、加练、自选、专注那几组（runGroup）里查过几次
    const layPre = it => {
      const p = pointById.get(it.points[0]); if (!p) return;
      lay.pre++;
      const pg = pageOf(it), word = pg.kind === 'w', t = pCardEl.textContent;
      if (pCardEl.hidden || pCardEl.dataset.item !== it.id || pCardEl.dataset.done || pCardEl.querySelector('.pk-note')) { lay.bad.push(`${it.id} 答前卡片不对`); return; }
      if (pCardEl.querySelector('.pk-go, a, button')) lay.bad.push(`${it.id} 答前卡片里有去学习页的链接`);
      // 卡片上本来就写着的字（分组名、级别）里碰巧含着答案的，不算
      const allowed = `${p.group || p.name}${p.level || ''}`;
      const f = word ? wordFacts(pg.id) : {read: '', mean: ''};
      for (const x of [it.answer, f.read, f.mean, readingOf(it)]) if (x && [...x].length >= 2 && t.includes(x) && !allowed.includes(x)) lay.bad.push(`${it.id} 答前露出「${x}」`);
    };
    const layPost = it => {
      if (!pointById.get(it.points[0])) return;
      lay.post++;
      if (pCardEl.hidden || pCardEl.dataset.item !== it.id || pCardEl.dataset.done !== '1' || !pCardEl.querySelector('.pk-note')) lay.bad.push(`${it.id} 答后没有答完的那一块`);
      if (!pCardEl.querySelector('.pk-go')) lay.bad.push(`${it.id} 答后卡片里没有去学习页的链接`);
    };
    const layPos = () => {
      const r = el => el.getBoundingClientRect(), ph = r(phasesEl.parentElement), q = r(qBox), rd = r($('rd')), pc = r(pCardEl), vo = r(voice);
      const wide = innerWidth > 760, near = (a, b) => Math.abs(a - b) < 2, o = {w: innerWidth, wide};
      const vOk = getComputedStyle(voice).display === 'none' || pc.bottom <= vo.top + 1;   // 没有上一题也没有台词时那一条不出（错题诊所每一道都是这样），不比它的位置
      if (wide) {
        const rail = r($('rail'));
        o.sameW = near(ph.width, q.width) && near(ph.left, q.left);
        o.railTop = near(rail.top, ph.top);
        o.order = rd.bottom <= pc.top + 1 && vOk && rail.left >= q.right;
        o.detail = `ph ${Math.round(ph.left)}+${Math.round(ph.width)} q ${Math.round(q.left)}+${Math.round(q.width)} rail ${Math.round(rail.top)} ph ${Math.round(ph.top)} rd ${Math.round(rd.top)} pc ${Math.round(pc.top)} v ${Math.round(vo.top)}`;
      } else {
        const st = $$('.stat', $('rd')).map(r);
        o.oneRow = st.length === 4 && Math.max(...st.map(b => b.top)) < Math.min(...st.map(b => b.bottom)) && rd.bottom <= ph.top + 1;
        o.order = q.bottom <= pc.top + 1 && vOk;
        o.detail = `rd ${Math.round(rd.top)}-${Math.round(rd.bottom)} ph ${Math.round(ph.top)} q -${Math.round(q.bottom)} pc ${Math.round(pc.top)}-${Math.round(pc.bottom)} v ${Math.round(vo.top)} stats ${st.map(b => Math.round(b.top)).join('/')}`;
      }
      o.noOverflow = document.documentElement.scrollWidth <= innerWidth + 1;
      o.ok = o.noOverflow && (wide ? o.sameW && o.railTop && o.order : o.oneRow && o.order);
      return o;
    };
    // 听力题卡片 listen-1（2026-12-05 CYR-33）。宽于 760：题干和播放同一行（答前答后）；答完原文逐句对照，一句一行、左日右中、中文是灰的、对话每行前面有 A、B 方块且两种颜色不同、
    // 正文里不再有「Ａ：」；原文框不超出卡片、不高过 248；选项降到正文那一档、排两栏。760 及以下和改之前一样：播放钮在题干下面另起一行、选项的字号和栏数答前答后不变、
    // 逐句那一块不出、原文框不限高。答之前不露原文。主课表里每道听力题都量；第一道答完以后，再用自造的几道题重画原文量一次（能配的十句对话、带注音的单句，
    // 和四种配不上的：句数不等、说话人对不上、有的带说话人有的不带、注音的句数不等），量完还原，不存记录
    const l1 = {pre: 0, post: 0, rows: 0, syn: 0, bad: []};
    const l1Fin = () => { for (const nd of [qBox, qText, listenEl, qScript, qWhy, opts, ...opts.children, inForm]) nd.getAnimations().forEach(a => a.finish()); };   // 进场、滑动的动画收到终点再量
    const l1Row = () => {
      const t = qText.getBoundingClientRect(), l = listenEl.getBoundingClientRect();
      return {same: l.top < t.bottom - 1 && l.bottom > t.top + 1 && l.left >= t.right - 1, below: l.top >= t.bottom - 1};
    };
    const l1Opt = () => { const o = opts.querySelector('.opt'); return o && !opts.hidden ? {font: getComputedStyle(o).fontSize, cols: getComputedStyle(opts).gridTemplateColumns.split(' ').length} : null; };
    const l1Dim = () => { const d = document.createElement('i'); d.style.color = 'var(--dim)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; };
    const l1Lines = (tag, n, dlg) => {   // 宽于 760、配得上的：逐句对照
      const bad = m => l1.bad.push(`${tag} ${m}`);
      const lt = qScript.querySelector(':scope>.lt'), b = qScript.querySelector(':scope>b'), sp = qScript.querySelector(':scope>span:not(.lt)');
      if (!qScript.classList.contains('pair') || !lt || getComputedStyle(lt).display === 'none') return bad('没有逐句对照');
      if (getComputedStyle(b).display !== 'none' || getComputedStyle(sp).display !== 'none') bad('整段的原文没收起');
      const rows = [...lt.children], dim = l1Dim(), q = qBox.getBoundingClientRect(), sb = qScript.getBoundingClientRect();
      if (rows.length !== n) bad(`${rows.length} 行，该是 ${n} 行`);
      if (sb.left < q.left - 1 || sb.right > q.right + 1 || sb.top < q.top || sb.bottom > q.bottom + 1) bad(`原文框超出卡片 ${Math.round(sb.left)}-${Math.round(sb.right)}/${Math.round(sb.bottom)} 卡片 ${Math.round(q.left)}-${Math.round(q.right)}/${Math.round(q.bottom)}`);
      if (sb.height > 248.5) bad(`原文框高 ${Math.round(sb.height)}`);
      let prev = null; const spk = {};
      rows.forEach((r, i) => {
        const j = r.querySelector('.lj'), z = r.querySelector('.lz'), k = r.querySelector('.spk');
        if (!j || !z) return bad(`第 ${i + 1} 行缺日语或中文`);
        const jr = j.getBoundingClientRect(), zr = z.getBoundingClientRect(), rr = r.getBoundingClientRect();
        if (!(jr.right <= zr.left + 1 && jr.top < zr.bottom && zr.top < jr.bottom)) bad(`第 ${i + 1} 行不是左日右中`);
        if (prev && rr.top < prev.bottom - 1) bad(`第 ${i + 1} 行和上一行相叠`);
        prev = rr;
        if (getComputedStyle(z).color !== dim) bad(`第 ${i + 1} 行中文不是灰的（${getComputedStyle(z).color}）`);
        if (getComputedStyle(j).color === dim) bad(`第 ${i + 1} 行日语也是灰的`);
        if (/^[ＡＢ]：/.test(j.textContent) || /^[ＡＢ]：/.test(z.textContent)) bad(`第 ${i + 1} 行正文里还写着说话人`);
        if (!dlg) { if (k) bad(`第 ${i + 1} 行不该有说话人方块`); return; }
        if (!k || !/^[AB]$/.test(k.textContent) || k.getBoundingClientRect().right > jr.left + 1) return bad(`第 ${i + 1} 行日语左边没有说话人方块`);
        const cs = getComputedStyle(k); spk[k.textContent] = `${cs.color}|${cs.backgroundColor}`;
      });
      if (dlg && (!spk.A || !spk.B || spk.A === spk.B)) bad(`A、B 方块的颜色没分开 ${JSON.stringify(spk)}`);
      l1.rows++;
    };
    const l1Old = tag => {   // 760 及以下：只看得到整段的原文，原文框不限高
      const lt = qScript.querySelector(':scope>.lt'), b = qScript.querySelector(':scope>b'), cs = getComputedStyle(qScript);
      if (lt && getComputedStyle(lt).display !== 'none') l1.bad.push(`${tag} 窄屏出了逐句对照`);
      if (!b || getComputedStyle(b).display === 'none') l1.bad.push(`${tag} 窄屏整段的原文没了`);
      if (cs.maxHeight !== 'none' || cs.overflowY !== 'visible') l1.bad.push(`${tag} 窄屏原文框限了高（${cs.maxHeight} ${cs.overflowY}）`);
    };
    const l1Fallback = tag => {   // 配不上的：哪个宽度都照旧整段显示
      const b = qScript.querySelector(':scope>b');
      if (qScript.querySelector('.lt') || qScript.classList.contains('pair') || !b || getComputedStyle(b).display === 'none') l1.bad.push(`${tag} 配不上，却没退回整段显示`);
    };
    const l1Syn = () => {
      l1.syn++;
      const keepH = qScript.innerHTML, keepC = qScript.className, wide = innerWidth > 760;
      const lines = (n, f) => Array.from({length: n}, (_, i) => f(i % 2 ? 'Ｂ' : 'Ａ', i)).join('\n');
      const ja = (k, i) => `${k}：これは${i + 1}番目のテストの文です。`, zh = (k, i) => `${k}：这是第 ${i + 1} 句测试的话。`;
      const fx = [
        ['十句的对话', {script: lines(10, ja), zh: lines(10, zh)}, 10, true],
        ['带注音的单句', {script: 'テストの漢字です。', furi: 'テストの{漢字|かんじ}です。', zh: '是测试用的汉字。'}, 1, false],
        ['句数不等', {script: lines(3, ja), zh: lines(2, zh)}, 0],
        ['说话人对不上', {script: 'Ａ：はい。\nＢ：いいえ。', zh: 'Ｂ：是。\nＡ：不是。'}, 0],
        ['有的带说话人有的不带', {script: 'Ａ：はい。\nいいえ。', zh: 'Ａ：是。\n不是。'}, 0],
        ['注音的句数不等', {script: 'はい。\nいいえ。', furi: 'はい。', zh: '是。\n不是。'}, 0],
      ];
      try {
        for (const [name, f, n, dlg] of fx) {
          const tag = `自造的「${name}」`;
          paintScript(Object.assign({id: 'fx'}, f));
          if (!n) { if (scriptPairs(f)) l1.bad.push(`${tag} 该退回却配上了`); l1Fallback(tag); continue; }
          if (!wide) { l1Old(tag); continue; }
          l1Lines(tag, n, dlg);
          if (n === 10 && !(qScript.scrollHeight > qScript.clientHeight + 1)) l1.bad.push(`${tag} 没在原文框里滚`);
          if (f.furi && !qScript.querySelector('.lt .lj ruby')) l1.bad.push(`${tag} 注音没了`);
        }
      } finally { qScript.innerHTML = keepH; qScript.className = keepC; }
    };
    const l1Pre = it => {   // 答之前
      l1Fin(); l1.pre++;
      const wide = innerWidth > 760, r = l1Row();
      if (!qScript.hidden) l1.bad.push(`${it.id} 答之前就露出了原文`);
      if (wide ? !r.same : r.same || !r.below) l1.bad.push(`${it.id} 答前播放钮${wide ? '不在题干同一行' : '不在题干下面'}`);
      return {opt: l1Opt()};
    };
    const l1Post = (it, pre) => {   // 答完
      l1Fin(); l1.post++;
      const wide = innerWidth > 760, r = l1Row(), o = l1Opt(), rows = scriptPairs(it);
      if (wide ? !r.same : r.same || !r.below) l1.bad.push(`${it.id} 答后播放钮${wide ? '不在题干同一行' : '不在题干下面'}`);
      if (wide) {
        if (rows) l1Lines(it.id, rows.length, !!rows[0].spk); else l1Fallback(it.id);
        const body = getComputedStyle(document.body).fontSize;
        if (o && (o.font !== body || o.cols !== 2)) l1.bad.push(`${it.id} 答完选项 ${o.font}/${o.cols} 栏，该是 ${body}/2 栏`);
      } else {
        l1Old(it.id);
        if (pre.opt && o && (o.font !== pre.opt.font || o.cols !== pre.opt.cols)) l1.bad.push(`${it.id} 窄屏答完选项变了 ${pre.opt.font}/${pre.opt.cols} → ${o.font}/${o.cols}`);
      }
      if (!l1.syn) l1Syn();
    };
    // 答完一道选择题以后没选的选项（CYR-77）：设了主题时是灰字（不透明、字色是 --opt-dim-ink、底是 --opt-dim-bg）；
    // 「原来的」照旧变淡（透明度 .4、边是 --line，字色和底不换成灰字那两个变量）。查到第一道带没选选项的就记下；一道都没查到另有一项不过
    let optDimOut = null;
    const checkOptDim = it => {
      const d = $$('.opt.dim', opts);
      if (!d.length || opts.hidden) return;
      const probe = v => { const e = document.createElement('i'); e.style.color = `var(${v})`; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
      const cs = getComputedStyle(d[0]), themed = document.documentElement.hasAttribute('data-theme');
      const ink = probe('--opt-dim-ink'), bg = probe('--opt-dim-bg'), line = probe('--line');
      const ok = themed ? cs.opacity === '1' && cs.color === ink && cs.backgroundColor === bg
        : cs.opacity === '0.4' && cs.borderTopColor === line && cs.color !== ink && cs.backgroundColor !== bg;
      optDimOut = {item: it.id, themed, n: d.length, opacity: cs.opacity, color: cs.color, bg: cs.backgroundColor, border: cs.borderTopColor, dimInk: ink, dimBg: bg, ok};
      (out.theme = out.theme || {}).optDim = optDimOut;
      ck('theme-opt-dim', ok, JSON.stringify(optDimOut));
    };
    const step = async () => {
      const it = cur.item, before = log.length;
      layPre(it);
      if (!lay.pos && mode === 'day' && !launching && n >= 1) lay.pos = layPos();
      delete document.body.dataset.read;
      if (it.skill === 'listening') {
        if (listenEl.hidden) throw new Error('听力题没有显示播放按钮');
        delete document.body.dataset.heard; click(playBtn);
        if (document.body.dataset.heard !== it.audio) throw new Error('点播放没有念这道题的文字');
        {   // 登记了录音、文字也对得上的题，要放的是那段录音；别的题不放录音
          const c = itemClips[it.id], want = c && c.text.replace(/\s+/g, '') === it.audio.replace(/\s+/g, '') ? c.file : '';
          if ((document.body.dataset.heardClip || '') !== want) throw new Error(`听力题 ${it.id} 该放的录音不对`);
          if (want) used.clip++;
        }
        if (!used.slow) { click(slowBtn); used.slow++; slowItem = it.id; }
        used.listen++;
      }
      const l1p = it.skill === 'listening' ? l1Pre(it) : null;
      if (it.type === 'choice') {
        const btns = $$('.opt'), right = btns.findIndex(b => b.dataset.v === it.answer);
        if (!wrongChoice && n >= 2) {
          const combo0 = sess.combo;
          wrongChoice = true;
          click(btns.find(b => b.dataset.v !== it.answer));
          if (mode === 'day') f1a.wrongId = it.id;   // 这一题答完以后（step 收尾之前）去学习页查「答错等着重问的不遮」
          if (qWhy.hidden) throw new Error('选择题答错后没显示解释');
          {   // 解释里写着「漢字（かな）」的，读音要标到汉字上方、括号不留；没写的不该有注音（2026-11-15）
            const want = Core.rubySplit(it.why || '').some(x => typeof x !== 'string'), sp = qWhy.querySelector('.why');
            if (want !== !!sp.querySelector('ruby') || want !== sp.classList.contains('rb')) throw new Error(`题 ${it.id} 解释里的读音没有标到汉字上方`);
            if (want) used.whyRuby++;
          }
          if (combo0 > 0) { if (dCombo.hidden || dCombo.textContent !== `-${combo0}`) throw new Error('连对断了，旁边没有显示减了多少'); used.down++; }
          // 顺手标一次「答案不对」：先点「这题有问题」，再点类别
          if (flagBox.hidden || flagBtn.hidden) throw new Error('答完没有出现「这题有问题」');
          click(flagBtn); const fb = document.querySelector('[data-flag="answer"]');
          if (fb.hidden || !document.querySelector('[data-flag="audio"]').hidden !== (it.skill === 'listening')) throw new Error('标记的类别没按题型显示');
          click(fb); flaggedItem = it.id;
        } else if (saveFail === null && n >= 4) {
          await settle();
          const real = window.fetch;
          window.fetch = (u, o) => (o && o.method === 'POST' ? Promise.reject(new Error('down')) : real(u, o));
          click(btns[right]); await tick(30);
          const shown = !alertEl.hidden && pending.length === 1;
          window.fetch = real; click(alertBtn); await settle();
          saveFail = shown && alertEl.hidden && pending.length === 0;
        } else if (n % 2) { press(String(right + 1)); used.key++; }
        else {
          click(btns[right]); used.click++;
          if (dDone.hidden || dDone.textContent !== '+1') throw new Error('答对后今日进度旁边没有 +1');
        }
      } else {
        if (digitIgnored === null) { press('1', inBox); digitIgnored = log.length === before && !locked; }
        // 有实体键盘的设备（2026-12-07 CYR-58）：输入题露出来时光标不在框里，照他的用法先按 Enter 进框再答（做题页还没真的露出来时，当作用鼠标点进去）
        if (hasKbd() && !locked && document.activeElement !== inBox) {
          if (shown === 'play') atKey('Enter'); else inBox.focus();
          if (document.activeElement !== inBox) throw new Error(`输入题 ${it.id} 按 Enter 以后光标没进输入框`);
        }
        if (!f1b.punct && mode === 'day' && !locked) {   // 1b 第 11 条：只打了标点就回车，当作空着：不交、亮「再按一次回车算不知道」；点「确定」也不交
          f1b.punct = true;
          const c0 = sess.combo;
          inBox.value = '、。 ';
          const ev = pressKey('Enter', {}, inBox);
          const armed = dkArmed && !dkHint.hidden;
          inForm.requestSubmit();
          const kept = log.length === before && !locked && sess.combo === c0;
          disarmDk(); inBox.value = '';
          ck1b('punct-blank', ev.defaultPrevented && armed && kept, `拦下=${ev.defaultPrevented} 亮提示=${armed} 没交=${kept}（记录多了 ${log.length - before} 条）`);
        }
        if (!wrongTyped) {
          wrongTyped = true; inBox.value = 'まちがい'; inForm.requestSubmit();
          if (qWhy.hidden || !inBox.classList.contains('no')) throw new Error('输入题答错后的显示不对');
          if (!f1b.flag && !flagBtn.hidden) {   // 1b 第 5 条：标「这题有问题」时服务一直不回：10 秒以后算没记上，按钮回来，提示照原话
            f1b.flag = true;
            const real = window.fetch;
            let asked = 0;
            window.fetch = (u, o) => (String(u).includes('/api/flag') ? (asked++, new Promise(() => {})) : real(u, o));
            try {
              click(flagBtn); await tick(20);
              click(document.querySelector('[data-flag="unclear"]')); await tick(SAVE_WAIT + 300);
              const said = !alertEl.hidden ? alertText.textContent : '';
              ck1b('flag-timeout', asked === 1 && said.includes('这题的标记没记上') && !flagBtn.hidden && flagDone.hidden && !flagged.has(flagKey(it.id)),
                `请求 ${asked} 次，提示「${said}」，按钮回来=${!flagBtn.hidden}`);
            } finally { window.fetch = real; showAlert(''); }
          }
          layPost(it);   // 这一支提前 return，答完的知识点卡在这里查
          if (!prevKeyDone.readonly && mode === 'day' && prevRec) await checkReadonlyKey();
          else inForm.requestSubmit();
          used.enter++; n++; return;          // 答错后在输入框里按回车，应该进下一题
        }
        if (hasKbd() && !kbdSubmit && mode === 'day') {   // 光标在框里打好字再按 Enter：存上正好一条（合成的回车不会真的提交表单：默认动作没被拦下，就照浏览器的做法提交一次）
          kbdSubmit = true;
          const n0 = log.length;
          inBox.value = it.accept[0];
          const evIn = pressKey('Enter', {}, inBox);
          if (!evIn.defaultPrevented) inForm.requestSubmit();
          ckK('input-kbd-submit', !evIn.defaultPrevented && log.length === n0 + 1 && log[log.length - 1].item === it.id && locked,
            `dp=${evIn.defaultPrevented} recs=${log.length - n0} locked=${locked}`);
        } else { inBox.value = it.accept[0]; inForm.requestSubmit(); }
        used.form++;
        if (!f1a.inRepeat && locked && cur && cur.item.id === it.id) {   // 答完以后在输入框里按住回车：自动重复的那一下要被拦下（不然浏览器拿它提交表单，答完的反馈一闪就跳过去）
          f1a.inRepeat = true;
          const ev = pressKey('Enter', {repeat: true}, inBox);
          ck1a('input-enter-repeat', ev.defaultPrevented && locked && !!cur && cur.item.id === it.id, `dp=${ev.defaultPrevented} cur=${cur && cur.item.id}/${it.id}`);
          // 带 Alt、Ctrl、Meta 的回车：不交给浏览器提交表单（合成的按键不会真的触发提交，所以看它的默认动作拦没拦）
          const mods = [{altKey: true}, {ctrlKey: true}, {metaKey: true}].map(o => pressKey('Enter', o, inBox));
          ck1a('input-mod-enter', mods.every(e => e.defaultPrevented) && locked && !!cur && cur.item.id === it.id, `dp=${mods.map(e => +e.defaultPrevented).join('')}`);
        }
      }
      if (log.length !== before + 1) throw new Error(`第 ${n + 1} 步没有记下作答`);
      if (it.type === 'choice' && !optDimOut && mode === 'day') checkOptDim(it);
      checkRead(it);
      layPost(it);
      if (it.skill === 'listening' && qScript.hidden) throw new Error('听力题答完没有显示原文');
      if (it.skill === 'listening') {   // 句子的题带 furi：原文上要有注音，去掉读音以后一个字不差；单个词的题不注（2026-11-15）
        const b = qScript.querySelector('b'), c = b.cloneNode(true);
        for (const r of c.querySelectorAll('rt')) r.remove();
        if (c.textContent !== it.script) throw new Error(`听力题 ${it.id} 的原文显示得不对`);
        const want = !!it.furi && /\|[^#]/.test(it.furi);
        if (want !== !!b.querySelector('ruby') || want !== b.classList.contains('rb')) throw new Error(`听力题 ${it.id} 原文上的注音不对`);
        if (want) used.furi++;
      }
      if (l1p) l1Post(it, l1p);
      if (!prevKeyDone.readonlyListen && mode === 'day' && cur && locked && cur.item.skill === 'listening' && cur.item.type === 'input' && inBox.readOnly) {
        checkReadonlyListen();
      }
      // 按住数字键：答对一道选择题、等它自动跳到下一道选择题，再来几下自动重复的数字键（和带 Alt、Ctrl 的）：下一题不被答、记录只多答对的那一条
      if (!f1a.hold && mode === 'day' && n >= 3 && it.type === 'choice' && autoAdv && cur && cur.item.id === it.id && log[log.length - 1].item === it.id && log[log.length - 1].ok) {
        const n0 = log.length;
        for (let i = 0; i < 200 && cur && cur.item.id === it.id; i++) await tick(50);   // 等自动跳（正确的说法在念时等念完）
        if (cur && cur.item.id === it.id) { click(nextBtn); n++; return; }
        if (cur && !locked && cur.item.type === 'choice' && view === 'play') {
          f1a.hold = true;
          const id2 = cur.item.id, evs = [pressKey('1', {repeat: true}), pressKey('2', {repeat: true}), pressKey('1', {altKey: true}), pressKey('1', {ctrlKey: true}), pressKey('1', {metaKey: true})];
          await tick(60);
          ck1a('hold-digit', log.length === n0 && !locked && !!cur && cur.item.id === id2 && view === 'play',
            `recs=${log.length - n0} locked=${locked} cur=${cur && cur.item.id}/${id2} dp=${evs.map(e => +e.defaultPrevented).join('')}`);
        }
        n++; return;
      }
      if (f1a.wrongId === it.id && !f1a.maskWrong && locked && cur && cur.item.id === it.id) {
        await checkMaskWrong(it);   // 刚答错的这一题：去学习页看它照常带答案
        // 答完停在这一题上（答错不自动跳）：带 Alt、Ctrl、Meta 的回车不前进
        const n0 = log.length, evs = [{altKey: true}, {ctrlKey: true}, {metaKey: true}].map(o => pressKey('Enter', o));
        ck1a('mod-enter', locked && !!cur && cur.item.id === it.id && !nextBtn.hidden && log.length === n0 && evs.every(e => e.defaultPrevented), `cur=${cur && cur.item.id}/${it.id} locked=${locked} dp=${evs.map(e => +e.defaultPrevented).join('')}`);
        f1a.modEnter = true;
      }
      if (prevChecked && !prevKeyDone.pend && mode === 'day' && autoAdv && prevRec && !vPrev.hidden && cur && cur.item.skill !== 'listening') {
        prevKeyDone.pend = true;
        const wantId = prevRec.id, fromId = cur.item.id, n0 = log.length, p0 = pickRecs.length, q0 = pending.length;
        const evIn = pressKey('r'); await tick(OUT_MS + 60);
        const inLearn = evIn.defaultPrevented && view === 'learn' && shown === 'learn' && pendAdv && !!$('lPin') && $('lPin').dataset.item === wantId && cur && cur.item.id === fromId;
        let backAdv = false;
        if (view === 'learn') {
          const evOut = pressKey('r'); await tick(OUT_MS + 120);
          backAdv = evOut.defaultPrevented && view === 'play' && shown === 'play' && !pendAdv && (!cur || cur.item.id !== fromId) && !locked &&
            log.length === n0 && pickRecs.length === p0 && pending.length <= q0;
          if (view === 'learn') { click(back); await tick(OUT_MS + 120); }
        }
        ck('prev-key-pendadv', inLearn && backAdv, `inLearn=${inLearn} backAdv=${backAdv} view=${view} pendAdv=${pendAdv}`);
        if (!cur || cur.item.id !== fromId) { n++; return; }
      }
      if (n % 3 === 0) { click(nextBtn); used.nextBtn++; } else { press('Enter'); used.enter++; }
      n++;
    };
    const run = async () => { while (cur && n < 2000) await step(); };
    // 做一组摸底或加练：真实的点击和提交；wrongFirst 时第一题故意答错。返回出过哪些题、这一组存下的记录
    const runGroup = async (kind, wrongFirst) => {
      const seen = [], from = log.length;
      for (let k = 0; cur && k < 300; k++) {
        const it = cur.item;
        if (kind === 'place' && !it.probe) throw new Error(`摸底出了不是摸底题的题 ${it.id}`);
        seen.push(it.id);
        if (it.skill === 'listening') click(playBtn);
        const wrong = wrongFirst && k === 0;
        if (kind === 'drill' && k === 1 && !f1a.maskDrill && prevRec) await checkMaskDrill();   // 加练做到一半：这些题今天课表里都答过，在这一组里还没答，照样遮
        if (kind === 'drill' && k === 1 && !f1a.maskSame) await checkMaskSameWord();   // 同一组里同一个词排着两道题
        delete document.body.dataset.read;
        const p0 = lay.pre, q0 = lay.post;
        layPre(it);   // 知识点卡：答之前不剧透、没有去学习页的链接；答完有
        if (it.type === 'choice') click($$('.opt').find(b => (b.dataset.v === it.answer) !== wrong));
        else { inBox.value = wrong ? 'まちがい' : it.accept[0]; inForm.requestSubmit(); }
        checkRead(it);   // 摸底、加练答完也要念一遍读法
        layPost(it); lay.gPre += lay.pre - p0; lay.gPost += lay.post - q0;
        if (nextBtn.hidden) throw new Error('答完没有「下一题」');
        if (kind === 'place' && wrong && qWhy.hidden) throw new Error('摸底答错后没显示答案');
        // 「练这几题」（一个词的题，都不是听力题）的最后一题答对：抢在自动跳之前进学习页再回来，回来就是结算
        if (kind === 'focus' && !f1a.phaseEnd && !wrong && !queueOf(sess).length && autoAdv) { await checkPhaseEnd(it); break; }
        click(nextBtn);
      }
      return {seen, recs: log.slice(from)};
    };
    const dayNow = () => JSON.stringify([dayPlan.total, daySess.cleared, daySess.answered, daySess.combo, daySess.wrongItems]);
    const box = el => { const b = el.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round).join(','); };
    const goBoxes = {}, backBoxes = {}, fails = [];
    const ck = (name, ok, got) => {
      if (name.startsWith('fp-')) focusChecks.push({name, ok: !!ok, ...(got === undefined ? {} : {detail: String(got)})});
      if (!ok) { fails.push(got === undefined ? name : `${name}(${got})`); out.fails = fails; }
    };   // 中途抛错时也看得到前面哪几项没过
    // 按键那一批（2026-12-07 CYR-58、47、49）的几项：结果另外记在 out.keys（过了的也记，看得到实际比了什么；每一项也照常进 fails）
    const keysOut = out.keys = {};
    const ckK = (name, ok, got) => { keysOut[name] = {ok: !!ok, got: got === undefined ? '' : String(got)}; ck(name, ok, got); };
    // 2026-12-06 代码审查 1b 的几项：结果另外记在 out.fix1b（每一项也照常进 fails）
    const fix1b = out.fix1b = {};
    const ck1b = (name, ok, got) => { fix1b[name] = {ok: !!ok, got: String(got === undefined ? '' : got).slice(0, 300)}; ck(name, ok, got); };
    const f1b = {render: false, flag: false, halfText: false, punct: false};
    // 2026-12-06 1b 补修二的几项：结果另外记在 out.fix2（每一项也照常进 fails）
    const fix2 = out.fix2 = {};
    const ck2 = (name, ok, got) => { fix2[name] = {ok: !!ok, got: String(got === undefined ? '' : got).slice(0, 300)}; ck(name, ok, got); };
    const f2 = {home: false, steps: false, card: false, mask: false, maskGrammar: false, syncLeave: false, syncFail: false, syncBack: false};
    // 带 Alt、Ctrl、Win 的回车和空格各按一下：都不该拦（defaultPrevented 是假）
    const modKeys = target => [{altKey: true}, {ctrlKey: true}, {metaKey: true}].flatMap(o => ['Enter', ' '].map(k => pressKey(k, o, target)));
    {   // 主题自检（CYR-41、CYR-77）：data-theme 与「今天的课表」风景图；默认海风唱片；「原来的」存 'none'；主题钮常驻、没有变暗开关；
      // 用菜单换一次再换回；首次绘制前那段脚本和 app.js 两处的名单、默认、规则一样；菜单开着时的按键。结果另外记在 out.theme（每一项也照常进 fails）
      const spT = new URLSearchParams(location.search), root = document.documentElement;
      const T = out.theme = {};
      const ckT = (name, ok, got) => { T[name] = {ok: !!ok, got: String(got === undefined ? '' : got).slice(0, 300)}; ck(name, ok, got); };
      const IMG = {kaifu: 'sea-breeze', densha: 'rural-train', shiki: 'winter-window', toshi: 'morning-river'};
      const bgOf = () => getComputedStyle(tCard, '::after').backgroundImage || 'none';
      const gotAttr = root.getAttribute('data-theme'), afterBg = bgOf();
      const q = spT.get('theme');
      let stored = null;
      try { stored = localStorage.getItem('theme'); } catch (e) {}
      const webp = () => performance.getEntriesByType('resource').filter(e => /\.webp(\?|$)/.test(e.name)).map(e => e.name.replace(/^.*\//, ''));
      T.case = THEME_OK.has(q) ? 'url' : q === 'none' ? 'none' : stored === null ? 'default' : 'stored';
      if (T.case === 'url') {
        ckT('theme-attr', gotAttr === q && stored === q, `attr=${gotAttr} want=${q} stored=${stored}`);
        ckT('theme-bg', afterBg.includes(IMG[q]), `bg=${afterBg}`);
      } else if (T.case === 'none') {   // ?theme=none：没有属性、不读图、存的是 'none'
        const w = webp();
        ckT('theme-attr', gotAttr === null && stored === 'none', `attr=${gotAttr} stored=${stored}`);
        ckT('theme-bg', afterBg === 'none' && !w.length, `bg=${afterBg} webp=${w.join(',')}`);
      } else if (T.case === 'default') {   // 地址没写、什么都没存：默认海风唱片，存储不动
        ckT('theme-attr', gotAttr === THEME_DEFAULT && gotAttr === 'kaifu', `attr=${gotAttr} want=kaifu`);
        ckT('theme-bg', afterBg.includes(IMG.kaifu), `bg=${afterBg}`);
      } else ckT('theme-attr', false, `自检的浏览器里已经存着 theme=${stored}，查不了默认，换一份干净的浏览器配置再跑`);
      ckT('theme-no-dim-attr', !root.hasAttribute('data-dim'), `data-dim=${root.getAttribute('data-dim')}`);
      {   // 主界面上：主题钮有且只有一个、在标题那一行、看得见；菜单五项；没有变暗开关；「样张」说明只在测试进度且带 ?themes 时有
        const btns = document.querySelectorAll('#themeBtn'), b = btns[0], hd = document.querySelector('.hd[data-v="home"]');
        const opts5 = [...document.querySelectorAll('#themeMenu [role=option]')].map(x => x.dataset.t + ':' + x.textContent);
        const want5 = THEMES.map(x => x[0] + ':' + x[1]);
        const r = b ? b.getBoundingClientRect() : null, noteN = document.querySelectorAll('.th-note').length;
        ckT('theme-ui', btns.length === 1 && !!hd && hd.contains(b) && view === 'home' && r.width > 0 && r.height > 0 &&
          opts5.join('|') === want5.join('|') && !document.querySelector('#dimBtn,#dimNow') &&
          noteN === (spT.has('themes') ? 1 : 0) && $('themeNow').textContent === (THEMES.find(x => x[0] === (gotAttr || '')) || [])[1],
          `btn=${btns.length} inHd=${!!hd && !!b && hd.contains(b)} size=${r && Math.round(r.width)}x${r && Math.round(r.height)} opts=${opts5.join('|')} dim=${!!document.querySelector('#dimBtn')} note=${noteN} now=${$('themeNow') && $('themeNow').textContent}`);
      }
      {   // 首次绘制前那段脚本（index.html 的 body 最前面）和 app.js：名单一样、默认一样；同一组地址和存储进去，挂的属性和存下的值也一样（把那段原文放进假的 location、存储里跑）
        const headList = Array.isArray(window.__themeHeadList) ? [...window.__themeHeadList].sort() : null;
        const appList = THEMES.map(x => x[0]).filter(Boolean).sort();
        ckT('theme-list', !!headList && headList.length > 0 && headList.join(',') === appList.join(','), `head=${headList ? headList.join(',') : 'none'} app=${appList.join(',')}`);
        ckT('theme-default', window.__themeHeadDefault === THEME_DEFAULT, `head=${window.__themeHeadDefault} app=${THEME_DEFAULT}`);
        // 那段脚本在 body 最前面（CYR-77 第二轮从 head 挪过来）：取文档里第一段带 __themeHeadList 的内联脚本（App 的页面里 app.js 也是内联的、排在后面）
        const src = [...document.querySelectorAll('script:not([src])')].map(s => s.textContent).find(x => x.includes('__themeHeadList')) || '';
        const fakeLs = (stored0, thr) => {
          const m = new Map(stored0 === null ? [] : [['theme', stored0]]);
          const no = () => { if (thr) throw new Error('存储用不了'); };
          return {m, getItem: k => (no(), m.has(k) ? m.get(k) : null), setItem: (k, v) => { no(); m.set(k, String(v)); }, removeItem: k => { no(); m.delete(k); }};
        };
        const fakeRoot = () => { const a = {}; return {a, setAttribute: (k, v) => { a[k] = String(v); }, removeAttribute: k => { delete a[k]; }}; };
        const res = (r, ls) => JSON.stringify([r.a['data-theme'] === undefined ? null : r.a['data-theme'], r.a['data-dim'] === undefined ? null : r.a['data-dim'], ls.m.has('theme') ? ls.m.get('theme') : null]);
        const cases = [['', null], ['', 'none'], ['', 'densha'], ['', 'junk'], ['', 'b'], ['?theme=shiki', null], ['?theme=toshi', 'none'], ['?theme=none', null], ['?theme=none', 'kaifu'],
          ['?theme=', 'densha'], ['?theme=nope', 'shiki'], ['?theme=nope', null], ['?selftest&theme=kaifu&x=1', 'toshi'], ['?theme=NONE', null], ['', null, true], ['?theme=densha', null, true], ['?theme=none', null, true]];
        const diff = [];
        let ran = 0;
        if (src) for (const [search, st0, thr] of cases) {
          const lsH = fakeLs(st0, thr), rH = fakeRoot(), lsA = fakeLs(st0, thr), rA = fakeRoot(), win = {};
          let h, a;
          try { new Function('location', 'localStorage', 'document', 'window', src)({search}, lsH, {documentElement: rH}, win); h = res(rH, lsH); } catch (e) { h = 'throw:' + e.message; }
          try { themeApply(search, lsA, rA); a = res(rA, lsA); } catch (e) { a = 'throw:' + e.message; }
          ran++;
          if (h !== a) diff.push(`${search || '(空)'}|${st0}${thr ? '|存储用不了' : ''}: head=${h} app=${a}`);
        }
        ckT('theme-same-rules', !!src && ran === cases.length && !diff.length, src ? `比了 ${ran} 组，不一样 ${diff.length} 组 ${diff.slice(0, 4).join('; ')}` : '找不到 body 最前面主题那段脚本');
      }
      {   // 用菜单换一次主题（马上生效、地址里的 theme 去掉、存下），再换成「原来的」（没有属性、不出图、存 'none'）；查完换回这一遍原来的主题、存储和地址
        const href0 = location.href, b = $('themeBtn'), menu = $('themeMenu');
        const pickT = t => { click(b); const o = menu.querySelector(`[role=option][data-t="${t}"]`); const opened = !menu.hidden; click(o); return opened && menu.hidden; };
        const st = () => { try { return localStorage.getItem('theme'); } catch (e) { return 'throw'; } };
        const other = gotAttr === 'densha' ? 'shiki' : 'densha';
        const ok1 = pickT(other), a1 = root.getAttribute('data-theme'), s1 = st(), bg1 = bgOf(), u1 = new URLSearchParams(location.search).has('theme'), n1 = $('themeNow').textContent;
        const ok2 = pickT(''), a2 = root.getAttribute('data-theme'), s2 = st(), bg2 = bgOf(), u2 = new URLSearchParams(location.search).has('theme'), n2 = $('themeNow').textContent;
        ckT('theme-menu', ok1 && a1 === other && s1 === other && bg1.includes(IMG[other]) && !u1 && n1 === (THEMES.find(x => x[0] === other) || [])[1] &&
          ok2 && a2 === null && s2 === 'none' && bg2 === 'none' && !u2 && n2 === '原来的' && !root.hasAttribute('data-dim'),
          `换成 ${other}：开了菜单又关上=${ok1} attr=${a1} stored=${s1} 图=${bg1.includes(IMG[other])} 地址还有theme=${u1} 钮上写=${n1}；换成原来的：${ok2} attr=${a2} stored=${s2} bg=${bg2} 地址还有theme=${u2} 钮上写=${n2}`);
        pickT(gotAttr || '');
        try { if (stored === null) localStorage.removeItem('theme'); else localStorage.setItem('theme', stored); } catch (e) {}
        history.replaceState(history.state, '', href0);
        ckT('theme-restore', root.getAttribute('data-theme') === gotAttr && st() === stored && location.href === href0 && bgOf() === afterBg && view === 'home',
          `attr=${root.getAttribute('data-theme')}/${gotAttr} stored=${st()}/${stored} href=${location.href === href0}`);
      }
      {   // 菜单开着时按键（CYR-77 第二轮）：发法照 key-* 那些项，走真的那个 keydown 处理。每一小项之前还原：菜单关上、焦点不在钮和菜单里。
        // 焦点在当前那一项上按回车：选中它、菜单关、焦点回钮；焦点不在菜单里按回车：只关菜单；Esc：只关、焦点回钮；下键：焦点到下一项。都不开始课表
        const b = $('themeBtn'), menu = $('themeMenu'), a0 = root.getAttribute('data-theme'), href1 = location.href;
        // 第一小项会真的选中当前那一项：菜单的点击处理会存一次 theme、去掉地址里的 theme。查完照上面 theme-restore 的办法换回这一遍原来的存储和地址
        const stNow = () => { try { return localStorage.getItem('theme'); } catch (e) { return 'throw'; } }, st1 = stNow();
        const reset = () => { if (!menu.hidden) document.body.click(); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); };
        const key = k => pressKey(k, {}, document.activeElement || document.body);
        const still = () => view === 'home' && !launching && launchEl.hidden;
        const optOf = el => el && el.getAttribute && el.getAttribute('role') === 'option' ? (el.dataset.t || 'none') : null;
        const opts5Index = el => [...menu.querySelectorAll('[role=option]')].indexOf(el);
        const res = [];
        reset(); b.click();   // 程序点的 detail 是 0，和键盘开的一样：焦点进菜单、落在当前那一项
        const f0 = optOf(document.activeElement);
        const e1 = key('Enter');
        res.push(['选中当前项', f0 === (a0 || 'none') && e1.defaultPrevented && still() && menu.hidden && document.activeElement === b && root.getAttribute('data-theme') === a0, `焦点=${f0} 拦了=${e1.defaultPrevented} 菜单开=${!menu.hidden} 焦点在钮=${document.activeElement === b} view=${view} 启动=${launching}`]);
        reset(); b.click(); document.activeElement.blur();
        const e2 = key('Enter');
        res.push(['焦点不在菜单里只关', e2.defaultPrevented && still() && menu.hidden, `拦了=${e2.defaultPrevented} 菜单开=${!menu.hidden} view=${view} 启动=${launching}`]);
        reset(); b.click(); key('Escape');
        res.push(['Esc 只关', still() && menu.hidden && document.activeElement === b, `菜单开=${!menu.hidden} 焦点在钮=${document.activeElement === b} view=${view}`]);
        reset(); b.click();
        const i0 = opts5Index(document.activeElement); key('ArrowDown'); const i1 = opts5Index(document.activeElement);
        res.push(['下键移一项', still() && !menu.hidden && i1 === Math.min(i0 + 1, 4), `前=${i0} 后=${i1} 菜单开=${!menu.hidden}`]);
        key('Escape'); reset();
        try { if (st1 === null) localStorage.removeItem('theme'); else if (st1 !== 'throw') localStorage.setItem('theme', st1); } catch (e) {}
        history.replaceState(history.state, '', href1);
        const bad = res.filter(x => !x[1]), back = stNow() === st1 && location.href === href1;
        ckT('theme-menu-keys', !bad.length && back && still() && menu.hidden && root.getAttribute('data-theme') === a0 && document.activeElement !== b,
          (bad.length ? bad.map(x => `${x[0]}：${x[2]}`).join('；') : `${res.length} 小项都过`) + (back ? '' : `；存储、地址没换回：stored=${stNow()}/${st1} href=${location.href === href1}`));
      }
      T.attr = gotAttr;
    }
    {   // 第 2 条：现在的题库一道都不滤掉；写坏的几种都滤掉，出处不是字符串时题号那一格不写 undefined
      const ids = new Set(content.points.map(p => p.id)), base = content.items.find(i => i.skill === 'listening' && i.type === 'choice') || content.items[0];
      const bad = {skill: {...base, skill: 'xx'}, mode: {...base, mode: 'xx'}, type: {...base, type: 'xx', options: base.options}, audio: {...base, skill: 'listening', audio: undefined}, script: {...base, skill: 'listening', script: 7}};
      const passed = Object.entries(bad).filter(([, it]) => usable(it, ids)).map(([k]) => k);
      ck1b('usable', bootItems === content.items.length && content.items.length > 0 && !passed.length && usable(base, ids), `题库 ${bootItems} 道，用得上 ${content.items.length} 道；写坏了还放过的：${passed.join(',') || '无'}`);
    }
    {   // 第 3 条：浏览器语音念读法时出错（onerror，不是 onend），也要接着往下走、放开自动跳题
      const realSpeak = speakJa, realVoice = jaVoice, fake = {};
      let then = 0;
      speakJa = () => fake; jaVoice = jaVoice || {lang: 'ja-JP', name: 'fake'};
      try {
        playLead({text: 'てすと', rate: 1}, () => { then++; });
        const before = leadUntil > Date.now();
        if (typeof fake.onerror === 'function') fake.onerror({error: 'network'});
        ck1b('lead-onerror', before && then === 1 && leadUntil === 0, `等着=${before} 接着往下=${then} leadUntil=${leadUntil}`);
      } finally { speakJa = realSpeak; jaVoice = realVoice; leadUntil = 0; }
    }
    {   // 第 10 条：录好的音效还在读（没读齐、也还没确定读不齐）时，按下、答对、答错、横幅都不出声；确定读不齐了才出合成音
      const realTone = tone, realNoise = noise, keepBuf = sfxBuf, keepFail = sfxFailed;
      let n = 0;
      tone = () => { n++; }; noise = () => { n++; };
      try {
        sfxBuf = null; sfxFailed = false;
        sfx.tick(); sfx.num(); sfx.ok(1); sfx.no(); sfx.banner({chime: 'combo'}); sfx.stamp(); sfx.launchHit();
        const waiting = n;
        sfxFailed = true;
        sfx.tick(); sfx.ok(1); sfx.no();
        ck1b('sfx-wait', waiting === 0 && n > 0, `还在读时合成音响了 ${waiting} 下；读不齐以后 ${n} 下`);
      } finally { tone = realTone; noise = realNoise; sfxBuf = keepBuf; sfxFailed = keepFail; }
    }
    {   // 第 6 条：同步那一行。正在同步时接在那一句后面；还没同步过时 warn 也要说、标红；
      // 登录、现在同步回来时服务还在忙：不刷新，2 秒后再问，问到同步完了、拉到了几条才刷新
      const now = Date.now(), base = {on: true, login: true, email: 't@example.invalid'};
      const [t1, b1] = syncText({...base, busy: true, last: now - 60000, pushed: 2});
      const [t2, b2] = syncText({...base, busy: true, warn: 'sync.json 写不进'});
      const [t3, b3] = syncText({...base, busy: false, last: now - 60000});
      ck1b('sync-text', t1.startsWith('同步 · 已同步到 ') && t1.endsWith(' · 推 2 条 · 正在同步') && !b1 && t2 === '同步 · 正在同步 · sync.json 写不进' && b2 && !t3.includes('正在同步') && !b3, `「${t1}」${b1}「${t2}」${b2}「${t3}」${b3}`);
      const keepSt = syncSt, keepReload = syncReload, real = window.fetch;
      let reloads = 0, asked = 0;
      syncReload = () => { reloads++; };
      window.fetch = (u, o) => (String(u).split('?')[0].endsWith('/api/sync') && !(o && o.method) ? (asked++, Promise.resolve(new Response(JSON.stringify({...base, busy: false, last: Date.now(), pulled: 3}), {headers: {'Content-Type': 'application/json'}}))) : real(u, o));
      try {
        syncAfter({...base, busy: true, last: now - 60000, pulled: 3});
        const early = reloads;
        await tick(2300);
        ck1b('sync-busy-after', early === 0 && asked === 1 && reloads === 1 && view === 'home', `忙的时候刷新了 ${early} 次；2 秒后问了 ${asked} 次，之后刷新 ${reloads} 次`);
        // 排好那一下以后，回主界面的普通一问（renderHome 里的 syncRefresh）先到、清掉了定时器：问到同步完了、拉到了，照样刷新
        reloads = 0; asked = 0;
        syncAfter({...base, busy: true, last: now - 60000, pulled: 3});
        syncAt = 0; syncRefresh();
        await tick(2300);
        ck1b('sync-busy-race', asked === 1 && reloads === 1 && !syncFollow, `普通一问问了 ${asked} 次，之后刷新 ${reloads} 次，还跟着=${syncFollow}`);
      } finally { window.fetch = real; syncReload = keepReload; clearTimeout(syncT); syncFollow = false; syncSt = keepSt; syncAt = 0; syncEmail.value = ''; renderSync(); }
    }
    {   // 补修二第 4 条：服务还在忙时只在主界面上接着问；离开主界面就停，回来照普通那一问问一次；问不到一次也不留在「正在同步」
      const now = Date.now(), base = {on: true, login: true, email: 't@example.invalid', last: now - 60000};
      const keepSt = syncSt, keepReload = syncReload, real = window.fetch;
      let reloads = 0, asked = 0, how = 'busy';   // how：busy 回还在忙，done 回同步完了（拉到 3 条），fail 回 500
      syncReload = () => { reloads++; };
      window.fetch = (u, o) => {
        if (!String(u).split('?')[0].endsWith('/api/sync') || (o && o.method)) return real(u, o);
        asked++;
        if (how === 'fail') return Promise.resolve(new Response('{}', {status: 500, headers: {'Content-Type': 'application/json'}}));
        return Promise.resolve(new Response(JSON.stringify({...base, busy: how === 'busy', last: Date.now(), pulled: 3}), {headers: {'Content-Type': 'application/json'}}));
      };
      const busyLine = () => !syncBox.hidden && syncLine.textContent.includes('正在同步');
      const toMap = async () => { click(eMap); await tick(OUT_MS + 60); };
      const toHome = async () => { press('Escape'); await tick(OUT_MS + 160); };
      try {
        // 补修三：登录、现在同步跟着的那一轮（after），离开主界面只停问、还记着「跟着的」：回来那一问照 syncAfter 走，做完了、拉下了记录就刷新页面；
        // 回来时还在忙（afterBusy）就在主界面上接着每 2 秒问，做完了再刷新。普通那一问问到还在忙（plain）：回来照普通那一问，不刷新页面
        for (const kind of ['after', 'afterBusy', 'plain']) {
          clearTimeout(syncT); syncFollow = false; syncAt = 0; asked = 0; reloads = 0; how = 'busy';
          if (kind !== 'plain') syncAfter({...base, busy: true, pulled: 3});
          else { syncSt = {...base, busy: false}; syncRefresh(); await tick(60); }
          const shownBusy = busyLine(), asked0 = asked, follow = kind !== 'plain';
          if (kind === 'plain') f2.syncLeave = true; else f2.syncBack = true;
          await toMap();
          await tick(2300);   // 到点的时候不在主界面：不问、不刷新页面
          const away = {asked: asked - asked0, follow: syncFollow, busy: !!(syncSt && syncSt.busy), view, reloads};
          how = kind === 'afterBusy' ? 'busy' : 'done';
          await toHome();     // 回到主界面：问一次
          await tick(60);
          const back = {asked: asked - asked0, busy: busyLine(), reloads};
          if (kind === 'afterBusy') { how = 'done'; await tick(2300); }   // 还在忙：主界面上 2 秒后接着问，问到做完了、拉到了就刷新
          const wantAsked = kind === 'afterBusy' ? 2 : 1, wantReload = follow ? 1 : 0;
          ck2(`sync-leave-home-${kind}`, shownBusy && view === 'home' && away.view === 'map' && away.asked === 0 && away.follow === follow && !away.busy && away.reloads === 0 &&
            back.asked === 1 && back.busy === (kind === 'afterBusy') && (kind !== 'afterBusy' || back.reloads === 0) &&
            asked - asked0 === wantAsked && !busyLine() && !syncFollow && reloads === wantReload,
            `离开前「正在同步」=${shownBusy}；不在主界面时问了 ${away.asked} 次、还跟着=${away.follow}、忙=${away.busy}、刷新 ${away.reloads} 次；` +
            `回来那一问 ${back.asked} 次、「正在同步」=${back.busy}；最后一共问了 ${asked - asked0} 次、那一行「${syncLine.textContent}」、刷新 ${reloads} 次`);
        }
        {   // 在主界面上问不到一次：那一行不写「正在同步」，也不再接着问
          clearTimeout(syncT); syncFollow = false; syncAt = 0; asked = 0; reloads = 0; how = 'fail';
          f2.syncFail = true;
          syncAfter({...base, busy: true, pulled: 3});
          const shownBusy = busyLine();
          await tick(2300);
          const a1 = asked, line1 = syncLine.textContent;
          await tick(2300);
          syncSt = {...base, busy: true}; syncAt = 0; syncRefresh(); await tick(60);   // 普通那一问也一样
          ck2('sync-fail-clears', shownBusy && a1 === 1 && asked === 2 && !line1.includes('正在同步') && !busyLine() && !syncFollow && reloads === 0 && view === 'home',
            `问不到之前「正在同步」=${shownBusy}；跟着那一轮问了 ${a1} 次、那一行「${line1}」；之后一共问了 ${asked} 次、那一行「${syncLine.textContent}」、刷新 ${reloads} 次`);
        }
      } finally { window.fetch = real; syncReload = keepReload; clearTimeout(syncT); syncFollow = false; syncSt = keepSt; syncAt = 0; renderSync(); }
    }
    {   // 第 4 条：讲解的表格里有一格写坏了（数字、空的）、see 写成字符串，当作没有讲解，学习页照样打得开
      const p = content.points.find(x => x.learn && x.learn.rule && !isWordPoint(x.id) && !pageOnly(x.id));
      if (p) {
        const keep = p.learn, bads = [{...keep, rule: {...keep.rule, rows: [[1, 'a']]}}, {...keep, rule: {...keep.rule, rows: [['', 'a']]}}, {...keep, see: 'v-te'}];
        const got = [];
        for (const b of bads) {
          p.learn = b;
          let err = '';
          try { openLearn(p.id); await tick(OUT_MS + 60); } catch (e) { err = e.message; }
          got.push(`${view}:${err ? '抛错 ' + err : learnEl.querySelector('[data-sec="rule"],[data-sec="what"]') ? '画了讲解' : '只有题'}`);
          while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
        }
        p.learn = keep;
        ck1b('learn-bad-cell', got.every(g => g === 'learn:只有题') && view === 'home', got.join(' '));
      } else ck1b('learn-bad-cell', false, '题库里找不到带讲解表格的知识点');
    }
    // 主界面的版面：.home 里的东西（今天的课表、各个入口）不超出 .home，下面的选时间、建议先回顾不和它们相叠。不管露出几个入口都查。
    // 先把进场动画（下移 14px、一个接一个）收到终点再量。没毛病返回空字符串，有毛病返回量到的数
    const homeFit = () => {
      VIEWS.home.getAnimations({subtree: true}).forEach(an => an.finish());
      const homeEl = entriesEl.parentElement, hr = homeEl.getBoundingClientRect();
      const kids = [tCard, ...entriesEl.children].filter(n => !n.hidden && n.getClientRects().length);
      const over = kids.map(n => [n.id, Math.round(n.getBoundingClientRect().bottom - hr.bottom)]).filter(([, d]) => d > 1);
      const below = [$('hTime'), $('hWeak')].filter(n => n && !n.hidden && n.getClientRects().length);
      const hit = below.filter(n => n.getBoundingClientRect().top < hr.bottom - 1 || kids.some(k => { const a = k.getBoundingClientRect(), b = n.getBoundingClientRect(); return a.bottom > b.top + 1 && b.bottom > a.top + 1 && a.right > b.left + 1 && b.right > a.left + 1; })).map(n => n.id);
      const shown = [ePlace, eDrill, eClinic].filter(n => !n.hidden).map(n => n.id).join('+') || 'none';
      return view !== 'home' ? `view=${view}` : over.length || hit.length ? `w=${innerWidth} entries=${shown} home=${Math.round(hr.top)}-${Math.round(hr.bottom)} over=${JSON.stringify(over)} hit=${hit}` : '';
    };
    {
      const before = (await (await fetch('/api/state')).json()).log.length;
      // 练表不存记录：磁盘上的条数之外，页面内存里的作答记录、挑题用的那一份、等着存的那一份也都不能多（2026-12-05 加）
      const memNow = () => `log=${log.length} pickRecs=${pickRecs.length} pending=${pending.length}`, memBefore = memNow();
      const saved = localStorage.getItem(pKey('verbTableOptions')), savedKana = localStorage.getItem(pKey('kanaTableOptions'));
      {   // 主界面上没有对照表的入口；「今天能做多少分钟」五个按钮都点得到（按钮正中那一点落在按钮自己身上，不被入口或课表卡片盖住）
        const hits = $$('[data-m]', hTimeList).map(b => {
          b.scrollIntoView({block: 'center'});
          const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!e && (e === b || b.contains(e)) ? 'ok' : `${b.textContent}:${e ? (e.id || e.className) : 'null'}`;
        });
        scrollTo(0, 0);
        const noEntry = !entriesEl.querySelector('#eTables') && ![...entriesEl.querySelectorAll('.e-name')].some(e => e.textContent.includes('对照表'));
        ck('home-no-tables', noEntry && hits.length === 5 && hits.every(h => h === 'ok') && $('eMapB').textContent.endsWith(' 个词 · 对照表'),
          `${innerWidth}x${innerHeight} 摸底${ePlace.hidden ? '没亮' : '亮着'} ${hits.join(',')} ${$('eMapB').textContent}`);
      }
      click(eMap);
      await tick(OUT_MS + 60);
      ck('tables-map-entry', view === 'map' && !mTables.hidden && mTables.getClientRects().length > 0 &&
        mTables.closest('.stage').firstElementChild.contains(mTables) && mTables.matches('.card.tap[tabindex="0"]'), view);
      mTables.focus();   // 键盘：Tab 到这一张、回车进去
      press('Enter', mTables);
      await tick(OUT_MS + 60);
      ck('tables-entry', view === 'tables' && tablesPage === 'list', `${view} ${tablesPage}`);
      click($('pickVerbTable'));
      await tick(20);
      ck('tables-verb', tablesPage === 'verb' && !!verbTableNow?.rows.length);
      {   // 空着按回车（2026-12-06 改）：和空着离开一样不判、不记，现场和重画出来的都什么都不出；回车照样拦下，不往下传
        const bi = tablesStage.querySelector('.vt-input');
        if (bi) {
          const td = bi.closest('td'), tdAt = [...tablesStage.querySelectorAll('.vt-table tbody td')].indexOf(td), n0 = verbAttempts.size;
          bi.value = '';
          const passed = bi.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));   // 被 preventDefault 时是 false
          const liveAns = tablesStage.querySelectorAll('.vt-answer').length, liveNo = tablesStage.querySelectorAll('.vt-cell.is-no').length;
          const live = td.innerHTML;
          renderVerbTable();
          const again = tablesStage.querySelectorAll('.vt-table tbody td')[tdAt]?.innerHTML;
          const ans2 = tablesStage.querySelectorAll('.vt-answer').length, no2 = tablesStage.querySelectorAll('.vt-cell.is-no').length;
          ck('verb-blank-enter', !passed && verbAttempts.size === n0 && !verbReveal && liveAns === 0 && liveNo === 0 && ans2 === 0 && no2 === 0 && live === again,
            `拦下=${!passed} 记录=${n0}→${verbAttempts.size} ${JSON.stringify([...verbAttempts.values()])} 现场订正=${liveAns} 现场红=${liveNo} 重画订正=${ans2} 重画红=${no2} ‖ ${live} ‖ ${again}`);
          verbAttempts = new Map();   // 收拾干净：后面的检查照原来的样子从一张没答过的表开始
          renderVerbTable();
        } else ck('verb-blank-enter', false, '没有输入格');
      }
      const inputs = tablesStage.querySelectorAll('.vt-input');
      [...inputs].slice(0, 2).forEach(i => {   // 空着离开（按 Tab 走过）：不判、不亮答案
        i.value = '';
        i.dispatchEvent(new FocusEvent('blur'));
      });
      ck('tables-blank-blur', inputs.length >= 2 && verbAttempts.size === 0 && !tablesStage.querySelector('.vt-answer') &&
        tablesStage.querySelectorAll('.vt-input').length === inputs.length, `${verbAttempts.size} ${tablesStage.querySelectorAll('.vt-answer').length}`);
      if (inputs.length >= 2) {
        const first = inputs[0], id = Number(first.dataset.vcell);
        const cell = verbTableNow.rows[Math.floor(id / verbTableNow.forms.length)].cells[id % verbTableNow.forms.length];
        first.value = cell.w[0];
        first.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
        const second = tablesStage.querySelector('.vt-input');
        if (second) {
          second.value = 'まちがい';
          second.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
        }
        const p = verbProgress();
        ck('tables-grade', !!tablesStage.querySelector('.vt-ok') && tablesStage.querySelectorAll('.vt-answer').length > 0 && p.filled === 2 && p.correct === 1,
          JSON.stringify(p));
        if (second) {   // 答错的那一格：组字时的回车不判；再改对，红色订正拿掉，和重画出来的一样（2026-12-05 加）
          const id2 = Number(second.dataset.vcell), n = verbTableNow.forms.length, cell2 = verbTableNow.rows[Math.floor(id2 / n)].cells[id2 % n];
          const td2 = second.closest('td'), tdAt = [...tablesStage.querySelectorAll('.vt-table tbody td')].indexOf(td2);
          const ime = new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true});
          Object.defineProperty(ime, 'keyCode', {get: () => 229});   // 安卓软键盘和一些输入法组字时按回车，给的是 229
          second.value = cell2.w[0];
          second.dispatchEvent(ime);
          ck('tables-ime-enter', second.isConnected && verbAttempts.get(id2)?.value === 'まちがい', JSON.stringify(verbAttempts.get(id2)));
          second.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
          const live = td2.innerHTML;
          renderVerbTable();
          const again = tablesStage.querySelectorAll('.vt-table tbody td')[tdAt]?.innerHTML;
          ck('tables-right-after-wrong', !td2.querySelector('.vt-answer') && !!td2.querySelector('.vt-ok') && live === again, `${live} ‖ ${again}`);
        }
      } else ck('tables-grade', false, `inputs=${inputs.length}`);
      click($('vtReveal'));
      await tick(10);
      {   // 对答案：每个还没答对的空格都亮出订正，个数对、内容对；答对了的不亮
        const plainOf = el => {
          const c = el.cloneNode(true);
          c.querySelectorAll('rt').forEach(x => x.remove());
          return c.textContent;
        };
        const trs = [...tablesStage.querySelectorAll('.vt-table tbody tr')], n = verbTableNow.forms.length, miss = [];
        let want = 0;
        verbTableNow.rows.forEach((row, ri) => row.cells.forEach((cell, ci) => {
          if (!cell.blank) return;
          const ok = verbAttempts.get(ri * n + ci)?.ok, a = trs[ri]?.querySelectorAll('td')[ci]?.querySelector('.vt-answer');
          if (!ok) want++;
          if (ok ? !!a : !a || plainOf(a) !== cell.w.join('／')) miss.push(`${row.verb.w}${cell.form}:${a ? plainOf(a) : '无'}`);
        }));
        const got = tablesStage.querySelectorAll('.vt-answer').length;
        ck('tables-reveal', verbReveal && want > 0 && got === want && !miss.length, `want=${want} got=${got} ${miss.join(' ')}`);
      }
      {   // 换一张：真的换了（词或空格的位置和换之前不同；碰巧一样就再换一次），对答案、作答都清掉
        const sig = () => verbTableNow.rows.map(r => `${r.verb.w}${r.verb.r}:${r.cells.map(c => (c.blank ? 1 : 0)).join('')}`).join('|');
        const old = sig();
        let tries = 0;
        do {
          click($('vtNew'));
          await tick(10);
          tries++;
        } while (sig() === old && tries < 5);
        const words = [...tablesStage.querySelectorAll('.vt-word')].map(x => x.textContent).join(',');
        ck('tables-new', sig() !== old && !verbReveal && verbAttempts.size === 0 && !tablesStage.querySelector('.vt-answer, .vt-ok') &&
          words === verbTableNow.rows.map(r => r.verb.w).join(','), `${tries} ${old} → ${sig()}`);
      }
      {   // 填了字按 Tab 离开（焦点移到下一格，这一格收到 blur）也判分：判错的亮出订正
        const [a, b] = tablesStage.querySelectorAll('.vt-input'), id = Number(a?.dataset.vcell);
        a?.focus();
        if (a) a.value = 'まちがい';
        b?.focus();
        const how = verbAttempts.has(id) ? '焦点移走' : '手发 blur';
        if (a && !verbAttempts.has(id)) a.dispatchEvent(new FocusEvent('blur'));   // 无界面浏览器的窗口没拿到焦点时，focus() 不一定发 blur
        const at = verbAttempts.get(id);
        ck('tables-tab-grade', !!a && !!b && at?.checked === true && at.value === 'まちがい' && !at.ok && !!a.closest('.vt-cell')?.querySelector('.vt-answer'),
          `${how} ${JSON.stringify(at)}`);
        out.tabGrade = how;
      }
      {   // 形的名字只有 Core.FORMS 一份；取消一种形再点回来，它还在原来那一列（列的先后照 Core.FORMS，不照点的先后）
        const keep = verbOptions;
        const names = [...tablesStage.querySelectorAll('[data-vform]')].map(b => `${b.dataset.vform}:${b.textContent}`).join(',');
        ck('tables-form-names', names === Core.FORMS.slice(1).map(f => `${f.key}:${f.name}`).join(',') && names.includes('pass:被动形') &&
          names.includes('cpass:使役被动形') && names.startsWith('masu:ます形,te:て形,ta:た形,nai:ない形,'), names);
        verbOptions = {forms: ['masu', 'te', 'nai'], classes: ['u', 'ru', 'suru', 'kuru'], gaps: 'half'};
        verbTableNext();
        await tick(10);
        click(tablesStage.querySelector('[data-vform="te"]'));
        await tick(10);
        click(tablesStage.querySelector('[data-vform="te"]'));
        await tick(10);
        const heads = [...tablesStage.querySelectorAll('.vt-table thead th')].map(th => th.textContent).join(',');
        ck('tables-form-order', verbTableNow.forms.join(',') === 'masu,te,nai' && heads === '辞书形,ます形,て形,ない形', `${verbTableNow.forms} ${heads}`);
        verbOptions = keep;
      }
      {   // 只选一种形（2026-12-05 修）：每一行都空一格。原来空格档「少」「一半」时算出 0 格，整张表一格不空
        const keep = verbOptions;
        for (const gaps of ['few', 'half']) {
          verbOptions = {forms: ['masu'], classes: ['u', 'ru', 'suru', 'kuru'], gaps};
          verbTableNext();
          await tick(10);
          const rowsN = verbTableNow.rows.filter(r => r.cells.some(c => !c.skip)).length, inN = tablesStage.querySelectorAll('.vt-input').length;
          ck(`tables-one-form-${gaps}`, rowsN > 0 && inN === rowsN && verbTableNow.blankCount === rowsN,
            `rows=${rowsN} inputs=${inN} blanks=${verbTableNow.blankCount}`);
        }
        verbOptions = keep;
      }
      {   // 读音（2026-12-05 加）：给出的格子、亮出来的订正，写法有汉字的把读音标在上方；还没答的空格子不露读音。
          // 不靠随机抽到哪几个词：表里固定放 書く 和 来る（来る 的 き、こ、く 要看得到），使役被动两种写法都列。
          // 随机源固定成 0.5，出来是 書く「masu nai imp 空，ba cpass 给」、来る 同样：書く 的使役被动（两种写法）是给出的格子
        const keep = verbOptions, picks = verbPool.filter(v => v.w === '書く' || v.cls === 'kuru');
        verbOptions = {forms: ['masu', 'nai', 'ba', 'imp', 'cpass'], classes: ['u', 'kuru'], gaps: 'half'};
        verbTableNow = Core.makeConjTable(picks, {forms: verbOptions.forms, classes: verbOptions.classes, gaps: 'half', rows: 8, random: () => 0.5});
        verbAttempts = new Map();
        verbReveal = false;
        renderVerbTable();
        await tick(10);
        const plain = el => {
          const c = el.cloneNode(true);
          c.querySelectorAll('rt').forEach(x => x.remove());
          return c.textContent;
        };
        const rts = el => [...el.querySelectorAll('rt')].map(x => x.textContent).join(',');
        // 每一格该标的读音：書く 的汉字念 か；来る 照形念 き、こ、く（使役被动两种写法时两个都要有）
        const kuruRead = {masu: 'き', nai: 'こ', ba: 'く', imp: 'こ', cpass: 'こ'};
        const want = (row, cell) => (row.verb.cls === 'kuru' ? kuruRead[cell.form] : cell.w.map(() => 'か').join(','));
        const trs = () => tablesStage.querySelectorAll('.vt-table tbody tr');
        const cellsOf = () => verbTableNow.rows.flatMap((row, ri) => row.cells.map((cell, ci) => ({row, cell, td: trs()[ri]?.querySelectorAll('td')[ci]})));
        const bad = [];
        for (const {row, cell, td} of cellsOf()) {
          const g = td && td.querySelector('.vt-given');
          if (cell.blank) {
            if (!td || !td.querySelector('.vt-input') || td.querySelector('rt')) bad.push(`空格 ${row.verb.w}${cell.form}`);
          } else if (!g || !g.classList.contains('rb') || plain(g) !== cell.w.join('／') || rts(g) !== want(row, cell)) {
            bad.push(`给出 ${row.verb.w}${cell.form}:${g ? plain(g) + '|' + rts(g) : '无'}`);
          }
        }
        const shape = verbTableNow.rows.length === 2 && verbTableNow.rows.every(r => r.cells.some(c => c.blank) && r.cells.some(c => !c.blank));
        const layout = verbTableNow.rows.map(r => r.verb.w + ':' + r.cells.map(c => (c.blank ? '空' : '给')).join('')).join(' ');
        // 硬性要求表里有两种写法的给出格子，而且两种都画出来（只画第一种的旧毛病要在这里过不去）
        const multi = cellsOf().filter(({cell}) => !cell.blank && cell.w.length > 1).map(({row, cell, td}) => {
          const g = td && td.querySelector('.vt-given');
          return {name: `${row.verb.w}${cell.form}`, ok: !!g && plain(g) === cell.w.join('／'), shown: g ? plain(g) : '无'};
        });
        const multiOk = multi.length > 0 && multi.every(m => m.ok);
        ck('tables-ruby-given', shape && multiOk && !bad.length, `${layout} 两种写法:${multi.map(m => `${m.name}=${m.shown}`).join(',') || '无'} ${bad.join(' ')}`);
        const labels = cellsOf().filter(x => x.cell.blank).map(({row, cell, td}) =>
          [td?.querySelector('.vt-input')?.getAttribute('aria-label'), `${row.verb.w} 的 ${Core.FORMS.find(f => f.key === cell.form).name}`]);
        ck('tables-aria', labels.length > 0 && labels.every(([got, want]) => got === want && /^\S+ 的 \S+形$/.test(got)), labels.map(([got]) => got).join(','));
        const inp = tablesStage.querySelector('.vt-input'), at = inp && Number(inp.dataset.vcell);
        const nf = verbTableNow.forms.length, row0 = inp && verbTableNow.rows[Math.floor(at / nf)], c0 = inp && row0.cells[at % nf];
        if (inp) {
          inp.value = 'まちがい';
          inp.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
        }
        const a0 = inp && inp.closest('.vt-cell')?.querySelector('.vt-answer');
        ck('tables-ruby-wrong', !!a0 && a0.classList.contains('rb') && plain(a0) === c0.w.join('／') && rts(a0) === want(row0, c0) &&
          tablesStage.querySelectorAll('.vt-answer').length === 1, a0 ? `${plain(a0)}|${rts(a0)}` : '没有订正');
        click($('vtReveal'));
        await tick(10);
        const bad2 = [], over = [];
        for (const {row, cell, td} of cellsOf()) {   // 订正都标上读音；读音不出格子、不压到输入框上
          const a = td && td.querySelector('.vt-answer');
          const shownRight = !!a && a.classList.contains('rb') && plain(a) === cell.w.join('／') && rts(a) === want(row, cell);
          if (cell.blank && !shownRight) bad2.push(`${row.verb.w}${cell.form}:${a ? plain(a) + '|' + rts(a) : '无'}`);
          const tb = td.getBoundingClientRect(), ib = td.querySelector('.vt-input')?.getBoundingClientRect();
          for (const rt of td.querySelectorAll('rt')) {
            const b = rt.getBoundingClientRect();
            if (b.top < tb.top - .5 || b.bottom > tb.bottom + .5 || (ib && b.top < ib.bottom - .5)) over.push(`${row.verb.w}${cell.form}`);
          }
        }
        const kuru = verbTableNow.rows.find(r => r.verb.cls === 'kuru');
        const kuruTds = kuru && trs()[verbTableNow.rows.indexOf(kuru)].querySelectorAll('td');
        const kuruRt = kuruTds ? [...kuruTds].map(td => rts(td)).join('/') : '无';
        ck('tables-ruby-reveal', !bad2.length && !over.length && kuruRt === 'き/こ/く/こ/こ', `${bad2.join(' ')} 出格:${over.join(' ')} 来る:${kuruRt}`);
        verbOptions = keep;
        verbTableNext();
        await tick(10);
      }
      {   // 存坏了的选项（2026-12-05 修）：打开页面时读进来，进动词表照样出得来表、有格子可填
        const bads = ['{坏', '{"forms":["x"],"classes":["u"],"gaps":"half"}', '{"forms":[],"classes":["u"],"gaps":"half"}',
          '{"forms":["dict"],"classes":["u"],"gaps":"half"}', '{"forms":["masu"],"classes":["zz"],"gaps":"half"}',
          '{"forms":"masu","classes":null,"gaps":"x"}', '7', 'null'];
        const got = [];
        for (const raw of bads) {
          localStorage.setItem(pKey('verbTableOptions'), raw);
          verbOptions = getVerbOptions();   // 和打开页面时一样读一次
          verbTableNow = null;
          tablesPage = 'list';
          renderTables();
          click($('pickVerbTable'));
          await tick(10);
          const n = tablesStage.querySelectorAll('.vt-input').length;
          const knownForms = verbOptions.forms.length > 0 && verbOptions.forms.every(k => k !== 'dict' && Core.FORM_KEYS.includes(k));
          const knownClasses = verbOptions.classes.length > 0 && verbOptions.classes.every(c => ['u', 'ru', 'suru', 'kuru'].includes(c));
          if (!verbTableNow?.rows.length || !n || !knownForms || !knownClasses) {
            got.push(`${raw}→${JSON.stringify(verbOptions)} rows=${verbTableNow?.rows.length} inputs=${n}`);
          }
        }
        ck('tables-bad-options', !got.length, got.join(' | '));
        verbOptions = {forms: ['x'], classes: ['u'], gaps: 'half'};   // 内存里的选项坏了：点「换一张」照样出表，选项回到默认
        verbTableNow = null;
        click($('vtNew'));
        await tick(10);
        ck('tables-bad-memory', !!verbTableNow?.rows.length && tablesStage.querySelectorAll('.vt-input').length > 0 &&
          verbOptions.forms.join(',') === 'masu,te,ta,nai,pot', `${JSON.stringify(verbOptions)} rows=${verbTableNow?.rows.length}`);
      }
      press('Escape');
      await tick(20);
      ck('tables-esc-list', view === 'tables' && tablesPage === 'list', `${view} ${tablesPage}`);
      press('Escape');   // 两张表之间照旧回列表，列表再返回回到地图（最上面）
      await tick(OUT_MS + 60);
      ck('tables-esc-map', view === 'map' && shown === 'map' && scrollY === 0, `${view} ${shown} ${scrollY}`);
      const after = (await (await fetch('/api/state')).json()).log.length;
      ck('tables-no-record', before === after && memNow() === memBefore, `${before}→${after} ${memBefore}→${memNow()}`);
      if (saved === null) localStorage.removeItem(pKey('verbTableOptions'));
      else localStorage.setItem(pKey('verbTableOptions'), saved);
      verbOptions = getVerbOptions();
      out.tables = {before, after, inputs: inputs.length};
      {   // 五十音的选项存坏了也一样：读进来的每一项都认得，进得去、三块都在、格子 104 个
        const bads = ['{坏', '{"script":"x","mode":"show","amount":"half"}', '{"script":"kata","mode":"zz","amount":"few"}',
          '{"script":"hira","mode":"type","amount":5}', '[]', '7'];
        const got = [];
        for (const raw of bads) {
          localStorage.setItem(pKey('kanaTableOptions'), raw);
          kanaOptions = getKanaOptions();
          tablesPage = 'list';
          renderTables();
          click($('pickKanaTable'));
          await tick(10);
          const known = Object.entries(KANA_CHOICES).every(([k, vs]) => vs.includes(kanaOptions[k]));
          const cells = tablesStage.querySelectorAll('.kt-cell').length;
          if (!known || tablesStage.querySelectorAll('.kt-section').length !== 3 || cells !== 104) got.push(`${raw}→${JSON.stringify(kanaOptions)} ${cells}`);
        }
        ck('kana-bad-options', !got.length, got.join(' | '));
        tablesPage = 'list';
      }
      localStorage.setItem(pKey('kanaTableOptions'), JSON.stringify({script: 'hira', mode: 'show', amount: 'all'}));
      kanaOptions = {script: 'hira', mode: 'show', amount: 'all'};
      click(mTables);   // 鼠标点地图上的入口
      await tick(OUT_MS + 40);
      click($('pickKanaTable'));
      await tick(20);
      ck('kana-entry', tablesPage === 'kana' && tablesStage.querySelectorAll('.kt-section').length === 3 && Core.KANA_CELLS.length === 104);
      {   // 拗音那一块的列名是 ゃ ゅ ょ，不叫「段」（2026-12-05 改）
        const hs = [...tablesStage.querySelectorAll('.kt-section .kt-head')].map(h => [...h.children].map(x => x.textContent).join(','));
        ck('kana-heads', hs.join('|') === ',あ段,い段,う段,え段,お段|,あ段,い段,う段,え段,お段|,ゃ,ゅ,ょ', hs.join('|'));
      }
      ck('kana-show', kanaOptions.mode === 'show' && tablesStage.querySelectorAll('.kt-romaji').length === 104);
      {   // 五十音表假名用内嵌的 Shippori Mincho 粗体，表头与罗马字不变（2026-12-05 改）
        const loaded = await document.fonts.load('700 32px "Shippori Mincho"', 'あ');
        const checked = document.fonts.check('700 32px "Shippori Mincho"', 'あゃ');
        const gEl = tablesStage.querySelector('.kt-glyph'), hEl = tablesStage.querySelector('.kt-head > span:nth-child(2)'), rEl = tablesStage.querySelector('.kt-romaji');
        const gFont = gEl ? getComputedStyle(gEl).fontFamily : '', hFont = hEl ? getComputedStyle(hEl).fontFamily : '', rFont = rEl ? getComputedStyle(rEl).fontFamily : '';
        tablesStage.querySelector('[data-kscript="both"]')?.click();
        const bEl = tablesStage.querySelector('.kt-both'), bFont = bEl ? getComputedStyle(bEl).fontFamily : '';
        tablesStage.querySelector('[data-kscript="hira"]')?.click();
        const isMincho = f => /^["']?Shippori Mincho["']?(,|$)/.test(f.trim());
        ck('kana-font', loaded.length > 0 && checked && isMincho(gFont) && isMincho(bFont) && !!hFont && !/Shippori/i.test(hFont) && !!rFont && !/Shippori/i.test(rFont),
          `loaded=${loaded.length} check=${checked} glyph=${gFont} both=${bFont} head=${hFont} romaji=${rFont}`);
      }
      const amountN = () => tablesStage.querySelectorAll('[data-kamount]').length;
      const amountLabel = [...tablesStage.querySelectorAll('.kt-label')].some(l => l.textContent === '遮多少');
      ck('kana-amount-show', amountN() === 0 && !amountLabel, amountN());   // 「看」不遮，不出「遮多少」
      tablesStage.querySelector('[data-kmode="cover"]').click();
      ck('kana-amount-cover', amountN() === 3 && !!$('ktRenew'), amountN());
      const covered = tablesStage.querySelector('[data-kcover]');
      if (covered) {
        const id = covered.dataset.kcover;
        covered.click();
        ck('kana-uncover', kanaRevealed.has(id));
        tablesStage.querySelector(`[data-kcover="${CSS.escape(id)}"]`)?.click();
        ck('kana-cover-again', !kanaRevealed.has(id));
      } else ck('kana-uncover', false, '没有遮住的格子');
      tablesStage.querySelector('[data-kmode="type"]').click();
      ck('kana-amount-type', amountN() === 3, amountN());
      {   // 空着离开（按 Tab 走过两格）：不判、不亮答案
        const kis = [...tablesStage.querySelectorAll('.kt-input')].slice(0, 2);
        kis.forEach(i => {
          i.value = '';
          i.dispatchEvent(new FocusEvent('blur'));
        });
        ck('kana-blank-blur', kis.length === 2 && kanaAttempts.size === 0 &&
          !tablesStage.querySelector('.kt-answer') && !tablesStage.querySelector('.kt-cell.is-no'),
          `${kis.length} ${kanaAttempts.size} ${tablesStage.querySelectorAll('.kt-answer').length}`);
      }
      {   // 空着按回车（2026-12-06 改）：等于「这一格不知道」，照旧判、亮出答案，格子同时变红；现场和重画出来的一模一样。
          // 两格：一格直接空着按回车；另一格先答错、清空、再按回车
        const [bi, ci] = tablesStage.querySelectorAll('.kt-input');
        if (bi && ci) {
          const slots = () => [...tablesStage.querySelectorAll('.kt-slot')];
          const bid = bi.dataset.kinput, cid = ci.dataset.kinput, bslot = bi.closest('.kt-slot'), cslot = ci.closest('.kt-slot');
          const bAt = slots().indexOf(bslot), cAt = slots().indexOf(cslot), n0 = kanaAttempts.size;
          const enter = el => el.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
          bi.value = '';
          const passed = enter(bi);
          ci.value = 'wrong';
          enter(ci);
          ci.value = '';
          enter(ci);
          const allNo = () => {   // 页面上每个 .kt-answer 所在的格子都要红；一个答案都没有也算不过
            const as = [...tablesStage.querySelectorAll('.kt-answer')];
            return as.length > 0 && as.every(a => a.closest('.kt-cell')?.classList.contains('is-no'));
          };
          const bbox = bi.closest('.kt-cell'), cbox = ci.closest('.kt-cell'), bat = kanaAttempts.get(bid), cat = kanaAttempts.get(cid);
          const liveB = bslot.innerHTML, liveC = cslot.innerHTML, liveAll = allNo();
          const liveOk = !!bbox?.querySelector('.kt-answer') && bbox.classList.contains('is-no') && !!cbox?.querySelector('.kt-answer') && cbox.classList.contains('is-no');
          renderKanaTable();
          const againB = slots()[bAt]?.innerHTML, againC = slots()[cAt]?.innerHTML, againAll = allNo();
          ck('kana-blank-enter', !passed && liveOk && kanaAttempts.size === n0 + 2 && bat?.checked === true && bat.value === '' && !bat.ok &&
            cat?.checked === true && cat.value === '' && !cat.ok && liveAll && againAll && liveB === againB && liveC === againC,
            `拦下=${!passed} 现场=${liveOk} 记录=${n0}→${kanaAttempts.size} ${JSON.stringify(bat)} ${JSON.stringify(cat)} 现场全红=${liveAll} 重画全红=${againAll} ‖ ${liveB} ‖ ${againB} ‖ ${liveC} ‖ ${againC}`);
          kanaAttempts = new Map();   // 收拾干净：后面的检查照原来的样子从一张没答过的表开始
          renderKanaTable();
        } else ck('kana-blank-enter', false, '没有输入格');
      }
      const ki = tablesStage.querySelector('.kt-input');
      if (ki) {
        const cell = Core.KANA_CELLS.find(c => c.id === ki.dataset.kinput);
        ki.value = cell.romaji[0];
        ki.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
        const wrong = tablesStage.querySelector('.kt-input');
        if (wrong) {
          wrong.value = 'wrong';
          wrong.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
        }
        const kp = kanaProgress();
        ck('kana-grade', !!tablesStage.querySelector('.kt-confirm') && !!tablesStage.querySelector('.kt-answer') && kp.correct === 1, JSON.stringify(kp));
        if (wrong) {   // 答错的那一格：组字时的回车不判；再改对，红色答案拿掉，和重画出来的一样（2026-12-05 加）
          const wid = wrong.dataset.kinput, wcell = Core.KANA_CELLS.find(c => c.id === wid), slot = wrong.closest('.kt-slot');
          const slotAt = [...tablesStage.querySelectorAll('.kt-slot')].indexOf(slot);
          const ime = new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true});
          Object.defineProperty(ime, 'keyCode', {get: () => 229});
          wrong.value = wcell.romaji[0];
          wrong.dispatchEvent(ime);
          ck('kana-ime-enter', wrong.isConnected && kanaAttempts.get(wid)?.value === 'wrong', JSON.stringify(kanaAttempts.get(wid)));
          wrong.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
          const live = slot.innerHTML;
          renderKanaTable();
          const again = tablesStage.querySelectorAll('.kt-slot')[slotAt]?.innerHTML;
          ck('kana-right-after-wrong', !slot.querySelector('.kt-answer') && !!slot.querySelector('.kt-confirm') && live === again, `${live} ‖ ${again}`);
        }
      } else ck('kana-grade', false, '没有输入格');
      click($('ktRenew'));
      ck('kana-renew', kanaAttempts.size === 0 && kanaSelected.size > 0);
      const kanaAfter = (await (await fetch('/api/state')).json()).log.length;
      ck('kana-no-record', before === kanaAfter && memNow() === memBefore, `${before}→${kanaAfter} ${memBefore}→${memNow()}`);
      if (savedKana === null) localStorage.removeItem(pKey('kanaTableOptions'));
      else localStorage.setItem(pKey('kanaTableOptions'), savedKana);
      kanaOptions = getKanaOptions();
      out.kana = {before, after: kanaAfter, cells: Core.KANA_CELLS.length};
      click(back);
      await tick(OUT_MS + 60);
      ck('kana-back-list', view === 'tables' && tablesPage === 'list', `${view} ${tablesPage}`);
      click(back);
      await tick(OUT_MS + 60);
      ck('kana-back-map', view === 'map' && shown === 'map', `${view} ${shown}`);
      click(back);
      await tick(OUT_MS + 60);
      ck('kana-home', view === 'home' && shown === 'home', `${view} ${shown}`);
    }
    ck('sync-hidden', !syncSt && !syncBox.getClientRects().length && !syncLine.offsetHeight, `${syncBox.getClientRects().length} ${JSON.stringify(syncSt)}`);   // 测试进度里没有 sync.json：同步那一行实际上没显示出来
    const curLi = () => phasesEl.querySelector('li.cur');
    const curText = () => (curLi() ? curLi().textContent : '');
    const barList = () => [...phasesEl.children].map(li => li.firstChild ? li.firstChild.textContent : '').join(',');
    const tNums = () => [...tCard.querySelectorAll('.t-num .n')].map(b => b.textContent);
    // 从主界面点一个入口：启动画面出来，底下已经换成做题页；按一个数字键跳过，这一下不算作答
    out.skip = [];
    const startVia = async (btn, title) => {
      click(btn); await tick(260);
      const under = launching && !launchEl.hidden && view === 'play' && !VIEWS.play.hidden && (!title || lTitle.textContent === title);
      const n0 = log.length; press('1');
      out.skip.push(under && !launching && launchEl.hidden && log.length === n0 ? true : `${under}|${launching}|${view}|${lTitle.textContent}|${log.length - n0}`);
      await tick(60);
    };
    const toHome = async btn => {
      click(btn);
      if (!f1a.homeGap && !RM && view === 'home' && shown !== 'home') {   // 换屏那 160 毫秒（主界面还没露出来）：回车不开始下一组
        f1a.homeGap = true;
        const gapFrom = shown, ev = pressKey('Enter');
        await tick(OUT_MS + 60);
        ck1a('home-gap-keys', ev.defaultPrevented && !launching && view === 'home' && shown === 'home', `从 ${gapFrom} 回来 dp=${ev.defaultPrevented} launching=${launching} view=${view} shown=${shown}`);
      }
      await tick(OUT_MS + 60); ck(`home-after-${mode}`, shown === 'home' && view === 'home' && mode === 'day', shown); };
    // 回主界面时连续天数先显示旧的，再当面加一（只在第一次回来时会变）
    let streakChecked = false;
    const checkStreak = async () => {
      if (streakChecked) return;
      streakChecked = true;
      ck('streak-old', hStreak.textContent === '0', hStreak.textContent);
      await tick(1100);
      ck('streak-roll', hStreak.textContent === String(Core.streak(log, today)) && dStreak.textContent === '+1' && !dStreak.hidden, hStreak.textContent + dStreak.textContent);
    };

    // 主界面
    await tick(50);
    ck('home', shown === 'home' && !VIEWS.home.hidden && back.hidden && !foot.hidden && goTxt.textContent === '开始' && !go.disabled, `${shown} ${goTxt.textContent}`);
    {   // 补修二第 1 条：主界面上（焦点不在按钮上）带修饰键的回车、空格不开始今天的课表，也不拦
      f2.home = true;
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      const n0 = log.length, evs = modKeys();
      await tick(60);
      ck2('home-mod-keys', !launching && view === 'home' && shown === 'home' && log.length === n0 && evs.every(ev => !ev.defaultPrevented),
        `launching=${launching} view=${view} 拦了 ${evs.filter(ev => ev.defaultPrevented).length}/${evs.length}`);
    }
    {
      const q = queueOf(daySess), fresh = daySess.phases.filter(p => p.key !== 'review' && p.key !== 'rescue').reduce((k, p) => k + p.queue.length, 0);
      ck('home-nums', tNums().join() === [fresh, q.length - fresh, Core.minutesFor(q)].join(), tNums().join());
      ck('home-chips', tCard.querySelectorAll('.chip').length === dayPlan.phases.length);
      ck('home-custom-off', focusOn() ? !eCustom.disabled : eCustom.disabled, $('eCustomA').textContent);   // 测试进度是空的：专注范围开着时可进，关着时还没有学过的题
      ck('home-no-split', !tCard.querySelector('.t-prog') && !tCard.textContent.includes('还剩'));   // 没做时的数照旧
    }
    // 今天能做多少分钟：主界面那一块底下一行五个按钮，排成一行、一样宽，默认「全部」；不横向溢出
    {
      const bs = $$('[data-m]', hTimeList), rs = bs.map(b => b.getBoundingClientRect());
      ck('home-time', !hTime.hidden && hTime.getClientRects().length > 0 && bs.map(b => b.textContent).join() === '15,30,45,60,全部' && dayMin === 0 &&
        bs.every(b => b.getAttribute('aria-pressed') === String(b.dataset.m === '0')) && rs.every(r => r.width > 0 && Math.abs(r.top - rs[0].top) < 1 && Math.abs(r.width - rs[0].width) < 1) &&
        document.documentElement.scrollWidth <= innerWidth + 1, `${hTime.hidden} ${bs.map(b => b.textContent).join()} ${rs.map(r => Math.round(r.top)).join()}`);
    }
    // 建议先回顾：测试进度上没有够格的知识点，这一块不出现。再拿一份造出来的记录（四个文法知识点、一个单词知识点，六天里每次都错）
    // 看它挑出来的：只有文法、最多三个、理由只有第一句；画出来三行，点一行进那一页学习页，返回回到主界面
    ck('home-weak-none', hWeak.hidden && !weakList(log).length, `${hWeak.hidden} ${weakList(log).length}`);
    {
      const first = pid => content.items.filter(i => i.points[0] === pid);
      const gp = [...new Set(content.items.filter(i => i.skill === 'grammar').map(i => i.points[0]))].filter(pid => first(pid).length >= 2).slice(0, 4);
      const vp = content.items.find(i => i.skill === 'vocab').points[0];
      const old = [...new Set(content.items.filter(i => i.skill === 'grammar').map(i => i.points[0]))].filter(pid => first(pid).length >= 2 && !gp.includes(pid))[0];
      const fake = []; let t = Date.now() - 40 * 864e5;
      const put = (pid, k, ok) => { for (const it of first(pid).slice(0, 2)) fake.push({t: t++, d: Core.addDays(today, -k), item: it.id, ok, ans: ok ? it.answer : 'x', ms: 3000}); };
      for (let k = 30; k >= 25; k--) put(old, k, false);   // 早先全错
      for (let k = 6; k >= 1; k--) put(old, k, true);      // 近 7 天全对：理由第一句是「全对」，不该列出来
      for (const pid of gp.concat([vp])) for (let k = 6; k >= 1; k--) put(pid, k, k === 6 || k === 3);   // 对、错、错、对、错、错：答对过又错，理由有两句
      const wl = weakList(fake), all = Core.weakness(content.items, fake, today, cfg.engine), wOf = id => all.find(w => w.id === id);
      out.weakHome = wl.map(w => `${w.id}:${w.why}`);
      out.weakOld = old && wOf(old) ? `${wOf(old).status} ${wOf(old).parts[0]}` : '';
      ck('weak-list', gp.length === 4 && !!old && wl.length === 3 && wl.every(w => gp.includes(w.id) && w.name === pointById.get(w.id).name) &&
        wl.every(w => w.why === wOf(w.id).parts[0] && wOf(w.id).parts.length > 1 && /里错/.test(w.why) && !/，/.test(w.why)) && !wl.some(w => w.id === old || w.id === vp), JSON.stringify(out.weakHome) + ' ' + out.weakOld);
      paintWeak(wl);
      const rows = $$('.hw', hWeakList);
      ck('weak-shown', !hWeak.hidden && hWeak.getClientRects().length > 0 && rows.length === 3 && rows.every((b, k) => b.textContent.includes(wl[k].name) && b.textContent.includes(wl[k].why)) &&
        document.documentElement.scrollWidth <= innerWidth + 1, rows.length);
      click(rows[0]); await tick(OUT_MS + 60);
      ck('weak-learn', view === 'learn' && !!learnTop() && learnTop().kind === 'p' && learnTop().id === wl[0].id, `${view} ${learnTop() && learnTop().id}`);
      click(back); await tick(OUT_MS + 120);
      ck('weak-back', view === 'home' && shown === 'home' && hWeak.hidden && !hTime.hidden, `${view} ${hWeak.hidden}`);
    }
    // 看得见的进步（甲 + 丙）：主界面顶条三个数和 Core.progress 一致、不挡确认键；点进「我的进步」核对三块内容、Esc 回主界面后照常开始今天的课表
    const checkStrip = tag => {
      const p = Core.progress(content.items, log, today, {engine: cfg.engine}), tw = p.thisWeek;
      const items3 = [...pStrip.children];
      const freshV = items3[0] && items3[0].querySelector('.v') ? items3[0].querySelector('.v').textContent : '';
      const cameV = items3[1] && items3[1].querySelector('.v') ? items3[1].querySelector('.v').textContent : '';
      const dotsAll = pStrip.querySelectorAll('.pstrip-dot').length, dotsOn = pStrip.querySelectorAll('.pstrip-dot.on').length;
      const cbOk = tw.comebacks > 0
        ? (items3[2] && items3[2].querySelector('.v') && items3[2].querySelector('.v').textContent === String(tw.comebacks))
        : (items3[2] && items3[2].textContent.includes('本周还没有'));
      const sr = pStrip.getBoundingClientRect(), gr = go.getBoundingClientRect();
      const noHit = sr.bottom <= gr.top || sr.top >= gr.bottom || sr.right <= gr.left || sr.left >= gr.right;
      ck(tag, !pStrip.hidden && pStrip.tagName === 'BUTTON' && !pStrip.hasAttribute('data-v') && !pStrip.querySelector('[data-v]') &&
        freshV === String(tw.todayFresh) && cameV === String(tw.cameDays) && dotsAll === 7 && dotsOn === tw.cameDays && cbOk &&
        noHit && document.documentElement.scrollWidth <= innerWidth + 1,
        JSON.stringify({freshV, cameV, dotsAll, dotsOn, tw: {f: tw.todayFresh, c: tw.cameDays, cb: tw.comebacks}, noHit}));
    };
    checkStrip('prog-strip-init');
    {
      click(pStrip); await tick(OUT_MS + 60);
      const stepLabels = [...wordFunnel.querySelectorAll('.f-step .k')].map(el => el.textContent).join('|');
      const placedLabel = wordPlaced.querySelector('.f-step .k') ? wordPlaced.querySelector('.f-step .k').textContent : '';
      ck('prog-view', view === 'progress' && shown === 'progress' && !VIEWS.progress.hidden && !back.hidden && foot.hidden &&
        !VIEWS.progress.querySelector('[data-v]') && document.activeElement !== pStrip &&
        stepLabels === '见过|隔天还答对过|隔三天以上还答对过|隔一周以上还答对过' && placedLabel === '摸底时本来就认得' &&
        gramCards.children.length === 4 && wkChart.textContent.trim().length > 0 &&
        document.documentElement.scrollWidth <= innerWidth + 1, `${view} ${stepLabels} ${placedLabel}`);
      backBoxes.progress = box(back);
      press('Escape'); await tick(OUT_MS + 60);
      ck('prog-back', view === 'home' && shown === 'home' && !VIEWS.home.hidden && back.hidden && !foot.hidden && !go.disabled, `${view} ${shown}`);
    }
    goBoxes.home = box(go);
    // 先做一组摸底（摸底开着时）：只出摸底题、不重问、记录带 place，今天课表的进度不动
    out.place = 'off';
    if (Core.placeOn(cfg.engine) && !Core.placePerDayOf(cfg.engine)) {
      const day0 = dayNow(), left0 = placeLeft();
      if (ePlace.hidden || !$('ePlaceA').textContent.includes(String(left0))) throw new Error('主界面没有摸底入口，或者没写还剩几个词');
      await startVia(ePlace, '摸底');
      const total = plan.total;
      if (mode !== 'place' || barList() !== '摸底,结算' || nTotal.textContent !== String(total)) throw new Error(`做摸底时阶段条或顶上的进度不是这一组的：${barList()}`);
      ck('place-hue', VIEWS.play.style.getPropertyValue('--pc') === HUE.place[0]);
      backBoxes.play = box(back);
      const g = await runGroup('place', true);
      await tick(150);   // 等顶上的数字滚完
      const sumShown = !sumEl.hidden && !toHomeBtn.hidden && qText.textContent === '这一组摸底做完了';
      ck('place-no-endprog', endProg.hidden && !qBox.classList.contains('has-prog'));
      out.place = {total, asked: g.seen.length, distinct: new Set(g.seen).size, recs: g.recs.length,
        fields: g.recs.every(r => r.place === 1 && r.drill === undefined), firstWrong: g.recs[0] && g.recs[0].ok === false,
        known: sess.known, unknown: sess.unknown, left: placeLeft(), left0, sumShown, top: vDone.textContent};
      let next = null;
      if (!moreBtn.hidden) { await startVia(moreBtn, '摸底'); next = cur && cur.item.id; }   // 「再来一组」换成下一组
      out.place.nextNew = !!next && !g.seen.includes(next);
      await toHome(back);   // 做到一半从左上角回去
      await checkStreak();
      out.place.dayKept = mode === 'day' && dayNow() === day0; if (!out.place.dayKept) out.place.dayDiff = [day0, dayNow(), mode];
      out.place.ok = total > 0 && out.place.asked === total && out.place.distinct === total && out.place.recs === total && out.place.fields && out.place.firstWrong &&
        out.place.known === total - 1 && out.place.unknown === 1 && out.place.left === left0 - total && sumShown && out.place.top === `${total}/${total}` &&
        out.place.nextNew === (left0 > total) && out.place.dayKept;
    } else if (Core.placePerDayOf(cfg.engine) > 0) {
      ck('placeday-eplace-hidden-init', ePlace.hidden && placeLeft() === 0, `${ePlace.hidden} ${placeLeft()}`);
    }
    // 今天的课表：一键开始，启动画面跳过以后放开局横幅
    await startVia(tCard, '今天的课表');
    ck('open-banner', bAnims.length > 0 && bTitle.textContent === '开局', bTitle.textContent);
    {
      const ph = sess.phases[sess.cur];
      ck('bar-start', curText() === `${ph.name}0/${ph.total}` && !qNo.textContent.includes('/') && VIEWS.play.style.getPropertyValue('--pc') === HUE[ph.key][0], curText());
    }
    {   // 还没有上一题时按 R：不离开做题页、不拦截默认行为
      prevKeyDone.none = true;
      const evNone = pressKey('r'); await tick(OUT_MS + 60);
      ck('prev-key-none', !prevRec && vPrev.hidden && !evNone.defaultPrevented && view === 'play' && shown === 'play', `${view} ${!!prevRec} ${vPrev.hidden} ${evNone.defaultPrevented}`);
    }
    backBoxes.play = backBoxes.play || box(back);
    // 做到第 6 题时回主界面再回来：进度不丢，主界面写着做到一半，加练和自选练习这时不给
    let midDone = false, phaseChecked = false, lastCur = sess.cur;
    const midway = async () => {
      midDone = true;
      const before = dayNow();
      await toHome(back);
      await checkStreak();
      ck('half-home', dayState() === 'half' && goTxt.textContent === '继续' && tCard.textContent.includes('做到一半') && eDrill.hidden && (focusOn() ? !eCustom.disabled : eCustom.disabled) && dayNow() === before, goTxt.textContent);
      if (focusOn() && focusScopeReady()) {   // 1b 第 8 条甲：课表做到一半、上次存的是弱项：那一格写点进去真正会进的专注范围，不写「上次 弱项…」
        const keepSel = {...sel}, keepSaved = selSaved;
        sel.scope = 'weak'; selSaved = true; renderHome();
        const a = $('eCustomA').textContent, want = selText({...sel, scope: 'focus'});
        sel = keepSel; selSaved = keepSaved; renderHome();
        ck1b('custom-half-text', a === want && !a.startsWith('上次'), `写的「${a}」，该是「${want}」`);
        f1b.halfText = true;
      } else f1b.halfText = true;
      {   // 做到一半时的数：复习和新题分开写（没有题的那一类不写），各还剩几题；底下一条整份的进度
        const isRv = p => p.key === 'review' || p.key === 'rescue';
        const rv = daySess.phases.filter(isRv), nw = daySess.phases.filter(p => !isRv(p));
        const sum = (ps, f) => ps.reduce((k, p) => k + p[f], 0), q = queueOf(daySess);
        const want = [].concat(sum(rv, 'total') ? [String(sum(rv, 'total') - sum(rv, 'cleared'))] : [], sum(nw, 'total') ? [String(sum(nw, 'total') - sum(nw, 'cleared'))] : [], [String(Core.minutesFor(q))]);
        const bar = tCard.querySelector('.t-prog');
        ck('half-split', tNums().join() === want.join() && tCard.textContent.includes('新题还剩') && tCard.textContent.includes(`做完 ${sum(nw, 'cleared')}`) && !!bar &&
          bar.querySelector('.read').textContent === `${daySess.cleared}/${daySess.total}` && bar.querySelector('i').style.getPropertyValue('--p') === (daySess.cleared / daySess.total).toFixed(3) &&
          document.documentElement.scrollWidth <= innerWidth + 1, `${tNums().join()} / ${want.join()}`);
        ck('half-time', !hTime.hidden);
      }
      await startVia(go, '今天的课表');
      ck('half-back', mode === 'day' && !!cur && dayNow() === before);
    };
    // 换阶段的三个时刻：先只有名字，再伸长写「共 N 题」，再缩回成进度
    const checkPhase = async () => {
      phaseChecked = true;
      const ph = sess.phases[sess.cur];
      const a = curText(); await tick(520); const b = curText(); await tick(900); const c = curText();
      out.phaseFlex = [a, b, c];
      const prog = `${ph.name}${ph.cleared}/${ph.total}`;   // 减少动画时三步都在当下做完，直接是进度
      ck('phase-flex', a === ph.name && b === (RM ? prog : `${ph.name}共 ${ph.total} 题`) && c === prog &&
        VIEWS.play.style.getPropertyValue('--pc') === (HUE[ph.key] || [''])[0], out.phaseFlex.join('|'));
    };
    // 字幕条上的上一题：答对一题、换到下一题以后出现；台词来了先让，念完换回来；点一下进那一题的学习页（那一题置顶），返回回到原来那道题
    let prevChecked = false;
    out.clicks = {};
    const waitPrev = async () => { for (let i = 0; i < 120 && vPrev.hidden; i++) await tick(100); };
    const checkPrev = async () => {
      prevChecked = true;
      const want = lastAns, curId = cur.item.id, day0 = dayNow(), it = itemById.get(want.id);
      await waitPrev();
      const pg = pageOf(it), pgName = pg.kind === 'w' ? pg.id : pointById.get(pg.id).name;
      ck('prev-shown', !vPrev.hidden && vLines.hidden && prevRec === want && vPrev.textContent.includes(it.answer) && vPrev.textContent.includes(`学「${pgName}」`), vPrev.textContent.slice(0, 60));
      say('テストです', '测试'); ck('prev-yields', vPrev.hidden && !vLines.hidden && vJa.textContent === 'テストです');
      await waitPrev(); ck('prev-back', !vPrev.hidden && vJa.textContent === '');
      click(vPrev); await tick(OUT_MS + 60);
      const pin = $('lPin');
      const top = learnTop();
      ck('prev-learn', view === 'learn' && shown === 'learn' && !!pin && pin.dataset.item === want.id && !learnEl.querySelector(`.ex[data-item="${CSS.escape(want.id)}"]`) &&
        top.kind === pg.kind && top.id === pg.id && learnEl.querySelector('h1').textContent === pgName, `${view} ${pin && pin.dataset.item} ${top && top.kind}:${top && top.id}`);
      out.prevPage = pg.kind;
      out.clicks.play = 1;
      backBoxes.learn = box(back); goBoxes.learn = box(go);
      ck('prev-prac-off', !foot.hidden && go.disabled && !goWhy.hidden && goWhy.textContent === '先做完今天的课表', `${go.disabled} ${goWhy.textContent}`);
      {   // 看着学习页：焦点不在做题页里；按数字键、回车、空格都不会答到藏着的题
        const a = document.activeElement, n0 = log.length;
        ck('learn-focus', !a || a === document.body || !VIEWS.play.contains(a), a && a.id);
        for (const k of ['1', '2', 'Enter', ' ']) press(k);
        await tick(60);
        click(go); await tick(60);   // 灰着的确认键点了也没反应
        ck('learn-keys', log.length === n0 && view === 'learn' && cur && cur.item.id === curId && !locked && !launching, `${log.length - n0} ${view}`);
      }
      click(back); await tick(OUT_MS + 120);
      ck('prev-return', view === 'play' && shown === 'play' && !!cur && cur.item.id === curId && !locked && dayNow() === day0 && !vPrev.hidden, `${view} ${cur && cur.item.id}`);
      // 回来以后作答的地方还看得见：选项一个个都在，或者输入框在（2026-11-14 他在手机上发现：从学习页返回，选项全没了）
      ck('return-shown', !!cur && (cur.item.type === 'choice' ? $$('.opt').length > 0 && $$('.opt').every(b => b.offsetHeight > 0) : inForm.offsetHeight > 0), cur && cur.item.type);
      // 回来以后的焦点（2026-12-07 CYR-58 起分两支）：有实体键盘的设备光标不在输入框（按 Enter 才进）；触摸设备照旧回到输入框
      if (cur && cur.item.type === 'input') { ckK('return-focus', hasKbd() ? document.activeElement !== inBox : document.activeElement === inBox, `kbd=${hasKbd()} active=${document.activeElement && document.activeElement.id}`); out.returnFocus = 'input'; }
      else out.returnFocus = cur ? cur.item.type : '';
      {   // 做题页按 R 回看上一题、学习页再按 R 返回；修饰键、连发、组字中、台词遮住上一题条时都不触发
        prevKeyDone.main = true;
        const n0 = log.length, p0 = pickRecs.length, q0 = pending.length;
        const rCap = vPrev.querySelector('.kbd'), pCap = playBtn.querySelector('.kbd');
        const capsOk = !!rCap && rCap.textContent === 'R' && !!pCap && pCap.textContent === 'P';
        say('テストです', '测试');
        const evSub = pressKey('r'); await tick(40);
        const subIgnored = vPrev.hidden && !evSub.defaultPrevented && view === 'play';
        await waitPrev();
        const igEvs = [
          pressKey('r', {ctrlKey: true}),
          pressKey('r', {metaKey: true}),
          pressKey('r', {altKey: true}),
          pressKey('r', {repeat: true}),
          pressKey('r', {isComposing: true}),
          pressKey('r', {keyCode: 229}),
        ];
        await tick(40);
        const modIgnored = igEvs.every(ev => !ev.defaultPrevented) && view === 'play' && shown === 'play';
        const evIn = pressKey('r'); await tick(OUT_MS + 60);
        const pinK = $('lPin'), topK = learnTop();
        const rLearn = evIn.defaultPrevented && view === 'learn' && shown === 'learn' && !!pinK && pinK.dataset.item === want.id &&
          !!topK && topK.kind === pg.kind && topK.id === pg.id && learnEl.querySelector('h1').textContent === pgName;
        let rBack = false;
        if (view === 'learn') {
          const evOut = pressKey('r'); await tick(OUT_MS + 120);
          rBack = evOut.defaultPrevented && view === 'play' && shown === 'play' && !!cur && cur.item.id === curId && !locked &&
            (cur.item.type === 'choice' ? $$('.opt').length > 0 && $$('.opt').every(b => b.offsetHeight > 0) : inForm.offsetHeight > 0) &&
            log.length === n0 && pickRecs.length === p0 && pending.length === q0;
          if (view === 'learn') { click(back); await tick(OUT_MS + 120); }
        }
        let upperOk = false;
        if (view === 'play' && !vPrev.hidden) {
          const evUpIn = pressKey('R'); await tick(OUT_MS + 60);
          const upIn = evUpIn.defaultPrevented && view === 'learn' && shown === 'learn';
          if (view === 'learn') {
            const evUpOut = pressKey('R'); await tick(OUT_MS + 120);
            upperOk = upIn && evUpOut.defaultPrevented && view === 'play' && shown === 'play';
            if (view === 'learn') { click(back); await tick(OUT_MS + 120); }
          }
        }
        ck('prev-key', capsOk && subIgnored && modIgnored && rLearn && rBack && upperOk,
          `caps=${capsOk} sub=${subIgnored} mod=${modIgnored} in=${rLearn} back=${rBack} upper=${upperOk}`);
      }
    };
    // 没答的输入题：去一趟学习页再回来，这一题重新计时，没有多存记录；焦点：触摸设备回到输入框（直接打字就能答），
    // 有实体键盘的设备不回输入框（2026-12-07 CYR-58：按 Enter 才进）
    let inputBack = false, inputPoked = '';   // inputPoked：哪一道没答的输入题被自检自己点进过输入框（那一道不再拿来查「露出来时光标不在框里」）
    const checkInputBack = async () => {
      inputBack = true;
      const id = cur.item.id, n0 = log.length;
      inputPoked = id;
      {   // 焦点在输入题输入框里按 r、或组字中按 r：不离开做题页，不拦截默认输入
        prevKeyDone.input = true;
        inBox.focus();
        const evType = pressKey('r', {}, inBox);
        const evComp = pressKey('r', {isComposing: true}, inBox);
        const ev229 = pressKey('r', {keyCode: 229}, inBox);
        inBox.dispatchEvent(new Event('compositionstart'));
        const evMid = pressKey('r');
        inBox.dispatchEvent(new Event('compositionend'));
        await tick(40);
        ck('prev-key-input', !evType.defaultPrevented && !evComp.defaultPrevented && !ev229.defaultPrevented && !evMid.defaultPrevented &&
          view === 'play' && shown === 'play' && cur && cur.item.id === id && document.activeElement === inBox,
          `view=${view} dp=${evType.defaultPrevented}/${evComp.defaultPrevented}/${ev229.defaultPrevented}/${evMid.defaultPrevented}`);
      }
      click(vPrev); await tick(OUT_MS + 60);
      const away = view === 'learn' && document.activeElement !== inBox;
      const t0 = Date.now(); await tick(30);
      click(back); await tick(OUT_MS + 120);
      const focusOk = hasKbd() ? document.activeElement !== inBox : document.activeElement === inBox;
      ckK('input-back', away && view === 'play' && cur && cur.item.id === id && !locked && focusOk && cur.shownAt >= t0 && log.length === n0,
        `${away} ${view} kbd=${hasKbd()} ${document.activeElement && document.activeElement.id}`);
      out.returnFocus = 'input';
    };
    // 输入题答完以后焦点还在只读的 inBox 上：按 R 进上一题学习页、再按 R 返回原题且记录不多；组字和修饰键不触发；按 Enter/空格/数字不被全局拦截、走表单提交只进一题
    const checkReadonlyKey = async () => {
      prevKeyDone.readonly = true;
      await waitPrev();
      const id = cur.item.id;
      const want = prevRec;
      const nextIt = sess.phases[sess.cur] && sess.phases[sess.cur].queue[0];
      const nextId = nextIt ? nextIt.id : '';
      const n0 = log.length;
      const p0 = pickRecs.length;
      const q0 = pending.length;
      const focus0 = document.activeElement === inBox && inBox.readOnly && locked && !vPrev.hidden && !!want;
      const evComp = pressKey('r', {isComposing: true}, inBox);
      const ev229 = pressKey('r', {keyCode: 229}, inBox);
      const evCtrl = pressKey('r', {ctrlKey: true}, inBox);
      const evRep = pressKey('r', {repeat: true}, inBox);
      inBox.dispatchEvent(new Event('compositionstart'));
      const evMid = pressKey('r', {}, inBox);
      inBox.dispatchEvent(new Event('compositionend'));
      await tick(40);
      const compIgnored = !evComp.defaultPrevented && !ev229.defaultPrevented && !evCtrl.defaultPrevented && !evRep.defaultPrevented && !evMid.defaultPrevented &&
        view === 'play' && shown === 'play' && !!cur && cur.item.id === id;
      const evIn = pressKey('r', {}, inBox);
      await tick(OUT_MS + 60);
      const pin = $('lPin');
      const rLearn = evIn.defaultPrevented && view === 'learn' && shown === 'learn' && !!pin && pin.dataset.item === want.id;
      let rBack = false;
      if (view === 'learn') {
        const evOut = pressKey('r');
        await tick(OUT_MS + 120);
        rBack = evOut.defaultPrevented && view === 'play' && shown === 'play' && !!cur && cur.item.id === id && locked && inBox.readOnly &&
          log.length === n0 && pickRecs.length === p0 && pending.length === q0;
        if (view === 'learn') { click(back); await tick(OUT_MS + 120); }
      }
      // 进学习页时 blur 过输入框，这里把焦点放回只读 inBox 再验证 Enter/空格/数字键不被全局拦截
      inBox.focus();
      const curBeforeEnter = window.__cur();
      const evEnter = pressKey('Enter', {}, inBox);
      const evSpace = pressKey(' ', {}, inBox);
      const evDigit = pressKey('1', {}, inBox);
      await tick(40);
      const curAfterKey = window.__cur();
      const enterSame = !evEnter.defaultPrevented && !evSpace.defaultPrevented && !evDigit.defaultPrevented &&
        curBeforeEnter.id === id && curAfterKey.id === id;
      // 真实回车靠 inForm 的 submit 推进，确认只前进一题（不跳两题）
      inForm.requestSubmit();
      const curAfterSub = window.__cur();
      const advOne = !!nextId && curAfterSub.id === nextId && curAfterSub.id !== id;
      ck('prev-key-readonly', focus0 && compIgnored && rLearn && rBack && enterSame && advOne,
        `focus0=${focus0} comp=${compIgnored} in=${rLearn} back=${rBack} enterSame=${enterSame} advOne=${advOne} id=${id}->${curAfterSub.id}/${nextId}`);
    };
    // 紧接着的下一道未答输入题：输入框恢复可打字，按 r 不拦截、不离开做题页
    const checkReadonlyEdit = async () => {
      prevKeyDone.readonlyEdit = true;
      const id = cur.item.id;
      inputPoked = id;
      inBox.focus();
      const evEdit = pressKey('r', {}, inBox);
      await tick(40);
      ck('prev-key-readonly-edit', !inBox.readOnly && !evEdit.defaultPrevented && view === 'play' && shown === 'play' &&
        !!cur && cur.item.id === id && document.activeElement === inBox,
        `ro=${inBox.readOnly} dp=${evEdit.defaultPrevented} view=${view} id=${cur && cur.item.id}`);
    };
    // 听写题答完后焦点在只读 inBox 上：按 P/p 再听一次，组字和修饰键不触发，记录不多
    const checkReadonlyListen = () => {
      prevKeyDone.readonlyListen = true;
      const id = cur.item.id;
      const plays0 = cur.plays;
      const n0 = log.length;
      const p0 = pickRecs.length;
      const q0 = pending.length;
      const focus0 = document.activeElement === inBox && inBox.readOnly;
      const igP = [
        pressKey('p', {isComposing: true}, inBox),
        pressKey('p', {keyCode: 229}, inBox),
        pressKey('p', {ctrlKey: true}, inBox),
        pressKey('p', {repeat: true}, inBox),
      ];
      const pIgn = igP.every(ev => !ev.defaultPrevented) && cur.plays === plays0;
      delete document.body.dataset.heard;
      const evP = pressKey('p', {}, inBox);
      const pPlay = evP.defaultPrevented && cur.plays === plays0 + 1 && document.body.dataset.heard === cur.item.audio;
      delete document.body.dataset.heard;
      const evPUp = pressKey('P', {}, inBox);
      const pUp = evPUp.defaultPrevented && cur.plays === plays0 + 2 && document.body.dataset.heard === cur.item.audio;
      const memSame = log.length === n0 && pickRecs.length === p0 && pending.length === q0 && !!cur && cur.item.id === id;
      ck('prev-key-readonly-listen', focus0 && pIgn && pPlay && pUp && memSame,
        `focus0=${focus0} pIgn=${pIgn} pPlay=${pPlay} pUp=${pUp} mem=${memSame} plays=${plays0}/${cur.plays}`);
      // S 和 P 认的条件一样（2026-12-07 CYR-62）：答完、焦点还在只读的框里，S 放慢速（slow、plays 各加 1），不存东西
      slowDone.readonly = true;
      const plays1 = cur.plays, slow1 = cur.slow;
      delete document.body.dataset.heard;
      const evS = pressKey('s', {}, inBox);
      const sOk = document.activeElement === inBox && inBox.readOnly && evS.defaultPrevented && cur.slow === slow1 + 1 && cur.plays === plays1 + 1 &&
        document.body.dataset.heard === cur.item.audio && log.length === n0 && pickRecs.length === p0 && pending.length === q0 && cur.item.id === id;
      ckK('key-s-readonly', sOk, `dp=${evS.defaultPrevented} plays=${plays1}->${cur.plays} slow=${slow1}->${cur.slow} recs=${log.length - n0}`);
    };
    // 听力题：按 R 进上一题学习页（不重放，plays 不变），返回后再按 P 再听一次（plays 加 1）
    const checkListenKey = async () => {
      prevKeyDone.listen = true;
      await tick(400);   // 等进题时自动播放那一次跑完
      const want = prevRec, curId = cur.item.id, plays0 = cur.plays, n0 = log.length, p0 = pickRecs.length, q0 = pending.length;
      const evR = pressKey('r'); await tick(OUT_MS + 60);
      const rLearn = evR.defaultPrevented && view === 'learn' && shown === 'learn' && !!$('lPin') && $('lPin').dataset.item === want.id && cur && cur.plays === plays0;
      let rBack = false;
      if (view === 'learn') {
        const evOut = pressKey('r'); await tick(OUT_MS + 120); await tick(450);   // 返回后 armQ 自动播一次，等它落定
        rBack = evOut.defaultPrevented && view === 'play' && shown === 'play' && !!cur && cur.item.id === curId && !locked && cur.plays === plays0 + 1;
        if (view === 'learn') { click(back); await tick(OUT_MS + 120); await tick(450); }
      }
      const plays1 = cur.plays;
      delete document.body.dataset.heard;
      const evP = pressKey('p');
      const pPlay = evP.defaultPrevented && cur.plays === plays1 + 1 && document.body.dataset.heard === cur.item.audio;
      const igP = [
        pressKey('p', {ctrlKey: true}),
        pressKey('p', {metaKey: true}),
        pressKey('p', {altKey: true}),
        pressKey('p', {repeat: true}),
        pressKey('p', {isComposing: true}),
        pressKey('p', {keyCode: 229}),
      ];
      const pIgnored = igP.every(ev => !ev.defaultPrevented) && cur.plays === plays1 + 1;
      const memSame = log.length === n0 && pickRecs.length === p0 && pending.length === q0;
      ck('prev-key-listen', rLearn && rBack && pPlay && pIgnored && memSame,
        `rLearn=${rLearn} rBack=${rBack} pPlay=${pPlay} pIgn=${pIgnored} mem=${memSame} plays=${plays0}/${plays1}/${cur.plays}`);
    };
    // 输入题先不进输入框（2026-12-07 CYR-58）。键一律落在当时有焦点的元素上（和真的键盘一样）：光标要是还在框里，R、P 就成了打字，这几项会不过。
    // 合成的按键不会真的往框里写字，所以「框里一个字都没多」只是兜底，真正管用的是「键落在哪、做题页有没有换」。
    // 有实体键盘的设备：露出来时光标不在框里、有占位的字；R 进上一题的学习页再 R 回来，框里还是空的、光标仍不在框里、重新计时；
    // 带修饰键、自动重复、组字中的 Enter 不进框；Enter 进框，不存记录、不出「再按一次回车算不知道」；框里组字中的 Esc 不管；
    // 框里 Esc 只出框、打的字留着；再按 Esc 回主界面，再从主界面接着做。
    // 触摸设备（无界面浏览器开着触摸模拟时）：照旧自动对焦、没有占位的字。
    const atKey = (k, o) => pressKey(k, o, document.activeElement || document.body);
    let kbdInput = false, kbdListen = false;
    // S 慢速、0 不知道（2026-12-07 CYR-62）那几项真的跑到了没有：最后由 keys-s0-checked 查
    const slowDone = {choice: false, listenIn: false, readonly: false}, zeroDone = {banner: false, choice: false, input: false, typing: false};
    const escDone = {held: false};   // 按住 Esc 不放那一项（2026-12-07）
    const blurDone = {reset: false, realBlur: null};   // 光标离开输入框、空回车作废那一项（2026-12-07）；realBlur：blur 是浏览器发的（true）还是自检补发的（false）
    const checkKbdInput = async () => {
      kbdInput = true;
      const id = cur.item.id, n0 = log.length, want = prevRec, a0 = document.activeElement;
      if (!hasKbd()) {
        ckK('input-touch-focus', a0 === inBox && inBox.placeholder === '', `active=${a0 && a0.id} ph=${inBox.placeholder}`);
        return;
      }
      ckK('input-kbd-reveal', a0 !== inBox && inBox.placeholder === IN_HOLD && inBox.value === '' && !inBox.readOnly,
        `active=${a0 && (a0.id || a0.tagName)} ph=${inBox.placeholder} v=${inBox.value}`);
      const evR = atKey('r'); await tick(OUT_MS + 60);
      const pin = $('lPin');
      const rLearn = evR.defaultPrevented && view === 'learn' && shown === 'learn' && !!pin && pin.dataset.item === want.id && inBox.value === '';
      const t0 = Date.now(); await tick(30);
      if (view === 'learn') { atKey('r'); await tick(OUT_MS + 120); }
      const rBack = view === 'play' && shown === 'play' && !!cur && cur.item.id === id && !locked && document.activeElement !== inBox && inBox.value === '' &&
        cur.shownAt >= t0 && log.length === n0;
      ckK('input-kbd-r', rLearn && rBack, `in=${rLearn} back=${rBack} view=${view} active=${document.activeElement && document.activeElement.id} v=${inBox.value}`);
      const igE = [atKey('Enter', {ctrlKey: true}), atKey('Enter', {altKey: true}), atKey('Enter', {metaKey: true}), atKey('Enter', {repeat: true}),
        atKey('Enter', {isComposing: true}), atKey('Enter', {keyCode: 229})];
      await tick(20);
      const igOk = document.activeElement !== inBox && log.length === n0 && !locked && view === 'play';
      const evE = atKey('Enter'); await tick(20);
      const entered = evE.defaultPrevented && document.activeElement === inBox && log.length === n0 && !locked && dkHint.hidden && !dkArmed && view === 'play';
      ckK('input-kbd-enter', igOk && entered, `ig=${igOk}(${igE.map(e => +e.defaultPrevented).join('')}) dp=${evE.defaultPrevented} active=${document.activeElement && document.activeElement.id} recs=${log.length - n0} hint=${!dkHint.hidden}`);
      inBox.value = 'あい';
      const evC = pressKey('Escape', {isComposing: true}, inBox);
      const compKept = !evC.defaultPrevented && document.activeElement === inBox && view === 'play';
      const evX = atKey('Escape'); await tick(20);
      const out1 = evX.defaultPrevented && document.activeElement !== inBox && inBox.value === 'あい' && view === 'play' && shown === 'play' && !locked && log.length === n0;
      const evX2 = atKey('Escape'); await tick(OUT_MS + 60);
      const home = evX2.defaultPrevented && view === 'home' && shown === 'home' && log.length === n0;
      ckK('input-kbd-esc', compKept && out1 && home, `comp=${compKept} out=${out1}(v=${inBox.value}) home=${home} view=${view}`);
      if (view === 'home') await startVia(go, '今天的课表');   // 接着做（和半路回主界面那一项同一个走法）
      await tick(OUT_MS + 60);
      ckK('input-kbd-resume', view === 'play' && !!cur && !locked && log.length === n0, `${view} ${cur && cur.item.id} recs=${log.length - n0}`);
    };
    // 听力的输入题：有实体键盘时露出来光标不在框里，P 再听一次（落在有焦点的元素上），框里一个字都没多、没存记录；触摸设备照旧自动对焦
    const checkKbdListen = async () => {
      kbdListen = true;
      await tick(400);   // 等进题时自动播放那一次跑完
      const n0 = log.length, plays0 = cur.plays, a0 = document.activeElement;
      if (!hasKbd()) { ckK('input-touch-listen-focus', a0 === inBox, `active=${a0 && a0.id}`); checkListenInKeys(a0); return; }
      delete document.body.dataset.heard;
      const ev = atKey('p'); await tick(20);
      ckK('input-kbd-listen-p', a0 !== inBox && ev.defaultPrevented && cur.plays === plays0 + 1 && document.body.dataset.heard === cur.item.audio &&
        inBox.value === '' && log.length === n0 && !locked && view === 'play',
        `active=${a0 && (a0.id || a0.tagName)} dp=${ev.defaultPrevented} plays=${plays0}->${cur.plays} v=${inBox.value}`);
      checkListenInKeys(a0);
    };
    // 听力的输入题（2026-12-07 CYR-62）：光标在框里时 S、0 照旧是打字（没被拦、没出声、slow 不变、没存）；
    // 有实体键盘、光标不在框里时 S 放慢速（slow 加 1）。跑完把焦点放回原来的地方，后面照常答
    const checkListenInKeys = a0 => {
      slowDone.listenIn = true;
      const n0 = log.length, plays0 = cur.plays, slow0 = cur.slow;
      inBox.focus({preventScroll: true});
      delete document.body.dataset.heard;
      const evS = atKey('s'), ev0 = atKey('0');
      const typing = document.activeElement === inBox && !evS.defaultPrevented && !ev0.defaultPrevented && cur.plays === plays0 && cur.slow === slow0 &&
        !document.body.dataset.heard && log.length === n0 && !locked;
      let outS = true;
      if (hasKbd()) {
        inBox.blur();
        const ev = atKey('s');
        outS = document.activeElement !== inBox && ev.defaultPrevented && cur.slow === slow0 + 1 && cur.plays === plays0 + 1 && document.body.dataset.heard === cur.item.audio &&
          log.length === n0 && !locked;
      }
      if (a0 === inBox) inBox.focus({preventScroll: true}); else if (document.activeElement === inBox) inBox.blur();
      ckK('key-s0-listen-input', typing && outS,
        `typing=${typing}(dpS=${evS.defaultPrevented} dp0=${ev0.defaultPrevented}) outS=${outS} kbd=${hasKbd()} slow=${slow0}->${cur.slow} recs=${log.length - n0}`);
    };
    // 听力的选择题没答时按 S（2026-12-07 CYR-62）：等于点「慢速」——slow、plays 各加 1，念的是这道题，没选选项、没存作答；
    // 带修饰键、自动重复、组字中的不认也不拦；「慢速」停用或藏起来时不认也不拦。最后答对它，存下的 plays、slow 和按的次数对得上
    const checkSlowKey = async () => {
      slowDone.choice = true;
      await tick(400);   // 等进题时自动播放那一次跑完
      const it = cur.item, n0 = log.length, p0 = pickRecs.length, q0 = pending.length, plays0 = cur.plays, slow0 = cur.slow;
      const ig = [{ctrlKey: true}, {metaKey: true}, {altKey: true}, {repeat: true}, {isComposing: true}, {keyCode: 229}].map(o => atKey('s', o));
      slowBtn.disabled = true; const evDis = atKey('s'); slowBtn.disabled = false;
      slowBtn.hidden = true; const evHid = atKey('s'); slowBtn.hidden = false;
      const igOk = [...ig, evDis, evHid].every(ev => !ev.defaultPrevented) && cur.plays === plays0 && cur.slow === slow0;
      delete document.body.dataset.heard;
      const ev = atKey('s');
      const one = ev.defaultPrevented && cur.slow === slow0 + 1 && cur.plays === plays0 + 1 && document.body.dataset.heard === it.audio;
      delete document.body.dataset.heard;
      const evU = atKey('S');
      const two = evU.defaultPrevented && cur.slow === slow0 + 2 && cur.plays === plays0 + 2 && document.body.dataset.heard === it.audio;
      const same = !locked && !!cur && cur.item.id === it.id && log.length === n0 && pickRecs.length === p0 && pending.length === q0 && opts.querySelectorAll('.opt').length > 0 &&
        $$('.opt').every(b => !b.disabled);
      const plays1 = cur.plays, slow1 = cur.slow;
      click($$('.opt').find(b => b.dataset.v === it.answer));
      const rec = log[n0], saved = !!rec && rec.item === it.id && rec.ok === true && rec.plays === plays1 && rec.slow === slow1;
      ckK('key-s-choice', igOk && one && two && same && saved,
        `ig=${igOk}(${[...ig, evDis, evHid].map(e => +e.defaultPrevented).join('')}) one=${one} two=${two} same=${same} saved=${saved} plays=${plays0}->${plays1} slow=${slow0}->${slow1} rec=${JSON.stringify(rec)}`);
      for (let i = 0; i < 200 && cur && cur.item.id === it.id; i++) { if (!nextBtn.hidden) { click(nextBtn); break; } await tick(50); }   // 单个词的题答对自己跳，整句的点「下一题」
      await tick(30);
      n++;
    };
    const backToPlay = async () => { for (let i = 0; i < 6 && view === 'learn'; i++) { click(back); await tick(OUT_MS + 120); } };
    // 当前这题没答时点「上一题」再点返回：返回以后马上按数字键、回车、空格（做题页还藏着，退场动画那 160 毫秒），不答那道还藏着的题
    const checkBackGap = async () => {
      f1a.backGap = true;
      if (RM) { fix1a['back-gap-keys'] = {ok: true, got: '减少动画时当场换屏，没有那 160 毫秒，不测'}; return; }
      const curIt = cur.item, n0 = log.length;
      click(vPrev); await tick(OUT_MS + 60);
      const inLearn = view === 'learn';
      click(back);
      const gap = shown !== 'play';
      pressKey('1'); pressKey('2'); pressKey('Enter'); pressKey(' ');
      await tick(OUT_MS + 160); await backToPlay();
      const backOk = view === 'play' && shown === 'play' && !!cur && cur.item.id === curIt.id && !locked && log.length === n0;
      ck1a('back-gap-keys', inLearn && gap && backOk, `learn=${inLearn} gap=${gap} back=${backOk} recs=${log.length - n0} cur=${cur && cur.item.id}/${curIt.id} type=${curIt.type}`);
    };
    // 做到一半偷看学习页（2026-12-06）：这一组还排着、今天还没答过的题，学习页上只有题干和「答完再看」；别的照常有答案。置顶的那一题照常
    // 该遮的：这一组还排着、今天在这一组的记录里一条都没有的（课表看不是加练的记录，加练那一组看加练的记录）。和页面的认法（wrongItems）分开算，互相对照
    const maskWant = (pinId, inGroup = r => !Core.isDrill(r)) => { const seen = new Set(log.filter(r => r.d === today && inGroup(r)).map(r => r.item)); return new Set(queueOf(sess).filter(i => !seen.has(i.id) && i.id !== pinId).map(i => i.id)); };
    // 该遮的题里，单词题是哪些词（2026-12-06 补修）：这些词的词页上每一道题都遮；别的页上这些词那一行，读法、意思写「答完再看」
    const maskWantWords = want => new Set([...want].map(id => itemById.get(id)).filter(i => i && i.skill === 'vocab' && wordsOf().has(Core.wordKey(i))).map(i => Core.wordKey(i)));
    const maskRows = want => {
      const bad = []; let hid = 0, open = 0, hidW = 0;
      const words = maskWantWords(want), t = learnTop(), wholeWord = !!t && t.kind === 'w' && words.has(t.id);
      for (const li of learnEl.querySelectorAll('.ex')) {
        const id = li.dataset.item, it = itemById.get(id), masked = li.classList.contains('masked');
        if (want.has(id) || wholeWord) {
          hid++;
          const leak = it && [...it.answer].length >= 2 && !it.q.includes(it.answer) && !(it.hint || '').includes(it.answer) && li.textContent.includes(it.answer);
          if (!masked || li.querySelector('b.a, .why, .rec, ruby') || !li.textContent.includes('答完再看') || leak) bad.push(`${id} 没遮好`);
        } else { open++; if (masked || !li.querySelector('b.a')) bad.push(`${id} 不该遮`); }
      }
      for (const b of learnEl.querySelectorAll('.wrow.wd')) {   // 词表（词组的页、知识页）的一行：词本身照旧，读法、意思看这个词还有没有没答的题
        const w = b.dataset.w, f = wordFacts(w), h = words.has(w) && !!(f.read || f.mean), wq = b.querySelector('.wq'), rest = wq.textContent.slice(w.length);
        if (!wq.textContent.startsWith(w)) bad.push(`词 ${w} 词本身不见了`);
        if (h) { hidW++; if (b.dataset.masked !== '1' || !rest.includes('答完再看') || (f.read && rest.includes(f.read)) || (f.mean && rest.includes(f.mean))) bad.push(`词 ${w} 没遮好`); }
        else if (b.dataset.masked || rest.includes('答完再看')) bad.push(`词 ${w} 不该遮`);
      }
      return {hid, open, hidW, bad};
    };
    const maskWord = (w, want) => {   // 词页上方：这个词在这一组里还有没答过的题，读法、意思、例句收起；不然照常
      const f = wordFacts(w), hide = f.list.some(i => want.has(i.id)), dl = learnEl.querySelector('.facts'), ex = learnEl.querySelector('[data-sec="ex"]'), head = learnEl.querySelector('.lhead');
      const factsOk = !dl || (hide ? dl.classList.contains('masked') && (!f.read || !head.textContent.includes(f.read)) && (!f.mean || !head.textContent.includes(f.mean)) && dl.textContent.includes('答完再看')
        : !dl.classList.contains('masked') && !dl.textContent.includes('答完再看'));
      const exOk = !f.ex || (hide ? !!ex && ex.dataset.masked === '1' && !ex.querySelector('.ex-ja, [data-exzh]') : !!ex && !ex.dataset.masked && !!ex.querySelector('.ex-ja'));
      return {hide, ok: factsOk && exOk, got: `${w} hide=${hide} facts=${factsOk} ex=${exOk}`};
    };
    const listIds = pg => (pg.kind === 'w' ? (wordsOf().get(pg.id) || []) : isWordPoint(pg.id) ? [] : pointItems(pg.id)).map(i => i.id);   // 学习页「练习题」那一节列出的题
    // 当前这题没答时点「上一题」：上一题那一页按上面的口径遮、「刚才那一题」照常有答案；再开当前这一题所在的那一页（同样是做题时进来的），当前这一题那一行遮住
    const checkMaskPrev = async () => {
      f1a.maskPrev = true;
      const pinR = prevRec, curIt = cur.item, n0 = log.length, ask0 = pdAsked;
      click(vPrev); await tick(OUT_MS + 60);
      const want = maskWant(pinR.id), r1 = maskRows(want), pin = $('lPin');
      const pinOk = view === 'learn' && !!pin && pin.dataset.item === pinR.id && !!pin.querySelector('b.a') && !pin.textContent.includes('答完再看');
      const pg1 = learnTop(), w1 = pg1 && pg1.kind === 'w' ? maskWord(pg1.id, want) : {ok: true, got: ''};
      openPage(pageOf(curIt), pinR); await tick(60);
      const r2 = maskRows(want), pg2 = learnTop(), row = learnEl.querySelector(`.ex[data-item="${CSS.escape(curIt.id)}"]`);
      const w2 = pg2.kind === 'w' ? maskWord(pg2.id, want) : {ok: true, hide: false, got: ''};
      const curOk = want.has(curIt.id) && (row ? row.classList.contains('masked') : w2.hide);
      const pdOk = pdAsked === ask0 && !learnEl.querySelector('[data-pdict]');   // 做题中途进来的两页：句型辞典一次都没去问，也没有入口
      fix1a.maskPd = `${pdOk} asked=${pdAsked - ask0}`;
      fix1a.maskPage = `${pg1 && pg1.kind}:${pg1 && pg1.id} 遮 ${r1.hid} 行、照常 ${r1.open} 行；当前这题 ${curIt.id} 在 ${pg2.kind}:${pg2.id}${row ? '' : '（不在题目列表里）'}`;
      await backToPlay();
      const backOk = view === 'play' && shown === 'play' && !!cur && cur.item.id === curIt.id && !locked && log.length === n0;
      ck1a('mask-prev', pinOk && r1.hid > 0 && !r1.bad.length && !r2.bad.length && curOk && w1.ok && w2.ok && backOk && pdOk,
        `pd=${pdOk} pin=${pinOk} r1=${r1.hid}/${r1.open} ${r1.bad.slice(0, 3)} r2=${r2.hid}/${r2.open} ${r2.bad.slice(0, 3)} cur=${curOk} w1=${w1.got} w2=${w2.got} back=${backOk}`);
    };
    /* 课表里答错一题、还停在这一题上（等着按「下一题」）时去它的学习页（2026-12-06 补修：不等下一题正好不是听力题，每次都跑到）：
       置顶的这一题照常带答案；再开它那一页（不置顶），这一题已经排回队尾等着重问，那一行照常有答案，不遮；这一组别的没答的题照样遮 */
    const checkMaskWrong = async it => {
      f1a.maskWrong = true;
      const id = it.id, n0 = log.length, last = log[log.length - 1];
      const retry = queueOf(sess).some(i => i.id === id) && (sess.wrongItems || []).includes(id);
      openPage(pageOf(it), {id, ans: last && last.item === id ? last.ans : '', ok: false}); await tick(OUT_MS + 60);
      const pin = $('lPin'), want = maskWant(id), r1 = maskRows(want);
      const pinOk = view === 'learn' && !!pin && pin.dataset.item === id && !!pin.querySelector('b.a');
      openPage(pageOf(it)); await tick(60);
      const r2 = maskRows(maskWant('')), row = learnEl.querySelector(`.ex[data-item="${CSS.escape(id)}"]`);
      const rowOk = !!row && !row.classList.contains('masked') && !!row.querySelector('b.a') && row.textContent.includes(it.answer);
      await backToPlay();
      ck1a('mask-wrong-open', pinOk && retry && rowOk && !r1.bad.length && !r2.bad.length && view === 'play' && !!cur && cur.item.id === id && locked && log.length === n0,
        `pin=${pinOk} retry=${retry} row=${rowOk} r1=${r1.hid}/${r1.open} ${r1.bad.slice(0, 3)} r2=${r2.hid}/${r2.open} ${r2.bad.slice(0, 3)} ${id}`);
    };
    /* 补跳以后的阶段条（2026-12-06 补修：自己造出这个时刻，不靠课表碰运气）：这一阶段只剩一题、不是听力题时，答对它，
       抢在自动跳之前进学习页、回来；回来时跳到下一阶段，阶段条的当前格要是新的阶段 */
    const checkPhaseLearn = async () => {
      f1a.phase = true;
      const it = cur.item;
      if (it.type === 'choice') click($$('.opt').find(b => b.dataset.v === it.answer)); else { inBox.value = it.accept[0]; inForm.requestSubmit(); }
      n++;
      if (!(autoAdv && cur && cur.item.id === it.id && sess.cur !== phaseIdx && sess.cur !== -1)) {
        ck1a('phase-after-learn', false, `答对这一阶段最后一题以后没有在等自动跳到下一阶段：autoAdv=${autoAdv} sess.cur=${sess.cur} phaseIdx=${phaseIdx} ${it.id}`);
        if (cur && cur.item.id === it.id && !nextBtn.hidden) click(nextBtn);
        return;
      }
      const want = sess.cur, wantName = sess.phases[want].name;
      {   // 1b 第 4 条：学习页画到一半抛错时，什么都不动：还在做题页、照旧等着自动跳、learnStack 和「从哪来」不变
        const realMask = maskedIds, st0 = learnStack, fr0 = learnFrom;
        maskedIds = () => { throw new Error('测试：画到一半抛错'); };
        let err = '';
        try { openPage(pageOf(it), {id: it.id, ans: it.answer, ok: true}); } catch (e) { err = e.message; } finally { maskedIds = realMask; }
        ck1b('learn-render-fail', !err && view === 'play' && autoAdv && !pendAdv && learnStack === st0 && learnFrom === fr0 && cur && cur.item.id === it.id,
          `err=${err} view=${view} autoAdv=${autoAdv} pendAdv=${pendAdv} stack=${learnStack === st0} from=${learnFrom === fr0}`);
        f1b.render = true;
      }
      openPage(pageOf(it), {id: it.id, ans: it.answer, ok: true}); await tick(OUT_MS + 60);
      const inLearn = view === 'learn' && pendAdv && phaseIdx !== want;
      click(back); await tick(OUT_MS + 160);
      const li = curLi(), idx = [...phasesEl.children].indexOf(li);
      ck1a('phase-after-learn', inLearn && view === 'play' && shown === 'play' && !pendAdv && phaseIdx === want && idx === want && !!li && li.firstChild.textContent === wantName && !!cur && cur.item.id !== it.id,
        `inLearn=${inLearn} phaseIdx=${phaseIdx} idx=${idx} want=${want}(${wantName}) li=${li && li.firstChild.textContent} cur=${cur && cur.item.id} ${it.id}`);
      while (view === 'learn') { click(back); await tick(OUT_MS + 160); }
    };
    // 补跳以后直接进结算：一组的最后一题答对、抢在自动跳之前进学习页、回来；回来时是这一组的结算，阶段条的当前格是「结算」
    const checkPhaseEnd = async it => {
      f1a.phaseEnd = true;
      const n0 = log.length;
      openPage(pageOf(it), {id: it.id, ans: it.answer, ok: true}); await tick(OUT_MS + 60);
      const inLearn = view === 'learn' && pendAdv;
      click(back); await tick(OUT_MS + 160);
      const li = curLi(), last = phasesEl.children.length - 1;
      ck1a('phase-after-learn-end', inLearn && view === 'play' && shown === 'play' && !pendAdv && !sumEl.hidden && phaseIdx === last && [...phasesEl.children].indexOf(li) === last && curText() === '结算' && log.length === n0,
        `inLearn=${inLearn} sum=${!sumEl.hidden} phaseIdx=${phaseIdx}/${last} li=${curText()} recs=${log.length - n0} ${it.id}`);
    };
    // 单词题没答时开它那个词的页（做题时进来）：读法、意思、例句收起，这一题那一行遮住
    const checkMaskWord = async () => {
      f1a.maskWord = true;
      const it = cur.item, pg = pageOf(it), n0 = log.length;
      openPage(pg, prevRec || undefined); await tick(OUT_MS + 60);
      const want = maskWant(prevRec ? prevRec.id : ''), w = maskWord(pg.id, want), r = maskRows(want);
      const row = learnEl.querySelector(`.ex[data-item="${CSS.escape(it.id)}"]`);
      // 例句那一节：课表里的词不一定有例句，另挑一个有例句、有读法的词，把它的一道题临时排进这一组（造的，看完马上还原），看例句收起、读法不露
      const triedToday = new Set(log.filter(r => r.d === today).map(r => r.item));
      const wx = [...wordsOf().keys()].find(k => { const f = wordFacts(k); return f.ex && f.read && typeof f.ex.furigana === 'string' && f.ex.furigana.includes(f.read) && !f.list.some(i => triedToday.has(i.id)); });
      let exOk = 'no-word';
      if (wx && view === 'learn') {
        const keep = sess, add = wordsOf().get(wx)[0];
        try {
          sess = Object.assign({}, sess, {phases: sess.phases.map((p, i) => (i === sess.cur ? Object.assign({}, p, {queue: [add].concat(p.queue)}) : p)), wrongItems: (sess.wrongItems || []).filter(id => id !== add.id)});
          openPage({kind: 'w', id: wx}); await tick(60);
          const wm = maskWord(wx, maskWant('')), lead = learnEl.querySelector('.lhead').textContent + (learnEl.querySelector('[data-sec="ex"]') || {}).textContent;
          exOk = wm.ok && wm.hide && !!wordFacts(wx).ex && !lead.includes(wordFacts(wx).read) && !learnEl.querySelector('.lhead ruby, [data-sec="ex"] .ex-ja, [data-sec="ex"] ruby') ? 'ok' : `bad ${wm.got}`;
        } finally { sess = keep; }
      }
      await backToPlay();
      ck1a('mask-word', view === 'play' && w.hide && w.ok && !!row && row.classList.contains('masked') && !r.bad.length && exOk === 'ok' && !!cur && cur.item.id === it.id && log.length === n0,
        `${w.got} row=${row && row.className} ${r.bad.slice(0, 3)} 例句（造的 ${wx}）=${exOk}`);
    };
    // 加练做到一半点「上一题」、再开当前这一题那一页：按加练这一组的记录算该遮的（今天课表里答过的不算），当前这一题遮住
    const checkMaskDrill = async () => {
      f1a.maskDrill = true;
      const pinR = prevRec, curIt = cur.item, n0 = log.length, inDrillRec = r => Core.isDrill(r);
      openPrev(); await tick(OUT_MS + 60);
      const want = maskWant(pinR.id, inDrillRec), r1 = maskRows(want);
      const pinOk = view === 'learn' && !!$('lPin') && $('lPin').dataset.item === pinR.id && !!$('lPin').querySelector('b.a');
      const doneToday = log.some(r => r.d === today && !Core.isDrill(r) && r.item === curIt.id);
      openPage(pageOf(curIt), pinR); await tick(60);
      const r2 = maskRows(want), pg = learnTop(), row = learnEl.querySelector(`.ex[data-item="${CSS.escape(curIt.id)}"]`);
      const w = pg.kind === 'w' ? maskWord(pg.id, want) : {ok: true, hide: false, got: ''};
      const curOk = want.has(curIt.id) && (row ? row.classList.contains('masked') : w.hide);
      await backToPlay();
      ck1a('mask-drill', mode === 'drill' && pinOk && curOk && w.ok && !r1.bad.length && !r2.bad.length && view === 'play' && !!cur && cur.item.id === curIt.id && !locked && log.length === n0,
        `mode=${mode} pin=${pinOk} cur=${curOk} 课表里答过=${doneToday} r1=${r1.hid}/${r1.open} ${r1.bad.slice(0, 3)} r2=${r2.hid}/${r2.open} ${r2.bad.slice(0, 3)} ${w.got} ${curIt.id}`);
    };
    /* 加练里同一个词排着两道题（2026-12-06 补修）：加练不按词去重。造一个：挑一个有读法、有意思、至少三道题、今天没碰过的词 X，
       X 的第一道当作刚答完（置顶），第二道临时排进这一组（看完马上还原）。进 X 的词页：「练习题」里 X 的每一行都遮（包括没排着的那几道，
       它们的答案就是读法或意思），顶上读法、意思收起；再进 X 所在的词组那一页：X 那一行读法、意思写「答完再看」，别的词照常 */
    // 补修二第 2 条：两类词各查一个。带「看中文写日语」（qz）题的词（题干就是意思），和不带的。挑得到带 qz 题的词就一定查它；
    // 除了原来那几样，再从地图那条路（不带置顶）开 X 的词页，在整页看得见的文字里搜 X 的意思和读法，搜到算失败
    const checkMaskSameWord = async () => {
      f1a.maskSame = true; f2.mask = true;
      const triedToday = new Set(log.filter(r => r.d === today).map(r => r.item));
      const pickX = qz => {
        const ok = (k, needRead) => {
          const f = wordFacts(k);
          return f.mean && (!needRead || f.read) && f.list.length >= (qz ? 2 : 3) && f.list.some(i => i.qz) === qz && !f.list.some(i => triedToday.has(i.id)) && isWordPoint(f.list[0].points[0]);
        };
        const ks = [...wordsOf().keys()];
        return ks.find(k => ok(k, true)) || (qz ? ks.find(k => ok(k, false)) : undefined);   // 带 qz 的多是假名词（没有另外的读法），有读法的先挑
      };
      const res = {};
      for (const qz of [true, false]) {
        const X = pickX(qz);
        if (!X) { res[qz ? 'qz' : 'plain'] = {ok: false, got: '题库里找不到合用的词'}; continue; }
        const f = wordFacts(X), [xm, xw] = f.list, gp = xm.points[0], keep = sess, curId = cur.item.id, n0 = log.length;
        let r1, r2, r3, w1, itemsTxt = '', rowTxt = '', pageTxt = '', qzRows = 0;
        const has = s => (f.read && s.includes(f.read)) || (f.mean && s.includes(f.mean));
        try {
          sess = Object.assign({}, sess, {phases: sess.phases.map((p, i) => (i === sess.cur ? Object.assign({}, p, {queue: p.queue.concat([xw])}) : p))});
          const want = maskWant(xm.id, r => Core.isDrill(r)); want.add(xw.id);
          openPage({kind: 'w', id: X}, {id: xm.id, ans: xm.answer, ok: true}); await tick(OUT_MS + 60);
          r1 = maskRows(want); w1 = maskWord(X, want);
          itemsTxt = (learnEl.querySelector('[data-sec="items"]') || {}).textContent || '';
          openPage({kind: 'p', id: gp}); await tick(60);
          r2 = maskRows(want);
          const row = learnEl.querySelector(`.wrow.wd[data-w="${CSS.escape(X)}"]`); rowTxt = row ? row.textContent : '(没有这一行)';
          await backToPlay();
          // 不带置顶：做题时点「上一题」进了别的词的页、再点过来，X 的词页上没有「刚才那一题」。整页看得见的文字里不该有 X 的意思和读法
          openPage({kind: 'w', id: X}); await tick(OUT_MS + 60);
          r3 = maskRows(want);
          pageTxt = document.body.innerText || '';
          // 补修三：单词的 qz 题那一行只剩「答完再看」，提示也不出
          qzRows = f.list.filter(i => i.qz).filter(i => { const li = learnEl.querySelector(`.ex[data-item="${CSS.escape(i.id)}"]`); return li && li.classList.contains('masked') && li.querySelector('.line').textContent === '答完再看' && !li.querySelector('.line .k') && li.textContent === '答完再看'; }).length;   // 整行只有一个「答完再看」
        } finally { sess = keep; }
        await backToPlay();
        const hintLeak = f.list.filter(i => i.qz && i.hint).some(i => pageTxt.includes(i.hint) || itemsTxt.includes(i.hint));
        const noLeak = !has(itemsTxt) && rowTxt.includes('答完再看') && !has(rowTxt) && !has(pageTxt) && !hintLeak && qzRows === f.list.filter(i => i.qz).length;
        res[qz ? 'qz' : 'plain'] = {
          ok: mode === 'drill' && noLeak && w1.ok && w1.hide && r1.hid === f.list.length - 1 && !r1.bad.length && r2.hidW >= 1 && !r2.bad.length && r3.hid === f.list.length && !r3.bad.length &&
            view === 'play' && !!cur && cur.item.id === curId && log.length === n0,
          got: `${X}（${xm.id} 答完、${xw.id} 排着，读法「${f.read}」意思「${f.mean}」）词页遮 ${r1.hid}/${f.list.length - 1} 行 ${r1.bad.slice(0, 3)} ${w1.got}；${gp} 词表遮 ${r2.hidW} 个词 ${r2.bad.slice(0, 3)}；` +
            `不带置顶遮 ${r3.hid}/${f.list.length} 行 ${r3.bad.slice(0, 3)}，qz 题干换掉 ${qzRows} 行；整页露出=${has(pageTxt)} 提示露出=${hintLeak} noLeak=${noLeak}`,
        };
      }
      {   // 补修三：文法的 qz 题被遮时照旧出题干和提示（只有单词的 qz 题换掉）
        f2.maskGrammar = true;
        const gq = content.items.filter(i => i.skill === 'grammar' && i.qz && !triedToday.has(i.id) && i.points.length && !isWordPoint(i.points[0]))
          .sort((a, b) => !!b.hint - !!a.hint)[0];
        if (!gq) ck2('mask-grammar-qz', false, '题库里找不到合用的文法 qz 题');
        else {
          const keep = sess, curId = cur.item.id, n0 = log.length;
          let line = '(没有这一行)', masked = false, hasK = false;
          try {
            sess = Object.assign({}, sess, {phases: sess.phases.map((p, i) => (i === sess.cur ? Object.assign({}, p, {queue: p.queue.concat([gq])}) : p))});
            openPage({kind: 'p', id: gq.points[0]}); await tick(OUT_MS + 60);
            const li = learnEl.querySelector(`.ex[data-item="${CSS.escape(gq.id)}"]`);
            if (li) { masked = li.classList.contains('masked'); line = li.querySelector('.line').textContent; hasK = !!li.querySelector('.line .k'); }
          } finally { sess = keep; }
          await backToPlay();
          ck2('mask-grammar-qz', masked && line.startsWith(gq.q) && (!gq.hint || (hasK && line.includes(gq.hint))) && view === 'play' && !!cur && cur.item.id === curId && log.length === n0,
            `${gq.id} 遮=${masked} 那一行「${line}」提示「${gq.hint || ''}」`);
        }
      }
      ck1a('mask-same-word', res.qz.ok && res.plain.ok, `带 qz：${res.qz.got} ／ 不带：${res.plain.got}`.slice(0, 300));
      ck2('mask-same-word-qz', res.qz.ok, res.qz.got);
      ck2('mask-same-word-plain', res.plain.ok, res.plain.got);
    };
    // 单按 Shift、Ctrl、Alt、Meta、CapsLock：横幅不收、按键不拦；别的键照旧收起横幅
    const checkModKeys = () => {
      f1a.mod = true;
      fire({t: '测试', ja: '', acc: 'hot', short: true, silent: true});
      const t0 = bTimers.length, evs = ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock'].map(k => pressKey(k));
      const kept = t0 > 0 && bTimers.length === t0;
      pressKey('x');
      const gone = bTimers.length === 0;
      ck1a('mod-keys', kept && gone && evs.every(e => !e.defaultPrevented) && !!cur && !locked, `timers=${t0}/${bTimers.length} kept=${kept} gone=${gone}`);
    };
    /* 下面两项原来要等当天课表碰巧凑出条件才跑（2026-12-11：TRY N3 第 9 课合并以后，那一天 60 题里一道非听力的输入题都没有；
       上一题的页上有本组没答的题的那些时刻，上一题那一条又都被「答完念一遍」的台词盖着），两项都没跑到，自检报 input-kbd-checked、fix1a-ran 不过。
       现在不等：到点自己凑出条件再跑原来那两段检查。用的仍是真的上一题那一条、真的学习页、真的输入题；不答题、不存记录，跑完恢复原状。凑不出来照旧报不过 */
    let stageTries = {mask: 0, kbd: 0};
    // 上一题的学习页遮挡：上一题（或今天在这一组里答过的另一题）的那一页上，要有这一组还没答的题；当前这题也得是这一组还没答的
    const maskPrevPick = () => {
      const fit = P => !!P && itemById.has(P.id) && maskWant(P.id).has(cur.item.id) && listIds(pageOf(itemById.get(P.id))).some(id => maskWant(P.id).has(id));
      if (fit(prevRec)) return prevRec;
      const seen = new Set();
      for (let i = log.length - 1; i >= 0; i--) {   // 今天在这一组（不是加练）答过的，从最近的往前找
        const r = log[i];
        if (r.d !== today || Core.isDrill(r) || seen.has(r.item)) continue;
        seen.add(r.item);
        const P = {id: r.item, ans: r.ans, ok: r.ok, dk: !!r.dk};
        if (fit(P)) return P;
      }
      return null;
    };
    const stageMaskPrev = async () => {
      stageTries.mask++;
      await waitPrev();   // 「答完念一遍」的台词还盖着上一题那一条：等它换回来
      if (!cur || locked || view !== 'play' || cur.item.skill === 'listening') return;
      const P = maskPrevPick(); if (!P) return;
      const keepPrev = prevRec, keepLast = lastAns, swap = P !== prevRec;
      if (swap) { prevRec = lastAns = P; clearSub(); }   // 字幕条上的「上一题」临时换成今天真答过的那一条
      fix1a.maskStage = swap ? `换成 ${P.id}（原来 ${keepPrev && keepPrev.id}）` : `就是上一题 ${P.id}`;
      if (!vPrev.hidden) await checkMaskPrev();
      if (swap) { prevRec = keepPrev; lastAns = keepLast; clearSub(); }
    };
    // 有实体键盘时输入题的那一套：要一道非听力、自检还没点进过框的输入题露在做题页上，字幕条上有上一题
    const kbdPick = () => {
      const fit = i => !!i && i.type === 'input' && i.skill !== 'listening' && i.id !== inputPoked && !!pageOf(i);
      if (fit(cur.item)) return cur.item;
      return queueOf(sess).find(fit) || content.items.find(fit) || null;   // 课表里有就用课表里的，没有才从题库里拿
    };
    const stageKbdInput = async () => {
      stageTries.kbd++;
      await waitPrev();
      if (!cur || locked || view !== 'play' || !prevRec || vPrev.hidden) return false;
      const t = kbdPick(); if (!t) return false;
      if (t !== cur.item) {   // 临时放到这一阶段队头出出来（只露出来、不答）；那段检查最后回主界面再「继续」，课表照原样重算、接着出原来那一题
        const q = sess.phases[sess.cur].queue;
        q.unshift(t); showCurrent(); q.shift();
        await tick(OUT_MS + 60);
        await waitPrev();
        if (!cur || cur.item !== t || locked || !prevRec || vPrev.hidden) return false;
      }
      fix1a.kbdStage = t.id;
      await checkKbdInput();
      return true;
    };
    const run2 = async () => {
      while (cur && n < 2000) {
        if (!f1a.mod && prevChecked && mode === 'day' && cur && !locked) checkModKeys();
        if (!f1a.space && mode === 'day' && cur && !locked && shown === 'play' && cur.item.type === 'choice') {   // 没答时按空格：不滚动页面，也不答题
          f1a.space = true;
          const n0 = log.length, id = cur.item.id, ev = pressKey(' ');
          ck1a('space-noscroll', ev.defaultPrevented && !locked && !!cur && cur.item.id === id && log.length === n0, `dp=${ev.defaultPrevented} cur=${cur && cur.item.id}/${id}`);
        }
        // 上一题那一页上有这一组还没答的题（不是上一题就拿今天这一组答过的另一题），见 stageMaskPrev
        if (!f1a.maskPrev && stageTries.mask < 6 && prevChecked && mode === 'day' && cur && !locked && shown === 'play' && cur.item.skill !== 'listening' && maskPrevPick()) await stageMaskPrev();
        // 这一阶段只剩当前这一题（不是听力题、后面还有阶段）：答对它，查补跳以后的阶段条
        if (!f1a.phase && phaseChecked && mode === 'day' && cur && !locked && cur.item.skill !== 'listening' && sess.cur < sess.phases.length - 1 && sess.phases[sess.cur].queue.length === 1) { await checkPhaseLearn(); continue; }
        if (!f1a.maskWord && mode === 'day' && cur && !locked && cur.item.skill === 'vocab' && pageOf(cur.item).kind === 'w' && (f => f.read || f.mean || f.ex)(wordFacts(pageOf(cur.item).id))) await checkMaskWord();
        if (!f1a.backGap && prevChecked && mode === 'day' && cur && !locked && cur.item.type === 'choice' && cur.item.skill !== 'listening' && prevRec && !vPrev.hidden) await checkBackGap();
        if (!phaseChecked && sess.cur !== lastCur && mode === 'day') await checkPhase();
        lastCur = sess.cur;
        if (!kbdListen && mode === 'day' && cur && !locked && shown === 'play' && cur.item.skill === 'listening' && cur.item.type === 'input') await checkKbdListen();
        if (!prevKeyDone.listen && mode === 'day' && cur && !locked && cur.item.skill === 'listening' && prevRec && !vPrev.hidden) await checkListenKey();
        if (!slowDone.choice && prevKeyDone.listen && mode === 'day' && cur && !locked && shown === 'play' && cur.item.skill === 'listening' && cur.item.type === 'choice') { await checkSlowKey(); continue; }
        // 输入题先不进输入框：等半路回主界面那一项做过（这里也要回一趟主界面），挑一道自检还没点进过输入框的（当前这题不是就凑一道，见 stageKbdInput）
        if (!kbdInput && stageTries.kbd < 6 && midDone && mode === 'day' && cur && !locked && shown === 'play' && prevRec) { if (await stageKbdInput()) continue; }
        await step();
        if (!prevChecked && mode === 'day' && n > 1 && cur && !locked && lastAns && lastAns.ok && cur.item.skill !== 'listening') await checkPrev();
        if (prevChecked && !inputBack && mode === 'day' && cur && !locked && cur.item.type === 'input' && prevRec && !vPrev.hidden) await checkInputBack();
        if (prevKeyDone.readonly && !prevKeyDone.readonlyEdit && mode === 'day' && cur && !locked && cur.item.type === 'input' && !inBox.readOnly && prevRec && !vPrev.hidden) await checkReadonlyEdit();
        if (!midDone && n === 6 && cur) await midway();
      }
    };
    await run2();
    out.firstRound = sess.cleared;
    for (let r = 0; r < 12 && (!used.form || !used.listen || saveFail === null) && plan.moreNew > 0; r++) { await startVia(moreBtn, '再来一组'); lastCur = sess.cur; await run2(); }   // 加练到输入题、听力题和存档失败都测到
    await settle();
    await tick(900);   // 等最后一次数字滚动和结算计数走完
    // 顶栏显示的数和实际的一样；结算第一行数到了做完的题数
    // 版面 7a、乙：位置量过一次、每道题答前不剧透答后有那一块
    out.layout = {pos: lay.pos, pre: lay.pre, post: lay.post, bad: lay.bad.slice(0, 8)};
    ck('layout', !!lay.pos && lay.pos.ok && lay.pre > 0 && lay.post > 0 && !lay.bad.length, JSON.stringify(out.layout).slice(0, 400));
    if (!optDimOut) ck('theme-opt-dim', false, '今天的课表里没查到带没选选项的选择题');
    out.topOk = vDone.textContent === `${sess.cleared}/${sess.total}` && nCombo.textContent === String(sess.combo);
    out.sumOk = !sumEl.hidden && sumEl.firstChild.firstChild.textContent === String(sess.distinct) && !toHomeBtn.hidden && curText() === '结算';
    Object.assign(out, {done: sess.done, cleared: sess.cleared, planned: plan.total, answered: sess.answered, wrong: sess.wrongItems.length, summary: !sumEl.hidden});
    {   // 今天答错过：一个知识点一行，就是第一次答错的题所在的那几个；次数加起来是今天课表里答错的记录条数；多的在前
      const lis = $$('#weak li'), names = lis.map(li => li.querySelector('.nm').textContent), nums = lis.map(li => +li.querySelector('.c .read').textContent);
      const want = new Set(sess.wrongItems.map(id => pointById.get(itemById.get(id).points[0]).name));
      const inPlan = new Set(plan.phases.flatMap(ph => ph.items.map(i => i.id)));
      const total = log.filter(r => r.d === today && r.ok === false && inPlan.has(r.item) && !Core.isDrill(r) && !r.place).length;
      out.weakRows = lis.map((li, k) => `${names[k]} ${nums[k]}`);
      ck('end-weak', !weakEl.hidden && weakEl.querySelector('h2').textContent === '今天答错过' && names.length === want.size && names.every(x => want.has(x))
        && nums.reduce((a, b) => a + b, 0) === total && nums.every((x, k) => x >= 1 && (k === 0 || nums[k - 1] >= x)) && !/ · /.test(weakEl.textContent), JSON.stringify(out.weakRows));
      ck('end-prog', !endProg.hidden && qBox.classList.contains('has-prog') && !endProg.hasAttribute('data-v') && endProg.querySelector('h2').textContent === '本周进步' &&
        cbList.textContent.trim().length > 0 && longRow.textContent.includes('隔得最久还记得的') &&
        document.documentElement.scrollWidth <= innerWidth + 1, `${endProg.hidden} ${cbList.textContent.slice(0, 40)}`);
    }
    {
      const rows = $$('.wrow', wList).map(b => b.dataset.i);
      ck('end-wrongs', !endSide.hidden && !wList.hidden && rows.length === 2 && rows.join() === sess.wrongItems.join() && wList.compareDocumentPosition(cardsEl) & Node.DOCUMENT_POSITION_FOLLOWING, rows.join());
      if (rows.length) {
        const id = rows[0], it = itemById.get(id);
        click($$('.wrow', wList)[0]); await tick(OUT_MS + 60);
        const pin = $('lPin'), lastWrong = log.filter(r => r.item === id && r.d === today && !r.ok).pop();
        ck('end-learn', view === 'learn' && !!pin && pin.dataset.item === id && pin.textContent.includes(`你答了「${lastWrong.ans}」`), pin ? pin.textContent.slice(0, 60) : view);
        out.clicks.end = 1;
        // 同一个知识点不带置顶再开一次：这道题写着错了几次、最近一次答了什么，和记录一样
        openPage(pageOf(it)); await tick(60);
        const ex = learnEl.querySelector(`.ex[data-item="${CSS.escape(id)}"]`), m = log.filter(r => r.item === id && r.ok === false);
        ck('learn-record', !!ex && ex.querySelector('.miss').textContent === `答错过 ${m.length} 次` && ex.querySelector('.said').textContent.includes(`你答了「${m[m.length - 1].ans}」`), ex ? ex.textContent.slice(0, 80) : 'none');
        click(back); await tick(60); ck('learn-stack', view === 'learn' && $('lPin') && $('lPin').dataset.item === id);
        click(back); await tick(OUT_MS + 60);
        ck('end-return', view === 'play' && shown === 'play' && !sumEl.hidden && !cur, view);
      }
      const card = cardsEl.querySelector('.card');
      click(card); await tick(OUT_MS + 60);
      ck('end-card', view === 'learn' && !$('lPin') && lHdr.textContent.includes('L'), `${view} ${card && card.className} ${card && card.dataset.id} ${cardsEl.children.length} ${launching}`);
      press('Escape'); await tick(OUT_MS + 60);
      ck('end-card-return', view === 'play' && !sumEl.hidden, view);
    }
    if (content.items.some(i => i.skill === 'grammar' && i.qShow)) {   // 学习页的读音（2026-11-15）：「刚才那一题」和题目列表里的日语带读音，去掉读音就是原文。从结算进学习页，看完回到结算
      const noRt = n => { const c = n.cloneNode(true); c.querySelectorAll('rt, button').forEach(x => x.remove()); return c.textContent; };
      const rubyN = s => Core.showParts(s).filter(p => p[0] === 'furi' && p[2] !== '#').length;
      const g = content.items.filter(i => i.skill === 'grammar');
      const qz = g.find(i => i.qz && i.qShow), fill = g.find(i => !i.qz && i.q.includes('（　）') && i.qShow && i.aShow);
      out.show = {qz: qz && qz.id, fill: fill && fill.id, withShow: g.filter(i => i.qShow || i.aShow).length};
      // 题干是中文、「」里夹着日语的：那一段日语带读音，去掉读音就是原来的题干
      openPage(pageOf(qz), {id: qz.id, ans: 'x', ok: false}); await tick(OUT_MS + 60);
      let first = $('lPin') && $('lPin').querySelector('.line > span');
      ck('show-pin', !!first && noRt(first) === qz.q && first.querySelectorAll('ruby').length === rubyN(qz.qShow) && first.classList.contains('rb'), first && first.innerHTML.slice(0, 80));
      // 日语句子填日语答案：答案填回空里，句子和答案都带读音，去掉读音就是填好的句子
      openPage(pageOf(fill), {id: fill.id, ans: 'x', ok: false}); await tick(OUT_MS + 60);
      first = $('lPin') && $('lPin').querySelector('.line > span');
      const filled = fill.q.replace('（　）', fill.answer);
      ck('show-fill', !!first && noRt(first) === filled && first.querySelectorAll('ruby').length === rubyN(fill.qShow) + rubyN(fill.aShow) && !!first.querySelector('b.a ruby') === rubyN(fill.aShow) > 0, first && noRt(first));
      // 题目列表里的每一行也带读音：这个知识点那一页上那道题那一行
      while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
      openPage(pageOf(fill)); await tick(OUT_MS + 60);
      const ex = learnEl.querySelector(`.ex[data-item="${CSS.escape(fill.id)}"] .line > span`);
      ck('show-list', !!ex && noRt(ex) === filled && ex.querySelectorAll('ruby').length === rubyN(fill.qShow) + rubyN(fill.aShow), ex && noRt(ex));
      while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
      ck('show-return', view === 'play' && !sumEl.hidden, view);
    }
    {   // 重听这一句的喇叭（2026-11-15）：有可念的题在「刚才那一题」里有喇叭；点了在放、再点停、放完恢复、别的声音一响停、离开学习页和换页都停
      const g = content.items.filter(i => i.skill === 'grammar');
      const qz = g.find(i => i.qz && leadOf(i)), other = g.find(i => !i.qz && leadOf(i)), mute = g.find(i => !leadOf(i));
      out.replay = {qz: qz && qz.id, other: other && other.id, mute: mute && mute.id};
      openPage(pageOf(qz), {id: qz.id, ans: 'x', ok: false}); await tick(OUT_MS + 60);
      const btn = $('lPin') && $('lPin').querySelector('[data-replay]');
      ck('replay-btn', !!btn && btn.getAttribute('aria-pressed') === 'false' && btn.getAttribute('aria-label') === '重听这一句' && !learnEl.querySelector('.ex [data-replay]'), btn && btn.outerHTML.slice(0, 60));
      // 点了就是在放：喇叭按下、要放的那一句记下来；再点一下停
      const want = leadOf(qz).text, onT = tVoice.getAttribute('aria-pressed');
      setToggle(tVoice, '语音', false);   // 不看右上角「语音」开关
      document.body.dataset.replayText = '';
      click(btn); await tick(30);
      ck('replay-play', btn.getAttribute('aria-pressed') === 'true' && document.body.dataset.replayText === want && document.body.dataset.replayOn === qz.id, `${btn.getAttribute('aria-pressed')} ${document.body.dataset.replayText}`);
      click(btn); await tick(30);
      ck('replay-again-stops', btn.getAttribute('aria-pressed') === 'false' && !document.body.dataset.replayOn);
      // 放完自己恢复（测试进度上什么都不放，按估的时长当作在放）
      click(btn); await tick(replayEst(leadOf(qz)) + 200);
      ck('replay-end', btn.getAttribute('aria-pressed') === 'false' && !document.body.dataset.replayOn);
      // 别的声音一响，这一句停下
      click(btn); await tick(30); hush();
      ck('replay-hush', btn.getAttribute('aria-pressed') === 'false');
      // 离开学习页（回到结算）：停下，喇叭恢复原样
      click(btn); await tick(30); press('Escape'); await tick(OUT_MS + 60);
      ck('replay-leave', view === 'play' && !replayOn && btn.getAttribute('aria-pressed') === 'false' && !document.body.dataset.replayOn, view);
      // 换到别的学习页：也停下
      openPage(pageOf(qz), {id: qz.id, ans: 'x', ok: false}); await tick(OUT_MS + 60);
      click($('lPin').querySelector('[data-replay]')); await tick(30);
      const wasOn = !!replayOn;
      openPage(pageOf(other), {id: other.id, ans: 'x', ok: false}); await tick(OUT_MS + 60);
      ck('replay-page', wasOn && !replayOn && !document.body.dataset.replayOn && !!$('lPin').querySelector('[data-replay]'));
      // 没有可念的题，「刚才那一题」里没有喇叭
      openPage(pageOf(mute), {id: mute.id, ans: 'x', ok: false}); await tick(OUT_MS + 60);
      ck('replay-none', !!$('lPin') && !$('lPin').querySelector('[data-replay]'), mute.id);
      {   // 学习页按 P（2026-12-07 CYR-47、49）：有喇叭的页按 P 开始放、再按停（和点一样）；带修饰键、自动重复、组字中的，和落在输入框上的，都不认；
        // 没有喇叭的页按 P 不报错、不拦这个键
        openPage(pageOf(qz), {id: qz.id, ans: 'x', ok: false}); await tick(OUT_MS + 60);
        const rb = $('lPin').querySelector('[data-replay]'), cap = rb && rb.querySelector('.kbd');
        const ig = [pressKey('p', {ctrlKey: true}), pressKey('p', {altKey: true}), pressKey('p', {metaKey: true}), pressKey('p', {repeat: true}),
          pressKey('p', {isComposing: true}), pressKey('p', {keyCode: 229}), pressKey('p', {}, inBox)];
        await tick(30);
        const igOk = ig.every(e => !e.defaultPrevented) && rb.getAttribute('aria-pressed') === 'false' && !replayOn;
        document.body.dataset.replayText = '';
        const e1 = pressKey('p'); await tick(30);
        const on1 = e1.defaultPrevented && shown === 'learn' && rb.getAttribute('aria-pressed') === 'true' && replayOn === rb && document.body.dataset.replayText === leadOf(qz).text;
        const e2 = pressKey('P'); await tick(30);
        const off2 = e2.defaultPrevented && rb.getAttribute('aria-pressed') === 'false' && !replayOn && !document.body.dataset.replayOn;
        openPage(pageOf(mute), {id: mute.id, ans: 'x', ok: false}); await tick(OUT_MS + 60);
        let err = '';
        const onErr = ev => { err = ev.message || 'error'; };
        addEventListener('error', onErr);
        const e3 = pressKey('p'); await tick(30);
        removeEventListener('error', onErr);
        const none = !e3.defaultPrevented && !err && !replayOn && view === 'learn' && !$('lPin').querySelector('[data-replay]');
        ckK('learn-p', !!cap && cap.textContent === 'P' && igOk && on1 && off2 && none,
          `cap=${cap && cap.textContent} ig=${igOk}(${ig.map(e => +e.defaultPrevented).join('')}) on=${on1} off=${off2} none=${none} ${err}`);
      }
      // 真的放录音的那条路（playLead 加录音的暂停事件）：挑一道有录音的题，把声音静掉，真的放。
      // 放出来、读到时长；中途暂停（pause），喇叭恢复。放完（ended）那一下这里等不到：自检的时间是快进的，录音按真的时间放，
      // 快进的兜底定时器总是先到。放完那条路由不快进的走查（?fakevoice 加 window.__replay）去走
      const rec = g.find(i => { const l = leadOf(i); return l && l.src; });
      if (rec) {
        openPage(pageOf(rec), {id: rec.id, ans: 'x', ok: false}); await tick(OUT_MS + 60);
        const rb = $('lPin') && $('lPin').querySelector('[data-replay]'), src = leadOf(rec).src;
        const mutedWas = qAudio.muted; qAudio.muted = true; replayReal = true;
        const r = out.replayReal = {id: rec.id, src, played: false, metaMs: 0, pausedOk: false};
        try {
          click(rb); await tick(30);
          r.played = rb.getAttribute('aria-pressed') === 'true' && qAudio.currentSrc.endsWith(src) && !qAudio.paused;
          const t0 = Date.now();
          for (let i = 0; i < 300 && replayOn && !r.metaMs; i++) { await tick(20); if (isFinite(qAudio.duration) && qAudio.duration > 0) r.metaMs = Date.now() - t0; }
          r.dur = +(qAudio.duration || 0).toFixed(2);
          const was = !!replayOn; qAudio.pause(); await tick(60);
          r.pausedOk = was && !replayOn && rb.getAttribute('aria-pressed') === 'false';
        } finally { replayReal = false; hush(); qAudio.muted = mutedWas; }
        ck('replay-real-play', r.played && r.metaMs > 0, JSON.stringify(r));
        ck('replay-real-pause', r.pausedOk, JSON.stringify(r));
      } else ck('replay-real-play', false, '题库里没有带录音的文法题');
      setToggle(tVoice, '语音', onT === 'true');
      while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
      ck('replay-return', view === 'play' && !sumEl.hidden, view);
    }
    if (itemById.has('wm-02') && itemById.get('wm-02').whyShow) {   // 名词修饰的成分（2026-11-15）：句子和解释上同一种样子；颜色在三种底上都看得清
      const noRt = n => { const c = n.cloneNode(true); c.querySelectorAll('rt, button').forEach(x => x.remove()); return c.textContent; };
      const it = itemById.get('wm-02');
      openPage(pageOf(it), {id: it.id, ans: 'x', ok: false}); await tick(OUT_MS + 60);
      const pin = $('lPin'), line = pin && pin.querySelector('.line'), why = pin && pin.querySelector('.why');
      const m = line && line.querySelector('.seg-m'), v = m && m.querySelector('.seg-v'), n = line && line.querySelector('.seg-n');
      ck('mark-pin', !!m && !!v && !!n && noRt(m) === 'おいしいコーヒーが飲める' && noRt(v) === '飲める' && !!v.querySelector('b.a') && noRt(n) === '店' && !n.closest('.seg-m'),
        line && line.innerHTML.slice(0, 120));
      const wm = why && why.querySelector('.seg-m'), wn = why && why.querySelector('.seg-n'), wv = why && why.querySelector('.seg-v');
      ck('mark-why', !!wm && !!wn && !!wv && wm.textContent === '修饰名词的那一串' && wn.textContent === '名词' && wv.textContent === '动词' && noRt(why) === it.why, why && why.textContent);
      // 同一种成分，句子里和解释里样子一样；字号、字重不因为标了成分而变
      const cs = x => getComputedStyle(x);
      ck('mark-legend', cs(m).backgroundColor === cs(wm).backgroundColor && cs(n).color === cs(wn).color && cs(v).color === cs(wv).color &&
        [m, v, n].every(x => cs(x).fontSize === cs(x.parentElement).fontSize && cs(x).fontWeight === cs(x.parentElement).fontWeight), `${cs(m).backgroundColor} ${cs(n).color} ${cs(v).color}`);
      // 对比度：名词、动词的字色在白底、题目列表的浅紫底、修饰那条浅色底上都到 4.5
      const rgb = c => { const s = String(c), f = s.match(/[\d.]+/g).map(Number); return s.startsWith('color(') ? f.slice(0, 3) : f.slice(0, 3).map(x => x / 255); };
      const lum = c => { const [r, g, b] = rgb(c).map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const root = cs(document.documentElement), bgs = {white: root.getPropertyValue('--panel').trim(), panel2: root.getPropertyValue('--panel2').trim(), bar: cs(m).backgroundColor};
      const toRgb = h => (h.startsWith('#') ? `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})` : h);
      out.markContrast = {};
      for (const [k, col] of [['n', cs(n).color], ['v', cs(v).color]]) for (const [b, bg] of Object.entries(bgs)) out.markContrast[`${k}/${b}`] = +ratio(col, toRgb(bg)).toFixed(2);
      ck('mark-contrast', Object.values(out.markContrast).every(x => x >= 4.5), JSON.stringify(out.markContrast));
      // 这个知识点那一页的题目列表：三道题都上色
      openPage(pageOf(it)); await tick(OUT_MS + 60);
      const rows = ['wm-01', 'wm-02', 'wm-03'].map(id => learnEl.querySelector(`.ex[data-item="${id}"]`));
      ck('mark-list', rows.every(r => r && r.querySelector('.line .seg-m') && r.querySelector('.line .seg-n') && r.querySelector('.why .seg-m')) &&
        rows.every((r, i) => { const t = itemById.get(['wm-01', 'wm-02', 'wm-03'][i]); return noRt(r.querySelector('.line > span')) === t.q.replace('（　）', t.answer); }), rows.map(r => !!r).join());
      while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
      ck('mark-return', view === 'play' && !sumEl.hidden, view);
    }
    {   // 「文法重点」的句型和解释（2026-12-08，CYR-70；铺开到所有写了 whatShow 的页）：标出来的和 whatShow 写的一一对上、字一个不变；
        // 一页里写了哪几种标记（从 whatShow 的字里数，不看页面画出了什么），每一种都要量到对比度、都过 4.5；一个标记都没写的页一个都不画；
        // 临时拿掉 whatShow 的页照原样画；写坏了照原样画
      const cs = x => getComputedStyle(x);
      const nums = c => String(c).match(/[\d.]+/g).map(Number);
      const lin = x => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
      const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const over = (c, under) => { const [r, g, b, a = 1] = nums(c); return [r, g, b].map((v, i) => v * a + under[i] * (1 - a)); };   // 半透明的底叠在下面那层上
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return +((x + 0.05) / (y + 0.05)).toFixed(2); };
      const page = nums(cs(document.body).backgroundColor).length >= 3 && nums(cs(document.body).backgroundColor)[3] !== 0 ? nums(cs(document.body).backgroundColor).slice(0, 3) : [255, 255, 255];
      const paras = sec => sec ? [...sec.querySelectorAll('p')].map(x => x.textContent) : null;
      // 开一页、量完再按 Esc 回去，学习页的返回栈不越叠越深
      const visit = async (id, fn) => { openPage({kind: 'p', id}); await tick(OUT_MS + 60); try { return fn(learnEl.querySelector('.lsec[data-sec="what"]')); } finally { while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); } } };
      const kindsOf = l => ['p', 'e'].filter(k => l.whatShow.some(s => s.includes(`⟦${k}:`)));
      const withWhat = content.points.filter(p => p.learn && Array.isArray(p.learn.what));
      const SCAN = withWhat.filter(p => Array.isArray(p.learn.whatShow)).map(p => p.id);
      const bad = [], contrast = {}, want = {};
      for (const id of SCAN) {
        const l = pointById.get(id).learn;
        want[id] = kindsOf(l);
        await visit(id, sec => {
          if (!sec) { bad.push(`${id} 没有文法重点`); return; }
          if (JSON.stringify(paras(sec)) !== JSON.stringify(l.what)) bad.push(`${id} 文法重点的字变了`);
          const parts = l.whatShow.map(s => Core.whatParts(s));
          const ps = [...sec.querySelectorAll('p')];
          if (ps.length !== parts.length) bad.push(`${id} 句数 ${ps.length} ≠ ${parts.length}`);
          ps.forEach((p, i) => {
            for (const k of ['p', 'e']) {
              const got = [...p.querySelectorAll(`.wt-${k}`)].map(x => x.textContent);
              const exp = []; let on = null;
              for (const x of parts[i] || []) { if (x[0] === 'open') { on = x[1]; if (on === k) exp.push(''); } else if (x[0] === 'close') on = null; else if (on === k) exp[exp.length - 1] += x[1]; }
              if (JSON.stringify(got) !== JSON.stringify(exp)) bad.push(`${id} 第 ${i + 1} 句的 ${k}：${got.join('/')} ≠ ${exp.join('/')}`);
            }
          });
          if (!want[id].length && sec.querySelector('.wt')) bad.push(`${id} 没写标记却画了`);
          const card = over(cs(sec).backgroundColor, page);
          for (const x of sec.querySelectorAll('.wt-p')) contrast[`${id}/p`] = Math.min(contrast[`${id}/p`] ?? 99, ratio(over(cs(x).color, over(cs(x).backgroundColor, card)), over(cs(x).backgroundColor, card)));
          for (const x of sec.querySelectorAll('.wt-e')) contrast[`${id}/e`] = Math.min(contrast[`${id}/e`] ?? 99, ratio(over(cs(x).color, card), card));
          // 句型、解释的字号和旁边的字一样（只换颜色、加底）
          for (const x of sec.querySelectorAll('.wt-p, .wt-e')) if (cs(x).fontSize !== cs(x.parentElement).fontSize) bad.push(`${id} 标出来的字字号变了`);
        });
      }
      // 每一页写了的每一种标记都要有对比度的数（少一个就不过），而且三个最早标的页都在
      const need = SCAN.flatMap(id => want[id].map(k => `${id}/${k}`));
      const lack = need.filter(k => !(k in contrast));
      const extra = Object.keys(contrast).filter(k => !need.includes(k));
      const first3 = ['g33-taraii', 'g33-temo', 'v-te'].every(id => SCAN.includes(id));
      ck('what-marks', SCAN.length > 0 && SCAN.length === withWhat.length && first3 && !bad.length && !lack.length && !extra.length,
        `${SCAN.length}/${withWhat.length} 页 ${bad.slice(0, 6).join('；')} 少了：${lack.join()} 多了：${extra.join()}`);
      out.whatContrast = contrast;
      const low = Object.entries(contrast).filter(([, x]) => !(x >= 4.5));
      ck('what-contrast', need.length > 0 && !lack.length && !low.length, `${need.length} 个 最低 ${Math.min(...Object.values(contrast))} 不够的：${low.map(([k, x]) => `${k}=${x}`).join()}`);
      // 没写 whatShow 的页：临时拿掉两页的 whatShow（一页紧凑写法的文件、一页分行写法的文件），一个标记都不画，字和原文一样
      const nomark = [], NOMARK = ['v-te', 'x4-ba'].filter(id => pointById.has(id));
      for (const id of NOMARK) {
        const l = pointById.get(id).learn, keep = l.whatShow;
        try { delete l.whatShow;
          await visit(id, sec => { if (!sec || sec.querySelector('.wt') || JSON.stringify(paras(sec)) !== JSON.stringify(l.what)) nomark.push(id); });
        } finally { l.whatShow = keep; }
      }
      ck('what-nomark', NOMARK.length === 2 && !nomark.length && NOMARK.every(id => Array.isArray(pointById.get(id).learn.whatShow)), `不对的：${nomark.join()}`);
      // whatShow 写坏了（去掉标记和原句对不上）：照没有这个字段画，页面照样能开、能回去
      const vt = pointById.get('v-te'), keep = vt && vt.learn.whatShow;
      let brokeOk = false;
      if (vt) try { vt.learn.whatShow = keep.map(s => s + '多'); openPage({kind: 'p', id: 'v-te'}); await tick(OUT_MS + 60); const sec = learnEl.querySelector('.lsec[data-sec="what"]');
        brokeOk = view === 'learn' && !!sec && !sec.querySelector('.wt-p, .wt-e') && JSON.stringify(paras(sec)) === JSON.stringify(vt.learn.what); } finally { vt.learn.whatShow = keep; }
      ck('what-broken', brokeOk, view);
      while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
      ck('what-return', view === 'play' && !sumEl.hidden, view);
    }
    const doneDistinct = sess.distinct;
    press('Enter'); await tick(OUT_MS + 60);   // 结算时按确认就是回主界面
    ck('done-home', shown === 'home' && dayState() === 'done' && goTxt.textContent === (dayPlan.moreNew > 0 ? '再来一组' : '没有新题了') && go.disabled === !(dayPlan.moreNew > 0) && tCard.textContent.includes('做完了') &&
      tNums()[0] === String(doneDistinct), tNums().join());
    ck('done-time', !hTime.hidden && dayMin === 0 && !tCard.querySelector('.t-prog'), `${hTime.hidden} ${dayMin}`);   // 做完了：选时间那一行还在（改长了可以接着做），数照旧
    checkStrip('prog-strip-done');
    { const bad = homeFit(); ck('home-fit-done', !bad, bad); }   // 课表做完回主界面（加练、摸底开着时也露出）
    await checkStreak();
    // 做完以后做一组加练：记录带 drill，今天课表的进度不动
    {
      const nd = nextDrill(), day0 = dayNow(), dn = nd ? nd.left : 0;
      if (eDrill.hidden || !$('eDrillA').textContent.includes(String(dn))) throw new Error('做完以后主界面没有加练入口，或者没写几题');
      await startVia(eDrill, '加练');
      if (mode !== 'drill' || barList() !== '加练,结算') throw new Error(`做加练时阶段条不是这一组的：${barList()}`);
      const g = await runGroup('drill', false);
      out.drill = {total: dn, asked: g.seen.length, recs: g.recs.length, fields: g.recs.every(r => r.drill === 1 && r.place === undefined),
        sumShown: !sumEl.hidden && qText.textContent === '这一组加练做完了'};
      ck('drill-no-endprog', endProg.hidden && !qBox.classList.contains('has-prog'));
      out.drill.again = !moreBtn.hidden;   // 候选只有一组时，做完不该再有「再来一组」
      await toHome(toHomeBtn);
      out.drill.dayKept = mode === 'day' && dayNow() === day0 && dayState() === 'done';
      out.drill.entryGone = eDrill.hidden;   // 这一组做完了，主界面上不再显示加练入口
      out.drill.ok = dn > 0 && out.drill.asked === dn && out.drill.recs === dn && out.drill.fields && out.drill.sumShown && out.drill.dayKept &&
        out.drill.again === false && out.drill.entryGone;
      await settle();
    }
    // 自选练习：三步（点、按数字键、返回、回车），最后一步确认后取消一次，再让它自动开始
    {
      const day0 = dayNow();
      ck('custom-open', !eCustom.disabled, $('eCustomA').textContent);
      {   // 1b 第 8 条乙：服务认得 drill、不认得 place，专注和摸底都开着：按钮亮着（今天的课表做完了，加练进得去）时不写「要先重启服务」
        const hadPlace = accepts.has('place');
        if (focusOn() && Core.placeOn(cfg.engine)) {
          accepts.delete('place'); renderHome();
          const a = $('eCustomA').textContent, en = !eCustom.disabled;
          if (hadPlace) accepts.add('place'); renderHome();
          ck1b('custom-restart-text', en ? a !== '要先重启服务' : a === '要先重启服务', `按钮亮着=${en}，写的「${a}」`);
        } else ck1b('custom-restart-text', true, '专注或摸底没开，不测');
        // 丙：学过别的题、只是这个范围里没有题：自选第一步那张卡写「这个范围现在没有题」
        const realPool = scopePool;
        scopePool = k => (k === 'weak' ? {total: 0, ids: new Set()} : realPool(k));
        let d;
        try { d = stepDesc('scope', {v: 'weak', desc: ''})[1]; } finally { scopePool = realPool; }
        ck1b('custom-empty-scope', state.size > 0 && d === '这个范围现在没有题', `学过 ${state.size} 题，写的「${d}」`);
        // 第 10 条：上次存的选择今天没题、被 fixSel 换掉了：不写「上次」；没被换的照旧写「上次」
        const keepSel = {...sel}, keepSaved = selSaved;
        sel = {...sel, scope: 'weak'}; selSaved = true;
        scopePool = k => (k === 'weak' ? {total: 0, ids: new Set()} : realPool(k));
        let changed, a1;
        try { renderHome(); changed = sel.scope !== 'weak'; a1 = $('eCustomA').textContent; } finally { scopePool = realPool; }
        sel = {...keepSel}; selSaved = true; renderHome();
        const a2 = $('eCustomA').textContent, en2 = !eCustom.disabled;
        sel = keepSel; selSaved = keepSaved; renderHome();
        ck1b('custom-fixed-no-last', changed && !a1.startsWith('上次') && (!en2 || a2.startsWith('上次')), `换掉了=${changed}「${a1}」；没换的「${a2}」`);
      }
      click(eCustom);
      if (!RM) {   // 换屏那 160 毫秒（选范围那一屏还没露出来）：数字键不选、回车不往下走
        f1a.stepsGap = true;
        const s0 = JSON.stringify(sel), gap = shown !== 'steps', evs = ['1', '2', 'Enter'].map(k => pressKey(k));
        await tick(OUT_MS + 60);
        ck1a('steps-gap-keys', gap && JSON.stringify(sel) === s0 && view === 'steps' && shown === 'steps' && sNo._v === '1' && evs[2].defaultPrevented, `gap=${gap} ${s0} → ${JSON.stringify(sel)} 第 ${sNo._v} 步`);
      } else { f1a.stepsGap = true; fix1a['steps-gap-keys'] = {ok: true, got: '减少动画时当场换屏，不测'}; await tick(OUT_MS + 60); }
      const ks = scopeKeys();
      ck('step1', shown === 'steps' && sNo._v === '1' && sName._v === '选范围' && !back.hidden && $$('.pick', picks).length === ks.length && picks.classList.contains('two') === (ks.length === 2), `${shown} ${sNo._v} ${$$('.pick', picks).length}`);
      goBoxes.s1 = box(go); backBoxes.s1 = box(back);
      {   // 补修二第 1 条：自选第 1 步上带修饰键的回车、空格不往下走，也不拦
        f2.steps = true;
        if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
        const s0 = JSON.stringify(sel), evs = modKeys();
        await tick(OUT_MS + 60);
        ck2('steps-mod-keys', view === 'steps' && shown === 'steps' && sNo._v === '1' && JSON.stringify(sel) === s0 && !launching && evs.every(ev => !ev.defaultPrevented),
          `第 ${sNo._v} 步 ${view} 拦了 ${evs.filter(ev => ev.defaultPrevented).length}/${evs.length}`);
      }
      { const pk = $$('.pick', picks)[0]; pk.focus(); click(pk); await tick(20); ck('blur-after-click', document.activeElement !== pk); }   // 鼠标点过的卡片不留焦点，回车才落到确认键上
      press(String(ks.indexOf('all') + 1)); ck('pick-key', sel.scope === 'all' && $$('.pick', picks)[ks.indexOf('all')].classList.contains('on'), sel.scope);
      await tick(120); ck('sum-roll', $$('.n', sum3)[0].textContent === '全部', $$('.n', sum3)[0].textContent);
      click(go); await tick(OUT_MS + 60);
      ck('step2', sNo._v === '2' && sName._v === '选技能' && goTxt.textContent === '下一步', sNo._v);
      goBoxes.s2 = box(go); backBoxes.s2 = box(back);
      const si = SKILL_OPTS.findIndex(o => poolOf('all', o.v) > 0), off = SKILL_OPTS.findIndex(o => !poolOf('all', o.v));
      press(String(si + 1)); ck('pick-skill', sel.skill === SKILL_OPTS[si].v);
      if (off >= 0) { press(String(off + 1)); ck('pick-off', sel.skill === SKILL_OPTS[si].v && $$('.pick', picks)[off].disabled, sel.skill); }   // 没有题的技能选不了
      click(back); await tick(OUT_MS + 60); ck('back-step', sNo._v === '1' && shown === 'steps', sNo._v);
      press('Enter'); await tick(OUT_MS + 60); press('Enter'); await tick(OUT_MS + 60);
      ck('step3', sNo._v === '3' && sName._v === '选长度' && goTxt.textContent === '开始', sNo._v + goTxt.textContent);
      goBoxes.s3 = box(go); backBoxes.s3 = box(back);
      {   // 卡片上写的和左下角写的是同一句；题不够时写「只有 N 题」；题数换时间、时间换题数对得上
        const bad = [];
        for (const o of LEN_OPTS) {
          const s0 = {...sel, len: o.v}, card = stepDesc('len', o)[1], keep = {...sel}; Object.assign(sel, s0);
          const footT = minText(); Object.assign(sel, keep);
          if (!card.endsWith(footT) || short(s0) !== card.startsWith('只有') || /分钟/.test(lenText(s0)) === /分钟/.test(footT)) bad.push(`${o.v}:${card}|${footT}`);
        }
        ck('len-logic', !bad.length, bad.join(' '));
      }
      click(go); ck('lock', lockedIn && !lockin.hidden && backTxt.textContent === '取消' && lkTitle.textContent === selText());
      goBoxes.lock = box(go);
      await tick(300); press('Escape');
      ck('unlock', !lockedIn && lockin.hidden && backTxt.textContent === '返回' && shown === 'steps' && sNo._v === '3');
      await tick(AUTO_MS + 200); ck('no-launch-after-cancel', !launching && view === 'steps');
      const want = customTotal();
      click(go); await tick(AUTO_MS + 60);
      ck('auto-launch', launching && !launchEl.hidden && lTitle.textContent === '自选练习');
      await tick(200); ck('swapped-under', view === 'play' && !VIEWS.play.hidden);
      const n0 = log.length; press('Enter'); ck('skip-key', !launching && launchEl.hidden && log.length === n0);
      await tick(80);
      ck('custom-play', mode === 'custom' && barList() === `${SKILL_NAME[sel.skill]},结算` && $('kDone').textContent === '这一组' && nTotal.textContent === String(want) &&
        VIEWS.play.style.getPropertyValue('--pc') === HUE[sel.skill][0], `${barList()} ${nTotal.textContent}/${want}`);
      const g = await runGroup('custom', true);
      out.custom = {total: want, asked: new Set(g.seen).size, recs: g.recs.length, fields: g.recs.every(r => r.drill === 1 && r.place === undefined),
        skill: g.seen.every(id => content.items.find(i => i.id === id).skill === sel.skill),
        learned: g.seen.every(id => g.recs.some(r => r.item === id) && log.some(r => r.item === id && !r.drill)),
        sumShown: !sumEl.hidden && qText.textContent === '这一组自选练习做完了'};
      ck('custom-no-endprog', endProg.hidden && !qBox.classList.contains('has-prog'));
      await toHome(toHomeBtn);
      out.custom.dayKept = dayNow() === day0;
      out.custom.saved = (() => { try { return JSON.parse(localStorage.getItem(pKey('customSel'))).scope === 'all'; } catch (e) { return false; } })() && $('eCustomA').textContent.startsWith('上次 ');
      out.custom.ok = want > 0 && out.custom.asked === want && out.custom.recs === want + 1 && out.custom.fields && out.custom.skill && out.custom.learned &&
        out.custom.sumShown && out.custom.dayKept && out.custom.saved;
      await settle();
    }
    {
      const day0 = dayNow();
      click(eMap); await tick(OUT_MS + 60);
      // 找一个单词组：里面有能练的词。先进这一组，再点那个词
      const ok = practicable(), wp = content.points.find(p => isWordPoint(p.id) && pointItems(p.id).some(i => ok.has(i.id)));
      click(mapGroups.querySelector(`.card[data-id="${CSS.escape(wp.id)}"]`)); await tick(OUT_MS + 60);
      const pAll = pracOf(learnTop()), wantAll = Core.buildDrill(pool(), pickRecs, today, cfg, {ids: pageIds(learnTop()), size: Infinity}).total;
      ck('prac-group', !go.disabled && goTxt.textContent === `练这 ${wantAll} 题` && pAll.n === wantAll && goWhy.hidden, `${goTxt.textContent} ${wantAll}`);
      goBoxes.learnList = box(go);
      const w = [...new Set(pointItems(wp.id).filter(i => ok.has(i.id)).map(Core.wordKey))][0];
      click(learnEl.querySelector(`.wrow.wd[data-w="${CSS.escape(w)}"]`)); await tick(60);
      const ids = pageIds(learnTop()), want = Core.buildDrill(pool(), pickRecs, today, cfg, {ids, size: Infinity});
      ck('prac-word', learnEl.querySelector('h1').textContent === w && !go.disabled && goTxt.textContent === `练这 ${want.total} 题` && want.total > 0, `${w} ${goTxt.textContent}`);
      goBoxes.learnWord = box(go);
      click(go); await tick(260);
      ck('prac-launch', launching && lTitle.textContent === '练这几题' && view === 'play', lTitle.textContent);
      press('Enter'); await tick(80);
      ck('prac-play', mode === 'focus' && nTotal.textContent === String(want.total) && $('kDone').textContent === '这一组' && learnStack.length === 0, `${mode} ${nTotal.textContent}`);
      const g = await runGroup('focus', false);
      out.focus = {total: want.total, asked: new Set(g.seen).size, recs: g.recs.length, fields: g.recs.every(r => r.drill === 1 && r.place === undefined),
        only: g.seen.every(id => ids.includes(id)), sumShown: !sumEl.hidden && qText.textContent === '这一组加练做完了' && moreBtn.hidden};
      ck('focus-no-endprog', endProg.hidden && !qBox.classList.contains('has-prog'));
      await toHome(toHomeBtn);
      out.focus.dayKept = dayNow() === day0 && dayState() === 'done';
      // 刚练完：再进这个词的页，按钮灰着，写着今天练过了
      openPage({kind: 'w', id: w}); await tick(OUT_MS + 60);
      out.focus.after = go.disabled && goTxt.textContent === '练这 0 题' && goWhy.textContent === '做过的题今天到期或练过了';
      // 没做过的词：按钮灰着，写着还没做过
      const fresh = [...wordsOf().keys()].find(k => wordsOf().get(k).every(i => !state.has(i.id)));
      if (fresh) { openPage({kind: 'w', id: fresh}); await tick(20); out.focus.fresh = go.disabled && goWhy.textContent === '这里的题你还没做过'; }
      while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
      press('Escape'); await tick(OUT_MS + 60);   // 地图回主界面
      out.focus.ok = want.total > 0 && out.focus.asked === want.total && out.focus.recs === want.total && out.focus.fields && out.focus.only && out.focus.sumShown &&
        out.focus.dayKept && out.focus.after && out.focus.fresh !== false && shown === 'home';
      await settle();
    }
    // 今天能做多少分钟（2026-11-24）：干净的测试进度上没有复习，15 分钟放得下今天全部 60 道新题，选了也不变小。
    // 所以在今天的课表做完以后按一次「再来一组」（新题目标多 60 道），回主界面选 15 分钟：课表变小、答过的都还在；
    // 接着把这一份做完，结算是「今天的课表做完了」，主界面写「做完了」、不写「做到一半」、确认键「今天完成」；改回「全部」又是原来那一份。
    // 放在加练、自选、练这 N 题都测完以后（它们要今天的课表是做完的），读文件之前（作答要先存完）
    {
      const btnOf = m => $$('[data-m]', hTimeList).find(b => b.dataset.m === m);
      const planKey = () => dayPlan.phases.map(p => `${p.key}:${p.items.map(i => i.id).join()}`).join('|');
      const done0 = dayState(), min0 = dayMin;
      await startVia(go, '再来一组');
      await toHome(back);
      const full = planKey(), fullTotal = dayPlan.total, nRec = log.length;
      const triedIds = new Set(log.filter(r => r.d === today && !Core.isDrill(r) && !r.place).map(r => r.item));
      click(btnOf('15')); await tick(60);
      {
        const inPlan = new Set(dayPlan.phases.flatMap(p => p.items.map(i => i.id))), want = Core.buildPlan(pool(), pickRecs, today, cfg, extra, 15);
        out.time = {full: fullTotal, m15: dayPlan.total, tried: triedIds.size, todo15: queueOf(daySess).length};
        let saved = null; try { saved = JSON.parse(localStorage.getItem(pKey('dayMin')) || 'null'); } catch (e) {}
        ck('time-15', done0 === 'done' && min0 === 0 && dayMin === 15 && dayPlan.total < fullTotal && dayPlan.total > triedIds.size && JSON.stringify(dayPlan) === JSON.stringify(want) &&
          [...triedIds].every(id => inPlan.has(id)) && dayState() === 'half' && btnOf('15').getAttribute('aria-pressed') === 'true' && btnOf('0').getAttribute('aria-pressed') === 'false' &&
          tCard.textContent.includes('做到一半') && goTxt.textContent === '继续' && log.length === nRec && !!saved && saved.d === today && saved.m === 15, JSON.stringify(out.time));
      }
      await startVia(go, '今天的课表');
      for (let g = 0; cur && g < 300; g++) await step();
      await tick(1300);   // 等结算的数一行一行数完
      out.time.did = log.length - nRec;
      ck('time-sum', view === 'play' && !cur && qText.textContent === '今天的课表做完了' && sess.done && daySess.done && sess.total === out.time.m15 && !sumEl.hidden, `${qText.textContent} ${sess.cleared}/${sess.total}`);
      press('Enter'); await tick(OUT_MS + 60);   // 结算时按确认就是回主界面
      out.time.goTxt = goTxt.textContent;
      ck('time-done', shown === 'home' && dayState() === 'done' && tCard.textContent.includes('做完了') && !tCard.textContent.includes('做到一半') && !tCard.querySelector('.t-prog') &&
        goTxt.textContent === (dayPlan.moreNew > 0 ? '再来一组' : '今天完成') && !hTime.hidden, `${dayState()} ${goTxt.textContent} ${dayPlan.moreNew}`);
      click(btnOf('0')); await tick(60);
      ck('time-all', dayMin === 0 && planKey() === full && dayPlan.total === fullTotal && dayState() === 'half' && goTxt.textContent === '继续' && !summaryFired &&
        btnOf('0').getAttribute('aria-pressed') === 'true' && tCard.textContent.includes('做到一半'), `${dayMin} ${dayPlan.total}/${fullTotal} ${dayState()}`);
      // 再选回 15 分钟：又是做完的（后面学习页的「练这 N 题」要今天的课表做完才给）
      click(btnOf('15')); await tick(60);
      ck('time-back', dayMin === 15 && dayState() === 'done' && dayPlan.total === out.time.m15, `${dayMin} ${dayState()}`);
      await settle();
    }
    out.saveWait = await drainSaves();   // 读文件之前：存作答的队列真的排空（或者照实写出还剩几条、等了多久）
    ck('save-drain', !out.saveWait.left, `还剩 ${out.saveWait.left} 条没存上，等了 ${out.saveWait.waitedRealS} 秒（真实时间）${out.saveWait.flushing ? '，请求还没回来' : ''}${out.saveWait.failed ? `，${out.saveWait.failed}` : ''}`);
    const disk = await (await fetch('/api/state')).json();
    // 存进文件的记录：摸底的带 place、加练和自选练习的带 drill（服务端会丢掉不认识的字段，所以要看文件里的）
    out.diskFields = disk.log.filter(r => r.place === 1).length === (out.place === 'off' ? 0 : out.place.total) &&
      disk.log.filter(r => r.drill === 1).length === out.drill.total + out.custom.recs + out.focus.recs && !disk.log.some(r => r.place && r.drill);
    // 那次标记存进了文件，而且没有混进作答记录
    out.flagOk = !!flaggedItem && disk.flags.length === 1 && disk.flags[0].item === flaggedItem && disk.flags[0].kind === 'answer' && disk.flags[0].ans !== '' && disk.log.every(r => r.kind === undefined);
    // 存进文件的听力记录要带播放次数；点过慢速的那一题要带慢速次数；别的题不带这两个字段
    const lisIds = new Set(content.items.filter(i => i.skill === 'listening').map(i => i.id));
    const lisRecs = disk.log.filter(r => lisIds.has(r.item));
    out.listenLogged = lisRecs.length > 0 && lisRecs.every(r => r.plays >= 1 && r.slow >= 0 && r.slow <= r.plays) &&
      lisRecs.some(r => r.item === slowItem && r.slow >= 1) && disk.log.every(r => lisIds.has(r.item) || (r.plays === undefined && r.slow === undefined));
    // 地图：从主界面进，左上角返回，Esc 回主界面
    click(eMap); await tick(OUT_MS + 60);
    out.mapShown = shown === 'map' && view === 'map' && !VIEWS.map.hidden && !back.hidden && foot.hidden;
    out.mapCards = mapGroups.querySelectorAll('.card').length;
    backBoxes.map = box(back);
    {   // 补修二第 1 条：焦点在地图的卡片上，带修饰键的回车、空格不进学习页，也不拦；不带的回车照常进
      f2.card = true;
      const c = mapGroups.querySelector('.card.tap[data-id="v-te"]');
      c.focus();
      const evs = modKeys(c);
      await tick(OUT_MS + 60);
      const stay = view === 'map' && shown === 'map' && evs.every(ev => !ev.defaultPrevented);
      const evBare = pressKey('Enter', {}, c);
      await tick(OUT_MS + 60);
      const went = view === 'learn' && evBare.defaultPrevented;
      if (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
      ck2('card-mod-keys', stay && went && view === 'map', `带修饰键后 ${stay}，不带的回车进了学习页 ${went}，回到 ${view}`);
    }
    const planShown = !planBox.hidden;
    {
      out.learn = {};
      for (const pid of ['v-te', 'v-nai', 'p-place']) {
        click(mapGroups.querySelector(`.card[data-id="${pid}"]`)); await tick(OUT_MS + 60);
        const secs = [...learnEl.querySelectorAll('.lsec')].map(x => x.dataset.sec);
        const filled = ['what', 'rule', 'warn', 'items'].every(k => { const el = learnEl.querySelector(`.lsec[data-sec="${k}"]`); return el && el.textContent.replace(/\s/g, '').length > 8; });
        const want = content.items.filter(i => i.points.includes(pid)).length;
        out.learn[pid] = secs.join();
        ck(`learn-${pid}`, view === 'learn' && filled && learnEl.querySelectorAll('.ex').length === want, `${secs.join()} ${learnEl.querySelectorAll('.ex').length}/${want}`);
        if (innerWidth >= 1000 && innerHeight >= 800) {   // 电脑上（1280×860）第一屏：标题、文法重点、对照表的开头
          const tr = learnEl.querySelector('.rule tbody tr');
          ck(`learn-first-screen-${pid}`, tr && tr.getBoundingClientRect().bottom < innerHeight - 20, tr && Math.round(tr.getBoundingClientRect().bottom));
        }
        if (pid === 'v-te') {   // 从地图进来的学习页按 R：不返回
          prevKeyDone.mapLearn = true;
          const evMapR = pressKey('r'); await tick(OUT_MS + 60);
          ck('prev-key-map-learn', !evMapR.defaultPrevented && view === 'learn' && shown === 'learn' && learnFrom === 'map', `${view} ${learnFrom} ${evMapR.defaultPrevented}`);
        }
        if (pid === 'p-place') {   // 相关的知识点能点过去，返回回到这一页
          click(learnEl.querySelector('[data-see]')); await tick(60);
          ck('learn-see', view === 'learn' && learnEl.querySelector('h1').textContent === pointById.get(pointById.get('p-place').learn.see[0]).name);
          press('Escape'); await tick(60); ck('learn-see-back', learnEl.querySelector('h1').textContent === pointById.get('p-place').name);
        }
        press('Escape'); await tick(OUT_MS + 60);
        ck(`learn-back-${pid}`, view === 'map' && shown === 'map', view);
      }
      out.clicks.home = 2;   // 主界面点地图，地图点卡片
      const plain = content.points.find(p => !p.learn && !isWordPoint(p.id) && content.items.some(i => i.points.includes(p.id)));
      click(mapGroups.querySelector(`.card[data-id="${CSS.escape(plain.id)}"]`)); await tick(OUT_MS + 60);
      ck('learn-plain', [...learnEl.querySelectorAll('.lsec')].map(x => x.dataset.sec).join() === 'items', plain.id);
      press('Escape'); await tick(OUT_MS + 60);
      {
        const wp = content.points.find(p => isWordPoint(p.id));
        click(mapGroups.querySelector(`.card[data-id="${CSS.escape(wp.id)}"]`)); await tick(OUT_MS + 60);
        const words = [...new Set(content.items.filter(i => i.points.includes(wp.id)).map(Core.wordKey))], rows = $$('.wrow.wd', learnEl);
        ck('learn-wordlist', [...learnEl.querySelectorAll('.lsec')].map(x => x.dataset.sec).join() === 'words' && !learnEl.querySelector('.ex') &&
          rows.map(r => r.dataset.w).join('|') === words.join('|') && lName.textContent === '知识点', `${wp.id} ${rows.length}/${words.length}`);
        const w = words[0]; click(rows[0]); await tick(60);
        ck('learn-word-open', learnEl.querySelector('h1').textContent === w && lName.textContent === '单词' && learnEl.querySelectorAll('.ex').length === wordsOf().get(w).length, w);
        press('Escape'); await tick(60);
        ck('learn-word-back', learnEl.querySelector('h1').textContent === wp.name && $$('.wrow.wd', learnEl).length === words.length && view === 'learn');
        press('Escape'); await tick(OUT_MS + 60);
        ck('learn-wordlist-back', view === 'map', view);
        out.clicks.word = 3;   // 主界面点地图、地图点单词的卡片、点一个词
      }
      {   // 十个词的页：读法、意思和题库对得上（读法是这个词读音题的答案，意思是意思题的答案、看中文写日语的题干，或者解释第一句里的意思）
        const ws = [...wordsOf().keys()], pickW = [];
        for (let i = 0; i < 10; i++) pickW.push(ws[Math.floor(i * ws.length / 10)]);
        const bad = [];
        for (const w of pickW) {
          openPage({kind: 'w', id: w}); await tick(20);
          const list = wordsOf().get(w), dd = $$('.facts dt', learnEl).map(x => [x.textContent, x.nextElementSibling.textContent]);
          const read = (dd.find(x => x[0] === '读法') || [])[1], mean = (dd.find(x => x[0] === '意思') || [])[1];
          const readOk = KANA.test(w) ? read === undefined : list.some(i => !i.qz && i.q === w && i.answer === read);
          const meanOk = !!mean && list.some(i => (i.oz && i.answer === mean) || (i.qz && i.q === mean) || (i.why || '').split('。')[0].endsWith(`，${mean}`));
          const n = learnEl.querySelectorAll('.ex').length;
          if (learnEl.querySelector('h1').textContent !== w || !readOk || !meanOk || n !== list.length) bad.push(`${w}:${read}/${mean}/${n}`);
        }
        out.words = pickW.length;
        ck('learn-words', !bad.length, bad.join(' '));
        while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
      }
      {   // 例句的中文（2026-11-17）：进页时页面上没有这句中文，点「看意思」才出、和题库一字不差，换到别的页再回来、关掉再开都又收起；没有中文的词不出键
        const ws = [...wordsOf().keys()], hasEx = w => !!wordFacts(w).ex;
        // 没中文的词：先挑有例句的；例句都译完了就退到没有例句的词（那样只测没有键）
        const wz = ws.find(w => exZh(wordFacts(w).ex)), wn = ws.find(w => hasEx(w) && !exZh(wordFacts(w).ex)) || ws.find(w => !exZh(wordFacts(w).ex));
        const fail = [];
        const shut = zh => !learnEl.textContent.includes(zh) && !learnEl.innerHTML.includes(esc(zh)) && !learnEl.querySelector('.ex-zh');
        if (wz) {
          const zh = wordFacts(wz).ex.zh, other = ws.find(w => w !== wz);
          openPage({kind: 'w', id: wz}); await tick(OUT_MS + 60);
          const b = learnEl.querySelector('button[data-exzh]');
          // 键上的字是「看意思」，后面跟键帽 S（2026-12-07 起；键帽只在有实体键盘的设备上显示）
          if (!shut(zh) || !b || b.firstChild.textContent !== '看意思' || !b.querySelector('.kbd') || b.querySelector('.kbd').textContent !== 'S' || b.textContent !== '看意思S' ||
            b.closest('.lsec').dataset.sec !== 'ex') fail.push('进页没收起或没有键');
          if (b) { click(b); await tick(20); }
          const p = learnEl.querySelector('[data-sec="ex"] .ex-zh');
          if (!p || p.textContent !== zh || learnEl.querySelector('button[data-exzh]') || p.previousElementSibling !== learnEl.querySelector('[data-sec="ex"] .ex-ja')) fail.push('点了没出中文');
          openPage({kind: 'w', id: other}); await tick(60); press('Escape'); await tick(60);   // 换到别的词再返回
          if (learnEl.querySelector('h1').textContent !== wz || !shut(zh) || !learnEl.querySelector('button[data-exzh]')) fail.push('返回以后没收起');
          while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
          openPage({kind: 'w', id: wz}); await tick(OUT_MS + 60);   // 关掉再打开
          if (!shut(zh) || !learnEl.querySelector('button[data-exzh]')) fail.push('再打开没收起');
          while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
        }
        if (wn) {
          openPage({kind: 'w', id: wn}); await tick(OUT_MS + 60);
          if (learnEl.querySelector('button[data-exzh]') || learnEl.querySelector('.ex-zh') || (hasEx(wn) && !learnEl.querySelector('[data-sec="ex"] .ex-ja'))) fail.push('没中文的词出了键');
          while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
        }
        // 例句没有 furigana 的词（2026-11-17）：照样出「例句」那一节，日语是 ja 原样；有中文的出「看意思」，点开和题库一字不差
        const wf = ws.find(w => { const e = wordFacts(w).ex; return e && typeof e.furigana !== 'string' && exZh(e); });
        if (wf) {
          const e = wordFacts(wf).ex;
          openPage({kind: 'w', id: wf}); await tick(OUT_MS + 60);
          const j = learnEl.querySelector('[data-sec="ex"] .ex-ja'), b = learnEl.querySelector('button[data-exzh]');
          if (!j || j.textContent !== e.ja || j.querySelector('ruby') || !b || learnEl.textContent.includes(e.zh)) fail.push('没注音的例句没出或不对');
          if (b) { click(b); await tick(20); }
          const p = learnEl.querySelector('[data-sec="ex"] .ex-zh');
          if (!p || p.textContent !== e.zh) fail.push('没注音的例句点了没出中文');
          while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
        }
        // 数：题库里带 ex 的词，页面（wordFacts）认得出例句的有几个；按题目 id 的级别前缀分
        const cnt = {};
        for (const w of ws) { const l = wordsOf().get(w), lv = (/^(n\d)-/.exec((l.find(i => i.ex) || {}).id || '') || [])[1]; if (!lv) continue;
          const c = cnt[lv] || (cnt[lv] = [0, 0]); c[0]++; if (hasEx(w)) c[1]++; }
        if (Object.values(cnt).some(([a, b]) => a !== b)) fail.push('带 ex 的词有认不出例句的 ' + JSON.stringify(cnt));
        out.exZh = {with: wz || '', without: wn || '', withoutHasEx: !!wn && hasEx(wn), noFuri: wf || '', count: cnt, note: wz ? '' : '题库里没有带 ex.zh 的词：进页收起、点开、再进收起这一半没测到'};
        ck('ex-zh', !fail.length, `${fail.join('；')} ${JSON.stringify(out.exZh)}`);
        // 学习页按 S（2026-12-07 CYR-49）：「看意思」还没点开时按 S 等于点它；点开以后再按页面不变、不拦这个键；
        // 带修饰键、自动重复、组字中的，和落在输入框上的，都不认
        if (wz) {
          const zh = wordFacts(wz).ex.zh;
          openPage({kind: 'w', id: wz}); await tick(OUT_MS + 60);
          const b = learnEl.querySelector('button[data-exzh]'), cap = b && b.querySelector('.kbd');
          const ig = [pressKey('s', {ctrlKey: true}), pressKey('s', {altKey: true}), pressKey('s', {metaKey: true}), pressKey('s', {repeat: true}),
            pressKey('s', {isComposing: true}), pressKey('s', {keyCode: 229}), pressKey('s', {}, inBox)];
          await tick(20);
          const igOk = ig.every(e => !e.defaultPrevented) && !!learnEl.querySelector('button[data-exzh]') && !learnEl.querySelector('.ex-zh');
          const e1 = pressKey('s'); await tick(20);
          const p = learnEl.querySelector('[data-sec="ex"] .ex-zh');
          const opened = e1.defaultPrevented && shown === 'learn' && !!p && p.textContent === zh && !learnEl.querySelector('button[data-exzh]');
          const html = learnEl.innerHTML;
          const e2 = pressKey('S'); await tick(20);
          const same = !e2.defaultPrevented && learnEl.innerHTML === html && learnEl.querySelectorAll('.ex-zh').length === 1 && view === 'learn';
          ckK('learn-s', !!cap && cap.textContent === 'S' && igOk && opened && same, `word=${wz} cap=${cap && cap.textContent} ig=${igOk}(${ig.map(e => +e.defaultPrevented).join('')}) opened=${opened} again=${same}`);
          while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
        } else ckK('learn-s', false, '题库里没有带 ex.zh 的词');
      }
      {   // 不出题的知识页「日期的念法」（2026-11-15）：从「二十日」的页点进去；页上一个词一行；点一个词再返回回到这一页；
          // 「练这 N 题」的 N 照 focus 的口径（这些词里他做过、今天没到期、今天没练过的题）；地图上的卡片不画等级
        const kp = pointById.get('k-date'), words = learnWords(kp);
        const card = mapGroups.querySelector('.card[data-id="k-date"]');
        ck('know-card', !!card && !card.querySelector('.lv') && !card.querySelector('.bar') && card.querySelector('.meta').textContent === `${words.length} 个词`, card && card.textContent.replace(/\s+/g, ' '));
        openPage({kind: 'w', id: '二十日'}); await tick(OUT_MS + 60);
        const link = learnEl.querySelector('.lhead [data-see="k-date"]');
        ck('know-entry', view === 'learn' && learnEl.querySelector('h1').textContent === '二十日' && !!link);
        if (link) { click(link); await tick(60); }
        const rows = $$('.wrow.wd', learnEl), ids = pageIds(learnTop()), p = pracOf(learnTop());
        const want = Core.buildDrill(pool(), pickRecs, today, cfg, {ids, size: Infinity}).total;
        const wantIds = [...new Set(words.flatMap(w => wordsOf().get(w).map(i => i.id)))];
        out.know = {words: rows.length, ids: ids.length, n: p.n, want, btn: goTxt.textContent, why: goWhy.hidden ? '' : goWhy.textContent};
        ck('know-page', learnEl.querySelector('h1').textContent === kp.name && words.length === 11 && rows.map(r => r.dataset.w).join('|') === words.join('|') &&
          ids.length === wantIds.length && wantIds.every(id => ids.includes(id)) && p.n === want && goTxt.textContent === `练这 ${want} 题` && go.disabled === !want &&
          lHdr.textContent === (kp.level || '') && !learnEl.querySelector('.ex'), JSON.stringify(out.know));
        const last = words[words.length - 1];
        if (rows.length) { click(rows[rows.length - 1]); await tick(60); }
        ck('know-word', learnEl.querySelector('h1').textContent === last && !!learnEl.querySelector('.lhead [data-see="k-date"]'), last);
        press('Escape'); await tick(60);
        ck('know-back', learnEl.querySelector('h1').textContent === kp.name && $$('.wrow.wd', learnEl).length === words.length && view === 'learn');
        press('Escape'); await tick(60);
        ck('know-back-word', learnEl.querySelector('h1').textContent === '二十日' && view === 'learn');
        while (view === 'learn') { press('Escape'); await tick(OUT_MS + 60); }
        ck('know-map', view === 'map', view);
      }
    }
    press('Escape'); await tick(OUT_MS + 60); ck('map-back', shown === 'home');
    // 确认键、返回键的位置：每一屏一样
    const gb = Object.values(goBoxes), bb = Object.values(backBoxes);
    ck('go-fixed', gb.every(x => x === gb[0]), JSON.stringify(goBoxes));
    ck('back-fixed', bb.every(x => x === bb[0]), JSON.stringify(backBoxes));
    const loaded = await clipsReady;
    Object.assign(out, {pending: pending.length, used,
      wrongChoice, wrongTyped, digitIgnored, saveFail, onDisk: disk.log.length === log.length, clips: loaded.every(Boolean), alert: alertEl.hidden ? '' : alertText.textContent});
    // pickClip：文字一样（不算空白）才放；文字改过、没登记、登记的格式不对，都不放
    out.clipPick = pickClip({id: 'x', audio: 'あ い。'}, {x: {file: 'f.mp3', text: 'あい。'}}) === 'f.mp3' &&
      pickClip({id: 'x', audio: 'はいりました。'}, {x: {file: 'f.mp3', text: '入りました。'}}) === null &&
      pickClip({id: 'x', audio: 'あい'}, {x: {file: 'f.mp3', text: 'あい。'}}) === null &&
      pickClip({id: 'y', audio: 'あ'}, {x: {file: 'f.mp3', text: 'あ'}}) === null &&
      pickClip({id: 'x', audio: 'あ'}, {x: 'f.mp3'}) === null && pickClip({id: 'x', audio: 'あ'}, null) === null &&
      // 答完重放的音量：带 clip 的对话乘 CLIP_GAIN，普通听力题不变
      leadOf({id: 'x', skill: 'listening', audio: 'あ', clip: 'c.mp3'}).gain === CLIP_GAIN && leadOf({id: 'x', skill: 'listening', audio: 'あ'}).gain === 1;
    {
      const known = new Set(allLines()), stale = Object.keys(lineClips).filter(k => !known.has(k));
      const seen = new Set(); for (let i = 0; i < 12; i++) seen.add(pickLine('selftest.wrong', LINES.wrong).ja);
      const two = [pickLine('selftest.start', LINES.start).ja, pickLine('selftest.start', LINES.start).ja];
      out.lines = {total: known.size, recorded: Object.keys(lineClips).length, stale: stale.length, rotates: seen.size === LINES.wrong.v.length && two[0] !== two[1],
                   keeps: pickLine('selftest.done', LINES.done).seal === '本日完了' && pickLine('selftest.perfect', LINES.perfect).t === '全对'};
      out.linesOk = !stale.length && out.lines.rotates && out.lines.keeps;
    }
    {
      // 读法和整句的录音：登记过的文字要放录音，没登记的不放；登记表里不能有题库已经不念的文字
      const texts = new Map(); for (const it of content.items) { if (it.skill === 'listening' && typeof it.say !== 'string') continue; const l = leadOf(it); if (l) texts.set(l.text.trim(), l); }
      const reg = Object.keys(readClips), stale = reg.filter(t => !texts.has(t));
      const bad = [...texts].filter(([t, l]) => (readClips[t] ? l.src !== `audio/read/${readClips[t].file}` || l.gain !== READ_GAIN : !!l.src));
      out.read = {texts: texts.size, recorded: reg.length, stale: stale.length, bad: bad.length};
      ck('read-clips', !stale.length && !bad.length, JSON.stringify(out.read));
    }
    out.clipHeard = used.clip;   // 这次自检里有几道听力题放的是录音（题库里有录音的才会大于 0）
    // 注音（2026-11-15）：解释里的「漢字（かな）」拆得对不对；题库里带 furi 的句子，这次自检里答到过几道
    out.ruby = {furi: used.furi, why: used.whyRuby, withFuri: content.items.filter(i => i.furi).length};
    ck('ruby-html', rubyHTML('上课是 授業（じゅぎょう），迟到是 遅れる（おくれる）。') === '上课是 <ruby>授業<rt>じゅぎょう</rt></ruby>，迟到是 <ruby>遅<rt>おく</rt></ruby>れる。'
      && rubyHTML('お金持ち（おかねもち），有钱人。') === 'お<ruby>金持<rt>かねも</rt></ruby>ち，有钱人。' && rubyHTML('毕业是卒業（そつ）') === '毕业是卒業（そつ）' && rubyHTML('') === '');
    {   // 题库里每一道带 furi 的题都画一遍（不靠今天的课表排到哪几道）：去掉读音就是原文，该有注音的有注音
      const bad = [], tmp = document.createElement('b');
      for (const i of content.items.filter(x => x.furi)) {
        tmp.innerHTML = furi(i.furi);
        const want = /\|[^#]/.test(i.furi), has = !!tmp.querySelector('ruby');
        for (const r of tmp.querySelectorAll('rt')) r.remove();
        if (tmp.textContent !== i.script || want !== has) bad.push(i.id);
      }
      out.ruby.bad = bad;
      ck('furi-shown', !bad.length, JSON.stringify(out.ruby));
    }
    out.readOk = used.read > 0 && used.readG > 0 && used.readL > 0 && !readBad.length; if (readBad.length) out.readBad = readBad.slice(0, 5);
    out.skipOk = out.skip.length > 0 && out.skip.every(x => x === true);
    out.phaseOk = phaseChecked;
    ck('prev-checked', prevChecked); ck('input-back-checked', inputBack);
    ckK('input-kbd-checked', kbdInput && kbdListen && (!hasKbd() || kbdSubmit), `input=${kbdInput} listen=${kbdListen} submit=${kbdSubmit} kbd=${hasKbd()}`);   // 输入题先不进输入框那几项真的跑到了（2026-12-07）
    out.kbd = hasKbd();
    out.spoke = +document.body.dataset.spoke || 0;   // 假语音挡下了几次浏览器语音（一次都没交出去）
    out.sfx = document.body.dataset.sfx || '';       // 'el' 录好的音效读齐了；'synth' 没读齐、用的是合成音；空着是自检跑完时还没读完（快进时间时常见，不算错）
    // 「不知道」键（2026-11-28）：选择题点一次、输入题点一次 + 两次空回车（中途打字取消、离开页面清掉），
    // 核对存进文件的记录（ok: false, ans: '不知道', dk: 1）、accepts 含 dk、题目回到本阶段队尾、答错文案改写为「你点了不知道」。
    {
      const keep = {log, pickRecs, extra, dayMin, summaryFired, answeredThisVisit, mode, group};
      try {
        log = []; pickRecs = []; extra = 0; dayMin = 0; summaryFired = false; answeredThisVisit = false; mode = 'day'; group = null;
        recompute(); renderHome();
        // 和 startVia 一样开始今天的课表、按 1 跳过启动画面，只是不等它最后那 60 毫秒：开局横幅一出来、同一段同步代码里就查下面 key-0-banner。
        // 原因（CYR-77 第二轮，单独的小实验量到的）：自检是快进的时间，有请求没回时快进停住，横幅的动效却照真的时间往前走；
        // 机器忙、请求（开局那句台词的录音）几秒才回时，60 毫秒的定时器还没到，2.1 秒的横幅已经播完，偶发 pre=false。中间不 await，横幅就一定还在台上
        click(tCard); await tick(260);
        {
          const under = launching && !launchEl.hidden && view === 'play' && !VIEWS.play.hidden && lTitle.textContent === '今天的课表';
          const n0 = log.length; press('1');
          out.skip.push(under && !launching && launchEl.hidden && log.length === n0 ? true : `${under}|${launching}|${view}|${lTitle.textContent}|${log.length - n0}`);
        }
        // 0. 开局横幅还盖着题目时按 0（CYR-73）：这一下只收横幅、不答题、不存；横幅收掉以后再按 0 才等于点「不知道」。
        // 键走真的按键处理、落在当时有焦点的元素上；输入题光标在框里时 0 是打字（另有一项查），这里先让光标离开框
        {
          if (document.activeElement === inBox) inBox.blur();
          const id = cur && cur.item.id, nb = log.length;
          const pre = bannerOn() && bTimers.length > 0 && shown === 'play' && !!cur && !locked && btnShown(dkBtn);
          const ev1 = atKey('0');
          const held = ev1.defaultPrevented && !bannerOn() && bAnims.length === 0 && bTimers.length === 0 && !locked && log.length === nb && !!cur && cur.item.id === id;
          const ev2 = atKey('0'), rec = log[nb];
          const hit = ev2.defaultPrevented && locked && log.length === nb + 1 && !!rec && rec.item === id && rec.ok === false && rec.ans === '不知道' && rec.dk === 1;
          zeroDone.banner = true;
          ckK('key-0-banner', pre && held && hit, `pre=${pre} held=${held} hit=${hit} type=${cur && cur.item.type} recs=${log.length - nb} rec=${JSON.stringify(rec)}`);
          if (locked) click(nextBtn);
        }
        await tick(60);   // startVia 最后那 60 毫秒挪到这里：后面几项和原来一样，在这之后才接着做
        const findType = async want => {
          for (let g = 0; cur && cur.item.type !== want && g < 120; g++) {
            const it = cur.item;
            if (it.type === 'choice') click($$('.opt').find(b => b.dataset.v === it.answer));
            else { inBox.value = it.accept[0]; inForm.requestSubmit(); }
            click(nextBtn);
          }
          return cur && cur.item.type === want;
        };
        // 1. 选择题点「不知道」
        const hasChoice = await findType('choice');
        const cId = hasChoice ? cur.item.id : '', cIdx = sess.cur, n0 = log.length;
        // 按钮上的字：键帽 0（2026-12-07）以外正好是「不知道」，键帽正好一个、写着 0
        const dkLabel = [...dkBtn.childNodes].filter(nd => !(nd.classList && nd.classList.contains('kbd'))).map(nd => nd.textContent).join('');
        const dkCaps = dkBtn.querySelectorAll('.kbd');
        ck('dk-btn-choice', hasChoice && !dkRow.hidden && !dkBtn.hidden && dkLabel === '不知道' && dkCaps.length === 1 && dkCaps[0].textContent === '0' && dkHint.hidden && !dkBtn.hasAttribute('data-v'),
          `${hasChoice} ${dkRow.hidden} ${dkLabel}|${[...dkCaps].map(k => k.textContent).join(',')}`);
        if (hasChoice) {
          click(dkBtn);
          const rec = log[n0], q = sess.phases[cIdx].queue;
          ck('dk-choice', locked && dkRow.hidden && !qWhy.hidden && !nextBtn.hidden && log.length === n0 + 1 &&
            rec.item === cId && rec.ok === false && rec.ans === '不知道' && rec.dk === 1 &&
            q.length >= 2 && q[0].id !== cId && q[q.length - 1].id === cId &&
            prevHTML(lastAns).includes('你点了不知道') && !prevHTML(lastAns).includes('你答了'),
            JSON.stringify({rec, q0: q[0] && q[0].id, qEnd: q[q.length - 1] && q[q.length - 1].id}));
          click(nextBtn);
        }
        // 2. 输入题：空点两次「确定」不出提示也不存记录；空回车一次出提示 → 打字取消 → 再空回车一次 → 进学习页再回来清掉 → 连续两次空回车触发不知道
        const hasInput1 = await findType('input');
        const iId1 = hasInput1 ? cur.item.id : '', iIdx1 = sess.cur, n1 = log.length;
        if (hasInput1) {
          inBox.value = '';
          const goBtn = $('inGo');
          click(goBtn); click(goBtn);
          inForm.requestSubmit(goBtn); inForm.requestSubmit(goBtn);
          ck('dk-ingo-empty', !locked && log.length === n1 && dkHint.hidden && !dkArmed,
            JSON.stringify({locked, n: log.length, n1, hintHidden: dkHint.hidden, dkArmed}));
          press('Enter', inBox);
          const armed1 = !locked && log.length === n1 && !dkHint.hidden && dkHint.textContent === '再按一次回车算不知道';
          inBox.value = 'あ'; inBox.dispatchEvent(new Event('input', {bubbles: true}));
          const cancelled = dkHint.hidden && !dkArmed;
          inBox.value = ''; inBox.dispatchEvent(new Event('input', {bubbles: true}));
          press('Enter', inBox);
          const armed2 = !locked && log.length === n1 && !dkHint.hidden;
          openPage(pageOf(cur.item)); await tick(OUT_MS + 60);
          const clearedAway = view === 'learn' && dkHint.hidden && !dkArmed;
          click(back); await tick(OUT_MS + 120);
          const clearedBack = view === 'play' && dkHint.hidden && !dkArmed && !locked && log.length === n1;
          inBox.value = ''; press('Enter', inBox);
          const armed3 = !locked && !dkHint.hidden && log.length === n1;
          // 提示已出时点「确定」也不触发不知道
          click(goBtn);
          const armedAfterGo = !locked && log.length === n1 && !dkHint.hidden && dkArmed;
          press('Enter', inBox);
          const rec = log[n1], q = sess.phases[iIdx1].queue;
          ck('dk-enter', armed1 && cancelled && armed2 && clearedAway && clearedBack && armed3 && armedAfterGo &&
            locked && dkRow.hidden && dkHint.hidden && !qWhy.hidden && log.length === n1 + 1 &&
            rec.item === iId1 && rec.ok === false && rec.ans === '不知道' && rec.dk === 1 &&
            q.length >= 2 && q[0].id !== iId1 && q[q.length - 1].id === iId1,
            JSON.stringify({armed1, cancelled, armed2, clearedAway, clearedBack, armed3, armedAfterGo, rec}));
          click(nextBtn);
        } else { ck('dk-ingo-empty', false, '没遇到输入题'); ck('dk-enter', false, '没遇到输入题'); }
        // 3. 输入题直接点「不知道」按钮
        const hasInput2 = await findType('input');
        const iId2 = hasInput2 ? cur.item.id : '', iIdx2 = sess.cur, n2 = log.length;
        if (hasInput2) {
          click(dkBtn);
          const rec = log[n2], q = sess.phases[iIdx2].queue;
          ck('dk-input-btn', locked && dkRow.hidden && !qWhy.hidden && log.length === n2 + 1 &&
            rec.item === iId2 && rec.ok === false && rec.ans === '不知道' && rec.dk === 1 &&
            q.length >= 2 && q[0].id !== iId2 && q[q.length - 1].id === iId2,
            JSON.stringify({rec, qEnd: q[q.length - 1] && q[q.length - 1].id}));
        } else ck('dk-input-btn', false, '没遇到第二道输入题');
        // 4. 按 0 等于点「不知道」（2026-12-07 CYR-62）。键落在当时有焦点的元素上（atKey），和真的键盘一样。
        // 存下的那一条和点按钮存下的（上面第 1、3 步）字段一样；答完以后再按 0 什么都不存；带修饰键、自动重复、组字中的不认也不拦
        const keysOf = r => Object.keys(r || {}).filter(k => k !== 'plays' && k !== 'slow').sort().join(',');
        const sameDk = (r, ref, id) => !!r && !!ref && r.item === id && r.ok === false && r.ans === '不知道' && r.dk === 1 && r.d === ref.d && typeof r.ms === 'number' &&
          keysOf(r) === keysOf(ref) && ('plays' in r) === (itemById.get(id).skill === 'listening');
        if (locked) click(nextBtn);
        const hasChoice2 = await findType('choice');
        if (hasChoice2) {
          const id = cur.item.id, n4 = log.length, a4 = document.activeElement, a4s = a4 && (a4.id || a4.tagName);
          await tick(60);   // 上一道输入题的框刚藏起来时焦点还挂在它上面，浏览器下一次排版才把焦点拿走（真的按键之前总有这一下）
          // 快进时间、机器又忙时，60 毫秒里不一定排过一次版，焦点还挂在藏起来的框上（触摸模拟偶发 active=inBox->inBox）：
          // 读一次框的位置逼浏览器排版，再等它把焦点拿走，最多再等 1 秒；等不到照样往下查，这一项照旧不过
          for (let i = 0; i < 20 && document.activeElement === inBox && inBox.offsetParent === null; i++) await tick(50);
          const a4b = document.activeElement, a4bs = a4b && (a4b.id || a4b.tagName);
          const ig = [{ctrlKey: true}, {altKey: true}, {metaKey: true}, {repeat: true}, {isComposing: true}, {keyCode: 229}].map(o => atKey('0', o));
          const sNot = cur.item.skill === 'listening' ? null : atKey('s');   // 不是听力题：S 不做事也不拦
          const igOk = ig.every(ev => !ev.defaultPrevented) && (!sNot || !sNot.defaultPrevented) && !locked && log.length === n4;
          const ev = atKey('0');
          const rec = log[n4], hit = ev.defaultPrevented && locked && log.length === n4 + 1 && dkRow.hidden && !qWhy.hidden && sameDk(rec, log[n0], id);
          const evAfter = atKey('0');
          const after = !evAfter.defaultPrevented && log.length === n4 + 1;
          zeroDone.choice = true;
          ckK('key-0-choice', igOk && hit && after,
            `active=${a4s}->${a4bs} ig=${igOk}(${ig.map(e => +e.defaultPrevented).join('')}) hit=${hit} after=${after} rec=${JSON.stringify(rec)} ref=${JSON.stringify(log[n0])}`);
          click(nextBtn);
        } else ckK('key-0-choice', false, '没遇到第二道选择题');
        // 输入题：光标在框里时 S、0 照旧是打字（合成的按键不会真的往框里写字：这里看的是没被拦、没出声、没存；真的写进框里另用真按键核对）；
        // 光标不在框里时按小键盘的 0：存下正好一条「不知道」，再按什么都不存
        const hasInput3 = await findType('input');
        if (hasInput3) {
          const id = cur.item.id, n5 = log.length, plays0 = cur.plays;
          inBox.value = ''; inBox.focus({preventScroll: true});
          delete document.body.dataset.heard;
          const evS = atKey('s'), ev0 = atKey('0');
          const typing = document.activeElement === inBox && !evS.defaultPrevented && !ev0.defaultPrevented && cur.plays === plays0 &&
            !document.body.dataset.heard && log.length === n5 && !locked;
          zeroDone.typing = true;
          ckK('key-s0-typing', typing, `active=${document.activeElement && document.activeElement.id} dpS=${evS.defaultPrevented} dp0=${ev0.defaultPrevented} recs=${log.length - n5}`);
          // 空回车一次、光标离开输入框、再回到框里空回车一次（2026-12-07）：不存作答；离开时提示收起，回来不自己亮，第二下回车是重新数的第一下
          inBox.value = '';
          const hasF = document.hasFocus();
          const evA = atKey('Enter');
          const armA = evA.defaultPrevented && dkArmed && !dkHint.hidden && log.length === n5 && !locked;
          let blurs = 0; const countBlur = () => blurs++;
          inBox.addEventListener('blur', countBlur);
          inBox.blur();
          // 页面没有系统焦点时（无界面浏览器常这样，document.hasFocus() 是 false），浏览器不往页面发 focus、blur 事件：
          // 只好自己补发一个，这时查的是「收到 blur 以后怎么做」；浏览器真的发 blur 的那条路，要在有焦点时跑（blur 那一栏写着是哪一种）
          const real = blurs > 0;
          if (!real) inBox.dispatchEvent(new FocusEvent('blur'));
          inBox.removeEventListener('blur', countBlur);
          const offA = document.activeElement !== inBox && !dkArmed && dkHint.hidden;
          inBox.focus({preventScroll: true});
          const stillOff = document.activeElement === inBox && !dkArmed && dkHint.hidden;
          const evB = atKey('Enter');
          const armB = evB.defaultPrevented && dkArmed && !dkHint.hidden && log.length === n5 && !locked && !!cur && cur.item.id === id;
          blurDone.reset = true; blurDone.realBlur = real;
          ckK('dk-blur-reset', armA && offA && stillOff && armB,
            `hasFocus=${hasF} blur=${real ? '浏览器发的' : '自检补发的'} armA=${armA} offA=${offA} stillOff=${stillOff} armB=${armB} recs=${log.length - n5}`);
          // 按住 Esc 不放（2026-12-07）：一串自动重复的 Esc，光标在框里时还在框里，不在框里时也还在做题页、这题没答；
          // 有实体键盘时，接着新按一下 Esc 照旧只出框
          inBox.value = 'あ';
          const rIn = [1, 2, 3, 4, 5].map(() => atKey('Escape', {repeat: true}));
          await tick(OUT_MS + 60);
          const inKept = rIn.every(ev => ev.defaultPrevented) && document.activeElement === inBox && inBox.value === 'あ' && view === 'play' && shown === 'play' && !locked && log.length === n5;
          let fresh = true;
          if (hasKbd()) { const ev = atKey('Escape'); await tick(20); fresh = ev.defaultPrevented && document.activeElement !== inBox && inBox.value === 'あ' && view === 'play' && !locked; }
          inBox.blur(); inBox.value = '';
          const rOut = [1, 2, 3, 4, 5].map(() => atKey('Escape', {repeat: true}));
          await tick(OUT_MS + 60);
          const outKept = rOut.every(ev => ev.defaultPrevented) && view === 'play' && shown === 'play' && !!cur && cur.item.id === id && !locked && log.length === n5;
          escDone.held = true;
          ckK('esc-held', inKept && fresh && outKept, `in=${inKept} fresh=${fresh} out=${outKept} view=${view} active=${document.activeElement && (document.activeElement.id || document.activeElement.tagName)}`);
          inBox.blur();
          const ev = pressKey('0', {code: 'Numpad0'}, document.activeElement || document.body);
          const rec = log[n5], hit = ev.defaultPrevented && locked && log.length === n5 + 1 && sameDk(rec, log[n2], id);
          const after = !atKey('0').defaultPrevented && log.length === n5 + 1;
          zeroDone.input = true;
          ckK('key-0-input', hit && after, `hit=${hit} after=${after} active=${document.activeElement && (document.activeElement.id || document.activeElement.tagName)} rec=${JSON.stringify(rec)}`);
          click(nextBtn);
        } else { ckK('key-s0-typing', false, '没遇到第三道输入题'); ckK('dk-blur-reset', false, '没遇到第三道输入题'); ckK('esc-held', false, '没遇到第三道输入题'); ckK('key-0-input', false, '没遇到第三道输入题'); }
        renderWrongs();
        ck('dk-wrongs-text', wList.textContent.includes('你点了不知道') && !wList.textContent.includes('你答了「不知道」'), wList.textContent.slice(0, 80));
        await toHome(back);
        await settle();
        const diskDk = await (await fetch('/api/state')).json();
        const savedDk = diskDk.log.filter(r => r.dk === 1 && r.ok === false && r.ans === '不知道');
        ck('dk-disk', Array.isArray(diskDk.accepts) && diskDk.accepts.includes('dk') &&
          [cId, iId1, iId2].every(id => savedDk.some(r => r.item === id)),
          JSON.stringify({accepts: diskDk.accepts, saved: savedDk.map(r => r.item)}));
        out.dk = {choice: cId, inputEnter: iId1, inputBtn: iId2, onDisk: savedDk.length};
      } finally {
        log = keep.log; pickRecs = keep.pickRecs; extra = keep.extra; dayMin = keep.dayMin;
        summaryFired = keep.summaryFired; answeredThisVisit = keep.answeredThisVisit; mode = keep.mode; group = keep.group;
        recompute(); renderHome();
      }
    }
    ckK('keys-s0-checked', Object.values(slowDone).every(Boolean) && Object.values(zeroDone).every(Boolean), JSON.stringify({slowDone, zeroDone}));   // S、0 那几项真的跑到了（2026-12-07 CYR-62）
    ckK('esc-held-checked', escDone.held, JSON.stringify(escDone));   // 按住 Esc 那一项真的跑到了（2026-12-07）
    ckK('dk-blur-checked', blurDone.reset, JSON.stringify(blurDone));   // 离开输入框作废空回车那一项真的跑到了（2026-12-07）
    // 先出新题（&newfirst，2026-11-28）：在测试进度上种 3 道昨天答错的文法题（保证今天到期，不受 firstGap/probeWait 影响），
    // 走完一整份「新的 → 热身 → 剩下的新题」课表，核对阶段先后、每阶段题数、颜色、复习换阶段台词不带「先」、每次换阶段横幅序号从旧到新滚。
    const wantRescue = new URLSearchParams(location.search).has('rescue');
    const wantClinic = new URLSearchParams(location.search).has('clinic');
    if (Core.newFirstOf(cfg.engine) > 0 && !Core.rescueFirstOf(cfg.engine) && !Core.knownLastOn(cfg.engine) && !wantRescue) {   // knownLast 开着时 newFirst 也让位（CYR-79）
      const nf = Core.newFirstOf(cfg.engine);
      const WANT_HUE = {first: 'var(--phase-warm)', review: 'var(--phase-warm)', vocab: 'var(--phase-vocab)', grammar: 'var(--phase-grammar)', listening: 'var(--phase-listen)'};
      const keep = {log, pickRecs, extra, dayMin, summaryFired, answeredThisVisit, mode, group, fetch: window.fetch};
      const yDay = Core.addDays(today, -1);
      const revItems = pool().filter(i => i.skill === 'grammar').slice(0, 3);
      const yLog = revItems.map((it, idx) => ({t: Date.now() - 864e5 + idx * 1000, d: yDay, item: it.id, ok: false, ans: 'x', ms: 3000}));
      window.fetch = (u, o) => (o && o.method === 'POST' && String(u).includes('/api/review')
        ? Promise.resolve(new Response('{"ok":true}', {status: 200, headers: {'Content-Type': 'application/json'}}))
        : keep.fetch(u, o));
      try {
        log = yLog; pickRecs = yLog; extra = 0; dayMin = 0; summaryFired = false; answeredThisVisit = false; mode = 'day'; group = null;
        recompute(); renderHome();
        const offCfg = Object.assign({}, cfg, {engine: Object.assign({}, cfg.engine, {newFirst: 0})});
        const planOff = Core.buildPlan(pool(), pickRecs, today, offCfg, 0, 0);
        const wantNew = planOff.phases.filter(p => p.key !== 'review').reduce((s, p) => s + p.items.length, 0);
        const wantPhases = dayPlan.phases.map(p => [p.key, p.name, p.items.length]);
        const keys = dayPlan.phases.map(p => p.key);
        const tailN = dayPlan.phases.slice(2).reduce((s, p) => s + p.items.length, 0);
        ck('nf-order', keys[0] === 'first' && keys[1] === 'review' && keys.length >= 3 && new Set(keys).size === keys.length, keys.join());
        ck('nf-counts', dayPlan.phases[0].name === '新的' && dayPlan.phases[0].items.length === Math.min(nf, wantNew) &&
          dayPlan.phases[1].items.length === revItems.length && tailN > 0 && dayPlan.phases[0].items.length + tailN === wantNew && dayPlan.total === planOff.total,
          JSON.stringify(wantPhases));
        ck('nf-home-chips', tCard.textContent.includes(`新的${dayPlan.phases[0].items.length}`) && tCard.textContent.includes(`热身${revItems.length}`), tCard.textContent.slice(0, 80));
        await startVia(tCard, '今天的课表');
        ck('nf-start', barList() === dayPlan.phases.map(p => p.name).concat('结算').join(',') && curText() === `新的0/${dayPlan.phases[0].items.length}` &&
          VIEWS.play.style.getPropertyValue('--pc') === WANT_HUE.first && VIEWS.play.style.getPropertyValue('--pon') === 'var(--on-phase-warm)' && bTitle.textContent === '开局',
          `${barList()} | ${curText()} | ${VIEWS.play.style.getPropertyValue('--pc')} | ${bTitle.textContent}`);
        const visited = [], banners = [];
        let lastI = -1;
        for (let g = 0; cur && g < 300; g++) {
          if (sess.cur !== lastI) {
            const ph = sess.phases[sess.cur];
            visited.push([ph.key, ph.total]);
            if (lastI >= 0) {
              const fromTxt = bTag.textContent, titleTxt = bTitle.textContent, jaTxt = bJa.textContent;
              // 每个阶段都实测滚动以后的 DOM 读数，并核对当前阶段颜色变量
              await tick(1100);
              const toTxt = bTag.textContent, pcVal = VIEWS.play.style.getPropertyValue('--pc');
              banners.push({from: lastI + 1, to: sess.cur + 1, title: titleTxt, ja: jaTxt, tag0: fromTxt, tag1: toTxt, pc: pcVal});
              ck(`nf-banner-${ph.key}`, titleTxt === ph.name && fromTxt === `${lastI + 1}/${plan.phases.length + 1}` &&
                toTxt === `${sess.cur + 1}/${plan.phases.length + 1}` && pcVal === WANT_HUE[ph.key] &&
                (ph.key !== 'review' || !/^(まずは|復習から)/.test(jaTxt)),
                JSON.stringify(banners[banners.length - 1]));
            }
            lastI = sess.cur;
          }
          const it = cur.item;
          if (it.type === 'choice') click($$('.opt').find(b => b.dataset.v === it.answer));
          else { inBox.value = it.accept[0]; inForm.requestSubmit(); }
          click(nextBtn);
        }
        await tick(900);
        ck('nf-done', sess.done && sess.cleared === plan.total && !sumEl.hidden && qText.textContent === '今天的课表做完了' &&
          JSON.stringify(visited) === JSON.stringify(plan.phases.map(p => [p.key, p.items.length])), JSON.stringify({visited, cleared: sess.cleared, total: plan.total}));
        ck('nf-end-prog', !endProg.hidden && $$('.cb-row', cbList).length === revItems.length && longRow.textContent.includes('隔 1 天'),
          `${endProg.hidden} ${$$('.cb-row', cbList).length} ${longRow.textContent.slice(0, 60)}`);
        out.newFirst = {nf, phases: wantPhases, banners, done: sess.done, cleared: sess.cleared};
        await toHome(toHomeBtn);
        await settle();
      } finally {
        window.fetch = keep.fetch;
        log = keep.log; pickRecs = keep.pickRecs; extra = keep.extra; dayMin = keep.dayMin;
        summaryFired = keep.summaryFired; answeredThisVisit = keep.answeredThisVisit; mode = keep.mode; group = keep.group;
        recompute(); renderHome();
      }
    }
    // 一天三段 + 文法同点限量（&rescue）：在测试进度上种 26 条往日答错记录（同一个文法点 5 道、不同词的非摸底单词 15 道、其余不同知识点 6 道，全保证今天到期），
    // pointCap: 3 让出同点多出的 2 道，余 24 道拆成「快忘的 20 → 新题各阶段 → 拖久的 4 → 结算」，核对阶段条、颜色、第一段全到期、主界面复习数、整组做完结算、记录无新字段。
    // knownLast 开着时 rescueFirst 让位（CYR-79），这一项不跑，三段由下面 kl-* 那一项查
    if ((wantRescue || Core.rescueFirstOf(cfg.engine) > 0) && !Core.knownLastOn(cfg.engine)) {
      const rf = Core.rescueFirstOf(cfg.engine), pc = Core.pointCapOf(cfg.engine);
      const rfOn = rf > 0, pcOn = pc > 0, needPc = wantRescue || pcOn;
      const rcFails0 = fails.length;
      ck('rc-rf-on', rfOn, `rf=${rf}`);
      if (needPc) ck('rc-pc-on', pcOn, `pc=${pc}`);
      if (!rfOn) {
        out.rescue = {rf, pc, ok: false};
      } else {
        const keep = {log, pickRecs, extra, dayMin, summaryFired, answeredThisVisit, mode, group, fetch: window.fetch};
        const allPool = pool();
        const d3 = Core.addDays(today, -3), yDay = Core.addDays(today, -1);
        const gByPt = new Map();
        for (const it of allPool) {
          if (it.skill !== 'grammar' || it.points.length !== 1) continue;
          const p = it.points[0];
          if (!gByPt.has(p)) gByPt.set(p, []);
          gByPt.get(p).push(it);
        }
        const multiEntry = [...gByPt.entries()].find(([, arr]) => arr.length >= 5);
        const multiPt = multiEntry ? multiEntry[0] : null;
        const multiItems = multiEntry ? multiEntry[1].slice(0, 5) : [];
        const seenW = new Set(), vocabSeed = [];
        for (const it of allPool) {
          if (it.skill !== 'vocab' || it.probe) continue;
          const w = Core.wordKey(it);
          if (seenW.has(w)) continue;
          seenW.add(w); vocabSeed.push(it);
          if (vocabSeed.length >= 15) break;
        }
        const usedId = new Set([...multiItems, ...vocabSeed].map(i => i.id));
        const usedPts = new Set(multiItems.flatMap(i => i.points));
        const extraSeed = [];
        for (const it of allPool) {
          if (usedId.has(it.id) || it.probe) continue;
          if (it.skill === 'grammar') {
            if (it.points.some(p => usedPts.has(p))) continue;
            for (const p of it.points) usedPts.add(p);
          } else if (it.skill === 'vocab') {
            const w = Core.wordKey(it);
            if (seenW.has(w)) continue;
            seenW.add(w);
          }
          extraSeed.push(it); usedId.add(it.id);
          if (extraSeed.length >= 6) break;
        }
        let t0 = Date.now() - 3 * 864e5;
        const seedLog = [];
        for (const it of [...multiItems, ...vocabSeed]) seedLog.push({t: t0++, d: d3, item: it.id, ok: false, ans: 'x', ms: 3000});
        for (const it of extraSeed) seedLog.push({t: t0++, d: yDay, item: it.id, ok: false, ans: 'x', ms: 3000});
        const postedRecs = [];
        window.fetch = (u, o) => {
          if (o && o.method === 'POST' && String(u).includes('/api/review')) {
            try { postedRecs.push(JSON.parse(o.body)); } catch (e) {}
            return Promise.resolve(new Response('{"ok":true}', {status: 200, headers: {'Content-Type': 'application/json'}}));
          }
          return keep.fetch(u, o);
        };
        try {
          log = seedLog.slice(); pickRecs = log; extra = 0; dayMin = 0; summaryFired = false; answeredThisVisit = false; mode = 'day'; group = null;
          recompute(); renderHome();
          const beforeSt = Core.replay(seedLog, today, cfg.engine, allPool);
          const keys = dayPlan.phases.map(p => p.key), names = dayPlan.phases.map(p => p.name);
          const rescuePh = dayPlan.phases.find(p => p.key === 'rescue'), revPh = dayPlan.phases.find(p => p.key === 'review');
          const allRev = [...(rescuePh ? rescuePh.items : []), ...(revPh ? revPh.items : [])];
          const ptCounts = new Map();
          for (const it of allRev) if (it.skill === 'grammar') for (const p of it.points) ptCounts.set(p, (ptCounts.get(p) || 0) + 1);
          const pcCapOk = pcOn && [...ptCounts.values()].every(n => n <= pc);
          const droppedMulti = multiPt ? multiItems.length - (ptCounts.get(multiPt) || 0) : 0;
          const pcDropOk = pcOn && !!multiPt && multiItems.length > pc && droppedMulti === multiItems.length - pc;
          const pcOk = !needPc || (pcOn && pcCapOk && pcDropOk);
          const allRescueDue = !!rescuePh && rescuePh.items.every(it => { const s = beforeSt.get(it.id); return !!s && s.due <= today; });
          const expectedRev = (pcOn ? Math.min(multiItems.length, pc) : multiItems.length) + vocabSeed.length + extraSeed.length;
          const midKeys = keys.slice(1, revPh ? -1 : keys.length);
          const headKeyOk = keys[0] === 'rescue' && names[0] === '快忘的';
          const noFirstOk = !keys.includes('first');
          const midOk = midKeys.length > 0 && midKeys.every(k => k === 'place' || k === 'vocab' || k === 'grammar' || k === 'listening');
          const tailKeyOk = !!revPh && keys[keys.length - 1] === 'review' && names[names.length - 1] === '拖久的';
          const rescueCountOk = !!rescuePh && rescuePh.items.length === Math.min(rf, expectedRev);
          const tailCountOk = !!revPh && revPh.items.length === expectedRev - Math.min(rf, expectedRev) && revPh.items.length > 0;
          const orderOk = headKeyOk && noFirstOk && midOk && tailKeyOk && rescueCountOk && tailCountOk;
          const phaseSummary = JSON.stringify(dayPlan.phases.map(p => [p.key, p.name, p.items.length]));
          ck('rc-head-phase', headKeyOk, phaseSummary);
          ck('rc-no-first', noFirstOk, keys.join(','));
          ck('rc-mid-phases', midOk, midKeys.join(','));
          ck('rc-tail-phase', tailKeyOk, phaseSummary);
          ck('rc-head-count', rescueCountOk, phaseSummary);
          ck('rc-tail-count', tailCountOk, phaseSummary);
          if (needPc) {
            ck('rc-pc-cap', pcCapOk, `pc=${pc} max=${Math.max(0, ...ptCounts.values())}`);
            ck('rc-pc-drop', pcDropOk, `pc=${pc} multi=${multiPt} total=${multiItems.length} dropped=${droppedMulti}`);
          }
          ck('rc-due', allRescueDue, String(allRescueDue));
          {
            const q = queueOf(daySess), rvN = allRev.length, plN = daySess.phases.filter(p => p.key === 'place').reduce((n, p) => n + p.queue.length, 0);
            ck('rc-home-nums', tNums().slice(0, 2).join() === [q.length - rvN - plN, rvN].join(), tNums().join());
            ck('rc-home-rescue-chip', tCard.textContent.includes('快忘的'), tCard.textContent.slice(0, 80));
            ck('rc-home-review-chip', tCard.textContent.includes('拖久的'), tCard.textContent.slice(0, 80));
          }
          await startVia(tCard, '今天的课表');
          const rescueHue = VIEWS.play.style.getPropertyValue('--pc'), rescueOn = VIEWS.play.style.getPropertyValue('--pon');
          ck('rc-start-bar', barList() === names.concat('结算').join(','), barList());
          ck('rc-start-cur', curText() === `快忘的0/${rescuePh.items.length}`, curText());
          ck('rc-start-hue', rescueHue === HUE.review[0], rescueHue);
          ck('rc-start-on', rescueOn === HUE.review[1], rescueOn);
          // 答完第一段第 1 题后回主界面，确认「复习还剩」把快忘的和拖久的合在一起算
          {
            const it = cur.item;
            if (it.type === 'choice') click($$('.opt').find(b => b.dataset.v === it.answer));
            else { inBox.value = it.accept[0]; inForm.requestSubmit(); }
            click(nextBtn);
            await toHome(back);
            ck('rc-half-state', dayState() === 'half', dayState());
            ck('rc-half-rv-num', tNums()[0] === String(allRev.length - 1), tNums().join());
            ck('rc-half-rv-label', tCard.textContent.includes('复习还剩'), tCard.textContent.slice(0, 80));
            ck('rc-half-done-1', tCard.textContent.includes('做完 1'), tCard.textContent.slice(0, 80));
            await startVia(go, '今天的课表');
          }
          let reviewHue = '', reviewTitle = '', reviewJa = '', lastI = sess.cur;
          for (let g = 0; cur && g < 400; g++) {
            if (sess.cur !== lastI) {
              const ph = sess.phases[sess.cur];
              const titleTxt = bTitle.textContent, jaTxt = bJa.textContent;
              await tick(1100);
              const pcVal = VIEWS.play.style.getPropertyValue('--pc');
              if (ph.key === 'review') {
                reviewHue = pcVal;
                reviewTitle = titleTxt;
                reviewJa = jaTxt;
              }
              lastI = sess.cur;
            }
            const it = cur.item;
            if (it.type === 'choice') click($$('.opt').find(b => b.dataset.v === it.answer));
            else { inBox.value = it.accept[0]; inForm.requestSubmit(); }
            click(nextBtn);
          }
          await tick(900);
          const reviewTitleOk = reviewTitle === '拖久的';
          const reviewHueOk = reviewHue === HUE.review[0];
          const reviewSameHueOk = reviewHue === rescueHue;
          const reviewJaOk = !!reviewJa && !/^(まずは|復習から)/.test(reviewJa);
          ck('rc-review-title', reviewTitleOk, reviewTitle);
          ck('rc-review-hue', reviewHueOk, reviewHue);
          ck('rc-review-same-hue', reviewSameHueOk, `rescue=${rescueHue} review=${reviewHue}`);
          ck('rc-review-ja', reviewJaOk, reviewJa);
          ck('rc-done-flag', sess.done, String(sess.done));
          ck('rc-done-cleared', sess.cleared === plan.total, `${sess.cleared}/${plan.total}`);
          ck('rc-done-sum', !sumEl.hidden, String(sumEl.hidden));
          ck('rc-done-title', qText.textContent === '今天的课表做完了', qText.textContent);
          const KNOWN_KEYS = new Set(['t', 'd', 'item', 'ok', 'ans', 'ms', 'plays', 'slow', 'dk', 'drill', 'place']);
          const newRecs = log.slice(seedLog.length);
          const postedCountOk = postedRecs.length === plan.total;
          const postedFieldsOk = postedRecs.every(r => Object.keys(r).every(k => KNOWN_KEYS.has(k)));
          const memFieldsOk = newRecs.every(r => Object.keys(r).every(k => KNOWN_KEYS.has(k)));
          const noNewFields = postedCountOk && postedFieldsOk && memFieldsOk;
          ck('rc-posted-count', postedCountOk, `posted=${postedRecs.length}/${plan.total}`);
          ck('rc-posted-fields', postedFieldsOk, [...new Set(postedRecs.flatMap(r => Object.keys(r)))].join(','));
          ck('rc-mem-fields', memFieldsOk, [...new Set(newRecs.flatMap(r => Object.keys(r)))].join(','));
          const reviewBannerOk = reviewTitleOk && reviewHueOk && reviewSameHueOk && reviewJaOk;
          const doneOk = sess.done && sess.cleared === plan.total && !sumEl.hidden && qText.textContent === '今天的课表做完了';
          out.rescue = {
            rf, pc, phases: dayPlan.phases.map(p => [p.key, p.name, p.items.length]),
            rescueHue, reviewHue, droppedMulti, posted: postedRecs.length, noNewFields, done: sess.done, cleared: sess.cleared,
            ok: rfOn && orderOk && pcOk && allRescueDue && reviewBannerOk && doneOk && noNewFields && fails.length === rcFails0,
          };
          await toHome(toHomeBtn);
          await settle();
        } finally {
          window.fetch = keep.fetch;
          log = keep.log; pickRecs = keep.pickRecs; extra = keep.extra; dayMin = keep.dayMin;
          summaryFired = keep.summaryFired; answeredThisVisit = keep.answeredThisVisit; mode = keep.mode; group = keep.group;
          recompute(); renderHome();
        }
      }
    }
    // 先答错过的、再新题、熟的最后（knownLast 开着时，CYR-79 第二轮）：种 3 道昨天答错的文法题（不熟的）和 3 道一路答对、间隔 >= 7、今天到期的文法题（熟的），
    // 核对课表是「快忘的（不熟的）→ 新题各阶段 → 拖久的（熟的）」、没有 first、主界面的数和阶段名、阶段条、颜色，整份做完结算。
    if (Core.knownLastOn(cfg.engine)) {
      const keep = {log, pickRecs, extra, dayMin, summaryFired, answeredThisVisit, mode, group, fetch: window.fetch};
      const allPool = pool(), gram = allPool.filter(i => i.skill === 'grammar');
      const weakItems = gram.slice(0, 3), knownItems = gram.slice(3, 6);
      const klFails0 = fails.length;
      let t0 = Date.now() - 60 * 864e5;
      const seedLog = [];
      for (const k of [60, 50, 40]) for (const it of knownItems) seedLog.push({t: t0++, d: Core.addDays(today, -k), item: it.id, ok: true, ans: it.answer, ms: 3000});
      t0 = Date.now() - 864e5;
      for (const it of weakItems) seedLog.push({t: t0++, d: Core.addDays(today, -1), item: it.id, ok: false, ans: 'x', ms: 3000});
      window.fetch = (u, o) => (o && o.method === 'POST' && String(u).includes('/api/review')
        ? Promise.resolve(new Response('{"ok":true}', {status: 200, headers: {'Content-Type': 'application/json'}}))
        : keep.fetch(u, o));
      try {
        log = seedLog.slice(); pickRecs = log; extra = 0; dayMin = 0; summaryFired = false; answeredThisVisit = false; mode = 'day'; group = null;
        recompute(); renderHome();
        const st0 = Core.replay(seedLog, today, cfg.engine, allPool);
        const isKnown = it => { const s = st0.get(it.id); return !!s && s.lapses === 0 && s.interval >= 7 && s.due <= today; };
        const keys = dayPlan.phases.map(p => p.key), names = dayPlan.phases.map(p => p.name);
        const head = dayPlan.phases.find(p => p.key === 'rescue'), tail = dayPlan.phases.find(p => p.key === 'review');
        const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
        const phaseSummary = JSON.stringify(dayPlan.phases.map(p => [p.key, p.name, p.items.length]));
        ck('kl-seed-known', knownItems.every(isKnown), JSON.stringify(knownItems.map(it => st0.get(it.id))));
        ck('kl-head', keys[0] === 'rescue' && names[0] === '快忘的' && !!head && sameSet(head.items.map(i => i.id), weakItems.map(i => i.id)), phaseSummary);
        ck('kl-tail', keys[keys.length - 1] === 'review' && names[names.length - 1] === '拖久的' && !!tail && sameSet(tail.items.map(i => i.id), knownItems.map(i => i.id)), phaseSummary);
        ck('kl-mid', !keys.includes('first') && keys.length >= 3 && keys.slice(1, -1).every(k => k === 'place' || k === 'vocab' || k === 'grammar' || k === 'listening'), keys.join());
        {
          const q = queueOf(daySess), rvN = weakItems.length + knownItems.length;
          ck('kl-home-nums', tNums().slice(0, 2).join() === [q.length - rvN, rvN].join(), tNums().join());
          ck('kl-home-chips', tCard.textContent.includes(`快忘的${weakItems.length}`) && tCard.textContent.includes(`拖久的${knownItems.length}`), tCard.textContent.slice(0, 120));
        }
        await startVia(tCard, '今天的课表');
        ck('kl-start', barList() === names.concat('结算').join(',') && curText() === `快忘的0/${weakItems.length}` && VIEWS.play.style.getPropertyValue('--pc') === HUE.review[0],
          `${barList()} | ${curText()} | ${VIEWS.play.style.getPropertyValue('--pc')}`);
        const visited = [];
        let lastI = -1, tailTitle = '', tailHue = '';
        for (let g = 0; cur && g < 400; g++) {
          if (sess.cur !== lastI) {
            const ph = sess.phases[sess.cur];
            visited.push([ph.key, ph.total]);
            if (lastI >= 0 && ph.key === 'review') { tailTitle = bTitle.textContent; await tick(1100); tailHue = VIEWS.play.style.getPropertyValue('--pc'); }
            lastI = sess.cur;
          }
          const it = cur.item;
          if (it.type === 'choice') click($$('.opt').find(b => b.dataset.v === it.answer));
          else { inBox.value = it.accept[0]; inForm.requestSubmit(); }
          click(nextBtn);
        }
        await tick(900);
        ck('kl-tail-banner', tailTitle === '拖久的' && tailHue === HUE.review[0], `${tailTitle} ${tailHue}`);
        ck('kl-done', sess.done && sess.cleared === plan.total && !sumEl.hidden && qText.textContent === '今天的课表做完了' &&
          JSON.stringify(visited) === JSON.stringify(plan.phases.map(p => [p.key, p.items.length])), JSON.stringify({visited, cleared: sess.cleared, total: plan.total}));
        out.knownLast = {phases: dayPlan.phases.map(p => [p.key, p.name, p.items.length]), visited, done: sess.done, cleared: sess.cleared, ok: fails.length === klFails0};
        await toHome(toHomeBtn);
        await settle();
      } finally {
        window.fetch = keep.fetch;
        log = keep.log; pickRecs = keep.pickRecs; extra = keep.extra; dayMin = keep.dayMin;
        summaryFired = keep.summaryFired; answeredThisVisit = keep.answeredThisVisit; mode = keep.mode; group = keep.group;
        recompute(); renderHome();
      }
    }
    // 摸底并进每天的课表（&placeday）：种昨天的记录让非摸底新单词只剩 5 个词（不够新单词名额），并种 3 道昨天答错的文法题触发「新的 + 摸底 + 热身 + 其余」；
    // 验阶段先后、单独摸底入口隐藏、accepts 缺 place 时不出摸底阶段、课表摸底答错/不知道/答对各只存 1 条带 place:1 且不重问、结算出现认得/不认得行、回主界面和再来一组不再冒摸底题。
    if (Core.placePerDayOf(cfg.engine) > 0) {
      const ppd = Core.placePerDayOf(cfg.engine);
      const keep = {log, pickRecs, extra, dayMin, summaryFired, answeredThisVisit, mode, group, fetch: window.fetch};
      const yDay = Core.addDays(today, -1);
      const allPool = pool();
      const probeWords = new Set(allPool.filter(i => i.probe && i.skill === 'vocab').map(Core.wordKey));
      const openVocab = allPool.filter(i => i.skill === 'vocab' && !probeWords.has(Core.wordKey(i)));
      const keepOpenWords = new Set([...new Set(openVocab.map(Core.wordKey))].slice(0, 5));
      const revItems = allPool.filter(i => i.skill === 'grammar').slice(0, 3);
      let t0 = Date.now() - 864e5;
      const seedLog = [];
      for (const it of openVocab) if (!keepOpenWords.has(Core.wordKey(it))) seedLog.push({t: t0++, d: yDay, item: it.id, ok: true, ans: it.answer, ms: 3000});
      for (const it of revItems) seedLog.push({t: t0++, d: yDay, item: it.id, ok: false, ans: 'x', ms: 3000});
      window.fetch = (u, o) => (o && o.method === 'POST' && String(u).includes('/api/review')
        ? Promise.resolve(new Response('{"ok":true}', {status: 200, headers: {'Content-Type': 'application/json'}}))
        : keep.fetch(u, o));
      try {
        log = seedLog.slice(); pickRecs = log; extra = 0; dayMin = 0; summaryFired = false; answeredThisVisit = false; mode = 'day'; group = null;
        recompute(); renderHome();
        const keys = dayPlan.phases.map(p => p.key);
        const probeIds = Array.isArray(dayPlan.probes) ? dayPlan.probes.slice() : [];
        const wantFresh = dayPlan.phases.filter(p => p.key !== 'review' && p.key !== 'rescue' && p.key !== 'place').reduce((s, p) => s + p.items.length, 0);
        // 开着 knownLast 或 rescueFirst 时，种的 3 道答错的文法题是第一段「快忘的」，摸底排在它后面，没有 first（CYR-79）
        const pdSeg = Core.knownLastOn(cfg.engine) || Core.rescueFirstOf(cfg.engine) > 0;
        const pdHeadOk = pdSeg ? keys[0] === 'rescue' && keys[1] === 'place' && !keys.includes('first') && keys.length >= 3
          : keys[0] === 'first' && keys[1] === 'place' && keys[2] === 'review' && keys.length >= 4;
        ck('pd-order', pdHeadOk && probeIds.length === ppd, `${keys.join()} probes=${probeIds.length}`);
        ck('pd-home', ePlace.hidden && placeLeft() === 0 && tCard.textContent.includes(`摸底${ppd}`) &&
          tNums().slice(0, 3).join() === [wantFresh, revItems.length, ppd].join(), `${ePlace.hidden} ${tNums().join()}`);
        // accepts 不认得 place 时，课表里不出摸底阶段
        const hadPlace = accepts.has('place');
        accepts.delete('place'); recompute();
        const noPlaceOk = dayPlan.phases.every(p => p.key !== 'place') && !dayPlan.probes;
        if (hadPlace) accepts.add('place');
        recompute(); renderHome();
        ck('pd-accepts-guard', noPlaceOk, String(noPlaceOk));
        // 点开始：核对启动画面带摸底，跳过后走完所有阶段
        click(tCard); await tick(260);
        const launchHasPlace = launching && lNums.textContent.includes(`${ppd}摸底`) && lChips.textContent.includes(`摸底${ppd}`);
        press('1'); await tick(60);
        ck('pd-launch', launchHasPlace && view === 'play' && mode === 'day', `${launchHasPlace} ${lNums.textContent}`);
        let placeBannerOk = false, placeDone = 0, noReaskOk = true, noLevelUpInPlace = true;
        const placeLines = new Set(LINES.group.place.v.map(x => x.ja));
        for (let g = 0; cur && g < 300; g++) {
          const it = cur.item, ph = sess.phases[sess.cur];
          if (ph.key === 'place') {
            if (placeDone === 0) {
              placeBannerOk = bTitle.textContent === '摸底' && placeLines.has(bJa.textContent) && VIEWS.play.style.getPropertyValue('--pc') === HUE.place[0];
            }
            const beforeCleared = ph.cleared;
            if (placeDone === 0) {
              if (it.type === 'choice') click($$('.opt').find(b => b.dataset.v !== it.answer));
              else { inBox.value = 'まちがい'; inForm.requestSubmit(); }
            } else if (placeDone === 1) {
              click(dkBtn);
            } else {
              if (it.type === 'choice') click($$('.opt').find(b => b.dataset.v === it.answer));
              else { inBox.value = it.accept[0]; inForm.requestSubmit(); }
            }
            const phNow = sess.phases.find(p => p.key === 'place');
            if (!phNow || phNow.cleared !== beforeCleared + 1 || phNow.queue.some(x => x.id === it.id)) noReaskOk = false;
            if (bTitle.textContent.includes('晋升')) noLevelUpInPlace = false;
            placeDone++;
            click(nextBtn);
          } else {
            if (it.type === 'choice') click($$('.opt').find(b => b.dataset.v === it.answer));
            else { inBox.value = it.accept[0]; inForm.requestSubmit(); }
            click(nextBtn);
          }
        }
        await tick(2600);
        const todayPlaceRecs = probeIds.map(id => log.filter(r => r.d === today && r.item === id));
        const recCountsOk = todayPlaceRecs.every(a => a.length === 1 && a[0].place === 1);
        const r0 = todayPlaceRecs[0] && todayPlaceRecs[0][0], r1 = todayPlaceRecs[1] && todayPlaceRecs[1][0];
        const kindsOk = !!r0 && r0.ok === false && !r0.dk && !!r1 && r1.ok === false && r1.dk === 1 && r1.ans === '不知道' &&
          todayPlaceRecs.slice(2).every(a => a[0] && a[0].ok === true);
        ck('pd-place-run', placeBannerOk && placeDone === ppd && noReaskOk && noLevelUpInPlace && recCountsOk && kindsOk,
          JSON.stringify({placeBannerOk, placeDone, noReaskOk, noLevelUpInPlace, recCountsOk, kindsOk}));
        const wantReg = plan.total - ppd, wantKnown = ppd - 2;
        const pdStartStats = Core.pointStats(content.points, content.items, Core.replay(log, today, cfg.engine, content.items), today);
        const pdNoPlStats = Core.pointStats(content.points, content.items, Core.replay(log.filter(r => !(r.d === today && Core.isPlace(r))), undefined, cfg.engine, content.items), today);
        const pdRawUps = content.points.filter(p => stats.get(p.id).level > pdStartStats.get(p.id).level).map(p => p.id);
        const pdRealUps = content.points.filter(p => pdNoPlStats.get(p.id).level > pdStartStats.get(p.id).level).map(p => p.id);
        const pdPlaceOnlyUps = pdRawUps.filter(id => !pdRealUps.includes(id));
        const upBadgeIds = [...cardsEl.querySelectorAll('.card')].filter(c => c.querySelector('.up')).map(c => c.dataset.id);
        ck('pd-summary', !sumEl.hidden && qText.textContent === '今天的课表做完了' &&
          sumEl.firstChild.firstChild.textContent === String(wantReg) && sess.distinct === wantReg &&
          sess.placeKnown === wantKnown && sess.placeUnknown === 2 &&
          sumEl.textContent.includes(`${wantKnown}个词摸底认得`) && sumEl.textContent.includes('另 2 个不认得，明天开始学') &&
          weakEl.hidden && wList.hidden && !endProg.hidden,
          `${sumEl.textContent.slice(0, 120)} weak=${weakEl.hidden} wList=${wList.hidden}`);
        // 摸底有不认得的：结算横幅不是「全对」，而是「今日完成」
        ck('pd-not-perfect', bTitle.textContent === '今日完成' && seal.textContent === '本日完了', `${bTitle.textContent}|${seal.textContent}`);
        // 结算「个知识点晋升」与右侧卡片「晋升」标均不含摸底带来的升级
        ck('pd-no-place-promo', pdPlaceOnlyUps.length > 0 && sumEl.textContent.includes(`${pdRealUps.length}个知识点晋升`) &&
          pdPlaceOnlyUps.every(id => !upBadgeIds.includes(id)) && upBadgeIds.every(id => pdRealUps.includes(id)),
          JSON.stringify({raw: pdRawUps.length, real: pdRealUps.length, placeOnly: pdPlaceOnlyUps, badges: upBadgeIds}));
        await toHome(toHomeBtn);
        const homeDoneOk = dayState() === 'done' && tCard.textContent.includes('做完了') && ePlace.hidden && daySess.phases.every(p => p.queue.length === 0);
        // 再来一组：摸底题不翻倍、不再重出
        extra += cfg.newPerDay; recompute();
        const extraPlacePh = daySess.phases.find(p => p.key === 'place');
        const extraOk = Array.isArray(dayPlan.probes) && dayPlan.probes.join() === probeIds.join() && !!extraPlacePh && extraPlacePh.queue.length === 0;
        ck('pd-after-done', homeDoneOk && extraOk, `${homeDoneOk} ${extraOk}`);
        // 极端的一天：课表里 0 道常规题、只有摸底题，做完后主界面不出 0%
        {
          let t1 = Date.now() - 864e5;
          const onlyLog = [];
          for (const it of allPool) if (!(it.skill === 'vocab' && probeWords.has(Core.wordKey(it)))) onlyLog.push({t: t1++, d: yDay, item: it.id, ok: true, ans: it.answer, ms: 3000});
          log = onlyLog; pickRecs = log; extra = 0; dayMin = 0; mode = 'day'; group = null;
          recompute();
          const onlyProbes = Array.isArray(dayPlan.probes) ? dayPlan.probes.slice() : [];
          let t2 = Date.now();
          for (const id of onlyProbes) addRec({t: t2++, d: today, item: id, ok: true, place: 1, ans: 'x', ms: 2000});
          recompute(); renderHome();
          ck('pd-only-place-no-pct', dayPlan.phases.length === 1 && dayPlan.phases[0].key === 'place' && onlyProbes.length === ppd &&
            dayState() === 'done' && daySess.distinct === 0 && !tCard.textContent.includes('%') && tNums()[1] === '–',
            `${dayPlan.phases.map(p => p.key).join()} ${dayState()} ${tNums().join()}`);
        }
        out.placeDay = {ppd, phases: keys, placeDone, known: wantKnown, unknown: 2, placeOnlyUps: pdPlaceOnlyUps, ok: homeDoneOk && extraOk && recCountsOk && kindsOk};
        await settle();
      } finally {
        window.fetch = keep.fetch;
        log = keep.log; pickRecs = keep.pickRecs; extra = keep.extra; dayMin = keep.dayMin;
        summaryFired = keep.summaryFired; answeredThisVisit = keep.answeredThisVisit; mode = keep.mode; group = keep.group;
        recompute(); renderHome();
      }
    }
    // 专注范围（&focus）：范围和长度现找。候选知识点（种子题的、今天课表里新题的、带没摸过底的词的）配上 LEN_OPTS 的每个长度，
    // 用开始时同一个函数（focusPlanFor）先算这一组会出什么：取第一组三类题（普通、加练、摸底）都有、且至少一道本来在今天课表里的；
    // 同时有「本来在课表里的新题」和「超出课表的新题」的优先。不写死哪一课、哪个题、几题。
    // 走完自选练习 -> 专注范围 -> 选内容 -> 选长度 -> 做完，核对每类记录标记、今天课表的四条（fp-day-kept）和半程课表回退。
    if (focusOn()) {
      const keep = {log, pickRecs, extra, dayMin, summaryFired, answeredThisVisit, mode, group, sel: {...sel}, focusSel: normFocusSel(focusSel), lastFocusRun,
        lsCustom: localStorage.getItem(pKey('customSel')), lsFocus: localStorage.getItem(pKey('focusSel'))};
      // 今天课表的快照：先后（带阶段）、还要做的、已经做完的，和当时的状态（分新题、复习用）
      const flatPlan = p => p.phases.flatMap(ph => ph.items.map(i => ({id: i.id, key: ph.key, it: i})));
      const daySnap = () => {
        const plan = flatPlan(dayPlan), remain = queueOf(daySess).map(i => i.id), rs = new Set(remain);
        return {plan, ids: new Set(plan.map(x => x.id)), remain, rs, done: plan.filter(x => !rs.has(x.id)).map(x => x.id), cleared: daySess.cleared, st: state};
      };
      // 做完一组专注（did：这一组的记录），今天的课表「不变」指的四条（主导定的口径）：
      // 1 之前没做的题，除了专注里刚做过的、和专注里做过的单词同一个词的（只在 oneWord 开着时算），一道不少，相对先后和阶段不变；
      // 2 新出现的题要么是专注里刚做过的，要么是没做过的题（新题或到期复习），后者的数目不超过因为「同一个词」被拿掉的题数；
      // 3 还要做的题数不增加；4 之前已经做完的题，之后仍然在课表里、仍然算做完。
      const dayRules = (b, a, did) => {
        const didIds = new Set(did.map(r => r.item));
        const didWords = new Set([...didIds].map(id => itemById.get(id)).filter(it => it && it.skill === 'vocab').map(Core.wordKey));
        // 「同一个词」的豁免只在 oneWord 开着时给（和核心 oneWordOn 同一个判断）；关着时同一个词的题少了也算失败
        const ow = !!(cfg.engine && cfg.engine.oneWord === true);
        const sameWord = it => ow && it.skill === 'vocab' && didWords.has(Core.wordKey(it));
        const keep0 = b.plan.filter(x => b.rs.has(x.id) && !didIds.has(x.id) && !sameWord(x.it)), keepSet = new Set(keep0.map(x => x.id));
        const lost1 = keep0.filter(x => !a.ids.has(x.id)).map(x => x.id);
        const seq0 = keep0.map(x => `${x.key}:${x.id}`), seq1 = a.plan.filter(x => keepSet.has(x.id)).map(x => `${x.key}:${x.id}`);
        const at = seq0.findIndex((s, i) => s !== seq1[i]);
        const r1 = keep0.length > 0 && !lost1.length && at < 0 && seq0.length === seq1.length;   // 一道都没查到不算过（免得空查）
        const added = a.plan.filter(x => !b.ids.has(x.id));
        const addedDone = added.filter(x => didIds.has(x.id)).map(x => x.id);
        const addedOther = added.filter(x => !didIds.has(x.id));
        const droppedSame = b.plan.filter(x => b.rs.has(x.id) && !didIds.has(x.id) && sameWord(x.it) && !a.ids.has(x.id)).map(x => x.id);
        const r2 = addedOther.length <= droppedSame.length;
        const r3 = a.remain.length <= b.remain.length;
        const lost4 = b.done.filter(id => !a.ids.has(id) || a.rs.has(id));
        const r4 = !lost4.length && a.cleared >= b.cleared;
        const kindOf = x => (b.st.has(x.id) ? '复习' : '新题');
        const text = [
          `oneWord=${ow}`,
          `1=${r1}${lost1.length ? ` 少了 ${lost1.join(',')}` : ''}${at >= 0 ? ` 先后变了：第 ${at + 1} 道 ${seq0[at]} -> ${seq1[at] || '无'}` : ''} 查了 ${keep0.length} 道`,
          `2=${r2} 多出做过的 ${addedDone.length}${addedDone.length ? `(${addedDone.join(',')})` : ''} 多出没做过的 ${addedOther.length}${addedOther.length ? `(${addedOther.map(x => `${x.id}/${kindOf(x)}`).join(',')})` : ''} 同一个词拿掉的 ${droppedSame.length}${droppedSame.length ? `(${droppedSame.join(',')})` : ''}`,
          `3=${r3} 还要做 ${b.remain.length}->${a.remain.length}`,
          `4=${r4} 之前做完 ${b.done.length}${lost4.length ? ` 丢了 ${lost4.join(',')}` : ''} 进度 ${b.cleared}->${a.cleared}`,
        ].join('; ');
        return {ok: r1 && r2 && r3 && r4, r1, r2, r3, r4, text, addedDone, addedOther: addedOther.map(x => x.id), droppedSame, lost1, lost4, remain: [b.remain.length, a.remain.length], doneBefore: b.done.length};
      };
      const allPool = pool();
      const probeItem = allPool.find(i => i.skill === 'vocab' && i.probe === 1);
      const probeWord = probeItem && Core.wordKey(probeItem);
      const historyItems = allPool.filter(i => i.skill === 'grammar' && Core.wordKey(i) !== probeWord).slice(0, 5);
      let testLesson = null, testGroup = null, testLevel = null, testExpand = '', chosen = null, dayKept = null, halfKept = null;
      const d1 = Core.addDays(today, -1), d2 = Core.addDays(today, -2), d3 = Core.addDays(today, -3);
      let t0 = Date.now() - 4 * 864e5;
      const seed = [];
      // 3 道昨日答错（今天到期 -> 第一档 normal）
      for (const it of historyItems.slice(0, 3)) seed.push({t: t0 += 1000, d: d1, item: it.id, ok: false, ans: 'x', ms: 3000});
      // 2 道前几日错过、昨日升到 3 天间隔（今天没到期但有 lapse -> 第二档 drill: 1）
      for (const it of historyItems.slice(3, 5)) {
        seed.push({t: t0 += 1000, d: d3, item: it.id, ok: false, ans: 'x', ms: 3000});
        seed.push({t: t0 += 1000, d: d2, item: it.id, ok: true, ans: it.answer, ms: 3000});
        seed.push({t: t0 += 1000, d: d1, item: it.id, ok: true, ans: it.answer, ms: 3000});
      }
      try {
        await settle();
        const diskBefore = (await (await fetch('/api/state')).json()).log.length;
        log = seed.slice(); pickRecs = log; extra = 0; dayMin = 0; summaryFired = false; answeredThisVisit = false; mode = 'day'; group = null;
        focusSel = {lessons: [], levels: [], groups: [], points: []}; saveFocusSel(); focusExpanded.clear(); lastFocusRun = null;
        recompute(); renderHome();
        const day0 = daySnap(), state0 = state;
        const catIds = new Set(focusCat().pointIds);
        const ptOf = it => (it && it.points.find(pid => catIds.has(pid))) || null;
        const uniq = a => [...new Set(a.filter(Boolean))];
        const usedWords = new Set(pickRecs.map(r => itemById.get(r.item)).filter(it => it && it.skill === 'vocab').map(Core.wordKey));
        const duePoint = ptOf(historyItems[0]), drillPoint = ptOf(historyItems[3]);
        // 候选：今天课表里新题的知识点（加一个「不另加」），带没摸过底的词的知识点；各取前几个，免得试太多组
        const freshCands = [null, ...uniq(day0.plan.filter(x => x.key !== 'review' && x.key !== 'rescue' && x.key !== 'place' && !state0.has(x.id)).map(x => ptOf(x.it)))].slice(0, 9);
        const probeCands = uniq(allPool.filter(i => i.skill === 'vocab' && i.probe === 1 && !usedWords.has(Core.wordKey(i))).map(ptOf)).slice(0, 6);
        const describe = (pts, len, probePt) => {
          const g = focusPlanFor({lessons: [], levels: [], groups: [], points: pts}, len), ks = g.kinds || {};
          const its = g.phases.flatMap(p => p.items), counts = {normal: 0, drill: 0, place: 0};
          for (const it of its) counts[ks[it.id]] = (counts[ks[it.id]] || 0) + 1;
          const isNew = it => ks[it.id] === 'normal' && !state0.has(it.id);
          const inPlan = its.filter(it => day0.ids.has(it.id)).length;
          const newIn = its.filter(it => isNew(it) && day0.ids.has(it.id)).length, newOut = its.filter(it => isNew(it) && !day0.ids.has(it.id)).length;
          // 「普通新题」要的是没学过的普通题：种子里到期的复习也记作普通，不算数
          return {pts, len, probePt, g, counts, inPlan, newIn, newOut, has: {normal: newIn + newOut > 0, drill: counts.drill > 0, place: counts.place > 0},
            ok: newIn + newOut > 0 && counts.drill > 0 && counts.place > 0 && inPlan > 0};
        };
        const tried = []; let basic = null;
        search: for (const o of LEN_OPTS) for (const fp of freshCands) for (const pp of probeCands) {
          const c = describe(uniq([duePoint, drillPoint, fp, pp]), o.v, pp); tried.push(c);
          if (c.ok && c.newIn && c.newOut) { chosen = c; break search; }
          if (c.ok && !basic) basic = c;
        }
        if (!chosen) chosen = basic;
        const testPoints = chosen ? chosen.pts : [];
        const lenOpt = chosen ? chosen.len : LEN_OPTS[0].v;
        testLesson = focusCat().lessons.find(l => testPoints.some(pid => l.points.includes(pid))) || focusCat().lessons[0] || null;
        testLevel = focusCat().levels[0] || null;
        testGroup = (chosen && focusCat().groups.find(g => g.points.some(p => p.id === chosen.probePt))) || null;
        const expected = chosen ? chosen.g : {phases: [], total: 0, kinds: {}, tiers: [0, 0, 0, 0]};
        const expKinds = expected.kinds;
        const kindCounts = chosen ? chosen.counts : {normal: 0, drill: 0, place: 0};
        const kindLabels = {normal: '普通新题', drill: '加练题', place: '摸底题'};
        const missingKinds = chosen ? [] : Object.keys(kindLabels).filter(k => !tried.some(c => c.has[k]));
        // 试过的组里各缺什么（几组没有普通新题、加练、摸底、本来在课表里的题）
        const triedMiss = {normal: tried.filter(c => !c.has.normal).length, drill: tried.filter(c => !c.has.drill).length, place: tried.filter(c => !c.has.place).length, inPlan: tried.filter(c => !c.inPlan).length};
        const expIds = Object.keys(expKinds);
        const placeFresh = expIds.filter(id => expKinds[id] === 'place').every(id => !usedWords.has(Core.wordKey(itemById.get(id))));
        const targetKindsOk = !!chosen && historyItems.length === 5 && expKinds[historyItems[0].id] === 'normal' && expKinds[historyItems[3].id] === 'drill' && placeFresh;
        const setupOk = !!chosen && targetKindsOk;
        // 这一组的组成：三类各几道、各来自哪个题库文件、几道本来在今天课表里
        const packsOf = k => expIds.filter(id => expKinds[id] === k).reduce((m, id) => { const p = (itemById.get(id) || {}).pack || '?'; m[p] = (m[p] || 0) + 1; return m; }, {});
        const inPlanOf = k => expIds.filter(id => expKinds[id] === k && day0.ids.has(id)).length;
        const makeup = Object.fromEntries(Object.keys(kindLabels).map(k => [k, {n: kindCounts[k] || 0, packs: packsOf(k), inPlan: inPlanOf(k), outPlan: (kindCounts[k] || 0) - inPlanOf(k)}]));
        ck('fp-setup', setupOk, missingKinds.length ? `缺少：${missingKinds.map(k => kindLabels[k]).join('、')}（试了 ${tried.length} 组）` :
          !chosen ? `试了 ${tried.length} 组，没有一组三类齐又有本来在今天课表里的题` :
          `指定题型=${targetKindsOk} 范围=${testPoints.join(',')} 长度=${lenOpt} 组成=${JSON.stringify(makeup)} 课表里的新题=${chosen.newIn} 超出课表的新题=${chosen.newOut} tiers=${JSON.stringify(expected.tiers)} 试了 ${tried.length} 组，其中缺的组数 ${JSON.stringify(triedMiss)}`);
        // 进自选练习 -> 选专注范围
        ck('fp-entry', !eCustom.disabled, $('eCustomA').textContent);
        click(eCustom); await tick(OUT_MS + 60);
        const fIdx = scopeKeys().indexOf('focus');
        const fCard = $$('.pick', picks)[fIdx];
        ck('fp-card', fIdx >= 0 && !!fCard && fCard.textContent.includes('专注范围') && !fCard.disabled, fCard && fCard.textContent);
        click(fCard); await tick(20);
        click(go); await tick(OUT_MS + 60);
        // 选内容（专注范围的第二步）：未勾时确认键灰着；展开一组再收起；勾一课加一个分组
        ck('fp-step2-empty', shown === 'steps' && sNo._v === '2' && sName._v === '选内容' && !fpicks.hidden && go.disabled && sumMin.textContent === '还没选内容', `${sNo._v} ${sName._v} ${go.disabled} ${sumMin.textContent}`);
        testExpand = fpicks.querySelector('[data-fexp]')?.dataset.fexp || '';
        const keyActivate = b => { b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true})); b.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, detail: 0})); };
        let keyA = testLesson && fpicks.querySelector(`[data-ftype="lesson"][data-fv="${CSS.escape(testLesson.name)}"]`);
        keyActivate(keyA);
        let keyB = testLevel && fpicks.querySelector(`[data-ftype="level"][data-fv="${CSS.escape(testLevel.name)}"]`);
        keyActivate(keyB);
        ck('fp-keyboard-multiselect', sNo._v === '2' && sName._v === '选内容' &&
          fpicks.querySelector(`[data-ftype="lesson"][data-fv="${CSS.escape(testLesson?.name || '')}"]`)?.getAttribute('aria-pressed') === 'true' &&
          fpicks.querySelector(`[data-ftype="level"][data-fv="${CSS.escape(testLevel?.name || '')}"]`)?.getAttribute('aria-pressed') === 'true' &&
          document.activeElement?.dataset?.fv === testLevel?.name, `${sNo._v} ${sName._v} ${document.activeElement?.dataset?.fv}`);
        keyActivate(fpicks.querySelector(`[data-ftype="lesson"][data-fv="${CSS.escape(testLesson?.name || '')}"]`));
        keyActivate(fpicks.querySelector(`[data-ftype="level"][data-fv="${CSS.escape(testLevel?.name || '')}"]`));
        const expBtn = testExpand && fpicks.querySelector(`[data-fexp="${CSS.escape(testExpand)}"]`);
        if (expBtn) { click(expBtn); await tick(20); }
        const openExpBtn = [...fpicks.querySelectorAll('[data-fexp]')].find(b => b.dataset.fexp === testExpand);
        const ptsBox = openExpBtn?.closest('.fp-grp')?.querySelector('.fp-pts');
        ck('fp-expand', !!ptsBox && !ptsBox.hidden && ptsBox.querySelectorAll('.fp-pt').length > 0, ptsBox && ptsBox.querySelectorAll('.fp-pt').length);
        for (const pid of testPoints) {
          const grp = focusCat().groups.find(g => g.points.some(p => p.id === pid));
          if (grp && !focusExpanded.has(grp.name)) {
            const exp = [...fpicks.querySelectorAll('[data-fexp]')].find(b => b.dataset.fexp === grp.name);
            if (exp) { click(exp); await tick(20); }
          }
          const pt = fpicks.querySelector(`[data-ftype="point"][data-fv="${CSS.escape(pid)}"]`);
          if (pt) { click(pt); await tick(20); }
        }
        const unionTotal = focusCountOf(focusPointIds());
        const selectedExact = focusPointIds().slice().sort().join() === testPoints.slice().sort().join();
        const emptyPoint = content.points.find(p => !content.items.some(i => i.points.includes(p.id)));
        const noPageOnlyPoints = !!emptyPoint && !fpicks.querySelector(`[data-fv="${CSS.escape(emptyPoint.id)}"]`);
        const expectedScopeLabel = focusScopeLabel();
        const expectedPhaseChips = expected.phases.map(p => `${p.name}${p.items.length}`);
        ck('fp-checked', !go.disabled && sumMin.textContent === `一共 ${unionTotal} 题` && unionTotal > 0 && selectedExact && noPageOnlyPoints,
          `${go.disabled} ${sumMin.textContent} ${focusScopeLabel()} emptyPoint=${emptyPoint?.id || '没有可用的无题知识点'} excluded=${noPageOnlyPoints}`);
        // 下一步 -> 选挑好的长度 -> 确认 -> 跳过启动画面
        click(go); await tick(OUT_MS + 60);
        ck('fp-step3', sNo._v === '3' && sName._v === '选长度' && !picks.hidden && fpicks.hidden, `${sNo._v} ${sName._v}`);
        click($$('.pick', picks)[Math.max(0, LEN_OPTS.findIndex(o => o.v === lenOpt))]); await tick(20);
        click(go); await tick(AUTO_MS + 80);
        ck('fp-launch', launching && lTitle.textContent === '专注范围' && !!expectedScopeLabel && lChips.textContent.startsWith(expectedScopeLabel) && expectedPhaseChips.every(x => lChips.textContent.includes(x)), `${launching} ${lTitle.textContent} ${lChips.textContent}`);
        press('Enter'); await tick(80);
        const expectedBar = [...expected.phases.map(p => p.name), '结算'].join(',');
        ck('fp-play', mode === 'focusPick' && plan.total === expected.total && expected.total > 0 && barList() === expectedBar, `${mode} ${plan.total}/${expected.total} ${barList()} 应为 ${expectedBar}`);
        // 逐题作答：第一道摸底题故意答错（不重问），第一道普通题故意答错（重问且重做仍是普通）
        let wrongProbeDone = false, wrongNormalDone = false, wrongProbeId = null, wrongNormalId = null;
        const fromLog = log.length;
        for (let k = 0; cur && k < 50; k++) {
          const it = cur.item, kind = focusKind(it);
          const wrong = (!wrongProbeDone && kind === 'place') || (!wrongNormalDone && kind === 'normal');
          if (wrong && kind === 'place') { wrongProbeDone = true; wrongProbeId = it.id; }
          if (wrong && kind === 'normal') { wrongNormalDone = true; wrongNormalId = it.id; }
          if (it.skill === 'listening') click(playBtn);
          if (it.type === 'choice') click($$('.opt').find(b => (b.dataset.v === it.answer) !== wrong));
          else { inBox.value = wrong ? 'まちがい' : it.accept[0]; inForm.requestSubmit(); }
          click(nextBtn);
        }
        await tick(900);
        await settle();
        const runRecs = log.slice(fromLog);
        const diskAfter = (await (await fetch('/api/state')).json()).log.slice(diskBefore);
        const normalCount = Object.values(expKinds).filter(k => k === 'normal').length;
        const expectedFirstOk = expected.total - (Object.values(expKinds).includes('normal') ? 1 : 0) - (Object.values(expKinds).includes('place') ? 1 : 0);
        const markOk = recs => recs.length === expected.total + (normalCount ? 1 : 0) && recs.every(r => {
          const k = expKinds[r.item];
          if (k === 'normal') return r.drill === undefined && r.place === undefined;
          if (k === 'drill') return r.drill === 1 && r.place === undefined;
          if (k === 'place') return r.place === 1 && r.drill === undefined;
          return false;
        });
        const wrongPathsOk = recs => {
          const probeRecs = recs.filter(r => r.item === wrongProbeId), normalRecs = recs.filter(r => r.item === wrongNormalId);
          return !!wrongProbeId && probeRecs.length === 1 && probeRecs[0].ok === false && probeRecs[0].place === 1 && probeRecs[0].drill === undefined &&
            !!wrongNormalId && normalRecs.length === 2 && normalRecs[0].ok === false && normalRecs[1].ok === true;
        };
        ck('fp-done', sess.done && sess.cleared === expected.total && sess.distinct === expected.total && sess.firstOk === expectedFirstOk &&
          qText.textContent === '这一组专注范围做完了' && !sumEl.hidden && !moreBtn.hidden && !wList.hidden,
          `${sess.cleared}/${sess.total} ${qText.textContent} more=${!moreBtn.hidden}`);
        ck('fp-marks-mem', markOk(runRecs) && wrongPathsOk(runRecs), JSON.stringify(runRecs.map(r => [expKinds[r.item], r.ok, r.drill, r.place])));
        ck('fp-marks-disk', markOk(diskAfter) && wrongPathsOk(diskAfter), `disk=${diskAfter.length} wrongPaths=${wrongPathsOk(diskAfter)}`);
        await toHome(toHomeBtn);
        dayKept = dayRules(day0, daySnap(), runRecs);
        const normalIds = Object.keys(expKinds).filter(id => expKinds[id] === 'normal');
        const clearedInDay = normalIds.every(id => !queueOf(daySess).some(x => x.id === id));
        ck('fp-day-kept', dayKept.ok && clearedInDay && dayState() === 'half' && goTxt.textContent === '继续',
          `${dayKept.text}; 做过的普通题不在课表队列里=${clearedInDay} state=${dayState()} go=${goTxt.textContent}`);
        // 半程课表：保存的是「全部」，第一步临时选专注；保存值不变，禁用卡片不能用确认键或回车前进
        sel.scope = 'all'; localStorage.setItem(pKey('customSel'), JSON.stringify(sel)); selSaved = true;
        ck('fp-half-open', !eCustom.disabled);
        click(eCustom); await tick(OUT_MS + 60);
        const s1Btns = $$('.pick', picks), allScope = scopeKeys().indexOf('all'), focusScope = scopeKeys().indexOf('focus');
        ck('fp-half-step1', sel.scope === 'focus' && s1Btns[focusScope]?.classList.contains('on') && !s1Btns[focusScope]?.disabled &&
          s1Btns[allScope]?.disabled && !go.disabled && JSON.parse(localStorage.getItem(pKey('customSel'))).scope === 'all',
          `${s1Btns.map(b => `${b.classList.contains('on')}/${b.disabled}`).join(',')} saved=${JSON.parse(localStorage.getItem(pKey('customSel'))).scope} go=${go.disabled}`);
        click(s1Btns[focusScope]); await tick(20);
        ck('fp-half-focus-not-saved', sel.scope === 'focus' && JSON.parse(localStorage.getItem(pKey('customSel'))).scope === 'all',
          `${sel.scope} saved=${JSON.parse(localStorage.getItem(pKey('customSel'))).scope}`);
        sel.scope = 'all'; s1Btns.forEach((b, i) => b.classList.toggle('on', i === allScope)); chrome();
        // 页面的步骤读顶上的步骤号和步骤名（自检里另有一个叫 step 的函数，把页面的 step 变量遮住了，不能直接比它）
        const pageStep = () => `${sNo._v} ${sName._v}`;
        const stepBeforeEnter = pageStep(); document.activeElement.blur(); press('Enter'); await tick(20);
        const stepAfterEnter = pageStep();
        ck('fp-block-disabled-scope', go.disabled && stepBeforeEnter === '1 选范围' && stepAfterEnter === stepBeforeEnter && shown === 'steps' && view === 'steps' && !launching,
          `go.disabled=${go.disabled} 回车前=${stepBeforeEnter} 回车后=${stepAfterEnter} shown=${shown} view=${view} launching=${launching}`);
        click(back); await tick(OUT_MS + 60);
        ck('fp-fallback-restored', sel.scope === 'all' && JSON.parse(localStorage.getItem(pKey('customSel'))).scope === 'all', `${sel.scope} ${localStorage.getItem(pKey('customSel'))}`);
        // 课表做到一半（上面那组专注已经做掉课表里的一些题）再做一组专注：不经界面，照开始时同一个函数挑全部范围、照这一组的档位写记录。
        // 之前做完的仍然算做完、进度数不倒退（第 4 条），其余三条照样查
        {
          const half0 = daySnap();
          const g2 = focusPlanFor({lessons: [], levels: [], groups: [], points: focusCat().pointIds}, lenOpt);
          let t2 = Date.now(); const recs2 = [];
          for (const it of g2.phases.flatMap(p => p.items)) {
            const k = g2.kinds[it.id], r = Object.assign({t: ++t2, d: today, item: it.id, ok: true, ans: it.answer, ms: 1000}, k === 'drill' ? {drill: 1} : k === 'place' ? {place: 1} : {});
            addRec(r); recs2.push(r);
          }
          recompute(); renderHome();
          halfKept = dayRules(half0, daySnap(), recs2);
          ck('fp-half-day-kept', g2.total > 0 && half0.done.length > 0 && halfKept.ok, `这一组 ${g2.total} 题; ${halfKept.text}`);
        }
        const remainingDay = queueOf(daySess).slice(); let finishT = Date.now();
        for (const it of remainingDay) log.push({t: ++finishT, d: today, item: it.id, ok: true, ans: it.answer, ms: 1000});
        pickRecs = log; recompute(); renderHome();
        ck('fp-halfday-finished', dayState() === 'done', `${dayState()} ${daySess.cleared}/${daySess.total}`);
        click(eCustom); await tick(OUT_MS + 60);
        const doneCards = $$('.pick', picks), doneAll = scopeKeys().indexOf('all');
        ck('fp-done-saved-scope', doneCards[doneAll]?.classList.contains('on') && !doneCards[doneAll]?.disabled &&
          !go.disabled && JSON.parse(localStorage.getItem(pKey('customSel'))).scope === 'all',
          `${doneCards.map(b => b.classList.contains('on')).join()} ${doneCards[doneAll]?.disabled} ${go.disabled}`);
        click(back); await tick(OUT_MS + 60);
        // localStorage 记住勾选，且过期知识点会被自动清掉
        const savedFs = JSON.parse(localStorage.getItem(pKey('focusSel')) || 'null');
        const dirty = normFocusSel({lessons: [testLesson?.name || '', '不存在的课'], levels: ['不存在的级别'], groups: [testGroup?.name || ''], points: ['不存在的点']});
        cleanFocusSel(dirty);
        ck('fp-storage', !!savedFs && testPoints.every(pid => savedFs.points.includes(pid)) &&
          dirty.lessons.length === (testLesson ? 1 : 0) && dirty.groups.length === (testGroup ? 1 : 0) && dirty.levels.length === 0 && dirty.points.length === 0, JSON.stringify({savedFs, dirty}));
        out.focusPick = {ok: setupOk && focusChecks.filter(c => c.ok).length === focusChecks.length, checks: focusChecks.slice(), counts: kindCounts, recs: diskAfter.length, normal: normalCount, drill: kindCounts.drill, place: kindCounts.place,
          scope: testPoints, len: lenOpt, makeup, newIn: chosen ? chosen.newIn : 0, newOut: chosen ? chosen.newOut : 0, tried: tried.length, triedMiss, dayKept, halfKept,
          fallback: sel.scope === 'all', halfBlocked: go.disabled || dayState() === 'done'};
      } finally {
        log = keep.log; pickRecs = keep.pickRecs; extra = keep.extra; dayMin = keep.dayMin;
        summaryFired = keep.summaryFired; answeredThisVisit = keep.answeredThisVisit; mode = keep.mode; group = keep.group;
        sel = keep.sel; focusSel = keep.focusSel; lastFocusRun = keep.lastFocusRun;
        if (keep.lsCustom === null) localStorage.removeItem(pKey('customSel')); else localStorage.setItem(pKey('customSel'), keep.lsCustom);
        if (keep.lsFocus === null) localStorage.removeItem(pKey('focusSel')); else localStorage.setItem(pKey('focusSel'), keep.lsFocus);
        recompute(); renderHome();
      }
    }
    // 错题诊所（&clinic）：在测试进度上临时打开 clinic: 3，种两道顽固题（一道到期 grammar、一道未到期 vocab）；
    // 验：无入口 -> drill/place 答错不算 -> 正式错 2 次无入口 -> 第 3 次出横幅（不念台词）且主界面现入口「错题诊所 · 2 道」->
    // 地图永远无入口 -> 进诊所先看学习页且置顶第一道、确认键「练这一道」、按回车不开始 ->
    // 第一道（到期）答错不重问、记录不带 drill -> 进第二道学习页后按 Esc 回主界面，进度不丢、入口变「错题诊所 · 1 道」->
    // 做完今天课表后结算出现「错题诊所 · 1 道」，点进第二道（未到期）答对、记录带 drill: 1 ->
    // 全部做完出诊所结算、回主界面入口消失；离开诊所后普通学习页确认键照旧；地址带 &clinic 而 clinicOf 为 0 时必失败。
    if (wantClinic || Core.clinicOf(cfg.engine) > 0) {
      const clN = Core.clinicOf(cfg.engine);
      const clOn = clN > 0;
      const clFails0 = fails.length;
      ck('cl-on', clOn, `clinic=${clN}`);
      if (!clOn) {
        out.clinic = {n: clN, ok: false};
      } else {
        const keep = {log, pickRecs, extra, dayMin, summaryFired, answeredThisVisit, mode, group, clinicRun, fetch: window.fetch};
        const allPool = pool();
        const leechDue = allPool.find(i => i.skill === 'grammar' && !i.probe);
        const leechNotDue = allPool.find(i => i.skill === 'vocab' && !i.probe && i.id !== (leechDue && leechDue.id));
        const otherNonLeech = allPool.filter(i => i.id !== (leechDue && leechDue.id) && i.id !== (leechNotDue && leechNotDue.id) && i.skill === 'grammar').slice(0, 2);
        const seedLog = [];
        let t0 = Date.now() - 12 * 864e5;
        if (leechDue) {
          // 3 次 lapse（答对又错），最后一次在 d5 答错 -> due=d4 <= today（今天到期 -> normal），lapses=3 排第一
          for (const [ago, ok] of [[10, true], [9, false], [8, true], [7, false], [6, true], [5, false]]) {
            seedLog.push({t: t0 += 1000, d: Core.addDays(today, -ago), item: leechDue.id, ok, ans: ok ? leechDue.answer : 'x', ms: 3000});
          }
        }
        if (leechNotDue) {
          // 连续 3 天错后，d2、d1 连对 2 天（未满 3 天未恢复，misses=3/5 >= 0.4 仍是顽固题），interval=3 -> due=today+2 > today（未到期 -> drill）
          for (const [ago, ok] of [[6, false], [5, false], [4, false], [2, true], [1, true]]) {
            seedLog.push({t: t0 += 1000, d: Core.addDays(today, -ago), item: leechNotDue.id, ok, ans: ok ? leechNotDue.answer : 'x', ms: 3000});
          }
        }
        const postedRecs = [];
        window.fetch = (u, o) => {
          if (o && o.method === 'POST' && String(u).includes('/api/review')) {
            try { postedRecs.push(JSON.parse(o.body)); } catch (e) {}
            return Promise.resolve(new Response('{"ok":true}', {status: 200, headers: {'Content-Type': 'application/json'}}));
          }
          return keep.fetch(u, o);
        };
        const ansItem = wrong => {
          const it = cur.item;
          if (it.type === 'choice') click($$('.opt').find(b => (b.dataset.v === it.answer) !== wrong));
          else { inBox.value = wrong ? 'まちがい' : it.accept[0]; inForm.requestSubmit(); }
        };
        try {
          log = seedLog.slice(); pickRecs = log; extra = 0; dayMin = 0; summaryFired = false; answeredThisVisit = false;
          mode = 'day'; group = null; clinicRun = null;
          recompute(); renderHome();
          // 诊所的做题页也照 7a、乙排：答前知识点卡不剧透、没有链接，答完有；每一道量一次位置
          const clLay = async wrong => {
            const it = cur.item, p0 = lay.pre, q0 = lay.post;
            layPre(it); const pos = layPos(); lay.cPos.push(pos);
            if (!pos.ok) lay.bad.push(`${it.id} 诊所做题页版面不对：${pos.detail}`);
            ansItem(wrong); await tick(20);
            layPost(it); lay.cPre += lay.pre - p0; lay.cPost += lay.post - q0;
          };
          const st0 = clinicNow();
          ck('cl-seed', !!leechDue && !!leechNotDue && otherNonLeech.length === 2 && !st0.open && st0.wrongs === 0 && eClinic.hidden,
            `due=${leechDue?.id} notDue=${leechNotDue?.id} open=${st0.open} hidden=${eClinic.hidden}`);
          // 带 drill 和 place 的答错不算数
          const tIgnore = Date.now() - 5000;
          addRec({t: tIgnore, d: today, item: otherNonLeech[0].id, ok: false, drill: 1, ans: 'x', ms: 2000});
          addRec({t: tIgnore + 10, d: today, item: otherNonLeech[1].id, ok: false, place: 1, ans: 'x', ms: 2000});
          recompute(); renderHome();
          const stIgnored = clinicNow();
          ck('cl-ignore-drill-place', stIgnored.wrongs === 0 && !stIgnored.open && eClinic.hidden,
            `wrongs=${stIgnored.wrongs} open=${stIgnored.open} hidden=${eClinic.hidden}`);
          // 开始今天的课表：正式答错 2 次 -> 仍无入口
          await startVia(tCard, '今天的课表');
          ansItem(true); click(nextBtn); await tick(20);
          ansItem(true); click(nextBtn); await tick(20);
          const st2 = clinicNow();
          await toHome(back);
          ck('cl-wrong-2-closed', st2.wrongs === 2 && !st2.open && eClinic.hidden,
            `wrongs=${st2.wrongs} open=${st2.open} hidden=${eClinic.hidden}`);
          // 第 3 次正式答错 -> 出短横幅（精确文案、无日文台词）+ 主界面出现入口「错题诊所 · 2 道」
          await startVia(go, '今天的课表');
          bTitle.textContent = ''; bJa.textContent = '';
          const sfxFrom = (document.body.dataset.sfxLog || '').length;
          ansItem(true);
          const st3 = clinicNow();
          const bannerOk = bTitle.textContent === CLINIC_BANNER && !bTitle.textContent.includes('\u2060') && bTitle.querySelector('.nw')?.textContent === '错题诊所' && bJa.hidden && bJa.textContent === '' && bTag.textContent === '2 道';
          // 声音是「换阶段」那一声（面板打开：riser + impact + tail），没有奖励音；只有录好的音效读齐了（el）才看得到放了哪个文件
          const sfx3 = (document.body.dataset.sfxLog || '').slice(sfxFrom);
          const soundOk = document.body.dataset.sfx !== 'el' || (sfx3.includes('riser@') && sfx3.includes('impact@') && !/levelup@|combo@|fanfare@/.test(sfx3));
          ck('cl-wrong-3-banner', st3.wrongs === 3 && st3.open && st3.items.length === 2 && bannerOk && soundOk,
            `wrongs=${st3.wrongs} open=${st3.open} n=${st3.items.length} title=${bTitle.textContent} jaHidden=${bJa.hidden} tag=${bTag.textContent} sfx=${document.body.dataset.sfx} ${sfx3.slice(0, 160)}`);
          click(nextBtn); await tick(20);
          await toHome(back);
          const homeEntryOk = !eClinic.hidden && $('eClinicName').textContent === '错题诊所' && $('eClinicA').textContent === '2 道 · 先看讲解，再练一道';
          // 防折行只靠 .nw，入口的文字里不夹不占宽的连字符（U+2060），复制出来、读屏读出来都是干净的字（横幅标题在上面 cl-wrong-3-banner 里查）
          ck('cl-no-u2060', !eClinic.textContent.includes('\u2060') && eClinic.textContent.includes('错题诊所') && eClinic.textContent.includes('先看讲解'), JSON.stringify(eClinic.textContent));
          ck('cl-home-entry-2', homeEntryOk, `hidden=${eClinic.hidden} name=${$('eClinicName').textContent} meta=${$('eClinicA').textContent}`);
          { const bad = homeFit(); ck('cl-home-2-fit', !bad, bad); }   // 课表做到一半、诊所刚开（摸底、诊所两个入口）
          // 地图上永远没有错题诊所入口
          click(eMap); await tick(OUT_MS + 60);
          const mapNoClinic = view === 'map' && !VIEWS.map.textContent.includes('错题诊所');
          ck('cl-map-none', mapNoClinic, `view=${view}`);
          click(back); await tick(OUT_MS + 60);
          // 点主界面入口进诊所 -> 学习页、置顶第一道（leechDue）、确认键「练这一道」、按回车不开始
          click(eClinic); await tick(OUT_MS + 60);
          const pin1 = $('lPin');
          const learn1Ok = view === 'learn' && shown === 'learn' && mode === 'clinic' &&
            !!pin1 && pin1.dataset.item === leechDue.id && goTxt.textContent === '练这一道' && !go.disabled;
          ck('cl-learn-first', learn1Ok, `view=${view} mode=${mode} pin=${pin1?.dataset.item} want=${leechDue.id} go=${goTxt.textContent}`);
          document.activeElement?.blur?.();
          press('Enter'); await tick(40);
          ck('cl-learn-enter-noop', view === 'learn' && shown === 'learn' && mode === 'clinic', `view=${view} mode=${mode}`);
          // 点「练这一道」-> 只问 leechDue，故意答错（答错不重问、照常出解释、存下来不带 drill）
          const recFrom1 = postedRecs.length;
          click(go); await tick(40);
          const ask1Ok = view === 'play' && mode === 'clinic' && cur && cur.item.id === leechDue.id;
          ck('cl-ask-first', ask1Ok, `view=${view} mode=${mode} cur=${cur?.item?.id}`);
          await clLay(true);
          await settle();
          const rec1 = postedRecs[recFrom1];
          const rec1Ok = !!rec1 && rec1.item === leechDue.id && rec1.ok === false && rec1.drill === undefined && rec1.place === undefined && !qWhy.hidden && !nextBtn.hidden;
          ck('cl-first-normal-rec', rec1Ok, JSON.stringify(rec1));
          // 点下一题 -> 进第二道（leechNotDue）的学习页（说明第一道答错没重问）
          click(nextBtn); await tick(OUT_MS + 60);
          const pin2 = $('lPin');
          ck('cl-learn-second', view === 'learn' && shown === 'learn' && mode === 'clinic' && !!pin2 && pin2.dataset.item === leechNotDue.id && goTxt.textContent === '练这一道',
            `view=${view} pin=${pin2?.dataset.item} want=${leechNotDue.id} go=${goTxt.textContent}`);
          // 中途按 Esc 回主界面 -> 进度不丢，第一道消失，入口变「错题诊所 · 1 道」
          press('Escape'); await tick(OUT_MS + 60);
          const afterEsc = clinicNow();
          ck('cl-esc-progress', view === 'home' && mode === 'day' && afterEsc.open && afterEsc.items.length === 1 &&
            afterEsc.items[0].id === leechNotDue.id && !eClinic.hidden && $('eClinicName').textContent === '错题诊所' && $('eClinicA').textContent === '1 道 · 先看讲解，再练一道',
            `view=${view} n=${afterEsc.items.length} name=${$('eClinicName').textContent} meta=${$('eClinicA').textContent}`);
          // 做完今天课表到达结算 -> 结算出现入口「错题诊所 · 1 道」；点它进第二道
          await startVia(tCard, '今天的课表');
          for (let g = 0; cur && g < 300; g++) { ansItem(false); click(nextBtn); }
          await tick(400);
          ck('cl-summary-entry', !sumEl.hidden && !toClinicBtn.hidden && toClinicBtn.textContent === '错题诊所 · 1 道',
            `sumHidden=${sumEl.hidden} btnHidden=${toClinicBtn.hidden} txt=${toClinicBtn.textContent}`);
          click(toClinicBtn); await tick(OUT_MS + 60);
          ck('cl-reenter-second', view === 'learn' && mode === 'clinic' && $('lPin')?.dataset.item === leechNotDue.id && goTxt.textContent === '练这一道',
            `view=${view} pin=${$('lPin')?.dataset.item} go=${goTxt.textContent}`);
          // 回主界面：课表做完了，摸底、加练、错题诊所三个次要入口同时露出（左栏四行）。主界面里的东西不超出 .home，也不和下面两块相叠
          press('Escape'); await tick(OUT_MS + 900);
          const three = !ePlace.hidden && !eDrill.hidden && !eClinic.hidden, bad3 = homeFit();
          ck('cl-home-3-layout', view === 'home' && three && !bad3, `three=${three} ${bad3}`);
          click(eClinic); await tick(OUT_MS + 60);
          ck('cl-reenter-home', view === 'learn' && mode === 'clinic' && $('lPin')?.dataset.item === leechNotDue.id && goTxt.textContent === '练这一道',
            `view=${view} pin=${$('lPin')?.dataset.item} go=${goTxt.textContent}`);
          // 点「练这一道」-> 答对 leechNotDue（未到期 -> 存下来带 drill: 1），然后出诊所结算
          const recFrom2 = postedRecs.length;
          click(go); await tick(40);
          ck('cl-ask-second', view === 'play' && mode === 'clinic' && cur && cur.item.id === leechNotDue.id, `cur=${cur?.item?.id}`);
          await clLay(false);
          await settle();
          const rec2 = postedRecs[recFrom2];
          ck('cl-second-drill-rec', !!rec2 && rec2.item === leechNotDue.id && rec2.ok === true && rec2.drill === 1 && rec2.place === undefined, JSON.stringify(rec2));
          click(nextBtn);
          for (let w = 0; w < 40 && !sumEl.textContent.includes('100%第一次就答对'); w++) await tick(100);   // 结算的数字一行一行数上去，等它数完
          ck('cl-done-summary', view === 'play' && mode === 'clinic' && !sumEl.hidden && qText.textContent === '这一组错题诊所做完了' &&
            sumEl.textContent.includes('1道题做完') && sumEl.textContent.includes('100%第一次就答对') &&
            toClinicBtn.hidden && moreBtn.hidden && !toHomeBtn.hidden,
            `title=${qText.textContent} sum=${sumEl.textContent} toClinicHidden=${toClinicBtn.hidden}`);
          await toHome(toHomeBtn);
          const afterAll = clinicNow();
          ck('cl-done-home-hidden', view === 'home' && !afterAll.open && afterAll.items.length === 0 && eClinic.hidden,
            `open=${afterAll.open} n=${afterAll.items.length} hidden=${eClinic.hidden}`);
          { const bad = homeFit(); ck('cl-done-home-fit', !bad, bad); }   // 诊所做完、入口收起以后（摸底、加练两个入口）
          // 离开诊所后，从别处进学习页，确认键照旧写「练这 N 题」
          openPage(pageOf(leechDue)); await tick(OUT_MS + 60);
          ck('cl-normal-learn-cta', view === 'learn' && /^练这 \d+ 题$/.test(goTxt.textContent), goTxt.textContent);
          click(back); await tick(OUT_MS + 60);
          const KNOWN_KEYS = new Set(['t', 'd', 'item', 'ok', 'ans', 'ms', 'plays', 'slow', 'dk', 'drill', 'place']);
          const fieldsOk = postedRecs.every(r => Object.keys(r).every(k => KNOWN_KEYS.has(k)));
          ck('cl-no-new-fields', fieldsOk, [...new Set(postedRecs.flatMap(r => Object.keys(r)))].join(','));
          out.clinic = {n: clN, dueId: leechDue.id, notDueId: leechNotDue.id, posted: postedRecs.length, sfx: document.body.dataset.sfx || '', ok: fails.length === clFails0};
        } finally {
          window.fetch = keep.fetch;
          log = keep.log; pickRecs = keep.pickRecs; extra = keep.extra; dayMin = keep.dayMin;
          summaryFired = keep.summaryFired; answeredThisVisit = keep.answeredThisVisit;
          mode = keep.mode; group = keep.group; clinicRun = keep.clinicRun;
          recompute(); renderHome();
        }
      }
    }
    // 这几项没跑到算不过（阶段条的两项、答错重问那一项是自检自己造出来的时刻，2026-12-06 补修改回必过）；
    // 单词页、加练那两项要看课表凑不凑得出那种时刻，没碰到只记下来（fix1a.notRun），不算不过
    ck1b('fix1b-ran', Object.values(f1b).every(Boolean), JSON.stringify(f1b));   // 要在做题途中才查得到的几项，都真的跑到了
    ck2('fix2-ran', Object.values(f2).every(Boolean), JSON.stringify(f2));
    ck1a('fix1a-ran',f1a.hold && f1a.backGap && f1a.maskPrev && f1a.mod && f1a.inRepeat && f1a.maskSame && f1a.phase && f1a.phaseEnd && f1a.maskWrong &&
      f1a.space && f1a.modEnter && f1a.stepsGap && (RM || f1a.homeGap), JSON.stringify(f1a));   // 减少动画时当场换屏，没有那 160 毫秒，主界面那一项不测
    fix1a.notRun = ['maskWord', 'maskDrill'].filter(k => !f1a[k]);
    ck('prev-key-ran', prevKeyDone.none && prevKeyDone.main && prevKeyDone.input && prevKeyDone.readonly && prevKeyDone.readonlyEdit && prevKeyDone.readonlyListen && prevKeyDone.pend && prevKeyDone.listen && prevKeyDone.mapLearn, JSON.stringify(prevKeyDone));
    // 知识点卡在 runGroup 那几组里也查过（加练、自选、专注排在上面 layout 那一项之后，要在这里再看一次）
    out.layoutGroups = {pre: lay.gPre, post: lay.gPost, clinic: {pre: lay.cPre, post: lay.cPost, pos: lay.cPos.map(o => o.ok)}, bad: lay.bad.slice(0, 8)};
    out.listen1 = {w: innerWidth, pre: l1.pre, post: l1.post, rows: l1.rows, syn: l1.syn, bad: l1.bad.slice(0, 8)};
    ck('listen1', l1.pre > 0 && l1.post > 0 && l1.syn > 0 && (innerWidth <= 760 || l1.rows > 0) && !l1.bad.length, JSON.stringify(out.listen1).slice(0, 700));
    ck('layout-groups', lay.gPre > 0 && lay.gPost > 0 && !lay.bad.length && (!out.clinic || lay.cPre === 2 && lay.cPost === 2 && lay.cPos.every(o => o.ok)), JSON.stringify(out.layoutGroups).slice(0, 400));
    if (fails.length) out.fails = fails;
    out.ok = out.done && out.cleared === out.planned && out.firstRound === out.total && used.click > 0 && used.key > 0 && used.form > 0 && used.nextBtn > 0 && used.enter > 0 && used.listen > 0 && out.listenLogged && out.topOk && out.sumOk && out.flagOk && used.down > 0 && planShown &&
      wrongChoice && wrongTyped && digitIgnored === true && saveFail === true && out.onDisk && out.pending === 0 && out.wrong === 2 && out.mapShown &&
      out.mapCards === content.points.length && out.summary && out.clips && !out.alert && out.readOk && out.clipPick && out.linesOk &&
      (out.place === 'off' || out.place.ok) && out.drill.ok && out.custom.ok && out.focus.ok &&
      (wantRescue && !Core.knownLastOn(cfg.engine) ? (Core.rescueFirstOf(cfg.engine) > 0 && Core.pointCapOf(cfg.engine) > 0 && !!out.rescue && out.rescue.ok) : (!out.rescue || out.rescue.ok)) &&
      (Core.knownLastOn(cfg.engine) ? !!out.knownLast && out.knownLast.ok : true) &&
      (wantClinic ? (Core.clinicOf(cfg.engine) > 0 && !!out.clinic && out.clinic.ok) : (!out.clinic || out.clinic.ok)) &&
      out.diskFields && out.skipOk && out.phaseOk && midDone && !fails.length;
  } catch (e) { out.ok = false; out.error = e.message; }
  document.body.dataset.selftest = JSON.stringify(out);
}

// 主题初始化与切换（2026-12-07，CYR-41、CYR-77）：index.html 的 body 最前面那段脚本在首次绘制前挂上 data-theme（网页版和安卓 App 都是，
// make_web.mjs 原样抄 body）；这里用同一套规则补一遍兜底（那段脚本出错被吞掉时靠这里挂上）。
// 规则：地址里 ?theme=<名单里的> 用它并存下；?theme=none 是「原来的」，存 'none'；地址没写（或写的不在名单里）就看存的：
// 'none' 是「原来的」，名单里的用它，别的（没存、旧值、乱写的）用默认海风唱片。两处的名单、默认、规则不一样时页面自检查得出来。
// 「主题」钮一直插在主界面标题旁；没选的选项在主题里固定是灰字（只靠样式，不再有开关）。顶部「样张」说明条由 boot() 在测试进度且带 ?themes 时插入
const THEMES = [['', '原来的', '#8a4dff'], ['kaifu', '海风唱片', '#0B4FC2'], ['densha', '乡村电车', '#236B43'], ['shiki', '四季画窗', '#2B4560'], ['toshi', '晨光河岸', '#006BC2']];
const THEME_OK = new Set(THEMES.map(x => x[0]).filter(Boolean));
const THEME_DEFAULT = 'kaifu';
// search 是地址的查询串，ls 是存储（可以是 null），root 是挂属性的元素；返回用了哪个主题（'' 是「原来的」）
const themeApply = (search, ls, root) => {
  const q = new URLSearchParams(search).get('theme');
  let s = null, t, save = '';
  try { s = ls.getItem('theme'); } catch (e) {}
  if (q === 'none') { t = ''; save = 'none'; }
  else if (THEME_OK.has(q)) { t = q; save = q; }
  else t = s === 'none' ? '' : THEME_OK.has(s) ? s : THEME_DEFAULT;
  if (save) { try { ls.setItem('theme', save); } catch (e) {} }
  if (t) root.setAttribute('data-theme', t); else root.removeAttribute('data-theme');
  return t;
};
(() => {
  const root = document.documentElement;
  let ls = null;
  try { ls = window.localStorage; } catch (e) {}
  themeApply(location.search, ls, root);
  const DOTS = THEMES.slice(1, 5);
  const keep = (k, v) => { try { ls.setItem(k, v); } catch (e) {} };
  const bar = document.createElement('span');
  bar.className = 'th-bar';
  bar.innerHTML = '<i class="hd-div" aria-hidden="true"></i><span class="th-pick">' +
    '<button class="theme-btn" id="themeBtn" type="button" aria-haspopup="listbox" aria-expanded="false"><span class="theme-dots" aria-hidden="true">' +
    DOTS.map(t => `<i style="--sw:${t[2]}"></i>`).join('') + '</span><span class="t-k">主题</span><span class="t-v" id="themeNow"></span>' +
    '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
    '<span class="th-menu" id="themeMenu" role="listbox" aria-label="主题" hidden>' +
    THEMES.map(t => `<button type="button" role="option" data-t="${t[0]}" style="--sw:${t[2]}">${t[1]}</button>`).join('') + '</span></span>';
  document.querySelector('.hd[data-v="home"]').append(bar);
  const btn = $('themeBtn'), menu = $('themeMenu');
  const show = () => {
    const t = root.getAttribute('data-theme') || '';
    $('themeNow').textContent = (THEMES.find(x => x[0] === t) || THEMES[0])[1];
    btn.setAttribute('aria-label', '主题，' + $('themeNow').textContent);
    $$('[role=option]', menu).forEach(b => b.setAttribute('aria-selected', String(b.dataset.t === t)));
  };
  // 键盘用法（CYR-77 第二轮）：用键盘开的（钮上按回车、空格，点击事件的 detail 是 0）焦点进菜单、落在当前那一项；上下键移动，到头停住不绕回；
  // 回车、空格选中焦点所在的那一项，焦点不在菜单里时只关菜单；Esc 只关菜单。用键盘开的、或在菜单里用过上下键的，关上以后焦点回到钮上；
  // 用鼠标、手指开、点选的照旧不留焦点。Tab 把焦点移出主题那一块、离开主界面，菜单都关上
  const pick = bar.querySelector('.th-pick'), hd = document.querySelector('.hd[data-v="home"]');
  const opts = () => $$('[role=option]', menu);
  let byKey = false;   // 这一次菜单是不是用键盘开的（或在里面用过上下键）
  const open = (on, kb = false) => { menu.hidden = !on; btn.setAttribute('aria-expanded', String(on)); if (on) byKey = kb; };
  const shut = () => {   // 关菜单；焦点该回钮上时放回去（焦点要是留在菜单里，关上以后就落进藏起来的元素里了）
    const back = byKey || menu.contains(document.activeElement);
    open(false);
    if (back) btn.focus({preventScroll: true});
  };
  btn.addEventListener('click', e => {
    e.stopPropagation();
    const kb = e.detail === 0;
    open(menu.hidden, kb);
    if (!kb) { btn.blur(); return; }
    if (!menu.hidden) { const l = opts(); (l.find(o => o.getAttribute('aria-selected') === 'true') || l[0]).focus({preventScroll: true}); }
  });
  themeKeys = e => {
    if (menu.hidden || view !== 'home') return false;
    const k = e.key, t = e.target, onOpt = !!(t && t.closest && menu.contains(t) && t.matches('[role=option]'));
    if (k === 'Escape') { e.preventDefault(); shut(); return true; }
    if (k === 'Enter' || k === ' ') {
      e.preventDefault();   // 浏览器不再拿这一下去点焦点所在的按钮（下面自己点），也不滚动页面
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return true;   // 按住不放、带修饰键的：吞掉，什么都不做
      if (onOpt) { byKey = true; t.click(); } else open(false);
      return true;
    }
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault(); byKey = true;
      const l = opts(), i = onOpt ? l.indexOf(t) : -1, sel = l.findIndex(o => o.getAttribute('aria-selected') === 'true');
      const j = i < 0 ? Math.max(0, sel) : Math.max(0, Math.min(l.length - 1, i + (k === 'ArrowDown' ? 1 : -1)));
      l[j].focus({preventScroll: true});
      return true;
    }
    if (k === 'Tab') setTimeout(() => { if (!menu.hidden && !pick.contains(document.activeElement)) open(false); }, 0);   // Tab 照常移焦点，移出去了就关
    return false;
  };
  // 离开主界面（标题那一行被藏起来）时菜单关上，回来不会还开着
  new MutationObserver(() => { if (hd.hidden && !menu.hidden) open(false); }).observe(hd, {attributes: true, attributeFilter: ['hidden']});
  menu.addEventListener('click', e => {
    const b = e.target.closest('[role=option]'); if (!b) return;
    e.stopPropagation();
    const t = b.dataset.t;
    if (t) root.setAttribute('data-theme', t); else root.removeAttribute('data-theme');
    keep('theme', t || 'none');   // 「原来的」也存下（'none'），不然下次打开回到默认
    try {
      const u = new URL(location.href);
      if (u.searchParams.has('theme')) {
        u.searchParams.delete('theme');
        const q = [...u.searchParams].map(([k, v]) => v === '' ? encodeURIComponent(k) : `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
        history.replaceState(null, '', u.pathname + (q ? '?' + q : '') + u.hash);
      }
    } catch (x) {}
    const back = byKey;
    open(false); show(); b.blur();
    if (back) btn.focus({preventScroll: true});   // 用键盘开的、用键盘选的：焦点回钮上；鼠标、手指点选的照旧不留焦点
  });
  document.addEventListener('click', e => { if (!menu.hidden && !e.target.closest('.th-pick')) open(false); });
  show();
})();

/* ---------- 番茄钟（2026-12-13 CYR-89，CYR-69 第二阶段） ----------
   可选的专注计时：他点了才开始，不开就是原来的自由学习。和课表、加练、自选的题量互不相干，不碰排程、判分、出题、作答记录、同步。
   计时全按截止时间算（不数秒）：暂停、继续、刷新、切到后台、关了再开都照截止时间推。休息不算专注；一轮到点算一次完成，
   手动提前结束只记实际专注的时间、不加完成数。今天的专注时间按本机的日子算，跨过半夜的那一段分摊到两天。
   设置、计时、每日统计各存一个本机 localStorage 键（pomoSettings、pomoTimer、pomoDaily），只在状态变的时候写，不每秒写；
   读坏了就重置并在弹窗里说一句，写不进去照常计时、提示刷新会丢。另一个标签页改了，用 storage 事件跟上，不回写。
   页面上的元素（#pomoOpen、#pomoDialog 和里面那几个）由 index.html 给；旧页面缺哪个就整个不开，原来的一切照旧。 */
/* POMO-CORE BEGIN（纯逻辑：不碰页面、不读时钟，now 由调用的人给。tests/pomodoro.test.mjs 按这一行和 END 那一行把这一段抠出来测） */
const PomoCore = (() => {
  const MIN = 60000, LONG_EVERY = 4, KEEP_DAYS = 40, KEEP_KEYS = 80, MAX_MIN = 120;
  const PHASES = ['idle', 'work', 'pending', 'short', 'long', 'ready'];
  const RUN = new Set(['work', 'short', 'long']);
  const DEF = {work: 25, short: 5, long: 15, immersive: false};
  const pad = n => String(n).padStart(2, '0');
  const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const num = x => typeof x === 'number' && Number.isFinite(x);
  // 本机的日子和下一个半夜（默认照本机时区；测试可以换成固定的）
  const dayOf = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const nextMidnight = ms => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); };
  const clockOpt = o => ({dayOf: (o && o.dayOf) || dayOf, nextMidnight: (o && o.nextMidnight) || nextMidnight});
  // 分钟数：1 到 120 的整数。字符串只认前后可带空格的纯数字（「25.5」「1e1」「-3」「」都不算）
  function validMin(v) {
    if (typeof v === 'number') return Number.isInteger(v) && v >= 1 && v <= MAX_MIN ? v : null;
    if (typeof v !== 'string' || !/^\s*\d{1,3}\s*$/.test(v)) return null;
    const n = parseInt(v, 10);
    return n >= 1 && n <= MAX_MIN ? n : null;
  }
  // 设置：没存过（null）是默认、不算坏；存的不是对象、或某一项不合规矩，那一项用默认并算坏
  function cleanSettings(raw) {
    const s = {work: DEF.work, short: DEF.short, long: DEF.long, immersive: false};
    if (raw === null || raw === undefined) return {settings: s, bad: false};
    if (!isObj(raw)) return {settings: s, bad: true};
    let bad = false;
    for (const k of ['work', 'short', 'long']) {
      if (!(k in raw)) continue;
      const v = validMin(raw[k]);
      if (v === null) bad = true; else s[k] = v;
    }
    if ('immersive' in raw && typeof raw.immersive !== 'boolean') bad = true;
    s.immersive = raw.immersive === true;
    return {settings: s, bad};
  }
  const idle = () => ({v: 1, phase: 'idle', id: '', dur: 0, endAt: 0, left: 0, paused: false, segAt: 0, cycle: 0, doneAt: 0});
  // 计时：phase 是哪一段；dur 这一段一共多长；endAt 走着时的截止时间（停着时是 0）；left 停着时还剩多少；
  // segAt 专注正在走的这一小段从什么时候起算（停着、休息时是 0）；cycle 这一趟完成了几轮（结束就归零）；doneAt 专注到点的时刻（只在 pending）
  function cleanTimer(raw) {
    if (raw === null || raw === undefined) return {timer: idle(), bad: false};
    const t = isObj(raw) ? raw : null;
    const okNum = k => num(t[k]) && t[k] >= 0;
    if (!t || !PHASES.includes(t.phase) || !['dur', 'endAt', 'left', 'segAt', 'cycle', 'doneAt'].every(okNum) || typeof t.paused !== 'boolean'
        || typeof t.id !== 'string' || t.id.length > 40 || !Number.isInteger(t.cycle) || t.cycle > 1e6 || t.dur > MAX_MIN * MIN) return {timer: idle(), bad: true};
    if (t.phase === 'idle') return {timer: idle(), bad: false};
    const c = {v: 1, phase: t.phase, id: t.id, dur: t.dur, endAt: t.endAt, left: t.left, paused: t.paused, segAt: t.segAt, cycle: t.cycle, doneAt: t.doneAt};
    let ok = true;
    if (RUN.has(c.phase)) {
      ok = c.dur > 0 && (c.paused ? c.left > 0 && c.left <= c.dur && c.endAt === 0 && c.segAt === 0 : c.endAt > 0 && c.left === 0);
      if (ok && c.phase === 'work') ok = !!c.id && (c.paused || (c.segAt > 0 && c.segAt <= c.endAt));
      if (ok && c.phase !== 'work') ok = c.segAt === 0;
    } else if (c.phase === 'pending') ok = c.doneAt > 0 && !c.paused && c.cycle > 0;
    else if (c.phase === 'ready') ok = !c.paused;
    return ok ? {timer: c, bad: false} : {timer: idle(), bad: true};
  }
  const newId = now => Math.floor(now).toString(36) + Math.random().toString(36).slice(2, 6);
  const seg = (t, b) => [t.segAt, b, `s:${t.id}:${t.segAt}`];   // 一小段专注：[起, 止, 防重的键]
  const out = (t, credit = [], round = null) => ({t, credit, round});
  // 每一下操作返回 {t 新的计时, credit 要记进今天的专注小段, round 这一下完成的那一轮 {id, at}}；这一下做不了返回 null
  function start(t, s, now, id) {
    if (t.phase !== 'idle' && t.phase !== 'ready') return null;
    const dur = s.work * MIN;
    return out({...idle(), phase: 'work', id: id || newId(now), dur, endAt: now + dur, segAt: now, cycle: t.phase === 'ready' ? t.cycle : 0});
  }
  function pause(t, now) {
    if (!RUN.has(t.phase) || t.paused || now >= t.endAt) return null;   // 已经到点的交给 advance
    return out({...t, paused: true, left: t.endAt - now, endAt: 0, segAt: 0}, t.phase === 'work' ? [seg(t, now)] : []);
  }
  function resume(t, now) {
    if (!RUN.has(t.phase) || !t.paused) return null;
    return out({...t, paused: false, endAt: now + t.left, left: 0, segAt: t.phase === 'work' ? now : 0});
  }
  // 结束回自由学习：专注正走着的那一段照实记（不超过截止），不加完成数；休息不记。这一趟的轮数归零
  function stop(t, now) {
    if (t.phase === 'idle') return null;
    return out(idle(), t.phase === 'work' && !t.paused ? [seg(t, Math.min(now, t.endAt))] : []);
  }
  const restKind = cycle => (cycle > 0 && cycle % LONG_EVERY === 0 ? 'long' : 'short');
  function beginRest(t, s, now) {
    if (t.phase !== 'pending') return null;
    const kind = restKind(t.cycle), dur = s[kind] * MIN;
    return out({...t, phase: kind, dur, endAt: now + dur, left: 0, paused: false, segAt: 0, doneAt: 0});
  }
  function skipRest(t) {
    if (t.phase !== 'pending' && t.phase !== 'short' && t.phase !== 'long') return null;
    return out({...t, phase: 'ready', dur: 0, endAt: 0, left: 0, paused: false, segAt: 0, doneAt: 0});
  }
  // 时间往前推：到点的往下走，一次可以走好几步（关着页面、切到后台回来时）。
  // busy：他正在答一道题（或正在打字）：专注到点先停在 pending（「答完休息」），不打断；不忙了才开始休息。
  // 到点时不忙：休息从专注到点的那一刻起算；先等过答题的：从不忙的这一刻起算。休息完停在 ready，等他点下一轮
  function advance(t, s, now, busy) {
    let c = t, credit = [], round = null;
    if (c.phase === 'work' && !c.paused && now >= c.endAt) {
      credit = [seg(c, c.endAt)]; round = {id: c.id, at: c.endAt};
      c = {...c, phase: 'pending', cycle: c.cycle + 1, doneAt: c.endAt, endAt: 0, left: 0, segAt: 0};
    }
    if (c.phase === 'pending' && !busy) c = beginRest(c, s, round ? c.doneAt : now).t;
    if ((c.phase === 'short' || c.phase === 'long') && !c.paused && now >= c.endAt) c = skipRest(c).t;
    return c === t ? null : out(c, credit, round);
  }
  const due = (t, now, busy) => (RUN.has(t.phase) && !t.paused && now >= t.endAt) || (t.phase === 'pending' && !busy);
  // 每日统计：days[本机日子] = {n 完成轮数, ms 专注毫秒}；keys 记最近记过的小段和轮，同一段、同一轮只记一次（两个标签页同时到点也一样）
  const emptyDaily = () => ({v: 1, days: {}, keys: []});
  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  function cleanDaily(raw) {
    if (raw === null || raw === undefined) return {daily: emptyDaily(), bad: false};
    if (!isObj(raw) || !isObj(raw.days)) return {daily: emptyDaily(), bad: true};
    let bad = false;
    const days = {};
    for (const [d, x] of Object.entries(raw.days)) {
      if (DAY_RE.test(d) && isObj(x) && Number.isInteger(x.n) && x.n >= 0 && x.n < 1e5 && num(x.ms) && x.ms >= 0 && x.ms <= 86400000 * 1.05) days[d] = {n: x.n, ms: x.ms};
      else bad = true;
    }
    const keys = Array.isArray(raw.keys) ? raw.keys.filter(k => typeof k === 'string' && k.length <= 80) : [];
    if (!Array.isArray(raw.keys) || keys.length !== raw.keys.length) bad = true;
    return {daily: {v: 1, days, keys: keys.slice(-KEEP_KEYS)}, bad};
  }
  // 把 [a, b) 按本机的半夜切开：[[日子, 毫秒], ...]
  function splitDays(a, b, o) {
    const {dayOf: dof, nextMidnight: nm} = clockOpt(o), parts = [];
    let x = a, guard = 0;
    while (x < b && guard++ < 400) { const m = Math.min(b, nm(x)); if (!(m > x)) break; parts.push([dof(x), m - x]); x = m; }
    return parts;
  }
  function prune(daily, now, o) {
    const ds = Object.keys(daily.days).sort(), cut = clockOpt(o).dayOf(now - KEEP_DAYS * 86400000);
    const days = {};
    for (const d of ds) if (d >= cut) days[d] = daily.days[d];
    return {v: 1, days, keys: daily.keys.slice(-KEEP_KEYS)};
  }
  // 把一下操作的结果记进每日统计（返回新的一份，不改原来的）；什么都没记就原样返回
  function apply(daily, eff, now, o) {
    if (!eff || (!(eff.credit && eff.credit.length) && !eff.round)) return daily;
    const days = {...daily.days}, keys = daily.keys.slice();
    const bump = (d, n, ms) => { const e = days[d] || {n: 0, ms: 0}; days[d] = {n: e.n + n, ms: e.ms + ms}; };
    for (const [a, b, key] of eff.credit || []) {
      if (!(b > a) || keys.includes(key)) continue;
      keys.push(key);
      for (const [d, ms] of splitDays(a, b, o)) bump(d, 0, ms);
    }
    if (eff.round && !keys.includes('r:' + eff.round.id)) { keys.push('r:' + eff.round.id); bump(clockOpt(o).dayOf(eff.round.at), 1, 0); }
    return prune({v: 1, days, keys}, now, o);
  }
  // 今天（now 所在的本机日子）的完成数和专注时间：记过的，加上专注正走着的那一段落在今天的部分
  function today(daily, t, now, o) {
    const d = clockOpt(o).dayOf(now), base = daily.days[d] || {n: 0, ms: 0};
    let ms = base.ms;
    if (t.phase === 'work' && !t.paused && t.segAt) for (const [dd, x] of splitDays(t.segAt, Math.min(now, t.endAt), o)) if (dd === d) ms += x;
    return {n: base.n, ms};
  }
  const clock = ms => { const s = Math.ceil(Math.max(0, ms) / 1000); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const durText = ms => { const m = Math.floor(Math.max(0, ms) / MIN), h = Math.floor(m / 60); return h ? `${h}小时${pad(m % 60)}分` : `${m} 分钟`; };
  // 画面要的数：剩多少、进度（0 到 1，从 0 往上涨）、mm:ss
  function view(t, now) {
    const run = RUN.has(t.phase);
    const left = !run ? 0 : t.paused ? t.left : Math.max(0, t.endAt - now);
    const progress = run ? (t.dur ? Math.min(1, Math.max(0, 1 - left / t.dur)) : 0) : t.phase === 'pending' || t.phase === 'ready' ? 1 : 0;
    return {phase: t.phase, paused: !!t.paused, left, progress, clock: run ? clock(left) : ''};
  }
  // 下一次要刷新画面的时间（毫秒）：走着时对准下一整秒；停着、空闲时不用刷（null）
  function nextTick(t, now) {
    if (!RUN.has(t.phase) || t.paused) return null;
    const left = t.endAt - now;
    if (left <= 0) return 0;
    return (left % 1000) || 1000;
  }
  // 各个状态下的字和按钮（null 是藏起来）。busy 只影响 pending 的说明
  function texts(t, busy) {
    const k = c => ((c % LONG_EVERY) + LONG_EVERY) % LONG_EVERY;
    const nextNo = k(t.cycle) + 1, doneNo = k(t.cycle - 1) + 1;
    const base = {label: '番茄钟', title: '番茄钟', hint: '', round: `每 ${LONG_EVERY} 轮长休一次`, start: null, pause: null, skip: null, stop: null, settings: false, clock: false};
    switch (t.phase) {
      case 'idle': return {...base, hint: '点开始才计时，自由学习照旧。', start: '开始专注', settings: true};
      case 'work': return {...base, label: t.paused ? '已暂停' : '专注', title: t.paused ? '已暂停' : '专注中', hint: t.paused ? '计时停着，点继续接着算。' : '到点后答完这一题再休息。',
        round: `第 ${nextNo} 轮 · 每 ${LONG_EVERY} 轮长休`, pause: t.paused ? '继续' : '暂停', stop: '结束', clock: true};
      case 'pending': return {...base, label: '答完休息', title: '这一轮完成', hint: busy ? '答完这一题就休息。' : '可以休息了。',
        round: `第 ${doneNo} 轮完成`, start: '开始休息', skip: '跳过休息', stop: '结束'};
      case 'short': case 'long': return {...base, label: t.paused ? '已暂停' : t.phase === 'long' ? '长休' : '短休', title: t.phase === 'long' ? '长休' : '短休',
        hint: t.paused ? '休息停着，点继续接着算。' : t.phase === 'long' ? '走远一点，喝口水。' : '起来走走，看看远处。',
        round: t.phase === 'long' ? `${LONG_EVERY} 轮完成` : `第 ${doneNo} 轮完成`, pause: t.paused ? '继续' : '暂停', skip: '跳过休息', stop: '结束', clock: true};
      case 'ready': return {...base, label: '下一轮', title: '休息结束', hint: '准备好了再开始，结束就回自由学习。', round: `接下来第 ${nextNo} 轮`, start: '开始下一轮', stop: '结束', settings: true};
    }
    return base;
  }
  return {MIN, LONG_EVERY, DEF, PHASES, validMin, cleanSettings, idle, cleanTimer, start, pause, resume, stop, beginRest, skipRest, advance, due, restKind,
          emptyDaily, cleanDaily, splitDays, apply, today, clock, durText, view, nextTick, texts, dayOf, nextMidnight};
})();
/* POMO-CORE END */
// 页面这一层：读写本机存储、画、接按钮和按键。缺元素或浏览器没有 <dialog> 就整个不开
(() => {
  const P = PomoCore;
  const ids = ['pomoOpen', 'pomoLabel', 'pomoClock', 'pomoDialog', 'pomoClose', 'pomoTitle', 'pomoHint', 'pomoTime', 'pomoRound', 'pomoStats', 'pomoCount', 'pomoDuration',
               'pomoEstimate', 'pomoStorage', 'pomoOptions', 'pomoSettings', 'pomoWork', 'pomoShort', 'pomoLong', 'pomoImmersive', 'pomoStart', 'pomoPause', 'pomoSkip', 'pomoStop'];
  const el = {};
  for (const id of ids) el[id] = $(id);
  if (ids.some(id => !el[id]) || typeof el.pomoDialog.showModal !== 'function' || typeof el.pomoDialog.close !== 'function') return;
  const dlg = el.pomoDialog, KEY = {set: 'pomoSettings', timer: 'pomoTimer', daily: 'pomoDaily'};
  const MIN_IN = {work: el.pomoWork, short: el.pomoShort, long: el.pomoLong};
  const ANS_GAP = 1200;   // 答完一题以后至少留这么久给他看对错，再打开休息
  let ls = null;
  try { ls = window.localStorage; } catch (e) {}
  let pomoPrefix = '', pomoActive = false;
  const kOf = k => pomoPrefix + k;
  let badMsg = '', failMsg = ls ? '' : '本机存不进去，刷新后计时会丢。';
  // seen：每个键最近一次读到或写成的原文。存的和它一样就是没人动过（自己写不进去时也一样），手上那份才是准的
  let seen = {};
  const read = k => {   // {raw, savedAt}：没存过是 null；读坏了 bad；存储用不了 err；same：和上次读到、写成的一样
    if (!ls) return {raw: null, err: true};
    const fk = kOf(k);
    let s;
    try { s = ls.getItem(fk); } catch (e) { return {raw: null, err: true}; }
    const same = fk in seen && seen[fk] === s;
    seen[fk] = s;
    if (s === null) return {raw: null, same};
    try {
      const raw = JSON.parse(s);
      const savedAt = raw && typeof raw === 'object' && typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt) ? raw.savedAt : 0;
      return {raw, savedAt, same};
    } catch (e) { return {raw: null, bad: true, same}; }
  };
  const write = (k, v) => {
    if (!ls || !pomoActive) return false;
    const fk = kOf(k);
    const obj = k === KEY.timer ? {...v, savedAt: Date.now()} : v;
    const s = JSON.stringify(obj);
    try { ls.setItem(fk, s); seen[fk] = s; return true; }
    catch (e) { failMsg = '本机存不进去，刷新后计时会丢。'; return false; }
  };
  const load = (k, clean) => { const r = read(k); const c = clean(r.raw); if (r.bad || c.bad) badMsg = '番茄钟的本机记录读不了，已重置。'; return {val: c, broken: !!(r.bad || c.bad), savedAt: r.savedAt || 0}; };
  let S = P.cleanSettings(null).settings, T = P.idle(), D = P.emptyDaily();
  // 另一个标签页刚改过：动手之前拿最新的那一份。读不了、读坏了就用手上的
  const fresh = () => {
    const b = read(KEY.timer); if (!b.err && !b.bad && !b.same) { const c = P.cleanTimer(b.raw); if (!c.bad) T = c.timer; }
    const d = read(KEY.daily); if (!d.err && !d.bad && !d.same) { const c = P.cleanDaily(d.raw); if (!c.bad) D = c.daily; }
  };
  let ansAt = 0;   // 最近一次答完题的时刻
  let armed = false;   // 专注到点以后答完了一题：休息就该开始了。之后就算他很快按了「下一题」、下一道题露出来，也不再等它
  // 他正在忙：做题页上有一道还没答的题，或者光标在页面别处的输入框里（对照表、登录框），或者启动画面正在放，或者刚答完一题还在看对错
  const typingElse = () => {
    const a = document.activeElement;
    return !!a && !dlg.contains(a) && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(button|checkbox|radio|submit|reset|range|color|file|image|hidden)$/i.test(a.type))) && !a.readOnly && !a.disabled;
  };
  // 页面在后台（切走了、另一个标签页在前台）也算忙：到点只停在 pending，不在看不见的地方开始休息、弹窗，前台那个标签页答完那一题再提醒
  const busy = () => launching || document.hidden || (ansAt > 0 && Date.now() - ansAt < ANS_GAP) || (!armed && ((view === 'play' && !!cur && !locked && !dayOver) || typingElse()));
  const setText = (n, v) => { if (n.textContent !== v) n.textContent = v; };
  const show = (n, on) => { if (n.hidden === on) n.hidden = !on; };
  let dlgAt = 0, estimate = '';
  function paint() {
    const now = Date.now(), v = P.view(T, now), tx = P.texts(T, T.phase === 'pending' && busy());
    const pct = `${Math.round(v.progress * 1000) / 10}%`;
    for (const n of [el.pomoOpen, dlg]) {
      if (n.dataset.phase !== v.phase) n.dataset.phase = v.phase;
      if (v.paused) n.setAttribute('data-paused', 'true'); else n.removeAttribute('data-paused');
      n.style.setProperty('--pomo-progress', pct);
    }
    setText(el.pomoLabel, tx.label);
    setText(el.pomoClock, v.clock); show(el.pomoClock, tx.clock);
    const imm = S.immersive && v.phase === 'work' && !v.paused && view === 'play';
    if (document.body.classList.contains('pomo-immersive') !== imm) document.body.classList.toggle('pomo-immersive', imm);
    if (!dlg.open) return;
    const idle = v.phase === 'idle';
    setText(el.pomoTitle, tx.title);
    setText(el.pomoRound, tx.round);
    show(el.pomoRound, !idle);
    setText(el.pomoHint, idle ? `短休 ${S.short} 分钟 · 每 ${P.LONG_EVERY} 轮长休 ${S.long} 分钟` : tx.hint);
    setText(el.pomoTime, idle ? P.clock(S.work * 60000) : v.clock);
    show(el.pomoTime, idle || tx.clock);
    for (const [n, t] of [[el.pomoStart, tx.start], [el.pomoPause, tx.pause], [el.pomoSkip, tx.skip], [el.pomoStop, tx.stop]]) { if (t) setText(n, t); show(n, !!t); }
    show(el.pomoSettings, tx.settings);
    if (el.pomoImmersive.checked !== S.immersive) el.pomoImmersive.checked = S.immersive;
    const td = P.today(D, T, now);
    setText(el.pomoCount, String(td.n)); setText(el.pomoDuration, P.durText(td.ms)); setText(el.pomoEstimate, estimate);
    const msg = failMsg || badMsg;
    setText(el.pomoStorage, msg); show(el.pomoStorage, !!msg);
  }
  let tickT = 0;
  function schedule() {
    clearTimeout(tickT); tickT = 0;
    const n = P.nextTick(T, Date.now());
    if (n !== null) tickT = setTimeout(tick, Math.max(30, n + 15));
    else if (T.phase === 'pending') tickT = setTimeout(tick, 500);   // 等他答完：半秒看一次忙不忙
  }
  function tick() {
    tickT = 0;
    if (P.due(T, Date.now(), busy())) commit(null); else { paint(); schedule(); }
  }
  // 改计时的唯一入口：先拿最新的一份、把时间推到现在，再做这一下（fn），变了才写；记进每日统计的也在这里
  function commit(fn) {
    if (!pomoActive) return null;
    const now = Date.now(), b0 = busy();
    fresh();
    const before = T.phase;
    const a = P.advance(T, S, now, b0); if (a) T = a.t;
    const b = fn ? fn(T, now) : null; if (b) T = b.t;
    if ((T.phase !== 'work' && T.phase !== 'pending') || T.paused) armed = false;
    if (a || b) {
      write(KEY.timer, T);
      const eff = {credit: [].concat(a ? a.credit : [], b ? b.credit : []), round: (a && a.round) || (b && b.round) || null};
      const D2 = P.apply(D, eff, now);
      if (D2 !== D) { D = D2; write(KEY.daily, D); }
    }
    // 自己走到休息的（到点、或者等他答完）：打开休息的弹窗。答完的那一题的反馈留着，自动下一题停下（按「下一题」或回车再走），不在弹窗底下换题
    if (a && (a.t.phase === 'short' || a.t.phase === 'long') && (before === 'work' || before === 'pending') && !fn) openRest();
    paint(); schedule();
    return b;
  }
  function openRest() {
    if (autoAdv) { clearTimeout(advT); autoAdv = false; }
    openDlg();
  }
  function openDlg() {
    if (dlg.open) return;
    for (const [k, n] of Object.entries(MIN_IN)) { n.value = String(S[k]); n.setCustomValidity(''); }
    let e = '—';
    try { if (typeof Core.studyTime === 'function') e = `${Math.round(Core.studyTime(log, Core.localDay(new Date())).todayMs / 60000)} 分钟`; } catch (x) {}
    estimate = e;
    el.pomoOptions.open = el.pomoStats.open = false;
    try { dlg.showModal(); } catch (x) { return; }
    dlg.scrollTop = 0;
    // 焦点放在弹窗本身，不落在第一个按钮（「关闭」）上：刚答完题顺手按的回车、空格什么都不点；要点按钮用 Tab 移过去
    dlg.tabIndex = -1;
    try { dlg.focus({preventScroll: true}); } catch (x) {}
    dlgAt = Date.now();
    paint();
  }
  // 弹窗开着的时间不算进底下那道没答的题的用时（休息时看着倒计时，不是在答题）。
  // 按 open 属性被拿掉的那一刻算（MutationObserver 是微任务，紧跟着关上的那一下）：close 事件是排在后面的任务，
  // 走查里见过它晚到、他已经接着交了下一题（2026-12-13）
  new MutationObserver(() => {
    if (dlg.open || !dlgAt) return;
    const now = Date.now();
    if (cur && !locked && cur.shownAt) cur.shownAt += now - Math.max(dlgAt, cur.shownAt);
    dlgAt = 0;
  }).observe(dlg, {attributes: true, attributeFilter: ['open']});
  dlg.addEventListener('close', () => {
    // 关上以后浏览器把焦点还给打开前的元素。用鼠标、手指点开的不留在 #pomoOpen 上：不然接着按回车又把弹窗打开，而不是「下一题」
    setTimeout(() => { if (!byKey && document.activeElement === el.pomoOpen) el.pomoOpen.blur(); byKey = false; }, 0);
    paint(); schedule();
  });
  let byKey = false;   // 这一次是不是用键盘打开的（点击事件的 detail 是 0）
  el.pomoOpen.addEventListener('click', e => { byKey = e.detail === 0; commit(null); openDlg(); });
  el.pomoClose.addEventListener('click', () => dlg.close());
  // 分钟数：打字时只标对错，改完（change）合规矩才存
  for (const [k, n] of Object.entries(MIN_IN)) {
    n.addEventListener('input', () => n.setCustomValidity(P.validMin(n.value) === null ? '填 1 到 120 的整数' : ''));
    n.addEventListener('change', () => {
      const v = P.validMin(n.value);
      n.setCustomValidity(v === null ? '填 1 到 120 的整数' : '');
      if (v === null || S[k] === v) return;
      S = {...S, [k]: v}; write(KEY.set, S); paint();
    });
  }
  el.pomoImmersive.addEventListener('change', () => { S = {...S, immersive: !!el.pomoImmersive.checked}; write(KEY.set, S); paint(); });
  el.pomoStart.addEventListener('click', () => {
    if (T.phase === 'pending') { commit((t, now) => P.beginRest(t, S, now)); return; }
    if (T.phase !== 'idle' && T.phase !== 'ready') return;
    for (const [k, n] of Object.entries(MIN_IN)) {   // 开始前把三个分钟数都核一遍，不合规矩的停在那一格
      const v = P.validMin(n.value);
      if (v === null) { el.pomoOptions.open = true; n.setCustomValidity('填 1 到 120 的整数'); n.reportValidity(); return; }
      n.setCustomValidity('');
      if (S[k] !== v) S = {...S, [k]: v};
    }
    write(KEY.set, S);
    const r = commit((t, now) => P.start(t, S, now));
    if (r && T.phase === 'work') dlg.close();   // 开始专注就回到原来的页面接着学
  });
  el.pomoPause.addEventListener('click', () => commit((t, now) => (t.paused ? P.resume(t, now) : P.pause(t, now))));
  el.pomoSkip.addEventListener('click', () => commit(t => P.skipRest(t)));
  el.pomoStop.addEventListener('click', () => { commit((t, now) => P.stop(t, now)); dlg.close(); });
  // 弹窗开着时的按键都归弹窗：不答题、不翻页、不返回；Esc 交给 <dialog> 自己关（不拦默认动作）
  pomoKeys = e => { if (!dlg.open) return false; gesture = true; return true; };
  pomoAfterAnswer = () => {
    if (!pomoActive || T.phase === 'idle') return;
    const now = Date.now();
    ansAt = now;
    // 专注还没到点、也不会在看对错的这一会儿里到点：照常，自动下一题也照常。
    // 快到点（剩的不到 ANS_GAP）也算这一题答完就休息：不然自动下一题先跳过去，到点时又停在下一道没答的题上等
    if (T.phase !== 'pending' && !(T.phase === 'work' && !T.paused && T.endAt - now <= ANS_GAP)) return;
    armed = true;
    if (autoAdv) { clearTimeout(advT); autoAdv = false; }   // 这一题答完就该休息了：别自动换到下一题（「下一题」和回车照常能走）
    clearTimeout(tickT); tickT = setTimeout(tick, ANS_GAP + 30);
  };
  pomoOnView = () => { if (!pomoActive) return; if (T.phase !== 'idle' || document.body.classList.contains('pomo-immersive')) { paint(); if (T.phase === 'pending') { clearTimeout(tickT); tickT = setTimeout(tick, 60); } } };
  pomoSuspend = () => {
    pomoActive = false;
    clearTimeout(tickT); tickT = 0;
    if (dlg.open) { try { dlg.close(); } catch (e) {} }
    el.pomoOpen.hidden = true;
    document.body.classList.remove('pomo-immersive');
  };
  pomoBeforeSwitch = () => {
    if (!pomoActive) return;
    if (dlg.open) { try { dlg.close(); } catch (e) {} }
    if ((T.phase === 'work' || T.phase === 'short' || T.phase === 'long') && !T.paused) commit((t, now) => P.pause(t, now));
    pomoSuspend();
  };
  pomoBind = profile => {
    pomoPrefix = profile && profile.id ? `p.${profile.id}.` : '';
    pomoActive = true;
    seen = {};
    badMsg = '';
    failMsg = ls ? '' : '本机存不进去，刷新后计时会丢。';
    const a = load(KEY.set, P.cleanSettings), b = load(KEY.timer, P.cleanTimer), c = load(KEY.daily, P.cleanDaily);
    S = a.val.settings; T = b.val.timer; D = c.val.daily;
    if (a.broken) write(KEY.set, S);
    if (b.broken) write(KEY.timer, T);
    if (c.broken) write(KEY.daily, D);
    if (profile && profile.closedAt > 0) {
      const settled = ProfileCore.settleClosedPomo(T, b.savedAt, profile.closedAt, S, P);
      if (settled) {
        T = settled.t;
        write(KEY.timer, T);
        const D2 = P.apply(D, settled, profile.closedAt);
        if (D2 !== D) { D = D2; write(KEY.daily, D); }
      }
    }
    el.pomoOpen.hidden = false;
    commit(null);
  };
  document.addEventListener('visibilitychange', () => { if (pomoActive && !document.hidden && T.phase !== 'idle') tick(); });
  // 另一个标签页改了同一份档案的番茄钟：跟上它，不回写
  addEventListener('storage', e => {
    if (!pomoActive) return;
    if (e.storageArea && e.storageArea !== ls) return;
    const fkSet = kOf(KEY.set), fkTimer = kOf(KEY.timer), fkDaily = kOf(KEY.daily);
    if (e.key !== null && e.key !== fkSet && e.key !== fkTimer && e.key !== fkDaily) return;
    let raw = null;
    const get = fk => (e.key === null ? null : e.key === fk ? e.newValue : undefined);
    const parse = s => { try { return s === null ? null : JSON.parse(s); } catch (x) { return undefined; } };
    if ((raw = get(fkSet)) !== undefined) { const c = P.cleanSettings(parse(raw)); if (!c.bad) S = c.settings; }
    if ((raw = get(fkTimer)) !== undefined) { const c = P.cleanTimer(parse(raw)); if (!c.bad) T = c.timer; }
    if ((raw = get(fkDaily)) !== undefined) { const c = P.cleanDaily(parse(raw)); if (!c.bad) D = c.daily; }
    if (dlg.open) for (const [k, n] of Object.entries(MIN_IN)) if (document.activeElement !== n) n.value = String(S[k]);
    paint(); schedule();
  });
})();

// 开机中途抛错：把原话写在主界面上，不停在「正在读取」
boot().catch(e => {
  const msg = e && e.message ? e.message : String(e);
  document.body.dataset.err = (document.body.dataset.err || '') + msg + ';';
  try { if (view !== 'home') nav('home', {instant: true}); } catch (x) {}
  try { halt('打不开', msg); } catch (x) { try { showAlert(`打不开：${msg}`); } catch (y) {} }
});
})();
