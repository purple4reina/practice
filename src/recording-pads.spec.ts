// The prelay/postlay settings as the app builds them: the postlay can never be
// less than the audio latency compensation.
import { beforeEach, describe, expect, test } from "vitest";
import Cookies from "./cookies";
import LatencyCompensator from "./latency";
import { recordingPadControls } from "./recording-pads";
import { resetDom } from "./test-support/dom";

const input = (id: string) => document.getElementById(id) as HTMLInputElement;

function typeValue(id: string, value: string) {
  input(id).value = value;
  input(id).dispatchEvent(new Event("change"));
}

// Builds the controls the way main.ts does: latency first, then the pads.
function build() {
  const latency = new LatencyCompensator("audio-latency-compensator", "latency-compensation", 145).getLatency;
  return { latency, ...recordingPadControls(latency) };
}

function reload() {
  resetDom();
  return build();
}

beforeEach(() => {
  resetDom();
  for (const name of ["recording-prelay", "recording-postlay", "latency-compensation"]) {
    Cookies.delete(name);
  }
});

describe("defaults", () => {
  test("prelay 100, postlay 350, with latency at its 145 default", () => {
    const { latency, prelay, postlay } = build();
    expect(latency()).toBe(145);
    expect(prelay()).toBe(100);
    expect(postlay()).toBe(350);
  });
});

describe("typing a postlay", () => {
  test("below the latency, it becomes the latency, and that is saved", () => {
    Cookies.set("latency-compensation", "165");
    const { postlay } = build();
    typeValue("postlay-val", "50");
    expect(postlay()).toBe(165);
    expect(input("postlay-val").value).toBe("165");
    expect(reload().postlay()).toBe(165);
  });

  test("equal to the latency, it is kept", () => {
    Cookies.set("latency-compensation", "165");
    const { postlay } = build();
    typeValue("postlay-val", "165");
    expect(postlay()).toBe(165);
  });

  test("above the latency, it is kept", () => {
    Cookies.set("latency-compensation", "165");
    const { postlay } = build();
    typeValue("postlay-val", "200");
    expect(postlay()).toBe(200);
  });

  test("the - button stops at the latency", () => {
    Cookies.set("latency-compensation", "165");
    const { postlay } = build();
    typeValue("postlay-val", "166");
    input("postlay-minus").click();
    input("postlay-minus").click();
    expect(postlay()).toBe(165);
  });

  test("with a negative latency, it still can't go below 0", () => {
    Cookies.set("latency-compensation", "-50");
    const { postlay } = build();
    typeValue("postlay-val", "-10");
    expect(postlay()).toBe(0);
  });
});

describe("changing the latency", () => {
  test("typed above the postlay, the postlay rises to match, and that is saved", () => {
    const { latency, postlay } = build();
    typeValue("postlay-val", "200");
    typeValue("audio-latency-compensator-val", "300");
    expect(latency()).toBe(300);
    expect(postlay()).toBe(300);
    expect(input("postlay-val").value).toBe("300");
    expect(reload().postlay()).toBe(300);
  });

  test("the + button past the postlay pushes the postlay up with it", () => {
    const { latency, postlay } = build();
    typeValue("postlay-val", "145");
    input("audio-latency-compensator-plus").click();
    input("audio-latency-compensator-plus").click();
    expect(latency()).toBe(147);
    expect(postlay()).toBe(147);
  });

  test("lowered, the postlay stays where it is", () => {
    const { postlay } = build();
    typeValue("postlay-val", "350");
    typeValue("audio-latency-compensator-val", "100");
    expect(postlay()).toBe(350);
  });

  test("the prelay is never affected", () => {
    const { prelay } = build();
    typeValue("prelay-val", "0");
    typeValue("audio-latency-compensator-val", "400");
    expect(prelay()).toBe(0);
  });
});

describe("on load", () => {
  test("a saved postlay below the saved latency becomes the latency", () => {
    Cookies.set("latency-compensation", "400");
    Cookies.set("recording-postlay", "200");
    const { postlay } = build();
    expect(postlay()).toBe(400);
    expect(input("postlay-val").value).toBe("400");
  });

  test("a saved postlay at or above the saved latency is kept", () => {
    Cookies.set("latency-compensation", "165");
    Cookies.set("recording-postlay", "165");
    expect(build().postlay()).toBe(165);
  });
});
