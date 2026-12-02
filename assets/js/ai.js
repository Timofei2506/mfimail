/* ==========================================================================
   MfiSerli AI — оболочка ИИ (клиент)

   • линейка моделей MfiSerli 1.0: Lite / Flash / Pro / Giga (список — с сервера);
   • ответ приходит потоком (SSE, /api/ai/chat): шаги агента, размышления, текст;
   • над каждым ответом видно, что делала модель и размышляла ли она;
   • беседы хранятся в браузере (localStorage), модель и режим — тоже.
   ========================================================================== */
(function () {
  'use strict';

  var STORE = 'mfiserli.ai.v1';
  var MAX_CONVS = 60;          /* сколько бесед храним */
  var MAX_MSGS = 200;          /* сообщений в одной беседе */
  var HIST = 20;               /* сколько сообщений истории уходит модели */
  var FALLBACK = [
    { id: 'lite',  name: 'MfiSerli 1.0 Lite',  short: 'Lite',  tagline: 'Быстро и легко',            desc: 'Короткие ответы, переписка, простые вопросы',       speed: 4, depth: 1, reasoning: false },
    { id: 'flash', name: 'MfiSerli 1.0 Flash', short: 'Flash', tagline: 'Баланс скорости и качества', desc: 'Повседневные задачи: тексты, код, разбор',        speed: 3, depth: 2, reasoning: false },
    { id: 'pro',   name: 'MfiSerli 1.0 Pro',   short: 'Pro',   tagline: 'Сложные задачи',            desc: 'Анализ, планирование, рассуждения по шагам',       speed: 2, depth: 3, reasoning: true },
    { id: 'giga',  name: 'MfiSerli 1.0 Giga',  short: 'Giga',  tagline: 'Максимальная глубина',      desc: 'Самые сложные задачи, длинные цепочки рассуждений', speed: 1, depth: 4, reasoning: true },
  ];

  function $(id) { return document.getElementById(id); }
  var el = {
    gate: $('loginGate'), shell: $('aiShell'), side: $('aiSide'),
    convList: $('convList'), search: $('convSearch'), newBtn: $('newBtn'),
    modelBtn: $('modelBtn'), modelName: $('modelName'), modelMenu: $('modelMenu'), reasonBtn: $('reasonBtn'), providerBadge: $('providerBadge'), sideProvider: $('sideProvider'),
    accountBtn: $('accountBtn'), accountMenu: $('accountMenu'), menuName: $('menuName'), menuAlias: $('menuAlias'), logout: $('logoutBtn'),
    backBtn: $('backBtn'), title: $('convTitle'), meta: $('convMeta'), clearBtn: $('clearBtn'),
    scroll: $('scroll'), empty: $('emptyState'), sugg: $('sugg'), msgs: $('msgs'),
    composer: $('composer'), input: $('textInput'), sendBtn: $('sendBtn'), composerModel: $('composerModel'),
    toast: $('toast'),
  };

  var st = {
    me: null, provider: null, models: FALLBACK.slice(),
    convs: [], cur: null,
    model: 'flash', reasoning: true,
    streaming: false, ctrl: null,
    query: '', listSig: '',
  };

  /* ---------- мелочи ---------- */
  var toastTimer;
  function toast(text, isError) {
    if (!el.toast) return;
    el.toast.textContent = text;
    el.toast.classList.toggle('is-error', !!isError);
    el.toast.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove('is-on'); }, 2800);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid() { return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function plural(n, one, few, many) { var m10 = n % 10, m100 = n % 100; return (m10 === 1 && m100 !== 11) ? one : (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) ? few : many; }
  function fmtNum(n) { return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function tok(s) { return Math.max(0, Math.round(String(s || '').length / 3.6)); }
  function fmtMs(ms) { if (!ms || ms < 0) return ''; if (ms < 1000) return Math.round(ms) + ' мс'; var s = ms / 1000; return (s < 10 ? s.toFixed(1) : Math.round(s)) + ' с'; }
  function fmtTime(ts) { var d = new Date(ts); var p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getHours()) + ':' + p(d.getMinutes()); }
  function fmtListTime(ts) {
    var d = new Date(ts), now = new Date();
    var day = function (x) { return x.getFullYear() + '-' + x.getMonth() + '-' + x.getDate(); };
    if (day(d) === day(now)) return fmtTime(ts);
    if (day(d) === day(new Date(now.getTime() - 864e5))) return 'вчера';
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  }
  function tier(id) { for (var i = 0; i < st.models.length; i++) if (st.models[i].id === id) return st.models[i]; return st.models[1] || st.models[0]; }
  function nearBottom() { return el.scroll.scrollHeight - el.scroll.scrollTop - el.scroll.clientHeight < 90; }
  function toBottom(force) { if (force || nearBottom()) el.scroll.scrollTop = el.scroll.scrollHeight; }

  /* ---------- хранилище ---------- */
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (d && Array.isArray(d.convs)) {
        st.convs = d.convs; st.model = d.model || 'flash'; st.reasoning = d.reasoning !== false;
        /* ответ, оборвавшийся перезагрузкой страницы, не должен «думать» вечно */
        st.convs.forEach(function (c) { (c.messages || []).forEach(function (m) { if (m.role === 'assistant' && m.status === 'running') { m.status = 'stopped'; if (!m.ms) m.ms = 0; } }); });
        /* открываем ту же беседу, что была открыта (на телефоне — стартуем со списка) */
        if (d.cur && window.innerWidth > 900) { for (var i = 0; i < st.convs.length; i++) if (st.convs[i].id === d.cur) st.cur = st.convs[i]; }
      }
    } catch (e) {}
  }
  function saveNow() {
    clearTimeout(saveT);
    try { localStorage.setItem(STORE, JSON.stringify({ model: st.model, reasoning: st.reasoning, cur: st.cur ? st.cur.id : null, convs: st.convs.slice(0, MAX_CONVS) })); } catch (e) {}
  }
  var saveT;
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(saveNow, 150);
  }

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
  function renderHeader() {
    var t = tier(st.model);
    var pre = t.short && t.name.slice(-t.short.length) === t.short ? t.name.slice(0, t.name.length - t.short.length) : '';
    el.modelName.innerHTML = '<span class="pre">' + esc(pre) + '</span><span id="modelShort">' + esc(t.short || t.name) + '</span>';
    el.composerModel.textContent = t.name;
    el.reasonBtn.setAttribute('aria-pressed', st.reasoning ? 'true' : 'false');
    el.reasonBtn.title = st.reasoning ? 'Размышления показываются над ответом. Нажмите, чтобы отключить' : 'Размышления скрыты. Нажмите, чтобы модель размышляла вслух';
    var demo = st.provider !== 'groq';
    el.providerBadge.hidden = !demo;
    el.providerBadge.textContent = st.provider === 'demo' ? 'демо' : (demo ? 'демо' : '');
    el.sideProvider.textContent = st.provider === 'groq' ? 'Groq' : 'демо-режим';
  }
  function meter(v) { var s = ''; for (var i = 1; i <= 4; i++) s += '<i class="' + (i <= v ? 'on' : '') + '"></i>'; return s; }
  function renderModelMenu() {
    el.modelMenu.innerHTML = st.models.map(function (t) {
      return '<button type="button" role="option" class="am-item' + (t.id === st.model ? ' is-on' : '') + '" data-model="' + esc(t.id) + '" aria-selected="' + (t.id === st.model) + '">' +
        '<span class="am-name">' + esc(t.name) + '</span>' +
        '<span class="am-tag">' + esc(t.tagline) + '</span>' +
        '<span class="am-desc">' + esc(t.desc) + (t.supportsReasoning === false ? ' · без размышлений' : '') + '</span>' +
        '<span class="am-meters"><span class="am-meter" title="Скорость">' + meter(t.speed) + '</span><span class="am-meter" title="Глубина">' + meter(t.depth) + '</span></span>' +
        '</button>';
    }).join('') + '<div class="am-foot">Провайдер: ' + (st.provider === 'groq' ? 'Groq' : 'демо — модель ещё не подключена, ответы сценарные') + '. Полоски: скорость и глубина.</div>';
  }
  function openMenu(m) { m.hidden = false; if (m === el.modelMenu) el.modelBtn.setAttribute('aria-expanded', 'true'); }
  function closeMenus() { el.modelMenu.hidden = true; el.accountMenu.hidden = true; el.modelBtn.setAttribute('aria-expanded', 'false'); }

  /* ---------- список бесед ---------- */
  function renderList() {
    var q = st.query.trim().toLowerCase();
    var arr = st.convs.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; }).filter(function (c) {
      if (!q) return true;
      if (String(c.title || '').toLowerCase().indexOf(q) >= 0) return true;
      return (c.messages || []).some(function (m) { return String(m.content || '').toLowerCase().indexOf(q) >= 0; });
    });
    if (!arr.length) {
      el.convList.innerHTML = '<div class="as-empty"><b>' + (q ? 'Ничего не найдено' : 'Бесед пока нет') + '</b>' + (q ? 'Попробуйте другой запрос.' : 'Задайте первый вопрос — беседа появится здесь.') + '</div>';
      return;
    }
    var html = arr.map(function (c) {
      var t = tier(c.model || 'flash');
      var n = (c.messages || []).filter(function (m) { return m.role === 'user'; }).length;
      return '<div class="aconv' + (st.cur && c.id === st.cur.id ? ' is-active' : '') + '" data-id="' + esc(c.id) + '" role="button" tabindex="0">' +
        '<span class="aconv-title">' + esc(c.title || 'Новая беседа') + '</span>' +
        '<span class="aconv-meta"><span>' + fmtListTime(c.updatedAt) + '</span><span class="m">' + esc(t.short) + '</span><span>' + n + ' ' + plural(n, 'вопрос', 'вопроса', 'вопросов') + '</span></span>' +
        '<button type="button" class="aconv-del" data-del="' + esc(c.id) + '" title="Удалить беседу" aria-label="Удалить беседу"><svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>' +
        '</div>';
    }).join('');
    if (html === st.listSig) return;
    st.listSig = html;
    el.convList.innerHTML = html;
  }

  /* ---------- беседа ---------- */
  function curConv() { return st.cur; }
  function renderThreadMeta() {
    var c = st.cur, t = tier(st.model);
    if (!c || !c.messages.length) {
      el.title.textContent = c ? (c.title || 'Новая беседа') : 'Новая беседа';
      el.meta.textContent = t.name + ' · ' + (st.reasoning ? 'размышления вкл' : 'без размышлений');
      el.clearBtn.hidden = !(c && c.messages.length);
      return;
    }
    el.title.textContent = c.title || 'Беседа';
    el.meta.textContent = t.name + ' · ' + c.messages.length + ' ' + plural(c.messages.length, 'сообщение', 'сообщения', 'сообщений') + ' · ' + (st.reasoning ? 'размышления вкл' : 'без размышлений');
    el.clearBtn.hidden = false;
  }
  function renderThread() {
    var c = st.cur;
    renderThreadMeta();
    var msgs = c ? c.messages : [];
    el.empty.hidden = msgs.length > 0;
    el.msgs.innerHTML = msgs.map(msgHtml).join('');
    toBottom(true);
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
      return '<div class="msg user" data-id="' + esc(m.id) + '"><div class="bubble">' + esc(m.content) + '</div></div>';
    }
    var cls = 'msg ai' + (m.status === 'running' ? ' is-streaming' : '');
    var text = m.content ? md(m.content) : '';
    var actions = m.status === 'running' ? '' :
      '<span class="ai-actions">' +
        (m.content ? '<button type="button" class="ai-act" data-act="copy" title="Скопировать ответ"><svg viewBox="0 0 24 24" fill="none"><rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M5 15V5a1 1 0 011-1h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>Копировать</button>' : '') +
        '<button type="button" class="ai-act" data-act="regen" title="Спросить ещё раз"><svg viewBox="0 0 24 24" fill="none"><path d="M20 12a8 8 0 11-2.3-5.6M20 4v4h-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Ещё раз</button>' +
      '</span>';
    return '<div class="' + cls + '" data-id="' + esc(m.id) + '">' +
      '<div class="msg-av"><svg viewBox="0 0 24 24" fill="none"><path d="M12 3l2.2 6.3L20.5 11.5l-6.3 2.2L12 20l-2.2-6.3L3.5 11.5l6.3-2.2z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg></div>' +
      '<div class="msg-body">' + stepsHtml(m) + reasonHtml(m) +
        '<div class="ai-text' + (text ? '' : ' is-empty') + '">' + text + '</div>' +
        '<div class="ai-foot">' + statsHtml(m) + actions + '</div>' +
      '</div></div>';
  }
  function refreshNode(m) {
    var n = nodeOf(m.id);
    if (!n) return;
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
    var cls = n.classList; cls.toggle('is-streaming', m.status === 'running');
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
      var rt = nodeOf(m.id) && nodeOf(m.id).querySelector('.ai-reason-text'); if (rt) rt.textContent = m.reasoning;
      var det = nodeOf(m.id) && nodeOf(m.id).querySelector('.ai-reason'); if (det && !det.open) det.open = true;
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

  async function stream(c, a) {
    st.streaming = true; st.ctrl = new AbortController(); updateSendState();
    var hist = c.messages.slice(0, -1)
      .filter(function (m) { return m.role === 'user' ? !!m.content : (!!m.content && m.status !== 'error'); })
      .slice(-HIST).map(function (m) { return { role: m.role, content: m.content }; });
    try {
      var base = await Auth.apiBase();
      var r = await fetch(base + '/api/ai/chat', {
        method: 'POST', headers: Auth.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ model: a.modelId, reasoning: a.reasoningOn, messages: hist }), signal: st.ctrl.signal,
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
    if (!text) return;
    if (!st.cur) { st.cur = { id: uid(), title: '', createdAt: Date.now(), updatedAt: Date.now(), messages: [], model: st.model }; st.convs.unshift(st.cur); if (st.convs.length > MAX_CONVS) st.convs.length = MAX_CONVS; }
    var c = st.cur;
    if (!c.messages.length) c.title = text.length > 60 ? text.slice(0, 57).replace(/\s+$/, '') + '…' : text;
    c.model = st.model;
    c.messages.push({ id: uid(), role: 'user', content: text, at: Date.now() });
    if (c.messages.length > MAX_MSGS) c.messages = c.messages.slice(-MAX_MSGS);
    var a = newAssistant();
    c.messages.push(a);
    c.updatedAt = Date.now();
    el.input.value = ''; grow(); updateSendState();
    renderThread(); renderList(); save();
    el.shell.classList.add('is-thread');
    if (window.innerWidth > 900) el.input.focus();
    stream(c, a);
  }
  function stop() { if (st.ctrl) st.ctrl.abort(); }
  function regenerate() {
    if (st.streaming || !st.cur) return;
    var c = st.cur, idx = -1;
    for (var i = c.messages.length - 1; i >= 0; i--) if (c.messages[i].role === 'user') { idx = i; break; }
    if (idx < 0) return;
    c.messages = c.messages.slice(0, idx + 1);
    var a = newAssistant(); c.messages.push(a); c.updatedAt = Date.now();
    renderThread(); renderList(); save();
    stream(c, a);
  }
  function openConv(id) {
    if (st.streaming) stop();
    var c = null; for (var i = 0; i < st.convs.length; i++) if (st.convs[i].id === id) c = st.convs[i];
    st.cur = c || null;
    renderThread(); renderList();
    el.shell.classList.add('is-thread');
    if (window.innerWidth > 900) el.input.focus();
  }
  function newConv() {
    if (st.streaming) stop();
    st.cur = null;
    renderThread(); renderList();
    el.shell.classList.add('is-thread');
    el.input.focus();
  }
  function delConv(id) {
    st.convs = st.convs.filter(function (c) { return c.id !== id; });
    if (st.cur && st.cur.id === id) { if (st.streaming) stop(); st.cur = null; }
    save(); renderList(); renderThread();
    toast('Беседа удалена');
  }
  function setModel(id) {
    var t = tier(id); if (!t || t.id !== id) return;   /* неизвестная модель — игнорируем */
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

  /* ---------- композер ---------- */
  function grow() { el.input.style.height = 'auto'; el.input.style.height = Math.min(el.input.scrollHeight, 200) + 'px'; }
  function updateSendState() {
    var has = !!el.input.value.trim();
    el.sendBtn.disabled = !st.streaming && !has;
    el.sendBtn.classList.toggle('is-stop', st.streaming);
    el.sendBtn.title = st.streaming ? 'Остановить (Esc)' : 'Отправить (Enter)';
    el.sendBtn.setAttribute('aria-label', st.streaming ? 'Остановить' : 'Отправить');
  }

  /* ---------- события ---------- */
  function bind() {
    el.composer.addEventListener('submit', function (e) { e.preventDefault(); if (st.streaming) stop(); else send(el.input.value); });
    el.input.addEventListener('input', function () { grow(); updateSendState(); });
    el.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!st.streaming) send(el.input.value); }
      else if (e.key === 'Escape' && st.streaming) { e.preventDefault(); stop(); }
    });
    el.newBtn.addEventListener('click', newConv);
    el.backBtn.addEventListener('click', function () { el.shell.classList.remove('is-thread'); });
    el.search.addEventListener('input', function () { st.query = el.search.value; st.listSig = ''; renderList(); });
    el.convList.addEventListener('click', function (e) {
      var del = e.target.closest('[data-del]');
      if (del) { e.stopPropagation(); delConv(del.getAttribute('data-del')); return; }
      var row = e.target.closest('.aconv'); if (row) openConv(row.getAttribute('data-id'));
    });
    el.convList.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { var row = e.target.closest('.aconv'); if (row && !e.target.closest('[data-del]')) { e.preventDefault(); openConv(row.getAttribute('data-id')); } } });
    el.clearBtn.addEventListener('click', function () { if (st.cur) delConv(st.cur.id); });
    el.modelBtn.addEventListener('click', function (e) { e.stopPropagation(); var willOpen = el.modelMenu.hidden; closeMenus(); if (willOpen) { renderModelMenu(); openMenu(el.modelMenu); } });
    el.modelMenu.addEventListener('click', function (e) { var b = e.target.closest('[data-model]'); if (b) { setModel(b.getAttribute('data-model')); closeMenus(); } e.stopPropagation(); });
    el.reasonBtn.addEventListener('click', function () { setReasoning(!st.reasoning); });
    el.accountBtn.addEventListener('click', function (e) { e.stopPropagation(); var willOpen = el.accountMenu.hidden; closeMenus(); if (willOpen) openMenu(el.accountMenu); });
    el.accountMenu.addEventListener('click', function (e) { e.stopPropagation(); });
    el.logout.addEventListener('click', function () { Auth.logout(); });
    document.addEventListener('click', closeMenus);
    el.sugg.addEventListener('click', function (e) { var b = e.target.closest('[data-q]'); if (b) send(b.getAttribute('data-q')); });
    el.msgs.addEventListener('click', function (e) {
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
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      var typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
      if (e.key === 'Escape') { if (!el.modelMenu.hidden || !el.accountMenu.hidden) { closeMenus(); return; } if (st.streaming && !typing) { stop(); return; } return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); if (window.innerWidth <= 900) el.shell.classList.remove('is-thread'); el.search.focus(); }
      else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); newConv(); }
    });
    window.addEventListener('online', function () { toast('Связь восстановлена'); });
  }
  function findMsg(id) {
    var c = st.cur; if (!c) return null;
    for (var i = 0; i < c.messages.length; i++) if (c.messages[i].id === id) return c.messages[i];
    return null;
  }

  /* ---------- запуск ---------- */
  async function init() {
    bind(); load(); renderHeader(); renderModelMenu(); updateSendState();
    if (!Auth.token()) {
      if (el.gate) el.gate.hidden = false;
      if (el.shell) el.shell.hidden = true;
      return;
    }
    if (el.gate) el.gate.hidden = true;
    if (el.shell) el.shell.hidden = false;
    renderList(); renderThread();
    try {
      var d = await Auth.call('ai/models');
      if (d && d.models && d.models.length) { st.models = d.models; st.provider = d.provider; if (!st.models.some(function (t) { return t.id === st.model; })) st.model = st.models[1] ? st.models[1].id : st.models[0].id; renderHeader(); renderModelMenu(); renderThreadMeta(); }
    } catch (e) { /* останется встроенный список */ }
    try {
      var me = await Auth.call('auth/me');
      if (me && me.user) {
        st.me = me.user;
        var name = me.user.displayName || me.user.alias || me.user.email || '?';
        el.menuName.textContent = name;
        el.menuAlias.textContent = me.user.alias || me.user.email || '';
        el.accountBtn.textContent = name.trim().charAt(0).toUpperCase();
        el.accountBtn.hidden = false;
      }
    } catch (e) {}
    if (window.innerWidth > 900) el.input.focus();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
