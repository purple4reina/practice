import { expect, describe, test, beforeEach } from "vitest";
import Visualizer from "./index";
import { Clip } from "../clips";
import { resetDom } from "../test-support/dom";
import { installFakeCanvasContext } from "../test-support/fake-canvas";

class FakeAudioContext {
  sampleRate = 44100;
  currentTime = 0;
}

function silentBuffer(durationMs: number, sampleRate = 44100) {
  const length = Math.round((durationMs / 1000) * sampleRate);
  const data = new Float32Array(length);
  return {
    sampleRate,
    length,
    getChannelData: () => data,
  } as unknown as AudioBuffer;
}

function fakeClip(overrides: Partial<Clip> = {}): Clip {
  return {
    audioBuffer: silentBuffer(500),
    playClicks: [],
    recordSpeed: 1,
    latency: 0,
    clickOffsetMs: 0,
    scheduledDurationMs: 500,
    ...overrides,
  } as Clip;
}

beforeEach(() => {
  resetDom();
  installFakeCanvasContext();
});

describe("Visualizer total duration (the tail-end-click visibility bug)", () => {
  test("reaches (within one analysis window of) the real recorded buffer's end", () => {
    const clip = fakeClip({ audioBuffer: silentBuffer(500) });
    const visualizer = new Visualizer(new FakeAudioContext() as unknown as AudioContext);

    visualizer.drawVisualization(clip, 0);

    // 500ms @ 44100Hz; the loudness window (1024 samples ~= 23.2ms) is the only
    // unavoidable shortfall now that both the analyzer and the visualizer
    // floor against the buffer's own real length.
    expect((visualizer as any).totalDuration).toBeGreaterThan(500 - 23.3);
    expect((visualizer as any).totalDuration).toBeLessThanOrEqual(500);
  });

  test("never extends totalDuration past the real recorded buffer, even when scheduledDurationMs (a timer-based estimate) overshoots it", () => {
    const clip = fakeClip({
      audioBuffer: silentBuffer(500),
      scheduledDurationMs: 5000, // wildly overshoots the real 500ms buffer
    });
    const visualizer = new Visualizer(new FakeAudioContext() as unknown as AudioContext);

    visualizer.drawVisualization(clip, 0);

    expect((visualizer as any).totalDuration).toBeLessThanOrEqual(500);
  });

  test("still reflects the loudness-derived length when it's the larger of the two", () => {
    const clip = fakeClip({ audioBuffer: silentBuffer(2000) });
    const visualizer = new Visualizer(new FakeAudioContext() as unknown as AudioContext);

    visualizer.drawVisualization(clip, 0);

    expect((visualizer as any).totalDuration).toBeGreaterThan(1900);
  });

  test("a click positioned in the small tail gap is still within the drawable viewport", () => {
    const clip = fakeClip({
      audioBuffer: silentBuffer(500),
      playClicks: [{ delay: 350, level: 1, started: true, recording: true }],
      clickOffsetMs: 490, // lands the click right at the buffer's real tail
    });
    const visualizer = new Visualizer(new FakeAudioContext() as unknown as AudioContext);

    visualizer.drawVisualization(clip, 0);

    expect((visualizer as any).viewStartTime + (visualizer as any).viewDuration).toBeGreaterThanOrEqual(490);
  });

  test("accounts for the skip-silence offset when computing the real buffer length", () => {
    const clip = fakeClip({ audioBuffer: silentBuffer(1000) });
    const visualizer = new Visualizer(new FakeAudioContext() as unknown as AudioContext);

    visualizer.drawVisualization(clip, 400); // skip the first 400ms

    expect((visualizer as any).totalDuration).toBeLessThanOrEqual(600);
    expect((visualizer as any).totalDuration).toBeGreaterThan(600 - 23.3);
  });
});

describe("setClickHandler (click to add Custom Clicks)", () => {
  const mouse = (type: string, offsetX: number) => {
    const e = new MouseEvent(type, { bubbles: true });
    Object.defineProperty(e, "offsetX", { value: offsetX });
    return e;
  };

  function setup(clickOffsetMs: number) {
    const visualizer = new Visualizer(new FakeAudioContext() as unknown as AudioContext);
    visualizer.drawVisualization(fakeClip({ clickOffsetMs }), 0);
    const canvas = document.getElementById("waveform-canvas") as HTMLCanvasElement;
    const calls: number[] = [];
    visualizer.setClickHandler(ms => calls.push(ms));
    return { visualizer, canvas, calls };
  }

  test("a click reports its time after the first recorded click", () => {
    const { visualizer, canvas, calls } = setup(20);
    canvas.dispatchEvent(mouse("mousedown", 100));
    canvas.dispatchEvent(mouse("mouseup", 101));
    expect(calls).toEqual([(visualizer as any).xToTime(101) - 20]);
    expect(canvas.classList.contains("adding-clicks")).toBe(true);
  });

  test("a click on a canvas drawn narrower than its pixel width maps through the scale", () => {
    const { visualizer, canvas, calls } = setup(0);
    const width = (visualizer as any).options.width;
    Object.defineProperty(canvas, "clientWidth", { value: width / 2, configurable: true });
    canvas.dispatchEvent(mouse("mousedown", 100));
    canvas.dispatchEvent(mouse("mouseup", 100));
    expect(calls).toEqual([(visualizer as any).xToTime(200)]);
  });

  test("a drag reports nothing", () => {
    const { canvas, calls } = setup(0);
    canvas.dispatchEvent(mouse("mousedown", 100));
    canvas.dispatchEvent(mouse("mouseup", 150));
    expect(calls).toEqual([]);
  });

  test("clearing the handler stops reporting", () => {
    const { visualizer, canvas, calls } = setup(0);
    visualizer.setClickHandler(null);
    canvas.dispatchEvent(mouse("mousedown", 100));
    canvas.dispatchEvent(mouse("mouseup", 100));
    expect(calls).toEqual([]);
    expect(canvas.classList.contains("adding-clicks")).toBe(false);
  });
});

describe("refreshClicks", () => {
  test("redraws the clicks without moving the view", () => {
    const visualizer = new Visualizer(new FakeAudioContext() as unknown as AudioContext);
    visualizer.drawVisualization(fakeClip({ audioBuffer: silentBuffer(60000), scheduledDurationMs: 60000 }), 0);
    (visualizer as any).viewStartTime = 25000;
    (visualizer as any).viewDuration = 10000;
    const clicks = [{ delay: 500, level: 1, started: true, recording: true }];
    visualizer.refreshClicks(clicks);
    expect((visualizer as any).clicks).toBe(clicks);
    expect((visualizer as any).viewStartTime).toBe(25000);
    expect((visualizer as any).viewDuration).toBe(10000);
  });
});
