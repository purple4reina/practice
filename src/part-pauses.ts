import { Click } from "./blocks/clicks";

// Playback pauses between the parts of a recording. The pauses are not in the clip:
// its audio, clicks and times run on, and playback holds still at each join. A join is
// where two parts meet, in ms in the clip.

export const PART_PAUSE_MS = 200;  // as heard, whatever the playback speed

const SAME_MS = 0.001;  // closer than this is the same time, after rounding

// The joins that playback from `startMs` still has to pause at.
export function joinsAfter(joinsMs: number[], startMs: number): number[] {
  return joinsMs.filter(ms => ms > startMs + SAME_MS);
}

// When each pause starts, in ms of real time after playback starts at `startMs`.
export function pauseStartsMs(joinsMs: number[], startMs: number, playbackRate: number): number[] {
  return joinsAfter(joinsMs, startMs).map((ms, i) => (ms - startMs) / playbackRate + i * PART_PAUSE_MS);
}

// Where in the clip playback is, `playedMs` of real time after it started at `startMs`.
export function clipMsAt(joinsMs: number[], startMs: number, playbackRate: number, playedMs: number): number {
  let pausedMs = 0;
  for (const pauseStart of pauseStartsMs(joinsMs, startMs, playbackRate)) {
    pausedMs += Math.max(0, Math.min(PART_PAUSE_MS, playedMs - pauseStart));
  }
  return startMs + (playedMs - pausedMs) * playbackRate;
}

// How far through a pause playback is at that time, from 0 to 1. 0 outside the pauses.
export function pauseProgress(joinsMs: number[], startMs: number, playbackRate: number, playedMs: number): number {
  for (const pauseStart of pauseStartsMs(joinsMs, startMs, playbackRate)) {
    const progress = (playedMs - pauseStart) / PART_PAUSE_MS;
    if (progress >= 0 && progress < 1) return progress;
  }
  return 0;
}

// Lengthens the last click of each part by `pauseMs`, and any MIDI note held into the
// next part. Skips the first `skip` parts, which playback starts after.
export function addPauses(clicks: Click[], pauseMs: number, skip: number): Click[] {
  const pausesAt: number[] = [];  // when each next part starts, in click time
  let elapsed = 0;
  for (const click of clicks) {
    elapsed += click.delay;
    if (click.endsPart) pausesAt.push(elapsed);
  }
  pausesAt.splice(0, skip);

  elapsed = 0;
  return clicks.map(click => {
    const startMs = elapsed;
    elapsed += click.delay;
    const pausesIn = (fromMs: number, toMs: number) =>
      pauseMs * pausesAt.filter(ms => ms > fromMs + SAME_MS && ms < toMs - SAME_MS).length;
    const ends = click.endsPart && pausesAt.some(ms => Math.abs(ms - elapsed) < SAME_MS);
    return {
      ...click,
      delay: click.delay + (ends ? pauseMs : 0),
      midiNotes: click.midiNotes?.map(note => {
        const noteMs = startMs + note.offsetMs;
        return { ...note, durationMs: note.durationMs + pausesIn(noteMs, noteMs + note.durationMs) };
      }),
    };
  });
}
