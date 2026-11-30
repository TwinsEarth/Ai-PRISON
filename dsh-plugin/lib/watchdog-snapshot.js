import fs from 'node:fs'
import path from 'node:path'
import { topOperations, rankTopPlugins } from './watchdog-policy.js'
import { watchdogState } from './watchdog-state.js'
import { CRASH_RESET_MS, CRASH_WINDOW_MS } from './watchdog-core.js'
import { PENDING_BOOT_TTL_MS } from './watchdog-enforcement.js'

/** Top5 v2: measured + estimate + child RSS with EWMA smoothing and rank hysteresis. */
function mergedTop(state, limit) {
  const operations = topOperations(state.operations, 50)
  const { rows, nextRanking } = rankTopPlugins({
    operations,
    budgets: state.budgets || {},
    rss: state.rss || {},
    previous: state.ranking || {},
    limit,
  })
  state.ranking = nextRanking
  return rows.map((row) => ({
    target: row.target,
    count: row.count || 0,
    estimateMB: row.moduleLoadMB || row.operationMB || 0,
    rssMB: row.rssMB || 0,
    totalMB: row.score,
    lastAt: row.measuredAt || null,
    version: row.version || null,
    source: row.source,
  }))
}

/**
 * The pending-boot plan on disk. Since the boot-time consumer exists, a fresh
 * plan (<= PENDING_BOOT_TTL_MS) is applied by reapplyQuarantine() on the next
 * boot; a stale one is archived by consumePendingBoot() and will disappear.
 */
function pendingBootInfo(state) {
  const file = state.dataDir ? path.join(state.dataDir, 'pending-boot.json') : null
  if (!file || !fs.existsSync(file)) return { exists: false, file: null, consumer: 'boot', appliesNextBoot: false }
  let plan = null
  try {
    plan = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    plan = null
  }
  const writtenAtMs = plan && plan.writtenAt ? Date.parse(plan.writtenAt) : NaN
  const fresh = Number.isFinite(writtenAtMs) && Date.now() - writtenAtMs <= PENDING_BOOT_TTL_MS
  return {
    exists: true,
    file,
    level: plan && plan.level ? plan.level : null,
    writtenAt: plan && plan.writtenAt ? plan.writtenAt : null,
    consumer: 'boot',
    appliesNextBoot: fresh,
    disable: plan && Array.isArray(plan.disable) ? plan.disable : [],
    keep: plan && Array.isArray(plan.keep) ? plan.keep : [],
    hint: fresh
      ? 'pending-boot 将在下次启动时由看门狗自动执行（' + Math.round(PENDING_BOOT_TTL_MS / 3600000) + ' 小时内有效）：' + ((plan && plan.disable) || []).length + ' 个目标待隔离。'
      : 'pending-boot 已超过 ' + Math.round(PENDING_BOOT_TTL_MS / 3600000) + ' 小时，下次启动时将作废归档，不再按其隔离。',
  }
}

/** Serialisable snapshot shared by the status tool, the panel route and tests. */
export function watchdogSnapshot() {
  const s = watchdogState
  const quarantine = []
  for (const [target, entry] of s.quarantine instanceof Map ? s.quarantine : []) {
    quarantine.push({ target, ...entry })
  }
  const esc = s.escalation || {}
  const now = Date.now()
  const recentCrashes = Array.isArray(esc.crashes) ? esc.crashes.filter((at) => now - at <= CRASH_WINDOW_MS) : []
  const crashLevel = recentCrashes.length >= 3 ? 'L3' : recentCrashes.length >= 2 ? 'L2' : recentCrashes.length >= 1 ? 'L1' : 'L0'
  const nextLevel = crashLevel === 'L0' ? 'L1' : crashLevel === 'L1' ? 'L2' : crashLevel === 'L2' ? 'L3' : null
  const lastPlan = s.plans && s.plans.length > 0 ? s.plans[s.plans.length - 1] : null
  const crashPlan = {
    level: crashLevel,
    previousLevel: esc.previousLevel || null,
    storedLevel: esc.level || null,
    crashes: recentCrashes.length,
    windowMs: CRASH_WINDOW_MS,
    resetMs: CRASH_RESET_MS,
    lastCrashAt: esc.lastCrashAt || null,
    resetAt: esc.lastCrashAt ? esc.lastCrashAt + CRASH_RESET_MS : null,
    nextLevel,
    steps: crashLevel === 'L3' ? ['isolate-target', 'revert-changed', 'safe-mode'] : crashLevel === 'L2' ? ['isolate-target', 'revert-changed'] : crashLevel === 'L1' ? ['isolate-target'] : [],
    lastPlan: lastPlan
      ? { at: lastPlan.at, level: lastPlan.level, target: lastPlan.target || null, inFlight: Boolean(lastPlan.inFlight), applied: Boolean(lastPlan.applied), fallback: lastPlan.fallback || null, attributionReason: lastPlan.reason || null, targets: lastPlan.targets || [] }
      : null,
  }
  const ranked = mergedTop(s, 10)
  const topFive = ranked.slice(0, 5).map((row) => {
    const tier = s.memoryTiers instanceof Map ? s.memoryTiers.get(row.target) : undefined
    return { ...row, memoryTier: tier ? tier.tier : 'ok', memoryMB: tier ? tier.mb : null }
  })
  return {
    ok: Boolean(s.startedAt),
    crashPlan,
    mode: s.mode,
    enforce: s.enforce,
    startedAt: s.startedAt,
    runId: s.runId,
    dataDir: s.dataDir,
    degraded: s.degraded,
    heap: s.latest,
    thresholds: s.thresholds,
    waterline: s.waterline,
    strongWarn: s.strongWarn,
    pausedAt: s.pausedAt,
    graceUntil: s.graceUntil,
    frozenAt: s.frozenAt,
    samples: s.samples.slice(-30),
    operations: ranked,
    topFive,
    probeProgress: s.probeProgress || null,
    quarantine,
    memoryTiers: s.memoryTiers instanceof Map ? [...s.memoryTiers].map(([target, entry]) => ({ target, ...entry })) : [],
    plans: s.plans.slice(-5),
    escalation: { level: s.escalation.level, crashes: s.escalation.crashes.slice(-10) },
    crashFallback: s.crashFallback || 'enforce',
    baseline: s.baseline ? { at: s.baseline.at, runId: s.baseline.runId, bundles: s.baseline.bundles } : null,
    pendingBoot: pendingBootInfo(s),
    budgets: s.budgets,
    tamper: s.tamper || null,
    boot: s.boot || null,
    heap6g: s.heap6g === true,
    heap6gRequest: s.dataDir && fs.existsSync(path.join(s.dataDir, 'heap6g-request.json')) ? path.join(s.dataDir, 'heap6g-request.json') : null,
    thirdPartyPending: s.thirdPartyPending || [],
    rss: s.rss || {},
    rssAt: s.rssAt || null,
    rssError: s.rssError || null,
    rssStats: s.rssStats || null,
    rssServiceError: s.rssServiceError || null,
    incidents: s.incidents.slice(-20),
    generatedAt: new Date().toISOString(),
  }
}
