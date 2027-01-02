import { Block } from "./block";
import { ClickState, beatClicks } from "./clicks";
import { plusMinusHtml } from "./html";
import { plusMinusControls } from "../controls";

export default class MeasuresBlock extends Block {
  static readonly type = "measures";

  private count;

  constructor(parent: HTMLElement, opts: any) {
    super();
    this.newBlockDiv(parent, opts.index, {
      title: "Measures",
      col_4: `
        <div class="container">
          <div class="row-col">
            Measures:
          </div>
          <div class="row-col input-group">
            ${plusMinusHtml(`${this.id}-measures`, 0)}
          </div>
        </div>`,
    });
    this.count = plusMinusControls(`${this.id}-measures`, { saved: opts.count, initial: 0, min: 0, max: 256 });
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    yield* beatClicks(state, this.count() * state.beatsPerMeasure);
  }

  getOpts(): any {
    return { count: this.count() };
  }

  queryString(): string {
    return `count:${this.count()}`;
  }
}
