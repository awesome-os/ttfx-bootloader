# Awesome-OS TTFX Bootloader — Antigravity Workspace Guide

This repository is a standalone **Awesome-OS Native Capability** (`io.github.awesome-os.ttfx-bootloader`) implementing:
- `BOOT_GOP_API` (UEFI GOP direct-to-graphical framebuffer & `"GOP1"` binary handoff struct in `native/boot_gop.h` + `src/boot-gop.mts`)
- `TtfxSplashEngine` (decrypt-scramble wordmark & theme-tinted smooth progress bar in `src/ttfx-engine.mts`)
- `BootContinuitySession` (zero-flicker Stage-0 GOP -> Stage-1 Splash -> Stage-2 Compositor Osmium handoff in `src/continuity.mts`)

## Rules
- Zero external npm dependencies; native Node.js `.mts` TypeScript (`erasableSyntaxOnly`).
- Always honor `pixelsPerScanLine * 4` stride when writing into `shadowSab`.
- Run `npm run build:prebuilt && npm test` before committing.
