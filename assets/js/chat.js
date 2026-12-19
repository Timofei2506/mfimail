/* ==========================================================================
   MfiSerli Chat — логика мессенджера (раунд 5)
   Данные — через /api/chat/* (см. chat.js на сервере). Обновление — опрос
   каждые 4 с с курсором `since`, поэтому по сети ходят только изменения.

   Новое в раунде 5: группы и каналы, присутствие, ник и аватар с проверкой,
   форматирование сообщений, архив, стикеры, каталог публичных каналов.
   Старое поведение (личные беседы, «Сохранённые», удаление, эмодзи) сохранено.
   ========================================================================== */
(function () {
  'use strict';

  var POLL_MS = 4000;
  var TYPING_EVERY_MS = 2500;
  var EMOJI = ['😀', '👍', '👏', '🙏', '❤️', '🔥', '🎉', '👌', '😮', '😂', '🤝', '👋', '✅', '⏳', '💡', '🚀'];
  /* ИИ-значки вместо эмодзи: каждый символ отображается картинкой
     /assets/img/emoji/<имя>.png (набор сгенерирован ИИ-генератором изображений) */
  var EMOJI_ICON = {
    '😀': 'grin', '👍': 'thumbs', '👏': 'clap', '🙏': 'pray',
    '❤️': 'heart', '❤': 'heart', '🔥': 'fire', '🎉': 'party',
    '👌': 'ok', '😮': 'surprise', '😂': 'laugh', '🤝': 'shake',
    '👋': 'wave', '✅': 'check', '⏳': 'hourglass', '💡': 'bulb', '🚀': 'rocket'
  };
  var EM_RE = new RegExp('(' + Object.keys(EMOJI_ICON).map(function (k) {
    return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('|') + ')', 'g');
  function em(html) {
    return String(html == null ? '' : html).replace(EM_RE, function (c) {
      var name = EMOJI_ICON[c] || EMOJI_ICON[c.replace(/\uFE0F/g, '')];
      return name
        ? '<img class="em-icn" src="/assets/img/emoji/' + name + '.png" alt="' + c + '" draggable="false" onerror="this.replaceWith(document.createTextNode(this.alt))">'
        : c;
    });
  }
  var ICON_SRC = '/assets/img/favicon.svg';
  var ICON_BADGE = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="14" fill="#0c0c0f"/>' +
    '<path d="M13 45V17l17 20 17-20v28" fill="none" stroke="#d9b26a" stroke-width="5.2" stroke-linejoin="round"/>' +
    '<circle cx="52" cy="12" r="9" fill="#e0b566" stroke="#0c0c0f" stroke-width="3"/></svg>');
  var Fmt = (window.ChatFmt || { esc: function (s) { return String(s == null ? '' : s); }, md: function (s) { return '<p>' + String(s || '') + '</p>'; }, plain: function (s) { return String(s || ''); } });

  function $(id) { return document.getElementById(id); }
  function esc(s) { return Fmt.esc(s); }

  var el = {
    gate: $('loginGate'), shell: $('chatShell'), thread: $('thread'),
    convList: $('convList'), search: $('searchInput'), newBtn: $('newChatBtn'), openNew2: $('openNew2'),
    convTabs: $('convTabs'), createGroupBtn: $('createGroupBtn'), createChannelBtn: $('createChannelBtn'), catalogBtn: $('catalogBtn'),
    threadEmpty: $('threadEmpty'), threadOpen: $('threadOpen'), peerAv: $('peerAv'), peerName: $('peerName'), peerStatus: $('peerStatus'),
    convInfoBtn: $('convInfoBtn'),
    botQuick: $('botQuick'),
    callVoiceBtn: $('callVoiceBtn'), callVideoBtn: $('callVideoBtn'),
    callOverlay: $('callOverlay'), callGrid: $('callGrid'), callSelf: $('callSelf'),
    callTitle: $('callTitle'), callStatus: $('callStatus'),
    callMicBtn: $('callMicBtn'), callCamBtn: $('callCamBtn'), callEndBtn: $('callEndBtn'),
    callInModal: $('callInModal'), callInName: $('callInName'), callInSub: $('callInSub'),
    callAcceptBtn: $('callAcceptBtn'), callDeclineBtn: $('callDeclineBtn'),
    msgs: $('msgs'), typingBar: $('typingBar'),
    composer: $('composer'), input: $('textInput'), sendBtn: $('sendBtn'), count: $('textCount'), emojiBtn: $('emojiBtn'), emojiRow: $('emojiRow'),
    stickerBtn: $('stickerBtn'), stickerPanel: $('stickerPanel'),
    backBtn: $('backBtn'), threadClose: $('threadClose'),
    modal: $('newModal'), newClose: $('newClose'), peerSearch: $('peerSearch'), peerResults: $('peerResults'),
    createModal: $('createModal'), createTitle: $('createTitle'), cTitle: $('cTitle'), cAbout: $('cAbout'), cUsername: $('cUsername'),
    cMembers: $('cMembers'), cPublicWrap: $('cPublicWrap'), cPublic: $('cPublic'), cPublicNote: $('cPublicNote'),
    createClose: $('createClose'), createCancel: $('createCancel'), createGo: $('createGo'),
    catalogModal: $('catalogModal'), catalogSearch: $('catalogSearch'), catalogList: $('catalogList'), catalogClose: $('catalogClose'),
    convModal: $('convModal'), convBody: $('convBody'), convClose: $('convClose'),
    profileModal: $('profileModal'), profAv: $('profAv'), profAvFallback: $('profAvFallback'), avFile: $('avFile'),
    nickInput: $('nickInput'), bioInput: $('bioInput'), profileSave: $('profileSave'), profileClose: $('profileClose'), profileCancel: $('profileCancel'), chatProfileBtn: $('chatProfileBtn'),
    pinBar: $('pinBar'), replyBar: $('replyBar'), replyName: $('replyName'), replyText: $('replyText'), replyCancel: $('replyCancel'),
    userModal: $('userModal'), umAv: $('umAv'), umAvFallback: $('umAvFallback'), umName: $('umName'), umUser: $('umUser'), umAlias: $('umAlias'), umBio: $('umBio'),
    umMessage: $('umMessage'), umEdit: $('umEdit'), userModalClose: $('userModalClose'),
    accountBtn: $('accountBtn'), accountMenu: $('accountMenu'), menuName: $('menuName'), menuAlias: $('menuAlias'), logout: $('logoutBtn'),
    toast: $('toast'),
    netDot: $('netDot'), netText: $('netText'),
  };

  var st = {
    me: null,
    peers: {},
    msgs: [],
    convs: {},           /* id диалога → описание (группы, каналы; личные приходят из сообщений) */
    presence: {},
    active: null,
    since: null,
    query: '',
    tab: 'all',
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
    stickers: null,
    createKind: 'group',
    catalog: [],
    avFileObj: null,
    calls: {},              /* звонки с сервера (поле calls в sync) */
    call: null,             /* текущий звонок: { id, video } */
    callRoom: null,         /* объект LiveKit Room */
    callMicOn: true,
    callCamOn: false,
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
  function initial(s) { return esc((String(s || '').match(/[a-zа-яё0-9]/i) || ['?'])[0].toUpperCase()); }

  /* ---------- диалоги ---------- */
  /* личный диалог из сообщений: id «dm:<a>|<b>» */
  function convOfMsg(m) { return m.convId || m.conv || (function () { var a = [m.from, m.to].sort(); return 'dm:' + a.join('|'); })(); }
  function isDmId(id) { return String(id || '').indexOf('dm:') === 0; }
  function dmPeer(id) {
    var parts = String(id).slice(3).split('|');
    return st.me && parts[0] === st.me.id ? parts[1] : parts[0];
  }
  /* у серверной записи dm участники уже есть — берём собеседника оттуда,
     это надёжнее, чем разбирать id (и работает до прихода st.me) */
  function dmPeerOf(c) {
    var members = (c.conv && c.conv.members) || [];
    if (members.length === 2 && st.me) {
      var other = members.filter(function (x) { return x !== st.me.id; });
      if (other.length === 1) return other[0];
    }
    return dmPeer(c.id);
  }
  /* объединяем известные диалоги с сервера + выведенные из сообщений */
  function allConvs() {
    var map = {}, order = [];
    function put(id, c) { if (!map[id]) { map[id] = c; order.push(id); } }
    st.msgs.forEach(function (m) {
      var id = convOfMsg(m);
      /* фантом: сообщения остались после выхода/удаления, записи о диалоге уже нет */
      if (!isDmId(id) && !st.convs[id]) return;
      var cur = map[id];
      if (!cur) put(id, { id: id, last: m });
      else if (Date.parse(m.at) >= Date.parse(cur.last ? cur.last.at : 0)) cur.last = m;
    });
    Object.keys(st.convs).forEach(function (id) {
      var c = st.convs[id];
      if (!map[id]) put(id, { id: id, conv: c, last: null });
      else map[id].conv = c;
    });
    /* локальный бот — как обычный чат в списке */
    var bl = botStore();
    if (bl.length && !map[BOT_ID]) put(BOT_ID, { id: BOT_ID, conv: { id: BOT_ID, kind: 'dm', title: 'MfiSerli Bot' }, last: botView(bl[bl.length - 1]) });
    if (st.active && !map[st.active] && (isDmId(st.active) || st.convs[st.active])) { put(st.active, { id: st.active, conv: st.convs[st.active] || null, last: null }); }
    return order.map(function (id) { return map[id]; });
  }
  /* ---------- локальный бот (заготовки без ИИ) ---------- */
  var BOT_ID = 'bot:mfi';
  function isBot(id) { return id === BOT_ID; }
  function botStore() {
    try {
      var l = JSON.parse(localStorage.getItem('mfiserli.bot') || '[]');
      return Array.isArray(l) ? l : [];
    } catch (e) { return []; }
  }
  function botSave(list) {
    try { localStorage.setItem('mfiserli.bot', JSON.stringify(list.slice(-400))); } catch (e) {}
  }
  function botView(m) {
    return {
      id: m.id, from: m.from === 'me' ? (st.me ? st.me.id : 'me') : BOT_ID,
      to: BOT_ID, text: m.text || '', at: m.at, seenAt: m.at, conv: BOT_ID, convId: BOT_ID,
      replyTo: null, sticker: '', seenBy: [], buttons: m.buttons || null,
    };
  }
  var BOT_MENU = [
    { t: 'Профиль', v: '/profile' }, { t: 'Премиум', v: '/premium' },
    { t: 'Новости', v: '/news' }, { t: 'Помощь', v: '/help' },
  ];
  function botReply(text) {
    var s = String(text || '').trim().toLowerCase().replace(/^\//, '');
    if (s === 'start' || s === 'старт') return { text: 'Привет! Я MfiSerli Bot — помогу с профилем, премиумом и новостями. Напишите команду или нажмите кнопку.', buttons: BOT_MENU };
    if (s === 'help' || s === 'помощь' || s === 'команды') return { text: 'Команды бота: /start — приветствие, /profile — профиль, /premium — тариф, /news — новости, /help — помощь. Команды можно писать в чат или нажимать кнопки.', buttons: BOT_MENU };
    if (s === 'profile' || s === 'профиль') return { text: 'Профиль MfiSerli: ник, аватар, био и статус. Откройте «Настройки» слева или раздел MfiSerli ID, чтобы всё изменить.', buttons: BOT_MENU };
    if (s === 'premium' || s === 'премиум') return { text: 'MfiSerli Premium — расширенные возможности экосистемы. Подробности на странице «Тарифы».', buttons: BOT_MENU };
    if (s === 'news' || s === 'новости') return { text: 'Свежие новости MfiSerli: обновления чата, почты и поиска. Подпишитесь на канал MfiSerli News, чтобы ничего не пропустить.', buttons: BOT_MENU };
    return { text: 'Не совсем понял. Напишите /help — покажу команды.', buttons: BOT_MENU };
  }
  function sendBot(text) {
    var list = botStore();
    var now = Date.now();
    list.push({ id: 'b' + now.toString(36), from: 'me', text: text, at: new Date(now).toISOString() });
    var r = botReply(text);
    list.push({ id: 'b' + (now + 1).toString(36), from: 'bot', text: r.text, at: new Date(now + 400).toISOString(), buttons: r.buttons || null });
    botSave(list);
    renderAll(true);
    if (el.input) { el.input.value = ''; updateSendState(); }
  }

  function convInfo(c) {
    if (isBot(c.id)) {
      return { id: BOT_ID, kind: 'dm', title: 'MfiSerli Bot', peer: '', isSelf: false, avatar: '', presence: { online: true }, pinnedAt: 0, muted: false };
    }
    /* описание диалога для шапки/списка: личный строим по собеседнику —
       у серверной записи dm нет ни имени, ни присутствия */
    if (isDmId(c.id)) {
      var pid = dmPeerOf(c);
      var p = peerOf(pid);
      return { id: c.id, kind: 'dm', title: isSelf(pid) ? 'Сохранённые' : nameOf(p), peer: pid, isSelf: isSelf(pid), avatar: isSelf(pid) ? '' : (p.avatar || (pid === st.me.id ? st.me.avatar : '')), presence: st.presence[pid] || (isSelf(pid) ? { online: true } : null) };
    }
    return c.conv || st.convs[c.id] || { id: c.id, kind: 'group', title: 'Диалог' };
  }
  function convTitle(info) {
    if (info.kind === 'dm') return info.title;
    return info.title || (info.kind === 'channel' ? 'Канал' : 'Группа');
  }
  function archivedFor(convId) {
    var c = st.convs[convId];
    if (c && c.archived) return true;
    return false;
  }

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
    st.pinned = d.pinned || st.pinned || {};
    st.unread = d.unread || {};
    /* локальная чистка: сервер пересчитывает непрочитанные на каждом sync,
       но пока запрос «прочитано» летит, держим счётчик у себя */
    if (st.active && unreadOf(st.active) === 0 && d.unread) delete st.unread[unreadKey(st.active)];
    st.typing = d.typing || [];
    if (Array.isArray(d.calls)) processCalls(d.calls);
    st.since = d.now;
    Object.keys(d.peers || {}).forEach(function (id) { st.peers[id] = d.peers[id]; });
    Object.keys(d.presence || {}).forEach(function (id) { st.presence[id] = d.presence[id]; });
    /* диалоги с сервера: описывают группы, каналы, архив и роли */
    if (Array.isArray(d.convs)) {
      var keep = {};
      d.convs.forEach(function (c) { st.convs[c.id] = c; keep[c.id] = 1; });
      Object.keys(st.convs).forEach(function (id) { if (!keep[id] && !isDmId(id)) delete st.convs[id]; });
    }

    var before = st.msgs.length;
    (d.messages || []).forEach(upsert);
    (d.deleted || []).forEach(function (x) { removeMsg(x.id); });
    st.msgs.sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); });

    if (st.active) {
      var fresh = (d.messages || []).some(function (m) {
        return convOfMsg(m) === st.active && m.from !== st.me.id && !(m.seenBy && m.seenBy.indexOf(st.me.id) >= 0) && !m.seenAt;
      });
      if (fresh && !document.hidden) markRead(st.active, true);
    }
    renderAll(before !== st.msgs.length);
    renderPinBar();
  }

  /* ---------- связь с сервером ---------- */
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
    var long = st.fails >= 3;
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

  /* ключ непрочитанных: личные — собеседник (как в старом API), группы — id диалога */
  function unreadKey(convId) { return isDmId(convId) ? dmPeer(convId) : convId; }
  function unreadOf(convId) { return st.unread[unreadKey(convId)] || 0; }

  async function markRead(convId, localOnly) {
    if (!unreadOf(convId)) return;
    var now = new Date().toISOString();
    st.msgs.forEach(function (m) {
      if (convOfMsg(m) !== convId || m.from === st.me.id) return;
      if (isDmId(convId)) { if (!m.seenAt) m.seenAt = now; }
      else { m.seenBy = m.seenBy || []; if (m.seenBy.indexOf(st.me.id) < 0) m.seenBy.push(st.me.id); }
    });
    delete st.unread[unreadKey(convId)];
    if (localOnly !== true) renderAll(false);
    try {
      var body = isDmId(convId) ? { with: dmPeer(convId) } : { conv: convId };
      var d = await Auth.call('chat/read', { method: 'POST', body: body });
      if (d && d.ok) st.unread = d.unread || {};
    } catch (e) { /* повторится при следующем опросе */ }
    if (localOnly !== true) renderAll(false);
  }

  async function send() {
    var text = el.input.value.replace(/\s+$/g, '');
    if (!text.trim() || !st.active) return;
    if (isBot(st.active)) { el.input.value = ''; grow(); updateSendState(); sendBot(text); return; }
    el.input.value = '';
    grow();
    updateSendState();
    var body = isDmId(st.active) ? { to: dmPeer(st.active), text: text } : { conv: st.active, text: text };
    if (st.replyTo) { body.replyTo = st.replyTo; clearReply(); }
    try {
      var d = await Auth.call('chat/send', { method: 'POST', body: body }).catch(function (e) { return { ok: false, error: e && e.message }; });
      if (!d || !d.ok) { el.input.value = text; updateSendState(); toast((d && d.error) || 'не удалось отправить', true); return; }
      if (d.peer) st.peers[d.peer.id] = d.peer;
      if (d.conv) st.convs[d.conv.id] = d.conv;
      upsert(d.message);
      st.msgs.sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); });
      if (d.unread) st.unread = d.unread;
      renderAll(true);
    } catch (e) {
      el.input.value = text; updateSendState();
      toast(e && e.status ? ('Не отправлено: ' + (e.message || 'ошибка ' + e.status)) : 'Нет связи — сообщение не отправлено', true);
      if (!(e && e.status)) { st.fails = Math.min(st.fails + 1, 6); st.offline = false; setNet(true, 'нет связи'); }
    }
  }

  async function sendSticker(id) {
    if (!st.active) return;
    if (isBot(st.active)) { if (el.stickerPanel) el.stickerPanel.hidden = true; toast('Стикеры боту недоступны', true); return; }
    if (el.stickerPanel) el.stickerPanel.hidden = true;
    var body = isDmId(st.active) ? { to: dmPeer(st.active), sticker: id } : { conv: st.active, sticker: id };
    try {
      var d = await Auth.call('chat/send', { method: 'POST', body: body }).catch(function (e) { return { ok: false, error: e && e.message }; });
      if (!d || !d.ok) { toast((d && d.error) || 'стикер не отправлен', true); return; }
      if (d.conv) st.convs[d.conv.id] = d.conv;
      upsert(d.message);
      st.msgs.sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); });
      if (d.unread) st.unread = d.unread;
      renderAll(true);
    } catch (e) { toast('Нет связи — стикер не отправлен', true); }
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
    var body = isDmId(st.active) ? { with: dmPeer(st.active) } : { conv: st.active };
    Auth.call('chat/typing', { method: 'POST', body: body }).catch(function () {});
  }

  /* ---------- звонки (LiveKit) ---------- */
  function callPeerId(c) {
    if (st.me && c.from === st.me.id) return c.to || (isDmId(c.conv) ? dmPeer(c.conv) : '');
    return c.from;
  }
  function callName(c) {
    if (c.conv && !isDmId(c.conv)) {
      var g = st.convs[c.conv];
      return g ? convTitle(convInfo({ id: c.conv, conv: g })) : 'Групповой звонок';
    }
    return nameOf(peerOf(callPeerId(c)));
  }
  function callStatusText(t) { if (el.callStatus) el.callStatus.textContent = t; }

  function processCalls(list) {
    var seen = {};
    list.forEach(function (c) {
      seen[c.id] = 1;
      st.calls[c.id] = c;
    });
    Object.keys(st.calls).forEach(function (id) { if (!seen[id]) delete st.calls[id]; });

    /* входящий звонок, если я не занят другим */
    var incoming = null;
    Object.keys(st.calls).forEach(function (id) {
      var c = st.calls[id];
      if (c.state === 'ringing' && st.me && c.from !== st.me.id && !st.call) incoming = c;
    });
    if (incoming) {
      if (!el.callInModal || el.callInModal.getAttribute('data-call') !== incoming.id) showIncoming(incoming);
    } else if (el.callInModal && !el.callInModal.hidden) {
      var inId = el.callInModal.getAttribute('data-call');
      var inc = st.calls[inId];
      if (!inc || inc.state !== 'ringing' || st.call) hideIncoming();
    }

    /* мой текущий звонок закрыли на той стороне */
    if (st.call) {
      var cur = st.calls[st.call.id];
      if (!cur || cur.state === 'ended') {
        hangupLocal(true, cur ? cur.outcome : 'ended');
      } else if (cur.state === 'active') {
        callStatusText('Идёт звонок');
      } else {
        callStatusText('Гудки…');
      }
    }
  }

  function showIncoming(c) {
    if (!el.callInModal) return;
    el.callInModal.setAttribute('data-call', c.id);
    if (el.callInName) el.callInName.textContent = callName(c);
    if (el.callInSub) el.callInSub.textContent = c.video ? 'Видеозвонок' : 'Аудиозвонок';
    el.callInModal.hidden = false;
    ringStart();
  }
  function hideIncoming() {
    if (el.callInModal) el.callInModal.hidden = true;
    ringStop();
  }

  /* звонок-сигнал: две ноты каждые 1.6 с, всё на WebAudio, без файлов */
  var ringTimer = null, ringCtx = null;
  function ringStart() {
    if (ringTimer) return;
    try {
      ringCtx = ringCtx || new (window.AudioContext || window.webkitAudioContext)();
      var beep = function () {
        try {
          if (ringCtx.state === 'suspended') ringCtx.resume();
          var o = ringCtx.createOscillator(), g = ringCtx.createGain();
          o.type = 'sine'; o.frequency.value = 660; g.gain.value = 0.05;
          o.connect(g); g.connect(ringCtx.destination);
          o.start();
          setTimeout(function () { try { o.frequency.value = 520; } catch (e) {} }, 220);
          setTimeout(function () { try { o.stop(); } catch (e) {} }, 440);
        } catch (e) {}
      };
      beep();
      ringTimer = setInterval(beep, 1600);
    } catch (e) {}
  }
  function ringStop() { if (ringTimer) { clearInterval(ringTimer); ringTimer = null; } }

  function lk() { return window.LivekitClient; }
  function lkReady() {
    return new Promise(function (resolve) {
      var n = 0;
      (function wait() {
        if (lk()) return resolve(lk());
        if (++n > 30) return resolve(null);
        setTimeout(wait, 200);
      })();
    });
  }

  function selfAvatarHtml() {
    return '<div class="call-self-av">' + initial(st.me ? nameOf(st.me) : '?') + '</div>';
  }

  function openCallOverlay(title, video) {
    if (!el.callOverlay) return;
    if (el.callTitle) el.callTitle.textContent = title;
    callStatusText('Соединение…');
    if (el.callMicBtn) el.callMicBtn.classList.remove('is-off');
    if (el.callCamBtn) el.callCamBtn.classList.toggle('is-off', !video);
    if (el.callSelf) el.callSelf.innerHTML = selfAvatarHtml();
    if (el.callGrid) el.callGrid.innerHTML = '';
    el.callOverlay.hidden = false;
  }

  async function joinCall(data, video) {
    var LK = await lkReady();
    if (!LK) { toast('Не удалось загрузить голосовой движок', true); hangupLocal(false); return; }
    try {
      var room = new LK.Room({ adaptiveStream: true, dynacast: true });
      st.callRoom = room;
      room.on(LK.RoomEvent.TrackSubscribed, function (track, pub, participant) { attachTrack(track, participant); });
      room.on(LK.RoomEvent.TrackUnsubscribed, function (track, pub, participant) { detachTrack(participant); });
      room.on(LK.RoomEvent.LocalTrackPublished, function (pub) {
        if (!el.callSelf) return;
        var isVideo = pub.kind === 'video' || (pub.track && pub.track.mediaStreamTrack && pub.track.mediaStreamTrack.kind === 'video');
        if (isVideo && pub.track) {
          var v = document.createElement('video');
          v.autoplay = true; v.muted = true; v.playsInline = true;
          pub.track.attach(v);
          el.callSelf.innerHTML = '';
          el.callSelf.appendChild(v);
        }
      });
      room.on(LK.RoomEvent.LocalTrackUnpublished, function (pub) {
        if (pub.kind === 'video' && el.callSelf) el.callSelf.innerHTML = selfAvatarHtml();
      });
      room.on(LK.RoomEvent.ParticipantConnected, function () { callStatusText('Идёт звонок'); });
      room.on(LK.RoomEvent.ParticipantDisconnected, function () { callStatusText('Собеседник вышел'); });
      await room.connect(data.url, data.token);
      await room.localParticipant.setMicrophoneEnabled(true);
      if (video) await room.localParticipant.setCameraEnabled(true);
      st.callMicOn = true; st.callCamOn = !!video;
      callStatusText(room.remoteParticipants.size ? 'Идёт звонок' : 'Гудки…');
    } catch (e) {
      toast('Не удалось подключиться к звонку', true);
      hangupLocal(false);
    }
  }

  function attachTrack(track, participant) {
    if (!el.callGrid) return;
    var id = participant.identity || participant.sid;
    var tile = el.callGrid.querySelector('[data-p="' + CSS.escape(id) + '"]');
    if (!tile) {
      tile = document.createElement('div');
      tile.className = 'call-tile';
      tile.setAttribute('data-p', id);
      tile.innerHTML = '<div class="call-tile-av">' + initial(participant.name || id) + '</div><span class="call-tile-name"></span>';
      el.callGrid.appendChild(tile);
    }
    var label = tile.querySelector('.call-tile-name');
    if (label) label.textContent = participant.name || id;
    var isVideo = track.kind === 'video' || (track.mediaStreamTrack && track.mediaStreamTrack.kind === 'video');
    if (isVideo) {
      var v = tile.querySelector('video') || document.createElement('video');
      v.autoplay = true; v.playsInline = true; v.className = 'call-tile-vid';
      track.attach(v);
      if (!v.parentNode) tile.insertBefore(v, tile.firstChild);
      tile.classList.add('has-video');
    } else {
      var a = tile.querySelector('audio') || document.createElement('audio');
      a.autoplay = true;
      track.attach(a);
      if (!a.parentNode) tile.appendChild(a);
    }
  }
  function detachTrack(participant) {
    if (!el.callGrid) return;
    var id = participant.identity || participant.sid;
    var tile = el.callGrid.querySelector('[data-p="' + CSS.escape(id) + '"]');
    if (tile && tile.parentNode) tile.parentNode.removeChild(tile);
  }

  async function startCall(video) {
    if (st.call) { toast('Звонок уже идёт'); return; }
    if (!st.active) return;
    if (infoIsChannel(st.active)) return;
    var body = { video: !!video };
    if (isDmId(st.active)) body.to = dmPeer(st.active);
    else body.conv = st.active;
    var d;
    try { d = await Auth.call('chat/call/start', { method: 'POST', body: body }); }
    catch (e) { toast('Не удалось начать звонок', true); return; }
    if (!d || !d.ok) { toast((d && d.error) || 'Не удалось начать звонок', true); return; }
    st.call = { id: d.call.id, video: !!video };
    st.calls[d.call.id] = d.call;
    openCallOverlay('Звоним — ' + callName(d.call), !!video);
    joinCall(d, !!video);
  }
  function infoIsChannel(convId) {
    var c = st.convs[convId];
    return !!(c && convInfo({ id: convId, conv: c }).kind === 'channel');
  }

  async function acceptIncoming() {
    var id = el.callInModal && el.callInModal.getAttribute('data-call');
    if (!id || st.call) return;
    var d;
    try { d = await Auth.call('chat/call/accept', { method: 'POST', body: { id: id } }); }
    catch (e) { toast('Не удалось принять звонок', true); return; }
    if (!d || !d.ok) { toast((d && d.error) || 'Не удалось принять звонок', true); hideIncoming(); return; }
    hideIncoming();
    st.call = { id: d.call.id, video: !!d.call.video };
    st.calls[d.call.id] = d.call;
    openCallOverlay(callName(d.call), !!d.call.video);
    joinCall(d, !!d.call.video);
  }

  function declineIncoming() {
    var id = el.callInModal && el.callInModal.getAttribute('data-call');
    hideIncoming();
    if (id) Auth.call('chat/call/reject', { method: 'POST', body: { id: id } }).catch(function () {});
  }

  async function toggleMic() {
    if (!st.callRoom) return;
    st.callMicOn = !st.callMicOn;
    try { await st.callRoom.localParticipant.setMicrophoneEnabled(st.callMicOn); } catch (e) {}
    if (el.callMicBtn) el.callMicBtn.classList.toggle('is-off', !st.callMicOn);
  }
  async function toggleCam() {
    if (!st.callRoom) return;
    st.callCamOn = !st.callCamOn;
    try { await st.callRoom.localParticipant.setCameraEnabled(st.callCamOn); } catch (e) {}
    if (el.callCamBtn) el.callCamBtn.classList.toggle('is-off', !st.callCamOn);
    if (!st.callCamOn && el.callSelf) el.callSelf.innerHTML = selfAvatarHtml();
  }

  function hangupLocal(remoteEnded, outcome) {
    ringStop();
    hideIncoming();
    var was = st.call;
    st.call = null;
    if (st.callRoom) { try { st.callRoom.disconnect(); } catch (e) {} st.callRoom = null; }
    if (el.callOverlay) el.callOverlay.hidden = true;
    if (el.callGrid) el.callGrid.innerHTML = '';
    if (el.callSelf) el.callSelf.innerHTML = '';
    if (was && remoteEnded) {
      toast(outcome === 'missed' ? 'Пропущенный звонок'
        : outcome === 'declined' ? 'Звонок отклонён' : 'Звонок завершён');
    }
    if (was && !remoteEnded) {
      Auth.call('chat/call/end', { method: 'POST', body: { id: was.id } }).catch(function () {});
    }
  }

  /* ---------- список бесед ---------- */
  function conversations() {
    var q = st.query.trim().toLowerCase();
    var tab = st.tab;
    var arr = allConvs().filter(function (c) {
      var info = convInfo(c);
      var isArch = archivedFor(c.id);
      if (tab === 'archive') return isArch;
      if (isArch) return false;
      if (tab === 'dm' && info.kind !== 'dm') return false;
      if (tab === 'group' && info.kind !== 'group') return false;
      if (tab === 'channel' && info.kind !== 'channel') return false;
      return true;
    });
    if (q) {
      arr = arr.filter(function (c) {
        var info = convInfo(c);
        var hay = convTitle(info) + ' ' + (info.peer ? (peerOf(info.peer).alias || '') : '') + ' ' + (c.last ? Fmt.plain(c.last.text || '') : '');
        return hay.toLowerCase().indexOf(q) >= 0;
      });
    }
    arr.sort(function (a, b) {
      var ia = convInfo(a), ib = convInfo(b);
      var pa = (a.conv && a.conv.pinnedAt) || 0, pb = (b.conv && b.conv.pinnedAt) || 0;
      if (pa !== pb) return pb - pa;
      var sa = ia.kind === 'dm' && ia.isSelf, sb = ib.kind === 'dm' && ib.isSelf;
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
  function kindBadge(kind) {
    if (kind === 'group') return '<span class="kind-badge" title="Группа"><svg viewBox="0 0 24 24" fill="none"><path d="M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 19.5c0-3 3-5 6.5-5s6.5 2 6.5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span>';
    if (kind === 'channel') return '<span class="kind-badge" title="Канал"><svg viewBox="0 0 24 24" fill="none"><path d="M4 10v4M8 8.5v7M12 6v12M16 8.5v7M20 10v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span>';
    return '';
  }

  function renderList() {
    if (!el.convList) return;
    var convs = conversations();
    var totalAll = totalUnread();
    /* вкладка «Архив» показывает счётчик непрочитанного по архиву */
    var archUnread = 0;
    Object.keys(st.unread).forEach(function (k) { archUnread += st.unread[k] || 0; });
    if (el.convTabs) {
      var tb = el.convTabs.querySelector('button[data-tab="archive"]');
      if (tb) tb.textContent = 'Архив' + (totalAll ? ' · ' + totalAll : '');
    }
    if (!convs.length) {
      st.listSig = '';
      var what = st.query ? 'Ничего не найдено'
        : st.tab === 'archive' ? 'Архив пуст'
        : st.tab === 'channel' ? 'Каналов пока нет'
        : st.tab === 'group' ? 'Групп пока нет'
        : 'Бесед пока нет';
      el.convList.innerHTML = '<div class="cs-empty"><b>' + what + '</b><span>' +
        (st.query ? 'Попробуйте другой запрос.' : 'Начните с адреса ящика собеседника — например, <code>ivan.petrov</code>.') + '</span></div>';
      return;
    }
    var html = '';
    convs.forEach(function (c) {
      var info = convInfo(c), u = unreadOf(c.id);
      var title = convTitle(info);
      var isSticker = c.last && c.last.sticker;
      var lastText = c.last
        ? ((st.me && c.last.from === st.me.id ? '<span class="draft">Вы: </span>' : '') + (isSticker ? '<span class="draft">Стикер</span>' : em(esc(Fmt.plain(c.last.text || '', 120)))))
        : '<span class="draft">Нет сообщений</span>';
      var time = c.last ? fmtListTime(c.last.at) : '';
      var tick = c.last && st.me && c.last.from === st.me.id && info.kind === 'dm' && !info.isSelf ? ticks(c.last) : '';
      var av;
      if (info.kind === 'dm' && info.isSelf) {
        av = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none"><path d="M6 4h12v17l-6-4-6 4z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
      } else if (info.avatar) {
        av = '<img src="' + esc(info.avatar) + '" alt="">';
      } else {
        av = initial(title);
      }
      var online = info.kind === 'dm' && !info.isSelf && info.presence && info.presence.online;
      html += '<button type="button" class="conv' + (st.active === c.id ? ' is-active' : '') + (u ? ' is-unread' : '') + (info.kind === 'dm' && info.isSelf ? ' is-self' : '') + '" data-conv="' + esc(c.id) + '"' + (st.active === c.id ? ' aria-current="true"' : '') + '>' +
        '<span class="conv-av conv-kind">' + av + (info.kind === 'dm' ? '' : kindBadge(info.kind)) + (online ? '<span class="dot-on" title="в сети" style="position:absolute;right:-2px;top:-2px"></span>' : '') + '</span>' +
        '<span class="conv-main"><span class="conv-top"><b class="conv-name">' + esc(title) + ((c.conv && c.conv.pinnedAt) ? '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" style="opacity:.55;vertical-align:-1px;margin-left:5px"><path d="M9 4h6l-.8 5.2 2.8 2.8v1.5H7v-1.5l2.8-2.8L9 4zM12 13.5V20" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '') + '</b><span class="conv-time">' + esc(time) + '</span></span>' +
        '<span class="conv-last">' + lastText + tick + '</span></span>' +
        '<span class="conv-unread">' + (u ? u : '') + '</span>' +
      '</button>';
    });
    if (html === st.listSig) return;   /* ничего не изменилось — не трогаем DOM */
    st.listSig = html;
    el.convList.innerHTML = html;
    Array.prototype.forEach.call(el.convList.querySelectorAll('.conv'), function (b) {
      b.addEventListener('click', function () { open(b.getAttribute('data-conv')); });
    });
  }

  /* ---------- переписка ---------- */
  function messagesOf(convId) {
    if (isBot(convId)) return botStore().map(botView);
    return st.msgs.filter(function (m) { return convOfMsg(m) === convId; });
  }

  function nearBottom() {
    if (!el.msgs) return true;
    return el.msgs.scrollHeight - el.msgs.scrollTop - el.msgs.clientHeight < 80;
  }

  function renderThread(forceScroll) {
    if (!el.thread) return;
    var convId = st.active;
    var info = convId ? convInfo({ id: convId, conv: st.convs[convId] || null }) : null;
    el.thread.classList.toggle('is-self', !!info && info.isSelf);
    if (!convId) {
      el.threadOpen.hidden = true; el.threadEmpty.hidden = false;
      if (el.shell) el.shell.classList.remove('is-thread');
      if (el.botQuick) el.botQuick.hidden = true;
      return;
    }
    /* кнопки бота под композером — только в чате с ботом */
    if (el.botQuick) {
      if (isBot(convId)) {
        el.botQuick.hidden = false;
        if (!el.botQuick.getAttribute('data-filled')) {
          el.botQuick.setAttribute('data-filled', '1');
          el.botQuick.innerHTML = BOT_MENU.map(function (b) {
            return '<button type="button" class="bot-btn" data-val="' + esc(b.v) + '">' + esc(b.t) + '</button>';
          }).join('');
          Array.prototype.forEach.call(el.botQuick.querySelectorAll('.bot-btn'), function (b) {
            b.addEventListener('click', function () { sendBot(b.getAttribute('data-val')); });
          });
        }
      } else el.botQuick.hidden = true;
    }
    if (el.shell) el.shell.classList.add('is-thread');
    el.threadEmpty.hidden = true; el.threadOpen.hidden = false;

    var title = convTitle(info);
    var isGroupLike = info.kind === 'group' || info.kind === 'channel';
    /* шапка */
    if (info.avatar) el.peerAv.innerHTML = '<img src="' + esc(info.avatar) + '" alt="">';
    else el.peerAv.textContent = info.isSelf ? '★' : initial(title).replace(/&amp;/g, '&');
    var p = info.kind === 'dm' ? peerOf(info.peer) : null;
    el.peerName.innerHTML = esc(title) +
      (p && p.verified ? '<svg class="verified" viewBox="0 0 24 24" fill="none" aria-label="почта подтверждена"><path d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6L12 3z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 12l2 2 4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '') +
      (isGroupLike && info.isPublic ? '<span class="role-tag" style="margin-left:8px">публичный</span>' : '');
    renderStatus();
    if (el.callVoiceBtn) el.callVoiceBtn.hidden = !!info.isSelf || info.kind === 'channel';
    if (el.callVideoBtn) el.callVideoBtn.hidden = !!info.isSelf || info.kind === 'channel';

    var list = messagesOf(convId);
    var wasNear = nearBottom() || st.firstRender;
    var canPost = info.kind === 'dm' ? true : info.canPost !== false;
    if (el.composer) el.composer.hidden = !canPost;
    if (el.typingBar && !canPost) el.typingBar.hidden = true;

    if (!list.length) {
      el.msgs.innerHTML = '<div class="th-start"><b>' + (info.isSelf ? 'Сохранённые сообщения' : esc(title)) + '</b>' +
        (info.isSelf ? 'Отправьте сюда ссылку, код или заметку — они останутся под вашим аккаунтом.'
          : info.kind === 'channel' ? (canPost ? 'Напишите первый пост — подписчики увидят его сразу.' : 'В канале пишут только администраторы. Ждите новостей.')
          : 'Сообщений пока нет. Напишите первым — собеседник увидит письмо в списке бесед.') + '</div>';
      st.threadSig = el.msgs.innerHTML;
      st.firstRender = false;
      return;
    }
    var html = '', lastDay = '', prev = null;
    list.forEach(function (m) {
      var day = dayLabel(m.at);
      if (day !== lastDay) { html += '<div class="day">' + esc(day) + '</div>'; lastDay = day; prev = null; }
      var mine = m.from === st.me.id;
      var group = prev && prev.from === m.from && Date.parse(m.at) - Date.parse(prev.at) < 5 * 60000;
      var author = (!mine && isGroupLike && !group) ? '<span class="author" data-uid="' + esc(m.from) + '">' + esc(nameOf(peerOf(m.from))) + '</span>' : '';
      var seen = isDmId(convId) ? (mine && !info.isSelf ? ticks(m) : '') : '';
      var quote = '';
      if (m.replyTo) {
        var src0 = st.msgs.filter(function (x) { return x.id === m.replyTo; })[0];
        if (src0) {
          quote = '<q class="reply-quote" data-goto="' + esc(src0.id) + '"><b>' + esc(src0.from === st.me.id ? 'Вы' : nameOf(peerOf(src0.from))) + '</b><span>' + em(esc(Fmt.plain(src0.text || (src0.sticker ? 'Стикер' : ''), 80))) + '</span></q>';
        }
      }
      var body;
      if (m.sticker) {
        var src = stickerSrc(m.sticker);
        body = '<span class="text"><img src="' + esc(src) + '" alt="Стикер" loading="lazy"></span>';
      } else {
        body = '<span class="text">' + em(Fmt.md(m.text || '')) + '</span>';
      }
      var btns = '';
      if (m.buttons && m.buttons.length) {
        btns = '<div class="bot-btns">' + m.buttons.map(function (b) {
          return '<button type="button" class="bot-btn" data-val="' + esc(b.v) + '">' + esc(b.t) + '</button>';
        }).join('') + '</div>';
      }
      var actions = '';
      if (!isBot(convId)) {
        actions = '<div class="msg-actions">' +
          '<button type="button" class="msg-act msg-reply" title="Ответить" aria-label="Ответить"><svg viewBox="0 0 24 24" fill="none"><path d="M9 7L4 12l5 5M4 12h9a6 6 0 016 6v1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
          '<button type="button" class="msg-act msg-pin" title="Закрепить" aria-label="Закрепить"><svg viewBox="0 0 24 24" fill="none"><path d="M12 17v5M7 4h10l-1.5 7.5L18 14H6l2.5-2.5L7 4z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
          (mine ? '<button type="button" class="msg-act msg-del" title="Удалить сообщение" aria-label="Удалить сообщение"><svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></button>' : '') +
        '</div>';
      }
      html += '<div class="msg ' + (mine ? 'me' : 'peer') + (group ? ' group' : '') + (m.sticker ? ' is-sticker' : '') + '" data-id="' + esc(m.id) + '">' +
        '<div class="bubble">' + author + quote + body + '<span class="meta">' + esc(fmtTime(m.at)) + seen + '</span></div>' +
        btns + actions +
      '</div>';
      prev = m;
    });
    if (html === st.threadSig) { if (forceScroll) el.msgs.scrollTop = el.msgs.scrollHeight; return; }
    st.threadSig = html;
    el.msgs.innerHTML = html;
    Array.prototype.forEach.call(el.msgs.querySelectorAll('.msg-del'), function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); del(b.closest('.msg').getAttribute('data-id')); });
    });
    Array.prototype.forEach.call(el.msgs.querySelectorAll('.msg-reply'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = b.closest('.msg').getAttribute('data-id');
        var m = st.msgs.filter(function (x) { return x.id === id; })[0];
        if (m) setReply(m);
      });
    });
    Array.prototype.forEach.call(el.msgs.querySelectorAll('.msg-pin'), function (b) {
      b.addEventListener('click', async function (e) {
        e.stopPropagation();
        var id = b.closest('.msg').getAttribute('data-id');
        try {
          var d = await Auth.call('chat/pin', { method: 'POST', body: { id: id, on: true } });
          if (d && d.ok) {
            st.pinned = st.pinned || {};
            st.pinned[st.active] = d.pinned;
            renderPinBar();
            toast('Закреплено');
          }
        } catch (err) { toast('Не удалось закрепить', true); }
      });
    });
    Array.prototype.forEach.call(el.msgs.querySelectorAll('.bot-btn'), function (b) {
      b.addEventListener('click', function () { sendBot(b.getAttribute('data-val')); });
    });
    Array.prototype.forEach.call(el.msgs.querySelectorAll('.reply-quote'), function (q) {
      q.addEventListener('click', function () {
        var target = el.msgs.querySelector('.msg[data-id="' + q.getAttribute('data-goto') + '"]');
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.add('flash');
          setTimeout(function () { target.classList.remove('flash'); }, 1200);
        }
      });
    });
    if (forceScroll || wasNear) el.msgs.scrollTop = el.msgs.scrollHeight;
    st.firstRender = false;
  }

  function renderStatus() {
    var convId = st.active;
    if (!convId) return;
    if (isBot(convId)) {
      el.peerStatus.textContent = 'бот · всегда на связи';
      el.peerStatus.classList.remove('is-typing');
      if (el.typingBar) el.typingBar.hidden = true;
      return;
    }
    var info = convInfo({ id: convId, conv: st.convs[convId] || null });
    var parts = [];
    var typingIds = st.typing.filter(function (uid) { return uid && uid !== st.me.id; });
    var typing = false;
    if (info.kind === 'dm') {
      if (info.isSelf) { el.peerStatus.textContent = 'ваши заметки'; el.peerStatus.classList.remove('is-typing'); if (el.typingBar) el.typingBar.hidden = true; return; }
      var p = peerOf(info.peer);
      var pr = st.presence[info.peer] || {};
      typing = typingIds.indexOf(info.peer) >= 0;
      if (typing) parts.push('печатает…');
      else if (pr.online) parts.push('<i class="dot-on"></i>в сети');
      else if (pr.lastSeenAt && !pr.hidden) parts.push('был(а) ' + fmtSeen(pr.lastSeenAt));
      else if (pr.hidden) parts.push('недавно');
      /* адрес или ник виден всегда — по нему человека и находят */
      parts.push('<span class="conv-sub">' + esc(p.username ? '@' + p.username : (p.alias || '')) + '</span>');
    } else {
      var n = info.membersCount || (info.members || []).length || 0;
      typing = typingIds.length > 0;
      if (typing) {
        var names = typingIds.slice(0, 2).map(function (id) { return nameOf(peerOf(id)).split(' ')[0]; });
        parts.push(esc(names.join(', ')) + (typingIds.length > 2 ? ' и ещё ' + (typingIds.length - 2) : '') + ' печатает…');
      }
      if (info.kind === 'channel') parts.push(n + ' ' + plural(n, 'подписчик', 'подписчика', 'подписчиков'));
      else if (n) parts.push(n + ' ' + plural(n, 'участник', 'участника', 'участников'));
      if (info.username) parts.push('<span class="conv-sub">@' + esc(info.username) + '</span>');
    }
    el.peerStatus.innerHTML = parts.join(' · ');
    el.peerStatus.classList.toggle('is-typing', typing);
    if (el.typingBar) {
      /* отдельная полоска над композером — только для личных бесед, как раньше */
      el.typingBar.hidden = !(info.kind === 'dm' && typing);
    }
  }
  function plural(n, one, few, many) {
    var m = n % 100, d = n % 10;
    if (m > 10 && m < 20) return many;
    if (d === 1) return one;
    if (d >= 2 && d <= 4) return few;
    return many;
  }

  function renderAll(scroll) {
    renderList();
    renderThread(!!scroll);
    renderStatus();
    var u = totalUnread();
    document.title = (u ? '(' + u + ') ' : '') + 'Чат — MfiSerli';
    paintIcon();
    try { if (window.ChatPanel) window.ChatPanel(); } catch (e) {}
    if (st.me && el.accountBtn) {
      el.accountBtn.hidden = false;
      if (st.me.avatar) el.accountBtn.innerHTML = '<img src="' + esc(st.me.avatar) + '" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit">';
      else el.accountBtn.textContent = (st.me.displayName || local(st.me.alias) || 'M').trim()[0].toUpperCase();
      el.menuName.textContent = st.me.displayName || local(st.me.alias) || '—';
      el.menuAlias.textContent = (st.me.username ? '@' + st.me.username + ' · ' : '') + (st.me.alias || '');
    }
  }

  function open(convId) {
    if (!convId) return;
    st.active = convId;
    st.firstRender = true;
    st.threadSig = '';
    /* первое открытие бота — приветствие */
    if (isBot(convId) && !botStore().length) {
      var r0 = botReply('/start');
      botSave([{ id: 'bseed' + Date.now().toString(36), from: 'bot', text: r0.text, at: new Date().toISOString(), buttons: r0.buttons || null }]);
    }
    closeModal();
    renderAll(true);
    markRead(convId);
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

  /* ---------- стикеры ---------- */
  function stickerSrc(id) {
    var s = (st.stickers || []).filter(function (x) { return x.id === id; })[0];
    if (s) return s.src;
    return id && id.indexOf('/') > -1
      ? '/assets/img/stickers/packs/' + esc(id) + '.png'
      : '/assets/img/stickers/' + esc(id) + '.png';
  }
  function renderStickerGrid() {
    if (!el.stickerPanel) return;
    var pack = (st.packs || []).filter(function (p) { return p.id === st.activePack; })[0] || (st.packs || [])[0];
    if (!pack) { el.stickerPanel.innerHTML = '<div class="stk-empty">Стикерпаки не загрузились</div>'; return; }
    st.activePack = pack.id;
    var tabs = '<div class="stk-tabs">' + (st.packs || []).map(function (p) {
      var ic = p.items[0] ? p.items[0].src : '';
      return '<button type="button" class="stk-tab' + (p.id === pack.id ? ' on' : '') + '" data-pack="' + esc(p.id) + '" title="' + esc(p.name) + '">' +
        (ic ? '<img src="' + esc(ic) + '" alt="">' : esc(p.name.slice(0, 2))) + '</button>';
    }).join('') + '</div>';
    var grid = '<div class="stk-grid">' + pack.items.map(function (s) {
      return '<button type="button" data-sticker="' + esc(s.id) + '" title="Стикер"><img src="' + esc(s.src) + '" alt="" loading="lazy"></button>';
    }).join('') + '</div>';
    el.stickerPanel.innerHTML = tabs + grid;
  }
  async function loadStickers() {
    if (st.stickers && st.packs) return st.stickers;
    try {
      var d = await Auth.call('chat/stickers');
      if (d && d.ok) {
        st.packs = d.packs || [];
        st.stickers = d.stickers || [];
        if (st.packs.length) {
          st.stickers = [];
          st.packs.forEach(function (p) { p.items.forEach(function (i) { st.stickers.push(i); }); });
        }
      }
    } catch (e) { st.stickers = []; }
    if (!st.stickers) st.stickers = [];
    if (!st.packs || !st.packs.length) st.packs = [{ id: 'classic', name: 'Стикеры', items: st.stickers }];
    if (!st.activePack) st.activePack = st.packs[0].id;
    renderStickerGrid();
    return st.stickers;
  }

  /* ---------- новая беседа ---------- */
  function openModal() {
    if (!el.modal) return;
    el.modal.hidden = false;
    el.peerSearch.value = '';
    el.results = [];
    el.focusIdx = -1;
    el.peerResults.innerHTML = '<p class="muted">Введите минимум две буквы — покажем людей с таким адресом, ником или именем.</p>';
    setTimeout(function () { el.peerSearch.focus(); }, 30);
  }
  function closeModal() {
    if (el.modal) el.modal.hidden = true;
    if (el.createModal) el.createModal.hidden = true;
    if (el.catalogModal) el.catalogModal.hidden = true;
    if (el.convModal) el.convModal.hidden = true;
    if (el.profileModal) el.profileModal.hidden = true;
  }
  var searchTimer;
  function searchPeers() {
    var q = el.peerSearch.value.trim();
    clearTimeout(searchTimer);
    if (q.length < 2) { el.results = []; el.peerResults.innerHTML = '<p class="muted">Введите минимум две буквы — покажем людей с таким адресом, ником или именем.</p>'; return; }
    searchTimer = setTimeout(async function () {
      try {
        var d = await Auth.call('chat/users?q=' + encodeURIComponent(q));
        if (!d || !d.ok) { toast((d && d.error) || 'поиск не сработал', true); return; }
        el.results = d.users || [];
        el.focusIdx = -1;
        var html = el.results.map(function (u, i) {
          var extra = u.username ? '@' + esc(u.username) + ' · ' + esc(u.alias) : esc(u.alias);
          var online = u.presence && u.presence.online ? '<i class="dot-on" style="margin-right:4px"></i>' : '';
          return '<button type="button" class="person" data-id="' + esc(u.id) + '" data-i="' + i + '">' +
            '<span class="person-av">' + (u.avatar ? '<img src="' + esc(u.avatar) + '" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit">' : initial(nameOf(u))) + '</span>' +
            '<span class="person-main"><b>' + esc(nameOf(u)) + '</b><span>' + online + extra + '</span></span>' +
            '<span class="go">Написать →</span></button>';
        }).join('');
        if (!el.results.length) html = '<p class="muted">Никого не нашли. Проверьте адрес ящика или ник — он виден владельцу в MfiSerli ID.</p>';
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
    if (idx !== 'self') { var u = el.results[Number(idx)]; if (u) { st.peers[u.id] = u; if (u.presence) st.presence[u.id] = u.presence; } }
    open(id === st.me.id ? 'dm:' + st.me.id + '|' + st.me.id : 'dm:' + [st.me.id, id].sort().join('|'));
  }
  function focusResult(delta) {
    var items = el.peerResults.querySelectorAll('.person');
    if (!items.length) return;
    el.focusIdx = (el.focusIdx + delta + items.length) % items.length;
    Array.prototype.forEach.call(items, function (n, i) { n.classList.toggle('is-focus', i === el.focusIdx); });
    items[el.focusIdx].scrollIntoView({ block: 'nearest' });
  }

  /* ---------- создание группы / канала ---------- */
  function openCreate(kind) {
    st.createKind = kind;
    el.createModal.hidden = false;
    el.createTitle.textContent = kind === 'channel' ? 'Новый канал' : 'Новая группа';
    el.cTitle.value = '';
    el.cAbout.value = '';
    el.cUsername.value = '';
    el.cMembers.value = '';
    el.cPublic.checked = false;
    el.cPublicWrap.style.display = kind === 'channel' ? '' : 'none';
    el.cPublicNote.hidden = true;
    setTimeout(function () { el.cTitle.focus(); }, 30);
  }
  async function createGo() {
    var kind = st.createKind;
    var title = el.cTitle.value.trim();
    if (!title) { toast('Нужно название', true); el.cTitle.focus(); return; }
    var body = { kind: kind, title: title, about: el.cAbout.value.trim(), username: el.cUsername.value.trim(), members: el.cMembers.value.trim() };
    if (kind === 'channel') body.isPublic = !!el.cPublic.checked;
    el.createGo.disabled = true;
    try {
      var d = await Auth.call('chat/convs', { method: 'POST', body: body }).catch(function (e) { return { ok: false, error: e && e.message, status: e && e.status }; });
      if (!d || !d.ok) {
        toast((d && d.error) || 'не удалось создать', true);
        if (kind === 'channel' && body.isPublic) el.cPublicNote.hidden = false;
        if (d && d.status === 402) el.cPublicNote.classList.add('is-warn');
        return;
      }
      st.convs[d.conv.id] = d.conv;
      closeModal();
      toast(d.conv.kind === 'channel' ? 'Канал создан' : 'Группа создана');
      open(d.conv.id);
      sync(false);
    } catch (e) { toast('Нет связи', true); }
    finally { el.createGo.disabled = false; }
  }

  /* ---------- каталог ---------- */
  var catalogTimer;
  function openCatalog() {
    el.catalogModal.hidden = false;
    el.catalogSearch.value = '';
    el.catalogList.innerHTML = '<p class="muted">Загружаем…</p>';
    loadCatalog('');
    setTimeout(function () { el.catalogSearch.focus(); }, 30);
  }
  async function loadCatalog(q) {
    try {
      var d = await Auth.call('chat/public?q=' + encodeURIComponent(q || ''));
      if (!d || !d.ok) { el.catalogList.innerHTML = '<p class="muted">Каталог недоступен</p>'; return; }
      st.catalog = d.channels || [];
      if (!st.catalog.length) { el.catalogList.innerHTML = '<p class="muted">Публичных каналов пока нет. Их могут создавать владельцы подписки Pro.</p>'; return; }
      el.catalogList.innerHTML = st.catalog.map(function (c, i) {
        return '<div class="catalog-item" data-i="' + i + '">' +
          '<span class="ci-av">' + (c.avatar ? '<img src="' + esc(c.avatar) + '" alt="" style="width:100%;height:100%;object-fit:cover">' : initial(c.title)) + '</span>' +
          '<span class="ci-main"><b>' + esc(c.title) + '</b><span>' + (c.username ? '@' + esc(c.username) + ' · ' : '') + esc(c.about || (c.membersCount + ' подписчиков')) + '</span></span>' +
          (c.joined ? '<span class="btn btn-ghost btn-sm" style="pointer-events:none">Вы подписаны</span>' : '<button type="button" class="btn btn-primary btn-sm join-btn" data-id="' + esc(c.id) + '">Подписаться</button>') +
        '</div>';
      }).join('');
      Array.prototype.forEach.call(el.catalogList.querySelectorAll('.join-btn'), function (b) {
        b.addEventListener('click', async function () {
          b.disabled = true;
          try {
            var r = await Auth.call('chat/convs/' + b.getAttribute('data-id') + '/join', { method: 'POST', body: {} });
            if (!r || !r.ok) { toast((r && r.error) || 'не удалось подписаться', true); b.disabled = false; return; }
            st.convs[r.conv.id] = r.conv;
            closeModal();
            toast('Вы подписались');
            open(r.conv.id);
            sync(false);
          } catch (e) { toast('Нет связи', true); b.disabled = false; }
        });
      });
    } catch (e) { el.catalogList.innerHTML = '<p class="muted">Нет связи</p>'; }
  }

  /* ---------- о диалоге ---------- */
  async function openConvInfo() {
    if (!st.active) return;
    var convId = st.active;
    el.convModal.hidden = false;
    el.convBody.innerHTML = '<p class="muted">Загружаем…</p>';
    var info = convInfo({ id: convId, conv: st.convs[convId] || null });
    if (info.kind === 'dm') {
      var p = peerOf(info.peer), pr = st.presence[info.peer] || {};
      el.convBody.innerHTML =
        '<div class="ci-head"><span class="avatar">' + (info.avatar ? '<img src="' + esc(info.avatar) + '" alt="" style="width:100%;height:100%;object-fit:cover">' : initial(nameOf(p))) + '</span>' +
        '<div><b>' + esc(info.title) + '</b><span>' + (p.username ? '@' + esc(p.username) + ' · ' : '') + esc(p.alias || '') + '</span></div></div>' +
        '<div class="about">' + (info.isSelf ? 'Заметки видны только вам.' : (pr.online ? 'В сети сейчас.' : pr.lastSeenAt ? 'Был(а) в сети ' + esc(fmtSeen(pr.lastSeenAt)) + '.' : 'Давно не заходил(а).')) + '</div>' +
        (p.bio ? '<div class="about">О себе: ' + esc(p.bio) + '</div>' : '') +
        '<div class="conv-actions">' +
          (info.isSelf ? '' : '<button type="button" class="btn btn-primary btn-sm" id="ciProfile">Профиль</button>') +
          (info.isSelf ? '' : '<button type="button" class="btn btn-ghost btn-sm" id="ciArchive">' + (archivedFor(convId) ? 'Вернуть из архива' : 'В архив') + '</button>') +
          '<a class="btn btn-ghost btn-sm" href="/mail/?to=' + encodeURIComponent(p.alias || '') + '">Написать письмо</a>' +
        '</div>';
      var ab = $('ciArchive');
      if (ab) ab.addEventListener('click', function () { archiveToggle(convId, !archivedFor(convId)); });
      var cpr = $('ciProfile');
      if (cpr) cpr.addEventListener('click', function () { if (el.convModal) el.convModal.hidden = true; openUser(info.peer); });
      return;
    }
    /* группа/канал: подтягиваем свежие данные */
    var d = await Auth.call('chat/conv/' + convId).catch(function () { return null; });
    if (d && d.ok && d.conv) { st.convs[d.conv.id] = d.conv; info = d.conv; }
    var isAdmin = info.role === 'owner' || info.role === 'admin';
    var members = info.members || [];
    var inviteLink = info.inviteToken ? (location.origin + '/chat/?inv=' + info.inviteToken) : '';
    var membersHtml = members.slice(0, 60).map(function (id) {
      var u = peerOf(id);
      return '<div class="member-row"><span class="avatar">' + (u.avatar ? '<img src="' + esc(u.avatar) + '" alt="" style="width:100%;height:100%;object-fit:cover">' : initial(nameOf(u))) + '</span>' +
        '<span class="m-main">' + esc(nameOf(u)) + (u.username ? '<span>@' + esc(u.username) + '</span>' : '') + '</span>' +
        (id === info.ownerId ? '<span class="role-tag">владелец</span>' : (info.admins || []).indexOf(id) >= 0 ? '<span class="role-tag admin">админ</span>' : '') +
        '</div>';
    }).join('');
    el.convBody.innerHTML =
      '<div class="ci-head"><span class="avatar">' + (info.avatar ? '<img src="' + esc(info.avatar) + '" alt="" style="width:100%;height:100%;object-fit:cover">' : initial(info.title)) + '</span>' +
      '<div><b>' + esc(info.title) + '</b><span>' + (info.username ? '@' + esc(info.username) : (info.kind === 'channel' ? 'канал' : 'группа')) + (info.isPublic ? ' · публичный' : '') + '</span></div></div>' +
      (info.about ? '<div class="about">' + esc(info.about) + '</div>' : '') +
      (isAdmin ? '<div class="about-edit"><textarea id="ciAbout" rows="2" maxlength="300" placeholder="Описание беседы">' + esc(info.about || '') + '</textarea>' +
        '<div class="conv-actions"><label class="btn btn-ghost btn-sm">Аватар<input type="file" id="ciAvFile" accept="image/png,image/jpeg,image/webp" hidden></label>' +
        '<button type="button" class="btn btn-primary btn-sm" id="ciSaveAbout">Сохранить описание</button></div></div>' : '') +
      '<div class="about">' + (info.membersCount || members.length) + ' ' + (info.kind === 'channel' ? 'подписчиков' : 'участников') + (info.kind === 'channel' ? ' · писать могут только администраторы' : '') + '</div>' +
      (isAdmin && inviteLink ? '<div><div class="form-note" style="margin-bottom:6px">Ссылка-приглашение</div><div class="invite-box"><input id="ciInvite" value="' + esc(inviteLink) + '" readonly><button type="button" class="btn btn-ghost btn-sm" id="ciCopy">Копировать</button></div></div>' : '') +
      '<div class="conv-actions">' +
        '<button type="button" class="btn btn-ghost btn-sm" id="ciArchive">' + (archivedFor(convId) ? 'Вернуть из архива' : 'В архив') + '</button>' +
        (info.role !== 'owner' ? '<button type="button" class="btn btn-ghost btn-sm" id="ciLeave">Покинуть</button>' : '') +
      '</div>' +
      (members.length ? '<div><div class="form-note" style="margin-bottom:4px">Участники</div>' + membersHtml + '</div>' : '');
    var ab2 = $('ciArchive'); if (ab2) ab2.addEventListener('click', function () { archiveToggle(convId, !archivedFor(convId)); });
    var cp = $('ciCopy'); if (cp) cp.addEventListener('click', function () {
      var inp = $('ciInvite'); if (!inp) return;
      inp.select();
      if (navigator.clipboard) navigator.clipboard.writeText(inp.value).then(function () { toast('Ссылка скопирована'); }, function () { document.execCommand('copy'); toast('Ссылка скопирована'); });
      else { document.execCommand('copy'); toast('Ссылка скопирована'); }
    });
    var sa = $('ciSaveAbout'); if (sa) sa.addEventListener('click', async function () {
      var ta = $('ciAbout');
      var r = await Auth.call('chat/convs/' + convId + '/update', { method: 'POST', body: { about: ta ? ta.value.trim() : '' } }).catch(function () { return null; });
      if (r && r.ok) { if (st.convs[convId]) st.convs[convId].about = r.conv.about; toast('Описание сохранено'); }
      else toast((r && r.error) || 'не получилось', true);
    });
    var cf = $('ciAvFile'); if (cf) cf.addEventListener('change', async function () {
      var file = cf.files && cf.files[0];
      if (!file) return;
      if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 2 * 1024 * 1024) { toast('Нужен PNG или JPEG до 2 МБ', true); return; }
      var dataUrl = await new Promise(function (resolve, reject) {
        var fr = new FileReader(); fr.onload = function () { resolve(fr.result); }; fr.onerror = reject; fr.readAsDataURL(file);
      }).catch(function () { return null; });
      if (!dataUrl) return;
      var r = await Auth.call('chat/convs/' + convId + '/avatar', { method: 'POST', body: { data: dataUrl } }).catch(function (e) { return { ok: false, error: e && e.message }; });
      if (r && r.ok) {
        if (st.convs[convId]) st.convs[convId].avatar = r.avatar;
        renderAll(false);
        toast('Аватар обновлён');
      } else toast((r && r.error) || 'аватар не принят', true);
    });
    var lv = $('ciLeave'); if (lv) lv.addEventListener('click', async function () {
      var r = await Auth.call('chat/convs/' + convId + '/leave', { method: 'POST', body: {} }).catch(function () { return null; });
      if (!r || !r.ok) { toast((r && r.error) || 'не удалось выйти', true); return; }
      delete st.convs[convId];
      closeModal(); closeThread(); sync(false);
      toast('Вы покинули ' + (info.kind === 'channel' ? 'канал' : 'группу'));
    });
  }

  async function archiveToggle(convId, on) {
    try {
      var d = await Auth.call('chat/convs/' + convId + '/archive', { method: 'POST', body: { on: on } }).catch(function () { return null; });
      if (!d || !d.ok) { toast('Не удалось изменить архив', true); return; }
      if (st.convs[convId]) st.convs[convId].archived = on;
      closeModal();
      renderAll(false);
      toast(on ? 'В архиве' : 'Возвращено из архива');
    } catch (e) { toast('Нет связи', true); }
  }

  /* ---------- профиль: ник и аватар ---------- */
  function openProfile() {
    el.profileModal.hidden = false;
    el.nickInput.value = (st.me && st.me.username) || '';
    if (el.bioInput) el.bioInput.value = (st.me && st.me.bio) || '';
    el.avFile.value = '';
    st.avFileObj = null;
    paintProfileAvatar((st.me && st.me.avatar) || '');
    setTimeout(function () { el.nickInput.focus(); }, 30);
  }
  function paintProfileAvatar(url) {
    if (url) {
      el.profAv.src = url; el.profAv.hidden = false; el.profAvFallback.hidden = true;
    } else {
      el.profAv.hidden = true; el.profAvFallback.hidden = false;
      el.profAvFallback.textContent = ((st.me && (st.me.displayName || local(st.me.alias))) || 'M').trim()[0].toUpperCase();
    }
  }
  async function saveProfile() {
    var nick = el.nickInput.value.trim().toLowerCase();
    var cur = (st.me && st.me.username) || '';
    el.profileSave.disabled = true;
    try {
      if (st.avFileObj) {
        var dataUrl = await new Promise(function (resolve, reject) {
          var fr = new FileReader();
          fr.onload = function () { resolve(fr.result); };
          fr.onerror = function () { reject(new Error('не удалось прочитать файл')); };
          fr.readAsDataURL(st.avFileObj);
        }).catch(function (e) { toast(e.message, true); return null; });
        if (!dataUrl) { el.profileSave.disabled = false; return; }
        var up = await Auth.call('chat/avatar', { method: 'POST', body: { data: dataUrl } }).catch(function (e) { return { ok: false, error: e && e.message }; });
        if (!up || !up.ok) { toast((up && up.error) || 'аватар не принят', true); el.profileSave.disabled = false; return; }
        st.me.avatar = up.avatar;
      }
      if (nick && nick !== cur) {
        var d = await Auth.call('chat/username', { method: 'POST', body: { username: nick } }).catch(function (e) { return { ok: false, error: e && e.message }; });
        if (!d || !d.ok) { toast((d && d.error) || 'ник не сохранён', true); el.profileSave.disabled = false; return; }
        st.me.username = d.username;
      }
      if (el.bioInput) {
        var pb = await Auth.call('chat/profile', { method: 'POST', body: { bio: el.bioInput.value.trim() } }).catch(function (e) { return { ok: false, error: e && e.message }; });
        if (pb && pb.ok) st.me.bio = pb.bio;
      }
      closeModal();
      renderAll(false);
      toast('Профиль сохранён');
    } catch (e) { toast('Нет связи', true); }
    finally { el.profileSave.disabled = false; }
  }
  function pickAvatar(file) {
    if (!file) return;
    /* клиентская проверка — для подсказки; настоящая проверка на сервере */
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast('Нужен PNG или JPEG', true); return; }
    if (file.size > 2 * 1024 * 1024) { toast('Файл больше 2 МБ', true); return; }
    st.avFileObj = file;
    var url = URL.createObjectURL(file);
    paintProfileAvatar(url);
    toast('Готово — нажмите «Сохранить»');
  }

  /* ---------- события ---------- */
  function bind() {
    if (el.newBtn) el.newBtn.addEventListener('click', openModal);
    if (el.openNew2) el.openNew2.addEventListener('click', openModal);
    if (el.newClose) el.newClose.addEventListener('click', closeModal);
    if (el.createGroupBtn) el.createGroupBtn.addEventListener('click', function () { openCreate('group'); });
    if (el.createChannelBtn) el.createChannelBtn.addEventListener('click', function () { openCreate('channel'); });
    if (el.catalogBtn) el.catalogBtn.addEventListener('click', openCatalog);
    if (el.convInfoBtn) el.convInfoBtn.addEventListener('click', openConvInfo);
    if (el.createClose) el.createClose.addEventListener('click', closeModal);
    if (el.createCancel) el.createCancel.addEventListener('click', closeModal);
    if (el.createGo) el.createGo.addEventListener('click', createGo);
    if (el.cPublic) el.cPublic.addEventListener('change', function () { el.cPublicNote.hidden = !el.cPublic.checked; });
    if (el.catalogClose) el.catalogClose.addEventListener('click', closeModal);
    if (el.catalogSearch) el.catalogSearch.addEventListener('input', function () { clearTimeout(catalogTimer); catalogTimer = setTimeout(function () { loadCatalog(el.catalogSearch.value.trim()); }, 220); });
    if (el.convClose) el.convClose.addEventListener('click', closeModal);
    if (el.profileClose) el.profileClose.addEventListener('click', closeModal);
    if (el.profileCancel) el.profileCancel.addEventListener('click', closeModal);
    if (el.profileSave) el.profileSave.addEventListener('click', saveProfile);
    if (el.chatProfileBtn) el.chatProfileBtn.addEventListener('click', openProfile);
    if (el.avFile) el.avFile.addEventListener('change', function () { pickAvatar(el.avFile.files && el.avFile.files[0]); });
    [el.createModal, el.catalogModal, el.convModal, el.profileModal, el.modal].forEach(function (m) {
      if (m) m.addEventListener('click', function (e) { if (e.target === m) closeModal(); });
    });
    if (el.convTabs) el.convTabs.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-tab]'); if (!b) return;
      st.tab = b.getAttribute('data-tab');
      Array.prototype.forEach.call(el.convTabs.querySelectorAll('button'), function (x) { x.classList.toggle('is-on', x === b); });
      renderList();
    });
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
      el.emojiRow.innerHTML = EMOJI.map(function (x) {
        var n = EMOJI_ICON[x];
        return '<button type="button" data-e="' + x + '" title="' + x + '">' +
          (n ? '<img src="/assets/img/emoji/' + n + '.png" alt="' + x + '" draggable="false">' : x) +
          '</button>';
      }).join('');
      el.emojiBtn.addEventListener('click', function (e) { e.preventDefault(); el.emojiRow.hidden = !el.emojiRow.hidden; if (!el.emojiRow.hidden && el.stickerPanel) el.stickerPanel.hidden = true; });
      el.emojiRow.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { e.preventDefault(); insertEmoji(b.getAttribute('data-e')); } });
      document.addEventListener('click', function (e) { if (!el.emojiRow.hidden && !e.target.closest('.tc-emoji') && !e.target.closest('#emojiBtn')) el.emojiRow.hidden = true; });
    }
    if (el.stickerBtn && el.stickerPanel) {
      el.stickerBtn.addEventListener('click', async function (e) {
        e.preventDefault();
        await loadStickers();
        el.stickerPanel.hidden = !el.stickerPanel.hidden;
        if (!el.stickerPanel.hidden && el.emojiRow) el.emojiRow.hidden = true;
      });
      el.stickerPanel.addEventListener('click', function (e) {
        var t = e.target.closest('button[data-pack]');
        if (t) {
          e.preventDefault();
          st.activePack = t.getAttribute('data-pack');
          renderStickerGrid();
          return;
        }
        var b = e.target.closest('button[data-sticker]');
        if (b) { e.preventDefault(); sendSticker(b.getAttribute('data-sticker')); }
      });
      document.addEventListener('click', function (e) {
        /* composedPath: после перерисовки панели (выбор пака) цель уже отвязана от DOM,
           closest() по ней не работает — панель закрывалась сама */
        var path = e.composedPath ? e.composedPath() : [];
        if (!el.stickerPanel.hidden && path.indexOf(el.stickerPanel) < 0 && path.indexOf(el.stickerBtn) < 0) el.stickerPanel.hidden = true;
      });
    }
    /* спойлеры: клик или Enter раскрывает */
    el.msgs.addEventListener('click', function (e) {
      var sp = e.target.closest('.cf-spoiler'); if (sp) sp.classList.toggle('is-open');
    });
    el.msgs.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('cf-spoiler')) { e.preventDefault(); e.target.classList.toggle('is-open'); }
    });
    if (el.backBtn) el.backBtn.addEventListener('click', closeThread);
    if (el.callVoiceBtn) el.callVoiceBtn.addEventListener('click', function () { startCall(false); });
    if (el.callVideoBtn) el.callVideoBtn.addEventListener('click', function () { startCall(true); });
    if (el.callEndBtn) el.callEndBtn.addEventListener('click', function () { hangupLocal(false); });
    if (el.callMicBtn) el.callMicBtn.addEventListener('click', toggleMic);
    if (el.callCamBtn) el.callCamBtn.addEventListener('click', toggleCam);
    if (el.callAcceptBtn) el.callAcceptBtn.addEventListener('click', acceptIncoming);
    if (el.callDeclineBtn) el.callDeclineBtn.addEventListener('click', declineIncoming);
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
        if (el.createModal && !el.createModal.hidden) { closeModal(); return; }
        if (el.catalogModal && !el.catalogModal.hidden) { closeModal(); return; }
        if (el.convModal && !el.convModal.hidden) { closeModal(); return; }
        if (el.profileModal && !el.profileModal.hidden) { closeModal(); return; }
        if (el.callInModal && !el.callInModal.hidden) { declineIncoming(); return; }
        if (el.accountMenu && !el.accountMenu.hidden) { el.accountMenu.hidden = true; return; }
        if (typing) { e.target.blur(); return; }
        if (el.emojiRow && !el.emojiRow.hidden) { el.emojiRow.hidden = true; return; }
        if (el.stickerPanel && !el.stickerPanel.hidden) { el.stickerPanel.hidden = true; return; }
        if (st.active) closeThread();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); if (el.search) el.search.focus(); }
      else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openModal(); }
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(false); });
    window.addEventListener('focus', function () { sync(false); });
    window.addEventListener('online', function () { sync(false); });
  }

  /* ---------- ссылка-приглашение ?inv=TOKEN ---------- */
  async function handleInvite() {
    var m = /[?&]inv=([a-z0-9]+)/i.exec(location.search);
    if (!m) return;
    var token = m[1];
    if (!Auth.token()) return;
    try {
      var d = await Auth.call('chat/invite/' + token, { method: 'POST', body: {} }).catch(function () { return null; });
      if (d && d.ok) {
        st.convs[d.conv.id] = d.conv;
        history.replaceState(null, '', location.pathname);
        open(d.conv.id);
        toast('Вы присоединились к «' + d.conv.title + '»');
      }
    } catch (e) {}
  }

  /* ---------- Web Push уведомления ---------- */
  function urlBase64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var rawData = atob(base64);
    var outputArray = new Uint8Array(rawData.length);
    for (var i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
  }

  async function pushInit() {
    var btn = $('pushBtn');
    if (!btn) return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
    btn.hidden = false;

    /* отразить текущее состояние */
    try {
      var st = await Auth.call('push/status');
      if (st && st.enabled) btn.classList.add('is-on');
    } catch (e) {}

    btn.addEventListener('click', async function () {
      if (!Auth.token()) { location.href = '/login/'; return; }
      try {
        if (btn.classList.contains('is-on')) {
          /* выключить */
          var reg0 = await navigator.serviceWorker.getRegistration('/chat/sw.js');
          var sub0 = reg0 ? await reg0.pushManager.getSubscription() : null;
          if (sub0) {
            await Auth.call('push/unsubscribe', { method: 'POST', body: { endpoint: sub0.endpoint }, reloadOn401: false }).catch(function () {});
            await sub0.unsubscribe();
          }
          btn.classList.remove('is-on');
          return;
        }
        var perm = await Notification.requestPermission();
        if (perm !== 'granted') { btn.title = 'Уведомления запрещены в настройках браузера'; return; }
        var vk = await Auth.call('push/vapid');
        if (!vk || !vk.publicKey) return;
        var reg = await navigator.serviceWorker.register('/chat/sw.js');
        var sub = await reg.pushManager.getSubscription();
        if (!sub) {
          sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vk.publicKey) });
        }
        await Auth.call('push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
        btn.classList.add('is-on');
        btn.title = 'Уведомления включены — нажмите, чтобы выключить';
      } catch (e) {
        btn.title = 'Не удалось включить уведомления: ' + (e && e.message || e);
      }
    });
  }

  /* ---------- запуск ---------- */
  async function init() {
    bind();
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
    renderAll(false);
    await sync(true);
    loadStickers();
    await handleInvite();
    schedule();
    pushInit();
  }


  /* ---------- ответы и закрепления ---------- */
  function setReply(m) {
    st.replyTo = m.id;
    if (el.replyBar) {
      el.replyBar.hidden = false;
      if (el.replyName) el.replyName.textContent = m.from === st.me.id ? 'Вы' : nameOf(peerOf(m.from));
      if (el.replyText) el.replyText.innerHTML = em(esc(Fmt.plain(m.text || (m.sticker ? 'Стикер' : ''), 90)));
    }
    if (el.input) el.input.focus();
  }
  function clearReply() {
    st.replyTo = null;
    if (el.replyBar) el.replyBar.hidden = true;
  }
  if (el.replyCancel) el.replyCancel.addEventListener('click', clearReply);

  function renderPinBar() {
    if (!el.pinBar || !st.active) { if (el.pinBar) el.pinBar.hidden = true; return; }
    var ids = (st.pinned && st.pinned[st.active]) || [];
    var m = null;
    for (var i = ids.length - 1; i >= 0 && !m; i--) {
      m = st.msgs.filter(function (x) { return x.id === ids[i]; })[0] || null;
    }
    if (!m) { el.pinBar.hidden = true; return; }
    el.pinBar.hidden = false;
    el.pinBar.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 17v5M7 4h10l-1.5 7.5L18 14H6l2.5-2.5L7 4z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '<span class="pb-text"><b>' + esc(m.from === st.me.id ? 'Вы' : nameOf(peerOf(m.from))) + '</b><span>' + em(esc(Fmt.plain(m.text || (m.sticker ? 'Стикер' : ''), 90))) + '</span></span>' +
      '<button type="button" class="icon-btn" id="pinUnpin" title="Открепить" aria-label="Открепить"><svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></button>';
    el.pinBar.querySelector('#pinUnpin').addEventListener('click', async function () {
      try {
        var d = await Auth.call('chat/pin', { method: 'POST', body: { id: m.id, on: false } });
        if (d && d.ok) { st.pinned[st.active] = d.pinned; renderPinBar(); toast('Откреплено'); }
      } catch (e) { toast('Не получилось', true); }
    });
    el.pinBar.querySelector('.pb-text').addEventListener('click', function () {
      var target = el.msgs.querySelector('.msg[data-id="' + m.id + '"]');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  /* ---------- профиль пользователя (как в Telegram) ---------- */
  var umTarget = null;
  function openUser(uid) {
    var p = st.peers[uid];
    var me = st.me && uid === st.me.id;
    if (me) p = st.me;
    if (!p) return;
    umTarget = uid;
    if (el.umAv) {
      var av = p.avatar || (me ? (st.me && st.me.avatar) : '');
      if (av) { el.umAv.src = av; el.umAv.hidden = false; if (el.umAvFallback) el.umAvFallback.hidden = true; }
      else { el.umAv.hidden = true; if (el.umAvFallback) { el.umAvFallback.hidden = false; el.umAvFallback.textContent = ((p.displayName || local(p.alias) || 'M') + '').trim()[0].toUpperCase(); } }
    }
    if (el.umName) el.umName.textContent = p.displayName || local(p.alias) || 'Пользователь';
    if (el.umUser) el.umUser.textContent = p.username ? '@' + p.username : '';
    if (el.umAlias) el.umAlias.textContent = p.alias || '';
    var bio = p.bio || (me ? (st.me && st.me.bio) : '') || '';
    if (el.umBio) { el.umBio.textContent = bio; el.umBio.hidden = !bio; }
    if (el.umEdit) el.umEdit.hidden = !me;
    if (el.umMessage) el.umMessage.hidden = !!me;
    if (el.userModal) el.userModal.hidden = false;
    try { if (window.UserModalHook) window.UserModalHook(uid, p, st); } catch (e) {}
  }
  if (el.userModalClose) el.userModalClose.addEventListener('click', function () { if (el.userModal) el.userModal.hidden = true; });
  if (el.umEdit) el.umEdit.addEventListener('click', function () {
    if (el.userModal) el.userModal.hidden = true;
    openProfile();
  });
  if (el.umMessage) el.umMessage.addEventListener('click', function () {
    if (el.userModal) el.userModal.hidden = true;
    if (umTarget && st.me && umTarget !== st.me.id) open('dm:' + [st.me.id, umTarget].sort().join('|'));
  });

  /* клики по авторам и аватарам → профиль */
  if (el.msgs) el.msgs.addEventListener('click', function (e) {
    var a = e.target.closest('.author');
    if (a && a.getAttribute('data-uid')) { openUser(a.getAttribute('data-uid')); }
  });
  if (el.peerAv) el.peerAv.addEventListener('click', function () {
    if (!st.active) return;
    if (isDmId(st.active)) {
      var pid = dmPeer(st.active);
      if (pid && st.me && pid !== st.me.id) openUser(pid);
    }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* Экспорт для chat-ui.js (оболочка редизайна). Только чтение + open/send. */
  window.ChatAPI = {
    open: open,
    state: st,
    convInfo: function (id) { return convInfo({ id: id, conv: st.convs[id] || null }); },
    infoOfActive: function () { return st.active ? convInfo({ id: st.active, conv: st.convs[st.active] || null }) : null; },
    sendText: function (t) {
      if (!el.input || !st.active) return false;
      el.input.value = String(t || '');
      send();
      return true;
    },
    toast: toast,
    me: function () { return st.me; },
    renderList: renderList,
    openUser: openUser,
    close: function () { closeThread(); },
    refresh: function () { sync(false); },
    roleIn: function (id) {
      var c = st.convs[id];
      return c ? (c.role || '') : '';
    },
  };
})();

/* ——— MfiSerli Chat motion: toast, кнопка «вниз», скелетоны ——— */
(function () {
  'use strict';

  /* Toast-уведомления (мировой стандарт: снизу по центру, spring-въезд, авто-скрытие) */
  var wrap = null;
  function toast(msg) {
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'toast-wrap';
      wrap.setAttribute('aria-live', 'polite');
      document.body.appendChild(wrap);
    }
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(function () {
      t.classList.add('out');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 220);
    }, 2800);
  }
  window.chatToast = toast;

  window.addEventListener('offline', function () { toast('Нет соединения — сообщения отправятся позже'); });
  window.addEventListener('online', function () { toast('Соединение восстановлено'); });

  /* Кнопка «к новым сообщениям» для #msgs */
  function initDownBtn() {
    var msgs = document.getElementById('msgs');
    var host = document.getElementById('threadOpen') || document.getElementById('thread');
    if (!msgs || !host) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'th-down';
    btn.setAttribute('aria-label', 'К новым сообщениям');
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>';
    host.appendChild(btn);
    msgs.addEventListener('scroll', function () {
      var far = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight > 240;
      btn.classList.toggle('show', far);
    }, { passive: true });
    btn.addEventListener('click', function () {
      msgs.scrollTo({ top: msgs.scrollHeight, behavior: 'smooth' });
      btn.classList.remove('show');
    });
  }

  /* Скелетоны списка диалогов до первой отрисовки */
  function initSkeletons() {
    var list = document.getElementById('convList');
    if (!list || list.children.length) return;
    var html = '';
    for (var i = 0; i < 5; i++) {
      html += '<div class="skel-conv"><div class="skel skel-av"></div><div class="skel-lines">' +
              '<div class="skel skel-l1"></div><div class="skel skel-l2"></div></div></div>';
    }
    list.innerHTML = html;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { initDownBtn(); initSkeletons(); });
  } else {
    initDownBtn(); initSkeletons();
  }
})();
