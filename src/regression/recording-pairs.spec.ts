// A take with several Start / Stop Recording pairs: the parts are joined, and
// the clicks must stay on the audio they were recorded with.
import { describe, expect, test } from "vitest";
import BlockManager from "../blocks";
import { Clip } from "../clips";
import { cutAudio } from "../cuts";
import { parseLilypond } from "../midi";
import {
  FakeAudioContext,
  accelerandoParam,
  bufferOf,
  buildScenario,
  groundTruthBufferPositions,
  pauseParam,
  subdivisionParam,
  START,
  RECORD,
  STOP,
  DONE,
  metronomeParam,
  beatsParam,
  customClicksParam,
  midiParam,
  patternParam,
} from "../test-support/scenario";

type Params = Parameters<typeof buildScenario>[0];

const playClicksOf = (blocks: Params) =>
  buildScenario([START, metronomeParam(60), ...blocks, DONE], 1, 0).playClicks;
const delaysOf = (blocks: Params) => playClicksOf(blocks).map(c => c.delay);
const frequencies = (notation: string) => parseLilypond(notation.replace(/\+/g, " "), 4)!.map(n => n.frequency);

describe("the playback clicks, before any cut", () => {
  const TWO_PARTS: Params = [RECORD, beatsParam(2), STOP, beatsParam(4), RECORD, beatsParam(3), STOP];

  test("the first part ends with a closing downbeat that lasts the whole gap", () => {
    expect(delaysOf(TWO_PARTS)).toEqual([1000, 1000, 4000, 1000, 1000, 1000, 350]);
    expect(playClicksOf(TWO_PARTS).every(c => c.recording)).toBe(true);
  });

  test("there is no closing downbeat when nothing is between the parts", () => {
    expect(delaysOf([RECORD, beatsParam(2), STOP, RECORD, beatsParam(1), STOP])).toEqual([1000, 1000, 1000, 350]);
  });

  test("an empty pair in a gap adds nothing", () => {
    expect(delaysOf([RECORD, beatsParam(2), STOP, RECORD, STOP, beatsParam(1), RECORD, beatsParam(1), STOP]))
      .toEqual([1000, 1000, 1000, 1000, 350]);
  });

  test("an empty last pair adds nothing", () => {
    expect(playClicksOf([RECORD, beatsParam(2), STOP, beatsParam(4), RECORD, STOP]))
      .toEqual(playClicksOf([RECORD, beatsParam(2), STOP]));
  });

  test("the closing downbeat takes the next MIDI note, and the gap still uses it up", () => {
    const notation = "c4+d+e+f";
    const [, , e, f] = frequencies(notation);
    const clicks = playClicksOf([
      RECORD, midiParam(notation, { playEnable: true }), beatsParam(2), STOP, beatsParam(1), RECORD, beatsParam(1), STOP,
    ]);
    expect(clicks[2].midiNotes).toEqual([{ frequency: e, offsetMs: 0, durationMs: 350 }]);
    expect(clicks[3].midiNotes!.map(n => n.frequency)).toEqual([f]);
  });

  test("a MIDI block in the gap doesn't put a note on the closing downbeat", () => {
    const clicks = playClicksOf([
      RECORD, beatsParam(2), STOP, midiParam("c4", { playEnable: true }), beatsParam(1), RECORD, beatsParam(1), STOP,
    ]);
    expect(clicks[2].midiNotes).toBeUndefined();
  });

  test("the closing downbeat has the level of the beat it falls on", () => {
    const clicks = playClicksOf([
      patternParam(4, 1, [1, 2, 3, 2]), RECORD, beatsParam(2), STOP, beatsParam(1), RECORD, beatsParam(1), STOP,
    ]);
    expect(clicks[2].level).toBe(3);
  });

  test("blockStartMs counts the gap", () => {
    buildScenario([
      START, metronomeParam(60), RECORD, beatsParam(2), STOP, beatsParam(4), RECORD, customClicksParam("100"), STOP, DONE,
    ], 1, 0);
    document.getElementById("blocks")!.innerHTML = "";
    const manager = new BlockManager();  // reads the same URL
    expect(manager.blockStartMs(manager.blocksOfType("clicks")[0])).toBe(6000);
  });
});

describe("a take with a gap", () => {
  const take = (gap: Params, speed = 1, pads = {}) => buildScenario(
    [START, metronomeParam(60), RECORD, beatsParam(2), STOP, ...gap, RECORD, beatsParam(3), STOP, DONE], speed, 0, pads,
  );
  const delays = (clip: Clip) => clip.playClicks.map(c => c.delay);

  test("keeps each part with its prelay and postlay", () => {
    const { settings, clip } = take([beatsParam(4)]);
    expect(settings.cuts).toEqual([{ fromMs: 2350, toMs: 5900 }]);
    expect(settings.audioCuts).toEqual([{ fromMs: 2450, toMs: 6000 }]);
    expect(delays(clip)).toEqual([1000, 1000, 450, 1000, 1000, 1000, 350]);
    expect(clip.scheduledDurationMs).toBe(5900);
  });

  test("doesn't scale the prelay and postlay with Recording Speed", () => {
    const { settings, clip } = take([beatsParam(4)], 0.5);
    expect(settings.audioCuts).toEqual([{ fromMs: 4450, toMs: 12000 }]);
    expect(clip.playClicks[2].delay).toBe(225);
  });

  test("shorter than the prelay and postlay isn't cut", () => {
    const { settings, clip } = take([pauseParam(400)]);
    expect(settings.cuts).toEqual([]);
    expect(clip.playClicks[2].delay).toBe(400);
  });

  test("has no closing downbeat when there is no prelay or postlay to hold it", () => {
    const { clip } = take([beatsParam(4)], 1, { prelayMs: 0, postlayMs: 0 });
    expect(delays(clip)).toEqual([1000, 1000, 1000, 1000, 1000, 350]);
  });

  test("keeps its full length over a YouTube clip, which isn't cut", () => {
    const { settings, clip } = take([beatsParam(4)]);
    const captured = Clip.fromCapture(settings, clip.audioBuffer);
    expect(captured.playClicks[2].delay).toBe(4000);
    expect(captured.currentPlayClicks()[2].delay).toBe(4000);
  });

  test("ends a MIDI note that is held into it", () => {
    const { clip } = buildScenario([
      START, metronomeParam(60), RECORD, midiParam("c4+d1", { playEnable: true }), beatsParam(2), STOP,
      beatsParam(4), RECORD, beatsParam(3), STOP, DONE,
    ], 1, 0);
    expect(clip.playClicks[1].midiNotes![0].durationMs).toBe(1350);
  });
});

describe("a MIDI note", () => {
  const notesOf = (notation: string, gap: Params, pads = {}) => buildScenario([
    START, metronomeParam(60), RECORD, midiParam(notation, { playEnable: true }), beatsParam(2), STOP,
    ...gap, RECORD, beatsParam(4), STOP, DONE,
  ], 1, 0, pads).clip.playClicks.map(c => c.midiNotes?.[0]?.durationMs);

  test("on a closing downbeat ends when the next part starts", () => {
    expect(notesOf("c4+d+e+f+g", [pauseParam(200)])[2]).toBe(200);
  });

  test("on a closing downbeat sounds even with no postlay", () => {
    expect(notesOf("c4+d+e+f+g", [beatsParam(2)], { prelayMs: 500, postlayMs: 0 })[2]).toBe(350);
  });

  // D is still written over the next part's first two beats, and E waits for it.
  test("longer than the gap is held into the next part, without the time that is cut", () => {
    expect(notesOf("c4+d1+e4", [beatsParam(1)])[1]).toBe(4000 - 550);
  });
});

test("one pair has no cuts, and its clicks are unchanged", () => {
  const { settings, playClicks, clip } = buildScenario([START, metronomeParam(60), RECORD, beatsParam(2), STOP, DONE], 1, 0);
  expect(settings.cuts).toEqual([]);
  expect(clip.playClicks).toEqual(playClicks);
});

// Puts a spike in the audio at every recorded beat, cuts it, and looks for the
// spikes where playback puts the beats.
describe("playback clicks land on the audio", () => {
  const RATE = 8000;
  const check = (blocks: Params, speed: number, pads: { prelayMs: number, postlayMs: number }) => {
    const { recordClicks, settings } = buildScenario([START, ...blocks, DONE], speed, 100, pads);
    const samples = new Float32Array(Math.ceil((settings.stopRecordingDelay - settings.startRecordingDelay) / 1000 * RATE));
    const beats = recordClicks.slice(0, -1).filter(c => c.recording).map(c => c.isBeat);
    groundTruthBufferPositions(recordClicks, settings).forEach((ms, i) => {
      if (beats[i]) samples[Math.round(ms / 1000 * RATE)] = 1;
    });
    const audio = cutAudio(new FakeAudioContext() as unknown as AudioContext, bufferOf([samples], RATE), settings.audioCuts);
    const clip = new Clip(settings, audio);

    const spikes: number[] = [];
    audio.getChannelData(0).forEach((v, i) => { if (v > 0) spikes.push(i); });
    const expected: number[] = [];
    let ms = clip.clickOffsetMs;
    for (const click of clip.playClicks) {
      if (click.isBeat) expected.push(ms / 1000 * RATE);
      ms += click.delay / clip.recordSpeed;
    }
    expect(spikes).toHaveLength(beats.filter(Boolean).length);
    expect(expected).toHaveLength(spikes.length);
    spikes.forEach((at, i) => expect(Math.abs(at - expected[i]), `beat ${i + 1}`).toBeLessThanOrEqual(2));
    return settings.audioCuts.length;
  };
  const PADS = [[100, 350], [10, 10], [2000, 0]].map(([prelayMs, postlayMs]) => ({ prelayMs, postlayMs }));
  const GAPS: [string, Params][] = [
    ["a 50 ms pause", [pauseParam(50)]], ["a 400 ms pause", [pauseParam(400)]], ["4 beats", [beatsParam(4)]],
  ];

  for (const speed of [1, 0.5, 0.37]) for (const pads of PADS) for (const subs of [[1, 1], [4, 2]]) {
    test.each(GAPS)(`speed ${speed}, pads ${pads.prelayMs}/${pads.postlayMs}, subdivisions ${subs}, gap of %s`, (_, gap) => {
      check([metronomeParam(90), subdivisionParam(subs[0], subs[1]), beatsParam(2),
        RECORD, beatsParam(3), STOP, ...gap, RECORD, beatsParam(2), STOP], speed, pads);
    });
  }

  test.each([1, 0.37])("three parts at speed %s", (speed) => {
    const cuts = check([metronomeParam(90), RECORD, beatsParam(3), STOP, beatsParam(5), RECORD, beatsParam(2), STOP,
      beatsParam(4), RECORD, beatsParam(2), STOP], speed, PADS[0]);
    expect(cuts).toBe(2);
  });

  test.each([1, 0.37])("an accelerando across the gap at speed %s", (speed) => {
    const cuts = check([metronomeParam(60), subdivisionParam(4, 2), RECORD, beatsParam(1), accelerandoParam("linear"),
      beatsParam(3), STOP, beatsParam(4), RECORD, beatsParam(3), STOP, metronomeParam(120)], speed, PADS[0]);
    expect(cuts).toBe(1);
  });
});
