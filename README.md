# pc-status

A tiny self-hosted "is my PC online?" indicator.

A small agent runs quietly on your Windows PC and sends a heartbeat every 30 seconds. A Cloudflare Worker stores the last heartbeat in Cloudflare D1. Your website or anything else can ask the Worker whether the PC is online and when it was last seen.

No framework. Just one Worker, one D1 database, one small Node script, and Windows Task Scheduler.

## How it works

```
PC agent  --POST /heartbeat-->  Cloudflare Worker  -->  Cloudflare D1
                                     ^
                                    /
Website / anything  <--GET /status--+
```

- The PC is considered **online** if its last heartbeat is less than 90 seconds old.
- Otherwise it's **offline**, and the API still returns `lastSeen` so you can show "last seen 5m ago".
- `/heartbeat` requires a bearer token. `/status` is public and read-only.

## What you need

- A [Cloudflare](https://cloudflare.com) account (the free plan is enough)
- [Node.js](https://nodejs.org) 18+ on the Windows PC
- A Windows PC that should report its status

## 1. Deploy the Worker

```sh
cd worker
npm install -g wrangler          # or use: npx wrangler ...
wrangler login
wrangler d1 create pc-status
```

Copy the database ID into `worker/wrangler.toml`, create the table, then deploy:

```sh
wrangler d1 execute pc-status --remote --command "CREATE TABLE IF NOT EXISTS status (id INTEGER PRIMARY KEY CHECK (id = 1), last_seen INTEGER NOT NULL, host TEXT NOT NULL DEFAULT '')"
wrangler deploy
wrangler secret put STATUS_TOKEN
```

> Why D1 and not Workers KV? The agent writes every 30 seconds (~2,880 writes/day), which is above the free KV limit of 1,000 writes/day. D1's free plan includes 100,000 rows written per day.

`wrangler secret put` asks for a value — type any long random string. That's your heartbeat token. Keep it around, the PC agent needs the same value.

After deploying you'll have a URL like:

```
https://pc-status.<your-subdomain>.workers.dev
```

Optional: uncomment the `routes` section in `wrangler.toml` to use your own domain (for example `pc.example.com`).

## 2. Install the agent on the PC

```sh
cd agent
cp config.example.json config.json
```

Edit `config.json`:

```json
{
  "workerUrl": "https://pc-status.<your-subdomain>.workers.dev/heartbeat",
  "token": "the-same-token-you-set-as-STATUS_TOKEN",
  "intervalMs": 30000
}
```

Test it once:

```sh
node pc-agent.js --once
```

If it says `heartbeat sent`, install the scheduled task:

```powershell
powershell -ExecutionPolicy Bypass -File install-task.ps1
```

That's it. The task `3u2t-pc-agent` starts automatically at logon, runs completely hidden (no console window) and restarts itself if it stops.

To remove it again:

```powershell
powershell -ExecutionPolicy Bypass -File uninstall-task.ps1
```

## API

### `GET /status`

```json
{
  "online": true,
  "lastSeen": 1798322244633,
  "now": 1798322261897
}
```

`lastSeen` is a Unix timestamp in milliseconds (or `null` if no heartbeat has ever arrived).

### `POST /heartbeat`

Header: `Authorization: Bearer <STATUS_TOKEN>`

Body (optional):

```json
{ "host": "my-pc" }
```

Response: `{ "ok": true, "now": 1798322244633 }`

## Files

```
worker/
  worker.js          Cloudflare Worker (heartbeat + status API)
  wrangler.toml      Worker config (add your D1 database id)
agent/
  pc-agent.js        Node script that sends heartbeats
  config.example.json
  run-hidden.vbs     Starts Node without a console window
  install-task.ps1   Creates + starts the scheduled task
  uninstall-task.ps1 Removes the task and stops the agent
```

## Notes

- `agent/config.json` is gitignored. Never commit your token.
- No heartbeat after 90 seconds = offline. That covers shutdowns, network drops and crashes automatically.
- The Worker sets `Cache-Control: no-store` on `/status` so you always get fresh data.
- Want a ready-made widget? Anything that can `fetch('/status')` can show it — a green dot when `online` is true, and `last seen ...` from `lastSeen` when it's false.
