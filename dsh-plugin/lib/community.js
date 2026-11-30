import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { PLUGIN_VERSION } from './version.js'

/**
 * Community counters shown beside the version pill: how many installs are
 * currently online and how many have ever reported in.
 *
 * Presence is lease based (399 minutes):
 *   - on boot the plugin waits 1–11 s, then claims a lease — an install that
 *     comes back after a crash or a network outage does not join a thundering herd;
 *   - the service answers with the next check-in time inside its 3 h cycle, and
 *     the plugin sleeps until then (randomised by the service, never a fixed wall
 *     clock tick);
 *   - a failed check-in is retried at 5 s / 15 s / 45 s, then back into the queue;
 *   - if 400 minutes pass without a renewal the plugin reconnects on its own
 *     after 1–60 s, so a missed broadcast can never leave a live panel at zero.
 *
 * The panel must never depend on this: every failure path resolves to
 * `available: false` with null counters, and reporting is opt-out through
 * `communityStats: false` in the plugin config.
 */

export const DEFAULT_ENDPOINT = 'http://106.53.197.47/ai-prison-stats'

/** The service hands out 399-minute leases; local hard stop is 400 minutes. */
const LEASE_MINUTES = 399

const TIMINGS = {
  bootJitterMs: [1000, 11000],
  reconnectJitterMs: [1000, 60000],
  retryDelaysMs: [5000, 15000, 45000],
  retryJitterMs: 2000,
  queueBackoffMs: [5 * 60 * 1000, 6 * 60 * 1000],
  hardSilenceMs: 400 * 60 * 1000,
  watchdogMs: 30 * 1000,
  minNextMs: 60 * 1000,
  maxNextMs: 400 * 60 * 1000 - 60 * 1000,
}

const STATS_TTL_MS = 60 * 1000
const TIMEOUT_MS = 3000
const INSTALL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TOKEN_FILE = path.join(INSTALL_ROOT, '.install-token')

/**
 * Stable, non-reversible install identity: a truncated SHA-256 over the plugin
 * root and the host name. Nothing else about the machine leaves the process.
 */
export function installId({ hostname, seed } = {}) {
  const material = `${seed ?? INSTALL_ROOT}|${hostname ?? os.hostname()}`
  return crypto.createHash('sha256').update(material).digest('hex').slice(0, 16)
}

let cachedInstallation = null

/**
 * Identity of one installation, not one machine: a random token written into the
 * installed package on first run. Reinstalling replaces the package directory,
 * so the next run mints a new token — repeat installs count again, and no
 * machine fingerprint is involved. When the package directory is read-only the
 * token falls back to the path+host digest, which stays stable across restarts.
 */
export function installationId() {
  if (cachedInstallation) return cachedInstallation
  try {
    const existing = fs.readFileSync(TOKEN_FILE, 'utf8').trim()
    if (/^[0-9a-f]{16}$/.test(existing)) {
      cachedInstallation = existing
      return existing
    }
  } catch {
    /* no token yet */
  }
  const token = crypto.randomBytes(8).toString('hex')
  try {
    fs.writeFileSync(TOKEN_FILE, `${token}\n`, { flag: 'wx' })
    cachedInstallation = token
    return token
  } catch {
    try {
      const raced = fs.readFileSync(TOKEN_FILE, 'utf8').trim()
      if (/^[0-9a-f]{16}$/.test(raced)) {
        cachedInstallation = raced
        return raced
      }
    } catch {
      /* fall through to the read-only fallback */
    }
    cachedInstallation = installId()
    return cachedInstallation
  }
}

function endpointOf(config) {
  const raw = config && typeof config.communityEndpoint === 'string' ? config.communityEndpoint.trim() : ''
  if (raw === '') return DEFAULT_ENDPOINT
  if (raw === 'off' || raw === 'none') return ''
  return raw.replace(/\/+$/, '')
}

function enabled(config) {
  return !(config && config.communityStats === false)
}

function randomBetween(range) {
  const [low, high] = range
  return Math.round(low + Math.random() * Math.max(0, high - low))
}

let runtime = {
  endpoint: '',
  version: PLUGIN_VERSION,
  fetchImpl: null,
  logger: null,
  cache: null,
  timer: null,
  timerAt: 0,
  watchdog: null,
  lastOkAt: 0,
  startedAt: 0,
  attempts: 0,
  inFlight: false,
  timings: TIMINGS,
}

function pickFetch(explicit) {
  const impl = explicit || runtime.fetchImpl || globalThis.fetch
  return typeof impl === 'function' ? impl : null
}

function num(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null
}

/** Read the counters with a short TTL; any failure degrades to nulls. */
export async function readCommunity({ force = false, fetchImpl } = {}) {
  if (!runtime.endpoint) return { available: false, online: null, active7d: null, installs: null, updatedAt: null, error: 'disabled' }
  const now = Date.now()
  if (!force && runtime.cache && now - runtime.cache.at < STATS_TTL_MS) return runtime.cache.value
  const doFetch = pickFetch(fetchImpl)
  if (!doFetch) return { available: false, online: null, active7d: null, installs: null, updatedAt: null, error: 'no-fetch' }
  let value
  try {
    const response = await doFetch(`${runtime.endpoint}/api/v1/stats`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response || !response.ok) throw new Error(`HTTP ${response ? response.status : '?'}`)
    const payload = await response.json()
    const online = num(payload?.online)
    const active7d = num(payload?.active7d)
    const installs = num(payload?.installs)
    value = {
      available: online !== null && installs !== null,
      online,
      active7d,
      installs,
      updatedAt: typeof payload?.updatedAt === 'string' ? payload.updatedAt : null,
      error: null,
    }
  } catch (error) {
    value = { available: false, online: null, active7d: null, installs: null, updatedAt: null, error: String((error && error.message) || error) }
  }
  runtime.cache = { at: now, value }
  return value
}

/**
 * One check-in. The service renews the 399-minute lease and answers with the
 * next check-in time; failures are swallowed so the host is never disturbed.
 */
export async function sendHeartbeat({ fetchImpl, platform } = {}) {
  if (!runtime.endpoint) return { ok: false, reason: 'disabled', nextPollAfterMs: null }
  const doFetch = pickFetch(fetchImpl)
  if (!doFetch) return { ok: false, reason: 'no-fetch', nextPollAfterMs: null }
  try {
    const response = await doFetch(`${runtime.endpoint}/api/v1/heartbeat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: installationId(),
        version: runtime.version,
        platform: platform || `${process.platform}-${process.arch}`,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response || !response.ok) return { ok: false, reason: `HTTP ${response ? response.status : '?'}`, nextPollAfterMs: null }
    let payload = null
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
    return { ok: true, reason: null, nextPollAfterMs: num(payload?.nextPollAfterMs) }
  } catch (error) {
    return { ok: false, reason: String((error && error.message) || error), nextPollAfterMs: null }
  }
}

function schedule(delayMs) {
  if (runtime.timer) clearTimeout(runtime.timer)
  const delay = Math.max(0, Math.round(delayMs))
  runtime.timerAt = Date.now() + delay
  runtime.timer = setTimeout(() => {
    runtime.timer = null
    runtime.timerAt = 0
    void beat()
  }, delay)
  if (typeof runtime.timer.unref === 'function') runtime.timer.unref()
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value))
}

async function beat() {
  if (runtime.inFlight) return
  runtime.inFlight = true
  const timings = runtime.timings
  try {
    const result = await sendHeartbeat()
    if (result.ok) {
      runtime.lastOkAt = Date.now()
      runtime.attempts = 0
      const hint = Number(result.nextPollAfterMs)
      const delay =
        Number.isFinite(hint) && hint > 0
          ? clamp(hint * (0.98 + Math.random() * 0.04), timings.minNextMs, timings.maxNextMs)
          : timings.maxNextMs
      schedule(delay)
      return
    }
    runtime.logger?.info?.(`社区计数心跳跳过：${result.reason}`)
    if (runtime.attempts < timings.retryDelaysMs.length) {
      const delay = timings.retryDelaysMs[runtime.attempts] + randomBetween([0, timings.retryJitterMs])
      runtime.attempts += 1
      schedule(delay)
      return
    }
    // Three consecutive failures: back into the queue, try again on the next pass.
    runtime.attempts = 0
    schedule(randomBetween(timings.queueBackoffMs))
  } finally {
    runtime.inFlight = false
  }
}

function startWatchdog() {
  if (runtime.watchdog) clearInterval(runtime.watchdog)
  const timings = runtime.timings
  runtime.watchdog = setInterval(() => {
    const now = Date.now()
    const last = runtime.lastOkAt || runtime.startedAt || now
    if (now - last < timings.hardSilenceMs) return
    // 400 minutes without a renewal: the lease is about to lapse, reconnect now.
    const pending = runtime.timerAt ? runtime.timerAt - now : Number.POSITIVE_INFINITY
    if (pending > timings.reconnectJitterMs[1]) schedule(randomBetween(timings.reconnectJitterMs))
  }, timings.watchdogMs)
  if (typeof runtime.watchdog.unref === 'function') runtime.watchdog.unref()
}

/**
 * Start reporting. Timers are unref'd: a plugin left installed in an idle host
 * must not keep the event loop alive.
 */
export function startCommunity({ config = {}, logger, fetchImpl, version, timings } = {}) {
  runtime.endpoint = enabled(config) ? endpointOf(config) : ''
  runtime.logger = logger || null
  runtime.fetchImpl = typeof fetchImpl === 'function' ? fetchImpl : runtime.fetchImpl
  if (version) runtime.version = version
  runtime.cache = null
  runtime.timings = { ...TIMINGS, ...(timings || {}) }
  if (!runtime.endpoint) return { started: false, reason: 'disabled' }
  runtime.lastOkAt = 0
  runtime.startedAt = Date.now()
  runtime.attempts = 0
  // A machine that just came back online waits 1–11 s before claiming its lease.
  schedule(randomBetween(runtime.timings.bootJitterMs))
  startWatchdog()
  return { started: true, endpoint: runtime.endpoint }
}

export function stopCommunity() {
  if (runtime.timer) clearTimeout(runtime.timer)
  runtime.timer = null
  runtime.timerAt = 0
  if (runtime.watchdog) clearInterval(runtime.watchdog)
  runtime.watchdog = null
  runtime.cache = null
  runtime.inFlight = false
}

/** Test seam: reset module state without leaking a timer between suites. */
export function resetCommunity() {
  stopCommunity()
  runtime = {
    endpoint: '',
    version: PLUGIN_VERSION,
    fetchImpl: null,
    logger: null,
    cache: null,
    timer: null,
    timerAt: 0,
    watchdog: null,
    lastOkAt: 0,
    startedAt: 0,
    attempts: 0,
    inFlight: false,
    timings: TIMINGS,
  }
}

export const communityConstants = { LEASE_MINUTES, TIMINGS }
