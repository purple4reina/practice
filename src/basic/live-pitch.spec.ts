import { expect, test } from "vitest";
import { LIVE_WINDOW_SIZE, livePitchTracker } from "./live-pitch";

const RATE = 44100;
const silence = new Float32Array(LIVE_WINDOW_SIZE);

// Odd harmonics, like a clarinet.
function tone(hz: number, volume = 1, third = 0.1): Float32Array {
  return Float32Array.from({ length: LIVE_WINDOW_SIZE }, (_, i) => {
    const t = 2 * Math.PI * hz * i / RATE;
    return volume * (0.2 * Math.sin(t) + third * Math.sin(3 * t) + 0.05 * Math.sin(5 * t));
  });
}

const read = (samples: Float32Array) => livePitchTracker(RATE)(samples);

test.each([
  [58.27, "A#1"],  // a bass clarinet's written low C
  [130.81, "C3"],
  [277.18, "C#4"],
  [440, "A4"],
  [1046.5, "C6"],
])("reads %d Hz as %s, in tune", (hz, name) => {
  const point = read(tone(hz))!;
  expect(point.name).toBe(name);
  expect(Math.abs(point.cents)).toBeLessThan(3);
});

test("every note in range reads right, loud or quiet, even with a strong 3rd harmonic", () => {
  for (let midi = 34; midi <= 89; midi++) {
    const hz = 440 * 2 ** ((midi - 69) / 12);
    for (const samples of [tone(hz), tone(hz, 0.05), tone(hz, 1, 0.5)]) {
      const point = read(samples);
      expect(point?.note, `midi ${midi}`).toBeCloseTo(hz, 1);
      expect(Math.abs(point!.cents), `midi ${midi}`).toBeLessThan(5);
    }
  }
}, 30000);

test("sharp is positive and flat is negative", () => {
  const at = (cents: number) => read(tone(440 * 2 ** (cents / 1200)))!.cents;
  expect(at(20)).toBeCloseTo(20, 0);
  expect(at(-20)).toBeCloseTo(-20, 0);
});

test("a new note shows on the first reading", () => {
  const track = livePitchTracker(RATE);
  expect(track(tone(220))!.name).toBe("A3");
  expect(track(tone(233.08))!.name).toBe("A#3");
});

test("the note stays through a brief dropout and clears after the playing stops", () => {
  const track = livePitchTracker(RATE);
  track(tone(220));
  for (let i = 0; i < 3; i++) expect(track(silence)!.name).toBe("A3");
  expect(track(silence)).toBeNull();
});
