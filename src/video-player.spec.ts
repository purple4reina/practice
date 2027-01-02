import { expect, test, beforeEach, vi } from "vitest";
import VideoPlayerDevice from "./video-player";
import { resetDom } from "./test-support/dom";

beforeEach(() => {
  resetDom();
  (URL as any).createObjectURL = vi.fn(() => `blob:${Math.random()}`);
  (URL as any).revokeObjectURL = vi.fn();
});

test("a superseded play() whose promise rejects does not stop the newer playback", async () => {
  const video = document.getElementById("video-element") as HTMLVideoElement;
  const rejects: ((e: Error) => void)[] = [];
  video.play = vi.fn(() => new Promise<void>((_, reject) => rejects.push(reject)));
  video.pause = vi.fn();
  video.load = vi.fn();
  const player = new VideoPlayerDevice();
  const ctx = { currentTime: 0 } as AudioContext;

  const first = player.play(new Blob(), 1, ctx, 0, 0, 0);
  void player.play(new Blob(), 1, ctx, 0, 1000, 0); // a seek: stop + play again
  const secondSrc = video.getAttribute("src");
  rejects[0](new DOMException("aborted", "AbortError"));
  await first;

  expect(video.getAttribute("src")).toBe(secondSrc);
  expect((player as any).isPlaying).toBe(true);
});

test("a camera turned off and on during playback leaves the clip playing, and shows afterwards", async () => {
  const video = document.getElementById("video-element") as HTMLVideoElement;
  video.play = vi.fn(async () => {});
  video.pause = vi.fn();
  video.load = vi.fn();
  const player = new VideoPlayerDevice();
  const [before, after] = [{}, {}] as MediaStream[];
  player.setLiveStream(before);
  expect(video.srcObject).toBe(before);

  await player.play(new Blob(), 1, { currentTime: 0 } as AudioContext, 0, 0, 0);
  player.setLiveStream(null);
  player.setLiveStream(after);
  expect(video.srcObject).toBeNull();
  expect(video.getAttribute("src")).toMatch(/^blob:/);

  player.stop();
  expect(video.srcObject).toBe(after);
  player.setLiveStream(null);
  expect(video.srcObject).toBeNull();
});

test("the video holds still during the pause between two parts, and not after it is stopped", async () => {
  vi.useFakeTimers();
  try {
    const video = document.getElementById("video-element") as HTMLVideoElement;
    const calls: string[] = [];
    video.play = vi.fn(async () => { calls.push("play"); });
    video.pause = vi.fn(() => { calls.push("pause"); });
    video.load = vi.fn();
    const player = new VideoPlayerDevice();
    const ctx = { currentTime: 0 } as AudioContext;
    await player.play(new Blob(), 0.5, ctx, 0, 0, 0, [1000, 3000]);
    const during = async (ms: number) => { calls.length = 0; await vi.advanceTimersByTimeAsync(ms); return [...calls]; };
    expect(await during(1999)).toEqual([]);
    expect(await during(2)).toEqual(["pause"]);
    expect(await during(200)).toEqual(["play"]);
    player.stop();
    expect(await during(10000)).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
