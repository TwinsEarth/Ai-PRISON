# AI Prison DSH plugin v2.0.3

**Summary**: restore the executable bit on the bundled macOS/Linux CLI, so the panel stops reporting "CLI 尚未响应" and can read the ledger again

## Fixed — the bundled CLI arrives executable

npm packs on Windows, where the filesystem has no executable bit, so all six
bundled binaries shipped as mode `0644`. Windows runs `aiprison.exe` regardless;
on macOS and Linux every `spawn` returned `EACCES`, and the panel turned that
into "捆绑 CLI 尚未响应", "CLI 未就绪" and a bogus audit-chain verify failure.

`bundledCliPath()` now checks `X_OK` and calls `chmod 0755` on first resolve.
The chmod is best-effort: a read-only install still fails, but the real
`EACCES` comes back from `runCli` with the path instead of being guessed at.

Nothing was wrong with the data. On the machine that reported it, the same
ledger verifies clean once the CLI can start: `INTEGRITY OK — 157 records`.

## Added

- `test/cli.test.mjs` covers the 0644 → 0755 recovery on POSIX hosts; the Linux
  CI job exercises it.

## Version line

Plugin `2.0.3`, bundled CLI `aiprison 2.0.3`, standalone npm package
`@twinsearth/aiprison@2.0.3`. `aiprison versions` reports 11 releases and 74
audience-visible changes (user 21 / ops 23 / dev 30).

See `dsh-plugin/CHANGELOG.md` for the per-change list.
