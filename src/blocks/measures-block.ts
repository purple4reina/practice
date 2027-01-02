import { Block } from "./block";
import { ClickState, beatClicks } from "./clicks";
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
            <button class="btn" id="${this.id}-measures-minus" type="button" tabindex="-1">-</button>
            <input type="text" class="form-control" id="${this.id}-measures-val" value="0" pattern="[0-9]*">
            <button class="btn" id="${this.id}-measures-plus" type="button" tabindex="-1">+</button>
          </div>
        </div>`,
    });
    this.count = plusMinusControls(`${this.id}-measures`, { initial: opts.count || 0, min: 0, max: 256 });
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
