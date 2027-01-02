import { afterEach, beforeEach, expect, test, vi } from "vitest";
import BasicTuner, { tint } from "./basic-tuner";
import QueryParams from "./query-params";
import TunerDial from "./tuner-dial";
import TunerStrobe, { STROBE_PERIOD } from "./tuner-strobe";
import { frequencyToIntonationPoint } from "./visualizer/pitch-track";
import { resetDom } from "./test-support/dom";

const HZ = 440 * 2 ** (25 / 1200);  // 25 cents sharp

let getUserMedia: any, stopTrack: any, micTrack: any, stream: any, shared: any;

const context = {
  sampleRate: 44100,
  createMediaStreamSource: () => ({ connect: () => {}, disconnect: () => {} }),
  createAnalyser: () => ({
    getFloatTimeDomainData: (out: Float32Array) => {
      for (let i = 0; i < out.length; i++) out[i] = 0.3 * Math.sin(2 * Math.PI * HZ * i / 44100);
    },
  }),
} as unknown as AudioContext;

beforeEach(() => {
  resetDom();
  QueryParams.replace(new URLSearchParams());
  document.body.classList.add("basic-mode");
  vi.useFakeTimers();
  stopTrack = vi.fn();
  micTrack = Object.assign(new EventTarget(), { stop: stopTrack });
  stream = { getTracks: () => [micTrack] };
  shared = null;
  getUserMedia = vi.fn(async () => stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const create = () => new BasicTuner(context, () => shared);
const toggle = () => document.getElementById("basic-tuner-enabled")!.click();
const panel = () => document.getElementById("basic-tuner")!;
const note = () => document.querySelector(".tuner-note")!.textContent;
const needle = () => document.querySelector<SVGElement>(".tuner-needle")!;

test("off by default, without asking for the microphone", () => {
  create();
  expect(panel().hidden).toBe(true);
  expect(getUserMedia).not.toHaveBeenCalled();
});

test("Show opens the tuner and hears a note; turning it off releases the microphone", async () => {
  create();
  toggle();
  expect(panel().hidden).toBe(false);
  expect(QueryParams.get("basic-tuner-enabled")).toBe("true");
  await vi.advanceTimersByTimeAsync(500);
  expect(note()).toBe("A4");
  expect(panel().style.getPropertyValue("--tuner-tint")).toContain("255, 200, 0");
  expect(parseFloat(needle().style.transform.slice("rotate(".length))).toBeCloseTo(45, 0);
  toggle();
  expect(panel().hidden).toBe(true);
  expect(stopTrack).toHaveBeenCalledTimes(1);
  expect(note()).toBe("");
  expect(panel().style.getPropertyValue("--tuner-tint")).toBe("");
});

test("the tint tells flat and sharp apart, is absent in tune, and grows with the error", () => {
  const at = (cents: number) => tint(frequencyToIntonationPoint(440 * 2 ** (cents / 1200)));
  const [blue, yellow] = ["rgba(40, 120, 255,", "rgba(255, 200, 0,"];
  const alpha = (color: string) => parseFloat(color.split(",")[3]);
  for (const cents of [-4, 0, 4]) expect(at(cents)).toBe("");
  expect(at(-8)).toContain(blue);
  expect(at(8)).toContain(yellow);
  expect(alpha(at(-25))).toBeGreaterThan(alpha(at(-8)));
  expect(alpha(at(25))).toBeGreaterThan(alpha(at(8)));
  expect(tint(null)).toBe("");
});

test("opens from the URL", () => {
  QueryParams.set("basic-tuner-enabled", "true");
  create();
  expect(panel().hidden).toBe(false);
  expect(getUserMedia).toHaveBeenCalledTimes(1);
});

test("stops in Scientific and comes back in Basic", async () => {
  const tuner = create();
  toggle();
  await vi.advanceTimersByTimeAsync(0);
  document.body.classList.remove("basic-mode");
  tuner.update();
  expect(stopTrack).toHaveBeenCalledTimes(1);
  document.body.classList.add("basic-mode");
  tuner.update();
  expect(getUserMedia).toHaveBeenCalledTimes(2);
});

test("turned off before the microphone opens, it still releases it", async () => {
  create();
  toggle();
  toggle();
  await vi.advanceTimersByTimeAsync(500);
  expect(stopTrack).toHaveBeenCalledTimes(1);
  expect(note()).toBe("");
});

test("borrows the recorder's microphone and leaves it running", async () => {
  shared = stream;
  create();
  toggle();
  await vi.advanceTimersByTimeAsync(500);
  expect(note()).toBe("A4");
  toggle();
  expect(getUserMedia).not.toHaveBeenCalled();
  expect(stopTrack).not.toHaveBeenCalled();
});

test("says so when the microphone is refused", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  getUserMedia.mockRejectedValue(new Error("denied"));
  create();
  toggle();
  await vi.advanceTimersByTimeAsync(0);
  expect(document.getElementById("basic-tuner-error")!.hidden).toBe(false);
});

test.each(["its own", "the recorder's"])("says so when %s microphone is lost while listening, and can be turned off and on", async whose => {
  if (whose !== "its own") shared = stream;
  const error = document.getElementById("basic-tuner-error")!;
  create();
  toggle();
  await vi.advanceTimersByTimeAsync(500);
  expect(note()).toBe("A4");
  expect(error.hidden).toBe(true);

  micTrack.dispatchEvent(new Event("ended"));
  await vi.advanceTimersByTimeAsync(500);
  expect(error.hidden).toBe(false);
  expect(note()).toBe("");

  shared = null;  // the recorder doesn't share a lost microphone
  toggle();
  toggle();
  await vi.advanceTimersByTimeAsync(500);
  expect(error.hidden).toBe(true);
  expect(note()).toBe("A4");
});

test("a microphone lost after the tuner stopped using it shows nothing", async () => {
  shared = stream;
  create();
  toggle();
  await vi.advanceTimersByTimeAsync(0);
  toggle();
  micTrack.dispatchEvent(new Event("ended"));
  expect(document.getElementById("basic-tuner-error")!.hidden).toBe(true);
});

test("the dial points up in tune, left when flat, and fades when quiet", () => {
  const dial = new TunerDial(document.getElementById("basic-tuner-view")!);
  dial.show(frequencyToIntonationPoint(440));
  expect(parseFloat(needle().style.transform.slice("rotate(".length))).toBeCloseTo(0);
  const inTune = () => document.querySelector(".tuner-note")!.classList.contains("tuner-in-tune");
  expect(inTune()).toBe(true);
  dial.show(frequencyToIntonationPoint(440 * 2 ** (-40 / 1200)));
  expect(inTune()).toBe(false);
  expect(parseFloat(needle().style.transform.slice("rotate(".length))).toBeCloseTo(-72);
  dial.show(null);
  expect(needle().classList.contains("tuner-idle")).toBe(true);
});

// Shows a 440Hz note whose four octaves are each this far out of tune.
function play(strobe: TunerStrobe, cents: number[]): void {
  const hz = cents.map((c, i) => 440 * 2 ** i * 2 ** (c / 1200));
  const samples = Float32Array.from({ length: 4096 }, (_, i) =>
    0.1 * hz.reduce((sum, f) => sum + Math.sin(2 * Math.PI * f * i / 44100), 0));
  strobe.show(frequencyToIntonationPoint(hz[0]), samples, 44100);
}

// How far right each row of stripes moves in 100ms, in SVG units. Short enough not to wrap.
function rowDrifts(strobe: TunerStrobe, cents: number | number[]): number[] {
  const xs = () => [...document.querySelectorAll(".tuner-row")]
    .map(row => parseFloat(row.getAttribute("transform")!.slice("translate(".length)));
  play(strobe, Array.isArray(cents) ? cents : [cents, cents, cents, cents]);
  const before = xs();
  vi.advanceTimersByTime(100);
  return xs().map((x, i) => x - before[i])
    .map((moved, i) => {
      const period = STROBE_PERIOD / 2 ** i;
      return moved - period * Math.round(moved / period);
    });
}
const drift = (strobe: TunerStrobe, cents: number) => rowDrifts(strobe, cents)[0];

test("the strobe stands still in tune, drifts left when flat and right when sharp, faster when further off", () => {
  const strobe = new TunerStrobe(document.getElementById("basic-tuner-view")!);
  expect(drift(strobe, 0)).toBeCloseTo(0, 1);
  expect(drift(strobe, 10)).toBeGreaterThan(0);
  expect(drift(strobe, 20)).toBeGreaterThan(1.5 * drift(strobe, 10));
  expect(drift(strobe, -10)).toBeLessThan(0);
  expect(note()).toBe("A4");
});

test("each row of the strobe drifts twice as fast as the one before, and all stand still in tune", () => {
  const strobe = new TunerStrobe(document.getElementById("basic-tuner-view")!);
  for (const cents of [-3, 3]) {
    const [first, second, third, fourth] = rowDrifts(strobe, cents);
    expect(Math.sign(first)).toBe(Math.sign(cents));
    expect(second / first).toBeCloseTo(2, 0);
    expect(third / first).toBeCloseTo(4, 0);
    expect(fourth / first).toBeCloseTo(8, 0);
  }
  for (const moved of rowDrifts(strobe, 0)) expect(moved).toBeCloseTo(0, 1);
});

test("each row of the strobe follows its own octave", () => {
  const strobe = new TunerStrobe(document.getElementById("basic-tuner-view")!);
  const [first, second, third, fourth] = rowDrifts(strobe, [0, 6, -4, 3]);
  expect(first).toBeCloseTo(0, 1);
  expect(second).toBeGreaterThan(0.3);
  expect(third).toBeLessThan(-0.3);
  expect(fourth).toBeGreaterThan(0.3);
});

test("each row's stripes are half as wide as the row's below", () => {
  new TunerStrobe(document.getElementById("basic-tuner-view")!);
  const widths = [...document.querySelectorAll(".tuner-row")]
    .map(row => parseFloat(row.querySelector("rect")!.getAttribute("width")!));
  expect(widths).toEqual([30, 15, 7.5, 3.75]);
});

test("only the top row fades out when far off, before it would seem to run backward", () => {
  const strobe = new TunerStrobe(document.getElementById("basic-tuner-view")!);
  const opacities = (cents: number) => {
    rowDrifts(strobe, cents);
    return [...document.querySelectorAll<SVGElement>(".tuner-row")].map(row => parseFloat(row.style.opacity));
  };
  expect(opacities(10)).toEqual([1, 1, 1, 1]);
  expect(opacities(-20)).toEqual([1, 1, 1, 0]);
  expect(opacities(49)).toEqual([1, 1, 1, 0]);
  strobe.show(null, new Float32Array(0), 44100);  // all are back, faded together
  for (const row of document.querySelectorAll<SVGElement>(".tuner-row")) expect(row.style.opacity).toBe("");
});

test("the strobe fades and stops when quiet, and stops for good once replaced", () => {
  const parent = document.getElementById("basic-tuner-view")!;
  const strobe = new TunerStrobe(parent);
  expect(vi.getTimerCount()).toBe(0);
  drift(strobe, 20);
  strobe.show(null, new Float32Array(0), 44100);
  expect(document.querySelector(".tuner-stripes")!.classList.contains("tuner-idle")).toBe(true);
  expect(note()).toBe("");
  vi.advanceTimersByTime(100);
  expect(vi.getTimerCount()).toBe(0);
  drift(strobe, 20);
  new TunerDial(parent);
  vi.advanceTimersByTime(100);
  expect(vi.getTimerCount()).toBe(0);
});

test("the type menu switches to the strobe, and the URL remembers it", () => {
  create();
  const select = document.getElementById("basic-tuner-type") as HTMLSelectElement;
  select.value = "strobe";
  select.dispatchEvent(new Event("change"));
  expect(document.querySelector(".tuner-strobe")).not.toBeNull();
  expect(document.querySelector(".tuner-dial")).toBeNull();
  resetDom();
  create();
  expect(document.querySelector(".tuner-strobe")).not.toBeNull();
});
