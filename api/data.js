'use strict';
// Shared database for the Vercel site. Vercel cannot keep a db.json file, so the same JSON is
// stored in an Upstash Redis database that is connected to the project.
const { problem, pinMatches, send, hourName, newId } = require('../lib/records');

const KEY = 'planet-yumm';

async function redis(...command) {
  const res = await fetch(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN) },
    body: JSON.stringify(command.map(String)),
    signal: AbortSignal.timeout(8000)
  });
  const reply = await res.json();
  if (reply.error) throw Error(reply.error);
  return reply.result;
}

// Save only if nobody else saved since this phone last read, and keep one copy per hour for 30 days.
// Redis runs the whole script as one step, so two phones can never overwrite each other.
const SAVE = `
local now = redis.call('HMGET', KEYS[1], 'id', 'rev', 'data')
if (now[1] or '') ~= ARGV[1] or (now[2] or '0') ~= ARGV[2] then return 0 end
if now[3] then redis.call('SET', KEYS[2], now[3], 'NX', 'EX', 2592000) end
redis.call('HMSET', KEYS[1], 'id', ARGV[3], 'rev', ARGV[4], 'data', ARGV[5])
return 1`;

async function latest() {
  const [id, rev, data] = await redis('HMGET', KEY, 'id', 'rev', 'data');
  return id ? { id, rev: Number(rev), data: JSON.parse(data) } : { empty: true };
}

async function handle(req, res) {
  const pin = (process.env.STALL_PIN || '').trim();
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  if (!url || pin.length < 8) {
    return send(res, 501, { error: `Not set up: ${[!url && 'connect the Redis storage', pin.length < 8 && 'set STALL_PIN (8 or more characters)'].filter(Boolean).join(', ')}.` });
  }
  if (!pinMatches(req, pin)) return send(res, 401, { error: 'Wrong PIN.' });

  if (req.method === 'GET') {
    const asked = new URL(req.url, 'http://stall').searchParams;
    const [id, rev] = await redis('HMGET', KEY, 'id', 'rev');
    if (id && asked.get('id') === id && asked.get('rev') === rev) return send(res, 200, { id, rev: Number(rev) });
    return send(res, 200, id ? await latest() : { empty: true });
  }
  if (req.method !== 'PUT') return send(res, 405, { error: 'Use GET or PUT.' });

  let body;
  try { body = req.body; } catch { /* Vercel throws here when the JSON is broken. */ }
  if (!body || typeof body.id !== 'string' || !Number.isInteger(body.rev)) return send(res, 400, { error: 'Not valid JSON.' });
  const issue = problem(body.data);
  if (issue) return send(res, 400, { error: issue });

  const next = { id: body.id || newId(), rev: body.rev + 1 };
  const saved = await redis('EVAL', SAVE, 2, KEY, `${KEY}:backup:${hourName()}`, body.id, body.rev, next.id, next.rev, JSON.stringify(body.data));
  // Another phone saved first. Send its copy back, the page combines both and tries again.
  if (saved === 1) send(res, 200, next);
  else send(res, 409, await latest());
}

module.exports = async (req, res) => {
  try {
    await handle(req, res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'The database could not be reached.' });
  }
};
