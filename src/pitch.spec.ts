import { describe, expect, test } from "vitest";
import { freqToMidi, midiToFreq, rms, sharpNoteName } from "./pitch";

describe("midiToFreq and freqToMidi", () => {
  test.each([[69, 440], [57, 220], [60, 261.6256], [34, 58.2705]])("MIDI %i is %f Hz", (midi, hz) => {
    expect(midiToFreq(midi)).toBeCloseTo(hz, 4);
    expect(freqToMidi(hz)).toBeCloseTo(midi, 4);
  });
});

describe("sharpNoteName", () => {
  test.each([[69, "A4"], [60, "C4"], [59, "B3"], [34, "A#1"], [0, "C-1"], [-1, "B-2"]])("MIDI %i is %s", (midi, name) => {
    expect(sharpNoteName(midi)).toBe(name);
  });
});

describe("rms", () => {
  test("is the root of the mean square", () => {
    expect(rms(new Float32Array([1, -7]))).toBe(5);
  });
});
