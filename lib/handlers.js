'use strict';

/* Почтовые обработчики, перенесённые с главного сервера для Vercel Functions. */

const crypto = require('crypto');
const dns = require('dns').promises;

const auth = require('./auth.js');

const inbox = require('./mail-inbound.js');

function aliasesMod() { return require('./aliases.js'); }

const admin = { deleteUserConvs: async function () {}, isAdmin: function (me) { return !!me && String(process.env.AI_ADMIN_IDS || '').split(/[\s,;]+/).filter(Boolean).indexOf(String(me.id)) >= 0; } };

const BUCKET = new Map();
const MAIL_TIMEOUT = 15000;
const MAILTRAP_TOKEN = process.env.MAILTRAP_TOKEN || '';
const MJ_PUBLIC = process.env.MJ_APIKEY_PUBLIC || '';
const MJ_PRIVATE = process.env.MJ_APIKEY_PRIVATE || '';
const MJ_API = process.env.MJ_API || 'https://api.mailjet.com/v3.1/send';
const BREVO_KEY = process.env.BREVO_API_KEY || '';
const BREVO_API = process.env.BREVO_API || 'https://api.brevo.com/v3/smtp/email';
const BREVO_FROM = process.env.BREVO_FROM || '';
const MAIL_FROM = process.env.MAIL_FROM || ('MfiSerli <noreply@' + auth.MAIL_DOMAIN + '>');
const UNISENDER_KEY = process.env.UNISENDER_API_KEY || '';
const UNISENDER_API = process.env.UNISENDER_API || 'https://go2.unisender.ru/ru/transactional/api/v1/email/send.json';
const UNISENDER_FROM = process.env.UNISENDER_FROM || '';
const LETTR_KEY = process.env.LETTR_API_KEY || '';
const LETTR_API = process.env.LETTR_API || 'https://app.lettr.com/api/emails';
const MAILEROO_KEY = process.env.MAILEROO_SENDING_KEY || '';
const MAILEROO_API = process.env.MAILEROO_API || 'https://smtp.maileroo.com/api/v2/emails';
const FE_TOKEN = process.env.FORWARDEMAIL_TOKEN || '';

function limited(ip, max = 120, scope = 'api', windowMs = 60000) {
  const key = scope + ':' + ip;
  const now = Date.now();
  const rec = BUCKET.get(key) || { n: 0, reset: now + windowMs };
  if (now >= rec.reset) {
    rec.n = 0;
    rec.reset = now + windowMs;
  }
  rec.n++;
  BUCKET.set(key, rec);
  if (BUCKET.size > 5000) BUCKET.clear();
  return rec.n > max;
}

async function readJson(req, limit = 200000) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string' && req.body) { try { return JSON.parse(req.body); } catch (e) {} }
  }
  return new Promise((resolve) => {
    let data = '';
    let tooLarge = false;
    req.on('data', (c) => {
      if (tooLarge) return;                 /* дальше просто дочитываем в никуда */
      data += c;
      if (data.length > limit) { tooLarge = true; data = ''; }
    });
    req.on('end', () => {
      if (tooLarge) {
        const err = new Error('тело запроса слишком большое');
        err.tooLarge = true;
        err.limits = limit;
        return resolve(err);
      }
      try {
        resolve(JSON.parse(data || '{}'));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function sendJson(res, code, obj, req) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function tooLargeRes(res, body) {
  if (body && body.tooLarge) {
    sendJson(res, 413, { ok: false, error: 'сообщение слишком большое — сократите его', limits: body.limits });
    return true;
  }
  return false;
}

async function readRawBody(req, limit) {
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) return req.body;
    if (typeof req.body === 'string') return Buffer.from(req.body);
    return Buffer.from(JSON.stringify(req.body));
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (c) => {
      size += c.length;
      if (tooLarge) return;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge) reject(new Error('письмо слишком большое'));
      else resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

async function sendViaMaileroo(to, subject, text, html, from) {
  const rawFrom = String(from || UNISENDER_FROM || MAIL_FROM).trim().replace(/^"|"$/g, '');
  const m = /^(.*?)\s*<([^>]+)>$/.exec(rawFrom);
  const fromEmail = (m ? m[2] : rawFrom).trim();
  const fromName = (m ? m[1].replace(/^"|"$/g, '').trim() : '') || 'MfiSerli';
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), MAIL_TIMEOUT);
  try {
    const r = await fetch(MAILEROO_API, { method: 'POST', signal: ctrl.signal,
      headers: { 'X-API-Key': MAILEROO_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ from: { address: fromEmail, display_name: fromName },
        to: [{ address: to }], subject, html: html || undefined, plain: text || undefined }) });
    let body = ''; try { body = await r.text(); } catch (e) {}
    let msg = ''; try { const j = JSON.parse(body); msg = j.message || ''; } catch (e) { msg = body.slice(0, 160); }
    if (r.ok) {
      let id = ''; try { const j = JSON.parse(body); id = (j.data && j.data.reference_id) || ''; } catch (e) {}
      return { sent: true, status: r.status, via: 'maileroo', job_id: id };
    }
    console.error('[mail] maileroo ' + r.status + ' ' + String(msg).slice(0, 200));
    return { sent: false, status: r.status, error: String(msg).slice(0, 200) };
  } catch (e) {
    console.error('[mail] maileroo: ' + e.message);
    return { sent: false, reason: e.message };
  } finally { clearTimeout(t); }
}

async function sendViaLettr(to, subject, text, html, from) {
  const rawFrom = String(from || UNISENDER_FROM || MAIL_FROM).trim().replace(/^"|"$/g, '');
  const m = /^(.*?)\s*<([^>]+)>$/.exec(rawFrom);
  const fromEmail = (m ? m[2] : rawFrom).trim();
  const fromName = (m ? m[1].replace(/^"|"$/g, '').trim() : '') || 'MfiSerli';
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), MAIL_TIMEOUT);
  try {
    const r = await fetch(LETTR_API, { method: 'POST', signal: ctrl.signal,
      headers: { Authorization: 'Bearer ' + LETTR_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ from: fromEmail, from_name: fromName, to: [to], subject,
        html: html || undefined, text: text || undefined, transactional: true }) });
    let body = ''; try { body = await r.text(); } catch (e) {}
    let msg = ''; try { const j = JSON.parse(body); msg = j.message || j.error_code || ''; } catch (e) { msg = body.slice(0, 160); }
    if (r.ok) {
      let id = ''; try { const j = JSON.parse(body); id = (j.data && (j.data.request_id || j.data.id)) || j.request_id || ''; } catch (e) {}
      return { sent: true, status: r.status, via: 'lettr', job_id: id };
    }
    console.error('[mail] lettr ' + r.status + ' ' + String(msg).slice(0, 200));
    return { sent: false, status: r.status, error: String(msg).slice(0, 200) };
  } catch (e) {
    console.error('[mail] lettr: ' + e.message);
    return { sent: false, reason: e.message };
  } finally { clearTimeout(t); }
}

async function sendOutbound(to, subject, text, html, from) {
  const tried = [];
  if (MAILEROO_KEY) {
    const r = await sendViaMaileroo(to, subject, text, html, from);
    if (r.sent) return { sent: true, status: r.status, via: 'maileroo', job_id: r.job_id };
    tried.push({ via: 'maileroo', status: r.status, error: r.error || r.reason });
  }
  if (LETTR_KEY) {
    const r = await sendViaLettr(to, subject, text, html, from);
    if (r.sent) return { sent: true, status: r.status, via: 'lettr', job_id: r.job_id };
    tried.push({ via: 'lettr', status: r.status, error: r.error || r.reason });
  }
  if (UNISENDER_KEY) {
    const r = await sendViaUnisender(to, subject, text, html, from);
    if (r.sent) return { sent: true, status: r.status, via: 'unisender', job_id: r.job_id, tried };
    tried.push({ via: 'unisender', status: r.status, error: r.error || r.reason });
  }
  return { sent: false, reason: tried.length ? 'все каналы отказали' : 'нет токенов отправки', tried };
}

async function sendViaUnisender(to, subject, text, html, from) {
  const rawFrom = String(from || UNISENDER_FROM || MAIL_FROM).trim().replace(/^"|"$/g, '');
  const m = /^(.*?)\s*<([^>]+)>$/.exec(rawFrom);
  const fromEmail = (m ? m[2] : rawFrom).trim();
  const fromName = (m ? m[1].replace(/^"|"$/g, '').trim() : '') || 'MfiSerli';
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), MAIL_TIMEOUT);
  try {
    const r = await fetch(UNISENDER_API, { method: 'POST', signal: ctrl.signal,
      headers: { 'X-API-KEY': UNISENDER_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ message: {
        recipients: [{ email: to }],
        from_email: fromEmail, from_name: fromName,
        subject, body: { html: html || undefined, plaintext: text || undefined },
      } }) });
    let body = ''; try { body = await r.text(); } catch (e) {}
    let msg = ''; try { const j = JSON.parse(body); msg = j.message || (Array.isArray(j.emails) ? '' : JSON.stringify(j).slice(0, 160)); } catch (e) { msg = body.slice(0, 160); }
    if (r.ok) {
      let job = ''; try { job = JSON.parse(body).job_id || ''; } catch (e) {}
      return { sent: true, status: r.status, via: 'unisender', job_id: job };
    }
    console.error('[mail] unisender ' + r.status + ' ' + String(msg).slice(0, 200));
    return { sent: false, status: r.status, error: String(msg).slice(0, 200) };
  } catch (e) {
    console.error('[mail] unisender: ' + e.message);
    return { sent: false, reason: e.message };
  } finally { clearTimeout(t); }
}

function systemMailHtml(title, text, link) {
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const paras = esc(text).split('\n').filter(Boolean).map((l) => '<p style="margin:0 0 14px;color:#d7d7de;font-size:15px;line-height:1.6">' + l + '</p>').join('');
  return '<!doctype html><html><body style="margin:0;padding:24px;background:#0b0b0e;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif">' +
    '<div style="max-width:480px;margin:0 auto;background:#141418;border:1px solid #2a2a33;border-radius:14px;overflow:hidden">' +
    '<div style="padding:22px 26px;border-bottom:1px solid #2a2a33;display:flex;align-items:center;gap:10px"><span style="display:inline-block;width:26px;height:26px;border-radius:7px;background:#e0b566;color:#1a1407;font-weight:800;text-align:center;line-height:26px;font-size:13px">M</span><span style="color:#f3f3f5;font-weight:700;font-size:15px;letter-spacing:.08em">MFISERLI</span></div>' +
    '<div style="padding:26px"><h1 style="margin:0 0 14px;color:#f3f3f5;font-size:20px;line-height:1.3;font-weight:650">' + esc(title) + '</h1>' + paras +
    (link ? '<p style="margin:18px 0 0"><a href="' + esc(link) + '" style="display:inline-block;padding:11px 18px;border-radius:9px;background:#e0b566;color:#1a1407;text-decoration:none;font-weight:650;font-size:14px">Открыть ссылку</a></p><p style="margin:12px 0 0;color:#8a8a93;font-size:12px;word-break:break-all">Если кнопка не работает: <a href="' + esc(link) + '" style="color:#e0b566">' + esc(link) + '</a></p>' : '') +
    '</div><div style="padding:14px 26px;border-top:1px solid #2a2a33;color:#7a7a84;font-size:12px">Это автоматическое письмо сервиса MfiSerli. Отвечать на него не нужно.</div></div></body></html>';
}

async function sendSystemMail(to, subject, text, link) {
  const html = systemMailHtml(subject.replace(/\s+—\s+.*$/, ''), text, link);
  const from = (() => { const m = /^(.*?)\s*<([^>]+)>$/.exec(MAIL_FROM); return { email: m ? m[2] : MAIL_FROM, name: m ? m[1].replace(/^"|"$/g, '') || 'MfiSerli' : 'MfiSerli' }; })();
  const tried = [];                                  /* журнал каналов: видно, кто отказал и почему */
  if (MAILEROO_KEY || LETTR_KEY || UNISENDER_KEY) {  /* Maileroo → Lettr → Unisender: свой домен */
    const r = await sendOutbound(to, subject, text, html, UNISENDER_FROM || MAIL_FROM);
    if (r.sent) return { sent: true, status: r.status, via: r.via, job_id: r.job_id };
    (r.tried || []).forEach((x) => tried.push(x));
  }
  if (MAILTRAP_TOKEN) {
    try {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), MAIL_TIMEOUT);
      const r = await fetch(MAILTRAP_API, { method: 'POST', signal: ctrl.signal, headers: { Authorization: 'Bearer ' + MAILTRAP_TOKEN, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ from, to: [{ email: to }], subject, text, html, category: 'system' }) });
      clearTimeout(t);
      let body = ''; try { body = await r.text(); } catch (e) {}
      let msg = ''; try { const j = JSON.parse(body); msg = Array.isArray(j.errors) ? j.errors.map((e) => e.message || e).join('; ') : (j.message || j.title || ''); } catch (e) { msg = body.slice(0, 160); }
      if (r.ok) return { sent: true, status: r.status, via: 'mailtrap' };
      console.error('[mail] mailtrap ' + r.status + ' ' + msg.slice(0, 200));
      tried.push({ via: 'mailtrap', status: r.status, error: msg.slice(0, 200) });
    } catch (e) { console.error('[mail] mailtrap: ' + e.message); tried.push({ via: 'mailtrap', reason: e.message }); }
  }
  if (MJ_PUBLIC && MJ_PRIVATE) {                     /* Mailjet: подтверждённый адрес отправителя, домен не обязателен */
    try {
      const rawFrom = (process.env.MJ_FROM || MAIL_FROM).trim().replace(/^"|"$/g, '');
      const mj = /^(.*?)\s*<([^>]+)>$/.exec(rawFrom);
      const mFrom = mj ? { Email: mj[2].trim(), Name: mj[1].replace(/^"|"$/g, '').trim() || 'MfiSerli' } : { Email: rawFrom, Name: 'MfiSerli' };
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), MAIL_TIMEOUT);
      const r = await fetch(MJ_API, { method: 'POST', signal: ctrl.signal,
        headers: { Authorization: 'Basic ' + Buffer.from(MJ_PUBLIC + ':' + MJ_PRIVATE).toString('base64'), 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ Messages: [{ From: mFrom, To: [{ Email: to }], Subject: subject, TextPart: text, HTMLPart: html }] }) });
      clearTimeout(t);
      let body = ''; try { body = await r.text(); } catch (e) {}
      let msg = ''; try { const j = JSON.parse(body); const m0 = (j.Messages || [])[0]; msg = (j.ErrorMessage || (m0 && m0.Status === 'error' && m0.Errors && m0.Errors[0] && m0.Errors[0].ErrorMessage) || (j.errors && JSON.stringify(j.errors)) || ''); } catch (e) { msg = body.slice(0, 160); }
      const mjOk = r.ok && (!body || !/"Status"\s*:\s*"error"/.test(body));
      if (mjOk) return { sent: true, status: r.status, via: 'mailjet' };
      console.error('[mail] mailjet ' + r.status + ' ' + String(msg).slice(0, 200));
      tried.push({ via: 'mailjet', status: r.status, error: String(msg).slice(0, 200) });
    } catch (e) { console.error('[mail] mailjet: ' + e.message); tried.push({ via: 'mailjet', reason: e.message }); }
  }
  if (BREVO_KEY) {                                   /* Brevo: домен не обязателен, хватает подтверждённого адреса */
    try {
      /* у Brevo адрес отправителя должен быть подтверждён в аккаунте; имя может быть любым */
      const rawFrom = (BREVO_FROM || MAIL_FROM).trim().replace(/^"|"$/g, '');
      const m = /^(.*?)\s*<([^>]+)>$/.exec(rawFrom);
      const bFrom = m ? { email: m[2].trim(), name: m[1].replace(/^"|"$/g, '').trim() || 'MfiSerli' } : { email: rawFrom, name: 'MfiSerli' };
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), MAIL_TIMEOUT);
      const r = await fetch(BREVO_API, { method: 'POST', signal: ctrl.signal, headers: { 'api-key': BREVO_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sender: bFrom, to: [{ email: to }], subject, textContent: text, htmlContent: html, headers: { 'X-Mailer': 'MfiSerli' } }) });
      clearTimeout(t);
      let body = ''; try { body = await r.text(); } catch (e) {}
      let msg = ''; try { const j = JSON.parse(body); msg = j.message || j.code || ''; } catch (e) { msg = body.slice(0, 160); }
      if (r.ok) return { sent: true, status: r.status, via: 'brevo' };
      console.error('[mail] brevo ' + r.status + ' ' + String(msg).slice(0, 200));
      tried.push({ via: 'brevo', status: r.status, error: String(msg).slice(0, 200) });
    } catch (e) { console.error('[mail] brevo: ' + e.message); tried.push({ via: 'brevo', reason: e.message }); }
  }
  if (!FE_TOKEN) return { sent: false, reason: tried.length ? 'все каналы отказали' : 'нет токена отправки', tried };
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), MAIL_TIMEOUT);
    let r;
    try {
      r = await fetch(API_MAIL + '/emails', {
        method: 'POST', signal: ctrl.signal, headers: { Authorization: 'Basic ' + Buffer.from(FE_TOKEN + ':').toString('base64'), 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: MAIL_FROM, to, subject, text, html }),
      });
    } finally { clearTimeout(t); }
    if (r.ok) return { sent: true, status: r.status, via: 'forwardemail' };
    tried.push({ via: 'forwardemail', status: r.status });
    return { sent: false, via: 'forwardemail', status: r.status, tried };
  } catch (e) {
    tried.push({ via: 'forwardemail', reason: e.message });
    return { sent: false, via: 'forwardemail', reason: e.message, tried };
  }
}

function inboundClientIp(req) {
  const xff = String((req.headers && req.headers['x-forwarded-for']) || '');
  const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length) return parts[parts.length - 1];
  if (req.headers && req.headers['x-real-ip']) return String(req.headers['x-real-ip']).trim();
  return (req.socket && req.socket.remoteAddress) || '';
}
/* Верификация отправителя вебхука по IP/PTR ForwardEmail (их штатный бесплатный способ,
   страница /en/ips): либо IP из опубликованного списка, либо обратный DNS на *.forwardemail.net. */
async function feIpOk(req) {
  const ip = inboundClientIp(req);
  if (!ip) return false;
  const allow = String(process.env.MAIL_INBOUND_ALLOWED_IPS || '').split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allow.indexOf(String(ip).toLowerCase()) >= 0) { console.log('[inbound] FE ip list hit:', ip); return true; }
  try {
    const names = await dns.reverse(ip);
    const ok = names.some((n) => /(^|\.)forwardemail\.net\.?$/i.test(n));
    console.log('[inbound] FE ptr check:', ip, names.join(','), ok);
    return ok;
  } catch (e) { console.log('[inbound] FE ptr fail:', ip, e.message); return false; }
}

async function handleInbound(req, res, url) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'только POST' });
  }
  /* Режимы: HMAC-подпись (если ключ задан) → проверка после чтения тела;
     FE-IP — по исходному IP/PTR; иначе токен (заголовок или ?k=). */
  const ipMode = String(process.env.MAIL_INBOUND_TRUST_FE_IP || '') === '1';
  const hasSig = Boolean(String((req.headers || {})['x-webhook-signature'] || ''));
  let ipOk = false;
  /* Подпись пришла — проверяем только её (по телу, ниже). Подписи нет — запасные
     пути: проверка по IP/PTR ForwardEmail или legacy-токен. Так заданный
     HMAC-ключ не ломает приём, если провайдер подпись не шлёт. */
  if (!hasSig && ipMode) ipOk = await feIpOk(req);
  if (!hasSig && !ipOk && !inbox.INBOUND_HMAC_KEY && !inbox.verifyInboundAuth(req, url, Buffer.alloc(0))) {
    return sendJson(res, 403, { ok: false, error: 'неверный токен приёмника' });
  }

  let raw;
  try {
    const buf = await readRawBody(req, inbox.MAX_BODY_BYTES);
    if (!ipOk && !inbox.verifyInboundAuth(req, url, buf)) {
      return sendJson(res, 403, { ok: false, error: 'неверная подпись приёмника' });
    }
    console.log('[inbound] доступ разрешён: подпись=' + (hasSig ? 'проверена' : 'нет') + ' ip=' + ipOk);
    raw = buf.toString('utf8');
  } catch (e) {
    return sendJson(res, 413, { ok: false, error: e.message });
  }

  let msg;
  try {
    /* ForwardEmail присылает JSON: готовые поля + raw с оригиналом.
       На всякий случай поддерживаем и «голый» MIME. */
    let payload = null;
    const trimmed = raw.replace(/^\uFEFF/, '').trimStart();
    if (trimmed.startsWith('{')) {
      try {
        payload = JSON.parse(trimmed);
      } catch {
        payload = null;
      }
    }
    msg = payload ? inbox.ingestPayload(payload) : inbox.ingest(raw);
  } catch (e) {
    console.error('[inbound] не разобрал письмо:', e && e.message);
    return sendJson(res, 200, { ok: true, note: 'письмо отброшено: не удалось разобрать' });
  }

  try { await inbox.flushInbox(); } catch (e) {}
  try { const am = aliasesMod(); if (am && am.flush) await am.flush(); } catch (e) {}
  console.log('[inbound] письмо принято:', msg.id, msg.size, 'байт');
  return sendJson(res, 200, { ok: true, id: msg.id, accepted: true });
}

function setSessionCookie(req, res, token) {
  const secure = req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  const host = String(req.headers.host || '');
  let domain = String(process.env.SESSION_COOKIE_DOMAIN || '.mfiserli.de5.net').trim();
  if (host.indexOf('mfimail.de5.net') >= 0) domain = '.mfimail.de5.net';
  else if (host.indexOf('mfiserli.de5.net') >= 0) domain = '.mfiserli.de5.net';
  res.setHeader('Set-Cookie',
    'mfs_session=' + encodeURIComponent(token || '') +
    '; Path=/; Max-Age=' + (token ? 2592000 : 0) +
    '; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '') + (domain ? '; Domain=' + domain : ''));
}

async function handleAuth(req, res, url) {
  const route = url.pathname.replace(/^\/api\/auth\/?/, '').replace(/\/$/, '');
  const me = await auth.fromRequest(req);

  if (route === 'register' && req.method === 'POST') {
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    const meta = {
      ip: String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(),
      ua: String(req.headers['user-agent'] || ''),
      lang: String(req.headers['accept-language'] || ''),
      tz: String((body && body.tz) || ''),
      platform: String((body && body.platform) || ''),
    };
    /* мягкое правило против ферм: больше 2 новых аккаунтов с одного отпечатка за сутки — стоп.
       Семьи за одним компьютером под это не попадают: у них разные браузеры/устройства. */
    const fp = auth.fingerprint(meta);
    const same = await auth.recentByFp(fp, 24);
    if (same >= 2) {
      return sendJson(res, 429, {
        ok: false,
        error: 'с этого устройства уже создавали аккаунты сегодня. Подождите сутки или напишите в поддержку.',
      });
    }
    const r = await auth.register({
      email: body && body.email,
      password: body && body.password,
      alias: body && body.alias,
      displayName: body && body.displayName,
      birthYear: body && body.birthYear,
      parentConsent: !!(body && body.parentConsent),
      serviceEmailConsent: body && body.serviceEmailConsent === true,
      role: body && body.role,
      meta,
    });
    if (r.error) return sendJson(res, 400, { ok: false, error: r.error });
    const user = r.user;
    const link = 'https://' + auth.MAIL_DOMAIN + '/verify?id=' + encodeURIComponent(user.id) + '&t=' + user.verifyToken;
    const mail = await sendSystemMail(user.email, 'Подтвердите адрес — MfiSerli Mail',
      'Ваш ящик на MfiSerli Mail: ' + user.alias + '\nПодтвердите адрес, чтобы закрепить аккаунт — кнопка ниже.', link);
    setSessionCookie(req, res, auth.tokenFor(user));
    return sendJson(res, 200, {
      ok: true,
      token: auth.tokenFor(user),
      user: auth.publicView(user),
      mail,
      note: 'Аккаунт создан. Ящик ' + user.alias + ' уже принимает почту.',
    });
  }

  if (route === 'login' && req.method === 'POST') {
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    const r = await auth.login(body && body.email, body && body.password);
    if (r.error) return sendJson(res, 401, { ok: false, error: r.error });
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    auth.touchLogin(r.user.id, ip).catch(() => {});
    const token = auth.tokenFor(r.user);
    setSessionCookie(req, res, token);
    return sendJson(res, 200, { ok: true, token, user: auth.publicView(r.user) });
  }

  if (route === 'me' && req.method === 'GET') {
    if (!me) return sendJson(res, 401, { ok: false, error: 'нужно войти' });
    return sendJson(res, 200, { ok: true, user: auth.publicView(me) });
  }

  if (route === 'verify' && (req.method === 'GET' || req.method === 'POST')) {
    const q = Object.fromEntries(url.searchParams);
    const body = req.method === 'POST' ? await readJson(req) : {};
    const id = (body && body.id) || q.id;
    const t = (body && body.token) || q.t;
    const user = await auth.findById(id);
    if (!user) return sendJson(res, 404, { ok: false, error: 'аккаунт не найден' });
    const done = await auth.verify(user.id, t);
    if (!done) return sendJson(res, 400, { ok: false, error: 'ссылка неверна или уже использована' });
    const updated = await auth.findById(user.id) || user;
    return sendJson(res, 200, { ok: true, verified: true, user: auth.publicView(updated) });
  }

  if (route === 'forgot' && req.method === 'POST') {
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    const user = await auth.issueReset(body && body.email);
    if (!user) return sendJson(res, 200, { ok: true, note: 'если такой адрес есть, письмо отправлено' });
    const link = 'https://' + auth.MAIL_DOMAIN + '/reset?t=' + user.resetToken;
    const mail = await sendSystemMail(user.email, 'Сброс пароля — MfiSerli Mail', 'Мы получили запрос на сброс пароля вашего аккаунта MfiSerli. Ссылка действует один час. Если это были не вы — просто проигнорируйте письмо.', link);
    /* Ссылку наружу не отдаём НИКОГДА: иначе любой, кто знает чужой адрес, угоняет аккаунт.
       Ответ одинаковый для существующего и несуществующего адреса — чтобы не выдавать наличие. */
    if (!mail.sent) console.error('[mail] сброс пароля не отправлен:', (mail.reason || '').slice(0, 120));
    return sendJson(res, 200, { ok: true, note: 'если такой адрес есть, письмо отправлено' });
  }

  if (route === 'reset' && req.method === 'POST') {
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    const r = await auth.resetPassword(body && body.token, body && body.password);
    if (r.error) return sendJson(res, 400, { ok: false, error: r.error });
    const token = auth.tokenFor(r.user);
    setSessionCookie(req, res, token);
    return sendJson(res, 200, { ok: true, token, user: auth.publicView(r.user) });
  }

  /* ---- профиль MfiSerli ID ---- */

  if (route === 'profile' && req.method === 'GET') {
    if (!me) return sendJson(res, 401, { ok: false, error: 'нужно войти' });
    return sendJson(res, 200, { ok: true, user: auth.publicView(me) });
  }

  if (route === 'profile' && (req.method === 'POST' || req.method === 'PATCH')) {
    if (!me) return sendJson(res, 401, { ok: false, error: 'нужно войти' });
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    const r = await auth.updateProfile(me.id, body || {});
    if (r.error) return sendJson(res, 400, { ok: false, error: r.error });
    return sendJson(res, 200, { ok: true, user: auth.publicView(r.user) });
  }

  if (route === 'password' && req.method === 'POST') {
    if (!me) return sendJson(res, 401, { ok: false, error: 'нужно войти' });
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    const r = await auth.changePassword(me.id, body && body.current, body && body.password);
    if (r.error) return sendJson(res, 400, { ok: false, error: r.error });
    return sendJson(res, 200, { ok: true, note: 'пароль изменён' });
  }

  if (route === 'delete' && req.method === 'POST') {
    if (!me) return sendJson(res, 401, { ok: false, error: 'нужно войти' });
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    if (!body || !body.password) return sendJson(res, 400, { ok: false, error: 'введите пароль' });
    const lr = await auth.login(me.email, body.password);
    if (lr.error || !lr.user) return sendJson(res, 401, { ok: false, error: 'неверный пароль' });
    /* полное удаление: как в админском user-delete — аккаунт и все данные сервисов */
    const r = await auth.deleteUser(me.id);
    if (!r || !r.ok) return sendJson(res, 404, r || { ok: false, error: 'аккаунт не найден' });
    try { admin.deleteUserConvs(me.id); } catch (e) { console.warn('user delete convs:', e && e.message); }
    try {
      const dir = path.join(__dirname, 'data', 'ai-files', String(me.id));
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) { console.warn('user delete files:', e && e.message); }
    try { inbox.removeForAddress(me.alias); } catch (e) { console.warn('user delete mail:', e && e.message); }
    try { await chat.cleanupUser(me.id); } catch (e) { console.warn('user delete chat:', e && e.message); }
    try { await musicReq.deleteByUser(me.id); } catch (e) { console.warn('user delete music:', e && e.message); }
    setSessionCookie(req, res, '');
    return sendJson(res, 200, { ok: true });
  }

  /* Одноразовый токен для перехода на соседний домен mfimail.de5.net.
     Выдаётся только действующей центральной сессии и живёт 60 секунд. */
  if (route === 'handoff' && req.method === 'POST') {
    if (!me) return sendJson(res, 401, { ok: false, error: 'нужно войти' });
    const token = auth.issueHandoff(me.id);
    return sendJson(res, 200, { ok: true, token, expiresIn: 60 });
  }

  /* Обмен одноразового токена перехода на обычную сессию.
     Старые полные токены остаются совместимыми для уже существующих ссылок. */
  if (route === 'exchange' && req.method === 'POST') {
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    let user = await auth.consumeHandoff(body && body.token);
    if (!user) {
      const uid = auth.userIdFromToken(body && body.token);
      if (uid) user = await auth.findById(uid);
    }
    if (!user || user.blocked) return sendJson(res, 400, { ok: false, error: 'ссылка недействительна или устарела' });
    const token = auth.tokenFor(user);
    setSessionCookie(req, res, token);
    return sendJson(res, 200, { ok: true, token, user: auth.publicView(user) });
  }

  if (route === 'logout' && req.method === 'POST') {
    setSessionCookie(req, res, '');
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { ok: false, error: 'неизвестный метод' });
}

function fromObj(f) {
  if (typeof f === 'string') return { address: f, name: '' };
  if (f && typeof f === 'object') {
    if (f.value && Array.isArray(f.value)) return { address: (f.value[0] || {}).address || '', name: (f.value[0] || {}).name || '' };
    return { address: f.address || '', name: f.name || '' };
  }
  return { address: '', name: '' };
}
function isMailTeam(me) {
  const role = String((me && me.role) || 'member');
  const myLocal = String((me && me.alias) || '').split('@')[0].toLowerCase();
  return role === 'owner' || role === 'admin' || ['support', 'admin', 'owner', 'ehot.ehotbi4'].includes(myLocal);
}
function isProUser(me) {
  return String((me && me.plan) || 'free') === 'pro' || isMailTeam(me);
}
function rndLocal() {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  const b = crypto.randomBytes(10);
  for (let i = 0; i < 10; i++) out += abc[b[i] % abc.length];
  return out;
}

async function handleAliases(req, res, url, me) {
  const mod = aliasesMod();
  if (!mod) return sendJson(res, 503, { ok: false, error: 'модуль алиасов недоступен' });
  const route = url.pathname.replace(/^\/api\/me\/aliases\/?/, '').replace(/\/$/, '');
  const owner = String((me && me.alias) || '').toLowerCase();
  const pro = isProUser(me);

  if (route === '' && req.method === 'GET') {
    const items = mod.listFor(owner).map((a) => ({
      alias: a.alias, label: a.label || '', enabled: a.enabled !== false,
      createdAt: a.createdAt, delivered: a.delivered || 0, lastMail: a.lastMail || null,
    }));
    return sendJson(res, 200, {
      ok: true, domain: mod.ALIAS_DOMAIN, plan: String((me && me.plan) || 'free'),
      isPro: pro, isTeam: isMailTeam(me), max: mod.MAX_PER_USER, aliases: items,
    });
  }

  if (route === '' && req.method === 'POST') {
    if (!pro) return sendJson(res, 403, { ok: false, error: 'анонимные адреса — функция MfiMail PRO', needPlan: 'pro' });
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    const label = String((body && body.label) || '').slice(0, 60);
    const want = String((body && body.name) || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 24) || rndLocal();
    const r = mod.create({ owner, alias: want + '@' + mod.ALIAS_DOMAIN, label });
    if (r.error) return sendJson(res, 400, { ok: false, error: r.error });
    await mod.flush();
    return sendJson(res, 200, { ok: true, alias: r.alias.alias, label: r.alias.label, enabled: true });
  }

  if (route === 'toggle' && req.method === 'POST') {
    if (!pro) return sendJson(res, 403, { ok: false, error: 'анонимные адреса — функция MfiMail PRO', needPlan: 'pro' });
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    const a = mod.find(String((body && body.alias) || ''));
    if (!a || a.owner !== owner) return sendJson(res, 404, { ok: false, error: 'адрес не найден' });
    const r = mod.setEnabled(a.alias, body && body.enabled !== false);
    await mod.flush();
    return sendJson(res, 200, { ok: true, alias: r.alias.alias, enabled: r.alias.enabled });
  }

  if (route === 'delete' && req.method === 'POST') {
    if (!pro) return sendJson(res, 403, { ok: false, error: 'анонимные адреса — функция MfiMail PRO', needPlan: 'pro' });
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    const a = mod.find(String((body && body.alias) || ''));
    if (!a || a.owner !== owner) return sendJson(res, 404, { ok: false, error: 'адрес не найден' });
    mod.remove(a.alias);
    await mod.flush();
    return sendJson(res, 200, { ok: true, removed: a.alias });
  }

  return sendJson(res, 404, { ok: false, error: 'не найдено' });
}

async function handleMyMail(req, res, url, me) {
  const route = url.pathname.replace(/^\/api\/me\/mail\/?/, '').replace(/\/$/, '');
  const address = me.alias;
  /* может ли аккаунт отправлять письма — правило доступа 2026-12-14.
     Флаг отдаём клиенту, чтобы кнопка «Написать письмо» была видна только им. */
  const role = String((me && me.role) || 'member');
  const myLocal = String(address || '').split('@')[0].toLowerCase();
  const canSend = role === 'owner' || role === 'admin' || ['support', 'admin', 'owner', 'ehot.ehotbi4'].includes(myLocal);

  if (route === '' && req.method === 'GET') {
    const items = inbox.listFor(address).map((m) => {
      const f = fromObj(m.from);
      if (!f.name && m.from_name) f.name = m.from_name;
      return ({
      id: m.id, from: f, to: [address],
      viaAlias: (m.alias && String(m.alias).toLowerCase() !== String(address || '').toLowerCase()) ? m.alias : '',
      subject: m.subject, intro: m.preview, seen: !!m.seen,
      /* listFor() отдаёт attachments числом, полный объект — массивом */
      hasAttachments: Array.isArray(m.attachments) ? m.attachments.length > 0 : Number(m.attachments || 0) > 0,
      size: m.size, createdAt: m.date,
      });
    });
    return sendJson(res, 200, { ok: true, address, messages: items, count: items.length, canSend });
  }

  if (route === 'stats' && req.method === 'GET') {
    const all = inbox.listFor(address);
    return sendJson(res, 200, {
      ok: true, address,
      messages: all.length,
      unread: all.filter((m) => !m.seen).length,
      bytes: all.reduce((s, m) => s + (m.size || 0), 0),
      canSend,
    });
  }

  /* исходящая почта: отправка письма от имени своего ящика через Unisender Go.
     ДОСТУП: только владелец/админ/служебные ящики (support, admin, owner).
     Обычным участникам отправка запрещена — правило доступа 2026-12-14. */
  if (route === 'send' && req.method === 'POST') {
    const role = String((me && me.role) || 'member');
    const myLocal = String(address || '').split('@')[0].toLowerCase();
    const allowed = role === 'owner' || role === 'admin' || ['support', 'admin', 'owner', 'ehot.ehotbi4'].includes(myLocal);
    if (!allowed) return sendJson(res, 403, { ok: false, error: 'отправка писем доступна только владельцу, админу и службе поддержки' });
    const body = await readJson(req);
    if (tooLargeRes(res, body)) return;
    const to = String((body && body.to) || '').trim();
    const subject = String((body && body.subject) || '(без темы)').slice(0, 300);
    const text = String((body && body.text) || '');
    const html = String((body && body.html) || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return sendJson(res, 400, { ok: false, error: 'укажите корректный адрес получателя' });
    if (!text && !html) return sendJson(res, 400, { ok: false, error: 'пустое письмо' });
    if (!MAILEROO_KEY && !LETTR_KEY && !UNISENDER_KEY) return sendJson(res, 503, { ok: false, error: 'исходящая почта не настроена' });
    const meName = (me && (me.name || me.login)) || 'MfiSerli';
    /* отправка от имени анонимного алиаса (режим «Анонимность») — только команда сервиса */
    const fromAlias = String((body && body.fromAlias) || '').trim().toLowerCase();
    let fromAddr = address;
    if (fromAlias) {
      const mod = aliasesMod();
      const a = mod && mod.find(fromAlias);
      /* алиас должен принадлежать отправителю — чужими масками отправлять нельзя */
      if (!a || String(a.owner) !== String(me.id)) return sendJson(res, 400, { ok: false, error: 'такого анонимного адреса нет' });
      fromAddr = fromAlias;
    }
    const r = await sendOutbound(to, subject, text, html || undefined, meName + ' <' + fromAddr + '>');
    if (!r.sent) return sendJson(res, 502, { ok: false, error: 'не удалось отправить: ' + (r.error || r.reason || 'все каналы отказали'), tried: r.tried || [] });
    return sendJson(res, 200, { ok: true, via: r.via, job_id: r.job_id, from: fromAddr, to });
  }

  const m = route.match(/^([^/]+)$/);
  if (m) {
    const d = inbox.get(m[1]);
    if (!d) return sendJson(res, 404, { ok: false, error: 'письмо не найдено' });
    /* адреса получателей лежат объектами {name,address}, поэтому берём поле address */
    const to = (d.to || []).map((t) => (typeof t === 'string' ? t : (t && t.address) || '')).join(' ').toLowerCase();
    const mine = to.includes(address) || String(d.from || '').toLowerCase() === address || inbox.isCcOf(address, d) || String(d.deliveredTo || '').toLowerCase() === String(address || '').toLowerCase();
    if (!mine) return sendJson(res, 403, { ok: false, error: 'это письмо не ваше' });
    if (req.method === 'DELETE') {
      inbox.remove(m[1]);
      await inbox.flushInbox();
      return sendJson(res, 200, { ok: true });
    }
    /* прочтение письма помечает его прочитанным (счётчик непрочитанных должен падать) */
    d.seen = true;
    await inbox.flushInbox();
    return sendJson(res, 200, {
      ok: true,
      message: {
        id: d.id, from: fromObj(d.from), to: d.to || [],
        subject: d.subject, intro: d.preview, text: d.text, html: d.html || '',
        seen: true, hasAttachments: (d.attachments || []).length > 0, attachments: d.attachments || [],
        size: d.size, createdAt: d.date,
      },
    });
  }

  return sendJson(res, 404, { ok: false, error: 'неизвестный метод' });
}

module.exports = { handleAuth, handleMyMail, handleAliases, handleInbound, limited, sendJson, setSessionCookie };
