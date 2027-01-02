import { expect, test } from "vitest";
import BlockManager from "./index";
import QueryParams from "../query-params";
import { resetDom } from "../test-support/dom";
import { START, RECORD, STOP, DONE } from "../test-support/scenario";

function loadMidi(value: string): void {
  resetDom();
  const usp = new URLSearchParams();
  for (const [k, v] of [START, RECORD, STOP, DONE]) usp.append(k, v);
  usp.append("midi", encodeURIComponent(value));
  QueryParams.replace(usp);
  new BlockManager();
}

// A shared link can hold anything, so its notation must never become page markup.
test.each([
  `"><img src=x onerror=window.__ran=1>`,
  `c4 &quot; d`,
  `c'4 d, <e g>`,
])("shows the notation from the URL as plain text: %s", (notation) => {
  loadMidi(`notation:${notation.replace(/ /g, "+")}`);
  expect(document.querySelectorAll("#blocks img")).toHaveLength(0);
  expect(document.querySelector<HTMLInputElement>('#blocks [id$="-notation"]')!.value).toBe(notation);
});

test.each([
  [true, true],
  [true, false],
  [false, true],
  [false, false],
])("a new block copies the switches: Recording %s, Playback %s", (rec, play) => {
  loadMidi(`recEnable:${rec} playEnable:${play}`);
  document.querySelector<HTMLElement>('#add-block button[value="midi"]')!.click();
  const states = (name: string) =>
    [...document.querySelectorAll<HTMLInputElement>(`#blocks [id$="-${name}-enable"]`)].map(el => el.checked);
  expect(states("rec")).toEqual([rec, rec]);
  expect(states("play")).toEqual([play, play]);
});
