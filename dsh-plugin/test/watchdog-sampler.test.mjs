import assert from 'node:assert/strict'
import test from 'node:test'
import { createSampler } from '../lib/watchdog-sampler.js'
import { resetWatchdogState, watchdogState, MAX_SAMPLES } from '../lib/watchdog-state.js'
import { GB, MB, FREEZE_MARGIN, thresholdsFor } from '../lib/watchdog-policy.js'

/**
 * The sampler's waterline transitions were previously unreachable from tests
 * because v8.getHeapStatistics()/process.memoryUsage() were hard-coded: a test
 * process never sits at 3.9 GB, so only the `ok` path ever ran (branch coverage
 * 13.64%). `readHeap` injection lets us walk the whole ladder deterministically.
 */

const LIMIT = 6 * GB
const T = thresholdsFor(LIMIT)

function makeSampler({ readings, hooks = {} } = {}) {
  resetWatchdogState()
  let cursor = 0
  const incidents = []
  const persists = []
  const warns = []
  let after = 0
  const sampler = createSampler({
    watchdogState,
    persist: (flush) => persists.push(flush),
    appendIncident: (incident) => {
      incidents.push(incident)
      return incident
    },
    log: { warn: (message) => warns.push(message) },
    onAfterSample: () => {
      after += 1
    },
    ...hooks,
    readHeap: Array.isArray(readings)
      ? () => {
          const used = readings[Math.min(cursor, readings.length - 1)]
          cursor += 1
          return { heap: { heap_size_limit: LIMIT, used_heap_size: used, total_heap_size: used + 64 * MB }, usage: { heapUsed: used, heapTotal: used + 64 * MB, external: 8 * MB, rss: used + 200 * MB } }
        }
      : readings,
  })
  return { sampler, incidents, persists, warns, afterCount: () => after }
}

test('a healthy heap records a sample, sets thresholds and clears any pause/frost state', () => {
  const { sampler, incidents, afterCount } = makeSampler({ readings: [0.5 * GB] })
  watchdogState.pausedAt = 'earlier'
  watchdogState.frozenAt = 'earlier'
  watchdogState.graceUntil = 123
  sampler.sample()
  assert.equal(watchdogState.waterline, 'ok')
  assert.equal(watchdogState.thresholds.totalWarn, T.totalWarn)
  assert.equal(watchdogState.latest.heapUsed, 0.5 * GB)
  assert.equal(watchdogState.latest.heapLimit, LIMIT)
  assert.equal(watchdogState.strongWarn, false)
  assert.equal(watchdogState.pausedAt, null)
  assert.equal(watchdogState.frozenAt, null)
  assert.equal(watchdogState.graceUntil, null)
  assert.equal(incidents.length, 0, 'ok emits nothing')
  assert.equal(afterCount(), 1, 'onAfterSample runs after every sample')
})

test('ok -> warn emits one waterline incident and strongWarn follows opWarn', () => {
  // Below opWarn (4 GB) but above totalWarn (3 GB): warn, not strong.
  const { sampler, incidents } = makeSampler({ readings: [T.totalWarn + 10 * MB] })
  sampler.sample()
  assert.equal(watchdogState.waterline, 'warn')
  assert.equal(watchdogState.strongWarn, false)
  assert.equal(incidents.length, 1)
  assert.equal(incidents[0].kind, 'waterline')
  assert.match(incidents[0].detail, /≥ warn/)
  // A second warn sample does NOT re-emit (previous is already warn).
  sampler.sample()
  assert.equal(incidents.length, 1, 'warn is emitted on the ok->warn edge only')
})

test('warn -> pause freezes the timestamp once and persists; strong-warn fires above opWarn', () => {
  const used = T.opWarn + 10 * MB // above opWarn and above pause
  const { sampler, incidents, persists, warns } = makeSampler({ readings: [used, used] })
  sampler.sample()
  assert.equal(watchdogState.waterline, 'pause')
  assert.equal(watchdogState.strongWarn, true)
  assert.equal(watchdogState.pausedAt, watchdogState.latest.t)
  assert.equal(watchdogState.frozenAt, null, 'frost state is cleared at warn/pause')
  const kinds = incidents.map((incident) => incident.kind)
  assert.ok(kinds.includes('pause'), 'pause incident')
  assert.ok(kinds.includes('strong-warn'), 'strong-warn incident above opWarn')
  assert.ok(persists.includes(true), 'pause persists')
  // Second sample at the same level: no duplicate pause incident.
  sampler.sample()
  assert.equal(incidents.filter((incident) => incident.kind === 'pause').length, 1)
})

test('pause -> frost emits the freeze incident with its remediation, warns the log and persists once', () => {
  const used = T.totalBlock + FREEZE_MARGIN + 10 * MB
  const { sampler, incidents, persists, warns } = makeSampler({ readings: [used, used] })
  sampler.sample()
  assert.equal(watchdogState.waterline, 'frost')
  assert.equal(watchdogState.frozenAt, watchdogState.latest.t)
  const freeze = incidents.filter((incident) => incident.kind === 'freeze')
  assert.equal(freeze.length, 1)
  assert.equal(freeze[0].level, 'frost')
  assert.ok(freeze[0].remediation && freeze[0].remediation.impact, 'freeze carries a remediation entry')
  assert.match(freeze[0].detail, /冻结插件操作/)
  assert.equal(warns.length, 1)
  assert.match(warns[0], /\[ai-prison-watchdog\]/)
  assert.ok(persists.includes(true))
  sampler.sample()
  assert.equal(incidents.filter((incident) => incident.kind === 'freeze').length, 1, 'freeze fires once per frost episode')
})

test('frost -> ok recovers and clears pausedAt/frozenAt/graceUntil', () => {
  const hot = T.totalBlock + FREEZE_MARGIN + 10 * MB
  const { sampler } = makeSampler({ readings: [hot, 0.2 * GB] })
  sampler.sample()
  assert.equal(watchdogState.waterline, 'frost')
  sampler.sample()
  assert.equal(watchdogState.waterline, 'ok')
  assert.equal(watchdogState.pausedAt, null)
  assert.equal(watchdogState.frozenAt, null)
  assert.equal(watchdogState.graceUntil, null)
})

test('a throwing readHeap falls back to zeroed heap stats and still samples', () => {
  const { sampler } = makeSampler({
    readings: () => {
      throw new Error('v8 unavailable')
    },
  })
  sampler.sample()
  assert.equal(watchdogState.waterline, 'ok')
  assert.equal(watchdogState.latest.heapUsed, 0)
  assert.equal(watchdogState.latest.heapLimit, 4 * GB, 'default limit when v8 reports nothing')
  assert.equal(watchdogState.samples.length, 1)
})

test('samples are capped at MAX_SAMPLES keeping the newest', () => {
  const { sampler } = makeSampler({ readings: [0.1 * GB] })
  const extra = 5
  for (let index = 0; index < MAX_SAMPLES + extra; index += 1) sampler.sample()
  assert.equal(watchdogState.samples.length, MAX_SAMPLES)
  // The newest record is the last one taken.
  assert.equal(watchdogState.samples.at(-1).t, watchdogState.latest.t)
})

test('heapUsed prefers process.memoryUsage but falls back to v8 used_heap_size when it is zero', () => {
  resetWatchdogState()
  let reading = { heap: { heap_size_limit: LIMIT, used_heap_size: T.totalWarn + 10 * MB, total_heap_size: 0 }, usage: { heapUsed: 0, heapTotal: 0, external: 0, rss: 0 } }
  const sampler = createSampler({ watchdogState, persist() {}, appendIncident() {}, log: { warn() {} }, readHeap: () => reading })
  sampler.sample()
  assert.equal(watchdogState.latest.heapUsed, T.totalWarn + 10 * MB, 'fell back to v8 used_heap_size')
  assert.equal(watchdogState.waterline, 'warn')
  // heap_size_limit <= 0 falls back to the 4 GB default for thresholds.
  reading = { heap: { heap_size_limit: 0, used_heap_size: 1, total_heap_size: 0 }, usage: { heapUsed: 1, heapTotal: 1, external: 0, rss: 1 } }
  sampler.sample()
  assert.equal(watchdogState.latest.heapLimit, 4 * GB)
  assert.equal(watchdogState.latest.heapTotal, 1)
})
