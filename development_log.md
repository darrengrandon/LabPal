# Development Log

Format per entry: date · commit · files · decisions · verification · issues · next.

## Known Issues
(none yet)

---

## 2026-12-23 · M0 Bootstrap
- Folder is `~/Desktop/LabPal` (brief said `LapPal`; only match on disk).
- Original `AGENTS.md` was the UI look reference → moved verbatim to `docs/design-standards.md`;
  new lean `AGENTS.md` links to it. `CLAUDE.md` = `@AGENTS.md`.
- npm not installed on dev box; using pnpm 10.34.10 via corepack (pnpm 12 fails to load under
  this corepack). Docker not installed: Dockerfile/compose verified only by CI build.
- Version pins: TypeScript ~6.0 (eslint-config-next/typescript-eslint require <6.1), ESLint 9
  (plugin ecosystem), React 19.3 (R3F 9 peer <19.4), Next 16.5, Zod 4, Vitest 5, Playwright 1.66.
- Design: IBM Plex Sans + IBM Plex Mono (design-standards §3 "modern/technical"; brief asks one
  sans + one mono). Color only from status LEDs; neutral ink buttons.
- Later briefs queued as TASKS 23–27: overnight polish pass + extra quality gates.
