import { Click } from "./blocks/clicks";

// A take is recorded straight through. The time between its Start / Stop Recording
// pairs is then cut out of both the audio and the playback clicks.

// Time to take out of a take. ClipSettings says what the times count from.
export interface Cut {
  fromMs: number;
  toMs: number;
}

// Only enough that the joins don't pop: accuracy matters more here than quality.
const JOIN_FADE_MS = 1;

// The cuts between the recorded parts, in unscaled click time from the first recorded
// click. Each part keeps its prelay and postlay, which Recording Speed doesn't scale. A
// gap too short to hold both isn't cut. `recordClicks` must not have the end marker.
export function findCuts(recordClicks: Click[], recordSpeed: number, prelayMs: number, postlayMs: number): Cut[] {
  const cuts: Cut[] = [];
  let elapsed = 0;
  let partEndMs: number | null = null;  // null until the first recorded click
  for (const click of recordClicks) {
    if (click.recording) {
      if (partEndMs !== null) {
        const fromMs = partEndMs + postlayMs * recordSpeed;
        const toMs = elapsed - prelayMs * recordSpeed;
        if (fromMs < toMs) cuts.push({ fromMs, toMs });
      }
      partEndMs = elapsed + click.delay;
    }
    if (partEndMs !== null) elapsed += click.delay;
  }
  return cuts;
}

// Moves the clicks and their MIDI notes to where they are once the cuts are out. A
// closing downbeat that is left with no time is dropped, as it would sound together
// with the next part's first click.
export function cutClicks(clicks: Click[], cuts: Cut[]): Click[] {
  if (cuts.length === 0) return clicks;
  const moved = (ms: number) =>
    cuts.reduce((result, { fromMs, toMs }) => result - Math.max(0, Math.min(ms, toMs) - fromMs), ms);

  const result: Click[] = [];
  let elapsed = 0;
  for (const click of clicks) {
    const startMs = moved(elapsed);
    const delay = moved(elapsed + click.delay) - startMs;
    const midiNotes = click.midiNotes?.map(note => {
      // Its length is fixed, but it must end by the next part.
      if (click.closing) return { ...note, durationMs: Math.min(note.durationMs, delay) };
      const noteMs = elapsed + note.offsetMs;
      return {
        ...note,
        offsetMs: moved(noteMs) - startMs,
        durationMs: moved(noteMs + note.durationMs) - moved(noteMs),
      };
    });
    const endMs = elapsed + click.delay;
    const endsPart = cuts.some(({ fromMs, toMs }) => fromMs >= elapsed && toMs <= endMs);
    elapsed = endMs;
    if (click.delay > 0 && delay < 1e-6) {
      if (endsPart && result.length > 0) result[result.length - 1].endsPart = true;
      continue;
    }
    result.push({ ...click, delay, midiNotes, ...(endsPart && { endsPart }) });
  }
  return result;
}

// Where the parts meet in audio that the cuts were taken out of, in ms. `durationMs` is
// the length of that audio, which is short of the later parts if the take was stopped early.
export function findJoins(cuts: Cut[], durationMs: number): number[] {
  let removedMs = 0;
  return cuts.map(({ fromMs, toMs }) => {
    const joinMs = fromMs - removedMs;
    removedMs += toMs - fromMs;
    return joinMs;
  }).filter(ms => ms < durationMs - 1);
}

// The audio without the cuts, which are in ms from its start. Returns the same buffer
// if it has nothing to remove, such as when the take was stopped before the first cut.
export function cutAudio(audioContext: BaseAudioContext, buffer: AudioBuffer, cuts: Cut[]): AudioBuffer {
  const { length, sampleRate, numberOfChannels } = buffer;
  const sampleAt = (ms: number) => Math.min(length, Math.round(ms / 1000 * sampleRate));

  const parts: { from: number, to: number }[] = [];
  let from = 0;
  for (const cut of cuts) {
    parts.push({ from, to: sampleAt(cut.fromMs) });
    from = sampleAt(cut.toMs);
  }
  parts.push({ from, to: length });
  const kept = parts.filter(part => part.from < part.to);
  const keptLength = kept.reduce((sum, part) => sum + part.to - part.from, 0);
  if (keptLength === length) return buffer;

  const result = audioContext.createBuffer(numberOfChannels, keptLength, sampleRate);
  const fade = Math.round(JOIN_FADE_MS / 1000 * sampleRate);
  for (let channel = 0; channel < numberOfChannels; channel++) {
    const source = buffer.getChannelData(channel);
    const target = result.getChannelData(channel);
    let at = 0;
    kept.forEach((part, i) => {
      target.set(source.subarray(part.from, part.to), at);
      const end = at + part.to - part.from;
      for (let j = 0; j < Math.min(fade, end - at); j++) {
        const gain = (j + 0.5) / fade;
        if (i > 0) target[at + j] *= gain;
        if (i < kept.length - 1) target[end - 1 - j] *= gain;
      }
      at = end;
    });
  }
  return result;
}
