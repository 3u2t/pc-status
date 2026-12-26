#!/usr/bin/env node
/**
 * pc-status agent
 *
 * Sends a periodic heartbeat to the pc-status Cloudflare Worker.
 * Runs quietly in the background (see install-task.ps1 / run-hidden.vbs).
 *
 * Config: agent/config.json
 *   {
 *     "workerUrl": "https://pc-status.example.workers.dev/heartbeat",
 *     "token": "your-status-token",
 *     "intervalMs": 30000
 *   }
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const configPath = path.join(__dirname, 'config.json');
const once = process.argv.includes('--once');

function fail(message) {
  console.error('[pc-agent] ' + message);
  process.exit(1);
}

let cfg;
try {
  cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
} catch (e) {
  fail('cannot read config.json: ' + e.message);
}

const url = cfg.workerUrl || '';
const token = cfg.token || '';
const interval = Math.max(10_000, Number(cfg.intervalMs) || 30_000);

if (!/^https?:\/\//.test(url)) fail('workerUrl missing in config.json');
if (!token || token === 'PASTE_TOKEN_HERE') fail('token missing in config.json');

async function beat() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ host: os.hostname() }),
      signal: controller.signal,
    });

    if (!res.ok) throw new Error('HTTP ' + res.status);
    return true;
  } catch (e) {
    if (!once) console.error('[pc-agent] heartbeat failed:', e.message);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  if (once) {
    const ok = await beat();
    console.log(ok ? '[pc-agent] heartbeat sent' : '[pc-agent] heartbeat failed');
    process.exit(ok ? 0 : 1);
  }

  console.log('[pc-agent] started, heartbeat every', interval, 'ms');
  await beat();
  setInterval(beat, interval);

  process.on('SIGINT', () => process.exit(0));
  process.on('SIGTERM', () => process.exit(0));
}

main();
