/* Временная заглушка 503: сайт закрыт для всех, кроме владельца.
   Владелец проходит по ссылке ?owner=<MAINTENANCE_OWNER_KEY> (ставится
   cookie adk на год, ключ убирается из URL редиректом), заголовку
   x-owner-key или уже стоящей cookie adk. Выключить: MAINTENANCE=off. */
const OWNER_KEY = String(process.env.MAINTENANCE_OWNER_KEY || '').trim();
const OFF = process.env.MAINTENANCE === 'off';
const EXEMPT = ['/api/health', '/api/web/mail/inbound', '/api/auth/magic'];

function cookieVals(req) {
  const c = req.headers.get('cookie') || '';
  const out = [];
  const re = /(?:^|;\s*)adk=([^;]+)/g;
  let m;
  while ((m = re.exec(c)) !== null) {
    try { out.push(decodeURIComponent(m[1])); } catch (e) { out.push(m[1]); }
  }
  return out;
}
function keyOk(k) {
  const a = OWNER_KEY, b = String(k || '').trim();
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function cookieDomain(host) {
  if (host === 'mfiserli.de5.net' || host.endsWith('.mfiserli.de5.net')) return '; Domain=.mfiserli.de5.net';
  if (host === 'mfimail.de5.net' || host.endsWith('.mfimail.de5.net')) return '; Domain=.mfimail.de5.net';
  return '';
}
const PAGE = '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ошибка 503 — MfiSerli</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0c;color:#f6f6f7;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:center;padding:24px}main{max-width:480px}.code{font-size:15px;letter-spacing:.18em;text-transform:uppercase;color:#ff7a35;font-weight:700;margin:0 0 14px}h1{font-size:32px;margin:0 0 14px;line-height:1.2}p{color:#c8c8cf;line-height:1.6;margin:0 0 10px}.big{font-size:18px;color:#f6f6f7}</style></head><body><main><p class="code">Ошибка 503</p><h1>Сайт временно недоступен</h1><p class="big">Мы уже работаем над её исправлением.</p><p>Попробуйте обновить страницу позже.</p></main></body></html>';

export default function middleware(req) {
  if (OFF) return;
  const url = new URL(req.url);
  if (EXEMPT.indexOf(url.pathname) >= 0) return;
  const vals = cookieVals(req);
  const q = url.searchParams.get('owner') || '';
  const tried = q || req.headers.get('x-owner-key') || vals[0] || '';
  const ok = keyOk(tried) || vals.some(keyOk);
  if (!ok) {
    const h = { 'Cache-Control': 'no-store', 'Retry-After': '3600', 'X-Robots-Tag': 'noindex, nofollow' };
    if (url.pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ ok: false, error: 'Сервис временно недоступен. Мы уже работаем над её исправлением.' }), { status: 503, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, h) });
    }
    return new Response(PAGE, { status: 503, headers: Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, h) });
  }
  if (q && keyOk(q) && vals.indexOf(q) < 0) {
    const clean = new URL(url);
    clean.searchParams.delete('owner');
    const headers = {
      Location: clean.toString(),
      'Cache-Control': 'no-store',
      'Set-Cookie': 'adk=' + encodeURIComponent(q) + '; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax; Secure' + cookieDomain(url.hostname),
    };
    return new Response(null, { status: 302, headers });
  }
  return;
}

export const config = { matcher: '/:path*' };
