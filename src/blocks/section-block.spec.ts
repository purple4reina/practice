import { describe, expect, test } from "vitest";
import BlockManager from "./index";
import QueryParams from "../query-params";
import { resetDom } from "../test-support/dom";
import { START, RECORD, STOP, DONE, metronomeParam, beatsParam } from "../test-support/scenario";

type Params = [string, string][];

const TAKE: Params = [START, metronomeParam(60), RECORD, beatsParam(2), STOP, DONE];

const inputs = () => [...document.querySelectorAll<HTMLInputElement>("#blocks .block-section input")];
const urlRewritten = () => new Promise(resolve => setTimeout(resolve, 0));

function load(params: Params): BlockManager {
  resetDom();
  const usp = new URLSearchParams();
  for (const [k, v] of params) usp.append(k, v);
  QueryParams.replace(usp);
  return new BlockManager();
}

describe("Section block", () => {
  test("is offered in the Add Block menu", () => {
    load(TAKE);
    document.querySelector<HTMLElement>('#add-block button[value="section"]')!.click();
    expect(inputs()).toHaveLength(1);
  });

  test.each(["Rehearsal [1]: slow, 50% & \"dolce\"", "<b>Größe</b> + 日本 🎵", ""])("keeps its text through the URL: %s", async (text) => {
    const manager = load(TAKE);
    manager.newBlock("section");
    await urlRewritten();  // input listeners are attached by a MutationObserver
    inputs()[0].value = text;
    inputs()[0].dispatchEvent(new Event("input", { bubbles: true }));

    const saved = [...QueryParams.getAll()];
    load(saved);
    expect(inputs().map(i => i.value)).toEqual([text]);
  });

  test("starts blank, even below another Section", () => {
    const manager = load(TAKE);
    manager.newBlock("section", { text: "Rehearsal%201" });
    manager.newBlock("section");
    expect(inputs().map(i => i.value)).toEqual(["Rehearsal 1", ""]);
  });

  test("is blank, but keeps its colors, when its text can't be decoded", () => {
    load([...TAKE, ["section", encodeURIComponent("text:50% border:green")]]);
    expect(inputs().map(i => i.value)).toEqual([""]);
    const envelope = document.querySelector<HTMLElement>("#blocks .block-section")!;
    expect(envelope.style.borderColor).toBe("rgb(2, 176, 37)");
  });

  describe("colors", () => {
    const envelopes = () => [...document.querySelectorAll<HTMLElement>("#blocks .block-section")];
    const colors = () => envelopes().map(e => [e.style.borderColor, e.style.backgroundColor]);
    const PURPLE_ON_WHITE = ["rgb(165, 93, 252)", "rgb(255, 255, 255)"];
    const GREEN_ON_BLUE = ["rgb(2, 176, 37)", "rgb(207, 226, 255)"];
    const pick = (kind: string, name: string) => {
      envelopes()[0].querySelector<HTMLElement>(`input[name$="-${kind}"][value="${name}"]`)!.click();
    };

    test("are purple on white by default, and for a color that doesn't exist", () => {
      load(TAKE).newBlock("section");
      expect(colors()).toEqual([PURPLE_ON_WHITE]);
      load([...TAKE, ["section", encodeURIComponent("text:A border:plaid background:toString")]]);
      expect(colors()).toEqual([PURPLE_ON_WHITE]);
    });

    test("line up in the menu: each border has a background of the same name", () => {
      load(TAKE).newBlock("section");
      envelopes()[0].querySelector<HTMLElement>(".bi-gear")!.click();
      const names = (kind: string) =>
        [...envelopes()[0].querySelectorAll<HTMLInputElement>(`input[name$="-${kind}"]`)].map(i => i.value);
      expect(names("border")).toEqual(names("background"));
    });

    test("come from the gear menu, stay in the URL, and are copied by a new Section", async () => {
      const manager = load(TAKE);
      manager.newBlock("section");
      await urlRewritten();
      envelopes()[0].querySelector<HTMLElement>(".bi-gear")!.click();
      pick("border", "green");
      pick("background", "blue");
      expect(envelopes()[0].querySelector<HTMLElement>(".block-modal")!.hidden).toBe(false);
      expect(colors()).toEqual([GREEN_ON_BLUE]);

      const saved = [...QueryParams.getAll()];
      load(saved).newBlock("section");
      expect(colors()).toEqual([GREEN_ON_BLUE, GREEN_ON_BLUE]);
    });
  });

  test("changes nothing about the clicks, wherever it is", () => {
    const plain = load(TAKE);
    const record = plain.recordClicks();
    const play = plain.playClicks();
    const section: [string, string] = ["section", encodeURIComponent("text:A")];
    const manager = load(TAKE.flatMap(param => [section, param]));
    expect(inputs()).toHaveLength(TAKE.length);
    expect(manager.recordClicks()).toEqual(record);
    expect(manager.playClicks()).toEqual(play);
  });

  test("typing a space doesn't reach the record/play shortcut", () => {
    load(TAKE).newBlock("section");
    let reached = 0;
    const listener = () => reached++;
    document.addEventListener("keydown", listener);
    inputs()[0].dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    document.removeEventListener("keydown", listener);
    expect(reached).toBe(0);
  });
});
