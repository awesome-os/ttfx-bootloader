# Awesome-OS TTFX Bootloader (`@awesome-os/ttfx-bootloader`)

Clean, zero-dependency **TypeScript Native Capability** implementing UEFI GOP direct-to-graphical boot (`BOOT_GOP_API`) and smooth TTFX decrypt-scramble splash continuity into **Compositor Osmium**.

## Repository Layout

```text
ttfx-bootloader/
├── manifest.json                 # Native Capability manifest (schemaVersion: 1, Omarchy-compatible)
├── prebuilt/
│   └── manifest                  # Data-only GitHub Release URL + ABI + SHA-256 digests (OCI CAS)
├── native/
│   └── boot_gop.h                # Canonical C11 BootGopOutput & BootGopHandoff ("GOP1") struct
├── src/
│   ├── boot-gop.mts              # BootGopController, SAB shadow buffer, stride-safe dirty-rect present
│   ├── ttfx-engine.mts           # TTFX decrypt-scramble wordmark & themed progress bar rasterizer
│   ├── continuity.mts            # Stage-0 GOP -> Stage-1 Splash -> Stage-2 Osmium zero-flicker handoff
│   ├── capability.mts            # Native Capability provider (`io.github.awesome-os.ttfx-bootloader`)
│   └── index.mts                 # Public barrel export
├── scripts/
│   └── build-prebuilt.mts        # Generates deterministic SHA-256 `prebuilt/manifest`
└── tests/
    └── ttfx-bootloader.test.mts  # Unit & continuity handoff tests
```

## Quick Start

Requires **Node.js 22.18+ / 24+ / 27+** (zero `npm install` needed).

```powershell
# Generate SHA-256 prebuilt/manifest
npm run build:prebuilt

# Run test suite
npm test

# Run standalone continuity handoff demo
npm run demo
```

## Capability Registration (Compositor Osmium)

```ts
import { CapabilityRegistry, fromOmarchyManifest } from '#awesome-os/capabilities';
import { capabilityManifest, createBootloaderCapability } from '@awesome-os/ttfx-bootloader';

const registry = new CapabilityRegistry();
registry.register(fromOmarchyManifest(capabilityManifest), () => createBootloaderCapability());
```
