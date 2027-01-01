import { IN_TUNE_CENTS } from "./tuner-dial";
import { Octave, measureOctaves } from "./octaves";
import { IntonationPoint } from "./visualizer/pitch-track";

export const STROBE_PERIOD = 60;  // from one stripe to the next, in the first row

// Rows go from low at the bottom to high at the top, as on a mechanical strobe. Each
// listens to the octave above the one before, where the same error is twice
// as many Hz, so it drifts twice as fast. Its stripes are half as wide,
// like the rings of a mechanical strobe's disc.
const ROW_SCALES = [1, 2, 4, 8];

const SPEED_PER_CENT = 0.9;  // of the first row, in SVG units per second

// Stripes that move half a period or more per frame seem to run backward, like wagon
// wheels on film. So a row fades out as it nears that at a slow 30Hz frame rate.
// Only the top row gets there, at 12 to 16 cents.
const FADE_START = 0.4;  // periods per frame
const FADE_END = 0.5;

function rowOpacity(cents: number, scale: number): number {
  const periodsPerFrame = Math.abs(cents) * SPEED_PER_CENT * scale / (STROBE_PERIOD / scale) / 30;
  return Math.min(1, Math.max(0, (FADE_END - periodsPerFrame) / (FADE_END - FADE_START)));
}

const WIDTH = 220;
const HEIGHT = 124;
const ROW_HEIGHT = HEIGHT / ROW_SCALES.length;

function row(scale: number, index: number): string {
  const period = STROBE_PERIOD / scale;
  let svg = "";
  // One extra on the left, to drift in from there.
  for (let x = -period; x < WIDTH; x += period) {
    svg += `<rect x="${x}" y="${HEIGHT - (index + 1) * ROW_HEIGHT}" width="${period / 2}" height="${ROW_HEIGHT}" />`;
  }
  return `<g class="tuner-row" transform="translate(0)">${svg}</g>`;
}

// Stripes that stand still in tune, and drift left when flat and right when sharp,
// faster the further off. A given error drifts at the same speed on every note,
// unlike on a mechanical strobe, where low notes drift slower. Each row follows its
// own octave of the sound, so they can disagree, and a row fades if its octave isn't
// there. Many clarinet notes have little of the second row's.
export default class TunerStrobe {
  private stripes: SVGElement;
  private rows: SVGElement[];
  private note: SVGElement;
  private octaves: (Octave | null)[] | null = null;  // null with no note
  private offsets = ROW_SCALES.map(() => 0);
  private lastFrame = 0;
  private running = false;

  constructor(parent: HTMLElement) {
    // The stripes stretch to fill the card, whatever its shape (see style.css).
    parent.innerHTML = `
      <div class="tuner-strobe" role="img" aria-label="Tuner">
        <svg class="tuner-window" viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="none">
          <g class="tuner-stripes">${ROW_SCALES.map(row).join("")}</g>
        </svg>
        <svg viewBox="0 0 244 124"><text class="tuner-note" x="122" y="62"></text></svg>
      </div>`;
    this.stripes = parent.querySelector(".tuner-stripes")!;
    this.rows = [...parent.querySelectorAll<SVGElement>(".tuner-row")];
    this.note = parent.querySelector(".tuner-note")!;
    this.show(null, new Float32Array(0), 0);
  }

  // With no note, the stripes fade, since standing still alone would claim "in tune".
  show(point: IntonationPoint | null, samples: Float32Array, sampleRate: number): void {
    this.octaves = point && measureOctaves(samples, sampleRate, point, ROW_SCALES);
    this.stripes.classList.toggle("tuner-idle", point === null);
    // Also those whose octave the last note didn't have.
    if (!point) this.rows.forEach(row => row.style.opacity = "");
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
    if (!this.octaves || !this.stripes.isConnected) {
      this.running = false;
      return;
    }
    const now = performance.now();
    const seconds = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    this.octaves.forEach((octave, i) => {
      const scale = ROW_SCALES[i];
      const period = STROBE_PERIOD / scale;
      this.rows[i].style.opacity = String(octave ? octave.strength * rowOpacity(octave.cents, scale) : 0);
      if (!octave) return;
      const moved = this.offsets[i] + octave.cents * SPEED_PER_CENT * scale * seconds;
      this.offsets[i] = ((moved % period) + period) % period;
      this.rows[i].setAttribute("transform", `translate(${this.offsets[i]})`);
    });
    requestAnimationFrame(this.frame);
  };
}
