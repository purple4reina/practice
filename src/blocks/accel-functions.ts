type accelFunctionOpts = {
  thisClick: number,
  totalClicks: number,
  initialTempo: number,
  finalTempo: number,
};

// The same curve run from the final tempo to the initial one, and played backwards.
function backwards(timeFn: (opts: accelFunctionOpts) => number, opts: accelFunctionOpts): number {
  const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
  const time = (click: number): number => timeFn({
    thisClick: click, totalClicks, initialTempo: finalTempo, finalTempo: initialTempo,
  });
  return time(totalClicks) - time(totalClicks - thisClick);
}

export const accelFunctions = {
  linear: (opts: accelFunctionOpts): number => {
    const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
    if (Math.abs(finalTempo - initialTempo) < 1e-15) {
      return thisClick / initialTempo;
    }
    const totalTime = totalClicks / (initialTempo + (finalTempo - initialTempo) / 2)
    const A = (finalTempo - initialTempo) / 2 / totalTime;
    const B = initialTempo;
    const C = -thisClick;
    return (-B + Math.sqrt(B**2 - 4*A*C)) / (2*A);
  },

  exponential: (opts: accelFunctionOpts): number => {
    const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
    const k = (finalTempo - initialTempo) / totalClicks;
    if (Math.abs(k) < 1e-15) {
      return thisClick / initialTempo;
    }
    return Math.log(1 + (thisClick * k) / initialTempo) / k;
  },

  // Constant braking power, like a runner coming to a stop: the cube of the tempo
  // changes evenly by click, and its square changes evenly in time.
  runnerStop: (opts: accelFunctionOpts): number => {
    const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
    if (Math.abs(finalTempo - initialTempo) < 1e-15) {
      return thisClick / initialTempo;
    }
    const cubeChange = finalTempo**3 - initialTempo**3;
    const tempo = Math.cbrt(initialTempo**3 + cubeChange * thisClick / totalClicks);
    return 1.5 * totalClicks * (tempo**2 - initialTempo**2) / cubeChange;
  },

  quadratic: (opts: accelFunctionOpts): number => {
    const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
    if (Math.abs(finalTempo - initialTempo) < 1e-15) {
      return thisClick / initialTempo;
    }
    const T = 3 * totalClicks / (2 * initialTempo + finalTempo);
    const A = initialTempo;
    const B = (finalTempo - initialTempo) / (3 * T**2);
    let t = thisClick / initialTempo; // initial guess
    for (let i = 0; i < 50; i++) {
      const f = A * t + B * t**3 - thisClick;
      const fp = A + 3 * B * t**2;
      const tNew = t - f / fp;
      if (Math.abs(tNew - t) < 1e-12) break;
      t = tNew;
    }
    return t;
  },

  cubic: (opts: accelFunctionOpts): number => {
    const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
    if (Math.abs(finalTempo - initialTempo) < 1e-15) {
      return thisClick / initialTempo;
    }
    const T = 4 * totalClicks / (3 * initialTempo + finalTempo);
    const A = initialTempo;
    const B = (finalTempo - initialTempo) / (4 * T**3);
    let t = thisClick / initialTempo; // initial guess
    for (let i = 0; i < 50; i++) {
      const f = A * t + B * t**4 - thisClick;
      const fp = A + 4 * B * t**3;
      const tNew = t - f / fp;
      if (Math.abs(tNew - t) < 1e-12) break;
      t = tNew;
    }
    return t;
  },

  // Quadratic played backwards, so it ends gently instead of starting gently.
  quadraticOut: (opts: accelFunctionOpts): number => backwards(accelFunctions.quadratic, opts),

  // Cubic played backwards, so it jumps ahead and then settles for longer.
  cubicOut: (opts: accelFunctionOpts): number => backwards(accelFunctions.cubic, opts),

  // A sprinter off the blocks: the push fades as the tempo nears its top speed.
  sprintStart: (opts: accelFunctionOpts): number => {
    const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
    if (Math.abs(finalTempo - initialTempo) < 1e-15) {
      return thisClick / initialTempo;
    }
    const fade = 3; // the higher, the sooner it reaches top speed
    const change = (finalTempo - initialTempo) / (1 - Math.exp(-fade));
    const getTempo = (u: number): number => initialTempo + change * (1 - Math.exp(-fade * u));
    // The integral of getTempo from 0 to u.
    const distance = (u: number): number =>
      initialTempo * u + change * (u - (1 - Math.exp(-fade * u)) / fade);
    const T = totalClicks / distance(1);
    let u = finalTempo > initialTempo ? 1 : 0; // the end from which this can't overshoot
    for (let i = 0; i < 50; i++) {
      const uNew = u - (distance(u) - thisClick / T) / getTempo(u);
      if (Math.abs(uNew - u) < 1e-12) break;
      u = uNew;
    }
    return u * T;
  },

  squareRoot: (opts: accelFunctionOpts): number => {
    const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
    if (Math.abs(finalTempo - initialTempo) < 1e-15) {
      return thisClick / initialTempo;
    }
    const T = 3 * totalClicks / (initialTempo + 2 * finalTempo);
    const A = initialTempo;
    const B = (2 / 3) * (finalTempo - initialTempo) / Math.sqrt(T);
    let t = thisClick / initialTempo; // initial guess
    for (let i = 0; i < 50; i++) {
      const sqrtT = Math.sqrt(t);
      const f = A * t + B * t * sqrtT - thisClick;
      const fp = A + 1.5 * B * sqrtT;
      const tNew = t - f / fp;
      if (Math.abs(tNew - t) < 1e-12) break;
      t = tNew;
    }
    return t;
  },

  cosine: (opts: accelFunctionOpts): number => {
    const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
    if (Math.abs(finalTempo - initialTempo) < 1e-15) {
      return thisClick / initialTempo;
    }
    const T = 2 * totalClicks / (initialTempo + finalTempo);
    const A = (initialTempo + finalTempo) / 2;
    const B = (finalTempo - initialTempo) * T / (2 * Math.PI);
    let t = thisClick / A; // initial guess
    for (let i = 0; i < 50; i++) {
      const sinTerm = Math.sin(Math.PI * t / T);
      const cosTerm = Math.cos(Math.PI * t / T);
      const f = A * t - B * sinTerm - thisClick;
      const fp = A - (finalTempo - initialTempo) / 2 * cosTerm;
      const tNew = t - f / fp;
      if (Math.abs(tNew - t) < 1e-12) break;
      t = tNew;
    }
    return t;
  },

  circular: (opts: accelFunctionOpts): number => {
    const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
    const curvature = 1;
    if (Math.abs(finalTempo - initialTempo) < 1e-15) {
      return thisClick / initialTempo;
    }
    const circularProgress = (u: number): number => {
      if (u <= 0.5) {
        return Math.sqrt(u * (1 - u));
      } else {
        const x = 2 * u - 1;
        return 0.5 + 0.5 * (1 - Math.sqrt(1 - x * x));
      }
    };
    const progress = (u: number): number => {
      return (1 - curvature) * u + curvature * circularProgress(u);
    };
    const getTempo = (u: number): number => {
      return initialTempo + (finalTempo - initialTempo) * progress(u);
    };
    const T = 2 * totalClicks / (initialTempo + finalTempo);
    const integrateBeats = (uEnd: number): number => {
      const n = 100;
      const h = uEnd / n;
      let sum = getTempo(0);
      for (let i = 1; i < n; i++) {
        sum += (i % 2 === 0 ? 2 : 4) * getTempo(i * h);
      }
      sum += getTempo(uEnd);
      return T * (h / 3) * sum;
    };
    let u = thisClick / totalClicks;
    for (let i = 0; i < 50; i++) {
      const beats = integrateBeats(u);
      const f = beats - thisClick;
      const fp = T * getTempo(u);
      const uNew = u - f / fp;
      if (Math.abs(uNew - u) < 1e-12) break;
      u = Math.max(0, Math.min(1, uNew));
    }
    return u * T;
  },

  // A quarter of a circle that starts flat and ends vertical.
  circularIn: (opts: accelFunctionOpts): number => {
    const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
    if (Math.abs(finalTempo - initialTempo) < 1e-15) {
      return thisClick / initialTempo;
    }
    const change = finalTempo - initialTempo;
    const getTempo = (u: number): number => initialTempo + change * (1 - Math.sqrt(1 - u * u));
    // The integral of getTempo from 0 to u.
    const distance = (u: number): number =>
      initialTempo * u + change * (u - (u * Math.sqrt(1 - u * u) + Math.asin(u)) / 2);
    const T = totalClicks / distance(1);
    let u = change > 0 ? 1 : 0; // the end from which this can't overshoot
    for (let i = 0; i < 50; i++) {
      const uNew = Math.max(0, Math.min(1, u - (distance(u) - thisClick / T) / getTempo(u)));
      if (Math.abs(uNew - u) < 1e-12) break;
      u = uNew;
    }
    return u * T;
  },

  // Circular In played backwards: it starts vertical and ends flat.
  circularOut: (opts: accelFunctionOpts): number => backwards(accelFunctions.circularIn, opts),

  // The speed of a ball thrown to someone: a rit is its way up to the apex, and
  // an accel is its way down. x is the time from the apex, from 0 to 1.
  toss: (opts: accelFunctionOpts): number => {
    const { thisClick, totalClicks, initialTempo, finalTempo } = opts;
    if (Math.abs(finalTempo - initialTempo) < 1e-15) {
      return thisClick / initialTempo;
    }
    const slow = Math.min(initialTempo, finalTempo);
    const fast = Math.max(initialTempo, finalTempo);
    const fall = Math.sqrt(fast**2 - slow**2);
    const getTempo = (x: number): number => Math.sqrt(slow**2 + (fall * x)**2);
    // The integral of getTempo from 0 to x.
    const distance = (x: number): number =>
      (x * getTempo(x) + slow**2 / fall * Math.asinh(fall * x / slow)) / 2;
    const T = totalClicks / distance(1);
    const isRit = finalTempo < initialTempo;
    const clicksFromApex = isRit ? totalClicks - thisClick : thisClick;
    let x = 1; // initial guess
    for (let i = 0; i < 50; i++) {
      const xNew = x - (distance(x) - clicksFromApex / T) / getTempo(x);
      if (Math.abs(xNew - x) < 1e-12) break;
      x = xNew;
    }
    return (isRit ? 1 - x : x) * T;
  },
};
