import { describe, expect, test } from "vitest";
import { curvePoints } from "./accel-curve";
import { accelFunctions } from "./accel-functions";

const kinds = Object.keys(accelFunctions) as (keyof typeof accelFunctions)[];

// The height of the curve halfway through its time.
function middle(kind: keyof typeof accelFunctions): number {
  const points = curvePoints(kind);
  const i = points.findIndex(([x]) => x >= 0.5);
  const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
  return y0 + (y1 - y0) * (0.5 - x0) / (x1 - x0);
}

describe("accelerando curve drawings", () => {
  test.each(kinds)("%s goes up from corner to corner", kind => {
    const points = curvePoints(kind);
    expect(points[0]).toEqual([0, 0]);
    expect(points[points.length - 1]).toEqual([1, 1]);
    for (let i = 1; i < points.length; i++) {
      expect(points[i][0]).toBeGreaterThan(points[i - 1][0]);
      expect(points[i][1]).toBeGreaterThan(points[i - 1][1] - 1e-3);
    }
  });

  test.each([
    ["linear", 0.5],
    ["quadratic", 0.25],
    ["cubic", 0.125],
    ["quadraticOut", 0.75],
    ["squareRoot", Math.SQRT1_2],
    ["circularIn", 1 - Math.sqrt(0.75)],
    ["circularOut", Math.sqrt(0.75)],
  ] as const)("%s has the right height in the middle", (kind, height) => {
    expect(middle(kind)).toBeCloseTo(height, 2);
  });
});
