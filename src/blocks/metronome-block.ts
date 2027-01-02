import { Block } from "./block";
import { ClickState } from "./clicks";
import { accelFunctions } from "./accel-functions";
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
      const timeFn = accelFunctions[kind as keyof typeof accelFunctions];
      if (!timeFn) {
        throw new Error(`${kind} accelerando kind not found`);
      }

      const initialTempo = state.bpm / 60 / 1000;  // beats per ms
      const finalTempo = this.bpm() / 60 / 1000;  // beats per ms
      // Without a starting tempo there is no curve, so the clicks keep their lengths.
      if (initialTempo > 0) {
        const totalBeats = clicks.reduce((sum, click) => sum + click.delay * initialTempo, 0);
        // The curves are only valid up to the last beat. After it, such as for a
        // MIDI note that is still held, the tempo stays at the final tempo.
        const timeAtBeat = (beat: number): number => {
          if (beat <= 0) return 0;
          const thisClick = Math.min(beat, totalBeats);
          return timeFn({ thisClick, totalClicks: totalBeats, initialTempo, finalTempo })
            + (beat - thisClick) / finalTempo;
        };

        // Move each click and its MIDI notes from the steady tempo to the curve.
        let beat = 0;
        for (const click of clicks) {
          const clickMs = timeAtBeat(beat);
          for (const note of click.midiNotes ?? []) {
            const noteBeat = beat + note.offsetMs * initialTempo;
            const noteMs = timeAtBeat(noteBeat);
            note.durationMs = timeAtBeat(noteBeat + note.durationMs * initialTempo) - noteMs;
            note.offsetMs = noteMs - clickMs;
          }
          beat += click.delay * initialTempo;
          click.delay = timeAtBeat(beat) - clickMs;
        }
      }
      yield* clicks;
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
