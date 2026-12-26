/* ==========================================================================
   MfiSerli ID — общая логика доступа: вход, регистрация, подтверждение,
   сброс пароля и определение адреса API.

   Адрес API: если статика и API на одном домене (mfiserli.de5.net, Vercel
   с прокси /api), запросы идут по относительному пути. Иначе (GitHub Pages)
   — напрямую на https://mfiserli.de5.net/api, это разрешено CORS.
   Проверяем один раз через /api/health и запоминаем в sessionStorage.
   ========================================================================== */
var Auth = (function () {
  'use strict';

  var KEY = 'mfimail.token';
  var REMOTE = 'https://mfiserli.de5.net';
  var BASE = null;          /* определённый базовый адрес без /api/auth */
  var probing = null;

  /* хранилище может быть недоступно (песочница без same-origin, приватный режим) — не падаем */
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function token() { try { return (store() && store().getItem(KEY)) || ''; } catch (e) { return ''; } }
  function setToken(t) {
    /* mfimail.de5.net — соседний домен, поэтому здесь остаётся Bearer в
       localStorage. JS-доступную cookie с токеном больше не создаём. */
    try { var s = store(); if (!s) return; if (t) s.setItem(KEY, t); else s.removeItem(KEY); } catch (e) {}
  }

  function host() { return location.hostname; }

  /* домены, где относительный путь точно работает: прокси настроен */
  function relativeForSure() {
    var h = host();
    return h === 'mfiserli.de5.net' || h === 'mess.mfiserli.de5.net' || h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' ||
      /\.vercel\.app$/.test(h) || /\.e2b\.app$/.test(h);
  }

  function probeOnce() {
    if (probing) return probing;
    probing = new Promise(function (resolve) {
      var ctrl = ('AbortController' in window) ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); resolve(REMOTE); }, 4000);
      fetch('/api/health', { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined, headers: { Accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          clearTimeout(timer);
          resolve(d && d.ok && /^mfiserli/.test(String(d.service || '')) ? '' : REMOTE);
        })
        .catch(function () { clearTimeout(timer); resolve(REMOTE); });
    });
    return probing;
  }

  /* возвращает базу: '' для относительного пути либо полный адрес */
  function apiBase() {
    if (BASE !== null) return Promise.resolve(BASE);
    if (window.MFIMAIL_API) { BASE = String(window.MFIMAIL_API).replace(/\/$/, ''); return Promise.resolve(BASE); }
    if (relativeForSure()) { BASE = ''; return Promise.resolve(BASE); }
    try {
      var cached = sessionStorage.getItem('mfimail.apibase.v2');
      if (cached !== null) { BASE = cached; return Promise.resolve(BASE); }
    } catch (e) {}
    return probeOnce().then(function (b) {
      BASE = b;
      try { sessionStorage.setItem('mfimail.apibase.v2', b); } catch (e) {}
      return b;
    });
  }

  function headers(extra) {
    var h = Object.assign({ Accept: 'application/json' }, extra || {});
    if (token()) h.Authorization = 'Bearer ' + token();
    return h;
  }

  /* вызов API: path относительно /api (например 'auth/login', 'me/mail/') */
  function call(path, opts) {
    opts = opts || {};
    return apiBase().then(function (base) {
      var url = base + '/api/' + path.replace(/^\/+/, '');
      return fetch(url, {
        method: opts.method || 'GET',
        headers: headers(opts.body ? { 'Content-Type': 'application/json' } : null),
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        credentials: 'include',
      });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401 && token() && opts.reloadOn401 !== false) {
          setToken(null);
          if (!/\/(login|register|forgot|reset|verify|auth)/.test(location.pathname)) location.href = '/login/';
        }
        if (!r.ok || d.ok === false) { var err = new Error(d.error || 'Ошибка ' + r.status); err.status = r.status; throw err; }
        return d;
      });
    });
  }

  function say(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }

  function busy(btn, on, label) {
    if (!btn) return;
    btn.disabled = !!on;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Подождите…'; }
    else if (btn.dataset.label) { btn.textContent = btn.dataset.label; }
  }

  function formOf(id) {
    var f = document.getElementById(id);
    if (!f) return null;
    return {
      el: f,
      btn: f.querySelector('button[type="submit"]'),
      val: function (n) {
        var i = f.elements[n];
        if (!i) return '';
        return i.type === 'checkbox' ? i.checked : String(i.value || '').trim();
      },
    };
  }

  function done(msgEl, text) {
    if (!msgEl) return;
    msgEl.className = 'msg ok';
    /* Тексты API могут содержать данные пользователя; не исполняем их как HTML. */
    msgEl.textContent = text || '';
  }

  /* ---------- страницы ---------- */

  function bindLogin() {
    var f = formOf('form');
    if (!f) return;
    f.el.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = document.getElementById('msg');
      var login = f.val('email');
      busy(f.btn, true);
      say(msg, 'Проверяем…');
      call('auth/login', { method: 'POST', body: { email: login, password: f.val('password') } })
        .then(function (d) {
          setToken(d.token);
          done(msg, 'Готово. Открываем ящик ' + String(d.user.alias || '') + '…');
          setTimeout(goNext, 450);
        })
        .catch(function (err) { say(msg, err.message, 'err'); })
        .then(function () { busy(f.btn, false); });
    });
  }

  function bindRegister() {
    var f = formOf('form');
    if (!f) return;
    var yearInput = f.el.elements.birthYear;
    var parentRow = document.getElementById('parentRow');
    if (yearInput && parentRow) {
      var syncParent = function () {
        var year = Number(yearInput.value);
        parentRow.hidden = !(year && new Date().getFullYear() - year < 14);
      };
      yearInput.addEventListener('input', syncParent);
      syncParent();
    }
    f.el.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = document.getElementById('msg');
      if (f.el.elements.agree && !f.val('agree')) { say(msg, 'Нужно принять условия использования.', 'err'); return; }
      if (f.el.elements.serviceEmailConsent && !f.val('serviceEmailConsent')) { say(msg, 'Нужно отдельно согласиться на получение служебных писем.', 'err'); return; }
      busy(f.btn, true);
      var year = Number(f.val('birthYear'));
      var parentRow = document.getElementById('parentRow');
      if (parentRow) parentRow.hidden = !(year && new Date().getFullYear() - year < 14);
      say(msg, 'Создаём аккаунт…');
      call('auth/register', {
        method: 'POST',
        body: {
          alias: f.val('alias'), displayName: f.val('displayName'), email: f.val('email'),
          password: f.val('password'), birthYear: f.val('birthYear'),
          parentConsent: f.val('parentConsent'),
          serviceEmailConsent: f.val('serviceEmailConsent') === true,
        },
      })
        .then(function (d) {
          setToken(d.token);
          done(msg,
            'Ящик ' + String(d.user.alias || '') + ' создан и уже принимает почту. ' +
            'Подтвердите адрес входа письмом. Переходим в почту…');
          setTimeout(goNext, 1800);
        })
        .catch(function (err) { say(msg, err.message, 'err'); })
        .then(function () { busy(f.btn, false); });
    });
  }

  function bindForgot() {
    var f = formOf('form');
    if (!f) return;
    f.el.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = document.getElementById('msg');
      busy(f.btn, true);
      say(msg, 'Отправляем…');
      call('auth/forgot', { method: 'POST', body: { email: f.val('email') } })
        .then(function () {
          /* ответ всегда одинаковый — не выдаём, зарегистрирован адрес или нет */
          done(msg, 'Если такой адрес зарегистрирован, ссылка для сброса отправлена на него. Проверьте почту — письмо может прийти через пару минут.');
        })
        .catch(function (err) { say(msg, err.message, 'err'); })
        .then(function () { busy(f.btn, false); });
    });
  }

  function verifyPage() {
    var msg = document.getElementById('msg');
    var lead = document.getElementById('lead');
    var q = new URLSearchParams(location.search);
    var id = q.get('id'), t = q.get('t');
    if (!id || !t) { say(msg, 'В ссылке нет нужных данных.', 'err'); return; }
    say(msg, 'Проверяем ссылку…');
    call('auth/verify?id=' + encodeURIComponent(id) + '&t=' + encodeURIComponent(t), { reloadOn401: false })
      .then(function () {
        if (lead) lead.textContent = 'Адрес входа подтверждён.';
        done(msg, 'Спасибо! Теперь на эту почту придут ссылки восстановления пароля.');
      })
      .catch(function (err) { say(msg, err.message, 'err'); });
  }

  function resetPage() {
    var f = formOf('form');
    if (!f) return;
    var msg = document.getElementById('msg');
    var t = new URLSearchParams(location.search).get('t');
    if (!t) {
      /* без токена менять нечего; без этого форма ушла бы обычным GET и пароль попал бы в адрес */
      f.el.addEventListener('submit', function (e) { e.preventDefault(); });
      if (f.btn) f.btn.disabled = true;
      say(msg, 'Ссылка неполная. Запросите новую на странице восстановления.', 'err');
      return;
    }
    f.el.addEventListener('submit', function (e) {
      e.preventDefault();
      busy(f.btn, true);
      say(msg, 'Сохраняем…');
      call('auth/reset', { method: 'POST', body: { token: t, password: f.val('password') }, reloadOn401: false })
        .then(function (d) {
          setToken(d.token);
          done(msg, 'Пароль изменён. Открываем почту…');
          setTimeout(function () { location.href = '/mail/'; }, 700);
        })
        .catch(function (err) { say(msg, err.message, 'err'); })
        .then(function () { busy(f.btn, false); });
    });
  }

  /* обмен короткого токена MfiSerli ID (#t=…) на сессию */
  function exchangePage() {
    var msg = document.getElementById('msg');
    var lead = document.getElementById('lead');
    function fail(text) {
      if (lead) lead.textContent = 'Вход не удался.';
      say(msg, text, 'err');
    }
    var params = new URLSearchParams((location.hash || '').replace(/^#/, ''));
    var t = params.get('t');
    if (!t) return fail('В ссылке нет токена. Войдите на странице входа.');
    var next = params.get('next') || '/';
    if (!/^https:\/\/mfimail\.de5\.net(?:\/|$)/.test(next)) next = '/';
    say(msg, 'Подтверждаем вход…');
    call('auth/exchange', { method: 'POST', body: { token: t }, reloadOn401: false })
      .then(function (d) {
        setToken(d.token);
        history.replaceState(null, '', location.pathname);
        if (lead) lead.textContent = 'Готово, открываем ящик ' + d.user.alias;
        done(msg, 'Ваш ящик: ' + String(d.user.alias || ''));
        setTimeout(function () { location.href = next; }, 600);
      })
      .catch(function (e) {
        history.replaceState(null, '', location.pathname);
        fail(e.message || 'Не удалось подтвердить переход. Войдите ещё раз.');
      });
  }

  function logout() {
    setToken(null);
    location.href = 'https://mfiserli.de5.net/logout/?next=' + encodeURIComponent('https://mfimail.de5.net/login/');
  }

  /* куда возвращаться после входа/регистрации: ?next=/ai/ — принимаем только внутренние пути */
  function goNext() {
    var m = /[?&]next=([^&]+)/.exec(location.search || '');
    var to = '';
    try { to = m ? decodeURIComponent(m[1]) : ''; } catch (e) {}
    /* Только внутренний абсолютный путь; обратные слеши тоже запрещены,
       иначе браузер может трактовать /\example как протокол-relative URL. */
    if (!/^\/(?![/\\])[^\s\\]*$/.test(to)) {
      /* Возврат в приложение экосистемы после регистрации/входа.
         Разрешаем только известные HTTPS-origins, чтобы не сделать open redirect. */
      if (/^https:\/\/(?:edu|chess|design|maps|music|games)\.mfiserli\.de5\.net(?:\/|$)/.test(to)) {
        location.href = to;
        return;
      }
      to = '/mail/';
    }
    location.href = to;
  }

  /* Единый вход: локального токена нет, но центральная HttpOnly-сессия на
     *.mfiserli.de5.net есть — молча поднимаем токен через handoff→exchange. */
  function ssoBootstrap() {
    if (token()) { try { sessionStorage.removeItem('mfi-sso-try'); } catch (e) {} return; }
    if (!/(^|\.)mfiserli\.de5\.net$/i.test(location.hostname)) return;
    if (/^\/(?:login|register|signup|auth|forgot|reset|verify)(?:\/|$)/.test(location.pathname)) return;
    var tried = false;
    try { tried = !!sessionStorage.getItem('mfi-sso-try'); sessionStorage.setItem('mfi-sso-try', '1'); } catch (e) {}
    if (tried) return;
    call('auth/handoff', { method: 'POST', body: {}, reloadOn401: false }).then(function (d) {
      return call('auth/exchange', { method: 'POST', body: { token: d.token }, reloadOn401: false });
    }).then(function (d) {
      setToken(d.token);
      location.reload();
    }).catch(function () {
      try { sessionStorage.removeItem('mfi-sso-try'); } catch (e) {}
    });
  }

  /* Мост единого входа /auth/:
     ?next=<адрес соседнего сервиса> — выдаём одноразовый handoff и уходим туда с #t=;
     #t=<handoff> — принимаем вход (страница соседнего домена) и открываем next. */
  var NEIGHBOR_RE = /^https:\/\/(?:mfimail\.de5\.net|[a-z0-9-]+\.mfiserli\.de5\.net)(?:\/|$)/i;

  function authBridgePage() {
    var hash = new URLSearchParams((location.hash || '').replace(/^#/, ''));
    if (hash.get('t')) return exchangePage();
    var params = new URLSearchParams(location.search);
    var next = params.get('next') || '';
    var lead = document.getElementById('lead');
    var msg = document.getElementById('msg');
    if (!NEIGHBOR_RE.test(next)) {
      if (lead) lead.textContent = 'Переход не удался.';
      say(msg, 'Адрес возврата не разрешён. Войдите на странице входа.', 'err');
      return;
    }
    if (lead) lead.textContent = 'Подтверждаем вход и открываем сервис…';
    call('auth/handoff', { method: 'POST', body: {}, reloadOn401: false })
      .then(function (d) {
        var origin = new URL(next).origin;
        location.replace(origin + '/auth/#t=' + encodeURIComponent(d.token) + '&next=' + encodeURIComponent(next));
      })
      .catch(function () {
        if (lead) lead.textContent = 'Нужен вход MfiSerli ID.';
        location.replace('/login/?next=' + encodeURIComponent(location.href));
      });
  }

  function boot() {
    ssoBootstrap();
    var p = location.pathname.replace(/\/+$/, '').replace(/\.html$/, '') || '/';
    /* Почта — соседний домен. Если локального Bearer нет, проверяем
       центральную сессию через одноразовый handoff, не показывая лишний вход. */
    if (/(^|\.)mfimail\.de5\.net$/i.test(location.hostname) && !token() &&
        !/^\/(?:login|register|signup|auth|forgot|reset|verify|id)(?:\/|$)/.test(location.pathname)) {
      var next = location.origin + location.pathname + location.search;
      location.replace('https://mfiserli.de5.net/auth/?to=mail&next=' + encodeURIComponent(next));
      return;
    }
    if (/(^|\.)mfimail\.de5\.net$/i.test(location.hostname) && /^\/(?:login|register|signup)$/.test(p)) {
      var mailNext = 'https://mfimail.de5.net/';
      location.replace('https://mfiserli.de5.net' + (/\/register$/.test(p) || /\/signup$/.test(p) ? '/register/' : '/login/') + '?next=' + encodeURIComponent(mailNext));
      return;
    }
    if (/\/login$/.test(p)) bindLogin();
    else if (/\/register$/.test(p) || /\/signup$/.test(p)) bindRegister();
    else if (/\/forgot$/.test(p)) bindForgot();
    else if (/\/reset$/.test(p)) resetPage();
    else if (/\/verify$/.test(p)) verifyPage();
    else if (/\/auth$/.test(p)) authBridgePage();
    var next = new URLSearchParams(location.search).get('next');
    if (next) {
      document.querySelectorAll('a[href="/login/"], a[href="/register/"], a[href="/forgot/"]').forEach(function (a) {
        var href = a.getAttribute('href');
        a.setAttribute('href', href + '?next=' + encodeURIComponent(next));
      });
    }
    document.querySelectorAll('[data-year]').forEach(function (n) { n.textContent = String(new Date().getFullYear()); });
    /* mfimail.de5.net — только почта: ссылки «на главную» ведут на основной сайт */
    if (/(^|\.)mfimail\.de5\.net$/i.test(location.hostname)) {
      document.querySelectorAll('a[href="/"]').forEach(function (a) { a.setAttribute('href', 'https://mfiserli.de5.net/'); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  return {
    token: token,
    setToken: setToken,
    apiBase: apiBase,
    headers: headers,
    call: call,
    logout: logout,
    say: say,
    done: done,
    busy: busy,
    formOf: formOf,
  };
})();
