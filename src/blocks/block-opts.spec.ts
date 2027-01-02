// Each block's settings reach a new block in two ways: through the URL, and by
// copying from another block of its type. Both must carry the same settings.
import { describe, expect, test } from "vitest";
import BlockManager from "./index";
import QueryParams from "../query-params";
import { parseBlockOpts } from "./block";
import { resetDom } from "../test-support/dom";

// The exact text that saved URLs hold, with no setting at its default.
const SAVED: [string, string][] = [
  ["start", ""],
  ["metronome", "bpm:92"],
  ["pattern", "beats:3 start:2 pattern:3,0,1"],
  ["subdivision", "recordSubdivisions:2 playbackSubdivisions:3"],
  ["section", "text:Slow%3A%2050%25%20%2B%20%C3%A9 border:green background:blue"],
  ["beats", "count:7"],
  ["measures", "count:5"],
  ["duration", "seconds:12"],
  ["record", ""],
  ["pause", "pause:750"],
  ["clicks", "text:2~500+300,+0~250.5"],
  ["accelerando", "kind:cosine"],
  ["midi", "timeSig:8 notation:c'4+d,+<e+g>8 recEnable:false playEnable:true transpose:Bb"],
  ["stop", ""],
  ["done", ""],
];
const ONE_EACH = ["start", "record", "stop", "done"];
const COPIED = SAVED.filter(([type]) => !ONE_EACH.includes(type));

function load(params: [string, string][]): BlockManager {
  resetDom();
  QueryParams.replace(new URLSearchParams(params.map(([type, text]) => [type, encodeURIComponent(text)])));
  return new BlockManager();
}

const urlRewritten = () => new Promise(resolve => setTimeout(resolve, 0));

test("the lists above cover every block in the Add Block menu", () => {
  load(SAVED);
  const menu = [...document.querySelectorAll<HTMLButtonElement>("#add-block button[value]")].map(b => b.value)
    .filter(value => value !== "recording");  // adds a pair of blocks, which have no settings
  expect(COPIED.map(([type]) => type).sort()).toEqual(menu.sort());
});

test("every block type keeps its settings, and its text in the URL", async () => {
  load(SAVED);
  await urlRewritten();
  const urlBlocks = () => [...QueryParams.getAll()]
    .filter(([key]) => SAVED.some(([type]) => type === key))
    .map(([key, value]) => [key, decodeURIComponent(value)]);
  expect(urlBlocks()).toEqual(SAVED);
});

describe.each(COPIED)("a %s block", (type, text) => {
  test("is copied with its settings", () => {
    const manager = load([["record", ""], [type, text]]);
    manager.newBlock(type);
    const copy = manager.blocksOfType(type)[1];
    // A new Section starts without a name.
    expect(copy.queryString()).toBe(type === "section" ? text.replace(/^text:\S+/, "text:") : text);
  });

  test("gives its copy the same values as the URL does", () => {
    const [block] = load([["record", ""], [type, text]]).blocksOfType(type);
    const fromUrl = parseBlockOpts(encodeURIComponent(block.queryString()));
    if (type === "section") delete fromUrl.text;
    expect(block.getOpts()).toEqual(fromUrl);
  });
});
