/**
 * @file src/ttfx-engine.mts
 * @description Pure TypeScript **TTFX Boot Splash Engine** for Awesome-OS.
 *
 * Renders the signature TTFX decrypt-scramble wordmark and theme-tinted
 * smooth progress bar directly into a `BOOT_GOP_API` `SharedArrayBuffer`
 * shadow framebuffer (honoring `pixelsPerScanLine * 4` stride).
 */
import type { MappedFramebuffer } from './boot-gop.mts';

export interface TtfxThemeColors {
  background: [number, number, number];
  accent: [number, number, number];
  text: [number, number, number];
  track: [number, number, number];
}

export const DEFAULT_TTFX_THEME: TtfxThemeColors = {
  background: [20, 14, 11],     // Sunrise Mist warm obsidian
  accent: [229, 154, 84],       // Warm amber glass accent
  text: [253, 244, 234],        // Warm ivory wordmark
  track: [58, 42, 34],          // Subtle brown glass track
};

const SCRAMBLE_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%*@+=';

/**
 * Deterministic TTFX decrypt-scramble text at progress `t` in `[0, 1]`.
 * Characters lock left-to-right into the target wordmark as `t` advances.
 */
export function computeDecryptWordmark(wordmark: string, progress: number, frame: number): string {
  const clamped = Math.max(0, Math.min(1, progress));
  const lockedCount = Math.floor(clamped * wordmark.length);
  let out = '';
  for (let i = 0; i < wordmark.length; i++) {
    const ch = wordmark[i];
    if (ch === ' ' || i < lockedCount) {
      out += ch;
    } else {
      const idx = (frame * 7 + i * 13) % SCRAMBLE_GLYPHS.length;
      out += SCRAMBLE_GLYPHS[idx];
    }
  }
  return out;
}

export interface TtfxRenderReport {
  frame: number;
  progress: number;
  displayedText: string;
  dirtyRect: Int32Array;
}

export class TtfxSplashEngine {
  #wordmark: string;
  #theme: TtfxThemeColors;
  #progress = 0;
  #frame = 0;

  constructor(options?: { wordmark?: string; theme?: Partial<TtfxThemeColors> }) {
    this.#wordmark = options?.wordmark ?? 'AWESOME-OS · OSMIUM';
    this.#theme = { ...DEFAULT_TTFX_THEME, ...(options?.theme ?? {}) };
  }

  setTheme(theme: Partial<TtfxThemeColors>): void {
    this.#theme = { ...this.#theme, ...theme };
  }

  getTheme(): TtfxThemeColors {
    return { ...this.#theme };
  }

  setProgress(progress: number): void {
    this.#progress = Math.max(0, Math.min(1, progress));
  }

  getProgress(): number {
    return this.#progress;
  }

  /**
   * Renders one TTFX splash frame into `fb.shadowSab` using stride-safe writes
   * (`pixelsPerScanLine * 4`) and returns the dirty rect for `gop.present()`.
   */
  renderInto(fb: MappedFramebuffer): TtfxRenderReport {
    this.#frame++;
    const buf = new Uint8Array(fb.shadowSab);
    const { width, height, strideBytes, pixelFormat } = fb;
    const isBgra = pixelFormat === 'BGRA8';

    const putPixel = (x: number, y: number, rgb: [number, number, number]) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const off = y * strideBytes + x * 4;
      if (isBgra) {
        buf[off] = rgb[2];
        buf[off + 1] = rgb[1];
        buf[off + 2] = rgb[0];
      } else {
        buf[off] = rgb[0];
        buf[off + 1] = rgb[1];
        buf[off + 2] = rgb[2];
      }
      buf[off + 3] = 255;
    };

    const fillRect = (rx: number, ry: number, rw: number, rh: number, rgb: [number, number, number]) => {
      const x0 = Math.max(0, Math.trunc(rx));
      const y0 = Math.max(0, Math.trunc(ry));
      const x1 = Math.min(width, Math.trunc(rx + rw));
      const y1 = Math.min(height, Math.trunc(ry + rh));
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          putPixel(x, y, rgb);
        }
      }
    };

    // 1. Background fill
    fillRect(0, 0, width, height, this.#theme.background);

    // 2. Centered wordmark block indicators (minimal deterministic bitmap blocks)
    const displayedText = computeDecryptWordmark(this.#wordmark, this.#progress, this.#frame);
    const cellW = Math.max(4, Math.min(12, Math.floor((width * 0.5) / Math.max(1, displayedText.length))));
    const totalW = displayedText.length * cellW;
    const startX = Math.floor((width - totalW) / 2);
    const logoY = Math.floor(height * 0.42);
    for (let i = 0; i < displayedText.length; i++) {
      if (displayedText[i] === ' ') continue;
      const locked = i < Math.floor(this.#progress * this.#wordmark.length);
      fillRect(
        startX + i * cellW + 1,
        logoY,
        Math.max(2, cellW - 2),
        Math.max(4, Math.floor(cellW * 1.4)),
        locked ? this.#theme.text : this.#theme.accent,
      );
    }

    // 3. Smooth themed progress bar
    const barW = Math.floor(width * 0.44);
    const barH = Math.max(4, Math.floor(height * 0.014));
    const barX = Math.floor((width - barW) / 2);
    const barY = Math.floor(height * 0.58);
    fillRect(barX, barY, barW, barH, this.#theme.track);
    const fillW = Math.round(barW * this.#progress);
    if (fillW > 0) {
      fillRect(barX, barY, fillW, barH, this.#theme.accent);
    }

    return {
      frame: this.#frame,
      progress: this.#progress,
      displayedText,
      dirtyRect: new Int32Array([0, 0, width, height]),
    };
  }
}
