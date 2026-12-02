/* ==========================================================================
   MfiSerli Mail — логика почтового интерфейса v3
   Работает через Auth.call (адрес API определяет auth.js).
   Три колонки: панель, список, чтение. Поиск по списку, клавиатурная
   навигация (J/K, Enter, Esc, R, C, /), счётчик непрочитанных в заголовке
   вкладки, автообновение каждые 8 секунд.
   ========================================================================== */
(function () {
  'use strict';

  var POLL_MS = 8000;
  var LS_SEEN = 'mfimail.seen';

  function $(id) { return document.getElementById(id); }

  var el = {
    gate: $('loginGate'),
    shell: $('mailShell'),
    list: $('msgList'),
    empty: $('emptyState'),
    count: $('msgCount'),
    poll: $('pollState'),
    search: $('searchInput'),
    markAll: $('markAllBtn'),
    addr: $('addrValue'),
    addrTop: $('addrValueTop'),
    accountBtn: $('accountBtn'),
    accountMenu: $('accountMenu'),
    logout: $('logoutBtn'),
    idLink: $('idLink'),
    addrStatus: $('addrStatus'),
    copy: $('copyBtn'),
    refresh: $('refreshBtn'),
    auto: $('autoBtn'),
    autoTop: $('autoBtnTop'),
    reader: $('reader'),
    readerEmpty: $('readerEmpty'),
    readerOpen: $('readerOpen'),
    rFrom: $('readerFrom'),
    rSubject: $('readerSubject'),
    rDate: $('readerDate'),
    rBody: $('readerBody'),
    rSize: $('readerSize'),
    rAv: $('readerAvatar'),
    rDel: $('readerDelete'),
    toast: $('toast'),
  };

  var state = {
    address: '',
    messages: [],
    visible: [],
    openId: null,
    cursor: -1,
    timer: null,
    polling: false,
    seen: (function () {
      try { return JSON.parse(localStorage.getItem(LS_SEEN) || '[]') || []; } catch (e) { return []; }
    })(),
    query: '',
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
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function plural(n, one, few, many) {
    var m = n % 100, k = n % 10;
    if (m > 10 && m < 20) return many;
    if (k === 1) return one;
    if (k >= 2 && k <= 4) return few;
    return many;
  }

  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    var y = new Date(now.getTime() - 864e5);
    if (d.toDateString() === y.toDateString()) return 'вчера';
    if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'numeric', year: '2-digit' });
  }

  function fmtFull(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  }

  function fmtSize(n) {
    if (!n) return '';
    if (n < 1024) return n + ' Б';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' КБ';
    return (n / 1048576).toFixed(1) + ' МБ';
  }

  function saveSeen() {
    try { localStorage.setItem(LS_SEEN, JSON.stringify(state.seen.slice(-500))); } catch (e) {}
  }

  function markSeen(id) {
    if (state.seen.indexOf(id) < 0) { state.seen.push(id); saveSeen(); }
  }

  /* отправитель: строка, объект, массив или {value:[…]} */
  function fromOf(src) {
    var f = src;
    if (typeof f === 'string') return { name: '', address: f };
    if (Array.isArray(f)) f = f[0];
    if (f && f.value && Array.isArray(f.value)) f = f.value[0];
    if (!f || typeof f !== 'object') return { name: '', address: '' };
    return { name: f.name || '', address: f.address || '' };
  }

  /* ---------- список ---------- */

  function unreadCount() {
    return state.messages.filter(function (m) { return state.seen.indexOf(m.id) < 0; }).length;
  }

  function paintCounters() {
    var n = state.messages.length, u = unreadCount();
    if (el.count) {
      el.count.textContent = u ? String(u) : String(n);
      el.count.dataset.zero = (u === 0 && n === 0) ? '1' : '0';
    }
    if (el.poll) el.poll.textContent = n === 0 ? 'пусто' : n + ' ' + plural(n, 'письмо', 'письма', 'писем');
    document.title = (u ? '(' + u + ') ' : '') + 'Почта — MfiSerli';
  }

  function applyFilter() {
    var q = state.query.trim().toLowerCase();
    state.visible = !q ? state.messages.slice() : state.messages.filter(function (m) {
      var f = fromOf(m.from);
      return (f.name + ' ' + f.address + ' ' + m.subject + ' ' + (m.intro || '')).toLowerCase().indexOf(q) >= 0;
    });
  }

  function renderList() {
    if (!el.list) return;
    applyFilter();
    paintCounters();

    if (!state.visible.length) {
      el.list.innerHTML = '';
      if (el.empty) {
        el.empty.hidden = false;
        var b = el.empty.querySelector('b'), p = el.empty.querySelector('p');
        if (state.query) { if (b) b.textContent = 'Ничего не найдено'; if (p) p.textContent = 'Попробуйте другой запрос: поиск идёт по отправителю, теме и тексту.'; }
        else { if (b) b.textContent = 'Входящих пока нет'; if (p) p.textContent = 'Новые письма появляются здесь сами. Адрес можно указать при регистрации на любом сервисе.'; }
        el.list.appendChild(el.empty);
      }
      return;
    }

    var html = state.visible.map(function (m, i) {
      var f = fromOf(m.from);
      var unread = state.seen.indexOf(m.id) < 0;
      var open = state.openId === m.id;
      var fromName = f.name || f.address || 'неизвестный отправитель';
      return '<button type="button" class="msg' + (unread ? ' is-unread' : '') + (open ? ' is-open' : '') +
        (i === state.cursor ? ' is-cursor' : '') + '" data-id="' + esc(m.id) + '" data-i="' + i + '">' +
        '<span class="msg-dot" aria-hidden="true"></span>' +
        '<span class="msg-main">' +
          '<span class="msg-from">' + esc(fromName) +
            (f.address && f.address !== fromName ? '<span class="msg-addr">' + esc(f.address) + '</span>' : '') +
          '</span>' +
          '<span class="msg-subject">' + esc(m.subject || '(без темы)') + '</span>' +
          (m.intro ? '<span class="msg-intro">' + esc(m.intro) + '</span>' : '') +
        '</span>' +
        '<span class="msg-side">' +
          (m.hasAttachments ? '<svg class="msg-clip" viewBox="0 0 24 24" fill="none"><path d="M20 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.5-8.5a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-2.8-2.8l7.8-7.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' : '') +
          '<span class="msg-time">' + esc(fmtDate(m.createdAt)) + '</span>' +
        '</span>' +
      '</button>';
    }).join('');

    el.list.innerHTML = html;
    Array.prototype.forEach.call(el.list.querySelectorAll('.msg'), function (b) {
      b.addEventListener('click', function () { openMessage(b.getAttribute('data-id')); });
    });
  }

  async function loadMessages(silent) {
    try {
      var d = await Auth.call('me/mail/');
      var before = state.messages.length;
      state.messages = (d.messages || []).map(function (m) {
        return {
          id: m.id, from: m.from || {}, subject: m.subject || '', intro: m.intro || '',
          createdAt: m.createdAt, hasAttachments: !!m.hasAttachments, size: m.size || 0,
        };
      });
      if (d.address) setAddress(d.address);
      if (state.cursor >= state.messages.length) state.cursor = state.messages.length - 1;
      renderList();
      if (state.openId) {
        var still = state.messages.some(function (m) { return m.id === state.openId; });
        if (!still) closeReader();
      }
      if (!silent && before !== state.messages.length) toast('Список обновлён');
    } catch (e) {
      if (!silent) toast(e.message || 'не удалось загрузить письма', true);
    }
  }

  /* ---------- чтение ---------- */

  async function openMessage(id) {
    if (!id) return;
    var idx = -1;
    state.visible.some(function (m, i) { if (m.id === id) { idx = i; return true; } return false; });
    if (idx >= 0) state.cursor = idx;
    state.openId = id;
    if (el.readerEmpty) el.readerEmpty.hidden = true;
    if (el.readerOpen) el.readerOpen.hidden = false;
    if (el.shell) el.shell.classList.add('is-reading');

    if (el.rSubject) el.rSubject.textContent = 'Загрузка…';
    if (el.rFrom) el.rFrom.textContent = '';
    if (el.rDate) el.rDate.textContent = '';
    if (el.rBody) el.rBody.innerHTML = '<p class="read-loading">Открываем письмо…</p>';
    if (el.rSize) el.rSize.textContent = '';
    renderList();
    scrollCursor();

    try {
      var d = await Auth.call('me/mail/' + encodeURIComponent(id));
      var m = d.message || {};
      var f = fromOf(m.from);
      var label = f.name || f.address || 'неизвестный отправитель';
      if (el.rFrom) el.rFrom.innerHTML = esc(label) + (f.address && f.name ? '<small>' + esc(f.address) + '</small>' : '');
      if (el.rSubject) el.rSubject.textContent = m.subject || '(без темы)';
      if (el.rDate) el.rDate.textContent = fmtFull(m.createdAt) + (Array.isArray(m.to) && m.to.length ? ' · кому: ' + m.to.map(function (t) { return typeof t === 'string' ? t : (t && t.address) || ''; }).filter(Boolean).join(', ') : '');
      if (el.rSize) el.rSize.textContent = fmtSize(m.size);
      if (el.rAv) el.rAv.textContent = (label.match(/[a-zа-яё0-9]/i) || ['M'])[0];

      if (el.rBody) {
        if (m.html) {
          var frame = document.createElement('iframe');
          frame.setAttribute('sandbox', '');
          frame.setAttribute('referrerpolicy', 'no-referrer');
          frame.srcdoc = m.html;
          el.rBody.innerHTML = '';
          el.rBody.appendChild(frame);
        } else {
          var pre = document.createElement('pre');
          pre.textContent = m.text || m.intro || 'Письмо без текста';
          el.rBody.innerHTML = '';
          el.rBody.appendChild(pre);
        }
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
    if (el.readerOpen) el.readerOpen.hidden = true;
    if (el.readerEmpty) el.readerEmpty.hidden = false;
    if (el.shell) el.shell.classList.remove('is-reading');
    renderList();
  }

  async function deleteOpen() {
    if (!state.openId) return;
    var id = state.openId;
    try {
      await Auth.call('me/mail/' + encodeURIComponent(id), { method: 'DELETE' });
      state.messages = state.messages.filter(function (x) { return x.id !== id; });
      closeReader();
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

  function setAddress(addr) {
    state.address = addr;
    if (el.addr) el.addr.innerHTML = '<b>' + esc(String(addr).replace('@', '@\u200b')) + '</b>';
    if (el.addrTop) { el.addrTop.textContent = addr; el.addrTop.hidden = false; }
    if (el.accountBtn && addr) { el.accountBtn.hidden = false; el.accountBtn.textContent = (addr[0] || 'M').toUpperCase(); }
  }

  async function copyAddress() {
    var addr = state.address;
    if (!addr) return;
    try {
      await navigator.clipboard.writeText(addr);
      toast('Адрес скопирован: ' + addr);
    } catch (e) {
      if (el.addr) {
        var r = document.createRange();
        r.selectNodeContents(el.addr);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      }
      toast('Выделил адрес — скопируйте вручную', true);
    }
  }

  /* ---------- автообновление ---------- */

  function paintPoll() {
    var on = state.polling;
    [el.auto, el.autoTop].forEach(function (b) {
      if (!b) return;
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('is-on', on);
    });
    if (el.auto) el.auto.textContent = on ? 'Авто вкл' : 'Проверка';
  }

  function startPolling() {
    stopPolling();
    state.polling = true;
    state.timer = setInterval(function () { if (!document.hidden) loadMessages(true); }, POLL_MS);
    paintPoll();
  }

  function stopPolling() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
    state.polling = false;
    paintPoll();
  }

  function togglePolling() {
    if (state.polling) { stopPolling(); toast('Автообновление выключено'); }
    else { startPolling(); toast('Автообновление: каждые 8 секунд'); }
  }

  /* ---------- клавиатура ---------- */

  function scrollCursor() {
    var row = el.list && el.list.querySelector('.msg[data-i="' + state.cursor + '"]');
    if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
  }

  function moveCursor(delta) {
    if (!state.visible.length) return;
    state.cursor = Math.max(0, Math.min(state.visible.length - 1, state.cursor + delta));
    if (state.cursor < 0) state.cursor = 0;
    renderList();
    scrollCursor();
  }

  function onKey(e) {
    if (!el.shell || el.shell.hidden) return;
    var tag = (e.target && e.target.tagName) || '';
    var typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
    if (e.key === 'Escape') {
      if (el.accountMenu && !el.accountMenu.hidden) { el.accountMenu.hidden = true; return; }
      if (typing) { e.target.blur(); return; }
      if (state.openId) closeReader();
      return;
    }
    if (typing) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var k = e.key.toLowerCase();
    if (k === 'j' || e.key === 'ArrowDown') { e.preventDefault(); moveCursor(1); }
    else if (k === 'k' || e.key === 'ArrowUp') { e.preventDefault(); moveCursor(-1); }
    else if (e.key === 'Enter') {
      if (state.cursor >= 0 && state.visible[state.cursor]) openMessage(state.visible[state.cursor].id);
    }
    else if (k === 'r') { e.preventDefault(); refresh(); }
    else if (k === 'c') { e.preventDefault(); copyAddress(); }
    else if (e.key === '/') { e.preventDefault(); if (el.search) el.search.focus(); }
  }

  async function refresh() {
    if (el.refresh) el.refresh.disabled = true;
    try { await loadMessages(false); } finally { if (el.refresh) el.refresh.disabled = false; }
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

    if (el.search) {
      el.search.addEventListener('input', function () {
        state.query = el.search.value || '';
        state.cursor = -1;
        renderList();
      });
    }

    if (el.accountBtn && el.accountMenu) {
      el.accountBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        el.accountMenu.hidden = !el.accountMenu.hidden;
      });
      document.addEventListener('click', function () { if (!el.accountMenu.hidden) el.accountMenu.hidden = true; });
    }
    if (el.logout) el.logout.addEventListener('click', function () { Auth.logout(); });

    Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (n) {
      n.addEventListener('click', closeReader);
    });
    document.addEventListener('keydown', onKey);
  }

  async function init() {
    bind();

    if (!Auth.token()) {
      if (el.gate) el.gate.hidden = false;
      if (el.shell) el.shell.hidden = true;
      if (el.autoTop) el.autoTop.hidden = true;
      return;
    }

    if (el.gate) el.gate.hidden = true;
    if (el.shell) el.shell.hidden = false;
    if (el.idLink) { el.idLink.textContent = 'MfiSerli ID'; el.idLink.href = '/id/'; }

    try {
      await loadMessages(true);
      startPolling();
    } catch (e) {
      toast(e.message || 'не удалось открыть ящик', true);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
