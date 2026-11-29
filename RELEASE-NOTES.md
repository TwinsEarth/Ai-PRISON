# AI Prison DSH plugin v1.9.8

**Summary**: Version visibility — what changed in every release, and who can see it

**Backfill note**: the exact v1.9.8 source snapshot was not retained as a
separate historical build. This package is built from the cumulative v1.9.8
source tree with the v1.9.8 metadata and tag stamped into the bundled CLI; the
runtime therefore contains all fixes documented through v1.9.8. This is recorded
so the artifact is not mistaken for a byte-exact historical source build.

`aiprison versions` now compiles the 1.9.2 → 1.9.8 history into the CLI and
renders it as a version × audience matrix (text, JSON, Markdown, standalone
HTML). The same report is available as the tenth DSH tool
`ai_prison_versions`, over `GET /api/ai-prison/versions`, and as a panel card.

See `dsh-plugin/CHANGELOG.md` for the user-visible changes assigned to this
release.
