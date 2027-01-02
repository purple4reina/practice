// An accelerando between two equal tempos must still give its MIDI notes real
// times: the linear curve used to divide 0 by 0 and give NaN.
import { expect, test } from "vitest";
import {
  buildScenario, START, RECORD, STOP, DONE, metronomeParam, midiParam, accelerandoParam, beatsParam,
} from "../test-support/scenario";

test("a linear accelerando from 60 to 60 plays its MIDI notes one second apart", () => {
  const { recordClicks } = buildScenario([
    START, RECORD, midiParam("c4+d+e+f", { recEnable: true }),
    metronomeParam(60), accelerandoParam("linear"), beatsParam(4), metronomeParam(60),
    STOP, DONE,
  ], 1, 0);

  const notes: { start: number; duration: number }[] = [];
  let clickStart = 0;
  for (const click of recordClicks) {
    for (const note of click.midiNotes ?? []) {
      notes.push({ start: Math.round(clickStart + note.offsetMs), duration: Math.round(note.durationMs) });
    }
    clickStart += click.delay;
  }

  expect(notes).toEqual([0, 1000, 2000, 3000].map(start => ({ start, duration: 1000 })));
});
