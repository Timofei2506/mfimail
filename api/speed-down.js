'use strict';

/**
 * Отдаёт байты для замера скорости загрузки.
 * GET /api/speed-down?bytes=N (N до 20 МБ, по умолчанию 1 МБ).
 * Случайные данные + Cache-Control: no-store — CDN и кэш не искажают замер.
 */

const crypto = require('crypto');

const DEFAULT_BYTES = 1024 * 1024;
const MAX_BYTES = 20 * 1024 * 1024;

module.exports = (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.end();
    return;
  }

  let bytes = parseInt(req.query && req.query.bytes, 10);
  if (!Number.isFinite(bytes) || bytes < 0) bytes = DEFAULT_BYTES;
  if (bytes > MAX_BYTES) bytes = MAX_BYTES;

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Encoding', 'identity');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (bytes === 0 || req.method === 'HEAD') {
    res.setHeader('Content-Length', String(bytes));
    res.statusCode = 200;
    res.end(req.method === 'HEAD' ? undefined : Buffer.alloc(0));
    return;
  }

  const buf = crypto.randomBytes(bytes);
  res.setHeader('Content-Length', String(bytes));
  res.statusCode = 200;
  res.end(buf);
};
