import path from 'node:path'
import { objectParameters, toolResult } from './shared.js'

/** Mutating: ingest new watchdog incidents into the ledger (confirm: true). */
export function buildWatchdogBridgeTool(kit, { watchdogSnapshot }) {
  const { ctx, config, invoke, guardDataDir } = kit
  return {
    name: 'ai_prison_watchdog_bridge',
    description:
      'Bridge the watchdog into the governance ledger: incrementally ingest new watchdog incidents (incidents.jsonl) as hash-chained watchdog.incident records, then return the merged metrics view (ledger records, hot window, kind counts, watchdog offset and pending bytes). Mutating: writes to the ledger; requires confirm: true. Idempotent: the byte offset is persisted atomically, so re-running ingests only new lines.',
    parameters: objectParameters({
      data_dir: kit.dataDirParameter,
      source: {
        type: 'string',
        description: 'Path to the watchdog incidents.jsonl. Default: the watchdog data directory resolved from the current snapshot.',
      },
      confirm: kit.confirmParameter,
    }),
    output: kit.stringOutput,
    async execute(args, exec) {
      const guard = guardDataDir(args, exec)
      if (!guard.ok) return toolResult(guard.payload)
      if (args?.confirm !== true) {
        return kit.confirmationRequired('ai_prison_watchdog_bridge 会向账本追加 watchdog.incident 记录；请显式传 confirm: true。')
      }
      let source = typeof args?.source === 'string' && args.source ? args.source : ''
      if (!source) {
        const snapshot = watchdogSnapshot()
        if (!snapshot.ok || !snapshot.dataDir) {
          return toolResult({
            ok: false,
            reason: 'watchdog-unavailable',
            hint: '未启用 watchdog 且未显式给 source：请启用 ai-prison-watchdog，或传 source=<incidents.jsonl 路径>。',
          })
        }
        source = path.join(snapshot.dataDir, 'incidents.jsonl')
      }
      const ingest = await invoke({
        ctx,
        config,
        exec,
        subcommand: 'ingest-watchdog',
        args: ['--source', source],
        dataDir: guard.dataDir,
      })
      if (!ingest.ok) return toolResult({ ok: false, source, ingest: ingest.payload })
      const metrics = await invoke({
        ctx,
        config,
        exec,
        subcommand: 'metrics',
        args: ['--source', source],
        dataDir: guard.dataDir,
      })
      return toolResult({
        ok: metrics.ok,
        source,
        dataDir: guard.dataDir,
        ingest: ingest.payload,
        metrics: metrics.payload,
      })
    },
  }
}
