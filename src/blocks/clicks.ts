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

  // The notes that start during the next beat, at a steady tempo.
  getMidiNotesForBeat(beatMs: number): MidiNote[] {
    return this.notesForBeat(this.midiSequencers, beatMs);
  }

  // The same notes, without using them up.
  peekMidiNotesForBeat(beatMs: number): MidiNote[] {
    return this.notesForBeat(this.midiSequencers.map(s => s.clone()), beatMs);
  }

  private notesForBeat(sequencers: MidiSequencer[], beatMs: number): MidiNote[] {
    const result: MidiNote[] = [];
    for (const sequencer of sequencers) {
      result.push(...sequencer.getNotesForPortion(1, 0, beat => beat * beatMs));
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
  closing?: boolean,  // the closing downbeat of a recorded part that another part follows
  endsPart?: boolean, // the recording is cut before the next click, so playback pauses there
  midiNotes?: MidiNote[],
}

// The notes whose switch is on now.
export function enabledNotes(notes: MidiNote[]): MidiNote[] {
  return notes
    .filter(note => note.enabled?.() ?? true)
    .map(({ enabled, ...note }) => note);
}

// Yields the click, or holds it if an accelerando is open. Held clicks are timed for
// the steady tempo. The Metronome block that closes the accelerando retimes them and
// their MIDI notes; if there is none, they play as they are.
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
    const midiNotes = state.getMidiNotesForBeat(beatMs);
    yield* emitClick(state, { delay, level, started, recording, isBeat: true, midiNotes });
    for (let j = 1; j < subdivisions; j++) {
      yield* emitClick(state, { delay, level: 4, started, recording });
    }
    state.beatIndex++;
  }
}
