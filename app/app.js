// 页面：读题库和作答记录，出今天的课表，答题，存记录，画知识点地图。
// 排程和统计全在 core.js；这里的动效时长和关键帧照搬已确认的样张，不要改。
(() => {
'use strict';
window.addEventListener('error', e => { document.body.dataset.err = (document.body.dataset.err || '') + e.message + ';'; });

const $ = id => document.getElementById(id), $$ = s => [...document.querySelectorAll(s)];
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2,.8,.2,1)', SPRING = 'cubic-bezier(.3,1.6,.5,1)', OUT = 'cubic-bezier(.6,0,.9,.3)';
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

const vDone = $('vDone'), barDone = $('barDone'), vCombo = $('vCombo'), vStreak = $('vStreak'), vDays = $('vDays'), kDays = $('kDays'),
      todayEl = $('today'), tSfx = $('tSfx'), tVoice = $('tVoice'), alertEl = $('alert'), alertText = $('alertText'), alertBtn = $('alertBtn'),
      phasesEl = $('phases'), ind = $('ind'), qBox = $('q'), qTag = $('qTag'), qNo = $('qNo'), qText = $('qText'), qHint = $('qHint'),
      opts = $('opts'), inForm = $('inForm'), inBox = $('inBox'), sumEl = $('sum'), weakEl = $('weak'), qWhy = $('qWhy'),
      moreBtn = $('more'), toMapBtn = $('toMap'), nextBtn = $('next'), voice = $('voice'), vJa = $('vJa'), vZh = $('vZh'),
      cardsEl = $('cards'), mapSum = $('mapSum'), mapGroups = $('mapGroups'), fx = $('fx'), banner = $('banner'), flash = $('flash'),
      plate = $('plate'), edge = $('edge'), bTitle = $('bTitle'), bJa = $('bJa'), bTag = $('bTag'), seal = $('seal'),
      stage = document.querySelector('#viewTrain .stage'),
      voiceName = $('voiceName'), noteEl = $('note'), listenEl = $('listen'), playBtn = $('play'), slowBtn = $('slow'), qScript = $('qScript'),
      planBox = $('planBox'), planSum = $('planSum'), planNote = $('planNote'),
      nDone = $('nDone'), nTotal = $('nTotal'), nCombo = $('nCombo'), dDone = $('dDone'), dCombo = $('dCombo'),
      flagBox = $('flagBox'), flagBtn = $('flag'), flagDone = $('flagDone'),
      toPlaceBtn = $('toPlace'), toDrillBtn = $('toDrill'), backBtn = $('back');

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
            20: {t: '连对二十题', v: [{ja: '二十問連続で正解。見事です。', zh: '连续答对二十题，漂亮。'}, {ja: '二十問連続。本当にすごいです。', zh: '连续二十题。真厉害。'}]}},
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
const allLines = () => { const out = []; (function walk(o) { if (!o || typeof o !== 'object') return; if (typeof o.ja === 'string') out.push(o.ja); for (const k of Object.keys(o)) walk(o[k]); })(LINES); return out; };

/* ---------- 音效（合成音，不用任何素材） ---------- */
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
const sfx = {
  tick()  { tone(1400, 0, .04, 'square', .02); },
  ok()    { tone(660, 0, .12); tone(990, .08, .2); },
  no()    { tone(180, 0, .2, 'sawtooth', .05, 90); },
  whoosh(){ noise(.28, .05, 300, 5000); },
  stamp() { tone(120, 0, .18, 'sine', .14, 50); noise(.06, .08, 1500, 700); },
  up()    { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .07, .22)); },
};

/* ---------- 语音与字幕：先放录好的配音，没有就用浏览器日语语音，再没有就只出字幕 ----------
   已定配音：ElevenLabs 声音「amuro」(voice_id 9wuWjGIR6FYAWDzxx9um)，模型 eleven_v4，台词前加 [calm] [softly]。
   新录的音频放进 app/audio/，在 CLIPS 里登记对应的台词。 */
const CLIPS = {perfect: 'audio/perfect.mp3'};
const clips = {};
const clipsReady = Promise.all(Object.entries(CLIPS).map(([k, src]) => new Promise(res => {
  const a = new Audio(); a.preload = 'auto';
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
  if (!a) { a = new Audio(); a.preload = 'auto'; a.src = `audio/lines/${f}`; lineCache.set(f, a); }
  return a.error ? null : a;   // 文件坏了就当没有
}
let jaVoice = null, voiceT = 0, playing = null;
function setToggle(b, name, v) { b.setAttribute('aria-pressed', v); b.textContent = `${name} ${v ? '开' : '关'}`; }
function pickVoice() {
  try {
    const js = speechSynthesis.getVoices().filter(v => /^ja/i.test(v.lang));
    // 先挑听起来自然的：Edge 的 Natural，其次带 Online 的，再其次 Chrome 的 Google 语音，最后才是系统自带的旧语音
    jaVoice = js.find(v => /natural/i.test(v.name)) || js.find(v => /online/i.test(v.name)) || js.find(v => /google/i.test(v.name)) || js[0] || null;
  } catch (e) { jaVoice = null; }
  if (jaVoice || hasClips) { tVoice.disabled = false; setToggle(tVoice, '语音', on(tVoice)); }
  else { tVoice.disabled = true; tVoice.textContent = '没有日语语音'; }
  voiceName.textContent = jaVoice ? jaVoice.name.replace(/^Microsoft\s+/, '').replace(/\s*-\s*Japanese.*$/i, '').slice(0, 32) : '';   // 显示在用哪个语音，方便你告诉我听到的是什么
}
if ('speechSynthesis' in window) {
  pickVoice();
  if (speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', pickVoice);
} else if (!hasClips) { tVoice.disabled = true; tVoice.textContent = '没有日语语音'; }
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
  if (playing) { playing.pause(); playing = null; }
  if ('speechSynthesis' in window) { try { speechSynthesis.cancel(); } catch (e) {} }
}
function speakJa(text, rate) {
  try { const u = new SpeechSynthesisUtterance(text); u.voice = jaVoice; u.lang = jaVoice.lang; u.rate = rate || 1; speechSynthesis.speak(u); return u; } catch (e) { return null; }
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
// 答完先出声的那一段：{text, rate, src}。src 是录好的配音（现在只有听力题可能有）。没有可念的返回 null
function leadOf(it) {
  if (typeof it.say === 'string') return it.say ? {text: it.say, rate: 1} : null;
  if (it.skill === 'listening') return {text: it.audio, rate: 1, src: pickClip(it, itemClips)};
  const text = (it.skill === 'vocab' ? readingOf(it) : sentenceOf(it)).replace(/[〜～]/g, '').replace(/—+/g, ' ');   // 〜 和破折号语音念不了
  return text ? {text, rate: it.skill === 'vocab' ? .9 : 1} : null;
}
let lead = null;   // 排在下一句台词前面先念的那一段。答完题放进来，say 念台词之前先念它；这次作答没有台词，就由 sayLead 单独念
function playLead(l, then) {
  const k = voiceSeq, done = () => { if (k !== voiceSeq) return; leadUntil = 0; if (then) then(); };
  leadUntil = Date.now() + Math.min(8000, 800 + l.text.length * 280);
  if (l.src) {   // 录好的配音；放不出来就当念完了
    qAudio.onended = done; qAudio.onerror = done;
    qAudio.src = l.src; qAudio.defaultPlaybackRate = qAudio.playbackRate = 1; playing = qAudio; qAudio.play().catch(() => {});
    return;
  }
  leadU = jaVoice ? speakJa(l.text, l.rate) : null;
  if (leadU) leadU.onend = done; else done();
}
function sayLead() {
  const first = lead; lead = null;
  if (!first) return;
  hush();
  if (gesture && on(tVoice)) playLead(first);
}
function say(ja, zh, key) {
  vJa.textContent = ja; vZh.textContent = zh;
  [vJa, vZh].forEach((n, i) => n.animate([{opacity: 0, transform: 'translateY(6px)'}, {opacity: 1, transform: 'none'}], {duration: 260, delay: i * 60, easing: EASE, fill: 'backwards'}));
  const clip = clips[key] || lineAudio(ja);
  const dur = clip && isFinite(clip.duration) ? clip.duration * 1000 : Math.min(4200, Math.max(1300, ja.length * 150));
  voice.classList.add('on'); clearTimeout(voiceT);
  voiceT = setTimeout(() => voice.classList.remove('on'), dur);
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
const qAudio = new Audio(); qAudio.preload = 'auto';
// 这道听力题放哪个录音：返回文件地址；返回 null 就用浏览器语音念 item.audio。
// 录音是照当时的 item.audio 生成的，登记表里记着那句话。只有它和题目现在的 audio 一样（不算空白）才放：
// 以后为了纠正读音改了 audio，旧录音就对不上，自动退回浏览器语音，直到重录。标点、假名和汉字的差别都算不同。
function pickClip(item, clips) {
  const c = clips && clips[item.id];
  if (!c || typeof c.file !== 'string' || typeof c.text !== 'string') return null;
  const bare = t => String(t).replace(/\s+/g, '');
  return bare(c.text) === bare(item.audio) ? c.file : null;
}
const canHear = it => !!jaVoice || stubVoice || !!pickClip(it, itemClips);   // 这道听力题出得了声
function speakTts(text, rate) { if (jaVoice) speakJa(text, rate); }
function speakQ(rate) {
  if (!cur || cur.item.skill !== 'listening') return;
  hush();
  cur.plays++; if (rate < 1) cur.slow++;   // 答题前听了几次、其中慢速几次，随作答一起记下
  const it = cur.item, text = it.audio, src = pickClip(it, itemClips);
  voice.classList.add('on'); clearTimeout(voiceT);
  voiceT = setTimeout(() => voice.classList.remove('on'), Math.min(9000, Math.max(1500, text.length * 190 / rate)));
  if (stubVoice) { document.body.dataset.heard = text; document.body.dataset.heardClip = src || ''; return; }   // 测试时没有真语音，把要念的文字和要放的录音记下来供测试脚本读取
  if (!src) return speakTts(text, rate);
  qAudio.onerror = () => { if (cur && cur.item === it && playing === qAudio) { playing = null; speakTts(text, rate); } };   // 文件坏了或被删了：退回浏览器语音
  qAudio.src = src; qAudio.defaultPlaybackRate = qAudio.playbackRate = rate;   // 慢速是放慢录音，音高不变
  playing = qAudio; qAudio.play().catch(() => {});
}

/* ---------- 事件横幅：进场、停留、退场，任何输入都能跳过 ---------- */
let bAnims = [], bTimers = [];
function skipBanner() { bTimers.forEach(clearTimeout); bTimers = []; bAnims.forEach(a => a.cancel()); bAnims = []; }
// e：{t 标题, ja, zh, acc 'hot'|'ok', tag 读数, roll 会变的读数 [前缀, 旧值, 新值, 后缀], seal 四字印章, short 短横幅, clip 配音名, chime 是否响升级音}
function fire(e) {
  skipBanner();
  const acc = e.acc || 'hot';
  const T = RM ? 1000 : (e.short ? 1500 : 2100);
  banner.style.setProperty('--acc', `var(--${acc})`);
  banner.style.setProperty('--acc2', `var(--${acc}2)`);
  banner.style.setProperty('--on', `var(--on-${acc})`);
  bTitle.textContent = e.t; bJa.textContent = e.ja;
  if (e.roll && String(e.roll[1]) !== String(e.roll[2])) {   // 读数先显示旧值，落定约 0.35 秒后当面变成新值
    const [pre, from, to, post] = e.roll, n = document.createElement('b');
    n.className = 'n'; n.textContent = from;
    bTag.textContent = pre; bTag.append(n, post);
    bTimers.push(setTimeout(() => {
      roll(n, to); sfx.tick();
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
  sfx.whoosh();
  if (e.chime) sfx.up();
  say(e.ja, e.zh, e.clip);
}

/* ---------- 小反馈 ---------- */
const BURST = ['var(--hot)', 'var(--ok)', 'var(--cool)', 'var(--lv3)'];
function burst(node) {
  if (RM || !node) return;
  const r = node.getBoundingClientRect(), cx = r.left + r.width / 2 - 4, cy = r.top + r.height / 2 - 4;
  for (let i = 0; i < 14; i++) {
    const p = document.createElement('i'); p.className = 'pt';
    p.style.cssText = `left:${cx}px;top:${cy}px;background:${BURST[i % BURST.length]}`;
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

/* ---------- 数据 ---------- */
let cfg = null, content = {points: [], items: [], groups: []}, pointById = new Map(), log = [], today = '';
let state = new Map(), stats = new Map(), plan = {phases: [], total: 0, moreNew: 0}, sess = null, extra = 0;
// mode：'day' 今天的课表；'place' 摸底的一组；'drill' 加练的一组。做一组时 plan 和 sess 换成这一组的，今天课表的留在 dayPlan、daySess。
let mode = 'day', group = null, dayPlan = plan, daySess = null, drillRound = 0, groupFired = false;
let cur = null, locked = false, advT = 0, lastPhase = null, summaryFired = false, view = 'train', wrongN = 0, ready = false;
const pending = []; let flushing = false;

function usable(it, ids) {
  return it && typeof it.id === 'string' && Array.isArray(it.points) && it.points.length && it.points.every(p => ids.has(p)) &&
    typeof it.q === 'string' && typeof it.answer === 'string' &&
    ((it.type === 'choice' && Array.isArray(it.options) && it.options.includes(it.answer)) ||
     (it.type === 'input' && Array.isArray(it.accept) && it.accept.length));
}
const pool = () => content.items.filter(i => i.skill !== 'listening' || canHear(i));   // 出不了声的听力题不排：没有日语语音、也没有录好的配音
function recompute() {
  // 加练记录算不算进排程由 engine.drill 定；摸底的规则要题库，只在 engine.placement 开着时才起作用。没配置时和以前一样
  state = Core.replay(log, undefined, cfg.engine, content.items);
  stats = Core.pointStats(content.points, content.items, state, today);
  dayPlan = Core.buildPlan(pool(), log, today, cfg, extra);
  daySess = Core.sessionState(dayPlan, log, today, cfg.engine);   // 摸底和加练的记录不算进今天课表的进度
  if (mode === 'place') { plan = group; sess = Core.placeState(group, log, today); }
  else if (mode === 'drill') { plan = group; sess = Core.drillState(group, log, today); }
  else { plan = dayPlan; sess = daySess; }
}
// 入口上的数：还剩几个词没摸底、加练凑得出几题。加练要把整份记录过几遍，记录条数没变就用上一次的结果
let drillMemo = {n: -1, plans: new Map()};
function drillPlan(round) {
  if (drillMemo.n !== log.length) drillMemo = {n: log.length, plans: new Map()};
  if (!drillMemo.plans.has(round)) drillMemo.plans.set(round, Core.buildDrill(pool(), log, today, cfg, {round}));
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
// 服务认得 place 才给摸底：没重启的旧服务会把这个字段丢掉，存下来的就成了普通作答，以后补不回来
function placeLeft() { return Core.placeOn(cfg.engine) && accepts.has('place') ? Core.buildPlacement(pool(), log, today, cfg).left : 0; }
// withDrill：加练的入口只在今天课表一题都没答时和结算时出（做到一半答错的题还排在今天的队尾，不该先拿去加练）
function renderEntries(withDrill) {
  const left = placeLeft(), dr = withDrill ? nextDrill() : null;
  toPlaceBtn.hidden = !left; toPlaceBtn.textContent = `摸底 · 还剩 ${left} 个词`;
  toDrillBtn.hidden = !dr; if (dr) toDrillBtn.textContent = `加练 · ${dr.left} 题`;
}
function startGroup(kind) {
  sfx.tick(); clearTimeout(advT);
  if (kind === 'drill') {
    const dr = nextDrill(); if (!dr) return;
    drillRound = dr.round; group = dr.plan;
    try { sessionStorage.setItem('drill', JSON.stringify({d: today, n: drillRound})); } catch (e) {}
  } else group = Core.buildPlacement(pool(), log, today, cfg);
  if (!group.total) { group = null; return; }
  mode = kind; lastPhase = null; groupFired = false;
  recompute(); renderTop(); showCurrent();
  const l = pickLine(`group.${kind}`, LINES.group[kind]);
  fire({t: l.t, ja: l.ja, zh: l.zh, acc: 'hot', tag: `${group.total} 题`, short: true});
}
function backToDay() {
  sfx.tick(); clearTimeout(advT);
  mode = 'day'; group = null; lastPhase = null;
  recompute(); renderTop(); showCurrent();
}
function showAlert(text, retry) { alertText.textContent = text; alertBtn.hidden = !retry; alertEl.hidden = false; }
async function flush() {
  if (flushing) return; flushing = true;
  while (pending.length) {
    try {
      const r = await fetch('/api/review', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(pending[0])});
      if (!r.ok) throw new Error(String(r.status));
      pending.shift();
    } catch (e) {
      showAlert(`有 ${pending.length} 条作答还没存进文件。本地服务可能已经关了，请重新双击「启动.bat」，再点重试。`, true);
      flushing = false; return;
    }
  }
  if (!alertBtn.hidden) alertEl.hidden = true;
  flushing = false;
}
function save(rec) { pending.push(rec); flush(); }
addEventListener('beforeunload', e => { if (pending.length) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- 顶栏和阶段条 ---------- */
function renderTop(live) {   // live：这次变化是刚答的一题引起的，数字滚动；打开页面、加练时直接写上
  const set = live ? setNum : put;
  $('kDone').textContent = mode === 'day' ? '今日进度' : '这一组';   // 做摸底、加练时顶上显示这一组的进度
  set(nDone, sess.cleared); put(nTotal, sess.total);
  barDone.style.transform = `scaleX(${sess.total ? sess.cleared / sess.total : 0})`;
  set(nCombo, sess.combo); vCombo.classList.toggle('lit', sess.combo > 0);
  vStreak.textContent = Core.streak(log, today);
  vDays.textContent = Math.max(0, Core.dayDiff(today, cfg.examDate));
  kDays.textContent = cfg.examDateTentative ? '距离考试（暂定）' : '距离考试';
}
let phaseKey = '';
function renderPhases() {
  const names = plan.phases.map(p => p.name).concat(plan.total ? ['结算'] : []);
  const key = names.join('|');
  if (key !== phaseKey) { phasesEl.innerHTML = names.map(n => `<li>${esc(n)}</li>`).join(''); phaseKey = key; }
  const at = sess.cur === -1 ? names.length - 1 : sess.cur;
  [...phasesEl.children].forEach((li, k) => { li.classList.toggle('done', k < at); li.classList.toggle('cur', k === at); });
  const li = phasesEl.children[at];
  ind.style.transform = li ? `translateX(${li.offsetLeft}px) scaleX(${li.offsetWidth})` : 'scaleX(0)';
}
addEventListener('resize', () => ready && renderPhases());

/* ---------- 卡牌 ---------- */
function cardHTML(p, s, full) {
  const duo = full ? `<div class="duo">${[['认得', s.recog], ['写出', s.prod]].filter(([, k]) => k.n).map(([name, k]) =>
      `<span class="k">${name}</span><i class="bar"><b style="transform:scaleX(${k.m})"></b></i>`).join('')}</div>
      <span class="k meta">${s.n} 题 · 到期 ${s.due}</span>`
    : `<i class="bar"><b style="transform:scaleX(${Core.levelProgress(s.m)})"></b></i>`;
  return `<article class="card lv${s.level}" data-id="${esc(p.id)}" data-lv="${s.level}">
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
  const c = cardOf(id), s = stats.get(id); if (!c || !s) return;
  c.dataset.lv = s.level; c.className = `card lv${s.level}`; c.querySelector('.lv').textContent = `L${s.level}`;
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
  if (c.scrollIntoView) c.scrollIntoView({block: 'nearest', inline: 'center', behavior: RM ? 'auto' : 'smooth'});
  c.animate([{transform: 'translateY(0) scale(1)', easing: SPRING}, {transform: 'translateY(-14px) scale(1.07)', offset: .3}, {transform: 'translateY(-14px) scale(1.07)', offset: .72, easing: EASE}, {transform: 'translateY(0) scale(1)'}], {duration: RM ? 400 : 1150});
  c.querySelector('.glow').animate([{opacity: 0}, {opacity: .45, offset: .3}, {opacity: 0}], {duration: 900});
  c.querySelector('.shine').animate([{transform: 'translateX(-130%) skewX(-20deg)'}, {transform: 'translateX(330%) skewX(-20deg)'}], {duration: 700, delay: 260, easing: EASE});
  setTimeout(() => {
    setCard(id);
    lv.animate([{transform: 'translateY(100%)', opacity: 0}, {transform: 'translateY(0)', opacity: 1}], {duration: 320, easing: SPRING});
  }, 340);
}

/* ---------- 题目面板 ---------- */
function clearPanel() {
  clearTimeout(advT); stopCount();
  for (const n of [qTag, listenEl, opts, inForm, sumEl, weakEl, qScript, qWhy, moreBtn, toMapBtn, nextBtn, flagBox, toPlaceBtn, toDrillBtn, backBtn]) n.hidden = true;
  qNo.textContent = ''; qHint.textContent = ''; qWhy.className = 'q-why';
}
function message(title, hint) {
  clearPanel(); cur = null;
  qText.lang = 'zh-Hans'; qText.textContent = title; qHint.textContent = hint || '';
}
function enter(nodes) {
  nodes.forEach((n, i) => n.animate([{opacity: 0, transform: 'translateY(14px)'}, {opacity: 1, transform: 'none'}], {duration: RM ? 1 : 320, delay: i * 50, easing: EASE, fill: 'backwards'}));
}
function showCurrent() {
  locked = false; cur = null;
  renderPhases(); renderCards();
  if (!content.items.length) return message('题库是空的', 'content 文件夹里还没有题目。');
  if (sess.cur === -1) return mode === 'day' ? showSummary() : showGroupSummary();
  const ph = sess.phases[sess.cur], it = ph.queue[0];
  if (lastPhase !== null && lastPhase !== ph.key && LINES.phase[ph.key]) {
    const l = pickLine(`phase.${ph.key}`, LINES.phase[ph.key]);
    const was = sess.phases.findIndex(x => x.key === lastPhase) + 1 || sess.cur + 1;   // 上一个阶段是第几个；找不到就不滚
    fire({t: ph.name, ja: l.ja, zh: l.zh, acc: 'hot', roll: ['', was, sess.cur + 1, `/${plan.phases.length + 1}`], short: true});
  }
  lastPhase = ph.key;
  const tries = log.filter(r => r.d === today && r.item === it.id).length;
  cur = {item: it, shownAt: Date.now(), plays: 0, slow: 0};
  clearPanel();
  if (mode === 'day') renderEntries(daySess.answered === 0); else backBtn.hidden = false;
  const pt = pointById.get(it.points[0]);
  qTag.textContent = pt ? pt.name : ''; qTag.hidden = !pt;
  qNo.innerHTML = `<span class="k" lang="ja">${esc(it.src)}</span><span class="read">${Math.min(ph.cleared + 1, ph.total)}/${ph.total}</span>`;
  qText.lang = it.qz ? 'zh-Hans' : 'ja'; qText.textContent = it.q; qHint.textContent = it.hint || '';
  if (it.skill === 'listening') {
    listenEl.hidden = false; vJa.textContent = ''; vZh.textContent = '';
    if (gesture) setTimeout(() => { if (cur && cur.item === it && !locked) speakQ(1); }, 350);   // 第一次点击之前浏览器不让出声，那时靠「播放」按钮
  }
  if (it.type === 'choice') {
    const order = Core.seededShuffle(it.options, `${it.id}|${today}|${tries}`);
    const long = order.some(o => o.length > 8);
    opts.innerHTML = order.map((o, i) => `<button class="opt${long ? ' long' : ''}" lang="${it.oz ? 'zh-Hans' : 'ja'}" data-v="${esc(o)}"><span class="read">${i + 1}</span><span>${esc(o)}</span></button>`).join('');
    opts.hidden = false;
    enter([qText, qHint, opts]);
  } else {
    inBox.value = ''; inBox.readOnly = false; inBox.className = 'inbox'; inForm.hidden = false; $('inGo').hidden = false;
    enter([qText, qHint, inForm]);
    if (view === 'train') inBox.focus({preventScroll: true});
  }
}
function answer(given) {
  if (locked || !cur) return;
  if (Core.localDay(new Date()) !== today) { location.reload(); return; }   // 过了半夜，重新出今天的课表
  locked = true;
  const it = cur.item, ok = Core.checkAnswer(it, given);
  const before = it.points.map(pid => (stats.get(pid) ? stats.get(pid).level : 1));
  const cleared0 = sess.cleared, combo0 = sess.combo;
  const rec = {t: Date.now(), d: today, item: it.id, ok, ans: String(given).slice(0, 200), ms: Date.now() - cur.shownAt};
  if (it.skill === 'listening') { rec.plays = cur.plays; rec.slow = cur.slow; }
  if (mode === 'place') rec.place = 1; else if (mode === 'drill') rec.drill = 1;
  if (mode === 'day') answeredThisVisit = true;
  toPlaceBtn.hidden = toDrillBtn.hidden = true;
  log.push(rec); save(rec);
  recompute(); renderTop(true);
  delta(dDone, sess.cleared - cleared0);                         // 今日进度旁边的 +1
  if (sess.combo < combo0) delta(dCombo, sess.combo - combo0);   // 连对断了：红色的 -N

  lead = leadOf(it);
  if (stubVoice) document.body.dataset.read = lead ? lead.text : '';   // 测试时没有真语音，把要念的文字记下来供测试脚本读取
  let target = qBox;
  if (it.type === 'choice') {
    for (const b of $$('.opt')) {
      b.disabled = true;
      const v = b.dataset.v;
      b.classList.add(v === it.answer ? 'ok' : v === given ? 'no' : 'dim');
      if (v === given) target = b;
    }
  } else {
    inBox.readOnly = true; inBox.classList.add(ok ? 'ok' : 'no'); $('inGo').hidden = true; target = inBox;
  }
  if (ok) {
    sfx.ok(); burst(target);
    vCombo.animate([{transform: 'scale(1)'}, {transform: 'scale(1.5)', easing: SPRING}, {transform: 'scale(1)'}], {duration: 360});
  } else {
    sfx.no(); shake();
    const l = pickLine('wrong', LINES.wrong); say(l.ja, l.zh);
    qWhy.innerHTML = `<b lang="${it.type === 'choice' && it.oz ? 'zh-Hans' : 'ja'}">${esc(it.answer)}</b>${esc(it.why || '')}`;
    qWhy.hidden = false;
    qWhy.animate([{opacity: 0, transform: 'translateY(8px)'}, {opacity: 1, transform: 'none'}], {duration: 280, easing: EASE});
  }

  let leveled = false;
  it.points.forEach((pid, i) => {
    const s = stats.get(pid); if (!s) return;
    if (s.level > before[i] && mode !== 'place') {   // 摸底一组四十题差不多都在同一个知识点里，全对会连着晋升两次，摸底时不放
      levelUpCard(pid);
      if (!leveled) {
        leveled = true;
        const p = pointById.get(pid);
        const lv = pickLine('levelup', LINES.levelup);
        fire({t: `${p.name} 晋升`, ja: lv.ja, zh: lv.zh, acc: 'hot', roll: ['L', before[i], s.level, ''], chime: true});
      }
    } else if (ok) feedCard(pid); else setCard(pid);
  });
  if (ok && !leveled && LINES.streak[sess.combo]) {
    const l = pickLine(`streak.${sess.combo}`, LINES.streak[sess.combo]);
    fire({t: l.t, ja: l.ja, zh: l.zh, acc: 'hot', roll: ['x', sess.combo - 1, sess.combo, ''], chime: true});
  }
  if (it.skill === 'listening') {
    qScript.innerHTML = `<b lang="ja">${esc(it.script)}</b>${esc(it.zh || '')}`; qScript.hidden = false;
  }
  sayLead();   // 上面没有哪句台词把它带着念出来（答对又没有横幅）：单独念
  nextBtn.textContent = '下一题'; nextBtn.hidden = false;
  cur.given = String(given).slice(0, 200); showFlag(it);
  if (ok && it.skill !== 'listening') {   // 答对自动下一题（听力题答完要留时间看原文，不自动跳）。正确的说法还在念，就等它念完
    const go = () => { if (Date.now() < leadUntil) advT = setTimeout(go, 120); else advance(); };
    advT = setTimeout(go, RM ? 500 : 1000);
  }
}
function advance() { clearTimeout(advT); if (ready) showCurrent(); }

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
  clearTimeout(advT);   // 正要标问题，先别自动跳到下一题
  sfx.tick(); flagBtn.hidden = true;
  flagChoices.forEach(b => { b.hidden = b.dataset.flag === 'audio' && cur.item.skill !== 'listening'; });
});
flagChoices.forEach(b => b.addEventListener('click', async () => {
  if (!cur) return;
  const it = cur.item, rec = {t: Date.now(), d: today, item: it.id, kind: b.dataset.flag, ans: cur.given || ''};
  flagChoices.forEach(x => { x.hidden = true; });
  try {
    const r = await fetch('/api/flag', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(rec)});
    if (!r.ok) throw new Error(String(r.status));
    flagged.add(flagKey(it.id));
    if (cur && cur.item === it) flagDone.hidden = false;
  } catch (e) {
    if (cur && cur.item === it) flagBtn.hidden = false;
    showAlert('这题的标记没记上。本地服务可能已经关了，请重新双击「启动.bat」再标一次。', false);
  }
}));

function showSummary() {
  cur = null; clearPanel();
  qText.lang = 'zh-Hans';
  renderEntries(true);
  if (!plan.total) { qText.textContent = '今天没有要做的题'; qHint.textContent = '没有到期的复习，也没有新题了。'; toMapBtn.hidden = false; return; }
  qNo.innerHTML = `<span class="read">${today}</span>`;
  qText.textContent = '今天的份做完了';
  const startStats = Core.pointStats(content.points, content.items, Core.replay(log, today, cfg.engine, content.items), today);
  const promoted = content.points.filter(p => stats.get(p.id).level > startStats.get(p.id).level).length;
  const tomorrow = Core.addDays(today, 1);
  let dueTomorrow = 0; for (const s of state.values()) if (s.due <= tomorrow) dueTomorrow++;
  const pct = sess.distinct ? Math.round(100 * sess.firstOk / sess.distinct) : 0;
  const rows = [
    [sess.distinct, '道题做完', ''],
    [`${pct}%`, '第一次就答对', pct >= 80 ? 'good' : 'bad'],
    [promoted, '个知识点晋升', promoted ? 'good' : ''],
    [dueTomorrow, '道题明天到期', ''],
  ];
  const pi = planInfo(); if (pi) rows.push(pi.row);
  const justDone = !summaryFired && sess.answered > 0 && answeredThisVisit && lastPhase !== null;   // 刚做完最后一题才数数字；回头再看、从加练回来时直接显示
  sumEl.innerHTML = rows.map(([n, t, c]) => `<li><span class="n ${c}">${n}</span><span>${t}</span></li>`).join('');
  sumEl.hidden = false;
  const byId = new Map(content.items.map(i => [i.id, i]));
  const weak = [...new Set(sess.wrongItems.map(id => byId.get(id)).filter(Boolean).map(i => (pointById.get(i.points[0]) || {}).name).filter(Boolean))];
  if (weak.length) { weakEl.textContent = `今天答错过 · ${weak.join(' · ')}`; weakEl.hidden = false; }
  moreBtn.hidden = plan.moreNew <= 0; toMapBtn.hidden = false;
  if (justDone && !RM) { enter([qText]); countRows(rows); } else enter([qText, sumEl]);
  if (justDone) {
    summaryFired = true;
    const l = sess.wrongItems.length === 0 ? pickLine('perfect', LINES.perfect) : pickLine('done', LINES.done);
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
    qText.textContent = '这一组摸完了';
    rows = [[sess.known, '个词认得 · 两到四周后再考一次', 'good'], [sess.unknown, '个词不认得 · 明天开始学', sess.unknown ? 'bad' : ''], [left, '个词还没摸']];
    more = left > 0;
  } else {
    const pct = sess.distinct ? Math.round(100 * sess.firstOk / sess.distinct) : 0;
    qText.textContent = '这一组加练做完了';
    rows = [[sess.distinct, '道题做完', ''], [`${pct}%`, '第一次就答对', pct >= 80 ? 'good' : 'bad']];
    more = !!nextDrill();
  }
  sumEl.innerHTML = rows.map(([n, t, c]) => `<li><span class="n ${c || ''}">${n}</span><span>${t}</span></li>`).join('');
  sumEl.hidden = false;
  moreBtn.hidden = !more; backBtn.hidden = false;
  const justDone = !groupFired && sess.answered > 0;
  if (justDone && !RM) { enter([qText]); countRows(rows); } else enter([qText, sumEl]);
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
  const mastered = content.points.filter(p => stats.get(p.id).level >= 4).length;
  let seen = 0, due = 0;
  for (const it of content.items) { const s = state.get(it.id); if (s) { seen++; if (s.due <= today) due++; } }
  const rows = [
    [`${mastered}/${content.points.length}`, '个知识点到了 L4（已掌握）'],
    [`${seen}/${content.items.length}`, '道题学过'],
    [due, '道题今天到期'],
  ];
  mapSum.innerHTML = rows.map(([n, t]) => `<li><span class="n">${n}</span><span>${t}</span></li>`).join('');
  mapGroups.innerHTML = content.groups.map(g => {
    const pts = content.points.filter(p => p.group === g);
    const done = pts.filter(p => stats.get(p.id).level >= 4).length;
    return `<section class="group"><h2>${esc(g)}<span class="read">${done}/${pts.length}</span></h2>
      <div class="grid">${pts.map(p => cardHTML(p, stats.get(p.id), true)).join('')}</div></section>`;
  }).join('');
}
function setView(v) {
  view = v;
  $('viewTrain').hidden = v !== 'train'; $('viewMap').hidden = v !== 'map';
  for (const b of $$('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === v);
  if (v === 'map') renderMap(); else if (ready) renderPhases();
}

/* ---------- 输入 ---------- */
const firstInput = () => { gesture = true; skipBanner(); };
addEventListener('pointerdown', firstInput, true);
addEventListener('keydown', firstInput, true);
opts.addEventListener('click', e => { const b = e.target.closest('.opt'); if (b && !b.disabled) answer(b.dataset.v); });
let composing = false;
inBox.addEventListener('compositionstart', () => { composing = true; });
inBox.addEventListener('compositionend', () => { composing = false; });
inForm.addEventListener('submit', e => {
  e.preventDefault();
  if (locked) return advance();
  if (composing) return;
  const v = inBox.value.trim(); if (!v) return;
  answer(v);
});
nextBtn.addEventListener('click', () => { sfx.tick(); advance(); });
playBtn.addEventListener('click', () => speakQ(1));
slowBtn.addEventListener('click', () => speakQ(0.7));
moreBtn.addEventListener('click', () => {
  if (mode !== 'day') {   // 摸底、加练的「再来一组」
    return startGroup(mode);
  }
  sfx.tick();
  extra += cfg.newPerDay;
  try { sessionStorage.setItem('extra', JSON.stringify({d: today, n: extra})); } catch (e) {}
  recompute(); renderTop(); summaryFired = false; showCurrent();
});
toMapBtn.addEventListener('click', () => { sfx.tick(); setView('map'); });
toPlaceBtn.addEventListener('click', () => startGroup('place'));
toDrillBtn.addEventListener('click', () => startGroup('drill'));
backBtn.addEventListener('click', backToDay);
alertBtn.addEventListener('click', flush);
tSfx.addEventListener('click', () => { setToggle(tSfx, '音效', !on(tSfx)); sfx.tick(); });
tVoice.addEventListener('click', () => { setToggle(tVoice, '语音', !on(tVoice)); if (!on(tVoice)) hush(); });
for (const b of $$('[data-view]')) b.addEventListener('click', () => { sfx.tick(); setView(b.dataset.view); });
addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229 || view !== 'train' || !ready) return;
  const t = e.target, tag = t && t.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;            // 打字时不抢按键
  if (/^[1-4]$/.test(e.key) && cur && cur.item.type === 'choice' && !locked) {
    const b = $$('.opt')[+e.key - 1]; if (b) answer(b.dataset.v);
  } else if ((e.key === 'Enter' || e.key === ' ') && !nextBtn.hidden) {
    if (t && t.closest && t.closest('button')) return;
    e.preventDefault(); advance();
  } else if ((e.key === 'r' || e.key === 'R') && cur && cur.item.skill === 'listening') speakQ(1);   // 再听一次
});

/* ---------- 启动 ---------- */
async function boot() {
  today = Core.localDay(new Date());
  todayEl.textContent = today;
  if (location.protocol === 'file:') return message('请双击「启动.bat」打开', '直接打开这个文件读不到题库，也存不了进度。');
  message('正在读取', '');
  let data;
  try {
    const r = await fetch('/api/state'); if (!r.ok) throw new Error(String(r.status));
    data = await r.json();
  } catch (e) { return message('连不上本地服务', '请双击「启动.bat」重新打开。'); }
  cfg = data.config;
  const errs = (data.errors || []).concat(Core.validateContent(data.packs));
  const merged = Core.mergePacks(data.packs), ids = new Set(merged.points.map(p => p.id));
  merged.items = merged.items.filter(it => usable(it, ids));
  content = merged; pointById = new Map(content.points.map(p => [p.id, p]));
  log = data.log || [];
  for (const f of data.flags || []) flagged.add(`${f.d}|${f.item}`);
  itemClips = data.clips && typeof data.clips === 'object' ? data.clips : {};
  accepts = new Set(Array.isArray(data.accepts) ? data.accepts : []);
  try { const r = await fetch('audio/lines/index.json'); if (r.ok) { const j = await r.json(); if (j && typeof j === 'object') lineClips = j; } } catch (e) {}
  for (const ja of Object.keys(lineClips)) lineAudio(ja);   // 先读进来，换阶段时不用等
  const warns = [];
  if (errs.length) warns.push(`题库有 ${errs.length} 个问题，有问题的题已跳过。第一个是：${errs[0]}`);
  if (data.backup && data.backup.error) warns.push(data.backup.error);
  if (warns.length) showAlert(warns.join(' '), false);
  try { const x = JSON.parse(sessionStorage.getItem('extra') || 'null'); if (x && x.d === today) extra = x.n | 0; } catch (e) {}
  try { const x = JSON.parse(sessionStorage.getItem('drill') || 'null'); if (x && x.d === today) drillRound = x.n | 0; } catch (e) {}
  const params = new URLSearchParams(location.search);
  // 自检时可以加 &placement 打开摸底，不用改 config.json；只在测试进度文件夹上有效
  if (data.testMode && params.has('placement')) cfg.engine = Object.assign({}, cfg.engine, {placement: true});
  await voicesReady;
  stubVoice = !!data.testMode && (params.has('selftest') || params.has('fakevoice'));   // 测试用的浏览器没有语音，假装有一个
  canListen = content.items.some(i => i.skill === 'listening' && canHear(i));
  const notes = [];
  if (!jaVoice && !stubVoice && content.items.some(i => i.skill === 'listening' && !canHear(i))) notes.push('这个浏览器没有日语语音，没录配音的听力题今天不出。换 Chrome 或 Edge 打开通常会有。');
  if (data.backup && data.backup.mirrorError) notes.push(data.backup.mirrorError);
  if (Core.placeOn(cfg.engine) && !accepts.has('place')) notes.push('摸底要先重启服务：关掉黑色窗口，再双击「启动.bat」。');
  if (notes.length) { noteEl.textContent = notes.join(' '); noteEl.hidden = false; }
  recompute(); ready = true;
  renderTop(); showCurrent();
  if (params.get('view') === 'map') setView('map');
  else if (plan.total && sess.answered === 0) { const l = pickLine('start', LINES.start); fire({t: l.t, ja: l.ja, zh: l.zh, acc: 'hot', tag: today}); }
  if (params.has('selftest')) {
    if (data.testMode) selfTest();
    else showAlert('自检会写入一整天的假作答，只能在用 --data 指定的测试进度文件夹上运行。', false);
  }
}

// 只在地址带 ?selftest、而且服务是用 --data 指定测试文件夹启动时才运行。
// 用真实的点击、按键和表单提交把今天的题做完，中途模拟一次存档失败，用来在无界面浏览器里检查整条流程。
async function selfTest() {
  const out = {};
  const tick = ms => new Promise(r => setTimeout(r, ms));
  const click = n => n.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true}));
  const press = (k, target) => (target || document.body).dispatchEvent(new KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true}));
  const settle = async () => { for (let i = 0; i < 100 && (pending.length || flushing); i++) await tick(50); };
  try {
    out.total = plan.total; out.cards = cardsEl.children.length;
    const used = {click: 0, key: 0, form: 0, nextBtn: 0, enter: 0, listen: 0, slow: 0, down: 0, read: 0, readG: 0, readL: 0, clip: 0};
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
    let n = 0, wrongChoice = false, wrongTyped = false, digitIgnored = null, saveFail = null, slowItem = null, flaggedItem = null;
    const step = async () => {
      const it = cur.item, before = log.length;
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
      if (it.type === 'choice') {
        const btns = $$('.opt'), right = btns.findIndex(b => b.dataset.v === it.answer);
        if (!wrongChoice && n >= 2) {
          const combo0 = sess.combo;
          wrongChoice = true; click(btns.find(b => b.dataset.v !== it.answer));
          if (qWhy.hidden) throw new Error('选择题答错后没显示解释');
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
        if (!wrongTyped) {
          wrongTyped = true; inBox.value = 'まちがい'; inForm.requestSubmit();
          if (qWhy.hidden || !inBox.classList.contains('no')) throw new Error('输入题答错后的显示不对');
          inForm.requestSubmit(); used.enter++; n++; return;          // 答错后在输入框里按回车，应该进下一题
        }
        inBox.value = it.accept[0]; inForm.requestSubmit(); used.form++;
      }
      if (log.length !== before + 1) throw new Error(`第 ${n + 1} 步没有记下作答`);
      checkRead(it);
      if (it.skill === 'listening' && qScript.hidden) throw new Error('听力题答完没有显示原文');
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
        delete document.body.dataset.read;
        if (it.type === 'choice') click($$('.opt').find(b => (b.dataset.v === it.answer) !== wrong));
        else { inBox.value = wrong ? 'まちがい' : it.accept[0]; inForm.requestSubmit(); }
        checkRead(it);   // 摸底、加练答完也要念一遍读法
        if (nextBtn.hidden) throw new Error('答完没有「下一题」');
        if (kind === 'place' && wrong && qWhy.hidden) throw new Error('摸底答错后没显示答案');
        click(nextBtn);
      }
      return {seen, recs: log.slice(from)};
    };
    const dayNow = () => JSON.stringify([dayPlan.total, daySess.cleared, daySess.answered, daySess.combo, daySess.wrongItems]);
    // 先做一组摸底（摸底开着时）：只出摸底题、不重问、记录带 place，今天课表的进度不动
    out.place = 'off';
    if (Core.placeOn(cfg.engine)) {
      const day0 = dayNow(), left0 = placeLeft();
      if (toPlaceBtn.hidden || !toPlaceBtn.textContent.includes(String(left0))) throw new Error('开始做题前没有摸底入口，或者没写还剩几个词');
      click(toPlaceBtn);
      const total = plan.total;
      if (mode !== 'place' || phasesEl.textContent !== '摸底结算' || nTotal.textContent !== String(total)) throw new Error('做摸底时阶段条或顶上的进度不是这一组的');
      const g = await runGroup('place', true);
      await tick(150);   // 等顶上的数字滚完
      const sumShown = !sumEl.hidden && !backBtn.hidden && qText.textContent === '这一组摸完了';
      out.place = {total, asked: g.seen.length, distinct: new Set(g.seen).size, recs: g.recs.length,
        fields: g.recs.every(r => r.place === 1 && r.drill === undefined), firstWrong: g.recs[0] && g.recs[0].ok === false,
        known: sess.known, unknown: sess.unknown, left: placeLeft(), left0, sumShown, top: vDone.textContent};
      let next = null;
      if (!moreBtn.hidden) { click(moreBtn); next = cur && cur.item.id; }   // 「再来一组」换成下一组
      out.place.nextNew = !!next && !g.seen.includes(next);
      click(backBtn);
      out.place.dayKept = mode === 'day' && dayNow() === day0;
      out.place.ok = total > 0 && out.place.asked === total && out.place.distinct === total && out.place.recs === total && out.place.fields && out.place.firstWrong &&
        out.place.known === total - 1 && out.place.unknown === 1 && out.place.left === left0 - total && sumShown && out.place.top === `${total}/${total}` &&
        out.place.nextNew === (left0 > total) && out.place.dayKept;
    }
    await run();
    out.firstRound = sess.cleared;
    for (let r = 0; r < 12 && (!used.form || !used.listen || saveFail === null) && plan.moreNew > 0; r++) { click(moreBtn); await run(); }   // 加练到输入题、听力题和存档失败都测到
    await settle();
    // 结算以后做一组加练：记录带 drill，今天课表的进度不动
    {
      const nd = nextDrill(), day0 = dayNow(), dn = nd ? nd.left : 0;
      if (toDrillBtn.hidden || !toDrillBtn.textContent.includes(String(dn))) throw new Error('结算时没有加练入口，或者没写几题');
      click(toDrillBtn);
      if (mode !== 'drill' || phasesEl.textContent !== '加练结算') throw new Error('做加练时阶段条不是这一组的');
      const g = await runGroup('drill', false);
      out.drill = {total: dn, asked: g.seen.length, recs: g.recs.length, fields: g.recs.every(r => r.drill === 1 && r.place === undefined),
        sumShown: !sumEl.hidden && qText.textContent === '这一组加练做完了'};
      out.drill.again = !moreBtn.hidden;   // 候选只有一组时，做完不该再有「再来一组」
      click(backBtn);
      out.drill.dayKept = mode === 'day' && dayNow() === day0 && !sumEl.hidden;
      out.drill.entryGone = toDrillBtn.hidden;   // 这一组做完了，回到结算不再显示加练入口
      out.drill.ok = dn > 0 && out.drill.asked === dn && out.drill.recs === dn && out.drill.fields && out.drill.sumShown && out.drill.dayKept &&
        out.drill.again === false && out.drill.entryGone;
      await settle();
    }
    await tick(900);   // 等最后一次数字滚动和结算计数走完
    // 顶栏显示的数和实际的一样；结算第一行数到了做完的题数
    out.topOk = vDone.textContent === `${sess.cleared}/${sess.total}` && nCombo.textContent === String(sess.combo);
    out.sumOk = !sumEl.hidden && sumEl.firstChild.firstChild.textContent === String(sess.distinct);
    const disk = await (await fetch('/api/state')).json();
    // 存进文件的记录：摸底的带 place、加练的带 drill（服务端会丢掉不认识的字段，所以要看文件里的）
    out.diskFields = disk.log.filter(r => r.place === 1).length === (out.place === 'off' ? 0 : out.place.total) &&
      disk.log.filter(r => r.drill === 1).length === out.drill.total && !disk.log.some(r => r.place && r.drill);
    // 那次标记存进了文件，而且没有混进作答记录
    out.flagOk = !!flaggedItem && disk.flags.length === 1 && disk.flags[0].item === flaggedItem && disk.flags[0].kind === 'answer' && disk.flags[0].ans !== '' && disk.log.every(r => r.kind === undefined);
    // 存进文件的听力记录要带播放次数；点过慢速的那一题要带慢速次数；别的题不带这两个字段
    const lisIds = new Set(content.items.filter(i => i.skill === 'listening').map(i => i.id));
    const lisRecs = disk.log.filter(r => lisIds.has(r.item));
    out.listenLogged = lisRecs.length > 0 && lisRecs.every(r => r.plays >= 1 && r.slow >= 0 && r.slow <= r.plays) &&
      lisRecs.some(r => r.item === slowItem && r.slow >= 1) && disk.log.every(r => lisIds.has(r.item) || (r.plays === undefined && r.slow === undefined));
    click(document.querySelector('[data-view="map"]'));
    const loaded = await clipsReady;
    Object.assign(out, {done: sess.done, cleared: sess.cleared, planned: plan.total, answered: sess.answered, wrong: sess.wrongItems.length, pending: pending.length, used,
      wrongChoice, wrongTyped, digitIgnored, saveFail, onDisk: disk.log.length === log.length, mapShown: view === 'map' && !$('viewMap').hidden,
      mapCards: mapGroups.querySelectorAll('.card').length, summary: !sumEl.hidden, clips: loaded.every(Boolean), alert: alertEl.hidden ? '' : alertText.textContent});
    // pickClip：文字一样（不算空白）才放；文字改过、没登记、登记的格式不对，都不放
    out.clipPick = pickClip({id: 'x', audio: 'あ い。'}, {x: {file: 'f.mp3', text: 'あい。'}}) === 'f.mp3' &&
      pickClip({id: 'x', audio: 'はいりました。'}, {x: {file: 'f.mp3', text: '入りました。'}}) === null &&
      pickClip({id: 'x', audio: 'あい'}, {x: {file: 'f.mp3', text: 'あい。'}}) === null &&
      pickClip({id: 'y', audio: 'あ'}, {x: {file: 'f.mp3', text: 'あ'}}) === null &&
      pickClip({id: 'x', audio: 'あ'}, {x: 'f.mp3'}) === null && pickClip({id: 'x', audio: 'あ'}, null) === null;
{
      const known = new Set(allLines()), stale = Object.keys(lineClips).filter(k => !known.has(k));
      const seen = new Set(); for (let i = 0; i < 12; i++) seen.add(pickLine('selftest.wrong', LINES.wrong).ja);
      const two = [pickLine('selftest.start', LINES.start).ja, pickLine('selftest.start', LINES.start).ja];
      out.lines = {total: known.size, recorded: Object.keys(lineClips).length, stale: stale.length, rotates: seen.size === LINES.wrong.v.length && two[0] !== two[1],
                   keeps: pickLine('selftest.done', LINES.done).seal === '本日完了' && pickLine('selftest.perfect', LINES.perfect).t === '全对'};
      out.linesOk = !stale.length && out.lines.rotates && out.lines.keeps;
    }
    out.clipHeard = used.clip;   // 这次自检里有几道听力题放的是录音（题库里有录音的才会大于 0）
    out.readOk = used.read > 0 && used.readG > 0 && used.readL > 0 && !readBad.length; if (readBad.length) out.readBad = readBad.slice(0, 5);
    out.ok = out.done && out.cleared === out.planned && out.firstRound === out.total && used.click > 0 && used.key > 0 && used.form > 0 && used.nextBtn > 0 && used.enter > 0 && used.listen > 0 && out.listenLogged && out.topOk && out.sumOk && out.flagOk && used.down > 0 && !planBox.hidden &&
      wrongChoice && wrongTyped && digitIgnored === true && saveFail === true && out.onDisk && out.pending === 0 && out.wrong === 2 && out.mapShown &&
      out.mapCards === content.points.length && out.summary && out.clips && !out.alert && out.readOk && out.clipPick && out.linesOk &&
      (out.place === 'off' || out.place.ok) && out.drill.ok && out.diskFields;
  } catch (e) { out.ok = false; out.error = e.message; }
  document.body.dataset.selftest = JSON.stringify(out);
}

boot();
})();
