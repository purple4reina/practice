import { afterEach, describe, expect, test, vi } from "vitest";
import { PART_PAUSE_MS, addPauses, clipMsAt, joinsAfter, pauseProgress, pauseStartsMs } from "./part-pauses";
import { PlaybackMetronome } from "./metronome";
import { Click } from "./blocks/clicks";
import PlayerDevice from "./player";
import {
  START, RECORD, STOP, DONE, beatsParam, buildScenario, metronomeParam, midiParam,
} from "./test-support/scenario";

afterEach(() => { vi.restoreAllMocks(); });

test("the pause is 200 ms", () => expect(PART_PAUSE_MS).toBe(200));

test("a join that playback starts on, or has passed, has no pause", () => {
  expect(joinsAfter([1000, 2000, 3000], 2000)).toEqual([3000]);
});

test("pauses start when playback gets to each join, and last as long at any speed", () => {
  expect(pauseStartsMs([1000, 3000], 0, 1)).toEqual([1000, 3200]);
  expect(pauseStartsMs([1000, 3000], 0, 0.25)).toEqual([4000, 12200]);
  expect(pauseStartsMs([1000, 3000], 2000, 0.5)).toEqual([2000]);
});

test.each([[0, 0], [1000, 500], [2000, 1000], [2100, 1000], [2200, 1000], [2400, 1100], [6200, 3000], [6300, 3000], [6600, 3100]])(
  "after %i ms at half speed, playback is at %i ms", (played, at) => {
    expect(clipMsAt([1000, 3000], 0, 0.5, played)).toBeCloseTo(at, 6);
  });

test.each([[1999, 0], [2000, 0], [2050, 0.25], [2150, 0.75], [2201, 0], [6250, 0.25], [9000, 0]])(
  "after %i ms at half speed, playback is %d of the way through a pause", (played, progress) => {
    expect(pauseProgress([1000, 3000], 0, 0.5, played)).toBeCloseTo(progress, 6);
  });

describe("addPauses", () => {
  const click = (delay: number, endsPart = false, durationMs?: number) => ({
    delay, endsPart, level: 1, started: true, recording: true,
    midiNotes: durationMs === undefined ? undefined : [{ frequency: 440, offsetMs: 0, durationMs }],
  });

  test("lengthens the last click of each part, except in parts already passed", () => {
    const clicks = [click(1000), click(450, true), click(1000), click(450, true), click(1000)];
    expect(addPauses(clicks, 200, 0).map(c => c.delay)).toEqual([1000, 650, 1000, 650, 1000]);
    expect(addPauses(clicks, 200, 1).map(c => c.delay)).toEqual([1000, 450, 1000, 650, 1000]);
  });

  test("lengthens a MIDI note that is held into the next part, and no other", () => {
    const clicks = [click(1000, false, 1000), click(450, true, 2000), click(1000, false, 1000)];
    expect(addPauses(clicks, 200, 0).map(c => c.midiNotes![0].durationMs)).toEqual([1000, 2200, 1000]);
  });
});

describe("a take with cuts", () => {
  const take = (pads = {}, speed = 1) => buildScenario([
    START, metronomeParam(60), midiParam("c4", { playEnable: true }), RECORD, beatsParam(2), STOP, beatsParam(4),
    RECORD, beatsParam(3), STOP, beatsParam(4), RECORD, beatsParam(1), STOP, DONE,
  ], speed, 100, pads);

  test("knows where its parts are joined", () => {
    const { settings, clip } = take();
    // Each part has 100 ms before it and 350 ms after it.
    expect(settings.audioCuts).toHaveLength(2);
    expect(clip.joinsMs).toEqual([2450, 5900]);
  });

  // The audio of each part and its clicks must be moved by the same time.
  test.each([
    [1, 1, 0, {}], [0.25, 1, 0, {}], [0.5, 0.5, 0, {}], [1, 1, 3000, {}], [0.25, 1, 2450, {}],
    [1, 1, 0, { prelayMs: 0, postlayMs: 0 }], [0.25, 0.5, 0, { prelayMs: 0, postlayMs: 0 }],
  ])("keeps clicks on the audio: playback %d, recording %d, from %i ms, pads %o", (rate, speed, offsetMs, pads) => {
    const { clip } = take(pads, speed);
    const starts: { when: number, from: number }[] = [];
    const source = () => ({
      playbackRate: { value: 1 }, connect() {}, disconnect() {}, stop() {}, onended: null,
      start: (when: number, from: number) => starts.push({ when, from }),
    });
    const ctx = { currentTime: 10, createGain: () => ({ connect() {} }), createBufferSource: source } as unknown as AudioContext;
    const startTime = new PlayerDevice(ctx).play(clip.audioBuffer, rate, undefined, offsetMs / 1000, clip.joinsMs);
    expect(starts).toHaveLength(1 + clip.joinsMs.filter(j => j > offsetMs).length);

    const metronome = new PlaybackMetronome(ctx);
    const begin = vi.spyOn(Object.getPrototypeOf(PlaybackMetronome.prototype), "_start").mockImplementation(() => {});
    metronome.start(startTime, clip, rate, offsetMs);
    const [firstWhen, clicks, clickRate] = begin.mock.calls[0] as [number, Click[], number];

    // Where each click is in the buffer, from the clicks without pauses.
    let bufferMs = clip.clickOffsetMs;
    let when = firstWhen;
    const plain = clip.playClicks;
    [...clicks].forEach((click, i) => {
      if (bufferMs >= offsetMs) {
        const part = starts.filter(s => s.from * 1000 <= bufferMs + 1e-6).pop()!;
        expect(when, `click ${i}`).toBeCloseTo(part.when + (bufferMs / 1000 - part.from) / rate, 6);
      }
      when += click.delay / clickRate / 1000;
      bufferMs += plain[i].delay / speed;
    });
  });
});
