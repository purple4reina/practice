import { expect, test, beforeEach, vi } from "vitest";
import { initModes, isBasicMode } from "./mode";
import QueryParams from "./query-params";
import { resetDom } from "./test-support/dom";

beforeEach(() => {
  resetDom();
  QueryParams.replace(new URLSearchParams());
});

function choose(mode: string) {
  const select = document.getElementById("mode") as HTMLSelectElement;
  select.value = mode;
  select.dispatchEvent(new Event("change"));
}

test("opens in Scientific by default", () => {
  initModes(vi.fn());
  expect(isBasicMode()).toBe(false);
  expect(document.querySelector("h1")!.textContent).toBe("Practice Recorder");
});

test("the iOS build uses the App Store name", async () => {
  vi.stubEnv("MODE", "ios");
  vi.resetModules();
  try {
    (await import("./mode")).initModes(vi.fn());
    expect(document.querySelector("h1")!.textContent).toBe("Practice to Perfection");
    expect(document.title).toBe("Practice to Perfection");
  } finally {
    vi.unstubAllEnvs();
  }
});

test("opens in Basic from the URL, without reporting a switch", () => {
  QueryParams.set("mode", "basic");
  const onChange = vi.fn();
  initModes(onChange);
  expect(isBasicMode()).toBe(true);
  expect((document.getElementById("mode") as HTMLSelectElement).value).toBe("basic");
  expect(document.querySelector("h1")!.textContent).toBe("Practice Metronome");
  expect(document.title).toBe("Practice Metronome");
  expect(onChange).not.toHaveBeenCalled();
});

test("switching updates the page and the URL, and reports the new mode", () => {
  const onChange = vi.fn();
  initModes(onChange);
  choose("basic");
  expect(isBasicMode()).toBe(true);
  expect(QueryParams.get("mode")).toBe("basic");
  choose("scientific");
  expect(isBasicMode()).toBe(false);
  expect(document.title).toBe("Practice Recorder");
  expect(onChange.mock.calls).toEqual([["basic"], ["scientific"]]);
});

test("with only the tuner on, Basic is titled Practice Tuner", () => {
  initModes(vi.fn());
  const title = () => [document.title, document.querySelector("h1")!.textContent];
  const toggle = (id: string) => document.getElementById(id)!.click();
  choose("basic");
  toggle("basic-tuner-enabled");
  expect(title()).toEqual(["Practice Metronome", "Practice Metronome"]);
  toggle("basic-metronome-enabled");
  expect(title()).toEqual(["Practice Tuner", "Practice Tuner"]);
  choose("scientific");
  expect(title()).toEqual(["Practice Recorder", "Practice Recorder"]);
  choose("basic");
  expect(title()).toEqual(["Practice Tuner", "Practice Tuner"]);
  toggle("basic-tuner-enabled");
  expect(title()).toEqual(["Practice Metronome", "Practice Metronome"]);
});

test("Basic's menu has only its own items, with the mode first", () => {
  const visible = (el: Element) => !el.closest(".scientific-only");
  const menu = document.getElementById("offcanvasRight")!;
  expect([...menu.querySelectorAll("h6")].filter(visible).map(e => e.textContent))
    .toEqual(["General", "Metronome", "Tuner", "Tools"]);
  expect([...menu.querySelectorAll(".offcanvas-body :is(input, select, button, a)")].filter(visible).map(e => e.id))
    .toEqual(["mode", "basic-metronome-enabled", "rec-click-flash", "rec-silencing-minus", "rec-silencing", "rec-silencing-plus",
      "basic-tuner-enabled", "basic-tuner-type",
      "tapper", "drone", "drone-pitch", "drone-octave"]);
});
