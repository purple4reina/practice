import { describe, expect, test } from "vitest";
import BlockManager from "./index";
import QueryParams from "../query-params";
import { accelFunctions } from "./accel-functions";
import { resetDom } from "../test-support/dom";
import { START, RECORD, STOP, DONE, accelerandoParam } from "../test-support/scenario";

const block = () => document.querySelector<HTMLElement>("#blocks .block-accelerando")!;
const toggle = () => block().querySelector<HTMLElement>(".dropdown-toggle")!;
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
    const drawings = items().map(i => i.querySelector("polyline")!.getAttribute("points"));
    expect(new Set(drawings).size).toBe(drawings.length);
  });

  test("shows the chosen curve on the block, and keeps it in the URL", async () => {
    load([START, accelerandoParam("linear"), RECORD, STOP, DONE]);
    await settle();  // input listeners are attached by a MutationObserver
    const quadraticOut = items().find(i => i.value === "quadraticOut")!;
    quadraticOut.click();
    expect(toggle().textContent).toBe("Quadratic Out");
    expect(toggle().innerHTML).toBe(quadraticOut.innerHTML);
    expect(items().filter(i => i.classList.contains("active"))).toEqual([quadraticOut]);

    await settle();
    load([...QueryParams.getAll()]);
    expect(toggle().textContent).toBe("Quadratic Out");
  });

  test.each(["plaid", "toString"])("is linear for a curve that doesn't exist: %s", kind => {
    load([START, accelerandoParam(kind), RECORD, STOP, DONE]);
    expect(toggle().textContent).toBe("Linear");
  });
});
