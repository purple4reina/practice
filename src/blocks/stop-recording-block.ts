import { RecordingBlock } from "./recording-block";
import { ClickState } from "./clicks";

export default class StopRecordingBlock extends RecordingBlock {
  static readonly type = "stop";

  constructor(parent: HTMLElement, opts: any) {
    super();
    this.newBlockDiv(parent, opts.index, {
      title: "Stop Recording",
    });
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    state.recording = false;
  }
}
