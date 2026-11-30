import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientFile = path.join(pluginRoot, 'client.js')

test('the client bundle registers the sidebar entry and the main panel', async () => {
  const loaded = []
  globalThis.window = { __ModuleLoader__: { load: (spec) => loaded.push(spec) } }
  if (!globalThis.navigator) globalThis.navigator = { language: 'zh-CN' }
  try {
    await import(`${pathToFileURL(clientFile).href}?test=${Date.now()}`)
  } finally {
    delete globalThis.window
  }
  assert.equal(loaded.length, 1, 'client.js loads exactly one module')
  const spec = loaded[0]
  assert.equal(spec.id, '@twinsearth/ai-prison-dsh-plugin')
  assert.equal(typeof spec.factory, 'function')

  const React = { createElement: () => null }
  const require_ = (name) => {
    if (name === 'react') return React
    throw new Error(`unexpected require(${JSON.stringify(name)})`)
  }
  const plugin = spec.factory(require_)
  assert.deepEqual(plugin.inject, ['slots'])
  assert.equal(plugin.PANEL_ID, 'ai-prison')
  assert.equal(plugin.NS, 'ai-prison')

  const slots = []
  const locales = []
  const effects = []
  const ctx = {
    effect: (fn) => {
      effects.push(fn)
      fn()
      return () => {}
    },
    slots: {
      inject: (name, register) => {
        slots.push({ inject: name })
        register()
        return () => {}
      },
      register: (options, component) => {
        slots.push({ register: options, component })
        return () => {}
      },
    },
    locale: {
      register: (ns, locale, dict) => {
        locales.push({ ns, locale, keys: Object.keys(dict).length })
        return () => {}
      },
      bind: () => (key) => key,
    },
  }
  plugin.apply(ctx)

  const sidebar = slots.find((entry) => entry.register?.name === 'sidebar.panellist')
  assert.ok(sidebar, 'sidebar entry registered')
  assert.equal(sidebar.register.id, 'ai-prison')
  assert.equal(typeof sidebar.register.label, 'function')

  const panel = slots.find((entry) => entry.register?.name === 'main')
  assert.ok(panel, 'main panel registered')
  assert.equal(panel.register.key, 'ai-prison')
  assert.equal(typeof panel.component, 'function', 'panel component is a React component')

  assert.equal(locales.length, 2, 'both locale dictionaries are registered')
  for (const entry of locales) assert.ok(entry.keys > 20, `${entry.locale} dictionary looks complete`)
  assert.ok(effects.length >= 2, 'slot registrations are effect-owned for disposal')
})

test('the client bundle reads the status API and posts the ledger actions', async () => {
  const source = (await import('node:fs')).readFileSync(clientFile, 'utf8')
  assert.match(source, /api\/ai-prison\/status/)
  assert.match(source, /api\/ai-prison\/run/)
  assert.match(source, /action\.runDemo/)
  assert.match(source, /action\.runDrill/)
  assert.match(source, /action\.confirmRun/)
  assert.match(source, /reset-\$\{action\}/)
  assert.match(source, /ledger\.resetHint/)
  assert.match(source, /api\/ai-prison\/watchdog\/status/)
  assert.match(source, /api\/ai-prison\/watchdog\/action/)
  assert.match(source, /EnforceCard/)
  assert.match(source, /watchdog\.freezeHint/)
  assert.match(source, /watchdog\.waterline/)
  assert.doesNotMatch(source, /percent <= 30/, 'MemoryCard no longer derives its own band from heap percent')
  assert.match(source, /AbortController/)
  assert.match(source, /statusInFlight/)
  assert.match(source, /pendingBoot\.hint/)
  assert.ok(source.includes("postWatchdogAction('heap6g'"))
  assert.match(source, /!response\.ok \|\| payload\.ok !== true/)
  assert.match(source, /thirdPartyPending/)
  assert.doesNotMatch(source, /t\('prison\.empty'\)/, 'PrisonCard no longer renders the contradictory empty state')
  assert.match(source, /watchdog\.mode/)
  assert.match(source, /credentials: 'same-origin'/)
  assert.doesNotMatch(source, /document\.body\.appendChild/)
  assert.doesNotMatch(source, /<script/)
})

test('the version badge jumps to a card rendered after the operational cards', async () => {
  const source = (await import('node:fs')).readFileSync(clientFile, 'utf8')
  assert.match(source, /function VersionPill/, 'the version badge is a button')
  assert.match(source, /'aria-controls': 'ai-prison-versions'/)
  assert.match(source, /scrollToVersions/)
  assert.match(source, /page\.scrollTo\(\{ top: Math\.max\(0, top\), behavior: 'smooth' \}\)/)
  assert.match(source, /sectionRef: versionsRef/)
  const versions = source.indexOf('h(VersionsCard')
  const enforce = source.indexOf('h(EnforceCard')
  assert.ok(versions > 0 && enforce > 0, 'both cards are rendered')
  assert.ok(versions > enforce, 'the version card is rendered after the enforcement card')
})

test('panel pollers pause while the document is hidden and refresh on return', async () => {
  const source = (await import('node:fs')).readFileSync(clientFile, 'utf8')
  // No bare interval may drive either poller: every poll goes through the
  // visibility-aware hook.
  assert.doesNotMatch(source, /setInterval\(\s*load\b/, 'status poller must not be a bare setInterval')
  assert.doesNotMatch(source, /setInterval\(\s*refreshWatchdog\b/, 'watchdog poller must not be a bare setInterval')
  assert.match(source, /function usePolling\(fn, ms\)/)
  const hook = source.slice(source.indexOf('function usePolling('), source.indexOf('function Pill('))
  assert.match(hook, /document\.visibilityState === 'hidden'/, 'ticks are skipped while hidden')
  assert.match(hook, /addEventListener\('visibilitychange'/, 'returning to the tab is observed')
  assert.match(hook, /removeEventListener\('visibilitychange'/, 'the listener is removed on dispose')
  assert.match(hook, /clearInterval\(timer\)/, 'the interval is cleared on dispose')
  assert.match(hook, /if \(!hidden\(\)\) fn\(\)/, 'an immediate poll happens on mount and on visibility return')
  // Both existing pollers are routed through the hook with their cadences.
  assert.match(source, /usePolling\(load, 20000\)/)
  assert.match(source, /usePolling\(refreshWatchdog, 15000\)/)
  // In-flight guards still exist so a visibility-return poll cannot stack.
  assert.match(source, /if \(statusInFlight\.current\) return/)
  assert.match(source, /if \(watchdogInFlight\.current\) return/)
})
