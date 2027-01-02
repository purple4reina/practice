import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addTooltip, createModal, hideSideMenu, setTooltipText, showNotice } from "./bootstrap";

let el: HTMLElement;
let made: { el: Element; options: any; show: any; dispose: any }[];

beforeEach(() => {
  el = document.createElement("i");
  made = [];
  vi.stubGlobal("bootstrap", {
    Tooltip: class {
      show = vi.fn();
      dispose = vi.fn();
      constructor(public el: Element, public options: any) { made.push(this); }
      static getInstance = () => null;
    },
  });
});

afterEach(() => {
  document.body.classList.remove("touch-mode");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("addTooltip", () => {
  it("opens on hover or focus, after the delay", () => {
    addTooltip(el, 500);
    expect(made[0].el).toBe(el);
    expect(made[0].options).toEqual({
      trigger: "hover focus", placement: "right", container: "body", delay: { show: 500, hide: 0 },
    });
  });

  it("opens on a tap in touch mode, without a delay", () => {
    document.body.classList.add("touch-mode");
    addTooltip(el, 500);
    expect(made[0].options).toMatchObject({ trigger: "click", delay: { show: 0, hide: 0 } });
  });
});

describe("setTooltipText", () => {
  it("changes the text of the element's tooltip", () => {
    const setContent = vi.fn();
    vi.stubGlobal("bootstrap", { Tooltip: { getInstance: () => ({ setContent }) } });
    setTooltipText(el, "Synced");
    expect(setContent).toHaveBeenCalledWith({ ".tooltip-inner": "Synced" });
    expect(el.hasAttribute("title")).toBe(false);
  });

  it("sets the title of an element that has no tooltip", () => {
    setTooltipText(el, "Synced");
    expect(el.getAttribute("title")).toBe("Synced");
  });
});

describe("showNotice", () => {
  it("shows the message, then removes it", () => {
    vi.useFakeTimers();
    showNotice(el, "Record something first");
    expect(made[0].options).toEqual({ title: "Record something first", trigger: "manual", placement: "left" });
    expect(made[0].show).toHaveBeenCalledTimes(1);
    expect(made[0].dispose).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2500);
    expect(made[0].dispose).toHaveBeenCalledTimes(1);
  });
});

describe("hideSideMenu", () => {
  it("hides the menu if it has been opened", () => {
    const hide = vi.fn();
    vi.stubGlobal("bootstrap", { Offcanvas: { getInstance: () => ({ hide }) } });
    hideSideMenu(el);
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it("does nothing if the menu was never opened", () => {
    vi.stubGlobal("bootstrap", { Offcanvas: { getInstance: () => null } });
    expect(() => hideSideMenu(el)).not.toThrow();
  });
});

describe("without Bootstrap", () => {
  beforeEach(() => { vi.stubGlobal("bootstrap", undefined); });

  it("leaves out tooltips, notices and the side menu", () => {
    addTooltip(el);
    showNotice(el, "message");
    hideSideMenu(el);
    setTooltipText(el, "Synced");
    expect(el.getAttribute("title")).toBe("Synced");
  });

  // YouTube capture relies on this to keep its button hidden.
  it("throws when a modal is needed", () => {
    expect(() => createModal(el)).toThrow("Bootstrap is missing");
  });
});
