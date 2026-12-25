import { objectParameters, toolResult } from './shared.js'

/** Mutating: end-to-end governance demo into the ledger (confirm: true). */
export function buildDemoTool(kit) {
  const { ctx, config, invoke, guardDataDir } = kit
  return {
    name: 'ai_prison_demo',
    description:
      'Run the end-to-end governance demo (detect → seven-stage adjudication → layered enforcement → audit → appeal/rehabilitation → recovery) and persist its records into the ledger. Writes to the ledger directory; the demo is entirely in-memory simulation, not real isolation or capability removal.',
    parameters: objectParameters({
      data_dir: kit.dataDirParameter,
      confirm: kit.confirmParameter,
    }),
    output: kit.stringOutput,
    async execute(args, exec) {
      const guard = guardDataDir(args, exec)
      if (!guard.ok) return toolResult(guard.payload)
      if (args?.confirm !== true) {
        return kit.confirmationRequired('ai_prison_demo 会写入账本；请显式传 confirm: true。')
      }
      const outcome = await invoke({ ctx, config, exec, subcommand: 'demo', dataDir: args?.data_dir })
      if (!outcome.ok) {
        const text = `${outcome.payload.stdout || ''}\n${outcome.payload.stderr || ''}`
        if (/reopened ledger/i.test(text)) {
          outcome.payload.hint =
            '账本非空：demo 只能从空账本开始（CLI 会重放旧账本并拒绝重新分配已吊销的凭据）。可改用 ai_prison_drill，或把该数据目录下的 seg-*.log 移入 .trash 后重试。'
        }
      }
      return toolResult(outcome.payload)
    },
  }
}
