import { expect, test, beforeEach, afterEach, vi } from "vitest";
import BasicMetronome from "./basic-metronome";
import QueryParams from "../query-params";
import { EndlessMetronome, RecordingMetronome } from "../metronome";
import { Synth } from "../synth";
import { resetDom } from "../test-support/dom";

let ctx: { currentTime: number, resume: () => Promise<void> };
let sounds: { when: number, hz: number }[];
let basic: BasicMetronome;

beforeEach(() => {
  resetDom();
  QueryParams.replace(new URLSearchParams());
  vi.useFakeTimers();
  ctx = { currentTime: 0, resume: async () => {} };
  sounds = [];
  vi.spyOn(Synth.prototype, "scheduleClick").mockImplementation((when, hz) => { sounds.push({ when, hz }); });
});

afterEach(() => {
  basic?.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function create(params: Record<string, string> = {}, silencing = 0) {
  for (const [k, v] of Object.entries(params)) QueryParams.set(k, encodeURIComponent(v));
  const audio = ctx as unknown as AudioContext;
  basic = new BasicMetronome(audio, new EndlessMetronome(audio, () => false, () => silencing));
}

function run(seconds: number) {
  for (let i = 0; i < seconds * 40; i++) {
    ctx.currentTime += 0.025;
    vi.advanceTimersByTime(25);
  }
}

function input(suffix: string): HTMLInputElement {
  return document.querySelector(`#basic-blocks [id$="${suffix}"]`)!;
}

function setValue(suffix: string, value: string) {
  input(suffix).value = value;
  input(suffix).dispatchEvent(new Event("change"));
}

test("clicks on and on at the default 60 BPM, accenting beat 1 of 4", () => {
  create();
  basic.play();
  run(600);
  expect(sounds.length).toBeGreaterThanOrEqual(600);
  expect(sounds[500].when - sounds[0].when).toBeCloseTo(500);
  expect(sounds.slice(0, 5).map(s => s.hz)).toEqual([1000, 900, 900, 900, 1000]);
});

test("stop silences it, and the icons follow", () => {
  create();
  basic.toggle();
  expect(document.getElementById("basic-play")!.style.display).toBe("none");
  run(2);
  basic.toggle();
  expect(document.getElementById("basic-playing")!.style.display).toBe("none");
  const count = sounds.length;
  run(5);
  expect(sounds).toHaveLength(count);
});

test("settings come from the URL: tempo, start beat, silent beats and subdivision", () => {
  create({
    "basic-metronome": "bpm:120",
    "basic-pattern": "beats:3 start:2 pattern:1,0,3",
    "basic-subdivision": "recordSubdivisions:2 playbackSubdivisions:1",
  });
  basic.play();
  run(1.6);
  // Starts on the silent beat 2, so the first sound is its offbeat.
  expect(sounds.slice(0, 5).map(s => s.hz)).toEqual([700, 800, 700, 1000, 700]);
  expect(sounds[1].when - sounds[0].when).toBeCloseTo(0.25);
});

test("edits are heard while running, and saved under Basic's own URL keys", () => {
  create();
  basic.play();
  run(1.5);
  setValue("-bpm-val", "120");
  setValue("-rec-subdivisions-val", "2");
  run(3);
  const last = sounds.slice(-2);
  expect(last[1].when - last[0].when).toBeCloseTo(0.25);
  expect(decodeURIComponent(QueryParams.get("basic-metronome")!)).toBe("bpm:120");
  expect(QueryParams.has("metronome")).toBe(false);
});

test("shortening the pattern mid-measure wraps to beat 1", () => {
  create();
  basic.play();
  run(2.5);  // beats 1, 2 and 3 have sounded
  setValue("-beats-val", "2");
  run(3);
  expect(sounds.slice(3, 6).map(s => s.hz)).toEqual([900, 1000, 900]);
});

test("a stalled page drops the clicks it missed instead of playing them at once", () => {
  create();
  basic.play();
  run(1);
  const before = sounds.length;
  ctx.currentTime += 30;
  vi.advanceTimersByTime(25);
  expect(sounds.length - before).toBeLessThanOrEqual(1);
  run(3);
  expect(sounds.length).toBeGreaterThan(before + 1);
});

test("Random Click Silencing applies", () => {
  create({}, 100);
  basic.play();
  run(5);
  expect(sounds).toHaveLength(0);
});

test("Scientific's Recording Metronome and Recording Speed settings don't affect it", () => {
  QueryParams.set("rec-metronome-enabled", "false");
  expect(new RecordingMetronome(ctx as unknown as AudioContext).enabled()).toBe(false);
  create();
  const speed = document.getElementById("rec-speed") as HTMLInputElement;
  speed.value = "50";
  speed.dispatchEvent(new Event("input"));
  expect(document.querySelector('#basic-blocks [id$="-bpm-label"]')!.textContent!.trim()).toBe("BPM:");
  basic.play();
  run(2);
  expect(sounds[1].when - sounds[0].when).toBeCloseTo(1);
});

const shown = () => ["basic-play-row", "basic-blocks"].map(id => !document.getElementById(id)!.hidden);
const toggleOn = () => document.getElementById("basic-metronome-enabled")!.click();

test("turning it off hides and stops it, and it can't be started until it's back on", () => {
  create();
  expect(shown()).toEqual([true, true]);
  basic.play();
  run(2);
  toggleOn();
  expect(shown()).toEqual([false, false]);
  const count = sounds.length;
  basic.toggle();  // the space bar
  basic.play();
  run(3);
  expect(sounds).toHaveLength(count);
  toggleOn();
  expect(shown()).toEqual([true, true]);
  run(3);
  expect(sounds).toHaveLength(count);  // it doesn't start again by itself
  basic.toggle();
  run(2);
  expect(sounds.length).toBeGreaterThan(count);
});

test("the URL remembers that it's off", () => {
  create({ "basic-metronome-enabled": "false" });
  expect(shown()).toEqual([false, false]);
  expect((document.getElementById("basic-metronome-enabled") as HTMLInputElement).checked).toBe(false);
});
