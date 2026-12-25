import { formatBytes } from '../watchdog-policy.js'
import { objectParameters, toolResult } from './shared.js'

/** Read-only: the live watchdog snapshot, with bytes formatted for the agent. */
export function buildWatchdogStatusTool(kit, { watchdogSnapshot }) {
  return {
    name: 'ai_prison_watchdog_status',
    description:
      'Read the AI Prison watchdog snapshot (P1 enforce mode): heap waterline (warn 3 GB / pause 3.9 GB / freeze 5 GB on a 6 GB host), per-plugin hot-operation counts and heap estimates, the plugin prison with quarantined targets and release state, the memory Top5, dry-run crash escalation plans (L1-L3) and recent incidents. Enforcement auto-closes a plugin after more than five hot operations in one run; the tool itself never changes a plugin.',
    parameters: objectParameters({}),
    output: kit.stringOutput,
    async execute() {
      const snapshot = watchdogSnapshot()
      if (!snapshot.ok) {
        return toolResult({
          ok: false,
          mode: 'disabled',
          hint: 'watchdog 行未启用：在插件配置里启用 ai-prison-watchdog 后重启即可开始观察。',
        })
      }
      const heap = snapshot.heap || {}
      return toolResult({
        ok: true,
        mode: snapshot.mode,
        dataDir: snapshot.dataDir,
        degraded: snapshot.degraded,
        waterline: snapshot.waterline,
        heap: {
          used: formatBytes(heap.heapUsed),
          total: formatBytes(heap.heapTotal),
          limit: formatBytes(heap.heapLimit),
          rss: formatBytes(heap.rss),
          heapUsedBytes: heap.heapUsed,
          heapLimitBytes: heap.heapLimit,
        },
        thresholds: snapshot.thresholds
          ? {
              totalWarn: formatBytes(snapshot.thresholds.totalWarn),
              totalPause: formatBytes(snapshot.thresholds.totalPause),
              totalBlock: formatBytes(snapshot.thresholds.totalBlock),
              singleWarn: formatBytes(snapshot.thresholds.singleWarn),
              singleBlock: formatBytes(snapshot.thresholds.singleBlock),
              opWarn: formatBytes(snapshot.thresholds.opWarn),
              opBlock: formatBytes(snapshot.thresholds.opBlock),
            }
          : null,
        enforce: snapshot.enforce,
        strongWarn: snapshot.strongWarn,
        pausedAt: snapshot.pausedAt,
        graceUntil: snapshot.graceUntil,
        frozenAt: snapshot.frozenAt,
        topFive: snapshot.topFive,
        quarantine: snapshot.quarantine,
        plans: snapshot.plans,
        escalation: snapshot.escalation,
        baselineAt: snapshot.baseline ? snapshot.baseline.at : null,
        budgets: snapshot.budgets,
        tamper: snapshot.tamper,
        boot: snapshot.boot,
        heap6g: snapshot.heap6g,
        heap6gRequest: snapshot.heap6gRequest,
        pendingBoot: snapshot.pendingBoot,
        memoryTiers: snapshot.memoryTiers,
        crashPlan: snapshot.crashPlan,
        rss: snapshot.rss,
        rssAt: snapshot.rssAt,
        rssError: snapshot.rssError,
        rssStats: snapshot.rssStats,
        rssServiceError: snapshot.rssServiceError,
        operations: snapshot.operations,
        incidents: snapshot.incidents,
        note: snapshot.enforce
          ? 'enforce 模式：热操作 > 5 次自动关闭；3.9GB 暂停需二次确认，5GB 冻结插件操作。'
          : 'observe 模式：仅观察与记录，不自动关闭任何插件。',
      })
    },
  }
}
