import { Block } from "./block";
import { ClickState, Click } from "./clicks";
import { plusMinusHtml } from "./html";
import { plusMinusControls } from "../controls";

export default class SubdivisionBlock extends Block {
  static readonly type = "subdivision";

  private recordSubdivisions;
  private playbackSubdivisions;

  constructor(parent: HTMLElement, opts: any) {
    super();
    const div = this.newBlockDiv(parent, opts.index, {
      title: "Set Subdivision",
      col_3: opts.basic ? this.basicHtml() : `
        <div class="container">
          <div class="row">
            <div class="col-6 hanging-left">
              Recording:
            </div>
            <div class="col input-group">
              ${plusMinusHtml(`${this.id}-rec-subdivisions`, 1)}
            </div>
          </div>
          <div class="row">
            <div class="col-6 hanging-left">
              Playback:
            </div>
            <div class="col input-group">
              ${plusMinusHtml(`${this.id}-play-subdivisions`, 1)}
            </div>
          </div>
        </div>`,
    });
    this.recordSubdivisions = plusMinusControls(`${this.id}-rec-subdivisions`, { initial: opts.recordSubdivisions || 1, min: 1, max: 64 });
    this.playbackSubdivisions = plusMinusControls(`${this.id}-play-subdivisions`, { initial: opts.playbackSubdivisions || 1, min: 1, max: 64 });
  }

  // Basic mode has no playback, so only the recording value is shown.
  private basicHtml(): string {
    return `
      <div class="container">
        <div class="row-col">
          Clicks per beat:
        </div>
        <div class="row-col input-group">
          ${plusMinusHtml(`${this.id}-rec-subdivisions`, 1)}
        </div>
      </div>`;
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    switch (phase) {
      case "record":
        state.subdivisions = this.recordSubdivisions();
        break;
      case "play":
        state.subdivisions = this.playbackSubdivisions();
        break;
      default:
        throw new Error(`Unknown phase type "${phase}"`);
    }
  }

  getOpts(): any {
    return {
      recordSubdivisions: this.recordSubdivisions(),
      playbackSubdivisions: this.playbackSubdivisions(),
    };
  }

  queryString(): string {
    return [
      `recordSubdivisions:${this.recordSubdivisions()}`,
      `playbackSubdivisions:${this.playbackSubdivisions()}`,
    ].join(" ");
  }
}
