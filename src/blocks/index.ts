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
import { BlockConfig, normalizeConfigs, partnersOf, placePair } from "./recording-pairs";
import { RecordingBlock } from "./recording-block";
import { sleep } from "../utils";

// BlockManager closes every click list with one synthetic final downbeat. It is
// always this long, whatever the tempo, and it is audible - so a MIDI note that
// lands on it sounds for exactly this long, whatever its written value. In playback
// each earlier recorded part is closed by one too, which lasts until the next part.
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

const ALWAYS_PRESENT = [StartBlock.type, StartRecordingBlock.type, StopRecordingBlock.type, StopBlock.type];

// The Add Block menu's item for a Start Recording and Stop Recording together.
const RECORDING_PAIR = "recording";

export default class BlockManager {
  private blocks: IBlock[] = [];
  private initialized = false;
  private pickedTrash: RecordingBlock | null = null;  // waiting for its partner to be clicked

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
      const blockConfigs: BlockConfig[] = [];
      for (const [key, value] of QueryParams.getAll()) {
        if (!CLASS_BY_TYPE.has(key)) continue;
        blockConfigs.push([key, parseBlockOpts(value)]);
      }
      for (const [type, opts] of normalizeConfigs(blockConfigs)) {
        this.createBlock(type, opts);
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
      this.addBlock(value);
    });

    // anything but a recording block's trash can cancels deleting a pair
    document.addEventListener("click", e => {
      if (!(e.target as Element).matches?.(".block-record .bi-trash, .block-stop .bi-trash")) this.pickTrash(null);
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") this.pickTrash(null);
    });

    this.updateTrashCans();
    this.initialized = true;
  }

  // Adds what an item of the Add Block menu stands for.
  private addBlock(value: string, index=this.blocks.length) {
    if (value != RECORDING_PAIR) return this.newBlock(value, {}, index);
    const { index: at, pair } = placePair(this.blocks.map(b => b.type), index);
    pair.forEach((type, i) => this.createBlock(type, {}, at + i));
    this.updateTrashCans();
  }

  // Deleting a pair takes two clicks: one of its blocks, then the other.
  private onRecordingTrash(block: RecordingBlock) {
    if (this.blocksOfType(StartRecordingBlock.type).length < 2) return;
    if (!this.pickedTrash) return this.pickTrash(block);
    if (this.partnersOfPicked().includes(block)) {
      for (const b of [this.pickedTrash, block]) {
        this.removeBlock(b);
        b.destroy();
      }
    }
    this.pickTrash(null);
  }

  private pickTrash(block: RecordingBlock | null) {
    if (block === this.pickedTrash) return;
    this.pickedTrash = block;
    this.updateTrashCans();
  }

  private partnersOfPicked(): IBlock[] {
    if (!this.pickedTrash) return [];
    return partnersOf(this.blocks.map(b => b.type), this.blocks.indexOf(this.pickedTrash)).map(i => this.blocks[i]);
  }

  // The last pair can't be deleted, so it has no trash cans.
  private updateTrashCans() {
    const onlyPair = this.blocksOfType(StartRecordingBlock.type).length < 2;
    const partners = this.partnersOfPicked();
    for (const block of this.blocks) {
      if (!(block instanceof RecordingBlock)) continue;
      block.setTrash(onlyPair ? "hidden" : block === this.pickedTrash ? "picked" : partners.includes(block) ? "partner" : "idle");
    }
  }

  newBlock(type: string, opts: BlockOpts = {}, index=this.blocks.length) {
    // The blocks that every setup has can't be added one at a time.
    if (ALWAYS_PRESENT.includes(type) && this.blocks.some(b => b.type == type)) {
      return;
    }
    this.createBlock(type, opts, index);
  }

  private createBlock(type: string, opts: BlockOpts, index=this.blocks.length) {
    const BlockType = CLASS_BY_TYPE.get(type);
    if (!BlockType) return;
    // copy a block of the same type then overwrite with given opts
    const block = new BlockType(this.blockDiv, { ...this.getOptsToCopy(type, index), ...opts, index });
    if (this.initialized) {
      block.highlight();
    }
    block.remove = this.removeBlock.bind(this);
    block.moveUp = this.moveBlockUp.bind(this);
    block.moveDown = this.moveBlockDown.bind(this);
    block.notifyPlaybackChanged = this.notifyPlaybackChanged.bind(this);
    if (block instanceof RecordingBlock) {
      block.onTrash = b => this.onRecordingTrash(b);
    }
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
          this.addBlock(value, where == "above" ? index : index + 1);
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

  // Where `block`'s first click is heard, with no gaps cut: ms after the first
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
    const started = before.filter(c => c.started);
    const first = started.findIndex(c => c.recording);
    return first < 0 ? 0 : started.slice(first).reduce((sum, c) => sum + c.delay, 0);
  }

  private notifyPlaybackChanged(): void {
    this.onPlaybackChanged?.();
  }

  private clickIntervalGen(phase: "record" | "play"): () => Click[] {
    const state = new ClickState(phase);
    // The end marker is a beat like any other, so it takes the next note of any MIDI
    // notation that has one more note than the blocks gave it beats.
    const endMarker = (): Click => ({
      delay: END_MARKER_MS,
      level: state.getLevel(),
      started: true,
      recording: false,  // set below, once the last click is known
      midiNotes: state.peekMidiNotesForBeat(END_MARKER_MS),
    });
    const started: Click[] = [];
    // The end marker of each Stop Recording, taken before later blocks change the
    // state. `index` is how many started clicks come before it.
    const stops: { index: number, marker: Click }[] = [];
    for (const block of this.blocks) {
      const wasRecording = state.recording;
      for (const click of block.clickIntervalGen(phase, state)) {
        if (click.started) started.push(click);
      }
      if (wasRecording && !state.recording) {
        const held = state.accel.clicks.filter(c => c.started).length;
        stops.push({ index: started.length + held, marker: endMarker() });
      }
    }
    // Without a closing Metronome block, an accelerando has no effect.
    started.push(...state.accel.clicks.filter(c => c.started));

    const markerAt = (index: number) => stops.find(stop => stop.index >= index)?.marker;
    const markers = new Set<Click>();
    const clicks: Click[] = [];
    if (phase == "record") {
      const marker = { ...endMarker(), recording: started[started.length - 1]?.recording ?? false };
      markers.add(marker);
      clicks.push(...started, marker);
    } else {
      // Playback has only the recorded clicks. An end marker stands in for each gap
      // between them, and closes the list.
      let gapMs = 0;
      let partEnd = 0;  // how many started clicks there are up to the last recorded one
      started.forEach((click, i) => {
        if (!click.recording) {
          gapMs += click.delay;
          return;
        }
        if (clicks.length > 0 && gapMs > 0) {
          const marker = { ...markerAt(partEnd)!, delay: gapMs, recording: true, closing: true };
          markers.add(marker);
          clicks.push(marker);
        }
        clicks.push(click);
        gapMs = 0;
        partEnd = i + 1;
      });
      const marker = { ...(markerAt(partEnd) ?? endMarker()), recording: clicks.length > 0 };
      markers.add(marker);
      clicks.push(marker);
    }

    return () => clicks.map(click => {
      if (!click.midiNotes) return click;
      const midiNotes = enabledNotes(click.midiNotes);
      if (!markers.has(click)) return { ...click, midiNotes };
      const [note] = midiNotes;
      const durationMs = click.closing ? Math.min(END_MARKER_MS, click.delay) : END_MARKER_MS;
      return { ...click, midiNotes: note && [{ ...note, offsetMs: 0, durationMs }] };
    });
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
