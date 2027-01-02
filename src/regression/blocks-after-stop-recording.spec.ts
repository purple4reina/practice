// Blocks between Stop Recording and Stop are heard while recording, but are in
// neither the captured audio nor the playback clicks.
import { describe, expect, test } from "vitest";
import {
  buildScenario,
  START,
  RECORD,
  STOP,
  DONE,
  metronomeParam,
  subdivisionParam,
  beatsParam,
  midiParam,
  patternParam,
  accelerandoParam,
} from "../test-support/scenario";

type Params = Parameters<typeof buildScenario>[0];

const take = (after: Params, speed = 1, pads = {}) => buildScenario(
  [START, metronomeParam(60), subdivisionParam(1, 1), patternParam(4, 1, [1, 2, 3, 2]),
    RECORD, beatsParam(4), STOP, ...after, DONE],
  speed, 0, pads,
);

describe("blocks between Stop Recording and Stop", () => {
  for (const speed of [1, 0.5]) {
    for (const postlayMs of [0, 350]) {
      test(`the session outlasts all of their clicks (speed ${speed}, postlay ${postlayMs})`, () => {
        const { recordClicks, settings } = take([beatsParam(8)], speed, { postlayMs });
        expect(recordClicks).toHaveLength(4 + 8 + 1);
        const closingDownbeatMs = settings.recordingPrelay + 12000 / speed;
        expect(settings.stopDelay).toBeGreaterThan(closingDownbeatMs);
      });
    }
  }

  test("they don't lengthen the captured audio", () => {
    expect(take([beatsParam(8)]).settings.stopRecordingDelay).toBe(take([]).settings.stopRecordingDelay);
  });

  test("they don't change the playback clicks, closing downbeat included", () => {
    const after: Params = [
      patternParam(3, 1, [3, 3, 3]),
      midiParam("c4+d+e+f", { recEnable: true, playEnable: true }),
      beatsParam(2),
    ];
    expect(take(after).playClicks).toEqual(take([]).playClicks);
  });

  test("a recorded accelerando still plays back when its closing metronome comes after Stop Recording", () => {
    const { playClicks } = buildScenario(
      [START, metronomeParam(120), subdivisionParam(1, 1), RECORD, accelerandoParam("linear"),
        beatsParam(8), STOP, metronomeParam(60), beatsParam(2), DONE],
      1, 0,
    );
    expect(playClicks.filter(c => c.isBeat)).toHaveLength(8);
  });
});
