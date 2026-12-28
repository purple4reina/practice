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
