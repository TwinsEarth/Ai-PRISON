# AI Prison DSH plugin v1.9.9

**Summary**: Version visibility moves to the end of the panel, and the version badge jumps to it

The **Version visibility** card no longer opens the panel's content flow. It is
rendered last, after the L0–L5 matrix, the audit-chain state, the memory
watchdog, the plugin prison and the enforcement controls, so the first screen
stays on the operational state.

The top-right version badge (`AI Prison v1.9.9`) is now a button: clicking it
smooth-scrolls the panel to the version card. The control carries
`aria-controls="ai-prison-versions"` and a localized `aria-label`, so keyboard
and screen-reader users get the same jump.

The bundled `aiprison versions` history gains the 1.9.9 row: 8 releases and 52
audience-visible changes (user 12 / ops 15 / dev 25). The CLI stays on the 1.0.9
line; the build commit stamp is `dsh-plugin-v1.9.9`.

See `dsh-plugin/CHANGELOG.md` for the user-visible changes assigned to this
release.
