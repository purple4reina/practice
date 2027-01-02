import { Block } from "./block";
import { ClickState, beatClicks } from "./clicks";
import { plusMinusControls } from "../controls";

export default class DurationBlock extends Block {
  static readonly type = "duration";

  private seconds;

  constructor(parent: HTMLElement, opts: any) {
    super();
    this.newBlockDiv(parent, opts.index, {
      title: "Duration",
      col_4: `
        <div class="container">
          <div class="row-col">
            Seconds:
          </div>
          <div class="row-col input-group">
            <button class="btn" id="${this.id}-duration-minus" type="button" tabindex="-1">-</button>
            <input type="text" class="form-control" id="${this.id}-duration-val" value="0" pattern="[0-9]*">
            <button class="btn" id="${this.id}-duration-plus" type="button" tabindex="-1">+</button>
          </div>
        </div>`,
    });
    this.seconds = plusMinusControls(`${this.id}-duration`, { initial: opts.seconds || 0, min: 0, max: 60 * 10 });  // max 10m
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    const { bpm, subdivisions, started, recording } = state;
    if (bpm > 0 && subdivisions > 0) {
      // TODO: if there is an accel in place, this is wrong, must take accel
      // into account when calculating number of beats.
      yield* beatClicks(state, this.seconds() / 60 * bpm);
    } else {
      yield {
        delay: this.seconds() * 1000,
        level: 0,
        started,
        recording,
      };
    }
  }

  getOpts(): any {
    return { seconds: this.seconds() };
  }

  queryString(): string {
    return `seconds:${this.seconds()}`;
  }
}
