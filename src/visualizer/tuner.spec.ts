import { expect, test, beforeEach } from "vitest";
import { resetDom } from "../test-support/dom";
import { realishAudioBuffer } from "../test-support/scenario";
import { Tuner } from "./tuner";

beforeEach(() => resetDom());

test.each([44100, 48000])("at %i Hz, pitch points are 512 samples apart", (sampleRate) => {
  const tuner = new Tuner({ sampleRate } as AudioContext);
  const data = tuner.analyze(realishAudioBuffer(100, sampleRate), 0, () => {});
  expect(data.msPerPoint).toBeCloseTo(512 / (sampleRate / 1000), 10);
});
