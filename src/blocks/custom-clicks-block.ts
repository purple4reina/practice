import { Block } from "./block";
import { Click, ClickState } from "./clicks";
import { decodeClicksText, encodeClicksText, insertClickAt, parseCustomClicks } from "./custom-clicks";

export default class CustomClicksBlock extends Block {
  static readonly type = "clicks";

  private text: () => string;
  private input: HTMLInputElement;
  private envelope: HTMLElement;
  private addIcon: HTMLElement;

  // Set by BlockManager: the add-mode icon was clicked.
  public onToggleAddMode: (block: CustomClicksBlock) => void = () => {};

  constructor(parent: HTMLElement, opts: any) {
    super();
    const initText = decodeClicksText(opts.text || "");

    this.newBlockDiv(parent, opts.index, {
      title: "Custom Clicks",
      info: "The gaps in ms between clicks. Write level:ms to pick a click "
        + "(0 silent, 1 red, 2 blue, 3 green, 4 black); entries without a level "
        + "keep the last one written, or follow the Set Pattern before any is written.",
      col_2: `
        <div class="container">
          <div class="col input-group">
            <input type="text" class="form-control text-left" id="${this.id}-text">
          </div>
        </div>`,
    });

    const input = document.getElementById(`${this.id}-text`) as HTMLInputElement;
    input.value = initText;
    this.input = input;
    this.text = () => input.value;

    // Add-mode icon, before the trash can. Its hover color comes from Block's
    // shared hover handling; while add mode is on, CSS keeps it lit.
    this.envelope = document.getElementById(this.id) as HTMLElement;
    this.addIcon = document.createElement("i");
    this.addIcon.classList.add("bi", "bi-crosshair", "bi-tiny", "block-control");
    this.addIcon.style.display = "inline-block";
    this.addIcon.setAttribute("hover-color", "#a55dfc");
    this.addIcon.title = "Click the waveform to add clicks";
    const rightControls = this.envelope.querySelector(".right-controls") as HTMLElement;
    rightControls.insertBefore(this.addIcon, rightControls.firstChild);
    this.addIcon.addEventListener("click", () => this.onToggleAddMode(this));

    const validate = () => {
      input.classList.toggle("is-invalid", parseCustomClicks(input.value) === null);
    };
    input.addEventListener("blur", validate);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        validate();
      } else if (e.key === " ") {
        // Prevent space from starting/stopping record/play
        e.stopPropagation();
      }
    });
  }

  setAddMode(on: boolean): void {
    this.addIcon.classList.toggle("add-mode-on", on);
    this.envelope.classList.toggle("adding-clicks", on);
  }

  // Adds a click `offsetMs` after this block's first click.
  addClickAt(offsetMs: number): void {
    const text = insertClickAt(this.input.value, offsetMs);
    if (text === null) return;
    this.input.value = text;
    this.input.classList.remove("is-invalid");
    this.input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // A short message from the add-mode icon, such as why add mode can't start.
  showNotice(message: string): void {
    const Tooltip = (window as any).bootstrap?.Tooltip;
    if (!Tooltip) return;
    const tip = new Tooltip(this.addIcon, { title: message, trigger: "manual", placement: "left" });
    tip.show();
    setTimeout(() => tip.dispose(), 2500);
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    const entries = parseCustomClicks(this.text());
    if (entries === null) return;

    const { started, recording } = state;
    for (const entry of entries) {
      // A click's level, in this order:
      //   1. The entry's own level ("2:500").
      //   2. The last level written earlier in this block ("2:500 300" gives 2, 2).
      //   3. The next beat of the Set Pattern, which then moves forward one beat,
      //      as it does for Beats.
      //   4. Red, when there is no Set Pattern (the built-in pattern is [1]).
      // A click from a block above never sets the level. parseCustomClicks
      // handles 1 and 2; a null level means neither applied.
      let level: number;
      if (entry.level !== null) {
        level = entry.level;
      } else {
        level = state.getLevel();
        state.beatIndex++;
      }
      const click: Click = { delay: entry.ms, level, started, recording };
      if (state.accel.enabled) {
        state.accel.clicks.push(click);
      } else {
        yield click;
      }
    }
  }

  getOpts(): any {
    return { text: this.text() };
  }

  queryString(): string {
    return `text:${encodeClicksText(this.text())}`;
  }
}
