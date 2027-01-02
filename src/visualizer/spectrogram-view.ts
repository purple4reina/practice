import { SpectrogramResult } from './spectrogram';

// Spectrogram display tuning (experimental).
const SPECTROGRAM_FLOOR_DB = -55; // quieter than this (vs the clip's loudest bin) = background
const SPECTROGRAM_TRIM_DB = -35; // pitch rows whose loudest moment is under this are trimmed off
const SPECTROGRAM_TRIM_PAD_BINS = 3; // one semitone of margin above/below the trimmed range

// Heatmap that stays purple for most of the range: background -> light purple ->
// app purple -> deep purple, then only the loudest parts go magenta -> orange -> yellow.
const SPECTROGRAM_COLOR_STOPS: [number, number, number][] = [
  [0xf8, 0xf9, 0xfa], [0xe6, 0xd4, 0xfe], [0xa5, 0x5d, 0xfc], [0x5b, 0x1d, 0xa8],
  [0xc0, 0x26, 0x8a], [0xf5, 0x6a, 0x2a], [0xff, 0xd0, 0x3a],
];

// RGBA per level. The background -> light purple step is a fade-in of light purple
// rather than a color blend: it looks the same over the plain background, but lets
// the pitch colors show through from behind.
function buildSpectrogramLut(): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4);
  const segs = SPECTROGRAM_COLOR_STOPS.length - 1;
  for (let i = 0; i < 256; i++) {
    const v = (i / 255) * segs, k = Math.min(segs - 1, Math.floor(v)), fr = v - k;
    const from = SPECTROGRAM_COLOR_STOPS[Math.max(1, k)], to = SPECTROGRAM_COLOR_STOPS[k + 1];
    for (let c = 0; c < 3; c++) {
      lut[i * 4 + c] = from[c] * (1 - fr) + to[c] * fr;
    }
    lut[i * 4 + 3] = Math.min(1, v) * 255;
  }
  return lut;
}

export const SPECTROGRAM_LUT = buildSpectrogramLut();

// The rows to show, inclusive: only pitches that ever get loud.
export function loudBinRange({ frames, bins, db }: SpectrogramResult): { loBin: number; hiBin: number } {
  const rowMax = new Float32Array(bins).fill(-Infinity);
  for (let f = 0; f < frames; f++) {
    for (let b = 0; b < bins; b++) {
      const v = db[f * bins + b];
      if (v > rowMax[b]) rowMax[b] = v;
    }
  }
  let lo = 0, hi = bins - 1;
  while (lo < hi && rowMax[lo] < SPECTROGRAM_TRIM_DB) lo++;
  while (hi > lo && rowMax[hi] < SPECTROGRAM_TRIM_DB) hi--;
  return {
    loBin: Math.max(0, lo - SPECTROGRAM_TRIM_PAD_BINS),
    hiBin: Math.min(bins - 1, hi + SPECTROGRAM_TRIM_PAD_BINS),
  };
}

// Draws the rows lo to hi on a canvas of its own. `xToTime` gives the time in ms
// at a canvas x. Quiet parts are see-through.
export function renderSpectrogram(
  result: SpectrogramResult, lo: number, hi: number,
  width: number, height: number, xToTime: (x: number) => number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const { frames, bins, frameMs, db } = result;
  const image = ctx.createImageData(width, height);
  const px = image.data, lut = SPECTROGRAM_LUT;
  const column = new Float32Array(bins);
  const floor = SPECTROGRAM_FLOOR_DB;
  // Precompute each pixel row's (fractional) bin; row 0 is the top (highest pitch).
  const rowBin = new Float32Array(height);
  for (let y = 0; y < height; y++) rowBin[y] = hi - ((y + 0.5) / height) * (hi - lo);

  for (let x = 0; x < width; x++) {
    const t0 = xToTime(x), t1 = xToTime(x + 1);
    // Frames whose centers fall in this pixel column; at least the nearest one.
    let f0 = Math.ceil(t0 / frameMs), f1 = Math.floor(t1 / frameMs);
    if (f1 < f0) { f0 = f1 = Math.round((t0 + t1) / 2 / frameMs); }
    f0 = Math.max(0, f0); f1 = Math.min(frames - 1, f1);
    if (f0 > f1) continue; // no data: stays transparent
    column.fill(-Infinity);
    // Zoomed out, a column spans many frames: take the loudest (stride caps the cost).
    const stride = Math.max(1, Math.floor((f1 - f0 + 1) / 16));
    for (let f = f0; f <= f1; f += stride) {
      const base = f * bins;
      for (let b = lo; b <= hi; b++) {
        const v = db[base + b];
        if (v > column[b]) column[b] = v;
      }
    }
    for (let y = 0; y < height; y++) {
      const i = (y * width + x) * 4;
      const fb = rowBin[y], b0 = Math.floor(fb), b1 = Math.min(hi, b0 + 1), fr = fb - b0;
      const v = column[b0] * (1 - fr) + column[b1] * fr;
      const level = Math.max(0, Math.min(255, Math.round(((v - floor) / -floor) * 255)));
      for (let c = 0; c < 4; c++) px[i + c] = lut[level * 4 + c];
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
