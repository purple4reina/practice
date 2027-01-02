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

  test.each([["circular", "circularInOut"], ["cosine", "arccosine"]] as const)("%s and %s are mirrored over the straight line", (kind, mirror) => {
    const points = curvePoints(mirror, 60, 120);
    // Leaves out the ends, where the drawing cuts the corner of the steep parts.
    for (const [y, x] of curvePoints(kind, 60, 120).filter(([u]) => u > 0.05 && u < 0.95)) {
      const i = Math.max(1, points.findIndex(p => p[0] >= x));
      const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
      expect(Math.abs(y0 + (y1 - y0) * (x - x0) / (x1 - x0) - y)).toBeLessThan(0.05);
    }
  });

  test("toss depends on the tempos", () => {
    const toss = (slow: number, fast: number) => (Math.sqrt(slow ** 2 + (fast ** 2 - slow ** 2) / 4) - slow) / (fast - slow);
    expect(middle("toss", 60, 80)).toBeCloseTo(toss(60, 80), 2);
    expect(middle("toss", 30, 240)).toBeCloseTo(toss(30, 240), 2);
    expect(middle("toss", 120, 60)).toBeCloseTo(toss(60, 120), 2);
  });

  // The area between the curve and the straight line, on each side of it.
  function areas(kind: keyof typeof accelFunctions): { above: number, below: number } {
    const points = curvePoints(kind, 60, 120);
    let above = 0, below = 0;
    for (let i = 1; i < points.length; i++) {
      const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
      const area = ((y0 - x0) + (y1 - x1)) / 2 * (x1 - x0);
      if (area > 0) above += area; else below -= area;
    }
    return { above, below };
  }

  test("are in order: from furthest above the line to furthest below it, then those that cross it", () => {
    const crosses = (kind: keyof typeof accelFunctions) => Math.min(areas(kind).above, areas(kind).below) > 0.01;
    const crossing = kinds.filter(crosses);
    expect(crossing).toEqual(["circular", "arccosine", "cosine", "circularInOut"]);
    expect(kinds.slice(-crossing.length)).toEqual(crossing);

    const heights = kinds.filter(kind => !crosses(kind)).map(kind => areas(kind).above - areas(kind).below);
    for (let i = 1; i < heights.length; i++) {
      // Quadratic Out and Square Root tie, so allow for rounding.
      expect(heights[i], kinds[i]).toBeLessThan(heights[i - 1] + 0.005);
    }
  });
});
