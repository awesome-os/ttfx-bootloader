/**
 * @file src/continuity.mts
 * @description Smooth **Stage-0 (GOP) -> Stage-1 (TTFX Splash) -> Stage-2 (Compositor Osmium)**
 * boot continuity state machine.
 *
 * Ensures zero flicker across `ExitBootServices()` and compositor startup by
 * keeping the last rendered splash frame live in VRAM while gliding progress
 * smoothly from 0% -> 90% (boot) -> 100% (desktop ready).
 */
import {
  BootGopController,
  packBootGopHandoff,
  type BootGopHandoffView,
  type Handle,
} from './boot-gop.mts';
import type { BootHandoff, BootSourceName } from './boot-handoff.mts';
import { TtfxSplashEngine, type TtfxRenderReport, type TtfxThemeColors } from './ttfx-engine.mts';

export type BootContinuityPhase =
  | 'stage0-gop'
  | 'stage1-splash'
  | 'stage2-handoff'
  | 'desktop-active';

export interface ContinuityHandoffPacket {
  phase: BootContinuityPhase;
  keepLastFrame: boolean;
  progress: number;
  lastDisplayedText: string;
  handoffView: BootGopHandoffView;
  handoffBytes: Uint8Array;
}

export class BootContinuitySession {
  readonly gop: BootGopController;
  readonly splash: TtfxSplashEngine;
  #phase: BootContinuityPhase = 'stage0-gop';
  #lastReport: TtfxRenderReport | null = null;
  readonly #primaryOutput: Handle;

  constructor(options?: {
    width?: number;
    height?: number;
    pixelsPerScanLine?: number;
    wordmark?: string;
    theme?: Partial<TtfxThemeColors>;
  }) {
    this.gop = new BootGopController({
      width: options?.width,
      height: options?.height,
      pixelsPerScanLine: options?.pixelsPerScanLine,
    });
    this.splash = new TtfxSplashEngine({
      wordmark: options?.wordmark,
      theme: options?.theme,
    });
    this.#primaryOutput = this.gop.outputs()[0].handle;
  }

  get phase(): BootContinuityPhase {
    return this.#phase;
  }

  get primaryOutput(): Handle {
    return this.#primaryOutput;
  }

  setTheme(theme: Partial<TtfxThemeColors>): void {
    this.splash.setTheme(theme);
  }

  /**
   * Advances Stage-1 splash progress (e.g. 0.0 -> 0.9 during init, 1.0 on desktop handoff),
   * renders into the SAB shadow buffer, and flushes dirty rects to MMIO.
   */
  tick(progress: number): TtfxRenderReport {
    if (this.#phase === 'stage0-gop') {
      this.#phase = 'stage1-splash';
    }
    this.splash.setProgress(progress);
    const fb = this.gop.mapFramebuffer(this.#primaryOutput);
    const report = this.splash.renderInto(fb);
    this.gop.present(this.#primaryOutput, report.dirtyRect);
    this.#lastReport = report;
    return report;
  }

  /**
   * Emits the canonical 128-byte `abi/boot.abi` `BootHandoff` record for the
   * specified Zone 1 boot source (`'uefi-gop'`, `'bios-mbr'`, etc.).
   */
  emitBootHandoff(
    source: BootSourceName = 'uefi-gop',
    overrides: Partial<Omit<BootHandoff, 'version' | 'source'>> = {},
  ): Uint8Array {
    return this.gop.exportCanonicalBootHandoff(source, overrides);
  }

  /**
   * Completes the Stage-1 -> Stage-2 zero-flicker handoff into Compositor Osmium.
   */
  handoffToCompositor(keepLastFrame = true): ContinuityHandoffPacket {
    if (this.splash.getProgress() < 1) {
      this.tick(1.0);
    }
    this.#phase = 'stage2-handoff';
    const handoffView = this.gop.exportHandoff();
    const handoffBytes = packBootGopHandoff(handoffView);
    this.gop.handoffToDisplay(keepLastFrame);
    this.#phase = 'desktop-active';

    return {
      phase: this.#phase,
      keepLastFrame,
      progress: this.splash.getProgress(),
      lastDisplayedText: this.#lastReport?.displayedText ?? '',
      handoffView,
      handoffBytes,
    };
  }
}
