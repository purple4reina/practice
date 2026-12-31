import { IntonationPoint } from "./visualizer/pitch-track";

export const IN_TUNE_CENTS = 5;

const MAX_CENTS = 50;  // at either end of the dial
const DEGREES_PER_CENT = 90 / MAX_CENTS;

// A half circle centered on (0, 0). The needle starts outside the note's space.
const RADIUS = 100;
const NEEDLE_START = 42;
const NEEDLE_END = 92;

function ticks(): string {
  let svg = "";
  for (let cents = -MAX_CENTS; cents <= MAX_CENTS; cents += 5) {
    const major = cents % 10 === 0;
    const angle = cents * DEGREES_PER_CENT;
    svg += `<line class="tuner-tick${cents === 0 ? " tuner-tick-center" : ""}"
      y1="${-RADIUS}" y2="${-RADIUS + (major ? 9 : 5)}" transform="rotate(${angle})" />`;
    if (major) {
      const x = Math.sin(angle * Math.PI / 180) * (RADIUS + 8);
      const y = -Math.cos(angle * Math.PI / 180) * (RADIUS + 8);
      svg += `<text class="tuner-label" x="${x}" y="${y}">${cents > 0 ? "+" : ""}${cents}</text>`;
    }
  }
  return svg;
}

// Straight up is in tune, left is flat, right is sharp.
export default class TunerDial {
  private needle: SVGElement;
  private note: SVGElement;

  constructor(parent: HTMLElement) {
    parent.innerHTML = `
      <svg class="tuner-dial" viewBox="-122 -116 244 124" role="img" aria-label="Tuner">
        <path class="tuner-arc" d="M ${-RADIUS} 0 A ${RADIUS} ${RADIUS} 0 0 1 ${RADIUS} 0" />
        ${ticks()}
        <line class="tuner-needle" y1="${-NEEDLE_START}" y2="${-NEEDLE_END}" />
        <text class="tuner-note" y="-14"></text>
      </svg>`;
    this.needle = parent.querySelector(".tuner-needle")!;
    this.note = parent.querySelector(".tuner-note")!;
    this.show(null);
  }

  // With no note, the needle fades where it is instead of claiming "in tune".
  show(point: IntonationPoint | null): void {
    this.needle.classList.toggle("tuner-idle", point === null);
    this.note.textContent = point?.name ?? "";
    this.note.classList.toggle("tuner-in-tune", point !== null && Math.abs(point.cents) <= IN_TUNE_CENTS);
    if (point) this.needle.style.transform = `rotate(${point.cents * DEGREES_PER_CENT}deg)`;
  }
}
