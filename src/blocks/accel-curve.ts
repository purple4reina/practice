import { accelFunctions } from "./accel-functions";

const WIDTH = 36;
const HEIGHT = 28;
const MARGIN = 2;
const STEPS = 60;

// The curve's tempo (up) against time (right), from 0 to 1, for an accelerando that
// doubles the tempo. Measured from the click times, so it shows what is heard.
export function curvePoints(kind: keyof typeof accelFunctions): [number, number][] {
  const timeAt = (click: number): number =>
    accelFunctions[kind]({ thisClick: click, totalClicks: STEPS, initialTempo: 1, finalTempo: 2 });
  const total = timeAt(STEPS);
  const points: [number, number][] = [[0, 0]];
  let last = 0;
  for (let click = 1; click <= STEPS; click++) {
    const time = timeAt(click);
    points.push([(last + time) / 2 / total, 1 / (time - last) - 1]);
    last = time;
  }
  points.push([1, 1]);
  return points;
}

// A small drawing of the curve, over a dotted diagonal to compare it with. Its
// colors come from .accel-curve in style.css.
export function curveSvg(kind: keyof typeof accelFunctions): string {
  const points = curvePoints(kind).map(([x, y]) => {
    const left = MARGIN + x * (WIDTH - 2 * MARGIN);
    const top = HEIGHT - MARGIN - y * (HEIGHT - 2 * MARGIN);
    return `${left.toFixed(1)},${top.toFixed(1)}`;
  });
  const size = `viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}"`;
  const diagonal = `<line x1="${MARGIN}" y1="${HEIGHT - MARGIN}" x2="${WIDTH - MARGIN}" y2="${MARGIN}"/>`;
  return `<svg class="accel-curve" ${size} aria-hidden="true">${diagonal}<polyline points="${points.join(" ")}"/></svg>`;
}
