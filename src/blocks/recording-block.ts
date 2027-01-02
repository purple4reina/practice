import { Block } from "./block";

// "picked" was clicked first, and waits for a click on a "partner".
export type TrashState = "hidden" | "idle" | "picked" | "partner";

// Start Recording and Stop Recording. They can't be moved, and only BlockManager can
// delete them, as they go in pairs.
export abstract class RecordingBlock extends Block {
  readonly movable: boolean = false;
  public onTrash: (block: RecordingBlock) => void = () => {};

  protected trash(): void {
    this.onTrash(this);
  }

  setTrash(state: TrashState): void {
    const icon = document.getElementById(this.id)!.querySelector<HTMLElement>(".bi-trash")!;
    icon.style.display = state === "hidden" ? "none" : "inline-block";
    icon.classList.toggle("trash-picked", state === "picked");
    icon.classList.toggle("trash-partner", state === "partner");
  }
}
