// Custom 160x80 RGB565 wallpaper builder & USB flash uploader for GP-5 Frost,
// matching firmware/controller/wallpaper.h (0x138000..0x13F000, 7 sectors).
import { crc32 } from './pedal.js?v=1.21.24';

export const WALLPAPER = {
  BASE: 0x138000,
  END: 0x13f000,
  SECTOR: 0x1000,
  SECTORS: 7,
  MAGIC: 0x36355057, // "WP56"
  VERSION: 1,
  W: 160,
  H: 80,
  HEADER: 64,
  PIXELS: 160 * 80 * 2,
};

/** Convert #rrggbb to GP-5 hardware PWM triple [r, g, b] in 0..32. */
export function hexToLed(hex) {
  const s = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return [0, 0, 0];
  return [0, 2, 4].map(i => Math.min(32, Math.round(parseInt(s.slice(i, i + 2), 16) * 32 / 255)));
}

/** Convert GP-5 hardware PWM triple (0..32) to #rrggbb. */
export function ledToHex(r, g, b) {
  const c = v => Math.max(0, Math.min(255, Math.round((Number(v) || 0) * 255 / 32))).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

/** Convert RGBA ImageData (160x80) to big-endian RGB565 bytes (25,600 bytes). */
export function rgbaToRgb565BE(rgba) {
  const out = new Uint8Array(WALLPAPER.PIXELS);
  for (let i = 0, o = 0; i < WALLPAPER.W * WALLPAPER.H; i++, o += 2) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    const c = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
    out[o] = c >> 8;
    out[o + 1] = c & 0xff;
  }
  return out;
}

export const BOOTSCREEN = {
  BASE: 0x130000,
  END: 0x137000,
  SECTOR: 0x1000,
  SECTORS: 7,
  MAGIC: 0x36354f42, // "BO56"
  NOTIFY: 0x0c,
};

/** Render an Image or HTMLCanvasElement into a 160x80 preview canvas with zoom/pan crop and return RGB565 bytes. */
export function renderWallpaperPreview(source, canvas, fit = 'cover', crop = {}) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  canvas.width = WALLPAPER.W;
  canvas.height = WALLPAPER.H;
  ctx.fillStyle = '#060c18';
  ctx.fillRect(0, 0, WALLPAPER.W, WALLPAPER.H);
  const sw = source.naturalWidth || source.width, sh = source.naturalHeight || source.height;
  if (sw > 0 && sh > 0) {
    const baseScale = fit === 'contain'
      ? Math.min(WALLPAPER.W / sw, WALLPAPER.H / sh)
      : Math.max(WALLPAPER.W / sw, WALLPAPER.H / sh);
    const zoom = Math.max(1, Math.min(3, Number(crop.zoom) || 1));
    const dw = sw * baseScale * zoom, dh = sh * baseScale * zoom;
    const maxPanX = Math.max(0, (dw - WALLPAPER.W) / 2);
    const maxPanY = Math.max(0, (dh - WALLPAPER.H) / 2);
    const panX = Math.max(-1, Math.min(1, Number(crop.x) || 0)) * maxPanX;
    const panY = Math.max(-1, Math.min(1, Number(crop.y) || 0)) * maxPanY;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, (WALLPAPER.W - dw) / 2 + panX, (WALLPAPER.H - dh) / 2 + panY, dw, dh);
  }
  return rgbaToRgb565BE(ctx.getImageData(0, 0, WALLPAPER.W, WALLPAPER.H).data);
}

/** Build a complete 25,664-byte WP56/BO56 binary ready to flash. */
export function buildWallpaperBin(pixels, label = 'custom', magic = WALLPAPER.MAGIC) {
  if (!(pixels instanceof Uint8Array) || pixels.length !== WALLPAPER.PIXELS) {
    throw new Error(`Wallpaper payload must be ${WALLPAPER.PIXELS} bytes`);
  }
  const out = new Uint8Array(WALLPAPER.HEADER + WALLPAPER.PIXELS);
  const v = new DataView(out.buffer);
  v.setUint32(0, magic, true);
  v.setUint32(4, WALLPAPER.VERSION, true);
  v.setUint32(8, WALLPAPER.W, true);
  v.setUint32(12, WALLPAPER.H, true);
  v.setUint32(16, crc32(pixels), true);
  const name = new TextEncoder().encode(String(label || '').replace(/[^ -~]/g, '?').slice(0, 31));
  out.set(name, 24);
  v.setUint32(60, crc32(out.subarray(0, 60)), true);
  out.set(pixels, WALLPAPER.HEADER);
  return out;
}

async function uploadRegion(files, bin, { base, sectors, sector, magic, notify }, progress = () => {}) {
  if (!(bin instanceof Uint8Array) || bin.length !== WALLPAPER.HEADER + WALLPAPER.PIXELS) {
    throw new Error('Invalid image data');
  }
  const check = new DataView(bin.buffer, bin.byteOffset, WALLPAPER.HEADER);
  if (check.getUint32(0, true) !== magic || check.getUint32(60, true) !== crc32(bin.subarray(0, 60))) {
    throw new Error('Image header checksum mismatch');
  }
  for (let s = 0; s < sectors; s++) {
    await files.erase(base + s * sector);
    progress(0.05 + 0.15 * ((s + 1) / sectors));
  }
  // Write pixel data first, header last so an interrupted write never leaves a partial valid image.
  const payload = bin.subarray(WALLPAPER.HEADER);
  for (let o = 0; o < payload.length; o += 56) {
    await files.program(base + WALLPAPER.HEADER + o, payload.subarray(o, o + 56));
    if (o % 560 === 0) progress(0.2 + 0.65 * (o / payload.length));
  }
  const back = await files.read(base + WALLPAPER.HEADER, payload.length);
  if (crc32(back) !== check.getUint32(16, true)) {
    throw new Error('Image read-back checksum mismatch');
  }
  await files.program(base, bin.subarray(0, 60));
  await files.program(base + 60, bin.subarray(60, 64));
  const r = await files.ask([0x7e, 0x25, notify]);
  if (!r || r[2] !== 1) throw new Error('Pedal did not confirm image refresh (update firmware?)');
  progress(1);
  return r[3] === 1;
}

async function clearRegion(files, { base, sectors, sector, notify }) {
  for (let s = 0; s < sectors; s++) {
    await files.erase(base + s * sector);
  }
  const r = await files.ask([0x7e, 0x25, notify]);
  return !!r && r[2] === 1;
}

/** Upload / clear custom wallpaper (0x138000..0x13F000). */
export const uploadWallpaper = (files, bin, progress) =>
  uploadRegion(files, bin, { base: WALLPAPER.BASE, sectors: WALLPAPER.SECTORS, sector: WALLPAPER.SECTOR, magic: WALLPAPER.MAGIC, notify: 0x06 }, progress);
export const clearWallpaper = (files) =>
  clearRegion(files, { base: WALLPAPER.BASE, sectors: WALLPAPER.SECTORS, sector: WALLPAPER.SECTOR, notify: 0x06 });

/** Upload / clear custom boot screen (0x130000..0x137000). */
export const uploadBootScreen = (files, bin, progress) =>
  uploadRegion(files, bin, { base: BOOTSCREEN.BASE, sectors: BOOTSCREEN.SECTORS, sector: BOOTSCREEN.SECTOR, magic: BOOTSCREEN.MAGIC, notify: BOOTSCREEN.NOTIFY }, progress);
export const clearBootScreen = (files) =>
  clearRegion(files, { base: BOOTSCREEN.BASE, sectors: BOOTSCREEN.SECTORS, sector: BOOTSCREEN.SECTOR, notify: BOOTSCREEN.NOTIFY });
