import { IN_TUNE_CENTS } from "./tuner-dial";
import { IntonationPoint } from "./visualizer/pitch-track";

// Stripes repeat this often in the widest row. Each row below is twice as fine.
export const STROBE_PERIOD = 60;
const ROWS = 3;

// How fast the stripes drift, in SVG units per second. At 50 cents, the finest row
// still moves only a fifth of its period per 60Hz frame. Faster stripes would
// seem to run backward, like wagon wheels on film.
const SPEED_PER_CENT = 3.6;

const WIDTH = 220;
const ROW_HEIGHT = 23;

function stripes(): string {
  let svg = "";
  for (let row = 0; row < ROWS; row++) {
    const period = STROBE_PERIOD / 2 ** row;
    // One period extra on the left, for the stripes to drift in from.
    for (let x = -STROBE_PERIOD; x < WIDTH; x += period) {
      svg += `<rect x="${x}" y="${row * ROW_HEIGHT}" width="${period / 2}" height="${ROW_HEIGHT}" />`;
    }
  }
  return svg;
}

// Stripes that stand still in tune, and drift left when flat and right when sharp,
// faster the further off. A given error drifts at the same speed on every note,
// unlike on a mechanical strobe, where low notes drift slower.
export default class TunerStrobe {
  private stripes: SVGElement;
  private note: SVGElement;
  private cents: number | null = null;
  private offset = 0;
  private lastFrame = 0;
  private running = false;

  constructor(parent: HTMLElement) {
    // The same size as the dial, so that switching doesn't move the page.
    parent.innerHTML = `
      <svg class="tuner-strobe" viewBox="-122 -116 244 124" role="img" aria-label="Tuner">
        <svg x="${-WIDTH / 2}" y="-106" width="${WIDTH}" height="${ROWS * ROW_HEIGHT}">
          <g class="tuner-stripes" transform="translate(0)">${stripes()}</g>
        </svg>
        <rect class="tuner-window" x="${-WIDTH / 2}" y="-106" width="${WIDTH}" height="${ROWS * ROW_HEIGHT}" />
        <text class="tuner-note" y="-14"></text>
      </svg>`;
    this.stripes = parent.querySelector(".tuner-stripes")!;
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
    this.stripes.setAttribute("transform", `translate(${this.offset})`);
    requestAnimationFrame(this.frame);
  };
}
