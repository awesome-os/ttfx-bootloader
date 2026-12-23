/*
 * abi/boot.h
 * Canonical 128-byte boot handoff struct emitted by every Zone 1 boot target
 * (bios-mbr, uefi-gop, netboot, wasi-wasm). Matches abi/boot.abi byte-for-byte.
 */
#ifndef AWESOME_OS_BOOT_ABI_H
#define AWESOME_OS_BOOT_ABI_H

#include <stdint.h>

#define AWESOME_BOOT_ABI_VERSION 1u
#define AWESOME_BOOT_HANDOFF_SIZE 128u

enum AwesomeBootSource {
  AWESOME_BOOT_BIOS_MBR  = 0u,
  AWESOME_BOOT_UEFI_GOP  = 1u,
  AWESOME_BOOT_NETBOOT   = 2u,
  AWESOME_BOOT_WASI_WASM = 3u,
};

enum AwesomePixelFormat {
  AWESOME_FB_NONE   = 0u,
  AWESOME_FB_BGRA32 = 1u,
  AWESOME_FB_RGBA32 = 2u,
};

typedef struct BootHandoff {
  uint8_t  magic[8];          /* offset 0: "AOSBOOT\0" */
  uint32_t version;           /* offset 8: AWESOME_BOOT_ABI_VERSION */
  uint32_t source;            /* offset 12: enum AwesomeBootSource */
  uint64_t flags;             /* offset 16 */
  uint64_t mem_map_ptr;       /* offset 24 */
  uint32_t mem_map_count;     /* offset 32 */
  uint32_t mem_map_entry_sz;  /* offset 36 */
  uint64_t fb_base;           /* offset 40: GOP / linear framebuffer phys addr */
  uint32_t fb_width;          /* offset 48 */
  uint32_t fb_height;         /* offset 52 */
  uint32_t fb_stride_bytes;   /* offset 56 */
  uint32_t fb_pixel_format;   /* offset 60: enum AwesomePixelFormat */
  uint64_t cas_root_ptr;      /* offset 64: initial CAS/RAM payload ptr */
  uint64_t cas_root_len;      /* offset 72 */
  uint8_t  cas_root_sha256[32]; /* offset 80 */
  uint64_t acpi_rsdp_ptr;     /* offset 112 */
  uint64_t dtb_ptr;           /* offset 120 */
} BootHandoff;

#if defined(__STDC_VERSION__) && __STDC_VERSION__ >= 201112L
_Static_assert(sizeof(BootHandoff) == AWESOME_BOOT_HANDOFF_SIZE,
               "BootHandoff must stay exactly 128 bytes");
#endif

#endif /* AWESOME_OS_BOOT_ABI_H */
