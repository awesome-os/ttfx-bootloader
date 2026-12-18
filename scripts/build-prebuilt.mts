#!/usr/bin/env node
/**
 * @file scripts/build-prebuilt.mts
 * @description Zero-dependency **SemVer-Triplet** (`algebras/semver-triplet/semver-triplet.md`)
 * manifest & OCI prebuilt packager for `awesome-os/ttfx-bootloader`.
 *
 * No manual version bumping: the version computes itself deterministically on
 * ingestion from three content hashes:
 *   - `abi`       : SHA-256 of `native/boot_gop.h` (C11 ABI contract)
 *   - `signature` : SHA-256 of `manifest.json` (`id`, `kinds`, `osCaps`, `provides`, `requires`)
 *   - `impl`      : SHA-256 of `src/*.mts` (algorithmic implementation)
 *
 * SemVer 2.0 compatible projection:
 *   `0.0.0-t<abi8>.<sig8>.<impl8>.0`
 *
 * Usage:
 *   node scripts/build-prebuilt.mts         # Auto-compute triplet & sync manifests
 *   node scripts/build-prebuilt.mts --pack  # Also emit OCI layer artifacts into dist/
 */
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function sha256Files(relPaths: string[]): string {
  const h = createHash('sha256');
  for (const rel of relPaths) {
    h.update(rel + '\n');
    h.update(readFileSync(join(root, rel)));
  }
  return h.digest('hex');
}

const pkgPath = join(root, 'package.json');
const capPath = join(root, 'manifest.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
const cap = JSON.parse(readFileSync(capPath, 'utf8')) as Record<string, unknown>;

// 1. Compute Triplet Algebra content hashes: (ABI, SIGNATURE, IMPL)
const abiFull = sha256Files(['native/boot_gop.h']);
const sigCanonical = JSON.stringify({
  id: cap.id,
  kinds: cap.kinds,
  isolation: cap.isolation,
  osCaps: cap.osCaps,
  provides: cap.provides,
  requires: cap.requires,
});
const sigFull = createHash('sha256').update(sigCanonical).digest('hex');
const implFiles = [
  'native/efi_boot_main.c',
  'src/boot-gop.mts',
  'src/ttfx-engine.mts',
  'src/continuity.mts',
  'src/capability.mts',
  'src/index.mts',
];
const implFull = sha256Files(implFiles);

const abi8 = abiFull.slice(0, 8);
const sig8 = sigFull.slice(0, 8);
const impl8 = implFull.slice(0, 8);

// SemVer 2.0 compatible triplet projection: 0.0.0-<var>.0
const version = `0.0.0-t${abi8}.${sig8}.${impl8}.0`;

// 2. Sync package.json & manifest.json automatically (self-bumping on ingestion)
pkg.version = version;
cap.version = version;
cap.triplet = {
  abi: abi8,
  signature: sig8,
  impl: impl8,
};
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
writeFileSync(capPath, JSON.stringify(cap, null, 2) + '\n', 'utf8');

// 3. Build deterministic OCI capability layer bytes
const bundleFiles = ['LICENSE', 'manifest.json', 'native/boot_gop.h', ...implFiles];
const bundlePayload: Record<string, string> = {};
for (const rel of bundleFiles) {
  bundlePayload[rel] = readFileSync(join(root, rel), 'utf8');
}

const ociLayerBytes = Buffer.from(
  JSON.stringify(
    {
      schemaVersion: 2,
      mediaType: 'application/vnd.awesome-os.capability.layer.v1+json',
      id: cap.id,
      version,
      triplet: { abi: abiFull, signature: sigFull, impl: implFull },
      files: bundlePayload,
    },
    null,
    2,
  ) + '\n',
  'utf8',
);

const sha256 = createHash('sha256').update(ociLayerBytes).digest('hex');

let commit = '0000000000000000000000000000000000000000';
try {
  commit = execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim();
} catch {}

const targets = ['win32_x86_64', 'linux_x86_64', 'linux_aarch64', 'darwin_arm64'] as const;
const release = `https://github.com/awesome-os/ttfx-bootloader/releases/download/v${version}`;

const nativeEfiTargets = [
  { key: 'uefi_x86_64', file: 'BOOTX64.EFI' },
  { key: 'uefi_aarch64', file: 'BOOTAA64.EFI' },
] as const;

const nativeEfiHashes: Array<{ key: string; file: string; sha256: string }> = [];
for (const nt of nativeEfiTargets) {
  const p = join(root, 'dist', nt.file);
  if (existsSync(p)) {
    nativeEfiHashes.push({
      key: nt.key,
      file: nt.file,
      sha256: createHash('sha256').update(readFileSync(p)).digest('hex'),
    });
  }
}

const manifestLines = [
  '# Release OCI layers & native UEFI EFI binaries for Awesome-OS TTFX Bootloader (SHA-256 pinned)',
  '# Auto-maintained via SemVer-Triplet Algebra: 0.0.0-t<abi8>.<sig8>.<impl8>.0',
  `abi=${abi8}`,
  `signature=${sig8}`,
  `impl=${impl8}`,
  `version=${version}`,
  `release=${release}`,
  `source_commit=${commit}`,
  ...nativeEfiHashes.map((e) => `${e.key}=${e.sha256}`),
  ...targets.map((t) => `${t}=${sha256}`),
];

mkdirSync(join(root, 'prebuilt'), { recursive: true });
writeFileSync(join(root, 'prebuilt', 'manifest'), manifestLines.join('\n') + '\n', 'utf8');

if (args.includes('--pack')) {
  const distDir = join(root, 'dist');
  mkdirSync(distDir, { recursive: true });
  const sums: string[] = [];
  for (const t of targets) {
    const filename = `${t}-${abi8}.oci.json`;
    writeFileSync(join(distDir, filename), ociLayerBytes);
    sums.push(`${sha256}  ${filename}`);
  }
  for (const e of nativeEfiHashes) {
    sums.push(`${e.sha256}  ${e.file}`);
  }
  writeFileSync(join(distDir, 'SHA256SUMS.txt'), sums.join('\n') + '\n', 'utf8');
  writeFileSync(
    join(distDir, 'oci-image-manifest.json'),
    JSON.stringify(
      {
        schemaVersion: 2,
        mediaType: 'application/vnd.oci.image.manifest.v1+json',
        annotations: {
          'org.opencontainers.image.title': cap.name,
          'org.opencontainers.image.version': version,
          'org.opencontainers.image.licenses': 'Apache-2.0',
          'org.opencontainers.image.revision': commit,
          'io.awesome-os.capability.id': cap.id,
          'io.awesome-os.capability.abi': abi8,
          'io.awesome-os.capability.signature': sig8,
          'io.awesome-os.capability.impl': impl8,
        },
        layers: targets.map((t) => ({
          mediaType: 'application/vnd.awesome-os.capability.layer.v1+json',
          digest: `sha256:${sha256}`,
          size: ociLayerBytes.byteLength,
          annotations: { 'io.awesome-os.target': t },
        })),
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
}

console.log(
  JSON.stringify({
    ok: true,
    version,
    tag: `v${version}`,
    triplet: { abi: abi8, signature: sig8, impl: impl8 },
    sha256,
    packed: args.includes('--pack'),
  }),
);
