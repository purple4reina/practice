// Mode switching in the real app controller, with the audio devices faked.
import { expect, describe, test, beforeEach, afterEach, vi } from "vitest";
import { resetDom } from "./test-support/dom";
import { installFakeCanvasContext } from "./test-support/fake-canvas";
import { installFakeLocalStorage } from "./test-support/fake-storage";
import { realishAudioBuffer } from "./test-support/scenario";

let initialize: any, start: any, play: any, getUserMedia: any;
let listeners: AbortController;

beforeEach(() => {
  vi.resetModules();
  // Each test loads the app afresh; afterEach aborts its page-wide listeners.
  listeners = new AbortController();
  for (const target of [window, document]) {
    const realAdd = target.addEventListener.bind(target);
    vi.spyOn(target, "addEventListener").mockImplementation((type: any, fn: any, opts?: any) =>
      realAdd(type, fn, { ...(typeof opts === "object" ? opts : {}), signal: listeners.signal }));
  }
  resetDom();
  installFakeCanvasContext();
  installFakeLocalStorage();
  vi.useFakeTimers();
  getUserMedia = vi.fn(async () => { throw new Error("no devices in tests"); });
  vi.stubGlobal("navigator", { ...navigator, userAgent: "test", mediaDevices: { getUserMedia } });
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {} }));
  vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
  vi.stubGlobal("bootstrap", { Tooltip: class {} });
  vi.stubGlobal("AudioContext", class {
    sampleRate = 44100;
    currentTime = 0;
    state = "running";
    destination = {};
    resume = async () => {};
    createGain = () => ({ gain: { value: 0 }, connect: () => {} });
  });
});

afterEach(() => {
  listeners.abort();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function load(query: string) {
  window.history.replaceState({}, "", `/?${query}`);
  const { default: Recorder } = await import("./recorder");
  const { default: Player } = await import("./player");
  const { Synth: S } = await import("./synth");
  initialize = vi.spyOn(Recorder.prototype, "initialize");
  start = vi.spyOn(Recorder.prototype, "start").mockImplementation(() => {});
  vi.spyOn(Recorder.prototype, "stop").mockResolvedValue();
  vi.spyOn(Recorder.prototype, "getAudioBuffer").mockReturnValue(realishAudioBuffer(1000));
  play = vi.spyOn(Player.prototype, "play").mockReturnValue(0);
  vi.spyOn(S.prototype, "scheduleClick").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  await import("./main");
  window.dispatchEvent(new Event("load"));
  await vi.advanceTimersByTimeAsync(0);
}

function choose(mode: string) {
  const select = document.getElementById("mode") as HTMLSelectElement;
  select.value = mode;
  select.dispatchEvent(new Event("change"));
}

const click = (id: string) => document.getElementById(id)!.dispatchEvent(new Event("click"));

test("Basic, with its tuner off, never asks for the microphone or camera; Scientific asks once", async () => {
  await load("mode=basic&video-enabled=true");
  click("basic-play");
  await vi.advanceTimersByTimeAsync(1000);
  expect(getUserMedia).not.toHaveBeenCalled();
  choose("scientific");
  choose("basic");
  choose("scientific");
  expect(initialize).toHaveBeenCalledTimes(1);
  expect(document.getElementById("basic-playing")!.style.display).toBe("none");
});

test("switching while a recording is getting ready means it never starts", async () => {
  await load("");
  click("record");
  await vi.advanceTimersByTimeAsync(50);
  choose("basic");
  await vi.advanceTimersByTimeAsync(60000);
  expect(start).not.toHaveBeenCalled();
  expect(play).not.toHaveBeenCalled();
});

test("switching mid-recording ends it without auto-playing", async () => {
  await load("");
  click("record");
  await vi.advanceTimersByTimeAsync(6000);
  expect(start).toHaveBeenCalledTimes(1);
  expect(document.getElementById("recording")!.style.display).toBe("inline-block");
  choose("basic");
  await vi.advanceTimersByTimeAsync(60000);
  expect(document.getElementById("recording")!.style.display).toBe("none");
  expect(play).not.toHaveBeenCalled();
});

test("Scientific's blocks are the same after a visit to Basic", async () => {
  await load("");
  const blocks = () => document.getElementById("blocks")!.innerHTML;
  const before = blocks();
  choose("basic");
  document.querySelector<HTMLElement>('#basic-blocks [id$="-bpm-plus"]')!.click();
  choose("scientific");
  expect(blocks()).toBe(before);
});

describe("auto-play after a recording", () => {
  let workers: any[];

  beforeEach(() => {
    workers = [];
    vi.stubGlobal("Worker", class {
      postMessage() {}
      terminate() {}
      constructor() { workers.push(this); }
    });
  });

  async function recordTake(query: string) {
    await load(query);
    click("record");
    await vi.advanceTimersByTimeAsync(6000);
    click("recording");
    await vi.advanceTimersByTimeAsync(0);
  }
  const finish = () => workers[0].onmessage({ data: { points: [], done: true } });

  test("starts right after the pause with nothing to analyze", async () => {
    await recordTake("");
    await vi.advanceTimersByTimeAsync(500);
    expect(play).toHaveBeenCalledTimes(1);
  });

  test("waits for the pitch analysis", async () => {
    await recordTake("pitch-detection-enabled=true");
    await vi.advanceTimersByTimeAsync(60000);
    expect(play).not.toHaveBeenCalled();
    finish();
    await vi.advanceTimersByTimeAsync(500);
    expect(play).toHaveBeenCalledTimes(1);
  });

  test("turning pitch detection off mid-analysis lets it start", async () => {
    await recordTake("pitch-detection-enabled=true");
    document.getElementById("pitch-detection-enabled")!.click();
    await vi.advanceTimersByTimeAsync(600);
    expect(play).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["Play", () => click("play"), 1],
    ["a seek", () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "0" })), 0],
    ["a new recording", () => click("record"), 0],
    ["Basic mode", () => choose("basic"), 0],
  ])("%s during the analysis cancels it", async (_, act, plays) => {
    await recordTake("pitch-detection-enabled=true");
    act();
    await vi.advanceTimersByTimeAsync(0);
    finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(play).toHaveBeenCalledTimes(plays);
  });
});
