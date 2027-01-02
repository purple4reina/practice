// Coverage for the user-configurable prelay/postlay (hamburger menu > Advanced).
// Before this, ClipSettings hard-coded them at 100ms / 350ms.
//
// What a configurable prelay/postlay must and must not change:
//
//   1. Buffer geometry, for any value (0 included): the first recorded click
//      lands exactly `prelay` ms into the buffer, and the buffer ends exactly
//      `postlay` ms after the end of the last recorded click's own interval.
//      recordSpeed never scales either pad. (prelay-postlay-matrix.spec.ts pins
//      the same invariants at the 100/350 defaults.)
//   2. Click-overlay alignment. Playback and the visualizer used to place the
//      first recorded click at `clip.latency` ms into the buffer. Users tuned
//      that setting while the prelay was fixed at 100ms, so it already holds
//      those 100ms. A different prelay moves the recorded audio by the
//      difference, and the overlay must move with it or it slides off the
//      audio. The "shifted right by one click" bug in
//      last-beat-visibility.spec.ts came from this exact mismatch, when the
//      prelay was bumped to 350 and the overlay was not.
//   3. A clip keeps the prelay it was recorded with.
//   4. The end-of-take timer (stopDelay) waits a fixed grace after the recorder
//      stops and any clicks after "stop" have sounded. It used to reuse the
//      prelay as that grace, so a 0ms prelay left no grace.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PlaybackMetronome, RecordingMetronome } from "../metronome";
import { Synth } from "../synth";
import { ClipSettings, Clip } from "../clips";
import { installFakeCanvasContext } from "../test-support/fake-canvas";
import { resetDom } from "../test-support/dom";
import {
  FakeAudioContext,
  newVisualizer,
  buildScenario,
  groundTruthBufferPositions,
  groundTruthLastRecordedClickEndMs,
  START,
  RECORD,
  STOP,
  DONE,
  metronomeParam,
  subdivisionParam,
  beatsParam,
  pauseParam,
  accelerandoParam,
} from "../test-support/scenario";

type Params = Parameters<typeof buildScenario>[0];

const PRELAYS = [0, 1, 50, 100, 250, 1000];
const POSTLAYS = [0, 1, 100, 350, 2000];
const SPEEDS = [1, 0.55, 2];

const TEMPLATES: { name: string; params: Params }[] = [
  {
    name: "no count-in, one beat",
    params: [START, metronomeParam(100), subdivisionParam(1, 1), RECORD, beatsParam(1), STOP, DONE],
  },
  {
    name: "count-in, subdivided beats",
    params: [START, metronomeParam(120), subdivisionParam(4, 8), beatsParam(2), RECORD, beatsParam(3), STOP, DONE],
  },
  {
    name: "content after stop",
    params: [START, metronomeParam(90), subdivisionParam(2, 4), RECORD, beatsParam(4), STOP, beatsParam(6), DONE],
  },
  {
    name: "pause inside the recording",
    params: [
      START, metronomeParam(100), subdivisionParam(2, 2),
      RECORD, beatsParam(2), pauseParam(750), beatsParam(3), STOP, DONE,
    ],
  },
  {
    name: "accelerando",
    params: [
      START, metronomeParam(60), subdivisionParam(1, 2),
      RECORD, accelerandoParam("linear"), beatsParam(8), metronomeParam(160), STOP, DONE,
    ],
  },
];

const ZERO_RECORDED: Params = [START, metronomeParam(100), RECORD, STOP, DONE];

// buildScenario rebuilds the page and BlockManager (~16ms). The click lists do
// not depend on the pads, so the sweeps build each template's clicks once and
// run only ClipSettings/Clip per combination.
const clicksCache = new Map<Params, ReturnType<typeof buildScenario>>();
function take(
  params: Params,
  recordSpeed: number,
  latency: number,
  pads: { prelayMs?: number; postlayMs?: number } = {},
) {
  if (!clicksCache.has(params)) clicksCache.set(params, buildScenario(params, 1, 0));
  const { recordClicks, playClicks } = clicksCache.get(params)!;
  const settings = new ClipSettings(
    recordClicks, playClicks, recordSpeed, latency, false, 0, pads.prelayMs, pads.postlayMs,
  );
  return { recordClicks, settings, clip: new Clip(settings, clicksCache.get(params)!.clip.audioBuffer) };
}

// 60bpm: 2 count-in beats, then 2 recorded beats, 1000ms each.
const HAND_CHECKED: Params = [START, metronomeParam(60), beatsParam(2), RECORD, beatsParam(2), STOP, DONE];

describe("buffer geometry, hand-checked (60bpm, 2 count-in beats, 2 recorded beats)", () => {
  // Recorded beats sit at 2000ms and 3000ms of the click track, so the last one
  // ends at 4000ms. The recorder starts at the first recorded beat (scaled by
  // recordSpeed) and stops at prelay + 4000/recordSpeed + postlay.
  test.each([
    { prelayMs: 100, postlayMs: 350, recordSpeed: 1, start: 2000, stop: 4450, firstClick: 100, lastEnd: 2100 },
    { prelayMs: 250, postlayMs: 500, recordSpeed: 1, start: 2000, stop: 4750, firstClick: 250, lastEnd: 2250 },
    { prelayMs: 0, postlayMs: 0, recordSpeed: 1, start: 2000, stop: 4000, firstClick: 0, lastEnd: 2000 },
    { prelayMs: 1000, postlayMs: 2000, recordSpeed: 1, start: 2000, stop: 7000, firstClick: 1000, lastEnd: 3000 },
    { prelayMs: 250, postlayMs: 500, recordSpeed: 0.5, start: 4000, stop: 8750, firstClick: 250, lastEnd: 4250 },
  ])(
    "prelay=$prelayMs postlay=$postlayMs recordSpeed=$recordSpeed",
    ({ prelayMs, postlayMs, recordSpeed, start, stop, firstClick, lastEnd }) => {
      const { recordClicks, settings, clip } = buildScenario(HAND_CHECKED, recordSpeed, 165, { prelayMs, postlayMs });

      expect(settings.recordingPrelay).toBe(prelayMs);
      expect(settings.recordPostlay).toBe(postlayMs);
      expect(settings.startRecordingDelay).toBeCloseTo(start, 6);
      expect(settings.stopRecordingDelay).toBeCloseTo(stop, 6);
      expect(clip.scheduledDurationMs).toBeCloseTo(stop - start, 6);
      expect(groundTruthBufferPositions(recordClicks, settings)[0]).toBeCloseTo(firstClick, 6);
      expect(groundTruthLastRecordedClickEndMs(recordClicks, settings)).toBeCloseTo(lastEnd, 6);
    },
  );

  test("left out, the pads default to 100ms / 350ms", () => {
    const { settings } = buildScenario(HAND_CHECKED, 1, 165);
    expect(settings.recordingPrelay).toBe(100);
    expect(settings.recordPostlay).toBe(350);
    expect(settings.stopRecordingDelay).toBeCloseTo(4450, 6);
  });
});

describe("buffer geometry sweep: every block template, record speed, prelay and postlay", () => {
  const combos = PRELAYS.flatMap(prelayMs => POSTLAYS.map(postlayMs => ({ prelayMs, postlayMs })));

  test.each(combos)("prelay=$prelayMs postlay=$postlayMs", ({ prelayMs, postlayMs }) => {
    for (const { params } of TEMPLATES) {
      for (const recordSpeed of SPEEDS) {
        const defaults = take(params, recordSpeed, 165).settings;
        const { recordClicks, settings } = take(params, recordSpeed, 165, { prelayMs, postlayMs });
        const truth = groundTruthBufferPositions(recordClicks, settings);
        const lastEnd = groundTruthLastRecordedClickEndMs(recordClicks, settings) as number;
        const bufferMs = settings.stopRecordingDelay - settings.startRecordingDelay;

        // 1. first recorded click exactly `prelay` into the buffer
        expect(truth[0]).toBeCloseTo(prelayMs, 6);
        // 2. buffer ends exactly `postlay` after the last recorded interval
        expect(bufferMs - lastEnd).toBeCloseTo(postlayMs, 6);
        // The prelay delays the click track, not the recorder.
        expect(settings.startRecordingDelay).toBeCloseTo(defaults.startRecordingDelay, 6);
        // Neither pad is scaled by recordSpeed: they add to the default length 1:1.
        expect(settings.stopRecordingDelay - defaults.stopRecordingDelay)
          .toBeCloseTo((prelayMs - 100) + (postlayMs - 350), 6);
      }
    }
  });

  test.each(combos)("zero recorded beats: prelay=$prelayMs postlay=$postlayMs", ({ prelayMs, postlayMs }) => {
    const { settings } = take(ZERO_RECORDED, 1, 165, { prelayMs, postlayMs });
    expect(settings.startRecordingDelay).toBe(0);
    expect(settings.stopRecordingDelay).toBeCloseTo(prelayMs + postlayMs, 6);
  });
});

describe("end-of-take timer", () => {
  // stopDelay fires endRecording(); it must trail the recorder's own stop, plus
  // any clicks after "stop", by the same grace whatever the pads are.
  test.each(PRELAYS.flatMap(prelayMs => POSTLAYS.map(postlayMs => ({ prelayMs, postlayMs }))))(
    "waits 100ms after the recorder and any later clicks: prelay=$prelayMs postlay=$postlayMs",
    ({ prelayMs, postlayMs }) => {
      for (const { params } of TEMPLATES) {
        const { recordClicks, settings } = take(params, 0.55, 165, { prelayMs, postlayMs });
        const laterMs = recordClicks.slice(0, -1)
          .filter(c => !c.recording && recordClicks.indexOf(c) > recordClicks.findIndex(r => r.recording))
          .reduce((sum, c) => sum + c.delay, 0) / 0.55;
        expect(settings.stopDelay - settings.stopRecordingDelay).toBeCloseTo(100 + laterMs, 6);
      }
    },
  );
});

// Synth.scheduleClick builds Web Audio oscillators, which jsdom lacks. Spy on it
// (with a no-op) to read the times the real metronome scheduler picks.
function scheduledClickTimes(run: (ctx: FakeAudioContext) => void): number[] {
  const spy = vi.spyOn(Synth.prototype, "scheduleClick").mockImplementation(() => {});
  const ctx = new FakeAudioContext();
  run(ctx);
  // The scheduler only looks 25ms ahead; jump the clock far ahead so the
  // next wake-up schedules everything left.
  ctx.currentTime = 1e6;
  vi.advanceTimersByTime(100);
  const times = spy.mock.calls.map(call => call[0] as number);
  spy.mockRestore();
  return times;
}

describe("the real recording metronome matches ClipSettings' recorder window", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  // 100bpm, 2 subdivisions, 2 count-in beats, 3 recorded beats: every click is
  // audible (level 1 or 4), so scheduleClick runs once per recordClicks entry.
  const params: Params = [START, metronomeParam(100), subdivisionParam(2, 4), beatsParam(2), RECORD, beatsParam(3), STOP, DONE];

  test.each(PRELAYS.flatMap(prelayMs => [0, 350, 2000].map(postlayMs => ({ prelayMs, postlayMs }))))(
    "prelay=$prelayMs postlay=$postlayMs",
    ({ prelayMs, postlayMs }) => {
      for (const recordSpeed of [1, 0.55]) {
        const { recordClicks, settings } = buildScenario(params, recordSpeed, 165, { prelayMs, postlayMs });
        const t0 = 3; // audioContext.currentTime when record() starts the metronome (s)
        const times = scheduledClickTimes(ctx => {
          ctx.currentTime = t0;
          new RecordingMetronome(ctx as unknown as AudioContext).start(t0, settings);
        });
        expect(times).toHaveLength(recordClicks.length);

        // The recorder starts startRecordingDelay after t0 (main.ts's setTimeout).
        const msIntoBuffer = (when: number) => (when - t0) * 1000 - settings.startRecordingDelay;
        const firstRecorded = recordClicks.findIndex(c => c.recording);
        expect(msIntoBuffer(times[firstRecorded])).toBeCloseTo(prelayMs, 6);

        // The end marker (last click) sounds where the last recorded interval
        // ends; the recorder must keep going for exactly `postlay` after it.
        const bufferMs = settings.stopRecordingDelay - settings.startRecordingDelay;
        expect(bufferMs - msIntoBuffer(times[times.length - 1])).toBeCloseTo(postlayMs, 6);
      }
    },
  );
});

describe("click overlay stays on the recorded audio", () => {
  // Expected first-click position = latency + (prelay - 100), worked by hand.
  test.each([
    { latency: 165, prelayMs: 100, overlay: 165 }, // already-tuned setting: unchanged
    { latency: 145, prelayMs: 100, overlay: 145 }, // shipped default: unchanged
    { latency: 165, prelayMs: 250, overlay: 315 },
    { latency: 165, prelayMs: 0, overlay: 65 },
    { latency: 0, prelayMs: 1000, overlay: 900 },
  ])("latency=$latency prelay=$prelayMs puts the first click at $overlay ms", ({ latency, prelayMs, overlay }) => {
    const { clip } = buildScenario(HAND_CHECKED, 1, latency, { prelayMs });
    expect(clip.clickOffsetMs).toBeCloseTo(overlay, 6);
    // The setting itself still passes straight through (see clips.spec.ts).
    expect(clip.latency).toBe(latency);
  });

  test("the postlay never moves the overlay", () => {
    for (const postlayMs of POSTLAYS) {
      const { clip } = buildScenario(HAND_CHECKED, 1, 165, { prelayMs: 250, postlayMs });
      expect(clip.clickOffsetMs).toBeCloseTo(315, 6);
    }
  });

  test.each([0, 145, 165, 410])(
    "latency=%i: for every template, speed and prelay, the overlay sits where the user calibrated it relative to the audio",
    (latency) => {
      // At the 100ms prelay the latency was tuned against, the overlay sits
      // (latency - 100) after where the click was scheduled into the buffer.
      // That gap is the user's real round-trip latency and must not change.
      for (const { params } of TEMPLATES) {
        for (const recordSpeed of SPEEDS) {
          for (const prelayMs of PRELAYS) {
            const { recordClicks, settings, clip } = take(params, recordSpeed, latency, { prelayMs });
            const truth = groundTruthBufferPositions(recordClicks, settings);
            expect(clip.clickOffsetMs - truth[0]).toBeCloseTo(latency - 100, 6);
          }
        }
      }
    },
  );

  describe("the visualizer and the playback metronome both use it", () => {
    let canvas: any;
    beforeEach(() => {
      vi.useFakeTimers();
      resetDom();
      canvas = installFakeCanvasContext();
    });
    afterEach(() => vi.useRealTimers());

    // Times (ms) of the click lines on the canvas, told apart from the grid by
    // color, and from the waveform by reaching the canvas's bottom edge.
    function drawnClickTimes(v: any): number[] {
      const colors = Object.values(v.clickLines);
      const times: number[] = [];
      canvas.lineTo.mockImplementation((x: number, y: number) => {
        if (y === v.canvas.height && colors.includes(canvas.strokeStyle)) times.push(v.xToTime(x));
      });
      v.draw();
      return times;
    }

    test.each([
      { prelayMs: 100, skipMs: 0, firstClick: 165 },
      { prelayMs: 250, skipMs: 0, firstClick: 315 },
      { prelayMs: 250, skipMs: 40, firstClick: 275 },
      { prelayMs: 0, skipMs: 40, firstClick: 25 },
    ])("visualizer: prelay=$prelayMs skip-silence=$skipMs draws the first click at $firstClick ms", ({ prelayMs, skipMs, firstClick }) => {
      const { clip } = buildScenario(HAND_CHECKED, 1, 165, { prelayMs });
      const visualizer = newVisualizer();
      visualizer.drawVisualization(clip, skipMs);
      const [first, second] = drawnClickTimes(visualizer);
      expect(first).toBeCloseTo(firstClick, 6);
      expect(second).toBeCloseTo(firstClick + 1000, 6);
    });

    test("a take recorded at half speed draws its click lines twice as far apart", () => {
      const { clip } = buildScenario(HAND_CHECKED, 0.5, 165);
      const visualizer = newVisualizer();
      visualizer.drawVisualization(clip, 0);
      const [first, second, third] = drawnClickTimes(visualizer);
      expect(first).toBeCloseTo(165, 6);
      expect(second).toBeCloseTo(165 + 2000, 6);
      expect(third).toBeCloseTo(165 + 4000, 6);
    });

    test.each([
      { prelayMs: 100, skipMs: 0, rate: 1, when: 2.165 },
      { prelayMs: 250, skipMs: 0, rate: 1, when: 2.315 },
      { prelayMs: 250, skipMs: 40, rate: 0.5, when: 2.55 },
      { prelayMs: 0, skipMs: 0, rate: 0.25, when: 2.26 },
    ])("playback metronome: prelay=$prelayMs skip-silence=$skipMs rate=$rate sounds the first click at $when s", ({ prelayMs, skipMs, rate, when }) => {
      const { clip } = buildScenario(HAND_CHECKED, 1, 165, { prelayMs });
      const audioStart = 2; // what player.play() returned (s)
      const times = scheduledClickTimes(ctx => {
        ctx.currentTime = audioStart;
        new PlaybackMetronome(ctx as unknown as AudioContext).start(audioStart, clip, rate, skipMs);
      });
      expect(times[0]).toBeCloseTo(when, 9);
      // Second recorded beat, 1000ms later in buffer time, scaled by the rate.
      expect(times[1]).toBeCloseTo(when + 1 / rate, 9);
    });

    test("first and last recorded clicks stay inside the drawable recording", () => {
      for (const { params } of TEMPLATES) {
        for (const prelayMs of [0, 250, 1000]) {
          for (const postlayMs of [100, 350, 2000]) {
            const { clip } = buildScenario(params, 0.55, 165, { prelayMs, postlayMs });
            const visualizer = newVisualizer();
            visualizer.drawVisualization(clip, 0);
            const v = visualizer as any;
            const stamps: number[] = [...v.recordedClicks()].map(c => c.time);
            // The final stamp is BlockManager's end marker; the last recorded click is before it.
            const first = stamps[0];
            const last = stamps[stamps.length - 2];
            expect(first).toBeGreaterThanOrEqual(0);
            expect(last).toBeLessThanOrEqual(v.totalDuration);
          }
        }
      }
    }, 20000); // many takes: slow when the whole suite runs at once
  });
});
