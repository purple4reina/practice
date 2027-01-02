import QueryParams from "./query-params";
import TunerDial, { IN_TUNE_CENTS } from "./tuner-dial";
import TunerStrobe from "./tuner-strobe";
import { boolSwitchControls } from "./controls";
import { isBasicMode } from "./mode";
import { LIVE_WINDOW_SIZE, livePitchTracker } from "./live-pitch";
import { IntonationPoint } from "./visualizer/pitch-track";

const POLL_MS = 25;
const BOTTOM_GAP_PX = 20;

const FULL_TINT_CENTS = 30;  // the tint is strongest from here on

// The tuner's tint, to be seen from the corner of the eye: blue flat, yellow sharp,
// stronger the further off, and none in tune. Blue and yellow stay visible away
// from the center of gaze, where red and green fade.
export function tint(point: IntonationPoint | null): string {
  const off = Math.abs(point?.cents ?? 0);
  if (!point || off <= IN_TUNE_CENTS) return "";
  const strength = Math.min(1, (off - IN_TUNE_CENTS) / (FULL_TINT_CENTS - IN_TUNE_CENTS));
  const alpha = (0.45 + 0.35 * strength).toFixed(2);
  return point.cents < 0 ? `rgba(40, 120, 255, ${alpha})` : `rgba(255, 200, 0, ${alpha})`;
}

interface TunerView {
  show(point: IntonationPoint | null, samples: Float32Array, sampleRate: number): void;
}

const TYPES: Record<string, new (parent: HTMLElement) => TunerView> = {
  dial: TunerDial,
  strobe: TunerStrobe,
};

// Basic mode's live tuner. It holds the microphone only while it is on screen.
export default class BasicTuner {
  private layout = document.getElementById("basic-layout") as HTMLElement;
  private panel = document.getElementById("basic-tuner") as HTMLElement;
  private viewParent = document.getElementById("basic-tuner-view") as HTMLElement;
  private error = document.getElementById("basic-tuner-error") as HTMLElement;
  private typeSelect = document.getElementById("basic-tuner-type") as HTMLSelectElement;
  private enabled = boolSwitchControls("basic-tuner-enabled", { initial: false });
  private view!: TunerView;
  private stopListening: (() => void) | null = null;

  // `sharedStream` is the recorder's microphone, if it has one. Opening a second
  // one can mute the first on iOS.
  constructor(private audioContext: AudioContext, private sharedStream: () => MediaStream | null) {
    const type = QueryParams.get("basic-tuner-type");
    if (type && type in TYPES) this.typeSelect.value = type;
    this.typeSelect.addEventListener("change", () => {
      QueryParams.set("basic-tuner-type", this.typeSelect.value);
      this.createView();
    });
    this.createView();
    document.getElementById("basic-tuner-enabled")!.addEventListener("click", () => this.update());
    window.addEventListener("resize", () => this.fitHeight());
    // The metronome's play icon is above the tuner.
    document.getElementById("basic-metronome-enabled")!.addEventListener("click", () => this.fitHeight());
    this.update();
  }

  // Call when the mode changes.
  update(): void {
    const on = this.enabled() && isBasicMode();
    this.panel.hidden = !on;
    this.layout.classList.toggle("with-tuner", on);
    if (on) {
      this.fitHeight();
      this.stopListening ??= this.listen();
    } else {
      this.stopListening?.();
      this.stopListening = null;
    }
  }

  private createView(): void {
    this.view = new TYPES[this.typeSelect.value](this.viewParent);
  }

  private show(point: IntonationPoint | null, samples: Float32Array): void {
    this.view.show(point, samples, this.audioContext.sampleRate);
    this.panel.style.setProperty("--tuner-tint", tint(point));
  }

  // The tuner may be as tall as the window has room for below its top edge.
  private fitHeight(): void {
    if (this.panel.hidden) return;
    const top = this.panel.getBoundingClientRect().top + window.scrollY;
    this.panel.style.setProperty("--tuner-max-height", `${window.innerHeight - top - BOTTOM_GAP_PX}px`);
  }

  // Returns a function that stops listening, even if the microphone isn't open yet.
  private listen(): () => void {
    let stopped = false;
    let cleanup = () => {};
    this.error.hidden = true;

    const start = async () => {
      const shared = this.sharedStream();
      const stream = shared ?? await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const release = () => { if (!shared) stream.getTracks().forEach(track => track.stop()); };
      if (stopped) return release();
      cleanup = release;

      const source = this.audioContext.createMediaStreamSource(stream);
      const analyser = this.audioContext.createAnalyser();
      analyser.fftSize = 4096;  // the smallest that holds LIVE_WINDOW_SIZE
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const newest = samples.subarray(samples.length - LIVE_WINDOW_SIZE);
      const track = livePitchTracker(this.audioContext.sampleRate);
      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        this.show(track(newest), samples);
      }, POLL_MS);

      const listeners = new AbortController();
      cleanup = () => {
        listeners.abort();
        clearInterval(timer);
        source.disconnect();
        release();
        this.show(null, samples);
      };
      // Unplugged or blocked. Stopping a track ourselves doesn't send this event.
      stream.getTracks().forEach(micTrack => micTrack.addEventListener("ended", () => {
        cleanup();
        this.error.hidden = false;
      }, { signal: listeners.signal }));
    };

    start().catch(e => {
      console.error("Tuner could not use the microphone:", e);
      cleanup();
      if (!stopped) this.error.hidden = false;
    });
    return () => { stopped = true; cleanup(); };
  }
}
