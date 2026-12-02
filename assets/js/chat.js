/* ==========================================================================
   MfiSerli Chat — логика мессенджера
   Данные — через /api/chat/* (см. chat.js на сервере). Обновление — опрос
   каждые 4 с с курсором `since`, поэтому по сети ходят только изменения.
   ========================================================================== */
(function () {
  'use strict';

  var POLL_MS = 4000;
  var TYPING_EVERY_MS = 2500;
  var EMOJI = ['😀', '👍', '👏', '🙏', '❤️', '🔥', '🎉', '👌', '😮', '😂', '🤝', '👋', '✅', '⏳', '💡', '🚀'];
  var ICON_SRC = '/assets/img/favicon.svg';
  var ICON_BADGE = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="14" fill="#0c0c0f"/>' +
    '<path d="M13 45V17l17 20 17-20v28" fill="none" stroke="#d9b26a" stroke-width="5.2" stroke-linejoin="round"/>' +
    '<circle cx="52" cy="12" r="9" fill="#e0b566" stroke="#0c0c0f" stroke-width="3"/></svg>');

  function $(id) { return document.getElementById(id); }

  var el = {
    gate: $('loginGate'), shell: $('chatShell'), thread: $('thread'),
    convList: $('convList'), search: $('searchInput'), newBtn: $('newChatBtn'), openNew2: $('openNew2'),
    threadEmpty: $('threadEmpty'), threadOpen: $('threadOpen'), peerAv: $('peerAv'), peerName: $('peerName'), peerStatus: $('peerStatus'),
    msgs: $('msgs'), typingBar: $('typingBar'),
    composer: $('composer'), input: $('textInput'), sendBtn: $('sendBtn'), count: $('textCount'), emojiBtn: $('emojiBtn'), emojiRow: $('emojiRow'),
    backBtn: $('backBtn'), threadClose: $('threadClose'),
    modal: $('newModal'), newClose: $('newClose'), peerSearch: $('peerSearch'), peerResults: $('peerResults'),
    accountBtn: $('accountBtn'), accountMenu: $('accountMenu'), menuName: $('menuName'), menuAlias: $('menuAlias'), logout: $('logoutBtn'),
    toast: $('toast'),
    netDot: $('netDot'), netText: $('netText'),
  };

  var st = {
    me: null,
    peers: {},
    msgs: [],
    active: null,
    since: null,
    query: '',
    unread: {},
    typing: [],
    timer: null,
    lastTypingSent: 0,
    offline: false,
    fails: 0,
    results: [],
    focusIdx: -1,
    firstRender: true,
    listSig: '',
    threadSig: '',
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
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(iso) { var d = new Date(iso); if (isNaN(d)) return ''; return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function dayLabel(iso) {
    var d = new Date(iso), now = new Date(); if (isNaN(d)) return '';
    if (sameDay(d, now)) return 'Сегодня';
    if (sameDay(d, new Date(now.getTime() - 864e5))) return 'Вчера';
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  }
  function fmtListTime(iso) {
    var d = new Date(iso), now = new Date(); if (isNaN(d)) return '';
    if (sameDay(d, now)) return fmtTime(iso);
    if (sameDay(d, new Date(now.getTime() - 864e5))) return 'вчера';
    if (d.getFullYear() === now.getFullYear()) return pad(d.getDate()) + '.' + pad(d.getMonth() + 1);
    return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + String(d.getFullYear()).slice(2);
  }
  function fmtSeen(iso) {
    var d = new Date(iso), now = new Date(); if (isNaN(d)) return '';
    if (sameDay(d, now)) return 'в ' + fmtTime(iso);
    return dayLabel(iso).toLowerCase() + ' в ' + fmtTime(iso);
  }
  function local(alias) { return String(alias || '').split('@')[0]; }
  function nameOf(p) { return (p && (p.displayName || local(p.alias))) || '…'; }
  function peerOf(id) { return st.peers[id] || (st.me && id === st.me.id ? st.me : { id: id, alias: '', displayName: '' }); }
  function isSelf(id) { return st.me && id === st.me.id; }
  function totalUnread() { var n = 0; Object.keys(st.unread).forEach(function (k) { n += st.unread[k] || 0; }); return n; }
  function peerIdOf(m) { return m.from === st.me.id ? m.to : m.from; }

  /* ---------- favicon ---------- */
  var iconLink = null;
  function paintIcon() {
    if (!iconLink) {
      var links = document.querySelectorAll('link[rel="icon"]');
      for (var i = 0; i < links.length; i++) if (/svg/.test(links[i].type)) { iconLink = links[i]; break; }
    }
    if (!iconLink) return;
    iconLink.href = totalUnread() > 0 ? ICON_BADGE : ICON_SRC;
  }

  /* ---------- данные ---------- */
  function upsert(m) {
    for (var i = 0; i < st.msgs.length; i++) if (st.msgs[i].id === m.id) { st.msgs[i] = m; return; }
    st.msgs.push(m);
  }
  function removeMsg(id) { st.msgs = st.msgs.filter(function (m) { return m.id !== id; }); }

  async function sync(initial) {
    var path = 'chat/sync' + (!initial && st.since ? '?since=' + encodeURIComponent(st.since) : '');
    var d;
    try { d = await Auth.call(path); }
    catch (e) { netDown(e); return; }
    if (!d || !d.ok) { netDown(new Error((d && d.error) || 'не удалось обновить')); return; }
    netUp();
    st.me = d.me;
    st.unread = d.unread || {};
    st.typing = d.typing || [];
    st.since = d.now;
    Object.keys(d.peers || {}).forEach(function (id) { st.peers[id] = d.peers[id]; });

    var before = st.msgs.length;
    (d.messages || []).forEach(upsert);
    (d.deleted || []).forEach(function (x) { removeMsg(x.id); });
    st.msgs.sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); });

    if (st.active) {
      var fresh = (d.messages || []).some(function (m) { return m.from === st.active && m.to === st.me.id && !m.seenAt; });
      if (fresh && !document.hidden) markRead(st.active, true);
    }
    renderAll(before !== st.msgs.length);
  }

  /* ---------- связь с сервером ---------- */
  /* Ошибка опроса — не всегда «нет сети»: 429 (частые запросы), 5xx (перезапуск), сеть.
     Показываем честную причину один раз тостом и держим индикатор в шапке, опрос замедляем. */
  function netDown(e) {
    st.fails = Math.min(st.fails + 1, 6);
    var status = e && e.status;
    var why = status === 429 ? 'слишком часто — обновление замедлено'
      : status ? ('сервер вернул ошибку' + (e && e.message ? ' — ' + e.message : ''))
      : 'нет связи с сервером — пробуем ещё';
    if (!st.offline) toast(why.charAt(0).toUpperCase() + why.slice(1), true);
    st.offline = true;
    setNet(true, status === 429 ? 'замедлено' : status ? 'ошибка сервера' : 'нет связи');
  }
  function netUp() {
    var long = st.fails >= 3;   /* после долгого сбоя — полная сверка при следующем опросе */
    st.fails = 0; st.offline = false;
    setNet(false, '');
    if (long) st.since = null;
  }
  function setNet(down, text) {
    if (!el.netDot) return;
    el.netDot.hidden = !down;
    if (down && el.netText) el.netText.textContent = text;
  }
  function pollDelay() { return st.fails ? Math.min(POLL_MS * Math.pow(2, st.fails), 30000) : POLL_MS; }
  function schedule() {
    if (st.timer) clearTimeout(st.timer);
    st.timer = setTimeout(function () { if (!document.hidden) sync(false); schedule(); }, pollDelay());
  }

  async function markRead(peerId, local) {
    if (!st.unread[peerId]) return;
    /* локально — сразу, на сервер — в фоне */
    var now = new Date().toISOString();
    st.msgs.forEach(function (m) { if (m.from === peerId && m.to === st.me.id && !m.seenAt) m.seenAt = now; });
    delete st.unread[peerId];
    if (local !== true) renderAll(false);
    try {
      var d = await Auth.call('chat/read', { method: 'POST', body: { with: peerId } });
      if (d && d.ok) st.unread = d.unread || {};
    } catch (e) { /* повторится при следующем опросе */ }
    if (local !== true) renderAll(false);
  }

  async function send() {
    var text = el.input.value.replace(/\s+$/g, '');
    if (!text.trim() || !st.active) return;
    el.input.value = '';
    grow();
    updateSendState();
    try {
      var d = await Auth.call('chat/send', { method: 'POST', body: { to: st.active, text: text } });
      if (!d || !d.ok) { el.input.value = text; toast((d && d.error) || 'не удалось отправить', true); return; }
      if (d.peer) st.peers[d.peer.id] = d.peer;
      upsert(d.message);
      st.msgs.sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); });
      if (d.unread) st.unread = d.unread;
      renderAll(true);
    } catch (e) {
      el.input.value = text;
      toast(e && e.status ? ('Не отправлено: ' + (e.message || 'ошибка ' + e.status)) : 'Нет связи — сообщение не отправлено', true);
      if (!(e && e.status)) { st.fails = Math.min(st.fails + 1, 6); st.offline = false; setNet(true, 'нет связи'); }
    }
    updateSendState();
    if (window.innerWidth > 900) el.input.focus();
  }

  async function del(id) {
    try {
      var d = await Auth.call('chat/delete', { method: 'POST', body: { id: id } });
      if (!d || !d.ok) { toast((d && d.error) || 'не удалось удалить', true); return; }
      removeMsg(id);
      if (d.unread) st.unread = d.unread;
      renderAll(false);
      toast('Сообщение удалено');
    } catch (e) { toast(e && e.status ? ('Не удалено: ' + (e.message || 'ошибка ' + e.status)) : 'Нет связи', true); }
  }

  function signalTyping() {
    if (!st.active || Date.now() - st.lastTypingSent < TYPING_EVERY_MS) return;
    st.lastTypingSent = Date.now();
    Auth.call('chat/typing', { method: 'POST', body: { with: st.active } }).catch(function () {});
  }

  /* ---------- список бесед ---------- */
  function conversations() {
    var map = {}, order = [];
    st.msgs.forEach(function (m) {
      var id = peerIdOf(m);
      if (!map[id]) { map[id] = { peerId: id, last: m }; order.push(id); }
      else if (Date.parse(m.at) >= Date.parse(map[id].last.at)) map[id].last = m;
    });
    if (st.active && !map[st.active]) { map[st.active] = { peerId: st.active, last: null }; order.push(st.active); }
    var q = st.query.trim().toLowerCase();
    var arr = order.map(function (id) { return map[id]; });
    if (q) {
      arr = arr.filter(function (c) {
        var p = peerOf(c.peerId);
        var hay = (isSelf(c.peerId) ? 'Сохранённые заметки' : nameOf(p) + ' ' + (p.alias || '')) + ' ' + (c.last ? c.last.text : '');
        return hay.toLowerCase().indexOf(q) >= 0;
      });
    }
    arr.sort(function (a, b) {
      var sa = isSelf(a.peerId), sb = isSelf(b.peerId);
      if (sa !== sb) return sa ? -1 : 1;
      var ta = a.last ? Date.parse(a.last.at) : 0, tb = b.last ? Date.parse(b.last.at) : 0;
      return tb - ta;
    });
    return arr;
  }

  function ticks(m) {
    if (m.seenAt) return '<svg class="tick seen" viewBox="0 0 24 24" fill="none"><path d="M4 12.5l4.5 4.5L18 7.5M11 13.5l1.5 1.5L20 7.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return '<svg class="tick" viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  function renderList() {
    if (!el.convList) return;
    var convs = conversations();
    if (!convs.length) {
      st.listSig = '';
      el.convList.innerHTML = '<div class="cs-empty"><b>' + (st.query ? 'Ничего не найдено' : 'Бесед пока нет') + '</b>' +
        (st.query ? 'Попробуйте другой запрос.' : 'Начните с адреса ящика собеседника — например, <code>ivan.petrov</code>.') + '</div>';
      return;
    }
    var html = '';
    convs.forEach(function (c) {
      var p = peerOf(c.peerId), self = isSelf(c.peerId), u = st.unread[c.peerId] || 0;
      var name = self ? 'Сохранённые' : nameOf(p);
      var last = c.last ? ((c.last.from === st.me.id ? '<span class="draft">Вы: </span>' : '') + esc(c.last.text).replace(/\n/g, ' ')) : '<span class="draft">Нет сообщений</span>';
      var time = c.last ? fmtListTime(c.last.at) : '';
      var tick = c.last && c.last.from === st.me.id && !self ? ticks(c.last) : '';
      html += '<button type="button" class="conv' + (st.active === c.peerId ? ' is-active' : '') + (u ? ' is-unread' : '') + (self ? ' is-self' : '') + '" data-peer="' + esc(c.peerId) + '"' + (st.active === c.peerId ? ' aria-current="true"' : '') + '>' +
        '<span class="conv-av">' + (self ? '<svg viewBox="0 0 24 24" width="15" height="15" fill="none"><path d="M6 4h12v17l-6-4-6 4z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>' : esc((name.match(/[a-zа-яё0-9]/i) || ['?'])[0])) + '</span>' +
        '<span class="conv-main"><span class="conv-top"><b class="conv-name">' + esc(name) + '</b><span class="conv-time">' + esc(time) + '</span></span>' +
        '<span class="conv-last">' + last + tick + '</span></span>' +
        '<span class="conv-unread">' + (u ? u : '') + '</span>' +
      '</button>';
    });
    if (html === st.listSig) return;   /* ничего не изменилось — не трогаем DOM */
    st.listSig = html;
    el.convList.innerHTML = html;
    Array.prototype.forEach.call(el.convList.querySelectorAll('.conv'), function (b) {
      b.addEventListener('click', function () { open(b.getAttribute('data-peer')); });
    });
  }

  /* ---------- переписка ---------- */
  function messagesOf(peerId) {
    return st.msgs.filter(function (m) { return (m.from === peerId && m.to === st.me.id) || (m.to === peerId && m.from === st.me.id); });
  }

  function nearBottom() {
    if (!el.msgs) return true;
    return el.msgs.scrollHeight - el.msgs.scrollTop - el.msgs.clientHeight < 80;
  }

  function renderThread(forceScroll) {
    if (!el.thread) return;
    var peerId = st.active;
    el.thread.classList.toggle('is-self', isSelf(peerId));
    if (!peerId) {
      el.threadOpen.hidden = true; el.threadEmpty.hidden = false;
      if (el.shell) el.shell.classList.remove('is-thread');
      return;
    }
    if (el.shell) el.shell.classList.add('is-thread');
    el.threadEmpty.hidden = true; el.threadOpen.hidden = false;

    var p = peerOf(peerId), self = isSelf(peerId);
    var name = self ? 'Сохранённые' : nameOf(p);
    el.peerAv.textContent = self ? '★' : (name.match(/[a-zа-яё0-9]/i) || ['?'])[0];
    el.peerName.innerHTML = esc(name) + (p.verified ? '<svg class="verified" viewBox="0 0 24 24" fill="none" aria-label="почта подтверждена"><path d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6L12 3z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 12l2 2 4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '');
    renderStatus();

    var list = messagesOf(peerId);
    var wasNear = nearBottom() || st.firstRender;
    var sign = peerId;
    if (!list.length) {
      el.msgs.innerHTML = '<div class="th-start"><b>' + (self ? 'Сохранённые сообщения' : esc(name)) + '</b>' +
        (self ? 'Отправьте сюда ссылку, код или заметку — они останутся под вашим аккаунтом.' : 'Сообщений пока нет. Напишите первым — собеседник увидит письмо в списке бесед.') + '</div>';
      st.firstRender = false;
      return;
    }
    var html = '', lastDay = '', prev = null;
    list.forEach(function (m) {
      var day = dayLabel(m.at);
      if (day !== lastDay) { html += '<div class="day">' + esc(day) + '</div>'; lastDay = day; prev = null; }
      var mine = m.from === st.me.id;
      var group = prev && prev.from === m.from && Date.parse(m.at) - Date.parse(prev.at) < 5 * 60000;
      html += '<div class="msg ' + (mine ? 'me' : 'peer') + (group ? ' group' : '') + '" data-id="' + esc(m.id) + '">' +
        '<div class="bubble"><span class="text">' + esc(m.text) + '</span><span class="meta">' + esc(fmtTime(m.at)) + (mine && !self ? ticks(m) : '') + '</span></div>' +
        (mine ? '<button type="button" class="msg-del" title="Удалить сообщение" aria-label="Удалить сообщение"><svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></button>' : '') +
      '</div>';
      prev = m;
    });
    if (html === st.threadSig) { if (forceScroll) el.msgs.scrollTop = el.msgs.scrollHeight; return; }
    st.threadSig = html;
    el.msgs.innerHTML = html;
    Array.prototype.forEach.call(el.msgs.querySelectorAll('.msg-del'), function (b) {
      b.addEventListener('click', function () { del(b.parentNode.getAttribute('data-id')); });
    });
    if (forceScroll || wasNear) el.msgs.scrollTop = el.msgs.scrollHeight;
    st.firstRender = false;
  }

  function renderStatus() {
    var peerId = st.active;
    if (!peerId) return;
    var typing = st.typing.indexOf(peerId) >= 0;
    el.peerStatus.textContent = isSelf(peerId) ? 'ваши заметки' : (peerOf(peerId).alias || '');
    el.peerStatus.classList.toggle('is-typing', typing);
    if (el.typingBar) el.typingBar.hidden = !typing;
  }

  function renderAll(scroll) {
    renderList();
    renderThread(!!scroll);
    renderStatus();
    var u = totalUnread();
    document.title = (u ? '(' + u + ') ' : '') + 'Чат — MfiSerli';
    paintIcon();
    if (st.me && el.accountBtn) {
      el.accountBtn.hidden = false;
      el.accountBtn.textContent = (st.me.displayName || local(st.me.alias) || 'M').trim()[0].toUpperCase();
      el.menuName.textContent = st.me.displayName || local(st.me.alias) || '—';
      el.menuAlias.textContent = st.me.alias || '';
    }
  }

  function open(peerId) {
    if (!peerId) return;
    st.active = peerId;
    st.firstRender = true;
    st.threadSig = '';
    closeModal();
    renderAll(true);
    markRead(peerId);
    if (window.innerWidth > 900 && el.input) el.input.focus();
  }
  function closeThread() {
    st.active = null;
    st.threadSig = '';
    renderAll(false);
  }

  /* ---------- композер ---------- */
  function grow() {
    var t = el.input; if (!t) return;
    t.style.height = 'auto';
    t.style.height = Math.min(160, t.scrollHeight) + 'px';
  }
  function updateSendState() {
    var v = el.input.value;
    el.sendBtn.disabled = !v.trim();
    var left = 4000 - v.length;
    el.count.hidden = left > 400;
    el.count.textContent = String(left);
    el.count.classList.toggle('is-near', left <= 100);
  }
  function insertEmoji(e) {
    var t = el.input;
    var s = t.selectionStart || t.value.length, epos = t.selectionEnd || s;
    t.value = t.value.slice(0, s) + e + t.value.slice(epos);
    t.selectionStart = t.selectionEnd = s + e.length;
    t.focus();
    grow(); updateSendState(); signalTyping();
  }

  /* ---------- новая беседа ---------- */
  function openModal() {
    if (!el.modal) return;
    el.modal.hidden = false;
    el.peerSearch.value = '';
    el.results = [];
    el.focusIdx = -1;
    el.peerResults.innerHTML = '<p class="muted">Введите минимум две буквы — покажем людей с таким адресом или именем.</p>';
    setTimeout(function () { el.peerSearch.focus(); }, 30);
  }
  function closeModal() { if (el.modal) el.modal.hidden = true; }
  var searchTimer;
  function searchPeers() {
    var q = el.peerSearch.value.trim();
    clearTimeout(searchTimer);
    if (q.length < 2) { el.results = []; el.peerResults.innerHTML = '<p class="muted">Введите минимум две буквы — покажем людей с таким адресом или именем.</p>'; return; }
    searchTimer = setTimeout(async function () {
      try {
        var d = await Auth.call('chat/users?q=' + encodeURIComponent(q));
        if (!d || !d.ok) { toast((d && d.error) || 'поиск не сработал', true); return; }
        el.results = d.users || [];
        el.focusIdx = -1;
        var html = el.results.map(function (u, i) {
          return '<button type="button" class="person" data-id="' + esc(u.id) + '" data-i="' + i + '">' +
            '<span class="person-av">' + esc((nameOf(u).match(/[a-zа-яё0-9]/i) || ['?'])[0]) + '</span>' +
            '<span class="person-main"><b>' + esc(nameOf(u)) + '</b><span>' + esc(u.alias) + '</span></span>' +
            '<span class="go">Написать →</span></button>';
        }).join('');
        if (!el.results.length) html = '<p class="muted">Никого не нашли. Проверьте адрес ящика — он виден владельцу в MfiSerli ID.</p>';
        html += '<button type="button" class="person is-self" data-id="' + esc(st.me.id) + '" data-i="self"><span class="person-av">★</span><span class="person-main"><b>Сохранённые</b><span>самому себе — заметки и коды</span></span><span class="go">Открыть →</span></button>';
        el.peerResults.innerHTML = html;
        Array.prototype.forEach.call(el.peerResults.querySelectorAll('.person'), function (b) {
          b.addEventListener('click', function () { choose(b); });
        });
      } catch (e) { toast('Нет связи', true); }
    }, 220);
  }
  function choose(b) {
    var id = b.getAttribute('data-id');
    var idx = b.getAttribute('data-i');
    if (idx !== 'self') { var u = el.results[Number(idx)]; if (u) st.peers[u.id] = u; }
    open(id);
  }
  function focusResult(delta) {
    var items = el.peerResults.querySelectorAll('.person');
    if (!items.length) return;
    el.focusIdx = (el.focusIdx + delta + items.length) % items.length;
    Array.prototype.forEach.call(items, function (n, i) { n.classList.toggle('is-focus', i === el.focusIdx); });
    items[el.focusIdx].scrollIntoView({ block: 'nearest' });
  }

  /* ---------- события ---------- */
  function bind() {
    if (el.newBtn) el.newBtn.addEventListener('click', openModal);
    if (el.openNew2) el.openNew2.addEventListener('click', openModal);
    if (el.newClose) el.newClose.addEventListener('click', closeModal);
    if (el.modal) el.modal.addEventListener('click', function (e) { if (e.target === el.modal) closeModal(); });
    if (el.peerSearch) {
      el.peerSearch.addEventListener('input', searchPeers);
      el.peerSearch.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); focusResult(1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); focusResult(-1); }
        else if (e.key === 'Enter') { e.preventDefault(); var f = el.peerResults.querySelector('.person.is-focus') || el.peerResults.querySelector('.person'); if (f) choose(f); }
      });
    }
    if (el.search) el.search.addEventListener('input', function () { st.query = el.search.value || ''; renderList(); });
    if (el.composer) el.composer.addEventListener('submit', function (e) { e.preventDefault(); send(); });
    if (el.input) {
      el.input.addEventListener('input', function () { grow(); updateSendState(); signalTyping(); });
      el.input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
      });
    }
    if (el.emojiBtn && el.emojiRow) {
      el.emojiRow.innerHTML = EMOJI.map(function (x) { return '<button type="button" data-e="' + x + '">' + x + '</button>'; }).join('');
      el.emojiBtn.addEventListener('click', function (e) { e.preventDefault(); el.emojiRow.hidden = !el.emojiRow.hidden; });
      el.emojiRow.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { e.preventDefault(); insertEmoji(b.getAttribute('data-e')); } });
      document.addEventListener('click', function (e) { if (!el.emojiRow.hidden && !e.target.closest('.tc-emoji') && !e.target.closest('#emojiBtn')) el.emojiRow.hidden = true; });
    }
    if (el.backBtn) el.backBtn.addEventListener('click', closeThread);
    if (el.threadClose) el.threadClose.addEventListener('click', closeThread);
    if (el.accountBtn && el.accountMenu) {
      el.accountBtn.addEventListener('click', function (e) { e.stopPropagation(); el.accountMenu.hidden = !el.accountMenu.hidden; });
      document.addEventListener('click', function () { if (!el.accountMenu.hidden) el.accountMenu.hidden = true; });
    }
    if (el.logout) el.logout.addEventListener('click', function () { Auth.logout(); });
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      var typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
      if (e.key === 'Escape') {
        if (el.modal && !el.modal.hidden) { closeModal(); return; }
        if (el.accountMenu && !el.accountMenu.hidden) { el.accountMenu.hidden = true; return; }
        if (typing) { e.target.blur(); return; }
        if (el.emojiRow && !el.emojiRow.hidden) { el.emojiRow.hidden = true; return; }
        if (st.active) closeThread();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); if (el.search) el.search.focus(); }
      else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openModal(); }
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(false); });
    window.addEventListener('focus', function () { sync(false); });
    window.addEventListener('online', function () { sync(false); });   /* сеть вернулась — не ждём следующего тика */
  }

  /* ---------- запуск ---------- */
  async function init() {
    bind();
    if (!Auth.token()) {
      if (el.gate) el.gate.hidden = false;
      if (el.shell) el.shell.hidden = true;
      return;
    }
    if (el.gate) el.gate.hidden = true;
    if (el.shell) el.shell.hidden = false;
    renderAll(false);
    await sync(true);
    schedule();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
