/* ==========================================================================
   MfiMail — логика почты v4 (концепт «Почта нового поколения»)
   Работает через Auth.call (адрес API определяет auth.js).

   Папки: Входящие / Отправленные / Черновики / Корзина / Спам + метки.
   • «Написать письмо» видят только owner/admin/support/ehot.ehotbi4 (сервер тоже проверяет)
   • удаление — перенос в Корзину; восстановление возвращает письмо во «Входящие»
   • корзина и спам — локальные персоны (сервер удаляет только по «удалить навсегда»)
   • метки, звёзды, черновики, отправленные — localStorage
   • чтение HTML в изолированном iframe; коды подтверждения копируются кнопкой
   • клавиатура: J/K, Enter, Esc, R, C, /, Ctrl+K, S
   ========================================================================== */
(function () {
  'use strict';

  var LS_PREFS = 'mfimail.prefs';
  var LS_SEEN = 'mfimail.seen';
  var LS_STARS = 'mfimail.stars';
  var LS_FOLDERS = 'mfimail.folders';
  var LS_LABELS = 'mfimail.labels';
  var LS_CUSTOM = 'mfimail.customLabels';
  var LS_SENT = 'mfimail.sent';
  var LS_DRAFTS = 'mfimail.drafts';
  var LS_WELCOME = 'mfimail.welcomeAt';
  var LS_WELCOME_GONE = 'mfimail.welcomeGone';

  var DEFAULT_PREFS = { poll: 8, body: 'html', notify: true, badge: true, sort: 'new', view: 'list' };
  var QUOTA = 64 * 1024 * 1024;
  var ICON_SRC = '/assets/img/favicon.svg';
  var ICON_BADGE = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="14" fill="#0c0709"/>' +
    '<path d="M13 45V17l17 20 17-20v28" fill="none" stroke="#ff5a24" stroke-width="5.2" stroke-linejoin="round"/>' +
    '<circle cx="52" cy="12" r="9" fill="#ff8a3d" stroke="#0c0709" stroke-width="3"/></svg>');

  var DEFAULT_LABELS = [
    { key: 'work', name: 'Работа', color: '#ff4b3e' },
    { key: 'study', name: 'Учёба', color: '#ff8a3d' },
    { key: 'personal', name: 'Личное', color: '#a855f7' },
    { key: 'games', name: 'Игры', color: '#2f9bff' },
    { key: 'other', name: 'Другое', color: '#2fbf6f' },
  ];
  var CUSTOM_COLORS = ['#2fbf6f', '#f5b301', '#e040fb', '#00c2d1', '#ff6fa5', '#7c8cf8'];

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function lsGet(k, def) {
    try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? def : v; } catch (e) { return def; }
  }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function plural(n, one, few, many) { var m = n % 100, k = n % 10; if (m > 10 && m < 20) return many; if (k === 1) return one; if (k >= 2 && k <= 4) return few; return many; }
  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }

  function fmtRowTime(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    var now = new Date();
    var hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    if (sameDay(d, now)) return hm;
    if (sameDay(d, new Date(now.getTime() - 864e5))) return 'Вчера, ' + hm;
    var age = now - d;
    if (age < 7 * 864e5) {
      var wd = d.toLocaleDateString('ru-RU', { weekday: 'short' });
      var md = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
      return wd + ', ' + md;
    }
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '');
  }
  function fmtFull(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    return d.toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function fmtSize(n) {
    if (!n) return '0 Б';
    if (n < 1024) return n + ' Б';
    if (n < 1048576) return (n / 1024).toFixed(1).replace('.0', '') + ' КБ';
    return (n / 1048576).toFixed(1).replace('.', ',') + ' МБ';
  }
  function fromOf(src) {
    var f = src;
    if (typeof f === 'string') return { name: '', address: f };
    if (Array.isArray(f)) f = f[0];
    if (f && f.value && Array.isArray(f.value)) f = f.value[0];
    if (!f || typeof f !== 'object') return { name: '', address: '' };
    return { name: f.name || '', address: f.address || '' };
  }
  function toList(t) {
    return (Array.isArray(t) ? t : []).map(function (x) { return typeof x === 'string' ? x : (x && x.address) || ''; }).filter(Boolean);
  }
  function isOfficial(f) {
    var addr = String(f.address || '').toLowerCase();
    var name = String(f.name || '');
    if (/^mfiserli/i.test(name) || /^mfimail/i.test(name)) return true;
    var m = /^([^@]+)@(.+)$/.exec(addr);
    if (!m) return false;
    var officialLocals = ['no-reply', 'noreply', 'team', 'updates', 'support', 'admin', 'owner', 'info', 'mail', 'security'];
    return officialLocals.indexOf(m[1]) >= 0 && /(^|\.)(mfiserli|mfimail)\.de5\.net$/.test(m[2]);
  }

  /* ---------- состояние ---------- */
  var prefs = Object.assign({}, DEFAULT_PREFS, lsGet(LS_PREFS, {}));
  function savePrefs() { lsSet(LS_PREFS, prefs); }

  var state = {
    me: null,
    address: '',
    canSend: false,
    serverCanSend: null,
    messages: [],        /* серверные мета-письма */
    full: {},            /* кэш полных писем по id */
    folder: 'inbox',
    query: '',
    openId: null,
    current: null,
    cursor: -1,
    sel: {},             /* id -> 1 выбранные */
    loaded: false,
    bytes: 0,
    timer: null,
    seen: lsGet(LS_SEEN, []),
    stars: lsGet(LS_STARS, []),
    folders: lsGet(LS_FOLDERS, {}),
    labels: lsGet(LS_LABELS, {}),
    custom: lsGet(LS_CUSTOM, []),
    sent: lsGet(LS_SENT, []),
    drafts: lsGet(LS_DRAFTS, []),
  };
  function saveSeen() { lsSet(LS_SEEN, state.seen.slice(-800)); }
  function markSeen(id) { if (state.seen.indexOf(id) < 0) { state.seen.push(id); saveSeen(); } }
  function isUnread(m) {
    if (m.local) return false;
    return state.seen.indexOf(m.id) < 0 && !m.seen;
  }

  var el = {
    compose: $('composeBtn'), folderNav: $('folderNav'), labelList: $('labelList'),
    cntInbox: $('cntInbox'), cntSent: $('cntSent'), cntDrafts: $('cntDrafts'), cntTrash: $('cntTrash'), cntSpam: $('cntSpam'),
    storUsed: $('storUsed'), storQuota: $('storQuota'), storBar: $('storBar'),
    search: $('searchInput'), accountBtn: $('accountBtn'), accountMenu: $('accountMenu'),
    accAvatar: $('accAvatar'), accAddr: $('accAddr'),
    settingsBtn: $('settingsBtn'), settingsOverlay: $('settingsOverlay'), settingsClose: $('settingsClose'),
    logout: $('logoutBtn'),
    list: $('msgList'), empty: $('emptyState'), emptyTitle: $('emptyTitle'), emptyText: $('emptyText'),
    selAll: $('selAll'), selCount: $('selCount'),
    refresh: $('refreshBtn'), tbDelete: $('tbDelete'), tbFolder: $('tbFolder'), tbTag: $('tbTag'), tbMore: $('tbMore'),
    sortBtn: $('sortBtn'), sortLabel: $('sortLabel'), viewList: $('viewList'), viewGrid: $('viewGrid'),
    readerEmpty: $('readerEmpty'), readerOpen: $('readerOpen'),
    rSubject: $('readerSubject'), rFromName: $('readerFromName'), rFromAddr: $('readerFromAddr'),
    rBadge: $('readerBadge'), rTo: $('readerTo'), rDate: $('readerDate'), rSize: $('readerSize'),
    rAv: $('readerAvatar'), rBody: $('readerBody'), rCode: $('readerCode'), rAtt: $('readerAtt'),
    rDel: $('readerDelete'), rSpam: $('readerSpam'), rPos: $('readerPos'),
    btnReply: $('btnReply'), btnForward: $('btnForward'), btnMore: $('btnMore'),
    composeOverlay: $('composeOverlay'), composeTitle: $('composeTitle'), composeClose: $('composeClose'),
    cmTo: $('cmTo'), cmSubject: $('cmSubject'), cmText: $('cmText'), cmDraft: $('cmDraft'), cmSend: $('cmSend'), cmNote: $('cmNote'),
    cmFrom: $('cmFrom'), cmFromWrap: $('cmFromWrap'),
    pop: $('popMenu'), toast: $('toast'),
  };

  /* ---------- тост ---------- */
  var toastTimer;
  function toast(text, isError) {
    if (!el.toast) return;
    el.toast.textContent = text;
    el.toast.classList.toggle('is-error', !!isError);
    el.toast.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove('is-on'); }, 2800);
  }

  /* ---------- favicon с счётчиком ---------- */
  var iconLink = null;
  function paintIcon(unread) {
    if (!prefs.badge) return;
    if (!iconLink) {
      var links = document.querySelectorAll('link[rel="icon"]');
      for (var i = 0; i < links.length; i++) if (/svg/.test(links[i].type)) { iconLink = links[i]; break; }
    }
    if (iconLink) iconLink.href = unread > 0 ? ICON_BADGE : ICON_SRC;
  }

  /* ================= письмо-приветствие (локальное) ================= */
  function firstName() {
    var n = state.me && (state.me.name || state.me.login) || '';
    return String(n).trim().split(/\s+/)[0] || 'друг';
  }
  function welcomeLetter() {
    if (lsGet(LS_WELCOME_GONE, false)) return null;
    var at = lsGet(LS_WELCOME, null) || new Date().toISOString();
    lsSet(LS_WELCOME, at);
    var hero = location.origin + '/assets/img/mail-hero.jpg';
    var mark = location.origin + '/assets/img/logo-mark.png';
    var html =
      '<div style="background:#140b0d;color:#f4ede9;font-family:Manrope,Arial,sans-serif;padding:28px;max-width:640px;margin:0 auto">' +
      '<div style="border-radius:16px;overflow:hidden;position:relative;background:#c81a08 url(\'' + hero + '\') center/cover no-repeat;text-align:center;padding:52px 24px">' +
      '<div style="position:relative">' +
      '<div style="width:72px;height:72px;margin:0 auto 14px;background:#fff;border-radius:18px;display:flex;align-items:center;justify-content:center">' +
      '<img src="' + mark + '" width="54" height="54" alt="">' +
      '</div>' +
      '<div style="font-size:36px;font-weight:800;letter-spacing:-0.5px;color:#fff">MfiMail</div>' +
      '<div style="font-size:15px;opacity:0.92;margin-top:6px;color:#fff">Почта нового поколения</div>' +
      '</div></div>' +
      '<h2 style="margin:26px 0 12px;font-size:24px">Привет, ' + esc(firstName()) + '!</h2>' +
      '<p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:#cfc2bc">Спасибо, что выбрали MfiMail — нашу современную почтовую платформу с максимальной скоростью, безопасностью и стильным дизайном.</p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:15px">' +
      '<tr><td style="padding:9px 0;width:38px"><svg viewBox="0 0 24 24" width="24" height="24"><path d="M13 2.5L5 13.5h5.5L10 21.5l8.5-11.5H13z" fill="#ff5a24"/></svg></td><td style="color:#e8ddd8">Мгновенная доставка писем</td></tr>' +
      '<tr><td style="padding:9px 0"><svg viewBox="0 0 24 24" width="24" height="24"><path d="M12 2.5l7.5 3v6c0 5-3.2 8.4-7.5 10-4.3-1.6-7.5-5-7.5-10v-6z" fill="#ff8a3d"/></svg></td><td style="color:#e8ddd8">Высокая безопасность</td></tr>' +
      '<tr><td style="padding:9px 0"><svg viewBox="0 0 24 24" width="24" height="24"><path d="M12 21l-9-9 3-8h12l3 8z" fill="#ffb224"/></svg></td><td style="color:#e8ddd8">Больше возможностей</td></tr>' +
      '</table>' +
      '<a href="https://mfiserli.de5.net/" target="_blank" rel="noopener" style="display:inline-block;margin:22px 0 6px;background:linear-gradient(135deg,#ff7a35,#ff4d1c 70%,#ec3b13);color:#fff;text-decoration:none;font-weight:800;font-size:15px;padding:14px 26px;border-radius:12px">Начать пользоваться →</a>' +
      '<p style="margin:22px 0 0;font-size:14px;color:#b3a29b">С уважением,<br>Команда MfiSerli <svg viewBox="0 0 24 24" width="15" height="15" style="display:inline;vertical-align:-2px"><path d="M12 21s-8-5.2-8-10.4C4 7.4 6.3 5.5 8.8 5.5c1.5 0 2.7.7 3.2 1.7.5-1 1.7-1.7 3.2-1.7 2.5 0 4.8 1.9 4.8 5.1C20 15.8 12 21 12 21z" fill="#ff4b3e"/></svg></p>' +
      '</div>';
    return {
      id: 'welcome', local: true, from: { name: 'MfiSerli Team', address: 'no-reply@mfiserli.de5.net' },
      to: [{ address: state.address || '—' }], subject: 'Добро пожаловать в MfiMail!',
      intro: 'Спасибо, что выбрали MfiMail — нашу современную почтовую платформу…',
      text: 'Привет, ' + firstName() + '! Спасибо, что выбрали MfiMail — нашу современную почтовую платформу с максимальной скоростью, безопасностью и стильным дизайном.',
      html: html, createdAt: at, size: 245 * 1024, hasAttachments: false,
    };
  }

  /* ================= сборка видимого списка ================= */
  function allItems() {
    var items = state.messages.map(function (m) {
      var f = state.folders[m.id];
      return Object.assign({}, m, { _folder: f === 'trash' || f === 'spam' ? f : 'inbox' });
    });
    var w = welcomeLetter();
    if (w) {
      var wf = state.folders[w.id];
      w._folder = (wf === 'trash' || wf === 'spam') ? wf : 'inbox';
      items.push(w);
    }
    return items;
  }

  function itemsForView() {
    var items;
    if (state.folder === 'sent') {
      items = state.sent.map(function (m) { return Object.assign({}, m, { _folder: 'sent' }); });
    } else if (state.folder === 'drafts') {
      items = state.drafts.map(function (m) { return Object.assign({}, m, { _folder: 'drafts' }); });
    } else if (state.folder === 'trash' || state.folder === 'spam') {
      items = allItems().filter(function (m) { return m._folder === state.folder; });
    } else if (state.folder.indexOf('label:') === 0) {
      var key = state.folder.slice(6);
      items = allItems().filter(function (m) { return m._folder === 'inbox' && state.labels[m.id] === key; });
    } else {
      items = allItems().filter(function (m) { return m._folder === 'inbox'; });
    }

    var q = state.query.trim().toLowerCase();
    if (q) {
      items = items.filter(function (m) {
        var f = fromOf(m.from);
        return (f.name + ' ' + f.address + ' ' + m.subject + ' ' + (m.intro || '') + ' ' + (m.text || '')).toLowerCase().indexOf(q) >= 0;
      });
    }

    var sort = prefs.sort;
    items.sort(function (a, b) {
      var ta = new Date(a.createdAt || 0).getTime(), tb = new Date(b.createdAt || 0).getTime();
      if (sort === 'old') return ta - tb;
      if (sort === 'size') return (b.size || 0) - (a.size || 0);
      return tb - ta;
    });
    return items;
  }

  /* ================= рендер: боковая панель ================= */
  function labelDefs() { return DEFAULT_LABELS.concat(state.custom); }

  function renderSide() {
    var items = allItems().filter(function (m) { return m._folder === 'inbox'; });
    var unread = items.filter(isUnread).length;
    if (el.cntInbox) el.cntInbox.textContent = unread ? String(unread) : (items.length ? String(items.length) : '');
    if (el.cntSent) el.cntSent.textContent = state.sent.length ? String(state.sent.length) : '';
    if (el.cntDrafts) el.cntDrafts.textContent = state.drafts.length ? String(state.drafts.length) : '';
    var trash = allItems().filter(function (m) { return m._folder === 'trash'; }).length;
    var spam = allItems().filter(function (m) { return m._folder === 'spam'; }).length;
    if (el.cntTrash) el.cntTrash.textContent = trash ? String(trash) : '';
    if (el.cntSpam) el.cntSpam.textContent = spam ? String(spam) : '';

    if (el.labelList) {
      el.labelList.innerHTML = labelDefs().map(function (l) {
        var n = allItems().filter(function (m) { return m._folder === 'inbox' && state.labels[m.id] === l.key; }).length;
        return '<button class="ml-l' + (state.folder === 'label:' + l.key ? ' is-active' : '') + '" type="button" data-label="' + esc(l.key) + '">' +
          '<span class="dot" style="background:' + esc(l.color) + '"></span>' +
          '<span class="lbl">' + esc(l.name) + '</span>' +
          '<span class="num">' + (n || '') + '</span></button>';
      }).join('');
      Array.prototype.forEach.call(el.labelList.querySelectorAll('.ml-l'), function (b) {
        b.addEventListener('click', function () {
          var k = b.getAttribute('data-label');
          setFolder(state.folder === 'label:' + k ? 'inbox' : 'label:' + k);
        });
      });
    }

    /* хранилище */
    var localBytes = state.sent.concat(state.drafts).reduce(function (s, m) { return s + (m.size || 0); }, 0);
    var used = (state.bytes || 0) + localBytes;
    if (el.storUsed) el.storUsed.textContent = fmtSize(used);
    if (el.storQuota) el.storQuota.textContent = '64 МБ';
    if (el.storBar) el.storBar.style.width = Math.max(1, Math.min(100, Math.round(used / QUOTA * 100))) + '%';
  }

  /* ================= рендер: список ================= */
  function avatarStyle(f) {
    var s = String(f.name || f.address || '?');
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    var pal = [
      ['#ff7a35', '#ec3b13'], ['#f5533d', '#b21f12'], ['#ff9d4d', '#e2621b'],
      ['#e0407e', '#a11d55'], ['#8a5cf6', '#5b2fc9'], ['#2f9bff', '#1c63c9'],
      ['#20b486', '#117a58'], ['#f5a01c', '#c96f05'],
    ];
    var c = pal[h % pal.length];
    return 'background:linear-gradient(135deg,' + c[0] + ',' + c[1] + ')';
  }
  function initial(f) {
    var s = String(f.name || f.address || '?').trim();
    var m = s.match(/[a-zа-яё0-9]/i);
    return m ? m[0].toUpperCase() : '?';
  }
  var VBADGE = '<svg class="ml-vbadge" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#2f9bff"/><path d="M7.5 12.2l3 3 6-6.4" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var STAR = '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';

  function renderList() {
    renderSide();
    if (!el.list) return;
    var items = itemsForView();
    el.list.classList.toggle('is-grid', prefs.view === 'grid');

    if (!state.loaded) {
      var sk = '';
      for (var i = 0; i < 5; i++) {
        sk += '<div class="ml-skel"><span class="sk sk-dot"></span><span class="sk-main"><span class="sk" style="width:' + (38 + (i * 13) % 30) + '%"></span><span class="sk" style="width:' + (70 + (i * 7) % 25) + '%"></span></span></div>';
      }
      el.list.innerHTML = sk;
      return;
    }

    if (!items.length) {
      el.list.innerHTML = '';
      if (el.empty) {
        el.empty.hidden = false;
        var t = el.emptyTitle, p = el.emptyText;
        if (state.query) { t.textContent = 'Ничего не найдено'; p.textContent = 'Попробуйте другой запрос: поиск идёт по отправителю, теме и тексту.'; }
        else if (state.folder === 'sent') { t.textContent = 'Отправленных пока нет'; p.textContent = 'Письма, которые вы отправите, появятся здесь.'; }
        else if (state.folder === 'drafts') { t.textContent = 'Черновиков нет'; p.textContent = 'Незаконченные письма сохраняются сюда автоматически.'; }
        else if (state.folder === 'trash') { t.textContent = 'Корзина пуста'; p.textContent = 'Удалённые письма попадают сюда. Оттуда их можно восстановить.'; }
        else if (state.folder === 'spam') { t.textContent = 'Спама нет'; p.textContent = 'Подозрительные письма можно перемещать сюда вручную.'; }
        else if (state.folder.indexOf('label:') === 0) { t.textContent = 'С этой меткой писем нет'; p.textContent = 'Назначайте метки через кнопку «Метка» в панели над списком.'; }
        else { t.textContent = 'Входящих пока нет'; p.textContent = 'Новые письма появляются здесь сами. Адрес можно указать при регистрации на любом сервисе.'; }
        el.list.appendChild(el.empty);
      }
      return;
    }
    if (el.empty) el.empty.hidden = true;

    var html = '';
    items.forEach(function (m, i) {
      var f = fromOf(m.from);
      var unread = isUnread(m);
      var open = state.openId === m.id;
      var starred = state.stars.indexOf(m.id) >= 0;
      var fromName = m._folder === 'drafts' ? ('Черновик: ' + (m.subject || '(без темы)')) : (f.name || f.address || 'неизвестный отправитель');
      if (m._folder === 'sent') fromName = 'Кому: ' + toList(m.to).join(', ');
      html += '<button type="button" class="ml-msg' + (unread ? ' is-unread' : '') + (open ? ' is-open' : '') + (i === state.cursor ? ' is-cursor' : '') + '" data-id="' + esc(m.id) + '" data-i="' + i + '">' +
        '<span class="ml-msg-unread-dot"></span>' +
        '<span class="ml-av" style="' + (m._folder === 'drafts' ? 'background:linear-gradient(135deg,#6b7280,#4b5563)' : avatarStyle(f)) + '">' + (m._folder === 'drafts' ? 'D' : esc(initial(f))) + '</span>' +
        '<span class="ml-msg-top">' +
          '<span class="ml-msg-name">' + esc(fromName) + '</span>' +
          (!m._folder || m._folder === 'inbox' || m._folder === 'trash' || m._folder === 'spam' ? (isOfficial(f) ? VBADGE : '') : '') +
        '</span>' +
        '<span class="ml-msg-time">' + esc(m._folder === 'drafts' ? 'черновик' : fmtRowTime(m.createdAt)) + '</span>' +
        '<span class="ml-msg-sub"><span class="t">' + esc(m.subject || '(без темы)') + '</span>' +
          (m._folder === 'drafts'
            ? '<span class="star" data-act="edit-draft" title="Редактировать">' + STAR + '</span>'
            : '<span class="star' + (starred ? ' on' : '') + '" data-act="star" title="В избранное">' + STAR + '</span>') +
        '</span>' +
        (m.intro ? '<span class="ml-msg-intro">' + esc(m.intro) + '</span>' : '') +
      '</button>';
    });
    el.list.innerHTML = html;

    Array.prototype.forEach.call(el.list.querySelectorAll('.ml-msg'), function (b) {
      b.addEventListener('click', function (ev) {
        var act = ev.target.closest ? ev.target.closest('[data-act]') : null;
        if (act) {
          ev.stopPropagation();
          var id = b.getAttribute('data-id');
          if (act.getAttribute('data-act') === 'star') toggleStar(id);
          if (act.getAttribute('data-act') === 'edit-draft') editDraft(id);
          return;
        }
        openMessage(b.getAttribute('data-id'));
      });
    });
    paintNav();
  }

  function paintCounters() {
    var unread = allItems().filter(function (m) { return m._folder === 'inbox' && isUnread(m); }).length;
    document.title = (unread ? '(' + unread + ') ' : '') + 'Почта — MfiMail';
    paintIcon(unread);
    if (el.selCount) {
      var n = Object.keys(state.sel).length;
      el.selCount.textContent = n ? n + ' ' + plural(n, 'выбрано', 'выбрано', 'выбрано') : '';
      if (el.selAll) el.selAll.checked = false;
    }
  }

  function toggleStar(id) {
    var i = state.stars.indexOf(id);
    if (i >= 0) state.stars.splice(i, 1); else state.stars.push(id);
    lsSet(LS_STARS, state.stars.slice(-500));
    renderList();
  }

  function setFolder(f) {
    state.folder = f;
    state.sel = {};
    state.cursor = -1;
    if (el.folderNav) {
      Array.prototype.forEach.call(el.folderNav.querySelectorAll('.ml-f'), function (b) {
        b.classList.toggle('is-active', b.getAttribute('data-folder') === f);
      });
    }
    closeReader();
    renderList();
    paintCounters();
  }

  /* ================= загрузка ================= */
  async function loadMessages(silent) {
    try {
      var d = await Auth.call('me/mail');
      var prevIds = {};
      state.messages.forEach(function (m) { prevIds[m.id] = 1; });
      state.messages = (d.messages || []).map(function (m) {
        return {
          id: m.id, from: m.from || {}, to: m.to || [], subject: m.subject || '',
          intro: m.intro || '', seen: !!m.seen, createdAt: m.createdAt,
          hasAttachments: !!m.hasAttachments, size: m.size || 0,
        };
      });
      if (d.address) setAddress(d.address);
      if (typeof d.canSend === 'boolean') state.serverCanSend = d.canSend;
      state.loaded = true;
      renderList();
      paintCounters();

      var fresh = state.messages.filter(function (m) { return !prevIds[m.id]; });
      if (fresh.length && Object.keys(prevIds).length > 0 && prefs.notify) {
        var top = fresh[0], f = fromOf(top.from);
        toast('Новое письмо: ' + (f.name || f.address || '') + ' — ' + (top.subject || '(без темы)'));
      }
      if (state.openId && state.openId !== 'welcome' && !state.messages.some(function (m) { return m.id === state.openId; }) && !state.sent.some(function (m) { return m.id === state.openId; })) closeReader();
      if (!silent && !fresh.length) toast('Новых писем нет');
    } catch (e) {
      state.loaded = true;
      renderList();
      if (!silent) toast(e.message || 'не удалось загрузить письма', true);
    }
  }

  async function loadStats() {
    try {
      var d = await Auth.call('me/mail/stats');
      if (d && typeof d.bytes === 'number') state.bytes = d.bytes;
      if (d && typeof d.canSend === 'boolean') state.serverCanSend = d.canSend;
      renderSide();
    } catch (e) {}
  }

  function setAddress(addr) {
    state.address = addr || state.address;
    if (el.accAddr) el.accAddr.textContent = state.address || '—';
    var setAddress = $('setAddress');
    if (setAddress) setAddress.textContent = state.address || '—';
    updateCanSend();
  }

  function updateCanSend() {
    var role = state.me && state.me.role;
    var local = String(state.address || '').split('@')[0].toLowerCase();
    var allowed = role === 'owner' || role === 'admin' ||
      ['support', 'admin', 'owner', 'ehot.ehotbi4'].indexOf(local) >= 0;
    if (typeof state.serverCanSend === 'boolean') allowed = state.serverCanSend;
    state.canSend = allowed;
    if (el.compose) el.compose.hidden = !allowed;
    if (el.btnReply) el.btnReply.hidden = !allowed;
    if (el.btnForward) el.btnForward.hidden = !allowed;
  }

  /* ================= чтение ================= */
  /* коды подтверждения: 4–8 цифр, не часть более длинного числа */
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

  /* ---------- тёмная тема для HTML-писем ---------- */
  var NAMED = { white: [255, 255, 255], black: [0, 0, 0], silver: [192, 192, 192], gray: [128, 128, 128], grey: [128, 128, 128], darkgray: [169, 169, 169], darkgrey: [169, 169, 169], lightgray: [211, 211, 211], lightgrey: [211, 211, 211], dimgray: [105, 105, 105], dimgrey: [105, 105, 105], red: [255, 0, 0], darkred: [139, 0, 0], maroon: [128, 0, 0], blue: [0, 0, 255], navy: [0, 0, 128], darkblue: [0, 0, 139], green: [0, 128, 0], darkgreen: [0, 100, 0], lime: [0, 255, 0], teal: [0, 128, 128], orange: [255, 165, 0], darkorange: [255, 140, 0], purple: [128, 0, 128], indigo: [75, 0, 130], violet: [238, 130, 238], magenta: [255, 0, 255], fuchsia: [255, 0, 255], yellow: [255, 255, 0], gold: [255, 215, 0], cyan: [0, 255, 255], aqua: [0, 255, 255], brown: [165, 42, 42], ivory: [255, 255, 240], snow: [255, 250, 250], beige: [245, 245, 220], salmon: [250, 128, 114], tomato: [255, 99, 71], coral: [255, 127, 80], crimson: [220, 20, 60], gold2: [255, 215, 0], whitesmoke: [245, 245, 245], gainsboro: [220, 220, 220], lavender: [230, 230, 250], skyblue: [135, 206, 235], steelblue: [70, 130, 180], royalblue: [65, 105, 225], slategray: [112, 128, 144], slategrey: [112, 128, 144], lightsteelblue: [176, 196, 222], turquoise: [64, 224, 208], seagreen: [46, 139, 87], mediumseagreen: [60, 179, 113], limegreen: [50, 205, 50], forestgreen: [34, 139, 34], chocolate: [210, 105, 30], peru: [205, 133, 63], goldenrod: [218, 165, 32], darkgoldenrod: [184, 134, 11], khaki: [240, 230, 140], tan: [210, 180, 140], firebrick: [178, 34, 34], indianred: [205, 92, 92], rosybrown: [188, 143, 143], plum: [221, 160, 221], orchid: [218, 112, 214], hotpink: [255, 105, 180], deeppink: [255, 20, 147], pink: [255, 192, 203], lightpink: [255, 182, 193], thistle: [216, 191, 216], wheat: [245, 222, 179], moccasin: [255, 228, 181], navajowhite: [255, 222, 173], peachpuff: [255, 218, 185], mistyrose: [255, 228, 225], linen: [250, 240, 230], seashell: [255, 245, 238], cornsilk: [255, 248, 220], lemonchiffon: [255, 250, 205], lightyellow: [255, 255, 224], lightgoldenrodyellow: [250, 250, 210], palegoldenrod: [238, 232, 170], olivedrab: [107, 142, 35], olive: [128, 128, 0], darkolivegreen: [85, 107, 47], yellowgreen: [154, 205, 50], lawngreen: [124, 252, 0], chartreuse: [127, 255, 0], greenyellow: [173, 255, 47], springgreen: [0, 255, 127], mediumspringgreen: [0, 250, 154], palegreen: [152, 251, 152], lightseagreen: [32, 178, 170], darkcyan: [0, 139, 139], darkturquoise: [0, 206, 209], lightcyan: [224, 255, 255], azure: [240, 255, 255], aliceblue: [240, 248, 255], mintcream: [245, 255, 250], honeydew: [240, 255, 240], ghostwhite: [248, 248, 255], floralwhite: [255, 250, 240], oldlace: [253, 245, 230], bisque: [255, 228, 196], blanchedalmond: [255, 235, 205], papayawhip: [255, 239, 213], antiquewhite: [250, 235, 215], burlywood: [222, 184, 135], darkkhaki: [189, 183, 107], lightcoral: [240, 128, 128], lightsalmon: [255, 160, 122], lightsalmon2: [255, 160, 122], darksalmon: [233, 150, 122], lightgreen: [144, 238, 144], mediumaquamarine: [102, 205, 170], mediumturquoise: [72, 209, 204], aquamarine: [127, 255, 212], powderblue: [176, 224, 230], lightblue: [173, 216, 230], deepskyblue: [0, 191, 255], dodgerblue: [30, 144, 255], cornflowerblue: [100, 149, 237], mediumpurple: [147, 112, 219], mediumslateblue: [123, 104, 238], slateblue: [106, 90, 205], darkviolet: [148, 0, 211], darkorchid: [153, 50, 204], darkmagenta: [139, 0, 139], mediumorchid: [186, 85, 211], mediumvioletred: [199, 21, 133], palevioletred: [219, 112, 147], lightcoral2: [240, 128, 128], saddlebrown: [139, 69, 19], sienna: [160, 82, 45], darkorange2: [255, 140, 0], orangered: [255, 69, 0], tomato2: [255, 99, 71], lightsalmon3: [255, 160, 122] };
  function parseColor(c) {
    c = String(c == null ? '' : c).trim().toLowerCase();
    if (!c || c === 'transparent' || c === 'inherit' || c === 'initial' || c === 'currentcolor') return null;
    var m = /^#([0-9a-f]{3,8})$/.exec(c);
    if (m) { var h = m[1]; if (h.length < 5) h = h.split('').map(function (x) { return x + x; }).join(''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
    m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(c); if (m) return [+m[1], +m[2], +m[3]];
    m = /^rgba?\(\s*([\d.]+)%[,\s]+([\d.]+)%[,\s]+([\d.]+)%/.exec(c); if (m) return [+m[1] * 2.55, +m[2] * 2.55, +m[3] * 2.55];
    return NAMED[c] || null;
  }
  function lum(rgb) { return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255; }
  var COLOR_TOKEN = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|[a-z]+/gi;
  function fixValue(prop, val) {
    var p = prop.toLowerCase();
    var isBg = p === 'background' || p === 'background-color';
    var isColor = p === 'color' || p === '-webkit-text-fill-color';
    var isBorder = (p.indexOf('border') === 0 && !/^(border-(top|right|bottom|left)?\s*(width|style|radius))/.test(p)) || /^outline(-color)?$/.test(p);
    if (!isBg && !isColor && !isBorder) return val;
    return val.replace(COLOR_TOKEN, function (tok) {
      if (/^(url|none|repeat|no-repeat|solid|dashed|dotted|transparent|inherit|initial|important|left|right|top|bottom|center|cover|contain|fixed|scroll|local|px|em|rem|%|thin|medium|thick|double|groove|ridge|inset|outset|linear|radial|gradient|deg|to|from|in|at|var|calc|rgb|rgba|hsl|hsla)$/.test(tok) && !NAMED[tok]) return tok;
      var rgb = parseColor(tok); if (!rgb) return tok;
      var L = lum(rgb);
      if (isBg) return L > 0.5 ? 'transparent' : tok;
      if (isColor) return L < 0.5 ? '#e8ddd8' : tok;
      return L > 0.5 ? '#2c2226' : tok;
    });
  }
  var DECL_RE = /([\w-]+)\s*:\s*([^;}]+)/g;
  function fixStyleText(css) {
    return String(css).replace(DECL_RE, function (all, prop, val) {
      var v = val.trim(); if (!v) return all;
      var nv = fixValue(prop, v);
      return nv === v ? all : prop + ': ' + nv;
    });
  }
  function fixStyleAttr(style) {
    var out = []; String(style || '').split(';').forEach(function (decl) {
      var i = decl.indexOf(':'); if (i < 0) { if (decl.trim()) out.push(decl); return; }
      var prop = decl.slice(0, i).trim(), val = decl.slice(i + 1).trim();
      out.push(prop + ': ' + fixValue(prop, val));
    });
    return out.join('; ');
  }
  var MAIL_CSS = ':root{color-scheme:dark}' +
    'html,body{background:#140c0e !important;color:#e8ddd8 !important;}' +
    'body{margin:0 !important;padding:22px 26px 36px !important;width:auto !important;max-width:100% !important;min-height:100vh;font-family:Manrope,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif !important;font-size:15px !important;line-height:1.65 !important;-webkit-text-size-adjust:100%;}' +
    'img{max-width:100%;height:auto}' +
    'a{color:#ff8a3d}' +
    'table{max-width:100% !important}' +
    'pre,code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px}' +
    'hr{border:0;border-top:1px solid #2c2226;margin:18px 0}' +
    'h1,h2,h3,h4{color:#f4ede9;line-height:1.3}' +
    'blockquote{border-left:3px solid #2c2226;margin:0;padding-left:14px;color:#b3a29b}' +
    '*{scrollbar-width:thin}';
  function darkSrcdoc(html, noRecolor) {
    var d = document.implementation.createHTMLDocument('');
    try { d.documentElement.innerHTML = String(html); } catch (e) { return '<!doctype html><html><head><style>' + MAIL_CSS + '</style></head><body><pre>' + esc(String(html)) + '</pre></body></html>'; }
    d.querySelectorAll('script, meta[name="color-scheme"], base').forEach(function (n) { n.remove(); });
    if (!noRecolor) {
      d.querySelectorAll('style').forEach(function (n) { n.textContent = fixStyleText(n.textContent); });
      var all = d.querySelectorAll('[style], [bgcolor], [color], font[color], a[href]');
      for (var i = 0; i < all.length; i++) {
        var e2 = all[i];
        if (e2.hasAttribute('style')) { var ns = fixStyleAttr(e2.getAttribute('style')); if (ns) e2.setAttribute('style', ns); else e2.removeAttribute('style'); }
        if (e2.hasAttribute('bgcolor')) { var bg = parseColor(e2.getAttribute('bgcolor')); if (!bg || lum(bg) > 0.5) e2.removeAttribute('bgcolor'); else e2.setAttribute('bgcolor', '#140c0e'); }
        if (e2.hasAttribute('color')) { var c2 = parseColor(e2.getAttribute('color')); if (!c2 || lum(c2) < 0.5) e2.setAttribute('color', '#e8ddd8'); }
      }
    }
    d.querySelectorAll('a[href]').forEach(function (a) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer nofollow'); });
    var head = d.head || d.documentElement;
    var st = d.createElement('style'); st.textContent = MAIL_CSS; head.insertBefore(st, head.firstChild);
    var vp = d.createElement('meta'); vp.name = 'viewport'; vp.content = 'width=device-width, initial-scale=1'; head.insertBefore(vp, head.firstChild);
    var cs = d.createElement('meta'); cs.name = 'color-scheme'; cs.content = 'dark'; head.insertBefore(cs, head.firstChild);
    return '<!doctype html>' + d.documentElement.outerHTML;
  }

  function renderBody(m) {
    if (!el.rBody) return;
    /* локальные письма (приветствие) — свои, их рендерим напрямую */
    if (m.local && m.html) { el.rBody.innerHTML = m.html; return; }
    var useHtml = prefs.body === 'html' && m.html;
    el.rBody.innerHTML = '';
    if (useHtml) {
      var frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox allow-forms');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.setAttribute('title', 'Текст письма');
      frame.srcdoc = darkSrcdoc(m.html, !!m.local);
      el.rBody.appendChild(frame);
    } else {
      var pre = document.createElement('pre');
      pre.textContent = plainOf(m) || 'Письмо без текста';
      el.rBody.appendChild(pre);
    }
  }

  function paintReader(m) {
    var f = fromOf(m.from);
    var name = f.name || f.address || 'неизвестный отправитель';
    if (el.rFromName) el.rFromName.textContent = name;
    if (el.rFromAddr) el.rFromAddr.textContent = f.address || '';
    if (el.rBadge) el.rBadge.hidden = !isOfficial(f);
    if (el.rAv) {
      el.rAv.textContent = initial(f);
      el.rAv.style.cssText = m._folder === 'drafts' ? 'background:linear-gradient(135deg,#6b7280,#4b5563)' : avatarStyle(f);
    }
    if (el.rTo) el.rTo.textContent = toList(m.to).join(', ') || state.address || '—';
    if (el.rSubject) el.rSubject.textContent = m.subject || '(без темы)';
    if (el.rDate) el.rDate.textContent = fmtFull(m.createdAt);
    if (el.rSize) el.rSize.textContent = m.size ? fmtSize(m.size) : '';
    renderBody(m);

    var code = codeFrom(m.subject, plainOf(m));
    if (el.rCode) {
      if (code) {
        el.rCode.hidden = false;
        el.rCode.setAttribute('data-code', code);
        el.rCode.innerHTML = '<span class="code-k">Код</span><b>' + esc(code) + '</b><span class="code-c">копировать</span>';
      } else el.rCode.hidden = true;
    }

    if (el.rAtt) {
      if (Array.isArray(m.attachments) && m.attachments.length) {
        el.rAtt.hidden = false;
        el.rAtt.innerHTML = m.attachments.map(function (a) {
          var nameA = a.name || a.filename || 'файл';
          return '<span class="att" title="' + esc(a.type || '') + '"><svg viewBox="0 0 24 24" fill="none"><path d="M20 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.5-8.5a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-2.8-2.8l7.8-7.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' + esc(nameA) + (a.size ? '<small>' + esc(fmtSize(a.size)) + '</small>' : '') + '</span>';
        }).join('');
      } else { el.rAtt.hidden = true; el.rAtt.innerHTML = ''; }
    }
    if (el.rDel) el.rDel.textContent = state.folder === 'trash' ? 'Удалить навсегда' : 'Удалить письмо';
    if (el.rSpam) el.rSpam.hidden = state.folder === 'spam';
    paintNav();
  }

  async function openMessage(id) {
    if (!id) return;
    var items = itemsForView();
    var idx = -1, meta = null;
    items.some(function (m, i) { if (m.id === id) { idx = i; meta = m; return true; } return false; });
    if (idx >= 0) state.cursor = idx;
    state.openId = id;
    state.current = null;
    document.body.classList.add('is-reading');   /* на телефоне письмо закрывает список */
    if (el.readerEmpty) el.readerEmpty.hidden = true;
    if (el.readerOpen) el.readerOpen.hidden = false;

    if (el.rSubject) el.rSubject.textContent = 'Загрузка…';
    if (el.rFromName) el.rFromName.textContent = '';
    if (el.rFromAddr) el.rFromAddr.textContent = '';
    if (el.rBody) el.rBody.innerHTML = '<p class="read-loading">Открываем письмо…</p>';
    renderList();

    try {
      var m;
      if (meta && meta.local) {
        m = meta;
      } else if (state.full[id]) {
        m = state.full[id];
      } else {
        var d = await Auth.call('me/mail/' + encodeURIComponent(id));
        if (state.openId !== id) return;
        m = d.message || {};
        state.full[id] = m;
      }
      if (state.openId !== id) return;
      state.current = m;
      paintReader(m);
      if (!meta || !meta.local) markSeen(id);
      renderList();
    } catch (e) {
      if (el.rSubject) el.rSubject.textContent = 'Не удалось открыть письмо';
      if (el.rBody) el.rBody.innerHTML = '<p>' + esc(e.message || '') + '</p>';
      toast(e.message || 'ошибка чтения', true);
    }
  }

  function closeReader() {
    document.body.classList.remove('is-reading');
    state.openId = null;
    state.current = null;
    if (el.readerOpen) el.readerOpen.hidden = true;
    if (el.readerEmpty) el.readerEmpty.hidden = false;
    renderList();
  }

  function paintNav() {
    if (!el.rPos) return;
    var items = itemsForView();
    var i = -1;
    items.some(function (m, k) { if (m.id === state.openId) { i = k; return true; } return false; });
    el.rPos.textContent = i >= 0 ? (i + 1) + ' / ' + items.length : '';
  }

  /* ================= действия с письмами ================= */
  function targetIds() {
    var sel = Object.keys(state.sel);
    if (sel.length) return sel;
    return state.openId ? [state.openId] : [];
  }

  function moveTo(ids, folder) {
    ids.forEach(function (id) {
      if (folder === 'inbox') delete state.folders[id];
      else state.folders[id] = folder;
    });
    lsSet(LS_FOLDERS, state.folders);
    state.sel = {};
    if (ids.indexOf(state.openId) >= 0) closeReader();
    renderList();
    paintCounters();
  }

  async function deleteForever(ids) {
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      delete state.folders[id];
      var localItem = state.sent.filter(function (m) { return m.id === id; })[0];
      if (id === 'welcome') { lsSet(LS_WELCOME_GONE, true); }
      else if (!localItem) {
        try { await Auth.call('me/mail/' + encodeURIComponent(id), { method: 'DELETE' }); } catch (e) {}
      }
      state.messages = state.messages.filter(function (m) { return m.id !== id; });
      delete state.full[id];
    }
    lsSet(LS_FOLDERS, state.folders);
    state.sel = {};
    closeReader();
    renderList();
    paintCounters();
  }

  /* ================= попап-меню ================= */
  function openPop(x, y, html) {
    if (!el.pop) return;
    el.pop.innerHTML = html;
    el.pop.hidden = false;
    var w = el.pop.offsetWidth, h = el.pop.offsetHeight;
    el.pop.style.left = Math.min(x, window.innerWidth - w - 10) + 'px';
    el.pop.style.top = Math.min(y, window.innerHeight - h - 10) + 'px';
  }
  function closePop() { if (el.pop) el.pop.hidden = true; }
  document.addEventListener('click', function (ev) {
    if (el.pop && !el.pop.hidden && !el.pop.contains(ev.target)) closePop();
  });

  /* ================= создание письма ================= */
  var draftEditingId = null;
  /* выбор адреса отправителя: основной ящик или анонимная маска (только команда) */
  var fromAliasesLoaded = false;
  function fillFromSelect() {
    if (!el.cmFrom || !el.cmFromWrap) return Promise.resolve();
    if (fromAliasesLoaded) return Promise.resolve();
    return Auth.call('me/aliases').then(function (d) {
      if (!d || !d.isTeam) return;
      var list = (d.aliases || []).filter(function (a) { return a.enabled !== false; });
      if (!list.length) return;
      el.cmFrom.innerHTML = '';
      var main = document.createElement('option');
      main.value = '';
      main.textContent = 'Основной ящик (' + (state.address || '—') + ')';
      el.cmFrom.appendChild(main);
      list.forEach(function (a) {
        var o = document.createElement('option');
        o.value = a.alias;
        o.textContent = a.alias + (a.label ? ' — ' + a.label : '');
        el.cmFrom.appendChild(o);
      });
      el.cmFromWrap.hidden = false;
      fromAliasesLoaded = true;
    }).catch(function () {});
  }
  function fromNow() {
    return (el.cmFrom && el.cmFrom.value) ? el.cmFrom.value : '';
  }
  function openCompose(pref) {
    if (!state.canSend) { toast('Отправка писем недоступна для вашего аккаунта', true); return; }
    pref = pref || {};
    draftEditingId = pref.draftId || null;
    if (el.composeTitle) el.composeTitle.textContent = draftEditingId ? 'Черновик' : 'Новое письмо';
    if (el.cmTo) el.cmTo.value = pref.to || '';
    if (el.cmSubject) el.cmSubject.value = pref.subject || '';
    if (el.cmText) el.cmText.value = pref.text || '';
    if (el.cmFrom) el.cmFrom.value = '';
    if (el.cmNote) el.cmNote.textContent = 'Отправка с адреса ' + (state.address || '—');
    if (el.composeOverlay) el.composeOverlay.hidden = false;
    fillFromSelect();
    if (el.cmFrom) el.cmFrom.onchange = function () {
      var v = fromNow();
      if (el.cmNote) el.cmNote.textContent = 'Отправка с адреса ' + (v || state.address || '—');
    };
    setTimeout(function () { (el.cmTo || {}).focus && el.cmTo.focus(); }, 30);
  }
  function closeCompose() {
    if (el.composeOverlay) el.composeOverlay.hidden = true;
    draftEditingId = null;
  }

  function saveDraft(silent) {
    if (!el.cmTo || !el.cmSubject || !el.cmText) return;
    var to = el.cmTo.value.trim(), subject = el.cmSubject.value.trim(), text = el.cmText.value;
    if (!to && !subject && !text.trim()) return;
    var id = draftEditingId || ('d' + Date.now());
    var rec = { id: id, to: [{ address: to }], subject: subject, text: text, intro: String(text).slice(0, 120), createdAt: new Date().toISOString(), size: text.length * 2, local: true };
    state.drafts = state.drafts.filter(function (d) { return d.id !== id; });
    state.drafts.unshift(rec);
    lsSet(LS_DRAFTS, state.drafts.slice(0, 60));
    draftEditingId = id;
    if (!silent) toast('Черновик сохранён');
    renderSide();
  }

  function editDraft(id) {
    var d = state.drafts.filter(function (x) { return x.id === id; })[0];
    if (!d) return;
    openCompose({ draftId: id, to: toList(d.to).join(', '), subject: d.subject, text: d.text });
  }

  async function sendMail() {
    if (!state.canSend) return;
    var to = (el.cmTo.value || '').trim();
    var subject = (el.cmSubject.value || '').trim() || '(без темы)';
    var text = el.cmText.value || '';
    if (!to) { toast('Укажите адрес получателя', true); return; }
    if (!text.trim()) { toast('Письмо пустое', true); return; }
    if (el.cmSend) el.cmSend.disabled = true;
    try {
      var fromA = fromNow();
      await Auth.call('me/mail/send', { method: 'POST', body: { to: to, subject: subject, text: text, fromAlias: fromA || undefined } });
      var rec = {
        id: 's' + Date.now(), local: true, from: { name: state.me && (state.me.name || state.me.login) || 'Я', address: fromA || state.address },
        to: [{ address: to }], subject: subject, text: text, intro: String(text).slice(0, 120),
        createdAt: new Date().toISOString(), size: text.length * 2, hasAttachments: false,
      };
      state.sent.unshift(rec);
      lsSet(LS_SENT, state.sent.slice(0, 200));
      if (draftEditingId) {
        state.drafts = state.drafts.filter(function (d) { return d.id !== draftEditingId; });
        lsSet(LS_DRAFTS, state.drafts);
      }
      closeCompose();
      toast('Письмо отправлено');
      renderList();
      paintCounters();
    } catch (e) {
      toast(e.message || 'не удалось отправить', true);
    } finally {
      if (el.cmSend) el.cmSend.disabled = false;
    }
  }

  /* ================= настройки ================= */
  function openSettings() {
    if (!el.settingsOverlay) return;
    el.settingsOverlay.hidden = false;
    paintSettings();
  }
  function paintSettings() {
    if (!el.settingsOverlay) return;
    Array.prototype.forEach.call(el.settingsOverlay.querySelectorAll('[data-pref]'), function (b) {
      var k = b.getAttribute('data-pref'), v = b.getAttribute('data-v');
      if (k === 'bool') {
        b.setAttribute('aria-pressed', String(!!prefs[v]));
      } else {
        b.classList.toggle('is-on', String(prefs[k]) === String(v));
      }
    });
    var setAddress = $('setAddress');
    if (setAddress) setAddress.textContent = state.address || '—';
  }

  /* ================= события ================= */
  function bind() {
    if (el.folderNav) {
      Array.prototype.forEach.call(el.folderNav.querySelectorAll('.ml-f'), function (b) {
        b.addEventListener('click', function () { setFolder(b.getAttribute('data-folder')); });
      });
    }

    if (el.compose) el.compose.addEventListener('click', function () { openCompose(); });
    if (el.composeClose) el.composeClose.addEventListener('click', closeCompose);
    if (el.cmSend) el.cmSend.addEventListener('click', sendMail);
    if (el.cmDraft) el.cmDraft.addEventListener('click', function () { saveDraft(false); closeCompose(); renderList(); });
    var draftTimer = null;
    [el.cmTo, el.cmSubject, el.cmText].forEach(function (n) {
      if (n) n.addEventListener('input', function () {
        clearTimeout(draftTimer);
        draftTimer = setTimeout(function () { saveDraft(true); }, 900);
      });
    });

    if (el.refresh) el.refresh.addEventListener('click', function () { loadMessages(false); loadStats(); });

    if (el.selAll) el.selAll.addEventListener('change', function () {
      state.sel = {};
      if (el.selAll.checked) itemsForView().forEach(function (m) { state.sel[m.id] = 1; });
      paintCounters();
    });

    if (el.tbDelete) el.tbDelete.addEventListener('click', function () {
      var ids = targetIds();
      if (!ids.length) { toast('Выберите письмо'); return; }
      if (state.folder === 'trash') {
        if (confirm('Удалить выбранные письма без возможности восстановления?')) deleteForever(ids);
      } else {
        moveTo(ids, 'trash');
        toast(ids.length > 1 ? 'Письма перемещены в корзину' : 'Письмо перемещено в корзину');
      }
    });

    if (el.tbFolder) el.tbFolder.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var ids = targetIds();
      if (!ids.length) { toast('Выберите письмо'); return; }
      var r = el.tbFolder.getBoundingClientRect();
      openPop(r.left, r.bottom + 6,
        '<div class="head">Переместить</div>' +
        '<button data-f="inbox">Во «Входящие»</button>' +
        '<button data-f="spam">В «Спам»</button>' +
        '<button data-f="trash" class="danger">В «Корзину»</button>');
      el.pop.querySelectorAll('[data-f]').forEach(function (b) {
        b.addEventListener('click', function () {
          moveTo(ids, b.getAttribute('data-f'));
          closePop();
          toast('Перемещено');
        });
      });
    });

    if (el.tbTag) el.tbTag.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var ids = targetIds();
      if (!ids.length) { toast('Выберите письмо'); return; }
      var r = el.tbTag.getBoundingClientRect();
      var html = '<div class="head">Метка</div>' + labelDefs().map(function (l) {
        return '<button data-l="' + esc(l.key) + '"><span class="dot" style="background:' + esc(l.color) + '"></span>' + esc(l.name) + '</button>';
      }).join('') + '<div class="sep"></div><button data-l="">Снять метку</button>';
      openPop(r.left, r.bottom + 6, html);
      el.pop.querySelectorAll('[data-l]').forEach(function (b) {
        b.addEventListener('click', function () {
          var k = b.getAttribute('data-l');
          ids.forEach(function (id) {
            if (k) state.labels[id] = k; else delete state.labels[id];
          });
          lsSet(LS_LABELS, state.labels);
          closePop();
          renderList();
          toast(k ? 'Метка назначена' : 'Метка снята');
        });
      });
    });

    if (el.tbMore) el.tbMore.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var r = el.tbMore.getBoundingClientRect();
      openPop(r.left, r.bottom + 6,
        '<button data-m="read">Отметить всё прочитанным</button>' +
        '<button data-m="star">В избранное</button>');
      el.pop.querySelectorAll('[data-m]').forEach(function (b) {
        b.addEventListener('click', function () {
          if (b.getAttribute('data-m') === 'read') {
            itemsForView().forEach(function (m) { if (!m.local) markSeen(m.id); });
            renderList();
            paintCounters();
            toast('Все письма прочитаны');
          } else {
            targetIds().forEach(function (id) { if (state.stars.indexOf(id) < 0) state.stars.push(id); });
            lsSet(LS_STARS, state.stars.slice(-500));
            renderList();
            toast('Добавлено в избранное');
          }
          closePop();
        });
      });
    });

    if (el.sortBtn) el.sortBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var r = el.sortBtn.getBoundingClientRect();
      var opts = [['new', 'Сначала новые'], ['old', 'Сначала старые'], ['size', 'По размеру']];
      openPop(r.left - 40, r.bottom + 6,
        '<div class="head">Сортировка</div>' +
        opts.map(function (o) { return '<button data-s="' + o[0] + '">' + (prefs.sort === o[0] ? '✓ ' : '') + o[1] + '</button>'; }).join(''));
      el.pop.querySelectorAll('[data-s]').forEach(function (b) {
        b.addEventListener('click', function () {
          prefs.sort = b.getAttribute('data-s');
          savePrefs();
          if (el.sortLabel) el.sortLabel.textContent = opts.filter(function (o) { return o[0] === prefs.sort; })[0][1];
          closePop();
          renderList();
        });
      });
    });

    if (el.viewList) el.viewList.addEventListener('click', function () {
      prefs.view = 'list'; savePrefs();
      el.viewList.classList.add('is-on'); el.viewGrid.classList.remove('is-on');
      renderList();
    });
    if (el.viewGrid) el.viewGrid.addEventListener('click', function () {
      prefs.view = 'grid'; savePrefs();
      el.viewGrid.classList.add('is-on'); el.viewList.classList.remove('is-on');
      renderList();
    });

    /* поиск */
    if (el.search) el.search.addEventListener('input', function () {
      state.query = el.search.value;
      state.cursor = -1;
      renderList();
    });

    /* аккаунт */
    if (el.accountBtn) el.accountBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (el.accountMenu) el.accountMenu.hidden = !el.accountMenu.hidden;
    });
    document.addEventListener('click', function (ev) {
      if (el.accountMenu && !el.accountMenu.hidden && !el.accountMenu.contains(ev.target) && ev.target !== el.accountBtn) el.accountMenu.hidden = true;
    });
    if (el.settingsBtn) el.settingsBtn.addEventListener('click', function () {
      if (el.accountMenu) el.accountMenu.hidden = true;
      openSettings();
    });
    if (el.settingsClose) el.settingsClose.addEventListener('click', function () { if (el.settingsOverlay) el.settingsOverlay.hidden = true; });
    if (el.logout) el.logout.addEventListener('click', function () { Auth.logout(); });
    var setLogout = $('setLogout'); if (setLogout) setLogout.addEventListener('click', function () { Auth.logout(); });
    var setCopy = $('setCopy');
    if (setCopy) setCopy.addEventListener('click', function () {
      copyText(state.address);
      toast('Адрес скопирован');
    });
    var addLabelBtn = $('addLabelBtn');
    if (addLabelBtn) addLabelBtn.addEventListener('click', function () {
      var name = (window.prompt('Название метки:') || '').trim();
      if (!name) return;
      var key = 'c' + Date.now().toString(36);
      state.custom.push({ key: key, name: name.slice(0, 24), color: CUSTOM_COLORS[state.custom.length % CUSTOM_COLORS.length] });
      lsSet(LS_CUSTOM, state.custom);
      renderSide();
      toast('Метка добавлена');
    });

    /* настройки: переключатели */
    if (el.settingsOverlay) {
      el.settingsOverlay.addEventListener('click', function (ev) {
        var b = ev.target.closest && ev.target.closest('[data-pref]');
        if (!b) return;
        var k = b.getAttribute('data-pref'), v = b.getAttribute('data-v');
        if (k === 'bool') {
          prefs[v] = !prefs[v];
          b.setAttribute('aria-pressed', String(!!prefs[v]));
        } else {
          prefs[k] = isNaN(Number(v)) ? v : Number(v);
          paintSettings();
        }
        savePrefs();
        if (k === 'poll') startPoll();
        if (k === 'body' && state.current) renderBody(state.current);
      });
    }

    /* чтение */
    if (el.rDel) el.rDel.addEventListener('click', function () {
      if (!state.openId) return;
      var id = state.openId;
      if (state.folder === 'trash') {
        if (confirm('Удалить письмо без возможности восстановления?')) {
          deleteForever([id]).then(function () { toast('Письмо удалено'); });
        }
      } else {
        moveTo([id], 'trash');
        toast('Письмо перемещено в корзину');
      }
    });
    if (el.rSpam) el.rSpam.addEventListener('click', function () {
      if (!state.openId) return;
      moveTo([state.openId], 'spam');
      toast('Письмо перемещено в спам');
    });
    if (el.rCode) el.rCode.addEventListener('click', function () {
      var code = el.rCode.getAttribute('data-code');
      copyText(code);
      toast('Код скопирован');
    });
    if (el.btnReply) el.btnReply.addEventListener('click', function () {
      var m = state.current;
      if (!m) return;
      var f = fromOf(m.from);
      openCompose({ to: f.address, subject: /^re:/i.test(m.subject || '') ? m.subject : 'Re: ' + (m.subject || '') });
    });
    if (el.btnForward) el.btnForward.addEventListener('click', function () {
      var m = state.current;
      if (!m) return;
      openCompose({ subject: 'Fwd: ' + (m.subject || ''), text: '\n\n---------- Пересланное письмо ----------\nОт: ' + fromOf(m.from).address + '\nТема: ' + (m.subject || '') + '\n\n' + plainOf(m) });
    });
    if (el.btnMore) el.btnMore.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var r = el.btnMore.getBoundingClientRect();
      openPop(r.left - 120, r.bottom + 6,
        '<button data-mm="star">В избранное</button>' +
        '<button data-mm="label">Изменить метку</button>' +
        '<button data-mm="spam">В «Спам»</button>');
      el.pop.querySelectorAll('[data-mm]').forEach(function (b) {
        b.addEventListener('click', function () {
          var a = b.getAttribute('data-mm');
          if (a === 'star' && state.openId) toggleStar(state.openId);
          if (a === 'spam' && state.openId) { moveTo([state.openId], 'spam'); toast('Письмо перемещено в спам'); }
          if (a === 'label' && state.openId) {
            var id = state.openId;
            var html2 = labelDefs().map(function (l) {
              return '<button data-l="' + esc(l.key) + '"><span class="dot" style="background:' + esc(l.color) + '"></span>' + esc(l.name) + '</button>';
            }).join('') + '<div class="sep"></div><button data-l="">Снять метку</button>';
            openPop(r.left - 120, r.bottom + 46, html2);
            el.pop.querySelectorAll('[data-l]').forEach(function (b2) {
              b2.addEventListener('click', function () {
                var k = b2.getAttribute('data-l');
                if (k) state.labels[id] = k; else delete state.labels[id];
                lsSet(LS_LABELS, state.labels);
                closePop();
                renderList();
              });
            });
            return;
          }
          closePop();
        });
      });
    });

    /* клавиатура */
    document.addEventListener('keydown', function (ev) {
      var t = ev.target;
      var typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        if (el.search) { el.search.focus(); el.search.select(); }
        return;
      }
      if (ev.key === 'Escape') {
        if (el.composeOverlay && !el.composeOverlay.hidden) { closeCompose(); return; }
        if (el.settingsOverlay && !el.settingsOverlay.hidden) { el.settingsOverlay.hidden = true; return; }
        if (el.pop && !el.pop.hidden) { closePop(); return; }
        if (state.openId) closeReader();
        return;
      }
      if (typing) return;
      var k = ev.key.toLowerCase();
      if (k === '/' || (ev.key === 'k' && ev.shiftKey)) { ev.preventDefault(); if (el.search) el.search.focus(); return; }
      if (k === 'r') { ev.preventDefault(); loadMessages(false); loadStats(); return; }
      if (k === 'c' && state.canSend) { ev.preventDefault(); openCompose(); return; }
      if (k === 's') { ev.preventDefault(); openSettings(); return; }
      if (k === 'j' || k === 'k') {
        ev.preventDefault();
        var items = itemsForView();
        if (!items.length) return;
        state.cursor = Math.max(0, Math.min(items.length - 1, state.cursor + (k === 'j' ? 1 : -1)));
        renderList();
        var node = el.list && el.list.querySelector('[data-i="' + state.cursor + '"]');
        if (node && node.scrollIntoView) node.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (ev.key === 'Enter' && state.cursor >= 0) {
        var it = itemsForView();
        if (it[state.cursor]) { ev.preventDefault(); openMessage(it[state.cursor].id); }
      }
    });

    /* окно */
    window.addEventListener('resize', closePop);
    window.addEventListener('focus', function () { if (state.loaded) loadMessages(true); });
  }

  function copyText(s) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(String(s || ''));
      else {
        var ta = document.createElement('textarea');
        ta.value = String(s || '');
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
    } catch (e) {}
  }

  /* ================= автообновление ================= */
  function startPoll() {
    if (state.timer) clearInterval(state.timer);
    var sec = Number(prefs.poll) || 0;
    if (sec > 0) state.timer = setInterval(function () { loadMessages(true); loadStats(); }, sec * 1000);
  }

  /* ================= старт ================= */
  async function init() {
    bind();
    paintSettings();

    var hasSession = !!Auth.token();
    if (!hasSession) {
      try { await Auth.call('auth/me'); hasSession = true; } catch (e) {}
    }
    if (!hasSession) {
      location.href = '/login/';
      return;
    }
    try {
      var d = await Auth.call('auth/me');
      state.me = d.user || null;
      if (state.me && !state.me.name) state.me.name = state.me.displayName || state.me.alias || '';
      if (state.me && el.accAvatar) {
        el.accAvatar.textContent = initial({ name: state.me.name || state.address });
      }
    } catch (e) {}

    updateCanSend();
    renderList();
    await loadMessages(true);
    await loadStats();
    startPoll();

    /* приветствие открываем сразу, как в концепте */
    var w = welcomeLetter();
    if (w && !window.matchMedia('(max-width: 860px)').matches) openMessage('welcome');
    if ($('rdBack')) $('rdBack').addEventListener('click', closeReader);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
