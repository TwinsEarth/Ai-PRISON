import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createEnforcement, PENDING_BOOT_TTL_MS } from '../lib/watchdog-enforcement.js'
import { resetWatchdogState, watchdogState } from '../lib/watchdog-state.js'

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/**
 * pending-boot.json used to be write-only: six producers wrote it, nothing
 * read it, and a live plan could sit on disk for days contradicting itself
 * (the crash path snapshot `keep` BEFORE disabling, so the target landed in
 * both lists). These tests pin the boot-time consumer and the normalisation.
 */

function makeEnforcement({ exemptions = [] } = {}) {
  resetWatchdogState()
  const dir = fs.mkdtempSync(path.join(pluginRoot, '.tmp-pendingboot-'))
  const incidents = []
  const enforcement = createEnforcement({
    watchdogState,
    refs: { manager: null },
    dataDir: dir,
    journalDir: path.join(dir, 'journal'),
    exemptions: new Set(exemptions),
    appendIncident: (incident) => incidents.push(incident),
    persist: () => {},
  })
  return { dir, incidents, enforcement }
}

function writePlan(dir, plan) {
  fs.writeFileSync(path.join(dir, 'pending-boot.json'), JSON.stringify(plan) + '\n')
}

test('writePendingBoot keeps disable and keep disjoint', () => {
  const { dir, enforcement } = makeEnforcement()
  try {
    enforcement.writePendingBoot({
      level: 'L3',
      reason: 'crash',
      disable: ['@x/target', '@x/other', '@x/target'],
      keep: ['@x/target', '@deepseek-ai/dsh-base', '@x/other', '', null],
    })
    const plan = JSON.parse(fs.readFileSync(path.join(dir, 'pending-boot.json'), 'utf8'))
    assert.deepEqual(plan.disable, ['@x/target', '@x/other'])
    assert.deepEqual(plan.keep, ['@deepseek-ai/dsh-base'])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('writePendingBoot never downgrades a higher-level plan', () => {
  const { dir, enforcement } = makeEnforcement()
  try {
    enforcement.writePendingBoot({ level: 'L3', reason: 'crash', disable: ['@x/a'], keep: [] })
    enforcement.writePendingBoot({ level: 'L1', reason: 'memory', disable: ['@x/b'], keep: [] })
    const plan = JSON.parse(fs.readFileSync(path.join(dir, 'pending-boot.json'), 'utf8'))
    assert.equal(plan.level, 'L3')
    assert.deepEqual(plan.disable, ['@x/a'])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('consumePendingBoot applies a fresh plan to the quarantine registry', () => {
  const { dir, incidents, enforcement } = makeEnforcement({ exemptions: ['@x/exempt'] })
  try {
    writePlan(dir, {
      writtenAt: new Date(Date.now() - 60_000).toISOString(),
      level: 'L2',
      reason: 'crash',
      disable: ['@x/fresh', '@x/exempt', '@x/fresh'],
      keep: ['@deepseek-ai/dsh-base'],
    })
    const result = enforcement.consumePendingBoot()
    assert.equal(result.expired, false)
    assert.deepEqual(result.consumed, ['@x/fresh'], 'exempt targets and duplicates are skipped')
    assert.ok(watchdogState.quarantine.has('@x/fresh'))
    assert.equal(watchdogState.quarantine.get('@x/fresh').reason, 'crash')
    assert.equal(watchdogState.quarantine.get('@x/fresh').release, 'manual')
    assert.ok(!watchdogState.quarantine.has('@x/exempt'))
    assert.ok(incidents.some((incident) => incident.kind === 'pending-boot-consumed'))
    // The plan stays on disk so reapplyQuarantine (called right after) can run,
    // and the panel can still show it.
    assert.ok(fs.existsSync(path.join(dir, 'pending-boot.json')))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('consumePendingBoot archives a stale plan instead of applying it', () => {
  const { dir, incidents, enforcement } = makeEnforcement()
  try {
    writePlan(dir, {
      writtenAt: new Date(Date.now() - PENDING_BOOT_TTL_MS - 60_000).toISOString(),
      level: 'L3',
      reason: 'crash',
      disable: ['@x/stale'],
      keep: [],
    })
    const result = enforcement.consumePendingBoot()
    assert.equal(result.expired, true)
    assert.deepEqual(result.consumed, [])
    assert.ok(!watchdogState.quarantine.has('@x/stale'), 'a stale plan must not quarantine anything')
    assert.ok(!fs.existsSync(path.join(dir, 'pending-boot.json')), 'stale plan is removed from the live path')
    assert.ok(fs.existsSync(path.join(dir, 'pending-boot.expired.json')), 'stale plan is archived, not deleted')
    assert.ok(incidents.some((incident) => incident.kind === 'pending-boot-expired'))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('consumePendingBoot treats a plan with an unparsable writtenAt as stale', () => {
  const { dir, enforcement } = makeEnforcement()
  try {
    writePlan(dir, { writtenAt: 'not-a-date', level: 'L1', reason: 'crash', disable: ['@x/bad'], keep: [] })
    const result = enforcement.consumePendingBoot()
    assert.equal(result.expired, true)
    assert.ok(!watchdogState.quarantine.has('@x/bad'))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('consumePendingBoot is a no-op when there is no plan', () => {
  const { dir, incidents, enforcement } = makeEnforcement()
  try {
    const result = enforcement.consumePendingBoot()
    assert.deepEqual(result, { consumed: [], expired: false })
    assert.equal(incidents.length, 0)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('consumePendingBoot does not override an existing quarantine entry', () => {
  const { dir, enforcement } = makeEnforcement()
  try {
    watchdogState.quarantine.set('@x/already', { reason: 'memory', level: 'L2', at: new Date().toISOString(), release: 'manual', evidence: 'earlier' })
    writePlan(dir, {
      writtenAt: new Date().toISOString(),
      level: 'L1',
      reason: 'crash',
      disable: ['@x/already'],
      keep: [],
    })
    const result = enforcement.consumePendingBoot()
    assert.deepEqual(result.consumed, [])
    assert.equal(watchdogState.quarantine.get('@x/already').reason, 'memory')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
