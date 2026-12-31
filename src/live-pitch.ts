import {
  IntonationPoint,
  LOW_ACCEPT_MAX_HZ,
  LOW_ACCEPT_MIN_HZ,
  PITCH_MIN_RMS,
  createPitchDetectors,
  frequencyToIntonationPoint,
} from "./visualizer/pitch-track";

// YIN reads the power of two below this. A longer window reacts more slowly and
// costs the square of its length, and this one is already accurate to about a cent.
const YIN_WINDOW_SIZE = 1025;

// Low notes need a window twice as long in time, so they are analyzed at half the
// sample rate. That costs no more, and low notes lose nothing.
const LOW_DECIMATION = 2;

// Samples each reading needs.
export const LIVE_WINDOW_SIZE = YIN_WINDOW_SIZE * LOW_DECIMATION;

// A clarinet's 3rd harmonic can pass for the note itself in the short window, so
// check anything that could be the 3rd harmonic of a low note.
const LOW_CHECK_MAX_HZ = 3 * LOW_ACCEPT_MAX_HZ;

// pitchfinder's YIN starts a running sum at 1 instead of 0, so quiet or low notes
// read as ~19kHz. At this level the 1 is negligible.
const YIN_RMS = 1000;

// How many readings without a pitch the last note stays up for, so that a brief
// dropout doesn't make it flicker. New pitches are never delayed.
const HOLD_READINGS = 3;

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / samples.length);
}

function decimate(samples: Float32Array): Float32Array {
  return Float32Array.from({ length: YIN_WINDOW_SIZE }, (_, i) => {
    let sum = 0;
    for (let j = 0; j < LOW_DECIMATION; j++) sum += samples[i * LOW_DECIMATION + j];
    return sum / LOW_DECIMATION;
  });
}

// Follows the pitch of live audio. Call the result with the newest
// LIVE_WINDOW_SIZE samples; it returns the current note, or null for none.
export function livePitchTracker(sampleRate: number): (samples: Float32Array) => IntonationPoint | null {
  const { detectPitch } = createPitchDetectors(sampleRate);
  const { detectPitchLow } = createPitchDetectors(sampleRate / LOW_DECIMATION);
  let last: IntonationPoint | null = null;
  let missed = 0;

  const detect = (samples: Float32Array): number | null => {
    const level = rms(samples);
    if (level < PITCH_MIN_RMS) return null;
    const scaled = samples.map(s => s * YIN_RMS / level);
    const pitch = detectPitch(scaled.subarray(scaled.length - YIN_WINDOW_SIZE));
    if (pitch && pitch > LOW_CHECK_MAX_HZ) return pitch;
    const low = detectPitchLow(decimate(scaled));
    return low && low >= LOW_ACCEPT_MIN_HZ && low <= LOW_ACCEPT_MAX_HZ ? low : pitch;
  };

  return samples => {
    const point = frequencyToIntonationPoint(detect(samples));
    missed = point ? 0 : missed + 1;
    if (point || missed > HOLD_READINGS) last = point;
    return last;
  };
}
