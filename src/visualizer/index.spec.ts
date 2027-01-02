import { expect, describe, test, beforeEach, afterEach, vi } from "vitest";
import type Visualizer from "./index";
import { SPECTROGRAM_LUT } from "./spectrogram-view";
import { Clip } from "../clips";
import { resetDom } from "../test-support/dom";
import { installFakeCanvasContext } from "../test-support/fake-canvas";
import {
  beatsParam, buildScenario, metronomeParam, newVisualizer, pauseParam, RECORD, START, STOP,
} from "../test-support/scenario";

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
    joinsMs: [],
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
    const visualizer = newVisualizer();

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
    const visualizer = newVisualizer();

    visualizer.drawVisualization(clip, 0);

    expect((visualizer as any).totalDuration).toBeLessThanOrEqual(500);
  });

  test("still reflects the loudness-derived length when it's the larger of the two", () => {
    const clip = fakeClip({ audioBuffer: silentBuffer(2000) });
    const visualizer = newVisualizer();

    visualizer.drawVisualization(clip, 0);

    expect((visualizer as any).totalDuration).toBeGreaterThan(1900);
  });

  test("a click positioned in the small tail gap is still within the drawable viewport", () => {
    const clip = fakeClip({
      audioBuffer: silentBuffer(500),
      playClicks: [{ delay: 350, level: 1, started: true, recording: true }],
      clickOffsetMs: 490, // lands the click right at the buffer's real tail
    });
    const visualizer = newVisualizer();

    visualizer.drawVisualization(clip, 0);

    expect((visualizer as any).viewStartTime + (visualizer as any).viewDuration).toBeGreaterThanOrEqual(490);
  });

  test("accounts for the skip-silence offset when computing the real buffer length", () => {
    const clip = fakeClip({ audioBuffer: silentBuffer(1000) });
    const visualizer = newVisualizer();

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
    const visualizer = newVisualizer();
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
    const width = (visualizer as any).canvas.width;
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

// The canvas is 800px wide inside, but CSS stretches it to fit the page.
describe.each([400, 1600])("dragging and zooming a canvas shown %ipx wide", (cssWidth) => {
  const LEFT = 30; // the canvas's position on the page

  function setup() {
    const visualizer = newVisualizer();
    visualizer.drawVisualization(fakeClip({ audioBuffer: silentBuffer(60000), scheduledDurationMs: 60000 }), 0);
    const v = visualizer as any;
    v.viewStartTime = 25000;
    v.viewDuration = 10000;
    const canvas = v.canvas as HTMLCanvasElement;
    Object.defineProperty(canvas, "clientWidth", { value: cssWidth, configurable: true });
    canvas.getBoundingClientRect = () => ({ left: LEFT, top: 0, width: cssWidth, height: 300 }) as DOMRect;
    // The time shown at a fraction of the way across the canvas.
    const timeAt = (fraction: number) => v.viewStartTime + fraction * v.viewDuration;
    return { v, canvas, timeAt };
  }

  function mouse(canvas: HTMLCanvasElement, type: string, fraction: number) {
    const e = new MouseEvent(type, { bubbles: true });
    Object.defineProperty(e, "offsetX", { value: fraction * cssWidth });
    canvas.dispatchEvent(e);
  }

  function touch(canvas: HTMLCanvasElement, type: string, ...fractions: number[]) {
    const e = new Event(type, { bubbles: true, cancelable: true });
    const touches = fractions.map(f => ({ clientX: LEFT + f * cssWidth, clientY: 0 }));
    Object.defineProperty(e, "touches", { value: touches });
    canvas.dispatchEvent(e);
  }

  test("a mouse drag keeps the same time under the pointer", () => {
    const { canvas, timeAt } = setup();
    const grabbed = timeAt(0.5);
    mouse(canvas, "mousedown", 0.5);
    mouse(canvas, "mousemove", 0.6);
    expect(timeAt(0.6)).toBeCloseTo(grabbed, 5);
  });

  test("a touch drag keeps the same time under the finger", () => {
    const { canvas, timeAt } = setup();
    const grabbed = timeAt(0.5);
    touch(canvas, "touchstart", 0.5);
    touch(canvas, "touchmove", 0.6);
    expect(timeAt(0.6)).toBeCloseTo(grabbed, 5);
  });

  test("a wheel zoom keeps the time under the pointer still", () => {
    const { v, canvas, timeAt } = setup();
    const before = timeAt(0.75);
    const e = new WheelEvent("wheel", { deltaY: -30, ctrlKey: true, cancelable: true });
    Object.defineProperty(e, "offsetX", { value: 0.75 * cssWidth });
    canvas.dispatchEvent(e);
    expect(v.viewDuration).toBeLessThan(10000);
    expect(timeAt(0.75)).toBeCloseTo(before, 5);
  });

  test("a pinch zoom keeps the time between the fingers still", () => {
    const { v, canvas, timeAt } = setup();
    const before = timeAt(0.75);
    touch(canvas, "touchstart", 0.7, 0.8);
    touch(canvas, "touchmove", 0.69, 0.81);
    expect(v.viewDuration).toBeLessThan(10000);
    expect(timeAt(0.75)).toBeCloseTo(before, 5);
  });
});

describe("the loudest value", () => {
  const maxVol = () => document.getElementById("visualization-stats")!.innerText;
  const clipAt = (level: number) => {
    const audioBuffer = silentBuffer(500);
    audioBuffer.getChannelData(0).fill(level);
    return fakeClip({ audioBuffer });
  };

  test("follows the clip being shown", () => {
    const visualizer = newVisualizer();
    visualizer.drawVisualization(clipAt(0.5), 0);
    expect(maxVol()).toContain("Max Vol: 500");
    visualizer.drawVisualization(clipAt(0.25), 0);
    expect(maxVol()).toContain("Max Vol: 250");
    visualizer.clear();
    expect(maxVol()).toBe("");
  });
});

describe("the click duration", () => {
  const statsFor = (params: [string, string][], recordSpeed = 1) => {
    const { clip } = buildScenario(params, recordSpeed, 0);
    newVisualizer().drawVisualization(clip, 0);
    return document.getElementById("visualization-stats")!.innerText;
  };

  test("is the time between clicks, not the length of the closing click", () => {
    expect(statsFor([metronomeParam(60), START, RECORD, beatsParam(4), STOP])).toContain("Click Dur: 1000ms");
  });

  test("is longer for a take recorded below full speed", () => {
    expect(statsFor([metronomeParam(60), START, RECORD, beatsParam(4), STOP], 0.5)).toContain("Click Dur: 2000ms");
  });

  test("ignores a Pause of 0 ms", () => {
    expect(statsFor([metronomeParam(60), START, RECORD, beatsParam(2), pauseParam(0), beatsParam(2), STOP]))
      .toContain("Click Dur: 1000ms");
  });

  test("ignores the closing click of every recorded part", () => {
    expect(statsFor([metronomeParam(60), START, RECORD, beatsParam(4), STOP, beatsParam(4), RECORD, beatsParam(4), STOP]))
      .toContain("Click Dur: 1000ms");
  });

  test("is left out when the take has no clicks", () => {
    const stats = statsFor([metronomeParam(60), START, RECORD, STOP]);
    expect(stats).toContain("Max Vol");
    expect(stats).not.toContain("Click Dur");
  });
});

describe("refreshClicks", () => {
  test("redraws the clicks without moving the view", () => {
    const visualizer = newVisualizer();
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

describe("playback cursor (time bar)", () => {
  function setup(durationMs = 10000) {
    const visualizer = newVisualizer();
    visualizer.drawVisualization(fakeClip({ audioBuffer: silentBuffer(durationMs), scheduledDurationMs: durationMs }), 0);
    return visualizer;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("startPlayback from 5000 then stop after 1000ms leaves cursor at 6000", () => {
    const visualizer = setup();
    visualizer.startPlayback(1, 5000);
    vi.setSystemTime(1_001_000);
    visualizer.stopPlayback();
    expect(visualizer.cursorMs()).toBeCloseTo(6000);
  });

  test("at rate 0.5, 1000ms wall time from 5000 leaves cursor at 5500", () => {
    const visualizer = setup();
    visualizer.startPlayback(0.5, 5000);
    vi.setSystemTime(1_001_000);
    visualizer.stopPlayback();
    expect(visualizer.cursorMs()).toBeCloseTo(5500);
  });

  test("natural stop puts cursor at the end", () => {
    const visualizer = setup();
    visualizer.startPlayback(1, 2000);
    visualizer.stopPlayback(true);
    expect(visualizer.cursorMs()).toBe(visualizer.durationMs());
  });

  test("playStartMs is 0 when cursor is at the end, the cursor otherwise", () => {
    const visualizer = setup();
    visualizer.setCursorMs(3000);
    expect(visualizer.playStartMs()).toBe(3000);
    visualizer.setCursorMs(visualizer.durationMs());
    expect(visualizer.playStartMs()).toBe(0);
  });

  test("redrawing the same clip (a settings change) keeps the cursor", () => {
    const visualizer = setup();
    visualizer.setCursorMs(3000);
    visualizer.drawVisualization(fakeClip({ audioBuffer: silentBuffer(10000), scheduledDurationMs: 10000 }), 0);
    expect(visualizer.cursorMs()).toBeCloseTo(3000);
  });

  test("setCursorMs while stopped scrolls a long clip to show the cursor", () => {
    const visualizer = setup(60000);
    visualizer.setCursorMs(50000);
    const v = visualizer as any;
    expect(v.viewStartTime).toBeLessThanOrEqual(50000);
    expect(v.viewStartTime + v.viewDuration).toBeGreaterThan(50000);
  });

  test("startPlayback from the middle of a long clip shows the start point", () => {
    const visualizer = setup(60000);
    visualizer.startPlayback(1, 40000);
    const v = visualizer as any;
    expect(v.viewStartTime).toBeLessThanOrEqual(40000);
    expect(v.viewStartTime + v.viewDuration).toBeGreaterThan(40000);
    visualizer.stopPlayback();
  });

  // Zoomed views have fractional durations, so the end-clamped view's end can
  // round to just under the clip's end. That must not read as "still scrolling".
  test("the red line keeps moving to the end of the clip at any zoom", () => {
    const ctx = installFakeCanvasContext();
    const visualizer = setup(41234);
    const v = visualizer as any;
    const total = visualizer.durationMs();
    const frozen: number[] = [];
    for (let i = 0; i < 200; i++) {
      v.viewDuration = total * (0.1 + i * 0.00137);
      vi.setSystemTime(1_000_000);
      visualizer.startPlayback(1, 0);
      vi.setSystemTime(1_000_000 + total - v.viewDuration * 0.1);
      v.draw();
      v.draw();
      const x = ctx.lineTo.mock.lastCall[0]; // the red line is drawn last
      if (Math.abs(x / v.canvas.width - 0.9) > 0.01) frozen.push(i);
      visualizer.stopPlayback();
    }
    expect(frozen).toEqual([]);
  });

  test("onSeek set on the visualizer reaches the time bar", () => {
    const visualizer = setup();
    const cb = vi.fn();
    visualizer.onSeek = cb;
    (visualizer as any).timeBar.onSeek(1234);
    expect(cb).toHaveBeenCalledWith(1234);
  });
});

// The sticky-zoom contract: the fraction of the recording in view stays the
// same from take to take, so at a faster record speed the same music is in view.
describe("sticky zoom across takes", () => {
  // Clicks one second apart that span the whole take.
  function takeClicks(durationMs: number) {
    return Array.from({ length: durationMs / 1000 }, () => ({ delay: 1000, level: 1, started: true, recording: true }));
  }

  function take(v: Visualizer, durationMs: number) {
    v.clear(); // what Start Recording does before each take
    v.drawVisualization(fakeClip({
      audioBuffer: silentBuffer(durationMs),
      scheduledDurationMs: durationMs,
      playClicks: takeClicks(durationMs),
    }), 0);
  }

  function pinch(v: Visualizer, deltaY: number, times = 1) {
    const canvas = (v as any).canvas as HTMLCanvasElement;
    for (let i = 0; i < times; i++) {
      canvas.dispatchEvent(new WheelEvent("wheel", { deltaY, ctrlKey: true, cancelable: true }));
    }
  }

  const viewDuration = (v: Visualizer) => (v as any).viewDuration as number;

  test("a take longer than the default viewport opens at the default viewport", () => {
    const v = newVisualizer();
    take(v, 20000);
    expect(viewDuration(v)).toBeLessThan(20000);
  });

  test("zooming out to the whole take keeps the whole take in view on the next take", () => {
    const v = newVisualizer();
    take(v, 20000);
    pinch(v, 60, 20); // zoom all the way out
    expect(viewDuration(v)).toBe(20000);
    take(v, 20000);
    expect(viewDuration(v)).toBe(20000);
  });

  test("the zoom survives listening to the take", () => {
    const v = newVisualizer();
    take(v, 20000);
    pinch(v, 60, 20);
    v.startPlayback(1, 0);
    v.stopPlayback();
    take(v, 20000);
    expect(viewDuration(v)).toBe(20000);
  });

  test("the zoom keeps the same fraction of a faster (shorter) take in view", () => {
    const v = newVisualizer();
    take(v, 24000);
    pinch(v, 60, 20);
    expect(viewDuration(v)).toBe(24000);
    take(v, 12000); // same music at double speed
    expect(viewDuration(v)).toBe(12000);
  });

  test("a partial zoom keeps the same fraction across takes", () => {
    const v = newVisualizer();
    take(v, 24000);
    pinch(v, -30, 5); // zoom in
    const fraction = viewDuration(v) / 24000;
    take(v, 12000);
    expect(viewDuration(v) / 12000).toBeCloseTo(fraction, 5);
  });
});

describe("pitch colors behind the spectrogram", () => {
  function drawOrder(detection: boolean) {
    const visualizer = newVisualizer() as any;
    visualizer.drawVisualization(fakeClip(), 0);
    visualizer.type = "spectrogram";
    visualizer.tuner.detectionEnabled = () => detection;
    const order: string[] = [];
    visualizer.drawPitchBackground = () => order.push("pitch");
    visualizer.drawSpectrogram = () => order.push("spectrogram");
    visualizer.draw();
    return order;
  }

  test("are drawn first, and only with pitch detection on", () => {
    expect(drawOrder(true)).toEqual(["pitch", "spectrogram"]);
    expect(drawOrder(false)).toEqual(["spectrogram"]);
  });

  test("show through quiet parts, which look unchanged over the plain background", () => {
    const lut = SPECTROGRAM_LUT;
    const alpha = (level: number) => lut[level * 4 + 3];
    expect(alpha(0)).toBe(0);
    expect(alpha(43)).toBe(255); // light purple and louder is solid
    expect(alpha(255)).toBe(255);
    // Halfway from background #f8f9fa to light purple #e6d4fe.
    const a = alpha(21) / 255, t = (21 / 255) * 6;
    [[0xf8, 0xe6], [0xf9, 0xd4], [0xfa, 0xfe]].forEach(([bg, purple], c) => {
      const shown = bg * (1 - a) + lut[21 * 4 + c] * a;
      expect(Math.abs(shown - (bg * (1 - t) + purple * t))).toBeLessThan(1);
    });
  });
});

describe("background analysis", () => {
  let workers: any[];

  beforeEach(() => {
    workers = [];
    vi.stubGlobal("Worker", class {
      terminated = false;
      postMessage = vi.fn();
      constructor(public url: URL) { workers.push(this); }
      terminate() { this.terminated = true; }
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function setup(pitch = true) {
    const v = newVisualizer() as any;
    v.tuner.detectionEnabled = () => pitch;
    v.onAnalysisReady = vi.fn();
    return v;
  }
  const point = { frequency: 440, note: 440, name: "A4", cents: 0 };
  const batch = (w: any, done: boolean) => w.onmessage({ data: { points: [point, null], done } });

  test("pitches show as they arrive, and only the last batch makes it ready", () => {
    const v = setup();
    v.drawVisualization(fakeClip(), 0);
    expect(v.loudnessData.length).toBeGreaterThan(0);
    expect(v.analysisReady()).toBe(false);
    const draw = vi.spyOn(v, "draw");
    batch(workers[0], false);
    expect(v.intonationData.points).toEqual([point, null]);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(v.onAnalysisReady).not.toHaveBeenCalled();
    batch(workers[0], true);
    expect(v.intonationData.points).toHaveLength(4);
    expect(v.analysisReady()).toBe(true);
    expect(v.onAnalysisReady).toHaveBeenCalledTimes(1);
  });

  test("nothing turned on is ready at once, without a worker", () => {
    const v = setup(false);
    v.drawVisualization(fakeClip(), 0);
    expect(workers).toHaveLength(0);
    expect(v.analysisReady()).toBe(true);
  });

  test("a new clip stops the old one's analysis and ignores its late results", () => {
    const v = setup();
    v.drawVisualization(fakeClip(), 0);
    v.drawVisualization(fakeClip(), 0);
    expect(workers[0].terminated).toBe(true);
    batch(workers[0], true);
    expect(v.intonationData.points).toEqual([]);
    expect(v.analysisReady()).toBe(false);
  });

  test("turning pitch off stops waiting; turning it back on picks up the same analysis", () => {
    const v = setup();
    const clip = fakeClip();
    v.drawVisualization(clip, 0);
    v.tuner.detectionEnabled = () => false;
    v.refreshIntonation(clip, 0);
    expect(v.onAnalysisReady).toHaveBeenCalledTimes(1);
    v.tuner.detectionEnabled = () => true;
    v.refreshIntonation(clip, 0);
    expect(v.analysisReady()).toBe(false);
    expect(workers).toHaveLength(1);
  });

  test("a failed analysis counts as finished", () => {
    const v = setup();
    v.setType("spectrogram");
    v.drawVisualization(fakeClip(), 0);
    const [pitch, spectrogram] = workers;
    pitch.onerror({ message: "boom" });
    expect(v.analysisReady()).toBe(false); // the spectrogram is still going
    spectrogram.onerror({ message: "boom" });
    expect(v.analysisReady()).toBe(true);
    expect(v.onAnalysisReady).toHaveBeenCalled();
  });

  test("hiding the visualization stops waiting", () => {
    const v = setup();
    v.drawVisualization(fakeClip(), 0);
    v.setType("none");
    expect(v.onAnalysisReady).toHaveBeenCalledTimes(1);
  });
});

describe("a recording in several parts", () => {
  const show = (joinsMs: number[], durationMs = 9000, offsetMs = 0, speed = 1) => {
    const visualizer = newVisualizer() as any;
    visualizer.setPlaybackRate(speed);
    visualizer.drawVisualization(fakeClip({ audioBuffer: silentBuffer(durationMs), scheduledDurationMs: durationMs, joinsMs }), offsetMs);
    return visualizer;
  };
  const gaps = () => [...document.querySelectorAll<HTMLElement>("#part-gaps .part-gap")].filter(el => !el.hidden);
  const gapLine = () => document.getElementById("gap-line") as HTMLElement;
  const dot = () => parseFloat((document.querySelector(".time-bar-dot") as HTMLElement).style.left);
  const gapWidth = (v: any, join: number) => v.timeToX(join) - v.timeToX(join - 0.01);

  const withFakeClock = (run: () => void) => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    try {
      run();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  };

  test("has a gap between its boxes at each join, and one time bar", () => {
    show([3000, 6000]);
    expect(gaps()).toHaveLength(2);
    expect(document.querySelectorAll(".time-bar")).toHaveLength(1);
  });

  test("in one part has no gaps, and is drawn as before at any speed", () => {
    const visualizer = show([], 9000, 0, 0.5);
    expect(gaps()).toHaveLength(0);
    expect(visualizer.timeToX(4500)).toBe(400);
  });

  test.each([1, 0.5, 2])("has gaps as wide as the pause at speed %d, and all the audio in view", (speed) => {
    const v = show([3000, 6000], 9000, 0, speed);
    const pauseMs = 200 * speed;
    expect(v.timeToX(0)).toBe(0);
    expect(v.timeToX(9000)).toBeCloseTo(800, 6);
    for (const join of [3000, 6000]) {
      expect(gapWidth(v, join)).toBeCloseTo(pauseMs / (9000 + 2 * pauseMs) * 800, 2);
    }
  });

  test("finds the time under the cursor in every box, and the join in a gap", () => {
    const v = show([3000, 6000]);
    for (const ms of [0, 1500, 3000, 4500, 6000, 8999]) expect(v.xToTime(v.timeToX(ms))).toBeCloseTo(ms, 6);
    expect(v.xToTime(v.timeToX(3000) - 5)).toBe(3000);
  });

  test("shows only the gaps in view", () => {
    const v = show([3000, 30000], 60000);  // long enough to scroll
    expect(gaps()).toHaveLength(1);
    v.viewStartTime = 4000;
    v.draw();
    expect(gaps()).toHaveLength(0);
  });

  test("moves its joins when silence is trimmed from the start", () => {
    expect(gapWidth(show([3000, 6000], 9000, 1000), 2000)).toBeGreaterThan(5);
    show([3000], 9000, 3500);
    expect(gaps()).toHaveLength(0);
  });

  test("loses its gaps and red line when it is cleared", () => {
    const v = show([3000]);
    v.setCursorMs(3000);
    expect(gapLine().hidden).toBe(false);
    v.clear();
    expect(gaps()).toHaveLength(0);
    expect(gapLine().hidden).toBe(true);
  });

  test.each([1, 0.5])("the red line and the dot never stop or change speed: playback at %d", (speed) => {
    withFakeClock(() => {
      const v = show([3000, 6000], 9000, 0, speed);
      const line = vi.spyOn(v, "drawPositionLine");
      v.startPlayback(speed, 0);
      const playMs = 9000 / speed + 400;
      for (let ms = 100; ms < playMs; ms += 100) {
        vi.advanceTimersByTime(100);
        v.draw();
        expect(line.mock.lastCall![0]).toBeCloseTo(ms / playMs * 800, 6);
        expect(dot()).toBeCloseTo(ms / playMs * 100, 6);
      }
    });
  });

  test("the red line shows over the gap while it crosses it", () => {
    withFakeClock(() => {
      const v = show([3000]);
      v.startPlayback(1, 2000);
      const hiddenAfter = (ms: number) => { vi.advanceTimersByTime(ms); v.draw(); return gapLine().hidden; };
      expect([hiddenAfter(500), hiddenAfter(600), hiddenAfter(400)]).toEqual([true, false, true]);
    });
  });

  test("stopped in a pause, the dot stays there and Play starts the next part", () => {
    withFakeClock(() => {
      const v = show([3000]);
      v.startPlayback(1, 2000);
      vi.advanceTimersByTime(1100);
      v.stopPlayback();
      expect(dot()).toBeCloseTo(3100 / 9200 * 100, 6);
      expect(v.playStartMs()).toBe(3000);
      v.startPlayback(1, 3000);  // its pause is over
      expect(v.cursorMs()).toBe(3000);
      vi.advanceTimersByTime(100);
      expect(v.cursorMs()).toBeCloseTo(3100, 6);
    });
  });

  test("the end of the track is the end of the recording", () => {
    const v = show([3000, 6000]);
    v.setCursorMs(9000);
    expect(dot()).toBeCloseTo(100, 6);
    expect(v.playStartMs()).toBe(0);
    expect(v.durationMs()).toBeCloseTo(9000, 6);
  });

  test("a seek into a gap goes to the start of the next part", () => {
    const v = show([3000, 6000]);
    const onSeek = vi.fn();
    v.onSeek = onSeek;
    for (const position of [1000, 3100, 3700, 9400]) v.timeBar.onSeek(position);
    expect(onSeek.mock.calls.flat()).toEqual([1000, 3000, 3500, 9000]);
  });

  test("a new speed changes the gaps, and keeps the cursor and the view", () => {
    const v = show([3000, 6000]);
    v.setCursorMs(4500);
    const before = gapWidth(v, 3000);
    v.setPlaybackRate(0.5);
    expect(gapWidth(v, 3000)).toBeLessThan(before * 0.6);
    expect(v.cursorMs()).toBeCloseTo(4500, 6);
    expect(v.timeToX(9000)).toBeCloseTo(800, 6);
  });

  test("a speed chosen during playback waits until playback stops", () => {
    withFakeClock(() => {
      const v = show([3000]);
      v.startPlayback(1, 0);
      const before = gapWidth(v, 3000);
      v.setPlaybackRate(0.5);
      expect(gapWidth(v, 3000)).toBe(before);
      vi.advanceTimersByTime(1000);
      expect(v.cursorMs()).toBe(1000);
      v.stopPlayback();
      expect(gapWidth(v, 3000)).toBeLessThan(before * 0.6);
      expect(v.cursorMs()).toBeCloseTo(1000, 6);
    });
  });

  test("zoomed all the way out stays that way in a take with more parts", () => {
    const v = show([]);
    v.zoom(0.5, 400);
    v.zoom(4, 400);
    v.drawVisualization(fakeClip({ audioBuffer: silentBuffer(9000), scheduledDurationMs: 9000, joinsMs: [3000, 6000] }), 0);
    expect(v.isScrollingEnabled).toBe(false);
  });
});
