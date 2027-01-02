import { expect, test, beforeEach, vi } from "vitest";
import PlayRecordControls from "./play-record-controls";
import { resetDom } from "../test-support/dom";

let callbacks: { record: any; stopRecording: any; play: any; stopPlaying: any; toStart: any; toggleBasic: any };
let controls: PlayRecordControls;
let controllers: AbortController[] = [];

beforeEach(() => {
  // Each test adds document listeners; abort the previous test's.
  controllers.forEach(c => c.abort());
  controllers = [];
  const ac = new AbortController();
  controllers.push(ac);
  const realAdd = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation((type: any, fn: any, opts?: any) =>
    realAdd(type, fn, { ...(typeof opts === "object" ? opts : {}), signal: ac.signal }));
  resetDom();
  callbacks = { record: vi.fn(), stopRecording: vi.fn(), play: vi.fn(), stopPlaying: vi.fn(), toStart: vi.fn(), toggleBasic: vi.fn() };
  controls = new PlayRecordControls();
  controls.initializeEventListeners(callbacks);
  vi.restoreAllMocks();
});

function key(k: string, target: EventTarget = document, init: KeyboardEventInit = {}) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }));
}

test("0 and Home move the cursor to the start", () => {
  key("0");
  key("Home");
  expect(callbacks.toStart).toHaveBeenCalledTimes(2);
});

test("ArrowLeft stays a playback-speed key and does not move the cursor", () => {
  key("ArrowLeft");
  expect(callbacks.toStart).not.toHaveBeenCalled();
});

test("0 while typing in a field does not move the cursor", () => {
  const input = document.getElementById("playback-numer") as HTMLInputElement;
  input.focus();
  key("0", input);
  expect(callbacks.toStart).not.toHaveBeenCalled();
});

test("Space after stopping playback still records", () => {
  controls.markRecording();
  controls.markStopped();
  controls.markPlaying();
  controls.markStopped();
  key(" ");
  expect(callbacks.record).toHaveBeenCalledTimes(1);
  expect(callbacks.play).not.toHaveBeenCalled();
});

test("Cmd+0 / Ctrl+0 (reset page zoom) and a held-down 0 do not move the cursor", () => {
  key("0", document, { metaKey: true });
  key("0", document, { ctrlKey: true });
  key("0", document, { repeat: true });
  expect(callbacks.toStart).not.toHaveBeenCalled();
});

test("in Basic mode Space commits a typed value, then toggles the metronome and never records", () => {
  document.body.classList.add("basic-mode");
  const input = document.getElementById("audio-latency-compensator-val") as HTMLInputElement;
  input.focus();
  callbacks.toggleBasic.mockImplementation(() => expect(document.activeElement).not.toBe(input));
  key(" ", input);
  key(" ", document, { repeat: true });
  key("0");
  expect(callbacks.toggleBasic).toHaveBeenCalledTimes(1);
  expect(callbacks.record).not.toHaveBeenCalled();
  expect(callbacks.toStart).not.toHaveBeenCalled();
});

test("in Scientific mode Space commits a typed value before it records", () => {
  const input = document.getElementById("audio-latency-compensator-val") as HTMLInputElement;
  input.focus();
  // jsdom fires no change event on blur, so check that the field lost focus first.
  let focusedAtRecord: Element | null = input;
  callbacks.record.mockImplementation(() => { focusedAtRecord = document.activeElement; });
  key(" ", input);
  expect(callbacks.record).toHaveBeenCalledTimes(1);
  expect(focusedAtRecord).not.toBe(input);
});

test.each(["Basic", "Scientific"])("in %s mode a held-down Space does nothing more, and does not scroll the page", (mode) => {
  document.body.classList.toggle("basic-mode", mode === "Basic");
  callbacks.record.mockImplementation(() => controls.markRecording());
  callbacks.stopRecording.mockImplementation(() => controls.markStopped());
  key(" ");
  const repeats = [1, 2].map(() => new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true, repeat: true }));
  repeats.forEach(e => document.dispatchEvent(e));
  expect(callbacks.record).toHaveBeenCalledTimes(mode === "Basic" ? 0 : 1);
  expect(callbacks.toggleBasic).toHaveBeenCalledTimes(mode === "Basic" ? 1 : 0);
  expect(callbacks.stopRecording).not.toHaveBeenCalled();
  expect(callbacks.play).not.toHaveBeenCalled();
  expect(repeats.every(e => e.defaultPrevented)).toBe(true);
});
