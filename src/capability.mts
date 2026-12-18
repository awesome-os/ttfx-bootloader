#!/usr/bin/env node
/**
 * @file src/capability.mts
 * @description Native Capability entrypoint (`io.github.awesome-os.ttfx-bootloader`)
 * compatible with `compositor/NATIVE_CAPABILITIES_API.md`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BootContinuitySession } from './continuity.mts';
import type { TtfxThemeColors } from './ttfx-engine.mts';

const here = dirname(fileURLToPath(import.meta.url));
export const capabilityManifest = JSON.parse(
  readFileSync(join(here, '..', 'manifest.json'), 'utf8'),
) as Record<string, unknown>;

export function createBootloaderCapability(options?: {
  width?: number;
  height?: number;
  pixelsPerScanLine?: number;
  wordmark?: string;
  theme?: Partial<TtfxThemeColors>;
}) {
  const session = new BootContinuitySession(options);

  return {
    'boot.outputs': () => session.gop.outputs(),
    'boot.setMode': (output: number, modeNumber: number) => session.gop.setMode(output, modeNumber),
    'boot.mapFramebuffer': (output: number) => session.gop.mapFramebuffer(output),
    'boot.renderFrame': (progress: number) => session.tick(progress),
    'boot.setProgress': (progress: number) => session.splash.setProgress(progress),
    'boot.setTheme': (theme: Partial<TtfxThemeColors>) => session.setTheme(theme),
    'boot.exportHandoff': () => session.gop.exportHandoff(),
    'boot.handoffToDisplay': (keepLastFrame = true) => session.handoffToCompositor(keepLastFrame),
  };
}

// Standalone smoke demo when executed directly (`npm run demo`)
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}`) {
  const cap = createBootloaderCapability({ width: 640, height: 360, pixelsPerScanLine: 672 });
  const r1 = cap['boot.renderFrame'](0.35);
  const r2 = cap['boot.renderFrame'](0.9);
  const handoff = cap['boot.handoffToDisplay'](true);
  console.log(
    JSON.stringify(
      {
        capability: capabilityManifest.id,
        version: capabilityManifest.version,
        stage1Samples: [r1.displayedText, r2.displayedText],
        finalPhase: handoff.phase,
        keepLastFrame: handoff.keepLastFrame,
        handoffBytes: handoff.handoffBytes.byteLength,
        outputs: handoff.handoffView.outputs.map((o) => ({
          width: o.width,
          height: o.height,
          stridePx: o.pixelsPerScanLine,
          format: o.pixelFormat,
        })),
      },
      null,
      2,
    ),
  );
}
