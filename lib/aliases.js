'use strict';
/* ============================================================
   aliases.js — режим «Анонимность» MfiMail (алиасы домена-маски).
   Пользователь даёт контрагентам адрес вида xxx@ALIAS_DOMAIN, письма
   на него доставляются в его основной ящик. Алиас можно выключить или
   удалить в любой момент — письма на выключенный адрес отбрасываются.
   Хранилище: /data/aliases.json (переживает перезапуск).
   ============================================================ */
const fs = require('fs');
const path = require('path');

const ALIAS_DOMAIN = String(process.env.ALIAS_DOMAIN || 'mfrelay.cc.cd').toLowerCase();
/* масочный домен принимает ТОЛЬКО зарегистрированные алиасы (мусор отбрасываем);
   если маска вдруг на основном почтовом домене — незнакомые адреса не трогаем. */
const MASK_ONLY = ALIAS_DOMAIN !== String(process.env.MAILBOX_DOMAIN || 'mfimail.de5.net').toLowerCase();
const RESERVED = ['owner', 'admin', 'root', 'support', 'info', 'mail', 'noreply', 'postmaster', 'abuse', 'contact', 'hello', 'billing', 'security', 'hostmaster'];
const MAX_PER_USER = 20;
const NAME_RE = /^[a-z0-9][a-z0-9._-]{1,23}$/;

let list = [];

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

const KV_KEY = 'mfimail.aliases.v1';
let _ready = null;
let _loadOk = false;
let _loadedAt = 0;
let _refreshing = null;
async function _loadFromKv() {
  const v = await kvGet(KV_KEY);
  _loadOk = true;
  _loadedAt = Date.now();
  if (v) { const d = JSON.parse(v); if (Array.isArray(d)) list = d; }
}
function whenReady() {
  if (!_ready) {
    _ready = _loadFromKv().catch((e) => { list = []; console.error('[aliases] load:', e.message); });
    return _ready;
  }
  /* тёплый серверлесс-инстанс мог загрузиться до внешней записи в kv — периодически освежаем */
  if (Date.now() - _loadedAt > 15000 && !_refreshing) {
    _refreshing = _loadFromKv().catch((e) => { console.error('[aliases] refresh:', e.message); }).finally(() => { _refreshing = null; });
    return _refreshing;
  }
  return _ready;
}
function load() { return whenReady(); }
let _saveChain = Promise.resolve();
function save() {
  if (!_loadOk) return _saveChain; /* загрузка из kv не удалась — не затираем хранимое пустым списком */
  const val = JSON.stringify(list);
  _saveChain = _saveChain.then(() => kvSet(KV_KEY, val)).catch((e) => console.error('[aliases] save:', e.message));
  return _saveChain;
}
function flush() { return save(); }
load();

function norm(a) { return String(a || '').toLowerCase().trim(); }

function find(address) {
  const a = norm(address);
  return list.find((x) => x.alias === a) || null;
}
function listFor(owner) {
  const o = norm(owner);
  return list.filter((x) => x.owner === o);
}
function countFor(owner) {
  return listFor(owner).length;
}

function create({ owner, alias, label }) {
  const o = norm(owner);
  const a = norm(alias);
  if (!o) return { error: 'нет владельца ящика' };
  const at = a.indexOf('@');
  const local = at > 0 ? a.slice(0, at) : '';
  const dom = at > 0 ? a.slice(at + 1) : '';
  if (!NAME_RE.test(local) || dom !== ALIAS_DOMAIN) {
    return { error: 'адрес должен быть вида имя@' + ALIAS_DOMAIN + ' (латиница, цифры, 2–24 символа)' };
  }
  if (RESERVED.includes(local)) return { error: 'это имя зарезервировано сервисом' };
  if (find(a)) return { error: 'такой адрес уже занят' };
  if (countFor(o) >= MAX_PER_USER) return { error: 'слишком много алиасов (максимум ' + MAX_PER_USER + ')' };
  const rec = {
    alias: a,
    owner: o,
    label: String(label || '').slice(0, 60),
    enabled: true,
    createdAt: new Date().toISOString(),
    delivered: 0,
    lastMail: null,
  };
  list.push(rec);
  save();
  return { alias: rec };
}

function setEnabled(alias, enabled) {
  const r = find(alias);
  if (!r) return { error: 'адрес не найден' };
  r.enabled = !!enabled;
  save();
  return { alias: r };
}

function remove(alias) {
  const a = norm(alias);
  const i = list.findIndex((x) => x.alias === a);
  if (i < 0) return { error: 'адрес не найден' };
  const rec = list.splice(i, 1)[0];
  save();
  return { removed: rec };
}

/* Маршрутизация входящего письма по списку получателей:
   { drop: true }     — адрес на домене-маске, но алиас выключен/не существует;
   { owner, record }  — доставить письмо владельцу алиаса;
   null               — не алиас, обычная обработка. */
function routeFor(toList) {
  for (const t of toList || []) {
    const a = norm((t && t.address) || t);
    if (!a) continue;
    /* домен-маски: текущий ALIAS_DOMAIN; старые маски (прежние домены) тоже должны работать */
    const onDomain = a.slice(-(ALIAS_DOMAIN.length + 1)) === '@' + ALIAS_DOMAIN;
    const rec = find(a);
    if (rec && !rec.enabled) return { drop: true };
    if (!rec) {
      if (onDomain && MASK_ONLY) return { drop: true }; /* незнакомое на маске — молча теряем */
      continue;
    }
    return { owner: rec.owner, record: rec };
  }
  return null;
}

function touch(alias) {
  const r = find(alias);
  if (r) {
    r.delivered = (r.delivered || 0) + 1;
    r.lastMail = new Date().toISOString();
    save();
  }
}

function stats() {
  return { domain: ALIAS_DOMAIN, total: list.length, active: list.filter((x) => x.enabled).length, max_per_user: MAX_PER_USER };
}

module.exports = {
  whenReady,
  flush,
  ALIAS_DOMAIN, RESERVED, MAX_PER_USER,
  find, listFor, countFor, create, setEnabled, remove, routeFor, touch, stats,
};
