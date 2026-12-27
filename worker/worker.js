/**
 * pc-status — Cloudflare Worker
 *
 * Stores the latest heartbeat in Cloudflare D1 and exposes the PC's online state.
 *
 * Why D1 instead of Workers KV: the agent writes every 30 seconds (~2,880 writes/day),
 * which exceeds the free KV write limit (1,000/day). D1 allows 100,000 rows written/day
 * on the free plan.
 *
 * Routes:
 *   POST /heartbeat  (Authorization: Bearer <STATUS_TOKEN>)  -> { ok: true, now }
 *   GET  /status                                             -> { online, lastSeen, now }
 *
 * Bindings:
 *   PC_STATUS_DB  D1 database (table: status)
 *   STATUS_TOKEN  secret (set with `wrangler secret put STATUS_TOKEN`)
 */

const ONLINE_WINDOW_MS = 90_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS,
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }

    if (url.pathname === '/heartbeat' && request.method === 'POST') {
      const auth = request.headers.get('Authorization') || '';
      if (!env.STATUS_TOKEN || auth !== 'Bearer ' + env.STATUS_TOKEN) {
        return json({ error: 'unauthorized' }, 401);
      }

      let info = {};
      try {
        info = await request.json();
      } catch {}

      const now = Date.now();
      const host = String((info && info.host) || '').slice(0, 64);

      try {
        await env.PC_STATUS_DB.prepare(
          'INSERT INTO status (id, last_seen, host) VALUES (1, ?, ?) ' +
          'ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen, host = excluded.host'
        ).bind(now, host).run();
      } catch (e) {
        return json({ error: 'storage' }, 500);
      }

      return json({ ok: true, now });
    }

    if (url.pathname === '/status' && request.method === 'GET') {
      let row = null;
      try {
        row = await env.PC_STATUS_DB.prepare(
          'SELECT last_seen, host FROM status WHERE id = 1'
        ).first();
      } catch {}

      const now = Date.now();
      const lastSeen = row ? Number(row.last_seen) || 0 : 0;
      const online = lastSeen > 0 && now - lastSeen < ONLINE_WINDOW_MS;

      return json({ online, lastSeen: lastSeen || null, now });
    }

    return json({ error: 'not found' }, 404);
  },
};
