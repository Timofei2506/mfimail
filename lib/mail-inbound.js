'use strict';
/* ============================================================
   Приём почты от ForwardEmail (https://forwardemail.net)
   ------------------------------------------------------------
   ForwardEmail при каждом письме делает POST на адрес из DNS TXT с JSON/MIME
   в теле. Мы разбираем письмо сами, без внешних библиотек, и складываем
   в память процесса. Письма переживают перезапуск благодаря дампу на диск
   и живут до истечения TTL. Предпочтительная авторизация — HMAC-подпись
   X-Webhook-Signature; query-токен оставлен только как явно включаемый legacy-режим.
   ============================================================ */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* режим «Анонимность»: алиасы домена-маски (может отсутствовать на старых деплоях) */
let aliases = null;
try { aliases = require('./aliases.js'); } catch (e) { console.warn('[inbound] aliases:', e.message); }

/* сколько писем и как долго держим: память у Free-тарифа 256 МБ */
const MAX_MESSAGES = 200;
const TTL_DAYS = Number(process.env.MAIL_TTL_DAYS || 365);
const MAX_BODY_BYTES = 12 * 1024 * 1024; // письма крупнее не принимаем
const OWNER = (process.env.MAIL_OWNER || 'owner').toLowerCase();
const MAILBOX_DOMAIN = process.env.MAILBOX_DOMAIN || 'mfimail.de5.net';
/* копии писем на служебные адреса (support@, owner@) дополнительно приходят на личные ящики из MAIL_CC
   (по умолчанию ehot.ehotbi4) — список через запятую; без «@» — на почтовом домене */
const CC_LIST = String(process.env.MAIL_CC || 'ehot.ehotbi4').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).map((a) => (a.includes('@') ? a : a + '@' + MAILBOX_DOMAIN));
const CC_SOURCES = String(process.env.MAIL_CC_FROM || 'support,owner').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).map((a) => (a.includes('@') ? a : a + '@' + MAILBOX_DOMAIN));
function isCcOf(address, msg) {
  const want = String(address || '').toLowerCase().trim();
  if (!CC_LIST.includes(want) || !msg) return false;
  const tos = (msg.to || []).map((t) => (typeof t === 'string' ? t : (t && t.address) || '')).map((x) => String(x).toLowerCase());
  tos.push(String(msg.alias || '').toLowerCase());
  return tos.some((a) => CC_SOURCES.includes(a));
}

/* Секреты приёмника берутся только из окружения. Запасного значения в коде быть не должно:
   исходники могут попасть в архив или репозиторий, а вебхук — в публичный доступ.
   MAIL_INBOUND_HMAC_KEY включает строгий режим ForwardEmail X-Webhook-Signature.
   Legacy query-параметр допускается только при явном MAIL_INBOUND_ALLOW_QUERY=1. */
const INBOUND_TOKEN = String(process.env.MAIL_INBOUND_TOKEN || '').trim();
const INBOUND_HMAC_KEY = String(process.env.MAIL_INBOUND_HMAC_KEY || '').trim();
const INBOUND_USER = String(process.env.MAIL_INBOUND_USER || 'forwardemail').trim();
const INBOUND_ALLOW_QUERY = process.env.MAIL_INBOUND_ALLOW_QUERY === '1';

function authEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/* Проверка авторизации входящего вебхука. В HMAC-режиме query/Bearer/Basic не принимаются:
   подпись должна быть вычислена провайдером над точным телом запроса. */
function verifyInboundAuth(req, url, rawBody) {
  if (INBOUND_HMAC_KEY) {
    const signature = String(req.headers['x-webhook-signature'] || '');
    const expected = crypto.createHmac('sha256', INBOUND_HMAC_KEY).update(rawBody || Buffer.alloc(0)).digest('hex');
    return authEqual(signature, expected);
  }
  if (!INBOUND_TOKEN) return false;

  const authorization = String(req.headers.authorization || '');
  if (authorization) {
    const bearer = /^Bearer\s+(.+)$/i.exec(authorization);
    if (bearer) return authEqual(bearer[1].trim(), INBOUND_TOKEN);
    const basic = /^Basic\s+(.+)$/i.exec(authorization);
    if (basic) {
      try {
        const decoded = Buffer.from(basic[1].trim(), 'base64').toString('utf8');
        const colon = decoded.indexOf(':');
        if (colon < 0) return false;
        return authEqual(decoded.slice(0, colon), INBOUND_USER) && authEqual(decoded.slice(colon + 1), INBOUND_TOKEN);
      } catch {
        return false;
      }
    }
    return false;
  }

  return INBOUND_ALLOW_QUERY && authEqual(url.searchParams.get('k') || '', INBOUND_TOKEN);
}

/* ---------------- хранилище ---------------- */

const store = new Map(); // id -> message
/* письма переживают перезапуск: дамп на диск рядом с данными (MAIL_DATA_DIR или data/) */

/* --- хранение в Supabase kv (вместо файла: серверлесс Vercel) --- */
const SB_URL = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SB_KEY = String(process.env.SUPABASE_SERVICE_KEY || '');
function sbHeaders(extra) {
  const h = Object.assign({ apikey: SB_KEY }, extra || {});
  if (SB_KEY && !SB_KEY.startsWith('sb_secret_')) h.Authorization = 'Bearer ' + SB_KEY;
  return h;
}
async function kvGet(key) {
  if (!SB_URL || !SB_KEY) return null;
  const r = await fetch(SB_URL + '/rest/v1/kv?select=value&key=eq.' + encodeURIComponent(key), { headers: sbHeaders() });
  if (!r.ok) throw new Error('kv get ' + r.status);
  const rows = await r.json();
  return rows.length ? rows[0].value : null;
}
async function kvSet(key, value) {
  if (!SB_URL || !SB_KEY) return;
  const patch = await fetch(SB_URL + '/rest/v1/kv?key=eq.' + encodeURIComponent(key), {
    method: 'PATCH',
    headers: sbHeaders({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
    body: JSON.stringify({ value, updated_at: new Date().toISOString() }),
  });
  let rows = [];
  try { rows = await patch.json(); } catch (e) {}
  if (patch.ok && rows.length) return;
  const ins = await fetch(SB_URL + '/rest/v1/kv', {
    method: 'POST',
    headers: sbHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ key, value }),
  });
  if (!ins.ok && ins.status !== 409) throw new Error('kv set ' + ins.status);
}

const KV_KEY = 'mfimail.inbox.v1';
let _ready = null;
let _loadOk = false;
let _loadedAt = 0;
let _refreshing = null;
async function _loadFromKv() {
  const v = await kvGet(KV_KEY);
  _loadOk = true;
  _loadedAt = Date.now();
  if (v) {
    const arr = JSON.parse(v);
    /* подмешиваем только новые письма: удаления в других инстансах не воскрешаем и не теряем свои */
    if (Array.isArray(arr)) arr.forEach((m) => { if (m && m.id && !store.has(m.id)) store.set(m.id, m); });
  }
}
function whenReady() {
  if (!_ready) {
    _ready = _loadFromKv().catch((e) => { console.error('[inbox] load:', e.message); });
    return _ready;
  }
  /* тёплый серверлесс-инстанс мог загрузиться до внешней записи в kv — периодически освежаем */
  if (Date.now() - _loadedAt > 15000 && !_refreshing) {
    _refreshing = _loadFromKv().catch((e) => { console.error('[inbox] refresh:', e.message); }).finally(() => { _refreshing = null; });
    return _refreshing;
  }
  return _ready;
}
function loadInbox() { return whenReady(); }
let _writeChain = Promise.resolve();
function writeInbox() {
  if (!_loadOk) return _writeChain; /* загрузка из kv не удалась — не затираем хранимое пустым состоянием */
  const val = JSON.stringify([...store.values()]);
  _writeChain = _writeChain.then(() => kvSet(KV_KEY, val)).catch((e) => { console.error('[inbox] save:', e.message); });
  return _writeChain;
}
function saveInbox() { return writeInbox(); }
loadInbox();
const MESSAGE_ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
function newId() {
  let id;
  do {
    id = Array.from({ length: 14 }, () => MESSAGE_ID_CHARS[crypto.randomInt(MESSAGE_ID_CHARS.length)]).join('');
  } while (store.has(id));
  return id;
}

function prune() {
  const now = Date.now();
  for (const [id, m] of store) {
    if (!m || now - new Date(m.date).getTime() > TTL_DAYS * 864e5) store.delete(id);
  }
  /* если писем слишком много — режем самые старые */
  if (store.size > MAX_MESSAGES) {
    const ids = [...store.keys()].slice(0, store.size - MAX_MESSAGES);
    ids.forEach((id) => store.delete(id));
  }
  saveInbox();   /* письма переживают перезапуск */
}

/* ---------------- разбор MIME ---------------- */

function decodeQuotedPrintable(s) {
  const clean = s.replace(/=\r?\n/g, '');
  const chunks = [];
  let lit = '';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '=' && /^[0-9A-Fa-f]{2}$/.test(clean.substr(i + 1, 2))) {
      if (lit) { chunks.push(Buffer.from(lit, 'binary')); lit = ''; }
      chunks.push(Buffer.from([parseInt(clean.substr(i + 1, 2), 16)]));
      i += 2;
    } else {
      lit += ch;
    }
  }
  if (lit) chunks.push(Buffer.from(lit, 'binary'));
  return Buffer.concat(chunks);
}

function decodeBody(raw, encoding) {
  const enc = String(encoding || '').toLowerCase().trim();
  if (enc === 'base64') {
    try {
      return Buffer.from(raw.replace(/\s+/g, ''), 'base64');
    } catch {
      return Buffer.from(raw, 'utf8');
    }
  }
  if (enc === 'quoted-printable') return decodeQuotedPrintable(raw);
  return Buffer.from(raw, 'utf8');
}

/* «=?UTF-8?B?...?=» и «=?...?Q?...?=» -> читаемый текст */
function decodeWords(input) {
  let s = String(input || '');
  const re = /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g;
  s = s.replace(re, (all, charset, kind, payload) => {
    try {
      let buf;
      if (kind.toUpperCase() === 'B') buf = Buffer.from(payload, 'base64');
      else {
        buf = Buffer.from(
          payload.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (m2, h) =>
            String.fromCharCode(parseInt(h, 16))
          ),
          'binary'
        );
      }
      const label = /utf-?8/i.test(charset) ? 'utf8' : 'utf8';
      return buf.toString(label);
    } catch {
      return all;
    }
  });
  /* «фолд» в заголовках: переносы строк внутри значения */
  return s.replace(/\r?\n\s+/g, ' ').trim();
}

function parseAddresses(value) {
  const out = [];
  /* encoded-word может содержать и имя, и сам адрес в угловых скобках */
  const s = decodeWords(String(value || '')).replace(/\r?\n\s+/g, ' ');
  const re = /([^,<]*?)<([^>]+)>|([^\s,]+@[^\s,]+)/g;
  let m;
  while ((m = re.exec(s))) {
    const name = decodeWords(m[1] || '').replace(/^["']|["']$/g, '').trim();
    const addr = String(m[2] || m[3] || '').trim().replace(/^mailto:/i, '');
    if (addr.includes('@')) out.push({ name, address: addr.toLowerCase() });
  }
  return out;
}

function splitHeaders(text) {
  const idx = text.search(/\r?\n\r?\n/);
  const headRaw = idx === -1 ? text : text.slice(0, idx);
  const body = idx === -1 ? '' : text.slice(idx).replace(/^\r?\n\r?\n/, '');
  const headers = {};
  headRaw.split(/\r?\n(?![ \t])/).forEach((line) => {
    const m = line.match(/^([^:]+):\s*([\s\S]*)$/);
    if (!m) return;
    const key = m[1].toLowerCase().trim();
    const val = m[2];
    headers[key] = headers[key] ? headers[key] + ', ' + val : val;
  });
  return { headers, body };
}

function parseContentType(value) {
  const s = String(value || '');
  const [head, ...rest] = s.split(';');
  const out = { type: head.trim().toLowerCase(), params: {} };
  rest.forEach((p) => {
    const m = p.match(/^\s*([\w-]+)\s*=\s*"?([^";]*)"?\s*$/);
    if (m) out.params[m[1].toLowerCase()] = m[2].trim();
  });
  return out;
}

/* рекурсивный обход частей письма */
function walk(text, acc, depth) {
  if (depth > 12) return;
  const { headers, body } = splitHeaders(text);
  const ct = parseContentType(headers['content-type'] || 'text/plain');

  if (ct.type.startsWith('multipart/')) {
    let boundary = ct.params.boundary;
    if (!boundary) {
      acc.parts.push({ type: ct.type, text: body });
      return;
    }
    const sep = '--' + boundary;
    const chunks = body.split(sep);
    chunks.forEach((chunk) => {
      const piece = chunk.replace(/^\r?\n/, '');
      if (/^--\s*$/.test(piece) || piece.trim() === '' || piece.trim() === '--') return;
      walk(piece, acc, depth + 1);
    });
    return;
  }

  const dispo = String(headers['content-disposition'] || '');
  const filenameMatch = dispo.match(/filename\*?=(?:[^']*'[^']*')?"?([^";]+)"?/i);

  if (filenameMatch || /attachment/i.test(dispo)) {
    const name = decodeWords(filenameMatch ? filenameMatch[1] : '');
    acc.attachments.push({
      name: name || 'файл',
      type: ct.type,
      size: decodeBody(body, headers['content-transfer-encoding']).length,
    });
    return;
  }

  const buf = decodeBody(body, headers['content-transfer-encoding']);
  const kind = ct.type || 'text/plain';
  /* charset: пробуем utf-8, при явном KOI8/CP1251 оставляем как есть */
  const charset = (ct.params.charset || 'utf-8').toLowerCase();
  let content;
  if (/utf-?8|us-ascii/.test(charset) || !charset) content = buf.toString('utf8');
  else content = buf.toString('utf8');

  if (kind === 'text/plain') acc.text.push(content);
  else if (kind === 'text/html') acc.html.push(content);
  else acc.parts.push({ type: kind, size: buf.length });
}

function parseMessage(raw) {
  const acc = { text: [], html: [], attachments: [], parts: [] };
  walk(raw.replace(/\r\n/g, '\n'), acc, 0);
  return acc;
}

/* текст без тегов — для превью в списке */
function plainPreview(html) {
  return String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/* из сырого MIME в нашу структуру */
function toListFix(to) {
  return (to || []).map((t) => (typeof t === 'string' ? { address: t } : t)).filter(Boolean);
}

function routeAlias(toList) {
  if (!aliases) return null;
  try {
    const r = aliases.routeFor(toList);
    if (r && r.drop) return { drop: true };
    if (r) { try { aliases.touch(r.record.alias); } catch (e) {} return { owner: r.owner }; }
  } catch (e) { console.warn('[inbound] alias route:', e.message); }
  return null;
}

function ingest(raw) {
  const { headers } = splitHeaders(raw.replace(/\r\n/g, '\n'));
  const body = parseMessage(raw);

  const toList = parseAddresses(
    [headers['delivered-to'], headers.to, headers['x-forward-email-recipient']]
      .filter(Boolean)
      .join(', ')
  );
  const routed = routeAlias(toList);
  if (routed && routed.drop) return { id: 'dropped-' + Date.now(), dropped: true, date: new Date().toISOString() };
  const fromList = parseAddresses(headers.from);
  const subject = decodeWords(headers.subject) || '(без темы)';

  const text = body.text.join('\n').trim();
  const html = body.html.join('\n').trim();

  const dateHeader = headers.date ? new Date(headers.date) : new Date();
  const date = isNaN(dateHeader.getTime()) ? new Date().toISOString() : dateHeader.toISOString();

  const preview = String(text || plainPreview(html) || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  const msg = {
    id: newId(),
    alias: (toList[0] && toList[0].address) || OWNER + '@' + MAILBOX_DOMAIN,
    deliveredTo: (routed && routed.owner) || '',
    from: fromList[0] || { name: '', address: '' },
    to: toList,
    subject,
    date,
    text,
    html: html || null,
    preview,
    seen: false,
    attachments: body.attachments,
    size: Buffer.byteLength(raw, 'utf8'),
    expires_at: new Date(Date.now() + TTL_DAYS * 864e5).toISOString(),
    rawSize: body.parts.length,
  };

  store.set(msg.id, msg);
  saveInbox();   /* письма переживают перезапуск */
  prune();
  return msg;
}

/* ---------------- приём JSON от ForwardEmail ----------------
   Они присылают разобранное письмо: поля from/to/value, subject, text, html,
   date, attachments и raw (оригинал целиком). Берём готовые поля, raw — как
   запасной путь и для подсчёта размера. */

function headerLine(payload, name) {
  const want = String(name).toLowerCase();
  const arr = (payload && payload.headers) || [];
  if (!Array.isArray(arr)) return '';
  const hit = arr.find((h) => String(h && h.key).toLowerCase() === want);
  return hit ? String(hit.line || '').replace(/^[^:]+:\s*/, '') : '';
}

function validAddress(value) {
  const address = String(value || '').toLowerCase().trim();
  return /^[^\s@<>]+@[^\s@<>]+$/.test(address) ? address : '';
}
function addrList(node) {
  /* формат ForwardEmail: {value:[{address,name}], html, text} */
  if (!node) return [];
  if (Array.isArray(node)) {
    return node
      .map((x) => (typeof x === 'string' ? parseAddresses(x)[0] : addrList(x)[0]))
      .filter(Boolean);
  }
  if (node.value && Array.isArray(node.value)) {
    return node.value.map((v) => ({
      name: decodeWords(String((v && (v.name || v.displayName)) || '')).trim(),
      address: validAddress(v && (v.address || v.email)),
    })).filter((v) => v.address);
  }
  /* простой объект {name, address} / {address} / {email, displayName} */
  if (typeof node === 'object') {
    const address = validAddress(node.address || node.email);
    const name = decodeWords(String(node.name || node.displayName || '')).trim();
    if (address) return [{ name, address }];
  }
  const text = String(node.text || node.html || node || '');
  return parseAddresses(text).filter((v) => validAddress(v.address));
}

function ingestPayload(payload) {
  const p = payload || {};

  const from = addrList(p.from)[0] || parseAddresses(headerLine(p, 'from'))[0] || { name: '', address: '' };
  const to = addrList(p.to);
  if (!to.length) to.push(...parseAddresses(headerLine(p, 'delivered-to') || headerLine(p, 'to')));

  const routed = routeAlias(toListFix(to));
  if (routed && routed.drop) return { id: 'dropped-' + Date.now(), dropped: true, date: new Date().toISOString() };

  let subject = p.subject != null ? String(p.subject) : '';
  if (!subject) subject = decodeWords(headerLine(p, 'subject'));
  subject = decodeWords(subject) || '(без темы)';

  let text = String(p.text || '').trim();
  let html = String(p.html || '').trim();

  /* если готовых частей нет — разбираем raw */
  if (!text && !html && p.raw) {
    const parsed = parseMessage(String(p.raw));
    text = parsed.text.join('\n').trim();
    html = parsed.html.join('\n').trim();
  }

  const dateRaw = p.date ? new Date(p.date) : new Date(headerLine(p, 'date') || Date.now());
  const date = isNaN(dateRaw.getTime()) ? new Date().toISOString() : dateRaw.toISOString();

  const att = Array.isArray(p.attachments) ? p.attachments : [];
  const attachments = att.map((a) => ({
    name: decodeWords(String((a && (a.filename || a.name)) || 'файл')),
    type: String((a && (a.contentType || a.type)) || 'application/octet-stream'),
    size: Number((a && (a.size || (a.content ? a.content.length : 0))) || 0),
  }));

  const preview = String(text || plainPreview(html) || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  const size = p.raw ? Buffer.byteLength(String(p.raw), 'utf8') : Buffer.byteLength(JSON.stringify(p), 'utf8');

  const msg = {
    id: newId(),
    alias: (to[0] && to[0].address) || OWNER + '@' + MAILBOX_DOMAIN,
    deliveredTo: (routed && routed.owner) || '',
    from,
    to,
    subject,
    date,
    text,
    html: html || null,
    preview,
    seen: false,
    attachments,
    size,
    messageId: String(p.messageId || ''),
    expires_at: new Date(Date.now() + TTL_DAYS * 864e5).toISOString(),
  };

  store.set(msg.id, msg);
  saveInbox();   /* письма переживают перезапуск */
  prune();
  return msg;
}

/* ---------------- список и чтение ---------------- */

function listFor(address) {
  const want = String(address || '').toLowerCase().trim();
  const out = [];
  for (const m of store.values()) {
    const hit =
      !want ||
      m.alias === want ||
      (m.deliveredTo && String(m.deliveredTo).toLowerCase() === want) ||
      (m.to || []).some((t) => t.address === want) ||
      /* catch-all: любой адрес на нашем почтовом домене виден владельцу */
      isOwner(want) ||
      /* копии служебных писем (support@, owner@) — на личные ящики из MAIL_CC */
      isCcOf(want, m);
    if (hit) out.push(m);
  }
  out.sort((a, b) => new Date(b.date) - new Date(a.date));
  return out.map((m) => ({
    id: m.id,
    alias: m.alias || '',
    from: (m.from && m.from.address) || String(m.from || ''),
    from_name: (m.from && m.from.name) || '',
    subject: m.subject,
    preview: m.preview,
    date: m.date,
    seen: m.seen,
    attachments: m.attachments.length,
  }));
}

function isOwner(addressee) {
  const a = String(addressee || '').toLowerCase();
  return a === OWNER + '@' + MAILBOX_DOMAIN || a === OWNER + '@' + (process.env.MAIL_DOMAIN || 'mfimail.de5.net');
}

/* Проверка владельца для публичного временного ящика. В отличие от listFor(),
   эта функция не даёт владельцу сервиса доступ ко всей базе писем. */
function canAccess(addressee, msg) {
  const want = String(addressee || '').toLowerCase().trim();
  if (!want || !msg || isOwner(want)) return false;
  if (String(msg.alias || '').toLowerCase() === want) return true;
  if (String(msg.deliveredTo || '').toLowerCase() === want) return true;
  if ((msg.to || []).some((t) => String((t && t.address) || t || '').toLowerCase() === want)) return true;
  return isCcOf(want, msg);
}

/* Полная очистка писем аккаунта при удалении. Для служебного owner-адреса
   удаляется весь ящик: этот адрес не выдаётся обычным пользователям. */
function removeForAddress(address) {
  const want = String(address || '').toLowerCase().trim();
  if (!want) return 0;
  let removed = 0;
  for (const [id, msg] of store) {
    if (isOwner(want) || canAccess(want, msg)) {
      store.delete(id);
      removed++;
    }
  }
  if (removed) writeInbox();
  return removed;
}

function all() {
  return [...store.values()];
}

function get(id) {
  return store.get(String(id)) || null;
}

function remove(id) {
  const removed = store.delete(String(id));
  if (removed) writeInbox();   /* удаление не должно воскресать после перезапуска */
  return removed;
}

function stats() {
  return {
    messages: store.size,
    bytes: [...store.values()].reduce((s, m) => s + (m.size || 0), 0),
    ttl_days: TTL_DAYS,
    max_messages: MAX_MESSAGES,
    owner: OWNER + '@' + MAILBOX_DOMAIN,
  };
}

module.exports = {
  ingest,
  ingestPayload,
  listFor,
  all,
  get,
  remove,
  stats,
  isOwner,
  isCcOf,
  canAccess,
  removeForAddress,
  flushInbox: writeInbox,
  whenReady,
  CC_LIST,
  parseMessage,
  decodeWords,
  verifyInboundAuth,
  INBOUND_TOKEN,
  INBOUND_HMAC_KEY,
  INBOUND_USER,
  INBOUND_ALLOW_QUERY,
  OWNER,
  MAILBOX_DOMAIN,
  MAX_BODY_BYTES,
};
