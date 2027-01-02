import { describe, expect, test } from "vitest";
import { cutAudio } from "./cuts";
import { FakeAudioContext, bufferOf } from "./test-support/scenario";

const context = new FakeAudioContext() as unknown as AudioContext;
const ones = (length: number, rate: number, channels = 1) =>
  bufferOf(Array.from({ length: channels }, () => new Float32Array(length).fill(1)), rate);
const CUTS = [{ fromMs: 2000, toMs: 5000 }, { fromMs: 7000, toMs: 8000 }];

describe("cutAudio", () => {
  test("removes every cut from every channel", () => {
    const ramp = (sign: number) => Float32Array.from({ length: 10000 }, (_, i) => sign * i);
    const result = cutAudio(context, bufferOf([ramp(1), ramp(-1)], 1000), CUTS);
    expect(result.length).toBe(6000);
    expect(result.numberOfChannels).toBe(2);
    // One sample is the whole fade at this rate, so look beside the joins.
    for (const [at, from] of [[0, 0], [1998, 1998], [2001, 5001], [3998, 6998], [4001, 8001], [5999, 9999]]) {
      expect(result.getChannelData(0)[at]).toBe(from);
      expect(result.getChannelData(1)[at]).toBe(from ? -from : -0);
    }
  });

  test("fades 1 ms on each side of a join, and nothing else", () => {
    const data = cutAudio(context, ones(44100, 44100), [{ fromMs: 200, toMs: 500 }]).getChannelData(0);
    const join = 8820;
    expect(data[join - 1]).toBeLessThan(0.05);
    expect(data[join]).toBeLessThan(0.05);
    expect(data[join - 22]).toBeCloseTo(0.5, 1);
    expect(data[join + 21]).toBeCloseTo(0.5, 1);
    const changed = Array.from(data.keys()).filter(i => data[i] !== 1);
    expect(changed[0]).toBeGreaterThanOrEqual(join - 44);
    expect(changed[changed.length - 1]).toBeLessThan(join + 44);
  });

  test("audio that ends inside a cut ends where the cut starts, without a fade", () => {
    const result = cutAudio(context, ones(3000, 1000), CUTS);
    expect(result.length).toBe(2000);
    expect(result.getChannelData(0)[1999]).toBe(1);
  });

  test("audio with nothing to remove is returned as it is", () => {
    const buffer = ones(1500, 1000);
    expect(cutAudio(context, buffer, CUTS)).toBe(buffer);
    expect(cutAudio(context, buffer, [])).toBe(buffer);
  });

  test("leaves the original untouched", () => {
    const buffer = ones(10000, 1000);
    cutAudio(context, buffer, CUTS);
    expect(buffer.getChannelData(0).every(v => v === 1)).toBe(true);
  });
});
