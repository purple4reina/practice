import { Block } from "./block";
import { ClickState, emitClick } from "./clicks";
import { plusMinusHtml } from "./html";
import { plusMinusControls } from "../controls";

export default class PauseBlock extends Block {
  static readonly type = "pause";

  private pause;

  constructor(parent: HTMLElement, opts: any) {
    super();
    this.newBlockDiv(parent, opts.index, {
      title: "Pause",
      col_4: `
        <div class="container">
          <div class="row-col">
            Milliseconds:
          </div>
          <div class="row-col input-group">
            ${plusMinusHtml(`${this.id}-pause`, 0)}
          </div>
        </div>`,
    });
    this.pause = plusMinusControls(`${this.id}-pause`, { saved: opts.pause, initial: 0, min: 0, max: 60 * 1000 });  // max 1m
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    yield* emitClick(state, {
      delay: this.pause(),
      level: 0,
      started: state.started,
      recording: state.recording,
    });
  }

  getOpts(): any {
    return { pause: this.pause() };
  }

  queryString(): string {
    return `pause:${this.pause()}`;
  }
}
