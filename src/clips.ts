import audioBufferToWav from 'audiobuffer-to-wav';
import { Click } from "./blocks/clicks";
import { Cut, cutClicks, findCuts, findJoins } from "./cuts";

export const DEFAULT_PRELAY_MS = 100;
export const DEFAULT_POSTLAY_MS = 350;
// Users tuned their audio latency setting while the prelay was fixed at this
// value, so that setting already holds this much prelay. Keep it at 100 even if
// DEFAULT_PRELAY_MS changes, or every tuned setting goes wrong.
const LATENCY_TUNED_PRELAY_MS = 100;
// How long endRecording() waits after the last click and its postlay.
const STOP_GRACE_MS = 100;

export class ClipSettings {
  public recordClicks: Click[];
  public playClicks: Click[];
  // `playClicks` with the MIDI notes that are switched on now. Both still hold the
  // whole gaps between the recorded parts.
  public currentPlayClicks: () => Click[] = () => this.playClicks;

  public recordSpeed: number;
  public recordingPrelay: number;  // ms kept before the first click
  public recordPostlay: number;    // ms kept after the last click
  public startRecordingDelay: number;
  public stopRecordingDelay: number;
  public stopDelay: number;
  public cuts: Cut[];       // in unscaled click time, from the first recorded click
  public audioCuts: Cut[];  // the same, in ms from the start of the recorded audio
  public latency: number;
  public videoEnabled: boolean;
  public videoLatencyMs: number;

  constructor(
    recordClicks: Click[],
    playClicks: Click[],
    recordSpeed: number,
    latency: number,
    videoEnabled: boolean = false,
    videoLatencyMs: number = 0,
    prelayMs: number = DEFAULT_PRELAY_MS,
    postlayMs: number = DEFAULT_POSTLAY_MS,
  ) {
    this.recordClicks = recordClicks;
    this.playClicks = playClicks;
    this.recordSpeed = recordSpeed;
    this.recordingPrelay = prelayMs;
    this.recordPostlay = postlayMs;

    const { firstClickMs, lastClickEndMs, trackEndMs } = this.getRecordDelays();

    // recorder.start() fires this long after the record button; the metronome's
    // first click follows `recordingPrelay` after that.
    this.startRecordingDelay = firstClickMs / this.recordSpeed;

    // Stop the recorder a fixed `recordPostlay` after the *end* of the last
    // recorded click's own interval (its onset plus its own delay), measured
    // from the same origin as the metronome (T0 + recordingPrelay). A click's
    // `delay` is the gap before the *next* pulse - for every click except the
    // last one that gap belongs to the next click's lead-in, but for the very
    // last recorded click it's still time that beat/subdivision is meant to be
    // playing. Measuring the postlay from the onset alone (as a previous
    // version of this did) chops off up to a full subdivision's worth of the
    // final recorded beat whenever subdivisions > 1 - e.g. 4 subdivisions with
    // only 1 beat recorded stops 3/4 of a beat early, well before the note
    // even finishes its nominal duration, let alone decays.
    this.stopRecordingDelay =
      this.recordingPrelay + lastClickEndMs / this.recordSpeed + this.recordPostlay;
    // The metronome outlives the recorder when blocks follow Stop Recording.
    // With none, trackEndMs equals lastClickEndMs.
    this.stopDelay =
      this.recordingPrelay + trackEndMs / this.recordSpeed + this.recordPostlay + STOP_GRACE_MS;

    this.cuts = findCuts(this.recordClicks.slice(0, -1), recordSpeed, prelayMs, postlayMs);
    const audioMs = (clickMs: number) => prelayMs + clickMs / recordSpeed;
    this.audioCuts = this.cuts.map(({ fromMs, toMs }) => ({ fromMs: audioMs(fromMs), toMs: audioMs(toMs) }));

    this.latency = latency;
    this.videoEnabled = videoEnabled;
    this.videoLatencyMs = videoLatencyMs;
  }

  // Onset (unscaled ms, from the start of the click track) of the first
  // *recorded* click, the point where the last recorded click's own interval
  // ends (its onset + its own delay), and the point where the last click's
  // interval ends, recorded or not. BlockManager appends a
  // synthetic end-marker as the final click, so it's dropped here.
  private getRecordDelays() {
    const clicks = this.recordClicks.slice(0, -1);

    let firstClickMs = 0;
    let lastClickEndMs = 0;
    let elapsed = 0;
    let started = false;
    for (const click of clicks) {
      if (click.recording) {
        if (!started) firstClickMs = elapsed;
        started = true;
        lastClickEndMs = elapsed + click.delay;
      }
      elapsed += click.delay;
    }
    return { firstClickMs, lastClickEndMs, trackEndMs: elapsed };
  }
}

export class Clip {
  public audioBuffer: AudioBuffer;
  public playClicks: Click[];
  public currentPlayClicks: () => Click[];
  public recordSpeed: number;
  public latency: number = 0;
  public videoBlob: Blob | null = null;
  public videoOffsetMs: number = 0;
  public videoLatencyMs: number = 0;
  public videoFileExtension: string = "webm";
  public silenceOffsetMs: number = 0;
  // Audio captured from elsewhere rather than recorded against the blocks.
  public captured: boolean = false;
  public scheduledDurationMs: number;
  // Where the first recorded click is heard in the buffer (ms): where playback
  // and the visualizer place it. `latency` already holds LATENCY_TUNED_PRELAY_MS
  // of prelay, so only this take's difference from it is added.
  public clickOffsetMs: number;
  // Where the parts of the recording are joined (ms in the buffer), if it has several.
  public joinsMs: number[];

  // `audioBuffer` must already be without `settings.audioCuts`.
  constructor(settings: ClipSettings, audioBuffer: AudioBuffer) {
    this.audioBuffer = audioBuffer;
    this.currentPlayClicks = () => cutClicks(settings.currentPlayClicks(), settings.cuts);
    this.playClicks = this.currentPlayClicks();  // a switch may have changed during the take
    this.recordSpeed = settings.recordSpeed;
    this.latency = settings.latency;
    this.clickOffsetMs = settings.latency + settings.recordingPrelay - LATENCY_TUNED_PRELAY_MS;
    this.joinsMs = findJoins(settings.audioCuts, audioBuffer.duration * 1000);
    this.videoLatencyMs = settings.videoLatencyMs;
    this.scheduledDurationMs = settings.audioCuts.reduce(
      (ms, cut) => ms - (cut.toMs - cut.fromMs),
      settings.stopRecordingDelay - settings.startRecordingDelay,
    );
  }

  // A clip of audio captured from elsewhere (Capture from YouTube). The music
  // played at full speed and the first recorded click belongs at its very start.
  static fromCapture(settings: ClipSettings, audioBuffer: AudioBuffer): Clip {
    const clip = new Clip(settings, audioBuffer);
    clip.captured = true;
    clip.joinsMs = [];
    // Its audio isn't cut, so its clicks keep the whole gaps.
    clip.currentPlayClicks = settings.currentPlayClicks;
    clip.playClicks = settings.currentPlayClicks();
    clip.recordSpeed = 1;
    clip.latency = 0;
    clip.clickOffsetMs = 0;
    clip.scheduledDurationMs = audioBuffer.duration * 1000;
    return clip;
  }

  public download() {
    const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');

    const wavArray = audioBufferToWav(this.audioBuffer, { float32: true });
    const wavBlob = new Blob([wavArray], { type: 'audio/wav' });
    this.triggerDownload(wavBlob, `recording-${timestamp}.wav`);

    if (this.videoBlob) {
      this.triggerDownload(this.videoBlob, `recording-${timestamp}.${this.videoFileExtension}`);
    }
  }

  private async triggerDownload(blob: Blob, filename: string) {
    if (import.meta.env.MODE === 'ios') {
      const file = new File([blob], filename, { type: blob.type });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url) }, 1000);
  }
}
