import { IntonationPoint } from "./visualizer/pitch-track";

// Two windows this far apart are compared. A frequency is the turn in its phase
// between them, which is unambiguous to within half a turn: about 43Hz.
const HOP = 512;

const MIN_OVER_NOISE = 3;  // an octave must stand this far above the sound around it

// An octave this much weaker than the strongest one shows fully, or not at all.
const FULL_DB = -40;
const SILENT_DB = -60;

export interface Octave {
  cents: number;     // from its own in-tune frequency
  strength: number;  // 0 to 1, how clearly it is heard
}

// The phase and amplitude of one frequency in the sound.
function probe(samples: Float32Array, start: number, length: number, turnsPerSample: number) {
  let re = 0, im = 0;
  for (let i = 0; i < length; i++) {
    const weighted = samples[start + i] * (1 - Math.cos(2 * Math.PI * (i + 0.5) / length));  // Hann
    const angle = 2 * Math.PI * turnsPerSample * i;
    re += weighted * Math.cos(angle);
    im -= weighted * Math.sin(angle);
  }
  return { amplitude: Math.hypot(re, im) / length, phase: Math.atan2(im, re) };
}

// Measures each multiple of the note on its own, so that a sharp overtone shows as
// sharp even when the note is in tune. Null for one that can't be heard.
export function measureOctaves(
  samples: Float32Array, sampleRate: number, point: IntonationPoint, multiples: number[],
): (Octave | null)[] {
  const length = samples.length - HOP;
  const amplitudeAt = (hz: number) => probe(samples, HOP, length, hz / sampleRate).amplitude;

  const heard = multiples.map(multiple => {
    const expected = multiple * point.frequency;
    const gap = point.frequency / 2;  // halfway to the next overtone
    if (expected + gap >= sampleRate / 2) return null;
    const turnsPerSample = expected / sampleRate;
    const before = probe(samples, 0, length, turnsPerSample);
    const after = probe(samples, HOP, length, turnsPerSample);
    const noise = (amplitudeAt(expected - gap) + amplitudeAt(expected + gap)) / 2;
    if (after.amplitude <= MIN_OVER_NOISE * noise) return null;
    const turns = (after.phase - before.phase) / (2 * Math.PI) - turnsPerSample * HOP;
    const hz = expected + (turns - Math.round(turns)) * sampleRate / HOP;
    return { amplitude: after.amplitude, cents: 1200 * Math.log2(hz / (multiple * point.note)) };
  });

  const strongest = Math.max(...heard.map(octave => octave?.amplitude ?? 0));
  return heard.map(octave => {
    if (!octave) return null;
    const db = 20 * Math.log10(octave.amplitude / strongest);
    const strength = Math.min(1, Math.max(0, (db - SILENT_DB) / (FULL_DB - SILENT_DB)));
    return { cents: octave.cents, strength };
  });
}
