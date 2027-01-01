import { IN_TUNE_CENTS } from "./tuner-dial";
import { IntonationPoint } from "./visualizer/pitch-track";

export const STROBE_PERIOD = 60;  // from one stripe to the next

// Each row stands for an octave above the one before, where the same error is twice
// as many Hz, so it drifts twice as fast.
const ROW_SPEEDS = [1, 2, 4];

// How fast the first row drifts, in SVG units per second. At 50 cents, the fastest
// row still moves only a fifth of a period per 60Hz frame. Faster stripes would
// seem to run backward, like wagon wheels on film.
const SPEED_PER_CENT = 3.6;

const WIDTH = 220;
const ROW_HEIGHT = 23;
const HEIGHT = ROW_SPEEDS.length * ROW_HEIGHT;

function row(_speed: number, index: number): string {
  let svg = "";
  // One extra on the left, to drift in from there.
  for (let x = -STROBE_PERIOD; x < WIDTH; x += STROBE_PERIOD) {
    svg += `<rect x="${x}" y="${index * ROW_HEIGHT}" width="${STROBE_PERIOD / 2}" height="${ROW_HEIGHT}" />`;
  }
  return `<g class="tuner-row" transform="translate(0)">${svg}</g>`;
}

// Stripes that stand still in tune, and drift left when flat and right when sharp,
// faster the further off. A given error drifts at the same speed on every note,
// unlike on a mechanical strobe, where low notes drift slower.
export default class TunerStrobe {
  private stripes: SVGElement;
  private rows: SVGElement[];
  private note: SVGElement;
  private cents: number | null = null;
  private offset = 0;  // of the first row
  private lastFrame = 0;
  private running = false;

  constructor(parent: HTMLElement) {
    // The same size as the dial, so that switching doesn't move the page.
    parent.innerHTML = `
      <svg class="tuner-strobe" viewBox="-122 -116 244 124" role="img" aria-label="Tuner">
        <svg x="${-WIDTH / 2}" y="-106" width="${WIDTH}" height="${HEIGHT}">
          <g class="tuner-stripes">${ROW_SPEEDS.map(row).join("")}</g>
        </svg>
        <rect class="tuner-window" x="${-WIDTH / 2}" y="-106" width="${WIDTH}" height="${HEIGHT}" />
        <text class="tuner-note" y="-14"></text>
      </svg>`;
    this.stripes = parent.querySelector(".tuner-stripes")!;
    this.rows = [...parent.querySelectorAll<SVGElement>(".tuner-row")];
    this.note = parent.querySelector(".tuner-note")!;
    this.show(null);
  }

  // With no note, the stripes fade, since standing still alone would claim "in tune".
  show(point: IntonationPoint | null): void {
    this.cents = point?.cents ?? null;
    this.stripes.classList.toggle("tuner-idle", point === null);
    this.note.textContent = point?.name ?? "";
    this.note.classList.toggle("tuner-in-tune", point !== null && Math.abs(point.cents) <= IN_TUNE_CENTS);
    if (point && !this.running) {
      this.running = true;
      this.lastFrame = performance.now();
      requestAnimationFrame(this.frame);
    }
  }

  private frame = (): void => {
    // Not connected: another tuner type took this one's place.
    if (this.cents === null || !this.stripes.isConnected) {
      this.running = false;
      return;
    }
    const now = performance.now();
    const moved = this.offset + this.cents * SPEED_PER_CENT * (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    this.offset = ((moved % STROBE_PERIOD) + STROBE_PERIOD) % STROBE_PERIOD;
    this.rows.forEach((row, i) => {
      row.setAttribute("transform", `translate(${(this.offset * ROW_SPEEDS[i]) % STROBE_PERIOD})`);
    });
    requestAnimationFrame(this.frame);
  };
}
