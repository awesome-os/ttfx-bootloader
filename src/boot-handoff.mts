/**
 * @file infra/toolchain/boot-handoff.mts
 * @description Zero-dependency encoder, decoder, and validator for the
 * canonical 128-byte `abi/boot.abi` `BootHandoff` struct emitted by every
 * Zone 1 boot target (`bios-mbr`, `uefi-gop`, `netboot`, `wasi-wasm`).
 */

export const BOOT_ABI_VERSION = 1;
export const BOOT_HANDOFF_SIZE = 128;
const BOOT_MAGIC = new Uint8Array([0x41, 0x4f, 0x53, 0x42, 0x4f, 0x4f, 0x54, 0x00]); // "AOSBOOT\0"

export type BootSourceName = 'bios-mbr' | 'uefi-gop' | 'netboot' | 'wasi-wasm';

const SOURCE_TO_ID: Record<BootSourceName, number> = {
  'bios-mbr': 0,
  'uefi-gop': 1,
  netboot: 2,
  'wasi-wasm': 3,
};

const ID_TO_SOURCE: Record<number, BootSourceName> = {
  0: 'bios-mbr',
  1: 'uefi-gop',
  2: 'netboot',
  3: 'wasi-wasm',
};

export interface BootHandoff {
  version: number;
  source: BootSourceName;
  flags: bigint;
  memMapPtr: bigint;
  memMapCount: number;
  memMapEntrySize: number;
  fbBase: bigint;
  fbWidth: number;
  fbHeight: number;
  fbStrideBytes: number;
  fbPixelFormat: number;
  casRootPtr: bigint;
  casRootLen: bigint;
  casRootSha256: Uint8Array;
  acpiRsdpPtr: bigint;
  dtbPtr: bigint;
}

export function encodeBootHandoff(h: BootHandoff): Uint8Array {
  if (h.casRootSha256.byteLength !== 32) {
    throw new Error(`casRootSha256 must be 32 bytes, got ${h.casRootSha256.byteLength}`);
  }
  const sourceId = SOURCE_TO_ID[h.source];
  if (sourceId === undefined) {
    throw new Error(`Unsupported boot source: ${String(h.source)}`);
  }

  const out = new Uint8Array(BOOT_HANDOFF_SIZE);
  out.set(BOOT_MAGIC, 0);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setUint32(8, h.version, true);
  dv.setUint32(12, sourceId, true);
  dv.setBigUint64(16, h.flags, true);
  dv.setBigUint64(24, h.memMapPtr, true);
  dv.setUint32(32, h.memMapCount, true);
  dv.setUint32(36, h.memMapEntrySize, true);
  dv.setBigUint64(40, h.fbBase, true);
  dv.setUint32(48, h.fbWidth, true);
  dv.setUint32(52, h.fbHeight, true);
  dv.setUint32(56, h.fbStrideBytes, true);
  dv.setUint32(60, h.fbPixelFormat, true);
  dv.setBigUint64(64, h.casRootPtr, true);
  dv.setBigUint64(72, h.casRootLen, true);
  out.set(h.casRootSha256, 80);
  dv.setBigUint64(112, h.acpiRsdpPtr, true);
  dv.setBigUint64(120, h.dtbPtr, true);
  return out;
}

export function decodeBootHandoff(bytes: Uint8Array): BootHandoff {
  if (bytes.byteLength !== BOOT_HANDOFF_SIZE) {
    throw new Error(`Expected ${BOOT_HANDOFF_SIZE}-byte BootHandoff, got ${bytes.byteLength}`);
  }
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== BOOT_MAGIC[i]) {
      throw new Error('Invalid BootHandoff magic (expected "AOSBOOT\\0")');
    }
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = dv.getUint32(8, true);
  if (version !== BOOT_ABI_VERSION) {
    throw new Error(`Unsupported BootHandoff ABI version: ${version}`);
  }
  const sourceId = dv.getUint32(12, true);
  const source = ID_TO_SOURCE[sourceId];
  if (!source) {
    throw new Error(`Unknown BootHandoff source id: ${sourceId}`);
  }
  return {
    version,
    source,
    flags: dv.getBigUint64(16, true),
    memMapPtr: dv.getBigUint64(24, true),
    memMapCount: dv.getUint32(32, true),
    memMapEntrySize: dv.getUint32(36, true),
    fbBase: dv.getBigUint64(40, true),
    fbWidth: dv.getUint32(48, true),
    fbHeight: dv.getUint32(52, true),
    fbStrideBytes: dv.getUint32(56, true),
    fbPixelFormat: dv.getUint32(60, true),
    casRootPtr: dv.getBigUint64(64, true),
    casRootLen: dv.getBigUint64(72, true),
    casRootSha256: bytes.slice(80, 112),
    acpiRsdpPtr: dv.getBigUint64(112, true),
    dtbPtr: dv.getBigUint64(120, true),
  };
}
