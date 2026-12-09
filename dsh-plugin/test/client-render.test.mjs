import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { makeReact, use, walk, textOf } from './helpers/react-stub.mjs'

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientFile = path.join(pluginRoot, 'client.js')
const GB = 1024 ** 3

// PrisonPage hook order (see client.js): data, loading, error, updated, busy,
// lastResult, watchdog, versions.
const S = { data: 0, loading: 1, error: 2, updated: 3, busy: 4, lastResult: 5, watchdog: 6, versions: 7 }

/**
 * Load client.js ONCE (no cache-busting query: a per-test query gives every
 * test process a distinct script URL, and node's cross-process coverage merge
 * then keeps only one of them, silently dropping what the others executed).
 * The UMD spec's `factory` is re-invoked per test against a fresh harness, so
 * each test still gets its own module state.
 */
let specPromise = null
function loadSpec() {
  if (!specPromise) {
    specPromise = (async () => {
      const loaded = []
      globalThis.window = { __ModuleLoader__: { load: (spec) => loaded.push(spec) } }
      // Node 22 exposes `navigator` as a getter-only global; override via defineProperty.
      Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true, writable: true })
      globalThis.document ||= { baseURI: 'http://host/', visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
      try {
        await import(pathToFileURL(clientFile).href)
      } finally {
        delete globalThis.window
      }
      return loaded[0]
    })()
  }
  return specPromise
}

/**
 * Build a fresh panel instance from the shared spec: a hook-aware React stub,
 * apply() against a fake host ctx, and the registered PrisonPage plus a
 * raw-tree renderer.
 *
 * No `locale` is passed on purpose: `t()` then falls back to the inline zh
 * DICTS, so assertions below check the real user-facing strings and the
 * `{var}` interpolation runs exactly as in the host.
 */
async function loadPanel({ seed = {}, runEffects = false, fetch: fetchImpl } = {}) {
  const spec = await loadSpec()
  const harness = use(makeReact({ seed, runEffects }))
  if (fetchImpl) {
    globalThis.fetch = fetchImpl
    // Only install a default document when the caller has not pre-seeded one
    // (the polling test brings its own with recording event listeners).
    if (!globalThis.document || typeof globalThis.document.addEventListener !== 'function') {
      globalThis.document = { baseURI: 'http://host/', visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
    }
  }
  const plugin = spec.factory((name) => {
    if (name === 'react') return harness.React
    throw new Error(`unexpected require(${JSON.stringify(name)})`)
  })
  const registered = []
  plugin.apply({
    effect: (fn) => { fn(); return () => {} },
    slots: {
      inject: (_name, register) => { register(); return () => {} },
      register: (options, component) => { registered.push({ options, component }); return () => {} },
    },
  })
  const page = registered.find((entry) => entry.options.key === 'ai-prison').component
  const sidebar = registered.find((entry) => entry.options.id === 'ai-prison')
  return {
    harness,
    page,
    sidebar,
    renderPage: () => harness.renderComponent(page, {}),
    render: (component, props) => harness.renderComponent(component, props),
    find: (node, name) => findComponent(node, name),
    restore: () => { if (fetchImpl) delete globalThis.fetch },
  }
}

/** A fake fetch that records calls and answers from a URL→responder table. */
function fakeFetch(responders) {
  const calls = []
  const impl = async (url, init = {}) => {
    const target = String(url)
    calls.push({ url: target, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null })
    const respond = Object.entries(responders).find(([prefix]) => target.includes(prefix))?.[1]
    if (!respond) return { ok: false, status: 404, json: async () => ({}) }
    return respond(init)
  }
  impl.calls = calls
  return impl
}

const jsonResponse = (status, payload) => ({ ok: status >= 200 && status < 300, status, json: async () => payload })
const flush = () => new Promise((resolve) => setTimeout(resolve, 20))

function children(node) {
  const c = node && node.props ? node.props.children : undefined
  if (c === undefined || c === null || c === false || c === true) return []
  return (Array.isArray(c) ? c : [c]).flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false && x !== true)
}

function findComponent(node, name, depth = 0) {
  if (depth > 60 || node === null || node === undefined || node === false || node === true) return null
  if (Array.isArray(node)) {
    for (const child of node) { const hit = findComponent(child, name, depth + 1); if (hit) return hit }
    return null
  }
  if (typeof node !== 'object') return null
  if (typeof node.type === 'function' && node.type.name === name) return node
  for (const child of children(node)) { const hit = findComponent(child, name, depth + 1); if (hit) return hit }
  return null
}

function liveWatchdog(overrides = {}) {
  return {
    ok: true, mode: 'enforce', enforce: true, waterline: 'ok', strongWarn: false,
    heap: { heapUsed: 1.5 * GB, heapTotal: 2 * GB, heapLimit: 6 * GB, rss: 2.5 * GB },
    thresholds: { display: { totalWarn: '3.00 GB', totalPause: '3.90 GB', totalBlock: '5.00 GB' } },
    operations: [{ target: '@x/a', estimateMB: 120, count: 3 }], topFive: [],
    quarantine: [{ target: '@x/q', reason: 'memory', level: 'L2', release: 'manual', at: '2026-01-01T00:00:00.000Z' }],
    plans: [], escalation: { level: 'L1', crashes: [Date.now()] }, crashPlan: { level: 'L1', steps: ['isolate-target'], crashes: 1, windowMs: 60000, lastPlan: null },
    incidents: [{ at: '2026-01-01T00:00:00.000Z', kind: 'waterline', detail: 'heap high' }],
    samples: [], pendingBoot: { exists: true, level: 'L2', consumer: 'boot', hint: '下次启动时由看门狗自动执行' },
    budgets: null, tamper: null, heap6g: false, probeProgress: { done: 2, total: 5 }, frozenAt: null, pausedAt: null, graceUntil: null, degraded: null,
    ...overrides,
  }
}

test('PrisonPage renders every operational card once a watchdog snapshot is present', async () => {
  const { renderPage } = await loadPanel({ seed: { 'PrisonPage#6': liveWatchdog() } })
  const out = walk(renderPage())
  for (const name of ['MatrixCard', 'LedgerCard', 'MemoryCard', 'PrisonCard', 'EnforceCard']) {
    assert.ok(out.components.includes(name), `${name} is rendered`)
  }
  assert.ok(out.components.includes('VersionPill'), 'the version badge is rendered')
  assert.ok(out.tags.includes('table'))
})

test('without a watchdog snapshot the panel shows the disabled copy and still renders the matrix and ledger', async () => {
  const { renderPage } = await loadPanel()
  const tree = renderPage()
  const out = walk(tree)
  assert.ok(out.components.includes('MemoryCard'))
  assert.ok(out.components.includes('LedgerCard'))
  assert.match(textOf(tree), /watchdog 行未启用/)
})

test('MemoryCard derives the band from watchdog.waterline, never from heap percent', async () => {
  // heap is at 25% but the waterline says frost: the card must say 已冻结.
  const frost = await loadPanel({ seed: { 'PrisonPage#6': liveWatchdog({ waterline: 'frost' }) } })
  assert.match(textOf(frost.renderPage()), /已冻结/)
  const pause = await loadPanel({ seed: { 'PrisonPage#6': liveWatchdog({ waterline: 'pause', strongWarn: true }) } })
  assert.match(textOf(pause.renderPage()), /暂停/)
  const ok = await loadPanel({ seed: { 'PrisonPage#6': liveWatchdog() } })
  assert.match(textOf(ok.renderPage()), /正常/)
})

test('the community counters sit beside the version pill and degrade to dashes', async () => {
  const online = await loadPanel({
    seed: { 'PrisonPage#0': { pluginVersion: '2.0.0', cli: { found: true, version: '2.0.0' }, community: { available: true, online: 7, active7d: 312, installs: 1234 } } },
  })
  const tree = online.renderPage()
  assert.ok(walk(tree).components.includes('CommunityBadge'), 'the counter badge is rendered next to the pill')
  assert.match(textOf(tree), /在线 7 · 7日 312 · 安装 1234/)

  const offline = await loadPanel({
    seed: { 'PrisonPage#0': { pluginVersion: '2.0.0', cli: { found: false }, community: { available: false, online: null, installs: null } } },
  })
  assert.match(textOf(offline.renderPage()), /在线 — · 7日 — · 安装 —/)
})

test('the sidebar entry is an icon-only registration with a label function', async () => {
  const { sidebar } = await loadPanel()
  assert.equal(sidebar.options.id, 'ai-prison')
  assert.equal(sidebar.options.name, 'sidebar.panellist')
  assert.equal(typeof sidebar.options.label, 'function')
  assert.equal(sidebar.component.name, 'PrisonIcon')
})

test('LedgerCard derives integrity text from the ledger state', async () => {
  const panel = await loadPanel({ seed: { 'PrisonPage#6': liveWatchdog() } })
  const ledgerElement = panel.find(panel.renderPage(), 'LedgerCard')
  const LedgerCard = ledgerElement.type
  assert.match(walk(panel.render(LedgerCard, { ledger: { exists: false } })).texts.join(' '), /未初始化/)
  assert.match(walk(panel.render(LedgerCard, { ledger: { exists: true, segments: 3, integrity: 'ok' }, cliFound: true })).texts.join(' '), /INTEGRITY OK/)
  assert.match(walk(panel.render(LedgerCard, { ledger: { exists: true, segments: 3, integrity: 'tampered' }, cliFound: true })).texts.join(' '), /校验失败/)
})

test('PrisonCard shows the top operations and the newest incidents first', async () => {
  const panel = await loadPanel({ seed: { 'PrisonPage#6': liveWatchdog({ incidents: [{ at: '2026-01-01T00:00:00.000Z', kind: 'waterline', detail: 'first' }, { at: '2026-01-01T00:00:05.000Z', kind: 'pause', detail: 'second' }] }) } })
  const element = panel.find(panel.renderPage(), 'PrisonCard')
  const texts = walk(panel.render(element.type, element.props)).texts.join(' ')
  assert.match(texts, /@x\/a/)
  assert.match(texts, /120 MB/)
  assert.ok(texts.indexOf('second') < texts.indexOf('first'), 'newest incident first')
  assert.match(walk(panel.render(element.type, { watchdog: liveWatchdog({ operations: [] }) })).texts.join(' '), /还没有观察到插件操作/)
})

test('EnforceCard shows the crash plan ladder, the pending-boot consumer line and an explained empty attribution', async () => {
  const panel = await loadPanel({ seed: { 'PrisonPage#6': liveWatchdog() } })
  const element = panel.find(panel.renderPage(), 'EnforceCard')
  const EnforceCard = element.type
  const texts = walk(panel.render(EnforceCard, element.props)).texts.join(' ')
  assert.match(texts, /崩溃降级计划/)
  assert.match(texts, /消费器：boot/)
  assert.match(texts, /下次启动时由看门狗自动执行/)
  // Unattributed last plan renders the fallback policy + reason, not a bare "unattributed".
  const unattributed = walk(panel.render(EnforceCard, { watchdog: liveWatchdog({ crashPlan: { level: 'L2', steps: ['isolate-target', 'revert-changed'], crashes: 2, windowMs: 60000, lastPlan: { at: '2026-01-01T00:00:00.000Z', level: 'L2', target: null, fallback: 'changed-set', attributionReason: 'no candidate in this host run', applied: true } } }) }))
  const unattributedText = unattributed.texts.join(' ')
  assert.match(unattributedText, /归因为空 → changed-set/)
  assert.match(unattributedText, /no candidate in this host run/)
  assert.doesNotMatch(unattributedText, /unattributed/)
  // A missing watchdog hides the card entirely.
  assert.equal(panel.render(EnforceCard, { watchdog: null }), null)
  assert.equal(panel.render(EnforceCard, { watchdog: { ok: false } }), null)
})

test('VersionsCard renders the matrix table and filters release changes by audience', async () => {
  const report = {
    from: '1.9.2', to: '1.9.9', changes: 3,
    matrix: [{ version: '1.9.9', visible: { user: 2, ops: 1, dev: 1 }, changes: 3, headline: 'panel' }],
    releases: [
      { version: '1.9.9', headline: 'panel', date: '2026-01-01', changes: [{ area: 'panel', title: 'badge', audiences: ['user', 'dev'] }, { area: 'core', title: 'governance', audiences: ['dev'] }] },
    ],
  }
  const panel = await loadPanel({ seed: { 'PrisonPage#6': liveWatchdog(), 'PrisonPage#7': report } })
  const element = panel.find(panel.renderPage(), 'VersionsCard')
  const all = walk(panel.render(element.type, element.props)).texts.join(' ')
  assert.match(all, /1\.9\.9/)
  assert.match(all, /1\.9\.2 → 1\.9\.9/)
  // The per-release change lists are folded away until the reader asks for them.
  assert.match(all, /展开变更详情/)
  assert.doesNotMatch(all, /badge/)
  assert.doesNotMatch(all, /governance/)
  const openPanel = await loadPanel({ seed: { 'PrisonPage#6': liveWatchdog(), 'PrisonPage#7': report, 'VersionsCard#1': true } })
  const openElement = openPanel.find(openPanel.renderPage(), 'VersionsCard')
  const openText = walk(openPanel.render(openElement.type, openElement.props)).texts.join(' ')
  assert.match(openText, /收起变更详情/)
  assert.match(openText, /badge/)
  assert.match(openText, /governance/)
  // "user" tab: the dev-only governance change disappears (audience lives in VersionsCard's useState).
  const userPanel = await loadPanel({ seed: { 'PrisonPage#6': liveWatchdog(), 'PrisonPage#7': report, 'VersionsCard#0': 'user', 'VersionsCard#1': true } })
  const userElement = userPanel.find(userPanel.renderPage(), 'VersionsCard')
  const userText = walk(userPanel.render(userElement.type, userElement.props)).texts.join(' ')
  assert.match(userText, /badge/)
  assert.doesNotMatch(userText, /governance/)
  // No report -> the empty copy.
  const empty = await loadPanel({ seed: { 'PrisonPage#6': liveWatchdog(), 'PrisonPage#7': null } })
  const emptyElement = empty.find(empty.renderPage(), 'VersionsCard')
  assert.match(walk(empty.render(emptyElement.type, emptyElement.props)).texts.join(' '), /暂无法读取版本历史/)
})

test('on mount the panel fetches status + watchdog + versions and renders what came back', async () => {
  const fetch = fakeFetch({
    'api/ai-prison/status': () => jsonResponse(200, { ok: true, cli: { found: true, source: 'bundled', path: '/bin/aiprison', version: '1.9.9' }, levels: [{ code: 'L0' }], ledger: { exists: true, segments: 2, integrity: 'ok' } }),
    'api/ai-prison/watchdog/status': () => jsonResponse(200, { ok: true, mode: 'enforce', enforce: true, waterline: 'ok', heap: { heapUsed: 1, heapLimit: 6 * GB }, quarantine: [] }),
    'api/ai-prison/versions': () => jsonResponse(200, { ok: true, from: '1.9.2', to: '1.9.9', matrix: [{ version: '1.9.9', visible: { user: 1, ops: 0, dev: 0 }, changes: 1, headline: 'h' }], releases: [], changes: 1 }),
  })
  const panel = await loadPanel({ runEffects: true, fetch })
  try {
    panel.renderPage()
    await flush()
    const urls = fetch.calls.map((call) => call.url)
    assert.ok(urls.some((url) => url.includes('api/ai-prison/status')), 'status fetched')
    assert.ok(urls.some((url) => url.includes('api/ai-prison/watchdog/status')), 'watchdog fetched')
    assert.ok(urls.some((url) => url.includes('api/ai-prison/versions')), 'versions fetched')
    assert.ok(fetch.calls.every((call) => call.method === 'GET'), 'all three are reads')
    // What came back is now what the components see.
    const out = walk(panel.renderPage())
    assert.match(out.texts.join(' '), /INTEGRITY OK/)
    assert.match(out.texts.join(' '), /正常/)
    assert.match(out.texts.join(' '), /1\.9\.2 → 1\.9\.9/)
  } finally {
    panel.harness.dispose()
    panel.restore()
  }
})

test('a failing status read surfaces the error block; a failing watchdog read falls back to the disabled copy', async () => {
  const fetch = fakeFetch({
    'api/ai-prison/status': () => jsonResponse(500, { ok: false }),
    'api/ai-prison/watchdog/status': () => jsonResponse(500, {}),
    'api/ai-prison/versions': () => jsonResponse(404, {}),
  })
  const panel = await loadPanel({ runEffects: true, fetch })
  try {
    panel.renderPage()
    await flush()
    const texts = walk(panel.renderPage()).texts.join(' ')
    assert.match(texts, /HTTP 500/, 'status failure is shown')
    assert.match(texts, /watchdog 行未启用/, 'watchdog failure hides the cards')
    assert.match(texts, /暂无法读取版本历史/, 'versions failure hides the matrix')
  } finally {
    panel.harness.dispose()
    panel.restore()
  }
})

test('pollers skip while hidden and refresh immediately when the document becomes visible', async () => {
  const fetch = fakeFetch({
    'api/ai-prison/status': () => jsonResponse(200, { ok: true, levels: [], ledger: { exists: false } }),
    'api/ai-prison/watchdog/status': () => jsonResponse(200, { ok: true, enforce: false, waterline: 'ok', heap: {} }),
    'api/ai-prison/versions': () => jsonResponse(200, { ok: true, matrix: [], releases: [] }),
  })
  const listeners = {}
  globalThis.document = {
    baseURI: 'http://host/', visibilityState: 'visible',
    addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn) },
    removeEventListener: (name, fn) => { listeners[name] = (listeners[name] || []).filter((f) => f !== fn) },
  }
  const panel = await loadPanel({ runEffects: true, fetch })
  try {
    panel.renderPage()
    await flush()
    const initial = fetch.calls.length
    assert.ok(initial >= 3, 'mount issued the reads')
    assert.equal((listeners.visibilitychange || []).length, 2, 'both pollers subscribe to visibilitychange')

    // Hidden: a timer tick must not issue anything.
    globalThis.document.visibilityState = 'hidden'
    for (const fn of listeners.visibilitychange) fn()
    await flush()
    assert.equal(fetch.calls.length, initial, 'nothing is fetched while hidden')

    // Visible again: each poller refreshes right away.
    globalThis.document.visibilityState = 'visible'
    for (const fn of listeners.visibilitychange) fn()
    await flush()
    assert.ok(fetch.calls.length > initial, 'visibility return triggers an immediate refresh')
    assert.ok(listeners.visibilitychange.every((fn) => typeof fn === 'function'))

    // Unmount removes both listeners.
    panel.harness.dispose()
    assert.equal((listeners.visibilitychange || []).length, 0, 'listeners are removed on dispose')
  } finally {
    panel.harness.dispose()
    panel.restore()
    delete globalThis.document
  }
})