// Start, Start Recording, Stop Recording and Stop appear exactly once. The Add
// Block menu doesn't offer them and they can't be removed, but a URL (typed by
// hand, or restored from a save) can list one of them more than once.
import { describe, expect, test } from "vitest";
import BlockManager from "./index";
import QueryParams from "../query-params";
import { resetDom } from "../test-support/dom";
import { START, RECORD, STOP, DONE, metronomeParam, beatsParam, pauseParam } from "../test-support/scenario";

type Params = [string, string][];

// Code type names: "start" = Start, "record" = Start Recording,
// "stop" = Stop Recording, "done" = Stop.
const ONCE = ["start", "record", "stop", "done"];

const countBlocks = (type: string) => document.querySelectorAll(`#blocks .block-${type}`).length;
const countInUrl = (type: string) => [...QueryParams.getAll()].filter(([key]) => key === type).length;

function load(params: Params): BlockManager {
  resetDom();
  const usp = new URLSearchParams();
  for (const [k, v] of params) usp.append(k, v);
  QueryParams.replace(usp);
  return new BlockManager();
}

// BlockManager rewrites the URL from a MutationObserver, which runs after the
// current task.
const urlRewritten = () => new Promise(resolve => setTimeout(resolve, 0));

const TAKE: Params = [START, metronomeParam(60), RECORD, beatsParam(2), STOP, DONE];

describe("loading a URL", () => {
  test.each(ONCE)("that lists %s twice creates it once", (type) => {
    load([...TAKE, [type, ""]]);
    for (const t of ONCE) expect(countBlocks(t), t).toBe(1);
  });

  test("that lists all four twice creates each once", () => {
    load([...TAKE, ...TAKE]);
    for (const t of ONCE) expect(countBlocks(t), t).toBe(1);
  });

  test("keeps the first one: only the beats between the first Start Recording and Stop Recording are recorded", () => {
    const manager = load([
      START, metronomeParam(60),
      RECORD, beatsParam(2), STOP,
      pauseParam(750),
      RECORD, beatsParam(3), STOP,
      DONE,
    ]);
    // 2 recorded beats + the closing downbeat
    expect(manager.playClicks()).toHaveLength(3);
  });

  test("rewrites the URL without the duplicates, so a save made from it has none", async () => {
    load([...TAKE, ...TAKE]);
    await urlRewritten();
    for (const t of ONCE) expect(countInUrl(t), t).toBe(1);
  });

  test("that lists none of them still gets one of each", () => {
    // A URL is only read when it has a Start Recording; the rest are filled in.
    load([metronomeParam(60), RECORD, beatsParam(2)]);
    for (const t of ONCE) expect(countBlocks(t), t).toBe(1);
  });
});

describe("with no URL", () => {
  test("the default take has one of each", () => {
    load([]);
    for (const t of ONCE) expect(countBlocks(t), t).toBe(1);
  });
});

describe("newBlock()", () => {
  test.each(ONCE)("refuses a second %s", (type) => {
    const manager = load(TAKE);
    manager.newBlock(type);
    expect(countBlocks(type)).toBe(1);
  });

  test("still adds any number of other blocks", () => {
    const manager = load(TAKE);
    manager.newBlock("beats");
    manager.newBlock("beats");
    expect(countBlocks("beats")).toBe(3);
  });
});

describe("onBlocksChanged", () => {
  test("fires when a block's input changes", async () => {
    const manager = load(TAKE);
    await urlRewritten();  // input listeners are attached by a MutationObserver
    let calls = 0;
    manager.onBlocksChanged = () => calls++;
    document.querySelector("#blocks .block-beats input")!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(calls).toBe(1);
  });

  test("fires when a block is added", async () => {
    const manager = load(TAKE);
    let calls = 0;
    manager.onBlocksChanged = () => calls++;
    manager.newBlock("beats");
    await urlRewritten();
    expect(calls).toBeGreaterThan(0);
  });
});

describe("inserting with a +", () => {
  const blockEls = () => [...document.querySelectorAll<HTMLElement>("#blocks > .block-element")];
  const order = () => blockEls().map(el => [...el.classList].find(c => /^block-(?!element)/.test(c))!.slice(6));
  const urlOrder = () => [...QueryParams.getAll()].map(([key]) => key);
  const insert = (el: HTMLElement, where: "above" | "below", type: string, side = "left") =>
    el.querySelector<HTMLElement>(`.insert-${where}.insert-${side} button[value="${type}"]`)!.click();
  const bpm = (el: HTMLElement) => el.querySelector<HTMLInputElement>("input")!.value;

  test.each(["left", "right"])("puts the block below or above, from the %s", async (side) => {
    load(TAKE);
    insert(blockEls()[1], "below", "pause", side);
    insert(blockEls()[1], "above", "measures", side);
    const expected = ["start", "measures", "metronome", "pause", "record", "beats", "stop", "done"];
    expect(order()).toEqual(expected);
    await urlRewritten();
    expect(urlOrder()).toEqual(expected);
  });

  test("works above the first block and below the last", async () => {
    load(TAKE);
    insert(blockEls()[0], "above", "pause");
    insert(blockEls().at(-1)!, "below", "measures");
    const expected = ["pause", "start", "metronome", "record", "beats", "stop", "done", "measures"];
    expect(order()).toEqual(expected);
    await urlRewritten();
    expect(urlOrder()).toEqual(expected);
  });

  test("follows a block that was moved, and one whose neighbor was deleted", async () => {
    load(TAKE);
    const beats = blockEls()[3];
    beats.querySelector<HTMLElement>(".bi-chevron-up")!.click();
    await new Promise(resolve => setTimeout(resolve, 150));
    blockEls()[1].querySelector<HTMLElement>(".bi-trash")!.click();
    insert(beats, "below", "pause");
    const expected = ["start", "beats", "pause", "record", "stop", "done"];
    expect(order()).toEqual(expected);
    await urlRewritten();
    expect(urlOrder()).toEqual(expected);
  });

  test("copies the nearest block of its type above, else the nearest below, else the defaults", () => {
    load([START, metronomeParam(70), RECORD, metronomeParam(90), STOP, metronomeParam(110), DONE]);
    insert(blockEls()[2], "below", "metronome");
    expect(bpm(blockEls()[3])).toBe("70");
    insert(blockEls()[0], "above", "metronome");
    expect(bpm(blockEls()[0])).toBe("70");
    insert(blockEls()[0], "above", "pause");
    expect(bpm(blockEls()[0])).toBe("0");
  });

  test("offers the same blocks as Add Block", () => {
    load(TAKE);
    const values = (root: Element) => [...root.querySelectorAll("button")].map(b => b.value);
    const all = values(document.getElementById("add-block")!);
    const menus = [...document.querySelectorAll("#blocks .insert-point .dropdown-menu")];
    expect(menus).toHaveLength(TAKE.length * 4);
    for (const menu of menus) expect(values(menu)).toEqual(all);
  });
});
