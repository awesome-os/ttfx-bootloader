/**
 * @file native/efi_boot_main.c
 * @description Freestanding C11 UEFI GOP Bootloader (`BOOTX64.EFI` / `BOOTAA64.EFI`)
 * for Awesome-OS TTFX Bootloader. Compiled directly with Clang + LLD and our
 * minimal freestanding sysroot (`native/sysroot/`) — zero EDK2, zero Zig.
 *
 * Copyright 2027 AwesomeOs contributors — Apache License 2.0.
 */
#include <uefi.h>
#include "boot_gop.h"

/* Global handoff table populated before handing off to Stage-1 / Compositor Osmium */
static BootGopHandoff g_handoff;

static uint32_t pack_pixel(uint32_t fmt, uint8_t r, uint8_t g, uint8_t b) {
    if (fmt == BOOT_GOP_BGRA8) {
        return ((uint32_t)0xFFu << 24) | ((uint32_t)r << 16) | ((uint32_t)g << 8) | (uint32_t)b;
    }
    return ((uint32_t)0xFFu << 24) | ((uint32_t)b << 16) | ((uint32_t)g << 8) | (uint32_t)r;
}

static void fill_rect(
    volatile uint32_t* fb,
    uint32_t stride_px,
    uint32_t max_w,
    uint32_t max_h,
    uint32_t x0,
    uint32_t y0,
    uint32_t w,
    uint32_t h,
    uint32_t color
) {
    uint32_t x1 = (x0 + w < max_w) ? (x0 + w) : max_w;
    uint32_t y1 = (y0 + h < max_h) ? (y0 + h) : max_h;
    for (uint32_t y = y0; y < y1; y++) {
        volatile uint32_t* row = fb + (uint64_t)y * (uint64_t)stride_px;
        for (uint32_t x = x0; x < x1; x++) {
            row[x] = color;
        }
    }
}

EFI_STATUS EFIAPI efi_main(EFI_HANDLE image_handle, EFI_SYSTEM_TABLE* system_table) {
    (void)image_handle;
    if (!system_table || !system_table->BootServices || !system_table->BootServices->LocateProtocol) {
        return 1;
    }

    EFI_GRAPHICS_OUTPUT_PROTOCOL* gop = NULL;
    EFI_GUID gop_guid = EFI_GRAPHICS_OUTPUT_PROTOCOL_GUID;
    EFI_STATUS status = system_table->BootServices->LocateProtocol(&gop_guid, NULL, (void**)&gop);
    if (status != EFI_SUCCESS || !gop || !gop->Mode || !gop->Mode->Info) {
        return status ? status : 1;
    }

    EFI_GRAPHICS_OUTPUT_MODE_INFORMATION* info = gop->Mode->Info;
    uint32_t w = info->HorizontalResolution;
    uint32_t h = info->VerticalResolution;
    uint32_t stride = info->PixelsPerScanLine ? info->PixelsPerScanLine : w;
    uint32_t fmt = (uint32_t)info->PixelFormat;

    /* Populate canonical BootGopHandoff ("GOP1") */
    g_handoff.magic = BOOT_GOP_MAGIC;
    g_handoff.version = BOOT_GOP_VERSION;
    g_handoff.output_count = 1;
    g_handoff.outputs[0].framebuffer_phys_addr = gop->Mode->FrameBufferBase;
    g_handoff.outputs[0].framebuffer_size = (uint64_t)gop->Mode->FrameBufferSize;
    g_handoff.outputs[0].width = w;
    g_handoff.outputs[0].height = h;
    g_handoff.outputs[0].pixels_per_scan_line = stride;
    g_handoff.outputs[0].pixel_format = fmt;

    /* Render Stage-0 Sunrise Mist TTFX splash directly into linear GOP framebuffer */
    if (gop->Mode->FrameBufferBase != 0 && fmt != BOOT_GOP_BLT_ONLY) {
        volatile uint32_t* fb = (volatile uint32_t*)(uintptr_t)gop->Mode->FrameBufferBase;
        uint32_t bg     = pack_pixel(fmt, 20, 14, 11);
        uint32_t track  = pack_pixel(fmt, 58, 42, 34);
        uint32_t accent = pack_pixel(fmt, 229, 154, 84);

        fill_rect(fb, stride, w, h, 0, 0, w, h, bg);

        uint32_t bar_w = (w * 44u) / 100u;
        uint32_t bar_h = (h >= 360u) ? (h / 72u) : 5u;
        uint32_t bar_x = (w - bar_w) / 2u;
        uint32_t bar_y = (h * 58u) / 100u;

        fill_rect(fb, stride, w, h, bar_x, bar_y, bar_w, bar_h, track);
        fill_rect(fb, stride, w, h, bar_x, bar_y, (bar_w * 35u) / 100u, bar_h, accent);
    }

    return EFI_SUCCESS;
}
