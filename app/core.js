// 纯逻辑：复习排程、熟练度、每日课表、内容检查。浏览器和 Node 共用，不碰页面也不碰文件。
// 作答记录（追加式日志）是唯一的事实来源，所有状态都从日志重算。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 动词的各种形。先后就是动词变化表里开关和表头的先后，name 就是页面上显示的名字（只在这里写一份）
  const FORMS = [
    {key: 'dict', name: '辞书形'}, {key: 'masu', name: 'ます形'}, {key: 'te', name: 'て形'},
    {key: 'ta', name: 'た形'}, {key: 'nai', name: 'ない形'}, {key: 'pot', name: '可能形'},
    {key: 'vol', name: '意志形'}, {key: 'ba', name: '假定形'}, {key: 'imp', name: '命令形'},
    {key: 'pass', name: '被动形'}, {key: 'caus', name: '使役形'}, {key: 'cpass', name: '使役被动形'},
  ];
  const FORM_KEYS = FORMS.map(f => f.key);

  // 一类动词词尾所在行：[あ, い, う, え, お]。て、た 另算。
  const ROW = {
    う: ['わ', 'い', 'う', 'え', 'お'], く: ['か', 'き', 'く', 'け', 'こ'], ぐ: ['が', 'ぎ', 'ぐ', 'げ', 'ご'],
    す: ['さ', 'し', 'す', 'せ', 'そ'], つ: ['た', 'ち', 'つ', 'て', 'と'], ぬ: ['な', 'に', 'ぬ', 'ね', 'の'],
    ぶ: ['ば', 'び', 'ぶ', 'べ', 'ぼ'], む: ['ま', 'み', 'む', 'め', 'も'], る: ['ら', 'り', 'る', 'れ', 'ろ'],
  };
  const TE = {う: 'って', つ: 'って', る: 'って', ぬ: 'んで', ぶ: 'んで', む: 'んで', く: 'いて', ぐ: 'いで', す: 'して'};

  const last = s => s.slice(-1), init = s => s.slice(0, -1);

  // 判分时一并去掉的空白和标点：动词变化表（normalizeConjAnswer）和做题页（norm）共用这一份
  const STRIP_PUNCT_RE = /[\s。．.、,，！!？?「」]/g;

  // 一个词的某一种形。word 是写法（書く），read 是读音（かく），cls 是 u / ru / suru / kuru。
  // 返回 {w: [写法…], r: [读音…]}，两个数组一一对应；有两种说法的形（使役被动）数组里有两项。
  // 如果 verb.k 里带了另外照收的汉字写法，会用同一个变形规则把它们也变出来放到 k 数组里（只供判分，不改 w 和 r）。
  function conjOne(w, r, cls, key) {
    if (!FORM_KEYS.includes(key)) throw new Error(`没有这种形：${key}`);
    if (key === 'dict') return {w: [w], r: [r]};
    const out = f => { const a = [], b = []; for (const s of (Array.isArray(f) ? f : [f])) { a.push(s(w, 'w')); b.push(s(r, 'r')); } return {w: a, r: b}; };
    if (cls === 'suru') {
      // する、勉強する：词尾「する」换掉，前面的字原样
      const base = s => s.slice(0, -2), t = {masu: 'します', nai: 'しない', te: 'して', ta: 'した', pot: 'できる', vol: 'しよう', ba: 'すれば', imp: 'しろ', pass: 'される', caus: 'させる', cpass: 'させられる'}[key];
      return out(s => base(s) + t);
    }
    if (cls === 'kuru') {
      // 来る：写法是「来」加送假名；读音 き、こ、く 三种
      const t = {masu: ['来', 'き', 'ます'], nai: ['来', 'こ', 'ない'], te: ['来', 'き', 'て'], ta: ['来', 'き', 'た'], pot: ['来', 'こ', 'られる'], vol: ['来', 'こ', 'よう'], ba: ['来', 'く', 'れば'], imp: ['来', 'こ', 'い'], pass: ['来', 'こ', 'られる'], caus: ['来', 'こ', 'させる'], cpass: ['来', 'こ', 'させられる']}[key];
      return {w: [t[0] + t[2]], r: [t[1] + t[2]]};
    }
    if (cls === 'ru') {
      const t = {masu: 'ます', nai: 'ない', te: 'て', ta: 'た', pot: 'られる', vol: 'よう', ba: 'れば', imp: 'ろ', pass: 'られる', caus: 'させる', cpass: 'させられる'}[key];
      return out(s => init(s) + t);
    }
    if (cls === 'u') {
      const e = last(w), row = ROW[e];
      if (!row) throw new Error(`一类动词的词尾不对：${w}`);
      const [a, i, , ee, o] = row;
      const stem = s => init(s);
      switch (key) {
        case 'masu': return out(s => stem(s) + i + 'ます');
        case 'nai': return out(s => s === 'ある' || s === '有る' ? 'ない' : stem(s) + a + 'ない');
        case 'te': return out(s => (s === '行く' || s === 'いく' ? s.slice(0, -1) + 'って' : stem(s) + TE[e]));
        case 'ta': return out(s => (s === '行く' || s === 'いく' ? s.slice(0, -1) + 'った' : stem(s) + TE[e].replace(/て$/, 'た').replace(/で$/, 'だ')));
        case 'pot': return out(s => stem(s) + ee + 'る');
        case 'vol': return out(s => stem(s) + o + 'う');
        case 'ba': return out(s => stem(s) + ee + 'ば');
        case 'imp': return out(s => stem(s) + ee);
        case 'pass': return out(s => stem(s) + a + 'れる');
        case 'caus': return out(s => stem(s) + a + 'せる');
        // 使役被动：書かせられる，也可以说 書かされる；す 结尾的词没有「さされる」的说法（話さされる 不用）
        case 'cpass': return out(e === 'す' ? [s => stem(s) + a + 'せられる'] : [s => stem(s) + a + 'せられる', s => stem(s) + a + 'される']);
      }
    }
    throw new Error(`没有这个类别：${cls}`);
  }
  function conj(verb, key) {
    const {w, r, cls, k} = verb;
    const res = conjOne(w, r, cls, key);
    if (!k || !k.length) return res;
    const extra = [];
    for (const kw of k) for (const s of conjOne(kw, r, cls, key).w) if (!extra.includes(s)) extra.push(s);
    return {...res, k: extra};
  }

  // 这个词的哪些形不出（意思上没有或另有说法）：笔记「本身就是可能动词的，不能再变可能形：間に合う、見える、聞こえる」。
  // 状态类的词（分かる、要る）连被动、使役都不用；每一项在 tools/data/verbs-table.json 的 skip 里写明理由。
  function appliesTo(verb, key) { return !(verb.skip && verb.skip.includes(key)); }


  const DEFAULT_CONJ_FORMS = ['masu', 'te', 'ta', 'nai', 'pot'];
  function makeConjTable(pool, opts = {}) {
    const forms = [...new Set(opts.forms || DEFAULT_CONJ_FORMS)].filter(k => k !== 'dict');
    if (!forms.length || forms.some(k => !FORM_KEYS.includes(k))) throw new Error('要练的形不对');
    const classes = opts.classes || ['u', 'ru', 'suru', 'kuru'];
    const count = Math.max(0, Math.min(8, Number.isInteger(opts.rows) ? opts.rows : 8));
    const rand = typeof opts.random === 'function' ? opts.random : Math.random;
    let density = NaN;
    if (opts.gaps === 'few') density = 0.25;
    else if (opts.gaps === 'all') density = 1;
    else if (opts.gaps === 'half' || opts.gaps == null) density = 0.5;
    if (!Number.isFinite(density)) throw new Error('空格档位不对');
    const candidates = (pool || []).filter(v => classes.includes(v.cls) && forms.some(k => appliesTo(v, k)));
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const picked = candidates.slice(0, count);
    const rows = picked.map(verb => {
      const cells = forms.map(form => {
        const skip = !appliesTo(verb, form), result = skip ? {w: [], r: []} : conj(verb, form);
        return {form, w: result.w, r: result.r, ...(result.k ? {k: result.k} : {}), skip, blank: false};
      });
      const playable = cells.filter(c => !c.skip);
      // 能挖的格子只有 0 或 1 个时照实挖（只选一种形、或另一种形被 skip）；两格以上才留一格不挖当提示
      let target = playable.length;
      if (density !== 1 && playable.length > 1) target = Math.min(Math.max(1, Math.round(playable.length * density)), playable.length - 1);
      const order = playable.slice();
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      for (const cell of order.slice(0, target)) cell.blank = true;
      return {verb, cells};
    });
    const blankCount = rows.reduce((n, row) => n + row.cells.filter(c => c.blank).length, 0);
    return {forms, rows, blankCount};
  }
  function normalizeConjAnswer(value) {
    return String(value == null ? '' : value).trim().normalize('NFKC')
      .replace(STRIP_PUNCT_RE, '')
      .replace(/[\u30a1-\u30f6]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  }
  function checkConj(cell, value) {
    const answer = normalizeConjAnswer(value);
    if (!answer || cell.skip) return false;
    return [...(cell.w || []), ...(cell.r || []), ...(cell.k || [])].some(s => normalizeConjAnswer(s) === answer);
  }

  // 一格假名：片假名是平假名的码位加 0x60；romaji 第一个是平文式，alt 是另外照收的写法（训令式等）；
  // also 是输入法常用、判分照收但不在页面亮答案里列出的写法
  const kanaCell = (id, hira, romaji, alt = [], also = []) => ({
    id,
    hira,
    kata: [...hira].map(ch => String.fromCharCode(ch.charCodeAt(0) + 0x60)).join(''),
    romaji: [romaji, ...alt],
    ...(also.length ? {also} : {}),
  });
  // 清音、浊音的一行：hira 里的空格是空位（や行、わ行、ん），roman 和它一格一格对齐
  function kanaRow(name, hira, roman, also = []) {
    const cells = [...hira].map((h, i) => {
      const id = `${name}-${i}`;
      if (h === ' ' || !h) return {id, empty: true};
      return kanaCell(id, h, roman[i][0], roman[i].slice(1), also[i] || []);
    });
    return {name, cells};
  }
  // 拗音的一行：每格的 id 就是那两个假名；alt 有的话一格多收一种写法（しゃ 收 sya）；also 判分照收但不亮在答案里
  const yoonRow = ({name, chars, roman, alt = [], also = []}) => ({
    name,
    cells: chars.map((h, j) => kanaCell(h, h, roman[j], alt.length ? [alt[j]] : [], also.length ? [also[j]] : [])),
  });
  const KANA = {
    seion: [
      kanaRow('あ行', 'あいうえお', [['a'], ['i'], ['u'], ['e'], ['o']]),
      kanaRow('か行', 'かきくけこ', [['ka'], ['ki'], ['ku'], ['ke'], ['ko']]),
      kanaRow('さ行', 'さしすせそ', [['sa'], ['shi', 'si'], ['su'], ['se'], ['so']]),
      kanaRow('た行', 'たちつてと', [['ta'], ['chi', 'ti'], ['tsu', 'tu'], ['te'], ['to']]),
      kanaRow('な行', 'なにぬねの', [['na'], ['ni'], ['nu'], ['ne'], ['no']]),
      kanaRow('は行', 'はひふへほ', [['ha'], ['hi'], ['fu', 'hu'], ['he'], ['ho']]),
      kanaRow('ま行', 'まみむめも', [['ma'], ['mi'], ['mu'], ['me'], ['mo']]),
      kanaRow('や行', 'や ゆ よ', [['ya'], [], ['yu'], [], ['yo']]),
      kanaRow('ら行', 'らりるれろ', [['ra'], ['ri'], ['ru'], ['re'], ['ro']]),
      kanaRow('わ行', 'わ   を', [['wa'], [], [], [], ['wo', 'o']]),
      kanaRow('ん', 'ん    ', [['n', 'nn'], [], [], [], []], [["n'"]]),
    ],
    dakuon: [
      kanaRow('が行', 'がぎぐげご', [['ga'], ['gi'], ['gu'], ['ge'], ['go']]),
      kanaRow('ざ行', 'ざじずぜぞ', [['za'], ['ji', 'zi'], ['zu'], ['ze'], ['zo']]),
      kanaRow('だ行', 'だぢづでど', [['da'], ['ji', 'di'], ['zu', 'du'], ['de'], ['do']]),
      kanaRow('ば行', 'ばびぶべぼ', [['ba'], ['bi'], ['bu'], ['be'], ['bo']]),
      kanaRow('ぱ行', 'ぱぴぷぺぽ', [['pa'], ['pi'], ['pu'], ['pe'], ['po']]),
    ],
    yoon: [
      {name: 'か行', chars: ['きゃ', 'きゅ', 'きょ'], roman: ['kya', 'kyu', 'kyo']},
      {name: 'さ行', chars: ['しゃ', 'しゅ', 'しょ'], roman: ['sha', 'shu', 'sho'], alt: ['sya', 'syu', 'syo']},
      {name: 'た行', chars: ['ちゃ', 'ちゅ', 'ちょ'], roman: ['cha', 'chu', 'cho'], alt: ['tya', 'tyu', 'tyo'], also: ['cya', 'cyu', 'cyo']},
      {name: 'な行', chars: ['にゃ', 'にゅ', 'にょ'], roman: ['nya', 'nyu', 'nyo']},
      {name: 'は行', chars: ['ひゃ', 'ひゅ', 'ひょ'], roman: ['hya', 'hyu', 'hyo']},
      {name: 'ま行', chars: ['みゃ', 'みゅ', 'みょ'], roman: ['mya', 'myu', 'myo']},
      {name: 'ら行', chars: ['りゃ', 'りゅ', 'りょ'], roman: ['rya', 'ryu', 'ryo']},
      {name: 'が行', chars: ['ぎゃ', 'ぎゅ', 'ぎょ'], roman: ['gya', 'gyu', 'gyo']},
      {name: 'ざ行', chars: ['じゃ', 'じゅ', 'じょ'], roman: ['ja', 'ju', 'jo'], alt: ['zya', 'zyu', 'zyo'], also: ['jya', 'jyu', 'jyo']},
      {name: 'ば行', chars: ['びゃ', 'びゅ', 'びょ'], roman: ['bya', 'byu', 'byo']},
      {name: 'ぱ行', chars: ['ぴゃ', 'ぴゅ', 'ぴょ'], roman: ['pya', 'pyu', 'pyo']},
    ].map(yoonRow),
  };
  const KANA_CELLS = [...KANA.seion, ...KANA.dakuon, ...KANA.yoon].flatMap(r => r.cells).filter(c => !c.empty);
  function pickKana(cells, amount = 'half', random = Math.random) {
    const pool = (cells || []).filter(c => c && !c.empty), n = pool.length;
    if (!['few', 'half', 'all'].includes(amount)) throw new Error('假名数量档位不对');
    if (typeof random !== 'function') throw new Error('随机数来源必须是函数');
    let count = n;
    if (amount === 'few') count = Math.min(n, Math.max(1, Math.round(n * .25)));
    else if (amount === 'half') count = Math.min(n, Math.max(1, Math.round(n * .5)));
    const shuffled = pool.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, count).map(c => c.id);
  }
  // 和 checkConj 一样先 NFKC：输入法全角英文打的 ｋａ、ＳＨＩ 照收；全角空格也一起去掉
  function checkKana(cell, value) {
    const a = String(value == null ? '' : value).normalize('NFKC').trim().toLowerCase();
    if (!a || !cell) return false;
    return [...(cell.romaji || []), ...(cell.also || [])].some(r => r.toLowerCase() === a);
  }

  const INTERVALS = [1, 3, 7, 16, 35, 80, 180];   // 答对后下一次复习隔几天
  const MATURE = 21;                               // 间隔到这个天数算完全熟
  const LEVELS = [0, 0.1, 0.3, 0.75];              // L1 到 L4 的熟练度下限
  const SKILLS = ['vocab', 'grammar', 'listening'];
  const MODES = ['recog', 'prod'];                 // recog 看得懂，prod 自己写得出
  const TYPES = ['choice', 'input'];

  /* ---------- 日期：一律用本地日历日，格式 YYYY-MM-DD ---------- */
  const pad = n => String(n).padStart(2, '0');
  const localDay = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const parts = day => day.split('-').map(Number);
  function addDays(day, n) { const [y, m, d] = parts(day); return localDay(new Date(y, m - 1, d + n)); }
  function dayDiff(a, b) { const u = s => { const [y, m, d] = parts(s); return Date.UTC(y, m - 1, d); }; return Math.round((u(b) - u(a)) / 864e5); }
  // 日期换成天数，记住算过的（统计时同一个日期要换算几万次）。
  const dayNoMemo = new Map();
  function dayNo(s) { let v = dayNoMemo.get(s); if (v === undefined) { const [y, m, d] = parts(s); v = Math.round(Date.UTC(y, m - 1, d) / 864e5); dayNoMemo.set(s, v); } return v; }
  const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  function cmpList(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) { const c = cmpStr(a[i] ?? 0, b[i] ?? 0); if (c) return c; } return 0; }

  /* ---------- 排程 ---------- */
  function nextInterval(cur) { for (const v of INTERVALS) if (v > cur) return v; return INTERVALS[INTERVALS.length - 1]; }

  // 加练（只练弱项的额外一组）的记录带 drill: 1。用整数是为了服务端照 plays、slow 的办法收下它。
  const isDrill = r => !!(r && r.drill);
  // 加练记录怎么算，由 cfg.engine.drill 定：
  //   'stats'（默认）：只计入统计，不动排程。
  //   'schedule'：当成正式复习。答错照常归零；到期了答对照常升级；没到期就答对不升级，
  //               免得提前做一次就把间隔从 16 天推到 35 天。
  const drillMode = eng => (eng && eng.drill === 'schedule' ? 'schedule' : 'stats');
  // 第一次见就答对的题隔几天再来（cfg.engine.firstGap，2026-11-17 加的）。1 以上的整数才算数，别的（没写、0、小数、字符串）当没开，返回 0。
  // 开着时只改一件事：一道题的第一条记录（之前没有状态、这条不是加练）答对了、摸底的规则又没给它天数时，间隔记成这个数，
  // 到期日是那一天加这么多天；之后答对照旧从这个间隔升一级（3 之后是 7）。第一次答错、加练、摸底给的天数都不变。
  const firstGapOf = eng => (eng && Number.isInteger(eng.firstGap) && eng.firstGap >= 1 ? eng.firstGap : 0);
  // 同一个词一天只出一道题（cfg.engine.oneWord，2026-11-17 加的）：写 true 才算开。只管今天的课表（buildPlan），
  // 加练、自选练习、学习页的「练这 N 题」、摸底一律不变。「同一个词」只看单词题，按 wordKey 认。
  const oneWordOn = eng => !!(eng && eng.oneWord === true);
  // 今天的课表先出几道新题，再复习，再出剩下的新题（cfg.engine.newFirst，2026-11-28 加的）：1 以上的整数才算数，别的当没开，返回 0。
  // 没有复习题时不拆；有复习题时把先出的新题合成一个阶段（first「新的」，按单词、文法、听力轮着取），不改重放、到期日、总题数和 moreNew。
  const newFirstOf = eng => (eng && Number.isInteger(eng.newFirst) && eng.newFirst >= 1 ? eng.newFirst : 0);
  // 一天三段（cfg.engine.rescueFirst，2026-12-05 加的）：1 以上的整数才算数，别的当没开，返回 0。
  // 有复习题时按「拖了几天 ÷ 间隔」（间隔 0 当 1）取前 K 道作第一段 rescue「快忘的」，接着摸底（有才出）、新题各阶段，最后其余复习作第三段 review「拖久的」；
  // 开着时 newFirst 不起作用。只改先后和取舍，不改重放和到期日。
  const rescueFirstOf = eng => (eng && Number.isInteger(eng.rescueFirst) && eng.rescueFirst >= 1 ? eng.rescueFirst : 0);
  // 同一个文法知识点一天最多几道复习（cfg.engine.pointCap，2026-12-05 加的）：1 以上的整数才算数，别的当没开，返回 0。
  // 只管 skill === 'grammar' 的复习题；一道题挂了几个知识点每个都算一次，任何一个满了就不进今天的课表（今天答过的留着也算数）。不改重放。
  const pointCapOf = eng => (eng && Number.isInteger(eng.pointCap) && eng.pointCap >= 1 ? eng.pointCap : 0);
  // 错题诊所隐藏关卡（cfg.engine.clinic，2026-12-05 加的）：1 以上的整数才算数，别的当没开，返回 0。
  // 只由 clinicState 读，不动 buildPlan、重放、到期日和 leeches。
  const clinicOf = eng => (eng && Number.isInteger(eng.clinic) && eng.clinic >= 1 ? eng.clinic : 0);
  // 专注范围入口开关（cfg.engine.focusPick，2026-12-05 加的）：写 true 才算开。核心的新函数不看这个开关，只有页面的入口看。
  const focusPickOn = eng => !!(eng && eng.focusPick === true);
  // 晚来还答对，多升几档（cfg.engine.lateCredit，2026-12-09 加的，CYR-79；同日第二轮改成只管单词、给足）：写 true 才算开。只改重放（stepOne 里答对那一支）：
  // 只对单词题（skill === 'vocab'，重放时没给题库就当不是单词）。不是第一次见、答之前间隔 i >= 1、不是等着的摸底题（due 是 null）、
  // 离上一次改排程的那天隔了 g 天且 g > i 时，新间隔是 nextInterval(g)；别的照旧 nextInterval(i)。加练在会升级的情况下（drill: "schedule"、到期了）同样照这条算。
  const lateCreditOn = eng => !!(eng && eng.lateCredit === true);
  // 同一个词隔几天（cfg.engine.wordGap，2026-12-09 加的，CYR-79）：1 以上的整数才算开，别的当没开，返回 0。只改 buildPlan 的取舍，不改重放：
  // 今天到期、今天还没正式答过的单词复习题 X，今天开始时间隔 >= 3，而且同一个词（wordKey）的另一道单词题在今天之前的某一天 d
  // 有一条「那道题那天的第一条正式记录（不是加练）、答对」，1 <= dayDiff(d, 今天) < min(N, X 的间隔) 时，今天不出 X（到期日、状态都不变）。
  const wordGapOf = eng => (eng && Number.isInteger(eng.wordGap) && eng.wordGap >= 1 ? eng.wordGap : 0);
  // 先答错过的、再新题、熟的最后（cfg.engine.knownLast，2026-12-09 加的，CYR-79；同日第二轮改成三段）：写 true 才算开。只改 buildPlan 的先后：
  // 复习照不开 rescueFirst 时排好、取舍完以后做一次稳定的分组：不熟的（今天开始时 lapses >= 1 或间隔 < 7）在前、熟的（lapses 是 0 且间隔 >= 7）在后，
  // 各自里面的先后不变；之后才按 reviewCap、按分钟截，所以留到明天的先是熟的。有复习题时课表分三段，借 rescueFirst 的阶段：
  // rescue「快忘的」= 不熟的复习 → 摸底（有才出）→ 新题各阶段 → review「拖久的」= 熟的复习。开着时 rescueFirst、newFirst 都不起作用。
  const knownLastOn = eng => !!(eng && eng.knownLast === true);
  // 没答错过的单词，答对一次跳一档（cfg.engine.skipStep，2026-12-09 加的，CYR-79 第二轮）：写 true 才算开。只改重放（stepOne 里答对那一支），只对单词题：
  // 一条记录要改排程、答对、不是第一次见、答之前这道题 lapses 是 0 且间隔 i >= 1 时，先照现在的办法（含 lateCredit）算出新间隔 n，
  // 再往上跳一档 nextInterval(n)；跳完超过 SKIP_MAX（35）时不跳，保持 n。第一次见就答对的（firstGap、摸底跳级）不受影响。
  const skipStepOn = eng => !!(eng && eng.skipStep === true);
  const SKIP_MAX = 35;
  // 晚来答对时，拿来升一级的那个间隔。i 是答之前的间隔，from 是上一次改排程的那天，d 是这一条的日子。g > i 时就是 g（给足）。
  function lateBase(i, from, d) {
    if (!(i >= 1) || !from) return i;
    const g = dayDiff(from, d);
    return g > i ? g : i;
  }
  // 只管单词的重放规则（lateCredit、skipStep）要知道哪些题是单词：两个开关都关着、或者没给题库时是 null（和加这些开关之前一模一样）。
  // 不然是 {late, skip, vocab}：vocab 是题库里单词题的题号。replay 和 scan 用同一个建法。
  function vocabRulesOf(eng, items) {
    const late = lateCreditOn(eng), skip = skipStepOn(eng);
    if (!(late || skip) || !Array.isArray(items)) return null;
    const vocab = new Set();
    for (const it of items) if (it && it.skill === 'vocab') vocab.add(it.id);
    return {late, skip, vocab};
  }

  /* ---------- 整理作答记录 ----------
     所有读记录的地方都先过它（页面开机、教练周报、模拟）。排程只看记录的先后，不读 t，所以先后要在这里定好。
     返回 {log, pick, late, today, dropped: {bad, dup, future}}。不改传进来的数组和里面的对象，留下来的还是原来那些对象。
       log：全部留下来的记录，排好序。报告现状和统计的地方用它。
       pick：给今天挑题用的那一份，就是 log 去掉「今天晚到的」。没有晚到的时候和 log 是同一个数组。用 pickLog(tidy, day) 取。
       late：今天晚到的有几条。today：整理时的今天（没给就是 null，这时没有晚到的说法）。
       今天晚到的：文件只追加，文件里的先后就是到达的先后。去掉坏的和重复的以后，排在第一条日期是今天的记录（不分正式、加练、摸底）后面、
       日期又比今天早的记录（多半是同步进来的）。它们今天不进挑题（今天的课表、加练、自选、摸底），免得今天的课表做到一半被整份换掉；
       明天起照常算进去。现状和统计（状态、知识点、连续天数、今天涨了多少）照旧看全部。
       bad：不是对象；item 不是非空字符串；d 不是 YYYY-MM-DD（十个 ASCII 字符、真的日期）；ok 不是布尔值；t 不是有限的数。
       dup：Math.trunc(t) + '|' + item 一样的，留先出现的那条。
       future：给了 opts.today 时，d 比它晚的（时钟或时区错了才会有）。不进重算，等到了那一天再算。
     先后按 (d, t, 原来的先后) 稳定排序。本来就按时间追加、没有坏行的记录，出来的和原来逐条相同、先后不变。 */
  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  const dayOkMemo = new Map();
  function isDay(d) {
    if (typeof d !== 'string' || d.length !== 10) return false;
    let v = dayOkMemo.get(d);
    if (v === undefined) {
      v = false;
      if (DAY_RE.test(d)) {
        const [y, m, dd] = parts(d), dt = new Date(Date.UTC(2000, m - 1, dd));
        dt.setUTCFullYear(y);   // 先放在 2000 年再改年份，免得 0 到 99 年被当成 1900 年代
        v = dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === dd;
      }
      if (dayOkMemo.size < 100000) dayOkMemo.set(d, v);
    }
    return v;
  }
  const badRec = r => !r || typeof r !== 'object' || Array.isArray(r) || typeof r.item !== 'string' || !r.item || !isDay(r.d) ||
    typeof r.ok !== 'boolean' || typeof r.t !== 'number' || !Number.isFinite(r.t);
  function tidyLog(log, opts) {
    const today = opts && typeof opts.today === 'string' ? opts.today : null;
    const dropped = {bad: 0, dup: 0, future: 0}, src = Array.isArray(log) ? log : [];
    // 第一遍：丢掉坏的。取整后的 t 不比前面都大的记一下（叫它「可疑的」）：一对重复里后出现的那条一定是可疑的，
    // 所以只有 t 落在可疑的那些数里的记录才要逐条比 item。平常的记录一条比一条晚，没有可疑的，不用查
    let ok = [], last = -Infinity;
    const clash = new Set();
    for (let i = 0; i < src.length; i++) {
      const r = src[i];
      if (badRec(r)) { dropped.bad++; continue; }
      const tk = Math.trunc(r.t);
      if (tk <= last) clash.add(tk); else last = tk;
      ok.push(r);
    }
    if (clash.size) {   // 去重：键是 Math.trunc(t) + '|' + item，留先出现的
      const seen = new Map(), kept = [];   // 取整的 t → 已经见过的 item（一个是字符串，几个是 Set）
      for (const r of ok) {
        const tk = Math.trunc(r.t);
        if (clash.has(tk)) {
          const had = seen.get(tk);
          if (had === undefined) seen.set(tk, r.item);
          else if (typeof had === 'string') { if (had === r.item) { dropped.dup++; continue; } seen.set(tk, new Set([had, r.item])); }
          else { if (had.has(r.item)) { dropped.dup++; continue; } had.add(r.item); }
        }
        kept.push(r);
      }
      ok = kept;
    }
    const out = [];
    let sorted = true, pd = '', pt = -Infinity;
    for (const r of ok) {
      if (today && r.d > today) { dropped.future++; continue; }
      if (sorted && (r.d < pd || (r.d === pd && r.t < pt))) sorted = false;
      pd = r.d; pt = r.t;
      out.push(r);
    }
    if (sorted) return {log: out, pick: out, late: 0, today, dropped};   // 本来就有序：不排，也不可能有晚到的
    // 今天晚到的：按到达的先后（文件里的先后，已经去掉坏的和重复的），排在第一条今天的记录后面、日期又比今天早的。
    // 有晚到必然乱序，所以只在这条路上找。不往记录上写标记（记录可能是冻结的），按对象记在一个 Set 里
    let lateSet = null;
    if (today) {
      let seen = false;
      for (const r of ok) {
        if (r.d === today) seen = true;
        else if (seen && r.d < today) (lateSet || (lateSet = new Set())).add(r);
      }
    }
    // 按日期分桶（日期写法是 YYYY-MM-DD，按字排就是按日子排），桶里按 t 稳定排序（数组的 sort 是稳定的，同一刻的保持原来的先后）
    const days = new Map();
    for (const r of out) { const b = days.get(r.d); if (b) b.push(r); else days.set(r.d, [r]); }
    const res = [];
    for (const d of [...days.keys()].sort()) {
      const b = days.get(d);
      let inOrder = true;
      for (let i = 1; i < b.length; i++) if (b[i].t < b[i - 1].t) { inOrder = false; break; }
      if (!inOrder) b.sort((x, y) => x.t - y.t);
      for (const r of b) res.push(r);
    }
    const pick = lateSet ? res.filter(r => !lateSet.has(r)) : res;
    return {log: res, pick, late: res.length - pick.length, today, dropped};
  }
  // 给某一天挑题用哪一份记录：那一天就是整理时的今天，用去掉今天晚到的那一份（tidy.pick）；别的日子用全部（tidy.log）。
  // 今天晚到的记录到了第二天就没有晚到的说法了（第二天还没有任何记录），所以明天起照常算进去。
  // 比整理时的今天早的日子：那一天晚到的记录现在认不出来，也给全部。
  // 页面、教练周报、模拟、手机版走查算「今天的课表」（buildPlan、buildDrill、buildPlacement）都走这一处。
  function pickLog(tidy, day) { return tidy.today && day === tidy.today ? tidy.pick : tidy.log; }

  // 一条记录对排程的作用。改了排程返回 true。
  // pr 是摸底的重算状态（placeRun），只在 engine.placement 开着、又给了题库时才有；没有时和加摸底之前一模一样。
  // fg 是 firstGapOf(engine)：0 时和加这个开关之前一模一样。
  // pr.wait（engine.probeWait 开着才有）：这条记录排完以后，再按「摸底答错的等这个词学过再回来」改摸底题的到期日（见 waitNote）。
  // vr 是 vocabRulesOf(engine, 题库)：null 时和加 lateCredit、skipStep 之前一模一样。
  function step(st, r, sched, pr, fg, vr) {
    const ch = stepOne(st, r, sched, pr, fg, vr);
    if (pr && pr.wait) waitNote(pr, st, r);
    return ch;
  }
  function stepOne(st, r, sched, pr, fg, vr) {
    let s = st.get(r.item);
    const isNew = !s && !isDrill(r);
    if (pr) placeNote(pr, r, isNew);
    if (isDrill(r)) {
      if (!s) return false;   // 没正式学过的题不该出现在加练里，出现了也不算
      s.tries++;
      // due 是 null 只有一种情况：probeWait 开着时等着的摸底题（不到期），答对不升级
      if (!sched || s.lastDay === r.d || (r.ok && (s.due === null || s.due > r.d))) return false;
    } else {
      if (!s) st.set(r.item, s = {interval: 0, due: null, reps: 0, lapses: 0, lastDay: null, tries: 0});
      s.tries++;
      if (s.lastDay === r.d) return false;
    }
    // lateCredit、skipStep：只管单词题；第一次见的（isNew）、等着的摸底题（due 是 null）不算；上一次改排程的那天要在这里先记下来，下一行就盖掉了
    const vx = vr && !isNew && s.due !== null && vr.vocab.has(r.item) ? vr : null;
    const lateFrom = vx && vx.late ? s.lastDay : null;
    const skip = !!(vx && vx.skip && s.lapses === 0 && s.interval >= 1);   // 答之前读：lapses、间隔
    s.lastDay = r.d;
    const gap = (pr && isNew && r.ok ? placeSkip(pr, r) : 0) || (fg && isNew && r.ok ? fg : 0);
    if (r.ok) {
      let n = gap || nextInterval(lateFrom ? lateBase(s.interval, lateFrom, r.d) : s.interval);
      if (skip) { const n2 = nextInterval(n); if (n2 <= SKIP_MAX) n = n2; }
      s.interval = n; s.reps++;
    }
    else { s.interval = 0; s.lapses++; }
    s.due = addDays(r.d, Math.max(1, s.interval));
    return true;
  }

  // 从日志重算每道题的状态。同一天里只有第一次作答会改排程，之后的重做只记次数。
  // beforeDay 给了的话，只算这一天之前的记录（用来得到“今天开始时”的状态）。
  // eng 是 cfg.engine，决定加练记录怎么算；items 是题库，只有 eng.placement 开着时才用到（摸底的规则要知道哪些题是同一个词）。
  // 摸底开着时，返回的 Map 上另挂一个 place（见 placeFinish），其余和以前一样。
  function replay(log, beforeDay, eng, items) {
    const st = new Map(), sched = drillMode(eng) === 'schedule', pr = placeRun(items, eng), fg = firstGapOf(eng), vr = vocabRulesOf(eng, items);
    for (const r of log) {
      if (beforeDay && r.d >= beforeDay) continue;
      step(st, r, sched, pr, fg, vr);
    }
    if (pr) st.place = placeFinish(pr, st);
    return st;
  }

  /* ---------- 记住算过的（一天只算一次「今天开始时」，回主界面的几遍加练共用一份底子） ----------
     键里是结果真正依赖的所有东西：题库（逐道比对象，长度也要一样：页面的 pool() 每次是新过滤的数组，日语语音后到时听力题会多出来或少掉）、
     用到的那一段记录（逐条比对象，长度也要一样：同样条数、中间换了一条也认得出来）、今天、加练记不记进排程、摸底开没开、
     第一次答对隔几天（firstGap，规整以后的数）、一个词一天一道开没开（oneWord；它不改重算，放进来只是为了换开关时一定重算）。
     比一遍是几千、几万次引用比较，比重算便宜得多。只记最近的一份。
     记住的结果只读：拿到的人只查不改（step 会原地改状态，所以「现在的状态」照旧每次整份重放，不从这里接着放）。 */
  // 摸底答错的等这个词学过再回来（probeWait，只在摸底开着时算数，规整成 true/false）、先出几道新题（newFirst）、课表每天补几道摸底（placePerDay）、一天三段（rescueFirst）、文法同点限量（pointCap）也在键里。
  // 晚来答对多升几档（lateCredit，改重算）、没答错过的跳一档（skipStep，改重算）、同一个词隔几天（wordGap）、熟的排最后（knownLast）也在键里（后两个不改重算，放进来只是为了换开关时一定重算）。
  function memoKey(items, recs, today, eng) { return {items: items.slice(), recs, today, sched: drillMode(eng), pon: placeOn(eng), fg: firstGapOf(eng), ow: oneWordOn(eng), pw: probeWaitOn(eng), nf: newFirstOf(eng), ppd: placePerDayOf(eng), rf: rescueFirstOf(eng), pc: pointCapOf(eng), lc: lateCreditOn(eng), ss: skipStepOn(eng), wg: wordGapOf(eng), kl: knownLastOn(eng)}; }
  function sameArr(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  const sameKey = (a, b) => a.today === b.today && a.sched === b.sched && a.pon === b.pon && a.fg === b.fg && a.ow === b.ow && a.pw === b.pw && a.nf === b.nf && a.ppd === b.ppd && a.rf === b.rf && a.pc === b.pc && a.lc === b.lc && a.ss === b.ss && a.wg === b.wg && a.kl === b.kl && sameArr(a.items, b.items) && sameArr(a.recs, b.recs);
  // 今天开始时：今天以前的记录（按原来的先后）和重放出来的状态。buildPlan 和弱项分（weakBefore）用。
  // 弱项分用到时才算，记在同一份上（weak）。
  let startMemo = null;
  function startOf(items, log, today, eng) {
    const prefix = log.filter(r => r.d < today);
    const key = memoKey(items, prefix, today, eng);
    if (startMemo && sameKey(startMemo.key, key)) return startMemo.val;
    const val = {prefix, state: replay(prefix, undefined, eng, items), weak: null, okDay: null};
    startMemo = {key, val};
    return val;
  }

  // wordGap 用：每道题最近一次「那天的第一条正式记录（不是加练）答对」是哪天。只看今天之前的记录，记在「今天开始时」那一份底子上。
  function okDaysOf(start) {
    if (start.okDay) return start.okDay;
    const firstDay = new Map(), ok = new Map();
    for (const r of start.prefix) {
      if (isDrill(r) || firstDay.get(r.item) === r.d) continue;
      firstDay.set(r.item, r.d);
      if (r.ok) ok.set(r.item, r.d);
    }
    return (start.okDay = ok);
  }

  /* ---------- 摸底 ----------
     每个词只问一道摸底题（带 probe: 1），认得的往后放，不认得的先学。开关是 cfg.engine.placement，默认关。
     摸底那一组的作答带 place: 1。所有规则都在重算里，不写任何他没答过的记录：
       1. 一道题的第一条记录带 place 而且答对：下一次复习放到 16 到 30 天后（按题目 id 固定地算）。这个词算「认得」。
       2. 认得的词（摸底题第一条记录带 place 且答对，之后没答错过；加练里答错也算答错）：
          带 covered 的题一直不出；其余的题从「摸底那天 + 摸底题的天数」起才当新题出，第一次就答对的同样放到 16 到 30 天后。
       3. 摸底答错：照常明天复习，这个词其余的题排到新单词的最前面（按摸底的先后）。
       4. 还没摸过底的词：它的题都不当新题出（摸底题只在摸底里出）。
     开关关着时 place 记录当普通记录算。
     cfg.engine.probeWait（2026-11-24 加的，写 true 才算开，只在摸底开着时起作用）改规则 3 的「照常明天复习」：
       等着的摸底题：到某一天为止，它的正式记录（加练不算）全部带 place、而且全部答错。它不到期（due 记成 null）：
         不进今天课表的复习、不进 forecast 的到期数、pointStats 里不算到期；别的统计照算（见过的题，熟练度照间隔 0）。
       这个词（wordKey）别的题有一条正式的、不带 place 的记录（不管对错）的那一天是 X，从 X 的第二天起它到期，到期日记作 X + 1；
         X 比摸底那天还早或同一天时，取摸底题自己的到期日（最后一条记录的第二天），两个里取晚的。
       它自己有了一条不带 place 的正式记录、或者答对过，就是普通的题，之后和没开时一样。
       这个词只有摸底题一道时照旧，不等。只改重算，不写任何记录。
       等着的摸底题（包括别的题已经学过、定了回来日子、还没正式答过的）不进任何加练：普通加练、自选练习、学习页的「练这 N 题」（见 buildDrill）。 */
  const PLACE_MIN = 16, PLACE_SPAN = 15;   // 16 到 30 天
  const isPlace = r => !!(r && r.place);
  const placeOn = eng => !!(eng && eng.placement);
  const probeWaitOn = eng => placeOn(eng) && eng.probeWait === true;
  // 课表里每天最多补几道摸底题（cfg.engine.placePerDay，2026-11-28 加的）：摸底开着而且是 1 以上的整数才算开，别的当没开返回 0。
  const placePerDayOf = eng => (placeOn(eng) && Number.isInteger(eng.placePerDay) && eng.placePerDay >= 1 ? eng.placePerDay : 0);
  // 同一个 id 永远同一个数，几百道题分散到 15 天里到期
  function placeGap(id) {
    let h = 2166136261; for (const c of String(id)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    return PLACE_MIN + ((h >>> 0) % PLACE_SPAN);
  }
  // 一个单词的题靠什么认成同一个词：有 word 看 word，没有看题干。摸底、对照计划、学习页的单词页都用这一处
  const wordKey = it => it.word || it.q;
  // 单词题按词分组：Map(词 -> 这个词的题，按题库的先后)
  function wordGroups(items) {
    const words = new Map();
    for (const it of items) if (it.skill === 'vocab') { const k = wordKey(it); if (!words.has(k)) words.set(k, []); words.get(k).push(it); }
    return words;
  }
  const ctxMemo = new WeakMap();
  // 题库里摸底要用的关系：哪道题属于哪个词、哪个词的摸底题是哪道、哪些题被摸底题盖住。只看有摸底题的词。
  function placeCtx(items, eng) {
    if (!placeOn(eng) || !Array.isArray(items)) return null;
    let pc = ctxMemo.get(items); if (pc) return pc;
    const probe = new Map();
    for (const it of items) if (it.probe && it.skill === 'vocab' && !probe.has(wordKey(it))) probe.set(wordKey(it), it.id);
    const word = new Map(), covered = new Set(), probeIds = new Set(probe.values()), multi = new Set();
    for (const it of items) {
      if (it.skill !== 'vocab' || !probe.has(wordKey(it))) continue;
      word.set(it.id, wordKey(it));
      if (it.covered && !probeIds.has(it.id)) covered.add(it.id);
      if (!probeIds.has(it.id)) multi.add(wordKey(it));   // 除了摸底题还有别的题的词（probeWait 只等这些词）
    }
    pc = {word, probe, probeIds, covered, multi};
    ctxMemo.set(items, pc);
    return pc;
  }
  // wait 只在 probeWait 开着时有：free 是已经不等的摸底题，learned 是 {词: 别的题第一条正式、不带 place 的记录的日子}
  function placeRun(items, eng) {
    const pc = placeCtx(items, eng);
    return pc ? {pc, words: new Map(), n: 0, wait: probeWaitOn(eng) ? {free: new Set(), learned: new Map()} : null} : null;
  }
  // probeWait：一条记录排完以后，改这个词的摸底题的到期日。摸底题之外的题一律不动。
  function waitNote(pr, st, r) {
    const {pc, wait} = pr, w = pc.word.get(r.item);
    if (w === undefined || !pc.multi.has(w)) return;   // 没有摸底题的词，或者只有摸底题一道的词：不等
    const pid = pc.probe.get(w), s = st.get(pid);
    if (!isDrill(r)) {
      if (r.item === pid) {
        if ((!isPlace(r) || r.ok) && !wait.free.has(pid)) {
          // 从这一条起不再等：到期日回到照常排的那一天（这一条没改排程时，step 没动过 due，要在这里放回去）
          wait.free.add(pid);
          if (s && s.lastDay) s.due = addDays(s.lastDay, Math.max(1, s.interval));
          return;
        }
      } else if (!isPlace(r)) {
        const x = wait.learned.get(w);
        if (x === undefined || r.d < x) wait.learned.set(w, r.d);
      }
    }
    if (!s || wait.free.has(pid)) return;   // 摸底题还没有正式记录，或者已经不等了
    const x = wait.learned.get(w);
    if (x === undefined) { s.due = null; return; }
    const back = addDays(x, 1), own = addDays(s.lastDay, Math.max(1, s.interval));
    s.due = back > own ? back : own;
  }
  // 记下摸底题的结果：第一条记录（d、ok、是不是摸底、第几条）和之后有没有答错过
  function placeNote(pr, r, isNew) {
    pr.n++;
    if (!pr.pc.probeIds.has(r.item)) return;
    const w = pr.pc.word.get(r.item), ws = pr.words.get(w);
    if (!ws) { if (isNew) pr.words.set(w, {first: {d: r.d, ok: !!r.ok, place: isPlace(r), idx: pr.n}, failed: false}); }
    else if (!r.ok) ws.failed = true;
  }
  const wsKnown = ws => !!(ws && ws.first.place && ws.first.ok && !ws.failed);
  // 第一次作答就答对时，要不要直接放到 16 到 30 天后：摸底题答对，或者认得的词的其余题答对。返回天数，0 表示照常。
  function placeSkip(pr, r) {
    if (isPlace(r)) return placeGap(r.item);
    const w = pr.pc.word.get(r.item);
    if (!w || pr.pc.probeIds.has(r.item)) return 0;
    return wsKnown(pr.words.get(w)) ? placeGap(r.item) : 0;
  }
  // 重算完的摸底情况：每个词 {first, failed}；hidden 是一直不出的题（认得的词里带 covered 的）
  // probeWait 开着时另有 wait：还在等的摸底题（正式记录全部带 place、全部答错；包括别的题已经学过、定了回来日子的），它们不进任何加练。
  function placeFinish(pr, st) {
    const {pc, words} = pr, hidden = new Set();
    for (const id of pc.covered) if (wsKnown(words.get(pc.word.get(id)))) hidden.add(id);
    const out = {pc, words, hidden, known: w => wsKnown(words.get(w))};
    if (pr.wait) {
      out.wait = new Set();
      for (const [w, pid] of pc.probe) if (pc.multi.has(w) && st.has(pid) && !pr.wait.free.has(pid)) out.wait.add(pid);
    }
    return out;
  }
  // 一道题能不能当新题出（摸底开着时）。pl 是 replay 挂上的 place。
  function placeOpen(pl, it, today) {
    const w = pl.pc.word.get(it.id);
    if (!w) return true;                              // 没有摸底题的词，照旧
    if (pl.pc.probeIds.has(it.id)) return false;      // 摸底题只在摸底里出
    const ws = pl.words.get(w);
    if (!ws) return false;                            // 还没摸过底
    if (!ws.first.place) return true;                 // 摸底题是当普通题做过的，照旧
    if (!wsKnown(ws)) return true;                    // 不认得，或者后来答错了
    if (pl.pc.covered.has(it.id)) return false;
    return today >= addDays(ws.first.d, placeGap(pl.pc.probe.get(w)));
  }
  // 摸底答错的词：{词: 摸底的先后}，它们其余的题排到新单词最前面。
  function placeFront(pl) {
    const rank = new Map();
    for (const [w, ws] of pl.words) if (ws.first.place && !ws.first.ok) rank.set(w, ws.first.idx);
    return rank;
  }

  // 摸底不认得的词重新教（CYR-80，2026-12-13）：cfg.engine.placeRelearn 写 true 才算开，只在摸底开着时起作用。只改今天的课表（buildPlan），
  // 重算、到期日、forecast、加练、自选、原始记录、同步一律不动。
  // 「等重新教的摸底题」：今天之前它的正式记录（加练不算）全部带 place、而且全部答错（答过对、或有过一条不带 place 的正式记录就是普通的题）。
  // 它们不进今天的复习（不再每天直接考），改成新单词排在最前（按摸底的先后），用单词的新题名额，学习时照新题先看讲解、例句再答；
  // 正式答过一次（不带 place）就是普通的题，之后照常复习。防止饿死：有等着的题、名额 n >= 1 时单词至少 1 个名额；
  // 每天最多占单词名额的一半（向上取整），剩下的给别的新单词；别的新单词不够时它们补上。
  const placeRelearnOn = eng => placeOn(eng) && eng.placeRelearn === true;
  function relearnOf(pl, prefix, before, items) {
    const bad = new Set();
    for (const r of prefix) {
      if (isDrill(r) || !pl.pc.probeIds.has(r.item)) continue;
      if (!isPlace(r) || r.ok) bad.add(r.item);
    }
    const idx = it => { const ws = pl.words.get(pl.pc.word.get(it.id)); return ws ? ws.first.idx : Infinity; };
    return items.filter(it => pl.pc.probeIds.has(it.id) && before.has(it.id) && !bad.has(it.id)).sort((a, b) => idx(a) - idx(b));
  }

  /* ---------- 熟练度 ---------- */
  const itemMastery = s => (s ? Math.min(1, s.interval / MATURE) : 0);
  function levelOf(m) { let lv = 1; for (let i = 1; i < LEVELS.length; i++) if (m >= LEVELS[i]) lv = i + 1; return lv; }
  function levelProgress(m) {
    const lv = levelOf(m), lo = LEVELS[lv - 1], hi = lv < LEVELS.length ? LEVELS[lv] : 1;
    return hi > lo ? Math.max(0, Math.min(1, (m - lo) / (hi - lo))) : 1;
  }

  // 每个知识点的统计：总体、看得懂（recog）、写得出（prod）分开算。
  function pointStats(points, items, state, today) {
    const blank = () => ({n: 0, seen: 0, sum: 0, m: 0});
    const out = new Map(points.map(p => [p.id, {id: p.id, n: 0, seen: 0, due: 0, sum: 0, m: 0, level: 1, recog: blank(), prod: blank()}]));
    const hidden = state.place ? state.place.hidden : null;   // 摸底认得的词里一直不出的题，不算进熟练度
    for (const it of items) {
      if (hidden && hidden.has(it.id)) continue;
      const s = state.get(it.id), m = itemMastery(s);
      for (const pid of it.points) {
        const o = out.get(pid); if (!o) continue;
        o.n++; o.sum += m;
        if (s) { o.seen++; if (s.due <= today) o.due++; }
        const k = it.mode === 'prod' ? o.prod : o.recog;
        k.n++; k.sum += m; if (s) k.seen++;
      }
    }
    for (const o of out.values()) {
      o.m = o.n ? o.sum / o.n : 0; o.level = levelOf(o.m);
      for (const k of [o.recog, o.prod]) k.m = k.n ? k.sum / k.n : 0;
    }
    return out;
  }

  /* ---------- 每日课表 ---------- */
  // 新题的出场顺序：按第一个知识点分组，同时只打开 width 个知识点轮流出题，
  // 一个知识点出完了才打开下一个。这样一个知识点几天内就能学完，不会每个知识点只碰一题。
  // rank 给了的话，知识点按 rank(知识点 id, 这组题) 的结果从小到大开（结果是数组，逐位比），一样的保持原来的先后。
  function focusOrder(list, width, rank) {
    const map = new Map();
    for (const it of list) { const k = it.points[0]; if (!map.has(k)) map.set(k, []); map.get(k).push(it); }
    let waiting = [...map.values()];
    if (rank) {
      const keyed = waiting.map((g, i) => ({g, i, k: rank(g[0].points[0], g)}));
      keyed.sort((a, b) => cmpList(a.k, b.k) || a.i - b.i);
      waiting = keyed.map(x => x.g);
    }
    const active = waiting.splice(0, Math.max(1, width)), out = [];
    while (active.length) {
      for (let i = 0; i < active.length;) {
        const g = active[i];
        out.push(g.shift());
        if (g.length) i++;
        else if (waiting.length) { active[i] = waiting.shift(); i++; }
        else active.splice(i, 1);
      }
    }
    return out;
  }

  // 今天的课表只看“今天开始时”的状态，所以同一天里怎么刷新都是同一份。
  // extra 是「再来一组」多加的新题数。
  // cfg.engine 是学习引擎的开关（见下面「学习引擎」一节），不给就和加引擎之前一模一样。
  // minutes（2026-11-24 加的）：今天能做几分钟。大于 0 的有限数才算数；不给、0、别的值时和加它之前一模一样（就是主界面的「全部」）。
  //   每题的秒数照 SEC。约三成时间（NEW_SHARE）给新题：新题数是「新题目标（含 extra）」和「三成时间放得下几道」里小的那个，
  //   技能分配照 share（放得下几道就是按 share 分好以后、秒数加起来不超过三成的最大题数）。
  //   其余时间给复习：照排好的先后（拖得最久的、弱项提前的在前）从前往后取，取到放不下为止，最多 reviewCap 道。
  //   复习不够填满（到期的取完了或到了 reviewCap，时间还有剩）时，剩下的秒数再给新题：新题数仍不超过目标，技能照 share。
  //   今天已经正式答过的题一律留在课表里（和 oneWord 同一条规矩），不占也不受这个时间的限制，所以中途改短，答过的照样在。
  //   没轮到的复习照样到期，明天再出。moreNew 是「再来一组」在同样的时间里还能加进几道（新题放不下了就是 0）。
  function buildPlan(items, log, today, cfg, extra, minutes) {
    const eng = cfg.engine || null, ppd = placePerDayOf(eng);
    const start = startOf(items, log, today, eng), before = start.state, pl = before.place || null;   // 今天开始时的状态（记住的，只读不改）；pl：摸底开着时的摸底情况
    const tried = new Set(), triedPlace = ppd ? new Set() : null;
    for (const r of log) {
      if (r.d !== today || isDrill(r)) continue;
      if (pl && isPlace(r)) { if (triedPlace && pl.pc.probeIds.has(r.item) && !before.has(r.item)) triedPlace.add(r.item); }
      else tried.add(r.item);
    }
    const pri = priorities(items, log, today, eng);   // 开关都关着、或者还没有能用的依据时是 null

    const relearn = pl && placeRelearnOn(eng) ? relearnOf(pl, start.prefix, before, items) : [];   // 摸底不认得、等重新教的摸底题（见 relearnOf）
    const rlSet = new Set(relearn.map(i => i.id));
    const due = items.filter(i => { const s = before.get(i.id); return s && s.due !== null && s.due <= today && !rlSet.has(i.id); });
    // 同一个词隔几天（engine.wordGap，见 wordGapOf）：符合条件的单词复习题今天不出，其余的先后和取舍照旧。
    // 只从排先后、取舍的那份（dueP）里去掉；文法同点限量和课表内摸底看的 due 照旧是全部到期的。
    const wg = wordGapOf(eng);
    let dueP = due;
    if (wg) {
      const okDay = okDaysOf(start), groups = new Map();
      for (const i of items) if (i.skill === 'vocab') { const w = wordKey(i); if (!groups.has(w)) groups.set(w, []); groups.get(w).push(i); }
      dueP = due.filter(x => {
        if (x.skill !== 'vocab' || tried.has(x.id)) return true;
        const iv = before.get(x.id).interval;
        if (!(iv >= 3)) return true;
        const lim = Math.min(wg, iv);
        for (const y of groups.get(wordKey(x))) {
          if (y.id === x.id) continue;
          const d = okDay.get(y.id);
          if (d === undefined) continue;
          const k = dayDiff(d, today);
          if (k >= 1 && k < lim) return false;
        }
        return true;
      });
    }
    const sortNormal = list => {
      if (pri) {
        // 复习超过上限时先保哪些：弱项和本周课堂的题当作早几天到期，所以排得更前；
        // 最多只提前 9 天，拖得够久的题照样排到前面，不会一直出不来。
        const eff = new Map(list.map(i => [i.id, addDays(before.get(i.id).due, -pri.shift(i))]));
        list.sort((a, b) => cmpStr(eff.get(a.id), eff.get(b.id)) || cmpStr(before.get(a.id).due, before.get(b.id).due));
      } else list.sort((a, b) => (before.get(a.id).due < before.get(b.id).due ? -1 : before.get(a.id).due > before.get(b.id).due ? 1 : 0));
      return list;
    };
    // 同一个词一天只出一道题（engine.oneWord，见 oneWordOn）：今天已经正式答过的单词题先把它们的词占了，而且一律留在原位；
    // 别的单词题从前往后走，一个词只留排最前的那一道。
    // 文法同点限量（engine.pointCap，见 pointCapOf）：只管文法复习，今天答过的留着也算进它各个知识点的数，任一知识点满 N 就跳过。
    const ow = oneWordOn(eng), isV = i => i.skill === 'vocab';
    const pc = pointCapOf(eng), isG = i => i.skill === 'grammar';
    const kl = knownLastOn(eng), rf = kl ? 0 : rescueFirstOf(eng);   // knownLast 开着时 rescueFirst 让位
    const triedWords = ow ? new Set(items.filter(i => isV(i) && tried.has(i.id)).map(wordKey)) : null;
    const triedPts = pc ? new Map() : null;
    if (pc) {
      for (const i of due) {
        if (!isG(i) || !tried.has(i.id)) continue;
        const pts = i.points.length > 1 ? new Set(i.points) : i.points;
        for (const p of pts) triedPts.set(p, (triedPts.get(p) || 0) + 1);
      }
    }
    const oneEach = (list, taken) => list.filter(i => {
      if (!isV(i) || tried.has(i.id)) return true;
      const w = wordKey(i); if (taken.has(w)) return false;
      taken.add(w); return true;
    });
    const keepDue = (i, takenW, takenP) => {
      if (tried.has(i.id)) return true;
      if (ow && isV(i)) {
        const w = wordKey(i);
        if (takenW.has(w)) return false;
        takenW.add(w);
      }
      if (pc && isG(i)) {
        const pts = i.points.length > 1 ? [...new Set(i.points)] : i.points;
        if (pts.some(p => (takenP.get(p) || 0) >= pc)) return false;
        for (const p of pts) takenP.set(p, (takenP.get(p) || 0) + 1);
      }
      return true;
    };
    let dueList, headSet = null;
    if (rf) {
      // 比值 = 拖了几天 ÷ 间隔（间隔 0 当 1），从大到小；并列时到期日早的在前，再并列按题号。弱项提前不进比值，只管其余的先后。
      const todayNo = dayNo(today);
      const byRatio = dueP.slice().sort((a, b) => {
        const sa = before.get(a.id), sb = before.get(b.id);
        const oa = todayNo - dayNo(sa.due), ob = todayNo - dayNo(sb.due);
        const ga = Math.max(1, sa.interval), gb = Math.max(1, sb.interval);
        return (ob * ga - oa * gb) || cmpStr(sa.due, sb.due) || cmpStr(a.id, b.id);
      });
      const takenW = ow ? new Set(triedWords) : null, takenP = pc ? new Map(triedPts) : null;
      const head = [];
      headSet = new Set();
      for (const i of byRatio) {
        if (head.length >= rf) break;
        if (!keepDue(i, takenW, takenP)) continue;
        head.push(i);
        headSet.add(i.id);
      }
      const tail = [];
      for (const i of sortNormal(dueP.filter(i => !headSet.has(i.id)))) {
        if (!keepDue(i, takenW, takenP)) continue;
        tail.push(i);
      }
      dueList = head.concat(tail);
    } else {
      sortNormal(dueP);
      if (ow || pc) {
        const takenW = ow ? new Set(triedWords) : null, takenP = pc ? new Map(triedPts) : null;
        dueList = dueP.filter(i => keepDue(i, takenW, takenP));   // 跳过的仍然到期，之后的日子再出
      } else dueList = dueP;
    }
    // knownLast（见 knownLastOn）：不熟的在前、熟的在后，只看今天开始时的状态，一天里不变。今天答过的题和别的题一样按今天开始时的状态分。
    // 不熟的那些记作 headSet，下面分阶段时和 rescueFirst 的第一段一样处理。
    if (kl) {
      const known = i => { const s = before.get(i.id); return s.lapses === 0 && s.interval >= 7; };
      const head = dueList.filter(i => !known(i));
      headSet = new Set(head.map(i => i.id));
      dueList = head.concat(dueList.filter(known));
    }
    // 复习取前 n 道；今天已经答过的、排在 n 之后的照样留着
    const cutReview = n => { const r = dueList.slice(0, n); for (const i of dueList.slice(n)) if (tried.has(i.id)) r.push(i); return r; };
    let review = cutReview(cfg.reviewCap);

    const dueWords = ppd && ow ? new Set(due.filter(isV).map(wordKey)) : null;
    const probePool = ppd && pl ? items.filter(i => pl.pc.probeIds.has(i.id) && !before.has(i.id) && (!dueWords || !dueWords.has(pl.pc.word.get(i.id)))) : [];
    const unseen = items.filter(i => !before.has(i.id) && (!pl || placeOpen(pl, i, today)));
    const target = Math.max(0, cfg.newPerDay + (extra || 0));
    const width = cfg.focus || 3;
    // 新题按技能分配：单词约三成、听力约四分之一，其余给文法；哪一类不够，名额让给别的类。
    const pools0 = {}; for (const k of SKILLS) pools0[k] = focusOrder(unseen.filter(i => i.skill === k), width, pri ? pri.rank(k) : undefined);
    if (pl) {   // 摸底答错的词，其余的题排到新单词最前面
      const front = placeFront(pl), fr = it => front.get(pl.pc.word.get(it.id));
      const head = pools0.vocab.filter(i => fr(i) !== undefined).sort((a, b) => fr(a) - fr(b));
      if (head.length) pools0.vocab = head.concat(pools0.vocab.filter(i => fr(i) === undefined));
    }
    if (relearn.length) pools0.vocab = relearn.concat(pools0.vocab);   // 等重新教的摸底题排在单词新题最前
    const share = Object.assign({vocab: 0.3, listening: 0.25}, cfg.share || {});
    // 按名额 n 和各技能池子长度，算每个技能各取几道（不够的让给别的技能）。
    // placePerDay 开着时，只有新单词自身的基础名额（不含 extra、不含别的技能让出来的）填不满时才用未摸词的摸底题补缺口，最多 ppd 道。
    const allocBoth = (pools, n) => {
      const want = {vocab: Math.round(n * share.vocab), listening: Math.round(n * share.listening)};
      if (n >= 1 && want.vocab < 1 && pools.vocab.some(i => rlSet.has(i.id))) { want.vocab = 1; if (want.listening > 0 && want.listening + 1 > n) want.listening--; }   // 防饿死
      want.grammar = Math.max(0, n - want.vocab - want.listening);
      const take = {}; let left = 0;
      for (const k of SKILLS) { take[k] = Math.min(pools[k].length, want[k]); left += want[k] - take[k]; }
      let pTake = 0;
      if (ppd && probePool.length) {
        const baseN = Math.min(n, Math.max(0, cfg.newPerDay));
        const ownVocab = Math.min(want.vocab, Math.round(baseN * share.vocab));
        pTake = Math.min(Math.max(0, ownVocab - take.vocab), probePool.length, ppd);
        left -= pTake;
      }
      for (const k of ['grammar', 'vocab', 'listening']) { const add = Math.max(0, Math.min(left, pools[k].length - take[k])); take[k] += add; left -= add; }
      return {take, pTake};
    };
    const allocNew = (pools, n) => allocBoth(pools, n).take;
    // 单词取 v 道：等重新教的最多占一半（向上取整），其余按池子先后；别的不够时等重新教的补满。先后照池子。
    const vocabTake = (pool, v) => {
      const rl = pool.filter(i => rlSet.has(i.id)), rest = pool.filter(i => !rlSet.has(i.id));
      let a = Math.min(rl.length, Math.ceil(v / 2)), b = Math.min(rest.length, v - a);
      a = Math.min(rl.length, v - b);
      const pick = new Set(rl.slice(0, a).concat(rest.slice(0, b)).map(i => i.id));
      return pool.filter(i => pick.has(i.id));
    };
    // 给 n 个新题名额、复习是 rev 时的新题。sec 是按名额取的新题（含课表内摸底）一共几秒（今天答过、排在名额外的不算）
    const pickNew = (n, rev) => {
      const pools = Object.assign({}, pools0);
      // oneWord：单词那一池排好先后以后，去掉「它的词今天的复习里已经有了」和「它的词在这一池里前面已经出现过」的题，再算名额。
      // 今天已经答过的题照样留在原位（它们的词先算占了），不然名额往后挪，课表做到一半会多出一题。被去掉的仍是没学过的题，之后的日子会出。
      if (ow) pools.vocab = oneEach(pools.vocab, new Set([...triedWords, ...rev.filter(isV).map(wordKey)]));
      const {take, pTake} = allocBoth(pools, n);
      const fresh = {}, have = new Set();
      for (const k of SKILLS) { fresh[k] = k === 'vocab' && rlSet.size ? vocabTake(pools.vocab, take.vocab) : pools[k].slice(0, take[k]); for (const i of fresh[k]) have.add(i.id); }
      const probes = pTake ? probePool.slice(0, pTake) : [];
      const regGot = SKILLS.reduce((s, k) => s + take[k], 0);
      return {pools, fresh, have, probes, n, got: regGot + pTake, regGot, sec: SKILLS.reduce((s, k) => s + take[k] * secOf(k), 0) + pTake * secOf('vocab')};
    };
    const budget = typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0 ? minutes * 60 : 0;
    let res, fitMore = 0;
    if (!budget) res = pickNew(target, review);
    else {
      const newMax = budget * NEW_SHARE, top = Math.floor(newMax / Math.min(...SKILLS.map(secOf)));   // 三成时间最多放得下几道（全是最快的那种）
      // 名额从 cap 往下减，减到新题的秒数放得进三成时间
      const fit = (rev, cap) => { let r = pickNew(cap, rev); while (r.n > 0 && r.sec > newMax) r = pickNew(r.n - 1, rev); return r; };
      const first = fit(review, Math.min(target, top));
      // 复习：剩下的时间从前往后取，取到放不下为止
      const revAt = (room) => { let c = 0, s = 0; while (c < Math.min(cfg.reviewCap, dueList.length) && s + secOf(dueList[c].skill) <= room) s += secOf(dueList[c++].skill); return {c, s}; };
      let {c, s} = revAt(budget - first.sec);
      // 复习是被时间截住的（下一道放不下）；不是的话是复习不够（到期的取完了，或者到了 reviewCap）
      let byTime = c < Math.min(cfg.reviewCap, dueList.length);
      review = cutReview(c);
      res = fit(review, first.n);   // 复习变短以后，oneWord 去掉的单词可能变少，按新的复习再分一次（名额不变或更少）
      while (c > 0 && res.sec + s > budget) { s -= secOf(dueList[--c].skill); review = cutReview(c); byTime = true; }   // 万一新题多了几秒，复习让出来
      // 名额从 r 往上加，一道一道试，加到放不下、题没了或者到 cap 为止
      const grow = (rev, r, cap, max) => {
        for (let k = r.n + 1; k <= cap; k++) {
          const u = pickNew(k, rev);
          if (u.sec > max) break;
          if (u.got > r.got) r = u;
          else if (!ppd) break;
        }
        return r;
      };
      // 复习不够、时间没用完：剩下的秒数也给新题，新题数仍不超过目标（含 extra），技能照 share
      const room = byTime ? newMax : budget - s;
      if (!byTime) res = grow(review, res, target, room);
      fitMore = Math.max(0, grow(review, res, res.n + cfg.newPerDay, room).regGot - res.regGot);   // 同样的时间里「再来一组」还放得下几道
    }
    const {pools, fresh, have} = res;
    for (const i of unseen.concat(relearn)) if (tried.has(i.id) && !have.has(i.id) && fresh[i.skill]) fresh[i.skill].push(i);
    const placeItems = res.probes.slice();
    if (ppd && triedPlace.size) {
      const fullProbes = !budget && !(extra > 0) ? res.probes : pickNew(Math.max(0, cfg.newPerDay), cutReview(cfg.reviewCap)).probes;
      const inP = new Set(placeItems.map(i => i.id));
      for (const i of fullProbes) if (triedPlace.has(i.id) && !inP.has(i.id) && placeItems.length < ppd) placeItems.push(i);
    }

    // 开着 rescueFirst 且有复习题时分成三段：rescue「快忘的」→ 摸底（有才出）→ 新题各阶段 → review「拖久的」（此时 newFirst 不起作用）。
    // 开着 knownLast 时同样分三段，第一段是不熟的复习、最后一段是熟的复习（headSet 在上面换成了不熟的那些）。
    // 没有复习题时不拆（和关着时一样）；未开 rescueFirst 且有复习题、开着 newFirst 时把先出的新题合成 first「新的」，再复习，再出剩下的各技能新题。
    // 课表内补的摸底题单独作 place「摸底」阶段，排在 first 后面、review 前面；没有 first 时排在最前。
    const nf = !rf && !kl && review.length ? newFirstOf(eng) : 0;
    let phases;
    if ((rf || kl) && review.length) {
      const rescue = review.filter(i => headSet.has(i.id));
      const later = review.filter(i => !headSet.has(i.id));
      phases = [
        {key: 'rescue', name: '快忘的', items: rescue},
        {key: 'place', name: '摸底', items: placeItems},
        {key: 'vocab', name: '单词', items: fresh.vocab},
        {key: 'grammar', name: '文法', items: fresh.grammar},
        {key: 'listening', name: '听力', items: fresh.listening},
        {key: 'review', name: '拖久的', items: later},
      ].filter(p => p.items.length);
    } else if (nf) {
      const first = [], at = {vocab: 0, grammar: 0, listening: 0};
      const takeRR = cap => {
        while (first.length < nf) {
          let moved = false;
          for (const k of SKILLS) {
            const end = cap ? Math.min(fresh[k].length, cap[k]) : fresh[k].length;
            if (first.length < nf && at[k] < end) { first.push(fresh[k][at[k]++]); moved = true; }
          }
          if (!moved) break;
        }
      };
      // 点了「再来一组」（extra > 0）时，先按之前的名额把已经在 first 里的题取出来，保证不挪到复习后面，再把多出来的新题补进 first
      if ((extra || 0) > 0 && cfg.newPerDay > 0) {
        const maxPool = SKILLS.reduce((s, k) => s + pools[k].length, 0);
        for (let e = 0; e < extra && first.length < nf; e += cfg.newPerDay) {
          const n = Math.min(res.n, cfg.newPerDay + e);
          takeRR(allocNew(pools, n));
          if (n >= res.n || n >= maxPool) break;
        }
      }
      takeRR(null);
      const tail = {};
      for (const k of SKILLS) tail[k] = fresh[k].slice(at[k]);
      phases = [
        {key: 'first', name: '新的', items: first},
        {key: 'place', name: '摸底', items: placeItems},
        {key: 'review', name: '热身', items: review},
        {key: 'vocab', name: '单词', items: tail.vocab},
        {key: 'grammar', name: '文法', items: tail.grammar},
        {key: 'listening', name: '听力', items: tail.listening},
      ].filter(p => p.items.length);
    } else {
      phases = [
        {key: 'place', name: '摸底', items: placeItems},
        {key: 'review', name: '热身', items: review},
        {key: 'vocab', name: '单词', items: fresh.vocab},
        {key: 'grammar', name: '文法', items: fresh.grammar},
        {key: 'listening', name: '听力', items: fresh.listening},
      ].filter(p => p.items.length);
    }
    const picked = fresh.vocab.length + fresh.grammar.length + fresh.listening.length;
    // moreNew：「再来一组」还能加进几道新题。oneWord 开着时，可能还有没学过的题，但它们的词今天已经有题了，加不进来，这些不算。
    let moreNew = ow ? SKILLS.reduce((n, k) => n + pools[k].filter(i => !have.has(i.id) && !tried.has(i.id)).length, 0) : unseen.length + relearn.length - picked;
    if (budget) moreNew = Math.max(0, Math.min(moreNew, fitMore));
    const out = {phases, total: phases.reduce((n, p) => n + p.items.length, 0), moreNew};
    if (ppd) out.probes = placeItems.map(i => i.id);
    if (relearn.length) out.relearn = fresh.vocab.filter(i => rlSet.has(i.id)).map(i => i.id);   // 今天课表里重新教的摸底题（app 可据此先给讲解）
    return out;
  }
  const NEW_SHARE = 0.3;   // 给了 minutes 时，新题占的时间

  // 课表加上今天的作答记录，得到现在做到哪里。答错的题排到本阶段最后，答对一次才算过；同一道题当天答错满 3 条（RETRY_MAX）也离开队列。
  // 加练的记录不算进正式课表的进度；加练自己的进度用 drillState。
  // eng 给了而且摸底开着时，课表外的摸底记录也不算（摸底自己的进度用 placeState）；
  // plan.probes 里的课表内摸底题只问一次（答过就算过，不进重问），不进 distinct、firstOk、wrongItems，另算 placeKnown、placeUnknown。
  function sessionState(plan, log, today, eng) {
    const pon = placeOn(eng), ppd = placePerDayOf(eng);
    const hasProbes = Array.isArray(plan && plan.probes);
    const probeSet = hasProbes && plan.probes.length ? new Set(plan.probes) : null;
    return sessionOf(plan, log.filter(r => r.d === today && !isDrill(r) && (!(pon && isPlace(r)) || (probeSet && probeSet.has(r.item)))), ppd > 0 || hasProbes);
  }
  // 一道题在交给 sessionOf 的这一批记录里答错满这么多条，就离开队列（不再重问），免得一个阶段只剩它时被一直锁在这一道上。
  // 离开的题照样算进 cleared，但仍在 wrongItems 里（结算不算全对）。「不知道」存下来也是一条答错的记录，照样数。
  const RETRY_MAX = 3;
  function sessionOf(plan, todays, withPlace, opts) {
    const countProbes = !!(opts && opts.countProbes);
    const hasProbes = Array.isArray(plan && plan.probes);
    const probeSet = hasProbes && plan.probes.length ? new Set(plan.probes) : null;
    const seen = new Map();
    todays.forEach((r, idx) => {
      const p = seen.get(r.item) || {cleared: false, lastIdx: -1, wrong: 0};
      p.lastIdx = idx;
      if (r.ok || (probeSet && probeSet.has(r.item))) p.cleared = true;
      else if (++p.wrong >= RETRY_MAX) p.cleared = true;   // 答错满 RETRY_MAX 条：离开队列
      seen.set(r.item, p);
    });
    const phases = plan.phases.map(ph => {
      const fresh = [], retry = []; let cleared = 0;
      for (const it of ph.items) {
        const p = seen.get(it.id);
        if (!p) fresh.push(it); else if (p.cleared) cleared++; else retry.push([p.lastIdx, it]);
      }
      retry.sort((a, b) => a[0] - b[0]);
      return {key: ph.key, name: ph.name, total: ph.items.length, cleared, queue: fresh.concat(retry.map(x => x[1]))};
    });
    const cur = phases.findIndex(p => p.queue.length);
    let combo = 0; for (let i = todays.length - 1; i >= 0 && todays[i].ok; i--) combo++;
    const firstTry = new Map(), firstProbe = probeSet ? new Map() : null;
    for (const r of todays) {
      if (probeSet && probeSet.has(r.item)) {
        if (!firstProbe.has(r.item)) firstProbe.set(r.item, !!r.ok);
        if (countProbes && !firstTry.has(r.item)) firstTry.set(r.item, r.ok);
      } else if (!firstTry.has(r.item)) firstTry.set(r.item, r.ok);
    }
    const firstOk = [...firstTry.values()].filter(Boolean).length;
    const out = {
      phases, cur,
      total: plan.total, cleared: phases.reduce((n, p) => n + p.cleared, 0),
      combo, answered: todays.length, distinct: firstTry.size, firstOk,
      wrongItems: [...firstTry].filter(([, ok]) => !ok).map(([id]) => id),
      done: plan.total > 0 && cur === -1,
    };
    if (withPlace || hasProbes) {
      let placeKnown = 0, placeUnknown = 0;
      if (firstProbe) for (const ok of firstProbe.values()) { if (ok) placeKnown++; else placeUnknown++; }
      out.placeKnown = placeKnown;
      out.placeUnknown = placeUnknown;
    }
    return out;
  }

  // 连续天数：到今天为止（今天还没做就到昨天为止）连续有作答记录的天数。
  function streak(log, today) {
    const days = new Set(log.map(r => r.d));
    let d = days.has(today) ? today : addDays(today, -1), n = 0;
    while (days.has(d)) { n++; d = addDays(d, -1); }
    return n;
  }

  /* ---------- 判分 ---------- */
  // 判分前先统一写法：全角半角、片假名折成平假名、去掉空格和标点。
  const norm = s => String(s).normalize('NFKC').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(STRIP_PUNCT_RE, '');
  // opts.kanjiOk（engine.kanjiOk 开着时页面传）：题目自己的 word 里有汉字，打出这个写法也算对（CYR-81）。不传 opts 时和原来一模一样
  function checkAnswer(item, given, opts) {
    if (item.type === 'choice') return given === item.answer;
    const g = norm(given);
    if (g === '') return false;
    if (item.accept.some(a => norm(a) === g)) return true;
    return !!(opts && opts.kanjiOk && typeof item.word === 'string' && KANJI_RE.test(item.word) && norm(item.word) === g);
  }
  const KANJI_RE = /[㐀-䶿一-鿿豈-﫿々〆]/;
  // 两个开关（CYR-81，2026-12-09 他选的做法）：只认 true，不写就是关
  const nearRetryOn = eng => !!(eng && eng.nearRetry === true);
  const kanjiOkOn = eng => !!(eng && eng.kanjiOk === true);

  /* 差一点：输入题只差清浊音、促音、长音（CYR-81）。
     先照 norm 统一写法；统一后已经对了（含 opts.kanjiOk 的汉字写法）不算差一点。
     否则输入和 accept 里每一个纯假名的写法各自再「折」一次，折完相等才算差一点。折的规则只有三样：
       清浊音：浊音、半浊音折回清音（が→か、ば／ぱ→は、ゔ→う）；
       促音：去掉小的 っ；
       长音：去掉 ー；去掉把前一个假名的母音拉长的那个假名（あ段后的 あ、い段后的 い、う段后的 う、え段后的 い或え、お段后的 う或お；拗音看小假名的段）。
     这三样以外还有别的差别的（多字、少字、别的假名不同），折完不会相等，照旧算答错 */
  const PURE_KANA_RE = /^[ぁ-ゖゝゞー]+$/;   // norm 以后：平假名、ゝゞ、ー
  const DAN = (() => {
    const m = new Map();
    const rows = {a: 'あかさたなはまやらわぁゃゎ', i: 'いきしちにひみりぃ', u: 'うくすつぬふむゆるぅゅ', e: 'えけせてねへめれぇ', o: 'おこそとのほもよろをぉょ'};
    for (const [v, s] of Object.entries(rows)) for (const c of s) m.set(c, v);
    return m;
  })();
  const LONG = {a: 'あ', i: 'い', u: 'う', e: 'いえ', o: 'うお'};
  function foldNear(s) {
    // 浊音、半浊音折清：拆成「清音 + 浊点」再去掉浊点（ゔ 拆开是 う + 浊点）
    const k = s.normalize('NFD').replace(/[゙゚]/g, '').normalize('NFC').replace(/っ/g, '').replace(/ー/g, '');
    let out = '', prev = '';
    for (const c of k) {
      const v = DAN.get(prev);
      if (!(v && LONG[v].includes(c))) out += c;
      prev = c;
    }
    return out;
  }
  function nearMiss(item, given, opts) {
    if (!item || item.type !== 'input' || !Array.isArray(item.accept)) return false;
    const g = norm(given);
    if (g === '' || !PURE_KANA_RE.test(g) || checkAnswer(item, given, opts)) return false;
    const fg = foldNear(g);
    return fg !== '' && item.accept.some(a => { const n = norm(a); return PURE_KANA_RE.test(n) && foldNear(n) === fg; });
  }

  // 固定种子的洗牌：同一道题同一天同一次尝试，选项顺序不变。
  function seededShuffle(arr, seed) {
    let h = 2166136261; for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    const rnd = () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* ---------- 内容 ---------- */
  // 题库的先后：文件头的 order 小的在前，不写当 0；一样大的保持传进来的先后（服务端是按文件名排的）。
  // 用它是因为文件名的先后不等于难易的先后：open-n4 排在 open-n5 前面，可摸底和开知识点都该先 N5。
  function mergePacks(packs) {
    const points = [], items = [], groups = [];
    const ordered = packs.map((p, i) => [p, i]).sort((a, b) => ((+a[0].order || 0) - (+b[0].order || 0)) || (a[1] - b[1])).map(x => x[0]);
    for (const p of ordered) {
      for (const pt of p.points || []) { points.push(Object.assign({pack: p.pack}, pt)); if (!groups.includes(pt.group)) groups.push(pt.group); }
      for (const it of p.items || []) items.push(Object.assign({pack: p.pack}, it));
    }
    return {points, items, groups};
  }

  /* ---------- 学习页的讲解：points[].learn ----------
     他说过讲解「读起来很烧脑」「密密麻麻不知道从哪下手」，所以篇幅在这里卡死：
     「重点」最多两句、「容易搞混」最多三条、背法一句；每一条只许一句话，字数有上限。
     日语写在「」里（页面靠它换日语字体）；不用 → ❌ 这类符号。prov 写每一条出自哪里，页面不显示，必须有。 */
  const LEARN = {whatMax: 2, whatLen: 40, warnMax: 3, warnLen: 55, tipLen: 40, cols: [2, 4]};
  // words（2026-11-15）：这一页讲到的、题库里已有的词（写法照 Core.wordKey 的口径），页面上一个词一行。
  // wordSet 是题库里所有单词题的词（validateContent 给）；不给时只查格式，不查找不找得到
  /* whatShow（2026-12-08，CYR-70）：「重点」只管显示的那一份，一句对一句，⟦p:…⟧ 是句型、⟦e:…⟧ 是解释，不套着写。
     去掉标记要和 what 那一句一字不差。有错就返回错误；页面拿它判断，写坏了照没有这个字段画 */
  function whatShowErrs(l) {
    const errs = [], v = l && l.whatShow, what = l && l.what;
    if (v === undefined) return errs;
    if (!Array.isArray(v) || !Array.isArray(what) || v.length !== what.length) return ['whatShow 要和「重点」一样长，一句对一句'];
    v.forEach((s, i) => {
      const n = `whatShow 第 ${i + 1} 句`;
      if (typeof s !== 'string' || !s.trim()) { errs.push(`${n} 是空的`); return; }
      if (/[⟦⟧]/.test(String(what[i]))) errs.push(`「重点」第 ${i + 1} 句里有 ⟦ ⟧，${n} 分不清哪些是标记`);
      const parts = showParts(s, WHAT_RE);
      if (showPlain(s, WHAT_RE) !== what[i]) errs.push(`${n} 去掉标记以后要和「重点」那一句一字不差`);
      if (parts.some(p => p[0] === 'text' && /[⟦⟧]/.test(p[1]))) errs.push(`${n} 里有认不得的 ⟦ ⟧（只认 ⟦p: 句型和 ⟦e: 解释）`);
      let open = false, filled = true;
      for (const p of parts) {
        if (p[0] === 'open') { if (open) errs.push(`${n} 里的标记套着写了`); open = true; filled = false; }
        else if (p[0] === 'close') { if (!open) errs.push(`${n} 里 ⟧ 比 ⟦ 多`); else if (!filled) errs.push(`${n} 里有空的标记`); open = false; }
        else if (p[1].trim()) filled = true;
      }
      if (open) errs.push(`${n} 里 ⟦ 比 ⟧ 多`);
    });
    return errs;
  }
  function checkLearn(pt, pointIds, wordSet) {
    const errs = [], l = pt.learn, w = `知识点 ${pt.id} 的讲解`;
    const str = v => typeof v === 'string' && v.trim() !== '';
    if (!l || typeof l !== 'object' || Array.isArray(l)) return [`${w}：learn 要是一个对象`];
    // 一条只许一句：句号、问号、叹号最多一个，而且在最后
    const one = (s, name, max) => {
      if (!str(s)) { errs.push(`${w}：${name} 是空的`); return; }
      const ends = (s.match(/[。！？]/g) || []).length;
      if (ends > 1 || !/[。！？]$/.test(s)) errs.push(`${w}：${name} 要是一句话，用句号结尾（「${s}」）`);
      if ([...s].length > max) errs.push(`${w}：${name} 超过 ${max} 个字（${[...s].length}）`);
      if (/[→←❌✕×]|——/.test(s)) errs.push(`${w}：${name} 里有箭头或叉号`);
      if ((s.match(/「/g) || []).length !== (s.match(/」/g) || []).length) errs.push(`${w}：${name} 的「」没配对`);
    };
    const list = (v, name, max, len, need) => {
      if (v === undefined && !need) return [];
      if (!Array.isArray(v) || (need && !v.length)) { errs.push(`${w}：${name} 要是列表`); return []; }
      if (v.length > max) errs.push(`${w}：${name} 最多 ${max} 条（现在 ${v.length}）`);
      v.forEach((s, i) => one(s, `${name}第 ${i + 1} 条`, len));
      return v;
    };
    const what = list(l.what, '「重点」', LEARN.whatMax, LEARN.whatLen, true);
    for (const e of whatShowErrs(l)) errs.push(`${w}：${e}`);
    const warn = list(l.warn, '「容易搞混」', LEARN.warnMax, LEARN.warnLen, false);
    if (l.tip !== undefined) one(l.tip, '背法', LEARN.tipLen);
    const r = l.rule;
    if (r !== undefined) {
      const head = r && r.head;
      if (!Array.isArray(head) || head.length < LEARN.cols[0] || head.length > LEARN.cols[1] || !head.every(str)) errs.push(`${w}：对照表的 head 要有 ${LEARN.cols[0]} 到 ${LEARN.cols[1]} 栏`);
      else if (!Array.isArray(r.rows) || !r.rows.length) errs.push(`${w}：对照表没有 rows`);
      else r.rows.forEach((row, i) => {
        if (!Array.isArray(row) || row.length !== head.length) { errs.push(`${w}：对照表第 ${i + 1} 行的栏数和表头不一样`); return; }
        // 一格是一段中文（日语写在「」里），或者一串日语（列表，每个一组）。一组可以只写日语，也可以写成 [日语, 中文意思]
        const unit = u => str(u) || (Array.isArray(u) && u.length === 2 && u.every(str));
        if (!row.every(c => str(c) || (Array.isArray(c) && c.length && c.every(unit)))) errs.push(`${w}：对照表第 ${i + 1} 行有空格子`);
        if (row.some(c => /[→←❌✕×]/.test([].concat(c).flat().join('')))) errs.push(`${w}：对照表第 ${i + 1} 行有箭头或叉号`);
      });
      // big：哪一栏用大字（一行里最要紧的那一个，比如助词本身），从 0 数
      if (r && r.big !== undefined && !(Array.isArray(head) && Number.isInteger(r.big) && r.big >= 0 && r.big < head.length)) errs.push(`${w}：对照表的 big 要是某一栏的序号`);
      if (r && r.title !== undefined && !str(r.title)) errs.push(`${w}：对照表的 title 是空的`);
    }
    if (l.words !== undefined) {
      if (!Array.isArray(l.words) || !l.words.length || !l.words.every(str)) errs.push(`${w}：words 要是一串词（字符串）`);
      else {
        if (new Set(l.words).size !== l.words.length) errs.push(`${w}：words 里有重复的词`);
        if (wordSet) for (const x of l.words) if (!wordSet.has(x)) errs.push(`${w}：words 里的「${x}」在题库的单词题里找不到`);
      }
    }
    if (l.see !== undefined && (!Array.isArray(l.see) || !l.see.every(id => pointIds.has(id) && id !== pt.id))) errs.push(`${w}：see 里有不存在的知识点`);
    const pv = l.prov;
    if (!pv || typeof pv !== 'object') errs.push(`${w}：缺少 prov（每一条出自哪份笔记哪一段）`);
    else {
      if (!Array.isArray(pv.what) || pv.what.length !== what.length || !pv.what.every(str)) errs.push(`${w}：prov.what 要和「重点」一条对一条`);
      if (warn.length && (!Array.isArray(pv.warn) || pv.warn.length !== warn.length || !pv.warn.every(str))) errs.push(`${w}：prov.warn 要和「容易搞混」一条对一条`);
      if (r !== undefined && !str(pv.rule)) errs.push(`${w}：prov.rule 没写对照表出自哪里`);
      if (l.tip !== undefined && !str(pv.tip)) errs.push(`${w}：prov.tip 没写背法出自哪里`);
    }
    return errs;
  }

  /* ---------- 注音 ----------
     2026-11-15 他要的：读音直接标在汉字上方。这里只管怎么拆，画成 ruby 是页面的事。
     两种写法：解释里原有的「漢字（かな）」（题库里的字不动，显示时才拆）；听力原文另写一份 furi，写成 {漢字|かな}。 */
  const RUBY_RE = /([㐀-鿿々〆ヶぁ-ゟァ-ヿー]*[㐀-鿿々〆ヶ][㐀-鿿々〆ヶぁ-ゟァ-ヿー]*)（([ぁ-ゟァ-ヿー]+)）/g;
  const RUBY_RUN = /[㐀-鿿々〆ヶ]+|[ぁ-ゟァ-ヿー]+/g;
  const isKanji = c => /[㐀-鿿々〆ヶ]/.test(c);
  const toHira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  // 「遅れる」「おくれる」拆成 [['遅','おく'],['れる',null]]：送假名和前面的 お、ご 对得上时，读音只落在汉字上。
  // 对不上，或者哪一段汉字分到的读音比汉字的字数还少（多半是把前面的中文也算进来了），返回 null，页面就原样留着括号
  function rubyParts(base, reading) {
    const runs = String(base).match(RUBY_RUN);
    if (!runs || runs.join('') !== base) return null;
    const m = new RegExp('^' + runs.map(r => (isKanji(r[0]) ? '(.+?)' : toHira(r))).join('') + '$').exec(toHira(String(reading)));
    if (!m) return null;
    const out = []; let k = 1, at = 0;
    for (const r of runs) {
      if (!isKanji(r[0])) { out.push([r, null]); at += r.length; continue; }
      const len = m[k++].length;
      if (len < [...r].length) return null;
      out.push([r, reading.slice(at, at + len)]); at += len;   // 从原来的读音里切，片假名写的读音照原样
    }
    return out;
  }
  // 一段文字拆成普通文字和要注音的词：['上课是 ', [['授業','じゅぎょう']], '，两个词结尾很像。']
  function rubySplit(text) {
    const s = String(text == null ? '' : text), out = []; let last = 0;
    for (const m of s.matchAll(RUBY_RE)) {   // matchAll 自己抄一份正则，不碰共用的那个的位置
      const parts = rubyParts(m[1], m[2]);
      if (!parts) continue;
      if (m.index > last) out.push(s.slice(last, m.index));
      out.push(parts); last = m.index + m[0].length;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  }
  // 听力原文的注音 furi：{漢字|かな}，读音写 # 的是故意不注的（人名这类定不下来的）。去掉读音就是原文
  const FURI_RE = /\{([^{}|]+)\|([^{}|]+)\}/g;
  const furiPlain = s => String(s).replace(FURI_RE, '$1');
  function checkFuri(it) {
    const errs = [], f = it.furi;
    if (typeof f !== 'string' || !f.trim()) return ['furi 要是一句带注音的原文'];
    if (it.skill !== 'listening') errs.push('furi 只用在听力题上');
    if (furiPlain(f) !== it.script) errs.push('furi 去掉读音以后要和 script 一字不差');
    if (/[{}|]/.test(furiPlain(f))) errs.push('furi 里有没配成对的 { | }');
    for (const m of f.matchAll(FURI_RE)) {
      if (m[2] === '#') continue;
      if (!/^[ぁ-ゟァ-ヿー]+$/.test(m[2])) errs.push(`furi 里「${m[1]}」的读音要全是假名`);
      if (!/[㐀-鿿々〆ヶ0-9０-９]/.test(m[1])) errs.push(`furi 里「${m[1]}」不是汉字或数字，不用注音`);
    }
    return errs;
  }
  /* 学习页上显示用的题干、答案、解释（2026-11-15）：qShow、aShow、whyShow，原来的 q、answer、why 一个字不动（出题、判分、配音读的是它们）。
     qShow、aShow 里可以写读音 {漢字|かな}（读音写 # 是故意不注）；qShow、whyShow 里可以写成分 ⟦m:…⟧ 修饰名词的那一串、⟦n:…⟧ 名词、⟦v:…⟧ 动词，可以套着写。
     题干里的空（　）照原样留着，学习页把答案填进去时，空被哪种成分包着，答案就算哪种成分。去掉读音和成分以后，要和原来的字段一字不差 */
  const SHOW_RE = /\{(?<k>[^{}|⟦⟧]+)\|(?<r>[^{}|⟦⟧]+)\}|⟦(?<o>[mnv]):|⟧|（　）/g;
  // 讲解「文法重点」的 whatShow（2026-12-08，CYR-70）：只认 ⟦p:…⟧ 句型、⟦e:…⟧ 解释。和 SHOW_RE 分开，题目的 qShow、whyShow 认的标记不变多
  const WHAT_RE = /⟦(?<o>[pe]):|⟧/g;
  // 拆成一串：['text', 字]、['furi', 漢字, かな]、['open', m|n|v]、['close']、['blank']
  function showParts(s, re = SHOW_RE) {
    const str = String(s == null ? '' : s), out = []; let last = 0;
    for (const m of str.matchAll(re)) {   // matchAll 自己抄一份正则，不碰共用的那个的位置
      if (m.index > last) out.push(['text', str.slice(last, m.index)]);
      const g = m.groups || {};
      if (g.k !== undefined) out.push(['furi', g.k, g.r]);
      else if (g.o) out.push(['open', g.o]);
      else if (m[0] === '⟧') out.push(['close']);
      else out.push(['blank']);
      last = m.index + m[0].length;
    }
    if (last < str.length) out.push(['text', str.slice(last)]);
    return out;
  }
  const showPlain = (s, re) => showParts(s, re).map(p => (p[0] === 'text' ? p[1] : p[0] === 'furi' ? p[1] : p[0] === 'blank' ? '（　）' : '')).join('');
  const SHOW_FIELDS = [['qShow', 'q'], ['aShow', 'answer'], ['whyShow', 'why']];
  function checkShow(it) {
    const errs = [];
    for (const [f, orig] of SHOW_FIELDS) {
      const v = it[f];
      if (v === undefined) continue;
      if (typeof v !== 'string' || !v.trim()) { errs.push(`${f} 要是一句带读音或成分标记的${orig}`); continue; }
      if (/[{}⟦⟧]/.test(String(it[orig]))) errs.push(`${orig} 里有 { } ⟦ ⟧，${f} 分不清哪些是标记`);
      const parts = showParts(v);
      if (showPlain(v) !== it[orig]) errs.push(`${f} 去掉读音和成分以后要和 ${orig} 一字不差`);
      if (parts.some(p => p[0] === 'text' && /[{}|⟦⟧]/.test(p[1]))) errs.push(`${f} 里有没配成对的 { | } 或 ⟦ ⟧`);
      let depth = 0, quote = 0;
      for (const p of parts) {
        if (p[0] === 'open') { depth++; if (f === 'aShow') errs.push('aShow 里不写成分（答案的成分看题干里的空被哪种成分包着）'); }
        else if (p[0] === 'close') { depth--; if (depth < 0) errs.push(`${f} 里 ⟧ 比 ⟦ 多`); }
        else if (p[0] === 'text') for (const c of p[1]) { if (c === '「') quote++; else if (c === '」') quote--; }
        else if (p[0] === 'furi') {
          if (f === 'whyShow') errs.push('whyShow 里不写读音（解释里的读音照旧写成「漢字（かな）」）');
          if (p[2] !== '#' && !/^[ぁ-ゟー]+$/.test(p[2])) errs.push(`${f} 里「${p[1]}」的读音要全是平假名`);
          if (!/[㐀-鿿々〆ヶ0-9０-９]/.test(p[1])) errs.push(`${f} 里「${p[1]}」不是汉字或数字，不用注音`);
          if (f === 'qShow' && it.qz && quote <= 0) errs.push(`题干是中文，读音只能标在「」里的日语上（「${p[1]}」不在「」里）`);
        }
      }
      if (depth > 0) errs.push(`${f} 里 ⟦ 比 ⟧ 多`);
    }
    return errs;
  }

  // 返回错误清单，空数组表示内容没问题。
  function validateContent(packs) {
    const errs = [], pointIds = new Set(), itemIds = new Set();
    const str = v => typeof v === 'string' && v.trim() !== '';
    for (const p of packs) {
      const where = `题库 ${p.pack || '（没有 pack 名）'}`;
      if (!str(p.pack)) errs.push(`${where}：缺少 pack`);
      for (const pt of p.points || []) {
        if (!str(pt.id) || !str(pt.name) || !str(pt.group)) errs.push(`${where}：知识点缺少 id、name 或 group（${JSON.stringify(pt)}）`);
        if (pt.lesson !== undefined && !str(pt.lesson)) errs.push(`${where}：知识点 ${pt.id || ''} 的 lesson 要是非空字符串`);
        if (pointIds.has(pt.id)) errs.push(`${where}：知识点 id 重复 ${pt.id}`);
        pointIds.add(pt.id);
      }
    }
    const wordSet = new Set();   // 题库里所有单词题的词，和 wordGroups 同一个口径
    for (const p of packs) for (const it of p.items || []) if (it && it.skill === 'vocab' && str(wordKey(it))) wordSet.add(wordKey(it));
    for (const p of packs) for (const pt of p.points || []) if (pt.learn !== undefined) errs.push(...checkLearn(pt, pointIds, wordSet));
    for (const p of packs) for (const it of p.items || []) {
      const w = `题目 ${it.id || JSON.stringify(it).slice(0, 40)}`;
      if (!str(it.id)) { errs.push(`${w}：缺少 id`); continue; }
      if (itemIds.has(it.id)) errs.push(`${w}：id 重复`);
      itemIds.add(it.id);
      if (!Array.isArray(it.points) || !it.points.length) errs.push(`${w}：没有挂知识点`);
      else for (const pid of it.points) if (!pointIds.has(pid)) errs.push(`${w}：知识点 ${pid} 不存在`);
      if (!SKILLS.includes(it.skill)) errs.push(`${w}：skill 只能是 ${SKILLS.join(' / ')}`);
      if (!MODES.includes(it.mode)) errs.push(`${w}：mode 只能是 ${MODES.join(' / ')}`);
      if (!TYPES.includes(it.type)) errs.push(`${w}：type 只能是 ${TYPES.join(' / ')}`);
      if (!str(it.q)) errs.push(`${w}：缺少题干 q`);
      // 原文上标了读音的听力题，解释可以空着：逐词的中文解释去掉以后，有的题就没有别的话要说（2026-11-15）
      if (!str(it.why) && !(it.skill === 'listening' && str(it.furi) && it.why === '')) errs.push(`${w}：缺少解释 why`);
      if (it.furi !== undefined) for (const e of checkFuri(it)) errs.push(`${w}：${e}`);
      for (const e of checkShow(it)) errs.push(`${w}：${e}`);
      if (str(it.why)) {   // 解释里的「漢字（かな）」显示时读音会标到汉字上方：对不上的在这里拦下，免得页面上有的标、有的不标
        for (const m of it.why.matchAll(RUBY_RE)) if (!rubyParts(m[1], m[2])) errs.push(`${w}：解释里的「${m[0]}」读音和写法对不上（词前面是中文时要空一格）`);
      }
      if (!str(it.src)) errs.push(`${w}：缺少出处 src`);
      if (!str(it.answer)) errs.push(`${w}：缺少 answer`);
      if (it.type === 'choice') {
        const o = it.options;
        if (!Array.isArray(o) || o.length < 2 || o.length > 4) errs.push(`${w}：选项要 2 到 4 个`);
        else {
          if (new Set(o).size !== o.length) errs.push(`${w}：选项有重复`);
          if (o.filter(x => x === it.answer).length !== 1) errs.push(`${w}：正确答案必须刚好是选项里的一个`);
        }
      }
      if (it.skill === 'listening' && (!str(it.audio) || !str(it.script))) errs.push(`${w}：听力题要有 audio（念出来的文字）和 script（答完后显示的原文）`);
      if (it.type === 'input') {
        if (!Array.isArray(it.accept) || !it.accept.length) errs.push(`${w}：输入题要有 accept`);
        else if (!it.accept.some(a => norm(a) === norm(it.answer))) errs.push(`${w}：answer 不在 accept 里`);
      }
    }
    return errs;
  }

  /* ---------- 对照计划 ----------
     计划只按词汇量算，因为只有词汇量有公开的各级估算数字可以对照。
     plan = {start, baselineWords, milestones: [{name, date, words}]}，words 是累计词汇量。 */
  const LEARNED_AT = 7;   // 一个词的所有题都隔 7 天以上还答对，才算学会

  // 一个词可能有好几道题（读法、意思、听写），按词来数，不按题数。
  // 摸底开着时（state 是带题库重算的），摸底认得的词不算「学会」：起点词汇量本来就假设他认得这些词，再加就重复了。
  // 这时另外给 placed：现在还算认得的词有几个。
  function wordStats(items, state) {
    const words = wordGroups(items), pl = state.place || null;
    let learned = 0, started = 0, placed = 0;
    const good = i => { const s = state.get(i.id); return s && s.interval >= LEARNED_AT; };
    for (const [k, list] of words) {
      if (list.some(i => state.has(i.id))) started++;
      if (pl && pl.pc.probe.has(k) && pl.known(k)) { placed++; continue; }
      if (list.every(good)) learned++;
    }
    return pl ? {collected: words.size, started, learned, placed} : {collected: words.size, started, learned};
  }
  function planPoints(plan) {
    return [{date: plan.start, words: plan.baselineWords}].concat(plan.milestones.map(m => ({date: m.date, words: m.words})));
  }
  // 计划线：各个里程碑之间按直线走。
  function planValue(plan, day) {
    const pts = planPoints(plan);
    if (day <= pts[0].date) return pts[0].words;
    for (let i = 1; i < pts.length; i++) {
      if (day <= pts[i].date) {
        const span = dayDiff(pts[i - 1].date, pts[i].date) || 1;
        return pts[i - 1].words + (pts[i].words - pts[i - 1].words) * dayDiff(pts[i - 1].date, day) / span;
      }
    }
    return pts[pts.length - 1].words;
  }
  // 计划线在哪一天到达这个数。
  function planDayFor(plan, value) {
    const pts = planPoints(plan);
    if (value <= pts[0].words) return pts[0].date;
    for (let i = 1; i < pts.length; i++) {
      if (value <= pts[i].words) {
        const span = dayDiff(pts[i - 1].date, pts[i].date);
        return addDays(pts[i - 1].date, Math.round(span * (value - pts[i - 1].words) / ((pts[i].words - pts[i - 1].words) || 1)));
      }
    }
    return pts[pts.length - 1].date;
  }
  // value 是现在的累计数。days 为正是超前几天，为负是落后几天。
  function planStatus(plan, value, today) {
    const next = plan.milestones.find(m => m.date >= today) || plan.milestones[plan.milestones.length - 1];
    const daysLeft = Math.max(1, dayDiff(today, next.date));
    return {
      target: Math.round(planValue(plan, today)),
      days: dayDiff(today, planDayFor(plan, value)),
      next, daysLeft,
      gap: Math.max(0, next.words - value),
      perDay: Math.max(0, next.words - value) / daysLeft,
    };
  }

  // 页面上「对照计划」要用的全部数字。w 是 wordStats 的结果。
  // 学会要一周才能确认，所以拿七天前的计划数来比；开始后的头七天不判。
  // enoughUntil：题库里现有的词，按计划能用到哪一天；poolShort 表示已经不够用了。
  function planReport(plan, w, today) {
    const collected = plan.baselineWords + w.collected, learned = plan.baselineWords + w.learned;
    const lagDay = addDays(today, -LEARNED_AT);
    const st = planStatus(plan, learned, today);
    const enoughUntil = planDayFor(plan, collected);
    return {
      collected, learned, targetToday: st.target,
      days: lagDay < plan.start ? 0 : dayDiff(lagDay, planDayFor(plan, learned)),
      warmup: lagDay < plan.start,
      enoughUntil, poolShort: enoughUntil < today,
      next: st.next, daysLeft: st.daysLeft, gap: st.gap, perDay: st.perDay,
    };
  }

  /* ---------- 学习引擎 ----------
     弱项、反复答错的题、各种统计只读日志，不改任何东西。
     会改变他第二天做到什么题的，都放在 cfg.engine 里，默认全关；不给 cfg.engine 时 buildPlan 和以前一模一样：
       engine.weak       true：按弱项排先后（复习超过上限时先保弱项；文法和听力的新题先开弱的知识点）
       engine.lessons    本周课堂：[{points: [知识点 id], from: 'YYYY-MM-DD', until: 'YYYY-MM-DD'}]，期内这些知识点优先
       engine.drill      加练记录怎么算：'stats'（默认，只计入统计）或 'schedule'（当成正式复习），见 drillMode
       engine.drillSize  加练一组几题，默认 10
       engine.firstGap   1 以上的整数：第一次见就答对的题隔这么多天再来（不写是明天），见 firstGapOf
       engine.oneWord    true：今天的课表里同一个词只出一道单词题，见 oneWordOn 和 buildPlan
       engine.newFirst   1 以上的整数：有复习题时先出这么多道新题合成 first「新的」（单词、文法、听力轮流取），再复习，再出剩下的新题，见 newFirstOf 和 buildPlan
       engine.placePerDay 1 以上的整数（摸底开着时）：新单词自身名额不够时用未摸词的摸底题补缺口，每天最多这么多道，排成 place「摸底」，见 placePerDayOf 和 buildPlan
       engine.rescueFirst 1 以上的整数：有复习题时按「拖了几天 ÷ 间隔」取前 K 道作 rescue「快忘的」，再出摸底和新题，其余复习作 review「拖久的」（盖过 newFirst），见 rescueFirstOf 和 buildPlan
       engine.pointCap   1 以上的整数：今天课表里的文法复习，同一个知识点最多出这么多道，见 pointCapOf 和 buildPlan
       engine.clinic     1 以上的整数：当天正式作答答错满这么多条且有顽固题时开启错题诊所，见 clinicOf 和 clinicState
       engine.wordGap    1 以上的整数：同一个词的别的单词题前几天第一次就答对了，间隔 3 以上的单词复习今天先不出（隔不到这么多天、也隔不到它自己的间隔），见 wordGapOf 和 buildPlan
       engine.knownLast  true：有复习题时课表分三段：不熟的复习（rescue「快忘的」）→ 摸底和新题 → 熟的复习（lapses 0、间隔 >= 7，review「拖久的」），先分再按上限截；盖过 rescueFirst、newFirst，见 knownLastOn 和 buildPlan
       engine.lateCredit true：单词题隔得比间隔久（g 天）还答对时，按 g 升一档（nextInterval(g)，改重放），见 lateCreditOn 和 stepOne
       engine.skipStep   true：没答错过（lapses 0）的单词题答对时，在算好的新间隔上再跳一档，跳完超过 35 天就不跳（改重放），见 skipStepOn 和 stepOne */
  const HALF_LIFE = 14;               // 14 天前的作答，分量减半
  const FRESH_WEIGHT = 0.5;           // 第一次见就答错，多半是还没学，分量减半
  const LAPSE_COST = 1.3;             // 答对过又答错，比一般的错更说明没记牢
  const SOFT_COST = 0.3;              // 答对了但明显偏慢，或听力要重播、放慢
  const PRIOR = 2;                    // 作答少的知识点往他的整体水平拉，拉的分量相当于 2 次作答
  const MIN_ANSWERS = 5, MIN_REPEAT = 3;   // 至少答过 5 次、其中 3 次是往日见过的题，才看得出来
  const WEAK = 0.35, WATCH = 0.2;     // 分数到这两条线，算弱项、要留意
  const MS_AWAY = 120000;             // 一题超过两分钟多半是走开了，不拿来判快慢
  const MS_CAP = 60000;               // 算每天用时，一题最多算一分钟
  const MIN_SPEED = 8, SPEED_KEEP = 200;   // 同类题至少有 8 次答对的用时才判快慢；常态只看最近 200 次
  const WINDOWS = [7, 30, Infinity];

  // 把日志从头过一遍。每道题每天的第一次正式作答记成一条「事件」，带上当时的情况：
  //   fresh 这题第一次见；lapse 上一次（往日的第一次作答）答对、这次答错；wasDue 当时已经到期。
  // 当天的重做不算事件（刚看过答案）；加练也不算（是练习不是测验，不该把分数洗好）。
  // lastDay 给了的话，这一天之后的记录不看。
  // items 和 peng 给了、而且 peng.placement 开着时，按摸底的规则重算；摸底的记录不算事件，但记作这题见过（之后的复习不当第一次见）。
  // 第一次答对隔几天（firstGap）、晚来答对多升几档（lateCredit）跟着 peng 走：weakness、leeches、加练的底子给 eng 传的是 null（只为了加练记录不进排程），
  // peng 才是真的开关。这样 wasDue（留存用）和 replay 是同一个口径。
  function scan(log, eng, lastDay, items, peng) {
    const sched = drillMode(eng) === 'schedule', st = new Map(), last = new Map(), events = [], pr = placeRun(items, peng), fg = firstGapOf(peng), vr = vocabRulesOf(peng, items);
    for (const r of log) {
      if (lastDay && r.d > lastDay) continue;
      const s0 = st.get(r.item), wasDue = !!(s0 && s0.due && s0.due <= r.d);
      step(st, r, sched, pr, fg, vr);
      if (isDrill(r)) continue;
      const h = last.get(r.item);
      if (h && h.d === r.d) continue;
      if (pr && isPlace(r)) { last.set(r.item, {d: r.d, ok: !!r.ok}); continue; }
      events.push({r, d: r.d, item: r.item, ok: !!r.ok, fresh: !h, lapse: !!(h && h.ok && !r.ok), wasDue});
      last.set(r.item, {d: r.d, ok: !!r.ok});
    }
    return {events, state: st};
  }

  /* 快慢：和他自己同类题（技能、模式、题型都一样）答对时的常态比 */
  const goodMs = ms => typeof ms === 'number' && ms > 0 && ms <= MS_AWAY;
  const kindOf = it => `${it.skill}/${it.mode}/${it.type}`;
  function median(a) { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function speedNorms(events, byId) {
    const pool = new Map();
    for (const e of events) {
      const it = byId.get(e.item);
      if (!it || !e.ok || !goodMs(e.r.ms)) continue;
      const k = kindOf(it); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(e.r.ms);
    }
    const out = new Map();
    for (const [k, a] of pool) if (a.length >= MIN_SPEED) out.set(k, median(a.slice(-SPEED_KEEP)));
    return out;
  }
  // 明显偏慢：超过常态的两倍，而且至少多 3 秒。不知道常态、或者用时不可信时返回 null（不知道）。
  function slowness(norms, it, ms) {
    const m = norms.get(kindOf(it));
    if (m == null || !goodMs(ms)) return null;
    return ms > Math.max(2 * m, m + 3000);
  }
  // 听力要帮忙：听了三遍以上（自动播放也算一遍），或者用过慢速。旧记录没有这两个字段，返回 null（不知道，不是 0）。
  function needHelp(it, r) {
    if (it.skill !== 'listening' || typeof r.plays !== 'number') return null;
    return r.plays >= 3 || (typeof r.slow === 'number' && r.slow >= 1);
  }

  /* 弱项评分。每次作答按「出了多少问题」记一个数：答错 1，答对过又答错 1.3，答对但偏慢或听力要帮忙 0.3，其余 0。
     近的分量大（离他最后一次练习每远 14 天减半；停练的日子不算，免得停久了弱的和稳的都被拉成一样），
     第一次见的题分量减半；再往他的整体水平拉一点，免得两三次作答就定论。
     分数到 0.35 算弱项，0.2 算要留意。作答太少（不到 5 次，或往日见过的题不到 3 次）一律「还看不出来」。
     返回每个知识点一项，弱的排前面，看不出来的排最后：
       {id, status: 'weak'|'watch'|'solid'|'unknown', score, n, wrong, repeat, lapses, slow, slowOf, help, helpOf,
        lastDay, idle, reason（一句中文原因）, parts（原因拆开的几段）}
     n、wrong 等都按「每题每天第一次正式作答」数，同一天的重做和加练不算。 */
  // eng 给了而且摸底开着时，摸底的作答不算（不算弱项，也不算答题速度的常态）。
  function weakness(items, log, today, eng) { return weaknessOf(items, scan(log, null, today, items, eng).events, today); }
  // 拿已经过完一遍的事件算（加练的底子里和难题共用同一遍 scan）
  function weaknessOf(items, events, today) {
    const byId = new Map(items.map(i => [i.id, i]));
    const norms = speedNorms(events, byId);
    const win = () => ({n: 0, wrong: 0, lapses: 0, slow: 0, slowOf: 0, help: 0, helpOf: 0, recog: [0, 0], prod: [0, 0]});
    const acc = new Map();
    for (const it of items) for (const pid of it.points) if (!acc.has(pid)) acc.set(pid, {id: pid, w: 0, t: 0, n: 0, repeat: 0, lastDay: null, win: WINDOWS.map(win)});
    let gw = 0, gt = 0, ref = null;
    for (const e of events) if (!ref || e.d > ref) ref = e.d;   // 最后一次练习的日子
    const now = dayNo(today), refNo = ref ? dayNo(ref) : now;
    for (const e of events) {
      const it = byId.get(e.item); if (!it) continue;   // 题库里已经没有的题
      const dn = dayNo(e.d), age = now - dn;            // 原因里的「近 7 天」按真正的今天算
      const w = Math.pow(0.5, (refNo - dn) / HALF_LIFE) * (e.fresh ? FRESH_WEIGHT : 1);
      const slow = e.ok ? slowness(norms, it, e.r.ms) : null, help = needHelp(it, e.r);
      const cost = !e.ok ? (e.lapse ? LAPSE_COST : 1) : (slow || help ? SOFT_COST : 0);
      gw += w; gt += w * cost;
      for (const pid of it.points) {
        const a = acc.get(pid);
        a.w += w; a.t += w * cost; a.n++; if (!e.fresh) a.repeat++;
        if (!a.lastDay || e.d > a.lastDay) a.lastDay = e.d;
        WINDOWS.forEach((lim, i) => {
          if (age >= lim) return;
          const x = a.win[i];
          x.n++; if (!e.ok) x.wrong++; if (e.lapse) x.lapses++;
          if (slow !== null) { x.slowOf++; if (slow) x.slow++; }
          if (help !== null) { x.helpOf++; if (help) x.help++; }
          const m = it.mode === 'prod' ? x.prod : x.recog; m[0]++; if (!e.ok) m[1]++;
        });
      }
    }
    const mean = gw ? gt / gw : WATCH;
    const out = [...acc.values()].map(a => {
      const score = Math.min(1, (a.t + PRIOR * mean) / (a.w + PRIOR));
      const known = a.n >= MIN_ANSWERS && a.repeat >= MIN_REPEAT;
      const status = !known ? 'unknown' : score >= WEAK ? 'weak' : score >= WATCH ? 'watch' : 'solid';
      const idle = a.lastDay ? dayDiff(a.lastDay, today) : null;
      const parts = reasonParts(a, known, idle), all = a.win[2];
      return {id: a.id, status, score, n: a.n, wrong: all.wrong, repeat: a.repeat, lapses: all.lapses,
              slow: all.slow, slowOf: all.slowOf, help: all.help, helpOf: all.helpOf, lastDay: a.lastDay, idle, reason: parts.join('，'), parts};
    });
    out.sort((x, y) => (x.status === 'unknown') - (y.status === 'unknown') || (x.status === 'unknown' ? 0 : y.score - x.score));
    return out;
  }
  // 原因：近 7 天够 5 次就说近 7 天，不够说近 30 天，再不够说一共。
  function reasonParts(a, known, idle) {
    if (!a.n) return ['还没练过'];
    if (!known) return [a.n < MIN_ANSWERS ? `才答了 ${a.n} 次，还看不出来` : `复习只答过 ${a.repeat} 次，还看不出来`];
    const i = a.win.findIndex(x => x.n >= MIN_ANSWERS), x = a.win[i], label = ['近 7 天', '近 30 天', '一共'][i];
    const parts = [x.wrong ? `${label} ${x.n} 次里错 ${x.wrong} 次` : `${label} ${x.n} 次全对`];
    if (x.lapses >= 2) parts.push(`有 ${x.lapses} 次是答对过又错`);
    const [rn, rw] = x.recog, [pn, pw] = x.prod;
    if (rn >= 3 && pn >= 3 && pw / pn >= rw / rn + 0.25) parts.push('错的多在写得出的题');
    else if (rn >= 3 && pn >= 3 && rw / rn >= pw / pn + 0.25) parts.push('错的多在看得懂的题');
    if (x.slowOf >= 4 && x.slow * 10 >= x.slowOf * 4) parts.push(`答对的 ${x.slowOf} 次里 ${x.slow} 次明显偏慢`);
    if (x.helpOf >= 3 && x.help * 10 >= x.helpOf * 4) parts.push(`听力 ${x.helpOf} 次里 ${x.help} 次要重播或放慢`);
    if (idle >= 14) parts.push(`已经 ${idle} 天没练`);
    return parts;
  }

  // 本周课堂里今天还在有效期内的知识点。until 没写就按 from 起算一周；两个都没写的不算，免得忘了关。
  function activeLessons(eng, today) {
    const set = new Set(), list = eng && Array.isArray(eng.lessons) ? eng.lessons : [];
    for (const l of list) {
      if (!l || !Array.isArray(l.points)) continue;
      const until = l.until || (l.from ? addDays(l.from, 6) : null);
      if (!until || today > until || (l.from && today < l.from)) continue;
      for (const p of l.points) set.add(p);
    }
    return set;
  }
  // 弱项和本周课堂对排课的影响。只看今天之前的记录，所以同一天里课表不变。
  // 页面每答一题都重排一次课表，而今天之前的记录一天里不会变，所以弱项分记在「今天开始时」那一份底子上（startOf）。
  function weakBefore(items, log, today, eng) {
    const b = startOf(items, log, today, eng);
    if (!b.weak) b.weak = weakness(items, b.prefix, today, eng);
    return b.weak;
  }
  function priorities(items, log, today, eng) {
    if (!eng) return null;
    const lesson = activeLessons(eng, today), score = new Map();
    if (eng.weak) for (const w of weakBefore(items, log, today, eng)) if (w.status !== 'unknown') score.set(w.id, w.score);
    if (!lesson.size && !score.size) return null;
    // 分数每比「要留意」那条线高 0.1，到期日就当早一天，最多 6 天；本周课堂的再早 3 天。
    const days = pid => (lesson.has(pid) ? 3 : 0) + (score.has(pid) ? Math.max(0, Math.min(6, Math.round((score.get(pid) - WATCH) * 10))) : 0);
    return {
      shift: it => Math.max(...it.points.map(days)),
      // 新题先开哪些知识点：本周课堂的最先；文法和听力里偏弱的接着开，越弱越先；其余照原来的先后。
      // 单词的知识点是按出处分的（一份笔记一个），弱说明那些词难记，不代表该多出同一份笔记的新词，所以单词只看课堂。
      rank: skill => (pid, group) => {
        if (group.some(i => i.points.some(p => lesson.has(p)))) return [0];
        const s = score.get(pid);
        if (skill !== 'vocab' && s !== undefined && s >= WATCH) return [1, -s];
        return [2];
      },
    };
  }

  /* 加练：只练弱项的额外一组题。返回的形状和 buildPlan 一样（一个 key 为 drill 的阶段），另有 note（挑不出题时的说明）。
     挑的是做过的题里：反复答错的、今天第一次就答错的、弱项和要留意的知识点里的；按知识点轮流排，不扎堆。
     今天到期还没做的题不挑，留给正式课表，免得先在加练里看过答案。
     前 3 天加练里第一次就答对的题往后排，答错的往前排，所以连着几天加练不会总是同一组。
     挑题只看今天加练以前的记录，所以做到一半刷新还是同一组。opts.round 是今天第几组（从 0 起），opts.size 一组几题。
     页面存记录时要加 drill: 1；进度用 drillState。 */
  /* 自选练习（2026-11-13 主界面搬进正式页面时加的）：就是按他选的范围和技能来的加练，给 opts.scope 或 opts.skill 时走这条路。
       opts.scope   'weak' 弱项（和上面的加练同一套挑法）、'all' 学过的所有题、'week' 本周课堂（engine.lessons 里正在生效的知识点）
       opts.skill   'vocab' | 'grammar' | 'listening'，只出这一种
     和上面的加练一样只出学过的题、今天到期还没做的不出、作答记 drill: 1。不同的是：今天已经加练过的题不再挑，
     所以连着做几组、或者先做了加练再来自选，每一组都是新的一组，进度从 0 起（drillState 按今天的加练记录数进度）。
     这一组的阶段按技能命名（key 是技能），页面拿它上阶段的颜色。opts.size 可以是 Infinity，用来数这个范围里一共有几题。
     两个都不给时和原来的加练一模一样。
     opts.ids（2026-11-14 学习页的「练这 N 题」加的）：只出这几道题（id 的数组或 Set）。范围当作「全部」，口径和自选练习一样：
     只出学过的、今天没到期的、今天没加练过的；没做过的题不出（出了会改变他每天的新题）。可以和 skill 一起给。 */
  const SKILL_NAME = {vocab: '单词', grammar: '文法', listening: '听力'};
  // 加练挑题的底子：只和记录、题库、今天、开关有关，和这一组要的是哪个范围、哪种技能、第几组无关。
  // 回主界面时连着挑好几组（自选的几个范围、加练的几组），共用一份；今天的加练记录不进底子，所以做加练时也不用重算。
  // 记住的东西只读：buildDrill 只查不改。
  let drillMemo = null;
  function drillBase(items, log, today, eng) {
    const base = log.filter(r => r.d <= today && !(isDrill(r) && r.d === today));
    const key = memoKey(items, base, today, eng);
    if (drillMemo && sameKey(drillMemo.key, key)) return drillMemo.val;
    const st = replay(base, undefined, eng, items), pon = !!st.place;   // 摸底开着时，摸底的作答不算弱项、难题和「今天答错」
    const events = scan(base, null, today, items, eng).events;          // 弱项和难题用同一遍
    const weak = new Map(); for (const w of weaknessOf(items, events, today)) if (w.status === 'weak' || w.status === 'watch') weak.set(w.id, w.score);
    const hard = new Set(leechesOf(items, events, null).map(x => x.id));
    const wrongToday = new Set(), seen = new Set(), drilled = new Map();
    for (const r of base) {
      if (r.d === today && !isDrill(r) && !(pon && isPlace(r)) && !seen.has(r.item)) { seen.add(r.item); if (!r.ok) wrongToday.add(r.item); }
      if (isDrill(r) && r.d < today) { const x = drilled.get(r.item); if (!x || x.d !== r.d) drilled.set(r.item, {d: r.d, ok: !!r.ok}); }
    }
    const val = {st, weak, hard, wrongToday, drilled};
    drillMemo = {key, val};
    return val;
  }
  function buildDrill(items, log, today, cfg, opts) {
    const o = opts || {}, eng = (cfg && cfg.engine) || null;
    const ids = o.ids === undefined ? null : new Set(o.ids);
    const custom = o.scope !== undefined || o.skill !== undefined || !!ids, scope = ids ? 'all' : o.scope || 'weak';
    const size = Math.max(1, o.size || (eng && eng.drillSize) || 10), round = Math.max(0, o.round || 0);
    const {st, weak, hard, wrongToday, drilled} = drillBase(items, log, today, eng), drilledToday = new Set();
    const held = st.place && st.place.wait;   // probeWait 开着时还在等的摸底题：哪一种加练都不出（加练、自选、练这 N 题）
    if (custom) for (const r of log) if (r.d === today && isDrill(r)) drilledToday.add(r.item);
    const lesson = custom && scope === 'week' ? activeLessons(eng, today) : null;
    const cand = [];
    for (const it of items) {
      if (custom && ((ids && !ids.has(it.id)) || (o.skill && it.skill !== o.skill) || drilledToday.has(it.id) || (lesson && !it.points.some(p => lesson.has(p))))) continue;
      const s = st.get(it.id); if (!s || s.due <= today || (held && held.has(it.id))) continue;
      const pw = Math.max(-1, ...it.points.map(p => (weak.has(p) ? weak.get(p) : -1)));
      const dr = drilled.get(it.id), recent = dr && dayDiff(dr.d, today) <= 3;
      const pri = (hard.has(it.id) ? 3 : 0) + (wrongToday.has(it.id) ? 2 : 0) + (pw >= 0 ? 1 + pw : 0);
      // 弱项只挑有理由练的题；全部、本周课堂把学过的都放进来，有理由的排前面
      if (pri || (custom && scope !== 'weak')) cand.push({it, pri: pri + (recent && !dr.ok ? 1 : 0), rest: recent && dr.ok ? 1 : 0, lapses: s.lapses});
    }
    cand.sort((a, b) => a.rest - b.rest || b.pri - a.pri || b.lapses - a.lapses);
    const ordered = focusOrder(cand.map(c => c.it), Infinity);
    let pick = ordered;
    if (ordered.length > size) {
      const start = (round * size) % ordered.length;
      pick = ordered.slice(start, start + size);
      if (pick.length < size) pick = pick.concat(ordered.slice(0, size - pick.length));
    }
    // 这一组的阶段：给了技能、或者给了题目而挑出来的都是同一种技能，按技能命名；不然叫加练
    const one = ids && !o.skill && pick.length && pick.every(it => it.skill === pick[0].skill) ? pick[0].skill : null;
    const phase = custom && o.skill ? {key: o.skill, name: SKILL_NAME[o.skill] || '加练'} : one && SKILL_NAME[one] ? {key: one, name: SKILL_NAME[one]} : {key: 'drill', name: '加练'};
    return {
      phases: pick.length ? [Object.assign(phase, {items: pick})] : [], total: pick.length, moreNew: 0,
      note: pick.length ? '' : '还没有看得出来的弱项，也没有反复答错的题', points: [...weak.keys()],
    };
  }

  /* 估时间：每题大约几秒，连同看反馈的时间。按他 11-12、11-13 两天连着做题时相邻两条记录的间隔算的（96 个间隔）：
     单词 11.8、文法 13.0、听力 17.7 秒（主界面样张里定的）。主界面「大约几分钟」、自选练习的题数换时间都用这一处。 */
  const SEC = {vocab: 12, grammar: 13, listening: 18};
  const secOf = skill => SEC[skill] || 13;
  function minutesOf(n, skill) { return Math.max(1, Math.round(n * secOf(skill) / 60)); }       // 这么多题大约几分钟
  function itemsIn(min, skill) { return Math.max(1, Math.round(min * 60 / secOf(skill))); }      // 这么多分钟大约几题
  function minutesFor(list) { return Math.max(1, Math.round(list.reduce((a, it) => a + secOf(it.skill), 0) / 60)); }   // 几种题混在一起
  function drillState(drill, log, today) { return sessionOf(drill, log.filter(r => r.d === today && isDrill(r))); }

  /* ---------- 专注范围（2026-12-05）：按课、级别、分组或单个知识点挑一组题 ----------
     不看 engine.focusPick 开关，只有页面的入口看。
     四档先后：
       1. 今天到期的复习（上次答错的、难题、弱项排前，其次到期日早的、lapses 多的）-> 普通作答（不带 drill/place）
       2. 学过、今天没到期、答错过的（lapses > 0、难题名单或历史上答错过；难题、弱项、lapses、错次、间隔短的排前）-> drill: 1
       3. 没学过的新题，按题库先后 -> 普通作答；摸底开着且这个词没摸过底时只出它的摸底题 -> place: 1，其余题这一组不出
       4. 学过、今天没到期、没错过的（弱项、间隔短的排前），凑数用 -> drill: 1
     不出的：今天已经答过的题（不管正式、加练还是摸底）；probeWait 开着时还在等的摸底题（due === null 或 due > today）；
     摸底认得的词带 covered 的题；没摸过底的词的非摸底题。
     截取：四档排成一列，取前 N 道（或按分钟数），再按 SKILLS（vocab、grammar、listening）分阶段，阶段内保持档的先后。 */
  const LEVEL_ORDER = ['N5', 'N4', 'N3', 'N2', 'N1'];
  // 列出可供勾选的课、级别、分组（和分组里的知识点）。只讲不出题的知识点（items 里一道题都没有的，比如 k-date）不列。
  function focusCatalog(points, items) {
    const has = new Set();
    for (const it of items || []) for (const pid of it.points || []) has.add(pid);
    const lessons = [], lessonBy = new Map();
    const levels = [], levelBy = new Map();
    const groups = [], groupBy = new Map();
    const pointIds = [];
    for (const pt of points || []) {
      if (!has.has(pt.id)) continue;
      pointIds.push(pt.id);
      if (typeof pt.lesson === 'string' && pt.lesson.trim()) {
        const ls = pt.lesson.trim();
        let o = lessonBy.get(ls);
        if (!o) { o = {name: ls, points: []}; lessonBy.set(ls, o); lessons.push(o); }
        o.points.push(pt.id);
      }
      if (typeof pt.level === 'string' && pt.level.trim()) {
        const lv = pt.level.trim();
        let o = levelBy.get(lv);
        if (!o) { o = {name: lv, points: []}; levelBy.set(lv, o); levels.push(o); }
        o.points.push(pt.id);
      }
      const gp = pt.group || '其他';
      let g = groupBy.get(gp);
      if (!g) { g = {name: gp, points: []}; groupBy.set(gp, g); groups.push(g); }
      g.points.push({id: pt.id, name: pt.name, level: pt.level || '', lesson: pt.lesson || ''});
    }
    const lvRank = name => { const i = LEVEL_ORDER.indexOf(name); return i >= 0 ? i : LEVEL_ORDER.length; };
    levels.sort((a, b) => lvRank(a.name) - lvRank(b.name));
    return {lessons, levels, groups, pointIds};
  }
  let focusMemo = null;
  // 不出的：未摸底词的非摸底题、covered、当天已答、等待中的摸底题。摸底认得的词，其余题在专注里可以提前出，是故意的：他明确勾了这个范围。
  function focusBase(items, log, today, eng) {
    const base = log.filter(r => r.d <= today);
    const key = memoKey(items, base, today, eng);
    if (focusMemo && sameKey(focusMemo.key, key)) return focusMemo.val;
    const st = replay(base, undefined, eng, items), pl = st.place || null;
    const held = pl && pl.wait ? pl.wait : null, hidden = pl && pl.hidden ? pl.hidden : null;
    const answeredToday = new Set(), wrongs = new Map();
    for (const r of base) {
      if (r.d === today) answeredToday.add(r.item);
      if (!r.ok) wrongs.set(r.item, (wrongs.get(r.item) || 0) + 1);
    }
    const events = scan(base, null, today, items, eng).events;
    const weakMap = new Map();
    for (const w of weaknessOf(items, events, today)) {
      if (w.status === 'weak' || w.status === 'watch') weakMap.set(w.id, {rank: w.status === 'weak' ? 2 : 1, score: w.score});
    }
    const hard = new Set(leechesOf(items, events, null).map(x => x.id));
    const lastEvOk = new Map();
    for (const e of events) lastEvOk.set(e.item, e.ok);
    const t1 = [], t2 = [], t3 = [], t4 = [];
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      if (answeredToday.has(it.id)) continue;
      if (hidden && hidden.has(it.id)) continue;
      const s = st.get(it.id);
      if (held && held.has(it.id) && !(s && s.due && s.due <= today)) continue;
      const w = pl ? pl.pc.word.get(it.id) : undefined;
      const unprobed = !!(pl && w !== undefined && !pl.words.has(w));
      if (unprobed && !pl.pc.probeIds.has(it.id)) continue;
      let wRank = 0, wScore = -1;
      for (const pid of it.points) {
        const wm = weakMap.get(pid);
        if (wm && (wm.rank > wRank || (wm.rank === wRank && wm.score > wScore))) { wRank = wm.rank; wScore = wm.score; }
      }
      const isHard = hard.has(it.id) ? 1 : 0, wr = wrongs.get(it.id) || 0;
      if (!s) {
        t3.push({it, tier: 3, kind: unprobed ? 'place' : 'normal', idx});
      } else if (s.due && s.due <= today) {
        const lastWrong = (s.interval === 0 || lastEvOk.get(it.id) === false) ? 1 : 0;
        t1.push({it, tier: 1, kind: 'normal', lastWrong, isHard, wRank, wScore, due: s.due, lapses: s.lapses, idx});
      } else {
        if (s.lapses > 0 || isHard || wr > 0) {
          t2.push({it, tier: 2, kind: 'drill', isHard, wRank, wScore, lapses: s.lapses, wrongs: wr, interval: s.interval, idx});
        } else {
          t4.push({it, tier: 4, kind: 'drill', wRank, wScore, interval: s.interval, idx});
        }
      }
    }
    t1.sort((a, b) => b.lastWrong - a.lastWrong || b.isHard - a.isHard || b.wRank - a.wRank || b.wScore - a.wScore || cmpStr(a.due, b.due) || b.lapses - a.lapses || a.idx - b.idx);
    t2.sort((a, b) => b.isHard - a.isHard || b.wRank - a.wRank || b.wScore - a.wScore || b.lapses - a.lapses || b.wrongs - a.wrongs || a.interval - b.interval || a.idx - b.idx);
    t4.sort((a, b) => b.wRank - a.wRank || b.wScore - a.wScore || a.interval - b.interval || a.idx - b.idx);
    const val = {list: t1.concat(t2, t3, t4)};
    focusMemo = {key, val};
    return val;
  }
  function buildFocus(items, log, today, cfg, opts) {
    const o = opts || {}, eng = (cfg && cfg.engine) || null;
    const pts = o.points ? new Set(o.points) : null;
    if (!pts || !pts.size) return {phases: [], total: 0, kinds: {}, tiers: [0, 0, 0, 0], avail: 0, availTiers: [0, 0, 0, 0], probes: [], short: false};
    const {list} = focusBase(items, log, today, eng);
    const cand = list.filter(x => x.it.points.some(p => pts.has(p)));
    // avail、availTiers、tiers 仅供测试与排错，不供页面展示。
    const availTiers = [0, 0, 0, 0];
    for (const x of cand) availTiers[x.tier - 1]++;
    let picked, short = false;
    if (typeof o.minutes === 'number' && Number.isFinite(o.minutes) && o.minutes > 0) {
      const budget = o.minutes * 60;
      let sec = 0; picked = [];
      for (const x of cand) {
        const s = secOf(x.it.skill);
        if (picked.length && sec + s > budget) break;
        picked.push(x); sec += s;
      }
      const totalSec = cand.reduce((a, x) => a + secOf(x.it.skill), 0);
      short = totalSec < budget;
    } else {
      const size = o.size === undefined ? Math.max(1, (eng && eng.drillSize) || 10) : Math.max(0, o.size);
      picked = cand.slice(0, size);
      short = Number.isFinite(size) && cand.length < size;
    }
    const kinds = {}, probes = [], tiers = [0, 0, 0, 0];
    for (const x of picked) {
      kinds[x.it.id] = x.kind;
      tiers[x.tier - 1]++;
      if (x.kind === 'place') probes.push(x.it.id);
    }
    const phases = SKILLS.map(k => ({key: k, name: SKILL_NAME[k], items: picked.filter(x => x.it.skill === k).map(x => x.it)})).filter(p => p.items.length);
    return {phases, total: picked.length, kinds, tiers, avail: cand.length, availTiers, probes, short};
  }
  // 专注一组做到哪里：这一组里可以混着普通、加练（drill: 1）和摸底（place: 1）三种记录；
  // 摸底题只问一次（答过就算过，不重问），其余答错排到本阶段队尾，同一道题当天答错满 3 条（RETRY_MAX）也离开队列；所有题都计入这一组的 distinct / firstOk / wrongItems。
  function focusState(group, log, today) {
    const inGroup = new Set();
    for (const ph of (group && group.phases) || []) for (const it of ph.items) inGroup.add(it.id);
    const probeSet = new Set(Array.isArray(group && group.probes) ? group.probes : []);
    const todays = log.filter(r => r.d === today && inGroup.has(r.item));
    return sessionOf(group || {phases: [], total: 0, probes: []}, todays, true, {countProbes: true});
  }

  /* 反复答错的题：答对过又答错至少 3 次；或者往日第一次作答错了至少 3 次、而且错的占四成以上。
     （门槛定在 3 次：一道平时九成能答对的题，一个月里碰巧忘两次并不少见，2 次会把正常的题也列进来。）
     最近连续 3 天第一次就答对，算已经记住，默认不列（opts.all 时也列，带 recovered: true，排在最后）。只找出来，不动排程。
     返回 [{id, item, n, misses, lapses, lastDay, recovered, recent: 最近 5 次 [{d, ok, ans}], common: 最常答错成什么 {ans, n} 或 null}]，
     答对又错多的排前面。都按每天第一次正式作答数。 */
  // eng 给了而且摸底开着时，摸底的作答不算。
  function leeches(items, log, today, opts, eng) { return leechesOf(items, scan(log, null, today, items, eng).events, opts); }
  function leechesOf(items, events, opts) {
    const byId = new Map(items.map(i => [i.id, i]));
    const per = new Map();
    for (const e of events) {
      const it = byId.get(e.item); if (!it) continue;
      let p = per.get(e.item);
      if (!p) per.set(e.item, p = {id: e.item, item: it, n: 0, misses: 0, lapses: 0, run: 0, lastDay: null, recent: [], wrongs: new Map()});
      p.n++; p.lastDay = e.d;
      if (e.lapse) p.lapses++;
      if (e.ok) p.run++;
      else {
        p.run = 0; p.misses++;
        if (typeof e.r.ans === 'string' && e.r.ans.trim()) {
          const k = norm(e.r.ans), w = p.wrongs.get(k) || {ans: e.r.ans, n: 0};
          w.n++; w.ans = e.r.ans; p.wrongs.set(k, w);
        }
      }
      p.recent.push({d: e.d, ok: e.ok, ans: typeof e.r.ans === 'string' ? e.r.ans : null});
      if (p.recent.length > 5) p.recent.shift();
    }
    const out = [];
    for (const p of per.values()) {
      if (!(p.lapses >= 3 || (p.misses >= 3 && p.misses * 5 >= p.n * 2))) continue;
      const recovered = p.run >= 3;
      if (recovered && !(opts && opts.all)) continue;
      let common = null;
      for (const w of p.wrongs.values()) if (w.n >= 2 && (!common || w.n > common.n)) common = {ans: w.ans, n: w.n};
      out.push({id: p.id, item: p.item, n: p.n, misses: p.misses, lapses: p.lapses, lastDay: p.lastDay, recovered, recent: p.recent, common});
    }
    out.sort((a, b) => a.recovered - b.recovered || b.lapses - a.lapses || b.misses - a.misses || cmpStr(b.lastDay, a.lastDay));
    return out;
  }

  /* 错题诊所（2026-12-05）：当天正式作答答错满 N 条（engine.clinic）且此刻仍有未做过的顽固题时开启。
     读的是全部记录（统计口径，先过 tidyLog 排好先后，不看 pick）；不加新字段，不另存状态，不动排程。
     返回 {n, wrongs, open, openedAt, items, kinds}：
       n        开关值，关着是 0
       wrongs   今天日期等于 today、ok 为假、不带 drill、不带 place 的记录条数（同一题错两次算两次）
       openedAt 按 tidyLog 整理后的先后，今天第 n 条这种记录的 t；不到 n 条或开关关着时是 null
       items    此刻 leeches（不含已记住的）按先后，去掉今天在 openedAt 当时及以后有过任何一条记录的题
       open     n > 0 && wrongs >= n && items.length > 0
       kinds    给 items 里每道题定记法（与 focusBase 同口径）：今天到期且今天没答过的记 'normal'，其余记 'drill'，不会有 'place' */
  function clinicState(items, log, today, cfg) {
    const eng = (cfg && cfg.engine) || null, n = clinicOf(eng);
    const clean = tidyLog(log, {today}).log;
    let wrongs = 0, openedAt = null;
    for (const r of clean) {
      if (r.d === today && !r.ok && !isDrill(r) && !isPlace(r)) {
        wrongs++;
        if (n > 0 && wrongs === n) openedAt = r.t;
      }
    }
    if (!n || openedAt === null) return {n, wrongs, open: false, openedAt: null, items: [], kinds: {}};
    const doneAfter = new Set(), answeredToday = new Set();
    for (const r of clean) {
      if (r.d === today) {
        answeredToday.add(r.item);
        if (r.t >= openedAt) doneAfter.add(r.item);
      }
    }
    const pool = Array.isArray(items) ? items : [];
    const list = leeches(pool, clean, today, null, eng).map(x => x.item).filter(it => !doneAfter.has(it.id));
    const kinds = {};
    if (list.length) {
      const st = replay(clean, undefined, eng, pool);
      for (const it of list) {
        const s = st.get(it.id);
        kinds[it.id] = !answeredToday.has(it.id) && (!s || (s.due && s.due <= today)) ? 'normal' : 'drill';
      }
    }
    return {n, wrongs, open: list.length > 0, openedAt, items: list, kinds};
  }

  // 这一条作答要不要出「隐藏关卡」的横幅：before、after 是存这一条之前、之后的 clinicState。
  // 只在今天正式答错数刚到 N 的那一下出（之前不到 N、之后开着）；之前已经到了 N（诊所做完又冒出顽固题、或者到 N 时还没有顽固题），只出入口不出横幅
  function clinicBanner(before, after) { return !!(before && after && !before.open && before.wrongs < after.n && after.open); }

  /* 留存：到期复习时，当天第一次作答就答对的比例。分技能（vocab、grammar、listening）和合计 all，
     各有近 7 天 d7、近 30 天 d30：{n, ok, rate}，没有到期复习时 rate 是 null。没到期就提前做的、新题、加练都不算。 */
  function retention(items, log, today, eng) {
    const byId = new Map(items.map(i => [i.id, i]));
    const blank = () => ({d7: {n: 0, ok: 0, rate: null}, d30: {n: 0, ok: 0, rate: null}});
    const out = {all: blank()}; for (const k of SKILLS) out[k] = blank();
    for (const e of scan(log, eng, today, items, eng).events) {
      const it = byId.get(e.item); if (!it || !e.wasDue || !out[it.skill]) continue;
      const age = dayDiff(e.d, today);
      for (const [key, lim] of [['d7', 7], ['d30', 30]]) {
        if (age >= lim) continue;
        for (const k of [it.skill, 'all']) { const x = out[k][key]; x.n++; if (e.ok) x.ok++; }
      }
    }
    for (const k in out) for (const key of ['d7', 'd30']) { const x = out[k][key]; x.rate = x.n ? x.ok / x.n : null; }
    return out;
  }

  // 未来几天（默认 14 天）每天有多少题到期，只算题库里有的题，不管复习上限。
  // 返回 {today: 今天还没做的到期题（包括拖下来的）, days: [{d, n}]，从明天起}。
  function forecast(items, log, today, days, eng) {
    const n = days || 14, st = replay(log.filter(r => r.d <= today), undefined, eng, items);
    const out = Array.from({length: n}, (_, i) => ({d: addDays(today, i + 1), n: 0}));
    let now = 0;
    for (const it of items) {
      const s = st.get(it.id); if (!s || !s.due) continue;
      if (s.due <= today) now++;
      else { const k = dayDiff(today, s.due); if (k <= n) out[k - 1].n++; }
    }
    return {today: now, days: out};
  }

  // 每天的量，按日期排：{d, answers 作答次数, drill 其中加练, ms 用时（每题最多算一分钟）, untimed 没记用时的条数,
  //   fresh 新学几题, review 复习几题（往日见过的题）, distinct 正式做了几题, firstOk 其中第一次就答对的}。
  // eng 给了而且摸底开着时，摸底的作答只进 answers、用时和 place（其中摸底几次），不算新学，也不算正式做了几题；
  // 那道题之后的作答也不当新学。
  function dailyStats(log, eng) {
    const days = new Map(), first = new Map(), pon = placeOn(eng);
    for (const r of log) {
      let D = days.get(r.d);
      if (!D) days.set(r.d, D = {d: r.d, answers: 0, drill: 0, place: 0, ms: 0, untimed: 0, fresh: new Set(), review: new Set(), done: new Set(), firstOk: 0});
      D.answers++;
      if (typeof r.ms === 'number' && r.ms >= 0) D.ms += Math.min(r.ms, MS_CAP); else D.untimed++;
      if (isDrill(r)) { D.drill++; continue; }
      if (pon && isPlace(r)) { D.place++; if (!first.has(r.item)) first.set(r.item, r.d); continue; }
      if (!first.has(r.item)) { first.set(r.item, r.d); D.fresh.add(r.item); }
      else if (first.get(r.item) < r.d) D.review.add(r.item);
      if (!D.done.has(r.item)) { D.done.add(r.item); if (r.ok) D.firstOk++; }
    }
    return [...days.values()].sort((a, b) => cmpStr(a.d, b.d)).map(D => Object.assign({
      d: D.d, answers: D.answers, drill: D.drill, ms: D.ms, untimed: D.untimed,
      fresh: D.fresh.size, review: D.review.size, distinct: D.done.size, firstOk: D.firstOk,
    }, pon ? {place: D.place} : {}));
  }

  /* 进步读数：给「看得见的进步」那一页用的全部数字（2026-11-28 从 tools/progress_stats.mjs 搬进来的，口径以那个脚本为准）。
     items 是 mergePacks 出来的题；log 是已经过了 tidyLog 的全部记录（和 dailyStats、streak 一样，这里不再整理，也不看 pick）；
     today 是 YYYY-MM-DD，只看参数，不读时钟。纯函数：不改传进来的 items、log，同样的输入给同样的输出。
     可选 opts（都不给时和开关全关、没丢记录一样）：
       engine：cfg.engine。加练记不记进排程、摸底、firstGap 都会影响重放和每日统计，要和页面、脚本用同一份配置。
       dropped：整理记录时丢掉的条数 {bad, dup, future}。log 已经整理过，这里看不到，由调用方给；不给就是 0。
     返回：meta（今天、第一天、记录条数、来了几天、丢掉的、题库里没有的题）、current（连续天数、学会的词）、
     thisWeek（近 7 天）、days（从第一天到今天，没来的天也有一格）、weeks（自然周，周一起）、
     comebacks（翻盘的题）、words（词的四步、摸底认得）、grammar（文法各等级的知识点）、longestRecall（隔得最久还记得的 5 次）。 */
  function progress(items, log, today, opts) {
    const eng = (opts && opts.engine) || null;
    const dropped = Object.assign({bad: 0, dup: 0, future: 0}, (opts && opts.dropped) || {});
    const itemById = new Map(items.map(i => [i.id, i]));
    const state = replay(log, undefined, eng, items);
    const weekdayOf = d => { const [y, m, dd] = parts(d); return new Date(y, m - 1, dd).getDay(); }; // 0=日..6=六
    const mondayOf = d => { const w = weekdayOf(d); return addDays(d, w === 0 ? -6 : 1 - w); };
    const displayQ = it => {
      if (!it) return '';
      if (it.skill === 'listening' && it.script) return it.script;
      return String(it.q || '');
    };

    // 1. 每天（从第一条记录那天到 today，没来的天也有一格）
    const dailyMap = new Map(dailyStats(log, eng).map(x => [x.d, x]));
    const firstDay = log.length ? log[0].d : today;
    const spanDays = Math.max(0, dayDiff(firstDay, today));
    const days = [];
    for (let i = 0; i <= spanDays; i++) {
      const d = addDays(firstDay, i);
      const x = dailyMap.get(d);
      if (!x) {
        days.push({
          d, came: false, answers: 0, fresh: 0, review: 0,
          distinct: 0, firstOk: 0, firstOkRate: null, ms: 0, minutes: 0,
        });
      } else {
        days.push({
          d, came: true, answers: x.answers, fresh: x.fresh, review: x.review,
          distinct: x.distinct, firstOk: x.firstOk,
          firstOkRate: x.distinct ? Math.round(1000 * x.firstOk / x.distinct) / 1000 : null,
          ms: x.ms, minutes: Math.round(x.ms / 60000),
        });
      }
    }

    // 2. 翻盘的题：首次作答（当天第一次）答错，后来隔至少 1 天再出现时当天第一次就答对；每题按最早翻盘那一天计一次
    const firstPerDayByItem = new Map();
    for (const r of log) {
      let dm = firstPerDayByItem.get(r.item);
      if (!dm) firstPerDayByItem.set(r.item, dm = new Map());
      if (!dm.has(r.d)) dm.set(r.d, r);
    }
    const allComebacks = [];
    let cbFromPlace = 0, cbFromDrill = 0;
    for (const [id, dm] of firstPerDayByItem) {
      const ds = [...dm.keys()].sort();
      if (ds.length < 2) continue;
      const f0 = dm.get(ds[0]);
      if (f0.ok) continue;
      for (let i = 1; i < ds.length; i++) {
        const fi = dm.get(ds[i]);
        if (fi.ok && dayDiff(ds[0], ds[i]) >= 1) {
          const it = itemById.get(id);
          if (isPlace(f0)) cbFromPlace++;
          if (isDrill(f0) || isDrill(fi)) cbFromDrill++;
          allComebacks.push({
            item: id,
            q: it ? displayQ(it) : id,
            answer: it ? String(it.answer || '') : '',
            skill: it ? it.skill : '',
            wrongDay: ds[0],
            rightDay: ds[i],
            gap: dayDiff(ds[0], ds[i]),
            rightT: fi.t,
          });
          break;
        }
      }
    }
    allComebacks.sort((a, b) => b.rightDay.localeCompare(a.rightDay) || b.rightT - a.rightT);

    // 按自然周（周一起）汇总每周来了几天、新学多少、翻盘多少
    const weekMap = new Map();
    for (const day of days) {
      const wk = mondayOf(day.d);
      let w = weekMap.get(wk);
      if (!w) weekMap.set(wk, w = { weekStart: wk, from: day.d, to: day.d, came: 0, answers: 0, fresh: 0, comebacks: 0, minutes: 0 });
      w.to = day.d;
      if (day.came) w.came++;
      w.answers += day.answers;
      w.fresh += day.fresh;
      w.minutes += day.minutes;
    }
    for (const cb of allComebacks) {
      const wk = mondayOf(cb.rightDay);
      const w = weekMap.get(wk);
      if (w) w.comebacks++;
    }
    const weeks = [...weekMap.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));

    // 近 7 天（today-6 到 today，与 coach.mjs「这一周」口径一致）
    const week7From = addDays(today, -6);
    const last7Days = [];
    const dayByDate = new Map(days.map(x => [x.d, x]));
    for (let i = 0; i < 7; i++) {
      const d = addDays(week7From, i);
      const x = dayByDate.get(d);
      last7Days.push({
        d, weekday: weekdayOf(d),
        came: x ? x.came : false,
        fresh: x ? x.fresh : 0,
        answers: x ? x.answers : 0,
      });
    }
    const thisWeekComebacks = allComebacks.filter(cb => cb.rightDay >= week7From && cb.rightDay <= today);
    const todayRow = dayByDate.get(today) || { d: today, came: false, answers: 0, fresh: 0, review: 0, distinct: 0, firstOk: 0, firstOkRate: null, ms: 0, minutes: 0 };

    // 3. 词的进度（全按实际隔了几天还答对算，严格嵌套：见过 ⊇ 隔天 ⊇ 隔三天以上 ⊇ 隔一周以上；摸底认得单独记）
    const ws = wordStats(items, state);
    const wg = wordGroups(items);
    const itemToWord = new Map();
    for (const [k, list] of wg) for (const it of list) itemToWord.set(it.id, k);
    const lastDayByItem = new Map();
    const seenWords = new Set();
    const retained1dWords = new Set();
    const retained3dWords = new Set();
    const retained7dWords = new Set();
    const longestCandidates = [];
    for (const r of log) {
      const wk = itemToWord.get(r.item);
      if (wk) seenWords.add(wk);
      const prev = lastDayByItem.get(r.item);
      if (prev && r.ok) {
        const gap = dayDiff(prev, r.d);
        if (gap >= 1) {
          const it = itemById.get(r.item);
          longestCandidates.push({
            item: r.item,
            q: it ? displayQ(it) : r.item,
            answer: it ? String(it.answer || '') : '',
            prevDay: prev,
            day: r.d,
            gap,
            t: r.t,
          });
          if (wk) {
            retained1dWords.add(wk);
            if (gap >= 3) retained3dWords.add(wk);
            if (gap >= 7) retained7dWords.add(wk);
          }
        }
      }
      lastDayByItem.set(r.item, r.d);
    }

    // 4. 文法：各等级的知识点各几个。pointStats 要一份知识点表，这里按文法题引用的知识点现取（只要 id；
    //    等级和见过几道都是从 items 和 state 算出来的，和把整份 points 传进去一样）
    const grammarIds = new Set();
    for (const it of items) if (it.skill === 'grammar') for (const pid of it.points) grammarIds.add(pid);
    const ps = pointStats([...grammarIds].map(id => ({id})), items, state, today);
    const byLevel = { 1: 0, 2: 0, 3: 0, 4: 0 };
    let grammarSeen = 0, grammarUnseen = 0;
    for (const pid of grammarIds) {
      const o = ps.get(pid);
      byLevel[o.level] = (byLevel[o.level] || 0) + 1;
      if (o.seen > 0) grammarSeen++; else grammarUnseen++;
    }

    // 5. 隔得最久还记得的：答对作答中离上次作答隔最久的 5 次（按每道题取其最长一次，避免同题占多行）
    longestCandidates.sort((a, b) => b.gap - a.gap || b.day.localeCompare(a.day) || b.t - a.t);
    const seenLong = new Set(), longestRecall = [];
    for (const x of longestCandidates) {
      if (seenLong.has(x.item)) continue;
      seenLong.add(x.item);
      longestRecall.push({ item: x.item, q: x.q, answer: x.answer, prevDay: x.prevDay, day: x.day, gap: x.gap });
      if (longestRecall.length >= 5) break;
    }

    return {
      meta: {
        today,
        firstDay,
        totalRecords: log.length,
        activeDays: days.filter(x => x.came).length,
        dropped: { bad: dropped.bad, dup: dropped.dup, future: dropped.future },
        unknownItems: [...new Set(log.filter(r => !itemById.has(r.item)).map(r => r.item))].length,
      },
      current: {
        streak: streak(log, today),
        learnedWords: ws.learned,
      },
      thisWeek: {
        from: week7From,
        to: today,
        todayFresh: todayRow.fresh,
        cameDays: last7Days.filter(x => x.came).length,
        days: last7Days,
        comebacks: thisWeekComebacks.length,
      },
      days,
      weeks,
      comebacks: {
        total: allComebacks.length,
        fromPlace: cbFromPlace,
        fromDrill: cbFromDrill,
        byWeek: weeks.map(w => ({ weekStart: w.weekStart, from: w.from, to: w.to, count: w.comebacks })),
        recent: allComebacks.slice(0, 8).map(({ rightT, ...rest }) => rest),
      },
      words: {
        collected: ws.collected,
        seen: seenWords.size,
        retained1d: retained1dWords.size,
        retained3d: retained3dWords.size,
        retained7d: retained7dWords.size,
        placed: ws.placed || 0,
        learned: ws.learned,
      },
      grammar: {
        total: grammarIds.size,
        seen: grammarSeen,
        unseen: grammarUnseen,
        byLevel: [1, 2, 3, 4].map(lv => ({ level: lv, count: byLevel[lv] })),
      },
      longestRecall,
    };
  }

  /* 摸底的一组：还没摸过底的词的摸底题，按题库里的先后，一组 engine.placeSize 道（默认 40）。
     按「今天开始时还没摸过的」切组，当前组是第一组还没做完的，所以做到一半刷新还是同一组；一天里可以连做几组。
     每道题只问一次，答错不重问。不占每天的新题名额。摸底关着时返回空的一组。
     返回的形状和 buildPlan 一样（一个 key 为 place 的阶段），另有 left：现在还有几个词没摸过底。
     页面存记录时要加 place: 1；进度用 placeState。 */
  function buildPlacement(items, log, today, cfg) {
    const eng = (cfg && cfg.engine) || null, pc = placeCtx(items, eng);
    if (!pc) return {phases: [], total: 0, moreNew: 0, left: 0};
    const size = Math.max(1, Math.floor(eng.placeSize) || 40);
    const before = new Set(), now = new Set();
    for (const r of log) { if (r.d < today) before.add(r.item); if (r.d <= today) now.add(r.item); }
    const base = items.filter(i => pc.probeIds.has(i.id) && !before.has(i.id));
    let group = [];
    for (let k = 0; k < base.length; k += size) {
      const chunk = base.slice(k, k + size);
      if (chunk.some(i => !now.has(i.id))) { group = chunk; break; }
    }
    let left = 0; for (const id of pc.probeIds) if (!now.has(id)) left++;
    const todo = group.filter(i => !now.has(i.id)).length;
    return {phases: group.length ? [{key: 'place', name: '摸底', items: group}] : [], total: group.length, moreNew: left - todo, left};
  }
  // 摸底这一组做到哪里：答过就算过（不重问）；known 认得几个、unknown 不认得几个。形状和 sessionState 一样。
  function placeState(group, log, today) {
    const todays = log.filter(r => r.d === today && isPlace(r)), first = new Map();
    for (const r of todays) if (!first.has(r.item)) first.set(r.item, !!r.ok);
    const list = group.phases.length ? group.phases[0].items : [];
    const queue = list.filter(i => !first.has(i.id));
    let known = 0, unknown = 0;
    for (const i of list) if (first.has(i.id)) { if (first.get(i.id)) known++; else unknown++; }
    let combo = 0; for (let i = todays.length - 1; i >= 0 && todays[i].ok; i--) combo++;
    const phases = group.phases.map(ph => ({key: ph.key, name: ph.name, total: ph.items.length, cleared: known + unknown, queue}));
    return {
      phases, cur: queue.length ? 0 : -1, total: group.total, cleared: known + unknown, combo,
      answered: known + unknown, distinct: known + unknown, firstOk: known, known, unknown,
      wrongItems: list.filter(i => first.get(i.id) === false).map(i => i.id),
      done: group.total > 0 && !queue.length,
    };
  }
  /* 摸底的总账：有摸底题的词 words 个，摸过 probed 个（其中摸底认得 known、不认得 unknown；
     认得后来又答错的 lost；摸底题是当普通题做的 other），还剩 left 个没摸。摸底关着时是 null。 */
  function placementStats(items, log, eng) {
    if (!placeCtx(items, eng)) return null;
    const pl = replay(log, undefined, eng, items).place;
    let known = 0, unknown = 0, lost = 0, other = 0;
    for (const ws of pl.words.values()) {
      if (!ws.first.place) other++;
      else if (ws.first.ok) { known++; if (ws.failed) lost++; }
      else unknown++;
    }
    return {words: pl.pc.probe.size, probed: pl.words.size, known, unknown, lost, other, left: pl.pc.probe.size - pl.words.size};
  }

  /* 学习时长的估算（CYR-69 第一阶段，2026-12-13）：只从现有作答记录推算，不加字段，不存状态，不读时钟，不动排程。
     log 是原始作答数组（这里自己先过 tidyLog(log, {today})，用 .log，不看 pick）；today 是本地 YYYY-MM-DD。
     口径：以记录的 d 为日，按整理后的先后，同一天相邻两条作答的 t 相差 0 到 STUDY_GAP 毫秒（两头都算）才把这段差累加；
       每天第一条、跨日、超过两分钟的都不算，也不另加记录里的 ms。这段时间归后一条：place === 1 记摸底，
       其次 drill === 1 记加练（含部分自选），其余记其他练习（旧记录分不出课表和自选）。都是估算，不是精确的来源。
     返回 {todayMs, weekMs, days, weeks}：
       days：截止今天的近 7 天，从旧到新，每项 {d, totalMs, placeMs, drillMs, otherMs}，totalMs 是三类之和
       weeks：本周和前三个自然周（周一起），从旧到新，每项 {start, totalMs}，start 是那周的周一；本周只算到今天
       todayMs 是今天的 totalMs，weekMs 是本周（周一到今天）的 totalMs
     today 不是合法日期时返回 {todayMs: 0, weekMs: 0, days: [], weeks: []}。不改传进来的数组和对象。 */
  const STUDY_GAP = 120000;
  function studyTime(log, today) {
    if (!isDay(today)) return {todayMs: 0, weekMs: 0, days: [], weeks: []};
    const clean = tidyLog(log, {today}).log;
    const perDay = new Map();   // d → {placeMs, drillMs, otherMs}
    for (let i = 1; i < clean.length; i++) {
      const a = clean[i - 1], b = clean[i];
      if (a.d !== b.d) continue;
      const gap = b.t - a.t;
      if (!(gap >= 0 && gap <= STUDY_GAP)) continue;
      let x = perDay.get(b.d);
      if (!x) perDay.set(b.d, x = {placeMs: 0, drillMs: 0, otherMs: 0});
      if (b.place === 1) x.placeMs += gap;
      else if (b.drill === 1) x.drillMs += gap;
      else x.otherMs += gap;
    }
    const dayRow = d => {
      const x = perDay.get(d) || {placeMs: 0, drillMs: 0, otherMs: 0};
      return {d, totalMs: x.placeMs + x.drillMs + x.otherMs, placeMs: x.placeMs, drillMs: x.drillMs, otherMs: x.otherMs};
    };
    const days = [];
    for (let i = 6; i >= 0; i--) days.push(dayRow(addDays(today, -i)));
    const [y, m, dd] = parts(today), wd = new Date(y, m - 1, dd).getDay();   // 0=日..6=六
    const monday = addDays(today, wd === 0 ? -6 : 1 - wd);
    const weeks = [];
    for (let k = 3; k >= 0; k--) {
      const start = addDays(monday, -7 * k);
      let totalMs = 0;
      for (let i = 0; i < 7; i++) {
        const d = addDays(start, i);
        if (d > today) break;
        totalMs += dayRow(d).totalMs;
      }
      weeks.push({start, totalMs});
    }
    return {todayMs: days[6].totalMs, weekMs: weeks[3].totalMs, days, weeks};
  }

  const ENGINE = {HALF_LIFE, FRESH_WEIGHT, LAPSE_COST, SOFT_COST, PRIOR, MIN_ANSWERS, MIN_REPEAT, WEAK, WATCH, MS_AWAY, MS_CAP, MIN_SPEED};

  return {LEARNED_AT, wordStats, wordKey, wordGroups, planValue, planDayFor, planStatus, planReport, rubyParts, rubySplit, furiPlain, showParts, showPlain, whatShowErrs, whatParts: s => showParts(s, WHAT_RE),
          tidyLog, pickLog, INTERVALS, MATURE, LEVELS, localDay, addDays, dayDiff, nextInterval, replay, itemMastery, levelOf, levelProgress,
          pointStats, focusOrder, buildPlan, sessionState, RETRY_MAX, streak, norm, checkAnswer, nearMiss, foldNear, nearRetryOn, kanjiOkOn, seededShuffle, mergePacks, validateContent, checkLearn, LEARN,
          FORMS, FORM_KEYS, conj, makeConjTable, checkConj, normalizeConjAnswer, KANA, KANA_CELLS, pickKana, checkKana, ENGINE, isDrill, drillMode, weakness, activeLessons, buildDrill, drillState, leeches, retention, forecast, dailyStats, progress,
          isPlace, placeOn, placeRelearnOn, placePerDayOf, placeGap, buildPlacement, placeState, placementStats,
          newFirstOf, rescueFirstOf, pointCapOf, lateCreditOn, skipStepOn, wordGapOf, knownLastOn, clinicOf, clinicState, clinicBanner, focusPickOn, focusCatalog, buildFocus, focusState, SEC, minutesOf, itemsIn, minutesFor, STUDY_GAP, studyTime};
});
