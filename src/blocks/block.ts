import { Click, ClickState } from "./clicks";
import { randomId } from "../utils";

export interface IBlock {
  readonly id: string;
  readonly type: string;
  readonly removable: boolean;
  remove(block: IBlock): void;
  moveUp(block: IBlock): void;
  moveDown(block: IBlock): void;
  notifyPlaybackChanged(): void;
  clickIntervalGen(phase: "record" | "play", state: ClickState): Generator<Click>;
  highlight(): void;
  getOpts(): any;
  queryString(): string;
}

// Reads a block's queryString() back from its URL value.
export function parseBlockOpts(value: string): { [key: string]: string } {
  const opts: { [key: string]: string } = {};
  for (const val of decodeURIComponent(value).split(' ')) {
    const [k, v] = val.split(':');
    if (v !== undefined) {
      opts[k] = v;
    }
  }
  return opts;
}

export abstract class Block implements IBlock {
  readonly id: string;
  readonly removable: boolean = true;
  static readonly type: string = "";

  public remove: (block: IBlock) => void;
  public moveUp: (block: IBlock) => void;
  public moveDown: (block: IBlock) => void;
  public notifyPlaybackChanged = () => {};
  public highlight = () => {};

  abstract clickIntervalGen(phase: "record" | "play", state: ClickState): Generator<Click>;

  // Aborted when the block is deleted. Pass its signal to any listener on an
  // element outside the block, which would otherwise outlive it.
  protected readonly deleted = new AbortController();

  protected constructor() {
    this.id = randomId(6);
    this.remove = this.moveUp = this.moveDown = function(block: IBlock): void {};
  }

  get type(): string {
    return (<typeof Block> this.constructor).type;
  }

  protected newBlockDiv(parent: HTMLElement, index: number, opts: any): HTMLElement {
    const envelope = document.createElement("div");
    if (index >= parent.children.length) {
      parent.appendChild(envelope);
    } else {
      parent.insertBefore(envelope, parent.children[index]);
    }

    envelope.classList.add("container");
    envelope.classList.add("row");
    envelope.classList.add("block-element");
    envelope.classList.add(`block-${this.type}`);
    envelope.setAttribute("id", this.id);
    let highlightTimeout = 0;
    this.highlight = () => {
      clearTimeout(highlightTimeout);
      const colorCls = "border-primary";
      envelope.classList.add(colorCls);
      highlightTimeout = setTimeout(() => { envelope.classList.remove(colorCls) }, 1000);
    };

    // left controls
    const leftControls = document.createElement("div");
    envelope.appendChild(leftControls);
    leftControls.classList.add("col-1");
    leftControls.classList.add("left-controls");
    leftControls.style.paddingLeft = "5px";

    if (this.removable) {
      const moveUp = document.createElement("i");
      leftControls.appendChild(moveUp);
      moveUp.classList.add("bi");
      moveUp.classList.add("bi-chevron-up");
      moveUp.classList.add("bi-tiny");
      moveUp.classList.add("block-control");
      moveUp.style.display = "inline-block";
      moveUp.setAttribute("hover-color", "cornflowerblue");
      moveUp.addEventListener("click", async () => {
        await this.moveUp(this);
        const prev = envelope.previousSibling;
        if (prev) {
          parent.insertBefore(envelope, prev);
        }
      });

      const moveDown = document.createElement("i");
      leftControls.appendChild(moveDown);
      moveDown.classList.add("bi");
      moveDown.classList.add("bi-chevron-down");
      moveDown.classList.add("bi-tiny");
      moveDown.classList.add("block-control");
      moveDown.style.display = "inline-block";
      moveDown.setAttribute("hover-color", "cornflowerblue");
      moveDown.addEventListener("click", async () => {
        await this.moveDown(this);
        const next = envelope.nextSibling;
        if (next) {
          parent.insertBefore(next, envelope);
        }
      });
    }

    // block
    const block = document.createElement("div");
    envelope.appendChild(block);
    block.classList.add("col");

    const blockDiv = document.createElement("div");
    block.appendChild(blockDiv);
    blockDiv.classList.add("row");
    blockDiv.classList.add("g-0");
    blockDiv.classList.add("p-0");
    blockDiv.classList.add("align-items-center");

    const title = document.createElement("div");
    blockDiv.appendChild(title);
    title.classList.add("col-1");
    title.classList.add("block-title");
    title.innerHTML = `<strong>${opts.title}</strong>`;
    if (opts.info) {
      // Same look as the settings' info icons: shown while hovering the block,
      // always shown dimmed on touch (see .info-row / .info-icon in style.css).
      envelope.classList.add("info-row");
      // The anchor has no width, so the title centers as if the icon weren't there.
      const anchor = document.createElement("span");
      title.appendChild(anchor);
      anchor.classList.add("info-anchor");
      const icon = document.createElement("i");
      anchor.appendChild(icon);
      icon.classList.add("bi", "bi-info-circle", "bi-tiny", "info-icon");
      icon.tabIndex = 0;
      icon.setAttribute("title", opts.info);
      const touch = document.body.classList.contains("touch-mode");
      (window as any).bootstrap?.Tooltip && new (window as any).bootstrap.Tooltip(icon, {
        trigger: touch ? "click" : "hover focus",
        placement: "right",
        container: "body",
        delay: { show: touch ? 0 : 500, hide: 0 },
      });
    }

    for (let i = 1; i <=4; i++) {
      const col = document.createElement("div");
      blockDiv.appendChild(col);
      if (i === 2) {
        col.classList.add("col");
      } else {
        col.classList.add("col-2");
      }
      col.innerHTML = opts[`col_${i}` as keyof typeof opts] || "";
    }

    // right controls
    const rightControls = document.createElement("div");
    envelope.appendChild(rightControls);
    rightControls.classList.add("col-1");
    rightControls.classList.add("right-controls");

    if (opts.gearMenu) {
      const gear = document.createElement("i");
      rightControls.appendChild(gear);
      gear.classList.add("bi");
      gear.classList.add("bi-gear");
      gear.classList.add("bi-tiny");
      gear.classList.add("block-control");
      gear.style.display = "inline-block";
      gear.setAttribute("hover-color", "cornflowerblue");

      const modal = document.createElement("div");
      rightControls.appendChild(modal);
      modal.classList.add("block-element");
      modal.classList.add("block-modal");
      modal.hidden = true;

      const title = document.createElement("div");
      modal.appendChild(title);
      title.classList.add("block-modal-title");
      title.innerText = opts.gearMenu.title;

      const body = document.createElement("div");
      modal.appendChild(body);

      const openMenu = () => {
        opts.gearMenu.render(body);
        modal.hidden = false;
      };
      const closeMenu = () => {
        if (modal.hidden) return;
        opts.gearMenu.onClose?.();
        modal.hidden = true;
      };

      gear.addEventListener("click", () => {
        if (modal.hidden) {
          openMenu();
        } else {
          closeMenu();
        }
      });
      document.addEventListener("click", (e) => {
        if (!modal.hidden && e.target !== gear && !modal.contains(e.target as Node)) {
          closeMenu();
        }
      }, { signal: this.deleted.signal });
      document.addEventListener("keydown", (e) => {
        if (!modal.hidden && e.key === "Escape") {
          closeMenu();
        }
      }, { signal: this.deleted.signal });
    }

    if (this.removable) {
      const trash = document.createElement("i");
      rightControls.appendChild(trash);
      trash.classList.add("bi");
      trash.classList.add("bi-trash");
      trash.classList.add("bi-tiny");
      trash.classList.add("block-control");
      trash.style.display = "inline-block";
      trash.setAttribute("hover-color", "red");
      trash.addEventListener("click", () => {
        if (this.removable) {
          this.remove(this);
          envelope.remove();
          this.deleted.abort();
        }
      });
    }

    // hovers — skipped in touch mode (icons stay at dimmed CSS color)
    const overables = envelope.getElementsByClassName("block-control");
    if (!document.body.classList.contains('touch-mode')) {
      envelope.addEventListener("mouseenter", () => {
        [...overables].forEach(e => {
          (e as HTMLElement).style.color = (e as HTMLElement).getAttribute("hover-color") || "";
        });
      });
      envelope.addEventListener("mouseleave", () => {
        [...overables].forEach(e => (e as HTMLElement).style.color = "transparent");
      });
    }

    return block;
  }

  getOpts(): any {
    return {};
  }

  queryString(): string {
    return '';
  }
}
