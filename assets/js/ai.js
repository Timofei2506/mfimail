/* ==========================================================================
   MfiSerli AI — оболочка ИИ (клиент), v3

   • линейка моделей MfiSerli 1.0: Lite / Flash (бесплатно), Pro / Giga (тариф Pro); выбор модели,
     переключатель размышлений и режим рисунка — чипами в поле ввода; тариф и лимиты — в меню модели;
   • провайдеры наружу не показываются: ни имён, ни ключей, ни количества;
   • ответ приходит потоком (SSE, /api/ai/chat): действия агента — отдельными блоками
     («Файлы», «Размышления»), затем текст; команды в блоках ```terminal выполняются в браузерной
     песочнице (виртуальная ФС: ./files — файлы беседы); блоки ```image — карточки изображений;
   • директория файлов беседы — панель справа (на узком экране — выезжает);
   • проекты: несколько бесед на одну тему, группы в списке слева;
   • поле ввода: пока беседы нет — по центру (hero), после первого сообщения плавно переезжает вниз (FLIP);
     вокруг поля — анимированный градиент;
   • файлы: скрепка, перетаскивание, вставка из буфера; длинная вставка сама становится .txt;
   • беседы и проекты хранятся в браузере (localStorage): закрепление, архив, переименование, экспорт .md.
   ========================================================================== */
(function () {
  'use strict';

  var STORE = 'mfiserli.ai.v1';
  var MAX_CONVS = 60;
  var MAX_MSGS = 200;
  var HIST = 20;
  var FILE_MAX = 5 * 1024 * 1024;
  var PASTE_MIN = 1200;        /* символов — длиннее: вставка становится .txt */
  var PASTE_LINES = 60;
  var FALLBACK = [
    { id: 'lite',  name: 'MfiSerli 1.0 Lite',  short: 'Lite',  tagline: 'Быстро и легко',            desc: 'Короткие ответы, переписка, простые вопросы',       speed: 4, depth: 1, reasoning: false, supportsReasoning: false, locked: false, free: true },
    { id: 'flash', name: 'MfiSerli 1.0 Flash', short: 'Flash', tagline: 'Баланс скорости и качества', desc: 'Повседневные задачи: тексты, код, разбор',        speed: 3, depth: 2, reasoning: false, supportsReasoning: false, locked: false, free: true },
    { id: 'pro',   name: 'MfiSerli 1.0 Pro',   short: 'Pro',   tagline: 'Сложные задачи',            desc: 'Анализ, планирование, рассуждения по шагам',       speed: 2, depth: 3, reasoning: true,  supportsReasoning: true,  locked: true,  free: false },
    { id: 'giga',  name: 'MfiSerli 1.0 Giga',  short: 'Giga',  tagline: 'Максимальная глубина',      desc: 'Самые сложные задачи, длинные цепочки рассуждений', speed: 1, depth: 4, reasoning: true,  supportsReasoning: true,  locked: true,  free: false },
  ];
  var LIMITS_DEFAULT = { prompt: 12000, files: 8, fileMb: 5, quotaMb: 30, ttlDays: 7, rpm: 40 };

  var I = {
    dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none"><path d="M9 4h6l-1 6 3.5 3v1.5H13V20l-1 1-1-1v-5.5H6.5V13L10 10z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    archive: '<svg viewBox="0 0 24 24" fill="none"><path d="M3 5h18v4H3zM5 9v9a1 1 0 001 1h12a1 1 0 001-1V9M10 13h4" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    pencil: '<svg viewBox="0 0 24 24" fill="none"><path d="M4 20l4-1 10.5-10.5a1.8 1.8 0 00-2.5-2.5L5.5 16.5z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 4v11m0 0l-4-4m4 4l4-4M4 19h16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    eraser: '<svg viewBox="0 0 24 24" fill="none"><path d="M4 15l8-9 7 6-6 7H8zM9 20h11" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5h9.4l.8-12.5M10 11v5M14 11v5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none"><rect x="5" y="11" width="14" height="9" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M8 11V8a4 4 0 018 0v3" stroke="currentColor" stroke-width="1.8"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none"><path d="M7 3h7l5 5v13H7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M14 3v5h5M10 13h5M10 17h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    img: '<svg viewBox="0 0 24 24" fill="none"><rect x="4" y="5" width="16" height="14" rx="2" stroke="currentColor" stroke-width="1.6"/><circle cx="9" cy="10" r="1.5" stroke="currentColor" stroke-width="1.4"/><path d="M4 17l5-5 4 4 2-2 5 5" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    code: '<svg viewBox="0 0 24 24" fill="none"><path d="M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    sheet: '<svg viewBox="0 0 24 24" fill="none"><rect x="4" y="4" width="16" height="16" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="M4 10h16M4 15h16M10 4v16" stroke="currentColor" stroke-width="1.4"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9" stroke="currentColor" stroke-width="1.4"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    chev: '<svg class="chev" viewBox="0 0 24 24" fill="none"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none"><path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    term: '<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="M7 9l3 3-3 3M12 15h5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    err: '<svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none"><rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M5 15V5a1 1 0 011-1h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    regen: '<svg viewBox="0 0 24 24" fill="none"><path d="M20 12a8 8 0 11-2.3-5.6M20 4v4h-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    proj: '<svg viewBox="0 0 24 24" fill="none"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24" fill="none"><path d="M4 7h3l10 10h3M4 17h3l3-3M14 7h6M17 4l3 3-3 3M17 14l3 3-3 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    plug: '<svg viewBox="0 0 24 24" fill="none"><path d="M9 3v6M15 3v6M6 9h12v3a6 6 0 01-6 6 6 6 0 01-6-6zM12 18v3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    branch: '<svg viewBox="0 0 24 24" fill="none"><circle cx="7" cy="6" r="2.2" stroke="currentColor" stroke-width="1.7"/><circle cx="7" cy="18" r="2.2" stroke="currentColor" stroke-width="1.7"/><circle cx="17" cy="8" r="2.2" stroke="currentColor" stroke-width="1.7"/><path d="M7 8.2v7.6M9.2 8.6c4 .4 5.6 1.6 5.6 4.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none"><path d="M13 3L5 14h6l-1 7 8-11h-6z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  };

  function $(id) { return document.getElementById(id); }
  var el = {
    gate: $('loginGate'), shell: $('aiShell'), side: $('aiSide'), thread: $('thread'),
    convList: $('convList'), search: $('convSearch'), newBtn: $('newBtn'), projBtn: $('projBtn'), tabs: $('convTabs'), tabAll: $('tabAll'), tabArch: $('tabArch'),
    demoBadge: $('demoBadge'), sidePlan: $('sidePlan'),
    accountBtn: $('accountBtn'), accountMenu: $('accountMenu'), menuName: $('menuName'), menuAlias: $('menuAlias'), logout: $('logoutBtn'),
    backBtn: $('backBtn'), title: $('convTitle'), meta: $('convMeta'), moreBtn: $('moreBtn'), dirBtn: $('dirBtn'), dirBtnN: $('dirBtnN'),
    aiDir: $('aiDir'), dirCount: $('dirCount'), dirSize: $('dirSize'), dirAdd: $('dirAdd'), dirClose: $('dirClose'), dirList: $('dirList'), dirBackdrop: $('dirBackdrop'),
    storeDot: $('storeDot'), storeName: $('storeName'), storeQuota: $('storeQuota'), storeBarWrap: $('storeBarWrap'), storeBar: $('storeBar'), storeNote: $('storeNote'), sbBtn: $('sbBtn'),
    sbModal: $('sbModal'), sbForm: $('sbForm'), menuStorage: $('menuStorage'), menuStorageState: $('menuStorageState'), sbUrl: $('sbUrl'), sbKey: $('sbKey'), sbBucket: $('sbBucket'), sbMsg: $('sbMsg'), sbSave: $('sbSave'), sbOff: $('sbOff'),
    scroll: $('scroll'), empty: $('emptyState'), heroBox: $('heroBox'), composerWrap: $('composerWrap'), sugg: $('sugg'), msgs: $('msgs'),
    composer: $('composer'), input: $('textInput'), sendBtn: $('sendBtn'), attachBtn: $('attachBtn'), fileInput: $('fileInput'), fileChips: $('fileChips'),
    modelBtn: $('modelBtn'), modelShort: $('modelShort'), modelMenu: $('modelMenu'), reasonBtn: $('reasonBtn'), imageBtn: $('imageBtn'),
    connBtn: $('connBtn'), connCount: $('connCount'), connModal: $('connModal'), connBody: $('connBody'), connClose: $('connClose'),
    convMenu: $('convMenu'), dropZone: $('dropZone'), toast: $('toast'),
  };

  var st = {
    me: null, live: false, plan: 'free', limits: LIMITS_DEFAULT, models: FALLBACK.slice(),
    convs: [], projects: [], closed: {}, cur: null, nextConvId: uid(), nextProject: null,
    model: 'flash', reasoning: true, imageMode: false,
    streaming: false, ctrl: null,
    query: '', listSig: '', tab: 'all',
    files: [], pending: [],
    menuConv: null, menuProj: null, menuMode: 'conv', menuAnchor: null, confirmDel: false, confirmT: 0,
    hero: true, leaving: false, dirOpen: true, dirPeek: false, booted: false, storage: null,   /* dirPeek — панель выехала на узком экране по кнопке */
  };
  var imgCache = {};          /* prompt|seed|w|h → objectURL */

  /* ---------- мелочи ---------- */
  var toastTimer;
  function toast(text, isError) {
    if (!el.toast) return;
    el.toast.textContent = text;
    el.toast.classList.toggle('is-error', !!isError);
    el.toast.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove('is-on'); }, 3000);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid() { return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function plural(n, one, few, many) { var m10 = n % 10, m100 = n % 100; return (m10 === 1 && m100 !== 11) ? one : (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) ? few : many; }
  function fmtNum(n) { return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function tok(s) { return Math.max(0, Math.round(String(s || '').length / 3.6)); }
  function fmtMs(ms) { if (!ms || ms < 0) return ''; if (ms < 1000) return Math.round(ms) + ' мс'; var s = ms / 1000; return (s < 10 ? s.toFixed(1) : Math.round(s)) + ' с'; }
  function fmtSize(n) { n = Number(n) || 0; return n < 1024 ? n + ' Б' : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' КБ' : (n / 1048576).toFixed(1) + ' МБ'; }
  function fmtTime(ts) { var d = new Date(ts); var p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getHours()) + ':' + p(d.getMinutes()); }
  function timeAgo(ts) {
    var d = Math.max(0, Date.now() - (ts || 0)), m = Math.round(d / 60000);
    if (m < 1) return 'только что';
    if (m < 60) return m + ' ' + plural(m, 'минуту', 'минуты', 'минут') + ' назад';
    var h = Math.round(m / 60); if (h < 24) return h + ' ' + plural(h, 'час', 'часа', 'часов') + ' назад';
    var dd = Math.round(h / 24); return dd + ' ' + plural(dd, 'день', 'дня', 'дней') + ' назад';
  }
  function fmtListTime(ts) {
    var d = new Date(ts), now = new Date();
    var day = function (x) { return x.getFullYear() + '-' + x.getMonth() + '-' + x.getDate(); };
    if (day(d) === day(now)) return fmtTime(ts);
    if (day(d) === day(new Date(now.getTime() - 864e5))) return 'вчера';
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  }
  function reduceMotion() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function tier(id) { for (var i = 0; i < st.models.length; i++) if (st.models[i].id === id) return st.models[i]; return st.models[1] || st.models[0]; }
  function findConv(id) { for (var i = 0; i < st.convs.length; i++) if (st.convs[i].id === id) return st.convs[i]; return null; }
  function findProj(id) { for (var i = 0; i < st.projects.length; i++) if (st.projects[i].id === id) return st.projects[i]; return null; }
  function findFile(id) { for (var i = 0; i < st.files.length; i++) if (st.files[i].id === id) return st.files[i]; return null; }
  function nearBottom() { return el.scroll.scrollHeight - el.scroll.scrollTop - el.scroll.clientHeight < 90; }
  function toBottom(force) { if (force || nearBottom()) el.scroll.scrollTop = el.scroll.scrollHeight; }
  async function apiBase() { return await Auth.apiBase(); }   /* асинхронная: пробует /api/health */
  function call(path, opts) { return Auth.call(path, opts); }

  /* ---------- хранилище ---------- */
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (d && Array.isArray(d.convs)) {
        st.convs = d.convs; st.model = d.model || 'flash'; st.reasoning = d.reasoning !== false; st.dirOpen = d.dirOpen !== false;
        st.projects = Array.isArray(d.projects) ? d.projects : []; st.closed = d.closed && typeof d.closed === 'object' ? d.closed : {};
        st.convs.forEach(function (c) { if (!c.project) c.project = null; (c.messages || []).forEach(function (m) { if (m.role === 'assistant' && m.status === 'running') { m.status = 'stopped'; if (!m.ms) m.ms = 0; } }); });
        /* открываем ту же беседу, что была открыта (на телефоне — стартуем со списка) */
        if (d.cur && window.innerWidth > 900) { for (var i = 0; i < st.convs.length; i++) if (st.convs[i].id === d.cur && st.convs[i].messages && st.convs[i].messages.length && !st.convs[i].archived) st.cur = st.convs[i]; }
      }
    } catch (e) {}
  }
  function saveNow() {
    clearTimeout(saveT);
    try { localStorage.setItem(STORE, JSON.stringify({ model: st.model, reasoning: st.reasoning, dirOpen: st.dirOpen, imageMode: st.imageMode, cur: st.cur ? st.cur.id : null, convs: st.convs.slice(0, MAX_CONVS), projects: st.projects, closed: st.closed })); } catch (e) {}
  }
  var saveT;
  function save() { clearTimeout(saveT); saveT = setTimeout(saveNow, 150); }

  /* ---------- markdown (уровень ChatGPT) ----------
     Блоки: заголовки, абзацы (одиночный перенос = <br>), вложенные списки (ul/ol, чекбоксы),
     цитаты (в т. числе многострочные и вложенные), таблицы GFM с выравниванием, ```-блоки
     с языком и кнопкой «Копировать» (```terminal и ```image — специальные карточки), hr,
     $$…$$ формулы. Инлайн: **жирный**, *курсив*, ~~зачёркнутый~~, `код`, [ссылки](…),
     голые URL, ![картинки](https://…), $…$. Весь текст экранируется до разметки — HTML из
     ответа модели не исполняется. */
  var PH = '\u0001';
  function inline(src) {
    var ph = [];
    function keep(html) { ph.push(html); return PH + (ph.length - 1) + PH; }
    var s = esc(src);
    /* экранированные последовательности: \* \_ \` \# */
    s = s.replace(/\\([\\`*_{}\[\]()#+\-.!|>~])/g, function (_, c) { return keep(c); });   // экранированные символы разметки — как текст
    var m;
    /* формулы $$…$$ (в одной строке) и $…$ */
    s = s.replace(/\$\$([^$\n]+)\$\$/g, function (_, f) { return keep('<span class="math math-block">' + f + '</span>'); });
    s = s.replace(/(^|[^$\w])\$([^$\n]+)\$(?!\d)/g, function (_, pre, f) { return pre + keep('<span class="math">' + f + '</span>'); });
    /* картинки и ссылки */
    s = s.replace(/!\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)/g, function (_, alt, u) { return keep('<img src="' + u.replace(/"/g, '%22') + '" alt="' + alt + '" loading="lazy" referrerpolicy="no-referrer">'); });
    s = s.replace(/\[([^\]\n]+)\]\(<?((?:https?:\/\/|mailto:)[^\s)>]+)>?(?:\s+"[^"]*")?\)/g, function (_, t, u) { return keep('<a href="' + u.replace(/"/g, '%22') + '" target="_blank" rel="noopener noreferrer">' + inline(t) + '</a>'); });
    /* код-спаны (после ссылок, чтобы `[x](y)` внутри `…` не разбиралось) */
    s = s.replace(/`([^`\n]+)`/g, function (_, c) { return keep('<code>' + c + '</code>'); });
    /* голые URL */
    s = s.replace(/(^|[\s(])((?:https?:\/\/)[^\s<>()]+[^\s<>().,;:!?])/g, function (_, pre, u) { return pre + keep('<a href="' + u.replace(/"/g, '%22') + '" target="_blank" rel="noopener noreferrer">' + (u.length > 60 ? u.slice(0, 57) + '…' : u) + '</a>'); });
    /* выделения */
    s = s.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\w*])\*([^*\n]+)\*(?=[^\w*]|$)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?;:]|$)/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    /* вернуть плейсхолдеры (содержимое ссылок уже обработано рекурсивно) */
    for (var i = 0; i < 4 && s.indexOf(PH) >= 0; i++) s = s.replace(new RegExp(PH + '(\\d+)' + PH, 'g'), function (_, n) { return ph[+n]; });
    return s;
  }
  /* блок ```terminal от модели: только настоящие команды песочницы — остальное вернём обычным текстом (модель иногда пишет их на «локальном» языке) */
  function splitTermBody(body) {
    var raw = String(body || '').split('\n');
    var cmds = [], rest = [], strayed = false;
    raw.forEach(function (l) {
      var s = l.trim(); if (!s) return;
      if (!strayed && TERM_CMD_RE.test(s)) cmds.push(s);
      else { strayed = true; rest.push(s); }
    });
    return { cmds: cmds, rest: rest };
  }
  var TERM_CMD_RE = /^(help|pwd|ls|cd|cat|head|tail|wc|grep|echo|mkdir|touch|rm|cp|mv|tree|date|whoami|history|clear)(\s|$)/;
  function codeBlockHtml(body, lang, meta) {
    if (lang === 'terminal') return '<div class="term" data-cmds="' + esc(JSON.stringify(splitTermBody(body).cmds)) + '"></div>';
    if (lang === 'image') return '<div class="imgcard" data-prompt="' + esc(String(body || '').trim().slice(0, 600)) + '"></div>';
    var label = lang ? lang : 'code';
    return '<div class="cb"><div class="cb-h"><span class="cb-lang">' + esc(label) + '</span><button type="button" class="cb-copy" title="Скопировать код">' + I.copy + 'Копировать</button></div><pre><code>' + esc(body) + '</code></pre></div>';
  }
  var LIST_RE = /^(\s*)(?:([-*+•])|(\d{1,4})[.)])\s+(.*)$/;
  var TASK_RE = /^\[( |x|X)\]\s+(.*)$/;
  function tableLines(lines, i) {
    /* возвращает {rows:[[cell,…]], align:[…], next:i} если lines[i] — заголовок таблицы */
    var sep = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
    if (i + 1 >= lines.length || !/\|/.test(lines[i]) || !sep.test(lines[i + 1])) return null;
    var cells = function (l) { l = l.trim(); if (l[0] === '|') l = l.slice(1); if (l[l.length - 1] === '|') l = l.slice(0, -1); return l.split('|').map(function (c) { return c.trim(); }); };
    var align = lines[i + 1].trim().replace(/^\||\|$/g, '').split('|').map(function (c) { c = c.trim(); return /^:-+:$/.test(c) ? 'center' : /^-+:$/.test(c) ? 'right' : /^:-+$/.test(c) ? 'left' : ''; });
    var rows = [cells(lines[i])]; var j = i + 2;
    while (j < lines.length && /\|/.test(lines[j]) && lines[j].trim()) { rows.push(cells(lines[j])); j++; }
    return { rows: rows, align: align, next: j };
  }
  function md(src) {
    var lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    var out = '', para = [], i = 0, n = lines.length;
    var listStack = [];          /* {tag:'ul'|'ol', indent} */
    function flush() { if (para.length) { out += '<p>' + inline(para.join('\n')).replace(/\n/g, '<br>') + '</p>'; para = []; } }
    function closeLists(toIndent) {
      while (listStack.length && (toIndent == null || listStack[listStack.length - 1].indent > toIndent)) { var l = listStack.pop(); out += '</li></' + l.tag + '>'; if (listStack.length) out += ''; }
    }
    function closeAll() { flush(); closeLists(null); }
    while (i < n) {
      var line = lines[i], m;
      /* ``` блок */
      if ((m = /^```[ \t]*([\w+#-]*)/.exec(line))) {
        closeAll();
        var lang = (m[1] || '').toLowerCase(); var buf = []; i++;
        while (i < n && !/^```\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
        var blockClosed = i < n;   /* есть закрывающая ``` */
        if (blockClosed) i++;
        out += codeBlockHtml(buf.join('\n').replace(/\n$/, ''), lang, { open: !blockClosed });
        continue;
      }
      /* $$-блок (многострочный) */
      if (/^\s*\$\$/.test(line)) {
        closeAll(); i++;
        var rest = line.replace(/^\s*\$\$/, ''), fb, closeAt = rest.indexOf('$$');
        if (closeAt >= 0) { fb = rest.slice(0, closeAt); var tail = rest.slice(closeAt + 2).trim(); }
        else { fb = rest; while (i < n && lines[i].indexOf('$$') < 0) { fb += '\n' + lines[i]; i++; } if (i < n) { var cl = lines[i].indexOf('$$'); var last = lines[i].slice(0, cl); if (last.trim()) fb += '\n' + last; tail = lines[i].slice(cl + 2).trim(); i++; } else tail = ''; }
        out += '<div class="math math-block">' + esc(fb.trim()) + '</div>' + (tail ? '<p>' + inline(tail) + '</p>' : '');
        continue;
      }
      /* таблица */
      var tb = tableLines(lines, i);
      if (tb) {
        closeAll();
        var h = '<div class="tbl-wrap"><table><thead><tr>';
        tb.rows[0].forEach(function (c, k) { h += '<th' + (tb.align[k] ? ' style="text-align:' + tb.align[k] + '"' : '') + '>' + inline(c) + '</th>'; });
        h += '</tr></thead>';
        if (tb.rows.length > 1) { h += '<tbody>'; for (var r = 1; r < tb.rows.length; r++) { h += '<tr>'; for (var k = 0; k < tb.rows[0].length; k++) { var c = tb.rows[r][k] == null ? '' : tb.rows[r][k]; h += '<td' + (tb.align[k] ? ' style="text-align:' + tb.align[k] + '"' : '') + '>' + inline(c).replace(/<br>/g, '<br>') + '</td>'; } h += '</tr>'; } h += '</tbody>'; }
        out += h + '</table></div>'; i = tb.next; continue;
      }
      /* заголовки, hr */
      if ((m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line))) { closeAll(); var hl = Math.min(4, m[1].length); out += '<h' + hl + '>' + inline(m[2]) + '</h' + hl + '>'; i++; continue; }
      if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) { closeAll(); out += '<hr>'; i++; continue; }
      /* цитата: собираем последовательные строки «> …», снимаем один уровень и рендерим рекурсивно */
      if (/^>\s?/.test(line)) {
        closeAll(); var q = [];
        while (i < n && (/^>\s?/.test(lines[i]) || (/^\s*$/.test(lines[i]) && i + 1 < n && /^>\s?/.test(lines[i + 1])))) { q.push(lines[i].replace(/^>\s?/, '')); i++; }
        out += '<blockquote>' + md(q.join('\n')) + '</blockquote>'; continue;
      }
      /* списки */
      if ((m = LIST_RE.exec(line)) && line.trim()) {
        flush();
        var indent = m[1].replace(/\t/g, '    ').length;
        var top = listStack[listStack.length - 1];
        if (top && indent < top.indent) closeLists(indent);
        top = listStack[listStack.length - 1];
        var tag = m[2] ? 'ul' : 'ol';
        if (!top) { var start = !m[2] && m[3] && m[3] !== '1' ? ' start="' + esc(m[3]) + '"' : ''; out += '<' + tag + start + '>'; listStack.push({ tag: tag, indent: indent, open: false, count: start ? Number(m[3]) - 1 : 0 }); top = listStack[listStack.length - 1]; }
        else if (indent > top.indent + 1) { /* вложенный список внутри последнего <li> */ out = out.replace(/<\/li>\s*$/, ''); out += '<' + tag + '>'; listStack.push({ tag: tag, indent: indent, open: false, count: 0 }); top = listStack[listStack.length - 1]; }
        else if (top.open) { out += '</li>'; }
        top.count++;
        var content = m[4], task = TASK_RE.exec(content);
        var val = (!m[2] && m[3] && String(top.count) !== m[3]) ? ' value="' + esc(m[3]) + '"' : '';
        var li = '<li' + val + '>';
        if (task) li = '<li class="task"><label><input type="checkbox" disabled' + (task[1] !== ' ' ? ' checked' : '') + '><span>' + inline(task[2]) + '</span></label>';
        else li += inline(content);
        out += li; top.open = true; i++;
        /* продолжения пункта: строки с отступом больше уровня списка (не новые пункты) */
        while (i < n && lines[i].trim() && !LIST_RE.test(lines[i]) && /^\s{1,}/.test(lines[i]) && lines[i].replace(/\t/g, '    ').match(/^\s*/)[0].length > indent && !/^(#{1,6}\s|>|```)/.test(lines[i])) { out += '<br>' + inline(lines[i].trim()); i++; }
        continue;
      }
      /* пустая строка */
      if (!line.trim()) { closeAll(); i++; continue; }
      /* обычный текст (если внутри списка — продолжение последнего пункта без отступа: закрываем список) */
      if (listStack.length) closeLists(null);
      para.push(line); i++;
    }
    if (para.length) flush();
    closeLists(null);
    return out;
  }

  /* ==========================================================================
     Терминал — браузерная песочница: виртуальная ФС (~/files — файлы беседы), команды ниже.
     Ничего не выполняет в системе и не ходит в сеть, кроме чтения текста файлов беседы.
     ========================================================================== */
  var Term = (function () {
    var HOME = '/home/user';
    var sessions = {};
    function sess(id) { return sessions[id] || (sessions[id] = { cwd: HOME, mem: {}, hist: [] }); }
    function norm(path, cwd) {
      if (!path) path = '.';
      if (path === '~' || path.indexOf('~/') === 0) path = HOME + path.slice(1);
      if (path[0] !== '/') path = cwd.replace(/\/$/, '') + '/' + path;
      var parts = path.split('/'), out = [];
      for (var i = 0; i < parts.length; i++) { var p = parts[i]; if (!p || p === '.') continue; if (p === '..') out.pop(); else out.push(p); }
      return '/' + out.join('/');
    }
    function base(p) { var i = p.lastIndexOf('/'); return i >= 0 ? p.slice(i + 1) : p; }
    function dirOf(p) { var i = p.lastIndexOf('/'); return i > 0 ? p.slice(0, i) : '/'; }
    function tilde(p) { return p === HOME ? '~' : p.indexOf(HOME + '/') === 0 ? '~' + p.slice(HOME.length) : p; }
    var TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|log|xml|yaml|yml|js|mjs|cjs|jsx|ts|tsx|py|java|kt|c|cpp|h|hpp|cs|go|rs|rb|php|sh|bash|ps1|sql|html?|css|scss|ini|toml|env|cfg|conf|tex|svg)$/i;
    function tokenize(s) {          /* слова с поддержкой "…" и '…' и редиректа > / >> */
      var out = [], cur = '', q = null, has = false;
      for (var i = 0; i < s.length; i++) {
        var ch = s[i];
        if (q) { if (ch === q) { q = null; } else cur += ch; continue; }
        if (ch === '"' || ch === "'") { q = ch; has = true; continue; }
        if (ch === ' ' || ch === '\t') { if (cur || has) { out.push(cur); cur = ''; has = false; } continue; }
        if (ch === '>' ) { if (cur || has) { out.push(cur); cur = ''; has = false; } if (s[i + 1] === '>') { out.push('>>'); i++; } else out.push('>'); continue; }
        cur += ch; has = true;
      }
      if (cur || has) out.push(cur);
      return out;
    }
    var README = '# Директория ИИ\n\nФайлы этой беседы лежат в ./files.\nТекстовые файлы модель читает при ответе; здесь их можно посмотреть командами cat, head, grep.\n\nКоманды: help, ls, cd, cat, head, tail, wc, grep, echo, mkdir, touch, rm, cp, mv, tree, date, whoami, clear.';
    function lookup(S, files, p) {
      if (p === '/' || p === '/home' || p === HOME || p === HOME + '/files') return { kind: 'dir' };
      if (S.mem[p]) return S.mem[p];
      if (dirOf(p) === HOME + '/files') { for (var i = 0; i < files.length; i++) if (files[i].name === base(p)) return { kind: 'file', size: files[i].size, conv: files[i], at: files[i].at }; return null; }
      if (p === HOME + '/README.md') return { kind: 'file', size: README.length, text: README, at: 0 };
      return null;
    }
    function listDir(S, files, dir) {
      var out = [];
      if (dir === HOME) { out.push({ name: 'files', kind: 'dir', size: 0, at: 0 }); out.push({ name: 'README.md', kind: 'file', size: README.length, at: 0 }); }
      if (dir === HOME + '/files') files.forEach(function (f) { out.push({ name: f.name, kind: 'file', size: f.size, at: f.at }); });
      Object.keys(S.mem).forEach(function (p) { if (dirOf(p) === dir && p !== dir) out.push({ name: base(p), kind: S.mem[p].kind, size: (S.mem[p].text || '').length, at: S.mem[p].at }); });
      out.sort(function (a, b) { return a.kind === b.kind ? a.name.localeCompare(b.name, 'ru') : a.kind === 'dir' ? -1 : 1; });
      return out;
    }
    async function textOf(S, files, p) {
      var n = lookup(S, files, p);
      if (!n || n.kind !== 'file') return null;
      if (n.text != null) return n.text;
      if (n.conv) {
        if (n.conv.textChars == null || !TEXT_EXT.test(n.conv.name)) return null;
        var r = await fetch((await apiBase()) + '/api/ai/files/' + encodeURIComponent(n.conv.id), { headers: Auth.headers(), credentials: 'include' });
        return r.ok ? await r.text() : null;
      }
      return '';
    }
    function fmtDate(ts) { var d = new Date(ts || Date.now()); var mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]; var p = function (n) { return (n < 10 ? '0' : '') + n; }; return mon + ' ' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
    function fmtL(n) { return n < 1024 ? n + 'B' : n < 1048576 ? (n / 1024).toFixed(1) + 'K' : (n / 1048576).toFixed(1) + 'M'; }
    function lsLong(items) {
      return items.map(function (e) {
        var kind = e.kind === 'dir' ? 'd' : '-';
        return kind + 'rwxr-xr-x  1 user  user  ' + String(fmtL(e.size)).padStart(6, ' ') + '  ' + fmtDate(e.at) + '  ' + e.name + (e.kind === 'dir' ? '/' : '');
      }).join('\n');
    }
    function lsShort(items) {
      if (!items.length) return '';
      var names = items.map(function (e) { return e.name + (e.kind === 'dir' ? '/' : ''); });
      var w = Math.max.apply(null, names.map(function (n) { return n.length; })) + 2;
      var cols = Math.max(1, Math.min(4, Math.floor(72 / w))), rows = Math.ceil(names.length / cols), out = [];
      for (var r = 0; r < rows; r++) { var line = ''; for (var c = 0; c < cols; c++) { var n = names[c * rows + r]; if (n != null) line += n.padEnd(w, ' '); } out.push(line.replace(/\s+$/, '')); }
      return out.join('\n');
    }
    function treeOf(S, files, dir, prefix, depth) {
      var items = listDir(S, files, dir), out = [];
      items.forEach(function (e, i) {
        var last = i === items.length - 1;
        out.push(prefix + (last ? '└── ' : '├── ') + e.name + (e.kind === 'dir' ? '/' : ''));
        if (e.kind === 'dir' && depth < 4) { var sub = dir + '/' + e.name; out = out.concat(treeOf(S, files, sub, prefix + (last ? '    ' : '│   '), depth + 1)); }
      });
      return out;
    }
    function mkParents(S, p) { var parts = p.split('/').slice(1, -1), cur = ''; parts.forEach(function (x) { cur += '/' + x; if (!S.mem[cur]) S.mem[cur] = { kind: 'dir', text: '', at: Date.now() }; }); }
    var HELP = [
      'Доступные команды (песочница в браузере):',
      '  help              эта справка          pwd            текущая папка',
      '  ls [-la] [путь]   список файлов        cd [путь]      перейти в папку',
      '  cat ФАЙЛ          показать файл        head/tail [-n N] ФАЙЛ   первые/последние строки',
      '  wc [-l|-w|-c] Ф   строки/слова/байты   grep [-i] [-n] ЧТО [ФАЙЛ]  поиск',
      '  echo ТЕКСТ [> Ф]  вывод / запись в Ф   tree           дерево папки',
      '  mkdir [-p] П      создать папку        touch Ф        создать пустой файл',
      '  rm [-r] П         удалить              cp / mv ОТКУДА КУДА',
      '  date, whoami, history, clear',
      'Файлы беседы — в ./files (только чтение).',
    ].join('\n');
    /* модель часто пишет имя с пробелами без кавычек: «wc -l ./files/Мой файл.txt» — склеиваем токены, если так файл находится */
    function rejoin(S, files, pos) {
      for (var i = 0; i < pos.length; i++) {
        if (/^-/.test(pos[i])) continue;
        if (lookup(S, files, norm(pos[i], S.cwd))) continue;
        for (var k = i + 1; k < Math.min(pos.length, i + 8); k++) {
          if (/^-/.test(pos[k]) || /^(>|>>)$/.test(pos[k])) break;
          var joined = pos.slice(i, k + 1).join(' ');
          if (lookup(S, files, norm(joined, S.cwd))) { pos.splice(i, k + 1 - i, joined); break; }
        }
      }
      return pos;
    }
    async function exec(S, files, line) {
      var t = tokenize(line); if (!t.length) return { out: '', code: 0 };
      var cmd = t[0], args = t.slice(1), flags = [], pos = [];
      if (cmd === 'head' || cmd === 'tail') for (var ai = 0; ai < args.length - 1; ai++) if (args[ai] === '-n' && /^\d+$/.test(args[ai + 1])) { args[ai] = '-n' + args[ai + 1]; args.splice(ai + 1, 1); }   /* «head -n 3 f» → один токен -n3 */
      args.forEach(function (a) { if (a === '>' || a === '>>') return; if (/^-[a-zA-Z]+$/.test(a) && cmd !== 'grep' && cmd !== 'echo') flags.push(a.slice(1)); else pos.push(a); });
      if (/^(cat|head|tail|wc|ls|cd|rm|cp|mv|grep)$/.test(cmd) && pos.length > 1) pos = rejoin(S, files, pos);
      var redir = null; var ri = args.indexOf('>'); if (ri < 0) ri = args.indexOf('>>'); if (ri >= 0) redir = { append: args[ri] === '>>', file: args[ri + 1] };
      function R(out, code) { return { out: out || '', code: code || 0 }; }
      function pwd(p) { return norm(p, S.cwd); }
      switch (cmd) {
        case 'help': return R(HELP);
        case 'pwd': return R(S.cwd);
        case 'whoami': return R('user');
        case 'hostname': return R('mfiserli-ai');
        case 'uname': return R('MfiSerliOS browser-sandbox 1.0 x86_64');
        case 'date': return R(new Date().toString());
        case 'history': return R(S.hist.map(function (h, i) { return String(i + 1).padStart(4, ' ') + '  ' + h; }).join('\n'));
        case 'clear': return { out: '', code: 0, clear: true };
        case 'ls': {
          var p = pwd(pos[0]); var n = lookup(S, files, p);
          if (!n) return R('ls: ' + tilde(p) + ': Нет такого файла или каталога', 1);
          if (n.kind === 'file') return R(base(p));
          var items = listDir(S, files, p);
          return R(flags.indexOf('l') >= 0 || flags.indexOf('a') >= 0 && flags.indexOf('l') >= 0 || flags.join('').indexOf('l') >= 0 ? lsLong(items) : lsShort(items));
        }
        case 'cd': { var p2 = pwd(pos[0]); var n2 = lookup(S, files, p2); if (!n2 || n2.kind !== 'dir') return R('cd: ' + tilde(p2) + ': Нет такого каталога', 1); S.cwd = p2; return R(''); }
        case 'cat': case 'head': case 'tail': {
          if (!pos.length) return R(cmd + ': укажите файл', 1);
          var outs = [], code = 0, lim = 10, pi = 0;
          if (cmd !== 'cat' && pos[0] === '-n') { lim = parseInt(pos[1], 10) || 10; pi = 2; }
          else if (cmd !== 'cat') { var nm = /^-n?(\d+)$/.exec(pos[0]); if (nm) { lim = parseInt(nm[1], 10) || 10; pi = 1; } }
          for (; pi < pos.length; pi++) {
            var p3 = pwd(pos[pi]); var txt = await textOf(S, files, p3); var n3 = lookup(S, files, p3);
            if (txt == null) { outs.push(cmd + ': ' + tilde(p3) + ': ' + (n3 && n3.kind === 'file' ? 'бинарный файл — содержимое не отображается' : 'Нет такого файла или каталога')); code = 1; continue; }
            var ls = txt.replace(/\n$/, '').split('\n');
            var part = cmd === 'head' ? ls.slice(0, lim) : cmd === 'tail' ? ls.slice(-lim) : ls;
            outs.push(pos.length - pi > 1 ? part.join('\n') : part.join('\n'));
          }
          return R(outs.join('\n'), code);
        }
        case 'wc': {
          if (!pos.length) return R('wc: укажите файл', 1);
          var res = [], code4 = 0;
          for (var i = 0; i < pos.length; i++) {
            var p4 = pwd(pos[i]); var tx = await textOf(S, files, p4);
            if (tx == null) { res.push('wc: ' + tilde(p4) + ': Нет такого файла или каталога'); code4 = 1; continue; }
            var l = tx ? tx.split('\n').length - (/\n$/.test(tx) ? 1 : 0) : 0, w = (tx.match(/\S+/g) || []).length, c = tx.length;
            var f = flags.join('');
            res.push((f.indexOf('l') >= 0 || !f ? String(l).padStart(7, ' ') + ' ' : '') + (f.indexOf('w') >= 0 || !f ? String(w).padStart(7, ' ') + ' ' : '') + (f.indexOf('c') >= 0 || !f ? String(c).padStart(7, ' ') + ' ' : '') + tilde(p4));
          }
          return R(res.join('\n'), code4);
        }
        case 'grep': {
          var ign = false, num = false, gp = [];
          pos.forEach(function (a) { if (a === '-i' || a === '-n' || a === '-in' || a === '-ni') { if (/i/.test(a)) ign = true; if (/n/.test(a)) num = true; } else gp.push(a); });
          if (!gp.length) return R('grep: что искать?', 1);
          var re; try { re = new RegExp(gp[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ign ? 'i' : ''); } catch (e) { return R('grep: ' + e.message, 1); }
          var targets = [];
          if (gp[1]) { var p5 = pwd(gp[1]); var n5 = lookup(S, files, p5); if (!n5) return R('grep: ' + tilde(p5) + ': Нет такого файла или каталога', 1); targets.push(n5.kind === 'dir' ? null : p5); if (n5.kind === 'dir') listDir(S, files, p5).forEach(function (e) { if (e.kind === 'file') targets.push(p5 + '/' + e.name); }); }
          else listDir(S, files, S.cwd).forEach(function (e) { if (e.kind === 'file') targets.push(S.cwd + '/' + e.name); });
          var lines = [], code5 = 1;
          for (var j = 0; j < targets.length; j++) {
            var tx5 = await textOf(S, files, targets[j]); if (tx5 == null) continue;
            tx5.split('\n').forEach(function (ln, k) { if (re.test(ln)) { lines.push((targets.length > 1 ? tilde(targets[j]) + ':' : '') + (num ? (k + 1) + ':' : '') + ln); code5 = 0; } });
          }
          return R(lines.join('\n'), code5);
        }
        case 'echo': {
          var txt6 = (pos.join(' '));
          if (redir && redir.file) { var p6 = norm(redir.file, S.cwd); if (lookup(S, files, p6) && lookup(S, files, p6).conv) return R('echo: ' + tilde(p6) + ': файл беседы нельзя изменять', 1); mkParents(S, p6); var old = S.mem[p6] && S.mem[p6].kind === 'file' ? S.mem[p6].text : ''; S.mem[p6] = { kind: 'file', text: redir.append ? old + (old && !/\n$/.test(old) ? '\n' : '') + txt6 + '\n' : txt6 + '\n', at: Date.now() }; return R(''); }
          return R(txt6);
        }
        case 'mkdir': { if (!pos.length) return R('mkdir: укажите папку', 1); for (var k2 = 0; k2 < pos.length; k2++) { var p7 = norm(pos[k2], S.cwd); if (lookup(S, files, p7)) { if (flags.indexOf('p') >= 0) continue; return R('mkdir: ' + tilde(p7) + ': уже существует', 1); } mkParents(S, p7); S.mem[p7] = { kind: 'dir', text: '', at: Date.now() }; } return R(''); }
        case 'touch': { if (!pos.length) return R('touch: укажите файл', 1); pos.forEach(function (a) { var p8 = norm(a, S.cwd); if (!lookup(S, files, p8)) { mkParents(S, p8); S.mem[p8] = { kind: 'file', text: '', at: Date.now() }; } }); return R(''); }
        case 'rm': {
          if (!pos.length) return R('rm: укажите путь', 1);
          for (var r2 = 0; r2 < pos.length; r2++) {
            var p9 = norm(pos[r2], S.cwd); var n9 = lookup(S, files, p9);
            if (!n9) { return R('rm: ' + tilde(p9) + ': Нет такого файла или каталога', 1); }
            if (n9.conv) { return R('rm: ' + tilde(p9) + ': файл беседы — удалите его в директории справа', 1); }
            if (!S.mem[p9]) { return R('rm: ' + tilde(p9) + ': нельзя удалить', 1); }
            if (n9.kind === 'dir' && flags.indexOf('r') < 0 && flags.indexOf('rf') < 0) { if (Object.keys(S.mem).some(function (q) { return dirOf(q) === p9; })) return R('rm: ' + tilde(p9) + ': каталог не пуст (нужен -r)', 1); }
            Object.keys(S.mem).forEach(function (q) { if (q === p9 || q.indexOf(p9 + '/') === 0) delete S.mem[q]; });
          }
          return R('');
        }
        case 'cp': case 'mv': {
          if (pos.length < 2) return R(cmd + ': укажите откуда и куда', 1);
          var pa = norm(pos[0], S.cwd), pb = norm(pos[1], S.cwd), na = lookup(S, files, pa), nb = lookup(S, files, pb);
          if (!na || na.kind !== 'file') return R(cmd + ': ' + tilde(pa) + ': Нет такого файла', 1);
          var dst = nb && nb.kind === 'dir' ? pb + '/' + base(pa) : pb;
          if (lookup(S, files, dst) && lookup(S, files, dst).conv) return R(cmd + ': ' + tilde(dst) + ': файл беседы нельзя изменять', 1);
          var body = await textOf(S, files, pa); if (body == null) body = '';
          mkParents(S, dst); S.mem[dst] = { kind: 'file', text: body, at: Date.now() };
          if (cmd === 'mv') { if (S.mem[pa]) delete S.mem[pa]; else if (na.conv) return R('mv: ' + tilde(pa) + ': файл беседы нельзя переместить (скопирован)', 1); }
          return R('');
        }
        case 'tree': { var p10 = pwd(pos[0]); var n10 = lookup(S, files, p10); if (!n10 || n10.kind !== 'dir') return R('tree: ' + tilde(p10) + ': Нет такого каталога', 1); var lines10 = [tilde(p10) + '/'].concat(treeOf(S, files, p10, '', 0)); return R(lines10.join('\n')); }
        default: return R(cmd + ': команда не найдена. Введите help', 127);
      }
    }
    /* выполнить блок команд; возвращает {html, code} — строки промпта/вывода/ошибок */
    async function run(convId, files, cmds) {
      var S = sess(convId), rows = [], lastCode = 0;
      for (var i = 0; i < cmds.length; i++) {
        var line = cmds[i]; S.hist.push(line);
        rows.push({ t: 'cmd', p: tilde(S.cwd), text: line });
        var r; try { r = await exec(S, files, line); } catch (e) { r = { out: 'ошибка: ' + (e.message || e), code: 1 }; }
        if (r.clear) { rows = []; continue; }
        if (r.out) r.out.split('\n').forEach(function (l) { rows.push({ t: r.code ? 'err' : 'out', text: l }); });
        if (!r.out && r.code) rows.push({ t: 'err', text: '' });
        lastCode = r.code;
      }
      var html = rows.map(function (r) {
        return '<span class="tl tl-' + r.t + '">' + (r.t === 'cmd' ? '<span class="tp">' + esc(r.p) + ' $</span> ' : '') + esc(r.text) + '</span>';
      }).join('');
      var text = rows.map(function (r) { return (r.t === 'cmd' ? r.p + ' $ ' : '') + r.text; }).join('\n');
      return { html: html, text: text, code: lastCode, cmds: cmds };
    }
    return { run: run, reset: function (id) { delete sessions[id]; }, HOME: HOME };
  })();

  /* ---------- поле ввода: чипы ---------- */
  function renderComposerTools() {
    var t = tier(st.model);
    el.modelShort.textContent = t.short || t.name;
    var can = t.supportsReasoning !== false && !!t.reasoning;
    el.reasonBtn.disabled = !can || st.imageMode;
    el.reasonBtn.setAttribute('aria-pressed', can && st.reasoning ? 'true' : 'false');
    el.reasonBtn.title = st.imageMode ? 'В режиме рисунка размышления недоступны' : (can ? (st.reasoning ? 'Размышления показываются отдельным блоком. Нажмите, чтобы выключить' : 'Размышления выключены. Нажмите, чтобы включить') : 'Размышления — в моделях Pro и Giga');
    el.imageBtn.setAttribute('aria-pressed', st.imageMode ? 'true' : 'false');
    el.modelBtn.disabled = st.imageMode;
    el.modelBtn.title = st.imageMode ? 'В режиме рисунка модель не участвует' : 'Модель и тариф';
    el.composer.classList.toggle('is-image', st.imageMode);
    el.input.placeholder = st.imageMode ? 'Опишите изображение, которое нужно нарисовать…' : 'Спросите MfiSerli 1.0…';
    el.demoBadge.hidden = !!st.live;
    el.sidePlan.textContent = st.plan === 'giga' ? 'тариф Giga' : st.plan === 'pro' ? 'тариф Pro' : 'бесплатный тариф';
  }
  function planName(id) {
    var p = (st.plans || []).filter(function (x) { return x.id === id; })[0];
    return p ? p.name : (id === 'giga' ? 'Giga' : id === 'pro' ? 'Pro' : 'Бесплатный');
  }
  function meter(v) { var s = ''; for (var i = 1; i <= 4; i++) s += '<i class="' + (i <= v ? 'on' : '') + '"></i>'; return s; }
  function limitsText() {
    var L = st.limits || LIMITS_DEFAULT;
    return '≤ ' + fmtNum(L.rpm) + ' запросов/мин · сообщение ≤ ' + fmtNum(L.prompt) + ' симв. · до ' + L.files + ' файлов в запросе · файл ≤ ' + L.fileMb + ' МБ · хранилище ≤ ' + L.quotaMb + ' МБ · ≤ 20 рисунков/мин';
  }
  function fmtTok(n) {
    n = Number(n) || 0;
    if (n >= 1e6) return (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + ' млн';
    if (n >= 1000) return Math.round(n / 1000) + ' тыс.';
    return String(Math.round(n));
  }
  function tokensLine() {
    var t = st.tokens;
    if (!t || !t.limit) return '';
    var pct = Math.min(100, Math.round((t.used || 0) / t.limit * 100));
    return '<div class="am-tok"><div class="am-tok-bar"><i style="width:' + pct + '%"></i></div>' +
      '<span><b>' + esc(fmtTok(t.used)) + '</b> из ' + esc(fmtTok(t.limit)) + ' токенов сегодня · ' +
      (t.messages || 0) + ' из ' + (t.msgLimit || 0) + ' сообщений</span></div>';
  }
  function plansGrid() {
    var list = st.plans || [];
    if (!list.length) return '';
    return list.map(function (p) {
      var price = p.price ? p.price + ' €/мес' : 'бесплатно';
      var models = (p.models || []).map(function (m) { return m[0].toUpperCase() + m.slice(1); }).join(', ');
      return '<div class="am-plan-card' + (p.current ? ' is-on' : '') + (p.id === 'pro' ? ' is-pro' : '') + (p.id === 'giga' ? ' is-giga' : '') + '">' +
        '<b>' + esc(p.name) + ' <em>' + esc(price) + '</em></b>' +
        '<span>' + esc(models) + '</span>' +
        '<span>' + esc(fmtTok(p.dayTokens)) + ' токенов в день · ' + p.dayMsgs + ' сообщений</span>' +
        '<span>каналов: ' + p.channels + ' · ботов: ' + p.bots + ' · хранилище ' + p.storageMb + ' МБ</span>' +
        '</div>';
    }).join('');
  }
  function renderModelMenu() {
    var L = st.limits || LIMITS_DEFAULT;
    el.modelMenu.innerHTML = st.models.map(function (t) {
      var lock = t.locked ? '<span class="am-lock">' + I.lock + 'Pro</span>' : '';
      return '<button type="button" role="option" class="am-item' + (t.id === st.model ? ' is-on' : '') + (t.locked ? ' is-locked' : '') + '" data-model="' + esc(t.id) + '" aria-selected="' + (t.id === st.model) + '"' + (t.locked ? ' aria-disabled="true"' : '') + '>' +
        '<span class="am-name">' + esc(t.name) + lock + '</span>' +
        '<span class="am-tag">' + esc(t.tagline) + '</span>' +
        '<span class="am-desc">' + esc(t.desc) + (t.supportsReasoning === false ? ' · без размышлений' : '') + '</span>' +
        '<span class="am-meters"><span class="am-meter" title="Скорость">' + meter(t.speed) + '</span><span class="am-meter" title="Глубина">' + meter(t.depth) + '</span></span>' +
        '</button>';
    }).join('') +
      '<div class="am-plan">' +
        '<div class="am-plan-head"><span>Ваш тариф</span><b class="am-plan-tag' + (st.plan !== 'free' ? ' is-pro' : '') + '">' + esc(planName(st.plan)) + '</b></div>' +
        '<div class="am-plan-grid">' + plansGrid() + '</div>' +
        tokensLine() +
        '<div class="am-limits"><b>Лимиты</b>' + esc(limitsText()) + '</div>' +
        (st.plan === 'free' ? '<div class="am-demo">Pro — 5 €/мес: модели Pro и Giga, 500 тыс. токенов в день, публичные каналы и боты. <a href="/pricing/">Сравнить тарифы</a></div>' : '') +
        (st.live ? '' : '<div class="am-demo">Модель пока не подключена — ответы демонстрационные.</div>') +
      '</div>';
  }
  function openMenu(m) { m.hidden = false; if (m === el.modelMenu) el.modelBtn.setAttribute('aria-expanded', 'true'); }
  function positionModelMenu() {
    var r = el.modelBtn.getBoundingClientRect();
    var mw = el.modelMenu.offsetWidth, mh = el.modelMenu.offsetHeight;
    var x = Math.max(8, Math.min(r.left, window.innerWidth - mw - 8));
    var y = r.top - mh - 8;
    if (y < 8) y = Math.min(window.innerHeight - mh - 8, r.bottom + 8);
    if (y < 8) y = 8;
    el.modelMenu.style.left = x + 'px'; el.modelMenu.style.top = y + 'px';
  }
  function closeMenus() {
    el.modelMenu.hidden = true; el.accountMenu.hidden = true; el.modelBtn.setAttribute('aria-expanded', 'false');
    closeConvMenu();
  }

  /* ---------- список бесед и проектов ---------- */
  function tabCounts() {
    var a = 0, r = 0; st.convs.forEach(function (c) { if (c.archived) r++; else a++; });
    el.tabAll.textContent = a ? String(a) : ''; el.tabArch.textContent = r ? String(r) : '';
  }
  function visibleConvs() {
    var q = st.query.trim().toLowerCase();
    return st.convs.filter(function (c) { return st.tab === 'archived' ? !!c.archived : !c.archived; })
      .filter(function (c) {
        if (!q) return true;
        if (String(c.title || '').toLowerCase().indexOf(q) >= 0) return true;
        var p = c.project && findProj(c.project); if (p && String(p.name || '').toLowerCase().indexOf(q) >= 0) return true;
        return (c.messages || []).some(function (m) { return String(m.content || '').toLowerCase().indexOf(q) >= 0; });
      });
  }
  function convRow(c) {
    var t = tier(c.model || 'flash');
    var n = (c.messages || []).filter(function (m) { return m.role === 'user'; }).length;
    return '<div class="aconv' + (st.cur && c.id === st.cur.id ? ' is-active' : '') + (c.pinned ? ' is-pinned' : '') + (c.archived ? ' is-archived' : '') + '" data-id="' + esc(c.id) + '">' +
      '<button type="button" class="aconv-main" data-open="' + esc(c.id) + '">' +
        '<span class="aconv-title">' + (c.pinned ? '<span class="pin" title="Закреплена">' + I.pin + '</span>' : '') + esc(c.title || 'Новая беседа') + '</span>' +
        '<span class="aconv-meta"><span>' + fmtListTime(c.updatedAt) + '</span><span class="m">' + esc(t.short) + '</span><span>' + n + ' ' + plural(n, 'вопрос', 'вопроса', 'вопросов') + '</span></span>' +
      '</button>' +
      '<button type="button" class="aconv-more" data-more="' + esc(c.id) + '" title="Действия с беседой" aria-label="Действия с беседой" aria-haspopup="menu">' + I.dots + '</button>' +
      '</div>';
  }
  function renderList() {
    tabCounts();
    var arr = visibleConvs();
    if (!arr.length) {
      var head = st.query ? 'Ничего не найдено' : (st.tab === 'archived' ? 'Архив пуст' : 'Бесед пока нет');
      var sub = st.query ? 'Попробуйте другой запрос.' : (st.tab === 'archived' ? 'Беседа попадает сюда через меню ⋮ → «В архив».' : 'Задайте первый вопрос — беседа появится здесь. Несколько бесед на одну тему можно объединить в проект.');
      el.convList.innerHTML = '<div class="as-empty"><b>' + head + '</b>' + sub + '</div>';
      st.listSig = ''; return;
    }
    var sig = st.tab + '|' + st.query + '|' + JSON.stringify(st.closed) + '|' + st.projects.map(function (p) { return p.id + p.name; }).join(',') + '|' + arr.map(function (c) { return c.id + (c.pinned ? 'p' : '') + (c.project || '-') + (st.cur && c.id === st.cur.id ? 'a' : '') + (c.title || '') + c.updatedAt + (c.messages || []).length; }).join(',');
    if (sig === st.listSig) return;
    st.listSig = sig;
    var byProj = function (pid) { return arr.filter(function (c) { return (c.project || null) === pid; }).sort(function (a, b) { return (!!b.pinned - !!a.pinned) || (b.updatedAt - a.updatedAt); }); };
    var html = '';
    st.projects.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }).forEach(function (p) {
      var chats = byProj(p.id); if (!chats.length) return;
      var closed = !!st.closed[p.id];
      html += '<div class="aproj' + (closed ? ' is-closed' : '') + '" data-proj="' + esc(p.id) + '">' +
        '<button type="button" class="aproj-head" data-proj-toggle="' + esc(p.id) + '" aria-expanded="' + !closed + '">' + I.chev + '<span class="aproj-ico">' + I.folder + '</span><span class="aproj-name">' + esc(p.name) + '</span><span class="n">' + chats.length + '</span></button>' +
        '<button type="button" class="aproj-more" data-proj-more="' + esc(p.id) + '" title="Действия с проектом" aria-label="Действия с проектом" aria-haspopup="menu">' + I.dots + '</button>' +
        '</div>';
      if (!closed) html += '<div class="aproj-body">' + chats.map(convRow).join('') + '</div>';
    });
    var loose = byProj(null);
    if (loose.length) html += (st.projects.length ? '<div class="aproj-loose">Без проекта</div>' : '') + loose.map(convRow).join('');
    el.convList.innerHTML = html;
  }

  /* ---------- меню ⋮: беседа / проект / выбор проекта ---------- */
  function menuItem(it) {
    if (it === 'sep') return '<div class="sep"></div>';
    return '<button type="button" role="menuitem" data-act="' + esc(it.act) + '"' + (it.data ? ' ' + it.data : '') + (it.cls ? ' class="' + it.cls + '"' : '') + '>' + it.ico + esc(it.label) + (it.right || '') + '</button>';
  }
  function renderConvMenu() {
    if (st.menuMode === 'proj') {
      var p = findProj(st.menuProj); if (!p) return;
      var its = [
        { act: 'pnew', label: 'Новая беседа в проекте', ico: I.plus },
        { act: 'prename', label: 'Переименовать', ico: I.pencil },
        'sep',
        { act: 'pdelete', label: st.confirmDel ? 'Точно удалить проект?' : 'Удалить проект', ico: I.trash, cls: st.confirmDel ? 'danger is-confirm' : 'danger' },
      ];
      el.convMenu.innerHTML = '<div class="ctx-title">' + esc(p.name) + '</div>' + its.map(menuItem).join('') + '<div class="ctx-hint">Беседы останутся — уберётся только группировка</div>';
      return;
    }
    if (st.menuMode === 'picker') {
      var c = findConv(st.menuConv); if (!c) return;
      var items = [{ act: 'back', label: 'Назад к действиям', ico: I.back }];
      st.projects.forEach(function (p) { items.push({ act: 'pick', label: p.name, ico: I.folder, right: (c.project === p.id ? '<span class="ctx-check">✓</span>' : ''), data: 'data-pick="' + esc(p.id) + '"' }); });
      if (!st.projects.length) items.push({ act: 'noop', label: 'Проектов пока нет', ico: I.folder, cls: 'is-muted' });
      items.push({ act: 'picknew', label: 'Новый проект…', ico: I.plus });
      if (c.project) items.push({ act: 'unpick', label: 'Убрать из проекта', ico: I.x });
      el.convMenu.innerHTML = '<div class="ctx-title">В какой проект добавить «' + esc(c.title || 'беседу') + '»</div>' + items.map(menuItem).join('') + '<div class="ctx-hint">Esc — закрыть</div>';
      return;
    }
    var cv = findConv(st.menuConv); if (!cv) return;
    var inProj = cv.project && findProj(cv.project);
    var items2 = [
      { act: 'pin', label: cv.pinned ? 'Открепить' : 'Закрепить', ico: I.pin },
      { act: 'project', label: inProj ? 'Проект: ' + inProj.name : 'В проект', ico: I.folder, right: '<span class="ctx-arrow">›</span>' },
      { act: 'archive', label: cv.archived ? 'Вернуть из архива' : 'В архив', ico: I.archive },
      { act: 'rename', label: 'Переименовать', ico: I.pencil },
      { act: 'export', label: 'Экспорт в .md', ico: I.download },
      { act: 'clear', label: 'Очистить историю', ico: I.eraser },
      'sep',
      { act: 'delete', label: st.confirmDel ? 'Точно удалить?' : 'Удалить беседу', ico: I.trash, cls: st.confirmDel ? 'danger is-confirm' : 'danger' },
    ];
    el.convMenu.innerHTML = '<div class="ctx-title">' + esc(cv.title || 'Беседа') + '</div>' + items2.map(menuItem).join('') + '<div class="ctx-hint">Esc — закрыть</div>';
  }
  function placeMenu(anchor) {
    var r = anchor.getBoundingClientRect();
    var mw = el.convMenu.offsetWidth, mh = el.convMenu.offsetHeight;
    var x = Math.max(8, Math.min(r.right - mw, window.innerWidth - mw - 8));
    var y = r.bottom + 6; if (y + mh > window.innerHeight - 8) y = Math.max(8, r.top - mh - 6);
    el.convMenu.style.left = x + 'px'; el.convMenu.style.top = y + 'px';
  }
  function openConvMenu(anchor, id, mode) {
    if (mode === 'proj' ? !findProj(id) : !findConv(id)) return;
    closeMenus();
    st.menuMode = mode || 'conv'; st.menuConv = mode === 'proj' ? null : id; st.menuProj = mode === 'proj' ? id : null; st.confirmDel = false; st.menuAnchor = anchor;
    renderConvMenu();
    el.convMenu.hidden = false; placeMenu(anchor);
    anchor.classList.add('is-open');
  }
  function closeConvMenu() {
    el.convMenu.hidden = true;
    if (st.menuAnchor) { st.menuAnchor.classList.remove('is-open'); st.menuAnchor = null; }
    clearTimeout(st.confirmT);
  }
  function rerenderMenuKeepPos() { renderConvMenu(); if (st.menuAnchor) placeMenu(st.menuAnchor); }
  function createProject(name) {
    var p = { id: uid(), name: name || ('Проект ' + (st.projects.length + 1)), createdAt: Date.now() };
    st.projects.unshift(p); save(); st.listSig = ''; renderList();
    return p;
  }
  function actConv(act, btn) {
    if (act === 'back') { st.menuMode = 'conv'; st.confirmDel = false; rerenderMenuKeepPos(); return; }
    if (act === 'noop') return;
    if (st.menuMode === 'proj') {
      var p = findProj(st.menuProj); if (!p) { closeConvMenu(); return; }
      if (act === 'pnew') { closeConvMenu(); newConv(p.id); return; }
      if (act === 'prename') { closeConvMenu(); startProjRename(p.id); return; }
      if (act === 'pdelete') {
        if (!st.confirmDel) { st.confirmDel = true; rerenderMenuKeepPos(); clearTimeout(st.confirmT); st.confirmT = setTimeout(function () { st.confirmDel = false; if (!el.convMenu.hidden) rerenderMenuKeepPos(); }, 3500); return; }
        st.convs.forEach(function (c) { if (c.project === p.id) c.project = null; });
        st.projects = st.projects.filter(function (x) { return x.id !== p.id; }); delete st.closed[p.id];
        save(); closeConvMenu(); st.listSig = ''; renderList(); renderThreadMeta(); toast('Проект удалён — беседы остались'); return;
      }
      return;
    }
    var c = findConv(st.menuConv); if (!c) { closeConvMenu(); return; }
    var id = c.id;
    if (act === 'pick') { c.project = btn.getAttribute('data-pick'); c.updatedAt = Date.now(); save(); closeConvMenu(); st.listSig = ''; renderList(); renderThreadMeta(); toast('Беседа в проекте «' + (findProj(c.project) || {}).name + '»'); return; }
    if (act === 'picknew') { var np = createProject(); c.project = np.id; save(); closeConvMenu(); st.listSig = ''; renderList(); renderThreadMeta(); startProjRename(np.id); toast('Проект создан — задайте название'); return; }
    if (act === 'unpick') { c.project = null; save(); closeConvMenu(); st.listSig = ''; renderList(); renderThreadMeta(); return; }
    if (act === 'project') { st.menuMode = 'picker'; rerenderMenuKeepPos(); return; }
    if (act === 'pin') { c.pinned = !c.pinned; save(); st.listSig = ''; renderList(); closeConvMenu(); toast(c.pinned ? 'Беседа закреплена' : 'Беседа откреплена'); return; }
    if (act === 'archive') {
      c.archived = !c.archived; c.updatedAt = Date.now();
      if (!c.archived) { st.tab = 'all'; syncTabs(); }                       /* вернули из архива — показать в «Все» */
      if (c.archived && st.cur && st.cur.id === id) { if (st.streaming) stop(); st.cur = null; discardPending(); }
      save(); st.listSig = ''; renderList(); renderThread(); closeConvMenu();
      toast(c.archived ? 'Беседа в архиве' : 'Беседа возвращена из архива'); return;
    }
    if (act === 'rename') { closeConvMenu(); startRename(id); return; }
    if (act === 'export') { exportConv(id); closeConvMenu(); return; }
    if (act === 'clear') {
      if (st.streaming) stop();
      purgeFiles(id); Term.reset(id);
      c.messages = []; c.updatedAt = Date.now();
      if (st.cur && st.cur.id === id) discardPending();
      save(); st.listSig = ''; renderList(); renderThread(); closeConvMenu(); toast('История очищена'); return;
    }
    if (act === 'delete') {
      if (!st.confirmDel) { st.confirmDel = true; rerenderMenuKeepPos(); clearTimeout(st.confirmT); st.confirmT = setTimeout(function () { st.confirmDel = false; if (!el.convMenu.hidden) rerenderMenuKeepPos(); }, 3500); return; }
      purgeFiles(id); Term.reset(id); closeConvMenu(); delConv(id); return;
    }
  }
  function inlineRename(container, sel, initial, onDone) {
    var target = container.querySelector(sel); if (!target) return;
    var input = document.createElement('input'); input.className = 'aconv-edit'; input.value = initial || ''; input.maxLength = 60; input.setAttribute('aria-label', 'Название');
    target.replaceWith(input); input.focus(); input.select();
    var finished = false;
    function done(keep) {
      if (finished) return; finished = true;
      if (keep) { var v = input.value.replace(/\s+/g, ' ').trim(); if (v) onDone(v); }
      saveNow(); st.listSig = ''; renderList(); renderThreadMeta();
    }
    input.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); done(false); } });
    input.addEventListener('blur', function () { done(true); });
    input.addEventListener('click', function (e) { e.stopPropagation(); });
  }
  function startRename(id) {
    var c = findConv(id), row = el.convList.querySelector('.aconv[data-id="' + id + '"]'); if (!c || !row) return;
    inlineRename(row, '.aconv-title', c.title || '', function (v) { c.title = v; });
  }
  function startProjRename(id) {
    var p = findProj(id), row = el.convList.querySelector('.aproj[data-proj="' + id + '"]'); if (!p || !row) return;
    inlineRename(row, '.aproj-name', p.name || '', function (v) { p.name = v; });
  }
  function download(blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function exportConv(id) {
    var c = findConv(id); if (!c) return;
    var p = c.project && findProj(c.project);
    var md = '# ' + (c.title || 'Беседа') + '\n\n_' + new Date(c.createdAt || Date.now()).toLocaleString('ru-RU') + ' · MfiSerli AI' + (p ? ' · проект «' + p.name + '»' : '') + '_\n\n';
    c.messages.forEach(function (m) {
      if (m.role === 'user') { md += '**Вы:** ' + (m.files && m.files.length ? '[' + m.files.map(function (f) { return f.name; }).join(', ') + '] ' : '') + m.content + '\n\n'; return; }
      if (m.kind === 'image') { md += '**MfiSerli ' + tier(m.modelId || st.model).short + ':** изображение по описанию «' + (m.imagePrompt || '') + '»\n\n'; return; }
      if (m.reasoning) md += '<details><summary>Размышления</summary>\n\n' + m.reasoning + '\n\n</details>\n\n';
      md += '**MfiSerli ' + tier(m.modelId || st.model).short + ':** ' + (m.content || (m.status === 'error' ? '_ошибка: ' + (m.error || '') + '_' : '')) + '\n\n';
    });
    download(new Blob([md], { type: 'text/markdown;charset=utf-8' }), String(c.title || 'beseda').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60) + '.md');
    toast('Беседа сохранена в .md');
  }

  /* ---------- директория файлов (панель справа) ---------- */
  function fileIcon(f) {
    if (/^image\//.test(f.type || '')) return I.img;
    if (/pdf|word|excel|sheet|opendocument/.test(f.type || '')) return I.sheet;
    if (/\.(csv|tsv)$/i.test(f.name || '')) return I.sheet;
    if (/\.(zip|gz|7z|rar|mp3|wav|ogg|mp4|mov)$/i.test(f.name || '') || /^(audio|video)\//.test(f.type || '')) return I.box;
    if (/\.(js|mjs|cjs|jsx|ts|tsx|py|java|kt|c|cpp|h|hpp|cs|go|rs|rb|php|sh|bash|ps1|sql|html?|css|scss)$/i.test(f.name || '')) return I.code;
    return I.doc;
  }
  function chipHtml(f, o) {
    o = o || {};
    return '<span class="fchip' + (o.open ? ' as-btn' : '') + (o.busy ? ' is-busy' : '') + '" data-file="' + esc(f.id || f.tmpId || '') + '"' + (o.open ? ' title="Открыть ' + esc(f.name) + '" role="button" tabindex="0"' : '') + '>' +
      '<span class="fi">' + fileIcon(f) + '</span>' +
      '<span class="fn">' + esc(f.name) + '</span>' +
      '<span class="fs">' + (o.busy ? '…' : fmtSize(f.size)) + '</span>' +
      (o.x ? '<button type="button" class="fx" data-file-x="' + esc(f.id || f.tmpId || '') + '" title="Убрать" aria-label="Убрать файл">' + I.x + '</button>' : '') +
      '</span>';
  }
  function dirFiles(convId) { return st.files.filter(function (f) { return f.conv === convId; }); }
  function renderDir() {
    var c = st.cur;
    var show = !!c;
    el.aiDir.hidden = !show; el.dirBtn.hidden = !show;
    if (!show) { el.shell.classList.remove('dir-open'); el.dirBackdrop.hidden = true; return; }
    var files = dirFiles(c.id);
    var sum = files.reduce(function (a, f) { return a + (f.size || 0); }, 0);
    el.dirCount.textContent = files.length + ' ' + plural(files.length, 'файл', 'файла', 'файлов');
    el.dirSize.textContent = files.length ? '· ' + fmtSize(sum) : '';
    el.dirBtnN.textContent = files.length ? String(files.length) : '';
    el.dirBtnN.hidden = !files.length;
    var open = window.innerWidth <= 1100 ? !!st.dirPeek : st.dirOpen;
    el.dirBtn.setAttribute('aria-pressed', open ? 'true' : 'false');
    el.dirBtn.classList.toggle('is-on', open);
    el.shell.classList.toggle('dir-open', open);
    el.dirBackdrop.hidden = !(open && window.innerWidth <= 1100);
    el.dirList.innerHTML = files.length ? files.map(function (f) { return chipHtml(f, { x: true, open: true }); }).join('')
      : '<div class="adir-empty">Файлов пока нет — прикрепите скрепкой, перетащите в окно или вставьте длинный текст (станет .txt). Текстовые файлы модель прочитает при ответе, а в терминале они доступны в <code>./files</code>.</div>';
  }
  /* ---- хранилище: общее (30 МБ / 7 дней) или свой Supabase ---- */
  function setStorage(r) { if (r && (r.backend || r.quotaMb != null)) st.storage = { backend: r.backend || (r.supabase ? 'supabase' : 't3'), quotaMb: r.quotaMb, ttlDays: r.ttlDays, used: r.used, usedMb: r.usedMb, supabase: r.supabase || null, backends: r.backends || null }; renderStore(); }
  function renderStore() {
    var s = st.storage; if (!el.storeName) return;
    var own = s && s.backend === 'supabase' && s.supabase;
    el.storeDot.className = 'adir-store-dot' + (own ? ' is-own' : (!s || s.backend === 'local' ? ' is-off' : ''));
    if (el.menuStorageState) el.menuStorageState.textContent = own ? 'свой Supabase' : (s && s.backend === 'local' ? 'сервер (временно)' : 'общее, 30 МБ / 7 дней');
    el.storeName.textContent = own ? ('Supabase · ' + s.supabase.bucket) : 'Общее хранилище';
    var usedB = s && s.used != null ? s.used : (s && s.usedMb != null ? Math.round(s.usedMb * 1048576) : 0); var total = s && s.backend !== 'local' ? Number(s.quotaMb) : 0; var used = usedB / 1048576;
    if (own) { el.storeQuota.textContent = fmtSize(usedB) + ' · без лимита'; el.storeBarWrap.hidden = true; el.storeNote.textContent = 'Файлы в вашем проекте ' + s.supabase.url.replace(/^https:\/\//, '') + ', ключ ' + s.supabase.keyHint + '. Хранение бессрочное.'; el.sbBtn.textContent = 'Настроить Supabase'; }
    else if (s && s.backend === 'local') { el.storeQuota.textContent = ''; el.storeBarWrap.hidden = true; el.storeNote.textContent = 'Облачное хранилище временно недоступно — файлы хранятся на сервере.'; el.sbBtn.textContent = 'Подключить свой Supabase'; }
    else { var pct = total ? Math.min(100, Math.round(used / total * 100)) : 0; el.storeQuota.textContent = fmtSize(usedB) + ' из ' + total + ' МБ'; el.storeBarWrap.hidden = false; el.storeBar.style.width = pct + '%'; el.storeBarWrap.className = 'adir-store-bar' + (pct >= 100 ? ' is-full' : pct >= 80 ? ' is-high' : ''); el.storeNote.textContent = 'Файлы хранятся ' + (s && s.ttlDays || 7) + ' дней, затем удаляются автоматически.'; el.sbBtn.textContent = 'Подключить свой Supabase'; }
  }
  /* ============================ коннекторы ============================ */
  var connState = { list: [], help: {}, busy: {}, focus: '' };
  function connOf(kind) { for (var i = 0; i < connState.list.length; i++) if (connState.list[i].kind === kind) return connState.list[i]; return null; }
  function renderConnBadge() {
    var n = connState.list.filter(function (c) { return c.connected; }).length;
    el.connCount.hidden = !n; if (n) el.connCount.textContent = n;
    el.connBtn.classList.toggle('is-on', n > 0);
  }
  function loadConn() {
    return call('ai/connectors').then(function (d) {
      connState.list = (d && d.connectors) || []; connState.help = (d && d.help) || {}; renderConnBadge(); renderConn(); return d;
    }, function () { connState.list = []; renderConnBadge(); });
  }
  function brandIco(kind) {
    var t = document.getElementById('connIcons'); var n = t && t.content.querySelector('[data-kind="' + kind + '"]');
    return n ? n.outerHTML : '';
  }
  function connCard(c) {
    var h = connState.help[c.kind] || {};
    var busy = connState.busy[c.kind];
    var body;
    if (busy === 'check') body = '<div class="cm-note"><span class="spin"></span> Проверяю токен…</div>';
    else if (busy === 'drop') body = '<div class="cm-note">Отключаю…</div>';
    else if (c.connected) body =
      '<div class="cm-who"><span class="cm-login">' + esc(c.user || c.login) + '</span>' + (c.login && c.login !== c.user ? '<span class="cm-at">@' + esc(c.login) + '</span>' : '') + '<span class="cm-ok">' + (c.ok === false ? 'токен не принят' : 'подключено') + '</span></div>' +
      '<div class="cm-hint-line">Токен ' + esc(c.hint || '') + (c.checkedAt ? ' · проверен ' + timeAgo(c.checkedAt) : '') + '</div>' +
      (c.ok === false && c.error ? '<div class="cm-err">' + esc(c.error) + '</div>' : '') +
      '<div class="cm-row"><button type="button" class="cm-btn" data-ccheck="' + c.kind + '">Проверить</button>' +
        '<button type="button" class="cm-btn" data-creplace="' + c.kind + '">Заменить токен</button>' +
        '<button type="button" class="cm-btn is-danger" data-cdrop="' + c.kind + '">Отключить</button></div>' +
      ((c.meta && c.meta.publicRepos != null) ? '<div class="cm-tags"><span class="cm-tag">' + (c.meta.publicRepos || 0) + ' публичных репозиториев</span></div>' : '');
    else body =
      '<form class="cm-form" data-cform="' + c.kind + '">' +
        '<label class="cm-lab" for="ct_' + c.kind + '">' + esc(h.tokenLabel || 'Токен') + '</label>' +
        '<input class="cm-inp" id="ct_' + c.kind + '" name="token" type="password" autocomplete="off" spellcheck="false" placeholder="' + esc(h.placeholder || '') + '">' +
        '<div class="cm-hint-line">' + esc(h.hint || '') + ' ' + (h.url ? '<a href="' + esc(h.url) + '" target="_blank" rel="noopener noreferrer">Где взять токен</a>' : '') + '</div>' +
        (h.scopes && h.scopes.length ? '<div class="cm-tags">' + h.scopes.map(function (x) { return '<span class="cm-tag">' + esc(x) + '</span>'; }).join('') + '</div>' : '') +
        '<div class="cm-row"><button type="submit" class="cm-btn is-primary"' + (connState.busy[c.kind] === 'save' ? ' disabled' : '') + '>' + (connState.busy[c.kind] === 'save' ? 'Проверяю…' : 'Подключить') + '</button></div>' +
        '<div class="cm-err" hidden></div>' +
      '</form>';
    return '<section class="cm-card' + (c.connected ? ' is-on' : '') + '" data-kind="' + c.kind + '">' +
      '<header class="cm-card-h">' + brandIco(c.kind) + '<div><h3>' + esc(c.name) + '</h3><span class="cm-host">' + esc(c.host) + '</span></div><span class="cm-state' + (c.connected ? ' is-on' : '') + '">' + (c.connected ? 'подключён' : 'не подключён') + '</span></header>' +
      '<div class="cm-card-b">' + body + '</div></section>';
  }
  function renderConn() {
    if (!el.connBody) return;
    var list = connState.list;
    if (!list || !list.length) list = [{ kind: 'github', name: 'GitHub', host: 'github.com', connected: false }, { kind: 'vercel', name: 'Vercel', host: 'vercel.com', connected: false }];
    try { el.connBody.innerHTML = list.map(function (c) { return connCard(c); }).join(''); }
    catch (e) { console.error('renderConn fail:', e && e.message); }
    setTimeout(function () { var f = el.connBody.querySelector('[data-kind="' + connState.focus + '"] .cm-inp'); if (f) f.focus(); }, 20);
  }
  function openConn(kind) {
    connState.focus = kind || ''; el.connModal.hidden = false; el.connBtn.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    if (!connState.list.length) loadConn(); else renderConn();
  }
  function closeConn() { el.connModal.hidden = true; el.connBtn.setAttribute('aria-expanded', 'false'); document.body.style.overflow = ''; el.connBtn.focus(); }
  function connErrOf(form, text) { var e = form && form.querySelector('.cm-err'); if (!e) return; e.hidden = !text; if (text) e.textContent = text; }

  async function openSb() {
    var s = st.storage && st.storage.supabase;
    el.sbUrl.value = s ? s.url : ''; el.sbKey.value = ''; el.sbBucket.value = s ? s.bucket : '';
    el.sbOff.hidden = !s; el.sbMsg.hidden = true; el.sbSave.disabled = false;
    el.sbModal.hidden = false; setTimeout(function () { (s ? el.sbBucket : el.sbUrl).focus(); }, 30);
  }
  function closeSb() { el.sbModal.hidden = true; }
  function sbMsgShow(text, isOk) { el.sbMsg.hidden = !text; el.sbMsg.className = 'sb-msg ' + (isOk ? 'is-ok' : 'is-err'); el.sbMsg.textContent = text; }
  async function saveStorage(body, method) {
    el.sbSave.disabled = true; sbMsgShow(method === 'DELETE' ? 'Отключаю…' : 'Проверяю доступ к бакету…', true);
    try {
      var r = await call('ai/storage', { method: method || 'PUT', body: body });
      if (!r || r.ok === false) throw new Error((r && r.error) || 'сервер не принял настройки');
      var fl = await call('ai/files'); if (fl && Array.isArray(fl.files)) { st.files = fl.files; setStorage(fl); renderDir(); }
      sbMsgShow(method === 'DELETE' ? 'Своё хранилище отключено — файлы снова идут в общее.' : 'Готово: новые файлы сохраняются в ваш Supabase.', true);
      setTimeout(closeSb, 700); toast(method === 'DELETE' ? 'Supabase отключён' : 'Supabase подключён');
    } catch (e) { sbMsgShow(e.message || 'ошибка', false); }
    finally { el.sbSave.disabled = false; }
  }
  if (el.sbBtn) {
    el.sbBtn.addEventListener('click', openSb);
    el.sbModal.addEventListener('click', function (e) { if (e.target.closest('[data-sb-close]')) closeSb(); });
    el.sbForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var url = el.sbUrl.value.trim(), key = el.sbKey.value.trim(), bucket = el.sbBucket.value.trim();
      if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) return sbMsgShow('URL проекта выглядит так: https://xxxx.supabase.co', false);
      if (!key && el.sbOff.hidden) return sbMsgShow('Вставьте ключ проекта', false);
      if (!/^[a-z0-9][a-z0-9_-]{1,99}$/i.test(bucket)) return sbMsgShow('Имя бакета: латиница, цифры, «-» и «_»', false);
      saveStorage({ url: url, key: key, bucket: bucket }, 'PUT');
    });
    el.sbOff.addEventListener('click', function () { saveStorage(null, 'DELETE'); });
    if (el.menuStorage) el.menuStorage.addEventListener('click', function (e) { e.stopPropagation(); closeMenus(); openSb(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !el.sbModal.hidden) closeSb(); });
  }
  function toggleDir(force) {
    if (window.innerWidth <= 1100) st.dirPeek = typeof force === 'boolean' ? force : !st.dirPeek; else st.dirOpen = typeof force === 'boolean' ? force : !st.dirOpen;
    save(); renderDir();
  }
  function readB64(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { var s = String(fr.result || ''); resolve(s.slice(s.indexOf(',') + 1)); };
      fr.onerror = function () { reject(new Error('не удалось прочитать файл')); };
      fr.readAsDataURL(file);
    });
  }
  function addFiles(list, silent) {
    list = Array.prototype.slice.call(list || []).slice(0, 8);
    if (!list.length) return;
    if (!Auth.token()) return;
    var conv = st.cur ? st.cur.id : st.nextConvId;
    (function next() {
      var f = list.shift(); if (!f) return;
      if (f.size > FILE_MAX) { toast('«' + f.name + '» больше 5 МБ — не прикреплено', true); return next(); }
      if (!f.size) { toast('«' + f.name + '» пустой', true); return next(); }
      var chip = { tmpId: uid(), id: null, name: f.name, size: f.size, type: f.type, conv: conv, busy: true };
      st.pending.push(chip); renderChips(); updateSendState();
      readB64(f)
        .then(function (b64) { return call('ai/files', { method: 'POST', body: { name: f.name, type: f.type, size: f.size, conv: conv, data: b64 } }); })
        .then(function (r) {
          if (!r || !r.file) throw new Error((r && r.error) || 'сервер не принял файл');
          var i = st.pending.indexOf(chip); if (i >= 0) st.pending[i] = r.file;
          st.files.unshift(r.file); renderChips(); renderDir(); updateSendState();
          if (!silent) toast('Файл «' + r.file.name + '» прикреплён' + (r.file.textChars != null ? ' — текст будет прочитан' : ''));
          next();
        })
        .catch(function (e) {
          st.pending = st.pending.filter(function (x) { return x !== chip; }); renderChips(); updateSendState();
          toast('Не удалось прикрепить «' + f.name + '»: ' + (e.message || 'ошибка'), true);
          next();
        });
    })();
  }
  function renderChips() {
    el.fileChips.hidden = !st.pending.length;
    el.fileChips.innerHTML = st.pending.map(function (f) { return chipHtml(f, { x: true, busy: !f.id }); }).join('');
  }
  function removeFile(key) {
    var f = null; st.pending.some(function (x) { if (String(x.id || x.tmpId) === key) { f = x; return true; } return false; });
    if (f) { st.pending = st.pending.filter(function (x) { return x !== f; }); if (f.id) deleteRemote(f.id); renderChips(); updateSendState(); return; }
    var g = findFile(key); if (g) { deleteRemote(g.id); toast('Файл «' + g.name + '» удалён'); }
  }
  function deleteRemote(id) {
    st.files = st.files.filter(function (f) { return f.id !== id; }); renderDir();
    call('ai/files/' + id + '/delete', { method: 'POST' }).catch(function () {});
  }
  function purgeFiles(conv) {
    var ids = dirFiles(conv).map(function (f) { return f.id; });
    st.files = st.files.filter(function (f) { return f.conv !== conv; }); renderDir();
    if (ids.length) call('ai/files/purge', { method: 'POST', body: { conv: conv } }).catch(function () {});
  }
  function discardPending() {
    st.pending.slice().forEach(function (f) { if (f.id) deleteRemote(f.id); });
    st.pending = []; renderChips(); updateSendState();
  }
  async function openFile(id) {
    var f = findFile(id); if (!f) return;
    try {
      var r = await fetch((await apiBase()) + '/api/ai/files/' + encodeURIComponent(id), { headers: Auth.headers(), credentials: 'include' });
      if (!r.ok) throw new Error('не удалось открыть файл');
      var b = await r.blob(); var url = URL.createObjectURL(b);
      if (/^(image\/|application\/pdf|text\/)/.test(b.type)) window.open(url, '_blank');
      else download(b, f.name);
      setTimeout(function () { URL.revokeObjectURL(url); }, 90000);
    } catch (e) { toast(e.message || 'не удалось открыть файл', true); }
  }

  /* ---------- беседа ---------- */
  function renderThreadMeta() {
    var c = st.cur, t = tier(st.model);
    var proj = c && c.project && findProj(c.project);
    if (!c || !c.messages.length) {
      el.title.textContent = c ? (c.title || 'Новая беседа') : 'Новая беседа';
      el.meta.textContent = t.name + (proj ? ' · проект «' + proj.name + '»' : '');
      el.moreBtn.hidden = !c || !c.messages.length;
      return;
    }
    el.title.textContent = c.title || 'Беседа';
    el.meta.textContent = t.name + ' · ' + c.messages.length + ' ' + plural(c.messages.length, 'сообщение', 'сообщения', 'сообщений') + (proj ? ' · проект «' + proj.name + '»' : '') + (c.pinned ? ' · закреплена' : '');
    el.moreBtn.hidden = false;
  }
  function renderThread() {
    var c = st.cur;
    renderThreadMeta();
    var msgs = c ? c.messages : [];
    if (c) msgs.forEach(function (m) { if (!m.convId) m.convId = c.id; });
    if (!msgs.length) { el.msgs.innerHTML = ''; el.empty.hidden = false; el.empty.classList.remove('is-leaving'); st.leaving = false; placeComposer(true, true); renderDir(); toBottom(true); return; }
    if (st.hero && !st.leaving) leaveHero();
    el.msgs.innerHTML = msgs.map(msgHtml).join('');
    el.msgs.querySelectorAll('.msg.ai').forEach(function (n) { var m = findMsg(n.getAttribute('data-id')); if (m) mountSpecials(n, m); });
    renderDir();
    toBottom(true);
  }
  /* композер: центр (hero) ↔ низ; переезд анимируется FLIP-ом по реальным координатам */
  function placeComposer(hero, animate) {
    var comp = el.composer;
    var target = hero ? el.heroBox : el.composerWrap;
    if (st.hero === hero && comp.parentNode === target) return;
    var first = comp.getBoundingClientRect();
    st.hero = hero;
    comp.classList.toggle('is-hero', hero);
    el.thread.classList.toggle('is-hero', hero);
    target.appendChild(comp);
    if (!animate || !st.booted || reduceMotion()) return;
    var last = comp.getBoundingClientRect();
    var dx = first.left - last.left, dy = first.top - last.top, sx = last.width ? first.width / last.width : 1;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < .01) return;
    comp.style.transition = 'none';
    comp.style.transformOrigin = 'top left';
    comp.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',1)';
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      comp.style.transition = 'transform .62s cubic-bezier(.22,.8,.26,1)';
      comp.style.transform = '';
      setTimeout(function () { comp.style.transition = ''; comp.style.transformOrigin = ''; }, 680);
    }); });
  }
  function leaveHero() {
    st.leaving = true;
    placeComposer(false, true);
    el.empty.classList.add('is-leaving');
    setTimeout(function () { el.empty.hidden = true; el.empty.classList.remove('is-leaving'); st.leaving = false; }, 340);
  }
  function nodeOf(id) { return el.msgs.querySelector('.msg[data-id="' + id + '"]'); }
  /* файлы беседы грузятся после первого рендера — перезапускаем терминалы, чтобы ~/files был непустым */
  function remountTerminals() {
    var boxes = el.msgs.querySelectorAll('.term[data-cmds]'); if (!boxes.length) return;
    var c = st.cur; if (!c) return;
    c.messages.forEach(function (m) { if (m.termRuns) m.termRuns = {}; });
    boxes.forEach(function (box) { var n = box.closest('.msg'); var m = n && findMsg(n.getAttribute('data-id')); if (m && n) refreshNode(m); });
  }

  /* ---------- блоки действий: Файлы, Размышления ---------- */
  function stateIco(status) { return status === 'running' ? '<span class="spin"></span>' : status === 'error' ? I.err : I.check; }
  function filesBlock(m) {
    var a = m.actions && m.actions.files; if (!a) return '';
    var items = a.items || [];
    var running = a.status === 'running';
    var open = running || !!m.openFiles;
    return '<details class="ab ab-files' + (open ? ' is-open' : '') + '" data-ab="files"' + (open ? ' open data-auto="1"' : '') + '>' +
      '<summary><span class="ab-ico">' + I.folder + '</span><b>Файлы</b>' +
        '<span class="ab-sub">' + items.length + ' ' + plural(items.length, 'файл', 'файла', 'файлов') + (running ? ' · читаю…' : ' · ' + items.filter(function (x) { return x.read; }).length + ' прочитано' + (a.ms ? ' · ' + fmtMs(a.ms) : '')) + '</span>' +
        '<span class="ab-state">' + stateIco(a.status) + '</span></summary>' +
      '<ul class="ab-list">' + items.map(function (f) {
        return '<li><span class="fi">' + fileIcon({ name: f.name, type: '' }) + '</span><span class="fn">' + esc(f.name) + '</span><span class="fs">' + fmtSize(f.size) + '</span><span class="fr' + (f.read ? ' is-ok' : '') + '">' + (f.read ? 'прочитан' : 'только имя') + '</span></li>';
      }).join('') + '</ul></details>';
  }
  function reasonBlock(m) {
    var running = m.status === 'running' && !m.answerStarted;
    var a = m.actions && m.actions.think;
    var open = running || !!m.reasonOpen;
    var ms = (a && a.ms) || m.reasonMs;
    return '<details class="ab ab-reason' + (open ? ' is-open' : '') + '" data-ab="reason"' + (open ? ' open data-auto="1"' : '') + '>' +
      '<summary><span class="ab-ico">' + I.spark + '</span><b>Размышления</b>' +
        (running ? '<span class="live"><i></i><i></i><i></i></span>' : (ms ? '<span class="ab-sub">· ' + fmtMs(ms) + '</span>' : '')) +
        '<span class="ab-state">' + (running ? '<span class="spin"></span>' : I.check) + '</span></summary>' +
      '<div class="ab-reason-text">' + esc(m.reasoning || '') + '</div></details>';
  }
  function connBlocks(m) {
    var a = m.actions || {}, out = '';
    Object.keys(a).forEach(function (id) {
      var x = a[id]; if (!x || (x.kind !== 'conn' && x.kind !== 'wait')) return;
      var running = x.status === 'running';
      var isErr = x.status === 'error';
      var items = x.items || [];
      var open = running || !!x.open;
      out += '<details class="ab ab-conn' + (open ? ' is-open' : '') + (isErr ? ' is-err' : '') + '" data-ab="conn" data-call="' + esc(id) + '"' + (open ? ' open data-auto="1"' : '') + '>' +
        '<summary><span class="ab-ico">' + (String(x.tool || '').indexOf('vercel') === 0 ? I.bolt : I.branch) + '</span><b>' + esc(x.title || 'Коннектор') + '</b>' +
          '<span class="ab-sub">' + esc(x.summary || (items.length ? items.length + ' ' + plural(items.length, 'запись', 'записи', 'записей') : '')) + (running ? (x.summary ? ' · ' : '') + 'запрашиваю…' : '') + '</span>' +
          '<span class="ab-state">' + (running ? '<span class="spin"></span>' : (isErr ? I.err : I.check)) + '</span></summary>' +
        (isErr ? '<div class="ab-err">' + esc(x.error || 'не удалось получить данные') + (x.needsConnect ? ' <button type="button" class="ab-connect" data-connect="' + esc(x.needsConnect) + '">Подключить</button>' : '') + '</div>' :
          (items.length ? '<ul class="ab-list ab-conn-list">' + items.map(function (it) {
            return '<li><span class="fn">' + esc(it.name || '') + '</span>' + (it.sub ? '<span class="fs ab-sub2">' + esc(it.sub) + '</span>' : '') + (it.right ? '<span class="fr">' + esc(it.right) + '</span>' : '') + '</li>';
          }).join('') + '</ul>' : (x.summary ? '<div class="ab-err ab-okline">' + esc(x.summary) + '</div>' : ''))) +
        ((x.actions && x.actions.length && !running && !isErr) ? '<div class="ab-more">' + x.actions.map(function (ac, i) {
          return '<button type="button" class="ai-act" data-tool="' + esc(ac.tool || '') + '" data-args="' + esc(JSON.stringify(ac.args || {})) + '">' + esc(ac.label || 'Открыть') + '</button>';
        }).join('') + '</div>' : '') +
        '</details>';
    });
    return out;
  }
  function blocksHtml(m) {
    var h = filesBlock(m);
    if (m.reasoning || (m.status === 'running' && m.reasoningStarted)) h += reasonBlock(m);
    h += connBlocks(m);
    return h ? '<div class="ab-wrap">' + h + '</div>' : '';
  }
  function updateBlocks(m) {
    var n = nodeOf(m.id); if (!n) return;
    var body = n.querySelector('.msg-body'); if (!body) return;
    var html = blocksHtml(m);
    var old = body.querySelector('.ab-wrap');
    if (old) { if (html) { var t = document.createElement('div'); t.innerHTML = html; body.replaceChild(t.firstChild, old); } else old.remove(); }
    else if (html) { var t2 = document.createElement('div'); t2.innerHTML = html; body.insertBefore(t2.firstChild, body.firstChild); }
    toBottom(false);
  }
  function statusHtml(m) {
    if (m.status !== 'running') return '';
    var what = m.answerStarted ? 'пишу' : m.reasoningStarted ? 'размышляю' : (m.actions && m.actions.files && m.actions.files.status === 'running') ? 'читаю файлы' : 'думаю';
    return '<div class="ai-status"><span class="ai-dots"><i></i><i></i><i></i></span>' + what + '…</div>';
  }
  function statsHtml(m) {
    if (m.kind === 'image') return '<span class="ai-stats">' + (m.imgW && m.imgH ? m.imgW + ' × ' + m.imgH : '768 × 768') + (m.seed != null ? ' · вариант ' + (m.seed % 1000) : '') + (m.status === 'error' ? ' · <span class="err">' + esc(m.error || 'ошибка') + '</span>' : '') + '</span>';
    if (m.status === 'running') return '';
    if (m.status === 'error') return '<span class="ai-stats"><span class="err">' + esc(m.error || 'ошибка') + '</span></span>';
    var u = m.usage || {};
    var out = u.completion_tokens || tok(m.content);
    var parts = [fmtNum(out) + ' ' + plural(out, 'токен', 'токена', 'токенов')];
    if (m.status === 'stopped') parts.push('остановлено');
    if (m.ms) parts.push(fmtMs(m.ms));
    if (m.reasoningStarted || m.reasoning) parts.push(m.reasonMs ? 'размышлял ' + fmtMs(m.reasonMs) : 'с размышлениями');
    return '<span class="ai-stats">' + esc(parts.join(' · ')) + '</span>';
  }
  function imgcardHtml(prompt, seed) {
    return '<div class="imgcard-inner" data-key="' + esc(prompt + '|' + seed) + '">' +
      '<div class="imgcard-bar"><span class="ab-ico">' + I.img + '</span><b>Изображение</b><span class="ab-sub">' + (seed != null ? 'вариант ' + (seed % 1000) : '') + '</span><span class="imgcard-tools">' +
        '<button type="button" class="ai-act" data-act="variant" title="Другой вариант">' + I.shuffle + 'Вариант</button>' +
        '<button type="button" class="ai-act" data-act="saveimg" title="Скачать">' + I.download + 'Скачать</button></span></div>' +
      '<div class="imgcard-body is-loading"><div class="imgcard-shimmer"></div><span class="imgcard-note">Рисую…</span><img alt="" hidden></div>' +
      '<figcaption>' + esc(prompt) + '</figcaption></div>';
  }
  function msgHtml(m) {
    if (m.role === 'user') {
      var files = (m.files || []).map(function (f) { return chipHtml(f, { open: true }); }).join('');
      var text = m.content ? esc(m.content) : '';
      return '<div class="msg user" data-id="' + esc(m.id) + '"><div class="bubble' + (text ? '' : ' files-only') + '">' + text + (files ? '<div class="msg-files">' + files + '</div>' : '') + '</div></div>';
    }
    var running = m.status === 'running';
    var cls = 'msg ai' + (running ? ' is-streaming' : '') + (m.kind === 'image' ? ' is-image' : '');
    var actions = running ? '' :
      '<span class="ai-actions">' +
        (m.kind === 'image' ? '' : (m.content ? '<button type="button" class="ai-act" data-act="copy" title="Скопировать ответ">' + I.copy + 'Копировать</button>' : '')) +
        '<button type="button" class="ai-act" data-act="regen" title="' + (m.kind === 'image' ? 'Нарисовать заново' : 'Спросить ещё раз') + '">' + I.regen + (m.kind === 'image' ? 'Заново' : 'Ещё раз') + '</button>' +
      '</span>';
    var tag = '<span class="ai-tag gold">' + esc(tier(m.modelId || st.model).short) + '</span>';
    var body;
    if (m.kind === 'image') {
      body = (m.status === 'error' ? '<div class="ai-status is-error">' + I.err + esc(m.error || 'не удалось') + ' <button type="button" class="ai-act" data-act="regen">Повторить</button></div>' : '') +
        '<figure class="imgcard">' + imgcardHtml(m.imagePrompt || '', m.seed) + '</figure>' +
        '<div class="ai-foot">' + statsHtml(m) + actions + tag + '</div>';
    } else {
      var txt = m.content ? md(m.content) : '';
      body = blocksHtml(m) + statusHtml(m) +
        '<div class="ai-text' + (txt ? '' : ' is-empty') + '">' + txt + '</div>' +
        '<div class="ai-foot">' + statsHtml(m) + actions + tag + '</div>';
    }
    return '<div class="' + cls + '" data-id="' + esc(m.id) + '">' +
      '<div class="msg-av"><img src="/assets/img/logo-ai-64.png" width="32" height="32" alt=""></div>' +
      '<div class="msg-body">' + body + '</div></div>';
  }
  function refreshNode(m) {
    var n = nodeOf(m.id); if (!n) return;
    var tmp = document.createElement('div'); tmp.innerHTML = msgHtml(m);
    n.parentNode.replaceChild(tmp.firstChild, n);
    mountSpecials(nodeOf(m.id), m);
    toBottom(false);
  }
  /* терминал-блоки и карточки изображений внутри текста: исполняются один раз, результат кэшируется на сообщении */
  function mountSpecials(n, m) {
    if (!n) return;
    m.termRuns = m.termRuns || {};
    n.querySelectorAll('.term[data-cmds]').forEach(function (box) {
      var key = box.getAttribute('data-cmds'); if (!key || key === '[]') return;
      var folded = !!(m.termFold && m.termFold[key]);
      var apply = function (html) { box.innerHTML = html; box.className = 'term' + (m.termFold && m.termFold[key] ? ' is-collapsed' : ''); };
      if (m.termRuns[key]) { apply(m.termRuns[key]); return; }
      var cmds; try { cmds = JSON.parse(key); } catch (e) { cmds = []; }
      var files = dirFiles(m.convId);
      apply(termHtml(cmds, '', 'running', folded));
      Term.run(m.convId, files, cmds).then(function (r) {
        m.termRuns[key] = termHtml(cmds, r.html, r.code, folded);
        if (!m.termText) m.termText = {};
        if (!m.termOrder) m.termOrder = [];
        if (m.termText[key] == null) m.termOrder.push(key);
        m.termText[key] = r.text || '';
        m._termOut = null;
        if (document.body.contains(box)) apply(m.termRuns[key]);
        if (m.status === 'done' && !m.contBusy && !m.termContinued) maybeContinueAfterTerm(m);
      });
    });
    n.querySelectorAll('.imgcard[data-prompt]').forEach(function (box) {
      var prompt = box.getAttribute('data-prompt') || '';
      if (!m.imgSeeds) m.imgSeeds = {};
      var idx = Array.prototype.indexOf.call(n.querySelectorAll('.imgcard[data-prompt]'), box);
      if (m.imgSeeds[idx] == null) m.imgSeeds[idx] = Math.floor(Math.random() * 1e6);
      if (!box.dataset.mounted) { box.innerHTML = imgcardHtml(prompt, m.imgSeeds[idx]); box.dataset.mounted = '1'; }
      loadImg(box.querySelector('.imgcard-inner'), prompt, m.imgSeeds[idx]);
    });
    if (m.kind === 'image') { var ic = n.querySelector('.imgcard-inner'); if (ic) loadImg(ic, m.imagePrompt || '', m.seed); }
  }
  var TERM_CHEV = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function termHtml(cmds, outHtml, code, folded) {
    var running = code === 'running';
    var n = (cmds || []).length;
    return '<button type="button" class="term-bar" data-term-fold aria-expanded="' + (folded ? 'false' : 'true') + '"><span class="term-dot"></span><b>Терминал</b>' +
      '<span class="term-sub">песочница в браузере · ./files — файлы беседы</span>' +
      '<span class="term-code' + (running ? '' : code ? ' is-err' : ' is-ok') + '">' + (running ? 'выполняю…' : 'exit ' + code) + '</span>' +
      '<span class="term-fold-hint">' + (folded ? 'развернуть' : 'свернуть') + '</span>' +
      '<span class="term-fold">' + TERM_CHEV + '</span></button>' +
      '<pre class="term-body">' + outHtml + (running ? '<span class="tl tl-cmd"><span class="tp">$</span> <span class="cursor"></span></span>' : '') + '</pre>';
  }
  /* ---------- обрезка: убираем вотермарк генератора в правом нижнем углу ----------
     pollinations присылает 768×768 с плашкой внизу справа. Режем нижние ~14% картинки
     и сдвигаем композицию чуть вверх: видимый результат — чистое изображение без знака.
     Кроп делается на canvas (клиент), сервер отдаёт как есть — так работает и «Скачать». */
  var CROP_BOTTOM = 0.145;      /* доля высоты, где лежит вотермарк */
  var CROP_MIN_W = 384;         /* не режем мельче этого — иначе совсем теряем качество */
  function cropBlob(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob), im = new Image();
      im.onload = function () {
        try {
          var w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
          var cut = Math.round(h * CROP_BOTTOM), keep = h - cut;
          if (!w || !keep || w < CROP_MIN_W || keep < CROP_MIN_W) { URL.revokeObjectURL(url); return resolve(blob); }
          var cv = document.createElement('canvas'); cv.width = w; cv.height = keep;
          var ctx = cv.getContext('2d');
          /* режем именно нижнюю полосу: верх сохраняем, низ обрезаем ровно по watermark */
          ctx.drawImage(im, 0, 0, w, keep, 0, 0, w, keep);
          /* наш вотермарк «MfiSerli AI» — правый нижний угол */
          try {
            var fs = Math.max(14, Math.round(w * 0.030));
            ctx.font = '600 ' + fs + 'px Manrope, Arial, sans-serif';
            var label = 'MfiSerli AI';
            var tw = ctx.measureText(label).width;
            var padX = Math.round(fs * 0.9), padY = Math.round(fs * 0.55);
            var bx = w - tw - padX * 2, by = keep - fs - padY * 2;
            ctx.fillStyle = 'rgba(10, 10, 12, 0.42)';
            if (ctx.roundRect) {
              ctx.beginPath();
              ctx.roundRect(bx, by, tw + padX * 2, fs + padY * 2, Math.round(fs * 0.42));
              ctx.fill();
            } else {
              ctx.fillRect(bx, by, tw + padX * 2, fs + padY * 2);
            }
            ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, bx + padX, by + (fs + padY * 2) / 2);
          } catch (e2) {}
          URL.revokeObjectURL(url);
          if (cv.toBlob) cv.toBlob(function (b) { resolve(b || blob); }, 'image/jpeg', 0.92);
          else resolve(blob);
        } catch (e) { try { URL.revokeObjectURL(url); } catch (e2) {} resolve(blob); }
      };
      im.onerror = function () { try { URL.revokeObjectURL(url); } catch (e) {} resolve(blob); };
      im.src = url;
    });
  }
  async function loadImg(card, prompt, seed) {
    if (!card) return;
    var body = card.querySelector('.imgcard-body'), img = body.querySelector('img'), note = body.querySelector('.imgcard-note');
    var key = prompt + '|' + seed;
    var setUrl = function (url) { body.classList.remove('is-loading', 'is-waiting', 'is-error'); body.classList.add('is-ready'); img.src = url; img.hidden = false; card.dataset.url = url; if (note) note.textContent = '';
      /* запоминаем реальный размер — его же показываем в подписи под карточкой */
      img.onload = function () {
        var n = img.closest('.msg'), mm = n && findMsg(n.getAttribute('data-id'));
        if (mm && img.naturalWidth) { mm.imgW = img.naturalWidth; mm.imgH = img.naturalHeight; save(); }
        var st1 = n && n.querySelector('.ai-stats');   /* подпись под карточкой — реальные размеры после обрезки */
        if (st1 && img.naturalWidth) st1.textContent = img.naturalWidth + ' × ' + img.naturalHeight + (mm && mm.seed != null ? ' · вариант ' + (mm.seed % 1000) : '');
      };
    };
    if (imgCache[key]) { setUrl(imgCache[key]); return; }
    card.dataset.load = String((+card.dataset.load || 0) + 1); var token = card.dataset.load;   /* устаревшие попытки (пользователь нажал «Вариант») игнорируем */
    try {
      for (var attempt = 0; attempt < 2; attempt++) {
        var r = await fetch((await apiBase()) + '/api/ai/image?prompt=' + encodeURIComponent(prompt) + '&seed=' + seed + '&w=1024&h=1024', { headers: Auth.headers(), credentials: 'include' });
        if (r.status === 429 && attempt === 0) {                            /* бесплатный генератор: одна картинка в 45 с — ждём и повторяем сами */
          var d429 = await r.json().catch(function () { return {}; });
          var wait = Math.min(60, Math.max(5, +d429.retryAfter || 45));
          if (card.dataset.load !== token) return;
          if (note) { note.textContent = 'Генератор занят — повторю через ' + wait + ' с'; body.classList.add('is-waiting'); }
          await new Promise(function (res) { setTimeout(res, wait * 1000); });
          if (card.dataset.load !== token || !document.body.contains(card)) return;
          if (note) note.textContent = 'Рисую…'; body.classList.remove('is-waiting');
          continue;
        }
        break;
      }
      if (!r.ok) { var d = await r.json().catch(function () { return {}; }); throw new Error(d.error || ('HTTP ' + r.status)); }
      var b = await r.blob();
      b = await cropBlob(b);                                   /* убираем плашку генератора — каждое изображение чистое */
      if (card.dataset.load !== token) return;
      var url = URL.createObjectURL(b); imgCache[key] = url; setUrl(url);
    } catch (e) {
      body.classList.remove('is-loading'); body.classList.add('is-error'); if (note) note.textContent = 'Не удалось: ' + (e.message || 'ошибка');
    }
  }
  function renderMsgText(m) {
    var n = nodeOf(m.id); if (!n) return;
    var t = n.querySelector('.ai-text'); if (!t) return;
    var scroll = el.scroll, nearBottom = scroll ? (scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90) : true;
    var txt = m.content ? md(m.content) : '';
    t.innerHTML = txt;
    t.classList.toggle('is-empty', !txt);
    n.classList.toggle('is-streaming', m.status === 'running');
    if (scroll && nearBottom) toBottom(false);
  }
  function updateText(m) {
    var n = nodeOf(m.id); if (!n) return;
    var t = n.querySelector('.ai-text'); if (!t) return;
    t.innerHTML = md(m.content);
    t.classList.toggle('is-empty', !m.content);
    n.classList.toggle('is-streaming', m.status === 'running');
    var s = n.querySelector('.ai-status'); if (s) s.outerHTML = statusHtml(m);
    mountSpecials(n, m);
    toBottom(false);
  }
  var raf = 0;
  function scheduleText(m) { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; updateText(m); }); }

  /* ---------- поток ответа ---------- */
  function onEvent(m, ev) {
    if (!ev || !ev.type) return;
    if (ev.type === 'meta') {
      m.model = ev.modelName; m.modelId = ev.model; m.reasoningOn = !!ev.reasoning; m.live = !!ev.live;
      if (!ev.reasoning) m.reasoning = '';
      return;
    }
    if (ev.type === 'artefact-reset') { m.content = ''; m.answerStarted = false; m.artefactReset = true; renderMsgText(m); return; }   /* после вызова инструмента клиент перерисовывает ответ с нуля */
    if (ev.type === 'action') {
      m.actions = m.actions || {};
      var a = m.actions[ev.id] || (m.actions[ev.id] = { id: ev.id, kind: ev.kind, title: ev.title, status: 'running' });
      if (ev.title) a.title = ev.title; if (ev.status) a.status = ev.status; if (ev.ms != null) a.ms = ev.ms; if (ev.items) a.items = ev.items;
      if (ev.summary != null) a.summary = ev.summary; if (ev.error != null) a.error = ev.error; if (ev.needsConnect) a.needsConnect = ev.needsConnect; if (ev.actions) a.actions = ev.actions; if (ev.tool) a.tool = ev.tool;
      if (ev.id === 'think' && ev.status === 'running') m.reasoningStarted = true;
      if (ev.status === 'done' && !m.userToggled) { m.openFiles = false; m.reasonOpen = false; }
      updateBlocks(m);
      var s = nodeOf(m.id) && nodeOf(m.id).querySelector('.ai-status'); if (s) s.outerHTML = statusHtml(m);
      return;
    }
    if (ev.type === 'reasoning') {
      if (!m.reasoningStarted) { m.reasoningStarted = true; m.reasonT0 = Date.now(); m.actions = m.actions || {}; if (!m.actions.think) m.actions.think = { id: 'think', kind: 'reason', title: 'Размышления', status: 'running' }; updateBlocks(m); }
      m.reasoning = (m.reasoning || '') + ev.delta;
      var rn = nodeOf(m.id); var rt = rn && rn.querySelector('.ab-reason-text'); if (rt) rt.textContent = m.reasoning;
      var det = rn && rn.querySelector('.ab-reason'); if (det && !det.open) det.open = true;
      toBottom(false);
      return;
    }
    if (ev.type === 'delta') {
      if (!m.answerStarted) { m.answerStarted = true; if (m.reasoningStarted) m.reasonMs = m.reasonMs || (Date.now() - m.reasonT0); var n2 = nodeOf(m.id); if (n2) { n2.classList.add('is-streaming'); var det2 = n2.querySelector('.ab-reason'); if (det2) det2.open = false; } }
      m.content = (m.content || '') + ev.delta;
      /* модель может решить вызвать коннектор: служебную строку @@tool в тексте не показываем */
      if (m.content.indexOf('@@tool') >= 0) m.content = m.content.replace(/\n?\s*@@tool[\s\S]*$/, '');
      else if (!m.artefactReset) {
        var tail = m.content.slice(-220);                       /* модель написала вызов без «@@tool» — эту строку не показываем */
        if (/(^|\n)[ \t]*(?:(?:вызываю|запрашиваю|использую|вызов|call(?:ing)?|tool)[ \t]*[:—-]?[ \t]*)?(github|vercel)\.(whoami|repos|repo|issues|issue|commits|projects|project|deployments|deployment|domains)[ \t]*(\{[^\n]*\})?[ \t]*$/.test(tail) || /(^|\n)[ \t]*(github|vercel)\.(whoami|repos|repo|issues|issue|commits|projects|project|deployments|deployment|domains)[ \t]*\{[^\n]*$/.test(tail)) m.content = m.content.replace(/(^|\n)[ \t]*[^\n]*$/, '');
      }
      scheduleText(m);
      return;
    }
    if (ev.type === 'done') { finish(m, { status: 'done', usage: ev.usage, ms: ev.ms, reasonMs: ev.reasonMs || m.reasonMs, model: ev.modelName, modelId: ev.model }); return; }
    if (ev.type === 'error') { finish(m, { status: 'error', error: ev.error }); }
  }
  function finish(m, patch) {
    Object.assign(m, patch);
    if (patch && patch.status) m.artefactReset = false;
    if (patch.status === 'done' && !m.ms) m.ms = Date.now() - (m.at || Date.now());
    refreshNode(m);
    if (patch.status === 'done') setTimeout(function () { maybeContinueAfterTerm(m); }, 60);   /* даём терминалам выполниться и вернуть вывод */
  }
  /* после терминала ассистент продолжает отвечать текстом: отдаём модели вывод команд и просим дописать ответ.
     Один раз на сообщение, только для настоящей модели (демо и так дописывает всё сразу) и только если текст ответа после
     команд реально оборвался — иначе продолжение не нужно. */
  function termOutputOf(m) {
    if (!m.termText) return '';
    if (m._termOut != null) return m._termOut;
    var parts = [];
    var order = m.termOrder && m.termOrder.length ? m.termOrder : Object.keys(m.termText);
    order.forEach(function (k) {
      var t = m.termText[k]; if (t == null) return;
      var cmds; try { cmds = JSON.parse(k); } catch (e) { cmds = []; }
      parts.push('$ ' + cmds.join(' ; ') + '\n' + String(t).slice(-4000));
    });
    m._termOut = parts.join('\n\n');
    return m._termOut;
  }
  /* вызвать продолжение: тот же ассистент, новые команды уже выполнены — просим дописать текст по их выводу */
  async function maybeContinueAfterTerm(m) {
    if (!m || m.kind === 'image' || m.status !== 'done') return;
    if (m.termContinued || m.contBusy || !m.live) return;      /* демо-режим и повторы не трогаем */
    if (!m.termText || !Object.keys(m.termText).length) return;
    var c = findConv(m.convId); if (!c) return;
    if (!st.cur || st.cur.id !== c.id) return;                  /* беседа уже не открыта — продолжение не запускаем */
    if (st.streaming) return;
    /* продолжение только если ответ кончился «никак»: после блока терминала модель не дописала текст */
    var tail = String(m.content || '').trim();
    var hasTextAfterLast = /```\s*$/.test(tail) === false && tail.replace(/```[\s\S]*?```/g, '').trim().length > 0;
    m.termContinued = true;
    if (hasTextAfterLast && m.answerStarted && tail.length > 40) return;   /* текст есть — не дёргаем модель зря */
    var out = termOutputOf(m); if (!out) return;
    m.contBusy = true;
    st.streaming = true; st.ctrl = new AbortController(); updateSendState();
    var hist = c.messages.filter(function (x) { return x.id !== m.id; })
      .filter(function (x) { return x.role === 'user' ? !!x.content : (!!x.content && x.status !== 'error'); })
      .slice(-HIST).map(function (x) { return { role: x.role, content: x.content }; });
    var noteText = 'Вывод терминала, команды уже выполнены в песочнице пользователя:\n\n' + out + '\n\nПродолжи ответ: коротко перескажи, что показали команды, и заверши мысль.';
    var lastU = hist[hist.length - 1];
    if (lastU && lastU.role === 'user') lastU.content += '\n\n' + noteText;   /* не два user подряд: диалог остаётся user→assistant */
    else hist.push({ role: 'user', content: noteText });
    var base; try { base = await apiBase(); } catch (e) { m.contBusy = false; st.streaming = false; st.ctrl = null; updateSendState(); return; }
    /* продолжение — отдельное сообщение ассистента: терминал и вступление остаются на месте, ниже идёт текст по итогам команд */
    var m2 = { id: uid(), role: 'assistant', content: '', reasoning: '', actions: {}, status: 'running', model: m.model, modelId: m.modelId, reasoningOn: false, at: Date.now(), convId: c.id, contId: m.id };
    var at = c.messages.indexOf(m);
    c.messages.splice(at >= 0 ? at + 1 : c.messages.length, 0, m2);
    renderThread(); save();
    fetch(base + '/api/ai/chat', {
      method: 'POST', headers: Auth.headers({ 'Content-Type': 'application/json' }), credentials: 'include',
      body: JSON.stringify({ model: m.modelId, reasoning: false, messages: hist, files: [], cont: true }), signal: st.ctrl.signal,
    }).then(function (r) {
      if (!r.ok || !r.body) throw new Error('Ошибка ' + r.status);
      var reader = r.body.getReader(), dec = new TextDecoder(), buf = '';
      var pump = function () {
        return reader.read().then(function (chunk) {
          if (chunk.done) return;
          buf += dec.decode(chunk.value, { stream: true });
          var i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            var part = buf.slice(0, i); buf = buf.slice(i + 2);
            part.split('\n').forEach(function (line) {
              if (line.indexOf('data:') !== 0) return;
              var ev; try { ev = JSON.parse(line.slice(5).trim()); } catch (e) { return; }
              if (!ev || !ev.type) return;
              if (ev.type === 'delta') { if (!m2.answerStarted) m2.answerStarted = true; m2.content += ev.delta; scheduleText(m2); }
              else if (ev.type === 'done') { m2.status = 'done'; m2.usage = ev.usage; m2.ms = ev.ms; refreshNode(m2); }
              else if (ev.type === 'error') { m2.status = 'error'; m2.error = ev.error; refreshNode(m2); }
            });
          }
          return pump();
        });
      };
      return pump();
    }).catch(function () { /* продолжение — необязательный шаг: ошибку не показываем */ })
      .then(function () {
        if (m2.status === 'running') m2.status = m2.content ? 'done' : 'error';
        if (!m2.content) m2.error = m2.error || 'нет ответа';
        m.contBusy = false; st.streaming = false; st.ctrl = null; updateSendState();
        c.updatedAt = Date.now(); saveNow(); renderList(); renderThreadMeta();
        refreshNode(m2); toBottom(false);
      });
  }

  async function stream(c, a, fileIds) {
    st.streaming = true; st.ctrl = new AbortController(); updateSendState();
    a.initial = { content: a.content || '', reasoning: a.reasoning || '' };   /* если ключи на паузе и провайдер сменится — повтор без дубля текста */
    var hist = c.messages.slice(0, -1)
      .filter(function (m) { return m.role === 'user' ? !!m.content : (!!m.content && m.status !== 'error'); })
      .slice(-HIST).map(function (m) { return { role: m.role, content: m.content }; });
    try {
      var r = await fetch((await apiBase()) + '/api/ai/chat', {
        method: 'POST', headers: Auth.headers({ 'Content-Type': 'application/json' }), credentials: 'include',
        body: JSON.stringify({ model: a.modelId, reasoning: a.reasoningOn, messages: hist, files: fileIds || [] }), signal: st.ctrl.signal,
      });
      if (!r.ok || !r.body) { var d = await r.json().catch(function () { return {}; }); throw new Error(d.error || 'Ошибка ' + r.status); }
      var reader = r.body.getReader(), dec = new TextDecoder(), buf = '';
      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        var i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          var part = buf.slice(0, i); buf = buf.slice(i + 2);
          part.split('\n').forEach(function (line) { if (line.indexOf('data:') !== 0) return; try { onEvent(a, JSON.parse(line.slice(5).trim())); } catch (e) {} });
        }
      }
      if (a.status === 'running') finish(a, { status: 'done' });
    } catch (e) {
      var aborted = st.ctrl && st.ctrl.signal.aborted;
      if (aborted) { finish(a, { status: 'stopped', ms: Date.now() - (a.at || Date.now()) }); }
      else if (!a.answerStarted && !a.retried && /нет связи|ошибка 5|502|503|504|network|fetch/i.test(String(e && e.message || ''))) {
        /* сеть моргнула до первого слова — один честный повтор сами, без «Ещё раз» от пользователя */
        a.retried = true; a.status = 'running'; a.actions = {}; a.error = '';
        refreshNode(a);
        st.streaming = false; st.ctrl = null; updateSendState();
        c.updatedAt = Date.now(); saveNow(); renderList(); renderThreadMeta();
        return stream(c, a, fileIds);
      }
      else { finish(a, { status: 'error', error: e.message || 'нет связи с сервером' }); toast(e.message || 'нет связи с сервером', true); }
    } finally {
      st.streaming = false; st.ctrl = null; updateSendState();
      c.updatedAt = Date.now(); saveNow(); renderList(); renderThreadMeta(); toBottom(false);
    }
  }

  /* ---------- действия ---------- */
  function ensureConv(text) {
    if (st.cur && st.cur.archived) { st.cur.archived = false; }
    if (!st.cur) {
      st.cur = { id: st.nextConvId, title: '', createdAt: Date.now(), updatedAt: Date.now(), messages: [], model: st.model, pinned: false, archived: false, project: st.nextProject || null };
      st.nextConvId = uid(); st.nextProject = null;
      st.convs.unshift(st.cur); if (st.convs.length > MAX_CONVS) st.convs.length = MAX_CONVS;
    }
    var c = st.cur;
    if (!c.messages.length) c.title = text.length > 60 ? text.slice(0, 57).replace(/\s+$/, '') + '…' : text;
    c.model = st.model;
    return c;
  }
  function newAssistant() {
    var t = tier(st.model);
    return { id: uid(), role: 'assistant', content: '', reasoning: '', actions: {}, status: 'running', model: t.name, modelId: st.model, reasoningOn: st.reasoning && t.reasoning, at: Date.now(), convId: st.cur ? st.cur.id : null };
  }
  function send(text) {
    if (st.streaming) return;
    text = String(text || '').trim();
    if (st.imageMode) { if (text) sendImage(text); return; }
    var files = st.pending.filter(function (f) { return f.id; });
    if (!text && !files.length) return;
    if (!text) text = 'Посмотри прикреплённые файлы: ' + files.map(function (f) { return f.name; }).join(', ');
    var c = ensureConv(text);
    c.messages.push({ id: uid(), role: 'user', content: text, at: Date.now(), files: files.map(function (f) { return { id: f.id, name: f.name, type: f.type, size: f.size }; }) });
    if (c.messages.length > MAX_MSGS) c.messages = c.messages.slice(-MAX_MSGS);
    var a = newAssistant();
    c.messages.push(a);
    c.updatedAt = Date.now();
    st.pending = []; renderChips();
    el.input.value = ''; grow(); updateSendState();
    renderThread(); renderList(); save();
    el.shell.classList.add('is-thread');
    if (window.innerWidth > 900) el.input.focus();
    stream(c, a, files.map(function (f) { return f.id; }));
  }
  function sendImage(text) {
    var c = ensureConv(text);
    c.messages.push({ id: uid(), role: 'user', content: text, at: Date.now(), files: [] });
    var a = { id: uid(), role: 'assistant', kind: 'image', imagePrompt: text, seed: Math.floor(Math.random() * 1e6), content: '', status: 'done', model: tier(st.model).name, modelId: st.model, at: Date.now(), ms: 0, convId: c.id };
    c.messages.push(a);
    c.updatedAt = Date.now();
    el.input.value = ''; grow(); updateSendState();
    renderThread(); renderList(); save();
    if (window.innerWidth > 900) el.input.focus();
  }
  function stop() { if (st.ctrl) st.ctrl.abort(); }
  function regenerate() {
    if (st.streaming || !st.cur) return;
    var c = st.cur, idx = -1;
    for (var i = c.messages.length - 1; i >= 0; i--) if (c.messages[i].role === 'user') { idx = i; break; }
    if (idx < 0) return;
    var last = c.messages[c.messages.length - 1];
    var files = (c.messages[idx].files || []).map(function (f) { return f.id; });
    c.messages = c.messages.slice(0, idx + 1);
    var a = last && last.kind === 'image'
      ? { id: uid(), role: 'assistant', kind: 'image', imagePrompt: last.imagePrompt || c.messages[idx].content, seed: Math.floor(Math.random() * 1e6), content: '', status: 'done', model: last.model, modelId: last.modelId, at: Date.now(), ms: 0, convId: c.id }
      : newAssistant();
    c.messages.push(a); c.updatedAt = Date.now();
    renderThread(); renderList(); save();
    if (a.kind !== 'image') stream(c, a, files);
  }
  function openConv(id) {
    if (st.streaming) stop();
    var c = findConv(id); if (!c) return;
    if (st.pending.length) discardPending();
    st.cur = c; st.dirPeek = false;
    if (c.archived) { st.tab = 'all'; syncTabs(); }
    renderThread(); renderList(); save();
    el.shell.classList.add('is-thread');
    if (window.innerWidth > 900) el.input.focus();
  }
  function newConv(projectId) {
    if (st.streaming) stop();
    if (st.pending.length) discardPending();
    st.cur = null; st.nextConvId = uid(); st.nextProject = projectId || null;
    renderThread(); renderList(); save();
    el.shell.classList.add('is-thread');
    el.input.focus();
  }
  function delConv(id) {
    st.convs = st.convs.filter(function (c) { return c.id !== id; });
    if (st.cur && st.cur.id === id) { if (st.streaming) stop(); st.cur = null; }
    save(); st.listSig = ''; renderList(); renderThread();
    toast('Беседа удалена');
  }
  function setModel(id) {
    var t = tier(id); if (!t || t.id !== id) return;
    if (t.locked) {
      var item = el.modelMenu.querySelector('.am-item[data-model="' + id + '"]');
      if (item) { item.classList.remove('am-shake'); void item.offsetWidth; item.classList.add('am-shake'); }
      toast(t.short + ' — модель тарифа Pro. На бесплатном открыты Lite и Flash.', true);
      return;
    }
    st.model = id; save(); renderComposerTools(); renderModelMenu(); renderThreadMeta();
    toast('Модель: ' + t.name);
  }
  function setReasoning(on) {
    var t = tier(st.model);
    if (t.reasoning === false || t.supportsReasoning === false) { toast('Размышления — в моделях Pro и Giga', true); return; }
    st.reasoning = !!on; save(); renderComposerTools(); renderThreadMeta();
    toast(on ? 'Размышления включены' : 'Размышления выключены — ответ без блока «Размышления»');
  }
  function setImageMode(on) {
    if (st.photoOnly && !on) return;             /* для гостей доступна только генерация фото */
    st.imageMode = !!on; save(); renderComposerTools(); updateSendState();
    if (on) toast('Режим рисунка: опишите, что нарисовать');
  }
  function copyText(text) {
    function done() { toast('Скопировано'); }
    function fail() {
      var ok = false;
      try { var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0'; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch (e) {}
      ok ? done() : toast('Не удалось скопировать', true);
    }
    try { navigator.clipboard.writeText(text).then(done, fail); } catch (e) { fail(); }
  }
  function syncTabs() {
    el.tabs.querySelectorAll('.as-tab').forEach(function (b) { var on = b.getAttribute('data-tab') === st.tab; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    st.listSig = '';
  }

  /* ---------- композер ---------- */
  function grow() { el.input.style.height = 'auto'; el.input.style.height = Math.min(el.input.scrollHeight, 220) + 'px'; }
  function updateSendState() {
    var has = !!el.input.value.trim() || (!st.imageMode && st.pending.some(function (f) { return f.id; }));
    el.sendBtn.disabled = !st.streaming && !has;
    el.sendBtn.classList.toggle('is-stop', st.streaming);
    el.composer.classList.toggle('is-busy', st.streaming);
    el.sendBtn.title = st.streaming ? 'Остановить (Esc)' : 'Отправить (Enter)';
    el.sendBtn.setAttribute('aria-label', st.streaming ? 'Остановить' : 'Отправить');
  }
  function pasteName(text) {
    var first = text.split('\n').map(function (l) { return l.trim(); }).filter(Boolean)[0] || '';
    first = first.replace(/^[#>*\-\d.)\s]+/, '').replace(/[\\/:*?"<>|]/g, '').slice(0, 36).trim();
    var d = new Date(); var p = function (n) { return (n < 10 ? '0' : '') + n; };
    var stamp = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + '-' + p(d.getMinutes());
    return (first ? first + ' — ' : 'Вставка ') + stamp + '.txt';
  }
  function onPaste(e) {
    var cd = e.clipboardData; if (!cd) return;
    var files = cd.files && cd.files.length ? Array.prototype.slice.call(cd.files) : [];
    if (files.length) { e.preventDefault(); addFiles(files); return; }
    var text = cd.getData('text/plain') || '';
    if (!text.trim()) return;
    var lines = text.split('\n').length;
    if (text.length >= PASTE_MIN || lines >= PASTE_LINES) {
      e.preventDefault();
      var name = pasteName(text);
      addFiles([new File([text], name, { type: 'text/plain' })], true);
      toast('Длинная вставка (' + text.length + ' ' + plural(text.length, 'символ', 'символа', 'символов') + ') сохранена как ' + name);
    }
  }
  var dragDepth = 0;
  function hasFiles(e) { return !!(e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0); }
  function bindDrag() {
    document.addEventListener('dragenter', function (e) { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; el.dropZone.hidden = false; });
    document.addEventListener('dragover', function (e) { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    document.addEventListener('dragleave', function (e) { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) el.dropZone.hidden = true; });
    document.addEventListener('drop', function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault(); dragDepth = 0; el.dropZone.hidden = true;
      var list = e.dataTransfer.files ? Array.prototype.slice.call(e.dataTransfer.files) : [];
      if (list.length) { el.shell.classList.add('is-thread'); addFiles(list); }
    });
  }

  /* ---------- события ---------- */
  function findMsg(id) {
    var c = st.cur; if (!c) return null;
    for (var i = 0; i < c.messages.length; i++) if (c.messages[i].id === id) return c.messages[i];
    return null;
  }
  function bind() {
    el.composer.addEventListener('submit', function (e) { e.preventDefault(); if (st.streaming) stop(); else send(el.input.value); });
    el.input.addEventListener('input', function () { grow(); updateSendState(); });
    el.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!st.streaming) send(el.input.value); }
      else if (e.key === 'Escape' && st.streaming) { e.preventDefault(); stop(); }
    });
    el.input.addEventListener('paste', onPaste);
    el.attachBtn.addEventListener('click', function () { el.fileInput.click(); });
    el.fileInput.addEventListener('change', function () { addFiles(el.fileInput.files); el.fileInput.value = ''; });
    el.fileChips.addEventListener('click', function (e) { var x = e.target.closest('[data-file-x]'); if (x) { e.stopPropagation(); removeFile(x.getAttribute('data-file-x')); } });
    el.modelBtn.addEventListener('click', function (e) { e.stopPropagation(); var willOpen = el.modelMenu.hidden; closeMenus(); if (willOpen) { renderModelMenu(); openMenu(el.modelMenu); positionModelMenu(); } });
    el.modelMenu.addEventListener('click', function (e) { var b = e.target.closest('[data-model]'); if (b) { setModel(b.getAttribute('data-model')); if (!el.modelMenu.hidden && !tier(b.getAttribute('data-model')).locked) closeMenus(); } e.stopPropagation(); });
    el.reasonBtn.addEventListener('click', function () { setReasoning(!(el.reasonBtn.getAttribute('aria-pressed') === 'true')); });
    el.imageBtn.addEventListener('click', function () { setImageMode(el.imageBtn.getAttribute('aria-pressed') !== 'true'); el.input.focus(); });
    el.connBtn.addEventListener('click', function () { if (el.connModal.hidden) openConn(''); else closeConn(); });
    el.connClose.addEventListener('click', closeConn);
    el.connModal.addEventListener('click', function (e) { if (e.target === el.connModal) closeConn(); el.connBtn.setAttribute('aria-expanded', String(!el.connModal.hidden)); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !el.connModal.hidden) { e.stopPropagation(); closeConn(); } }, true);
    el.connBody.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cdrop],[data-creplace],[data-ccheck]'); if (!b) return;
      var kind = b.getAttribute('data-cdrop') || b.getAttribute('data-creplace') || b.getAttribute('data-ccheck');
      if (b.hasAttribute('data-creplace')) { connState.list = connState.list.map(function (c) { return c.kind === kind ? Object.assign({}, c, { connected: false }) : c; }); renderConn(); return; }
      if (b.hasAttribute('data-cdrop')) {
        if (!(connState.confirmDrop === kind && Date.now() - (connState.confirmT || 0) < 4000)) {
          connState.confirmDrop = kind; connState.confirmT = Date.now(); b.textContent = 'Точно отключить?'; b.classList.add('is-armed');
          setTimeout(function () { if (connState.confirmT) { connState.confirmDrop = ''; renderConn(); } }, 4200); return;
        }
        connState.confirmDrop = ''; connState.busy[kind] = 'drop'; renderConn();
        call('ai/connectors/' + kind, { method: 'DELETE' }).then(function (d) { connState.busy[kind] = ''; connState.list = (d && d.connectors) || []; renderConnBadge(); renderConn(); toast('Коннектор ' + kind + ' отключён'); }, function () { connState.busy[kind] = ''; renderConn(); toast('Не удалось отключить', true); });
        return;
      }
      if (b.hasAttribute('data-ccheck')) {
        connState.busy[kind] = 'check'; renderConn();
        call('ai/connectors/check', { method: 'POST', body: { kind: kind } }).then(function (d) {
          connState.busy[kind] = ''; if (d && d.connector) connState.list = connState.list.map(function (c) { return c.kind === kind ? d.connector : c; });
          renderConn(); if (d && d.connector && d.connector.ok) toast('Токен в порядке');
        }, function (e) { connState.busy[kind] = ''; renderConn(); toast((e && e.message) || 'Токен не принят', true); });
      }
    });
    el.connBody.addEventListener('submit', function (e) {
      var f = e.target.closest('[data-cform]'); if (!f) return; e.preventDefault();
      var kind = f.getAttribute('data-cform'), inp = f.querySelector('.cm-inp'), token = (inp && inp.value || '').trim();
      if (token.length < 8) { connErrOf(f, 'Вставьте токен целиком — он длиннее 8 символов.'); return; }
      connState.busy[kind] = 'save'; var btn = f.querySelector('button[type=submit]'); if (btn) { btn.disabled = true; btn.textContent = 'Проверяю…'; }
      call('ai/connectors', { method: 'POST', body: { kind: kind, token: token } }).then(function (d) {
        connState.busy[kind] = '';
        if (d && d.connector) connState.list = connState.list.map(function (c) { return c.kind === kind ? d.connector : c; });
        renderConnBadge(); renderConn(); toast((d && d.connector && d.connector.name ? d.connector.name : 'Сервис') + ' подключён');
      }, function (err) {
        connState.busy[kind] = ''; if (btn) { btn.disabled = false; btn.textContent = 'Подключить'; }
        connErrOf(f, (err && (err.error || err.message)) || 'Токен не принят');
      });
    });
    el.dirAdd.addEventListener('click', function (e) { e.stopPropagation(); el.fileInput.click(); });
    el.dirBtn.addEventListener('click', function () { toggleDir(); });
    el.dirClose.addEventListener('click', function () { toggleDir(false); });
    el.dirBackdrop.addEventListener('click', function () { toggleDir(false); });
    el.dirList.addEventListener('click', function (e) {
      var x = e.target.closest('[data-file-x]'); if (x) { e.stopPropagation(); removeFile(x.getAttribute('data-file-x')); return; }
      var chip = e.target.closest('[data-file]'); if (chip) openFile(chip.getAttribute('data-file'));
    });
    el.dirList.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { var chip = e.target.closest('[data-file]'); if (chip) { e.preventDefault(); openFile(chip.getAttribute('data-file')); } } });
    el.msgs.addEventListener('click', function (e) {
      var chip = e.target.closest('.msg.user [data-file]'); if (chip) { openFile(chip.getAttribute('data-file')); return; }
      var fold = e.target.closest('[data-term-fold]');
      if (fold) {
        var term = fold.closest('.term'); if (!term) return;
        var n1 = fold.closest('.msg'), m1 = n1 && findMsg(n1.getAttribute('data-id')); if (!m1) return;
        var key1 = term.getAttribute('data-cmds') || '';
        var nowFolded = !term.classList.contains('is-collapsed');
        term.classList.toggle('is-collapsed', nowFolded);
        fold.setAttribute('aria-expanded', nowFolded ? 'false' : 'true');
        var hint = fold.querySelector('.term-fold-hint'); if (hint) hint.textContent = nowFolded ? 'развернуть' : 'свернуть';
        if (!m1.termFold) m1.termFold = {};
        m1.termFold[key1] = nowFolded;
        save();
        return;
      }
      var tbtn = e.target.closest('[data-tool]');
      if (tbtn) {
        var n0 = tbtn.closest('.msg'), m0 = n0 && findMsg(n0.getAttribute('data-id')); if (!m0) return;
        var tool = tbtn.getAttribute('data-tool'), targs = {};
        try { targs = JSON.parse(tbtn.getAttribute('data-args') || '{}') || {}; } catch (e2) {}
        var block = tbtn.closest('.ab-conn'); var id0 = block && block.getAttribute('data-call');
        var a0 = id0 && m0.actions && m0.actions[id0]; if (!a0) return;
        a0.status = 'running'; a0.summary = ''; a0.error = ''; a0.items = []; updateBlocks(m0); save();
        call('ai/connectors/run', { method: 'POST', body: { tool: tool, args: targs } }).then(function (d) {
          var r = d || {};
          a0.status = r.ok ? 'done' : 'error'; a0.title = r.ok ? (r.title || tool) : 'Коннектор: ошибка';
          a0.summary = r.summary || ''; a0.items = r.items || []; a0.error = r.ok ? '' : (r.error || 'ошибка'); a0.actions = r.actions || []; a0.tool = tool;
          a0.open = true; updateBlocks(m0); save();
          if (r.ok && r.text) { /* результат в беседу как короткая справка — модель увидит его в следующем вопросе */ }
        }, function () { a0.status = 'error'; a0.error = 'нет связи с сервером'; updateBlocks(m0); });
        return;
      }
      var conBtn = e.target.closest('[data-connect]');
      if (conBtn) { openConn(conBtn.getAttribute('data-connect')); return; }
      var cbtn = e.target.closest('.cb-copy');
      if (cbtn) {
        var codeEl = cbtn.closest('.cb').querySelector('code'); copyText(codeEl ? codeEl.innerText.replace(/\n$/, '') : '');
        var lbl = cbtn.querySelector('.cb-copy-t') || cbtn;
        var was = lbl.innerHTML; lbl.innerHTML = I.check + 'Скопировано';
        clearTimeout(cbtn._t); cbtn._t = setTimeout(function () { lbl.innerHTML = was; }, 1400);
        return;
      }
      var img = e.target.closest('.ai-text img'); if (img && img.src) { window.open(img.src, '_blank', 'noopener'); return; }
      var act = e.target.closest('[data-act]');
      if (act) {
        var n = act.closest('.msg'), m = n && findMsg(n.getAttribute('data-id')); if (!m) return;
        var kind = act.getAttribute('data-act');
        if (kind === 'copy') copyText(m.content);
        else if (kind === 'regen') regenerate();
        else if (kind === 'variant') {
          if (m.kind === 'image') { m.seed = (m.seed || 0) + 1 + Math.floor(Math.random() * 997); m.status = 'done'; save(); refreshNode(m); }
          else { var cards = n.querySelectorAll('.imgcard[data-prompt]'); var card = act.closest('.imgcard[data-prompt]'); var i = Array.prototype.indexOf.call(cards, card); m.imgSeeds = m.imgSeeds || {}; m.imgSeeds[i] = (m.imgSeeds[i] || 0) + 1 + Math.floor(Math.random() * 997); card.removeAttribute('data-mounted'); card.innerHTML = ''; mountSpecials(n, m); save(); }
        }
        else if (kind === 'saveimg') {
          var card2 = act.closest('.imgcard-inner'); var url = card2 && card2.dataset.url; if (!url) { toast('Изображение ещё не готово', true); return; }
          var a = document.createElement('a'); a.href = url; a.download = 'mfiserli-' + String((m.imagePrompt || 'image').replace(/[^\wа-яё-]+/gi, '-').slice(0, 40)) + '.jpg'; document.body.appendChild(a); a.click(); a.remove();
        }
        return;
      }
    });
    el.msgs.addEventListener('toggle', function (e) {
      var d = e.target; if (!d || !d.classList || !d.classList.contains('ab')) return;
      var n = d.closest('.msg'), m = n && findMsg(n.getAttribute('data-id')); if (!m) return;
      if (d.hasAttribute('data-auto')) { d.removeAttribute('data-auto'); return; }   // программная вставка open-блока — не выбор пользователя
      m.userToggled = true;
      if (d.getAttribute('data-ab') === 'reason') m.reasonOpen = d.open; else m.openFiles = d.open;
    }, true);

    el.newBtn.addEventListener('click', function () { newConv(); });
    el.projBtn.addEventListener('click', function () { var p = createProject(); startProjRename(p.id); toast('Проект создан — задайте название'); });
    el.backBtn.addEventListener('click', function () { el.shell.classList.remove('is-thread'); });
    el.search.addEventListener('input', function () { st.query = el.search.value; st.listSig = ''; renderList(); });
    el.tabs.addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (!b) return; st.tab = b.getAttribute('data-tab'); syncTabs(); renderList(); });
    el.convList.addEventListener('click', function (e) {
      var pm = e.target.closest('[data-proj-more]'); if (pm) { e.stopPropagation(); openConvMenu(pm, pm.getAttribute('data-proj-more'), 'proj'); return; }
      var pt = e.target.closest('[data-proj-toggle]'); if (pt) { e.stopPropagation(); var pid = pt.getAttribute('data-proj-toggle'); st.closed[pid] = !st.closed[pid]; save(); st.listSig = ''; renderList(); return; }
      var more = e.target.closest('[data-more]'); if (more) { e.stopPropagation(); openConvMenu(more, more.getAttribute('data-more')); return; }
      if (e.target.closest('.aconv-edit')) return;
      var row = e.target.closest('.aconv'); if (row) openConv(row.getAttribute('data-id'));
    });
    el.convList.addEventListener('keydown', function (e) {
      if (e.target.closest('.aconv-edit')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        var row = e.target.closest('.aconv-main'); if (row) { e.preventDefault(); openConv(row.getAttribute('data-open')); return; }
        var pt = e.target.closest('[data-proj-toggle]'); if (pt) { e.preventDefault(); var pid = pt.getAttribute('data-proj-toggle'); st.closed[pid] = !st.closed[pid]; save(); st.listSig = ''; renderList(); }
      }
    });
    el.convMenu.addEventListener('click', function (e) { var b = e.target.closest('[data-act]'); if (b) actConv(b.getAttribute('data-act'), b); e.stopPropagation(); });
    el.moreBtn.addEventListener('click', function (e) { e.stopPropagation(); if (st.cur) openConvMenu(el.moreBtn, st.cur.id); });
    el.accountBtn.addEventListener('click', function (e) { e.stopPropagation(); var willOpen = el.accountMenu.hidden; closeMenus(); if (willOpen) openMenu(el.accountMenu); });
    el.accountMenu.addEventListener('click', function (e) { e.stopPropagation(); });
    el.logout.addEventListener('click', function () { Auth.logout(); });
    document.addEventListener('click', function (e) { if (e.target.closest('#convMenu')) return; closeMenus(); });
    window.addEventListener('resize', function () { closeConvMenu(); if (!el.modelMenu.hidden) positionModelMenu(); if (window.innerWidth > 1100) el.dirBackdrop.hidden = true; });
    el.scroll.addEventListener('scroll', closeConvMenu, { passive: true });
    el.scroll.addEventListener('scroll', function () { if (!el.modelMenu.hidden) closeMenus(); }, { passive: true });
    el.sugg.addEventListener('click', function (e) { var b = e.target.closest('[data-q]'); if (b) send(b.getAttribute('data-q')); });
    bindDrag();
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      var typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
      if (e.key === 'Escape') {
        if (!el.convMenu.hidden) { closeConvMenu(); return; }
        if (!el.modelMenu.hidden || !el.accountMenu.hidden) { closeMenus(); return; }
        if (window.innerWidth <= 1100 && st.dirOpen && !el.aiDir.hidden) { toggleDir(false); return; }
        if (st.streaming && !typing) { stop(); return; }
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); if (window.innerWidth <= 900) el.shell.classList.remove('is-thread'); el.search.focus(); }
      else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); newConv(); }
    });
    window.addEventListener('online', function () { toast('Связь восстановлена'); });
  }

  /* ---------- запуск ---------- */
  async function init() {
    bind(); load(); renderComposerTools(); renderModelMenu(); updateSendState(); syncTabs();
    var hasSession = !!Auth.token();
    if (!hasSession) {
      try { await Auth.call('auth/me'); hasSession = true; } catch (e) {}
    }
    if (!hasSession) {
      if (el.gate) el.gate.hidden = false;
      if (el.shell) el.shell.hidden = true;
      return;
    }
    if (el.gate) el.gate.hidden = true;
    if (el.shell) el.shell.hidden = false;
    st.hero = true; el.composer.classList.add('is-hero'); el.thread.classList.add('is-hero');
    if (el.composer.parentNode !== el.composerWrap) el.composerWrap.appendChild(el.composer);   /* чтобы placeComposer сделал первый замер */
    renderList(); renderThread(); st.booted = true;
    if (window.innerWidth <= 900 && !st.cur && !st.convs.some(function (c) { return !c.archived; })) el.shell.classList.add('is-thread');   /* телефон: пустой список — сразу к полю ввода */
    if (window.innerWidth <= 1100 && st.cur) st.dirOpen = false; st.dirPeek = false;
    try {
      var d = await call('ai/models');
      if (d && d.models && d.models.length) {
        st.models = d.models; st.live = !!d.live; st.plan = d.plan || 'free'; st.limits = d.limits || LIMITS_DEFAULT;
        st.tokens = d.tokens || null; st.plans = d.plans || [];
        var cur = tier(st.model); if (cur.id !== st.model || cur.locked) st.model = (st.models.filter(function (t) { return !t.locked; })[1] || st.models[0]).id;
        renderComposerTools(); renderModelMenu(); renderThreadMeta();
      }
    } catch (e) { /* останется встроенный список */ }
    try {
      var me = await call('auth/me');
      if (me && me.user) {
        st.me = me.user;
        /* Полный ИИ-чат — только владелец MfiSerli; остальным доступна генерация фото */
        var isOwner = me.user.role === 'owner' || String(me.user.id) === 'umx5i0rcf0d9c30';
        if (!isOwner) {
          st.photoOnly = true;
          document.body.classList.add('ai-photo-only');
          setImageMode(true);
          document.title = 'MfiSerli AI — генерация фото';
        }
        var name = me.user.displayName || me.user.alias || me.user.email || '?';
        el.menuName.textContent = name;
        el.menuAlias.textContent = me.user.alias || me.user.email || '';
        el.accountBtn.textContent = name.trim().charAt(0).toUpperCase();
        el.accountBtn.hidden = false;
      }
    } catch (e) {}
    try { var fl = await call('ai/files'); if (fl && Array.isArray(fl.files)) { st.files = fl.files; setStorage(fl); renderDir(); remountTerminals(); } } catch (e) {}
    loadConn().catch(function () {});
    if (window.innerWidth > 900) el.input.focus();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
