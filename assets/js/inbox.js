/* ==========================================================================
   MfiSerli Mail — логика почтового интерфейса v3.1
   Работает через Auth.call (адрес API определяет auth.js).

   Три колонки: панель, список, чтение (или настройки). Возможности:
     • поиск по отправителю, теме и тексту; папка «Непрочитанные»
     • группы по датам (Сегодня / Вчера / дата)
     • чтение HTML в изолированном iframe или только текст — настройка
     • коды подтверждения (4–8 цифр) подхватываются из письма — одна кнопка «копировать»
     • вложения, размер, навигация ←/→ по списку
     • клавиатура: J/K, Enter, Esc, R, C, /, S
     • автообновление 8/15/30/60 с или выключено; уведомление о новых письмах;
       счётчик непрочитанных в заголовке вкладки и точка на favicon
     • настройки хранятся в localStorage (mfimail.prefs)
   ========================================================================== */
(function () {
  'use strict';

  var LS_SEEN = 'mfimail.seen';
  var LS_PREFS = 'mfimail.prefs';
  var DEFAULT_PREFS = { poll: 8, body: 'html', kbd: true, compact: false, notify: true, badge: true };
  var ICON_SRC = '/assets/img/favicon.svg';
  var ICON_BADGE = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="14" fill="#0c0c0f"/>' +
    '<path d="M13 45V17l17 20 17-20v28" fill="none" stroke="#d9b26a" stroke-width="5.2" stroke-linejoin="round"/>' +
    '<circle cx="52" cy="12" r="9" fill="#e0b566" stroke="#0c0c0f" stroke-width="3"/></svg>');

  function $(id) { return document.getElementById(id); }

  var el = {
    gate: $('loginGate'), shell: $('mailShell'), list: $('msgList'), empty: $('emptyState'),
    count: $('msgCount'), unreadCount: $('unreadCount'), poll: $('pollState'), search: $('searchInput'), markAll: $('markAllBtn'),
    addr: $('addrValue'), addrTop: $('addrValueTop'), accountBtn: $('accountBtn'), accountMenu: $('accountMenu'),
    settingsBtn: $('settingsBtn'), logout: $('logoutBtn'), idLink: $('idLink'), addrStatus: $('addrStatus'), copy: $('copyBtn'),
    refresh: $('refreshBtn'), auto: $('autoBtn'), autoTop: $('autoBtnTop'),
    reader: $('reader'), readerEmpty: $('readerEmpty'), readerOpen: $('readerOpen'),
    rFrom: $('readerFrom'), rSubject: $('readerSubject'), rDate: $('readerDate'), rBody: $('readerBody'), rSize: $('readerSize'),
    rAv: $('readerAvatar'), rDel: $('readerDelete'), rPrev: $('readerPrev'), rNext: $('readerNext'), rPos: $('readerPos'),
    rCode: $('readerCode'), rAtt: $('readerAtt'), rSettings: $('openSettings'),
    settings: $('settingsView'), settingsClose: $('settingsClose'),
    toast: $('toast'), kbd: document.querySelector('.kbd-row'),
  };

  var prefs = loadPrefs();

  var state = {
    address: '',
    messages: [],
    visible: [],
    openId: null,
    cursor: -1,
    folder: 'inbox',
    query: '',
    timer: null,
    polling: false,
    loaded: false,
    settingsOpen: false,
    current: null,          /* открытое письмо (объект из API) */
    seen: (function () { try { return JSON.parse(localStorage.getItem(LS_SEEN) || '[]') || []; } catch (e) { return []; } })(),
  };

  /* ---------- настройки ---------- */
  function loadPrefs() {
    var p = {};
    try { p = JSON.parse(localStorage.getItem(LS_PREFS) || '{}') || {}; } catch (e) { p = {}; }
    var out = {};
    Object.keys(DEFAULT_PREFS).forEach(function (k) { out[k] = (p[k] !== undefined) ? p[k] : DEFAULT_PREFS[k]; });
    return out;
  }
  function savePrefs() { try { localStorage.setItem(LS_PREFS, JSON.stringify(prefs)); } catch (e) {} }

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
  function plural(n, one, few, many) { var m = n % 100, k = n % 10; if (m > 10 && m < 20) return many; if (k === 1) return one; if (k >= 2 && k <= 4) return few; return many; }
  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function fmtTime(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }
  function fmtDate(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    var now = new Date();
    if (sameDay(d, now)) return fmtTime(iso);
    if (sameDay(d, new Date(now.getTime() - 864e5))) return 'вчера';
    if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'numeric', year: '2-digit' });
  }
  function dayLabel(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    var now = new Date();
    if (sameDay(d, now)) return 'Сегодня';
    if (sameDay(d, new Date(now.getTime() - 864e5))) return 'Вчера';
    var opts = { day: 'numeric', month: 'long' }; if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString('ru-RU', opts);
  }
  function fmtFull(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    return d.toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function fmtSize(n) {
    if (!n) return '';
    if (n < 1024) return n + ' Б';
    if (n < 1048576) return (n / 1024).toFixed(1).replace('.0', '') + ' КБ';
    return (n / 1048576).toFixed(1) + ' МБ';
  }
  function saveSeen() { try { localStorage.setItem(LS_SEEN, JSON.stringify(state.seen.slice(-500))); } catch (e) {} }
  function markSeen(id) { if (state.seen.indexOf(id) < 0) { state.seen.push(id); saveSeen(); } }

  /* отправитель: строка, объект, массив или {value:[…]} */
  function fromOf(src) {
    var f = src;
    if (typeof f === 'string') return { name: '', address: f };
    if (Array.isArray(f)) f = f[0];
    if (f && f.value && Array.isArray(f.value)) f = f.value[0];
    if (!f || typeof f !== 'object') return { name: '', address: '' };
    return { name: f.name || '', address: f.address || '' };
  }

  /* ---------- favicon с точкой ---------- */
  var iconLink = null;
  function paintIcon(unread) {
    if (!prefs.badge) return;
    if (!iconLink) {
      var links = document.querySelectorAll('link[rel="icon"]');
      for (var i = 0; i < links.length; i++) if (/svg/.test(links[i].type)) { iconLink = links[i]; break; }
    }
    if (!iconLink) return;
    iconLink.href = unread > 0 ? ICON_BADGE : ICON_SRC;
  }

  /* ---------- список ---------- */
  function unreadCount() { return state.messages.filter(function (m) { return state.seen.indexOf(m.id) < 0; }).length; }
  function isUnread(m) { return state.seen.indexOf(m.id) < 0; }

  function paintCounters() {
    var n = state.messages.length, u = unreadCount();
    if (el.count) { el.count.textContent = u ? String(u) : String(n); el.count.dataset.zero = (n === 0) ? '1' : '0'; }
    if (el.unreadCount) { el.unreadCount.textContent = u ? String(u) : ''; }
    if (el.poll) el.poll.textContent = n === 0 ? 'пусто' : n + ' ' + plural(n, 'письмо', 'письма', 'писем');
    document.title = (u ? '(' + u + ') ' : '') + 'Почта — MfiSerli';
    paintIcon(u);
  }

  function applyFilter() {
    var q = state.query.trim().toLowerCase();
    state.visible = state.messages.filter(function (m) {
      if (state.folder === 'unread' && !isUnread(m)) return false;
      if (!q) return true;
      var f = fromOf(m.from);
      return (f.name + ' ' + f.address + ' ' + m.subject + ' ' + (m.intro || '')).toLowerCase().indexOf(q) >= 0;
    });
  }

  function skeleton() {
    var html = '';
    for (var i = 0; i < 5; i++) {
      html += '<div class="msg-skel"><span class="sk sk-dot"></span><span class="sk-main"><span class="sk sk-a" style="width:' + (38 + (i * 13) % 30) + '%"></span><span class="sk sk-b" style="width:' + (70 + (i * 7) % 25) + '%"></span><span class="sk sk-c" style="width:' + (45 + (i * 11) % 40) + '%"></span></span></div>';
    }
    return html;
  }

  function renderList() {
    if (!el.list) return;
    applyFilter();
    paintCounters();

    if (!state.loaded) { el.list.innerHTML = skeleton(); return; }

    if (!state.visible.length) {
      el.list.innerHTML = '';
      if (el.empty) {
        el.empty.hidden = false;
        var b = el.empty.querySelector('b'), p = el.empty.querySelector('p');
        if (state.query) { if (b) b.textContent = 'Ничего не найдено'; if (p) p.textContent = 'Попробуйте другой запрос: поиск идёт по отправителю, теме и тексту.'; }
        else if (state.folder === 'unread') { if (b) b.textContent = 'Непрочитанных нет'; if (p) p.textContent = 'Все письма прочитаны. Новые появятся здесь сразу после получения.'; }
        else { if (b) b.textContent = 'Входящих пока нет'; if (p) p.textContent = 'Новые письма появляются здесь сами. Адрес можно указать при регистрации на любом сервисе.'; }
        el.list.appendChild(el.empty);
      }
      return;
    }

    var html = '', lastDay = '';
    state.visible.forEach(function (m, i) {
      var day = dayLabel(m.createdAt);
      if (day !== lastDay) { html += '<div class="msg-day">' + esc(day) + '</div>'; lastDay = day; }
      var f = fromOf(m.from);
      var unread = isUnread(m);
      var open = state.openId === m.id;
      var fromName = f.name || f.address || 'неизвестный отправитель';
      html += '<button type="button" class="msg' + (unread ? ' is-unread' : '') + (open ? ' is-open' : '') + (i === state.cursor ? ' is-cursor' : '') + '"' +
        (open ? ' aria-current="true"' : '') + ' data-id="' + esc(m.id) + '" data-i="' + i + '">' +
        '<span class="msg-dot" aria-hidden="true"></span>' +
        '<span class="msg-main">' +
          '<span class="msg-from">' + esc(fromName) + (f.address && f.address !== fromName ? '<span class="msg-addr">' + esc(f.address) + '</span>' : '') + '</span>' +
          '<span class="msg-subject">' + esc(m.subject || '(без темы)') + '</span>' +
          (m.intro ? '<span class="msg-intro">' + esc(m.intro) + '</span>' : '') +
        '</span>' +
        '<span class="msg-side">' +
          (m.hasAttachments ? '<svg class="msg-clip" viewBox="0 0 24 24" fill="none" aria-label="есть вложение"><path d="M20 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.5-8.5a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-2.8-2.8l7.8-7.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' : '') +
          '<span class="msg-time">' + esc(fmtDate(m.createdAt)) + '</span>' +
        '</span>' +
      '</button>';
    });
    el.list.innerHTML = html;
    Array.prototype.forEach.call(el.list.querySelectorAll('.msg'), function (b) {
      b.addEventListener('click', function () { openMessage(b.getAttribute('data-id')); });
    });
    paintNav();
  }

  async function loadMessages(silent) {
    try {
      var d = await Auth.call('me/mail');
      var before = state.messages.length;
      var prevIds = {};
      state.messages.forEach(function (m) { prevIds[m.id] = 1; });
      state.messages = (d.messages || []).map(function (m) {
        return { id: m.id, from: m.from || {}, subject: m.subject || '', intro: m.intro || '', createdAt: m.createdAt, hasAttachments: !!m.hasAttachments, size: m.size || 0 };
      });
      if (d.address) setAddress(d.address);
      state.loaded = true;
      if (state.cursor >= state.messages.length) state.cursor = state.messages.length - 1;
      renderList();

      /* новые письма: подсказка и уведомление */
      var fresh = state.messages.filter(function (m) { return !prevIds[m.id]; });
      if (state.loaded && before > 0 && fresh.length && prefs.notify) {
        var top = fresh[0]; var f = fromOf(top.from);
        toast('Новое письмо: ' + (f.name || f.address || '') + ' — ' + (top.subject || '(без темы)'));
      }

      if (state.openId && !state.messages.some(function (m) { return m.id === state.openId; })) closeReader();
      if (!silent && before === state.messages.length) toast('Новых писем нет');
    } catch (e) {
      state.loaded = true;
      renderList();
      if (!silent) toast(e.message || 'не удалось загрузить письма', true);
    }
  }

  /* ---------- чтение ---------- */
  /* коды подтверждения: 4–8 цифр, не часть более длинного числа; приоритет — рядом со словом «код» */
  function codeFrom(subject, text) {
    var s = String(subject || '') + '\n' + String(text || '');
    if (!s.trim()) return '';
    var re = /(^|\D)(\d{4,8})(?!\d)/g, all = [], m;
    while ((m = re.exec(s))) all.push({ code: m[2], at: m.index + m[1].length });
    if (!all.length) return '';
    var kw = /код|code|pin|otp|парол/i;
    for (var i = 0; i < all.length; i++) {
      var before = s.slice(Math.max(0, all[i].at - 40), all[i].at);
      var after = s.slice(all[i].at + all[i].code.length, all[i].at + all[i].code.length + 24);
      if (kw.test(before) || kw.test(after)) return all[i].code;
    }
    return all[0].code;
  }

  function plainOf(m) {
    var t = String(m.text || '').trim();
    if (t) return t;
    var h = String(m.html || '');
    if (!h) return '';
    var d = document.implementation.createHTMLDocument('');
    d.body.innerHTML = h;
    return (d.body.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function renderBody(m) {
    if (!el.rBody) return;
    var useHtml = prefs.body === 'html' && m.html;
    el.rBody.innerHTML = '';
    if (useHtml) {
      var frame = document.createElement('iframe');
      frame.setAttribute('sandbox', '');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.setAttribute('title', 'Текст письма');
      frame.srcdoc = m.html;
      el.rBody.appendChild(frame);
    } else {
      var pre = document.createElement('pre');
      pre.textContent = plainOf(m) || 'Письмо без текста';
      el.rBody.appendChild(pre);
    }
  }

  async function openMessage(id) {
    if (!id) return;
    var idx = -1;
    state.visible.some(function (m, i) { if (m.id === id) { idx = i; return true; } return false; });
    if (idx >= 0) state.cursor = idx;
    state.openId = id;
    closeSettings(false);
    if (el.readerEmpty) el.readerEmpty.hidden = true;
    if (el.readerOpen) el.readerOpen.hidden = false;
    if (el.shell) el.shell.classList.add('is-reading');

    if (el.rSubject) el.rSubject.textContent = 'Загрузка…';
    if (el.rFrom) el.rFrom.textContent = '';
    if (el.rDate) el.rDate.textContent = '';
    if (el.rBody) el.rBody.innerHTML = '<p class="read-loading">Открываем письмо…</p>';
    if (el.rSize) el.rSize.textContent = '';
    if (el.rCode) { el.rCode.hidden = true; el.rCode.removeAttribute('data-code'); }
    if (el.rAtt) { el.rAtt.hidden = true; el.rAtt.innerHTML = ''; }
    renderList();

    try {
      var d = await Auth.call('me/mail/' + encodeURIComponent(id));
      if (state.openId !== id) return;   /* пользователь уже открыл другое */
      var m = d.message || {};
      state.current = m;
      var f = fromOf(m.from);
      var label = f.name || f.address || 'неизвестный отправитель';
      if (el.rFrom) el.rFrom.innerHTML = esc(label) + (f.address && f.name ? '<small>' + esc(f.address) + '</small>' : '');
      if (el.rSubject) el.rSubject.textContent = m.subject || '(без темы)';
      if (el.rDate) el.rDate.textContent = fmtFull(m.createdAt) + (Array.isArray(m.to) && m.to.length ? ' · кому: ' + m.to.map(function (t) { return typeof t === 'string' ? t : (t && t.address) || ''; }).filter(Boolean).join(', ') : '');
      if (el.rSize) el.rSize.textContent = fmtSize(m.size);
      if (el.rAv) el.rAv.textContent = (label.match(/[a-zа-яё0-9]/i) || ['M'])[0];

      renderBody(m);

      /* код подтверждения */
      var code = codeFrom(m.subject, plainOf(m));
      if (el.rCode && code) {
        el.rCode.hidden = false;
        el.rCode.setAttribute('data-code', code);
        el.rCode.innerHTML = '<span class="code-k">Код</span><b>' + esc(code) + '</b><span class="code-c">копировать</span>';
      }

      /* вложения */
      if (el.rAtt && Array.isArray(m.attachments) && m.attachments.length) {
        el.rAtt.hidden = false;
        el.rAtt.innerHTML = m.attachments.map(function (a) {
          var name = a.name || a.filename || 'файл';
          return '<span class="att" title="' + esc(a.type || '') + '"><svg viewBox="0 0 24 24" fill="none"><path d="M20 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.5-8.5a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-2.8-2.8l7.8-7.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' + esc(name) + (a.size ? '<small>' + esc(fmtSize(a.size)) + '</small>' : '') + '</span>';
        }).join('');
      }

      markSeen(id);
      renderList();
    } catch (e) {
      if (el.rSubject) el.rSubject.textContent = 'Не удалось открыть письмо';
      if (el.rBody) el.rBody.innerHTML = '<p>' + esc(e.message || '') + '</p>';
      toast(e.message || 'ошибка чтения', true);
    }
  }

  function closeReader() {
    state.openId = null;
    state.current = null;
    if (el.readerOpen) el.readerOpen.hidden = true;
    if (el.readerEmpty) el.readerEmpty.hidden = false;
    if (el.shell) el.shell.classList.remove('is-reading');
    renderList();
  }

  function step(delta) {
    if (!state.visible.length) return;
    var next = state.cursor + delta;
    if (next < 0 || next >= state.visible.length) { toast(delta > 0 ? 'Это последнее письмо' : 'Это первое письмо'); return; }
    state.cursor = next;
    openMessage(state.visible[next].id);
    scrollCursor();
  }

  function paintNav() {
    if (!el.rPos) return;
    var i = state.visible.findIndex(function (m) { return m.id === state.openId; });
    el.rPos.textContent = i >= 0 ? (i + 1) + ' / ' + state.visible.length : '';
    if (el.rPrev) el.rPrev.disabled = i <= 0;
    if (el.rNext) el.rNext.disabled = i < 0 || i >= state.visible.length - 1;
  }

  async function deleteOpen() {
    if (!state.openId) return;
    var id = state.openId, idx = state.cursor;
    try {
      await Auth.call('me/mail/' + encodeURIComponent(id), { method: 'DELETE' });
      state.messages = state.messages.filter(function (x) { return x.id !== id; });
      state.seen = state.seen.filter(function (x) { return x !== id; });
      var desktop = window.matchMedia && window.matchMedia('(min-width: 1101px)').matches;
      closeReader();
      if (desktop && state.visible.length) {
        var n = Math.min(idx, state.visible.length - 1);
        state.cursor = n;
        openMessage(state.visible[n].id);
      }
      toast('Письмо удалено');
    } catch (e) {
      toast(e.message || 'не удалось удалить', true);
    }
  }

  function markAllRead() {
    var n = unreadCount();
    if (!n) { toast('Все письма уже прочитаны'); return; }
    state.messages.forEach(function (m) { markSeen(m.id); });
    renderList();
    toast('Отмечено прочитанными: ' + n);
  }

  /* ---------- адрес ---------- */
  function soft(s) { return String(s || '').replace('@', '@\u200b'); }
  function setAddress(addr) {
    state.address = addr;
    if (el.addr) el.addr.innerHTML = '<b>' + esc(soft(addr)) + '</b>';
    if (el.addrTop) { el.addrTop.textContent = addr; el.addrTop.hidden = false; }
    if (el.accountBtn && addr) { el.accountBtn.hidden = false; el.accountBtn.textContent = (addr[0] || 'M').toUpperCase(); }
    var s = $('setAddress'); if (s) s.textContent = addr;
  }
  function copyText(text, okMsg) {
    if (!text) return;
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast(okMsg || 'Скопировано'); } catch (e) { toast('Не удалось скопировать', true); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast(okMsg || 'Скопировано'); }, fallback);
    else fallback();
  }
  function copyAddress() { if (state.address) copyText(state.address, 'Адрес скопирован: ' + state.address); }

  /* ---------- автообновление ---------- */
  function paintPoll() {
    var on = state.polling;
    [el.auto, el.autoTop].forEach(function (b) { if (!b) return; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('is-on', on); });
    if (el.auto) el.auto.textContent = on ? 'Авто ' + prefs.poll + ' с' : 'Авто выкл';
    var s = $('setPollState'); if (s) s.textContent = on ? 'каждые ' + prefs.poll + ' с' : 'выключено';
  }
  function startPolling() {
    stopPolling();
    if (!prefs.poll) { paintPoll(); return; }
    state.polling = true;
    state.timer = setInterval(function () { if (!document.hidden) loadMessages(true); }, prefs.poll * 1000);
    paintPoll();
  }
  function stopPolling() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null; state.polling = false; paintPoll();
  }
  function togglePolling() {
    if (state.polling) { stopPolling(); toast('Автообновление выключено'); }
    else { if (!prefs.poll) { prefs.poll = 8; savePrefs(); paintSettings(); } startPolling(); toast('Автообновление: каждые ' + prefs.poll + ' с'); }
  }

  /* ---------- настройки ---------- */
  function applyPrefs() {
    if (el.shell) el.shell.classList.toggle('is-compact', !!prefs.compact);
    if (el.kbd) el.kbd.hidden = !prefs.kbd;
    paintPoll();
  }
  function paintSettings() {
    document.querySelectorAll('[data-pref="poll"]').forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.getAttribute('data-v')) === Number(prefs.poll))); });
    document.querySelectorAll('[data-pref="body"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === prefs.body)); });
    document.querySelectorAll('[data-pref="bool"]').forEach(function (b) { b.setAttribute('aria-pressed', String(!!prefs[b.getAttribute('data-v')])); });
    applyPrefs();
  }
  function setPref(kind, value) {
    if (kind === 'poll') prefs.poll = Number(value);
    else if (kind === 'body') prefs.body = value;
    else prefs[kind] = value;
    savePrefs();
    paintSettings();
    if (kind === 'poll' && state.polling) startPolling();
    if (kind === 'body' && state.current) renderBody(state.current);
    if (kind === 'badge') paintIcon(unreadCount());
  }
  function openSettings() {
    if (!el.settings) return;
    state.settingsOpen = true;
    el.settings.hidden = false;
    if (el.readerOpen) el.readerOpen.hidden = true;
    if (el.readerEmpty) el.readerEmpty.hidden = true;
    if (el.shell) el.shell.classList.add('is-reading');
    paintSettings();
  }
  function closeSettings(reopen) {
    if (!el.settings || el.settings.hidden) return;
    state.settingsOpen = false;
    el.settings.hidden = true;
    if (reopen !== false) {
      if (state.openId) el.readerOpen.hidden = false; else el.readerEmpty.hidden = false;
    }
    if (!state.openId && el.shell) el.shell.classList.remove('is-reading');
  }

  /* ---------- клавиатура ---------- */
  function scrollCursor() {
    var row = el.list && el.list.querySelector('.msg[data-i="' + state.cursor + '"]');
    if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
  }
  function moveCursor(delta) {
    if (!state.visible.length) return;
    state.cursor = Math.max(0, Math.min(state.visible.length - 1, state.cursor + delta));
    if (state.openId) openMessage(state.visible[state.cursor].id); else renderList();
    scrollCursor();
  }
  function onKey(e) {
    if (!el.shell || el.shell.hidden) return;
    var tag = (e.target && e.target.tagName) || '';
    var typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
    if (e.key === 'Escape') {
      if (el.accountMenu && !el.accountMenu.hidden) { el.accountMenu.hidden = true; return; }
      if (typing) { e.target.blur(); return; }
      if (state.settingsOpen) { closeSettings(); return; }
      if (state.openId) closeReader();
      return;
    }
    if (typing) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var k = e.key.toLowerCase();
    if (k === 'j' || e.key === 'ArrowDown') { e.preventDefault(); moveCursor(1); }
    else if (k === 'k' || e.key === 'ArrowUp') { e.preventDefault(); moveCursor(-1); }
    else if (e.key === 'Enter') { if (state.cursor >= 0 && state.visible[state.cursor]) openMessage(state.visible[state.cursor].id); }
    else if (k === 'r') { e.preventDefault(); refresh(); }
    else if (k === 'c') { e.preventDefault(); copyAddress(); }
    else if (k === 's' || e.key === ',') { e.preventDefault(); if (state.settingsOpen) closeReader(); openSettings(); }
    else if (e.key === '/') { e.preventDefault(); if (el.search) el.search.focus(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (state.openId) { e.preventDefault(); deleteOpen(); } }
  }

  async function refresh() {
    if (el.refresh) el.refresh.disabled = true;
    try { await loadMessages(false); } finally { if (el.refresh) el.refresh.disabled = false; }
  }

  function setFolder(name) {
    state.folder = name;
    document.querySelectorAll('.rail-item[data-folder]').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-folder') === name); });
    state.cursor = -1;
    if (state.openId) closeReader();
    renderList();
  }

  /* ---------- запуск ---------- */
  function bind() {
    if (el.refresh) el.refresh.addEventListener('click', refresh);
    if (el.copy) el.copy.addEventListener('click', copyAddress);
    if (el.addrTop) el.addrTop.addEventListener('click', copyAddress);
    if (el.auto) el.auto.addEventListener('click', togglePolling);
    if (el.autoTop) el.autoTop.addEventListener('click', togglePolling);
    if (el.markAll) el.markAll.addEventListener('click', markAllRead);
    if (el.rDel) el.rDel.addEventListener('click', deleteOpen);
    if (el.rPrev) el.rPrev.addEventListener('click', function () { step(-1); });
    if (el.rNext) el.rNext.addEventListener('click', function () { step(1); });
    if (el.rCode) el.rCode.addEventListener('click', function () { copyText(el.rCode.getAttribute('data-code') || '', 'Код скопирован: ' + (el.rCode.getAttribute('data-code') || '')); });
    if (el.settingsBtn) el.settingsBtn.addEventListener('click', function () { closeReader(); openSettings(); });
    if (el.rSettings) el.rSettings.addEventListener('click', function () { openSettings(); });
    if (el.settingsClose) el.settingsClose.addEventListener('click', function () { closeSettings(); });
    var sc = $('setCopy'); if (sc) sc.addEventListener('click', copyAddress);
    var sc2 = $('setCopyTop'); if (sc2) sc2.addEventListener('click', copyAddress);

    document.querySelectorAll('.rail-item[data-folder]').forEach(function (b) {
      b.addEventListener('click', function () { setFolder(b.getAttribute('data-folder')); });
    });
    document.querySelectorAll('[data-pref]').forEach(function (b) {
      b.addEventListener('click', function () {
        var kind = b.getAttribute('data-pref');
        if (kind === 'bool') setPref(b.getAttribute('data-v'), !prefs[b.getAttribute('data-v')]);
        else setPref(kind, b.getAttribute('data-v'));
      });
    });
    var reset = $('setReset');
    if (reset) reset.addEventListener('click', function () { prefs = JSON.parse(JSON.stringify(DEFAULT_PREFS)); savePrefs(); paintSettings(); startPolling(); toast('Настройки сброшены'); });

    if (el.search) {
      el.search.addEventListener('input', function () { state.query = el.search.value || ''; state.cursor = -1; renderList(); });
    }
    if (el.accountBtn && el.accountMenu) {
      el.accountBtn.addEventListener('click', function (e) { e.stopPropagation(); el.accountMenu.hidden = !el.accountMenu.hidden; });
      document.addEventListener('click', function () { if (!el.accountMenu.hidden) el.accountMenu.hidden = true; });
    }
    if (el.logout) el.logout.addEventListener('click', function () { Auth.logout(); });
    var setLogout = $('setLogout'); if (setLogout) setLogout.addEventListener('click', function () { Auth.logout(); });

    Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (n) { n.addEventListener('click', closeReader); });
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', function () { if (!document.hidden && state.polling) loadMessages(true); });
  }

  async function init() {
    bind();
    applyPrefs();

    if (!Auth.token()) {
      if (el.gate) el.gate.hidden = false;
      if (el.shell) el.shell.hidden = true;
      if (el.autoTop) el.autoTop.hidden = true;
      return;
    }

    if (el.gate) el.gate.hidden = true;
    if (el.shell) el.shell.hidden = false;
    if (el.idLink) { el.idLink.textContent = 'MfiSerli ID'; el.idLink.href = '/id/'; }

    renderList();          /* скелетон до первого ответа */
    await loadMessages(true);
    startPolling();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
