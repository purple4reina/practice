import { expect, test } from "vitest";
import { MidiSequencer, parseLilypond } from "./midi";

test("times each note with the given function, and carries on where the last portion ended", () => {
  const sequencer = new MidiSequencer(parseLilypond("a'8 r8 a'2 a'4", 4)!);
  const timeAtBeat = (beat: number) => 100 * beat ** 2;

  const at = (beats: number, startBeat: number) =>
    sequencer.getNotesForPortion(beats, startBeat, timeAtBeat).map(n => [n.offsetMs, n.durationMs]);

  expect(at(1, 0)).toEqual([[0, 25]]);      // beat 0 to 0.5, then a rest
  expect(at(1, 1)).toEqual([[0, 800]]);     // beat 1 to 3
  expect(at(1.5, 2)).toEqual([[500, 700]]); // still held until beat 3, then beat 3 to 4
  expect(at(1, 3.5)).toEqual([]);
});
