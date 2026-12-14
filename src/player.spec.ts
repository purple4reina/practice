import { expect, test, vi } from "vitest";
import PlayerDevice from "./player";

// A fake context whose buffer sources remember their `onended`, so a test can
// fire it the way the browser does after stop().
function fakeContext() {
  const sources: any[] = [];
  const ctx = {
    currentTime: 0,
    destination: {},
    createGain: () => ({ connect: () => {} }),
    createBufferSource: () => {
      const src: any = {
        playbackRate: { value: 1 },
        connect: () => {},
        disconnect: () => {},
        start: () => {},
        stop: () => {},
        onended: null,
      };
      sources.push(src);
      return src;
    },
  };
  return { ctx: ctx as unknown as AudioContext, sources };
}

const buf = {} as AudioBuffer;

test("a replaced source's late onended calls neither callback", () => {
  const { ctx, sources } = fakeContext();
  const player = new PlayerDevice(ctx);
  const cbA = vi.fn();
  const cbB = vi.fn();
  player.play(buf, 1, cbA);
  const first = sources[0];
  const firstOnEnded = first.onended;
  player.play(buf, 1, cbB);
  (first.onended ?? (() => {}))();
  // Even a handler captured before stop() must not reach the new callback.
  if (firstOnEnded) firstOnEnded();
  expect(cbA).not.toHaveBeenCalled();
  expect(cbB).not.toHaveBeenCalled();
});

test("onended after a user stop does not call the callback", () => {
  const { ctx, sources } = fakeContext();
  const player = new PlayerDevice(ctx);
  const cb = vi.fn();
  player.play(buf, 1, cb);
  const handler = sources[0].onended;
  player.stop();
  (sources[0].onended ?? (() => {}))();
  if (handler) handler();
  expect(cb).not.toHaveBeenCalled();
});

test("a natural end still calls the callback", () => {
  const { ctx, sources } = fakeContext();
  const player = new PlayerDevice(ctx);
  const cb = vi.fn();
  player.play(buf, 1, cb);
  sources[0].onended();
  expect(cb).toHaveBeenCalledTimes(1);
});
