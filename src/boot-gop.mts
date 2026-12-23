/**
 * @file src/boot-gop.mts
 * @description Clean TypeScript implementation of `BOOT_GOP_API.md`:
 * - Two-phase UEFI GOP lifecycle (pre-ExitBootServices -> post-ExitBootServices)
 * - CPU-cached `SharedArrayBuffer` shadow framebuffer + stride-safe
 *   (`pixelsPerScanLine * 4`) forward-only dirty-rect present into MMIO
 * - Binary `BootGopHandoff` ("GOP1") packer/unpacker matching `native/boot_gop.h`
 * - Zero-flicker `handoffToDisplay(keepLastFrame)` transition into Compositor Osmium
 */

import {
  BOOT_ABI_VERSION,
  encodeBootHandoff,
  type BootHandoff,
  type BootSourceName,
} from './boot-handoff.mts';

export type Handle = number;
export type GopPixelFormat = 'RGBA8' | 'BGRA8' | 'BITMASK' | 'BLT_ONLY';

export const BOOT_GOP_MAGIC = 0x31504f47; // "GOP1"
export const BOOT_GOP_VERSION = 1;
export const BOOT_GOP_MAX_OUTPUTS = 8;

const PIXEL_FORMAT_TO_U32: Record<GopPixelFormat, number> = {
  RGBA8: 0,
  BGRA8: 1,
  BITMASK: 2,
  BLT_ONLY: 3,
};

const U32_TO_PIXEL_FORMAT: Record<number, GopPixelFormat> = {
  0: 'RGBA8',
  1: 'BGRA8',
  2: 'BITMASK',
  3: 'BLT_ONLY',
};

export interface GopModeInfo {
  modeNumber: number;
  width: number;
  height: number;
  pixelsPerScanLine: number;
  pixelFormat: GopPixelFormat;
  pixelMasks?: { red: number; green: number; blue: number; reserved: number };
}

export interface GopOutputInfo {
  handle: Handle;
  currentMode: GopModeInfo;
  modes: GopModeInfo[];
  framebufferPhysAddr: bigint;
  framebufferSize: bigint;
  edid?: Uint8Array;
}

export interface BootGopHandoffView {
  magic: number;
  version: number;
  acpiRsdpPhysAddr: bigint;
  outputs: Array<{
    framebufferPhysAddr: bigint;
    framebufferSize: bigint;
    width: number;
    height: number;
    pixelsPerScanLine: number;
    pixelFormat: GopPixelFormat;
  }>;
}

export type BootInputEvent =
  | { type: 'key'; scanCode: number; unicodeChar: number; shiftState: number }
  | { type: 'pointerRel'; dx: number; dy: number; dz: number; buttons: number }
  | { type: 'pointerAbs'; x: number; y: number; buttons: number };

export interface MappedFramebuffer {
  shadowSab: SharedArrayBuffer;
  slabId: number;
  width: number;
  height: number;
  pixelsPerScanLine: number;
  strideBytes: number;
  pixelFormat: GopPixelFormat;
}

export interface BootGopApi {
  outputs(): GopOutputInfo[];
  setMode(output: Handle, modeNumber: number): GopModeInfo;
  mapFramebuffer(output: Handle): MappedFramebuffer;
  present(output: Handle, dirtyRects?: Int32Array): void;
  clear(output: Handle, rgba32: number): void;
  pollInput(): BootInputEvent[];
  exportHandoff(): BootGopHandoffView;
  handoffToDisplay(keepLastFrame: boolean): void;
}

/**
 * Packs a `BootGopHandoffView` into the exact binary layout of `native/boot_gop.h`.
 * Header = 48 bytes; each BootGopOutput = 48 bytes (total 48 + 8 * 48 = 432 bytes).
 */
export function packBootGopHandoff(view: BootGopHandoffView): Uint8Array {
  const count = Math.min(BOOT_GOP_MAX_OUTPUTS, view.outputs.length);
  const buf = new ArrayBuffer(48 + BOOT_GOP_MAX_OUTPUTS * 48);
  const dv = new DataView(buf);

  dv.setUint32(0, view.magic >>> 0, true);
  dv.setUint32(4, view.version >>> 0, true);
  dv.setBigUint64(8, view.acpiRsdpPhysAddr, true);
  dv.setBigUint64(16, 0n, true); // mmap_phys_addr
  dv.setBigUint64(24, 0n, true); // mmap_size
  dv.setBigUint64(32, 0n, true); // mmap_desc_size
  dv.setUint32(40, count, true);
  dv.setUint32(44, 0, true);

  for (let i = 0; i < count; i++) {
    const o = view.outputs[i];
    const base = 48 + i * 48;
    dv.setBigUint64(base + 0, o.framebufferPhysAddr, true);
    dv.setBigUint64(base + 8, o.framebufferSize, true);
    dv.setUint32(base + 16, o.width >>> 0, true);
    dv.setUint32(base + 20, o.height >>> 0, true);
    dv.setUint32(base + 24, o.pixelsPerScanLine >>> 0, true);
    dv.setUint32(base + 28, PIXEL_FORMAT_TO_U32[o.pixelFormat] ?? 0, true);
    dv.setUint32(base + 32, 0, true);
    dv.setUint32(base + 36, 0, true);
    dv.setUint32(base + 40, 0, true);
    dv.setUint32(base + 44, 0, true);
  }

  return new Uint8Array(buf);
}

export function unpackBootGopHandoff(bytes: Uint8Array): BootGopHandoffView {
  if (bytes.byteLength < 48) {
    throw new Error(`BootGopHandoff truncated (${bytes.byteLength} < 48)`);
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = dv.getUint32(0, true);
  if (magic !== BOOT_GOP_MAGIC) {
    throw new Error(`Invalid BootGopHandoff magic: 0x${magic.toString(16)}`);
  }
  const version = dv.getUint32(4, true);
  const acpiRsdpPhysAddr = dv.getBigUint64(8, true);
  const outputCount = Math.min(BOOT_GOP_MAX_OUTPUTS, dv.getUint32(40, true));

  const outputs: BootGopHandoffView['outputs'] = [];
  for (let i = 0; i < outputCount; i++) {
    const base = 48 + i * 48;
    outputs.push({
      framebufferPhysAddr: dv.getBigUint64(base + 0, true),
      framebufferSize: dv.getBigUint64(base + 8, true),
      width: dv.getUint32(base + 16, true),
      height: dv.getUint32(base + 20, true),
      pixelsPerScanLine: dv.getUint32(base + 24, true),
      pixelFormat: U32_TO_PIXEL_FORMAT[dv.getUint32(base + 28, true)] ?? 'RGBA8',
    });
  }

  return { magic, version, acpiRsdpPhysAddr, outputs };
}

interface InternalGopOutput {
  info: GopOutputInfo;
  shadowSab: SharedArrayBuffer;
  mmioBuffer: Uint8Array;
  slabId: number;
  presentCount: number;
}

export class BootGopController implements BootGopApi {
  readonly #outputs = new Map<Handle, InternalGopOutput>();
  readonly #inputQueue: BootInputEvent[] = [];
  #handedOff = false;
  #keptLastFrame = false;
  #acpiRsdpPhysAddr = 0x0000_0000_7f80_0000n;

  constructor(options?: {
    width?: number;
    height?: number;
    pixelsPerScanLine?: number;
    pixelFormat?: GopPixelFormat;
  }) {
    const width = options?.width ?? 640;
    const height = options?.height ?? 360;
    // Intentionally allow stride > width to enforce stride-safe rendering
    const pixelsPerScanLine = Math.max(width, options?.pixelsPerScanLine ?? width);
    const pixelFormat = options?.pixelFormat ?? 'BGRA8';

    const mode0: GopModeInfo = {
      modeNumber: 0,
      width,
      height,
      pixelsPerScanLine,
      pixelFormat,
    };
    const mode1: GopModeInfo = {
      modeNumber: 1,
      width: 1920,
      height: 1080,
      pixelsPerScanLine: 1920,
      pixelFormat,
    };

    const fbBytes = pixelsPerScanLine * height * 4;
    const handle: Handle = 1;
    this.#outputs.set(handle, {
      info: {
        handle,
        currentMode: mode0,
        modes: [mode0, mode1],
        framebufferPhysAddr: 0x0000_0000_e000_0000n,
        framebufferSize: BigInt(fbBytes),
      },
      shadowSab: new SharedArrayBuffer(fbBytes),
      mmioBuffer: new Uint8Array(fbBytes),
      slabId: 1,
      presentCount: 0,
    });
  }

  get handedOff(): boolean {
    return this.#handedOff;
  }

  get keptLastFrame(): boolean {
    return this.#keptLastFrame;
  }

  pushInput(ev: BootInputEvent): void {
    this.#inputQueue.push(ev);
  }

  readMmioSnapshot(output: Handle): Uint8Array {
    const rec = this.#requireOutput(output);
    return new Uint8Array(rec.mmioBuffer);
  }

  getPresentCount(output: Handle): number {
    return this.#requireOutput(output).presentCount;
  }

  outputs(): GopOutputInfo[] {
    return Array.from(this.#outputs.values()).map((r) => ({
      ...r.info,
      currentMode: { ...r.info.currentMode },
      modes: r.info.modes.map((m) => ({ ...m })),
    }));
  }

  setMode(output: Handle, modeNumber: number): GopModeInfo {
    if (this.#handedOff) {
      throw new Error('Cannot call gop->SetMode after handoffToDisplay / ExitBootServices');
    }
    const rec = this.#requireOutput(output);
    const mode = rec.info.modes.find((m) => m.modeNumber === modeNumber);
    if (!mode) throw new Error(`Unknown GOP modeNumber: ${modeNumber}`);
    const fbBytes = mode.pixelsPerScanLine * mode.height * 4;
    rec.info.currentMode = { ...mode };
    rec.info.framebufferSize = BigInt(fbBytes);
    rec.shadowSab = new SharedArrayBuffer(fbBytes);
    rec.mmioBuffer = new Uint8Array(fbBytes);
    return { ...mode };
  }

  mapFramebuffer(output: Handle): MappedFramebuffer {
    const rec = this.#requireOutput(output);
    const m = rec.info.currentMode;
    return {
      shadowSab: rec.shadowSab,
      slabId: rec.slabId,
      width: m.width,
      height: m.height,
      pixelsPerScanLine: m.pixelsPerScanLine,
      strideBytes: m.pixelsPerScanLine * 4,
      pixelFormat: m.pixelFormat,
    };
  }

  clear(output: Handle, rgba32: number): void {
    const rec = this.#requireOutput(output);
    const view = new Uint32Array(rec.shadowSab);
    view.fill(rgba32 >>> 0);
  }

  present(output: Handle, dirtyRects?: Int32Array): void {
    const rec = this.#requireOutput(output);
    const m = rec.info.currentMode;
    const strideBytes = m.pixelsPerScanLine * 4;
    const src = new Uint8Array(rec.shadowSab);

    if (!dirtyRects || dirtyRects.length < 4) {
      rec.mmioBuffer.set(src);
      rec.presentCount++;
      return;
    }

    // Forward-only row copy honoring pixelsPerScanLine * 4 stride
    for (let i = 0; i + 3 < dirtyRects.length; i += 4) {
      const rx = Math.max(0, Math.min(m.width, dirtyRects[i]));
      const ry = Math.max(0, Math.min(m.height, dirtyRects[i + 1]));
      const rw = Math.max(0, Math.min(m.width - rx, dirtyRects[i + 2]));
      const rh = Math.max(0, Math.min(m.height - ry, dirtyRects[i + 3]));
      if (rw === 0 || rh === 0) continue;

      const rowByteLen = rw * 4;
      for (let y = ry; y < ry + rh; y++) {
        const off = y * strideBytes + rx * 4;
        rec.mmioBuffer.set(src.subarray(off, off + rowByteLen), off);
      }
    }
    rec.presentCount++;
  }

  pollInput(): BootInputEvent[] {
    return this.#inputQueue.splice(0, this.#inputQueue.length);
  }

  exportHandoff(): BootGopHandoffView {
    return {
      magic: BOOT_GOP_MAGIC,
      version: BOOT_GOP_VERSION,
      acpiRsdpPhysAddr: this.#acpiRsdpPhysAddr,
      outputs: Array.from(this.#outputs.values()).map((r) => ({
        framebufferPhysAddr: r.info.framebufferPhysAddr,
        framebufferSize: r.info.framebufferSize,
        width: r.info.currentMode.width,
        height: r.info.currentMode.height,
        pixelsPerScanLine: r.info.currentMode.pixelsPerScanLine,
        pixelFormat: r.info.currentMode.pixelFormat,
      })),
    };
  }

  /**
   * Emits the canonical 128-byte `abi/boot.abi` `BootHandoff` record populated
   * from the primary output framebuffer and ACPI RSDP pointer.
   */
  exportCanonicalBootHandoff(
    source: BootSourceName = 'uefi-gop',
    overrides: Partial<Omit<BootHandoff, 'version' | 'source'>> = {},
  ): Uint8Array {
    const primary = this.#outputs.values().next().value;
    const mode = primary?.info.currentMode;
    const fbPixelFormat =
      mode?.pixelFormat === 'BGRA8' ? 1 : mode?.pixelFormat === 'RGBA8' ? 2 : 0;

    return encodeBootHandoff({
      version: BOOT_ABI_VERSION,
      source,
      flags: overrides.flags ?? 0n,
      memMapPtr: overrides.memMapPtr ?? 0n,
      memMapCount: overrides.memMapCount ?? 0,
      memMapEntrySize: overrides.memMapEntrySize ?? 0,
      fbBase: overrides.fbBase ?? primary?.info.framebufferPhysAddr ?? 0n,
      fbWidth: overrides.fbWidth ?? mode?.width ?? 0,
      fbHeight: overrides.fbHeight ?? mode?.height ?? 0,
      fbStrideBytes: overrides.fbStrideBytes ?? (mode ? mode.pixelsPerScanLine * 4 : 0),
      fbPixelFormat: overrides.fbPixelFormat ?? fbPixelFormat,
      casRootPtr: overrides.casRootPtr ?? 0n,
      casRootLen: overrides.casRootLen ?? 0n,
      casRootSha256: overrides.casRootSha256 ?? new Uint8Array(32),
      acpiRsdpPtr: overrides.acpiRsdpPtr ?? this.#acpiRsdpPhysAddr,
      dtbPtr: overrides.dtbPtr ?? 0n,
    });
  }

  handoffToDisplay(keepLastFrame: boolean): void {
    this.#handedOff = true;
    this.#keptLastFrame = keepLastFrame;
    if (!keepLastFrame) {
      for (const rec of this.#outputs.values()) {
        rec.mmioBuffer.fill(0);
      }
    }
  }

  #requireOutput(handle: Handle): InternalGopOutput {
    const rec = this.#outputs.get(handle);
    if (!rec) throw new Error(`Unknown GOP output handle: ${handle}`);
    return rec;
  }
}
