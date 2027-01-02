import { describe, expect, test } from "vitest";
import { curvePoints } from "./accel-curve";
import { accelFunctions } from "./accel-functions";

const kinds = Object.keys(accelFunctions) as (keyof typeof accelFunctions)[];

// The height of the curve halfway through its time.
function middle(kind: keyof typeof accelFunctions, fromBpm: number, toBpm: number): number {
  const points = curvePoints(kind, fromBpm, toBpm);
  const i = points.findIndex(([x]) => x >= 0.5);
  const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
  return y0 + (y1 - y0) * (0.5 - x0) / (x1 - x0);
}

describe("accelerando curve drawings", () => {
  // 5 and 512 are the limits of the Metronome block.
  describe.each([[60, 120], [120, 60], [60, 61], [61, 60], [5, 512], [512, 5]])("%d to %d", (from, to) => {
    test.each(kinds)("%s goes from corner to corner without turning back", kind => {
      const points = curvePoints(kind, from, to);
      const direction = Math.sign(to - from);
      expect(points[0]).toEqual([0, direction > 0 ? 0 : 1]);
      expect(points[points.length - 1]).toEqual([1, direction > 0 ? 1 : 0]);
      for (let i = 1; i < points.length; i++) {
        expect(points[i][0]).toBeGreaterThan(points[i - 1][0]);
        expect((points[i][1] - points[i - 1][1]) * direction).toBeGreaterThan(-1e-3);
      }
    });
  });

  test.each([
    ["linear", 0.5],
    ["quadratic", 0.25],
    ["cubic", 0.125],
    ["quadraticOut", 0.75],
    ["cubicOut", 0.875],
    ["squareRoot", Math.SQRT1_2],
    ["circularIn", 1 - Math.sqrt(0.75)],
    ["circularOut", Math.sqrt(0.75)],
  ] as const)("%s has the right height in the middle, and is upside down for a ritardando", (kind, height) => {
    expect(middle(kind, 60, 120)).toBeCloseTo(height, 2);
    expect(middle(kind, 120, 60)).toBeCloseTo(1 - height, 2);
  });

  test("toss depends on the tempos", () => {
    const toss = (slow: number, fast: number) => (Math.sqrt(slow ** 2 + (fast ** 2 - slow ** 2) / 4) - slow) / (fast - slow);
    expect(middle("toss", 60, 80)).toBeCloseTo(toss(60, 80), 2);
    expect(middle("toss", 30, 240)).toBeCloseTo(toss(30, 240), 2);
    expect(middle("toss", 120, 60)).toBeCloseTo(toss(60, 120), 2);
  });
});
