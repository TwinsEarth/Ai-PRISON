# AI Prison DSH plugin v2.0.0

**Summary**: Online / installs counters beside the version badge, and the packaging fix that makes the published tarball importable

## What the panel shows now

The header carries a second pill to the right of `AI Prison v2.0.0`:

```
AI Prison v2.0.0   在线 12 · 安装 340
```

`在线` is the number of install ids seen in the last 15 minutes; `安装` is the
number of distinct ids ever seen. Both are read from the community counter
service through the panel's own origin, cached for 60 s. When the service is
unreachable the pill shows `在线 — · 安装 —` at reduced opacity and nothing else
in the panel changes.

## What leaves the machine

A heartbeat every 6 hours, three fields:

| field | value |
| --- | --- |
| `id` | `sha256(pluginRoot \| hostname)` truncated to 16 hex chars |
| `version` | the plugin version, e.g. `2.0.0` |
| `platform` | `win32-x64`, `linux-x64`, `darwin-arm64`, … |

No prompts, paths, usernames, ledger rows or tool arguments are sent, and the
service stores only those three fields plus first/last timestamps. Disable the
feature entirely with `communityStats: false`, or point
`communityEndpoint: 'off'`.

## Fixed — the 1.9.9 tarball could not be imported

`files` listed `lib/*.js` only. The tools split added nine
`lib/tool-definitions/*.js` modules and `lib/tools.js` imports all of them, so
the published package was missing code the entry point needs. `files` now
includes the subdirectory (packed files 52 → 61), and a new manifest test walks
`lib/**/*.js|.mjs` against the compiled `files` globs so a future subdirectory
cannot slip out of the package again.

## Version line

Plugin `2.0.0`, bundled CLI `aiprison 2.0.0`, standalone npm package
`@twinsearth/aiprison@2.0.0`. `aiprison versions` reports 9 releases and 62
audience-visible changes (user 16 / ops 18 / dev 28).

See `dsh-plugin/CHANGELOG.md` for the per-change list.
