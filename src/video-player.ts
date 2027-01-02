import { PART_PAUSE_MS, clipMsAt, pauseStartsMs } from "./part-pauses";

const DRIFT_THRESHOLD_SEC = 0.08;

export default class VideoPlayerDevice {
  private videoElement: HTMLVideoElement;
  private liveStream: MediaStream | null = null;
  private blobUrl: string | null = null;
  private isPlaying: boolean = false;
  private playGeneration = 0; // bumped by each play(), so a superseded one can tell

  // Sync references — set on play()
  private audioContext: AudioContext | null = null;
  private audioStartCtxTime: number = 0;
  private playbackRate: number = 1;
  private mediaTimeOffsetSec: number = 0;
  private joinsMs: number[] = [];
  private pauseTimeouts: number[] = [];

  constructor() {
    this.videoElement = document.getElementById("video-element") as HTMLVideoElement;
  }

  // Shows the camera, or nothing for null. A clip that is playing stays until it stops.
  setLiveStream(stream: MediaStream | null): void {
    this.liveStream = stream;
    if (this.isPlaying) return;
    if (stream) this.restoreLivePreview();
    else this.videoElement.srcObject = null;
  }

  // `joinsMs`: where playback pauses between two parts, in ms of media after its start.
  async play(
    blob: Blob,
    playbackRate: number,
    audioContext: AudioContext,
    audioStartCtxTime: number,
    videoOffsetMs: number,
    videoLatencyMs: number,
    joinsMs: number[] = [],
  ): Promise<void> {
    this.stop();
    const generation = ++this.playGeneration;

    this.audioContext = audioContext;
    this.audioStartCtxTime = audioStartCtxTime;
    this.playbackRate = playbackRate;
    this.joinsMs = joinsMs;
    this.isPlaying = true;

    this.blobUrl = URL.createObjectURL(blob);
    this.videoElement.srcObject = null;
    this.videoElement.src = this.blobUrl;
    this.videoElement.muted = true;
    this.videoElement.playbackRate = playbackRate;
    this.videoElement.classList.remove("mirrored");

    this.mediaTimeOffsetSec = (videoOffsetMs + videoLatencyMs) / 1000;
    this.videoElement.currentTime = Math.max(0, this.mediaTimeOffsetSec);

    for (const ms of pauseStartsMs(joinsMs, 0, playbackRate)) {
      this.pauseTimeouts.push(
        window.setTimeout(() => this.videoElement.pause(), ms),
        window.setTimeout(() => { this.videoElement.play().catch(() => {}); }, ms + PART_PAUSE_MS),
      );
    }

    try {
      await this.videoElement.play();
    } catch (err) {
      // A seek's stop() aborts the previous play(); that rejection must not stop
      // the playback that replaced it.
      if (generation !== this.playGeneration) return;
      console.error("Video playback failed:", err);
      this.stop();
      return;
    }
    if (generation !== this.playGeneration) return;

    this.scheduleDriftCorrection();
  }

  private scheduleDriftCorrection(): void {
    const rVFC = (this.videoElement as any).requestVideoFrameCallback?.bind(this.videoElement);
    if (!rVFC) return;

    const callback = (_now: number, metadata: { mediaTime: number }) => {
      if (!this.isPlaying || !this.audioContext) return;

      const expectedMediaTime = this.mediaTimeOffsetSec + clipMsAt(
        this.joinsMs, 0, this.playbackRate, (this.audioContext.currentTime - this.audioStartCtxTime) * 1000) / 1000;
      const drift = metadata.mediaTime - expectedMediaTime;

      if (Math.abs(drift) > DRIFT_THRESHOLD_SEC) {
        this.videoElement.currentTime = Math.max(0, expectedMediaTime);
      }

      if (this.isPlaying) {
        rVFC(callback);
      }
    };

    rVFC(callback);
  }

  stop(): void {
    this.pauseTimeouts.forEach(timeout => clearTimeout(timeout));
    this.pauseTimeouts = [];
    if (!this.isPlaying && !this.blobUrl) {
      // Already stopped — but still ensure live preview is showing if we have a stream
      this.restoreLivePreview();
      return;
    }

    this.isPlaying = false;
    try {
      this.videoElement.pause();
    } catch (_) {}

    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }

    this.videoElement.removeAttribute("src");
    this.videoElement.load();

    this.restoreLivePreview();
  }

  private restoreLivePreview(): void {
    if (this.liveStream && this.videoElement.srcObject !== this.liveStream) {
      this.videoElement.srcObject = this.liveStream;
      this.videoElement.muted = true;
      this.videoElement.playbackRate = 1;
      this.videoElement.classList.add("mirrored");
      this.videoElement.play().catch(() => {});
    }
  }
}
