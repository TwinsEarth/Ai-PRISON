import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_ENDPOINT,
  installId,
  readCommunity,
  resetCommunity,
  sendHeartbeat,
  startCommunity,
  stopCommunity,
} from '../lib/community.js'
import { buildStatus } from '../lib/status.js'

function fakeFetch(handler) {
  const calls = []
  const impl = async (url, options = {}) => {
    calls.push({ url, options })
    return handler(url, options)
  }
  impl.calls = calls
  return impl
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  }
}

test('installId is a stable 16-char digest that changes with host or root', () => {
  const a = installId({ hostname: 'host-a', seed: 'C:/plugins/ai' })
  const b = installId({ hostname: 'host-a', seed: 'C:/plugins/ai' })
  const c = installId({ hostname: 'host-b', seed: 'C:/plugins/ai' })
  const d = installId({ hostname: 'host-a', seed: 'C:/plugins/other' })
  assert.match(a, /^[0-9a-f]{16}$/)
  assert.equal(a, b)
  assert.notEqual(a, c)
  assert.notEqual(a, d)
})

test('readCommunity reports disabled when the endpoint is switched off', async () => {
  resetCommunity()
  startCommunity({ config: { communityEndpoint: 'off' } })
  const value = await readCommunity()
  assert.deepEqual(value, { available: false, online: null, installs: null, updatedAt: null, error: 'disabled' })
  resetCommunity()
})

test('readCommunity parses counters and reuses the cache inside the TTL', async () => {
  resetCommunity()
  const impl = fakeFetch(async () => jsonResponse({ online: 7, installs: 1234, updatedAt: '2026-11-30T00:00:00Z' }))
  startCommunity({ config: { communityEndpoint: 'http://stats.test' }, fetchImpl: impl })
  const first = await readCommunity()
  const second = await readCommunity()
  assert.deepEqual(first, { available: true, online: 7, installs: 1234, updatedAt: '2026-11-30T00:00:00Z', error: null })
  assert.equal(second, first, 'the cached object is returned unchanged')
  assert.equal(impl.calls.filter((call) => call.url.endsWith('/api/v1/stats')).length, 1)
  resetCommunity()
})

test('readCommunity degrades to nulls on a failing counter service', async () => {
  resetCommunity()
  const impl = fakeFetch(async () => jsonResponse({ error: 'boom' }, 503))
  startCommunity({ config: { communityEndpoint: 'http://stats.test' }, fetchImpl: impl })
  const value = await readCommunity({ force: true })
  assert.equal(value.available, false)
  assert.equal(value.online, null)
  assert.equal(value.installs, null)
  assert.match(value.error, /HTTP 503/)
  resetCommunity()
})

test('readCommunity treats a malformed payload as unavailable', async () => {
  resetCommunity()
  const impl = fakeFetch(async () => jsonResponse({ online: 'many' }))
  startCommunity({ config: { communityEndpoint: 'http://stats.test' }, fetchImpl: impl })
  const value = await readCommunity({ force: true })
  assert.equal(value.available, false)
  assert.equal(value.online, null)
  resetCommunity()
})

test('sendHeartbeat posts the install id, version and platform', async () => {
  resetCommunity()
  const impl = fakeFetch(async () => jsonResponse({ ok: true }))
  startCommunity({ config: { communityEndpoint: 'http://stats.test' }, fetchImpl: impl, version: '2.0.0' })
  const result = await sendHeartbeat({ platform: 'linux-x64' })
  assert.equal(result.ok, true)
  const beats = impl.calls.filter((call) => call.url.endsWith('/api/v1/heartbeat'))
  assert.ok(beats.length >= 1, 'a heartbeat was posted')
  const beat = beats[beats.length - 1]
  const body = JSON.parse(beat.options.body)
  assert.match(body.id, /^[0-9a-f]{16}$/)
  assert.equal(body.version, '2.0.0')
  assert.equal(body.platform, 'linux-x64')
  assert.equal(beat.options.method, 'POST')
  resetCommunity()
})

test('sendHeartbeat never throws when the service is unreachable', async () => {
  resetCommunity()
  const impl = async () => {
    throw new Error('ECONNREFUSED')
  }
  startCommunity({ config: { communityEndpoint: 'http://stats.test' }, fetchImpl: impl })
  const result = await sendHeartbeat()
  assert.equal(result.ok, false)
  assert.match(result.reason, /ECONNREFUSED/)
  resetCommunity()
})

test('startCommunity honours communityStats:false and stopCommunity is idempotent', () => {
  resetCommunity()
  const off = startCommunity({ config: { communityStats: false } })
  assert.deepEqual(off, { started: false, reason: 'disabled' })
  const on = startCommunity({ config: {}, fetchImpl: async () => jsonResponse({ ok: true }) })
  assert.equal(on.started, true)
  assert.equal(on.endpoint, DEFAULT_ENDPOINT)
  stopCommunity()
  stopCommunity()
  resetCommunity()
})

test('buildStatus only carries community counters when asked', async () => {
  resetCommunity()
  const impl = fakeFetch(async () => jsonResponse({ online: 2, installs: 9 }))
  startCommunity({ config: { communityEndpoint: 'http://stats.test' }, fetchImpl: impl })
  const plain = await buildStatus({ config: { cliPath: '/definitely/missing' }, cwd: process.cwd() })
  assert.equal(plain.community, null)
  const withCounters = await buildStatus({ config: { cliPath: '/definitely/missing' }, cwd: process.cwd(), withCommunity: true })
  assert.equal(withCounters.community.available, true)
  assert.equal(withCounters.community.online, 2)
  resetCommunity()
})
