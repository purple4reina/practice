import { Block } from "./block";
import { ClickState, beatClicks, emitClick } from "./clicks";
import { plusMinusHtml } from "./html";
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
            ${plusMinusHtml(`${this.id}-duration`, 0)}
          </div>
        </div>`,
    });
    this.seconds = plusMinusControls(`${this.id}-duration`, { saved: opts.seconds, initial: 0, min: 0, max: 60 * 10 });  // max 10m
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    const { bpm, subdivisions, started, recording } = state;
    if (bpm > 0 && subdivisions > 0) {
      // TODO: if there is an accel in place, this is wrong, must take accel
      // into account when calculating number of beats.
      yield* beatClicks(state, this.seconds() / 60 * bpm);
    } else {
      yield* emitClick(state, {
        delay: this.seconds() * 1000,
        level: 0,
        started,
        recording,
      });
    }
  }

  getOpts(): any {
    return { seconds: this.seconds() };
  }

  queryString(): string {
    return `seconds:${this.seconds()}`;
  }
}
