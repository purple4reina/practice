import { Block } from "./block";
import { ClickState } from "./clicks";

export default class StartBlock extends Block {
  readonly removable: boolean = false;
  readonly movable: boolean = false;
  static readonly type = "start";

  constructor(parent: HTMLElement, opts: any) {
    super();
    this.newBlockDiv(parent, opts.index, {
      title: "Start",
    });
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    state.started = true;
  }
}
