'use strict';
// Checks used by both servers: server.js (your own computer) and api/data.js (Vercel).
const crypto = require('node:crypto');

// Returns a message if the records are not usable, or '' if they are fine.
function problem(d) {
  if (d?.version !== 1 || typeof d.event?.name !== 'string') return 'Not a Planet Yumm record file.';
  const ids = new Set();
  for (const list of ['items', 'entries', 'materials']) {
    if (!Array.isArray(d[list])) return `Missing list: ${list}.`;
    for (const row of d[list]) {
      if (typeof row?.id !== 'string' || !/^[\w-]{1,64}$/.test(row.id) || ids.has(row.id)) return `Bad or repeated ID in ${list}.`;
      ids.add(row.id);
    }
  }
  return d.items.length ? '' : 'Keep at least one dish on the menu.';
}

const hash = s => crypto.createHash('sha256').update(s.trim().toLowerCase()).digest();

function pinFrom(req) {
  try { return decodeURIComponent(req.headers['x-stall-pin'] || '').trim(); } catch { return ''; }
}

const pinMatches = (req, pin) => crypto.timingSafeEqual(hash(pinFrom(req)), hash(pin));

function send(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

// Backup name for an hour in India, for example 2026-12-23_19h.
const hourName = (time = Date.now()) => new Date(time).toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 13).replace(' ', '_') + 'h';

const newId = () => crypto.randomBytes(8).toString('hex');

module.exports = { problem, pinFrom, pinMatches, send, hourName, newId };
