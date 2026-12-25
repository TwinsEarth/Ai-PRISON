import { objectParameters, toolResult } from './shared.js'

/** Read-only: print the L0–L5 grading matrix via the bundled CLI. */
export function buildLevelsTool(kit) {
  const { ctx, config, invoke } = kit
  return {
    name: 'ai_prison_levels',
    description:
      'Print the L0–L5 grading matrix of AI Prison: each level code, name, duration class and the capabilities it deprives. Read-only; no ledger is touched.',
    parameters: objectParameters({}),
    output: kit.stringOutput,
    async execute(_args, exec) {
      const outcome = await invoke({ ctx, config, exec, subcommand: 'levels' })
      if (!outcome.ok) return toolResult(outcome.payload)
      return toolResult({ ok: true, command: 'levels', matrix: outcome.payload.stdout })
    },
  }
}
