'use strict';

/**
 * Принимает тело POST и отдаёт размер — замер скорости выгрузки.
 * POST /api/speed-up (тело до лимита платформы, ~4.5 МБ).
 * Данные не сохраняются и не логируются.
 */

module.exports = (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Allow', 'POST, OPTIONS');
    res.end();
    return;
  }

  let received = 0;
  let finished = false;

  const finish = (code, body) => {
    if (finished) return;
    finished = true;
    res.statusCode = code;
    res.end(body);
  };

  req.on('data', (chunk) => {
    received += chunk.length;
  });
  req.on('end', () => {
    finish(200, JSON.stringify({ ok: true, bytes: received }));
  });
  req.on('error', () => {
    finish(500, JSON.stringify({ ok: false, bytes: received }));
  });
  req.on('aborted', () => {
    finished = true;
  });
};
