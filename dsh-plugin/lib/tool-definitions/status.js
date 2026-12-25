import { buildStatus, statusSummary } from '../status.js'
import { objectParameters, toolResult } from './shared.js'

/** Read-only: resolved CLI + matrix + ledger integrity, same data as the panel. */
export function buildStatusTool(kit) {
  const { ctx, config, guardDataDir } = kit
  return {
    name: 'ai_prison_status',
    description:
      'Read-only snapshot of AI Prison in this workspace: resolved CLI (path, source, version), the L0–L5 matrix, and the durable ledger directory with its audit-chain integrity and record count. The panel shows the same data.',
    parameters: objectParameters({
      data_dir: kit.dataDirParameter,
    }),
    output: kit.stringOutput,
    async execute(args, exec) {
      const guard = guardDataDir(args, exec)
      if (!guard.ok) return toolResult(guard.payload)
      const status = await buildStatus({ config: { ...config, dataDir: guard.dataDir }, cwd: guard.cwd, root: undefined })
      return toolResult({ ok: true, summary: statusSummary(status), status })
    },
  }
}
