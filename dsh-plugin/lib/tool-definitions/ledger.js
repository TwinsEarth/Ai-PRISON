import { objectParameters, toolResult } from './shared.js'

/** Read-only: replay the ledger. */
export function buildInspectTool(kit) {
  const { ctx, config, invoke } = kit
  return {
    name: 'ai_prison_inspect',
    description:
      'Read-only replay of the ledger: hash chain, agents, sentences, revocations, execution receipts and sealed snapshots. Changes nothing on disk.',
    parameters: objectParameters({
      data_dir: kit.dataDirParameter,
    }),
    output: kit.stringOutput,
    async execute(args, exec) {
      const outcome = await invoke({ ctx, config, exec, subcommand: 'inspect', dataDir: args?.data_dir })
      return toolResult(outcome.payload)
    },
  }
}

/** Read-only: integrity-check the ledger. */
export function buildVerifyTool(kit) {
  const { ctx, config, invoke } = kit
  return {
    name: 'ai_prison_verify',
    description:
      'Integrity-check the ledger: verify every per-record hash link, print INTEGRITY OK with the record count and exit 0, or locate the tamper/torn tail and exit 1. Read-only.',
    parameters: objectParameters({
      data_dir: kit.dataDirParameter,
    }),
    output: kit.stringOutput,
    async execute(args, exec) {
      const outcome = await invoke({ ctx, config, exec, subcommand: 'verify', dataDir: args?.data_dir })
      return toolResult(outcome.payload)
    },
  }
}

/** Mutating: remove only a genuine torn tail (confirm: true). */
export function buildRepairTailTool(kit) {
  const { ctx, config, invoke, guardDataDir } = kit
  return {
    name: 'ai_prison_repair_tail',
    description:
      'Remove only a genuine torn (incomplete) tail line from the ledger and refuse hard tampering. Mutating: it truncates the damaged tail so later appends stay replayable. Run ai_prison_verify first and inspect the reported reason.',
    parameters: objectParameters({
      data_dir: kit.dataDirParameter,
      confirm: kit.confirmParameter,
    }),
    output: kit.stringOutput,
    async execute(args, exec) {
      const guard = guardDataDir(args, exec)
      if (!guard.ok) return toolResult(guard.payload)
      if (args?.confirm !== true) {
        return kit.confirmationRequired('ai_prison_repair_tail 会截断账本尾部；请先 verify，再显式传 confirm: true。')
      }
      const outcome = await invoke({ ctx, config, exec, subcommand: 'repair-tail', dataDir: args?.data_dir })
      return toolResult(outcome.payload)
    },
  }
}
