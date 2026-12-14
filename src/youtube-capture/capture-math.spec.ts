import { describe, expect, test } from "vitest";
import { formatTime, freshMarks, parseTime, parseYouTubeId, trimToRange, videoTimeAtSampleZero } from "./capture-math";

describe("parseYouTubeId", () => {
  test.each([
    "https://youtu.be/X4ANWHlHNv4?si=md1Nle3ftw3pXX48",
    "https://www.youtube.com/watch?v=X4ANWHlHNv4&t=150s",
    "https://m.youtube.com/watch?feature=share&v=X4ANWHlHNv4",
    "https://www.youtube.com/shorts/X4ANWHlHNv4",
    "https://www.youtube.com/embed/X4ANWHlHNv4",
    "X4ANWHlHNv4",
    "  X4ANWHlHNv4  ",
  ])("%s", (url) => expect(parseYouTubeId(url)).toBe("X4ANWHlHNv4"));

  test.each(["", "hello", "https://example.com/watch?v=X4ANWHlHNv4", "https://youtu.be/short"])(
    "rejects %j", (url) => expect(parseYouTubeId(url)).toBeNull());
});

describe("parseTime", () => {
  test.each([
    ["150", 150], ["2:30", 150], ["2:30.5", 150.5], ["1:02:03", 3723], ["0:05", 5], [" 2:30 ", 150],
  ])("%s", (input, seconds) => expect(parseTime(input as string)).toBe(seconds));

  test.each(["", "abc", "2:75", "1:2:3:4", "-5", "2:"])("rejects %j", (input) => expect(parseTime(input)).toBeNull());
});

describe("formatTime", () => {
  test.each([[150, "2:30"], [150.54, "2:30.5"], [5, "0:05"], [3723, "62:03"]])("%s", (s, text) =>
    expect(formatTime(s as number)).toBe(text));
});

describe("videoTimeAtSampleZero", () => {
  test("is the median of the marks' offsets, ignoring an outlier", () => {
    const sr = 1000;
    const marks = [
      { sample: 1000, videoTime: 11.0 },
      { sample: 2000, videoTime: 12.0 },
      { sample: 3000, videoTime: 13.5 },  // stale/late reading
      { sample: 4000, videoTime: 14.0 },
      { sample: 5000, videoTime: 15.0 },
    ];
    expect(videoTimeAtSampleZero(marks, sr)).toBe(10);
  });
});

describe("trimToRange", () => {
  const ramp = () => Float32Array.from({ length: 10000 }, (_, i) => i);

  test("keeps the samples from start to stop", () => {
    // sample 0 is video time 10 s, 1000 samples per second
    const [left, right] = trimToRange([ramp(), ramp()], 1000, 10, 11.5, 13);
    expect(left.length).toBe(1500);
    expect(left[0]).toBe(1500);
    expect(right[1499]).toBe(2999);
  });

  test("clamps to the captured range", () => {
    const [left] = trimToRange([ramp()], 1000, 10, 9, 30);
    expect(left.length).toBe(10000);
    expect(left[0]).toBe(0);
  });
});

describe("freshMarks", () => {
  test("keeps only readings where the player's clock moved", () => {
    const marks = [
      { sample: 100, videoTime: 1.0 },
      { sample: 200, videoTime: 1.0 },  // stale: same cached value
      { sample: 300, videoTime: 1.25 },
      { sample: 400, videoTime: 1.25 },
      { sample: 500, videoTime: 1.5 },
    ];
    expect(freshMarks(marks).map(m => m.sample)).toEqual([100, 300, 500]);
  });
});
