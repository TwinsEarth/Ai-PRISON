# Changelog

All notable changes to `@twinsearth/ai-prison-dsh-plugin` are recorded here.

## [2.1.0] — 2026-12-28

### Changed — npm trusted publishing in CI

- `.github/workflows/dsh-plugin-release.yml` now publishes the CI-built tarball
  to npm through GitHub Actions OIDC trusted publishing: the `release` job has
  `id-token: write` and runs on a GitHub-hosted runner with Node 24, npm
  `>=11.5.1`, `registry-url: https://registry.npmjs.org` and
  `npm publish dist/twinsearth-ai-prison-dsh-plugin-${version}.tgz --access public`.
  No long-lived npm token is used, and npm automatically attaches provenance
  attestations.
- No runtime code changed. Root manifest, market index (`publishTimestamp`
  2026-12-28T00:00:00Z) and READMEs are synced to 2.1.0; `engines.dsh` stays
  `>=0.2.0-0 <0.5.0-0` and the bundled CLI remains `aiprison 2.0.3`.

## [2.0.9] — 2026-12-28

### Changed — full support for DSH 0.4.0-rc.1

- `engines.dsh` widens from `>=0.2.2-0 <0.4.0-0` to `>=0.2.0-0 <0.5.0-0`,
  so every 0.2.x/0.3.x/0.4.x prerelease and release installs (including
  0.4.0-rc.1), while 0.5.0 prereleases stay refused. 0.4.0-rc.1's
  `evaluatePluginCompatibility` still checks `engines.dsh` with
  `semver.satisfies(runtime, range, { includePrerelease: true })`; evaluated
  with that version's own logic, 0.4.0-rc.1 is compatible. 2.0.8's upper
  bound `<0.4.0-0` refused it.
- No runtime code changed. Audited against the 0.4.0-rc.1 packages:
  `ctx.tools.register` still accepts a plain `ToolDefinition` and still
  requires `output { schema, render }` (all ten tools carry `stringOutput`);
  `ctx.inject(['connection'])` + `child.effect(() => child.connection.fetch
  .register(...))` matches how 0.4.0-rc.1's own `plugin-manager` registers
  routes; `pluginManager.listBundles/setBundleEnabled/removeBundle`,
  `tools.guard` and the `plugin-manager/operation` event are still present;
  the client still registers into `sidebar.panellist` and `main` through
  `ctx.slots.inject` / `ctx.slots.register` and registers locale dictionaries
  through `ctx.locale.register/bind`, the same way the 0.4.0-rc.1 `ui-sidebar`
  and `ui-layout` packages do (`sidebar.panellist` and `main` both exist).
  `ctx.on` is called with two arguments only, so the 0.4.0 EventOptions
  object change does not apply, and the removed
  `@deepseek-ai/dsh-agent-tool-presentation` package is not used anywhere.
- All ten tool definitions pass `@deepseek-ai/dsh-tools@0.4.0-rc.1`'s real
  `assertSupportedJsonSchema`, `projectToolSchema`, `validateJsonSchemaValue`
  and `defineTool` fallback checks; the manifest is evaluated with that
  version's own `evaluatePluginCompatibility`.
- Plugin-side release only: the bundled CLI remains `aiprison 2.0.3`.
- Root manifest, market index (`publishTimestamp` 2026-12-28T00:00:00Z) and
  READMEs are synced to 2.0.9.

## [2.0.8] — 2026-12-25

### Fixed — plain tool definitions carry real JSON Schema parameters

- `ctx.tools.register(definition)` forwards `parameters` to the model API
  untouched; only `defineTool()` compiles the implicit property-map DSL into a
  schema. 2.0.7 put the bare property map into `parameters`, so `format` stood
  at the schema root where the provider expects a string keyword and rejected
  the whole request: `Invalid schema for function 'ai_prison_versions': at
  '/format': {"type":"string","enum":["text","json","markdown"],"description":
  "..."} is not of type "string"` — every session offering the ten tools failed.
- All ten `ai_prison_*` definitions now wrap their property descriptors in the
  raw JSON Schema object `{ type: 'object', properties }` through a shared
  `objectParameters()` helper (`lib/tool-definitions/shared.js`). `format`,
  `from`, `to`, `audience`, `data_dir`, `confirm` and `source` live under
  `properties`; tools without options advertise `{ type: 'object', properties: {} }`.
- The legacy `defineTool` fallback unwraps `{ type: 'object', properties }`
  back to the property-map DSL before compiling, so both registration paths
  yield the same schema.
- Re-checked against `@deepseek-ai/dsh-tools@0.3.0-rc.2`: the 2.0.7 maps fail
  its `assertSupportedJsonSchema` (8 of 10; the two empty `{}` schemas pass),
  while the 2.0.8 definitions pass it 10/10, survive `projectToolSchema`, and
  compile through the real `defineTool` back to an identical schema.
  `validateJsonSchemaValue` accepts `{ format: 'json' }` and reports
  `"format" must be one of ["text","json","markdown"]` for `{ format: 'xml' }`.
- `test/tools-schema.test.mjs` pins the contract: every registered `parameters`
  is an object-rooted JSON Schema whose root keys are JSON Schema keywords, and
  `ai_prison_versions` keeps `format` inside `properties`.
- Plugin-only release: the bundled CLI stays `aiprison 2.0.3`.

## [2.0.7] — 2026-12-15

### Changed — full support for DSH 0.3.0-rc.2

- `engines.dsh` widens from `>=0.2.2-0 <0.3.0-0` to `>=0.2.2-0 <0.4.0-0`, so
  the whole 0.3.0 line (alpha, beta, rc — including 0.3.0-rc.2) installs, while
  0.4.0 prereleases stay refused. 2.0.6 refused every 0.3.0 build because its
  range stopped at `<0.3.0-0`.
- Tool calls resolve the session directory from `exec.agent.session` first (the
  0.3.0 Agent surface) and only then fall back to looking the agent id up in the
  Session store (0.2.x). Before, a runtime whose `Agent.id` no longer doubles as
  a session id would have fallen through to the process directory, and
  `--data-dir` would have pointed outside the profile's `.ai-prison`.
- Everything else was re-checked against the 0.3.0-rc.2 sources rather than
  assumed: `ctx.tools.register` with a plain `ToolDefinition` is still the
  registration path (the native/PTC roots consume the same registrations),
  `connection.fetch.register` still serves `/api/ai-prison/*`, and the client
  half still registers into `sidebar.panellist` and `main` through
  `ctx.slots.inject` with `ctx.locale.register` — the same calls DSH's own
  `ui-sidebar` and `ui-schedule` make at that tag. No DOM selectors are used,
  so the 0.3.0 slot markup rewrite does not reach the panel.
- All ten tool definitions pass the real `defineTool` validator from
  `@deepseek-ai/dsh-tools@0.3.0-rc.2`, and the manifest was evaluated with that
  release's own `evaluatePluginCompatibility`.
- Plugin-only release: the bundled CLI stays `aiprison 2.0.3`.

## [2.0.6] — 2026-12-11

### Fixed — the manifest admits DSH 0.2.3-alpha.4 again

- `engines.dsh` is now one range, `>=0.2.2-0 <0.3.0-0`, replacing
  `>=0.2.2-rc.3 <0.3.0-0 || >=0.2.3-alpha.1 <0.3.0-0`. It covers every 0.2.2
  prerelease and the whole 0.2.3 alpha/beta/rc line, including 0.2.3-alpha.4.
- The old two-branch range was meant to cover 0.2.3-alpha.4, and the evaluator
  DSH 0.2.3-alpha.4 ships (`semver.satisfies(runtime, range,
  { includePrerelease: true })`) accepts it; an install nevertheless reported
  the plugin as incompatible. 2.0.6 restates the requirement as one range and
  was re-checked against that evaluator for 0.2.3-alpha.4, 0.2.3-alpha.3 and
  0.2.2-rc.5: no unmet requirement.
- No runtime code change: the plugin uses none of the surfaces 0.2.3-alpha.4
  changed (aggregated `ctx.emit`, the Session split, the swap-able React
  module); the client still loads React through the module loader.
- Plugin-only release: the bundled CLI stays `aiprison 2.0.3`.

## [2.0.5] — 2026-12-09

### Changed — the panel says what this is, and version details stay folded

- The header subtitle is now four lines: the lead sentence
  "面向 AI Agent 的分级能力剥夺与行为矫正基础设施，" renders in bold red, followed by
  "阶段一：DSH插件", "阶段二：智能体Agent" and "阶段三：AGI&ASI" in the secondary colour.
- The top-right corner stacks two right-aligned rows: the three counters
  (online / active 7d / installs, 13px bold) above the version badge and the refresh button.
- Under version visibility, the per-release change lists are folded by default
  behind "展开变更详情" / "收起变更详情"; the audience tabs keep filtering the list.
- Plugin-only release: the bundled CLI stays `aiprison 2.0.3`.

### Added

- `test/client-render.test.mjs` asserts the folded default and the expanded list.
## [2.0.3] — 2026-12-01

### Fixed — the bundled CLI arrives executable

- npm tarballs are packed on Windows, where the filesystem has no executable
  bit, so every bundled macOS/Linux binary shipped as mode 0644. `spawn` then
  failed with EACCES and the panel reported "捆绑 CLI 尚未响应 / CLI 未就绪",
  with a healthy ledger misreported as a verify failure.
- `bundledCliPath()` now checks `X_OK` and restores `0755` on first resolve. A
  read-only install still surfaces the real EACCES through `runCli`, so the
  failure is never guessed at. Windows is unaffected.

### Added

- `test/cli.test.mjs` covers the 0644 → 0755 recovery on POSIX hosts; the Linux
  CI job exercises it.

## [2.0.2] — 2026-11-30

### Added — three counters

- The header pill now carries **online / active 7d / installs**
  (`在线 12 · 7日 87 · 安装 340`): `online` counts ids whose 399-minute lease has
  not expired, `active7d` counts ids seen in the last seven days, and `installs`
  is a monotonic counter of installation events. A missing value renders `—`
  rather than `0`; a missing `active7d` field from an older service also
  renders `—`.
- `stats-service/` (zero-dependency Node, Debian 12 + systemd) is now part of
  the repository, with the v2 state schema (`installCount`, `expiresAt`,
  `slotAt`) and an automatic v1 → v2 migration on start.

### Changed — lease protocol

- Heartbeats move from "every 6 hours, 15-minute online window" to a
  **399-minute lease plus a 3-hour broadcast cycle**. The server assigns each
  install a random reply slot in the 55%–95% span of the cycle, retries a missed
  slot three times inside a 4-minute window, then puts the install back into the
  queue for the next cycle. The client picks up its first lease 1–11 s after
  boot, honours `nextPollAfterMs` with ±2% jitter, retries failures at 5 / 15 /
  45 s, and a watchdog reconnects within 1–60 s after 400 minutes without a
  successful renewal. All timers are `unref`'d.
- Install identity is now an **installation-event token**: the first run in an
  installed tree writes `.install-token` (atomic `wx`, read back on `EEXIST`),
  so reinstalling into a fresh directory counts again. A read-only tree falls
  back to the old path hash, where reinstalls do not increment.
- `aiprison versions` adds the 2.0.2 row: 10 releases and 71 audience-visible
  changes (user 20 / ops 22 / dev 29).

### Fixed

- The 15-minute online window could never line up with the 6-hour heartbeat, so
  the panel showed `0` online except for 15 minutes after each boot. The lease
  model removes that mismatch.

## [2.0.0] — 2026-11-30

### Added — community counters

- The panel shows **online / installs** to the right of the version pill
  (`在线 12 · 安装 340`, `online 12 · installs 340`). Counts come from a
  read-only community endpoint through the local same-origin
  `/api/ai-prison/status` route, with a 60 s client-side cache; when the service
  is unreachable the badge renders `在线 — · 安装 —` at 55% opacity and the rest
  of the panel is unaffected. `aiprison_status` deliberately does not carry the
  counters, so the tool stays as fast as before.
- `lib/community.js` posts a heartbeat every 6 hours with three fields: a
  16-hex install id (SHA-256 of the plugin root plus hostname), the plugin
  version and the platform. No paths, prompts, usernames or ledger content are
  sent. `communityStats: false` or `communityEndpoint: 'off'` disables the
  feature completely, and the timer is `unref`'d so it never holds the process
  open.
- The counter service (`ai-prison-stats`, Debian 12 + systemd, zero-dependency
  Node) answers `POST /api/v1/heartbeat`, `GET /api/v1/stats` and
  `GET /healthz`; "online" means seen within 15 minutes, "installs" counts
  distinct ids, and the state file holds only id / version / platform /
  timestamps.

### Fixed — packaging (P0)

- `files` only listed `lib/*.js`, so the nine `lib/tool-definitions/*.js`
  modules added by the tools split never entered the tarball while
  `lib/tools.js` imported all of them — the published 1.9.9 package would have
  failed at import time. `files` now carries `lib/tool-definitions/*.js`; the
  packed file count goes 52 → **61**.
- `test/manifest.test.mjs` gains `every shipped lib module survives the files
  globs`: it compiles the `files` globs into a matcher and walks every
  `lib/**/*.js|.mjs`, so a future subdirectory cannot silently ship half a
  package again.

### Changed — version line

- The plugin moves to **2.0.0**, and the standalone CLI package
  `@twinsearth/aiprison` moves to **2.0.0** with it; the bundled CLI reports
  `aiprison 2.0.0`.
- `aiprison versions` adds the 2.0.0 row: 9 releases and 62 audience-visible
  changes (user 16 / ops 18 / dev 28).

## [1.9.9] — 2026-11-29

### Changed — version visibility placement

- The panel renders the **Version visibility** card last, after the L0–L5
  matrix, ledger, memory, plugin-prison and enforcement cards. The first screen
  stays on the operational state instead of opening with release history.
- The top-right version badge is now a button. Clicking it smooth-scrolls the
  panel to the version-visibility card; `aria-controls` and `aria-label` keep
  the action available to keyboard and screen-reader users.
- `aiprison versions` adds the 1.9.9 row: 8 releases and 52 audience-visible
  changes (user 12 / ops 15 / dev 25).

### Verification

- `go vet -work ./...` and `go test -work ./...` PASS across 15 packages.
- Plugin suite 178/178 PASS; coverage 85.72% lines / 79.45% branches / 84.30%
  functions.
- `release-check` 11/11; `npm pack` ships 52 files. The published GitHub /
  npm tarball (CI build, Go 1.24) is **7.79 MB compressed / 18.98 MB unpacked**
  (7,794,296 B, SHA256 `f16aff02…1ee641`); the local Go 1.27 pack measures
  9.39 MB / 22.58 MB for the same 52 files — a toolchain difference, not a
  file-list one.

## [1.9.8] — 2026-11-29

### Added — version visibility

- `aiprison versions` renders the release history compiled into the CLI as a
  version × audience matrix: `text` (default), `json`, `markdown` and a
  standalone `html` page. `--from` / `--to` narrow the range and
  `--audience user|ops|dev` filters the changes. The command never reads,
  creates or replays a data directory.
- The tenth DSH tool `ai_prison_versions` exposes the same report inside a
  session, and `GET /api/ai-prison/versions` serves it to the panel with a 30 s
  cache. The panel gains a **Version visibility** card with per-release counts
  and change lists that filter by audience in place.
- The history is backfilled 1.9.2 → 1.9.8 and tagged by audience: `user`
  (panel and agent tools), `ops` (ledger, memory, recovery) and `dev` (code,
  tests, build, release). `docs/VERSION-VISIBILITY.md` carries the generated
  matrix.

### Verification

- New Go tests pin the matrix totals (user 11 / ops 15 / dev 25), the range and
  audience filters, the three textual formats, exit code 2 for bad arguments
  and the guarantee that `versions` leaves the data directory untouched.
- Plugin suite: 177/177. Release check: 11/11. Go: 15 packages ok, 176 tests
  pass, 0 fail, `go vet` clean, `cmd/aiprison` coverage 75.6%. Windows ARM64
  cross-build carries PE machine `0xAA64` (real hardware stays out of scope).
- The bundled CLI stays at 1.0.9 and reports `commit: dsh-plugin-v1.9.8`.

### Fixed — documentation

- README and `docs/SUPPLY-CHAIN.md` now quote the measured artifact sizes
  (9.4 MB packed / 22.6 MB unpacked; 1.5–1.7 MB per platform-lite tarball)
  instead of the stale 1.9.4 numbers.

## [1.9.7] — 2026-11-28

### Added — quality gates that can fail

- `cmd/aiprison` exposes `runCLI` for testability; nine CLI test functions
  cover the full configuration surface, exit codes 0/1/2, demo/verify/inspect/
  repair-tail/drill/watchdog/metrics and `shortHash`. Package coverage: 71.1%.
- Clean checkouts build the host binary through `pretest`; manifest and status
  tests skip explicitly when a platform binary is absent instead of failing
  with a misleading red.
- Linux full `go test -race ./...`: 15 packages PASS. DSH Host Loader
  `0.2.2-rc.5` boots, returns HTTP 200 and serves the 41,445-byte panel plus
  44,582-byte `client.js`.
- Windows ARM64 is covered by cross-build plus PE machine `0xAA64`; real
  Windows ARM64 hardware is out of scope by explicit decision.

### Verification

- Windows clean checkout: 174 pass / 1 skip / 0 fail. Linux clean checkout:
  170 pass / 5 skip / 0 fail. Main plugin suite: 175/175. Release check: 11/11.

## [1.9.6] — 2026-11-27

### Added — explicit committee charter amendments

- The four mandatory seats remain non-removable by default. A removal is only
  possible through an explicit charter amendment supplied at startup.
- An amended charter must be a non-empty subset of the four mandatory seats,
  keep at least two seats, exclude `affected_node`, carry `--charter-reason`,
  and be covered by the actual roster.
- Each case ledger records `charterReason` (omitempty) when an amendment is in
  force, so the reason travels with every case.

### Verification

- Charter matrix: 26/26 PASS. Default ledger size and sha are unchanged.

## [1.9.5] — 2026-11-27

### Added — bounded memory and watchdog bridge

- `FileStore` keeps a hot window (default 8 segments = 2,048 records) and
  replays cold segments on demand; the audit chain retains 1,024 event bodies
  and 144-byte summaries for older events.
- New CLI commands `ingest-watchdog` and `metrics`, plus the ninth DSH tool
  `ai_prison_watchdog_bridge`, incrementally ingest watchdog incidents and
  return merged ledger/watchdog metrics.

### Fixed — no panic, no dropped errors, explicit concurrency contract

- `hashRecord`, `storeRecord` and `hashOf` return errors instead of
  panicking; `Chain.Append` fail-closes and `Verify` reports `chain poisoned`.
- Pipeline and persistence errors are propagated with context; `Close` no
  longer drops the store error.
- System maps move behind `sysState` (`sync.RWMutex`) with a documented
  concurrency contract.

### Verification

- Robustness matrix: 29/29 PASS. Plugin suite: 175/175. Release check: 11/11.

## [1.9.4] — 2026-11-27

### Added — configurable runtime surface

- `aiprison config` plus 11 flags and matching `AIPRISON_*` environment
  variables expose segment size, per-append sync, file mode, clock, quota,
  custody threshold, monitor threshold and committee seats.
- Defaults reproduce the 1.9.3 ledger byte-for-byte: 80 records, 53,235 B,
  sha256 `2604C53B66E820AF4A18DA3CCC97F492540CAFEB4C31FD0C1418D4CCFDEF6FC0`.
- `--clock` now governs every emitted timestamp, not only the ledger `at`
  field; the fixed clock no longer leaves other timestamps on wall time.

### Fixed

- The plugin tool whitelist runs before CLI resolution, so an authorization
  denial is no longer silently downgraded to `cli-missing`.

### Verification

- Config matrix: 47/47 PASS. Default and configured ledgers both re-verify.

## [1.9.3] — 2026-11-25

### Fixed — ledger repair is now byte-exact and crash-safe

- `repair-tail` keeps the `\n` that terminates the last committed record, so a
  repaired segment is byte-identical to its pre-tear state and stays appendable.
  1.9.2 dropped that newline, which turned a 7-byte torn tail into a
  53,323 → 53,322 B file whose last record had no terminator, and reported
  "removed 7 bytes" while the file had actually lost 8.
- The repair rewrite is published through a temp file plus atomic rename instead
  of `O_TRUNC` in place. A crash during repair can no longer widen a few torn
  bytes into a fully truncated segment; a leftover `.seg-*.tmp` is discarded on
  the next open.
- `segmentForSeq` now names the segment that actually holds the failing sequence
  (the last segment whose start is ≤ seq). Multi-segment ledgers no longer blame
  `seg-0000000000.log` for a fault that happened in a later segment.

### Tests

- New `internal/store/repair_test.go`:
  `TestRepairTornTailRestoresExactBytes` (restores the exact bytes, keeps the
  trailing newline, leaves no temp file, stays appendable and re-verifies),
  `TestRepairTornTailLongerTail`, and `TestIntegrityErrorNamesTheRightSegment`
  (fails against the 1.9.2 attribution logic, passes after the fix).

### Packaging

- CLI stays at **1.0.9** (same feature set); the bundled six-platform binaries
  are rebuilt against this release, so `aiprison version -v` reports a
  different `commit:` than the 1.9.2 build and the two builds stay
  distinguishable.

## [1.9.2] — 2026-11-25

### Fixed — data safety and platform truth

- `reset` now probes the resolved CLI before touching the ledger; a missing
  `cliPath` returns 409 and leaves `seg-*.log` untouched. Ledger segments move
  to `<data_dir>/.trash/<UTC>/` instead of being deleted.
- macOS crash logs resolve to Electron's `~/Library/Logs/DeepSeek Harness`
  (journal remains under `~/Library/Application Support/@deepseek-ai/dsh-desktop`);
  Windows/Linux use their Electron `logs` roots. `DSH_LOG_DIR` and
  `DSH_JOURNAL_DIR` override both.
- Memory thresholds expose `nominal`, `effective` and `display`; MemoryCard
  reads `watchdog.waterline` instead of recomputing 30/70/95 from heap bytes.
  6 GB hosts now display 2.7/3.6/4.7 GB (4 GB: 2.62/3.22/3.42 GB).
- Budget remediation no longer claims a pending-boot consumer that the shipped
  package does not have; the panel shows `consumer:'none'` and the manual step.

### Fixed — silent failures and asymmetric boundaries

- Budget probing sets `probeRunning` before the first await, always clears it
  through `try/finally`, and ignores stale generations after a restart.
- Panel polls use an AbortController and skip while a request is in flight;
  watchdog actions validate `response.ok && payload.ok` and surface the error.
- Quarantine remediation and `heap6g` survive a restart; a
  `heap6g-request.json` on disk wins over a stale state file.
- Agent tools reuse the panel's `resolveAllowedDataDir`; `/etc` and arbitrary
  directories return `data-dir-not-allowed`. `demo`, `drill` and `repair-tail`
  require `confirm: true`. `ai_prison_levels` no longer advertises an unused
  `data_dir`.
- Crash enforcement retries with exponential backoff to 30 seconds, so a
  plugin manager that arrives after 500 ms still gets the plan; degraded is
  only reported on a real timeout.
- Tamper policy `alert` now records a notification event distinct from
  `observe`, instead of behaving identically.
- `all-third-party` closes at most five third-party plugins per check and lists
  the rest as `thirdPartyPending`; the panel shows the impact scope.
- README thresholds and SUPPLY-CHAIN package sizes are asserted against the
  code and the measured tarball.

### Changed — cleanup and docs

- Removed the dead boot-watch ternary, the contradictory PrisonCard empty
  state, the double TopN computation, and the hand-written action list in the
  400 error. `docs/DETAIL*.md` now carry a real body after the preview image.
- Added regression tests for the missing-CLI reset, platform paths, threshold
  display, budget recovery, late manager, alert/observe difference, persistence,
  agent allow-list, confirmation, third-party cap and documentation constants.
  v1.9.2 ships the rebuilt six-platform CLI binaries (CLI 1.0.9).

### Fixed — build metadata drift

- `Makefile` now derives `VERSION` from `cmd/aiprison/main.go` instead of
  defaulting to `1.0.0`; `make smoke` can no longer silently rebuild a
  mislabelled binary.
- `scripts/build-binaries.mjs` imports `node:fs`, so the no-env local build can
  resolve the declared CLI version instead of throwing "cannot determine".

## [1.8.0] — 2026-11-21

### Added — external memory supervisor

- `lib/supervisor.js`: pure decision logic — thresholds derived from the host
  heap cap (warn 73% / kill 93%), one-shot `request-exit`, `graceMs` before
  `kill`, and seven-way post-mortem attribution.
- `scripts/aiprison-supervise.mjs`: standalone process that samples the host
  RSS and CPU seconds from the OS, writes a JSONL curve plus
  `supervisor-verdict.json`. Hidden by default: observe-only unless
  `--confirm-kill` is passed.
- Covers the two blind spots of the in-process watchdog: growth while the JS
  thread is synchronously blocked, and growth before the plugin loads.

### Fixed — real-machine attribution

- The CLI now actually calls `classifyExit` when the host disappears; before
  this it only wrote `host-exited`, so attribution existed solely in unit tests.
- `sync-blocked` no longer requires a sampling gap of three intervals, which
  cannot happen in practice (the next tick after death is one interval away).
  The reachable signature is a peak between the warn and kill lines with the
  CPU pegged (≥ 0.8), which is what a stalled host looks like from outside.
- Added `exit-requested` (we asked it to quit and it did — not a crash) and
  `supervisor-kill` (a forced kill is attributed to the supervisor).

## [1.7.7] — 2026-11-19

### Fixed

- The crash-plan level is recomputed from the crashes inside the 10-minute
  window instead of showing a stale persisted level (a fresh profile with no
  recent crash now shows L0, not yesterday's L2).
- `ai_prison_watchdog_status` now returns the `crashPlan` object (level, window,
  reset time, next level, steps and last plan), matching the panel.

## [1.7.6] — 2026-11-19
## [1.7.6] — 2026-11-19

### Added — crash degradation plan (crashForensics v2)

- Explicit L1–L3 plan preview in the snapshot and the Enforcement card:
  current level, crashes inside the 10-minute window, the 30-minute stability
  reset, the next level and which steps are active.
  - **L1** isolate the attributed (or in-flight) plugin; unknown attribution
    records the plan without killing anything.
  - **L2** L1 + close plugins changed since the clean baseline (without a
    baseline only the attributed target is closed).
  - **L3** safe mode: keep the clean baseline and close every newer plugin;
    without a baseline, close every non-official third-party plugin.
- Escalation raises a forced `crash-escalation` notification; 30 minutes
  without a crash records `crash-reset` and returns to L0.
- Plans now record `targets`, `keep`, `applied`, `executedAt` and a
  `fallback` (`observe-only` / `changed-set` / `safe-mode`).
- `pending-boot.json` never downgrades an existing plan level.
- Crash enforcement waits for `pluginManager` and the first scan runs on the
  next microtask, so the initial plan can close plugins instead of seeing an
  empty bundle list.

### Added — per-plugin memory tiers in the plugin prison

### Added — per-plugin memory tiers in the plugin prison

| Occupancy | Action |
|---|---|
| ≥ 300 MB | warning incident (`plugin-memory` warn) |
| ≥ 500 MB | throttle: add-memory plugin operations are denied (target growth ≤ 1 MB/s) |
| ≥ 1000 MB | force close (quarantine + pending-boot) |
| ≥ 2000 MB | force uninstall via `pluginManager.removeBundle` (fallback: force close) |
| ≥ 3000 MB | close every third-party plugin (official/installation plugins excluded) |

- The panel Enforcement Top5 table gains a **memory tier** column with the current
  occupancy; the incident list and remediation text explain each tier.
- Occupancy uses the measured module-load budget plus child RSS when available,
  falling back to the operation estimate. Actions only run in enforce mode;
  observe mode records tier changes.
- Tiers are recomputed after each heap sample; escalation is one-way per run
  (a lower reading does not release a closed/uninstalled plugin).

## [1.7.5] — 2026-11-19
## [1.7.5] — 2026-11-19

### Changed

- Memory watch waterline is now percentage-banded instead of level-text:
  **≤30% relaxed (green), 31–70% normal (blue), 71–95% warning (yellow),
  ≥96% danger (red)**. The card shows the band label with the current percent
  and the progress bar uses the band color; the internal waterline level still
  drives enforcement/rollback logic and is unchanged.

## [1.7.4] — 2026-11-19
## [1.7.4] — 2026-11-19

### Changed

- Enforcement card: the Top5 action button now reads **立即缉拿 / Arrest now**
  (previously 立即关闭 / Close now), and its confirmation prompt uses the same
  wording. The underlying action is unchanged (close the plugin); only the
  AI-Prison-themed label changed.
- Enabling a quarantined plugin from the UI is immediately closed again and raises
  a tray notification: **请到 AI 监狱释放该插件！再开启。** The reminder is forced
  even when general notifications are off (rate limited per kind).
- Header version pill shows the **plugin version** (`AI Prison vX.Y.Z`) instead of
  the bundled aiprison CLI version; the CLI version stays in the footer. Before,
  the pill always read `aiprison 1.0.9` regardless of plugin releases.

## [1.7.3] — 2026-11-19
## [1.7.3] — 2026-11-19

### Added

- **Official tool API**: tools register through `ctx.tools.register(plainDefinition)`
  first (Host `ToolDefinition` contract); `defineTool` from
  `@deepseek-ai/dsh-tools` is now only a legacy fallback, so registration no
  longer depends on installation-path guessing.
- **Artifact attestation**: the release workflow attests the npm tarball, the
  six platform-lite tarballs and `SHA256SUMS` (`actions/attest-build-provenance`).
- **SignPath OSS signing wired**: conditional workflow steps upload the Windows
  CLIs, request Authenticode signing (wait for completion), replace the binaries
  and continue; without SignPath variables the build stays unsigned with an
  explicit warning. Setup, variables and verification are documented in
  `docs/SUPPLY-CHAIN.md`.
- **Full-platform distribution**: the release also builds six platform-lite
  tarballs (1.37–1.56 MB each) next to the all-platform tarball, with checksums
  and attestation; the npm package layout is unchanged.

### Fixed

- `scripts/pack-platform.mjs` gained `--all`, exported argument parsing, target
  suffixes and three tests; release assets no longer overwrite each other.

## [1.7.2] — 2026-11-19
## [1.7.2] — 2026-11-19

### Fixed

- Entry-based installation anchors accept a non-absolute `argv[1]`; the 1.7.1
  tag accidentally shipped without this portability change, so the harness
  tests failed on ubuntu CI.
- `manifest.test.mjs` normalizes CRLF before comparing the embedded market icon
  with `icon.svg`; `patch-docs.test.mjs` accepts `\r?\n` row separators, so a
  Windows checkout with `autocrlf` no longer fails those assertions.

### Note

- 1.7.0 and 1.7.1 reached npm but their tag-triggered GitHub Releases failed on
  the two test portability issues above; 1.7.2 is the complete three-channel
  release.

## [1.7.1] — 2026-11-19
## [1.7.1] — 2026-11-19

### Fixed

- The new entry-based installation anchors required an absolute `argv[1]`; on
  POSIX CI that test/assert failed (the harness tests only passed on Windows).
  The anchor now accepts any entry path and still requires a DSH/app.asar
  segment, so it is portable.
- The release `windows-latest` job and the continuous `dsh-plugin-ci` jobs now
  build the six bundled CLIs before running tests, so the manifest checks can
  run outside the main package job.

### Note

- 1.7.0 was published to npm, but its tag-triggered GitHub Release failed on
  the harness test above. 1.7.1 is the complete three-channel release.

## [1.7.0] — 2026-11-19
## [1.7.0] — 2026-11-19

### Changed — structural cleanup and safer defaults

- **watchdog-runtime split** into `watchdog-core / persistence / sampler / enforcement / crash / budget / api / snapshot`;
  the orchestrator dropped from 1,072 to 332 lines. Public API unchanged
  (`createWatchdog` return shape and the `watchdogSnapshot` re-export).
- **RSS child scan is opt-in**: only `rssScan: true` starts the 60 s scan; the
  subprocess-service path is exported as `scanViaService()` and covered by tests.
- **i18n single source**: runtime strings live only in the `client.js` inline
  dictionaries (77 keys per language); `locale/*.json` keeps market metadata only.
- **Docs/tool surface**: README documents all 8 `ai_prison_*` tools, patch/loader
  comments describe enforce-first defaults, and a docs-consistency test guards it.
- **Enforcement visibility**: `snapshot.pendingBoot` reports
  `consumer: none` / `appliesNextBoot: false`; the panel warns that only the
  current run’s in-process isolation applies. No external consumer ships.
- **Tamper policy** defaults to `observe` (library and runtime, unknown values
  fail safe); only `restore` rewrites profile files.

### Fixed

- HTTP `data_dir` is restricted to the configured ledger or `<cwd>/.ai-prison`
  (403 `data-dir-not-allowed` before any CLI call); `POST /run` is throttled to
  one execution per second (429 + `retryAfterMs`).
- `heap6g` requests are written to the profile state directory
  (`heap6g-request.json`) instead of the old hardcoded `E:/ToFuture` path, and
  the response marks `consumer: external-launcher-required`.
- `prunePluginState()` removes operations/budgets/ranking/RSS for uninstalled or
  version-changed bundles, so Top5 and budgets no longer go stale.
- `state.json` is replaced atomically; `incidents.jsonl` rotates to the last
  2,000 lines atomically instead of 500.
- Startup-watch thresholds are derived from the heap cap (4 GB → 2,007 MB,
  6 GB → 3,011 MB) instead of two hard-coded constants.
- Removed the tracked `.tmp-watchdog-*` scratch directories; added
  `dsh-plugin/.gitignore`.

### Tests and CI

- Test suite: 89 → **120 tests** across 27 files, including watchdog failure
  modes (startup OOM, exit-1, L3 escalation, observe mode), persistence,
  pruning, API throttling and the subprocess-service contract.
- `npm run coverage` gates lines 70 / branches 65 / functions 75 (currently
  74.35 / 70.85 / 79.26); the release workflow runs it on ubuntu and adds a
  `windows-latest` job for the Windows-only code paths.

## [1.6.1] — 2026-11-19
## [1.6.1] — 2026-11-19

### Fixed
- 1.6.0 shipped `watchdog-runtime.js` calling `createBootWatch` without importing
  `./boot-watch.js`, so the watchdog degraded with "createBootWatch is not defined"
  and the startup watch never started. The import is restored and a regression
  test (`test/watchdog-imports.test.mjs`) now asserts every helper module the
  runtime calls is imported.

## [1.6.0] — 2026-11-18
## [1.6.0] — 2026-11-18

### Added — startup watchdog, safe boot and panel 6 GB control

- **bootWatch**: 500 ms heap sampling from watchdog activation to the clean
  baseline, written to `.ai-prison-watchdog/run-<start>.jsonl` (last 5 kept) so a
  post-crash boot or the guard can inspect the curve even when the host died.
- **Startup thresholds**: growth > 150 MB/s or total > 2.0 GB (4 GB host) /
  > 3.0 GB (6 GB host) writes a safe-boot plan (base + web-app + ai-prison) and
  records a `startup-memory` incident; the guard enforces it on next launch.
- **Guard v2**: startup-phase OOM in the newest crash log forces that safe boot,
  moves the ai-prison bundle to position 2, applies pending-boot plans, updates
  the 6 GB heap patch from a flag file, and logs the last startup curve.
- **Panel 6 GB control**: the Enforcement card can request/cancel "6 GB heap on
  next launch"; the request is a flag file the guard consumes.
- **Safer defaults**: RSS child scan and automatic budget probes are now **off**
  unless explicitly enabled (`rssScan: true`, `probeAuto: true`); notifications
  stay off. This also removes the 1.5.x periodic subprocess spawns from startup.
- `ai_prison_watchdog_status` now reports `boot` (run file, peak, trigger) and
  `heap6g`.

### Note
- The panel heap toggle only takes effect on the next launch through the guard,
  because the archive is locked while DSH runs.

## [1.5.4] — 2026-11-18
## [1.5.4] — 2026-11-18

### Fixed — RSS diagnostics were invisible

- `state.json` and `ai_prison_watchdog_status` now carry `rss`, `rssAt`,
  `rssError`, `rssStats`, `rssServiceError` and `rssAttempts`, and the values are
  restored on reload. Before this, a working (or failing) scan could not be
  observed outside the panel route.

## [1.5.3] — 2026-11-18
## [1.5.3] — 2026-11-18

### Fixed — CI

- The RSS scanner tests exercise a Windows-only code path; they now skip on the
  ubuntu release runner instead of failing there. The parser test still runs on
  every platform.

## [1.5.2] — 2026-11-18
## [1.5.2] — 2026-11-18

### Fixed — child RSS scan is observable and prefers the Host subprocess service

- The scan now runs through `ctx.subprocess` (collected stdout, abort signal,
  grace) and falls back to a direct spawn only when that service is absent;
  both paths share one parser (`lib/rss.js`).
- Failures are no longer silent: the watchdog records `rssError`, sets
  `degraded`, emits one `rss-scan-failed` incident per run and stamps `rssAt`
  on every attempt. The service error is kept in `rssServiceError`.
- The parser hardens matching (`node_modules\\@scope\\name` and
  `node_modules/@scope/name`), skips the host/skip marker and exposes
  `rssStats {lines, matched, names}`.
- Tests: `test/rss.test.mjs` covers Windows/posix paths, host exclusion and
  self-pid exclusion.

## [1.5.1] — 2026-11-18
## [1.5.1] — 2026-11-18

### Fixed — Top5 v2 child RSS attribution never matched

- The scanner filtered process command lines by the profile path, which matched
  the host and the local subprocess runner but not plugin children, and it built
  Windows needles from `@scope/name` without converting the scope separator.
- It now scans every process with a command line, skips the host itself and
  `dsh-desktop-host` children, and matches
  `node_modules\\@scope\\name` / `node_modules/@scope/name` for each enabled
  plugin, so `xray-core`, the w2m runner and similar children are attributed.
- `rssAt` is written even when nothing matches, and `rssScan: false` disables the
  scan.

## [1.5.0] — 2026-11-18
## [1.5.0] — 2026-11-18

### Changed — profile tamper monitor is dry-run (observe) by default

- `tamperPolicy` now accepts `observe` (default), `alert` and `restore`. In
  `observe` the monitor still snapshots the five critical files, backs up the
  drifted bytes to `tampered/` and records an L1 plan/incident, but **never
  restores the file, never quarantines and never closes a plugin** — the
  dry-run stage requested before turning the guard on.
- `alert` records only as well; only an explicit `tamperPolicy: "restore"`
  restores the bytes and applies L1 enforcement.
- The panel line now shows the active policy, and the tool snapshot carries it.

### Added — Top5 v2 (child RSS, EWMA, stable order)

- Every 60 s the watchdog scans the process table (Windows) and attributes the
  working set of processes whose command line references
  `profiles/desktop/node_modules/<plugin>` to that plugin (`rssMB`).
- Top5 scores `module-load/operation estimate + child RSS`, smooths RSS with an
  EWMA (alpha 0.35) and only reorders when a score moved more than 20 %, which
  stops the list from jumping on every sample.
- The panel Top5 table gained a child-RSS column; the tool snapshot exposes
  `rss` and `rssAt`.
- A pre-freeze heap snapshot is intentionally not taken: at 4.5 GB of a 6 GB
  heap the snapshot's ~2x temporary cost would OOM the host, so freeze keeps
  using the measured/estimate/RSS data.

### Added — optional desktop notifications

- `config: { notify: true }` turns on a Windows tray-balloon notification for
  freeze, pause, quarantine, tamper, crash-enforcement and budget incidents
  (rate limited per kind, 60 s; disabled by default). The watchdog does not
  depend on it: failures are ignored.

### Notes
- The monitor stays a module inside the watchdog row rather than a separate
  loader row: it runs in the same host process either way, and keeping it in
  the row avoids a second loader entry whose failure would silently remove the
  status API as well. It can already be disabled with `tamperMonitor: false`.

## [1.4.7] — 2026-11-18
## [1.4.7] — 2026-11-18

### Added — panel/remote operations roll back while paused or frozen

- The 5 GB freeze (and the 3.9 GB pause without a confirmation) now also covers
  operations started from the panel or the web UI, not just the agent tool:
  after an additive operation settles, the watchdog immediately disables that
  bundle and records a `freeze-rollback` / `pause-rollback` incident. Release
  operations (disable/remove) and a confirmed pause grace window stay allowed.
- The panel's "Measure plugin budgets now" button is disabled while frozen,
  because each probe spawns a child process.

### Fixed — tamper monitor no longer flags the manager's own writes

- The operation-window suppression was ±5 s around settle, but pnpm may write
  package.json / pnpm-lock.yaml later than that, so installs of 1.4.5/1.4.6 were
  repeatedly "restored" by the tamper monitor and some installs failed.
- Any drift within 120 s after the last plugin operation is now treated as a
  manager write; the mtime window still applies to older operations. Real
  out-of-window edits (manual scripts) are still detected and restored.

### Tests
- New `test/watchdog-freeze.test.mjs`: freeze rollback, pause rollback with and
  without grace, and release-class operations never rolled back.

## [1.4.6] — 2026-11-18
## [1.4.6] — 2026-11-18

### Added — structured reason / impact / steps / release text

- New `lib/remediation.js` explains every enforcement action in four fixed
  sections: why it happened, what it affects, what to do (numbered steps) and how
  the plugin leaves the prison.
- Freeze, pause and every quarantine reason (hot-ops, crash, budget, tamper) now
  carry a `remediation` object in the incident, the quarantine entry and the
  crash/tamper plan.
- The panel "Plugin prison" renders it under each jailed plugin (title, why,
  impact, numbered steps, release path); the agent tool returns the same object.
- Tests cover every remediation reason and the quarantine payload.

### Notes
- This completes the three follow-ups requested for the probe work: the probe
  publish fix and the full background probe queue shipped in 1.4.3/1.4.4; this
  release adds the operator-facing explanation.

## [1.4.5] — 2026-11-18
## [1.4.5] — 2026-11-18

### Fixed — tamper monitor false positives (important)

- The first tamper monitor attributed writes at **poll time**, not at write time, so
  a legitimate plugin-manager write (install/enable rewrites package.json and
  pnpm-lock.yaml) was classified as tampering 30 s later. That closed and jailed
  plugins after every install.
- Operation windows are now recorded on `started`/`settled` and matched against
  each changed file's **mtime** (±5 s), so a manager write stays legitimate even
  when the poll happens after the window closed.
- One-time migration: tamper quarantine persisted by 1.4.3/1.4.4 is cleared with
  an audited `migration` incident instead of re-closing those plugins on boot.

### Fixed — budget probe could not import plugins that use harness peers

- `budget-child.mjs` now resolves `@deepseek-ai/*` and `cordis` from the DSH
  installation via `module.registerHooks`, so plugins like `dsh-context` that
  import `@deepseek-ai/dsh-session` at module scope can be measured.
- Also fixed a wrong `pathToFileURL` import that broke the probe child entirely.

### Tests
- mtime operation-window suppression, legacy tamper-quarantine migration, and the
  probe child import path are covered by the test suite (70 tests total).

## [1.4.4] — 2026-11-18
## [1.4.4] — 2026-11-18

### Fixed — per-plugin budget probe actually works end to end

- The probe now covers **every enabled, non-exempt bundle without a current
  measurement** (not only plugins installed/enabled in the last 30 minutes),
  scheduled after boot (max 5 per run) and retried after failures (error entries
  older than 10 minutes, up to 5 attempts).
- Budgets are version-aware: an entry measured for another version, without a
  version, older than 7 days, or failed is treated as stale and re-measured.
- A manual "Measure plugin budgets now" button in the Enforcement card and a
  `probe` action on the watchdog route run the queue immediately (up to 15
  targets) and report `probeProgress`.
- The measured module-load MB **wins over operation estimates in Top5** and is
  labelled `source: "measured"`; operation-derived rows stay `estimate`.
- >500 MB still quarantines, closes and queues the plugin in
  `pending-boot.json`; 300–500 MB records a warning only.
- Tests: `test/watchdog-budget.test.mjs` covers the 600 MB quarantine path,
  the 420 MB warning path with measured Top5, and failed-probe retry counting.

## [1.4.3] — 2026-11-18
## [1.4.3] — 2026-11-18

### Added — profile tamper monitor (requirement 3, the missing half)

- **Hash watch of the critical profile files** (`package.json`,
  `cordis.patch.yml`, `cordis.yml`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`):
  a baseline with the original bytes is captured at watchdog start, the files are
  re-hashed every 30 s, and the first 15 s after startup are treated as normal
  startup writes.
- A drift **outside a plugin-manager operation window** (±4 s around
  started/settled) is tampering: the changed bytes are copied to
  `.ai-prison-watchdog/tampered/<ts>/`, the original bytes are restored by
  default (`tamperPolicy: 'alert'` keeps the change), and an L1 plan is
  attributed from the operation journal (in-flight install/enable first). In
  enforce mode the attributed plugin is quarantined, closed and queued in
  `pending-boot.json` for the external guard.
- New `tamper` block in the watchdog snapshot/tool output, and a "Profile
  watch" line in the panel Enforcement card.

### Fixed
- `lib/budget-child.mjs` was missing from the npm package (`files` only
  matched `lib/*.js`), which made every per-plugin budget probe fail with
  "Cannot find module". `files` now ships `lib/*.mjs` too.

### Tests
- New `test/tamper-monitor.test.mjs`: snapshot/diff/restore, real runtime drift
  detection with restore, operation-window suppression, and the alert policy.

## [1.4.2] — 2026-11-18
## [1.4.2] — 2026-11-18

### Added
- Panel scrolling: the AI Prison page is a bounded scroll container now
  (`height/maxHeight: 100%`, `overflow-y: auto`, thin scrollbar gutter,
  `overscroll-behavior: contain`), so the page shows a vertical scrollbar and
  the mouse wheel scrolls the card list instead of clipping the content.

### Fixed
- CI: `test/harness.test.mjs` asserted Windows separators and failed on the
  ubuntu runner. The test now builds expectations with `path.join`, so the
  release workflow passes on every platform.

## [1.4.1] — 2026-11-18
## [1.4.1] — 2026-11-18

### Fixed — tools vanished after switching the host to the real-Node runtime

- `lib/harness.js` resolved `@deepseek-ai/dsh-tools` only from paths next to
  `process.execPath`. When the desktop host runs on the bundled Node with the
  runtime extracted to `resources/dsh-runtime/dsh`, `execPath` no longer sits
  next to the app, so `defineTool` was unavailable and `ai_prison_*` tools were
  never registered (the watchdog row kept running).
- `installationAnchors` now also checks `DSH_INSTALL_DIR` and the host's second
  argument (the runtime root) before the legacy desktop paths.
- New `test/harness.test.mjs` covers extracted-runtime, argument fallback and
  Electron-as-Node layouts.

## [1.4.0] — 2026-11-18
## [1.4.0] — 2026-11-18

### Added — P2 crash enforcement + per-plugin budgets, P3 external guard

- **Crash enforcement (requirement 3/4)**: `crashFallback` defaults to `enforce`
  now. A crash attributed to a plugin quarantines it, disables it live, and with
  L2/L3 also closes the bundles that exceed the clean baseline (L2) or everything
  outside the baseline (L3, never below base + web-app). Plans persist in
  `state.json`, a machine-readable `pending-boot.json` is written for the
  external guard, and quarantined targets are re-disabled on the next boot.
- **Per-plugin startup budget (requirement 1)**: a new isolated probe
  (`lib/budget-probe.js` + `lib/budget-child.mjs`) spawns the bundled Node with
  `--expose-gc`, imports one plugin package from the profile and reports its
  retained module-load delta. Plugins installed or enabled in the last 30 minutes
  are probed automatically after boot (max 5, only at the `ok` waterline);
  results land in `budgets` inside `state.json`. Above 500 MB the plugin is
  quarantined and closed (pending the next boot for a hard block); above 300 MB
  an incident is recorded.
- **External guard (P3)**: `E:ToFuture	oolsaiprison-guard.ps1/.cmd` runs before
  DSH, reads `pending-boot.json`, backs up the profile `package.json`, removes
  the bundles that must stay closed (or keeps only the L3 baseline), and then
  launches DSH. It is the only component that can break an import-phase crash
  loop, where the in-process watchdog never runs.

### Fixed
- Watchdog probes keep the event loop alive no longer (timer `unref`), keeping
  the test suite fast and the host responsive.

## [1.3.0] — 2026-11-18
## [1.3.0] — 2026-11-18

### Added — P1 enforcement (requirements 2, 3, 4 dry-run, 5)

- **Memory waterline enforcement**: warn 3 GB, pause 3.9 GB (needs a panel
  second confirmation, 10-minute grace), strong warning 4 GB, freeze 5 GB on a
  6 GB host. Thresholds stay cap-relative on a 4 GB host. Hysteresis keeps a
  frozen host frozen until the heap drops below the block line minus 300 MB.
- **Hot-operation jail (requirement 2)**: `plugin-manager/operation` settled
  records are counted per target (install/remove = 1, enable = 1, disable = 0.5,
  failed/cancelled ignored, base bundles and the watchdog itself exempt). More
  than five in one run auto-disables the target through
  `pluginManager.setBundleEnabled`, quarantines it for the rest of the run and
  audits every step. Quarantine is released by restart or by the panel
  "Release" action; the agent-facing `plugin_manager` tool is denied while a
  target is jailed.
- **Tool guard**: frozen/paused states deny mutating `plugin_manager` actions
  with a reason (read-only actions stay allowed; the panel keeps release
  actions for the Top5 close buttons).
- **Crash attribution (requirement 3, dry-run)**: new crash logs are parsed for
  `hostRunId`; the plugin-operation journal is matched by that run id and the
  last changed plugin is picked (in-flight install/enable first, then the latest
  settled install, then the latest settled enable). The result is recorded as an
  L1 plan and an incident; nothing is closed until the user confirms enforcement.
- **Baseline (requirement 4, dry-run)**: a clean run records its enabled bundle
  set after 60 s without crashes, waterline trouble or quarantine; escalation
  counters L1→L2→L3 persist across restarts.
- **Panel**: new "Enforcement" card shows the freeze banner, pause confirmation,
  quarantine list with release buttons, the memory Top5 with "close now" buttons
  and the latest dry-run crash plans.
- **Tool**: `ai_prison_watchdog_status` now reports enforcement state,
  quarantine, Top5, plans and escalation.

### Notes

- Automatic disable only uses the plugin manager service; no profile file is
  edited and no plugin code is loaded or unloaded by the watchdog.
- Top5 numbers are startup-budget + operation-delta estimates, labelled as such;
  no heap snapshot is taken near the limit.

## [1.2.1] — 2026-11-18
## [1.2.1] — 2026-11-18

### Fixed

- **Watchdog row crashed before its sampler started**: `readCrashLogs()` ran during
  setup and called `persist()` while `let lastFlush` was still in its temporal dead
  zone, so the row threw a `ReferenceError` after recording crash history but before
  registering the sampler, the operation listener and the status route. The value is now
  declared before the first scan, `readCrashLogs` is wrapped defensively, and the
  runtime exposes a `dispose()` used by tests.
- Watchdog state directory and crash-log directory are now injectable
  (`config.dataDir` / `config.logsDir`) so runtime tests stay hermetic.

### Tests

- New `test/watchdog-runtime.test.mjs`: heap sampling, crash-fixture parsing and
  persistence, plugin-operation counting/estimation, failed-operation and removal
  handling, all against temporary directories.

## [1.2.0] — 2026-11-18

### Added — P0 memory watchdog (observe mode)

- **New loader row `ai-prison-watchdog`** (`watchdog.js` + `lib/watchdog-*.js`):
  samples the host heap every 5 s (`process.memoryUsage` + `v8.getHeapStatistics`),
  derives the design thresholds from the actual heap limit (300/500 MB per plugin,
  3.0/3.9/5.0 GB total, 4/5 GB operation gates), classifies the waterline
  (`ok` → `warn` → `pause` → `block`) and records threshold crossings, per-plugin
  operation counts (install/remove = 1, enable = 1, disable = 0.5) and estimated
  heap deltas per plugin.
- **Crash-history scan**: on activation it reads new
  `crash-*-host.log` files from the desktop log directory, parses
  phase/OOM/exit-code and appends them to the incident journal.
- **Read-only API** `GET /api/ai-prison/watchdog/status` and a new
  `ai_prison_watchdog_status` tool.
- **Panel**: two new cards — **Memory watchdog** (heap bar, used/limit, RSS,
  warn/pause/block thresholds) and **Plugin prison** (top-5 plugins by estimated
  heap, hot-operation counts, recent incidents). Both label themselves
  "observe mode: records only, never closes plugins".
- State is persisted under `<profile>/.ai-prison-watchdog/`
  (`state.json`, `incidents.jsonl`).

### Explicitly not in this release

- No automatic closing, disabling or quarantine: enforcement (P1–P3 of
  `AI-PRISON-WATCHDOG-DESIGN.md`) is not implemented and requires explicit
  confirmation.

## [1.1.4] — 2026-11-18

### Fixed

- **Run drill failed on a second drill**: like `demo`, the CLI replays an
  existing ledger and then refuses to re-seed credentials that an earlier drill
  already revoked, so pressing **Run drill** on a ledger that already contained
  drill events failed with `seed allocate: … credential "cred:resource:drl-N" is
  present in the global revocation set`. A fresh ledger passes (157 records), and
  demo-then-drill passes (233 records); only a second drill failed.

### Changed

- **Both actions now start from a clean baseline**: pressing **Run demo** or
  **Run drill** clears the CLI's own `seg-*.log` files first (two-click
  confirmation when the ledger is not empty), so every run is deterministic.
  The action posts `reset-demo` / `reset-drill` to `POST /api/ai-prison/run`;
  the separate rebuild button is gone.
- `ai_prison_drill` attaches a `hint` for replay/seed-allocation failures, and
  the panel explains the clear-first behaviour under the buttons.

## [1.1.3] — 2026-11-18

### Added

- **Ledger rebuild action**: the panel now has **Rebuild ledger (clear and run
  demo)** with a two-click confirmation, backed by `action: "reset-demo"` on
  `POST /api/ai-prison/run`. It deletes only the CLI's own `seg-*.log` files in
  the ledger directory and then runs the demo, so a used ledger can be rebuilt
  without shell access. The stale `segments` count is shown too.
- `ai_prison_demo` now attaches a `hint` when the CLI refuses because the ledger
  is not empty.

### Fixed

- **Run demo on a non-empty ledger**: the CLI replays an existing ledger and then
  refuses to re-seed credentials that are already in the revocation set, so
  pressing **Run demo** after any records existed failed with
  `seed allocate: … credential … is present in the global revocation set`.
  The panel now disables that button when the ledger has segments, explains why,
  and offers the rebuild action instead; the Host route also pre-checks and
  answers `ledger-not-empty` with the same guidance.

## [1.1.2] — 2026-11-18

### Fixed

- **Tool ledger default**: `workingDirectory.get` expects a `Session`, but the
  tool execution context only carries an Agent id, so the lookup threw and every
  `ai_prison_*` tool fell back to the Host launch directory
  (`…/.dsh/profiles/desktop/.ai-prison`). The tools now resolve the Session
  through `ctx.sessions.get(agent.id)`, then its effective directory, then its
  original header `cwd`, and only then the Host default. Ledgers therefore land
  in the session workspace by default, matching the panel.

## [1.1.1] — 2026-11-18

### Added

- **Panel actions**: the audit-chain card now has **Run demo (create ledger)** and
  **Run recovery drill** buttons plus a last-action line. They call the new
  `POST /api/ai-prison/run` Host route (authenticated through
  `ctx.connection.fetch`), which runs the bundled CLI with the resolved ledger
  directory; the panel itself still never writes on its own.

### Fixed

- **Panel ledger directory**: the status route resolved `process.cwd()` (the
  profile directory, e.g. `…/.dsh/profiles/desktop/.ai-prison`) because a Fetch
  route carries no Agent. It now resolves the most recent live Session's
  effective directory through `ctx.sessions` + `ctx.workingDirectory`, so the
  panel and its action buttons use the session workspace by default.

## [1.1.0] — 2026-11-17

First release: the AI Prison governance prototype as a DeepSeek Harness bundle.

### Added

- **Seven model-facing tools**: `ai_prison_levels`, `ai_prison_status`,
  `ai_prison_demo`, `ai_prison_drill`, `ai_prison_inspect`, `ai_prison_verify`,
  `ai_prison_repair_tail`. Each call runs the bundled `aiprison` CLI and returns
  `{ ok, command, dataDir, exitCode, timedOut, stdout, stderr }` with bounded
  output, so a failing call reports instead of ending the turn.
- **Sidebar panel** (id `ai-prison`, order 2, shield icon): the L0–L5 grading
  matrix, the ledger directory, integrity pill (`INTEGRITY OK` / `Check failed` /
  `Not initialized`), record and file counts, CLI version/source, refresh button
  and a 20-second auto refresh. Read-only.
- **Read-only status API** `GET /api/ai-prison/status` registered through
  `ctx.connection.fetch`, the same authenticated channel the Web UI uses.
- **Bundled CLI**: six cross-compiled `aiprison` builds
  (`windows`/`macos`/`linux` × `amd64`/`arm64`), plus `cliPath` /
  `AIPRISON_BIN` / `PATH` fallbacks.
- **Bilingual display metadata** (`locale/en.json`, `locale/zh.json`) with a
  single-image detail document, original icon and preview illustration.
- **Release machinery**: `scripts/build-binaries.mjs`,
  `scripts/release-check.mjs`, npm tarball checks, market index
  (`market/index.json`), and a `dsh-plugin-v*` GitHub Actions release workflow.

### Known limits

- GRAM, TLM, hardware binding, MicroVM isolation and revocation distribution are
  simulated; the tools demonstrate and audit governance, they do not enforce
  real capability removal.
- Ledger writes remain limited to `demo`, `drill` and `repair-tail`.
