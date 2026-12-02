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
  var LIMITS_DEFAULT = { prompt: 12000, files: 8, fileMb: 5, quotaMb: 100, rpm: 40 };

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
  };

  function $(id) { return document.getElementById(id); }
  var el = {
    gate: $('loginGate'), shell: $('aiShell'), side: $('aiSide'), thread: $('thread'),
    convList: $('convList'), search: $('convSearch'), newBtn: $('newBtn'), projBtn: $('projBtn'), tabs: $('convTabs'), tabAll: $('tabAll'), tabArch: $('tabArch'),
    demoBadge: $('demoBadge'), sidePlan: $('sidePlan'),
    accountBtn: $('accountBtn'), accountMenu: $('accountMenu'), menuName: $('menuName'), menuAlias: $('menuAlias'), logout: $('logoutBtn'),
    backBtn: $('backBtn'), title: $('convTitle'), meta: $('convMeta'), moreBtn: $('moreBtn'), dirBtn: $('dirBtn'), dirBtnN: $('dirBtnN'),
    aiDir: $('aiDir'), dirCount: $('dirCount'), dirSize: $('dirSize'), dirAdd: $('dirAdd'), dirClose: $('dirClose'), dirList: $('dirList'), dirBackdrop: $('dirBackdrop'),
    scroll: $('scroll'), empty: $('emptyState'), heroBox: $('heroBox'), composerWrap: $('composerWrap'), sugg: $('sugg'), msgs: $('msgs'),
    composer: $('composer'), input: $('textInput'), sendBtn: $('sendBtn'), attachBtn: $('attachBtn'), fileInput: $('fileInput'), fileChips: $('fileChips'),
    modelBtn: $('modelBtn'), modelShort: $('modelShort'), modelMenu: $('modelMenu'), reasonBtn: $('reasonBtn'), imageBtn: $('imageBtn'),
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
    hero: true, leaving: false, dirOpen: true, dirPeek: false, booted: false,   /* dirPeek — панель выехала на узком экране по кнопке */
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

  /* ---------- markdown-lite ---------- */
  function inline(s) {
    return esc(s)
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }
  /* блоки ```terminal и ```image становятся карточками: данные — в data-атрибутах, исполняются после вставки в DOM */
  function md(src) {
    var lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
    var out = '', para = [], list = null, inCode = false, code = [], lang = '';
    function flush() { if (para.length) { out += '<p>' + inline(para.join(' ')) + '</p>'; para = []; } }
    function closeList() { if (list) { out += '</' + list + '>'; list = null; } }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], m, fm;
      if ((fm = /^```[ \t]*([a-z0-9_-]*)/i.exec(line))) {
        if (inCode) {
          var body = code.join('\n'); code = []; inCode = false;
          if (lang === 'terminal') out += '<div class="term" data-cmds="' + esc(JSON.stringify(body.split('\n').map(function (l) { return l.trim(); }).filter(Boolean))) + '"></div>';
          else if (lang === 'image') out += '<div class="imgcard" data-prompt="' + esc(body.trim().slice(0, 600)) + '"></div>';
          else out += '<pre><code>' + esc(body) + '</code></pre>';
        }
        else { flush(); closeList(); inCode = true; lang = (fm[1] || '').toLowerCase(); }
        continue;
      }
      if (inCode) { code.push(line); continue; }
      if ((m = line.match(/^(#{1,3})\s+(.*)$/))) { flush(); closeList(); out += '<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'; continue; }
      if (/^\s*[-*•]\s+/.test(line)) { flush(); if (list !== 'ul') { closeList(); out += '<ul>'; list = 'ul'; } out += '<li>' + inline(line.replace(/^\s*[-*•]\s+/, '')) + '</li>'; continue; }
      if ((m = line.match(/^\s*(\d+)[.)]\s+(.*)$/))) { flush(); if (list !== 'ol') { closeList(); out += '<ol>'; list = 'ol'; } out += '<li' + (m[1] === '1' ? '' : ' value="' + m[1] + '"') + '>' + inline(m[2]) + '</li>'; continue; }
      if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) { flush(); closeList(); out += '<hr>'; continue; }
      if (/^>\s?/.test(line)) { flush(); closeList(); out += '<blockquote>' + inline(line.replace(/^>\s?/, '')) + '</blockquote>'; continue; }
      if (!line.trim()) { flush(); closeList(); continue; }
      closeList(); para.push(line);
    }
    if (inCode && code.length) out += '<pre><code>' + esc(code.join('\n')) + '</code></pre>';
    flush(); closeList();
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
        var r = await fetch((await apiBase()) + '/api/ai/files/' + encodeURIComponent(n.conv.id), { headers: Auth.headers() });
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
      return { html: html, code: lastCode, cmds: cmds };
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
    el.sidePlan.textContent = st.plan === 'pro' ? 'тариф Pro' : 'бесплатный тариф';
  }
  function meter(v) { var s = ''; for (var i = 1; i <= 4; i++) s += '<i class="' + (i <= v ? 'on' : '') + '"></i>'; return s; }
  function limitsText() {
    var L = st.limits || LIMITS_DEFAULT;
    return '≤ ' + fmtNum(L.rpm) + ' запросов/мин · сообщение ≤ ' + fmtNum(L.prompt) + ' симв. · до ' + L.files + ' файлов в запросе · файл ≤ ' + L.fileMb + ' МБ · хранилище ≤ ' + L.quotaMb + ' МБ · ≤ 20 рисунков/мин';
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
        '<div class="am-plan-head"><span>Ваш тариф</span><b class="am-plan-tag' + (st.plan === 'pro' ? ' is-pro' : '') + '">' + (st.plan === 'pro' ? 'Pro' : 'Бесплатный') + '</b></div>' +
        '<div class="am-plan-grid">' +
          '<div class="am-plan-card' + (st.plan === 'pro' ? '' : ' is-on') + '"><b>Бесплатный</b><span>Lite и Flash</span><span>файлы, терминал, рисунки</span></div>' +
          '<div class="am-plan-card is-pro' + (st.plan === 'pro' ? ' is-on' : '') + '"><b>Pro</b><span>Lite, Flash, Pro, Giga</span><span>размышления над ответом</span></div>' +
        '</div>' +
        '<div class="am-limits"><b>Лимиты</b>' + esc(limitsText()) + '</div>' +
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
      var r = await fetch((await apiBase()) + '/api/ai/files/' + encodeURIComponent(id), { headers: Auth.headers() });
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
  function blocksHtml(m) {
    var h = filesBlock(m);
    if (m.reasoning || (m.status === 'running' && m.reasoningStarted)) h += reasonBlock(m);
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
    if (m.kind === 'image') return '<span class="ai-stats">1024 × 1024' + (m.seed != null ? ' · вариант ' + (m.seed % 1000) : '') + (m.status === 'error' ? ' · <span class="err">' + esc(m.error || 'ошибка') + '</span>' : '') + '</span>';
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
      var key = box.getAttribute('data-cmds'); if (m.termRuns[key]) { box.innerHTML = m.termRuns[key]; return; }
      var cmds; try { cmds = JSON.parse(key); } catch (e) { cmds = []; }
      box.innerHTML = termHtml(cmds, '', 'running');
      var files = dirFiles(m.convId);
      Term.run(m.convId, files, cmds).then(function (r) { m.termRuns[key] = termHtml(cmds, r.html, r.code); if (document.body.contains(box)) box.innerHTML = m.termRuns[key]; });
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
  function termHtml(cmds, outHtml, code) {
    var running = code === 'running';
    return '<div class="term-bar"><span class="term-dot"></span><b>Терминал</b><span class="term-sub">песочница в браузере · ./files — файлы беседы</span><span class="term-code' + (running ? '' : code ? ' is-err' : ' is-ok') + '">' + (running ? 'выполняю…' : 'exit ' + code) + '</span></div>' +
      '<pre class="term-body">' + outHtml + (running ? '<span class="tl tl-cmd"><span class="tp">$</span> <span class="cursor"></span></span>' : '') + '</pre>';
  }
  async function loadImg(card, prompt, seed) {
    if (!card) return;
    var body = card.querySelector('.imgcard-body'), img = body.querySelector('img'), note = body.querySelector('.imgcard-note');
    var key = prompt + '|' + seed;
    var setUrl = function (url) { body.classList.remove('is-loading'); body.classList.add('is-ready'); img.src = url; img.hidden = false; card.dataset.url = url; };
    if (imgCache[key]) { setUrl(imgCache[key]); return; }
    card.dataset.load = String((+card.dataset.load || 0) + 1); var token = card.dataset.load;   /* устаревшие попытки (пользователь нажал «Вариант») игнорируем */
    try {
      for (var attempt = 0; attempt < 2; attempt++) {
        var r = await fetch((await apiBase()) + '/api/ai/image?prompt=' + encodeURIComponent(prompt) + '&seed=' + seed + '&w=1024&h=1024', { headers: Auth.headers() });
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
      var b = await r.blob(); var url = URL.createObjectURL(b); imgCache[key] = url; if (card.dataset.load !== token) { URL.revokeObjectURL(url); return; } setUrl(url);
    } catch (e) {
      body.classList.remove('is-loading'); body.classList.add('is-error'); if (note) note.textContent = 'Не удалось: ' + (e.message || 'ошибка');
    }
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
    if (ev.type === 'action') {
      m.actions = m.actions || {};
      var a = m.actions[ev.id] || (m.actions[ev.id] = { id: ev.id, kind: ev.kind, title: ev.title, status: 'running' });
      if (ev.title) a.title = ev.title; if (ev.status) a.status = ev.status; if (ev.ms != null) a.ms = ev.ms; if (ev.items) a.items = ev.items;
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
      scheduleText(m);
      return;
    }
    if (ev.type === 'done') { finish(m, { status: 'done', usage: ev.usage, ms: ev.ms, reasonMs: ev.reasonMs || m.reasonMs, model: ev.modelName, modelId: ev.model }); return; }
    if (ev.type === 'error') { finish(m, { status: 'error', error: ev.error }); }
  }
  function finish(m, patch) {
    Object.assign(m, patch);
    if (patch.status === 'done' && !m.ms) m.ms = Date.now() - (m.at || Date.now());
    refreshNode(m);
  }

  async function stream(c, a, fileIds) {
    st.streaming = true; st.ctrl = new AbortController(); updateSendState();
    var hist = c.messages.slice(0, -1)
      .filter(function (m) { return m.role === 'user' ? !!m.content : (!!m.content && m.status !== 'error'); })
      .slice(-HIST).map(function (m) { return { role: m.role, content: m.content }; });
    try {
      var r = await fetch((await apiBase()) + '/api/ai/chat', {
        method: 'POST', headers: Auth.headers({ 'Content-Type': 'application/json' }),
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
      if (st.ctrl && st.ctrl.signal.aborted) finish(a, { status: 'stopped', ms: Date.now() - (a.at || Date.now()) });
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
    st.imageMode = !!on; save(); renderComposerTools(); updateSendState();
    if (on) toast('Режим рисунка: опишите, что нарисовать');
  }
  function copyText(text) {
    try { navigator.clipboard.writeText(text).then(function () { toast('Скопировано'); }, function () { toast('Не удалось скопировать', true); }); }
    catch (e) { toast('Не удалось скопировать', true); }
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
    if (!Auth.token()) {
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
        var cur = tier(st.model); if (cur.id !== st.model || cur.locked) st.model = (st.models.filter(function (t) { return !t.locked; })[1] || st.models[0]).id;
        renderComposerTools(); renderModelMenu(); renderThreadMeta();
      }
    } catch (e) { /* останется встроенный список */ }
    try {
      var me = await call('auth/me');
      if (me && me.user) {
        st.me = me.user;
        var name = me.user.displayName || me.user.alias || me.user.email || '?';
        el.menuName.textContent = name;
        el.menuAlias.textContent = me.user.alias || me.user.email || '';
        el.accountBtn.textContent = name.trim().charAt(0).toUpperCase();
        el.accountBtn.hidden = false;
      }
    } catch (e) {}
    try { var fl = await call('ai/files'); if (fl && Array.isArray(fl.files)) { st.files = fl.files; renderDir(); remountTerminals(); } } catch (e) {}
    if (window.innerWidth > 900) el.input.focus();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
