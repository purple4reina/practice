import { Click } from "./clicks";
import { accelFunctions } from "./accel-functions";

// Moves the clicks held by an accelerando, and their MIDI notes, from the steady
// starting tempo to the curve that ends at the final tempo. Changes them in place.
export function retimeClicks(clicks: Click[], kind: string | undefined, initialBpm: number, finalBpm: number) {
  const timeFn = accelFunctions[kind as keyof typeof accelFunctions];
  if (!timeFn) {
    throw new Error(`${kind} accelerando kind not found`);
  }

  const initialTempo = initialBpm / 60 / 1000;  // beats per ms
  const finalTempo = finalBpm / 60 / 1000;  // beats per ms
  // Without a starting tempo there is no curve, so the clicks keep their lengths.
  if (!(initialTempo > 0)) return;

  const totalBeats = clicks.reduce((sum, click) => sum + click.delay * initialTempo, 0);
  // The curves are only valid up to the last beat. After it, such as for a
  // MIDI note that is still held, the tempo stays at the final tempo.
  const timeAtBeat = (beat: number): number => {
    if (beat <= 0) return 0;
    const thisClick = Math.min(beat, totalBeats);
    return timeFn({ thisClick, totalClicks: totalBeats, initialTempo, finalTempo })
      + (beat - thisClick) / finalTempo;
  };

  let beat = 0;
  for (const click of clicks) {
    const clickMs = timeAtBeat(beat);
    for (const note of click.midiNotes ?? []) {
      const noteBeat = beat + note.offsetMs * initialTempo;
      const noteMs = timeAtBeat(noteBeat);
      note.durationMs = timeAtBeat(noteBeat + note.durationMs * initialTempo) - noteMs;
      note.offsetMs = noteMs - clickMs;
    }
    beat += click.delay * initialTempo;
    click.delay = timeAtBeat(beat) - clickMs;
  }
}
