import { Block } from "./block";
import { Click, ClickState } from "./clicks";
import { accelFunctions } from "./accel-functions";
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
            <button class="btn" id="${this.id}-bpm-minus" type="button" tabindex="-1">-</button>
            <input type="text" class="form-control" id="${this.id}-bpm-val" value="60" pattern="[0-9]*">
            <button class="btn" id="${this.id}-bpm-plus" type="button" tabindex="-1">+</button>
          </div>
        </div>`,
    });
    this.bpm = plusMinusControls(`${this.id}-bpm`, { initial: opts.bpm || 60, min: 5, max: 512 });

    this.bpmLabel = document.getElementById(`${this.id}-bpm-label`) as HTMLElement;
    this.recSpeed = document.getElementById("rec-speed") as HTMLInputElement;
    if (opts.basic) return;  // Recording Speed is Scientific only
    this.recSpeed.addEventListener("input", e => { this.updateBpmLabel() }, { signal: this.deleted.signal });
    document.getElementById(`${this.id}-bpm-val`)?.addEventListener("input", e => { this.updateBpmLabel() });
  }

  private updateBpmLabel() {
    const bpm = this.bpm();
    const percent = parseInt(this.recSpeed.value);
    const value = Math.round(bpm * percent / 100);
    this.bpmLabel.innerText = (value === bpm) ? `BPM:` : `BPM (${value}):`;
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    if (state.accel.enabled) {
      const timeFn = accelFunctions[state.accel.kind as keyof typeof accelFunctions];
      if (!timeFn) {
        throw new Error(`${state.accel.kind} accelerando kind not found`);
      }

      const finalTempo = this.bpm() / 60 / 1000;  // beats per ms
      const initialTempo = state.bpm / 60 / 1000;  // beats per ms
      const totalBeats = state.accel.clicks.reduce((sum, click) => sum + click.delay, 0) * initialTempo;

      // Pass 1: compute adjusted delays for all accel clicks
      let prevTime = 0;
      let accumulatedBeats = 0;
      for (const click of state.accel.clicks) {
        accumulatedBeats += click.delay * initialTempo;
        const thisTime = timeFn({ thisClick: accumulatedBeats, totalClicks: totalBeats, initialTempo, finalTempo });
        if (thisTime) {
          click.delay = thisTime - prevTime;
          prevTime = thisTime;
        }
      }

      // Pass 2: attach MIDI notes and yield — each click gets its own portion of
      // the sequencer (1/subdivisions beat-units). The accel function is evaluated
      // at each note boundary so timing follows the curve exactly, even when
      // multiple notes fall within a single subdivision click (e.g. subdivision=1
      // with 16th notes).
      const subBeatFraction = 1 / state.subdivisions;
      const timeFnAtBeat = (beat: number): number => {
        if (beat <= 0) return 0;
        return timeFn({ thisClick: beat, totalClicks: totalBeats, initialTempo, finalTempo });
      };
      let accumBeat = 0;
      for (let i = 0; i < state.accel.clicks.length; i++) {
        const click = state.accel.clicks[i];
        if (state.midiSequencers.length > 0) {
          click.midiNotes = state.getMidiNotesForPortionWithAccelFn(subBeatFraction, accumBeat, timeFnAtBeat);
        }
        accumBeat += subBeatFraction;
        yield click;
      }
    }

    state.accel.reset();
    state.bpm = this.bpm();
  }

  getOpts(): any {
    return {
      bpm: this.bpm(),
    };
  }

  queryString(): string {
    return `bpm:${this.bpm()}`;
  }
}
