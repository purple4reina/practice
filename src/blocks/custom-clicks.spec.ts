import { describe, expect, test } from "vitest";
import { decodeClicksText, encodeClicksText, insertClickAt, parseCustomClicks } from "./custom-clicks";

describe("parseCustomClicks", () => {
  test("explicit levels", () =>
    expect(parseCustomClicks("1:520, 2:498, 2:510")).toEqual([{ level: 1, ms: 520 }, { level: 2, ms: 498 }, { level: 2, ms: 510 }]));
  test("an entry without a level keeps the previous level", () =>
    expect(parseCustomClicks("1:520, 2:498, 510")).toEqual(parseCustomClicks("1:520, 2:498, 2:510")));
  test("entries before any written level have level null", () =>
    expect(parseCustomClicks("100 200 3:300 400")).toEqual([{ level: null, ms: 100 }, { level: null, ms: 200 }, { level: 3, ms: 300 }, { level: 3, ms: 400 }]));
  test("a written 0 carries like any level", () =>
    expect(parseCustomClicks("0:100 200")!.map(c => c.level)).toEqual([0, 0]));
  test.each(["100,200,300", "100 200 300", "100, 200  300", " 100,,200, 300, "])("separators: %j", (t) =>
    expect(parseCustomClicks(t)!.map(c => c.ms)).toEqual([100, 200, 300]));
  test.each(["1 : 520", "1: 520", "1 :520"])("spaces around the colon: %j", (t) =>
    expect(parseCustomClicks(t)).toEqual([{ level: 1, ms: 520 }]));
  test("level 0 and fractional ms are allowed", () =>
    expect(parseCustomClicks("0:12.5")).toEqual([{ level: 0, ms: 12.5 }]));
  test.each(["", "   ", ","])("blank %j gives no clicks", (t) => expect(parseCustomClicks(t)).toEqual([]));
  test.each(["5:100", "-100", "1:", ":100", "abc", "1:2:3"])("invalid %j", (t) => expect(parseCustomClicks(t)).toBeNull());
});

describe("encodeClicksText / decodeClicksText", () => {
  test.each(["1: 520, 2:498 510", "100,200", "", "0:100   200"])("round-trips %j", (t) =>
    expect(decodeClicksText(encodeClicksText(t))).toBe(t.replace(/\s+/g, " ")));
  test("the encoded form has no ':' or whitespace", () =>
    expect(encodeClicksText("1: 520, 2:498 510")).not.toMatch(/[:\s]/));
});

describe("insertClickAt", () => {
  test("an empty block gets its first gap", () => expect(insertClickAt("", 512)).toBe("512"));
  test("a click past the end adds a gap", () => expect(insertClickAt("1:500 2:500", 1250)).toBe("1:500 2:500 250"));
  test("a click inside a gap splits it, keeping the written levels", () =>
    expect(insertClickAt("1:500 2:500", 700)).toBe("1:500 2:200 300"));
  test("a click before the first gap's end splits the first gap", () =>
    expect(insertClickAt("1:500", 200)).toBe("1:200 300"));
  test("ms are whole", () => expect(insertClickAt("", 511.6)).toBe("512"));
  test.each([500, 1000, 0, -20])("a click at %s on or before an existing position changes nothing", (ms) =>
    expect(insertClickAt("500 500", ms)).toBeNull());
  test("invalid text changes nothing", () => expect(insertClickAt("abc", 300)).toBeNull());
});
