import { expect, test } from "vitest";
import { measureOctaves } from "./octaves";
import { frequencyToIntonationPoint } from "./visualizer/pitch-track";

const MULTIPLES = [1, 2, 4, 8];

// A note whose octaves are each `cents` out of tune, at the given amplitudes, plus
// the odd overtones of a clarinet.
function measure(hz: number, cents: number[], amplitudes = [1, 0.3, 0.2, 0.1], sampleRate = 44100, start = 0) {
  const parts = MULTIPLES.map((m, i) => [hz * m * 2 ** (cents[i] / 1200), amplitudes[i]]);
  for (const m of [3, 5, 7]) parts.push([hz * m, 0.4]);
  const samples = Float32Array.from({ length: 4096 }, (_, i) =>
    0.1 * parts.reduce((sum, [f, a]) => sum + a * Math.sin(2 * Math.PI * f * (i + start) / sampleRate + f), 0));
  return measureOctaves(samples, sampleRate, frequencyToIntonationPoint(hz * 2 ** (cents[0] / 1200))!, MULTIPLES);
}

test.each([
  [58.27, 44100], [116.54, 48000], [233.08, 44100], [440, 48000], [932.33, 44100],
])("measures each octave of %fHz on its own", (hz, sampleRate) => {
  const cents = [0, 6, -4, 3];
  // Half a second of readings. On low notes one alone can be a few cents off, but the
  // errors cancel out, and the stripes' drift adds the readings up.
  const readings = Array.from({ length: 20 }, (_, n) =>
    measure(hz, cents, undefined, sampleRate, Math.round(n * 0.025 * sampleRate)));
  cents.forEach((want, i) => {
    const mean = readings.reduce((sum, octaves) => sum + octaves[i]!.cents, 0) / readings.length;
    expect(Math.abs(mean - want)).toBeLessThan(0.25);
    for (const octaves of readings) expect(octaves[i]!.strength).toBe(1);
  });
});

test("an octave that isn't in the sound is null, and a faint one is weak", () => {
  const [first, second, third, fourth] = measure(233.08, [0, 0, 0, 0], [1, 0, 0.003, 0.1]);
  expect(first!.strength).toBe(1);
  expect(second).toBeNull();
  expect(third!.strength).toBeGreaterThan(0);
  expect(third!.strength).toBeLessThan(1);
  expect(fourth!.strength).toBe(1);
});

test("an octave too high for the sample rate is null", () => {
  expect(measure(932.33, [0, 0, 0, 0], undefined, 14000)[3]).toBeNull();
});
