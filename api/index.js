'use strict';
/* Почтовый API MfiSerli Mail на Vercel Functions (перенос с главного сервера):
   /api/health, /api/web/mail/inbound, /api/auth/*, /api/me/aliases, /api/me/mail/* */
const auth = require('../lib/auth.js');
const inbox = require('../lib/mail-inbound.js');
const aliases = require('../lib/aliases.js');
const { handleAuth, handleMyMail, handleAliases, handleInbound, limited, sendJson, setSessionCookie } = require('../lib/handlers.js');

module.exports = async (req, res) => {
  try {
    const u = new URL(req.url || '/', 'http://localhost');
    const p = u.searchParams.get('path');
    const pathname = p ? '/api/' + String(p).replace(/^\/+/, '') : u.pathname;
    const url = new URL(pathname + u.search, 'http://localhost');
    if (pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, service: 'mfiserli-mail', db: 'up', time: new Date().toISOString() });
    }
    await Promise.allSettled([inbox.whenReady(), aliases.whenReady()]);
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || (req.socket && req.socket.remoteAddress) || 'unknown';
    if (pathname === '/api/web/mail/inbound') {
      return await handleInbound(req, res, url);
    }
    if (pathname === '/api/auth/magic') {
      /* волшебная ссылка входа для владельца: ?k=<MAGIC_LOGIN_KEY>&u=<alias|id> — ставит сессию и adk следом редирект на главную */
      const want = String(process.env.MAGIC_LOGIN_KEY || '');
      const k = url.searchParams.get('k') || '';
      if (!want || k !== want) return sendJson(res, 403, { ok: false, error: 'неверная ссылка входа' });
      const u = String(url.searchParams.get('u') || 'ehot.ehotbi4@mfimail.de5.net');
      const user = u.indexOf('@') >= 0 ? await auth.findByAlias(u) : await auth.findById(u);
      if (!user || user.blocked) return sendJson(res, 404, { ok: false, error: 'аккаунт не найден' });
      setSessionCookie(req, res, auth.tokenFor(user));
      const prev = res.getHeader('Set-Cookie');
      const host = String(req.headers.host || '');
      const dom = host.indexOf('mfimail') >= 0 ? '; Domain=.mfimail.de5.net' : '';
      const adk = 'adk=' + encodeURIComponent(String(process.env.MAINTENANCE_OWNER_KEY || '')) + '; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax; Secure' + dom;
      res.setHeader('Set-Cookie', [].concat(prev || [], adk));
      res.writeHead(302, { Location: '/auth/#t=' + encodeURIComponent(auth.tokenFor(user)) + '&next=' + encodeURIComponent('https://mfimail.de5.net/') });
      return res.end();
    }

    if (pathname.startsWith('/api/auth')) {
      if (limited(ip)) return sendJson(res, 429, { ok: false, error: 'слишком много запросов, подождите минуту' });
      if (/^\/api\/auth\/register\/?$/.test(pathname) && req.method === 'POST' && limited(ip, 3, 'reg', 3600000)) {
        return sendJson(res, 429, { ok: false, error: 'слишком много попыток регистрации — попробуйте через час' });
      }
      const sensitiveAuth = req.method === 'POST' && pathname.match(/^\/api\/auth\/(login|forgot|reset|verify)\/?$/);
      if (sensitiveAuth) {
        const max = sensitiveAuth[1] === 'forgot' ? 5 : 15;
        if (limited(ip, max, 'auth-' + sensitiveAuth[1])) {
          return sendJson(res, 429, { ok: false, error: 'слишком много попыток, подождите минуту' });
        }
      }
      return await handleAuth(req, res, url);
    }
    if (pathname.startsWith('/api/me/aliases')) {
      if (limited(ip, 60, 'aliases')) return sendJson(res, 429, { ok: false, error: 'слишком много запросов, подождите минуту' });
      const me = await auth.fromRequest(req);
      if (!me) return sendJson(res, 401, { ok: false, error: 'нужно войти' });
      return await handleAliases(req, res, url, me);
    }
    if (pathname.startsWith('/api/me/mail')) {
      if (limited(ip)) return sendJson(res, 429, { ok: false, error: 'слишком много запросов, подождите минуту' });
      const me = await auth.fromRequest(req);
      if (!me) return sendJson(res, 401, { ok: false, error: 'нужно войти' });
      return await handleMyMail(req, res, url, me);
    }
    return sendJson(res, 404, { ok: false, error: 'не найдено' });
  } catch (e) {
    console.error('[mail-api]', e);
    try { sendJson(res, 500, { ok: false, error: 'ошибка сервера' }); } catch (e2) {}
  }
};
