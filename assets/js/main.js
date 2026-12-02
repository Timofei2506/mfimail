/* ==========================================================================
   MfiSerli — поведение главной страницы
   Ничего лишнего: шапка при прокрутке, меню на телефоне, появление блоков,
   подсветка карточек под курсором, год в подвале. Без внешних библиотек.
   ========================================================================== */
(function () {
  'use strict';

  var header = document.getElementById('siteHeader');
  var burger = document.getElementById('burger');
  var menu = document.getElementById('mobileMenu');

  /* ---------- шапка становится плотной после первого экрана ---------- */
  function onScroll() {
    if (!header) return;
    header.classList.toggle('is-scrolled', window.scrollY > 12);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- меню на телефоне ---------- */
  function setMenu(open) {
    if (!menu || !burger) return;
    menu.classList.toggle('is-open', open);
    burger.classList.toggle('is-open', open);
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.style.overflow = open ? 'hidden' : '';
  }
  if (burger) {
    burger.addEventListener('click', function () {
      setMenu(!menu.classList.contains('is-open'));
    });
  }
  if (menu) {
    menu.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () { setMenu(false); });
    });
  }
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') setMenu(false);
  });

  /* ---------- появление блоков при прокрутке ----------
     Если браузер не умеет IntersectionObserver или человек просил
     меньше движения — показываем всё сразу. */
  var revealNodes = document.querySelectorAll('.reveal');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!('IntersectionObserver' in window) || reduce) {
    revealNodes.forEach(function (n) { n.classList.add('is-in'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    revealNodes.forEach(function (n) { io.observe(n); });
  }

  /* ---------- подсветка карточек под курсором ----------
     Координаты передаём в CSS-переменные, свечение рисует стиль. */
  document.querySelectorAll('.dir, .card-hover').forEach(function (card) {
    card.addEventListener('pointermove', function (e) {
      var r = card.getBoundingClientRect();
      card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      card.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  });

  /* ---------- плавная прокрутка к якорям с учётом шапки ---------- */
  document.querySelectorAll('a[href^="#"]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      var id = a.getAttribute('href');
      if (!id || id === '#') return;
      var target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      var top = target.getBoundingClientRect().top + window.scrollY - 88;
      window.scrollTo({ top: top, behavior: reduce ? 'auto' : 'smooth' });
      if (history.replaceState) history.replaceState(null, '', id);
    });
  });

  /* ---------- год в подвале ---------- */
  var year = new Date().getFullYear();
  document.querySelectorAll('[data-year]').forEach(function (n) {
    n.textContent = String(year);
  });

  /* ---------- переключатель языка: пока помечаем только выбор ----------
     Переводы добавим отдельным словарём, когда тексты устоятся. */
  var langBtns = document.querySelectorAll('[data-lang-btn]');
  langBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      langBtns.forEach(function (b) {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
      var lang = btn.getAttribute('data-lang-btn');
      try { localStorage.setItem('mfi_lang', lang || 'ru'); } catch (e) {}
      if (lang === 'en') {
        document.documentElement.setAttribute('lang', 'en');
      } else {
        document.documentElement.setAttribute('lang', 'ru');
      }
    });
  });
})();
