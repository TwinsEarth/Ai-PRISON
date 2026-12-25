import { objectParameters, toolResult } from './shared.js'

/** Read-only: version visibility matrix via the bundled CLI. */
export function buildVersionsTool(kit) {
  const { ctx, config, invoke } = kit
  return {
    name: 'ai_prison_versions',
    description:
      'Version visibility for AI Prison: what every release changed and which audience can perceive it (user, ops, dev). Read-only and offline — the release history is compiled into the CLI, so no ledger, data directory or network is touched. Use format=markdown for a report, format=json for exact numbers, and from/to/audience to narrow the matrix.',
    parameters: objectParameters({
      format: {
        type: 'string',
        enum: ['text', 'json', 'markdown'],
        description: 'text (default) prints the version × audience matrix; json returns the same numbers; markdown is report-ready.',
      },
      from: {
        type: 'string',
        description: 'Oldest release to include, e.g. 1.9.2. Default: the whole compiled range.',
      },
      to: {
        type: 'string',
        description: 'Newest release to include, e.g. 2.0.2. Default: the current release.',
      },
      audience: {
        type: 'string',
        enum: ['all', 'user', 'ops', 'dev'],
        description: 'Only report changes visible to this audience. Default: all.',
      },
    }),
    output: kit.stringOutput,
    async execute(args, exec) {
      const cliArgs = ['--format', versionsFormat(args)]
      for (const [key, flag] of [
        ['from', '--from'],
        ['to', '--to'],
        ['audience', '--audience'],
      ]) {
        const value = typeof args?.[key] === 'string' ? args[key].trim() : ''
        if (value) cliArgs.push(flag, value)
      }
      const format = cliArgs[1]
      const outcome = await invoke({ ctx, config, exec, subcommand: 'versions', args: cliArgs })
      if (!outcome.ok) return toolResult(outcome.payload)
      return toolResult({ ok: true, command: 'versions', format, report: outcome.payload.stdout })
    },
  }
}

/** `text` unless the caller passed a non-empty string format. */
export function versionsFormat(args) {
  return typeof args?.format === 'string' && args.format ? args.format : 'text'
}
