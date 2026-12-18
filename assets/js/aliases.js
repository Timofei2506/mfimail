/* ==========================================================================
   aliases.js — режим «Анонимность» MfiMail (PRO).
   Анонимные адреса домена-маски: письма на них приходят в основной ящик,
   адрес можно выключить или удалить в любой момент.
   ========================================================================== */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function toast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(t._tm);
    t._tm = setTimeout(function () { t.classList.remove('on'); }, 2600);
  }

  function copy(text, btn) {
    function ok() {
      if (!btn) return;
      var old = btn.textContent;
      btn.textContent = '✓';
      setTimeout(function () { btn.textContent = old; }, 1200);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, fallback);
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      ok();
    }
  }

  var state = { loaded: false, isPro: false, isTeam: false, domain: '', aliases: [] };

  function render() {
    var upsell = $('aliasUpsell');
    var box = $('aliasBox');
    var list = $('aliasList');
    if (!list || !box || !upsell) return;
    upsell.hidden = state.isPro;
    box.hidden = !state.isPro;
    if (!state.isPro) return;
    list.innerHTML = '';
    if (!state.aliases.length) {
      var empty = el('p', 'set-note', 'Анонимных адресов пока нет. Создайте — и подставляйте его вместо своего ящика при регистрации.');
      list.appendChild(empty);
      return;
    }
    state.aliases.forEach(function (a) {
      var row = el('div', 'alias-row' + (a.enabled ? '' : ' off'));
      var top = el('div', 'alias-top');
      var addr = el('code', 'alias-addr', a.alias);
      top.appendChild(addr);
      var cp = el('button', 'alias-mini', 'Копировать');
      cp.type = 'button';
      cp.addEventListener('click', function () { copy(a.alias, cp); });
      top.appendChild(cp);
      row.appendChild(top);

      var meta = el('div', 'alias-meta');
      var lbl = a.label ? a.label + ' · ' : '';
      meta.textContent = lbl + (a.delivered || 0) + ' писем' + (a.enabled ? '' : ' · выключен');
      row.appendChild(meta);

      var acts = el('div', 'alias-acts');
      var sw = el('button', 'switch' + (a.enabled ? ' is-on' : ''), '');
      sw.type = 'button';
      sw.setAttribute('aria-pressed', a.enabled ? 'true' : 'false');
      sw.appendChild(el('i'));
      sw.addEventListener('click', function () {
        call('me/aliases/toggle', { method: 'POST', body: { alias: a.alias, enabled: !a.enabled } })
          .then(load).catch(function (e) { toast(e.message || 'Не получилось'); });
      });
      acts.appendChild(sw);
      var del = el('button', 'alias-mini danger', 'Удалить');
      del.type = 'button';
      del.addEventListener('click', function () {
        if (!window.confirm('Удалить адрес ' + a.alias + '? Письма на него больше не будут приходить.')) return;
        call('me/aliases/delete', { method: 'POST', body: { alias: a.alias } })
          .then(function () { toast('Адрес удалён'); return load(); })
          .catch(function (e) { toast(e.message || 'Не получилось'); });
      });
      acts.appendChild(del);
      row.appendChild(acts);
      list.appendChild(row);
    });
  }

  function call(path, opts) {
    return Auth.call(path, opts);
  }

  function load() {
    return call('me/aliases').then(function (d) {
      state.loaded = true;
      state.isPro = !!d.isPro;
      state.isTeam = !!d.isTeam;
      state.domain = d.domain || '';
      state.aliases = d.aliases || [];
      render();
      return d;
    }).catch(function (e) {
      if (e && e.status === 403) {
        state.isPro = false;
        render();
        return null;
      }
      throw e;
    });
  }

  function createAlias() {
    var name = window.prompt('Имя для анонимного адреса (латиница, 2–24 символа).\nОставьте пустым — сгенерирую случайное:', '');
    if (name === null) return;
    var body = {};
    if (name) body.name = name.replace(/[^a-zA-Z0-9._-]/g, '').toLowerCase();
    call('me/aliases', { method: 'POST', body: body })
      .then(function (d) {
        toast('Создано: ' + d.alias);
        return load();
      })
      .catch(function (e) { toast(e.message || 'Не получилось'); });
  }

  function boot() {
    var btn = $('aliasCreate');
    if (btn) btn.addEventListener('click', createAlias);
    var settingsBtn = $('settingsBtn');
    if (settingsBtn) {
      settingsBtn.addEventListener('click', function () {
        if (Auth.token()) load().catch(function () {});
      });
    }
    /* пункт «Анонимность» в меню аккаунта — открывает настройки сразу у нужного блока */
    var amb = $('aliasMenuBtn');
    if (amb) amb.addEventListener('click', function () {
      var menu = $('accountMenu');
      if (menu) menu.hidden = true;
      if (settingsBtn) settingsBtn.click();
      setTimeout(function () {
        var g = $('aliasGroup');
        if (g) {
          try { g.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { g.scrollIntoView(); }
          g.style.transition = 'background .5s';
          g.style.background = 'rgba(255,91,36,.12)';
          setTimeout(function () { g.style.background = ''; }, 1300);
        }
      }, 240);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
