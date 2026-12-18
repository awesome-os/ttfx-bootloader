#!/usr/bin/env node
/**
 * @file scripts/build-native.mts
 * @description Cross-compiles real UEFI PE32+ bootloader binaries
 * (`dist/BOOTX64.EFI` and `dist/BOOTAA64.EFI`) directly with **Clang + LLD**
 * and our freestanding sysroot (`native/sysroot/`) — zero Zig, zero EDK2.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sysrootDir = join(root, 'native', 'sysroot');
const nativeDir = join(root, 'native');
const distDir = join(root, 'dist');
const sourceFile = join(nativeDir, 'efi_boot_main.c');

function resolveClang(): string {
  const candidates = [
    process.env.CLANG_BIN,
    'C:\\Program Files\\LLVM\\bin\\clang.exe',
    '/usr/bin/clang',
    '/opt/homebrew/opt/llvm/bin/clang',
  ].filter((p): p is string => Boolean(p));
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return 'clang';
}

const clang = resolveClang();
mkdirSync(distDir, { recursive: true });

const targets = [
  {
    key: 'uefi_x86_64',
    triple: 'x86_64-unknown-windows',
    outName: 'BOOTX64.EFI',
    extraFlags: ['-mno-red-zone'],
  },
  {
    key: 'uefi_aarch64',
    triple: 'aarch64-unknown-windows',
    outName: 'BOOTAA64.EFI',
    extraFlags: [],
  },
] as const;

const built: Record<string, { file: string; bytes: number; sha256: string }> = {};

for (const t of targets) {
  const outPath = join(distDir, t.outName);
  const args = [
    `--target=${t.triple}`,
    '-std=c11',
    '-O2',
    '-ffreestanding',
    '-fno-stack-protector',
    '-fno-stack-check',
    '-fshort-wchar',
    ...t.extraFlags,
    '-nostdlib',
    '-isystem',
    sysrootDir,
    '-I',
    nativeDir,
    sourceFile,
    '-fuse-ld=lld-link',
    '-Wl,-entry:efi_main',
    '-Wl,-subsystem:efi_application',
    '-o',
    outPath,
  ];
  execFileSync(clang, args, { stdio: 'inherit', windowsHide: true });
  const bytes = readFileSync(outPath);
  if (bytes.byteLength < 64 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) {
    throw new Error(`${t.outName} is not a valid PE32+ EFI image (missing MZ header)`);
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  built[t.key] = { file: t.outName, bytes: bytes.byteLength, sha256 };
}

console.log(JSON.stringify({ ok: true, clang, built }, null, 2));
