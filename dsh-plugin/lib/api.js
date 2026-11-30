import path from 'node:path'
import { resolveCli, resolveDataDir, runCli } from './cli.js'
import { listSegments, resetLedger } from './ledger.js'
import { buildStatus, summarizeRun } from './status.js'

/**
 * Resolve the directory panel actions should default to. The route has no Agent
 * of its own, so it borrows the most recent live Session's effective directory;
 * without one it falls back to the Host process directory.
 */
export function resolveSessionCwd(ctx) {
  try {
    const sessions = ctx && typeof ctx.get === 'function' ? ctx.get('sessions') : undefined
    const workingDirectory = ctx && typeof ctx.get === 'function' ? ctx.get('workingDirectory') : undefined
    const list = sessions && typeof sessions.list === 'function' ? sessions.list() : []
    for (let index = list.length - 1; index >= 0; index -= 1) {
      const session = list[index]
      if (workingDirectory && typeof workingDirectory.get === 'function') {
        try {
          const dir = workingDirectory.get(session)
          if (typeof dir === 'string' && dir) return dir
        } catch {
          // A session whose directory is unavailable falls through to its header.
        }
      }
      const headerCwd = session && session.header ? session.header.cwd : undefined
      if (typeof headerCwd === 'string' && headerCwd) return headerCwd
    }
  } catch {
    // A profile without sessions keeps the process directory.
  }
  return undefined
}

function samePath(left, right) {
  const normalize = (value) => {
    const resolved = path.resolve(String(value))
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved
  }
  return normalize(left) === normalize(right)
}

/**
 * Resolve a `data_dir` requested over HTTP against the ledger directories the
 * panel is allowed to touch: the configured directory and `<cwd>/.ai-prison`.
 * The agent-facing tools keep their explicit-path freedom, but a web route must
 * not be able to point `reset`/`demo` at an arbitrary directory on disk.
 */
export function resolveAllowedDataDir({ requested, config = {}, cwd } = {}) {
  const baseCwd = cwd || process.cwd()
  const defaultDir = path.resolve(resolveDataDir({ config, cwd: baseCwd }))
  const allowed = [...new Set([defaultDir, path.resolve(baseCwd, '.ai-prison')])]
  if (requested === undefined || requested === null) return { ok: true, dir: defaultDir, allowed }
  if (typeof requested !== 'string' || requested.trim() === '') {
    return { ok: false, reason: 'invalid', error: 'data_dir must be a non-empty string', allowed }
  }
  const resolved = path.resolve(baseCwd, requested.trim())
  const match = allowed.find((candidate) => samePath(candidate, resolved))
  if (!match) {
    return {
      ok: false,
      reason: 'not-allowed',
      error: 'data_dir must be the configured ledger directory or <working directory>/.ai-prison',
      dir: resolved,
      allowed,
    }
  }
  return { ok: true, dir: match, allowed }
}

const ACTIONS = new Set(['demo', 'drill', 'reset', 'reset-demo', 'reset-drill'])

/** Minimum spacing between two POST /run executions (simple local throttle). */
export const RUN_MIN_INTERVAL_MS = 1000
let lastRunAt = 0
export function resetRunThrottle() {
  lastRunAt = 0
}

/**
 * The release history only changes when the packaged CLI changes, so the
 * versions route caches its answer briefly instead of spawning a process on
 * every panel poll.
 */
export const VERSIONS_TTL_MS = 30_000
let versionsCache = { key: '', at: 0, payload: null }
export function resetVersionsCache() {
  versionsCache = { key: '', at: 0, payload: null }
}

function jsonResponse(payload, status = 200) {
  return Response.json(payload, { status, headers: { 'cache-control': 'no-store' } })
}

/**
 * Panel API: read-only status plus the explicit ledger actions the panel offers.
 * `demo` needs an empty ledger (the CLI replays an existing one and refuses to
 * re-seed revoked credentials), so the panel offers `reset-demo` to rebuild it.
 */
export function registerApi({ ctx, config = {}, logger } = {}) {
  if (!ctx || typeof ctx.inject !== 'function') return false
  ctx.inject(['connection'], (child) => {
    const registerRoute = (route, label) => {
      try {
        child.effect(() => child.connection.fetch.register(route), label)
      } catch (error) {
        logger?.warn?.(`注册 ${route.path} 失败：${String(error && error.message)}`)
      }
    }

    registerRoute(
      {
        path: '/api/ai-prison/status',
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: async (request) => {
          try {
            const url = new URL(request.url)
            const cwd = resolveSessionCwd(ctx)
            const requested = url.searchParams.get('data_dir')
            const allowed = resolveAllowedDataDir({ requested: requested === null ? undefined : requested, config, cwd })
            if (!allowed.ok) {
              return jsonResponse({ ok: false, error: allowed.error, reason: 'data-dir-not-allowed', allowed: allowed.allowed, dir: allowed.dir }, 403)
            }
            const status = await buildStatus({ config: { ...config, dataDir: allowed.dir }, cwd, withCommunity: true })
            return jsonResponse(status)
          } catch (error) {
            return jsonResponse({ ok: false, error: String((error && error.message) || error) }, 500)
          }
        },
      },
      'ai-prison: status api',
    )

    registerRoute(
      {
        path: '/api/ai-prison/run',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          let body
          try {
            body = await request.json()
          } catch {
            body = {}
          }
          const action = String(body?.action ?? '')
          if (!ACTIONS.has(action)) {
            return jsonResponse({ ok: false, error: `action must be one of ${Array.from(ACTIONS).join(', ')}` }, 400)
          }
          const sinceLastRun = Date.now() - lastRunAt
          if (sinceLastRun < RUN_MIN_INTERVAL_MS) {
            return jsonResponse({ ok: false, error: 'run is rate limited', reason: 'rate-limited', retryAfterMs: RUN_MIN_INTERVAL_MS - sinceLastRun }, 429)
          }
          lastRunAt = Date.now()
          const resolved = resolveCli({ config })
          const cwd = resolveSessionCwd(ctx) || process.cwd()
          const requested = typeof body?.data_dir === 'string' && body.data_dir ? body.data_dir : undefined
          const allowed = resolveAllowedDataDir({ requested, config, cwd })
          if (!allowed.ok) {
            return jsonResponse({ ok: false, action, error: allowed.error, reason: 'data-dir-not-allowed', allowed: allowed.allowed, dir: allowed.dir }, 403)
          }
          const dataDir = allowed.dir

          if (!resolved.path) {
            return jsonResponse({ ok: false, error: resolved.missing, reason: 'cli-missing' }, 409)
          }

          let removed = []
          let trashDir = null
          if (action === 'reset' || action === 'reset-demo' || action === 'reset-drill') {
            const reset = resetLedger(dataDir)
            if (!reset.ok) {
              return jsonResponse({ ok: false, action, dataDir, error: reset.error || 'reset failed' }, 500)
            }
            removed = reset.removed
            trashDir = reset.trashDir
            if (action === 'reset') {
              return jsonResponse({
                ok: true,
                action,
                dataDir,
                removed,
                trashDir,
                summary: `已将 ${removed.length} 个账本段移入 .trash`,
              })
            }
          }

          const timeoutMs = Number(config.timeoutMs) > 0 ? Number(config.timeoutMs) : 120_000
          const runAction = action.startsWith('reset-') ? action.slice('reset-'.length) : action
          if (runAction === 'demo' && listSegments(dataDir).length > 0) {
            return jsonResponse(
              {
                ok: false,
                action,
                dataDir,
                error: 'ledger-not-empty',
                hint: '账本已有记录：demo 需要空账本。请点「重置账本并重建」，或改用「运行演练」。',
              },
              409,
            )
          }
          const result = await runCli(['--data-dir', dataDir, runAction], {
            bin: resolved.path,
            cwd,
            timeoutMs: Math.max(timeoutMs, 180_000),
          })
          return jsonResponse({
            ok: result.ok,
            action,
            dataDir,
            cwd,
            removed,
            exitCode: result.exitCode,
            timedOut: result.timedOut === true,
            summary: summarizeRun(runAction, result),
            stdout: result.stdout,
            stderr: result.stderr,
          })
        },
      },
      'ai-prison: run api',
    )

    registerRoute(
      {
        path: '/api/ai-prison/versions',
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: async () => {
          try {
            const resolved = resolveCli({ config })
            if (!resolved.path) {
              return jsonResponse({ ok: false, reason: 'cli-missing', error: resolved.missing }, 409)
            }
            const key = resolved.path
            if (versionsCache.payload && versionsCache.key === key && Date.now() - versionsCache.at < VERSIONS_TTL_MS) {
              return jsonResponse(versionsCache.payload)
            }
            const result = await runCli(['versions', '--format', 'json'], {
              bin: resolved.path,
              cwd: resolveSessionCwd(ctx) || process.cwd(),
              timeoutMs: Number(config.timeoutMs) > 0 ? Number(config.timeoutMs) : 120_000,
            })
            if (!result.ok) {
              return jsonResponse({ ok: false, error: result.stderr || 'versions failed', exitCode: result.exitCode }, 502)
            }
            let report
            try {
              report = JSON.parse(result.stdout)
            } catch (error) {
              return jsonResponse({ ok: false, error: `invalid versions JSON: ${String((error && error.message) || error)}` }, 502)
            }
            const payload = { ok: true, ...report }
            versionsCache = { key, at: Date.now(), payload }
            return jsonResponse(payload)
          } catch (error) {
            return jsonResponse({ ok: false, error: String((error && error.message) || error) }, 500)
          }
        },
      },
      'ai-prison: versions api',
    )
  })
  return true
}
