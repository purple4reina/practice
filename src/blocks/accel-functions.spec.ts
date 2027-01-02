import { expect, describe, test } from "vitest";
import { accelFunctions } from "./accel-functions";

const tests = {
  linear: [
    1005.25400,
    1570.88324,
    2012.62644,
    2387.74711,
    2719.55937,
    3020.30324,
    3297.35214,
    3555.55556,
  ],
  exponential: [
    1436.81979,
    2312.23066,
    2943.66694,
    3437.89119,
    3844.01960,
    4188.75763,
    4488.25080,
    4753.00924,
  ],
  runnerStop: [
    711.334780,
    1150.569053,
    1519.539437,
    1849.078038,
    2152.054492,
    2435.401810,
    2703.394833,
    2958.904110,
  ],
  quadratic: [
    1591.647624,
    2471.363537,
    3069.926973,
    3533.194703,
    3916.412906,
    4246.252216,
    4537.685173,
    4800.000000,
  ],
  cubic: [
    1887.275694,
    3138.207409,
    3914.237468,
    4465.834897,
    4895.701866,
    5249.975652,
    5552.768344,
    5818.181818,
  ],
  quadraticOut: [
    745.005131,
    1152.963063,
    1485.985409,
    1782.220806,
    2057.055599,
    2318.826024,
    2572.953815,
    2823.529412,
  ],
  cubicOut: [
    628.546605,
    978.417841,
    1274.381408,
    1546.228258,
    1805.780915,
    2059.179732,
    2309.949027,
    2560.000000,
  ],
  sprintStart: [
    640.042482,
    1007.378779,
    1320.744561,
    1608.294301,
    1880.810472,
    2143.699935,
    2400.076065,
    2651.888337,
  ],
  squareRoot: [
    625.642301,
    1042.75923,
    1399.91988,
    1722.35975,
    2020.96914,
    2301.73635,
    2568.40825,
    2823.52941,
  ],
  cosine: [
    1219.92415,
    1769.12755,
    2163.07735,
    2489.60095,
    2779.57486,
    3048.19524,
    3304.65868,
    3555.55556,
  ],
  circular: [
    683.98579,
    1176.63843,
    1630.07387,
    2073.64450,
    2503.15048,
    2901.43045,
    3256.47452,
    3555.55556,
  ],
  circularIn: [
    1824.518797,
    3109.115568,
    4018.836996,
    4710.172859,
    5261.714195,
    5714.358540,
    6089.944145,
    6394.340098,
  ],
  circularOut: [
    511.274593,
    854.830422,
    1156.259213,
    1435.616797,
    1701.630415,
    1959.294872,
    2211.998647,
    2462.376752,
  ],
  arccosine: [
    814.070096,
    1367.831606,
    1835.323798,
    2249.107338,
    2623.136739,
    2964.486101,
    3276.250036,
    3555.555556,
  ],
  circularInOut: [
    1413.115380,
    1939.572198,
    2248.780384,
    2529.184944,
    2795.111600,
    3052.583617,
    3305.192409,
    3555.555556,
  ],
  toss: [
    1198.666492,
    1809.653147,
    2270.305346,
    2655.129072,
    2992.261133,
    3295.877907,
    3574.294642,
    3832.877764,
  ],
};
const startTempo = 30  // bpm
const endTempo = 240  // bpm

for (const funcName in tests) {
  const cases = tests[funcName as keyof typeof tests];
  describe(`${funcName}: ${startTempo} to ${endTempo}`, () => {
    for (let i = 0; i < cases.length; i++) {
      test(`  click ${i + 1}`, () => {
        const result = accelFunctions[funcName as keyof typeof accelFunctions]({
          thisClick: i + 1,
          totalClicks: cases.length,
          initialTempo: startTempo / 60 / 1000,
          finalTempo: endTempo / 60 / 1000,
        });
        expect(result).toBeCloseTo(cases[i], 5);
      });
    }
  });
}

test("toss: a rit is the accel played backwards", () => {
  const slow = 60 / 60 / 1000;
  const fast = 120 / 60 / 1000;
  const time = (thisClick: number, initialTempo: number, finalTempo: number) =>
    accelFunctions.toss({ thisClick, totalClicks: 8, initialTempo, finalTempo });
  const total = time(8, slow, fast);
  for (let i = 0; i <= 8; i++) {
    expect(time(i, fast, slow)).toBeCloseTo(total - time(8 - i, slow, fast), 5);
  }
});

// A tempo that doesn't change gives evenly spaced clicks, whatever the curve.
describe("equal tempos", () => {
  const tempo = 60 / 60 / 1000;
  for (const [funcName, accelFunction] of Object.entries(accelFunctions)) {
    test(funcName, () => {
      const times = [1, 2, 3, 4].map(thisClick =>
        accelFunction({ thisClick, totalClicks: 4, initialTempo: tempo, finalTempo: tempo }));
      times.forEach((time, i) => expect(time).toBeCloseTo((i + 1) * 1000, 5));
    });
  }
});
