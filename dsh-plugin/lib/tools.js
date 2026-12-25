import { resolveCli, runCli } from './cli.js'
import { loadDefineTool } from './harness.js'
import { watchdogSnapshot } from './watchdog-runtime.js'
import { resolveAllowedDataDir } from './api.js'
import { bounded, createKit } from './tool-definitions/shared.js'
import { buildLevelsTool } from './tool-definitions/levels.js'
import { buildVersionsTool } from './tool-definitions/versions.js'
import { buildStatusTool } from './tool-definitions/status.js'
import { buildWatchdogStatusTool } from './tool-definitions/watchdog-status.js'
import { buildWatchdogBridgeTool } from './tool-definitions/watchdog-bridge.js'
import { buildDemoTool } from './tool-definitions/demo.js'
import { buildDrillTool } from './tool-definitions/drill.js'
import { buildInspectTool, buildVerifyTool, buildRepairTailTool } from './tool-definitions/ledger.js'
/**
 * The session a tool call belongs to. `workingDirectory.get` expects a Session,
 * not an Agent, so take the Agent's own Session when dsh exposes one (0.3.x and
 * later) and fall back to looking the Agent up in the Session store (0.2.x).
 */
export function resolveToolCwd(ctx, exec) {
  const get = (key) => (ctx && typeof ctx.get === 'function' ? ctx.get(key) : undefined)
  try {
    const sessions = get('sessions')
    const workingDirectory = get('workingDirectory')
    const agent = exec && exec.agent
    let session = agent && agent.session ? agent.session : undefined
    if (!session && sessions && typeof sessions.get === 'function' && agent && agent.id) {
      session = sessions.get(agent.id)
    }
    if (session && workingDirectory && typeof workingDirectory.get === 'function') {
      try {
        const dir = workingDirectory.get(session)
        if (typeof dir === 'string' && dir) return dir
      } catch {
        // Fall through to the session's original directory.
      }
    }
    const headerCwd = session && session.header ? session.header.cwd : undefined
    if (typeof headerCwd === 'string' && headerCwd) return headerCwd
    if (workingDirectory && typeof workingDirectory.defaultDirectory === 'string' && workingDirectory.defaultDirectory) {
      return workingDirectory.defaultDirectory
    }
  } catch {
    // A profile without sessions or workingDirectory runs the CLI in the host cwd.
  }
  return process.cwd()
}

const cwdOf = (ctx, exec) => resolveToolCwd(ctx, exec)

/** Same whitelist as the HTTP routes: config dataDir or <cwd>/.ai-prison only. */
function allowedDataDir({ ctx, config, exec, requested }) {
  const cwd = cwdOf(ctx, exec)
  const allowed = resolveAllowedDataDir({ requested: requested || undefined, config, cwd })
  if (!allowed.ok) {
    return {
      ok: false,
      cwd,
      payload: {
        ok: false,
        reason: 'data-dir-not-allowed',
        error: allowed.error,
        dataDir: allowed.dir || null,
        allowed: allowed.allowed,
        hint: 'data_dir 只能是插件配置的账本目录，或当前工作目录下的 .ai-prison。',
      },
    }
  }
  return { ok: true, cwd, dataDir: allowed.dir }
}

function parametersOf(config) {
  const timeout = Number(config && config.timeoutMs) > 0 ? Number(config.timeoutMs) : 120_000
  return timeout
}

/**
 * Build the argument vector for one CLI invocation. `--data-dir` is accepted
 * before the subcommand, which is the CLI's documented global flag position.
 */
async function invoke({ ctx, config, exec, subcommand, args = [], dataDir: explicitDataDir, timeoutMs }) {
  // Validate the requested ledger directory BEFORE resolving the CLI. The
  // whitelist is an authorization check, not an availability probe: a caller
  // that asks for an out-of-whitelist path must always get
  // `data-dir-not-allowed`, even when no bundled CLI is installed (otherwise
  // the guard silently degrades into `cli-missing` and the agent cannot tell a
  // permission refusal from a missing dependency).
  const guard = allowedDataDir({ ctx, config, exec, requested: explicitDataDir })
  if (!guard.ok) return { payload: guard.payload, ok: false }
  const resolved = resolveCli({ config })
  if (!resolved.path) {
    return {
      payload: {
        ok: false,
        reason: 'cli-missing',
        error: resolved.missing,
        hint: '设置 AIPRISON_BIN、在插件配置里填 cliPath，或把 aiprison 放进 PATH。',
      },
      ok: false,
    }
  }
  const cwd = guard.cwd
  const dataDir = guard.dataDir
  const result = await runCli(['--data-dir', dataDir, subcommand, ...args], {
    bin: resolved.path,
    cwd,
    timeoutMs: Number(timeoutMs) > 0 ? Number(timeoutMs) : parametersOf(config),
    signal: exec && exec.signal,
  })
  const payload = {
    ok: result.ok,
    command: subcommand,
    dataDir,
    exitCode: result.exitCode,
    timedOut: result.timedOut === true,
    stdout: bounded(result.stdout),
    stderr: bounded(result.stderr),
  }
  return { payload, ok: result.ok, resolved, dataDir, result }
}


/**
 * `defineTool()` takes the implicit property-map DSL, while a plain
 * ToolDefinition carries raw JSON Schema (`{ type: 'object', properties }`).
 * Unwrap our object-rooted parameters before handing the definition to
 * defineTool, so the fallback path still compiles the same parameter specs.
 */
function defineToolOptions(definition) {
  const parameters = definition && definition.parameters
  if (
    parameters &&
    typeof parameters === 'object' &&
    parameters.type === 'object' &&
    parameters.properties &&
    typeof parameters.properties === 'object'
  ) {
    return { ...definition, parameters: parameters.properties }
  }
  return definition
}

/**
 * Register one tool definition.
 *
 * The official Host API is `ctx.tools.register(definition)` and accepts a plain
 * ToolDefinition (name/description/parameters/output/execute). `defineTool` from
 * @deepseek-ai/dsh-tools is only a compatibility fallback for older harness
 * builds; resolving it by guessing an installation path must never be required.
 */
export function registerToolDefinition(tools, definition, { defineTool } = {}) {
  try {
    tools.register(definition)
    return 'plain'
  } catch (error) {
    if (typeof defineTool !== 'function') throw error
    tools.register(defineTool(defineToolOptions(definition)))
    return 'fallback'
  }
}

/**
 * Build every ai_prison_* tool definition for one plugin install.
 *
 * Exported so tests can exercise the tool bodies against a fake `invoke`
 * without standing up the host ctx. Each definition is a pure function of
 * the kit, so the per-tool modules carry no host state of their own.
 */
export function buildToolDefinitions(kit, { watchdogSnapshot: snapshotFn = watchdogSnapshot } = {}) {
  const snapshot = { watchdogSnapshot: snapshotFn }
  return [
    buildLevelsTool(kit),
    buildVersionsTool(kit),
    buildStatusTool(kit),
    buildWatchdogStatusTool(kit, snapshot),
    buildWatchdogBridgeTool(kit, snapshot),
    buildDemoTool(kit),
    buildDrillTool(kit),
    buildInspectTool(kit),
    buildVerifyTool(kit),
    buildRepairTailTool(kit),
  ]
}

export async function installTools({ ctx, config = {}, logger } = {}) {
  if (!ctx || typeof ctx.inject !== 'function') {
    logger?.warn?.('ctx.inject 不可用，跳过 aiprison_* 工具注册')
    return false
  }
  // Official API first: ctx.tools.register accepts a plain ToolDefinition.
  // defineTool is loaded lazily only as a fallback for older harness builds.
  let defineTool
  try {
    const loaded = await loadDefineTool()
    defineTool = loaded && loaded.defineTool
  } catch {
    defineTool = undefined
  }
  const kit = createKit({ ctx, config, allowedDataDir, invoke })
  ctx.inject(['tools'], (child) => {
    const register = (definition) => {
      try {
        const mode = registerToolDefinition(child.tools, definition, { defineTool })
        if (mode === 'fallback') logger?.info?.(`工具 ${definition.name} 使用 defineTool 兼容路径注册`)
      } catch (error) {
        logger?.warn?.(`注册工具 ${definition.name} 失败：${String(error && error.message)}`)
      }
    }
    for (const definition of buildToolDefinitions(kit)) register(definition)
  })
  return true
}