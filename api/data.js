'use strict';
// Shared database for the Vercel site: one private file, db.json, in the project's Vercel Blob storage.
// It holds {id, rev, saved, pin, data}. The first phone chooses the team PIN and sends its records.
const { get, put } = require('@vercel/blob');
const { getCache } = require('@vercel/functions');
const { problem, pinFrom, pinMatches, send, hourName, newId } = require('../lib/records');

const FILE = 'db.json';
const MIN_PIN = 6;

// Phones check every 4 seconds, but the free plan allows only 10,000 file reads a month. So everything
// except the records is also kept in Vercel's cache, and db.json is read only when something changed.
// An old cached copy does no harm: saving compares the etag, and any difference reads the file again.
const cache = getCache({ namespace: 'planet-yumm' });
let recent = { until: 0 };

async function remember({ id, rev, saved, pin }, etag) {
  const head = { id, rev, saved, pin, etag };
  recent = { head, until: Date.now() + 15_000 };
  await cache.set('head', head, { ttl: 300 }).catch(() => {});
  return head;
}

async function readFile() {
  const file = await get(FILE, { access: 'private', useCache: false, abortSignal: AbortSignal.timeout(8000) });
  if (!file) {
    recent = { until: 0 };
    await cache.delete('head').catch(() => {});
    return null;
  }
  const store = JSON.parse(await new Response(file.stream).text());
  return { ...await remember(store, file.blob.etag.replace(/^W\//, '')), data: store.data };
}

async function latest() {
  return await cache.get('head').catch(() => null) || (Date.now() < recent.until && recent.head) || readFile();
}

const sameCopy = (a, b) => a.id === b.id && Number(a.rev) === b.rev;
const records = store => store ? { id: store.id, rev: store.rev, data: store.data } : { empty: true };
const writeFile = (name, value, options) =>
  put(name, JSON.stringify(value, null, 2), { access: 'private', contentType: 'application/json', abortSignal: AbortSignal.timeout(8000), ...options });

async function wrongPin(res) {
  await new Promise(done => setTimeout(done, 1000)); // Makes guessing slow.
  send(res, 401, { error: 'Wrong PIN.' });
}

async function handle(req, res) {
  if (!process.env.BLOB_STORE_ID && !process.env.BLOB_READ_WRITE_TOKEN) {
    return send(res, 501, { error: 'Not set up: connect a private Blob storage to this project, then redeploy.' });
  }
  if (!['GET', 'PUT'].includes(req.method)) return send(res, 405, { error: 'Use GET or PUT.' });

  let store = await latest();
  if (store && !pinMatches(req, store.pin)) return wrongPin(res);

  let asked = Object.fromEntries(new URL(req.url, 'http://stall').searchParams);
  if (req.method === 'PUT') {
    try { asked = req.body; } catch { asked = null; } // Vercel throws here when the JSON is broken.
    if (!asked || typeof asked.id !== 'string' || !Number.isInteger(asked.rev)) return send(res, 400, { error: 'Not valid JSON.' });
    const issue = problem(asked.data);
    if (issue) return send(res, 400, { error: issue });
  }
  if (store && !sameCopy(asked, store)) {
    store = await readFile();
    if (store && !pinMatches(req, store.pin)) return wrongPin(res);
  }
  const current = store ? sameCopy(asked, store) : !asked.id;

  if (req.method === 'GET') return send(res, 200, store && current ? { id: store.id, rev: store.rev } : records(store));
  // Another phone saved first. Send its copy back, the page combines both and tries again.
  if (!current) return send(res, 409, records(store));
  if (!store && pinFrom(req).length < MIN_PIN) return send(res, 400, { error: `Choose a PIN with ${MIN_PIN} or more characters.` });

  const next = {
    id: store?.id || newId(),
    rev: (store?.rev || 0) + 1,
    saved: new Date().toISOString(),
    pin: store?.pin || pinFrom(req),
    data: asked.data
  };
  try {
    // First save in a new hour: keep a copy of how the last hour ended, ready for "Restore backup".
    if (store && hourName(store.saved) !== hourName(next.saved)) {
      const { data } = store.data ? store : await readFile();
      await writeFile(`backups/${hourName(store.saved)}.json`, data, { allowOverwrite: true });
    }
    const { etag } = await writeFile(FILE, next, store ? { allowOverwrite: true, ifMatch: store.etag } : {});
    await remember(next, etag);
  } catch (err) {
    const now = await readFile();
    if (store ? now && sameCopy(store, now) : !now) throw err; // Not a second phone, saving really failed.
    if (now && !pinMatches(req, now.pin)) return wrongPin(res);
    return send(res, 409, records(now));
  }
  send(res, 200, { id: next.id, rev: next.rev });
}

module.exports = async (req, res) => {
  try {
    await handle(req, res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'The records could not be read or saved.' });
  }
};
