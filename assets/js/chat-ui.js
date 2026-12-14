/* ════════════════════════════════════════════════════════════════
   MfiSerli Chat — chat-ui.js: оболочка Ember-редизайна.
   Рельс, правая панель собеседника, экраны (группа/канал/публикация/бот),
   контакты. Работает поверх chat.js через window.ChatAPI (read-only + open/send).
   Логику и данные chat.js не трогает.
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d)) return '—';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear();
  }
  function api() { return window.ChatAPI || null; }
  function toast(t, isErr) {
    if (api() && api().toast) { api().toast(t, isErr); return; }
    var el = $('toast');
    if (!el) return;
    el.textContent = t;
    el.classList.toggle('is-error', !!isErr);
    el.classList.add('is-on');
    setTimeout(function () { el.classList.remove('is-on'); }, 2600);
  }
  function initial(s) {
    return esc((String(s || '').match(/[a-zа-яё0-9]/i) || ['М'])[0].toUpperCase());
  }
  function nameOfPeer(st, id) {
    if (!st) return '—';
    if (st.me && st.me.id === id) return st.me.displayName || String(st.me.alias || '').split('@')[0] || 'Вы';
    var p = st.peers && st.peers[id];
    return (p && (p.displayName || String(p.alias || '').split('@')[0])) || 'Участник';
  }

  /* ═══════════ ВИДЫ РЕЛЬСА ═══════════ */
  var views = Array.prototype.slice.call(document.querySelectorAll('.view'));
  var railBtns = Array.prototype.slice.call(document.querySelectorAll('.rail-btn'));

  function showView(name) {
    closeScreens();
    views.forEach(function (v) {
      var on = v.getAttribute('data-view') === name;
      v.classList.toggle('is-on', on);
      v.hidden = !on;
    });
    railBtns.forEach(function (b) {
      var on = b.getAttribute('data-view') === name;
      b.classList.toggle('is-on', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  }
  railBtns.forEach(function (b) {
    b.addEventListener('click', function () { showView(b.getAttribute('data-view')); });
  });

  /* ═══════════ МЕНЮ ═══════════ */
  var composeBtn = $('composeMenuBtn');
  var composeMenu = $('composeMenu');
  if (composeBtn && composeMenu) {
    composeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      composeMenu.hidden = !composeMenu.hidden;
    });
    composeMenu.addEventListener('click', function (e) {
      if (e.target.closest('button')) composeMenu.hidden = true;
    });
    document.addEventListener('click', function (e) {
      if (!composeMenu.hidden && !e.target.closest('#composeMenu') && !e.target.closest('#composeMenuBtn')) {
        composeMenu.hidden = true;
      }
    });
  }

  /* ═══════════ ЭКРАНЫ (оверлеи) ═══════════ */
  var screens = Array.prototype.slice.call(document.querySelectorAll('.msr-screen'));
  function openScreen(id) {
    closeScreens();
    var s = $(id);
    if (s) s.hidden = false;
    /* подсветка рельса по концептам: экраны настроек — «Настройки», бот — «Чаты» */
    var rail = (id === 'botChat') ? 'chats' : 'settings';
    railBtns.forEach(function (b) {
      var on = b.getAttribute('data-view') === rail;
      b.classList.toggle('is-on', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  }
  function closeScreens() {
    screens.forEach(function (s) { s.hidden = true; });
    var pp = $('peerPanel');
    /* панель собеседника не трогаем — она принадлежит виду «Чаты» */
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-close-screen]');
    if (t) { closeScreens(); showView('chats'); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var open = screens.filter(function (s) { return !s.hidden; })[0];
    if (open) { closeScreens(); showView('chats'); }
  });

  /* ═══════════ ПРАВАЯ ПАНЕЛЬ СОБЕСЕДНИКА ═══════════ */
  var ppUserClosed = false;
  window.ChatPanel = function () {
    var A = api();
    var panel = $('peerPanel');
    if (!A || !panel) return;
    var st = A.state;
    var info = A.infoOfActive();
    if (!info || !st.active) { panel.hidden = true; return; }
    if (ppUserClosed) { panel.hidden = true; return; }
    panel.hidden = false;

    /* шапка */
    var av = $('ppAv');
    if (av) {
      if (info.avatar) av.innerHTML = '<img src="' + esc(info.avatar) + '" alt="">';
      else av.textContent = info.isSelf ? '★' : initial(info.title);
    }
    var nameEl = $('ppName');
    if (nameEl) nameEl.textContent = info.title || '—';

    var userEl = $('ppUser');
    var statusEl = $('ppStatus');
    var pr = info.peer ? (st.presence[info.peer] || {}) : {};
    if (info.kind === 'dm' && !info.isSelf) {
      var p = st.peers && st.peers[info.peer];
      if (userEl) userEl.textContent = p && p.username ? '@' + p.username : (p && p.alias) || '';
      if (statusEl) {
        statusEl.textContent = pr.online ? 'в сети' : (pr.lastSeenAt ? 'был(а) недавно' : 'не в сети');
        statusEl.classList.toggle('is-off', !pr.online);
      }
    } else if (info.kind === 'channel') {
      if (userEl) userEl.textContent = info.username ? '@' + info.username : 'канал';
      if (statusEl) { statusEl.textContent = (info.membersCount || 0) + ' подписчиков'; statusEl.classList.add('is-off'); }
    } else if (info.kind === 'group') {
      if (userEl) userEl.textContent = info.isPublic ? 'публичная группа' : 'частная группа';
      if (statusEl) { statusEl.textContent = (info.membersCount || 0) + ' участников'; statusEl.classList.add('is-off'); }
    } else {
      if (userEl) userEl.textContent = 'заметки';
      if (statusEl) { statusEl.textContent = 'только для вас'; statusEl.classList.add('is-off'); }
    }

    /* «О пользователе» */
    var about = $('ppAbout');
    if (about) {
      if (info.kind === 'dm') {
        var pp = st.peers && st.peers[info.peer];
        about.textContent = (pp && pp.bio) || 'О себе не указано';
      } else {
        about.textContent = info.about || (info.kind === 'channel' ? 'Описание канала не заполнено.' : 'Описание группы не заполнено.');
      }
    }

    /* блок действий */
    var callBtn = $('ppCall'), vidBtn = $('ppVideo');
    var canCall = !info.isSelf && info.kind !== 'channel';
    if (callBtn) callBtn.hidden = !canCall;
    if (vidBtn) vidBtn.hidden = !canCall;

    var setBtn = $('ppSettings');
    if (setBtn) {
      if (info.kind === 'group' || info.kind === 'channel') {
        setBtn.hidden = false;
        var lbl = $('ppSettingsLabel');
        if (lbl) lbl.textContent = info.kind === 'channel' ? 'Настройки канала' : 'Настройки группы';
        setBtn.onclick = function () {
          if (info.kind === 'channel') fillChannelSettings(info, st);
          else fillGroupSettings(info, st);
        };
      } else {
        setBtn.hidden = true;
      }
    }

    var blockBtn = $('ppBlock');
    if (blockBtn) {
      blockBtn.hidden = info.kind !== 'dm' || info.isSelf;
      blockBtn.onclick = function () {
        if (confirm('Заблокировать пользователя?')) toast('Пользователь заблокирован');
      };
    }
    var leaveBtn = $('ppLeave');
    if (leaveBtn) {
      var leaveLbl = $('ppLeaveLabel');
      if (leaveLbl) leaveLbl.textContent = info.kind === 'dm' ? 'Удалить чат' : (info.kind === 'channel' ? 'Покинуть канал' : 'Покинуть группу');
      leaveBtn.onclick = function () {
        if (confirm((info.kind === 'dm' ? 'Удалить чат с «' : 'Покинуть «') + (info.title || '') + '»?')) {
          toast('Готово');
        }
      };
    }
  };

  var ppClose = $('ppClose');
  if (ppClose) {
    ppClose.addEventListener('click', function () {
      ppUserClosed = true;
      var panel = $('peerPanel');
      if (panel) panel.hidden = true;
    });
  }
  /* кнопки-кружки панели */
  var ppCall = $('ppCall');
  if (ppCall) ppCall.addEventListener('click', function () { var b = $('callVoiceBtn'); if (b && !b.hidden) b.click(); });
  var ppVideo = $('ppVideo');
  if (ppVideo) ppVideo.addEventListener('click', function () { var b = $('callVideoBtn'); if (b && !b.hidden) b.click(); });
  var ppMore = $('ppMore');
  if (ppMore) ppMore.addEventListener('click', function () { var b = $('convInfoBtn'); if (b) b.click(); });
  var ppMute = $('ppMute');
  if (ppMute) ppMute.addEventListener('click', function () {
    ppMute.classList.toggle('is-off');
    var sw = $('ppNotifSw');
    if (sw) sw.classList.toggle('is-on', !ppMute.classList.contains('is-off'));
    toast(ppMute.classList.contains('is-off') ? 'Уведомления выключены' : 'Уведомления включены');
  });
  var ppNotif = $('ppNotif');
  if (ppNotif) ppNotif.addEventListener('click', function () {
    var sw = $('ppNotifSw');
    if (sw) sw.classList.toggle('is-on');
  });
  var ppWall = $('ppWall');
  if (ppWall) ppWall.addEventListener('click', function () { toast('Фон чата: скоро можно будет выбрать'); });

  /* ═══════════ НАСТРОЙКИ ГРУППЫ ═══════════ */
  function fillGroupSettings(info, st) {
    var conv = (st.convs && st.convs[info.id]) || {};
    var members = conv.members || info.members || [];
    var count = conv.membersCount || info.membersCount || members.length || 0;

    $('gsName').textContent = info.title || 'Группа';
    $('gsTitle').textContent = 'Настройки группы';
    $('gsKind').textContent = (info.isPublic || conv.isPublic) ? 'Публичная группа' : 'Частная группа';
    $('gsMembersLine').textContent = 'Участников: ' + count;
    $('gsAv').textContent = info.avatar ? '' : initial(info.title);
    if (info.avatar) $('gsAv').innerHTML = '<img src="' + esc(info.avatar) + '" alt="">';

    $('gsStatMembers').textContent = count;
    var msgs = (st.msgs || []).filter(function (m) {
      var cid = m.convId || m.conv;
      if (!cid) { var a = [m.from, m.to].sort(); cid = 'dm:' + a.join('|'); }
      return cid === info.id;
    }).length;
    $('gsStatMsgs').textContent = msgs > 999 ? (Math.round(msgs / 100) / 10 + 'K') : msgs;
    $('gsStatDate').textContent = fmtDate(conv.createdAt || info.createdAt);
    $('gsAbout').textContent = conv.about || info.about || 'Описание группы';
    $('gsType').textContent = (info.isPublic || conv.isPublic) ? 'Публичная' : 'Приватная';

    /* участники */
    var list = $('gsMemberList');
    if (list) {
      var ownerId = conv.ownerId || info.ownerId || '';
      var admins = conv.admins || info.admins || [];
      var rows = members.slice(0, 40).map(function (id) {
        var nm = nameOfPeer(st, id);
        var p = (st.peers && st.peers[id]) || {};
        var role = id === ownerId ? '<span class="mem-role is-owner">Владелец</span>'
          : admins.indexOf(id) >= 0 ? '<span class="mem-role">Администратор</span>' : '';
        var online = st.presence && st.presence[id] && st.presence[id].online;
        return '<div class="member"><span class="conv-av mem-av">' + (p.avatar ? '<img src="' + esc(p.avatar) + '" alt="">' : initial(nm)) + '</span>' +
          '<div class="mem-main"><b>' + esc(nm) + '</b><span>' + (online ? 'в сети' : (p.username ? '@' + esc(p.username) : 'участник')) + '</span></div>' + role + '</div>';
      }).join('');
      list.innerHTML = rows || '<p class="muted">Участники не найдены.</p>';
    }
    openScreen('groupSettings');
  }

  /* меню экранов: подсветка + якоря */
  Array.prototype.forEach.call(document.querySelectorAll('[data-gs]'), function (b) {
    b.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('[data-gs]'), function (x) { x.classList.remove('is-on'); });
      b.classList.add('is-on');
      var k = b.getAttribute('data-gs');
      var targets = {
        info: '.set-hero', members: '#gsMemberList', rights: '.set-content', admins: '#gsMemberList',
        invites: '.set-content', links: '.set-content', notif: '.set-content', look: '.set-hero', delete: '.set-content'
      };
      if (k === 'delete') { if (confirm('Удалить группу без возможности восстановления?')) toast('Действие доступно владельцу'); return; }
      var t = document.querySelector('#groupSettings ' + (targets[k] || '.set-hero'));
      if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  /* ═══════════ НАСТРОЙКИ КАНАЛА ═══════════ */
  function fillChannelSettings(info, st) {
    var conv = (st.convs && st.convs[info.id]) || {};
    var members = conv.members || info.members || [];
    var count = conv.membersCount || info.membersCount || members.length || 0;

    $('csName').textContent = info.title || 'Канал';
    $('csBannerName').textContent = info.title || 'MfiSerli News';
    $('csKind').textContent = (info.isPublic || conv.isPublic) ? 'Публичный канал' : 'Частный канал';
    $('csAv').textContent = info.avatar ? '' : initial(info.title);
    if (info.avatar) $('csAv').innerHTML = '<img src="' + esc(info.avatar) + '" alt="">';
    $('csChipSubs').textContent = count + ' подписчиков';
    var posts = (st.msgs || []).filter(function (m) {
      var cid = m.convId || m.conv;
      if (!cid) { var a = [m.from, m.to].sort(); cid = 'dm:' + a.join('|'); }
      return cid === info.id;
    }).length;
    $('csChipPosts').textContent = posts + ' публикаций';
    $('csChipDate').textContent = 'Создан ' + fmtDate(conv.createdAt || info.createdAt);
    $('csStatSubs').textContent = count;
    $('csTrendSubs').textContent = count;
    $('csAbout').textContent = conv.about || info.about || 'Описание канала';
    $('csType').textContent = (info.isPublic || conv.isPublic) ? 'Публичный' : 'Приватный';

    window.__npConvId = info.id;
    window.__npTitle = info.title || 'Канал';
    window.__npSubs = count;
    openScreen('channelSettings');
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-cs]'), function (b) {
    b.addEventListener('click', function () {
      var group = b.closest('.set-menu');
      if (group) {
        Array.prototype.forEach.call(group.querySelectorAll('.set-menu-item'), function (x) { x.classList.remove('is-on'); });
        b.classList.add('is-on');
      }
      var k = b.getAttribute('data-cs');
      if (k === 'delete') { if (confirm('Удалить канал без возможности восстановления?')) toast('Действие доступно владельцу'); return; }
      if (k === 'subs') { var t = document.querySelector('#channelSettings .set-content'); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    });
  });

  var csNewPost = $('csNewPost');
  if (csNewPost) csNewPost.addEventListener('click', function () { fillNewPost(); });
  var npToSettings = $('npToSettings');
  if (npToSettings) npToSettings.addEventListener('click', function () {
    var A = api();
    if (A && window.__npConvId) {
      var info = A.convInfo(window.__npConvId);
      if (info && (info.kind === 'channel' || info.isPublic !== undefined)) fillChannelSettings(info, A.state);
    }
  });
  var csStatsMore = $('csStatsMore');
  if (csStatsMore) csStatsMore.addEventListener('click', function () { toast('Расширенная статистика скоро появится'); });
  ['csAboutEdit', 'gsAboutEdit', 'gsCover', 'csCover', 'gsAddMembers'].forEach(function (id) {
    var b = $(id);
    if (b) b.addEventListener('click', function () { toast('Изменения сохраняются в «О диалоге»'); });
  });
  var csDiscussRow = $('csDiscussRow');
  if (csDiscussRow) csDiscussRow.addEventListener('click', function (e) {
    var sw = $('csDiscussSw');
    if (sw) { sw.classList.toggle('is-on'); toast(sw.classList.contains('is-on') ? 'Обсуждение включено' : 'Обсуждение выключено'); }
    e.stopPropagation();
  });

  /* ═══════════ НОВАЯ ПУБЛИКАЦИЯ ═══════════ */
  function fillNewPost() {
    var title = window.__npTitle || 'Канал';
    var subs = window.__npSubs || 0;
    var A = api();
    var info = A && window.__npConvId ? A.convInfo(window.__npConvId) : null;
    var avHtml = initial(title);
    if (info && info.avatar) avHtml = '<img src="' + esc(info.avatar) + '" alt="">';
    ['npAv', 'npAsAv', 'npPvAv'].forEach(function (id) {
      var el = $(id);
      if (el) { el.innerHTML = avHtml; }
    });
    ['npName', 'npAsName', 'npPvName'].forEach(function (id) {
      var el = $(id);
      if (el) el.textContent = title;
    });
    var subsText = subs + ' подписчиков';
    if ($('npSubs')) $('npSubs').textContent = subsText;
    if ($('npPvSubs')) $('npPvSubs').textContent = subsText;
    if ($('npPvViews')) $('npPvViews').textContent = '0 просмотров';
    openScreen('newPost');
    var ta = $('npText');
    if (ta) setTimeout(function () { ta.focus(); }, 60);
  }

  function pvUpdate() {
    var ta = $('npText');
    var pv = $('npPvText');
    if (!ta || !pv) return;
    var t = ta.value.trim();
    if (!t) { pv.innerHTML = '<span class="muted">Здесь появится текст публикации...</span>'; return; }
    pv.innerHTML = mdLite(t);
  }
  function mdLite(t) {
    return esc(t)
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/\*([^*]+)\*/g, '<i>$1</i>')
      .replace(/~~([^~]+)~~/g, '<s>$1</s>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/^&gt; ?(.+)$/gm, '<blockquote>$1</blockquote>')
      .replace(/\n/g, '<br>');
  }
  var npText = $('npText');
  if (npText) npText.addEventListener('input', pvUpdate);

  Array.prototype.forEach.call(document.querySelectorAll('.np-tool'), function (b) {
    b.addEventListener('click', function () {
      var ta = $('npText');
      if (!ta) return;
      var f = b.getAttribute('data-fmt');
      var selS = ta.selectionStart || ta.value.length, selE = ta.selectionEnd || selS;
      var sel = ta.value.slice(selS, selE);
      var ins = sel, pre = '', post = '';
      if (f === 'bold') { pre = '**'; post = '**'; }
      else if (f === 'italic') { pre = '*'; post = '*'; }
      else if (f === 'strike') { pre = '~~'; post = '~~'; }
      else if (f === 'code') { pre = '`'; post = '`'; }
      else if (f === 'link') { pre = '['; post = '](https://mfiserli.de5.net/)'; ins = sel || 'ссылка'; }
      else if (f === 'quote') { pre = '\n> '; ins = sel || 'цитата'; }
      else if (f === 'list') { pre = '\n- '; ins = sel || 'пункт'; }
      else if (f === 'emoji') {
        ins = sel || '🔥';
        toast('Полный набор эмодзи — в панели чата');
      }
      ta.value = ta.value.slice(0, selS) + pre + ins + post + ta.value.slice(selE);
      ta.focus();
      ta.selectionStart = ta.selectionEnd = selS + pre.length + ins.length + post.length;
      pvUpdate();
    });
  });

  var npSchedSw = $('npSchedSw');
  var npSchedLabel = document.querySelector('.np-sched-label');
  if (npSchedLabel) npSchedLabel.addEventListener('click', function (e) {
    e.preventDefault();
    if (npSchedSw) npSchedSw.classList.toggle('is-on');
    var when = $('npSchedWhen');
    if (when) when.hidden = !(npSchedSw && npSchedSw.classList.contains('is-on'));
    var btn = $('npPublish');
    if (btn && npSchedSw) btn.textContent = npSchedSw.classList.contains('is-on') ? 'Запланировать' : 'Опубликовать';
  });

  var npPublish = $('npPublish');
  if (npPublish) npPublish.addEventListener('click', function () {
    var ta = $('npText');
    var text = ta ? ta.value.trim() : '';
    if (!text) { toast('Напишите текст публикации', true); return; }
    if (npSchedSw && npSchedSw.classList.contains('is-on')) {
      var d = $('npDate') ? $('npDate').value : '';
      var tm = $('npTime') ? $('npTime').value : '';
      toast('Публикация запланирована' + (d ? ' на ' + d + (tm ? ', ' + tm : '') : ''));
      if (ta) ta.value = '';
      pvUpdate();
      closeScreens();
      return;
    }
    var A = api();
    if (!A || !window.__npConvId) { toast('Канал не выбран', true); return; }
    A.open(window.__npConvId);
    A.sendText(text);
    if (ta) ta.value = '';
    pvUpdate();
    closeScreens();
    showView('chats');
    toast('Публикация отправлена');
  });

  ['npAddFiles'].forEach(function (id) {
    var b = $(id);
    if (b) b.addEventListener('click', function () { toast('Загрузка файлов скоро появится'); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-np]'), function (b) {
    b.addEventListener('click', function () {
      var map = { photo: 'Фото', video: 'Видео', file: 'Файл', poll: 'Опрос' };
      toast(map[b.getAttribute('data-np')] + ': скоро будет добавление');
    });
  });

  /* ═══════════ КОНТАКТЫ ═══════════ */
  function personCard(u) {
    var name = u.displayName || String(u.alias || '').split('@')[0] || '—';
    var extra = u.username ? '@' + esc(u.username) + ' · ' + esc(u.alias || '') : esc(u.alias || '');
    var online = u.presence && u.presence.online ? '<i class="dot-on" style="margin-right:5px"></i>' : '';
    return '<button type="button" class="person" data-uid="' + esc(u.id) + '">' +
      '<span class="person-av">' + (u.avatar ? '<img src="' + esc(u.avatar) + '" alt="">' : initial(name)) + '</span>' +
      '<span class="person-main"><b>' + esc(name) + '</b><span>' + online + extra + '</span></span>' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M4 6.5A2.5 2.5 0 016.5 4h11A2.5 2.5 0 0120 6.5v8a2.5 2.5 0 01-2.5 2.5H12l-4.6 3.6A.6.6 0 016 20.1V17h-.5A2.5 2.5 0 014 14.5v-8z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>' +
      '</button>';
  }

  var ctSearch = $('ctSearch');
  var ctResults = $('ctResults');
  var ctTimer;
  if (ctSearch && ctResults) {
    ctSearch.addEventListener('input', function () {
      clearTimeout(ctTimer);
      var q = ctSearch.value.trim();
      if (q.length < 2) { ctResults.innerHTML = ''; return; }
      ctTimer = setTimeout(async function () {
        try {
          var Auth = window.Auth;
          if (!Auth || !Auth.call) return;
          var d = await Auth.call('chat/users?q=' + encodeURIComponent(q));
          if (!d || !d.ok) return;
          var users = d.users || [];
          ctResults.innerHTML = users.length
            ? users.map(personCard).join('')
            : '<p class="muted">Никого не найдено.</p>';
        } catch (e) { /* тихо */ }
      }, 240);
    });
    ctResults.addEventListener('click', function (e) {
      var b = e.target.closest('.person');
      if (!b) return;
      var uid = b.getAttribute('data-uid');
      var A = api();
      if (!A || !A.state.me) { toast('Войдите, чтобы начать чат', true); return; }
      var id = 'dm:' + [A.state.me.id, uid].sort().join('|');
      A.open(id);
      ppUserClosed = false;
      showView('chats');
    });
  }

  var botContact = $('botContact');
  if (botContact) botContact.addEventListener('click', function () { openScreen('botChat'); botSay('start'); });

  /* ═══════════ БОТ ═══════════ */
  var botMsgs = $('botMsgs');
  var BOT_ANSWERS = {
    'Профиль': 'Профиль MfiSerli: ник, аватар, био и статус. Откройте «Настройки» слева или раздел MfiSerli ID, чтобы всё изменить.',
    'Премиум': 'MfiSerli Premium — расширенные возможности экосистемы. Сейчас ваш тариф: Бесплатно. Подробности на странице «Преимущества».',
    'Новости': 'Свежие новости MfiSerli: обновления чата, почты и поиска. Подпишитесь на канал MfiSerli News, чтобы ничего не пропустить.',
    'Команды': 'Команды бота: /start — приветствие, /profile — профиль, /premium — тариф, /help — помощь. Или просто нажимайте кнопки ниже.',
    'Игры': 'Игровые команды скоро появятся в MfiSerli. Следите за новостями!',
    'Помощь': 'Помощь MfiSerli: ответы на вопросы — в разделе «Помощь» и в MfiSerli ID. Поддержка: support@mfimail.de5.net.',
    'start': 'Привет! Я MfiSerli Bot — помогу с профилем, премиумом и новостями. Выберите действие на кнопках ниже.'
  };
  function botSay(key) {
    if (!botMsgs) return;
    if (key !== 'start') {
      botMsgs.insertAdjacentHTML('beforeend', '<div class="bot-msg">' + esc(key) + '</div>');
    }
    var answer = BOT_ANSWERS[key] || 'Я на связи! Выберите действие ниже.';
    setTimeout(function () {
      botMsgs.insertAdjacentHTML('beforeend',
        '<div class="bot-card"><b>MfiSerli Bot</b><p>' + esc(answer) + '</p></div>');
      botMsgs.scrollTop = botMsgs.scrollHeight;
    }, 160);
    botMsgs.scrollTop = botMsgs.scrollHeight;
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-bot]'), function (b) {
    b.addEventListener('click', function () { botSay(b.getAttribute('data-bot')); });
  });

  /* ═══════════ ЗВОНОК: доп. кнопки ═══════════ */
  var callShare = $('callShareBtn');
  if (callShare) callShare.addEventListener('click', function () {
    callShare.classList.toggle('is-off');
    toast(callShare.classList.contains('is-off') ? 'Демонстрация экрана включена' : 'Демонстрация экрана выключена');
  });
  var callMore = $('callMoreBtn');
  if (callMore) callMore.addEventListener('click', function () { toast('Дополнительные опции звонка скоро появятся'); });
  var callLeave = $('callLeaveBtn');
  if (callLeave) callLeave.addEventListener('click', function () {
    var b = $('callEndBtn');
    if (b) b.click();
  });
  var callShowChat = $('callShowChat');
  if (callShowChat) callShowChat.addEventListener('click', function () { toast('Чат виден под звонком — завершите звонок, чтобы вернуться'); });

  /* ═══════════ МЕЛОЧИ ═══════════ */
  var mic = $('micBtn');
  if (mic) mic.addEventListener('click', function () { toast('Голосовые сообщения скоро появятся'); });

  var setProfileBtn = $('setProfileBtn');
  if (setProfileBtn) setProfileBtn.addEventListener('click', function () {
    var b = $('chatProfileBtn');
    if (b) b.click();
  });
  var setSounds = $('setSounds');
  if (setSounds) setSounds.addEventListener('click', function () {
    var sw = setSounds.querySelector('.msr-switch');
    if (sw) { sw.classList.toggle('is-on'); toast(sw.classList.contains('is-on') ? 'Звуки включены' : 'Звуки выключены'); }
  });

  /* шапка «Настройки» — имя/аватар из аккаунта */
  var origPanel = window.ChatPanel;
  window.ChatPanel = function () {
    try { origPanel(); } catch (e) {}
    var A = api();
    if (!A || !A.state.me) return;
    var me = A.state.me;
    var nm = $('setName'), al = $('setAlias'), av = $('setAv');
    if (nm) nm.textContent = me.displayName || String(me.alias || '').split('@')[0] || 'Профиль';
    if (al) al.textContent = (me.username ? '@' + me.username + ' · ' : '') + (me.alias || '');
    if (av) {
      if (me.avatar) av.innerHTML = '<img src="' + esc(me.avatar) + '" alt="">';
      else av.textContent = initial(me.displayName || me.alias);
    }
    /* экран звонка: подтягиваем имя из callTitle (его заполняет chat.js) */
    var co = $('callOverlay');
    if (co && !co.hidden) {
      var ct = $('callTitle');
      var t2 = ct ? ct.textContent : '';
      if (t2 && t2 !== 'Звонок') {
        var sn = $('callSideName');
        if (sn) sn.textContent = t2;
        var big = $('callBigAv');
        if (big && !big.querySelector('img')) big.textContent = initial(t2);
        var mAv = document.querySelector('#callMembers .mem-av');
        if (mAv && !mAv.querySelector('img')) mAv.textContent = initial(t2);
      }
    }
  };

  /* ═══════════ ФОРМА СОЗДАНИЯ: доп. поля по концепту ═══════════ */
  var createGroupBtn = $('createGroupBtn');
  var createChannelBtn = $('createChannelBtn');
  function tuneCreateForm(kind) {
    setTimeout(function () { /* применяем ПОСЛЕ openCreateModal в chat.js */
      var wrap = $('cPublicWrap');
      var disc = $('cDiscussRow');
      var inv = $('cInviteRow');
      var lbl = $('cTypeLabel');
      var val = $('cTypeVal');
      if (wrap) {
        wrap.style.display = 'flex'; /* по концепту строка «Тип» видна в обоих случаях */
        var sw = wrap.querySelector('.msr-switch');
        if (sw) sw.style.display = kind === 'channel' ? '' : 'none';
      }
      if (disc) disc.hidden = kind !== 'channel';
      if (inv) inv.hidden = kind !== 'group';
      if (lbl) lbl.textContent = kind === 'channel' ? 'Тип канала' : 'Тип группы';
      if (val) val.textContent = kind === 'channel' ? 'Публичный' : 'Публичная';
    }, 0);
  }
  if (createGroupBtn) createGroupBtn.addEventListener('click', function () { tuneCreateForm('group'); });
  if (createChannelBtn) createChannelBtn.addEventListener('click', function () { tuneCreateForm('channel'); });

  var cPublicWrap = $('cPublicWrap');
  if (cPublicWrap) cPublicWrap.addEventListener('click', function (e) {
    if (e.target.id === 'cPublic') return; /* сам чекбокс обработает клик */
    var cb = $('cPublic');
    if (cb) cb.click();
    var val = $('cTypeVal');
    if (val && cb) val.textContent = cb.checked ? 'Публичный' : 'Приватный';
  });
  var cDiscussRow = $('cDiscussRow');
  if (cDiscussRow) cDiscussRow.addEventListener('click', function () {
    var sw = cDiscussRow.querySelector('.msr-switch');
    if (sw) sw.classList.toggle('is-on');
  });

  /* рельс «Чаты» — сброс панели-закрытия при смене чата */
  var convList = $('convList');
  if (convList) convList.addEventListener('click', function () { ppUserClosed = false; });
})();
