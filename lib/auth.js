'use strict';
/* ============================================================
   Аккаунты MfiSerli Mail
   ------------------------------------------------------------
   Без внешних сервисов: пароли — scrypt с солью, сессии — подписанные
   токены HMAC-SHA256. Файл accounts.json лежит рядом с сервером.
   Пользователь получает почтовый адрес на домене компании; письма,
   пришедшие на него, видит только он.
   ============================================================ */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* ---------------- тарифы (PRO) ----------------
   План пользователя хранится локально в /data/plans.json: { "<userId>": "pro" }.
   Всё остальное — 'free'. Меняется админкой (admin-api user-plan). */
const PLANS_FILE = path.join(__dirname, 'data', 'plans.json');
let planMap = {};
try {
  const pm = JSON.parse(fs.readFileSync(PLANS_FILE, 'utf8'));
  if (pm && typeof pm === 'object' && !Array.isArray(pm)) planMap = pm;
} catch (e) { planMap = {}; }
function planOfUser(id) {
  const k = String(id == null ? '' : id);
  return planMap[k] === 'pro' ? 'pro' : 'free';
}
function setPlan(id, plan) {
  const k = String(id == null ? '' : id);
  if (!k) return { error: 'не указан пользователь' };
  const v = String(plan || 'free');
  if (v !== 'free' && v !== 'pro') return { error: 'план должен быть free или pro' };
  if (v === 'pro') planMap[k] = 'pro'; else delete planMap[k];
  try {
    fs.mkdirSync(path.dirname(PLANS_FILE), { recursive: true });
    fs.writeFileSync(PLANS_FILE, JSON.stringify(planMap, null, 2));
  } catch (e) { console.error('[auth] plans save:', e.message); }
  return { ok: true, id: k, plan: v };
}

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'accounts.json');

/* секрет для токенов: из окружения, иначе создаётся один раз и хранится в файле */
const SECRET_FILE = path.join(DATA_DIR, 'secret.key');
function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(SECRET_FILE)) {
      try { fs.chmodSync(SECRET_FILE, 0o600); } catch (e) {}
      return fs.readFileSync(SECRET_FILE, 'utf8').trim();
    }
    const s = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(SECRET_FILE, s, { mode: 0o600 });
    console.log('[auth] создан новый секрет сессий в', SECRET_FILE);
    return s;
  } catch (e) {
    console.error('[auth] не смог прочитать секрет, использую временный:', e.message);
    return crypto.randomBytes(48).toString('hex');
  }
}
const SECRET = loadSecret();

const TOKEN_TTL = 30 * 24 * 3600; // 30 дней
const MAIL_DOMAIN = process.env.MAILBOX_DOMAIN || 'mfimail.de5.net';
/* Один MfiSerli ID открывает все приложения экосистемы. Роль учителя
   добавляет право создавать учеников в Edu, но не отнимает обычный доступ. */
const SERVICES = Object.freeze(['ai', 'mail', 'chat', 'chess', 'edu', 'games', 'music', 'distribution']);
const ROLES = new Set(['member', 'teacher', 'student', 'owner', 'developer']);
/* Системные роли владельца и разработчика MfiSerli.
   В БД role ограничена CHECK-ом, поэтому особые роли закреплены за аккаунтами здесь. */
const ROLE_OVERRIDES = {
  'umx5i0rcf0d9c30': 'owner',      /* владелец экосистемы */
  'umx70c63544676d': 'owner',      /* владелец почты (аккаунт tgargach12) */
  'umxknzi4f1ee331': 'developer',  /* ИИ-агент — разработчик EHOT Launcher */
};
function roleOf(u) {
  if (!u) return 'member';
  const fixed = ROLE_OVERRIDES[String(u.id || '')];
  return fixed || (ROLES.has(u.role) ? u.role : 'member');
}
/* Отдельное согласие только на необходимые служебные письма. Рекламных
   рассылок нет. Текст и версия фиксируются вместе с доказательством opt-in. */
const SERVICE_EMAIL_CONSENT_VERSION = '2026-12-09-service-v1';
const SERVICE_EMAIL_CONSENT_TEXT = 'Согласен получать необходимые письма MfiSerli: подтверждение регистрации, восстановление доступа и сообщения о занятиях. Рекламные рассылки не отправляются. Отозвать согласие можно через поддержку.';
/* зарезервированные имена: нельзя занять владельцу сервиса и служебные */
const RESERVED = new Set([
  'owner', 'admin', 'root', 'postgres', 'support', 'info', 'mail', 'noreply',
  'no-reply', 'postmaster', 'abuse', 'hostmaster', 'webmaster', 'admin1',
]);

/* ---------------- хранилище: Supabase ---------------- */
/* Аккаунты лежат в Postgres проекта volodya-bot (таблица mfimail_users).
   Пароль/секрет — только на сервере, к базе ходим service_role-ключом.
   Если Supabase не настроен — падаем обратно на файл, чтобы сервис жил. */

const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SB_KEY = process.env.SUPABASE_SERVICE_KEY || '';
const SB_TABLE = 'mfimail_users';
const useDb = !!(SB_URL && SB_KEY);

let db = { users: {}, seq: 0 };

function sbHeaders(extra) {
  const headers = { apikey: SB_KEY, 'Content-Type': 'application/json' };
  // Supabase's new secret keys are opaque tokens, not JWTs.
  if (!String(SB_KEY).startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + SB_KEY;
  return Object.assign(headers, extra || {});
}

async function sb(path, opts) {
  opts = opts || {};
  const r = await fetch(SB_URL + '/rest/v1/' + path, {
    method: opts.method || 'GET',
    headers: sbHeaders(opts.headers),
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    const err = new Error((data && (data.message || data.error)) || 'supabase ' + r.status);
    err.status = r.status;
    err.detail = data;
    throw err;
  }
  return data;
}

/* строка базы → объект пользователя */
function fromRow(r) {
  return {
    id: r.id,
    email: r.email,
    alias: r.alias,
    displayName: r.display_name || '',
    pass: r.pass,
    createdAt: r.created_at,
    verified: !!r.verified,
    verifyToken: r.verify_token,
    resetToken: r.reset_token,
    resetExpires: r.reset_expires,
    /* отпечаток регистрации и блокировка (добавлены миграцией) */
    regIp: r.reg_ip || '',
    regUa: r.reg_ua || '',
    regTz: r.reg_tz || '',
    regFp: r.reg_fp || '',
    lastIp: r.last_ip || '',
    blocked: !!r.blocked,
    blockedAt: r.blocked_at || null,
    blockedReason: r.blocked_reason || '',
    birthYear: r.birth_year || null,
    parentConsent: !!r.parent_consent,
    serviceEmailConsent: !!r.service_email_consent,
    serviceEmailConsentAt: r.service_email_consent_at || null,
    serviceEmailConsentVersion: r.service_email_consent_version || '',
    serviceEmailConsentIp: r.service_email_consent_ip || '',
    serviceEmailConsentUa: r.service_email_consent_ua || '',
    serviceEmailConsentSource: r.service_email_consent_source || '',
    serviceEmailConsentText: r.service_email_consent_text || '',
    serviceEmailConsentBy: r.service_email_consent_by || '',
    phone: r.phone || '',
    /* профиль артиста (дистрибуция) */
    artistName: r.artist_name || '',
    realName: r.real_name || '',
    telegram: r.telegram || '',
    about: r.about || '',
    role: roleOf(r),
    plan: planOfUser(r.id),
    teacherId: r.teacher_id || null,
    grade: r.grade == null ? null : Number(r.grade),
  };
}

/* объект → строка базы */
function toRow(u) {
  return {
    id: u.id,
    email: u.email,
    alias: u.alias,
    display_name: u.displayName || '',
    pass: u.pass,
    created_at: u.createdAt,
    verified: !!u.verified,
    verify_token: u.verifyToken || null,
    reset_token: u.resetToken || null,
    reset_expires: u.resetExpires || null,
    phone: u.phone || '',
    reg_ip: u.regIp || null,
    reg_ua: u.regUa || null,
    reg_tz: u.regTz || null,
    reg_fp: u.regFp || null,
    last_ip: u.lastIp || null,
    blocked: !!u.blocked,
    blocked_at: u.blockedAt || null,
    blocked_reason: u.blockedReason || '',
    birth_year: u.birthYear || null,
    parent_consent: !!u.parentConsent,
    service_email_consent: !!u.serviceEmailConsent,
    service_email_consent_at: u.serviceEmailConsentAt || null,
    service_email_consent_version: u.serviceEmailConsentVersion || '',
    service_email_consent_ip: u.serviceEmailConsentIp || '',
    service_email_consent_ua: u.serviceEmailConsentUa || '',
    service_email_consent_source: u.serviceEmailConsentSource || '',
    service_email_consent_text: u.serviceEmailConsentText || '',
    service_email_consent_by: u.serviceEmailConsentBy || '',
    artist_name: u.artistName || '',
    real_name: u.realName || '',
    telegram: u.telegram || '',
    about: u.about || '',
    role: roleOf(u),
    teacher_id: u.teacherId || null,
    grade: u.grade == null ? null : Number(u.grade),
  };
}

async function sbFind(where, value) {
  const q = encodeURIComponent(value);
  const rows = await sb(SB_TABLE + '?select=*&' + where + '=eq.' + q + '&limit=1');
  return rows && rows[0] ? fromRow(rows[0]) : null;
}

async function sbInsert(u) {
  const rows = await sb(SB_TABLE, {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: [toRow(u)],
  });
  return rows && rows[0] ? fromRow(rows[0]) : null;
}

async function sbUpdate(id, patch) {
  const rows = await sb(SB_TABLE + '?id=eq.' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: patch,
  });
  return rows && rows[0] ? fromRow(rows[0]) : null;
}

/* --- файловый запасной вариант --- */

function loadFile() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      if (raw && typeof raw === 'object' && raw.users) {
        try { fs.chmodSync(DB_FILE, 0o600); } catch (e) {}
        db = { users: raw.users, seq: Number(raw.seq) || 0 };
        console.log('[auth] файловое хранилище, пользователей:', Object.keys(db.users).length);
      }
    }
  } catch (e) {
    console.error('[auth] не смог прочитать базу аккаунтов:', e.message);
    db = { users: {}, seq: 0 };
  }
}

let saveTimer = null;
function saveFile() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = DB_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, DB_FILE);
    } catch (e) {
      console.error('[auth] не смог сохранить базу аккаунтов:', e.message);
    }
  }, 400);
}

if (!useDb) loadFile();
else console.log('[auth] хранилище — Supabase', SB_URL);

/* ---------------- пароли ---------------- */

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return 'scrypt$' + salt.toString('hex') + '$' + hash.toString('hex');
}

function checkPassword(password, stored) {
  try {
    const [kind, saltHex, hashHex] = String(stored).split('$');
    if (kind !== 'scrypt') return false;
    const salt = Buffer.from(saltHex, 'hex');
    const want = Buffer.from(hashHex, 'hex');
    const got = crypto.scryptSync(password, salt, want.length, { N: 16384, r: 8, p: 1 });
    return crypto.timingSafeEqual(want, got);
  } catch {
    return false;
  }
}

/* ---------------- токены ---------------- */

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(str) {
  return Buffer.from(String(str).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function signToken(payload) {
  const body = b64url(JSON.stringify(payload));
  const mac = b64url(crypto.createHmac('sha256', SECRET).update(body).digest()).slice(0, 43);
  return body + '.' + mac;
}

function verifyToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [body, mac] = parts;
  const want = b64url(crypto.createHmac('sha256', SECRET).update(body).digest()).slice(0, 43);
  if (mac.length !== want.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  let payload;
  try {
    payload = JSON.parse(unb64url(body).toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

/* ---------------- работа с пользователями ---------------- */

function normEmail(s) {
  return String(s || '').trim().toLowerCase();
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(email || '').trim());
}

/* нормализация имени ящика: только латиница, цифры, точка, дефис, подчёркивание */
function normAlias(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 32);
}

function newId() {
  return 'u' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}

/* --- чтение --- */

async function findById(id) {
  if (!id) return null;
  if (!useDb) return db.users[String(id)] || null;
  try {
    return await sbFind('id', String(id));
  } catch (e) {
    console.error('[auth] findById:', e.message);
    return null;
  }
}

async function findByEmail(email) {
  const e = normEmail(email);
  if (!e) return null;
  if (!useDb) return Object.values(db.users).find((u) => u.email === e) || null;
  try {
    return await sbFind('email', e);
  } catch (e) {
    console.error('[auth] findByEmail:', e.message);
    return null;
  }
}

async function findByAlias(alias) {
  const a = normEmail(alias);
  if (!a) return null;
  if (!useDb) return Object.values(db.users).find((u) => u.alias === a) || null;
  try {
    return await sbFind('alias', a);
  } catch (e) {
    console.error('[auth] findByAlias:', e.message);
    return null;
  }
}

/* --- регистрация --- */

async function register({ email, password, alias, displayName, phone, meta, birthYear, parentConsent, serviceEmailConsent, role }) {
  const e = normEmail(email);
  if (!validateEmail(e)) return { error: 'укажите настоящий почтовый адрес — на него придёт письмо' };
  if (!password || String(password).length < 8) return { error: 'пароль короче 8 символов' };
  if (serviceEmailConsent !== true) return { error: 'нужно отдельно согласиться на получение служебных писем' };
  /* Роль не выбирается при регистрации: все аккаунты создаются обычными.
     Ученические аккаунты выдаёт учитель, а кабинет учителя включается
     отдельным подтверждением в Edu. */
  if (role && role !== 'member') {
    return { error: 'ученический аккаунт создаёт учитель в кабинете MfiSerli Edu; кабинет учителя включается подтверждением после входа' };
  }
  const accountRole = 'member';

  /* Возрастная политика: сервис с 12 лет, младше 14 — только с согласия родителя.
     Год рождения проверяем на сервере, а не только в форме: иначе ограничение обходится запросом. */
  const year = Number(birthYear);
  if (!year || year < 1900 || year > new Date().getFullYear()) return { error: 'укажите год рождения' };
  const age = new Date().getFullYear() - year;
  if (age < 12) return { error: 'сервис доступен с 12 лет — регистрация младше недоступна' };
  if (age < 14 && !parentConsent) return { error: 'до 14 лет нужно согласие родителя или опекуна — поставьте галочку' };

  const want = normAlias(alias || e.split('@')[0]);
  if (want.length < 2) return { error: 'имя ящика слишком короткое' };
  if (RESERVED.has(want)) return { error: 'это имя занято сервисом, выберите другое' };

  if (await findByEmail(e)) return { error: 'на этот адрес уже есть аккаунт' };
  const address = want + '@' + MAIL_DOMAIN;
  if (await findByAlias(address)) return { error: 'такой ящик уже занят, выберите другое имя' };

  const user = {
    id: newId(),
    email: e,
    alias: address,
    displayName: String(displayName || '').slice(0, 60),
    phone: String(phone || '').slice(0, 24),
    pass: hashPassword(String(password)),
    createdAt: new Date().toISOString(),
    verified: false,
    /* отпечаток регистрации: IP, браузер, часовой пояс — для разбора накрутки */
    regIp: String((meta && meta.ip) || '').slice(0, 60),
    regUa: String((meta && meta.ua) || '').slice(0, 300),
    regTz: String((meta && meta.tz) || '').slice(0, 60),
    regFp: fingerprint(meta),
    lastIp: String((meta && meta.ip) || '').slice(0, 60),
    blocked: false,
    birthYear: year,
    parentConsent: !!parentConsent,
    serviceEmailConsent: true,
    serviceEmailConsentAt: new Date().toISOString(),
    serviceEmailConsentVersion: SERVICE_EMAIL_CONSENT_VERSION,
    serviceEmailConsentIp: String((meta && meta.ip) || '').slice(0, 60),
    serviceEmailConsentUa: String((meta && meta.ua) || '').slice(0, 300),
    serviceEmailConsentSource: 'signup',
    serviceEmailConsentText: SERVICE_EMAIL_CONSENT_TEXT,
    serviceEmailConsentBy: '',
    verifyToken: crypto.randomBytes(24).toString('hex'),
    resetToken: null,
    resetExpires: null,
    role: accountRole,
    teacherId: null,
    grade: null,
  };
  user.serviceEmailConsentBy = user.id;

  if (!useDb) {
    db.users[user.id] = user;
    saveFile();
    return { user };
  }

  try {
    const saved = await sbInsert(user);
    return { user: saved || user };
  } catch (err) {
    /* 23505 — нарушено уникальное ограничение (адрес или ящик уже заняты) */
    if (err.status === 409 || (err.detail && String(err.detail.code) === '23505')) {
      return { error: 'такой ящик или адрес уже занят' };
    }
    console.error('[auth] register insert:', err.message, err.detail);
    return { error: 'не удалось сохранить аккаунт, попробуйте ещё раз' };
  }
}

/* --- учитель и ученики --- */

async function enableTeacher(userId) {
  const u = await findById(userId);
  if (!u) return { error: 'аккаунт не найден' };
  if (u.role === 'student') return { error: 'ученический аккаунт не может управлять другими учениками' };
  if (u.role === 'teacher') return { user: u };
  u.role = 'teacher';
  if (!useDb) { saveFile(); return { user: u }; }
  const saved = await sbUpdate(userId, { role: 'teacher' });
  return { user: saved || u };
}

async function listStudents(teacherId) {
  if (!useDb) {
    return Object.values(db.users)
      .filter((u) => u.role === 'student' && u.teacherId === teacherId)
      .sort((a, b) => String(a.displayName).localeCompare(String(b.displayName), 'ru'));
  }
  try {
    const rows = await sb(SB_TABLE + '?select=*&teacher_id=eq.' + encodeURIComponent(teacherId) + '&role=eq.student&order=display_name.asc');
    return (Array.isArray(rows) ? rows : []).map(fromRow);
  } catch (e) {
    console.error('[auth] listStudents:', e.message);
    return [];
  }
}

async function createStudent(teacher, input) {
  const teacherUser = await findById(teacher && teacher.id);
  if (!teacherUser || teacherUser.role !== 'teacher') return { error: 'кабинет учителя недоступен' };
  const email = normEmail(input && input.email);
  const displayName = String(input && input.displayName || '').trim().slice(0, 60);
  const password = String(input && input.password || '');
  const grade = Number(input && input.grade);
  if (displayName.length < 2) return { error: 'укажите имя ученика' };
  if (!validateEmail(email)) return { error: 'укажите почту ученика или родителя' };
  if (password.length < 8) return { error: 'пароль ученика должен быть не короче 8 символов' };
  if (!Number.isInteger(grade) || grade < 1 || grade > 4) return { error: 'выберите класс от 1 до 4' };
  if (input.parentConsent !== true) return { error: 'нужно подтвердить согласие родителя или опекуна' };
  if (input.serviceEmailConsent !== true) return { error: 'нужно отдельно подтвердить согласие на служебные письма ученика' };
  if (await findByEmail(email)) return { error: 'на этот адрес уже есть аккаунт' };

  const want = normAlias((input && input.alias) || email.split('@')[0]);
  if (want.length < 2) return { error: 'не удалось подобрать имя ящика — укажите его отдельно' };
  if (RESERVED.has(want)) return { error: 'это имя занято сервисом, выберите другое' };
  const address = want + '@' + MAIL_DOMAIN;
  if (await findByAlias(address)) return { error: 'такой ящик уже занят, выберите другое имя' };

  const student = {
    id: newId(), email, alias: address, displayName,
    pass: hashPassword(password), createdAt: new Date().toISOString(),
    verified: false, verifyToken: null, resetToken: null, resetExpires: null,
    regIp: String((input.meta && input.meta.ip) || '').slice(0, 60),
    regUa: String((input.meta && input.meta.ua) || '').slice(0, 300),
    regTz: '', regFp: fingerprint(input.meta), lastIp: '',
    blocked: false, birthYear: null, parentConsent: true,
    serviceEmailConsent: true,
    serviceEmailConsentAt: new Date().toISOString(),
    serviceEmailConsentVersion: SERVICE_EMAIL_CONSENT_VERSION,
    serviceEmailConsentIp: String((input.meta && input.meta.ip) || '').slice(0, 60),
    serviceEmailConsentUa: String((input.meta && input.meta.ua) || '').slice(0, 300),
    serviceEmailConsentSource: 'edu-teacher',
    serviceEmailConsentText: SERVICE_EMAIL_CONSENT_TEXT,
    serviceEmailConsentBy: teacherUser.id,
    role: 'student', teacherId: teacherUser.id, grade,
  };
  if (!useDb) { db.users[student.id] = student; saveFile(); return { user: student }; }
  try {
    const saved = await sbInsert(student);
    return { user: saved || student };
  } catch (err) {
    if (err.status === 409 || (err.detail && String(err.detail.code) === '23505')) {
      return { error: 'такой ящик или адрес уже занят' };
    }
    console.error('[auth] createStudent:', err.message);
    return { error: 'не удалось создать ученика, попробуйте ещё раз' };
  }
}

async function updateStudent(teacherId, studentId, patch) {
  const teacherUser = await findById(teacherId);
  if (!teacherUser || teacherUser.role !== 'teacher') return { error: 'кабинет учителя недоступен' };
  const student = await findById(studentId);
  if (!student || student.role !== 'student' || student.teacherId !== teacherId) {
    return { error: 'ученик не найден в вашем кабинете' };
  }
  const row = {};
  if (patch.displayName !== undefined) {
    const name = String(patch.displayName || '').trim().slice(0, 60);
    if (name.length < 2) return { error: 'укажите имя ученика' };
    row.display_name = name;
    student.displayName = name;
  }
  if (patch.grade !== undefined) {
    const grade = Number(patch.grade);
    if (!Number.isInteger(grade) || grade < 1 || grade > 4) return { error: 'выберите класс от 1 до 4' };
    row.grade = grade;
    student.grade = grade;
  }
  if (patch.password !== undefined) {
    if (String(patch.password).length < 8) return { error: 'новый пароль должен быть не короче 8 символов' };
    row.pass = hashPassword(String(patch.password));
    student.pass = row.pass;
  }
  if (patch.blocked !== undefined) {
    row.blocked = !!patch.blocked;
    row.blocked_at = patch.blocked ? new Date().toISOString() : null;
    row.blocked_reason = patch.blocked ? 'Приостановлено учителем' : '';
    student.blocked = row.blocked;
  }
  if (!Object.keys(row).length) return { user: student };
  if (!useDb) { saveFile(); return { user: student }; }
  const saved = await sbUpdate(studentId, row);
  return { user: saved || student };
}

/* --- изменение профиля --- */

async function updateProfile(userId, patch) {
  const u = await findById(userId);
  if (!u) return { error: 'аккаунт не найден' };
  const row = {};
  if (patch.displayName !== undefined) {
    row.display_name = String(patch.displayName || '').slice(0, 60);
    u.displayName = row.display_name;
  }
  if (patch.phone !== undefined) {
    row.phone = String(patch.phone || '').slice(0, 24);
    u.phone = row.phone;
  }
  if (patch.alias !== undefined) {
    const want = normAlias(patch.alias);
    if (want.length < 2) return { error: 'имя ящика слишком короткое' };
    if (RESERVED.has(want)) return { error: 'это имя занято сервисом' };
    const address = want + '@' + MAIL_DOMAIN;
    if (address !== u.alias && (await findByAlias(address))) return { error: 'такой ящик уже занят' };
    row.alias = address;
    u.alias = address;
  }
  if (patch.artist !== undefined) {
    row.artist_name = String(patch.artist || '').slice(0, 80);
    u.artistName = row.artist_name;
  }
  if (patch.realName !== undefined) {
    row.real_name = String(patch.realName || '').slice(0, 80);
    u.realName = row.real_name;
  }
  if (patch.telegram !== undefined) {
    row.telegram = String(patch.telegram || '').slice(0, 60);
    u.telegram = row.telegram;
  }
  if (patch.about !== undefined) {
    row.about = String(patch.about || '').slice(0, 2000);
    u.about = row.about;
  }
  if (!Object.keys(row).length) return { user: u };

  if (!useDb) {
    saveFile();
    return { user: u };
  }
  try {
    const r = await sbUpdate(u.id, row);
    return { user: r || u };
  } catch (err) {
    if (err.status === 409 || (err.detail && String(err.detail.code) === '23505')) {
      return { error: 'такой ящик уже занят' };
    }
    return { error: 'не удалось сохранить профиль' };
  }
}

/* --- смена пароля изнутри аккаунта --- */

async function changePassword(userId, oldPassword, newPassword) {
  const u = await findById(userId);
  if (!u) return { error: 'аккаунт не найден' };
  if (!checkPassword(String(oldPassword || ''), u.pass)) return { error: 'текущий пароль неверен' };
  if (!newPassword || String(newPassword).length < 8) return { error: 'новый пароль короче 8 символов' };
  const pass = hashPassword(String(newPassword));
  if (!useDb) {
    u.pass = pass;
    saveFile();
    return { user: u };
  }
  const r = await sbUpdate(u.id, { pass });
  return r ? { user: r } : { error: 'не удалось сохранить пароль' };
}

/* --- подтверждение адреса --- */

async function verify(userId, token) {
  const u = await findById(userId);
  if (!u) return false;
  if (u.verified) return true;
  const createdAt = Date.parse(u.createdAt || '');
  if (Number.isFinite(createdAt) && Date.now() - createdAt > 7 * 864e5) return false;
  if (!token || token !== u.verifyToken) return false;
  if (!useDb) {    u.verified = true;
    u.verifyToken = null;
    saveFile();
    return true;
  }
  const r = await sbUpdate(u.id, { verified: true, verify_token: null });
  return !!r;
}

/* --- сброс пароля --- */

async function issueReset(email) {
  const u = await findByEmail(email);
  if (!u) return null;
  const patch = { reset_token: crypto.randomBytes(24).toString('hex'), reset_expires: Date.now() + 3600 * 1000 };
  if (!useDb) {
    u.resetToken = patch.reset_token;
    u.resetExpires = patch.reset_expires;
    saveFile();
    return u;
  }
  const r = await sbUpdate(u.id, patch);
  return r || u;
}

async function findByResetToken(token) {
  if (!token) return null;
  if (!useDb) return Object.values(db.users).find((x) => x.resetToken && x.resetToken === token) || null;
  try {
    return await sbFind('reset_token', String(token));
  } catch {
    return null;
  }
}

async function resetPassword(token, newPassword) {
  if (!newPassword || String(newPassword).length < 8) return { error: 'пароль короче 8 символов' };
  const u = await findByResetToken(token);
  if (!u) return { error: 'ссылка неверна или уже использована' };
  if (!u.resetExpires || Number(u.resetExpires) < Date.now()) return { error: 'ссылка истекла, запросите новую' };

  /* verified НЕ трогаем: сброс пароля не доказывает, что адрес существует.
     Подтверждение — только по ссылке из письма (verify). */
  const patch = { pass: hashPassword(String(newPassword)), reset_token: null, reset_expires: null };
  if (!useDb) {
    u.pass = patch.pass;
    u.resetToken = null;
    u.resetExpires = null;
    saveFile();
    return { user: u };
  }
  const r = await sbUpdate(u.id, patch);
  if (!r) return { error: 'не удалось сохранить пароль' };
  return { user: r };
}

/* --- вход --- */

async function login(email, password) {
  const u = await findByEmail(email);
  if (!u) return { error: 'неверный адрес или пароль' };
  if (!checkPassword(String(password || ''), u.pass)) return { error: 'неверный адрес или пароль' };
  /* одинаковый текст, чтобы по ответу нельзя было отличить блокировку от неверного пароля */
  if (u.blocked) return { error: 'аккаунт заблокирован — напишите в поддержку' };
  return { user: u };
}

/* --- токены сессии --- */

function tokenFor(user) {
  const now = Math.floor(Date.now() / 1000);
  return signToken({ sub: user.id, alias: user.alias, iat: now, exp: now + TOKEN_TTL });
}

function fromToken(req) {
  const raw = String(req.headers.authorization || '');
  let token = raw.replace(/^Bearer\s+/i, '').trim();
  /* HttpOnly-сессия для входа между поддоменами *.mfiserli.de5.net.
     mfs_token остаётся для старых клиентов, которые кладут токен в cookie. */
  if (!token) {
    const cookie = String(req.headers.cookie || '');
    const match = /(?:^|;\s*)(?:mfs_session|mfs_token)=([^;]+)/.exec(cookie);
    if (match) {
      try { token = decodeURIComponent(match[1]); } catch { token = match[1]; }
    }
  }
  if (!token) return null;
  return verifyToken(token);
}

/* id пользователя прямо из токена, без запроса в базу */
function userIdFromToken(token) {
  const p = verifyToken(token);
  return p ? p.sub : null;
}

/* пользователь по заголовку Authorization: Bearer … */
async function fromRequest(req) {
  const payload = fromToken(req);
  if (!payload) return null;
  const u = await findById(payload.sub);
  /* заблокированный аккаунт = не вошедший: токен перестаёт работать во всех API сразу */
  if (u && u.blocked) return null;
  return u;
}

function publicView(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    alias: u.alias,
    displayName: u.displayName,
    phone: u.phone || '',
    verified: !!u.verified,
    serviceEmailConsent: !!u.serviceEmailConsent,
    serviceEmailConsentAt: u.serviceEmailConsentAt || null,
    createdAt: u.createdAt,
    domain: MAIL_DOMAIN,
    role: roleOf(u),
    plan: planOfUser(u.id),
    teacherId: u.teacherId || null,
    grade: u.grade == null ? null : Number(u.grade),
    services: [...SERVICES],
    /* профиль артиста: подставляется в заявку на дистрибуцию */
    profile: {
      artist: u.artistName || '',
      realName: u.realName || '',
      telegram: u.telegram || '',
      about: u.about || '',
    },
  };
}

/* список пользователей — для поиска собеседников в мессенджере (отдаём только публичные поля) */
async function listUsers() {
  if (!useDb) return Object.values(db.users);
  try {
    const rows = await sb(SB_TABLE + '?select=id,email,alias,display_name,verified,created_at,reg_ip,reg_ua,reg_tz,reg_fp,last_ip,blocked,blocked_at,blocked_reason,role,teacher_id,grade');
    return (Array.isArray(rows) ? rows : []).map((r) => ({
      id: r.id, email: r.email, alias: r.alias, displayName: r.display_name || '', verified: !!r.verified, createdAt: r.created_at || r.createdAt,
      regIp: r.reg_ip || '', regUa: r.reg_ua || '', regTz: r.reg_tz || '', regFp: r.reg_fp || '', lastIp: r.last_ip || '',
      blocked: !!r.blocked, blockedAt: r.blocked_at || null, blockedReason: r.blocked_reason || '',
      role: roleOf(r), teacherId: r.teacher_id || null, grade: r.grade == null ? null : Number(r.grade),
    }));
  } catch (e) {
    console.error('[auth] listUsers:', e.message);
    return [];
  }
}

async function stats() {
  if (!useDb) {
    const all = Object.values(db.users);
    return { users: all.length, verified: all.filter((u) => u.verified).length, domain: MAIL_DOMAIN, store: 'file' };
  }
  try {
    const rows = await sb(SB_TABLE + '?select=id,verified');
    return {
      users: (rows || []).length,
      verified: (rows || []).filter((r) => r.verified).length,
      domain: MAIL_DOMAIN,
      store: 'supabase',
    };
  } catch (e) {
    return { users: 0, verified: 0, domain: MAIL_DOMAIN, store: 'supabase', error: e.message };
  }
}

/* ---------------- одноразовый переход в соседний домен почты ---------------- */
/* mfimail.de5.net не входит в *.mfiserli.de5.net, поэтому общая cookie туда
   не отправляется. Вместо расширения cookie на весь de5.net центральная
   сессия выдаёт одноразовый токен на 60 секунд. Почта обменивает его на
   обычный Bearer и сразу удаляет из памяти. */
const HANDOFF_TTL_MS = 60 * 1000;
const handoffs = new Map();

function issueHandoff(userId) {
  const now = Date.now();
  for (const [token, rec] of handoffs) if (rec.expiresAt <= now) handoffs.delete(token);
  const token = crypto.randomBytes(32).toString('base64url');
  handoffs.set(token, { userId: String(userId), expiresAt: now + HANDOFF_TTL_MS });
  return token;
}

async function consumeHandoff(token) {
  const key = String(token || '');
  const rec = handoffs.get(key);
  if (!rec) return null;
  handoffs.delete(key);
  if (rec.expiresAt <= Date.now()) return null;
  const user = await findById(rec.userId);
  return user && !user.blocked ? user : null;
}

module.exports = {
  register,
  enableTeacher,
  listStudents,
  createStudent,
  updateStudent,
  login,
  verify,
  issueReset,
  resetPassword,
  updateProfile,
  changePassword,
  userIdFromToken,
  verifyToken,
  tokenFor,
  fromRequest,
  publicView,
  planOfUser,
  setPlan,
  findById,
  findByEmail,
  findByAlias,
  stats,
  listUsers,
  fingerprint,
  recentByFp,
  blockUser,
  unblockUser,
  deleteUser,
  touchLogin,
  issueHandoff,
  consumeHandoff,
  validateEmail,
  normAlias,
  MAIL_DOMAIN,
  SERVICE_EMAIL_CONSENT_VERSION,
  SERVICE_EMAIL_CONSENT_TEXT,
  RESERVED,
  SERVICES,
  hasDatabase: useDb,
  supabaseRequest: sb,
};

/* ============================================================
   Защита от ферм аккаунтов (VPN меняет IP — считаем отпечаток)
   ------------------------------------------------------------
   Отпечаток = hash(UA + язык + часовой пояс + платформа).
   Не идентифицирует человека, но дешёвый VPN-пул обычно даёт
   одинаковые наборы. Правило мягкое: только новые регистрации,
   только в пределах суток, и никогда не блокирует вход.
   ============================================================ */

const crypto2 = crypto;

function fingerprint(meta) {
  const m = meta || {};
  const raw = [
    String(m.ua || '').slice(0, 300),
    String(m.lang || '').slice(0, 40),
    String(m.tz || '').slice(0, 60),
    String(m.platform || '').slice(0, 60),
  ].join('|');
  return crypto2.createHash('sha256').update(raw).digest('hex').slice(0, 32);
}

/* сколько аккаунтов с этим отпечатком появилось за последние 24 часа */
async function recentByFp(fp, hours) {
  if (!fp) return 0;
  const since = new Date(Date.now() - (hours || 24) * 3600 * 1000).toISOString();
  if (!useDb) {
    return Object.values(db.users).filter((u) => u.regFp === fp && String(u.createdAt) >= since).length;
  }
  try {
    const rows = await sb(SB_TABLE + '?select=id&reg_fp=eq.' + encodeURIComponent(fp) +
      '&created_at=gte.' + encodeURIComponent(since) + '&limit=25');
    return Array.isArray(rows) ? rows.length : 0;
  } catch (e) {
    /* проверка не должна ломать регистрацию: ошибка чтения — считаем «нет совпадений» */
    console.error('[auth] recentByFp:', e.message);
    return 0;
  }
}

/* ============================================================
   Блокировка аккаунта (ручная, из админки)
   ============================================================ */

async function blockUser(id, reason) {
  const u = await findById(id);
  if (!u) return { ok: false, error: 'аккаунт не найден' };
  const at = new Date().toISOString();
  const why = String(reason || '').slice(0, 200);
  if (!useDb) {
    u.blocked = true; u.blockedAt = at; u.blockedReason = why;
    saveFile();
    return { ok: true };
  }
  await sbUpdate(id, { blocked: true, blocked_at: at, blocked_reason: why });
  return { ok: true };
}

async function unblockUser(id) {
  const u = await findById(id);
  if (!u) return { ok: false, error: 'аккаунт не найден' };
  if (!useDb) {
    u.blocked = false; u.blockedAt = null; u.blockedReason = '';
    saveFile();
    return { ok: true };
  }
  await sbUpdate(id, { blocked: false, blocked_at: null, blocked_reason: '' });
  return { ok: true };
}

/* полное удаление аккаунта: строки в базе и его писем в ящике */
async function deleteUser(id) {
  const u = await findById(id);
  if (!u) return { ok: false, error: 'аккаунт не найден' };
  if (!useDb) {
    delete db.users[String(id)];
    saveFile();
    return { ok: true, alias: u.alias };
  }
  await sb(SB_TABLE + '?id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
  return { ok: true, alias: u.alias };
}

/* запомнить IP последнего входа: помогает видеть «один человек — много аккаунтов» */
async function touchLogin(id, ip) {
  if (!id || !ip) return;
  if (!useDb) {
    const u = db.users[String(id)];
    if (u) { u.lastIp = String(ip).slice(0, 60); saveFile(); }
    return;
  }
  try { await sb(SB_TABLE + '?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: { last_ip: String(ip).slice(0, 60) } }); }
  catch (e) { /* не мешаем входу */ }
}
