import { describe, expect, test } from "vitest";
import BlockManager from "./index";
import QueryParams from "../query-params";
import { resetDom } from "../test-support/dom";
import {
  START, RECORD, STOP, DONE,
  accelerandoParam, beatsParam, customClicksParam, metronomeParam, patternParam, subdivisionParam,
} from "../test-support/scenario";
import { decodeClicksText } from "./custom-clicks";

type Params = [string, string][];

function load(params: Params): BlockManager {
  resetDom();
  const usp = new URLSearchParams();
  for (const [k, v] of params) usp.append(k, v);
  QueryParams.replace(usp);
  return new BlockManager();
}

// BlockManager rewrites the URL from a MutationObserver, which runs after the current task.
const urlRewritten = () => new Promise(resolve => setTimeout(resolve, 0));

// "level:delay" of every played click, without the 350 ms closing downbeat.
const played = (m: BlockManager) => m.playClicks().slice(0, -1).map(c => `${c.level}:${c.delay}`);
const levels = (m: BlockManager) => m.playClicks().slice(0, -1).map(c => c.level);

const PATTERN_1323 = patternParam(4, 1, [1, 3, 2, 3]);

describe("Custom Clicks", () => {
  test("spec example: pattern 1,2,3, 60 bpm, Beats 4, Custom Clicks, Beats 4", () => {
    const m = load([START, patternParam(3, 1, [1, 2, 3]), metronomeParam(60), RECORD,
      beatsParam(4), customClicksParam("100,100,200,300,50,50"), beatsParam(4), STOP, DONE]);
    expect(m.playClicks().map(c => `${c.level}:${c.delay}`)).toEqual([
      "1:1000", "2:1000", "3:1000", "1:1000",
      "2:100", "3:100", "1:200", "2:300", "3:50", "1:50",
      "2:1000", "3:1000", "1:1000", "2:1000",
      "3:350",
    ]);
  });

  test("lazy: follows the pattern after a count-in", () => {
    const m = load([START, PATTERN_1323, metronomeParam(60), beatsParam(4), RECORD,
      customClicksParam("100 100 200 300 50 50"), STOP, DONE]);
    expect(levels(m)).toEqual([1, 3, 2, 3, 1, 3]);
  });

  test("a written 0 silences the rest of the block", () => {
    const m = load([START, PATTERN_1323, metronomeParam(60), beatsParam(4), RECORD,
      customClicksParam("0:100 100 200 300 50 50"), STOP, DONE]);
    expect(levels(m)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  test("written levels carry and don't advance the pattern", () => {
    const m = load([START, PATTERN_1323, metronomeParam(60), RECORD,
      customClicksParam("1:520 2:498 510"), beatsParam(2), STOP, DONE]);
    expect(levels(m)).toEqual([1, 2, 2, 1, 3]);
  });

  test("a second Custom Clicks does not inherit from the first", () => {
    const m = load([START, PATTERN_1323, RECORD,
      customClicksParam("2:100"), customClicksParam("100"), STOP, DONE]);
    expect(levels(m)).toEqual([2, 1]);
  });

  test("no Set Pattern: level-free entries are red", () => {
    const m = load([START, RECORD, customClicksParam("100 200"), STOP, DONE]);
    expect(played(m)).toEqual(["1:100", "1:200"]);
  });

  test("subdivision does not change the values", () => {
    const m = load([START, metronomeParam(60), subdivisionParam(4, 4), RECORD,
      customClicksParam("100 200"), STOP, DONE]);
    expect(played(m)).toEqual(["1:100", "1:200"]);
  });

  test("accelerando retimes custom clicks like Beats", () => {
    const delays = (x: [string, string]) =>
      load([START, metronomeParam(60), RECORD, accelerandoParam("linear"), x, metronomeParam(120), STOP, DONE])
        .playClicks().slice(0, -1).map(c => c.delay);
    const custom = delays(customClicksParam("1000 1000 1000 1000"));
    expect(custom).toHaveLength(4);
    expect(custom[3]).toBeLessThan(custom[0]);
    expect(custom).toEqual(delays(beatsParam(4)));
  });

  test("level 0 stays silent in playback", () => {
    const m = load([START, RECORD, customClicksParam("0:100 2:100"), STOP, DONE]);
    expect(levels(m)).toEqual([0, 2]);
  });

  test("invalid text gives no clicks and does not throw", () => {
    const m = load([START, RECORD, customClicksParam("abc"), STOP, DONE]);
    expect(m.playClicks()).toHaveLength(1);  // only the closing downbeat
  });

  test("recordClicks includes custom clicks too", () => {
    const m = load([START, RECORD, customClicksParam("100 200"), STOP, DONE]);
    expect(m.recordClicks().slice(0, -1).map(c => c.delay)).toEqual([100, 200]);
  });

  test("URL round-trip keeps the typed text", async () => {
    load([START, RECORD, customClicksParam("1: 520, 2:498 510"), STOP, DONE]);
    await urlRewritten();
    const param = [...QueryParams.getAll()].find(([k]) => k === "clicks")![1];
    const text = decodeURIComponent(param).replace(/^text:/, "");
    expect(decodeClicksText(text)).toBe("1: 520, 2:498 510");
    const input = document.querySelector("#blocks .block-clicks input") as HTMLInputElement;
    expect(input.value).toBe("1: 520, 2:498 510");
  });

  test("an info icon next to the title explains the block", () => {
    load([START, RECORD, customClicksParam("100"), STOP, DONE]);
    const block = document.querySelector("#blocks .block-clicks") as HTMLElement;
    expect(block.classList.contains("info-row")).toBe(true);
    const icon = block.querySelector(".block-title .info-icon.bi-info-circle") as HTMLElement;
    expect(icon.getAttribute("title")).toMatch(/gaps in ms/);
  });

  test("blockStartMs: after a count-in recorded at 60 bpm", () => {
    const m = load([START, metronomeParam(60), RECORD, beatsParam(4), customClicksParam("100"), STOP, DONE]);
    const block = m.blocksOfType("clicks")[0];
    expect(m.blockStartMs(block)).toBe(4000);
  });

  test("blockStartMs: first after Start Recording", () => {
    const m = load([START, metronomeParam(60), beatsParam(4), RECORD, customClicksParam("100"), STOP, DONE]);
    expect(m.blockStartMs(m.blocksOfType("clicks")[0])).toBe(0);
  });

  test("the add-mode icon asks the manager to toggle add mode", () => {
    const m = load([START, RECORD, customClicksParam(""), STOP, DONE]);
    const asked: unknown[] = [];
    m.onAddClicksToggle = b => asked.push(b);
    (document.querySelector("#blocks .block-clicks .bi-crosshair") as HTMLElement).click();
    expect(asked).toEqual(m.blocksOfType("clicks"));
  });

  test("addClickAt updates the text and the URL", async () => {
    const m = load([START, RECORD, customClicksParam("1:500"), STOP, DONE]);
    const block = m.blocksOfType("clicks")[0] as any;
    await urlRewritten();
    block.addClickAt(800);
    const input = document.querySelector("#blocks .block-clicks input") as HTMLInputElement;
    expect(input.value).toBe("1:500 300");
    const param = [...QueryParams.getAll()].find(([k]) => k === "clicks")![1];
    expect(decodeClicksText(decodeURIComponent(param).replace(/^text:/, ""))).toBe("1:500 300");
  });
});

