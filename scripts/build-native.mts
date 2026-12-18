#!/usr/bin/env node
/**
 * @file scripts/build-native.mts
 * @description Cross-compiles `dist/BOOTX64.EFI` and `dist/BOOTAA64.EFI` using
 * **awesome-os/buildchain** (`buildchain/toolchain/clang-cross.mts` + canonical
 * freestanding UEFI sysroot) — zero duplicated toolchain code.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function resolveBuildchainDir(): string {
  const candidates = [
    process.env.AWESOME_BUILDCHAIN_DIR,
    join(root, '.buildchain'),
    join(root, '..', 'buildchain'),
  ].filter((p): p is string => Boolean(p));
  for (const c of candidates) {
    if (existsSync(join(c, 'buildchain', 'toolchain', 'index.mts'))) return resolve(c);
  }
  throw new Error(
    'awesome-os/buildchain not found. Clone https://github.com/awesome-os/buildchain into ./.buildchain or ../buildchain (or set AWESOME_BUILDCHAIN_DIR).',
  );
}

const buildchainDir = resolveBuildchainDir();
const toolchain = await import(
  pathToFileURL(join(buildchainDir, 'buildchain', 'toolchain', 'index.mts')).href
);

const nativeDir = join(root, 'native');
const sourceFile = join(nativeDir, 'efi_boot_main.c');
const targets = [
  { key: 'uefi_x86_64', target: 'uefi-x86_64', outName: 'BOOTX64.EFI' },
  { key: 'uefi_aarch64', target: 'uefi-aarch64', outName: 'BOOTAA64.EFI' },
] as const;

const built: Record<string, { file: string; bytes: number; sha256: string }> = {};

for (const t of targets) {
  const plan = toolchain.buildClangCrossPlan({
    target: t.target,
    sources: [sourceFile],
    includeDirs: [nativeDir],
    outputPath: join(root, 'dist', t.outName),
  });
  const res = toolchain.runClangCrossBuild(plan);
  if (!toolchain.isValidPe32PlusImage(res.bytes)) {
    throw new Error(`${t.outName} is not a valid PE32+ EFI image (missing MZ header)`);
  }
  built[t.key] = {
    file: t.outName,
    bytes: res.bytes.byteLength,
    sha256: createHash('sha256').update(res.bytes).digest('hex'),
  };
}

console.log(JSON.stringify({ ok: true, buildchainDir, built }, null, 2));
