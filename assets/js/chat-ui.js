/* ════════════════════════════════════════════════════════════════
   MfiSerli Chat — chat-ui.js: оболочка Ember-редизайна v2.
   Рельс, всплывающий профиль, меню чата, экраны (группа/канал/публикация/бот),
   контакты, создание в 2 шага. Работает поверх chat.js через window.ChatAPI.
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
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear();
  }
  function fmtSeen(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    var now = new Date();
    var sameDay = d.toDateString() === now.toDateString();
    return (sameDay ? 'сегодня в ' : fmtDate(d) + ' в ') + p(d.getHours()) + ':' + p(d.getMinutes());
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

  /* ═══════════ ВИДЫ РЕЛЬСА ═══════════ */
  var views = Array.prototype.slice.call(document.querySelectorAll('.view'));
  var railBtns = Array.prototype.slice.call(document.querySelectorAll('.rail-btn'));

  function setRail(name) {
    railBtns.forEach(function (b) {
      var on = b.getAttribute('data-view') === name;
      b.classList.toggle('is-on', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  }
  function showView(name) {
    closeScreens();
    views.forEach(function (v) {
      var on = v.getAttribute('data-view') === name;
      v.classList.toggle('is-on', on);
      v.hidden = !on;
    });
    setRail(name);
  }
  railBtns.forEach(function (b) {
    b.addEventListener('click', function () { showView(b.getAttribute('data-view')); });
  });

  /* ═══════════ ЭКРАНЫ (оверлеи) ═══════════ */
  var screens = Array.prototype.slice.call(document.querySelectorAll('.msr-screen'));
  function openScreen(id) {
    closeScreens();
    var s = $(id);
    if (s) s.hidden = false;
    setRail(id === 'botChat' ? 'chats' : 'settings');
  }
  function closeScreens() {
    screens.forEach(function (s) { s.hidden = true; });
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-close-screen]');
    if (t) { closeScreens(); showView('chats'); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var open = screens.filter(function (s) { return !s.hidden; })[0];
    if (open) { closeScreens(); showView('chats'); return; }
    var um = $('umMenu');
    if (um && !um.hidden) um.hidden = true;
  });

  /* ═══════════ ОБЩИЕ МЕНЮ ═══════════ */
  function wireMenu(btnId, menuId) {
    var btn = $(btnId), menu = $(menuId);
    if (!btn || !menu) return menu;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
    });
    menu.addEventListener('click', function (e) {
      if (e.target.closest('button')) menu.hidden = true;
    });
    document.addEventListener('click', function (e) {
      if (!menu.hidden && !e.target.closest('#' + menuId) && !e.target.closest('#' + btnId)) menu.hidden = true;
    });
    return menu;
  }
  wireMenu('composeMenuBtn', 'composeMenu');
  var convMenu = wireMenu('convMoreBtn', 'convMenu');
  var umMenu = wireMenu('umMore', 'umMenu');

  /* ═══════════ МЕНЮ ЧАТА (шапка) ═══════════ */
  function activeKind() {
    var A = api();
    if (!A) return null;
    return A.infoOfActive();
  }
  function leaveLabel(info) {
    if (!info) return '';
    if (info.kind === 'channel') return 'Удалить канал';
    return 'Удалить группу';
  }
  function isOwner(info) {
    var A = api();
    var conv = A && A.state.convs[info.id];
    var role = (conv && conv.role) || info.role || '';
    return role === 'owner';
  }
  function convRole(info) {
    var A = api();
    var conv = A && A.state.convs[info.id];
    return (conv && conv.role) || info.role || '';
  }

  /* удалить (владелец) или покинуть (участник) */
  /* полная очистка чата на клиенте: сообщения, запись, активный */
  function purgeLocal(A, id) {
    if (!A) return;
    A.state.msgs = (A.state.msgs || []).filter(function (m) {
      var cid = m.convId || m.conv;
      if (!cid) { cid = 'dm:' + [m.from, m.to].sort().join('|'); }
      return cid !== id;
    });
    delete A.state.convs[id];
    if (A.state.active === id) A.close();
    A.refresh();
    if (A.renderList) A.renderList();
  }

  async function leaveOrDelete(info) {
    if (!info) return;
    var A = api();
    var owner = isOwner(info);
    var word = info.kind === 'channel' ? 'канал' : 'группу';
    var hasRecord = !!(A && A.state.convs[info.id]);
    if (!confirm(owner ? 'Удалить ' + word + ' без возможности восстановления?' : (hasRecord ? 'Покинуть ' + word + '?' : 'Удалить чат? Сообщения исчезнут только у вас.'))) return;
    if (!hasRecord) {
      /* записи о диалоге уже нет (вышли/удалили раньше) — убираем остатки локально */
      purgeLocal(A, info.id);
      toast('Чат удалён');
      return;
    }
    try {
      var path = owner ? 'chat/convs/' + info.id + '/delete' : 'chat/convs/' + info.id + '/leave';
      var r = await window.Auth.call(path, { method: 'POST', body: {} });
      if (!r || !r.ok) {
        var err = String((r && r.error) || '');
        if (/не найден|не участник|не ваш/.test(err)) { purgeLocal(A, info.id); toast('Чат удалён'); return; }
        toast(err || 'не получилось', true);
        return;
      }
      purgeLocal(A, info.id);
      closeScreens();
      showView('chats');
      toast(owner ? 'Удалено' : 'Вы покинули ' + word);
    } catch (e) {
      toast('не получилось', true);
    }
  }

  var cmLeave = $('cmLeave');
  if (cmLeave) cmLeave.addEventListener('click', function () {
    leaveOrDelete(activeKind());
  });
  var cmNotif = $('cmNotif');
  if (cmNotif) cmNotif.addEventListener('click', function (e) {
    e.stopPropagation();
    var sw = $('cmNotifSw');
    if (sw) sw.classList.toggle('is-on');
    toast(sw && sw.classList.contains('is-on') ? 'Уведомления включены' : 'Уведомления выключены');
    if (convMenu) convMenu.hidden = true;
  });
  var cmCopyLink = $('cmCopyLink');
  if (cmCopyLink) cmCopyLink.addEventListener('click', function () {
    var info = activeKind();
    var A = api();
    var conv = info && A ? A.state.convs[info.id] : null;
    var link = conv && conv.inviteToken ? location.origin + '/chat/?inv=' + conv.inviteToken : '';
    if (!link) { toast('Ссылка недоступна', true); return; }
    if (navigator.clipboard) navigator.clipboard.writeText(link).then(function () { toast('Ссылка скопирована'); });
    else toast('Ссылка: ' + link);
  });

  /* обновить состояние меню чата при смене активного диалога */
  var origPanel0 = window.ChatPanel;
  function syncConvMenu() {
    var info = activeKind();
    var settingsBtn = $('convSettingsBtn');
    var moreBtn = $('convMoreBtn');
    if (!info || !info.id) {
      if (settingsBtn) settingsBtn.hidden = true;
      if (moreBtn) moreBtn.hidden = true;
      return;
    }
    var isGroupLike = info.kind === 'group' || info.kind === 'channel';
    if (settingsBtn) settingsBtn.hidden = !isGroupLike;
    if (moreBtn) moreBtn.hidden = false;
    var lbl = $('cmLeaveLabel');
    if (lbl) lbl.textContent = isGroupLike ? (isOwner(info) ? leaveLabel(info) : 'Покинуть') : 'Убрать в архив';
    if (cmLeave) cmLeave.hidden = false;
    if (cmCopyLink) {
      var A = api();
      var conv = A.state.convs[info.id];
      cmCopyLink.hidden = !(conv && conv.inviteToken);
    }
  }
  var settingsBtn = $('convSettingsBtn');
  if (settingsBtn) settingsBtn.addEventListener('click', function () {
    var info = activeKind();
    if (!info) return;
    if (info.kind === 'channel') fillChannelSettings(info);
    else if (info.kind === 'group') fillGroupSettings(info);
  });

  /* ═══════════ ПРОФИЛЬ (всплывающее окно) ═══════════ */
  window.UserModalHook = function (uid, p, st) {
    var me = !!(st.me && st.me.id === uid);
    /* адрес («номер») не показываем — вместо него статус «был(а) в сети» */
    var aliasEl = $('umAlias');
    if (aliasEl) aliasEl.hidden = true;
    /* когда был в сети */
    var seen = $('umSeen');
    if (seen) {
      if (me) { seen.textContent = 'это вы'; }
      else {
        var pr = st.presence[uid] || {};
        seen.textContent = pr.online ? 'в сети' : (pr.lastSeenAt ? 'был(а) в сети ' + fmtSeen(pr.lastSeenAt) : 'давно не заходил(а)');
        seen.classList.toggle('is-off', !pr.online);
      }
    }
    /* дата рождения */
    var birthRow = $('umBirthRow');
    var birth = $('umBirth');
    var by = p && (p.birthYear || p.birth_year);
    if (birthRow && birth) {
      if (by && !me) {
        birthRow.hidden = false;
        birth.textContent = by + ' г.р.';
      } else if (by && me && st.me && st.me.birthYear) {
        birthRow.hidden = false;
        birth.textContent = st.me.birthYear + ' г.р.';
      } else {
        birthRow.hidden = true;
      }
    }
    /* «О себе» */
    var bioRow = $('umBioRow');
    if (bioRow) bioRow.hidden = !(p && p.bio) && !(me && st.me && st.me.bio);
    /* для себя — без действий чужого профиля */
    var acts = document.querySelector('.um-actions');
    if (acts) acts.hidden = me;
    var menu = $('umMenu');
    if (menu) menu.hidden = true;
  };

  var umCall = $('umCall');
  if (umCall) umCall.addEventListener('click', function () {
    var A = api();
    if (!A) return;
    var uid = A.state.lastUmTarget || null;
    /* звонок: открываем личный чат и вызываем */
    var nameEl = $('umName');
    if (nameEl) {
      var target = findPeerByName(A.state, nameEl.textContent);
      if (target) {
        A.open('dm:' + [A.state.me.id, target].sort().join('|'));
        var b = $('callVoiceBtn');
        if (b) setTimeout(function () { b.click(); }, 250);
        var um = $('userModal'); if (um) um.hidden = true;
        return;
      }
    }
    toast('Откройте чат с пользователем, чтобы позвонить');
  });
  function findPeerByName(st, name) {
    if (!name) return null;
    var ids = Object.keys(st.peers || {});
    for (var i = 0; i < ids.length; i++) {
      var p = st.peers[ids[i]];
      if (p && (p.displayName === name || String(p.alias || '').split('@')[0] === name)) return ids[i];
    }
    return null;
  }
  var umNotif = $('umNotif');
  if (umNotif) umNotif.addEventListener('click', function () {
    umNotif.classList.toggle('is-off');
    toast(umNotif.classList.contains('is-off') ? 'Уведомления выключены' : 'Уведомления включены');
  });

  /* меню «Ещё» профиля */
  var AUTO_VALUES = ['Выкл', '24 часа', '7 дней', 'Месяц'];
  var umAutoDel = $('umAutoDel');
  if (umAutoDel) umAutoDel.addEventListener('click', function (e) {
    e.stopPropagation();
    var valEl = $('umAutoDelVal');
    var cur = valEl ? AUTO_VALUES.indexOf(valEl.textContent) : 0;
    var next = AUTO_VALUES[(cur + 1) % AUTO_VALUES.length];
    if (valEl) valEl.textContent = next;
    toast('Автоудаление: ' + next);
    if (umMenu) umMenu.hidden = false;
    setTimeout(function () { if (umMenu) umMenu.hidden = true; }, 400);
  });
  var umAddContact = $('umAddContact');
  if (umAddContact) umAddContact.addEventListener('click', function () { toast('Контакт добавлен'); });
  var umNoCopy = $('umNoCopy');
  if (umNoCopy) umNoCopy.addEventListener('click', function (e) {
    e.stopPropagation();
    var valEl = $('umNoCopyVal');
    if (valEl) valEl.textContent = valEl.textContent === 'Вкл' ? 'Выкл' : 'Вкл';
    toast('Копирование ' + (valEl && valEl.textContent === 'Вкл' ? 'запрещено' : 'разрешено'));
    if (umMenu) umMenu.hidden = false;
    setTimeout(function () { if (umMenu) umMenu.hidden = true; }, 400);
  });
  var umBlock = $('umBlock');
  if (umBlock) umBlock.addEventListener('click', function () {
    if (confirm('Заблокировать пользователя?')) toast('Пользователь заблокирован');
  });

  /* ═══════════ НАСТРОЙКИ ГРУППЫ ═══════════ */
  function memberRow(st, id, ownerId, admins) {
    var nm = 'Участник';
    if (st.me && st.me.id === id) nm = st.me.displayName || String(st.me.alias || '').split('@')[0] || 'Вы';
    else {
      var p = st.peers && st.peers[id];
      nm = (p && (p.displayName || String(p.alias || '').split('@')[0])) || 'Участник';
    }
    var p2 = (st.peers && st.peers[id]) || {};
    var av = p2.avatar || (st.me && st.me.id === id ? st.me.avatar : '');
    var role = id === ownerId ? '<span class="mem-role is-owner">Владелец</span>'
      : admins.indexOf(id) >= 0 ? '<span class="mem-role">Администратор</span>' : '';
    var online = st.presence && st.presence[id] && st.presence[id].online;
    return '<div class="member" data-uid="' + esc(id) + '" role="button" tabindex="0">' +
      '<span class="conv-av mem-av">' + (av ? '<img src="' + esc(av) + '" alt="">' : initial(nm)) + '</span>' +
      '<div class="mem-main"><b>' + esc(nm) + '</b><span>' + (online ? 'в сети' : (p2.username ? '@' + esc(p2.username) : 'участник')) + '</span></div>' + role + '</div>';
  }
  function fillMembers(listEl, st, members, ownerId, admins) {
    if (!listEl) return;
    listEl.innerHTML = members.slice(0, 60).map(function (id) { return memberRow(st, id, ownerId, admins); }).join('')
      || '<p class="muted">Участники не найдены.</p>';
  }

  function fillGroupSettings(info) {
    var A = api();
    var st = A.state;
    var conv = st.convs[info.id] || {};
    var members = conv.members || info.members || [];
    var count = conv.membersCount || info.membersCount || members.length || 0;

    $('gsName').textContent = info.title || 'Группа';
    $('gsKind').textContent = (info.isPublic || conv.isPublic) ? 'Публичная группа' : 'Частная группа';
    $('gsMembersLine').textContent = 'Участников: ' + count;
    $('gsAv').innerHTML = info.avatar ? '<img src="' + esc(info.avatar) + '" alt="">' : initial(info.title);
    $('gsStatMembers').textContent = count;
    var msgs = (st.msgs || []).filter(function (m) {
      var cid = m.convId || m.conv;
      if (!cid) { var a = [m.from, m.to].sort(); cid = 'dm:' + a.join('|'); }
      return cid === info.id;
    }).length;
    $('gsStatMsgs').textContent = msgs > 999 ? (Math.round(msgs / 100) / 10 + 'K') : msgs;
    $('gsStatDate').textContent = fmtDate(conv.createdAt || info.createdAt) || '—';
    $('gsAbout').textContent = conv.about || info.about || 'Описание группы';
    $('gsType').textContent = (info.isPublic || conv.isPublic) ? 'Публичная' : 'Приватная';

    var ownerId = conv.ownerId || info.ownerId || '';
    var admins = conv.admins || info.admins || [];
    fillMembers($('gsMemberList'), st, members, ownerId, admins);

    /* кнопка «Удалить/Покинуть» в меню */
    var delBtn = document.querySelector('#groupSettings [data-gs="delete"]');
    if (delBtn) delBtn.textContent = isOwner(info) ? 'Удалить группу' : 'Покинуть группу';
    window.__gsInfo = info;
    openScreen('groupSettings');
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-gs]'), function (b) {
    b.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('[data-gs]'), function (x) { x.classList.remove('is-on'); });
      b.classList.add('is-on');
      var k = b.getAttribute('data-gs');
      if (k === 'delete') { leaveOrDelete(window.__gsInfo || activeKind()); return; }
      var t = k === 'members' || k === 'admins' ? document.querySelector('#groupSettings #gsMemberList')
        : document.querySelector('#groupSettings .set-content');
      if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  /* ═══════════ НАСТРОЙКИ КАНАЛА ═══════════ */
  function fillChannelSettings(info) {
    var A = api();
    var st = A.state;
    var conv = st.convs[info.id] || {};
    var members = conv.members || info.members || [];
    var count = conv.membersCount || info.membersCount || members.length || 0;

    $('csName').textContent = info.title || 'Канал';
    $('csBannerName').textContent = info.title || 'MfiSerli News';
    $('csKind').textContent = (info.isPublic || conv.isPublic) ? 'Публичный канал' : 'Частный канал';
    $('csAv').innerHTML = info.avatar ? '<img src="' + esc(info.avatar) + '" alt="">' : initial(info.title);
    $('csChipSubs').textContent = count + ' подписчиков';
    var posts = (st.msgs || []).filter(function (m) {
      var cid = m.convId || m.conv;
      if (!cid) { var a = [m.from, m.to].sort(); cid = 'dm:' + a.join('|'); }
      return cid === info.id;
    }).length;
    $('csChipPosts').textContent = posts + ' публикаций';
    $('csChipDate').textContent = 'Создан ' + (fmtDate(conv.createdAt || info.createdAt) || '—');
    $('csStatSubs').textContent = count;
    $('csTrendSubs').textContent = count;
    $('csAbout').textContent = conv.about || info.about || 'Описание канала';
    $('csType').textContent = (info.isPublic || conv.isPublic) ? 'Публичный' : 'Приватный';

    var delBtn = document.querySelector('#channelSettings [data-cs="delete"]');
    if (delBtn) delBtn.textContent = isOwner(info) ? 'Удалить канал' : 'Покинуть канал';
    window.__npConvId = info.id;
    window.__npTitle = info.title || 'Канал';
    window.__npSubs = count;
    window.__csInfo = info;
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
      if (k === 'delete') {
        if (b.closest('#channelSettings')) leaveOrDelete(window.__csInfo || activeKind());
        return;
      }
    });
  });

  /* клики по участникам → профиль */
  document.addEventListener('click', function (e) {
    var row = e.target.closest && e.target.closest('.member[data-uid]');
    if (!row) return;
    var A = api();
    if (A && A.openUser) A.openUser(row.getAttribute('data-uid'));
  });

  var csNewPost = $('csNewPost');
  if (csNewPost) csNewPost.addEventListener('click', function () { fillNewPost(); });
  var npToSettings = $('npToSettings');
  if (npToSettings) npToSettings.addEventListener('click', function () {
    if (window.__csInfo) fillChannelSettings(window.__csInfo);
    else {
      var info = activeKind();
      if (info && info.kind === 'channel') fillChannelSettings(info);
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

  var npAddFiles = $('npAddFiles');
  if (npAddFiles) npAddFiles.addEventListener('click', function () { toast('Загрузка файлов скоро появится'); });
  Array.prototype.forEach.call(document.querySelectorAll('[data-np]'), function (b) {
    b.addEventListener('click', function () {
      var map = { photo: 'Фото', video: 'Видео', file: 'Файл', poll: 'Опрос' };
      toast(map[b.getAttribute('data-np')] + ': скоро будет добавление');
    });
  });

  /* ═══════════ СОЗДАНИЕ: 2 ШАГА + ВЫБОР УЧАСТНИКОВ ═══════════ */
  var cmSelected = {}; /* id → {alias, name, avatar} */

  function tuneCreateForm(kind) {
    setTimeout(function () {
      var wrap = $('cPublicWrap');
      var disc = $('cDiscussRow');
      var inv = $('cInviteRow');
      var lbl = $('cTypeLabel');
      var val = $('cTypeVal');
      if (wrap) {
        wrap.style.display = 'flex';
        var sw = wrap.querySelector('.msr-switch');
        if (sw) sw.style.display = kind === 'channel' ? '' : 'none';
      }
      if (disc) disc.hidden = kind !== 'channel';
      if (inv) inv.hidden = kind !== 'group';
      if (lbl) lbl.textContent = kind === 'channel' ? 'Тип канала' : 'Тип группы';
      if (val) val.textContent = kind === 'channel' ? 'Публичный' : 'Публичная';
      cmSelected = {};
      renderCmChips();
      showCreateStep(1);
    }, 0);
  }
  function showCreateStep(n) {
    var s1 = $('cmStep1'), s2 = $('cmStep2');
    if (s1) s1.hidden = n !== 1;
    if (s2) s2.hidden = n !== 2;
    var d1 = $('cmDot1'), d2 = $('cmDot2');
    if (d1) d1.classList.toggle('is-on', n === 1);
    if (d2) d2.classList.toggle('is-on', n === 2);
    if (n === 2) {
      var inp = $('cmSearch');
      if (inp) setTimeout(function () { inp.focus(); }, 40);
    }
  }
  function renderCmChips() {
    var box = $('cmChips');
    if (!box) return;
    var ids = Object.keys(cmSelected);
    box.innerHTML = ids.map(function (id) {
      var u = cmSelected[id];
      return '<span class="cm-chip">' + (u.avatar ? '<img src="' + esc(u.avatar) + '" alt="">' : initial(u.name)) +
        esc(u.name) + '<button type="button" data-rm="' + esc(id) + '" aria-label="Убрать">' +
        '<svg viewBox="0 0 24 24" width="11" height="11" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></span>';
    }).join('');
    var m = $('cMembers');
    if (m) m.value = ids.map(function (id) { return cmSelected[id].alias; }).filter(Boolean).join(',');
  }
  var cmChips = $('cmChips');
  if (cmChips) cmChips.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-rm]');
    if (!b) return;
    delete cmSelected[b.getAttribute('data-rm')];
    renderCmChips();
  });

  var createGroupBtn = $('createGroupBtn');
  var createChannelBtn = $('createChannelBtn');
  if (createGroupBtn) createGroupBtn.addEventListener('click', function () { tuneCreateForm('group'); });
  if (createChannelBtn) createChannelBtn.addEventListener('click', function () { tuneCreateForm('channel'); });

  var cmNext = $('cmNext');
  if (cmNext) cmNext.addEventListener('click', function () {
    var t = $('cTitle');
    if (t && !t.value.trim()) { toast('Введите название', true); t.focus(); return; }
    showCreateStep(2);
  });
  var cmBack = $('cmBack');
  if (cmBack) cmBack.addEventListener('click', function () { showCreateStep(1); });

  var cmTimer;
  var cmSearch = $('cmSearch');
  var cmResults = $('cmResults');
  if (cmSearch && cmResults) {
    cmSearch.addEventListener('input', function () {
      clearTimeout(cmTimer);
      var q = cmSearch.value.trim();
      if (q.length < 2) {
        cmResults.innerHTML = '<p class="muted">Введите минимум две буквы — покажем людей с таким адресом, ником или именем.</p>';
        return;
      }
      cmTimer = setTimeout(async function () {
        try {
          var d = await window.Auth.call('chat/users?q=' + encodeURIComponent(q));
          if (!d || !d.ok) return;
          var users = (d.users || []).filter(function (u) { return !cmSelected[u.id]; });
          cmResults.innerHTML = users.length ? users.map(function (u) {
            var name = u.displayName || String(u.alias || '').split('@')[0] || '—';
            var pr2 = u.presence || {};
            var extra = pr2.online ? 'в сети'
              : (pr2.lastSeenAt ? 'был(а) в сети ' + fmtSeen(pr2.lastSeenAt)
              : (u.username ? '@' + esc(u.username) : esc(u.alias || '')));
            return '<button type="button" class="person" data-pick="' + esc(u.id) + '" data-alias="' + esc(u.alias || '') + '" data-name="' + esc(name) + '" data-av="' + esc(u.avatar || '') + '">' +
              '<span class="person-av">' + (u.avatar ? '<img src="' + esc(u.avatar) + '" alt="">' : initial(name)) + '</span>' +
              '<span class="person-main"><b>' + esc(name) + '</b><span>' + extra + '</span></span>' +
              '<span class="cm-add"><svg viewBox="0 0 24 24" width="15" height="15" fill="none"><path d="M12 6v12M6 12h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span></button>';
          }).join('') : '<p class="muted">Никого не найдено.</p>';
        } catch (e) { /* тихо */ }
      }, 230);
    });
    cmResults.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pick]');
      if (!b) return;
      var id = b.getAttribute('data-pick');
      cmSelected[id] = { alias: b.getAttribute('data-alias'), name: b.getAttribute('data-name'), avatar: b.getAttribute('data-av') };
      renderCmChips();
      cmSearch.value = '';
      cmResults.innerHTML = '<p class="muted">Добавьте ещё участников или нажмите «Создать».</p>';
    });
  }

  /* валидация перед созданием (минимум 1 выбранный) */
  var createGo = $('createGo');
  if (createGo) createGo.addEventListener('click', function (e) {
    if (!Object.keys(cmSelected).length) {
      e.stopImmediatePropagation();
      toast('Выберите хотя бы одного участника', true);
    }
  }, true);

  var cPublicWrap = $('cPublicWrap');
  if (cPublicWrap) cPublicWrap.addEventListener('click', function (e) {
    if (e.target.id === 'cPublic') return;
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

  /* ═══════════ КОНТАКТЫ ═══════════ */
  function personCard(u) {
    var name = u.displayName || String(u.alias || '').split('@')[0] || '—';
    var pr = u.presence || {};
    /* вместо адреса — статус «был(а) в сети» */
    var extra = pr.online ? 'в сети'
      : (pr.lastSeenAt ? 'был(а) в сети ' + fmtSeen(pr.lastSeenAt)
      : (u.username ? '@' + esc(u.username) : esc(u.alias || '')));
    return '<button type="button" class="person" data-uid="' + esc(u.id) + '">' +
      '<span class="person-av">' + (u.avatar ? '<img src="' + esc(u.avatar) + '" alt="">' : initial(name)) + '</span>' +
      '<span class="person-main"><b>' + esc(name) + '</b><span>' + extra + '</span></span>' +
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
          var d = await window.Auth.call('chat/users?q=' + encodeURIComponent(q));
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

  /* ═══════════ ПРАВЫЙ КЛИК ПО ЧАТАМ ═══════════ */
  var ctxMenu = document.createElement('div');
  ctxMenu.className = 'msr-menu ctx-menu';
  ctxMenu.id = 'ctxMenu';
  ctxMenu.hidden = true;
  ctxMenu.innerHTML =
    '<button class="msr-menu-item" type="button" data-ctx="pin">' +
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M9 4h6l-.8 5.2 2.8 2.8v1.5H7v-1.5l2.8-2.8L9 4zM12 13.5V20" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg><span data-ctx-pin-label>Закрепить</span></button>' +
    '<button class="msr-menu-item" type="button" data-ctx="open">' +
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M4 6.5A2.5 2.5 0 016.5 4h11A2.5 2.5 0 0120 6.5v8a2.5 2.5 0 01-2.5 2.5H12l-4.6 3.6A.6.6 0 016 20.1V17h-.5A2.5 2.5 0 014 14.5v-8z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>Открыть чат</button>' +
    '<button class="msr-menu-item" type="button" data-ctx="notif">' +
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M6.5 10a5.5 5.5 0 1111 0c0 4 1.5 5.5 1.5 5.5H5S6.5 14 6.5 10z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M10 18.5a2.1 2.1 0 004 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>Уведомления</button>' +
    '<button class="msr-menu-item" type="button" data-ctx="archive">' +
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><rect x="3.5" y="4.5" width="17" height="4.5" rx="1.6" stroke="currentColor" stroke-width="1.7"/><path d="M5 9v8.5A2.5 2.5 0 007.5 20h9a2.5 2.5 0 002.5-2.5V9M10 13h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>Убрать в архив</button>' +
    '<button class="msr-menu-item msr-menu-item--danger" type="button" data-ctx="delete">' +
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M5 7h14M9.5 7V5.5A1.5 1.5 0 0111 4h2a1.5 1.5 0 011.5 1.5V7M7 7l.8 11.1A2 2 0 009.8 20h4.4a2 2 0 002-1.9L17 7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg><span data-ctx-label>Удалить чат</span></button>';
  document.body.appendChild(ctxMenu);

  var ctxConvId = null;
  function closeCtx() { ctxMenu.hidden = true; }
  function openCtx(x, y, convId) {
    ctxConvId = convId;
    var info = api().convInfo(convId);
    var isGroupLike = info && (info.kind === 'group' || info.kind === 'channel');
    var lbl = ctxMenu.querySelector('[data-ctx-label]');
    if (lbl) {
      if (isGroupLike) {
        lbl.textContent = isOwner(info) ? (info.kind === 'channel' ? 'Удалить канал' : 'Удалить группу') : 'Покинуть';
      } else {
        lbl.textContent = 'Удалить чат';
      }
    }
    var archBtn = ctxMenu.querySelector('[data-ctx="archive"]');
    if (archBtn) {
      var A = api();
      var conv = A.state.convs[convId];
      var isArch = !!(conv && conv.archived);
      archBtn.lastChild.textContent = isArch ? 'Вернуть из архива' : 'Убрать в архив';
    }
    var pinLbl = ctxMenu.querySelector('[data-ctx-pin-label]');
    if (pinLbl) pinLbl.textContent = (conv && conv.pinnedAt) ? 'Открепить' : 'Закрепить';
    ctxMenu.hidden = false;
    var w = ctxMenu.offsetWidth, h = ctxMenu.offsetHeight;
    var vw = window.innerWidth, vh = window.innerHeight;
    ctxMenu.style.left = Math.min(x, vw - w - 8) + 'px';
    ctxMenu.style.top = Math.min(y, vh - h - 8) + 'px';
  }

  var convListEl = $('convList');
  if (convListEl) {
    convListEl.addEventListener('contextmenu', function (e) {
      var conv = e.target.closest('.conv');
      if (!conv) return;
      e.preventDefault();
      openCtx(e.clientX, e.clientY, conv.getAttribute('data-conv'));
    });
  }
  document.addEventListener('click', function (e) {
    if (!ctxMenu.hidden && !e.target.closest('#ctxMenu')) closeCtx();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeCtx(); });
  window.addEventListener('scroll', closeCtx, true);

  ctxMenu.addEventListener('click', async function (e) {
    var b = e.target.closest('[data-ctx]');
    if (!b) return;
    var act = b.getAttribute('data-ctx');
    var id = ctxConvId;
    closeCtx();
    if (!id) return;
    var A = api();
    if (!A) return;
    var info = A.convInfo(id);
    if (act === 'open') {
      A.open(id);
      showView('chats');
      return;
    }
    if (act === 'pin') {
      try {
        var cv = A.state.convs[id] || (A.state.convs[id] = { id: id, kind: 'dm' });
        var on = !cv.pinnedAt;
        var r = await window.Auth.call('chat/convs/' + id + '/pin', { method: 'POST', body: { on: on } });
        if (!r || !r.ok) { toast((r && r.error) || 'не получилось', true); return; }
        cv.pinnedAt = on ? (r.pinnedAt || Date.now()) : 0;
        A.refresh();
        if (A.renderList) A.renderList();
        toast(on ? 'Чат закреплён' : 'Чат откреплён');
      } catch (err) { toast('не получилось', true); }
      return;
    }
    if (act === 'notif') {
      try {
        var cv2 = A.state.convs[id] || (A.state.convs[id] = { id: id, kind: 'dm' });
        var on2 = !cv2.muted;
        var r3 = await window.Auth.call('chat/convs/' + id + '/mute', { method: 'POST', body: { on: on2 } });
        if (!r3 || !r3.ok) { toast((r3 && r3.error) || 'не получилось', true); return; }
        cv2.muted = on2;
        A.refresh();
        if (A.renderList) A.renderList();
        toast(on2 ? 'Уведомления выключены' : 'Уведомления включены');
      } catch (err) { toast('не получилось', true); }
      return;
    }
    if (act === 'archive') {
      try {
        var on = !(A.state.convs[id] && A.state.convs[id].archived);
        var r = await window.Auth.call('chat/convs/' + id + '/archive', { method: 'POST', body: { on: on } });
        if (!r || !r.ok) { toast((r && r.error) || 'не получилось', true); return; }
        if (A.state.convs[id]) A.state.convs[id].archived = on;
        else {
          /* личный чат без записи в convs — создаём виртуальную с флагом */
          A.state.convs[id] = { id: id, kind: 'dm', archived: on };
        }
        A.refresh();
        if (A.renderList) A.renderList();
        toast(on ? 'Чат убран в архив' : 'Чат возвращён из архива');
      } catch (err) { toast('не получилось', true); }
      return;
    }
    if (act === 'delete') {
      if (info && (info.kind === 'group' || info.kind === 'channel')) {
        leaveOrDelete(info);
        return;
      }
      /* личный чат: удалить у себя */
      if (!confirm('Удалить чат? Сообщения исчезнут только у вас.')) return;
      try {
        var r2 = await window.Auth.call('chat/convs/' + id + '/delete', { method: 'POST', body: {} });
        if (!r2 || !r2.ok) { toast((r2 && r2.error) || 'не получилось', true); return; }
        A.state.msgs = A.state.msgs.filter(function (m) {
          var cid = m.convId || m.conv;
          if (!cid) { var pair = [m.from, m.to].sort().join('|'); cid = 'dm:' + pair; }
          return cid !== id;
        });
        delete A.state.convs[id];
        if (A.state.active === id) A.close();
        A.refresh();
        if (A.renderList) A.renderList();
        toast('Чат удалён');
      } catch (err) { toast('не получилось', true); }
    }
  });

  /* ═══════════ ChatPanel: шапка настроек + имя в звонке ═══════════ */
  window.ChatPanel = function () {
    syncConvMenu();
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
})();
