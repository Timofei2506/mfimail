/* ==========================================================================
   MfiSerli AI — оболочка ИИ (клиент), v2

   • линейка моделей MfiSerli 1.0: Lite / Flash (бесплатно), Pro / Giga (платный тариф) — список и
     блокировки приходят с сервера;
   • ответ приходит потоком (SSE, /api/ai/chat): шаги агента, размышления, текст;
   • поле ввода: пока беседы нет — по центру (hero), после первого сообщения плавно переезжает вниз (FLIP);
     вокруг поля — анимированный градиент;
   • файлы: скрепка, перетаскивание, вставка из буфера; длинная вставка сама становится .txt;
     файлы беседы лежат в «Директории ИИ» (сервер /api/ai/files), текстовые — попадают в контекст модели;
   • беседы хранятся в браузере (localStorage): закрепление, архив, переименование, экспорт .md.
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
    { id: 'lite',  name: 'MfiSerli 1.0 Lite',  short: 'Lite',  tagline: 'Быстро и легко',            desc: 'Короткие ответы, переписка, простые вопросы',       speed: 4, depth: 1, reasoning: false, supportsReasoning: true, locked: false, free: true },
    { id: 'flash', name: 'MfiSerli 1.0 Flash', short: 'Flash', tagline: 'Баланс скорости и качества', desc: 'Повседневные задачи: тексты, код, разбор',        speed: 3, depth: 2, reasoning: false, supportsReasoning: true, locked: false, free: true },
    { id: 'pro',   name: 'MfiSerli 1.0 Pro',   short: 'Pro',   tagline: 'Сложные задачи',            desc: 'Анализ, планирование, рассуждения по шагам',       speed: 2, depth: 3, reasoning: true,  supportsReasoning: true, locked: true,  free: false },
    { id: 'giga',  name: 'MfiSerli 1.0 Giga',  short: 'Giga',  tagline: 'Максимальная глубина',      desc: 'Самые сложные задачи, длинные цепочки рассуждений', speed: 1, depth: 4, reasoning: true,  supportsReasoning: true, locked: true,  free: false },
  ];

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
  };

  function $(id) { return document.getElementById(id); }
  var el = {
    gate: $('loginGate'), shell: $('aiShell'), side: $('aiSide'), thread: $('thread'),
    convList: $('convList'), search: $('convSearch'), newBtn: $('newBtn'), tabs: $('convTabs'), tabAll: $('tabAll'), tabArch: $('tabArch'),
    modelBtn: $('modelBtn'), modelName: $('modelName'), modelMenu: $('modelMenu'), reasonBtn: $('reasonBtn'), providerBadge: $('providerBadge'), sideProvider: $('sideProvider'),
    accountBtn: $('accountBtn'), accountMenu: $('accountMenu'), menuName: $('menuName'), menuAlias: $('menuAlias'), logout: $('logoutBtn'),
    backBtn: $('backBtn'), title: $('convTitle'), meta: $('convMeta'), moreBtn: $('moreBtn'),
    dirBar: $('dirBar'), dirToggle: $('dirToggle'), dirCount: $('dirCount'), dirSize: $('dirSize'), dirAdd: $('dirAdd'), dirList: $('dirList'),
    scroll: $('scroll'), empty: $('emptyState'), heroBox: $('heroBox'), composerWrap: $('composerWrap'), sugg: $('sugg'), msgs: $('msgs'),
    composer: $('composer'), input: $('textInput'), sendBtn: $('sendBtn'), composerModel: $('composerModel'), attachBtn: $('attachBtn'), fileInput: $('fileInput'), fileChips: $('fileChips'),
    convMenu: $('convMenu'), dropZone: $('dropZone'), toast: $('toast'),
  };

  var st = {
    me: null, provider: 'demo', providers: {}, plan: 'free', models: FALLBACK.slice(),
    convs: [], cur: null, nextConvId: uid(),
    model: 'flash', reasoning: true,
    streaming: false, ctrl: null,
    query: '', listSig: '', tab: 'all',
    files: [], pending: [],
    menuConv: null, menuAnchor: null, confirmDel: false, confirmT: 0,
    hero: true, leaving: false, dirOpen: true, booted: false,
  };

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
        /* ответ, оборвавшийся перезагрузкой страницы, не должен «думать» вечно */
        st.convs.forEach(function (c) { (c.messages || []).forEach(function (m) { if (m.role === 'assistant' && m.status === 'running') { m.status = 'stopped'; if (!m.ms) m.ms = 0; } }); });
        /* открываем ту же беседу, что была открыта (на телефоне — стартуем со списка) */
        if (d.cur && window.innerWidth > 900) { for (var i = 0; i < st.convs.length; i++) if (st.convs[i].id === d.cur && st.convs[i].messages && st.convs[i].messages.length && !st.convs[i].archived) st.cur = st.convs[i]; }
      }
    } catch (e) {}
  }
  function saveNow() {
    clearTimeout(saveT);
    try { localStorage.setItem(STORE, JSON.stringify({ model: st.model, reasoning: st.reasoning, dirOpen: st.dirOpen, cur: st.cur ? st.cur.id : null, convs: st.convs.slice(0, MAX_CONVS) })); } catch (e) {}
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
  function md(src) {
    var lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
    var out = '', para = [], list = null, inCode = false, code = [];
    function flush() { if (para.length) { out += '<p>' + inline(para.join(' ')) + '</p>'; para = []; } }
    function closeList() { if (list) { out += '</' + list + '>'; list = null; } }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], m;
      if (/^```/.test(line)) {
        if (inCode) { out += '<pre><code>' + esc(code.join('\n')) + '</code></pre>'; code = []; inCode = false; }
        else { flush(); closeList(); inCode = true; }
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

  /* ---------- шапка ---------- */
  function providerLabel() {
    if (st.provider === 'demo') return 'демо';
    var p = st.providers[st.provider] || {}; var n = p.keys || 0;
    return (p.name || st.provider) + (n > 1 ? ' · ' + n + ' ' + plural(n, 'ключ', 'ключа', 'ключей') : '');
  }
  function renderHeader() {
    var t = tier(st.model);
    var pre = t.short && t.name.slice(-t.short.length) === t.short ? t.name.slice(0, t.name.length - t.short.length) : '';
    el.modelName.innerHTML = '<span class="pre">' + esc(pre) + '</span><span id="modelShort">' + esc(t.short || t.name) + '</span>';
    el.composerModel.textContent = t.name;
    el.reasonBtn.setAttribute('aria-pressed', st.reasoning ? 'true' : 'false');
    el.reasonBtn.title = st.reasoning ? 'Размышления показываются над ответом. Нажмите, чтобы отключить' : 'Размышления скрыты. Нажмите, чтобы модель размышляла вслух';
    var demo = st.provider === 'demo';
    el.providerBadge.hidden = false;
    el.providerBadge.textContent = demo ? 'демо' : (st.providers[st.provider] || {}).name || st.provider;
    el.providerBadge.classList.toggle('is-live', !demo);
    el.providerBadge.title = demo ? 'Ключи провайдеров не заданы — ответы сценарные' : 'Провайдер: ' + providerLabel();
    el.sideProvider.textContent = demo ? 'демо-режим' : providerLabel();
  }
  function meter(v) { var s = ''; for (var i = 1; i <= 4; i++) s += '<i class="' + (i <= v ? 'on' : '') + '"></i>'; return s; }
  function renderModelMenu() {
    el.modelMenu.innerHTML = st.models.map(function (t) {
      var lock = t.locked ? '<span class="am-lock">' + I.lock + 'Премиум</span>' : '';
      return '<button type="button" role="option" class="am-item' + (t.id === st.model ? ' is-on' : '') + (t.locked ? ' is-locked' : '') + '" data-model="' + esc(t.id) + '" aria-selected="' + (t.id === st.model) + '"' + (t.locked ? ' aria-disabled="true"' : '') + '>' +
        '<span class="am-name">' + esc(t.name) + lock + '</span>' +
        '<span class="am-tag">' + esc(t.tagline) + '</span>' +
        '<span class="am-desc">' + esc(t.desc) + (t.supportsReasoning === false ? ' · без размышлений' : '') + '</span>' +
        '<span class="am-meters"><span class="am-meter" title="Скорость">' + meter(t.speed) + '</span><span class="am-meter" title="Глубина">' + meter(t.depth) + '</span></span>' +
        '</button>';
    }).join('') +
      '<div class="am-foot">' + (st.plan === 'pro' ? 'Тариф <b>Pro</b>: все модели открыты.' : 'Бесплатный тариф: <b>Lite</b> и <b>Flash</b>; <b>Pro</b> и <b>Giga</b> откроются на платном.') + '<br>' +
      (st.provider === 'demo' ? 'Демо: ключи провайдеров не заданы — ответы сценарные.' : 'Провайдеры: ' + Object.keys(st.providers).map(function (k) { var p = st.providers[k]; return '<b>' + esc(p.name) + '</b> ' + p.available + '/' + p.keys + ' ключ' + plural(p.keys, '', 'а', 'ей'); }).join(' · ') + '. Полоски — скорость и глубина.') + '</div>';
  }
  function openMenu(m) { m.hidden = false; if (m === el.modelMenu) el.modelBtn.setAttribute('aria-expanded', 'true'); }
  function closeMenus() {
    el.modelMenu.hidden = true; el.accountMenu.hidden = true; el.modelBtn.setAttribute('aria-expanded', 'false');
    closeConvMenu();
  }

  /* ---------- список бесед ---------- */
  function tabCounts() {
    var a = 0, r = 0; st.convs.forEach(function (c) { if (c.archived) r++; else a++; });
    el.tabAll.textContent = a ? String(a) : ''; el.tabArch.textContent = r ? String(r) : '';
  }
  function renderList() {
    tabCounts();
    var q = st.query.trim().toLowerCase();
    var arr = st.convs.filter(function (c) { return st.tab === 'archived' ? !!c.archived : !c.archived; })
      .sort(function (a, b) { return (!!b.pinned - !!a.pinned) || (b.updatedAt - a.updatedAt); })
      .filter(function (c) {
        if (!q) return true;
        if (String(c.title || '').toLowerCase().indexOf(q) >= 0) return true;
        return (c.messages || []).some(function (m) { return String(m.content || '').toLowerCase().indexOf(q) >= 0; });
      });
    if (!arr.length) {
      var head = q ? 'Ничего не найдено' : (st.tab === 'archived' ? 'Архив пуст' : 'Бесед пока нет');
      var sub = q ? 'Попробуйте другой запрос.' : (st.tab === 'archived' ? 'Беседа попадает сюда через меню ⋮ → «В архив».' : 'Задайте первый вопрос — беседа появится здесь.');
      el.convList.innerHTML = '<div class="as-empty"><b>' + head + '</b>' + sub + '</div>';
      st.listSig = ''; return;
    }
    var sig = st.tab + '|' + q + '|' + arr.map(function (c) { return c.id + (c.pinned ? 'p' : '') + (st.cur && c.id === st.cur.id ? 'a' : '') + (c.title || '') + c.updatedAt + (c.messages || []).length; }).join(',');
    if (sig === st.listSig) return;
    st.listSig = sig;
    el.convList.innerHTML = arr.map(function (c) {
      var t = tier(c.model || 'flash');
      var n = (c.messages || []).filter(function (m) { return m.role === 'user'; }).length;
      return '<div class="aconv' + (st.cur && c.id === st.cur.id ? ' is-active' : '') + (c.pinned ? ' is-pinned' : '') + (c.archived ? ' is-archived' : '') + '" data-id="' + esc(c.id) + '">' +
        '<button type="button" class="aconv-main" data-open="' + esc(c.id) + '">' +
          '<span class="aconv-title">' + (c.pinned ? '<span class="pin" title="Закреплена">' + I.pin + '</span>' : '') + esc(c.title || 'Новая беседа') + '</span>' +
          '<span class="aconv-meta"><span>' + fmtListTime(c.updatedAt) + '</span><span class="m">' + esc(t.short) + '</span><span>' + n + ' ' + plural(n, 'вопрос', 'вопроса', 'вопросов') + '</span></span>' +
        '</button>' +
        '<button type="button" class="aconv-more" data-more="' + esc(c.id) + '" title="Действия с беседой" aria-label="Действия с беседой" aria-haspopup="menu">' + I.dots + '</button>' +
        '</div>';
    }).join('');
  }

  /* ---------- меню беседы (⋮) ---------- */
  function renderConvMenu() {
    var c = findConv(st.menuConv); if (!c) return;
    var items = [
      { act: 'pin', label: c.pinned ? 'Открепить' : 'Закрепить', ico: I.pin },
      { act: 'archive', label: c.archived ? 'Вернуть из архива' : 'В архив', ico: I.archive },
      { act: 'rename', label: 'Переименовать', ico: I.pencil },
      { act: 'export', label: 'Экспорт в .md', ico: I.download },
      { act: 'clear', label: 'Очистить историю', ico: I.eraser },
      'sep',
      { act: 'delete', label: st.confirmDel ? 'Точно удалить?' : 'Удалить беседу', ico: I.trash, danger: true },
    ];
    el.convMenu.innerHTML = '<div class="ctx-title">' + esc(c.title || 'Беседа') + '</div>' + items.map(function (it) {
      if (it === 'sep') return '<div class="sep"></div>';
      return '<button type="button" role="menuitem" data-act="' + it.act + '"' + (it.act === 'delete' && st.confirmDel ? ' class="danger is-confirm"' : (it.danger ? ' class="danger"' : '')) + '>' + it.ico + esc(it.label) + '</button>';
    }).join('') + '<div class="ctx-hint">Esc — закрыть</div>';
  }
  function openConvMenu(anchor, id) {
    if (!findConv(id)) return;
    closeMenus();
    st.menuConv = id; st.confirmDel = false; st.menuAnchor = anchor;
    renderConvMenu();
    el.convMenu.hidden = false;
    var r = anchor.getBoundingClientRect();
    var mw = el.convMenu.offsetWidth, mh = el.convMenu.offsetHeight;
    var x = Math.max(8, Math.min(r.right - mw, window.innerWidth - mw - 8));
    var y = r.bottom + 6; if (y + mh > window.innerHeight - 8) y = Math.max(8, r.top - mh - 6);
    el.convMenu.style.left = x + 'px'; el.convMenu.style.top = y + 'px';
    anchor.classList.add('is-open');
  }
  function closeConvMenu() {
    el.convMenu.hidden = true;
    if (st.menuAnchor) { st.menuAnchor.classList.remove('is-open'); st.menuAnchor = null; }
    clearTimeout(st.confirmT);
  }
  function actConv(act) {
    var c = findConv(st.menuConv); if (!c) { closeConvMenu(); return; }
    var id = c.id;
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
      purgeFiles(id);
      c.messages = []; c.updatedAt = Date.now();
      if (st.cur && st.cur.id === id) discardPending();
      save(); st.listSig = ''; renderList(); renderThread(); closeConvMenu(); toast('История очищена'); return;
    }
    if (act === 'delete') {
      if (!st.confirmDel) { st.confirmDel = true; renderConvMenu(); clearTimeout(st.confirmT); st.confirmT = setTimeout(function () { st.confirmDel = false; if (!el.convMenu.hidden) renderConvMenu(); }, 3500); return; }
      purgeFiles(id); closeConvMenu(); delConv(id); return;
    }
  }
  function startRename(id) {
    var c = findConv(id); var row = el.convList.querySelector('.aconv[data-id="' + id + '"]'); if (!c || !row) return;
    var titleEl = row.querySelector('.aconv-title'); if (!titleEl) return;
    var input = document.createElement('input'); input.className = 'aconv-edit'; input.value = c.title || ''; input.maxLength = 80; input.setAttribute('aria-label', 'Название беседы');
    titleEl.replaceWith(input); input.focus(); input.select();
    var finished = false;
    function done(keep) {
      if (finished) return; finished = true;
      if (keep) { var v = input.value.replace(/\s+/g, ' ').trim(); if (v) c.title = v; }
      saveNow(); st.listSig = ''; renderList(); renderThreadMeta();
    }
    input.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); done(false); } });
    input.addEventListener('blur', function () { done(true); });
    input.addEventListener('click', function (e) { e.stopPropagation(); });
  }
  function download(blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function exportConv(id) {
    var c = findConv(id); if (!c) return;
    var md = '# ' + (c.title || 'Беседа') + '\n\n_' + new Date(c.createdAt || Date.now()).toLocaleString('ru-RU') + ' · MfiSerli AI_\n\n';
    c.messages.forEach(function (m) {
      if (m.role === 'user') { md += '**Вы:** ' + (m.files && m.files.length ? '[' + m.files.map(function (f) { return f.name; }).join(', ') + '] ' : '') + m.content + '\n\n'; return; }
      if (m.reasoning) md += '<details><summary>Размышления</summary>\n\n' + m.reasoning + '\n\n</details>\n\n';
      md += '**MfiSerli ' + tier(m.modelId || st.model).short + ':** ' + (m.content || (m.status === 'error' ? '_ошибка: ' + (m.error || '') + '_' : '')) + '\n\n';
    });
    download(new Blob([md], { type: 'text/markdown;charset=utf-8' }), String(c.title || 'beseda').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60) + '.md');
    toast('Беседа сохранена в .md');
  }

  /* ---------- директория файлов ---------- */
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
    if (!c || !c.messages.length) { el.dirBar.hidden = true; return; }
    el.dirBar.hidden = false;
    var files = dirFiles(c.id);
    var sum = files.reduce(function (a, f) { return a + (f.size || 0); }, 0);
    el.dirCount.textContent = files.length + ' ' + plural(files.length, 'файл', 'файла', 'файлов');
    el.dirSize.textContent = files.length ? '· ' + fmtSize(sum) : '';
    el.dirToggle.setAttribute('aria-expanded', st.dirOpen ? 'true' : 'false');
    el.dirBar.classList.toggle('is-closed', !st.dirOpen);
    el.dirList.innerHTML = files.length ? files.map(function (f) { return chipHtml(f, { x: true, open: true }); }).join('')
      : '<div class="adir-empty">Файлов пока нет — прикрепите скрепкой, перетащите в окно или вставьте длинный текст (станет .txt). Текстовые файлы модель прочитает при ответе.</div>';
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
    var ready = st.pending.filter(function (f) { return f.id; });
    el.fileChips.hidden = !st.pending.length;
    el.fileChips.innerHTML = st.pending.map(function (f) { return chipHtml(f, { x: true, busy: !f.id }); }).join('');
    if (ready.length !== st.pending.length) return;
  }
  function removeFile(key) {
    /* key — id или tmpId; убирает из композера и (если загружен) с сервера */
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
    if (!c || !c.messages.length) {
      el.title.textContent = c ? (c.title || 'Новая беседа') : 'Новая беседа';
      el.meta.textContent = t.name + ' · ' + (st.reasoning ? 'размышления вкл' : 'без размышлений');
      el.moreBtn.hidden = !c || !c.messages.length;
      return;
    }
    el.title.textContent = c.title || 'Беседа';
    el.meta.textContent = t.name + ' · ' + c.messages.length + ' ' + plural(c.messages.length, 'сообщение', 'сообщения', 'сообщений') + ' · ' + (st.reasoning ? 'размышления вкл' : 'без размышлений') + (c.pinned ? ' · закреплена' : '');
    el.moreBtn.hidden = false;
  }
  function renderThread() {
    var c = st.cur;
    renderThreadMeta();
    var msgs = c ? c.messages : [];
    if (!msgs.length) { el.msgs.innerHTML = ''; el.empty.hidden = false; el.empty.classList.remove('is-leaving'); st.leaving = false; placeComposer(true, true); renderDir(); toBottom(true); return; }
    if (st.hero && !st.leaving) leaveHero();
    el.msgs.innerHTML = msgs.map(msgHtml).join('');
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

  var CHECK = '<svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ERR = '<svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

  function stepsHtml(m) {
    var steps = m.steps || [];
    if (!steps.length && m.status !== 'running') return '';
    var running = m.status === 'running';
    var done = steps.filter(function (s) { return s.status === 'done'; }).length;
    var sum = running ? 'выполняется — ' + (steps.length ? done + ' / ' + steps.length : 'подготовка') + '…'
      : done + ' ' + plural(done, 'шаг', 'шага', 'шагов') + (m.ms ? ' · ' + fmtMs(m.ms) : '');
    var open = running || !!m.stepsOpen;
    var t = tier(m.modelId || st.model);
    var ico = running ? '<span class="spin"></span>' : (m.status === 'error' ? ERR : CHECK);
    var list = steps.map(function (s) {
      var cls = s.status === 'done' ? 'is-done' : s.status === 'error' ? 'is-err' : 'is-run';
      return '<li class="' + cls + '"><span class="t">' + esc(s.title) + '</span><span class="d">' + esc(s.detail || '') + '</span><span class="ms">' + (s.ms ? fmtMs(s.ms) : (s.status === 'running' ? '…' : '')) + '</span></li>';
    }).join('');
    var noreason = (m.reasoningOn === false && !running) ? '<div class="ai-noreason">Без размышлений: ' + (st.reasoning ? 'эта модель их не поддерживает' : 'переключатель «Размышлять» выключен') + '.</div>' : '';
    return '<div class="ai-steps' + (open ? ' is-open' : '') + '">' +
      '<button type="button" class="ai-steps-head" data-steps aria-expanded="' + open + '">' +
        '<span class="ai-steps-ico">' + ico + '</span><b>Ход работы</b>' +
        '<span class="ai-steps-sum">' + esc(sum) + '</span>' +
        (running ? '<span class="ai-steps-live"><i></i><i></i><i></i></span>' : '') +
        '<span class="ai-tag' + (m.status === 'error' ? '' : ' gold') + '">' + esc(t.short) + '</span>' +
      '</button>' +
      '<ol class="ai-steps-list">' + list + '</ol>' + noreason + '</div>';
  }
  function reasonHtml(m) {
    if (!m.reasoning) return '';
    var running = m.status === 'running' && !m.answerStarted;
    return '<details class="ai-reason"' + (running || m.reasonOpen ? ' open' : '') + '>' +
      '<summary>Размышления' + (running ? ' <span class="live"><i></i><i></i><i></i></span>' : '') + (m.reasonMs ? ' <span class="ms">· ' + fmtMs(m.reasonMs) + '</span>' : '') + '</summary>' +
      '<div class="ai-reason-text">' + esc(m.reasoning) + '</div></details>';
  }
  function statsHtml(m) {
    if (m.status === 'running') return '<span class="ai-stats">' + (m.answerStarted ? 'пишет…' : 'думает…') + '</span>';
    if (m.status === 'error') return '<span class="ai-stats"><span class="err">' + esc(m.error || 'ошибка') + '</span></span>';
    var u = m.usage || {};
    var out = u.completion_tokens || tok(m.content);
    var parts = [fmtNum(out) + ' ' + plural(out, 'токен', 'токена', 'токенов')];
    if (m.status === 'stopped') parts.push('остановлено');
    if (m.ms) parts.push(fmtMs(m.ms));
    parts.push(m.reasonMs ? 'размышлял ' + fmtMs(m.reasonMs) : 'без размышлений');
    return '<span class="ai-stats">' + esc(parts.join(' · ')) + '</span>';
  }
  function msgHtml(m) {
    if (m.role === 'user') {
      var files = (m.files || []).map(function (f) { return chipHtml(f, { open: true }); }).join('');
      var text = m.content ? esc(m.content) : '';
      return '<div class="msg user" data-id="' + esc(m.id) + '"><div class="bubble' + (text ? '' : ' files-only') + '">' + text + (files ? '<div class="msg-files">' + files + '</div>' : '') + '</div></div>';
    }
    var cls = 'msg ai' + (m.status === 'running' ? ' is-streaming' : '');
    var txt = m.content ? md(m.content) : '';
    var actions = m.status === 'running' ? '' :
      '<span class="ai-actions">' +
        (m.content ? '<button type="button" class="ai-act" data-act="copy" title="Скопировать ответ"><svg viewBox="0 0 24 24" fill="none"><rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M5 15V5a1 1 0 011-1h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>Копировать</button>' : '') +
        '<button type="button" class="ai-act" data-act="regen" title="Спросить ещё раз"><svg viewBox="0 0 24 24" fill="none"><path d="M20 12a8 8 0 11-2.3-5.6M20 4v4h-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Ещё раз</button>' +
      '</span>';
    return '<div class="' + cls + '" data-id="' + esc(m.id) + '">' +
      '<div class="msg-av"><img src="/assets/img/logo-ai-64.png" width="32" height="32" alt=""></div>' +
      '<div class="msg-body">' + stepsHtml(m) + reasonHtml(m) +
        '<div class="ai-text' + (txt ? '' : ' is-empty') + '">' + txt + '</div>' +
        '<div class="ai-foot">' + statsHtml(m) + actions + '</div>' +
      '</div></div>';
  }
  function refreshNode(m) {
    var n = nodeOf(m.id); if (!n) return;
    var tmp = document.createElement('div'); tmp.innerHTML = msgHtml(m);
    n.parentNode.replaceChild(tmp.firstChild, n);
    toBottom(false);
  }
  function updateSteps(m) {
    var n = nodeOf(m.id); if (!n) return;
    var old = n.querySelector('.ai-steps');
    var tmp = document.createElement('div'); tmp.innerHTML = stepsHtml(m);
    if (old && tmp.firstChild) old.parentNode.replaceChild(tmp.firstChild, old);
    else if (!old && tmp.firstChild) n.querySelector('.msg-body').prepend(tmp.firstChild);
  }
  function updateText(m) {
    var n = nodeOf(m.id); if (!n) return;
    var t = n.querySelector('.ai-text'); if (!t) return;
    t.innerHTML = md(m.content);
    t.classList.toggle('is-empty', !m.content);
    n.classList.toggle('is-streaming', m.status === 'running');
    toBottom(false);
  }
  var raf = 0;
  function scheduleText(m) { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; updateText(m); }); }

  /* ---------- поток ответа ---------- */
  function onEvent(m, ev) {
    if (!ev || !ev.type) return;
    if (ev.type === 'meta') {
      m.model = ev.modelName; m.modelId = ev.model; m.reasoningOn = !!ev.reasoning; m.provider = ev.provider;
      if (!ev.reasoning) m.reasoning = '';
      return;
    }
    if (ev.type === 'step') {
      var steps = m.steps || (m.steps = []);
      var s = null; for (var i = 0; i < steps.length; i++) if (steps[i].id === ev.id) s = steps[i];
      if (!s) { s = { id: ev.id, title: ev.title, detail: ev.detail, status: ev.status }; steps.push(s); }
      if (ev.title) s.title = ev.title; if (ev.detail !== undefined) s.detail = ev.detail; if (ev.status) s.status = ev.status; if (ev.ms !== undefined) s.ms = ev.ms;
      updateSteps(m);
      return;
    }
    if (ev.type === 'reasoning') {
      if (!m.reasoningStarted) { m.reasoningStarted = true; m.reasonT0 = Date.now(); var n = nodeOf(m.id); if (n && !n.querySelector('.ai-reason')) { var d = document.createElement('div'); d.innerHTML = reasonHtml(Object.assign({}, m, { reasoning: ' ', status: 'running', answerStarted: false })); var body = n.querySelector('.msg-body'); var at = n.querySelector('.ai-text'); body.insertBefore(d.firstChild, at); } }
      m.reasoning = (m.reasoning || '') + ev.delta;
      var rn = nodeOf(m.id); var rt = rn && rn.querySelector('.ai-reason-text'); if (rt) rt.textContent = m.reasoning;
      var det = rn && rn.querySelector('.ai-reason'); if (det && !det.open) det.open = true;
      toBottom(false);
      return;
    }
    if (ev.type === 'delta') {
      if (!m.answerStarted) { m.answerStarted = true; if (m.reasoningStarted) m.reasonMs = m.reasonMs || (Date.now() - m.reasonT0); var n2 = nodeOf(m.id); if (n2) { n2.classList.add('is-streaming'); var det2 = n2.querySelector('.ai-reason'); if (det2) det2.open = false; } }
      m.content = (m.content || '') + ev.delta;
      scheduleText(m);
      return;
    }
    if (ev.type === 'done') { finish(m, { status: 'done', usage: ev.usage, ms: ev.ms, reasonMs: ev.reasonMs || m.reasonMs, provider: ev.provider, model: ev.modelName, modelId: ev.model }); return; }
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
  function newAssistant() {
    var t = tier(st.model);
    return { id: uid(), role: 'assistant', content: '', reasoning: '', steps: [], status: 'running', model: t.name, modelId: st.model, reasoningOn: st.reasoning, at: Date.now() };
  }
  function send(text) {
    if (st.streaming) return;
    text = String(text || '').trim();
    var files = st.pending.filter(function (f) { return f.id; });
    if (!text && !files.length) return;
    if (!text) text = 'Посмотри прикреплённые файлы: ' + files.map(function (f) { return f.name; }).join(', ');
    if (st.cur && st.cur.archived) { st.cur.archived = false; }
    if (!st.cur) {
      st.cur = { id: st.nextConvId, title: '', createdAt: Date.now(), updatedAt: Date.now(), messages: [], model: st.model, pinned: false, archived: false };
      st.nextConvId = uid();
      st.convs.unshift(st.cur); if (st.convs.length > MAX_CONVS) st.convs.length = MAX_CONVS;
    }
    var c = st.cur;
    if (!c.messages.length) c.title = text.length > 60 ? text.slice(0, 57).replace(/\s+$/, '') + '…' : text;
    c.model = st.model;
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
  function stop() { if (st.ctrl) st.ctrl.abort(); }
  function regenerate() {
    if (st.streaming || !st.cur) return;
    var c = st.cur, idx = -1;
    for (var i = c.messages.length - 1; i >= 0; i--) if (c.messages[i].role === 'user') { idx = i; break; }
    if (idx < 0) return;
    var files = (c.messages[idx].files || []).map(function (f) { return f.id; });
    c.messages = c.messages.slice(0, idx + 1);
    var a = newAssistant(); c.messages.push(a); c.updatedAt = Date.now();
    renderThread(); renderList(); save();
    stream(c, a, files);
  }
  function openConv(id) {
    if (st.streaming) stop();
    var c = findConv(id); if (!c) return;
    if (st.pending.length) discardPending();
    st.cur = c;
    if (c.archived) { st.tab = 'all'; syncTabs(); }
    renderThread(); renderList(); save();
    el.shell.classList.add('is-thread');
    if (window.innerWidth > 900) el.input.focus();
  }
  function newConv() {
    if (st.streaming) stop();
    if (st.pending.length) discardPending();
    st.cur = null; st.nextConvId = uid();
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
      toast(t.short + ' — модель платного тарифа. На бесплатном открыты Lite и Flash.', true);
      return;
    }
    st.model = id; save(); renderHeader(); renderModelMenu(); renderThreadMeta();
    toast('Модель: ' + t.name);
  }
  function setReasoning(on) {
    st.reasoning = !!on; save(); renderHeader(); renderThreadMeta();
    toast(on ? 'Размышления включены' : 'Размышления выключены — ответ без блока «Размышления»');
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
    var has = !!el.input.value.trim() || st.pending.some(function (f) { return f.id; });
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
    /* один обработчик на document: событие с оболочки всплывает до body — иначе файл добавится дважды */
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
    el.dirAdd.addEventListener('click', function (e) { e.stopPropagation(); el.fileInput.click(); });
    el.dirToggle.addEventListener('click', function (e) { if (e.target.closest('#dirAdd')) return; st.dirOpen = !st.dirOpen; save(); renderDir(); });
    el.dirList.addEventListener('click', function (e) {
      var x = e.target.closest('[data-file-x]'); if (x) { e.stopPropagation(); removeFile(x.getAttribute('data-file-x')); return; }
      var chip = e.target.closest('[data-file]'); if (chip) openFile(chip.getAttribute('data-file'));
    });
    el.dirList.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { var chip = e.target.closest('[data-file]'); if (chip) { e.preventDefault(); openFile(chip.getAttribute('data-file')); } } });
    el.msgs.addEventListener('click', function (e) {
      var chip = e.target.closest('.msg.user [data-file]'); if (chip) { openFile(chip.getAttribute('data-file')); return; }
      var head = e.target.closest('[data-steps]');
      if (head) {
        var n = head.closest('.msg'), m = findMsg(n.getAttribute('data-id'));
        if (m) { m.stepsOpen = !m.stepsOpen; updateSteps(m); }
        return;
      }
      var act = e.target.closest('[data-act]');
      if (act) {
        var n2 = act.closest('.msg'), m2 = findMsg(n2.getAttribute('data-id'));
        if (m2 && act.getAttribute('data-act') === 'copy') copyText(m2.content);
        if (act.getAttribute('data-act') === 'regen') regenerate();
      }
    });
    el.msgs.addEventListener('toggle', function (e) {
      var d = e.target; if (!d || !d.classList || !d.classList.contains('ai-reason')) return;
      var n = d.closest('.msg'), m = n && findMsg(n.getAttribute('data-id')); if (m) m.reasonOpen = d.open;
    }, true);

    el.newBtn.addEventListener('click', newConv);
    el.backBtn.addEventListener('click', function () { el.shell.classList.remove('is-thread'); });
    el.search.addEventListener('input', function () { st.query = el.search.value; st.listSig = ''; renderList(); });
    el.tabs.addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (!b) return; st.tab = b.getAttribute('data-tab'); syncTabs(); renderList(); });
    el.convList.addEventListener('click', function (e) {
      var more = e.target.closest('[data-more]');
      if (more) { e.stopPropagation(); openConvMenu(more, more.getAttribute('data-more')); return; }
      if (e.target.closest('.aconv-edit')) return;
      var row = e.target.closest('.aconv'); if (row) openConv(row.getAttribute('data-id'));
    });
    el.convList.addEventListener('keydown', function (e) { if (e.target.closest('.aconv-edit')) return; if (e.key === 'Enter' || e.key === ' ') { var row = e.target.closest('.aconv-main'); if (row) { e.preventDefault(); openConv(row.getAttribute('data-open')); } } });
    el.convMenu.addEventListener('click', function (e) { var b = e.target.closest('[data-act]'); if (b) actConv(b.getAttribute('data-act')); e.stopPropagation(); });
    el.moreBtn.addEventListener('click', function (e) { e.stopPropagation(); if (st.cur) openConvMenu(el.moreBtn, st.cur.id); });
    el.modelBtn.addEventListener('click', function (e) { e.stopPropagation(); var willOpen = el.modelMenu.hidden; closeMenus(); if (willOpen) { renderModelMenu(); openMenu(el.modelMenu); } });
    el.modelMenu.addEventListener('click', function (e) { var b = e.target.closest('[data-model]'); if (b) { setModel(b.getAttribute('data-model')); if (!el.modelMenu.hidden && !tier(b.getAttribute('data-model')).locked) closeMenus(); } e.stopPropagation(); });
    el.reasonBtn.addEventListener('click', function () { setReasoning(!st.reasoning); });
    el.accountBtn.addEventListener('click', function (e) { e.stopPropagation(); var willOpen = el.accountMenu.hidden; closeMenus(); if (willOpen) openMenu(el.accountMenu); });
    el.accountMenu.addEventListener('click', function (e) { e.stopPropagation(); });
    el.logout.addEventListener('click', function () { Auth.logout(); });
    document.addEventListener('click', function (e) { if (e.target.closest('#convMenu')) return; closeMenus(); });
    window.addEventListener('resize', closeConvMenu);
    el.scroll.addEventListener('scroll', closeConvMenu, { passive: true });
    el.sugg.addEventListener('click', function (e) { var b = e.target.closest('[data-q]'); if (b) send(b.getAttribute('data-q')); });
    bindDrag();
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      var typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
      if (e.key === 'Escape') {
        if (!el.convMenu.hidden) { closeConvMenu(); return; }
        if (!el.modelMenu.hidden || !el.accountMenu.hidden) { closeMenus(); return; }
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
    bind(); load(); renderHeader(); renderModelMenu(); updateSendState(); syncTabs();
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
    try {
      var d = await call('ai/models');
      if (d && d.models && d.models.length) {
        st.models = d.models; st.provider = d.provider || 'demo'; st.providers = d.providers || {}; st.plan = d.plan || 'free';
        var cur = tier(st.model); if (cur.id !== st.model || cur.locked) st.model = (st.models.filter(function (t) { return !t.locked; })[1] || st.models[0]).id;
        renderHeader(); renderModelMenu(); renderThreadMeta();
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
    try { var fl = await call('ai/files'); if (fl && Array.isArray(fl.files)) { st.files = fl.files; renderDir(); } } catch (e) {}
    if (window.innerWidth > 900) el.input.focus();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
