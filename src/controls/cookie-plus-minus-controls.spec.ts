// The prelay/postlay settings in the hamburger menu's Advanced section. Like the
// latency settings beside them, they are per-device, so they persist in a
// cookie, not in the URL (URLs go into saves and sync across devices).
import { beforeEach, describe, expect, test } from "vitest";
import Cookies from "../cookies";
import LatencyCompensator from "../latency";
import { cookiePlusMinusControls } from "./index";
import { resetDom } from "../test-support/dom";

const PRELAY = { initial: 100, min: 0, max: 2000 };
const POSTLAY = { initial: 350, min: 0, max: 5000 };

const input = (prefix: string) => document.getElementById(`${prefix}-val`) as HTMLInputElement;
const button = (id: string) => document.getElementById(id) as HTMLButtonElement;

function typeValue(prefix: string, value: string) {
  input(prefix).value = value;
  input(prefix).dispatchEvent(new Event("change"));
}

// A page reload: fresh markup, then the control is built again from the cookie.
function reload<T>(build: () => T): T {
  resetDom();
  return build();
}

const prelay = () => cookiePlusMinusControls("prelay", "recording-prelay", PRELAY);
const postlay = () => cookiePlusMinusControls("postlay", "recording-postlay", POSTLAY);

beforeEach(() => {
  resetDom();
  for (const name of ["recording-prelay", "recording-postlay", "latency-compensation"]) {
    Cookies.delete(name);
  }
});

describe("Advanced menu", () => {
  test("holds the prelay and postlay inputs", () => {
    const heading = [...document.querySelectorAll("#offcanvasRight h6")]
      .find(h => h.textContent?.trim() === "Advanced");
    const section = heading?.nextElementSibling;
    for (const prefix of ["prelay", "postlay"]) {
      for (const part of ["val", "minus", "plus"]) {
        expect(section?.querySelector(`#${prefix}-${part}`), `#${prefix}-${part}`).not.toBeNull();
      }
    }
  });
});

describe("cookiePlusMinusControls", () => {
  test("with nothing saved, starts at the default and shows it", () => {
    const get = prelay();
    expect(get()).toBe(100);
    expect(input("prelay").value).toBe("100");
  });

  test("restores a saved value", () => {
    Cookies.set("recording-prelay", "250");
    const get = prelay();
    expect(get()).toBe(250);
    expect(input("prelay").value).toBe("250");
  });

  test("restores a saved 0 instead of falling back to the default", () => {
    Cookies.set("recording-prelay", "0");
    Cookies.set("recording-postlay", "0");
    expect(prelay()()).toBe(0);
    expect(postlay()()).toBe(0);
  });

  test.each([
    { saved: "-50", want: 0 },
    { saved: "99999", want: 2000 },
  ])("clamps a saved $saved into range ($want)", ({ saved, want }) => {
    Cookies.set("recording-prelay", saved);
    expect(prelay()()).toBe(want);
  });

  test("ignores an unreadable saved value", () => {
    Cookies.set("recording-prelay", "abc");
    expect(prelay()()).toBe(100);
  });

  test("a typed value takes effect and survives a reload", () => {
    const get = prelay();
    typeValue("prelay", "30");
    expect(get()).toBe(30);
    expect(reload(prelay)()).toBe(30);
  });

  test("a typed 0 survives a reload", () => {
    postlay();
    typeValue("postlay", "0");
    expect(reload(postlay)()).toBe(0);
  });

  test("a typed value out of range is clamped before it is saved", () => {
    const get = postlay();
    typeValue("postlay", "-5");
    expect(get()).toBe(0);
    expect(reload(postlay)()).toBe(0);
  });

  test("+ and - step by 1ms and persist", () => {
    const get = prelay();
    button("prelay-plus").click();
    button("prelay-plus").click();
    expect(get()).toBe(102);
    button("prelay-minus").click();
    expect(get()).toBe(101);
    expect(reload(prelay)()).toBe(101);
  });

  test("prelay and postlay are saved separately", () => {
    prelay();
    postlay();
    typeValue("prelay", "40");
    typeValue("postlay", "900");
    resetDom();
    expect(prelay()()).toBe(40);
    expect(postlay()()).toBe(900);
  });
});

describe("LatencyCompensator", () => {
  const latency = () => new LatencyCompensator("audio-latency-compensator", "latency-compensation", 145).getLatency;

  test("with nothing saved, starts at the default", () => {
    expect(latency()()).toBe(145);
  });

  test("restores a saved latency", () => {
    Cookies.set("latency-compensation", "165");
    expect(latency()()).toBe(165);
  });

  test("restores a saved latency of 0 instead of the default", () => {
    Cookies.set("latency-compensation", "0");
    expect(latency()()).toBe(0);
  });
});
