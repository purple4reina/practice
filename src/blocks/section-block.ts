import { Block } from "./block";
import { Click, ClickState } from "./clicks";

// A heading in the block list. It makes no clicks and takes no time.
export default class SectionBlock extends Block {
  static readonly type = "section";

  private input: HTMLInputElement;

  constructor(parent: HTMLElement, opts: any) {
    super();
    this.newBlockDiv(parent, opts.index, {
      title: "Section",
      // The hidden - and + line the box up with the ones in other blocks.
      // At medium widths the others' + wraps to a new line, so there is none here.
      col_2: `
        <div class="container">
          <div class="col input-group">
            <span class="btn invisible" aria-hidden="true">-</span>
            <input type="text" class="form-control text-left" id="${this.id}-text" aria-label="Section name">
            <span class="btn invisible d-md-none d-lg-inline-block" aria-hidden="true">+</span>
          </div>
        </div>`,
    });

    this.input = document.getElementById(`${this.id}-text`) as HTMLInputElement;
    this.input.value = decodeURIComponent(opts.text || "");
    this.input.addEventListener("keydown", (e) => {
      // Prevent space from starting/stopping record/play
      if (e.key === " ") e.stopPropagation();
    });
  }

  *clickIntervalGen(_phase: "record" | "play", _state: ClickState): Generator<Click> {}

  // No getOpts(): a new Section starts blank instead of copying another's name.

  // Encoded because parseBlockOpts splits on spaces and colons.
  queryString(): string {
    return `text:${encodeURIComponent(this.input.value)}`;
  }
}
