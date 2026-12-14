// A media-player style time bar: a track with a red dot at the cursor. Click the
// bar to jump the dot, or drag it. `onInput` fires on every move of the dot;
// `onSeek` fires once, when the pointer is released.
export default class TimeBar {
  public onSeek: ((ms: number) => void) | null = null;
  public onInput: ((ms: number) => void) | null = null;

  private track: HTMLElement;
  private fill: HTMLElement;
  private dot: HTMLElement;
  private duration = 0;
  private position = 0;
  private dragging = false;
  private pointerId: number | null = null; // the pointer that owns the current drag

  constructor(private el: HTMLElement) {
    this.track = el.querySelector(".time-bar-track") as HTMLElement;
    this.fill = el.querySelector(".time-bar-fill") as HTMLElement;
    this.dot = el.querySelector(".time-bar-dot") as HTMLElement;
    el.addEventListener("pointerdown", this.onDown);
    this.render();
  }

  setDuration(ms: number): void {
    this.duration = Math.max(0, ms);
    this.el.hidden = this.duration === 0;
    this.position = Math.min(this.position, this.duration);
    this.render();
  }

  // Ignored while the user holds the dot, so playback can't snap it back.
  setPosition(ms: number): void {
    if (this.dragging) return;
    this.position = Math.max(0, Math.min(this.duration, ms));
    this.render();
  }

  getPosition(): number {
    return this.position;
  }

  isDragging(): boolean {
    return this.dragging;
  }

  private onDown = (e: PointerEvent): void => {
    // Primary button only: a context-menu click never gets its pointerup.
    if (this.duration === 0 || this.dragging || e.button !== 0 || e.ctrlKey) return;
    e.preventDefault();
    this.dragging = true;
    this.pointerId = e.pointerId;
    this.el.classList.add("dragging");
    this.moveTo(e.clientX);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onCancel);
  };

  private onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.moveTo(e.clientX);
  };

  private onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.moveTo(e.clientX);
    this.endDrag();
  };

  // A cancelled pointer's coordinates can be meaningless: keep the last real position.
  private onCancel = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.endDrag();
  };

  private endDrag(): void {
    this.dragging = false;
    this.pointerId = null;
    this.el.classList.remove("dragging");
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onCancel);
    this.onSeek?.(this.position);
  }

  private moveTo(clientX: number): void {
    const rect = this.track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const fraction = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    this.position = fraction * this.duration;
    this.render();
    this.onInput?.(this.position);
  }

  private render(): void {
    const pct = this.duration > 0 ? (this.position / this.duration) * 100 : 0;
    this.fill.style.width = `${pct}%`;
    this.dot.style.left = `${pct}%`;
  }
}
