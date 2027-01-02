import { expect, test } from "vitest";
import BlockManager from "./index";
import QueryParams from "../query-params";
import { resetDom } from "../test-support/dom";
import { START, RECORD, STOP, DONE } from "../test-support/scenario";

function loadNotation(notation: string): void {
  resetDom();
  const usp = new URLSearchParams();
  for (const [k, v] of [START, RECORD, STOP, DONE]) usp.append(k, v);
  usp.append("midi", encodeURIComponent(`notation:${notation.replace(/ /g, "+")}`));
  QueryParams.replace(usp);
  new BlockManager();
}

// A shared link can hold anything, so its notation must never become page markup.
test.each([
  `"><img src=x onerror=window.__ran=1>`,
  `c4 &quot; d`,
  `c'4 d, <e g>`,
])("shows the notation from the URL as plain text: %s", (notation) => {
  loadNotation(notation);
  expect(document.querySelectorAll("#blocks img")).toHaveLength(0);
  expect(document.querySelector<HTMLInputElement>('#blocks [id$="-notation"]')!.value).toBe(notation);
});
