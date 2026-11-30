'use strict'

/**
 * AI Prison community statistics — presence counters and nothing else.
 *
 *   POST /api/v1/heartbeat  {id, version, platform}
 *        → {ok, online, active7d, installs, leaseMinutes, nextPollAfterMs}
 *   GET  /api/v1/stats   → {online, active7d, installs, updatedAt, leaseMinutes}
 *   GET  /healthz        → {ok, uptime}
 *
 * Three numbers: installs ever seen (one per installation token, so repeat
 * installs count again), installs seen in the last 7 days, and installs whose
 * 399-minute lease is still alive.
 *
 * Presence is lease based:
 *   - every install holds a LEASE_MINUTES (399) lease and refreshes it with its
 *     own check-in; "online" is the number of installs whose lease is still valid;
 *   - check-ins are spread over a CYCLE_MS (3 h) window, one slot per install,
 *     so a fleet booted in the same second never renews in the same second;
 *   - a slot that passes without a check-in is retried MAX_ATTEMPTS times with a
 *     short random delay, then parked until that install talks to us again;
 *   - an install that comes back (boot, crash restart, network return) asks for a
 *     fresh lease and is handed the next slot of the current cycle.
 *
 * The service cannot dial a NAT'd desktop, so the "broadcast" is the server
 * telling each install when to check in; the install's POST is the acknowledgement.
 * Nothing is stored beyond the install id, version, platform and timestamps.
 */

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const PORT = Number(process.env.PORT || 8099)
const HOST = process.env.HOST || '0.0.0.0'
const STATE_DIR = process.env.STATE_DIR || '/var/lib/ai-prison-stats'
const STATE_FILE = path.join(STATE_DIR, 'stats.json')

const LEASE_MINUTES = Number(process.env.LEASE_MINUTES || 399)
const LEASE_MS = LEASE_MINUTES * 60 * 1000
const CYCLE_MS = Number(process.env.CYCLE_MS || 3 * 60 * 60 * 1000)
const RETRY_WINDOW_MS = Number(process.env.RETRY_WINDOW_MS || 4 * 60 * 1000)
const ACTIVE_WINDOW_MS = Number(process.env.ACTIVE_WINDOW_MS || 7 * 24 * 60 * 60 * 1000)
const MAX_ATTEMPTS = Number(process.env.MAX_ATTEMPTS || 3)
const TICK_MS = Number(process.env.TICK_MS || 15 * 1000)
const MAX_INSTALLS = Number(process.env.MAX_INSTALLS || 200000)
const MAX_BODY = 2048

const startedAt = Date.now()

/** id → {first, last, expiresAt, version, platform, slotAt, misses} */
const installs = new Map()
let installCount = 0
let dirty = false
let lastSeenAt = 0

function positive(value, fallback) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
    const now = Date.now()
    for (const [id, record] of Object.entries(raw.installs || {})) {
      if (!/^[0-9a-f]{16}$/.test(id)) continue
      const last = positive(record.last, now)
      installs.set(id, {
        first: positive(record.first, last),
        last,
        // v1 state had no lease: grant one so existing installs are not counted offline
        expiresAt: positive(record.expiresAt, last + LEASE_MS),
        version: String(record.version || '').slice(0, 32),
        platform: String(record.platform || '').slice(0, 32),
        slotAt: Number(record.slotAt) || 0,
        misses: Number(record.misses) || 0,
      })
    }
    lastSeenAt = Number(raw.lastSeenAt) || 0
    // Historical installs are monotonic: each new installation token counts once,
    // and evicting an old id must not lower the number.
    installCount = Number(raw.installCount) || installs.size
    // Rewrite once so a v1 state file is migrated to the lease shape on disk.
    dirty = true
    console.log(`[stats] loaded ${installs.size} installs`)
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('[stats] state unreadable, starting empty:', error.message)
  }
}

function save() {
  if (!dirty) return
  dirty = false
  const payload = {
    version: 2,
    lastSeenAt,
    installCount,
    leaseMinutes: LEASE_MINUTES,
    cycleMinutes: Math.round(CYCLE_MS / 60000),
    installs: Object.fromEntries(installs),
  }
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true })
    const tmp = `${STATE_FILE}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(payload))
    fs.renameSync(tmp, STATE_FILE)
  } catch (error) {
    dirty = true
    console.error('[stats] persist failed:', error.message)
  }
}

function counts() {
  const now = Date.now()
  const activeCutoff = now - ACTIVE_WINDOW_MS
  let online = 0
  let active7d = 0
  for (const record of installs.values()) {
    if (record.expiresAt > now) online += 1
    if (record.last >= activeCutoff) active7d += 1
  }
  return {
    online,
    active7d,
    installs: installCount,
    updatedAt: lastSeenAt ? new Date(lastSeenAt).toISOString() : null,
    leaseMinutes: LEASE_MINUTES,
  }
}

/**
 * Next check-in inside the current 3 h cycle: 55 %–95 % of CYCLE_MS from now.
 * Randomised per install, so a fleet that starts together fans out instead of
 * hammering the service in one second.
 */
function spreadSlot(from) {
  const floor = CYCLE_MS * 0.55
  const span = CYCLE_MS * 0.4
  return from + Math.round(floor + Math.random() * span)
}

/**
 * Walk the queue: every install whose slot has come and gone either gets a
 * retry slot (up to MAX_ATTEMPTS) or is parked when the lease is already gone.
 */
function sweep() {
  const now = Date.now()
  let touched = false
  for (const record of installs.values()) {
    if (!record.slotAt || record.slotAt > now) continue
    touched = true
    if (record.expiresAt <= now) {
      record.slotAt = 0
      record.misses = 0
      continue
    }
    record.misses += 1
    if (record.misses < MAX_ATTEMPTS) {
      record.slotAt = now + Math.round(RETRY_WINDOW_MS * (0.5 + Math.random()))
    } else {
      // Three tries used: put it back into the queue for the next cycle.
      record.misses = 0
      record.slotAt = now + Math.round(CYCLE_MS * (1 + Math.random() * 0.2))
    }
  }
  if (touched) dirty = true
}

/** Trim the oldest entries so a hostile flood cannot grow the file without bound. */
function evict() {
  if (installs.size <= MAX_INSTALLS) return
  const ordered = [...installs.entries()].sort((a, b) => a[1].last - b[1].last)
  for (const [id] of ordered.slice(0, installs.size - MAX_INSTALLS)) installs.delete(id)
  dirty = true
}

function send(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type',
  })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost')

  if (req.method === 'OPTIONS') return send(res, 204, {})

  if (req.method === 'GET' && url.pathname === '/healthz') {
    return send(res, 200, {
      ok: true,
      uptime: Math.round((Date.now() - startedAt) / 1000),
      installs: installCount,
      leaseMinutes: LEASE_MINUTES,
      cycleMinutes: Math.round(CYCLE_MS / 60000),
    })
  }

  if (req.method === 'GET' && (url.pathname === '/api/v1/stats' || url.pathname === '/stats')) {
    return send(res, 200, counts())
  }

  if (req.method === 'POST' && url.pathname === '/api/v1/heartbeat') {
    let body
    try {
      body = JSON.parse(await readBody(req))
    } catch {
      return send(res, 400, { ok: false, error: 'invalid json' })
    }
    const id = typeof body?.id === 'string' ? body.id.toLowerCase() : ''
    if (!/^[0-9a-f]{16}$/.test(id)) return send(res, 400, { ok: false, error: 'invalid id' })
    const now = Date.now()
    const previous = installs.get(id)
    // A token we have never seen is one more installation, even on the same machine.
    if (!previous) installCount += 1
    const record = {
      first: previous?.first ?? now,
      last: now,
      expiresAt: now + LEASE_MS,
      version: String(body.version || previous?.version || '').slice(0, 32),
      platform: String(body.platform || previous?.platform || '').slice(0, 32),
      slotAt: spreadSlot(now),
      misses: 0,
    }
    installs.set(id, record)
    lastSeenAt = now
    dirty = true
    evict()
    return send(res, 200, { ok: true, ...counts(), nextPollAfterMs: record.slotAt - now })
  }

  send(res, 404, { ok: false, error: 'not found' })
})

load()
setInterval(save, 5000).unref()
setInterval(sweep, TICK_MS).unref()
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    save()
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 2000).unref()
  })
}

server.listen(PORT, HOST, () =>
  console.log(
    `[stats] listening on ${HOST}:${PORT} lease=${LEASE_MINUTES}min cycle=${Math.round(CYCLE_MS / 60000)}min`,
  ),
)
