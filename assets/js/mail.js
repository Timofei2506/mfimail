/* ==========================================================================
   MfiSerli — временная почта
   Браузер разговаривает только со своим доменом: /api/tmpmail/* проксирует
   server.js, потому что у внешнего почтового API нет CORS.
   Адрес и токен доступа хранятся в localStorage, чтобы ящик жил после
   перезагрузки страницы.
   ========================================================================== */
(function () {
  'use strict';

  /* если человек вошёл в аккаунт — работаем со своим ящиком (/api/me/mail),
     иначе остаётся старый режим общего адреса /api/mail */
  /* своя база API: на домене почты — относительная, на внешнем — полный адрес */
  var BASE = (function () {
    if (window.MFIMAIL_API) return String(window.MFIMAIL_API).replace(/\/$/, '') + '/api/';
    var h = location.hostname;
    if (h === 'mfimail.de5.net' || h === 'localhost' || h === '127.0.0.1') return '/api/';
    return 'https://mfiserli.de5.net/api/';
  })();
  var API = (localStorage.getItem('mfimail.token') ? BASE + 'me/mail/' : BASE + 'mail/');
  var TOKEN = localStorage.getItem('mfimail.token') || '';
  var LS_ADDR = 'mfi_mail_address_v2';
  var LS_DOM = 'mfi_mail_domain';
  var LS_SEEN = 'mfi_mail_seen';
  var POLL_MS = 8000;

  var el = {
    addr: document.getElementById('addrValue'),
    copy: document.getElementById('copyBtn'),
    newBtn: document.getElementById('newBtn'),
    refresh: document.getElementById('refreshBtn'),
    del: document.getElementById('delBtn'),
    count: document.getElementById('msgCount'),
    poll: document.getElementById('pollState'),
    domains: document.getElementById('domainChips'),
    status: document.getElementById('addrStatus'),
    list: document.getElementById('msgList'),
    empty: document.getElementById('emptyState'),
    auto: document.getElementById('autoBtn'),
    reader: document.getElementById('reader'),
    rFrom: document.getElementById('readerFrom'),
    rSubject: document.getElementById('readerSubject'),
    rDate: document.getElementById('readerDate'),
    rBody: document.getElementById('readerBody'),
    rDel: document.getElementById('readerDelete'),
    rSize: document.getElementById('readerSize'),
    toast: document.getElementById('toast'),
  };

  var state = {
    address: localStorage.getItem(LS_ADDR) || '',
    domain: localStorage.getItem(LS_DOM) || '',
    seen: (function () {
      try {
        return JSON.parse(localStorage.getItem(LS_SEEN) || '[]') || [];
      } catch (e) {
        return [];
      }
    })(),
    messages: [],
    openId: null,
    timer: null,
    busy: false,
  };

  /* ---------- мелочи ---------- */

  var toastTimer;
  function toast(text, isError) {
    if (!el.toast) return;
    el.toast.textContent = text;
    el.toast.classList.toggle('is-error', !!isError);
    el.toast.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.remove('is-on');
    }, 2600);
  }

  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var now = new Date();
    var sameDay = d.toDateString() === now.toDateString();
    var t = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    if (sameDay) return t;
    var day = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    return day + ', ' + t;
  }

  function fmtSize(n) {
    if (!n) return '';
    if (n < 1024) return n + ' Б';
    if (n < 1048576) return Math.round(n / 1024) + ' КБ';
    return (n / 1048576).toFixed(1) + ' МБ';
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function api(path, opts) {
    opts = opts || {};
    var headers = { Accept: 'application/json' };
    if (TOKEN) headers.Authorization = 'Bearer ' + TOKEN;
    if (opts.body) headers['Content-Type'] = 'application/json';

    var res = await fetch(API + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });

    var data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = { ok: false, error: 'сервер вернул неожиданный ответ' };
    }
    if (res.status === 401 && TOKEN) {
      localStorage.removeItem('mfimail.token');
      location.href = '/login/';
      throw new Error('сессия истекла');
    }
    if (!res.ok || (data && data.ok === false)) {
      var err = new Error((data && data.error) || 'ошибка ' + res.status);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ---------- сохранение состояния ---------- */

  function persist() {
    if (state.address) localStorage.setItem(LS_ADDR, state.address);
    else localStorage.removeItem(LS_ADDR);
    try {
      localStorage.setItem(LS_SEEN, JSON.stringify(state.seen.slice(-400)));
    } catch (e) {}
    if (state.domain) localStorage.setItem(LS_DOM, state.domain);
    else localStorage.removeItem(LS_DOM);
  }

  function paintAddress() {
    if (!el.addr) return;
    if (state.address) {
      el.addr.textContent = state.address;
      el.addr.classList.remove('is-new');
      /* перезапуск анимации */
      void el.addr.offsetWidth;
      el.addr.classList.add('is-new');
      if (el.copy) el.copy.hidden = false;
      if (el.del) el.del.hidden = false;
    } else {
      el.addr.textContent = '—';
      if (el.copy) el.copy.hidden = true;
      if (el.del) el.del.hidden = true;
    }
  }

  /* ---------- домены ---------- */

  async function loadDomains() {
    if (!el.domains) return;
    try {
      var d = await api('domains');
      el.domains.innerHTML = '';
      var note = document.getElementById('domainNote');
      if (note) note.textContent = d.owner ? 'постоянный адрес: ' + d.owner : (d.own ? 'домен — ' + d.own : '');
      (d.domains || []).forEach(function (dom) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        b.textContent = dom;
        b.setAttribute('aria-pressed', dom === (state.domain || d.own) ? 'true' : 'false');
        b.addEventListener('click', function () {
          state.domain = dom;
          persist();
          Array.prototype.forEach.call(el.domains.children, function (c) {
            c.setAttribute('aria-pressed', c === b ? 'true' : 'false');
          });
          toast('Домен: ' + dom);
        });
        el.domains.appendChild(b);
      });
    } catch (e) {
      /* домены не критичны */
    }
  }

  /* ---------- постоянный адрес владельца ---------- */

  async function useOwnerAddress() {
    if (state.busy) return;
    state.busy = true;
    if (el.status) el.status.hidden = false;
    if (el.addr && !state.address) el.addr.textContent = 'открываю постоянный адрес…';
    try {
      var d = await api('create', { method: 'POST', body: { label: 'owner', domain: '' } });
      state.address = d.address;
      state.domain = d.domain || state.domain;
      state.messages = [];
      state.seen = [];
      persist();
      paintAddress();
      renderList();
      setCount(0);
      startPolling();
      toast('Это ваш постоянный адрес: ' + d.address);
    } catch (e) {
      toast(e.message || 'не удалось открыть адрес', true);
    } finally {
      state.busy = false;
      if (el.status) el.status.hidden = true;
      if (!state.address && el.addr) el.addr.textContent = '—';
    }
  }

  /* ---------- создание ящика ---------- */

  async function createMailbox() {
    if (state.busy) return;
    state.busy = true;
    if (el.newBtn) el.newBtn.classList.add('is-busy');
    if (el.status) el.status.hidden = false;
    if (el.addr && !state.address) el.addr.textContent = 'создаю ящик…';
    try {
      var d = await api('create', { method: 'POST', body: { label: state.label || undefined, domain: state.domain || undefined } });
      state.address = d.address;
      state.domain = d.domain || state.domain;
      state.messages = [];
      persist();
      paintAddress();
      await loadDomains();
      renderList();
      setCount(0);
      startPolling();
      toast('Ящик готов: ' + d.address);
    } catch (e) {
      toast(e.message || 'не удалось создать ящик', true);
    } finally {
      state.busy = false;
      if (el.newBtn) el.newBtn.classList.remove('is-busy');
      if (el.status) el.status.hidden = true;
      if (!state.address && el.addr) el.addr.textContent = '—';
    }
  }

  /* ---------- список писем ---------- */

  function setCount(n) {
    if (!el.count) return;
    el.count.textContent = String(n);
    el.count.classList.toggle('on', n > 0);
  }

  function renderList() {
    if (!el.list) return;

    if (!state.messages.length) {
      el.list.innerHTML = '';
      if (el.empty) {
        el.list.appendChild(el.empty);
        el.empty.hidden = false;
      }
      setCount(0);
      return;
    }

    var frag = document.createDocumentFragment();
    state.messages.forEach(function (m) {
      if (state.seen.indexOf(m.id) >= 0) m.seen = true;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'msg' + (m.seen ? '' : ' is-unread');
      b.setAttribute('data-id', m.id);

      var fromName = m.from.name ? m.from.name + ' · ' + m.from.address : m.from.address;

      b.innerHTML =
        '<span class="msg-dot" aria-hidden="true"></span>' +
        '<span class="msg-main">' +
          '<span class="msg-top"><span class="msg-from">' + esc(fromName) + '</span></span>' +
          '<span class="msg-subject">' + esc(m.subject) + '</span>' +
          (m.intro ? '<span class="msg-intro">' + esc(m.intro) + '</span>' : '') +
        '</span>' +
        '<span class="msg-side">' +
          (m.hasAttachments ? '<svg class="msg-clip" viewBox="0 0 24 24" fill="none"><path d="M20 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.5-8.5a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-2.8-2.8l7.8-7.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' : '') +
          '<span class="msg-time">' + esc(fmtDate(m.createdAt)) + '</span>' +
        '</span>';

      b.addEventListener('click', function () {
        openMessage(m.id);
      });
      frag.appendChild(b);
    });

    el.list.innerHTML = '';
    el.list.appendChild(frag);
    setCount(state.messages.length);
  }

  async function loadMessages(silent) {
    if (!state.address) {
      if (!silent) toast('Сначала получите адрес — нажмите «Новый ящик»', true);
      return;
    }
    try {
      var d = await api('messages');
      var fresh = d.messages || [];
      var before = state.messages.length;
      state.messages = fresh;
      renderList();
      if (!silent && fresh.length !== before) {
        toast(fresh.length ? 'Писем: ' + fresh.length : 'Писем нет');
      }
      if (fresh.length > before && before > 0) toast('Пришло новое письмо');
    } catch (e) {
      if (e.status === 401) {
        resetMailbox();
        toast('Ящик больше не существует — создайте новый', true);
      } else if (!silent) {
        toast(e.message || 'не удалось обновить список', true);
      }
    }
  }

  /* ---------- просмотр письма ---------- */

  async function openMessage(id) {
    try {
      var d = await api('messages/' + encodeURIComponent(id));
      var m = d.message;
      state.openId = id;

      if (el.rFrom) el.rFrom.textContent = m.from.name ? m.from.name + ' <' + m.from.address + '>' : m.from.address;
      if (el.rSubject) el.rSubject.textContent = m.subject;
      if (el.rDate) el.rDate.textContent = fmtDate(m.createdAt) + (m.to.length ? ' · кому: ' + m.to.join(', ') : '');
      if (el.rSize) el.rSize.textContent = fmtSize(m.size);

      if (el.rBody) {
        el.rBody.innerHTML = '';
        if (m.html) {
          /* чужое письмо рисуем в изолированном фрейме: его стили не должны
             ломать нашу страницу, а скрипты внутри — не запускаться */
          var frame = document.createElement('iframe');
          frame.className = 'reader-frame';
          frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
          frame.setAttribute('referrerpolicy', 'no-referrer');
          frame.srcdoc = m.html;
          el.rBody.appendChild(frame);
        } else {
          var pre = document.createElement('div');
          pre.style.whiteSpace = 'pre-wrap';
          pre.textContent = m.text || m.intro || '(письмо без текста)';
          el.rBody.appendChild(pre);
        }
      }

      if (el.reader) el.reader.hidden = false;
      document.body.style.overflow = 'hidden';

      /* помечаем прочитанным */
      if (!m.seen) {
        if (state.seen.indexOf(id) < 0) state.seen.push(id);
        persist();
        var row = state.messages.find(function (x) { return x.id === id; });
        if (row) {
          row.seen = true;
          renderList();
        }
      }
    } catch (e) {
      toast(e.message || 'не удалось открыть письмо', true);
    }
  }

  function closeReader() {
    if (el.reader) el.reader.hidden = true;
    state.openId = null;
    document.body.style.overflow = '';
  }

  async function deleteOpen() {
    if (!state.openId) return;
    try {
      await api('messages/' + encodeURIComponent(state.openId), { method: 'DELETE' });
      state.messages = state.messages.filter(function (x) { return x.id !== state.openId; });
      renderList();
      closeReader();
      toast('Письмо удалено');
    } catch (e) {
      toast(e.message || 'не удалось удалить письмо', true);
    }
  }

  /* ---------- удаление ящика ---------- */

  async function deleteMailbox() {
    if (!state.address) return;
    if (!window.confirm('Удалить ящик ' + state.address + ' вместе со всей перепиской?')) return;
    resetMailbox();
    toast('Ящик удалён');
  }

  function resetMailbox() {
    state.address = '';
    state.seen = [];
    state.messages = [];
    stopPolling();
    persist();
    paintAddress();
    renderList();
    setCount(0);
    closeReader();
  }

  /* ---------- автообновление ---------- */

  function startPolling() {
    if (state.timer) return;
    if (!state.address) return;
    state.timer = setInterval(function () {
      loadMessages(true);
    }, POLL_MS);
    if (el.auto) el.auto.setAttribute('aria-pressed', 'true');
    if (el.poll) {
      el.poll.textContent = 'каждые 8 с';
      el.poll.classList.add('on');
    }
  }

  function stopPolling() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
    if (el.auto) el.auto.setAttribute('aria-pressed', 'false');
    if (el.poll) {
      el.poll.textContent = 'выкл';
      el.poll.classList.remove('on');
    }
  }

  function togglePolling() {
    if (state.timer) {
      stopPolling();
      toast('Автообновление выключено');
    } else if (state.address) {
      startPolling();
      toast('Автообновление включено');
    } else {
      toast('Сначала создайте ящик', true);
    }
  }

  /* ---------- копирование ---------- */

  async function copyAddress() {
    if (!state.address) return;
    try {
      await navigator.clipboard.writeText(state.address);
      toast('Адрес скопирован');
    } catch (e) {
      /* старый способ: выделяем текст, чтобы можно было скопировать вручную */
      var range = document.createRange();
      range.selectNodeContents(el.addr);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      toast('Выделил адрес — скопируйте вручную', true);
    }
  }

  /* ---------- запуск ---------- */

  function bind() {
    if (el.newBtn) el.newBtn.addEventListener('click', createMailbox);
    var ownerBtn = document.getElementById('ownerBtn');
    if (ownerBtn) ownerBtn.addEventListener('click', useOwnerAddress);
    if (el.copy) el.copy.addEventListener('click', copyAddress);
    if (el.refresh) {
      el.refresh.addEventListener('click', async function () {
        if (!state.address) {
          toast('Адреса пока нет — создаю ящик');
          return createMailbox();
        }
        el.refresh.classList.add('is-busy');
        try {
          await loadMessages(false);
          toast('Обновлено');
        } finally {
          el.refresh.classList.remove('is-busy');
        }
      });
    }
    if (el.del) el.del.addEventListener('click', deleteMailbox);
    if (el.auto) el.auto.addEventListener('click', togglePolling);
    if (el.rDel) el.rDel.addEventListener('click', deleteOpen);

    document.querySelectorAll('[data-close]').forEach(function (n) {
      n.addEventListener('click', closeReader);
    });
    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && el.reader && !el.reader.hidden) closeReader();
    });
  }

  /* ---------- режим аккаунта ---------- */

  /* если человек вошёл — показываем его ящик и карточку с выходом */
  async function initAccount() {
    if (el.newBtn) el.newBtn.hidden = true;
    var ownerBtn = document.getElementById('ownerBtn');
    if (ownerBtn) ownerBtn.hidden = true;

    /* в шапке адреса добавляем кнопку выхода */
    var box = document.querySelector('.addr-actions');
    if (box && !document.getElementById('logoutBtn')) {
      var out = document.createElement('button');
      out.className = 'btn btn-ghost';
      out.type = 'button';
      out.id = 'logoutBtn';
      out.innerHTML = '<span>Выйти</span>';
      out.addEventListener('click', function () { Auth.logout(); });
      box.appendChild(out);
    }

    var me = await Auth.call('me');
    state.address = me.user.alias;
    state.domain = (me.user.alias.split('@')[1] || '').toLowerCase();
    persist();
    paintAddress();
    if (el.copy) el.copy.hidden = false;

    var note = document.getElementById('domainNote');
    if (note) {
      note.textContent = me.user.verified
        ? 'вход подтверждён: ' + me.user.email
        : 'адрес входа не подтверждён: ' + me.user.email;
    }

    /* вместо чипов домена — одна карточка с данными ящика */
    if (el.domains) {
      el.domains.innerHTML = '';
      var chip = document.createElement('span');
      chip.className = 'chip';
      chip.setAttribute('aria-pressed', 'true');
      chip.textContent = state.domain;
      el.domains.appendChild(chip);
    }

    await loadMessages(true);
    startPolling();
  }

  async function init() {
    bind();
    paintAddress();

    if (TOKEN) {
      try {
        await initAccount();
        return;
      } catch (e) {
        if (e && e.message === 'сессия истекла') return;
        console.warn('[mail] аккаунт недоступен, работаю без входа', e);
      }
    }

    /* без входа: предлагаем войти, а не создавать временный ящик */
    var gate = document.getElementById('loginGate');
    if (gate) gate.hidden = false;
    if (el.addr) el.addr.textContent = 'нужно войти';

    await loadDomains();

    if (state.address && !TOKEN) {
      await loadMessages(true);
      startPolling();
    }
  }

  function boot() {
    init().catch(function (e) {
      toast('Не удалось запустить: ' + (e && e.message ? e.message : 'неизвестная ошибка'), true);
      console.error('[mail] init', e);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
