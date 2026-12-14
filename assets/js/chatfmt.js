/* ==========================================================================
   MfiSerli Chat — форматирование сообщений (подмножество разметки Telegram)
   **жирный**  __курсив__  ~~зачёркнутый~~  `код`  ```блок кода```
   ||спойлер||  > цитата
   HTML экранируется ДО разметки: внутрь может попасть только наш текст.
   ========================================================================== */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* инлайн-разметка; код-в-бэктиках защищаем от дальнейших замен */
  function inline(s) {
    var stash = [];
    s = esc(s).replace(/`([^`\n]+)`/g, function (_, code) {
      stash.push('<code class="cf-code">' + code + '</code>');
      return '\u0000' + (stash.length - 1) + '\u0000';
    });
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    s = s.replace(/(^|[^\w])__([^_\n]+)__(?!\w)/g, '$1<i>$2</i>');
    s = s.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
    s = s.replace(/\|\|([^|\n]+)\|\|/g, '<span class="cf-spoiler" role="button" tabindex="0" aria-label="Спойлер — показать">$1</span>');
    s = s.replace(/\u0000(\d+)\u0000/g, function (_, i) { return stash[Number(i)] || ''; });
    return s;
  }

  /* текст сообщения целиком: блоки кода, цитаты и остальное — построчно */
  function md(src) {
    var lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    var out = '', buf = [], quoted = [], i = 0;

    function flushText() {
      if (buf.length) { out += '<p>' + inline(buf.join('\n')).replace(/\n/g, '<br>') + '</p>'; buf = []; }
    }
    function flushQuote() {
      if (quoted.length) { out += '<blockquote>' + quoted.map(inline).join('<br>') + '</blockquote>'; quoted = []; }
    }

    while (i < lines.length) {
      var line = lines[i], m;
      /* ``` блок кода ``` */
      if (/^```/.test(line)) {
        flushText(); flushQuote();
        var lang = line.slice(3).trim();
        var code = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) { code.push(lines[i]); i++; }
        i++;
        out += '<pre class="cf-pre"' + (lang ? ' data-lang="' + esc(lang) + '"' : '') + '><code>' + esc(code.join('\n')) + '</code></pre>';
        continue;
      }
      /* цитата */
      if (/^>\s?/.test(line)) {
        flushText();
        quoted.push(line.replace(/^>\s?/, ''));
        i++;
        continue;
      }
      flushQuote();
      buf.push(line);
      i++;
    }
    flushText(); flushQuote();
    return out;
  }

  /* превью для списка бесед: разметку убираем, эмодзи-стикер заменяем словом */
  function plain(src, max) {
    var t = String(src || '')
      .replace(/```[\s\S]*?```/g, '[код]')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/~~([^~]+)~~/g, '$1')
      .replace(/\|\|([^|]+)\|\|/g, '$1')
      .replace(/\n+/g, ' ')
      .trim();
    if (max && t.length > max) t = t.slice(0, max - 1) + '…';
    return t;
  }

  global.ChatFmt = { md: md, esc: esc, plain: plain };
})(window);
