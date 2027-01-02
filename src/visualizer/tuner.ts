import { boolSwitchControls } from "../controls";
import { IntonationPoint, HOP_SIZE } from "../pitch-track";
import type { PitchBatch } from "./pitch.worker";

export interface IntonationData {
  msPerPoint: number;
  points: (IntonationPoint | null)[]; // grows from the start while the worker runs
  done: boolean;
}

export class Tuner {
  private audioContextSampleRate: number;
  private worker: Worker | null = null;

  public tunerEnabled = boolSwitchControls("tuner-enabled", { initial: false });
  public detectionEnabled = boolSwitchControls("pitch-detection-enabled", { initial: false });

  constructor(audioContext: AudioContext) {
    this.audioContextSampleRate = audioContext.sampleRate;
  }

  enabled(): boolean {
    return this.tunerEnabled() || this.detectionEnabled();
  }

  // Analyzes in a worker. The returned data fills in as results arrive, with
  // onUpdate called each time. Replaces any analysis still running.
  analyze(audioBuffer: AudioBuffer, startSample: number, onUpdate: () => void): IntonationData {
    this.cancel();
    const data: IntonationData = {
      msPerPoint: (HOP_SIZE / this.audioContextSampleRate) * 1000,
      points: [],
      done: false,
    };
    if (typeof Worker === "undefined") {
      data.done = true;
      return data;
    }

    const worker = new Worker(new URL("./pitch.worker.ts", import.meta.url), { type: "module" });
    this.worker = worker;
    worker.onmessage = (e: MessageEvent<PitchBatch>) => {
      if (this.worker !== worker) return; // cancelled
      for (const point of e.data.points) data.points.push(point);
      if (e.data.done) {
        data.done = true;
        this.cancel();
      }
      onUpdate();
    };
    worker.onerror = e => {
      if (this.worker !== worker) return;
      console.error("Pitch analysis failed:", e.message);
      data.done = true; // keep what arrived
      this.cancel();
      onUpdate();
    };
    const samples = audioBuffer.getChannelData(0).slice(startSample);
    worker.postMessage({ samples, sampleRate: this.audioContextSampleRate }, [samples.buffer]);
    return data;
  }

  // Terminates rather than ignores: a long take can have minutes of work left.
  cancel(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
