import { Block } from "./block";
import { ClickState, beatClicks } from "./clicks";
import { plusMinusHtml } from "./html";
import { plusMinusControls } from "../controls";

export default class BeatsBlock extends Block {
  static readonly type = "beats";

  private count;

  constructor(parent: HTMLElement, opts: any) {
    super();
    this.newBlockDiv(parent, opts.index, {
      title: "Beats",
      col_4: `
        <div class="container">
          <div class="row-col">
            Beats:
          </div>
          <div class="row-col input-group">
            ${plusMinusHtml(`${this.id}-beats`, 0)}
          </div>
        </div>`,
    });
    this.count = plusMinusControls(`${this.id}-beats`, { saved: opts.count, initial: 0, min: 0, max: 256 });
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    yield* beatClicks(state, this.count());
  }

  getOpts(): any {
    return { count: this.count() };
  }

  queryString(): string {
    return `count:${this.count()}`;
  }
}
