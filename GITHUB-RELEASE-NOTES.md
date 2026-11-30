# AI Prison DSH plugin v2.0.2

**Summary**: The panel now reports three separate counters — **online**, **active in the last 7 days**, and **historical installs** — and heartbeats move to a 399-minute lease renewed on a staggered 3-hour cycle. The 15-minute online window that made the counter read `0` most of the time is gone; reinstalling now counts as a new install.

## Added — three counters in the panel

- The header pill renders `在线 12 · 7日 87 · 安装 340` (`online 12 · 7d 87 · installs 340`):
  - **在线 / online**: installs whose 399-minute lease has not expired.
  - **7日 / active 7d**: installs seen at least once in the last seven days.
  - **安装 / installs**: a monotonic counter incremented on every new installation event; reinstalling counts again, and there is no machine fingerprinting.
- Counts come from the same read-only `GET /api/ai-prison/status` route, cached 60 s. A missing value renders `—` instead of `0`; an older service without `active7d` also renders `—` for that field.
- Opt out with `communityStats: false` or `communityEndpoint: 'off'`.

## Changed — lease protocol

The previous model renewed every 6 hours but defined "online" as seen within 15 minutes, so the counter was only non-zero for 15 minutes after each boot. The new protocol is a 399-minute lease:

- The server assigns every install a random reply slot inside the 55%–95% span of a 3-hour cycle, so renewals do not land in the same second.
- A missed slot is retried three times inside a 4-minute randomized window; after the third miss the install goes back into the queue for the next cycle.
- A client picks up its first lease 1–11 s after boot, sleeps until `nextPollAfterMs` (±2% jitter), retries failures at 5 / 15 / 45 s, and a watchdog reconnects within 1–60 s after 400 minutes without a successful renewal. Every timer is `unref`'d.

## Changed — installs are installation events

- First run in an installed tree writes `.install-token` (random 16 hex, atomic `wx`, read back on `EEXIST`). Replacing the directory creates a new token, so a reinstall increments the counter.
- A read-only install tree falls back to `sha256(pluginRoot|hostname)`, where reinstalls do not increment — the only degradation of the new semantics.
- `.install-token` is git-ignored and outside the published `files` globs.

## Added — service source in the repository

`stats-service/` now ships the zero-dependency Node service (`server.js`, `README.md`) with the v2 state schema (`installCount`, `expiresAt`, `slotAt`) and an automatic v1 → v2 migration on start. Endpoints: `POST /api/v1/heartbeat`, `GET /api/v1/stats`, `GET /healthz`.

## Changed — version line

- Plugin **2.0.2**, bundled CLI **`aiprison 2.0.2`**, standalone package `@twinsearth/aiprison@2.0.2`.
- `aiprison versions` adds the 2.0.2 row: 10 releases, 71 audience-visible changes (user 20 / ops 22 / dev 29). The embeddable report now ends at 2.0.2.

## Verification

Filled in from the release run: Go packages, plugin suite, `release-check`, artifact sizes and SHA256 are recorded in the release body of `dsh-plugin-v2.0.2` and in `VERIFICATION/` of the delivery folder.
