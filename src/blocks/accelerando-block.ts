import { Block, BlockSettings } from "./block";
import { ClickState } from "./clicks";
import { curveSvg } from "./accel-curve";
import { accelFunctions } from "./accel-functions";
import { toTitleCase } from "../utils";

type Kind = keyof typeof accelFunctions;

const KINDS = Object.keys(accelFunctions) as Kind[];

// The tempos to draw when the Metronome blocks don't set a change of tempo.
const DEFAULT_TEMPOS: [number, number] = [60, 120];

// Lets the long menu slide over its button to stay on the screen. Bootstrap's own
// modifiers are replaced, so this also repeats its 2px offset.
const MENU_POSITION = JSON.stringify({
  modifiers: [
    { name: "preventOverflow", options: { altAxis: true, padding: 8 } },
    { name: "offset", options: { offset: [0, 2] } },
  ],
});

export default class AccelerandoBlock extends Block {
  static readonly type = "accelerando";

  private kind: Kind;
  private tempos = DEFAULT_TEMPOS;
  private toggle: HTMLElement;
  private drawing: HTMLElement;
  private items: HTMLButtonElement[];

  constructor(parent: HTMLElement, opts: any) {
    super();
    this.kind = KINDS.includes(opts.kind) ? opts.kind : "linear";
    const block = this.newBlockDiv(parent, opts.index, {
      title: "Accelerando",
      col_1: `
        <div class="accel-curves">
          <div class="dropdown accel-kind">
            <button class="btn dropdown-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false"
              data-bs-popper-config='${MENU_POSITION}'></button>
            <ul class="dropdown-menu">
              ${KINDS.map(kind => `<li><button class="dropdown-item" type="button" value="${kind}">${toTitleCase(kind)}<span></span></button></li>`).join("")}
            </ul>
          </div>
          <div class="accel-drawing"></div>
        </div>`,
    });

    const dropdown = block.querySelector<HTMLElement>(".accel-kind")!;
    this.toggle = dropdown.querySelector<HTMLElement>(".dropdown-toggle")!;
    this.items = [...dropdown.querySelectorAll<HTMLButtonElement>(".dropdown-item")];
    this.drawing = block.querySelector<HTMLElement>(".accel-drawing")!;
    this.drawMenu();
    this.showKind();
    this.items.forEach(item => item.addEventListener("click", () => {
      this.kind = item.value as Kind;
      this.showKind();
      // As a form field would, so that the change is saved.
      dropdown.dispatchEvent(new Event("input", { bubbles: true }));
    }));
    // The app's Enter shortcut takes the focus away, which would stop the click.
    dropdown.addEventListener("keydown", e => {
      if (e.key === "Enter") e.stopPropagation();
    });
  }

  // Draws the curves between these tempos. They are 0 if there is no Metronome block
  // to set them.
  public setTempos(fromBpm: number, toBpm: number): void {
    const hasChange = fromBpm > 0 && toBpm > 0 && fromBpm !== toBpm;
    const [from, to] = hasChange ? [fromBpm, toBpm] : DEFAULT_TEMPOS;
    // Each redraw counts as a change to the blocks, which calls this again.
    if (from === this.tempos[0] && to === this.tempos[1]) return;
    this.tempos = [from, to];
    this.drawMenu();
    this.showKind();
  }

  private drawMenu(): void {
    this.items.forEach(item => {
      item.querySelector("span")!.innerHTML = curveSvg(item.value as Kind, ...this.tempos, 26);
    });
  }

  private showKind(): void {
    this.toggle.textContent = toTitleCase(this.kind);
    this.drawing.innerHTML = curveSvg(this.kind, ...this.tempos, 100);
    this.items.forEach(item => item.classList.toggle("active", item.value === this.kind));
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    // An accelerando that is still open has no closing Metronome block, so its
    // clicks stay at the steady tempo.
    yield* state.accel.clicks;
    state.accel.start(this.kind);
  }

  protected settings(): BlockSettings {
    return { kind: this.kind };
  }
}
