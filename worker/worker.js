/**
 * pc-status — Cloudflare Worker
 *
 * Stores the latest heartbeat in Workers KV and exposes the PC's online state.
 *
 * Routes:
 *   POST /heartbeat  (Authorization: Bearer <STATUS_TOKEN>)  -> { ok: true, now }
 *   GET  /status                                             -> { online, lastSeen, now }
 *
 * Bindings:
 *   PC_STATUS     KV namespace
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
      if (!env.STATUS_TOKEN || auth !== `Bearer ${env.STATUS_TOKEN}`) {
        return json({ error: 'unauthorized' }, 401);
      }

      let info = {};
      try {
        info = await request.json();
      } catch {}

      const now = Date.now();
      const entry = {
        lastSeen: now,
        host: String((info && info.host) || '').slice(0, 64),
      };

      await env.PC_STATUS.put('status', JSON.stringify(entry));
      return json({ ok: true, now });
    }

    if (url.pathname === '/status' && request.method === 'GET') {
      let status = null;
      try {
        status = await env.PC_STATUS.get('status', 'json');
      } catch {}

      const now = Date.now();
      const lastSeen = (status && status.lastSeen) || 0;
      const online = lastSeen > 0 && now - lastSeen < ONLINE_WINDOW_MS;

      return json({ online, lastSeen: lastSeen || null, now });
    }

    return json({ error: 'not found' }, 404);
  },
};
