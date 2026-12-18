#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define BOOT_GOP_MAGIC       0x31504F47u /* "GOP1" */
#define BOOT_GOP_VERSION     1u
#define BOOT_GOP_MAX_OUTPUTS 8u

typedef enum BootGopPixelFormat {
    BOOT_GOP_RGBA8    = 0,
    BOOT_GOP_BGRA8    = 1,
    BOOT_GOP_BITMASK  = 2,
    BOOT_GOP_BLT_ONLY = 3,
} BootGopPixelFormat;

typedef struct BootGopOutput {
    uint64_t framebuffer_phys_addr;
    uint64_t framebuffer_size;
    uint32_t width;
    uint32_t height;
    uint32_t pixels_per_scan_line;
    uint32_t pixel_format;
    uint32_t mask_red;
    uint32_t mask_green;
    uint32_t mask_blue;
    uint32_t mask_reserved;
} BootGopOutput;

typedef struct BootGopHandoff {
    uint32_t      magic;
    uint32_t      version;
    uint64_t      acpi_rsdp_phys;
    uint64_t      mmap_phys_addr;
    uint64_t      mmap_size;
    uint64_t      mmap_desc_size;
    uint32_t      output_count;
    uint32_t      _pad;
    BootGopOutput outputs[BOOT_GOP_MAX_OUTPUTS];
} BootGopHandoff;

#ifdef __cplusplus
}
#endif
