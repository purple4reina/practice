import { expect, test, beforeEach, afterEach, vi } from "vitest";
import { EndlessMetronome, PlaybackMetronome } from "./metronome";
import { Synth } from "./synth";
import { Clip } from "./clips";
import { resetDom } from "./test-support/dom";

beforeEach(() => {
  resetDom();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("playback metronome started past some clicks only sounds the later ones", () => {
  const ctx = { currentTime: 10 } as unknown as AudioContext;
  const scheduleClick = vi.spyOn(Synth.prototype, "scheduleClick").mockImplementation(() => {});
  const clicks = Array.from({ length: 4 }, () => ({ delay: 1000, level: 1, started: true, recording: true }));
  const clip = { clickOffsetMs: 0, recordSpeed: 1, playClicks: clicks, joinsMs: [] } as unknown as Clip;

  const metronome = new PlaybackMetronome(ctx);
  // Clicks fall at 7.5, 8.5, 9.5 and 10.5s; playback starts at 10s.
  metronome.start(10, clip, 1, 2500);
  (ctx as any).currentTime = 10.49;
  vi.advanceTimersByTime(100);

  const whens = scheduleClick.mock.calls.map(c => c[0]);
  expect(whens.every(w => w >= 10)).toBe(true);
  expect(whens).toHaveLength(1);
  expect(whens[0]).toBeCloseTo(10.5);
  metronome.stop();
});

// Starts a flashing metronome at 10s whose only click is due at `clickTime`.
function startFlashing(clickTime: number): { flashBox: HTMLElement } {
  vi.spyOn(Synth.prototype, "scheduleClick").mockImplementation(() => {});
  const ctx = { currentTime: 10 } as unknown as AudioContext;
  const metronome = new EndlessMetronome(ctx, () => true, () => 0);
  metronome.start(clickTime, [{ delay: 1000, level: 1, started: true, recording: true }]);
  return { flashBox: document.getElementById("click-flash-box") as HTMLElement };
}

test("click flash shows when the click sounds, then hides 50ms later", () => {
  const { flashBox } = startFlashing(10.02);

  vi.advanceTimersByTime(15);
  expect(flashBox.hidden).toBe(true);
  vi.advanceTimersByTime(10); // 25ms: the click sounded at 20ms
  expect(flashBox.hidden).toBe(false);
  vi.advanceTimersByTime(40); // 65ms
  expect(flashBox.hidden).toBe(false);
  vi.advanceTimersByTime(10); // 75ms
  expect(flashBox.hidden).toBe(true);
});

test("a click that is already late still flashes for 50ms", () => {
  const { flashBox } = startFlashing(9.96);

  vi.advanceTimersByTime(45);
  expect(flashBox.hidden).toBe(false);
  vi.advanceTimersByTime(10);
  expect(flashBox.hidden).toBe(true);
});

// A metronome whose first click is due just after the first scheduler tick.
function startBeforeClick() {
  const ctx = { currentTime: 10 };
  const scheduleClick = vi.spyOn(Synth.prototype, "scheduleClick").mockImplementation(() => {});
  const metronome = new EndlessMetronome(ctx as unknown as AudioContext, () => false, () => 0);
  const clicks = Array.from({ length: 4 }, () => ({ delay: 1000, level: 1, started: true, recording: true }));
  metronome.start(10.03, clicks);
  return { ctx, scheduleClick, metronome, clicks };
}

test.each(["stop", "finish"] as const)("no click is scheduled after %s()", (end) => {
  const { ctx, scheduleClick, metronome } = startBeforeClick();
  metronome[end]();
  ctx.currentTime = 10.025;
  vi.advanceTimersByTime(25);
  expect(scheduleClick).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

test("restarting right after a stop leaves only one scheduler running", () => {
  const { metronome, clicks } = startBeforeClick();
  metronome.stop();
  metronome.start(10.03, clicks);
  expect(vi.getTimerCount()).toBe(1);
  metronome.stop();
});
