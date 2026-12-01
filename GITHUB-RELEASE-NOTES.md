# AI Prison DSH plugin v2.0.3

**Summary**: 2.0.2 shipped its bundled macOS/Linux CLIs as mode 0644, so `spawn` failed with EACCES: the panel showed "捆绑 CLI 尚未响应", "CLI 未就绪" and misreported a healthy ledger as a verify failure. 2.0.3 restores the executable bit on first resolve.

## Fixed — the bundled CLI arrives executable

- npm tarballs are packed on Windows, where the filesystem has no executable
  bit, so all six bundled binaries landed in the tarball as `0644`. Windows runs
  `.exe` regardless; macOS and Linux got `EACCES` on every CLI call.
- `bundledCliPath()` now checks `X_OK` and calls `chmod 0755` on first resolve.
  The chmod is best-effort: a read-only install still fails, but `runCli` then
  reports the real `EACCES` with the path instead of the panel guessing.
- No data was harmed. On the affected machine the ledger verified clean —
  `INTEGRITY OK — 157 records` — once the CLI could start; the "校验失败" line
  was downstream of the spawn failure.

## Added

- `test/cli.test.mjs` covers the 0644 → 0755 recovery on POSIX hosts; the Linux
  CI job exercises it.

## Verification

Go `build/vet/test` across all packages; plugin suite 232/232; `release-check`
11/11; `npm pack` 62 files. Sizes and SHA256 are recorded in the release body of
`dsh-plugin-v2.0.3` and in `VERIFICATION/` of the delivery folder.

## Version line

Plugin **2.0.3**, bundled CLI **`aiprison 2.0.3`**, standalone package
`@twinsearth/aiprison@2.0.3`. `aiprison versions` adds the 2.0.3 row: 11
releases, 74 audience-visible changes (user 21 / ops 23 / dev 30).
