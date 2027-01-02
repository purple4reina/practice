import { Block, BlockSettings } from "./block";
import { ClickState } from "./clicks";
import { curveSvg } from "./accel-curve";
import { accelFunctions } from "./accel-functions";
import { toTitleCase } from "../utils";

type Kind = keyof typeof accelFunctions;

const KINDS = Object.keys(accelFunctions) as Kind[];

// Each curve's drawing and name. Made once, because every block shows them all.
const KIND_HTML = new Map(KINDS.map(kind => [kind, `${curveSvg(kind)}<span>${toTitleCase(kind)}</span>`]));

export default class AccelerandoBlock extends Block {
  static readonly type = "accelerando";

  private kind: Kind;

  constructor(parent: HTMLElement, opts: any) {
    super();
    this.kind = KINDS.includes(opts.kind) ? opts.kind : "linear";
    const block = this.newBlockDiv(parent, opts.index, {
      title: "Accelerando",
      col_1: `
        <div class="dropdown accel-kind">
          <button class="btn dropdown-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false"></button>
          <ul class="dropdown-menu">
            ${KINDS.map(kind => `
              <li><button class="dropdown-item" type="button" value="${kind}">${KIND_HTML.get(kind)}</button></li>`).join("")}
          </ul>
        </div>`,
    });

    const dropdown = block.querySelector<HTMLElement>(".accel-kind")!;
    const toggle = dropdown.querySelector<HTMLElement>(".dropdown-toggle")!;
    const items = [...dropdown.querySelectorAll<HTMLButtonElement>(".dropdown-item")];
    const showKind = () => {
      toggle.innerHTML = KIND_HTML.get(this.kind)!;
      items.forEach(item => item.classList.toggle("active", item.value === this.kind));
    };
    showKind();
    items.forEach(item => item.addEventListener("click", () => {
      this.kind = item.value as Kind;
      showKind();
      // As a form field would, so that the change is saved.
      dropdown.dispatchEvent(new Event("input", { bubbles: true }));
    }));
    // The app's Enter shortcut takes the focus away, which would stop the click.
    dropdown.addEventListener("keydown", e => {
      if (e.key === "Enter") e.stopPropagation();
    });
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
