export default class PlayerDevice {
  private audioContext: AudioContext;
  private sourceNode: AudioBufferSourceNode | null = null;
  private gainNode: GainNode;

  private playbackRate: number = 1.0;
  private onEndedCallback: (() => void) | null = null;
  private startTime: number = 0;

  constructor(audioContext: AudioContext) {
    this.audioContext = audioContext;
    this.gainNode = audioContext.createGain();
    this.gainNode.connect(audioContext.destination);
  }

  play(buffer: AudioBuffer, playbackRate: number = 1.0, onEnded?: () => void, offsetSec: number = 0): number {
    this.stop(); // Stop any current playback

    this.sourceNode = this.audioContext.createBufferSource();
    this.sourceNode.buffer = buffer;
    this.sourceNode.playbackRate.value = playbackRate;
    this.sourceNode.connect(this.gainNode);

    this.playbackRate = playbackRate;
    this.onEndedCallback = onEnded || null;

    // Only the current source may report its end: a stopped or replaced source
    // fires onended late, and must not end the playback that replaced it.
    const source = this.sourceNode;
    const callback = this.onEndedCallback;
    source.onended = () => {
      if (this.sourceNode === source && callback) {
        callback();
      }
    };

    const startTime = this.audioContext.currentTime;
    this.startTime = startTime;
    this.sourceNode.start(startTime, Math.max(0, offsetSec));

    return startTime;
  }

  stop(): void {
    if (this.sourceNode) {
      this.sourceNode.onended = null;
      this.sourceNode.stop();
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
  }
}
