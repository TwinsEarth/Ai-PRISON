# AI Prison DSH plugin v2.0.0

**Summary**: Community counters beside the version badge — how many installs exist and how many are online right now — plus the packaging fix that makes 2.0.0 installable at all.

## Added — online / installs in the panel

- The header now renders a second pill to the right of the version badge:
  `在线 12 · 安装 340` (`online 12 · installs 340`). It is a plain `<span>`, not
  a button, so it never competes with the version badge's jump action.
- Counts are read through the panel's own origin
  (`GET /api/ai-prison/status` → `community`), cached for 60 s with a 3 s
  timeout. An unreachable service degrades to `在线 — · 安装 —` at 55% opacity;
  no other card changes state.
- `aiprison_status` does **not** carry the counters, so the tool keeps its
  previous latency. Only the panel asks for `withCommunity: true`.
- `lib/community.js` sends a heartbeat every 6 hours: a 16-hex install id
  (`sha256(pluginRoot|hostname)` truncated), the plugin version and the
  platform. Nothing else leaves the machine, and the timer is `unref`'d. Opt out
  with `communityStats: false` or `communityEndpoint: 'off'`.
- New public counter service at `http://106.53.197.47/ai-prison-stats`
  (`POST /api/v1/heartbeat`, `GET /api/v1/stats`, `GET /healthz`). Online means
  seen within 15 minutes; installs counts distinct ids; the persisted state
  keeps only id / version / platform / timestamps.

## Fixed — the tarball that would not import (P0)

`dsh-plugin/package.json` listed only `lib/*.js` under `files`. The tools split
in 1.9.9 added nine modules under `lib/tool-definitions/`, all imported by
`lib/tools.js`, so the **published** package would have failed on first import
even though the working tree passed every test. `files` now includes
`lib/tool-definitions/*.js`; `npm pack` reports **61 files** instead of 52.

`test/manifest.test.mjs` gains a permanent gate
(`every shipped lib module survives the files globs`): the `files` globs are
compiled into a matcher and every `lib/**/*.js|.mjs` must match, so the next
subdirectory cannot ship half a package.

## Changed — version line

- Plugin **2.0.0**, bundled CLI **`aiprison 2.0.0`**, standalone package
  `@twinsearth/aiprison@2.0.0`.
- `aiprison versions` adds the 2.0.0 row: 9 releases, 62 audience-visible
  changes (user 16 / ops 18 / dev 28). The embeddable report now ends at 2.0.0.

## Verification

Filled in from the release run: Go packages, plugin suite, coverage,
`release-check`, artifact sizes and SHA256 are recorded in the release body of
`dsh-plugin-v2.0.0` and in `VERIFICATION/` of the delivery folder.
