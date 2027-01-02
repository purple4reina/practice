import AccelerandoBlock from "./accelerando-block";
import BeatsBlock from "./beats-block";
import CustomClicksBlock from "./custom-clicks-block";
import DurationBlock from "./duration-block";
import MeasuresBlock from "./measures-block";
import MetronomeBlock from "./metronome-block";
import MidiBlock from "./midi-block";
import PatternBlock from "./pattern-block";
import PauseBlock from "./pause-block";
import QueryParams from "../query-params";
import SectionBlock from "./section-block";
import StartBlock from "./start-block";
import StartRecordingBlock from "./start-recording-block";
import StopBlock from "./stop-block";
import StopRecordingBlock from "./stop-recording-block";
import SubdivisionBlock from "./subdivision-block";
import { BlockOpts, IBlock, parseBlockOpts } from "./block";
import { ClickState, Click, enabledNotes } from "./clicks";
import { sleep } from "../utils";

// BlockManager closes every click list with one synthetic final downbeat. It is
// always this long, whatever the tempo, and it is audible - so a MIDI note that
// lands on it sounds for exactly this long, whatever its written value.
const END_MARKER_MS = 350;

interface BlockClass {
  readonly type: string;
  new (parent: HTMLElement, opts: any): IBlock;
}

// Every block there is. To add one, list it here and in the Add Block menu in index.html.
const BLOCK_CLASSES: BlockClass[] = [
  AccelerandoBlock,
  BeatsBlock,
  CustomClicksBlock,
  DurationBlock,
  MeasuresBlock,
  MetronomeBlock,
  MidiBlock,
  PatternBlock,
  PauseBlock,
  SectionBlock,
  StartBlock,
  StartRecordingBlock,
  StopBlock,
  StopRecordingBlock,
  SubdivisionBlock,
];

const CLASS_BY_TYPE = new Map(BLOCK_CLASSES.map(BlockType => [BlockType.type, BlockType]));

const ONE_EACH = [StartBlock.type, StartRecordingBlock.type, StopRecordingBlock.type, StopBlock.type];

export default class BlockManager {
  private blocks: IBlock[] = [];
  private initialized = false;

  public onPlaybackChanged: (() => void) | null = null;
  // Fires on any change to the blocks: an input, or a block added, removed or moved.
  public onBlocksChanged: (() => void) | null = null;
  // The add-mode icon of a Custom Clicks block was clicked.
  public onAddClicksToggle: ((block: CustomClicksBlock) => void) | null = null;

  private addButton = document.getElementById("add-block") as HTMLElement;
  private blockDiv = document.getElementById("blocks") as HTMLElement;

  constructor() {
    // query param listeners
    const callback = () => {
      this.updateQueryParams();
      this.updateAccelDrawings();
      if (this.initialized) this.onBlocksChanged?.();
    };
    new MutationObserver(mutationList => {
      callback();
      for (const mutation of mutationList) {
        mutation.addedNodes.forEach(node => {
          if ((node as HTMLElement).classList?.contains("block-element")) {
            node.addEventListener("input", callback);
          }
        });
      }
    }).observe(this.blockDiv, { childList: true, subtree: true });

    if (QueryParams.has("record")) {
      const blockConfigs: [string, BlockOpts][] = [];
      for (const [key, value] of QueryParams.getAll()) {
        if (!CLASS_BY_TYPE.has(key)) continue;
        blockConfigs.push([key, parseBlockOpts(value)]);
      }
      if (!blockConfigs.some(([key, _]) => key == "start")) {
        this.newBlock("start");
      }
      if (!blockConfigs.some(([key, _]) => key == "record")) {
        this.newBlock("record");
      }
      for (const [key, opts] of blockConfigs) {
        this.newBlock(key, opts);
      }
      if (!blockConfigs.some(([key, _]) => key == "stop")) {
        this.newBlock("stop");
      }
      if (!blockConfigs.some(([key, _]) => key == "done")) {
        this.newBlock("done");
      }
    } else {
      this.newBlock("start");
      this.newBlock("metronome");
      this.newBlock("pattern");
      this.newBlock("beats", { count: "4" });
      this.newBlock("record");
      this.newBlock("beats", { count: "16" });
      this.newBlock("stop");
      this.newBlock("done");
    }

    // add button
    this.addButton.addEventListener("click", (e: Event) => {
      const value = (e.target as HTMLButtonElement).value;
      this.newBlock(value);
    });

    this.initialized = true;
  }

  newBlock(type: string, opts: BlockOpts = {}, index=this.blocks.length) {
    const BlockType = CLASS_BY_TYPE.get(type);
    if (!BlockType) return;
    // Start, Start Recording, Stop Recording and Stop appear once; the first wins.
    if (ONE_EACH.includes(type) && this.blocks.some(b => b.type == type)) {
      return;
    }
    // copy a block of the same type then overwrite with given opts
    const block = new BlockType(this.blockDiv, { ...this.getOptsToCopy(type, index), ...opts, index });
    if (this.initialized) {
      block.highlight();
    }
    block.remove = this.removeBlock.bind(this);
    block.moveUp = this.moveBlockUp.bind(this);
    block.moveDown = this.moveBlockDown.bind(this);
    block.notifyPlaybackChanged = this.notifyPlaybackChanged.bind(this);
    if (block instanceof CustomClicksBlock) {
      block.onToggleAddMode = b => this.onAddClicksToggle?.(b);
    }
    this.blocks.splice(index, 0, block);
    this.addInsertPoints(block);
  }

  // The + icons outside the block's four corners. Each opens a copy of the Add
  // Block menu. They are part of the block, so they follow it when it moves.
  private addInsertPoints(block: IBlock) {
    const envelope = document.getElementById(block.id) as HTMLElement;
    for (const where of ["above", "below"]) {
      for (const side of ["left", "right"]) {
        const point = document.createElement("div");
        point.classList.add("insert-point", `insert-${where}`, `insert-${side}`);
        point.innerHTML = `
          <i class="bi bi-plus-lg bi-tiny insert-icon" role="button" aria-label="Add block ${where}"
             data-bs-toggle="dropdown" aria-expanded="false"></i>
          <ul class="dropdown-menu">${this.addButton.innerHTML}</ul>
        `;
        point.querySelector("ul")!.addEventListener("click", (e: Event) => {
          const { value } = e.target as HTMLButtonElement;
          const index = this.blocks.indexOf(block);
          this.newBlock(value, {}, where == "above" ? index : index + 1);
        });
        envelope.appendChild(point);
      }
    }
  }

  // The settings a new block at `index` starts with: those of the nearest block
  // of its type above, else of the nearest one below, else none (the defaults).
  private getOptsToCopy(type: string, index: number): BlockOpts {
    const isType = (b: IBlock) => b.type == type;
    const block = this.blocks.slice(0, index).reverse().find(isType)
      ?? this.blocks.slice(index).find(isType);
    return block?.getOpts() ?? {};
  }

  removeBlock(block: IBlock) {
    if (block.removable) {
      const index = this.blocks.indexOf(block);
      if (index > -1) {
        this.blocks.splice(index, 1);
      }
    }
  }

  async moveBlockUp(block: IBlock) {
    if (this.blocks.indexOf(block) > 0) {
      block.highlight();
      await sleep(100);
      // The block may have been moved or deleted during the wait.
      const index = this.blocks.indexOf(block);
      if (index > 0) {
        this.blocks.splice(index, 1);
        this.blocks.splice(index - 1, 0, block);
      }
    }
  }

  async moveBlockDown(block: IBlock) {
    if (this.blocks.indexOf(block) > -1) {
      block.highlight();
      await sleep(100);
      // The block may have been moved or deleted during the wait.
      const index = this.blocks.indexOf(block);
      if (index > -1) {
        this.blocks.splice(index, 1);
        this.blocks.splice(index + 1, 0, block);
      }
    }
  }

  public recordClicks(): Click[] {
    return this.clickIntervalGen("record")();
  }

  public playClicks(): Click[] {
    return this.playClicksForTake()();
  }

  // The playback clicks for the blocks as they are now. Each call of the result
  // gives the same clicks, with the notes of the MIDI blocks whose Playback is on then.
  public playClicksForTake(): () => Click[] {
    return this.clickIntervalGen("play");
  }

  public blocksOfType(type: string): IBlock[] {
    return this.blocks.filter(b => b.type == type);
  }

  // Where `block`'s first click is heard in playback: ms after the first
  // recorded click. Null if the block isn't in the list.
  public blockStartMs(block: IBlock): number | null {
    const state = new ClickState("play");
    const clicks: Click[] = [];
    let before: Click[] | null = null;
    for (const b of this.blocks) {
      // Clicks held by an open accelerando come before the block too. Go on to the
      // end of the list, so that a later Metronome block sets their final lengths.
      if (b === block) before = [...clicks, ...state.accel.clicks];
      clicks.push(...b.clickIntervalGen("play", state));
    }
    if (!before) return null;
    return before.filter(c => c.started && c.recording).reduce((sum, c) => sum + c.delay, 0);
  }

  private notifyPlaybackChanged(): void {
    this.onPlaybackChanged?.();
  }

  private clickIntervalGen(phase: "record" | "play"): () => Click[] {
    const clicks: Click[] = [];
    const state = new ClickState(phase);
    let lastRecording = false;
    // The end marker is a beat like any other, so it takes the next note of any MIDI
    // notation that has one more note than the blocks gave it beats.
    const endMarker = (): Click => ({
      delay: END_MARKER_MS,
      level: state.getLevel(),
      started: true,
      recording: false,  // set below, once the last click is known
      midiNotes: state.getMidiNotesForBeat(END_MARKER_MS),
    });
    let marker: Click | null = null;
    const addClick = (click: Click) => {
      if (click.started && (phase == "record" || click.recording)) {
        clicks.push(click);
        lastRecording = click.recording;
      }
    };
    for (const block of this.blocks) {
      const wasRecording = state.recording;
      for (const click of block.clickIntervalGen(phase, state)) {
        addClick(click);
      }
      // Playback ends at Stop Recording, so take its marker before later blocks
      // change the state.
      if (phase == "play" && wasRecording && !state.recording) {
        marker = endMarker();
      }
    }
    // Without a closing Metronome block, an accelerando has no effect.
    state.accel.clicks.forEach(addClick);
    const lastClick = { ...(marker ?? endMarker()), recording: lastRecording };
    return () => {
      const [finalNote] = enabledNotes(lastClick.midiNotes ?? []);
      return [
        ...clicks.map(click => click.midiNotes ? { ...click, midiNotes: enabledNotes(click.midiNotes) } : click),
        {
          ...lastClick,
          midiNotes: finalNote ? [{ ...finalNote, offsetMs: 0, durationMs: END_MARKER_MS }] : undefined,
        },
      ];
    };
  }

  // Tells each Accelerando block the tempos that the Metronome blocks around it set.
  private updateAccelDrawings() {
    let bpm = 0;
    let open: AccelerandoBlock | null = null;
    for (const block of this.blocks) {
      if (block instanceof AccelerandoBlock) {
        open?.setTempos(bpm, 0);  // only a Metronome block can close it
        open = block;
      } else if (block instanceof MetronomeBlock) {
        const next = Number(block.getOpts().bpm);
        open?.setTempos(bpm, next);
        open = null;
        bpm = next;
      }
    }
    open?.setTempos(bpm, 0);
  }

  private updateQueryParams() {
    const params = new URLSearchParams();
    [...this.blocks].forEach(block => {
      const param = encodeURIComponent(block.queryString());
      params.append(block.type, param);
    });
    for (const [key, value] of QueryParams.getAll()) {
      if (!CLASS_BY_TYPE.has(key)) {
        params.append(key, value);
      }
    }
    QueryParams.replace(params);
  }
}
