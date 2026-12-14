import { Block } from "./block";
import { Click, ClickState } from "./clicks";
import { decodeClicksText, encodeClicksText, parseCustomClicks } from "./custom-clicks";

export default class CustomClicksBlock extends Block {
  static readonly type = "clicks";

  private text: () => string;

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
    this.text = () => input.value;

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
