import { describe, expect, test } from "vitest";
import BlockManager from "./index";
import QueryParams from "../query-params";
import { accelFunctions } from "./accel-functions";
import { resetDom } from "../test-support/dom";
import { curveSvg } from "./accel-curve";
import { START, RECORD, STOP, DONE, accelerandoParam, metronomeParam } from "../test-support/scenario";

const block = () => document.querySelector<HTMLElement>("#blocks .block-accelerando")!;
const toggle = () => block().querySelector<HTMLElement>(".dropdown-toggle")!;
const drawing = () => block().querySelector<HTMLElement>(".accel-drawing")!;
const items = () => [...block().querySelectorAll<HTMLButtonElement>(".accel-kind .dropdown-item")];
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function load(params: [string, string][]): BlockManager {
  resetDom();
  const usp = new URLSearchParams();
  for (const [k, v] of params) usp.append(k, v);
  QueryParams.replace(usp);
  return new BlockManager();
}

describe("Accelerando block", () => {
  test("offers every curve, each with its own drawing", () => {
    load([START, accelerandoParam("linear"), RECORD, STOP, DONE]);
    expect(items().map(i => i.value)).toEqual(Object.keys(accelFunctions));
    const drawings = items().map(i => i.querySelector("polyline:not(.diagonal)")!.getAttribute("points"));
    expect(new Set(drawings).size).toBe(drawings.length);
  });

  test("shows the chosen curve on the block, and keeps it in the URL", async () => {
    load([START, accelerandoParam("linear"), RECORD, STOP, DONE]);
    await settle();  // input listeners are attached by a MutationObserver
    const quadraticOut = items().find(i => i.value === "quadraticOut")!;
    quadraticOut.click();
    expect(toggle().textContent).toBe("Quadratic Out");
    expect(toggle().querySelector("svg")).toBeNull();
    expect(drawing().innerHTML).toBe(curveSvg("quadraticOut", 60, 120, 150, 90).replace(/\/>/g, "></polyline>"));
    expect(items().filter(i => i.classList.contains("active"))).toEqual([quadraticOut]);

    await settle();
    load([...QueryParams.getAll()]);
    expect(toggle().textContent).toBe("Quadratic Out");
  });

  test.each(["plaid", "toString"])("is linear for a curve that doesn't exist: %s", kind => {
    load([START, accelerandoParam(kind), RECORD, STOP, DONE]);
    expect(toggle().textContent).toBe("Linear");
  });

  describe("is drawn between the tempos of the Metronome blocks around it", () => {
    // What the nth Accelerando block shows, as [from, to].
    const expectDrawn = (n: number, from: number, to: number) => {
      const el = document.querySelectorAll<HTMLElement>("#blocks .block-accelerando")[n];
      const html = (e: Element) => e.querySelector("svg")!.outerHTML;
      const drawn = (kind: keyof typeof accelFunctions, width: number, height: number) => {
        const div = document.createElement("div");
        div.innerHTML = curveSvg(kind, from, to, width, height);
        return html(div);
      };
      expect(html(el.querySelector(".accel-drawing")!)).toBe(drawn("toss", 150, 90));
      expect(html(el.querySelector('.dropdown-item[value="circular"]')!)).toBe(drawn("circular", 36, 28));
    };
    const TOSS = accelerandoParam("toss");

    test("when loaded, one after another", async () => {
      load([START, RECORD, metronomeParam(120), TOSS, metronomeParam(50), TOSS, metronomeParam(90), STOP, DONE]);
      await settle();
      expectDrawn(0, 120, 50);
      expectDrawn(1, 50, 90);
    });

    test("when a tempo changes, and when a Metronome block is added", async () => {
      const manager = load([START, RECORD, metronomeParam(60), TOSS, STOP, DONE]);
      await settle();
      expectDrawn(0, 60, 120);  // the default: nothing closes it yet
      manager.newBlock("metronome", { bpm: "40" });
      await settle();
      expectDrawn(0, 60, 40);
      document.querySelector<HTMLElement>("#blocks .block-metronome [id$='-bpm-plus']")!.click();
      expectDrawn(0, 61, 40);
    });

    test.each([
      ["the tempos are equal", [metronomeParam(80), TOSS, metronomeParam(80)]],
      ["there is no tempo before it", [TOSS, metronomeParam(80)]],
      ["another Accelerando comes before the Metronome block", [metronomeParam(80), TOSS, TOSS, metronomeParam(200)]],
    ])("between the default tempos when %s", async (_name, blocks) => {
      load([START, RECORD, ...blocks, STOP, DONE]);
      await settle();
      expectDrawn(0, 60, 120);
    });

    test("stops redrawing once it is up to date", async () => {
      const manager = load([START, RECORD, metronomeParam(60), TOSS, metronomeParam(90), STOP, DONE]);
      await settle();
      let changes = 0;
      manager.onBlocksChanged = () => { changes++; };
      document.querySelector<HTMLElement>("#blocks .block-metronome [id$='-bpm-plus']")!.click();
      for (let i = 0; i < 5; i++) await settle();
      expect(changes).toBeLessThanOrEqual(2);
    });
  });
});
