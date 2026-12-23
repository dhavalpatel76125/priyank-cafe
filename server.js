'use strict';
// Planet Yumm stall server: serves index.html and keeps all records in data/db.json.
// No packages to install. Start it with: node server.js
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST || '0.0.0.0';
const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');
const pageFile = path.join(__dirname, 'index.html');
const dbFile = path.join(dataDir, 'db.json');
const pinFile = path.join(dataDir, 'pin.txt');
const backupDir = path.join(dataDir, 'backups');
const MAX_BODY = 12_000_000;

let store; // {id, rev, data}. rev goes up on every save, id changes only if db.json is created again.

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

function save(next) {
  // Keep one copy per hour, in the same format that "Restore backup" reads.
  if (store) {
    const hour = new Date().toLocaleString('sv-SE').slice(0, 13).replace(' ', '_');
    const copy = path.join(backupDir, `${hour}h.json`);
    if (!fs.existsSync(copy)) fs.writeFileSync(copy, JSON.stringify(store.data, null, 2));
  }
  // Write to a second file and swap, so a power cut cannot leave a half-written database.
  fs.writeFileSync(dbFile + '.tmp', JSON.stringify(next, null, 2), { flush: true });
  fs.renameSync(dbFile + '.tmp', dbFile);
  store = next;
}

function load() {
  fs.mkdirSync(backupDir, { recursive: true });
  if (fs.existsSync(dbFile)) {
    let saved;
    try {
      saved = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
      const issue = typeof saved.id === 'string' && Number.isInteger(saved.rev) ? problem(saved.data) : 'Missing id or rev.';
      if (issue) throw Error(issue);
    } catch (err) {
      console.error(`Cannot read ${dbFile}\n${err.message}\nNothing was changed. Fix that file, or copy the records from ${backupDir}.`);
      process.exit(1);
    }
    store = saved;
    save({ ...saved, rev: saved.rev + 1 }); // Phones reload once, so edits made by hand are picked up.
  } else {
    // First run: start from the menu written inside index.html.
    const block = fs.readFileSync(pageFile, 'utf8').match(/<script type="application\/json" id="project">([\s\S]*?)<\/script>/);
    save({ id: crypto.randomBytes(8).toString('hex'), rev: 1, data: JSON.parse(block[1]) });
  }
}

function loadPin() {
  const saved = fs.existsSync(pinFile) ? fs.readFileSync(pinFile, 'utf8').trim() : '';
  if (saved) return saved;
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const pin = Array.from({ length: 8 }, () => letters[crypto.randomInt(letters.length)]).join('');
  fs.writeFileSync(pinFile, pin + '\n');
  return pin;
}

const hash = s => crypto.createHash('sha256').update(s.trim().toLowerCase()).digest();

function pinMatches(req) {
  try {
    return crypto.timingSafeEqual(hash(decodeURIComponent(req.headers['x-stall-pin'] || '')), pinHash);
  } catch {
    return false;
  }
}

function send(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const parts = [];
  let size = 0;
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    size += part.length;
    if (size > MAX_BODY) return null;
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

async function api(req, res, url) {
  if (!pinMatches(req)) return send(res, 401, { error: 'Wrong PIN.' });
  if (req.method === 'GET') {
    const current = url.searchParams.get('id') === store.id && url.searchParams.get('rev') === String(store.rev);
    return send(res, 200, current ? { id: store.id, rev: store.rev } : store);
  }
  if (req.method !== 'PUT') return send(res, 405, { error: 'Use GET or PUT.' });

  const text = await readBody(req);
  if (text === null) return send(res, 413, { error: 'Too much data.' });
  let body;
  try { body = JSON.parse(text); } catch { return send(res, 400, { error: 'Not valid JSON.' }); }
  // Another phone saved first. Send its copy back, the page combines both and tries again.
  if (body?.id !== store.id || body.rev !== store.rev) return send(res, 409, store);
  const issue = problem(body.data);
  if (issue) return send(res, 400, { error: issue });
  save({ id: store.id, rev: store.rev + 1, data: body.data });
  send(res, 200, { id: store.id, rev: store.rev });
}

async function page(req, res) {
  const { mtimeMs, size } = await fs.promises.stat(pageFile);
  const etag = `"${size}-${Math.round(mtimeMs)}"`;
  const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', etag };
  if (req.headers['if-none-match'] === etag) return res.writeHead(304, headers).end();
  const html = await fs.promises.readFile(pageFile);
  res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : html);
}

load();
const pin = loadPin(), pinHash = hash(pin);

// Only these two addresses are served. The data folder is never reachable from a browser.
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://stall');
    if (url.pathname === '/api/data') await api(req, res, url);
    else if (['/', '/index.html'].includes(url.pathname) && ['GET', 'HEAD'].includes(req.method)) await page(req, res);
    else send(res, 404, { error: 'Not found.' });
  } catch (err) {
    console.error(new Date().toLocaleString(), err.message);
    if (!res.headersSent) send(res, 500, { error: 'The server could not save or read the records.' });
    else res.end();
  }
});
server.on('error', err => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Close the other program or set PORT to another number.` : err.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  const lan = Object.values(os.networkInterfaces()).flat().filter(n => n.family === 'IPv4' && !n.internal).map(n => n.address);
  console.log(`Planet Yumm stall is running

  This computer   http://localhost:${PORT}
${lan.map(ip => `  Phones (Wi-Fi)  http://${ip}:${PORT}`).join('\n')}

  Team PIN        ${pin}
  Database        ${dbFile}

Keep this window open. Press Ctrl+C to stop.`);
});
