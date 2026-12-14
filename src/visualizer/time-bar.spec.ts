import { expect, describe, test, beforeEach, vi } from "vitest";
import TimeBar from "./time-bar";
import { resetDom } from "../test-support/dom";

let el: HTMLElement;
let bar: TimeBar;
let onSeek: ReturnType<typeof vi.fn>;

function pointer(type: string, target: EventTarget, clientX: number) {
  target.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true }));
}

const dot = () => el.querySelector(".time-bar-dot") as HTMLElement;

beforeEach(() => {
  resetDom();
  el = document.getElementById("time-bar") as HTMLElement;
  const track = el.querySelector(".time-bar-track") as HTMLElement;
  track.getBoundingClientRect = () => ({ left: 100, width: 200 } as DOMRect);
  bar = new TimeBar(el);
  onSeek = vi.fn();
  bar.onSeek = onSeek;
});

describe("TimeBar", () => {
  test("hidden until a duration is set", () => {
    expect(el.hidden).toBe(true);
    bar.setDuration(10000);
    expect(el.hidden).toBe(false);
    bar.setDuration(0);
    expect(el.hidden).toBe(true);
  });

  test("setPosition clamps and places the dot", () => {
    bar.setDuration(10000);
    bar.setPosition(2500);
    expect(bar.getPosition()).toBe(2500);
    expect(dot().style.left).toBe("25%");
    bar.setPosition(-5);
    expect(bar.getPosition()).toBe(0);
    bar.setPosition(99999);
    expect(bar.getPosition()).toBe(10000);
  });

  test("click jumps and fires onSeek once", () => {
    bar.setDuration(10000);
    pointer("pointerdown", el, 250);
    pointer("pointerup", window, 250);
    expect(bar.getPosition()).toBe(7500);
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(7500);
  });

  test("drag moves the dot, then fires onSeek on release", () => {
    bar.setDuration(10000);
    pointer("pointerdown", el, 150);
    pointer("pointermove", window, 200);
    expect(bar.getPosition()).toBe(5000);
    expect(onSeek).not.toHaveBeenCalled();
    pointer("pointerup", window, 200);
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(5000);
  });

  test("setPosition is ignored while dragging", () => {
    bar.setDuration(10000);
    pointer("pointerdown", el, 150);
    expect(bar.isDragging()).toBe(true);
    bar.setPosition(9000);
    expect(bar.getPosition()).toBe(2500);
    pointer("pointerup", window, 150);
    expect(bar.isDragging()).toBe(false);
    bar.setPosition(9000);
    expect(bar.getPosition()).toBe(9000);
  });

  test("onInput fires on every move of the dot, onSeek only on release", () => {
    const onInput = vi.fn();
    bar.onInput = onInput;
    bar.setDuration(10000);
    pointer("pointerdown", el, 150);
    pointer("pointermove", window, 200);
    expect(onInput.mock.calls.map(c => c[0])).toEqual([2500, 5000]);
    pointer("pointerup", window, 200);
    expect(onSeek).toHaveBeenCalledTimes(1);
  });

  test("does nothing with no duration", () => {
    pointer("pointerdown", el, 150);
    pointer("pointerup", window, 150);
    expect(onSeek).not.toHaveBeenCalled();
  });
});
