// An Accelerando holds the clicks after it until the next Set Metronome. They must
// come out in order, at the right times, with their MIDI notes on the right beats.
import { describe, expect, test } from "vitest";
import { Click } from "../blocks/clicks";
import BlockManager from "../blocks";
import { accelFunctions } from "../blocks/accel-functions";
import {
  buildScenario, START, RECORD, STOP, DONE, accelerandoParam, beatsParam, customClicksParam, metronomeParam,
  midiParam, patternParam, pauseParam, subdivisionParam,
} from "../test-support/scenario";

type Param = [string, string];

const durationParam = (seconds: number): Param => ["duration", encodeURIComponent(`seconds:${seconds}`)];
const midi = (notation: string) => midiParam(notation, { recEnable: true, playEnable: true });
const LINEAR = accelerandoParam("linear");

const scenario = (...params: Param[]) => buildScenario([START, RECORD, ...params, STOP, DONE], 1, 0);
// The recorded clicks, without the closing downbeat.
const clicks = (...params: Param[]): Click[] => scenario(...params).recordClicks.slice(0, -1);

// Which click each MIDI note is on.
const noteClicks = (all: Click[]) => all.flatMap((c, i) => (c.midiNotes ?? []).map(() => i));

// Each MIDI note's start and length, in ms from the first click.
function notes(all: Click[]) {
  let clickStart = 0;
  return all.flatMap(click => {
    const found = (click.midiNotes ?? []).map(n => ({ start: clickStart + n.offsetMs, duration: n.durationMs }));
    clickStart += click.delay;
    return found;
  });
}

describe("a Pause inside an accelerando", () => {
  test("plays in its place and stretches with the tempo", () => {
    const result = clicks(metronomeParam(60), LINEAR, beatsParam(4), pauseParam(1000), beatsParam(2), metronomeParam(120));
    expect(result.map(c => c.level)).toEqual([1, 1, 1, 1, 0, 1, 1]);
    // One second at 60 bpm is one beat, so the curve is that of seven beats.
    const beats = clicks(metronomeParam(60), LINEAR, beatsParam(7), metronomeParam(120));
    result.forEach((c, i) => expect(c.delay).toBeCloseTo(beats[i].delay, 6));
  });

  test("takes no MIDI notes, as at a steady tempo", () => {
    const blocks = [midi("c4+d+e"), beatsParam(2), pauseParam(777), beatsParam(1), metronomeParam(120)];
    expect(noteClicks(clicks(metronomeParam(60), LINEAR, ...blocks))).toEqual([0, 1, 3]);
    expect(noteClicks(clicks(metronomeParam(60), ...blocks))).toEqual([0, 1, 3]);
  });
});

test("without a tempo, Duration and Pause keep their order and length", () => {
  const result = clicks(LINEAR, durationParam(2), pauseParam(777), customClicksParam("3:500"), metronomeParam(120), beatsParam(1));
  expect(result.map(c => [c.level, c.delay])).toEqual([[0, 2000], [0, 777], [3, 500], [1, 500]]);
});

describe("an accelerando with no closing Set Metronome", () => {
  const BLOCKS = [beatsParam(4), pauseParam(777), beatsParam(2)];
  const SETUP = [metronomeParam(60), patternParam(3, 1, [1, 2, 3]), subdivisionParam(2, 2), midi("c4+d8+e+f4+g+a+b+c")];

  test("plays at a steady tempo, as if it weren't there", () => {
    const withAccel = scenario(...SETUP, LINEAR, ...BLOCKS);
    const without = scenario(...SETUP, ...BLOCKS);
    expect(without.recordClicks).toHaveLength(14);
    expect(withAccel.recordClicks).toEqual(without.recordClicks);
    expect(withAccel.playClicks).toEqual(without.playClicks);
  });

  test("keeps the closing downbeat when beats follow Stop Recording", () => {
    const build = (...accel: Param[]) =>
      buildScenario([START, ...SETUP, RECORD, ...accel, beatsParam(4), STOP, beatsParam(1), DONE], 1, 0);
    expect(build(LINEAR).recordClicks).toEqual(build().recordClicks);
    expect(build(LINEAR).playClicks).toEqual(build().playClicks);
  });

  test("a second Accelerando takes over from the first", () => {
    const result = clicks(metronomeParam(60), LINEAR, beatsParam(4), LINEAR, beatsParam(4), metronomeParam(120));
    expect(result).toHaveLength(8);
    expect(result.slice(0, 4).map(c => c.delay)).toEqual([1000, 1000, 1000, 1000]);
    expect(result.slice(4)).toEqual(clicks(metronomeParam(60), LINEAR, beatsParam(4), metronomeParam(120)));
  });
});

// Clicks added on the waveform are placed from the block's start.
test.each([
  ["open", [] as Param[]],
  ["closed", [metronomeParam(120)]],
])("blockStartMs counts the held clicks of an %s accelerando", (_name, closing) => {
  const { playClicks } = scenario(metronomeParam(60), LINEAR, beatsParam(4), customClicksParam("500"), ...closing);
  const manager = new BlockManager();  // reads the URL that the scenario left
  const expected = playClicks.slice(0, 4).reduce((sum, c) => sum + c.delay, 0);
  expect(expected).toBeGreaterThan(0);
  expect(manager.blockStartMs(manager.blocksOfType("clicks")[0])).toBeCloseTo(expected, 6);
});

describe("MIDI notes inside an accelerando", () => {
  test("stay on the beats when the subdivision changes partway", () => {
    const result = clicks(
      midi("c4+d+e+f"), metronomeParam(60), LINEAR, subdivisionParam(1, 1), beatsParam(2),
      subdivisionParam(4, 4), beatsParam(2), metronomeParam(120),
    );
    expect(noteClicks(result)).toEqual([0, 1, 2, 6]);
  });

  test("start at the MIDI block, not at the Accelerando", () => {
    const result = clicks(metronomeParam(60), LINEAR, beatsParam(2), midi("c4+d"), beatsParam(2), metronomeParam(120));
    expect(noteClicks(result)).toEqual([2, 3]);
  });

  describe.each(Object.keys(accelFunctions))("%s", kind => {
    test.each([[60, 120], [120, 60]])("from %i to %i, a note held past the end goes on at the final tempo", (from, to) => {
      const result = clicks(midi("c4+d+e+f1"), metronomeParam(from), accelerandoParam(kind), beatsParam(4), metronomeParam(to));
      const found = notes(result);
      expect(found).toHaveLength(4);
      let start = 0;
      result.forEach((click, i) => {
        expect(found[i].start).toBeCloseTo(start, 5);
        // The last note has one beat inside the accelerando and three after it.
        expect(found[i].duration).toBeCloseTo(i < 3 ? click.delay : click.delay + 3 * 60000 / to, 5);
        start += click.delay;
      });
    });

    test("a note within a beat follows the curve", () => {
      const eighths = clicks(midi("c8+d+e+f"), metronomeParam(60), accelerandoParam(kind), beatsParam(2), metronomeParam(120));
      const split = clicks(metronomeParam(60), subdivisionParam(2, 2), accelerandoParam(kind), beatsParam(2), metronomeParam(120));
      let start = 0;
      notes(eighths).forEach((note, i) => {
        expect(note.start).toBeCloseTo(start, 5);
        expect(note.duration).toBeCloseTo(split[i].delay, 5);
        start += split[i].delay;
      });
    });
  });
});
