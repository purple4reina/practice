import { accelFunctions } from "./accel-functions";

const MARGIN = 2;  // room for the width of the line
const STEPS = 60;

// The curve's tempo (up) against time (right) between two tempos, both from 0 to 1.
// It goes up for an accelerando and down for a ritardando. Measured from the click
// times, so it shows what is heard.
export function curvePoints(kind: keyof typeof accelFunctions, fromBpm: number, toBpm: number): [number, number][] {
  const timeAt = (click: number): number =>
    accelFunctions[kind]({ thisClick: click, totalClicks: STEPS, initialTempo: fromBpm, finalTempo: toBpm });
  const slow = Math.min(fromBpm, toBpm);
  const height = (bpm: number): number => (bpm - slow) / Math.abs(toBpm - fromBpm);
  const total = timeAt(STEPS);
  const points: [number, number][] = [[0, height(fromBpm)]];
  let last = 0;
  for (let click = 1; click <= STEPS; click++) {
    const time = timeAt(click);
    points.push([(last + time) / 2 / total, height(1 / (time - last))]);
    last = time;
  }
  points.push([1, height(toBpm)]);
  return points;
}

// A square drawing of the curve, `size` px wide, over a dotted diagonal to compare it
// with. It is square so that curves that mirror each other look like it. Its colors
// come from .accel-curve in style.css.
export function curveSvg(kind: keyof typeof accelFunctions, fromBpm: number, toBpm: number, size: number): string {
  const path = (points: [number, number][]): string => points.map(([x, y]) => {
    const left = MARGIN + x * (size - 2 * MARGIN);
    const top = size - MARGIN - y * (size - 2 * MARGIN);
    return `${left.toFixed(1)},${top.toFixed(1)}`;
  }).join(" ");
  const points = curvePoints(kind, fromBpm, toBpm);
  const diagonal = [points[0], points[points.length - 1]];
  return `<svg class="accel-curve" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">`
    + `<polyline class="diagonal" points="${path(diagonal)}"/><polyline points="${path(points)}"/></svg>`;
}
