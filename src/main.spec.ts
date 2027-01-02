// Mode switching in the real app controller, with the audio devices faked.
import { expect, describe, test, beforeEach, afterEach, vi } from "vitest";
import { resetDom } from "./test-support/dom";
import { installFakeCanvasContext } from "./test-support/fake-canvas";
import { installFakeLocalStorage } from "./test-support/fake-storage";
import { FakeAudioContext, realishAudioBuffer } from "./test-support/scenario";

const createFakeBuffer = new FakeAudioContext().createBuffer;

let initialize: any, start: any, play: any, getUserMedia: any;
let listeners: AbortController;

beforeEach(() => {
  vi.resetModules();
  // Each test loads the app afresh; afterEach aborts its page-wide listeners.
  listeners = new AbortController();
  for (const target of [window, document]) {
    const realAdd = target.addEventListener.bind(target);
    vi.spyOn(target, "addEventListener").mockImplementation((type: any, fn: any, opts?: any) =>
      realAdd(type, fn, { ...(typeof opts === "object" ? opts : {}), signal: listeners.signal }));
  }
  resetDom();
  installFakeCanvasContext();
  installFakeLocalStorage();
  vi.useFakeTimers();
  // A working microphone, but no camera.
  getUserMedia = vi.fn(async ({ video }: any) => {
    if (video) throw new Error("no camera in tests");
    return { getTracks: () => [] };
  });
  vi.stubGlobal("AudioWorkletNode", class { port = { postMessage() {} }; });
  URL.createObjectURL = () => "blob:test";
  vi.stubGlobal("navigator", { ...navigator, userAgent: "test", mediaDevices: { getUserMedia } });
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {} }));
  vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
  vi.stubGlobal("bootstrap", { Tooltip: class {} });
  vi.stubGlobal("AudioContext", class {
    sampleRate = 44100;
    currentTime = 0;
    state = "running";
    destination = {};
    resume = async () => {};
    audioWorklet = { addModule: async () => {} };
    createBuffer = createFakeBuffer;
    createMediaStreamSource = () => ({});
    createGain = () => ({ gain: { value: 0 }, connect: () => {} });
  });
});

afterEach(() => {
  listeners.abort();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function load(query: string) {
  window.history.replaceState({}, "", `/?${query}`);
  const { default: Recorder } = await import("./recorder");
  const { default: Player } = await import("./player");
  const { Synth: S } = await import("./synth");
  initialize = vi.spyOn(Recorder.prototype, "initialize");
  start = vi.spyOn(Recorder.prototype, "start").mockImplementation(() => {});
  vi.spyOn(Recorder.prototype, "stop").mockResolvedValue();
  vi.spyOn(Recorder.prototype, "getAudioBuffer").mockReturnValue(realishAudioBuffer(1000));
  play = vi.spyOn(Player.prototype, "play").mockReturnValue(0);
  vi.spyOn(S.prototype, "scheduleClick").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  await import("./main");
  window.dispatchEvent(new Event("load"));
  await vi.advanceTimersByTimeAsync(0);
}

function choose(mode: string) {
  const select = document.getElementById("mode") as HTMLSelectElement;
  select.value = mode;
  select.dispatchEvent(new Event("change"));
}

const click = (id: string) => document.getElementById(id)!.dispatchEvent(new Event("click"));

test("Basic, with its tuner off, never asks for the microphone or camera; Scientific asks once", async () => {
  await load("mode=basic&video-enabled=true");
  click("basic-play");
  await vi.advanceTimersByTimeAsync(1000);
  expect(getUserMedia).not.toHaveBeenCalled();
  choose("scientific");
  choose("basic");
  choose("scientific");
  expect(initialize).toHaveBeenCalledTimes(1);
  expect(document.getElementById("basic-playing")!.style.display).toBe("none");
});

test("Basic always has its metronome or its tuner on", async () => {
  await load("mode=basic");
  const ids = ["basic-metronome-enabled", "basic-tuner-enabled"];
  const on = () => ids.map(id => (document.getElementById(id) as HTMLInputElement).checked);
  const shown = () => ["basic-blocks", "basic-tuner"].map(id => !document.getElementById(id)!.hidden);
  const saved = async () => {
    const { default: QueryParams } = await import("./query-params");
    return ids.map(id => QueryParams.get(id) === "true");
  };
  const expectOn = async (metronome: boolean, tuner: boolean) => {
    for (const state of [on(), shown(), await saved()]) expect(state).toEqual([metronome, tuner]);
    expect(document.title).toBe(metronome ? "Practice Metronome" : "Practice Tuner");
  };
  const toggle = (id: string) => document.getElementById(id)!.click();

  await expectOn(true, false);
  toggle("basic-metronome-enabled");
  await expectOn(false, true);
  toggle("basic-tuner-enabled");
  await expectOn(true, false);
  expect(document.getElementById("basic-playing")!.style.display).not.toBe("inline-block");
  toggle("basic-tuner-enabled");
  await expectOn(true, true);
  toggle("basic-tuner-enabled");
  await expectOn(true, false);
});

test("a URL with both off opens with the metronome, and without the microphone", async () => {
  await load("mode=basic&basic-metronome-enabled=false&basic-tuner-enabled=false");
  expect(document.getElementById("basic-blocks")!.hidden).toBe(false);
  expect(document.getElementById("basic-tuner")!.hidden).toBe(true);
  expect(document.title).toBe("Practice Metronome");
  expect(getUserMedia).not.toHaveBeenCalled();
});

test("the app loads when Bootstrap is missing", async () => {
  vi.stubGlobal("bootstrap", undefined);
  await load("");
  click("record");
  await vi.advanceTimersByTimeAsync(6000);
  expect(start).toHaveBeenCalledTimes(1);
});

test("switching while a recording is getting ready means it never starts", async () => {
  await load("");
  click("record");
  await vi.advanceTimersByTimeAsync(50);
  choose("basic");
  await vi.advanceTimersByTimeAsync(60000);
  expect(start).not.toHaveBeenCalled();
  expect(play).not.toHaveBeenCalled();
});

test("pressing record twice quickly starts one recording, and stopping it leaves no timers", async () => {
  await load("auto-play=false");
  const idleTimers = vi.getTimerCount();
  click("record");
  await vi.advanceTimersByTimeAsync(40);
  click("record");
  await vi.advanceTimersByTimeAsync(1000);  // still in the count-in
  click("recording");
  await vi.advanceTimersByTimeAsync(25);  // the metronome's last tick
  expect(vi.getTimerCount()).toBe(idleTimers);
  await vi.advanceTimersByTimeAsync(60000);
  expect(start).not.toHaveBeenCalled();
});

test("recording still works after a switch while one was getting ready", async () => {
  await load("");
  click("record");
  await vi.advanceTimersByTimeAsync(50);
  choose("basic");
  await vi.advanceTimersByTimeAsync(1000);
  choose("scientific");
  click("record");
  await vi.advanceTimersByTimeAsync(6000);
  expect(start).toHaveBeenCalledTimes(1);
});

test("switching mid-recording ends it without auto-playing", async () => {
  await load("");
  click("record");
  await vi.advanceTimersByTimeAsync(6000);
  expect(start).toHaveBeenCalledTimes(1);
  expect(document.getElementById("recording")!.style.display).toBe("inline-block");
  choose("basic");
  await vi.advanceTimersByTimeAsync(60000);
  expect(document.getElementById("recording")!.style.display).toBe("none");
  expect(play).not.toHaveBeenCalled();
});

test("a take that reaches the maximum length ends, keeps its audio and says why", async () => {
  await load("auto-play=false");
  const message = document.getElementById("recording-message")!;
  const idleTimers = vi.getTimerCount();
  click("record");
  await vi.advanceTimersByTimeAsync(6000);
  expect(message.hidden).toBe(true);

  start.mock.instances[0].onMaxLength();
  await vi.advanceTimersByTimeAsync(25);  // the metronome's last tick
  expect(message.hidden).toBe(false);
  expect(message.textContent).toContain("20 minutes");
  expect(document.getElementById("recording")!.style.display).toBe("none");
  expect(vi.getTimerCount()).toBe(idleTimers);
  click("play");
  expect(play).toHaveBeenCalledTimes(1);

  click("playing");
  click("record");
  await vi.advanceTimersByTimeAsync(200);
  expect(message.hidden).toBe(true);
});

describe("when the microphone can't be used", () => {
  const message = () => document.getElementById("recording-message")!;
  const iconShown = (id: string) => document.getElementById(id)!.style.display === "inline-block";
  const refuse = () => getUserMedia.mockRejectedValue(new Error("denied"));

  test("pressing record says so and doesn't start", async () => {
    refuse();
    await load("");
    expect(message().hidden).toBe(true);
    const idleTimers = vi.getTimerCount();
    click("record");
    await vi.advanceTimersByTimeAsync(6000);
    expect(message().hidden).toBe(false);
    expect(message().textContent).toContain("microphone");
    expect(iconShown("recording")).toBe(false);
    expect(iconShown("record")).toBe(true);
    expect(vi.getTimerCount()).toBe(idleTimers);
    expect(start).not.toHaveBeenCalled();
  });

  test("pressing record again once it is allowed records", async () => {
    refuse();
    await load("");
    click("record");
    await vi.advanceTimersByTimeAsync(200);
    getUserMedia.mockResolvedValue({ getTracks: () => [] });
    click("record");
    await vi.advanceTimersByTimeAsync(6000);
    expect(message().hidden).toBe(true);
    expect(iconShown("recording")).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
  });

  describe("because the browser is still asking", () => {
    let allow: () => void;
    beforeEach(() => {
      getUserMedia.mockReturnValue(new Promise(resolve => { allow = () => resolve({ getTracks: () => [] }); }));
    });

    test("recording starts when it is allowed", async () => {
      await load("");
      click("record");
      await vi.advanceTimersByTimeAsync(6000);
      expect(iconShown("recording")).toBe(false);
      allow();
      await vi.advanceTimersByTimeAsync(6000);
      expect(iconShown("recording")).toBe(true);
      expect(getUserMedia).toHaveBeenCalledTimes(1);
      expect(start).toHaveBeenCalledTimes(1);
    });

    test("switching to Basic gives up the recording", async () => {
      await load("");
      click("record");
      choose("basic");
      allow();
      await vi.advanceTimersByTimeAsync(6000);
      expect(iconShown("recording")).toBe(false);
      expect(start).not.toHaveBeenCalled();
    });

    test("playing a captured clip gives up the recording", async () => {
      let loadClip: any;
      vi.doMock("./youtube-capture", () => ({
        default: class { constructor(_: any, onCapture: any) { loadClip = onCapture; } },
      }));
      (navigator.mediaDevices as any).getDisplayMedia = () => {};
      await load("auto-play=false");
      await vi.dynamicImportSettled();
      vi.doUnmock("./youtube-capture");
      loadClip(realishAudioBuffer(1000));
      click("record");
      click("play");
      allow();
      await vi.advanceTimersByTimeAsync(200);
      expect(iconShown("playing")).toBe(true);
      expect(iconShown("recording")).toBe(false);
    });
  });
});

describe("when the microphone is lost after the page loads", () => {
  let tracks: any[];
  const message = () => document.getElementById("recording-message")!;
  const iconShown = (id: string) => document.getElementById(id)!.style.display === "inline-block";
  const lose = (track: any) => {
    track.readyState = "ended";
    track.dispatchEvent(new Event("ended"));
  };

  beforeEach(() => {
    tracks = [];
    getUserMedia.mockImplementation(async () => {
      const track = Object.assign(new EventTarget(), { readyState: "live", stop() {} });
      tracks.push(track);
      return { getTracks: () => [track] };
    });
  });

  test("pressing record opens it again, once", async () => {
    await load("auto-play=false");
    lose(tracks[0]);
    expect(message().hidden).toBe(true);
    for (let take = 0; take < 2; take++) {
      click("record");
      await vi.advanceTimersByTimeAsync(6000);
      expect(iconShown("recording")).toBe(true);
      click("recording");
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(start).toHaveBeenCalledTimes(2);
    expect(message().hidden).toBe(true);
  });

  test("pressing record says so if it can't be opened again", async () => {
    await load("");
    lose(tracks[0]);
    getUserMedia.mockRejectedValue(new Error("unplugged"));
    click("record");
    await vi.advanceTimersByTimeAsync(6000);
    expect(message().textContent).toContain("can't use the microphone");
    expect(iconShown("recording")).toBe(false);
    expect(start).not.toHaveBeenCalled();
  });

  test("a take in progress ends with a message, and what was recorded is kept", async () => {
    await load("auto-play=false");
    click("record");
    await vi.advanceTimersByTimeAsync(6000);
    lose(tracks[0]);
    await vi.advanceTimersByTimeAsync(100);
    expect(iconShown("recording")).toBe(false);
    expect(message().hidden).toBe(false);
    expect(message().textContent).toContain("microphone");
    click("play");
    expect(play).toHaveBeenCalledTimes(1);
  });

  test("a take that is getting ready doesn't start", async () => {
    await load("");
    const { default: Recorder } = await import("./recorder");
    vi.spyOn(Recorder.prototype, "getAudioBuffer").mockReturnValue(null);  // nothing was recorded
    const idleTimers = vi.getTimerCount();
    click("record");
    await vi.advanceTimersByTimeAsync(50);
    lose(tracks[0]);
    await vi.advanceTimersByTimeAsync(300);
    expect(iconShown("recording")).toBe(false);
    expect(message().hidden).toBe(false);
    await vi.advanceTimersByTimeAsync(6000);
    expect(start).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(idleTimers);
  });
});

test("Scientific's blocks are the same after a visit to Basic", async () => {
  await load("");
  const blocks = () => document.getElementById("blocks")!.innerHTML;
  const before = blocks();
  choose("basic");
  document.querySelector<HTMLElement>('#basic-blocks [id$="-bpm-plus"]')!.click();
  choose("scientific");
  expect(blocks()).toBe(before);
});

// At 0% a take's delays would be infinite, which browsers run at once.
describe("turning Video off", () => {
  let cameras: { track: { stop: any }; stream: any }[];
  let openCamera: () => Promise<any>;
  const toggleVideo = () => document.getElementById("video-enabled")!.click();
  const video = () => document.getElementById("video-element") as HTMLVideoElement;
  const column = () => document.getElementById("video-col")!;
  const fakeStream = (tracks: any[]) =>
    ({ getTracks: () => tracks, getVideoTracks: () => tracks, getAudioTracks: () => [] });
  const addCamera = () => {
    const track = { stop: vi.fn() };
    cameras.push({ track, stream: fakeStream([track, { stop: track.stop }]) });
    return cameras[cameras.length - 1].stream;
  };

  beforeEach(() => {
    cameras = [];
    openCamera = async () => addCamera();
    getUserMedia.mockImplementation(({ video }: any) => video ? openCamera() : Promise.resolve(fakeStream([])));
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    vi.stubGlobal("MediaStream", class { addTrack() {} });
    vi.stubGlobal("MediaRecorder", class {
      static isTypeSupported = () => true;
      state = "inactive";
      ondataavailable: any;
      onstop: any;
      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        this.ondataavailable({ data: new Blob(["video"]) });
        this.onstop();
      }
    });
  });

  test("stops every camera track, and turning it on again opens the camera again", async () => {
    await load("video-enabled=true");
    expect(video().srcObject).toBe(cameras[0].stream);
    toggleVideo();
    await vi.advanceTimersByTimeAsync(0);
    expect(cameras[0].track.stop).toHaveBeenCalledTimes(2);
    expect(video().srcObject).toBeNull();
    expect(column().hidden).toBe(true);

    toggleVideo();
    await vi.advanceTimersByTimeAsync(0);
    expect(cameras).toHaveLength(2);
    expect(cameras[1].track.stop).not.toHaveBeenCalled();
    expect(video().srcObject).toBe(cameras[1].stream);
    expect(column().hidden).toBe(false);
  });

  test("during a recording keeps the camera until the take ends, so its video isn't lost", async () => {
    await load("video-enabled=true&auto-play=false");
    const { default: VideoPlayer } = await import("./video-player");
    const playVideo = vi.spyOn(VideoPlayer.prototype, "play").mockResolvedValue();
    click("record");
    await vi.advanceTimersByTimeAsync(6000);
    toggleVideo();
    await vi.advanceTimersByTimeAsync(100);
    expect(cameras[0].track.stop).not.toHaveBeenCalled();
    click("recording");
    await vi.advanceTimersByTimeAsync(100);
    expect(cameras[0].track.stop).toHaveBeenCalledTimes(2);
    click("play");
    expect(playVideo).toHaveBeenCalledTimes(1);
  });

  describe("while the camera is opening", () => {
    let opened: () => void;
    beforeEach(() => {
      openCamera = () => new Promise(resolve => { opened = () => resolve(addCamera()); });
    });

    test("stops the camera once it opens", async () => {
      await load("video-enabled=true");
      toggleVideo();
      opened();
      await vi.advanceTimersByTimeAsync(0);
      expect(cameras[0].track.stop).toHaveBeenCalledTimes(2);
      expect(column().hidden).toBe(true);
    });

    test("and on again opens it only once", async () => {
      await load("video-enabled=true");
      toggleVideo();
      toggleVideo();
      opened();
      await vi.advanceTimersByTimeAsync(0);
      expect(getUserMedia.mock.calls.filter(([c]: any) => c.video)).toHaveLength(1);
      expect(cameras[0].track.stop).not.toHaveBeenCalled();
      expect(column().hidden).toBe(false);
    });
  });
});

describe("Recording Speed never goes below 1%", () => {
  const slider = () => document.getElementById("rec-speed") as HTMLInputElement;
  const savedSpeed = () => new URLSearchParams(window.location.search).get("rec-speed");

  test("from the URL", async () => {
    await load("rec-speed=0");
    expect(savedSpeed()).toBe("1");
    expect(slider().value).toBe("1");
  });

  test("with the − button", async () => {
    await load("rec-speed=1");
    click("rec-speed-minus");
    expect(savedSpeed()).toBe("1");
    expect(slider().value).toBe("1");
  });

  test("while dragging the slider", async () => {
    await load("rec-speed=50");
    slider().value = "0";
    slider().dispatchEvent(new Event("input"));
    expect(document.getElementById("rec-speed-label")!.innerText).toBe("Recording Speed (1%):");
  });
});

test("Recording Speed is 100% when the URL's value isn't a number", async () => {
  await load("rec-speed=abc");
  expect(new URLSearchParams(window.location.search).get("rec-speed")).toBe("100");
  expect((document.getElementById("rec-speed") as HTMLInputElement).value).toBe("100");
});

describe("a clip's playback clicks", () => {
  const midi = (notation: string, playEnable: boolean) =>
    `midi=${encodeURIComponent(encodeURIComponent(`timeSig:4 notation:${notation} recEnable:false playEnable:${playEnable} transpose:C`))}`;
  const blocks = (...midis: string[]) =>
    `auto-play=false&start=&metronome=bpm%253A60&${midis.join("&")}&record=&beats=count%253A4&stop=&done=`;
  const toggle = (index = 0) =>
    document.querySelectorAll<HTMLInputElement>('#blocks [id$="-play-enable"]')[index].click();
  const setInput = (selector: string, value: string) => {
    const input = document.querySelector<HTMLInputElement>(`#blocks ${selector}`)!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const setBpm = (bpm: string) => setInput('[id$="-bpm-val"]', bpm);

  // What the next playback is given: its click lengths, and the MIDI numbers of its notes.
  async function played() {
    const { PlaybackMetronome } = await import("./metronome");
    const metronome = vi.spyOn(PlaybackMetronome.prototype, "start").mockImplementation(() => {});
    click("play");
    const { playClicks } = metronome.mock.calls[metronome.mock.calls.length - 1][1];
    click("playing");
    return {
      delays: playClicks.map(c => c.delay),
      notes: playClicks.flatMap(c => c.midiNotes ?? [])
        .map(n => Math.round(69 + 12 * Math.log2(n.frequency! / 440))),
    };
  }

  async function take(query: string, during = () => {}) {
    await load(query);
    click("record");
    await vi.advanceTimersByTimeAsync(1000);
    during();
    click("recording");
    await vi.advanceTimersByTimeAsync(0);
  }

  const DELAYS = [1000, 1000, 1000, 1000, 350];
  const C_TO_G = [60, 62, 64, 65, 67];

  test("turns the take's notes on and off", async () => {
    await take(blocks(midi("c4+d+e+f+g", false)));
    expect(await played()).toEqual({ delays: DELAYS, notes: [] });
    toggle();
    expect(await played()).toEqual({ delays: DELAYS, notes: C_TO_G });
    toggle();
    expect(await played()).toEqual({ delays: DELAYS, notes: [] });
  });

  test("keeps the take's click times and notes after the blocks are edited", async () => {
    await take(blocks(midi("c4+d+e+f+g", false)));
    setBpm("120");
    setInput('[id$="-notation"]', "a4 a a a a");
    expect(new URLSearchParams(window.location.search).get("metronome")).toContain("120");
    toggle();
    expect(await played()).toEqual({ delays: DELAYS, notes: C_TO_G });
  });

  test("changes only that block's notes", async () => {
    await take(blocks(midi("c4+d+e+f", false), midi("g4+g+g+g", true)));
    expect((await played()).notes).toEqual([67, 67, 67, 67]);
    toggle(0);
    expect((await played()).notes).toEqual([60, 67, 62, 67, 64, 67, 65, 67]);
    toggle(1);
    expect((await played()).notes).toEqual([60, 62, 64, 65]);
  });

  test("gives the closing downbeat to the first block that is on", async () => {
    await take(blocks(midi("c4+d+e+f+g", false), midi("c4+d+e+f+a", true)));
    expect((await played()).notes.slice(-1)).toEqual([69]);
    toggle(0);
    expect((await played()).notes.slice(-1)).toEqual([67]);
  });

  test("does nothing to a take made before the block was added", async () => {
    await take(blocks());
    document.querySelector<HTMLButtonElement>('.block-beats .insert-above button[value="midi"]')!.click();
    setInput('[id$="-notation"]', "c4 d e f");
    toggle();
    expect(await played()).toEqual({ delays: DELAYS, notes: [] });
  });

  test("during a recording applies to that take", async () => {
    await take(blocks(midi("c4+d+e+f+g", false)), toggle);
    expect((await played()).notes).toEqual(C_TO_G);
  });

  // Loads the app and gives it a clip captured from YouTube.
  async function capture(query: string) {
    let loadClip: any;
    vi.doMock("./youtube-capture", () => ({
      default: class { constructor(_: any, onCapture: any) { loadClip = onCapture; } },
    }));
    (navigator.mediaDevices as any).getDisplayMedia = () => {};
    await load(query);
    await vi.dynamicImportSettled();
    vi.doUnmock("./youtube-capture");
    loadClip(realishAudioBuffer(1000));
  }

  test("still follows the blocks for a captured clip", async () => {
    await capture(blocks(midi("c4+d+e+f+g", false)));
    setBpm("120");
    toggle();
    expect(await played()).toEqual({ delays: [500, 500, 500, 500, 350], notes: C_TO_G });
  });

  describe("editing the blocks while a captured clip plays", () => {
    test.each([
      ["is stopped", () => click("playing")],
      ["reaches its end", () => play.mock.calls[0][2]()],
    ])("takes effect once it %s", async (_, end) => {
      await capture(blocks());
      const { default: Visualizer } = await import("./visualizer");
      const refreshClicks = vi.spyOn(Visualizer.prototype, "refreshClicks");
      click("play");
      setBpm("120");
      expect(refreshClicks).not.toHaveBeenCalled();
      end();
      const edited = [500, 500, 500, 500, 350];
      expect(refreshClicks.mock.lastCall?.[0].map(c => c.delay)).toEqual(edited);
      expect((await played()).delays).toEqual(edited);
    });

    test("leaves a recording's clicks alone", async () => {
      await take(blocks());
      click("play");
      setBpm("120");
      click("playing");
      expect((await played()).delays).toEqual(DELAYS);
    });
  });
});

describe("auto-play after a recording", () => {
  let workers: any[];

  beforeEach(() => {
    workers = [];
    vi.stubGlobal("Worker", class {
      postMessage() {}
      terminate() {}
      constructor() { workers.push(this); }
    });
  });

  async function recordTake(query: string) {
    await load(query);
    click("record");
    await vi.advanceTimersByTimeAsync(6000);
    click("recording");
    await vi.advanceTimersByTimeAsync(0);
  }
  const finish = () => workers[0].onmessage({ data: { points: [], done: true } });

  test("starts right after the pause with nothing to analyze", async () => {
    await recordTake("");
    await vi.advanceTimersByTimeAsync(500);
    expect(play).toHaveBeenCalledTimes(1);
  });

  test("waits for the pitch analysis", async () => {
    await recordTake("pitch-detection-enabled=true");
    await vi.advanceTimersByTimeAsync(60000);
    expect(play).not.toHaveBeenCalled();
    finish();
    await vi.advanceTimersByTimeAsync(500);
    expect(play).toHaveBeenCalledTimes(1);
  });

  test("turning pitch detection off mid-analysis lets it start", async () => {
    await recordTake("pitch-detection-enabled=true");
    document.getElementById("pitch-detection-enabled")!.click();
    await vi.advanceTimersByTimeAsync(600);
    expect(play).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["Play", () => click("play"), 1],
    ["a seek", () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "0" })), 0],
    ["a new recording", () => click("record"), 0],
    ["Basic mode", () => choose("basic"), 0],
  ])("%s during the analysis cancels it", async (_, act, plays) => {
    await recordTake("pitch-detection-enabled=true");
    act();
    await vi.advanceTimersByTimeAsync(0);
    finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(play).toHaveBeenCalledTimes(plays);
  });
});

// Two beats, a gap of four, and three more beats, at 60 bpm.
describe("a take with two recorded parts", () => {
  const MIDI = encodeURIComponent(encodeURIComponent("timeSig:4 notation:c4+d+e recEnable:false playEnable:true transpose:C"));
  const beats = (count: number) => `beats=count%253A${count}`;
  const BLOCKS = `auto-play=false&start=&metronome=bpm%253A60&midi=${MIDI}&record=&${beats(2)}&stop=&${beats(4)}&record=&${beats(3)}&stop=&done=`;
  const RECORDED_MS = 100 + 9000 + 350;

  async function record(ms: number) {
    click("record");
    await vi.advanceTimersByTimeAsync(ms);
  }

  async function playedClip() {
    const { PlaybackMetronome } = await import("./metronome");
    const metronome = vi.spyOn(PlaybackMetronome.prototype, "start").mockImplementation(() => {});
    click("play");
    const clip = metronome.mock.lastCall![1];
    click("playing");
    return clip;
  }

  const loadTake = async (query = "") => {
    await load(BLOCKS + query);
    const { default: Recorder } = await import("./recorder");
    vi.spyOn(Recorder.prototype, "getAudioBuffer").mockImplementation(() => realishAudioBuffer(RECORDED_MS));
  };

  test("plays as one recording without the gap", async () => {
    await loadTake();
    await record(12000);
    click("play");
    expect(play.mock.lastCall[0].duration).toBeCloseTo(5.9, 3);
  });

  test("keeps its click times when a MIDI block's Playback is switched", async () => {
    const delays = [1000, 1000, 450, 1000, 1000, 1000, 350];
    await loadTake();
    await record(12000);
    const before = await playedClip();
    expect(before.playClicks.map(c => c.delay)).toEqual(delays);
    expect(before.playClicks.flatMap(c => c.midiNotes ?? [])).toHaveLength(3);
    document.querySelector<HTMLInputElement>('#blocks [id$="-play-enable"]')!.click();
    const after = await playedClip();
    expect(after.playClicks.map(c => c.delay)).toEqual(delays);
    expect(after.playClicks.flatMap(c => c.midiNotes ?? [])).toHaveLength(0);
  });

  describe("with video", () => {
    let events: [string, number][];  // ms since the video last started

    beforeEach(() => {
      events = [];
      let startedAt = 0;
      const log = (name: string) => events.push([name, Math.round(performance.now() - startedAt)]);
      const tracks = [{ stop() {} }];
      const stream = { getTracks: () => tracks, getVideoTracks: () => tracks, getAudioTracks: () => [] };
      getUserMedia.mockImplementation(async ({ video }: any) => video ? stream : { ...stream, getTracks: () => [] });
      vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
      vi.stubGlobal("MediaStream", class { addTrack() {} });
      vi.stubGlobal("MediaRecorder", class {
        static isTypeSupported = () => true;
        state = "inactive";
        ondataavailable: any;
        onstop: any;
        start() { this.state = "recording"; startedAt = performance.now(); log("start"); }
        pause() { this.state = "paused"; log("pause"); }
        resume() { this.state = "recording"; log("resume"); }
        stop() {
          this.state = "inactive";
          log("stop");
          this.ondataavailable({ data: new Blob(["video"]) });
          this.onstop();
        }
      });
    });

    const expectPausedInGap = () => {
      expect(events.map(([name]) => name)).toEqual(["start", "pause", "resume", "stop"]);
      // A timer of 0 ms, which starts the video, runs after 1 ms.
      [0, 2450, 6000, RECORDED_MS].forEach((ms, i) => expect(Math.abs(events[i][1] - ms)).toBeLessThanOrEqual(1));
    };

    test("pauses it in the gap", async () => {
      await loadTake("&video-enabled=true");
      await record(12000);
      expectPausedInGap();
    });

    test("a take stopped early doesn't pause the next one", async () => {
      await loadTake("&video-enabled=true");
      await record(1100);
      click("recording");
      await vi.advanceTimersByTimeAsync(0);
      events.length = 0;
      await record(12000);
      expectPausedInGap();
    });

    test("a take stopped in the gap still has its video", async () => {
      await loadTake("&video-enabled=true");
      await record(4000);
      click("recording");
      await vi.advanceTimersByTimeAsync(0);
      expect((await playedClip()).videoBlob).not.toBeNull();
      expect(events.map(([name]) => name)).toEqual(["start", "pause", "stop"]);
    });
  });
});
