/* MfiSerli Mail — логика входа, регистрации, подтверждения и сброса пароля.
   Токен сессии хранится в localStorage и уходит в заголовке Authorization. */

var Auth = (function () {
  /* адрес API: на своём домене — относительный, на внешнем — полный */
  var API = (function () {
    var forced = window.MFIMAIL_API;
    if (forced) return String(forced).replace(/\/$/, '') + '/api/auth/';
    var host = location.hostname;
    if (host === 'mfimail.de5.net' || host === 'localhost' || host === '127.0.0.1') return '/api/auth/';
    return 'https://mfiserli.de5.net/api/auth/';
  })();
  var KEY = 'mfimail.token';

  function token() { return localStorage.getItem(KEY) || ''; }
  function setToken(t) { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); }

  function headers() {
    var h = { 'Content-Type': 'application/json' };
    if (token()) h.Authorization = 'Bearer ' + token();
    return h;
  }

  function call(path, opts) {
    opts = opts || {};
    return fetch(API + path, {
      method: opts.method || 'GET',
      headers: headers(),
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || d.ok === false) throw new Error(d.error || 'Ошибка ' + r.status);
        return d;
      });
    });
  }

  function say(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }

  function busy(btn, on) {
    if (!btn) return;
    btn.disabled = !!on;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = 'Подождите…'; }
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

  /* после успеха предлагаем перейти в почту */
  function done(msgEl, text) {
    msgEl.className = 'msg ok';
    msgEl.innerHTML = text;
  }

  function bindLogin() {
    var f = formOf('form');
    if (!f) return;
    f.el.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = document.getElementById('msg');
      busy(f.btn, true);
      say(msg, 'Проверяем…');
      call('login', { method: 'POST', body: { email: f.val('email'), password: f.val('password') } })
        .then(function (d) {
          setToken(d.token);
          done(msg, 'Готово. Открываем ящик ' + d.user.alias + '…');
          setTimeout(function () { location.href = '/mail/'; }, 500);
        })
        .catch(function (err) { say(msg, err.message, 'err'); })
        .then(function () { busy(f.btn, false); });
    });
  }

  function bindRegister() {
    var f = formOf('form');
    if (!f) return;
    f.el.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = document.getElementById('msg');
      if (!f.val('agree')) { say(msg, 'Нужно принять условие хранения писем.', 'err'); return; }
      busy(f.btn, true);
      say(msg, 'Создаём ящик…');
      call('register', {
        method: 'POST',
        body: {
          alias: f.val('alias'),
          displayName: f.val('displayName'),
          email: f.val('email'),
          password: f.val('password'),
        },
      })
        .then(function (d) {
          setToken(d.token);
          done(msg,
            'Ящик <code>' + d.user.alias + '</code> создан и уже принимает почту.<br>' +
            'Подтвердите адрес входа: <a href="' + d.verifyLink + '">подтвердить</a>.<br>' +
            'Переходим в почту…');
          setTimeout(function () { location.href = '/mail/'; }, 1800);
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
      call('forgot', { method: 'POST', body: { email: f.val('email') } })
        .then(function (d) {
          var extra = d.resetLink
            ? '<br>Ссылка для смены пароля: <a href="' + d.resetLink + '">открыть</a> (действует час).'
            : '';
          done(msg, 'Если такой адрес зарегистрирован, ссылка отправлена.' + extra);
        })
        .catch(function (err) { say(msg, err.message, 'err'); })
        .then(function () { busy(f.btn, false); });
    });
  }

  function verifyPage() {
    var msg = document.getElementById('msg');
    var lead = document.getElementById('lead');
    var q = new URLSearchParams(location.search);
    var id = q.get('id');
    var t = q.get('t');
    if (!id || !t) { say(msg, 'В ссылке нет нужных данных.', 'err'); return; }
    call('verify?id=' + encodeURIComponent(id) + '&t=' + encodeURIComponent(t))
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
    if (!t) { say(msg, 'В ссылке нет токена восстановления.', 'err'); }
    f.el.addEventListener('submit', function (e) {
      e.preventDefault();
      busy(f.btn, true);
      say(msg, 'Сохраняем…');
      call('reset', { method: 'POST', body: { token: t, password: f.val('password') } })
        .then(function (d) {
          setToken(d.token);
          done(msg, 'Пароль изменён. Открываем почту…');
          setTimeout(function () { location.href = '/mail/'; }, 700);
        })
        .catch(function (err) { say(msg, err.message, 'err'); })
        .then(function () { busy(f.btn, false); });
    });
  }

  function logout() {
    call('logout', { method: 'POST' }).catch(function () {});
    setToken(null);
    location.href = '/login/';
  }

  document.addEventListener('DOMContentLoaded', function () {
    var p = location.pathname;
    if (p.indexOf('/login') === 0) bindLogin();
    else if (p.indexOf('/register') === 0) bindRegister();
    else if (p.indexOf('/forgot') === 0) bindForgot();
  });

  return {
    token: token,
    setToken: setToken,
    headers: headers,
    call: call,
    logout: logout,
    verifyPage: verifyPage,
    resetPage: resetPage,
  };
})();
