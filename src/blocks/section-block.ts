import { Block } from "./block";
import { Click, ClickState } from "./clicks";

// Colors that suit the page, and a pastel of each. Both lists have the same names in
// the same order, so that the pairs line up in the menu.
const BORDERS: { [name: string]: string } = {
  red: "#f50505",
  orange: "#fd7e14",
  yellow: "#ffc107",
  green: "#02b025",
  blue: "#0d6efd",
  purple: "#a55dfc",
  grey: "#6c757d",
  none: "#ffffff",
};
const BACKGROUNDS: { [name: string]: string } = {
  red: "#fdcdcd",
  orange: "#ffe5d0",
  yellow: "#fff3cd",
  green: "#ccefd3",
  blue: "#cfe2ff",
  purple: "#eddffe",
  grey: "#e2e3e5",
  none: "#ffffff",
};

// A heading in the block list. It makes no clicks and takes no time.
export default class SectionBlock extends Block {
  static readonly type = "section";

  private input: HTMLInputElement;
  private envelope: HTMLElement;
  private border: string;
  private background: string;

  constructor(parent: HTMLElement, opts: any) {
    super();
    this.newBlockDiv(parent, opts.index, {
      title: "Section",
      // The hidden - and + line the box up with the ones in other blocks.
      // At medium widths the others' + wraps to a new line, so there is none here.
      col_2: `
        <div class="container">
          <div class="col input-group">
            <span class="btn invisible" aria-hidden="true">-</span>
            <input type="text" class="form-control text-left" id="${this.id}-text" aria-label="Section name">
            <span class="btn invisible d-md-none d-lg-inline-block" aria-hidden="true">+</span>
          </div>
        </div>`,
      gearMenu: {
        title: "Colors",
        render: this.renderColorMenu.bind(this),
      },
    });

    this.envelope = document.getElementById(this.id) as HTMLElement;
    this.border = Object.keys(BORDERS).includes(opts.border) ? opts.border : "purple";
    this.background = Object.keys(BACKGROUNDS).includes(opts.background) ? opts.background : "none";
    this.applyColors();

    this.input = document.getElementById(`${this.id}-text`) as HTMLInputElement;
    this.input.value = decodeURIComponent(opts.text || "");
    this.input.addEventListener("keydown", (e) => {
      // Prevent space from starting/stopping record/play
      if (e.key === " ") e.stopPropagation();
    });
  }

  private applyColors(): void {
    this.envelope.style.borderColor = BORDERS[this.border];
    this.envelope.style.backgroundColor = BACKGROUNDS[this.background];
  }

  private renderColorMenu(body: HTMLElement): void {
    const row = (label: string, kind: "border" | "background", colors: { [name: string]: string }) => `
      <div class="swatches" role="radiogroup" aria-label="${label} color">
        <span>${label}</span>
        ${Object.keys(colors).map(name => `
          <input type="radio" class="swatch swatch-${name}" name="${this.id}-${kind}" value="${name}"
                 style="background-color: ${colors[name]}" title="${name}" aria-label="${name}"
                 ${this[kind] === name ? "checked" : ""}>`).join("")}
      </div>`;
    body.innerHTML = row("Border", "border", BORDERS) + row("Background", "background", BACKGROUNDS);
    // Runs before the event reaches the block, where BlockManager saves the URL.
    body.oninput = (e) => {
      const { name, value } = e.target as HTMLInputElement;
      if (name.endsWith("-border")) this.border = value;
      else this.background = value;
      this.applyColors();
    };
  }

  *clickIntervalGen(_phase: "record" | "play", _state: ClickState): Generator<Click> {}

  // A new Section copies another's colors but not its name.
  getOpts(): any {
    return { border: this.border, background: this.background };
  }

  // Encoded because parseBlockOpts splits on spaces and colons.
  queryString(): string {
    return `text:${encodeURIComponent(this.input.value)} border:${this.border} background:${this.background}`;
  }
}
