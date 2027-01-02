import { Click, ClickState } from "./clicks";
import { controlIcon } from "./html";
import { randomId } from "../utils";

interface GearMenu {
  title: string;
  render(body: HTMLElement): void;  // called each time the menu opens
  onClose?(): void;
}

// A block's settings as its constructor takes them: the text that the URL holds.
export type BlockOpts = { [key: string]: string };

export type BlockSettings = { [key: string]: string | number | boolean };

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
  getOpts(): BlockOpts;
  queryString(): string;
}

// Blank for text that can't be decoded, such as a hand-edited URL with a stray "%".
export function decodeParam(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
}

// Reads a block's queryString() back from its URL value.
export function parseBlockOpts(value: string): BlockOpts {
  const opts: BlockOpts = {};
  for (const val of decodeParam(value).split(' ')) {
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
      highlightTimeout = window.setTimeout(() => { envelope.classList.remove(colorCls) }, 1000);
    };

    envelope.appendChild(this.leftControls(parent, envelope));

    const block = document.createElement("div");
    envelope.appendChild(block);
    block.classList.add("col");

    const blockDiv = document.createElement("div");
    block.appendChild(blockDiv);
    blockDiv.classList.add("row", "g-0", "p-0", "align-items-center");

    const title = document.createElement("div");
    blockDiv.appendChild(title);
    title.classList.add("col-1", "block-title");
    title.innerHTML = `<strong>${opts.title}</strong>`;
    if (opts.info) {
      // Same look as the settings' info icons: shown while hovering the block,
      // always shown dimmed on touch (see .info-row / .info-icon in style.css).
      envelope.classList.add("info-row");
      this.addInfoIcon(title, opts.info);
    }

    for (let i = 1; i <=4; i++) {
      const col = document.createElement("div");
      blockDiv.appendChild(col);
      col.classList.add(i === 2 ? "col" : "col-2");
      col.innerHTML = opts[`col_${i}` as keyof typeof opts] || "";
    }

    envelope.appendChild(this.rightControls(envelope, opts.gearMenu));
    this.addHoverColors(envelope);

    return block;
  }

  // The chevrons that move the block.
  private leftControls(parent: HTMLElement, envelope: HTMLElement): HTMLElement {
    const controls = document.createElement("div");
    controls.classList.add("col-1", "left-controls");
    controls.style.paddingLeft = "5px";
    if (!this.removable) return controls;

    controls.appendChild(controlIcon("chevron-up", "cornflowerblue", async () => {
      await this.moveUp(this);
      const prev = envelope.previousSibling;
      if (prev) {
        parent.insertBefore(envelope, prev);
      }
    }));
    controls.appendChild(controlIcon("chevron-down", "cornflowerblue", async () => {
      await this.moveDown(this);
      const next = envelope.nextSibling;
      if (next) {
        parent.insertBefore(next, envelope);
      }
    }));
    return controls;
  }

  // The gear, if the block has a menu, and the trash can.
  private rightControls(envelope: HTMLElement, gearMenu?: GearMenu): HTMLElement {
    const controls = document.createElement("div");
    controls.classList.add("col-1", "right-controls");

    if (gearMenu) {
      this.addGearMenu(controls, gearMenu);
    }
    if (this.removable) {
      controls.appendChild(controlIcon("trash", "red", () => {
        this.remove(this);
        envelope.remove();
        this.deleted.abort();
      }));
    }
    return controls;
  }

  private addInfoIcon(title: HTMLElement, info: string): void {
    // The anchor has no width, so the title centers as if the icon weren't there.
    const anchor = document.createElement("span");
    title.appendChild(anchor);
    anchor.classList.add("info-anchor");
    const icon = document.createElement("i");
    anchor.appendChild(icon);
    icon.classList.add("bi", "bi-info-circle", "bi-tiny", "info-icon");
    icon.tabIndex = 0;
    icon.setAttribute("title", info);
    const touch = document.body.classList.contains("touch-mode");
    (window as any).bootstrap?.Tooltip && new (window as any).bootstrap.Tooltip(icon, {
      trigger: touch ? "click" : "hover focus",
      placement: "right",
      container: "body",
      delay: { show: touch ? 0 : 500, hide: 0 },
    });
  }

  private addGearMenu(controls: HTMLElement, menu: GearMenu): void {
    const modal = document.createElement("div");
    modal.classList.add("block-element", "block-modal");
    modal.hidden = true;

    const title = document.createElement("div");
    modal.appendChild(title);
    title.classList.add("block-modal-title");
    title.innerText = menu.title;

    const body = document.createElement("div");
    modal.appendChild(body);

    const closeMenu = () => {
      if (modal.hidden) return;
      menu.onClose?.();
      modal.hidden = true;
    };
    const gear = controlIcon("gear", "cornflowerblue", () => {
      if (modal.hidden) {
        menu.render(body);
        modal.hidden = false;
      } else {
        closeMenu();
      }
    });
    controls.append(gear, modal);

    document.addEventListener("click", (e) => {
      if (e.target !== gear && !modal.contains(e.target as Node)) {
        closeMenu();
      }
    }, { signal: this.deleted.signal });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeMenu();
      }
    }, { signal: this.deleted.signal });
  }

  // Skipped in touch mode, where the icons stay at their dimmed CSS color.
  private addHoverColors(envelope: HTMLElement): void {
    if (document.body.classList.contains("touch-mode")) return;
    const icons = envelope.getElementsByClassName("block-control") as HTMLCollectionOf<HTMLElement>;
    envelope.addEventListener("mouseenter", () => {
      [...icons].forEach(icon => icon.style.color = icon.getAttribute("hover-color") || "");
    });
    envelope.addEventListener("mouseleave", () => {
      [...icons].forEach(icon => icon.style.color = "transparent");
    });
  }

  // Every setting, in the order the URL lists them. Text must be encoded so that it
  // has no spaces or colons, which separate the settings in the URL.
  protected settings(): BlockSettings {
    return {};
  }

  // The settings a new block of this type copies.
  getOpts(): BlockOpts {
    const settings = this.settings();
    const opts: BlockOpts = {};
    for (const key of Object.keys(settings)) {
      opts[key] = String(settings[key]);
    }
    return opts;
  }

  // The settings as the URL holds them; parseBlockOpts() reads them back.
  queryString(): string {
    const opts = this.getOpts();
    return Object.keys(opts).map(key => `${key}:${opts[key]}`).join(" ");
  }
}
