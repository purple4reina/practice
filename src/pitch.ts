// Shared pitch and level maths. MIDI numbers: C4 = 60, A4 = 69.

export const CHROMATIC_NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// The (fractional) MIDI number of a frequency.
export function freqToMidi(frequency: number): number {
  return 12 * Math.log2(frequency / 440) + 69;
}

// Name of a whole MIDI number, black keys always as sharps, e.g. "A#1".
export function sharpNoteName(midi: number): string {
  return `${CHROMATIC_NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export function rms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}
