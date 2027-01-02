import { freqToMidi } from "../pitch";

// Constant-Q spectrogram (CQT): log-spaced frequency bins, so pitch maps linearly
// to height and a gliss draws as one sloped line. Computed one octave at a time,
// top octave first, halving the sample rate between octaves (librosa-style). That
// keeps every octave's FFT small; in a benchmark on a 60 s clip it ran ~14x faster
// than a multi-window STFT and ~20x faster than a single-big-FFT CQT.

export const SPECTROGRAM_BINS_PER_OCTAVE = 36;
export const SPECTROGRAM_FMIN = 48.999; // G1, below bass clarinet's low C (concert Bb1)
export const SPECTROGRAM_BINS = 228; // G1..B7
const FILTER_SCALE = 0.7; // < 1 shortens windows: less time smear, slightly wider bins
const KERNEL_SPARSITY = 0.01; // drop kernel FFT entries under this fraction of its peak

export interface SpectrogramRequest {
  samples: Float32Array;
  sampleRate: number;
  hop: number; // samples between frames, at sampleRate
}

export interface SpectrogramResult {
  frames: number;
  bins: number;
  frameMs: number; // ms between frame centers; frame f is centered at f * frameMs
  db: Float32Array; // frames * bins, dB relative to the clip's loudest bin (<= 0)
}

export function binFrequency(bin: number): number {
  return SPECTROGRAM_FMIN * 2 ** (bin / SPECTROGRAM_BINS_PER_OCTAVE);
}

// MIDI note number (fractional) for a bin.
export function binMidi(bin: number): number {
  return freqToMidi(binFrequency(bin));
}

const fftTables = new Map<number, { rev: Uint32Array; cos: Float64Array; sin: Float64Array }>();

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  let t = fftTables.get(n);
  if (!t) {
    const bits = Math.log2(n);
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      rev[i] = r;
    }
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      cos[i] = Math.cos((-2 * Math.PI * i) / n);
      sin[i] = Math.sin((-2 * Math.PI * i) / n);
    }
    t = { rev, cos, sin };
    fftTables.set(n, t);
  }
  const { rev, cos, sin } = t;
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half;
        const tr = re[b] * cos[k] - im[b] * sin[k];
        const ti = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
}

const nextPow2 = (n: number) => 1 << Math.ceil(Math.log2(n));

function hann(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n);
  return w;
}

interface Kernel { idx: Uint32Array; kr: Float64Array; ki: Float64Array }

// Frequency-domain CQT kernels (Brown & Puckette): one windowed complex sinusoid per
// bin, FFT'd once, conjugated, with near-zero entries dropped.
function sparseKernels(freqs: number[], sr: number, Q: number, nfft: number): Kernel[] {
  return freqs.map(f => {
    const N = Math.min(nfft, Math.round((Q * sr) / f));
    const w = hann(N);
    const re = new Float64Array(nfft), im = new Float64Array(nfft);
    const s = Math.floor((nfft - N) / 2);
    for (let n = 0; n < N; n++) {
      const ph = (2 * Math.PI * f * (n - N / 2)) / sr;
      re[s + n] = (w[n] * Math.cos(ph)) / N;
      im[s + n] = (w[n] * Math.sin(ph)) / N;
    }
    fft(re, im);
    let max = 0;
    for (let i = 0; i < nfft; i++) max = Math.max(max, Math.hypot(re[i], im[i]));
    const idx: number[] = [], kr: number[] = [], ki: number[] = [];
    for (let i = 0; i < nfft; i++) {
      if (Math.hypot(re[i], im[i]) > KERNEL_SPARSITY * max) {
        idx.push(i); kr.push(re[i] / nfft); ki.push(-im[i] / nfft);
      }
    }
    return { idx: Uint32Array.from(idx), kr: Float64Array.from(kr), ki: Float64Array.from(ki) };
  });
}

// Windowed-sinc low-pass, then keep every 2nd sample.
function halveRate(x: Float32Array, taps = 63): Float32Array {
  const h = new Float64Array(taps), m = (taps - 1) / 2, fc = 0.225;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const t = i - m;
    const sinc = t === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t);
    const blackman = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = sinc * blackman;
    sum += h[i];
  }
  const y = new Float32Array(Math.ceil(x.length / 2));
  for (let n = 0; n < y.length; n++) {
    let a = 0;
    const c = 2 * n;
    for (let i = 0; i < taps; i++) {
      const j = c + i - m;
      if (j >= 0 && j < x.length) a += x[j] * h[i];
    }
    y[n] = a / sum;
  }
  return y;
}

export function computeSpectrogram({ samples, sampleRate, hop }: SpectrogramRequest): SpectrogramResult {
  const nBins = SPECTROGRAM_BINS, bpo = SPECTROGRAM_BINS_PER_OCTAVE;
  const Q = FILTER_SCALE / (2 ** (1 / bpo) - 1);
  const freqs = Array.from({ length: nBins }, (_, k) => binFrequency(k));
  const frames = Math.max(0, Math.ceil(samples.length / hop));
  const mag = new Float32Array(frames * nBins);

  // Early downsampling: nothing above the top bin is needed.
  let y = samples, r = sampleRate, h = hop;
  while (freqs[nBins - 1] < 0.85 * (r / 4) && h % 2 === 0) {
    y = halveRate(y); r /= 2; h /= 2;
  }

  const nOct = Math.ceil(nBins / bpo);
  for (let o = 0; o < nOct; o++) {
    const kHi = nBins - o * bpo, kLo = Math.max(0, kHi - bpo);
    const octFreqs = freqs.slice(kLo, kHi);
    const nfft = nextPow2((Q * r) / octFreqs[0]);
    const kernels = sparseKernels(octFreqs, r, Q, nfft);
    const re = new Float64Array(nfft), im = new Float64Array(nfft);
    for (let f = 0; f < frames; f++) {
      const s = Math.round(f * h) - nfft / 2;
      for (let i = 0; i < nfft; i++) {
        const j = s + i;
        re[i] = j >= 0 && j < y.length ? y[j] : 0;
        im[i] = 0;
      }
      fft(re, im);
      for (let k = 0; k < kernels.length; k++) {
        const { idx, kr, ki } = kernels[k];
        let sr = 0, si = 0;
        for (let j = 0; j < idx.length; j++) {
          const i = idx[j];
          sr += re[i] * kr[j] - im[i] * ki[j];
          si += re[i] * ki[j] + im[i] * kr[j];
        }
        mag[f * nBins + kLo + k] = Math.hypot(sr, si);
      }
    }
    if (o < nOct - 1) { y = halveRate(y); r /= 2; h /= 2; }
  }

  let max = 0;
  for (let i = 0; i < mag.length; i++) if (mag[i] > max) max = mag[i];
  const db = mag; // convert in place
  for (let i = 0; i < db.length; i++) db[i] = max > 0 ? 20 * Math.log10(Math.max(mag[i], 1e-10) / max) : -120;

  return { frames, bins: nBins, frameMs: (hop / sampleRate) * 1000, db };
}
