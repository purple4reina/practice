// The rules for Start / Stop Recording pairs. Code type names: "start" = Start,
// "record" = Start Recording, "stop" = Stop Recording, "done" = Stop.
import { describe, expect, test } from "vitest";
import { BlockConfig, normalizeConfigs, partnersOf, placePair } from "./recording-pairs";

describe("normalizeConfigs", () => {
  test.each([
    ["two pairs stay", "start record beats stop pause record beats stop done", "start record beats stop pause record beats stop done"],
    ["a Start Recording inside a pair is skipped", "start record beats record beats stop done", "start record beats beats stop done"],
    ["a Stop Recording outside a pair is skipped", "start stop record beats stop stop done", "start record beats stop done"],
    ["a pair below Stop is skipped", "start record beats stop done record beats stop", "start record beats stop done beats"],
    ["the only pair, below Stop, moves above it", "start beats done record stop", "start beats record stop done"],
    ["a missing last Stop Recording goes above Stop", "start record beats stop record beats done", "start record beats stop record beats stop done"],
    ["a second Start and Stop are skipped", "start record stop done start done", "start record stop done"],
    ["missing ones are filled in", "metronome record beats", "start metronome record beats stop done"],
  ])("%s", (_name, given, want) => {
    const configs = given.split(" ").map((type): BlockConfig => [type, {}]);
    expect(normalizeConfigs(configs).map(([type]) => type).join(" ")).toBe(want);
  });
});

describe("placePair", () => {
  const types = "start metronome record beats stop pause done beats".split(" ");

  test.each([
    ["above Start goes just below it", 0, 1, "record stop"],
    ["below Start", 1, 1, "record stop"],
    ["above Start Recording", 2, 2, "record stop"],
    ["below Start Recording", 3, 3, "stop record"],
    ["above Stop Recording", 4, 4, "stop record"],
    ["below Stop Recording", 5, 5, "record stop"],
    ["above Stop", 6, 6, "record stop"],
    ["below Stop goes just above it", 7, 6, "record stop"],
    ["at the end goes just above Stop", 8, 6, "record stop"],
  ])("%s", (_name, index, at, pair) => {
    expect(placePair(types, index)).toEqual({ index: at, pair: pair.split(" ") });
  });
});

test("partnersOf gives the recording blocks just before and just after", () => {
  const types = "start record beats stop pause record stop done".split(" ");
  expect([1, 3, 5, 6].map(i => partnersOf(types, i))).toEqual([[3], [1, 5], [3, 6], [5]]);
});
