import { beforeEach, expect, test } from "vitest";
import Drone from "./drone";
import { resetDom } from "./test-support/dom";

let oscillators: { frequency: { value: number } }[];

const audioContext = {
  createGain: () => ({ gain: { value: 0 }, connect() {} }),
  createOscillator: () => {
    const oscillator = { frequency: { value: 0 }, connect() {}, start() {}, stop() {} };
    oscillators.push(oscillator);
    return oscillator;
  },
} as unknown as AudioContext;

function choose(id: string, value: string) {
  const select = document.getElementById(id) as HTMLSelectElement;
  select.value = value;
  expect(select.value).toBe(value);  // it is in the menu
}

beforeEach(() => {
  resetDom();
  oscillators = [];
});

// The expected values are from the drone's old table, rounded to 2 decimals.
test.each([
  ["C", "1", 32.70], ["Bb", "1", 58.27], ["Db", "2", 69.30], ["A", "3", 220.00], ["Eb", "4", 311.13],
  ["Gb", "4", 369.99], ["Ab", "5", 830.61], ["B", "6", 1975.53],
])("%s%s sounds at %f Hz", (pitch, octave, hz) => {
  choose("drone-pitch", pitch);
  choose("drone-octave", octave);
  new Drone(audioContext);
  document.getElementById("drone")!.click();

  expect(Math.abs(oscillators[0].frequency.value - hz)).toBeLessThan(0.01);
});
