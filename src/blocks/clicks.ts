import { MidiNote, MidiSequencer } from "../midi";

class ClickStateAccel {
  enabled: boolean = false;
  kind: string | undefined;
  clicks: Click[] = [];

  reset() {
    this.enabled = false;
    this.kind = undefined;
    this.clicks = [];
  }

  start(kind: string) {
    this.reset();
    this.enabled = true;
    this.kind = kind;
  }
}

export class ClickState {
  phase: string;
  bpm: number = 0;
  beatsPerMeasure: number = 1;
  subdivisions: number = 1;
  beatIndex: number = 1;
  beatPattern: number[] = [1];
  started: boolean = false;
  recording: boolean = false;
  accel = new ClickStateAccel();
  midiSequencers: MidiSequencer[] = [];

  constructor(phase: "record" | "play") {
    this.phase = phase;
  }

  getLevel(): number {
    let level = this.beatPattern[this.beatIndex % this.beatsPerMeasure];
    if (this.phase == "play" && level === 0) {
      level = (this.beatIndex % this.beatsPerMeasure) === 0 ? 1 : 2;
    }
    return level;
  }

  getMidiNotesForBeat(beatMs: number): MidiNote[] {
    const result: MidiNote[] = [];
    for (const sequencer of this.midiSequencers) {
      for (const note of sequencer.getNotesForBeat(beatMs)) {
        result.push(note);
      }
    }
    return result;
  }

  getMidiNotesForPortion(beatsToAdvance: number, durationMs: number): MidiNote[] {
    const result: MidiNote[] = [];
    for (const sequencer of this.midiSequencers) {
      for (const note of sequencer.getNotesForPortion(beatsToAdvance, durationMs)) {
        result.push(note);
      }
    }
    return result;
  }

  getMidiNotesForPortionWithAccelFn(
    beatsToAdvance: number,
    accumBeatStart: number,
    timeFnAtBeat: (beat: number) => number,
  ): MidiNote[] {
    const result: MidiNote[] = [];
    for (const sequencer of this.midiSequencers) {
      for (const note of sequencer.getNotesForPortionWithAccelFn(beatsToAdvance, accumBeatStart, timeFnAtBeat)) {
        result.push(note);
      }
    }
    return result;
  }
}

export interface Click {
  delay: number,
  level: number,
  started: boolean,
  recording: boolean,
  isBeat?: boolean,
  midiNotes?: MidiNote[],
}

// Yields the click, or holds it if an accelerando is open: the Metronome block
// that closes the accelerando works out the held clicks' timing.
export function* emitClick(state: ClickState, click: Click): Generator<Click> {
  if (state.accel.enabled) {
    state.accel.clicks.push(click);
  } else {
    yield click;
  }
}

// The clicks for `beats` beats, each followed by its subdivisions. A fractional
// number of beats rounds up. Without a tempo there are no clicks.
export function* beatClicks(state: ClickState, beats: number): Generator<Click> {
  const { bpm, subdivisions, started, recording } = state;
  if (bpm === 0 || subdivisions === 0) return;

  const beatMs = 60 / bpm * 1000;
  const delay = 60 / bpm / subdivisions * 1000;
  for (let i = 0; i < beats; i++) {
    const level = state.getLevel();
    // In an accelerando, the closing Metronome block adds the MIDI notes.
    const midiNotes = state.accel.enabled ? undefined : state.getMidiNotesForBeat(beatMs);
    yield* emitClick(state, { delay, level, started, recording, isBeat: true, midiNotes });
    for (let j = 1; j < subdivisions; j++) {
      yield* emitClick(state, { delay, level: 4, started, recording });
    }
    state.beatIndex++;
  }
}
