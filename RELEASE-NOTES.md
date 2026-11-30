# AI Prison DSH plugin v2.0.2

**Summary**: Three counters beside the version badge — online, active in the last 7 days, historical installs — and a 399-minute lease renewed on a staggered 3-hour cycle

## What the panel shows now

The header carries a second pill to the right of `AI Prison v2.0.2`:

```
AI Prison v2.0.2   在线 12 · 7日 87 · 安装 340
```

| counter | meaning |
| --- | --- |
| `在线` / online | installs whose 399-minute lease has not expired |
| `7日` / active 7d | installs seen at least once in the last seven days |
| `安装` / installs | installation events, counted cumulatively; a reinstall counts again |

All three are read from the community counter service through the panel's own
origin, cached for 60 s. When the service is unreachable the pill shows
`在线 — · 7日 — · 安装 —` at reduced opacity and nothing else in the panel
changes; an older service that does not return `active7d` shows `—` for that
field only.

## What leaves the machine

A heartbeat renewed on a 399-minute lease, three fields:

| field | value |
| --- | --- |
| `id` | a random 16-hex installation token from `.install-token`, written on first run in the installed tree |
| `version` | the plugin version, e.g. `2.0.2` |
| `platform` | `win32-x64`, `linux-x64`, `darwin-arm64`, … |

No prompts, paths, usernames, ledger rows or tool arguments are sent, and the
service stores only those three fields plus first/last/expiry timestamps.
Disable the feature entirely with `communityStats: false`, or point
`communityEndpoint: 'off'`.

The token is an installation event, not a machine id: replacing the install
directory creates a new token and counts as a new install. If the directory is
read-only the plugin falls back to `sha256(pluginRoot|hostname)` and reinstalls
no longer increment.

## Changed — how renewal works

The server assigns each install a random reply slot in the 55%–95% span of a
3-hour cycle, retries a miss three times inside a 4-minute window, and returns
the install to the queue for the next cycle after the third miss. Clients pick
up the first lease 1–11 s after boot, retry failures at 5 / 15 / 45 s, and a
watchdog reconnects within 1–60 s after 400 minutes without a successful
renewal. This replaces the 6-hour heartbeat whose 15-minute online window made
the counter read `0` almost all the time.

## Version line

Plugin `2.0.2`, bundled CLI `aiprison 2.0.2`, standalone npm package
`@twinsearth/aiprison@2.0.2`. `aiprison versions` reports 10 releases and 71
audience-visible changes (user 20 / ops 22 / dev 29).

See `dsh-plugin/CHANGELOG.md` for the per-change list.
