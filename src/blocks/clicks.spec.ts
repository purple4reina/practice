// The clicks that Beats, Measures and Duration make.
import { describe, expect, test } from "vitest";
import { Click } from "./clicks";
import {
  buildScenario, START, RECORD, STOP, DONE,
  accelerandoParam, beatsParam, metronomeParam, midiParam, patternParam, subdivisionParam,
} from "../test-support/scenario";

type Param = [string, string];

const measuresParam = (count: number): Param => ["measures", encodeURIComponent(`count:${count}`)];
const durationParam = (seconds: number): Param => ["duration", encodeURIComponent(`seconds:${seconds}`)];

const PATTERN_123 = patternParam(3, 1, [1, 2, 3]);

// The recorded clicks, without the closing downbeat.
const clicks = (...params: Param[]): Click[] =>
  buildScenario([START, RECORD, ...params, STOP, DONE], 1, 0).recordClicks.slice(0, -1);

const levels = (...params: Param[]) => clicks(...params).map(c => c.level);

// Six beats at 60 bpm, made by each block.
const SIX_BEATS: [string, Param][] = [
  ["Beats", beatsParam(6)],
  ["Measures", measuresParam(2)],
  ["Duration", durationParam(6)],
];

describe.each(SIX_BEATS)("%s", (_name, block) => {
  test("clicks each beat at its pattern level, then its subdivisions", () => {
    const result = clicks(metronomeParam(60), PATTERN_123, subdivisionParam(2, 2), block);
    expect(result.map(c => `${c.level}:${c.delay}:${!!c.isBeat}`)).toEqual([1, 2, 3, 1, 2, 3].flatMap(
      level => [`${level}:500:true`, "4:500:false"],
    ));
    expect(result.every(c => c.started && c.recording)).toBe(true);
  });

  test("moves the pattern on for the next block", () => {
    expect(levels(metronomeParam(60), PATTERN_123, block, beatsParam(2))).toEqual([1, 2, 3, 1, 2, 3, 1, 2]);
  });

  test("puts MIDI notes on the beats only", () => {
    const result = clicks(
      metronomeParam(60), PATTERN_123, subdivisionParam(2, 2), midiParam("c4+d+e+f+g+a", { recEnable: true }), block,
    );
    expect(result.map(c => c.midiNotes?.length)).toEqual(Array(6).fill([1, undefined]).flat());
  });

  test("holds its clicks for an open accelerando", () => {
    const setup = [metronomeParam(60), PATTERN_123, accelerandoParam("linear"), block];
    expect(clicks(...setup)).toEqual([]);
    const result = clicks(...setup, metronomeParam(120));
    expect(result.map(c => c.level)).toEqual([1, 2, 3, 1, 2, 3]);
    expect(result[5].delay).toBeLessThan(result[0].delay);
  });
});

describe("Duration", () => {
  test("rounds a fractional number of beats up", () => {
    expect(levels(metronomeParam(50), PATTERN_123, durationParam(2))).toEqual([1, 2]);
  });
});

describe("without a tempo", () => {
  test("Beats and Measures make no clicks", () => {
    expect(clicks(beatsParam(4), measuresParam(1))).toEqual([]);
  });

  test("Duration makes one silent click", () => {
    expect(clicks(durationParam(2))).toEqual([{ delay: 2000, level: 0, started: true, recording: true }]);
  });
});
