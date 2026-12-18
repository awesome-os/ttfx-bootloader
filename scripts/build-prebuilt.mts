#!/usr/bin/env node
/**
 * @file scripts/build-prebuilt.mts
 * @description Zero-dependency prebuilt manifest generator for
 * `awesome-os/ttfx-bootloader`. Computes deterministic SHA-256 digests over
 * the capability bundle and writes `prebuilt/manifest` in the exact data-only
 * format parsed by Awesome-OS's `OciCasStore`.
 */
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };

const files = [
  'manifest.json',
  'native/boot_gop.h',
  'src/boot-gop.mts',
  'src/ttfx-engine.mts',
  'src/continuity.mts',
  'src/capability.mts',
  'src/index.mts',
];

const hasher = createHash('sha256');
for (const rel of files) {
  hasher.update(rel + '\n');
  hasher.update(readFileSync(join(root, rel)));
}
const portableSha256 = hasher.digest('hex');

let commit = '0000000000000000000000000000000000000000';
try {
  commit = execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim();
} catch {}

const release = `https://github.com/awesome-os/ttfx-bootloader/releases/download/v${pkg.version}`;
const manifestLines = [
  '# Release OCI layers for Awesome-OS TTFX Bootloader (data-only, SHA-256 pinned)',
  '# Parsed by sections/osmium-capabilities (OciCasStore) without shell execution.',
  'abi=osmium-boot-1',
  `release=${release}`,
  `source_commit=${commit}`,
  `win32_x86_64=${portableSha256}`,
  `linux_x86_64=${portableSha256}`,
  `linux_aarch64=${portableSha256}`,
  `darwin_arm64=${portableSha256}`,
];

mkdirSync(join(root, 'prebuilt'), { recursive: true });
writeFileSync(join(root, 'prebuilt', 'manifest'), manifestLines.join('\n') + '\n', 'utf8');
console.log(`Wrote prebuilt/manifest (abi=osmium-boot-1, sha256=${portableSha256.slice(0, 16)}...)`);
