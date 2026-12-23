import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  BOOT_ABI_VERSION,
  BOOT_GOP_MAGIC,
  BOOT_HANDOFF_SIZE,
  BootContinuitySession,
  capabilityManifest,
  computeDecryptWordmark,
  createBootloaderCapability,
  decodeBootHandoff,
  packBootGopHandoff,
  unpackBootGopHandoff,
} from '../src/index.mts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('BootGopHandoff binary pack/unpack preserves GOP1 header and output stride', () => {
  const session = new BootContinuitySession({ width: 320, height: 180, pixelsPerScanLine: 352 });
  const handoff = session.handoffToCompositor(true);
  assert.equal(handoff.handoffBytes.byteLength, 48 + 8 * 48);

  const unpacked = unpackBootGopHandoff(handoff.handoffBytes);
  assert.equal(unpacked.magic, BOOT_GOP_MAGIC);
  assert.equal(unpacked.outputs.length, 1);
  assert.equal(unpacked.outputs[0].width, 320);
  assert.equal(unpacked.outputs[0].pixelsPerScanLine, 352);
  assert.equal(unpacked.outputs[0].pixelFormat, 'BGRA8');

  // Re-packing produces identical bytes
  assert.deepEqual(Array.from(packBootGopHandoff(unpacked)), Array.from(handoff.handoffBytes));
});

test('TTFX Splash Engine scrambles left-to-right, renders stride-safe pixels, and keeps last frame on handoff', () => {
  assert.equal(computeDecryptWordmark('OSMIUM', 1.0, 5), 'OSMIUM');
  assert.notEqual(computeDecryptWordmark('OSMIUM', 0.0, 5), 'OSMIUM');

  const session = new BootContinuitySession({
    width: 160,
    height: 90,
    pixelsPerScanLine: 192, // > width to verify stride safety
    wordmark: 'OSMIUM',
  });

  const mid = session.tick(0.5);
  assert.equal(session.phase, 'stage1-splash');
  assert.equal(mid.displayedText.slice(0, 3), 'OSM');

  const packet = session.handoffToCompositor(true);
  assert.equal(packet.phase, 'desktop-active');
  assert.equal(packet.lastDisplayedText, 'OSMIUM');
  assert.equal(session.gop.keptLastFrame, true);

  // Last frame stays live in MMIO after handoffToDisplay(true)
  const mmio = session.gop.readMmioSnapshot(session.primaryOutput);
  assert.ok(mmio.some((b) => b !== 0));

  // Pre-ExitBootServices SetMode must be blocked post-handoff
  assert.throws(() => session.gop.setMode(session.primaryOutput, 1), /ExitBootServices/);
});

test('Native Capability manifest and prebuilt/manifest conform to NATIVE_CAPABILITIES_API & SemVer-Triplet Algebra', () => {
  assert.equal(capabilityManifest.id, 'io.github.awesome-os.ttfx-bootloader');
  assert.equal(capabilityManifest.schemaVersion, 1);
  assert.equal(capabilityManifest.license, 'Apache-2.0');
  assert.match(String(capabilityManifest.version), /^0\.0\.0-t[a-f0-9]{8}\.[a-f0-9]{8}\.[a-f0-9]{8}\.0$/);

  const cap = createBootloaderCapability({ width: 160, height: 90 });
  assert.equal(cap['boot.outputs']().length, 1);
  cap['boot.setTheme']({ accent: [56, 189, 248] });
  const r = cap['boot.renderFrame'](1.0);
  assert.equal(r.progress, 1.0);

  const prebuiltPath = join(root, 'prebuilt', 'manifest');
  assert.ok(existsSync(prebuiltPath));
  const text = readFileSync(prebuiltPath, 'utf8');
  assert.match(text, /^abi=[a-f0-9]{8}$/m);
  assert.match(text, /^signature=[a-f0-9]{8}$/m);
  assert.match(text, /^impl=[a-f0-9]{8}$/m);
  assert.ok(text.includes('release=https://github.com/awesome-os/ttfx-bootloader/releases/download/v0.0.0-t'));
  assert.ok(/win32_x86_64=[a-f0-9]{64}/.test(text));
});

test('Canonical 128-byte abi/boot.abi BootHandoff contract for uefi-gop and bios-mbr', () => {
  const abiPath = join(root, 'abi', 'boot.abi');
  const headerPath = join(root, 'abi', 'boot.h');
  assert.ok(existsSync(abiPath));
  assert.ok(existsSync(headerPath));

  const abiSpec = JSON.parse(readFileSync(abiPath, 'utf8')) as {
    version: number;
    magic: string;
    struct: { sizeBytes: number };
  };
  assert.equal(abiSpec.version, BOOT_ABI_VERSION);
  assert.equal(abiSpec.magic, 'AOSBOOT\0');
  assert.equal(abiSpec.struct.sizeBytes, BOOT_HANDOFF_SIZE);

  const session = new BootContinuitySession({ width: 320, height: 180, pixelsPerScanLine: 352 });
  const digest = new Uint8Array(32).fill(0xab);

  for (const source of ['uefi-gop', 'bios-mbr'] as const) {
    const raw = session.emitBootHandoff(source, {
      flags: 0x1n,
      memMapPtr: 0x1000n,
      memMapCount: 4,
      memMapEntrySize: 48,
      casRootPtr: 0x200000n,
      casRootLen: 4096n,
      casRootSha256: digest,
    });
    assert.equal(raw.byteLength, 128);
    assert.equal(new TextDecoder().decode(raw.subarray(0, 8)), 'AOSBOOT\0');

    const decoded = decodeBootHandoff(raw);
    assert.equal(decoded.version, 1);
    assert.equal(decoded.source, source);
    assert.equal(decoded.fbWidth, 320);
    assert.equal(decoded.fbHeight, 180);
    assert.equal(decoded.fbStrideBytes, 352 * 4);
    assert.equal(decoded.fbPixelFormat, 1); // BGRA32
    assert.deepEqual(Array.from(decoded.casRootSha256), Array.from(digest));
  }
});
