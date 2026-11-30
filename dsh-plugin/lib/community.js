import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { PLUGIN_VERSION } from './version.js'

/**
 * Community counters shown beside the version pill: how many installs are
 * currently online and how many have ever reported in.
 *
 * The panel must never depend on this: every failure path resolves to
 * `available: false` with null counters, and the heartbeat is fire-and-forget.
 * Reporting is opt-out through `communityStats: false` in the plugin config.
 */

export const DEFAULT_ENDPOINT = 'http://106.53.197.47/ai-prison-stats'
const HEARTBEAT_MS = 6 * 60 * 60 * 1000
const STATS_TTL_MS = 60 * 1000
const TIMEOUT_MS = 3000
const INSTALL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Stable, non-reversible install identity: a truncated SHA-256 over the plugin
 * root and the host name. Nothing else about the machine leaves the process.
 */
export function installId({ hostname, seed } = {}) {
  const material = `${seed ?? INSTALL_ROOT}|${hostname ?? os.hostname()}`
  return crypto.createHash('sha256').update(material).digest('hex').slice(0, 16)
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

let runtime = {
  endpoint: '',
  version: PLUGIN_VERSION,
  fetchImpl: null,
  logger: null,
  cache: null,
  timer: null,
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
  if (!runtime.endpoint) return { available: false, online: null, installs: null, updatedAt: null, error: 'disabled' }
  const now = Date.now()
  if (!force && runtime.cache && now - runtime.cache.at < STATS_TTL_MS) return runtime.cache.value
  const doFetch = pickFetch(fetchImpl)
  if (!doFetch) return { available: false, online: null, installs: null, updatedAt: null, error: 'no-fetch' }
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
    const installs = num(payload?.installs)
    value = {
      available: online !== null && installs !== null,
      online,
      installs,
      updatedAt: typeof payload?.updatedAt === 'string' ? payload.updatedAt : null,
      error: null,
    }
  } catch (error) {
    value = { available: false, online: null, installs: null, updatedAt: null, error: String((error && error.message) || error) }
  }
  runtime.cache = { at: now, value }
  return value
}

/** One heartbeat; failures are swallowed so the host is never disturbed. */
export async function sendHeartbeat({ fetchImpl, platform } = {}) {
  if (!runtime.endpoint) return { ok: false, reason: 'disabled' }
  const doFetch = pickFetch(fetchImpl)
  if (!doFetch) return { ok: false, reason: 'no-fetch' }
  try {
    const response = await doFetch(`${runtime.endpoint}/api/v1/heartbeat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: installId(),
        version: runtime.version,
        platform: platform || `${process.platform}-${process.arch}`,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return { ok: Boolean(response && response.ok), reason: null }
  } catch (error) {
    return { ok: false, reason: String((error && error.message) || error) }
  }
}

/**
 * Start reporting. The timer is unref'd: a plugin left installed in an idle
 * host must not keep the event loop alive.
 */
export function startCommunity({ config = {}, logger, fetchImpl, version } = {}) {
  runtime.endpoint = enabled(config) ? endpointOf(config) : ''
  runtime.logger = logger || null
  runtime.fetchImpl = typeof fetchImpl === 'function' ? fetchImpl : runtime.fetchImpl
  if (version) runtime.version = version
  runtime.cache = null
  if (!runtime.endpoint) return { started: false, reason: 'disabled' }
  const tick = () => {
    sendHeartbeat().then((result) => {
      if (!result.ok && result.reason) runtime.logger?.info?.(`社区计数心跳跳过：${result.reason}`)
    })
  }
  tick()
  if (runtime.timer) clearInterval(runtime.timer)
  runtime.timer = setInterval(tick, HEARTBEAT_MS)
  if (typeof runtime.timer.unref === 'function') runtime.timer.unref()
  return { started: true, endpoint: runtime.endpoint }
}

export function stopCommunity() {
  if (runtime.timer) clearInterval(runtime.timer)
  runtime.timer = null
  runtime.cache = null
}

/** Test seam: reset module state without leaking a timer between suites. */
export function resetCommunity() {
  stopCommunity()
  runtime = { endpoint: '', version: PLUGIN_VERSION, fetchImpl: null, logger: null, cache: null, timer: null }
}
