/**
 * Shared pieces for the ai_prison_* tool definitions.
 *
 * Each tool definition lives in its own module next to this file and returns a
 * plain ToolDefinition from a factory that receives this `kit`. Keeping the
 * kit explicit (instead of closing over installTools' locals) is what makes
 * every tool independently testable without standing up the host ctx.
 */

export const MAX_TEXT = 4_000
export const TAIL_LINES = 60

export function bounded(result, { lines = TAIL_LINES, max = MAX_TEXT } = {}) {
  const text = String(result || '')
  const rows = text.split(/\r?\n/)
  const tail = rows.slice(-lines).join('\n')
  const clipped = rows.length > lines ? `…[前 ${rows.length - lines} 行省略]…\n${tail}` : tail
  return clipped.length > max ? `${clipped.slice(-max)}…[截断]` : clipped
}

export function toolResult(payload) {
  return JSON.stringify(payload, null, 2)
}

/**
 * Wrap per-parameter descriptors in the raw JSON Schema object a plain
 * ToolDefinition.parameters carries to the model API.
 *
 * `ctx.tools.register(definition)` forwards `parameters` untouched; only
 * `defineTool()` compiles the implicit property-map DSL into a schema. A bare
 * map puts property names at the schema root, where `format` is a JSON Schema
 * keyword that must be a string, so the provider rejects the whole tool:
 * `Invalid schema for function 'ai_prison_versions': at '/format': {...} is not
 * of type "string"` (2.0.7).
 */
export function objectParameters(properties = {}) {
  return { type: 'object', properties }
}

export const stringOutput = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: String(value) }],
}

export const dataDirParameter = {
  type: 'string',
  description: 'Durable ledger directory. Default: the plugin config, else <session working directory>/.ai-prison. Must pass the same whitelist as the panel API.',
}

export const confirmParameter = {
  type: 'boolean',
  description: 'Set true to confirm a ledger-writing or ledger-mutating tool. A missing/false value returns confirmation-required and changes nothing.',
}

/** The per-install closure every tool factory receives. */
export function createKit({ ctx, config, allowedDataDir, invoke }) {
  const kit = {
    ctx,
    config,
    allowedDataDir,
    invoke,
    stringOutput,
    dataDirParameter,
    confirmParameter,
    toolResult,
    /** Resolve + whitelist-check `args.data_dir`; returns the guard object. */
    guardDataDir: (args, exec) => allowedDataDir({ ctx, config, exec, requested: args?.data_dir }),
    /** Standard "confirmation-required" payload; `hint` is the tool's own wording. */
    confirmationRequired: (hint) => toolResult({ ok: false, reason: 'confirmation-required', hint }),
  }
  return kit
}

/** The order in which installTools registers the tools. */
export const TOOL_NAMES = [
  'ai_prison_levels',
  'ai_prison_versions',
  'ai_prison_status',
  'ai_prison_watchdog_status',
  'ai_prison_watchdog_bridge',
  'ai_prison_demo',
  'ai_prison_drill',
  'ai_prison_inspect',
  'ai_prison_verify',
  'ai_prison_repair_tail',
]
