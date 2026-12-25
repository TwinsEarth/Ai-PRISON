import { objectParameters, toolResult } from './shared.js'

/** Mutating: v1.0.0 recovery drill into the ledger (confirm: true). */
export function buildDrillTool(kit) {
  const { ctx, config, invoke, guardDataDir } = kit
  return {
    name: 'ai_prison_drill',
    description:
      'Run the v1.0.0 recovery drill: walk the reversibility matrix and report PASS/FAIL per assertion plus the overall verdict. Persists drill events into the ledger; all backends stay simulated.',
    parameters: objectParameters({
      data_dir: kit.dataDirParameter,
      confirm: kit.confirmParameter,
    }),
    output: kit.stringOutput,
    async execute(args, exec) {
      const guard = guardDataDir(args, exec)
      if (!guard.ok) return toolResult(guard.payload)
      if (args?.confirm !== true) {
        return kit.confirmationRequired('ai_prison_drill 会写入账本；请显式传 confirm: true。')
      }
      const outcome = await invoke({ ctx, config, exec, subcommand: 'drill', dataDir: args?.data_dir })
      if (!outcome.ok) {
        const text = `${outcome.payload.stdout || ''}\n${outcome.payload.stderr || ''}`
        if (/reopened ledger|seed allocate/i.test(text)) {
          outcome.payload.hint =
            '账本已被此前的演练写入：再次演练会重放旧事件并拒绝重新分配已吊销的凭据。请把该数据目录下的 seg-*.log 移入 .trash（或换一个空 data_dir）后重试；面板的「运行演练」会自动先移入 .trash。'
        }
      }
      return toolResult(outcome.payload)
    },
  }
}
