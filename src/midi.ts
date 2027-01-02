import { midiToFreq } from "./pitch";

export interface MidiNote {
  frequency: number;
  offsetMs: number;
  durationMs: number;
  enabled?: () => boolean;  // its block's Playback switch; see enabledNotes()
}

interface ParsedNote {
  frequency: number | null;  // null = rest
  durationBeats: number;     // in beat-units (relative to time sig bottom)
}

// Base MIDI note numbers for C4 octave (middle C = 60)
const BASE_NOTES: { [key: string]: number } = {
  c: 60, d: 62, e: 64, f: 65, g: 67, a: 69, b: 71,
};

// Semitone offset from written pitch to concert (sounding) pitch for common
// transposing-instrument keys, e.g. a Bb clarinet sounds a major 2nd below
// what's written, so Bb is -2.
export const TRANSPOSE_KEYS: { value: string; label: string; semitones: number }[] = [
  { value: "C", label: "C (Concert)", semitones: 0 },
  { value: "D", label: "D", semitones: 2 },
  { value: "Eb", label: "Eb", semitones: 3 },
  { value: "F", label: "F", semitones: -7 },
  { value: "G", label: "G", semitones: -5 },
  { value: "A", label: "A", semitones: -3 },
  { value: "Bb", label: "Bb", semitones: -2 },
];

export function transposeFrequency(frequency: number, semitones: number): number {
  return frequency * Math.pow(2, semitones / 12);
}

// Regex: note-or-rest, octave modifiers, optional duration number, optional dots
const NOTE_REGEX = /^(r|es|[a-g](?:es|is)?)([',]*)(\d+)?(\.*)$/;

export function parseLilypond(text: string, timeSigBottom: number): ParsedNote[] | null {
  const trimmed = text.trim();
  if (trimmed === '') return [];

  const tokens = trimmed.split(/\s+/);
  const notes: ParsedNote[] = [];
  let prevDuration: number | null = null;

  for (const token of tokens) {
    const match = token.match(NOTE_REGEX);
    if (!match) return null;

    const [, notePart, octavePart, durationStr, dotsStr] = match;

    // Parse duration — first note must have an explicit number
    let duration: number;
    if (durationStr !== undefined) {
      duration = parseInt(durationStr, 10);
      if (duration <= 0) return null;
      if ((duration & (duration - 1)) !== 0) return null;  // not power of 2
      prevDuration = duration;
    } else if (prevDuration !== null) {
      duration = prevDuration;
    } else {
      return null;  // first note has no duration: validation error
    }

    // Each dot adds half the value of the previous addition: 1 dot = ×1.5, 2 = ×1.75, …
    const numDots = dotsStr ? dotsStr.length : 0;
    let dotMultiplier = 1;
    for (let i = 0; i < numDots; i++) {
      dotMultiplier += Math.pow(0.5, i + 1);
    }

    const durationBeats = (timeSigBottom / duration) * dotMultiplier;

    // Rest
    if (notePart === 'r') {
      notes.push({ frequency: null, durationBeats });
      continue;
    }

    // Determine note letter and accidental
    let letter: string;
    let accidental = 0;

    if (notePart === 'es') {
      // Special case: 'es' alone = E-flat
      letter = 'e';
      accidental = -1;
    } else if (notePart.endsWith('es')) {
      letter = notePart[0];
      accidental = -1;
    } else if (notePart.endsWith('is')) {
      letter = notePart[0];
      accidental = 1;
    } else {
      letter = notePart;
    }

    if (!(letter in BASE_NOTES)) return null;

    // Compute octave offset
    let octaveOffset = 0;
    for (const c of octavePart) {
      if (c === "'") octaveOffset += 12;
      else if (c === ',') octaveOffset -= 12;
    }

    const midiNote = BASE_NOTES[letter] + accidental + octaveOffset;
    const frequency = midiToFreq(midiNote);

    notes.push({ frequency, durationBeats });
  }

  return notes.length === 0 ? null : notes;
}

export class MidiSequencer {
  private notes: ParsedNote[];
  private noteIndex: number = 0;
  private beatsIntoCurrentNote: number = 0;

  constructor(notes: ParsedNote[], private enabled?: () => boolean) {
    this.notes = notes;
  }

  // A sequencer at the same position, which then advances on its own.
  clone(): MidiSequencer {
    const copy = new MidiSequencer(this.notes, this.enabled);
    copy.noteIndex = this.noteIndex;
    copy.beatsIntoCurrentNote = this.beatsIntoCurrentNote;
    return copy;
  }

  // Returns MidiNote events that start during the next `beatsToAdvance` beat-units,
  // with offsets from the start of that portion.
  // startBeat: the portion's position on timeAtBeat's scale.
  // timeAtBeat: maps a beat position to wall-clock ms.
  // Advances internal position by exactly beatsToAdvance beat-units.
  getNotesForPortion(
    beatsToAdvance: number,
    startBeat: number,
    timeAtBeat: (beat: number) => number,
  ): MidiNote[] {
    const result: MidiNote[] = [];
    const portionStartMs = timeAtBeat(startBeat);
    let pos = 0;  // position within this portion, in beat-units [0, beatsToAdvance)

    while (pos < beatsToAdvance && this.noteIndex < this.notes.length) {
      const currentNote = this.notes[this.noteIndex];
      const beatsRemainingInNote = currentNote.durationBeats - this.beatsIntoCurrentNote;
      const beatsRemainingInPortion = beatsToAdvance - pos;

      // Emit the note only when it starts (beatsIntoCurrentNote === 0)
      if (this.beatsIntoCurrentNote === 0 && currentNote.frequency !== null) {
        const noteStartBeat = startBeat + pos;
        const noteEndBeat = noteStartBeat + currentNote.durationBeats;
        const noteStartMs = timeAtBeat(noteStartBeat);
        const noteEndMs = timeAtBeat(noteEndBeat);
        result.push({
          frequency: currentNote.frequency,
          offsetMs: noteStartMs - portionStartMs,
          durationMs: noteEndMs - noteStartMs,
          enabled: this.enabled,
        });
      }

      if (beatsRemainingInNote <= beatsRemainingInPortion) {
        pos += beatsRemainingInNote;
        this.beatsIntoCurrentNote = 0;
        this.noteIndex++;
      } else {
        this.beatsIntoCurrentNote += beatsRemainingInPortion;
        pos = beatsToAdvance;
      }
    }

    return result;
  }
}
