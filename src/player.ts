import { PART_PAUSE_MS, joinsAfter, pauseStartsMs } from "./part-pauses";

export default class PlayerDevice {
  private audioContext: AudioContext;
  private sourceNodes: AudioBufferSourceNode[] = [];
  private gainNode: GainNode;

  constructor(audioContext: AudioContext) {
    this.audioContext = audioContext;
    this.gainNode = audioContext.createGain();
    this.gainNode.connect(audioContext.destination);
  }

  // `joinsMs`: where in the buffer playback pauses between two parts.
  play(buffer: AudioBuffer, playbackRate: number = 1.0, onEnded?: () => void, offsetSec: number = 0, joinsMs: number[] = []): number {
    this.stop(); // Stop any current playback

    const offset = Math.max(0, offsetSec);
    const startTime = this.audioContext.currentTime;
    const joins = joinsAfter(joinsMs, offset * 1000).map(ms => ms / 1000);
    const pauses = pauseStartsMs(joinsMs, offset * 1000, playbackRate);

    // One source for each part, all scheduled now so that the pauses are exact.
    const starts = [offset, ...joins];
    this.sourceNodes = starts.map((from, i) => {
      const source = this.audioContext.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = playbackRate;
      source.connect(this.gainNode);
      const when = i === 0 ? startTime : startTime + (pauses[i - 1] + PART_PAUSE_MS) / 1000;
      if (i < joins.length) source.start(when, from, joins[i] - from);
      else source.start(when, from);
      return source;
    });

    // Only the current sources may report the end: a stopped or replaced source
    // fires onended late, and must not end the playback that replaced it.
    const last = this.sourceNodes[this.sourceNodes.length - 1];
    last.onended = () => {
      if (this.sourceNodes.includes(last)) onEnded?.();
    };

    return startTime;
  }

  stop(): void {
    for (const source of this.sourceNodes) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sourceNodes = [];
  }
}
