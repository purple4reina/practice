import MetronomeBlock from "../blocks/metronome-block";
import PatternBlock from "../blocks/pattern-block";
import SubdivisionBlock from "../blocks/subdivision-block";
import QueryParams from "../query-params";
import { IBlock, parseBlockOpts } from "../blocks/block";
import { Click, ClickState } from "../blocks/clicks";
import { EndlessMetronome } from "../metronome";
import { boolSwitchControls } from "../controls";

const START_DELAY_SEC = 0.1;  // so the first click isn't clipped

// Clicks forever. The blocks are read again at every beat, so edits are heard
// while it runs. The start beat only says where playing begins.
export function* basicClicks(blocks: IBlock[]): Generator<Click> {
  let beat: number | null = null;
  while (true) {
    const state = new ClickState("record");
    for (const block of blocks) {
      for (const _ of block.clickIntervalGen("record", state)) { /* only sets state */ }
    }
    beat = (beat ?? state.beatIndex) % state.beatsPerMeasure;
    state.beatIndex = beat++;

    const delay = 60 / state.bpm / state.subdivisions * 1000;
    // `recording` makes the click subject to Random Click Silencing; nothing is recorded.
    const click = { delay, started: true, recording: true };
    yield { ...click, level: state.getLevel(), isBeat: true };
    for (let i = 1; i < state.subdivisions; i++) {
      yield { ...click, level: 4 };
    }
  }
}

// Basic mode: three fixed blocks and a play icon. Turned off, it is hidden and can't play.
export default class BasicMetronome {
  private playIcon = document.getElementById("basic-play") as HTMLElement;
  private playingIcon = document.getElementById("basic-playing") as HTMLElement;
  private enabled = boolSwitchControls("basic-metronome-enabled", { initial: true });
  private blocks: IBlock[];
  private playing = false;

  constructor(private audioContext: AudioContext, private metronome: EndlessMetronome) {
    const parent = document.getElementById("basic-blocks") as HTMLElement;
    this.blocks = [MetronomeBlock, PatternBlock, SubdivisionBlock].map((BlockType, index) => {
      const key = `basic-${BlockType.type}`;
      const opts = parseBlockOpts(QueryParams.get(key) ?? "");
      const block = new BlockType(parent, { ...opts, index, basic: true });
      document.getElementById(block.id)!.addEventListener("input", () => {
        QueryParams.set(key, encodeURIComponent(block.queryString()));
      });
      return block;
    });
    this.playIcon.addEventListener("click", () => this.play());
    this.playingIcon.addEventListener("click", () => this.stop());
    document.getElementById("basic-metronome-enabled")!.addEventListener("click", () => this.update());
    this.update();
  }

  private update(): void {
    const on = this.enabled();
    if (!on && this.playing) this.stop();
    document.getElementById("basic-play-row")!.hidden = !on;
    document.getElementById("basic-blocks")!.hidden = !on;
  }

  toggle(): void {
    this.playing ? this.stop() : this.play();
  }

  play(): void {
    if (!this.enabled()) return;
    void this.audioContext.resume();
    this.metronome.start(this.audioContext.currentTime + START_DELAY_SEC, basicClicks(this.blocks));
    this.setPlaying(true);
  }

  stop(): void {
    this.metronome.stop();
    this.setPlaying(false);
  }

  private setPlaying(playing: boolean): void {
    this.playing = playing;
    this.playIcon.style.display = playing ? "none" : "inline-block";
    this.playingIcon.style.display = playing ? "inline-block" : "none";
  }
}
