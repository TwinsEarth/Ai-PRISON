import assert from 'node:assert/strict'
import test from 'node:test'
import { buildToolDefinitions } from '../lib/tools.js'
import { createKit, bounded, TOOL_NAMES } from '../lib/tool-definitions/shared.js'
import { versionsFormat } from '../lib/tool-definitions/versions.js'

const exec = { agent: { id: 'agent-1' }, signal: undefined }

/**
 * Drive every tool body through a fake `invoke` so the branches that only
 * matter in the host (CLI outcome shapes, watchdog disabled, reopened ledger,
 * bridge source resolution) are exercised without a bundled CLI.
 */
function makeKit({ invoke, guardOk = true, watchdogSnapshot } = {}) {
  const calls = []
  const kit = createKit({
    ctx: {},
    config: { dataDir: '/ledger' },
    allowedDataDir: ({ requested }) => {
      calls.push({ requested })
      return guardOk
        ? { ok: true, cwd: '/cwd', dataDir: '/ledger' }
        : { ok: false, cwd: '/cwd', payload: { ok: false, reason: 'data-dir-not-allowed' } }
    },
    invoke: async (request) => {
      calls.push({ invoke: request })
      return invoke ? invoke(request) : { ok: true, payload: { stdout: 'ok', stderr: '', exitCode: 0 } }
    },
  })
  kit.__watchdogSnapshot = watchdogSnapshot
  kit.__calls = calls
  return kit
}

function definitionsFrom(kit) {
  return buildToolDefinitions(kit, { watchdogSnapshot: () => kit.__watchdogSnapshot?.() })
}

const byName = (defs) => Object.fromEntries(defs.map((definition) => [definition.name, definition]))

test('every tool is built, in a stable order, with a string output renderer', () => {
  const kit = makeKit()
  const defs = definitionsFrom(kit)
  assert.deepEqual(defs.map((definition) => definition.name), TOOL_NAMES)
  for (const definition of defs) {
    assert.equal(typeof definition.execute, 'function', definition.name)
    assert.equal(typeof definition.description, 'string')
    assert.ok(definition.description.length > 20, `${definition.name} has a real description`)
    assert.deepEqual(definition.output.schema, { type: 'string' }, definition.name)
    const rendered = definition.output.render({}, '{"ok":true}')
    assert.deepEqual(rendered, [{ type: 'text', text: '{"ok":true}' }], definition.name)
  }
})

test('levels passes no args and surfaces the matrix on success, the payload on failure', async () => {
  let next = { ok: true, payload: { stdout: 'L0 … L5' } }
  const kit = makeKit({ invoke: async () => next })
  const levels = byName(definitionsFrom(kit)).ai_prison_levels
  const ok = JSON.parse(await levels.execute({}, exec))
  assert.equal(ok.ok, true)
  assert.equal(ok.command, 'levels')
  assert.equal(ok.matrix, 'L0 … L5')
  assert.equal(kit.__calls[0].invoke.subcommand, 'levels')

  next = { ok: false, payload: { ok: false, reason: 'cli-missing' } }
  const failed = JSON.parse(await levels.execute({}, exec))
  assert.equal(failed.ok, false)
  assert.equal(failed.reason, 'cli-missing')
})

test('versions maps format/from/to/audience onto CLI flags and drops empty values', async () => {
  const kit = makeKit()
  const versions = byName(definitionsFrom(kit)).ai_prison_versions
  await versions.execute({ format: 'json', from: ' 1.9.2 ', to: '', audience: 'dev' }, exec)
  const call = kit.__calls[0].invoke
  assert.equal(call.subcommand, 'versions')
  assert.deepEqual(call.args, ['--format', 'json', '--from', '1.9.2', '--audience', 'dev'])
  // format defaults to text
  assert.equal(versionsFormat({}), 'text')
  assert.equal(versionsFormat({ format: '' }), 'text')
  assert.equal(versionsFormat({ format: 'markdown' }), 'markdown')
})

test('status whitelists data_dir first, then builds the same view as the panel', async () => {
  const kit = makeKit({ guardOk: false })
  const status = byName(definitionsFrom(kit)).ai_prison_status
  const refused = JSON.parse(await status.execute({ data_dir: '/etc' }, exec))
  assert.equal(refused.reason, 'data-dir-not-allowed')
  assert.equal(kit.__calls[0].requested, '/etc')
})

test('watchdog_status reports a disabled watchdog and formats an enabled one', async () => {
  const disabled = makeKit({ watchdogSnapshot: () => ({ ok: false }) })
  const statusTool = byName(definitionsFrom(disabled)).ai_prison_watchdog_status
  const off = JSON.parse(await statusTool.execute({}, exec))
  assert.equal(off.ok, false)
  assert.equal(off.mode, 'disabled')
  assert.match(off.hint, /ai-prison-watchdog/)

  // Enabled: feed a snapshot with raw byte counts and check they get formatted.
  const enabled = makeKit({
    watchdogSnapshot: () => ({
      ok: true,
      enforce: true,
      heap: { heapUsed: 3 * 1024 ** 3, heapTotal: 4 * 1024 ** 3, heapLimit: 6 * 1024 ** 3, rss: 2 * 1024 ** 3 },
      thresholds: { totalWarn: 3 * 1024 ** 3, totalPause: 3.9 * 1024 ** 3, totalBlock: 5 * 1024 ** 3, singleWarn: 1 * 1024 ** 3, singleBlock: 2 * 1024 ** 3, opWarn: 0.5 * 1024 ** 3, opBlock: 1 * 1024 ** 3 },
      baseline: { at: '2026-01-01T00:00:00.000Z' },
      topFive: [{ target: '@x/a' }],
    }),
  })
  const on = JSON.parse(await byName(definitionsFrom(enabled)).ai_prison_watchdog_status.execute({}, exec))
  assert.equal(on.ok, true)
  assert.equal(on.enforce, true)
  assert.equal(on.heap.heapUsedBytes, 3 * 1024 ** 3)
  assert.equal(on.thresholds.totalWarn, '3.00 GB')
  assert.equal(on.baselineAt, '2026-01-01T00:00:00.000Z')
  assert.match(on.note, /enforce 模式/)
})

test('watchdog_bridge requires confirm, resolves source from the snapshot, and runs ingest+metrics', async () => {
  const kit = makeKit({ watchdogSnapshot: () => ({ ok: true, dataDir: '/wd' }) })
  const bridge = byName(definitionsFrom(kit)).ai_prison_watchdog_bridge
  const refused = JSON.parse(await bridge.execute({ data_dir: '/ledger' }, exec))
  assert.equal(refused.reason, 'confirmation-required')

  const explicit = JSON.parse(await bridge.execute({ data_dir: '/ledger', confirm: true, source: '/tmp/inc.jsonl' }, exec))
  assert.equal(explicit.ok, true)
  assert.equal(explicit.source, '/tmp/inc.jsonl')
  const subs = kit.__calls.filter((call) => call.invoke).map((call) => call.invoke.subcommand)
  assert.deepEqual(subs, ['ingest-watchdog', 'metrics'])

  // No source + watchdog unavailable -> explicit error, no CLI call.
  const off = makeKit({ watchdogSnapshot: () => ({ ok: false }) })
  const offBridge = byName(definitionsFrom(off)).ai_prison_watchdog_bridge
  const unavailable = JSON.parse(await offBridge.execute({ confirm: true }, exec))
  assert.equal(unavailable.reason, 'watchdog-unavailable')
  assert.equal(off.__calls.filter((call) => call.invoke).length, 0)

  // Ingest failure is reported with its payload and skips metrics.
  let n = 0
  const failing = makeKit({ invoke: async () => (++n === 1 ? { ok: false, payload: { exitCode: 1 } } : { ok: true, payload: {} }) })
  const fBridge = byName(definitionsFrom(failing)).ai_prison_watchdog_bridge
  const ingestFailed = JSON.parse(await fBridge.execute({ confirm: true, source: '/s' }, exec))
  assert.equal(ingestFailed.ok, false)
  assert.equal(ingestFailed.ingest.exitCode, 1)
  assert.equal(failing.__calls.filter((call) => call.invoke).length, 1, 'metrics is not run after a failed ingest')
})

test('demo and drill add a reopen hint when the CLI reports a non-empty ledger', async () => {
  // Shape mirrors the real invoke(): `ok` is echoed inside the payload.
  const reopened = { ok: false, payload: { ok: false, stdout: '', stderr: 'error: reopened ledger: seed allocate rejected' } }
  const kit = makeKit({ invoke: async () => reopened })
  const defs = byName(definitionsFrom(kit))
  const demo = JSON.parse(await defs.ai_prison_demo.execute({ confirm: true }, exec))
  assert.equal(demo.ok, false)
  assert.match(demo.hint, /demo 只能从空账本开始/)
  const drill = JSON.parse(await defs.ai_prison_drill.execute({ confirm: true }, exec))
  assert.match(drill.hint, /移入 \.trash/)

  // An unrelated failure gets no hint.
  const other = makeKit({ invoke: async () => ({ ok: false, payload: { stdout: '', stderr: 'disk full' } }) })
  const odefs = byName(definitionsFrom(other))
  assert.equal(JSON.parse(await odefs.ai_prison_demo.execute({ confirm: true }, exec)).hint, undefined)
  assert.equal(JSON.parse(await odefs.ai_prison_drill.execute({ confirm: true }, exec)).hint, undefined)
})

test('inspect and verify pass data_dir through the whitelist inside invoke and echo the payload', async () => {
  const kit = makeKit({ invoke: async () => ({ ok: true, payload: { stdout: 'INTEGRITY OK records=7', exitCode: 0 } }) })
  const defs = byName(definitionsFrom(kit))
  const verify = JSON.parse(await defs.ai_prison_verify.execute({ data_dir: '/ledger' }, exec))
  assert.equal(verify.stdout, 'INTEGRITY OK records=7')
  assert.equal(kit.__calls[0].invoke.subcommand, 'verify')
  assert.equal(kit.__calls[0].invoke.dataDir, '/ledger')
  const inspect = JSON.parse(await defs.ai_prison_inspect.execute({ data_dir: '/ledger' }, exec))
  assert.equal(inspect.exitCode, 0)
})

test('repair_tail refuses without confirm even when data_dir is allowed', async () => {
  const kit = makeKit()
  const repair = byName(definitionsFrom(kit)).ai_prison_repair_tail
  const refused = JSON.parse(await repair.execute({ data_dir: '/ledger' }, exec))
  assert.equal(refused.reason, 'confirmation-required')
  assert.match(refused.hint, /请先 verify/)
  assert.equal(kit.__calls.filter((call) => call.invoke).length, 0)
})

test('bounded keeps the tail and clips oversized output', () => {
  const lines = Array.from({ length: 100 }, (_, index) => `row ${index}`)
  const tail = bounded(lines.join('\n'))
  assert.match(tail, /^…\[前 40 行省略\]…\nrow 40\n/)
  assert.ok(tail.endsWith('row 99'))
  const big = bounded('x'.repeat(5000))
  assert.equal(big.length, 4000 + '…[截断]'.length)
  assert.ok(big.endsWith('…[截断]'))
})
