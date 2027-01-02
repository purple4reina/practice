import { Block, BlockSettings } from "./block";
import { ClickState } from "./clicks";
import { retimeClicks } from "./accel-clicks";
import { plusMinusHtml } from "./html";
import { plusMinusControls } from "../controls";

export default class MetronomeBlock extends Block {
  static readonly type = "metronome";

  private bpm;
  private bpmLabel;
  private recSpeed;

  constructor(parent: HTMLElement, opts: any) {
    super();
    this.newBlockDiv(parent, opts.index, {
      title: "Set Metronome",
      col_1: `
        <div class="container">
          <div class="row-col" id="${this.id}-bpm-label">
            BPM:
          </div>
          <div class="row-col input-group">
            ${plusMinusHtml(`${this.id}-bpm`, 60)}
          </div>
        </div>`,
    });
    this.bpm = plusMinusControls(`${this.id}-bpm`, { saved: opts.bpm, initial: 60, min: 5, max: 512 });

    this.bpmLabel = document.getElementById(`${this.id}-bpm-label`) as HTMLElement;
    this.recSpeed = document.getElementById("rec-speed") as HTMLInputElement;
    if (opts.basic) return;  // Recording Speed is Scientific only
    this.recSpeed.addEventListener("input", e => { this.updateBpmLabel() }, { signal: this.deleted.signal });
    document.getElementById(`${this.id}-bpm-val`)?.addEventListener("input", e => { this.updateBpmLabel() });
    this.updateBpmLabel();
  }

  private updateBpmLabel() {
    const bpm = this.bpm();
    const percent = parseInt(this.recSpeed.value);
    const value = Math.round(bpm * percent / 100);
    this.bpmLabel.innerText = (value === bpm) ? `BPM:` : `BPM (${value}):`;
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    if (state.accel.enabled) {
      const { kind, clicks } = state.accel;
      retimeClicks(clicks, kind, state.bpm, this.bpm());
      yield* clicks;
    }

    state.accel.reset();
    state.bpm = this.bpm();
  }

  protected settings(): BlockSettings {
    return {
      bpm: this.bpm(),
    };
  }
}
