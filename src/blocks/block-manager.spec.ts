// Start and Stop appear exactly once. Start Recording and Stop Recording come in
// pairs between them. A URL (typed by hand, or restored from a save) can break
// these rules, so loading one repairs it.
import { afterEach, describe, expect, test } from "vitest";
import BlockManager from "./index";
import QueryParams from "../query-params";
import { resetDom } from "../test-support/dom";
import { START, RECORD, STOP, DONE, accelerandoParam, metronomeParam, beatsParam, patternParam, pauseParam } from "../test-support/scenario";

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

  test("loads both pairs, and keeps them in the URL", async () => {
    load([
      START, metronomeParam(60),
      RECORD, beatsParam(2), STOP,
      pauseParam(750),
      RECORD, beatsParam(3), STOP,
      DONE,
    ]);
    await urlRewritten();
    for (const type of ["record", "stop"]) {
      expect(countBlocks(type), type).toBe(2);
      expect(countInUrl(type), type).toBe(2);
    }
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

  test("with a block that can't be decoded gives it the default settings, and keeps the rest", () => {
    const beats = (params: Params) => load(params).recordClicks().length;
    const withDefaults = beats([START, metronomeParam(60), RECORD, ["beats", ""], STOP, DONE]);
    const malformed = beats([START, metronomeParam(60), RECORD, ["beats", "count:3%"], STOP, DONE]);
    expect(malformed).toBe(withDefaults);
    for (const t of [...ONCE, "metronome", "beats"]) expect(countBlocks(t), t).toBe(1);
  });

  test.each([
    { type: "metronome", value: "bpm:abc", want: "bpm:60" },
    { type: "metronome", value: "bpm:", want: "bpm:60" },
    { type: "metronome", value: "bpm:0", want: "bpm:5" },
    { type: "beats", value: "count:abc", want: "count:0" },
    { type: "measures", value: "count:abc", want: "count:0" },
    { type: "pause", value: "pause:abc", want: "pause:0" },
    { type: "duration", value: "seconds:abc", want: "seconds:0" },
    { type: "subdivision", value: "recordSubdivisions:abc playbackSubdivisions:abc", want: "recordSubdivisions:1 playbackSubdivisions:1" },
    { type: "pattern", value: "beats:abc start:abc pattern:1,2,2,2", want: "beats:4 start:1 pattern:1,2,2,2" },
    { type: "pattern", value: "beats:4 start:1 pattern:abc,9", want: "beats:4 start:1 pattern:2,2,2,2" },
    { type: "pattern", value: "beats:4 start:1 pattern:0,-1,3,4", want: "beats:4 start:1 pattern:0,2,3,2" },
    { type: "pattern", value: "beats:4 start:4 pattern:1,3", want: "beats:4 start:4 pattern:1,3,2,2" },
    { type: "pattern", value: "beats:2 start:1 pattern:1,0,3,2", want: "beats:2 start:1 pattern:1,0" },
  ])("with $type $value loads it as $want", async ({ type, value, want }) => {
    load([START, RECORD, [type, value], STOP, DONE]);
    await urlRewritten();
    expect(decodeURIComponent(QueryParams.get(type)!)).toBe(want);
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

  test("copies the curve of an Accelerando", () => {
    load([START, accelerandoParam("cosine"), RECORD, STOP, DONE]);
    insert(blockEls()[1], "below", "accelerando");
    const curves = [...document.querySelectorAll("#blocks .accel-kind .dropdown-toggle")];
    expect(curves.map(c => c.textContent)).toEqual(["Cosine", "Cosine"]);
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

describe("adding a Start / Stop Recording pair", () => {
  const blockEls = () => [...document.querySelectorAll<HTMLElement>("#blocks > .block-element")];
  const order = () => blockEls().map(el => [...el.classList].find(c => /^block-(?!element)/.test(c))!.slice(6));
  const urlOrder = () => [...QueryParams.getAll()].map(([key]) => key);

  test.each([
    ["Add Block puts it above Stop", () => document.getElementById("add-block")!,
      "start metronome record beats stop record stop done", [5, 6]],
    ["a + inside a pair splits it", () => blockEls()[3].querySelector(".insert-above")!,
      "start metronome record stop record beats stop done", [3, 4]],
    ["a + outside a pair adds a new part", () => blockEls()[1].querySelector(".insert-above")!,
      "start record stop metronome record beats stop done", [1, 2]],
  ])("%s", async (_name, menu, expected, added) => {
    load(TAKE);
    menu().querySelector<HTMLElement>('button[value="recording"]')!.click();
    expect(order().join(" ")).toBe(expected);
    expect(blockEls().flatMap((el, i) => el.classList.contains("border-primary") ? [i] : [])).toEqual(added);
    for (const i of added) expect(blockEls()[i].querySelector(".bi-chevron-up, .bi-chevron-down")).toBeNull();
    await urlRewritten();
    expect(urlOrder().join(" ")).toBe(expected);
  });
});

describe("deleting a Start / Stop Recording pair", () => {
  const blockEls = () => [...document.querySelectorAll<HTMLElement>("#blocks > .block-element")];
  const order = () => blockEls().map(el => [...el.classList].find(c => /^block-(?!element)/.test(c))!.slice(6)).join(" ");
  const urlOrder = () => [...QueryParams.getAll()].map(([key]) => key).join(" ");
  const recordingEls = () => blockEls().filter(el => el.matches(".block-record, .block-stop"));
  const trashCans = () => recordingEls().map(el => el.querySelector<HTMLElement>(".bi-trash")!);
  const marks = () => trashCans().map(icon =>
    icon.classList.contains("trash-partner") ? "partner" : icon.classList.contains("trash-picked") ? "picked" : "");
  const TWO: Params = [START, metronomeParam(60), RECORD, beatsParam(2), STOP, pauseParam(750), RECORD, ["measures", ""], STOP, DONE];
  const THREE: Params = [...TWO.slice(0, -1), RECORD, STOP, DONE];

  // Every test's BlockManager still listens to the document, so leave nothing picked.
  afterEach(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });

  test("the trash cans show only while there is more than one pair", () => {
    const shown = () => trashCans().map(icon => icon.style.display != "none");
    load(TAKE);
    expect(shown()).toEqual([false, false]);
    document.querySelector<HTMLElement>('#add-block button[value="recording"]')!.click();
    expect(shown()).toEqual([true, true, true, true]);
    trashCans()[0].click();
    trashCans()[1].click();
    expect(shown()).toEqual([false, false]);
  });

  test("the first click only marks the possible partners", () => {
    load(TWO);
    const before = order();
    trashCans()[1].click();
    expect(marks()).toEqual(["partner", "picked", "partner", ""]);
    expect(order()).toBe(before);
  });

  test.each([
    ["the next Start joins the parts", 1, 2, "start metronome record beats pause measures stop done"],
    ["the Start before it deletes the first part", 1, 0, "start metronome beats pause record measures stop done"],
    ["from the last Stop, its Start deletes the last part", 3, 2, "start metronome record beats stop pause measures done"],
  ])("then clicking %s", async (_name, first, second, expected) => {
    load(TWO);
    trashCans()[first].click();
    trashCans()[second].click();
    expect(order()).toBe(expected);
    expect(marks()).toEqual(["", ""]);
    await urlRewritten();
    expect(urlOrder()).toBe(expected);
  });

  test("gives clicks for the blocks that are left", () => {
    const manager = load(TWO);
    trashCans()[1].click();
    trashCans()[0].click();
    expect(manager.recordClicks()).toEqual(
      load([START, metronomeParam(60), beatsParam(2), pauseParam(750), RECORD, ["measures", ""], STOP, DONE]).recordClicks());
  });

  test.each<[string, () => void]>([
    ["the same trash can again", () => trashCans()[1].click()],
    ["Escape", () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))],
    ["a click on the page", () => document.body.click()],
    ["a recording block that can't be its partner", () => trashCans()[4].click()],
  ])("is canceled by %s", (_name, cancel) => {
    load(THREE);
    const before = order();
    trashCans()[1].click();
    expect(marks()).toContain("picked");
    cancel();
    expect(marks()).toEqual(["", "", "", "", "", ""]);
    expect(order()).toBe(before);
  });

  test("is canceled by another block's chevron, which still moves the block", async () => {
    load(TWO);
    trashCans()[1].click();
    blockEls()[5].querySelector<HTMLElement>(".bi-chevron-down")!.click();
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(marks()).toEqual(["", "", "", ""]);
    expect(order()).toBe("start metronome record beats stop record pause measures stop done");
  });

  test("the last pair can't be deleted", () => {
    load(TAKE);
    const before = order();
    trashCans()[0].click();
    trashCans()[1].click();
    expect(order()).toBe(before);
  });
});

// A move waits 100 ms before it changes the list, so the list can change meanwhile.
describe("clicking again before a move finishes", () => {
  const blockEls = () => [...document.querySelectorAll<HTMLElement>("#blocks > .block-element")];
  const click = (el: HTMLElement, icon: string) => el.querySelector<HTMLElement>(`.bi-${icon}`)!.click();
  const moved = () => new Promise(resolve => setTimeout(resolve, 150));
  const listIds = (manager: BlockManager) => (manager as any).blocks.map((b: { id: string }) => b.id);

  // Clicks the icons on the blocks at the given positions, all at once. Then checks
  // that the page and the list both hold the original blocks in the expected order.
  async function check(clicks: [number, string][], expected: number[]) {
    const manager = load([START, metronomeParam(60), RECORD, beatsParam(2), pauseParam(750), STOP, DONE]);
    const els = blockEls();
    for (const [i, icon] of clicks) click(els[i], icon);
    await moved();
    const ids = expected.map(i => els[i].id);
    expect(blockEls().map(el => el.id), "page").toEqual(ids);
    expect(listIds(manager), "list").toEqual(ids);
  }

  test("up twice moves the block two places", () =>
    check([[4, "chevron-up"], [4, "chevron-up"]], [0, 1, 4, 2, 3, 5, 6]));

  test("up twice from second place stops at the top", () =>
    check([[1, "chevron-up"], [1, "chevron-up"]], [1, 0, 2, 3, 4, 5, 6]));

  test("down twice moves the block two places", () =>
    check([[1, "chevron-down"], [1, "chevron-down"]], [0, 2, 3, 1, 4, 5, 6]));

  test("down three times from third-to-last place stops at the bottom", () =>
    check([[4, "chevron-down"], [4, "chevron-down"], [4, "chevron-down"]], [0, 1, 2, 3, 5, 6, 4]));

  test("up on two different blocks moves both", () =>
    check([[3, "chevron-up"], [4, "chevron-up"]], [0, 1, 3, 4, 2, 5, 6]));

  test.each(["chevron-up", "chevron-down"])("%s then delete removes only that block", (icon) =>
    check([[3, icon], [3, "trash"]], [0, 1, 2, 4, 5, 6]));
});

// Some listeners are on elements that outlive the block: the document and the
// Recording Speed slider.
describe("listeners outside the block", () => {
  const add = (type: string) => {
    load(TAKE).newBlock(type);
    return [...document.querySelectorAll<HTMLElement>(`#blocks .block-${type}`)].pop()!;
  };
  const click = (el: HTMLElement, icon: string) => el.querySelector<HTMLElement>(`.bi-${icon}`)!.click();
  const closers: [string, () => void][] = [
    ["an outside click", () => document.body.click()],
    ["Escape", () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))],
  ];

  describe.each(["midi", "section"])("%s gear menu", (type) => {
    test.each(closers)("closes on %s", (_, close) => {
      const el = add(type);
      const menu = el.querySelector<HTMLElement>(".block-modal")!;
      click(el, "gear");
      expect(menu.hidden).toBe(false);
      close();
      expect(menu.hidden).toBe(true);
    });

    test.each(closers)("ignores %s once the block is deleted", (_, close) => {
      const el = add(type);
      const menu = el.querySelector<HTMLElement>(".block-modal")!;
      click(el, "trash");
      menu.hidden = false;  // a listener that still runs would hide it
      close();
      expect(menu.hidden).toBe(false);
    });
  });

  test("Recording Speed updates a Metronome's label until the block is deleted", () => {
    const el = add("metronome");
    const label = el.querySelector<HTMLElement>("[id$='-bpm-label']")!;
    const slider = document.getElementById("rec-speed") as HTMLInputElement;
    const setSpeed = (percent: string) => {
      slider.value = percent;
      slider.dispatchEvent(new Event("input"));
    };
    setSpeed("50");
    expect(label.innerText).toBe("BPM (30):");
    click(el, "trash");
    setSpeed("100");
    expect(label.innerText).toBe("BPM (30):");
  });

  test("a Metronome added while Recording Speed is reduced shows the recording tempo", () => {
    const manager = load(TAKE);
    (document.getElementById("rec-speed") as HTMLInputElement).value = "50";
    manager.newBlock("metronome");
    const labels = document.querySelectorAll<HTMLElement>("#blocks [id$='-bpm-label']");
    expect(labels[labels.length - 1].innerText).toBe("BPM (30):");
  });
});

describe("a Beat Pattern's start beat", () => {
  const loadPattern = (beats: number, start: number, levels: number[] = Array(beats).fill(2)) => {
    const manager = load([START, patternParam(beats, start, levels), RECORD, STOP, DONE]);
    const block = manager["blocks"].find(b => b.type === "pattern")!;
    return {
      // The labelled beat, which must be the only one and the one playback uses.
      start: () => {
        const labels = [...document.querySelectorAll<HTMLElement>("#blocks .start-beat")].map(el => el.innerText);
        expect(labels.filter(text => text === "start")).toHaveLength(1);
        const beat = labels.indexOf("start") + 1;
        expect(block.getOpts().start).toBe(String(beat));
        return beat;
      },
      press: (button: string) =>
        document.querySelector<HTMLElement>(`#blocks [id$="-${button}"]`)!.click(),
    };
  };

  test("moves to the last beat when its own is removed, and stays there when beats are added", () => {
    const { start, press } = loadPattern(6, 6);
    const pressAndRead = (button: string) => { press(button); return start(); };
    expect(start()).toBe(6);
    expect(Array.from({ length: 5 }, () => pressAndRead("beats-minus"))).toEqual([5, 4, 3, 2, 1]);
    expect(Array.from({ length: 6 }, () => pressAndRead("beats-plus"))).toEqual([1, 1, 1, 1, 1, 1]);
  });

  test("can't be moved past the last beat", () => {
    const { start, press } = loadPattern(3, 3);
    press("start-plus");
    expect(start()).toBe(3);
    press("beats-plus");
    expect(start()).toBe(3);
  });

  test("is labelled when the URL has fewer levels than beats", () => {
    expect(loadPattern(4, 4, [1, 2]).start()).toBe(4);
  });

  // Older URLs can hold one, and it has always played wrapped around.
  test("past the last beat in a URL, wraps around", () => {
    expect(loadPattern(4, 6).start()).toBe(2);
  });
});

// The −/+ controls hold whole numbers, as when one is typed in.
test.each([
  ["beats", "count:2.5", "count:2"],
  ["measures", "count:2.5", "count:2"],
  ["duration", "seconds:2.5", "seconds:2"],
  ["pause", "pause:2.5", "pause:2"],
  ["metronome", "bpm:92.5", "bpm:92"],
  ["pattern", "beats:3.5 start:2.5 pattern:1,2,2", "beats:3 start:2 pattern:1,2,2"],
  ["subdivision", "recordSubdivisions:2.5 playbackSubdivisions:3.5", "recordSubdivisions:2 playbackSubdivisions:3"],
])("%s drops the fraction from a number in the URL", (type, query, expected) => {
  resetDom();
  QueryParams.replace(new URLSearchParams([["record", ""], [type, encodeURIComponent(query)]]));
  const manager = new BlockManager();
  const block = manager["blocks"].find(b => b.type === type)!;
  expect(block.queryString()).toBe(expected);
});

describe("block types", () => {
  test("every type in a URL makes a block of that type", () => {
    const types = [
      "start", "metronome", "pattern", "subdivision", "section", "beats", "measures", "duration",
      "record", "pause", "clicks", "accelerando", "midi", "stop", "done",
    ];
    const manager = load(types.map(type => [type, ""]));
    expect(manager["blocks"].map(b => b.type)).toEqual(types);
    for (const type of types) expect(countBlocks(type), type).toBe(1);
  });

  // "constructor" is a key every plain object has, so a careless lookup finds it.
  test.each(["bogus", "constructor", ""])("the unknown type %j makes no block and stays in the URL", async (type) => {
    const manager = load([...TAKE, [type, "x"]]);
    const before = [...manager["blocks"]];
    manager.newBlock(type);
    expect(manager["blocks"]).toEqual(before);
    expect(document.querySelectorAll("#blocks > .block-element")).toHaveLength(TAKE.length);
    await urlRewritten();
    expect(countInUrl(type)).toBe(1);
  });
});
