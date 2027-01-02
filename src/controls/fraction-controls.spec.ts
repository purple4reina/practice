import { beforeEach, describe, expect, test } from "vitest";
import QueryParams from "../query-params";
import { fractionControls } from "./index";
import { resetDom } from "../test-support/dom";

function load(numer: string, denom: string): () => number {
  QueryParams.replace(new URLSearchParams({ "playback-numer": numer, "playback-denom": denom }));
  return fractionControls("playback", { initNum: 1, initDen: 4 });
}

beforeEach(() => resetDom());

describe("fractionControls", () => {
  test("loads the fraction in the URL", () => {
    expect(load("2", "3")()).toBe(2 / 3);
  });

  test.each([
    { numer: "abc", denom: "4", want: "1/4" },
    { numer: "3", denom: "abc", want: "3/4" },
    { numer: "0", denom: "2", want: "1/2" },
    { numer: "1", denom: "0", want: "1/4" },
    { numer: "-1", denom: "-2", want: "1/4" },
  ])("replaces the invalid part of $numer/$denom in the URL: $want", ({ numer, denom, want }) => {
    const value = load(numer, denom);
    const [wantNumer, wantDenom] = want.split("/");
    expect(value()).toBe(Number(wantNumer) / Number(wantDenom));
    expect(QueryParams.get("playback-numer")).toBe(wantNumer);
    expect(QueryParams.get("playback-denom")).toBe(wantDenom);
    expect((document.getElementById("playback-numer") as HTMLInputElement).value).toBe(wantNumer);
    expect((document.getElementById("playback-denom") as HTMLInputElement).value).toBe(wantDenom);
  });
});
