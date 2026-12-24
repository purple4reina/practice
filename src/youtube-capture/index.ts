import {
  formatTime, freshMarks, parseTime, parseYouTubeId, TimeMark, trimToRange, videoTimeAtSampleZero,
} from "./capture-math";

declare const bootstrap: any;
declare const YT: any;

// Capture starts this long before Start so the trim can find Start exactly.
const LEAD_IN_S = 1;
// ...and runs this long past Stop.
const TAIL_S = 0.3;
const MAX_CAPTURE_S = 20 * 60;  // captures are held uncompressed, ~23 MB a minute
// Give up if the video hasn't started playing from the right place by then.
const START_TIMEOUT_MS = 15000;
const CHUNK = 4096;

let apiReady: Promise<void> | null = null;
function loadPlayerApi(): Promise<void> {
  apiReady ??= new Promise<void>((resolve, reject) => {
    (window as any).onYouTubeIframeAPIReady = () => resolve();
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => {
      apiReady = null;  // let the next Load try again
      reject(new Error("The YouTube player couldn't be loaded."));
    };
    document.head.appendChild(script);
  });
  return apiReady;
}

const PLAYER_ERRORS: { [code: number]: string } = {
  2: "That doesn't look like a YouTube link.",
  5: "This video can't be played here.",
  100: "This video was removed or is private.",
  101: "The owner doesn't allow this video to be played outside YouTube.",
  150: "The owner doesn't allow this video to be played outside YouTube.",
};

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// The "Capture from YouTube" tool: a modal with a YouTube player that records
// this tab's audio from Start to Stop and hands it back as an AudioBuffer.
export default class YouTubeCapture {
  private modalEl = el<HTMLElement>("youtube-capture-modal");
  private modal = new bootstrap.Modal(this.modalEl);
  private urlInput = el<HTMLInputElement>("youtube-capture-url");
  private startInput = el<HTMLInputElement>("youtube-capture-start");
  private stopInput = el<HTMLInputElement>("youtube-capture-stop");
  private loadButton = el<HTMLButtonElement>("youtube-capture-load");
  private submit = el<HTMLButtonElement>("youtube-capture-submit");
  private errorEl = el<HTMLElement>("youtube-capture-error");
  private progress = el<HTMLElement>("youtube-capture-progress");
  private progressBar = el<HTMLElement>("youtube-capture-progress-bar");

  private player: any = null;
  private playerLoading: Promise<any> | null = null;
  private videoId: string | null = null;
  private capturing = false;
  private cancel: (() => void) | null = null;
  // Set while a capture is running, so a player error can end it.
  private failCapture: ((message: string) => void) | null = null;

  constructor(
    private audioContext: AudioContext,
    private onCaptured: (buffer: AudioBuffer) => void,
    // Silences the app's own sounds (playback, metronome, drone), which tab capture would record.
    private silenceApp: () => void,
  ) {
    const open = el<HTMLButtonElement>("youtube-capture-open");
    open.hidden = false;
    open.addEventListener("click", () => {
      bootstrap.Offcanvas.getInstance(el("offcanvasRight"))?.hide();
      this.modal.show();
    });

    this.modalEl.addEventListener("keydown", e => {
      // Keep typing in the modal away from the app's keyboard shortcuts (space records).
      e.stopPropagation();
      const typing = e.target instanceof HTMLInputElement;
      if (e.key === " " && !typing) {
        e.preventDefault();
        this.togglePlay();
      }
    });
    this.modalEl.addEventListener("shown.bs.modal", () => this.urlInput.focus());
    this.modalEl.addEventListener("hidden.bs.modal", () => {
      this.cancel?.();
      this.player?.pauseVideo?.();
    });

    this.loadButton.addEventListener("click", () => this.load());
    this.urlInput.addEventListener("keydown", e => { if (e.key === "Enter") this.load(); });
    el("youtube-capture-start-now").addEventListener("click", () => this.setToCurrent(this.startInput));
    el("youtube-capture-stop-now").addEventListener("click", () => this.setToCurrent(this.stopInput));
    this.submit.addEventListener("click", () => this.capture());
  }

  private showError(message: string | null) {
    this.errorEl.textContent = message ?? "";
    this.errorEl.hidden = !message;
  }

  private setCapturing(on: boolean) {
    this.capturing = on;
    this.submit.disabled = on;
    this.loadButton.disabled = on;
    this.urlInput.disabled = on;
    this.progress.hidden = !on;
    this.setProgress(0);
  }

  private setProgress(fraction: number) {
    const percent = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
    this.progressBar.style.width = `${percent}%`;
    this.progress.setAttribute("aria-valuenow", `${percent}`);
  }

  private togglePlay() {
    if (!this.player || this.capturing) return;
    if (this.player.getPlayerState() === YT.PlayerState.PLAYING) {
      this.player.pauseVideo();
    } else {
      this.player.playVideo();
    }
  }

  private async load() {
    if (this.capturing) return;
    this.showError(null);
    const id = parseYouTubeId(this.urlInput.value);
    if (!id) {
      this.showError("That doesn't look like a YouTube link.");
      return;
    }
    try {
      await loadPlayerApi();
    } catch (e) {
      this.showError((e as Error).message);
      return;
    }
    if (this.player) {
      this.player.cueVideoById(id);
      this.primeControls();
    } else {
      this.playerLoading ??= new Promise(resolve => {
        const p = new YT.Player("youtube-capture-player", {
          videoId: id,
          playerVars: { playsinline: 1 },
          events: {
            onReady: () => resolve(p),
            onError: (e: any) => this.onPlayerError(e.data),
          },
        });
      });
      this.player = await this.playerLoading;
      this.primeControls();
    }
    this.videoId = id;
    // Out of the text field, so space plays and pauses.
    this.urlInput.blur();
    this.modalEl.focus();
  }

  // YouTube's embedded player hides its timeline until the video has played
  // once. Play it silently for a moment and pause, so the timeline shows.
  private primeControls() {
    const player = this.player;
    player.mute();
    // The player API's removeEventListener doesn't reliably detach a listener,
    // so this one turns itself off.
    let done = false;
    const onState = (e: any) => {
      if (done || e.data !== YT.PlayerState.PLAYING) return;
      done = true;
      if (this.capturing) return;  // the capture is playing it now
      player.pauseVideo();
      player.seekTo(0, true);
      player.unMute();
    };
    player.addEventListener("onStateChange", onState);
    player.playVideo();
  }

  private onPlayerError(code: number) {
    const message = PLAYER_ERRORS[code] ?? "This video can't be played.";
    if (this.failCapture) {
      this.failCapture(message);
    } else {
      this.showError(message);
    }
  }

  private setToCurrent(input: HTMLInputElement) {
    if (this.player) input.value = formatTime(this.player.getCurrentTime());
  }

  private async capture() {
    if (this.capturing) return;
    this.showError(null);
    const start = parseTime(this.startInput.value);
    const stop = parseTime(this.stopInput.value);
    if (!this.player || !this.videoId) return this.showError("Load a video first.");
    if (start === null || stop === null) return this.showError("Start and Stop must be times like 2:30.");
    if (stop <= start) return this.showError("Stop must be after Start.");
    if (stop - start > MAX_CAPTURE_S) return this.showError("Captures can be at most 20 minutes long.");
    const duration = this.player.getDuration();
    if (duration > 0 && start >= duration) return this.showError(`The video is only ${formatTime(duration)} long.`);

    this.setCapturing(true);
    let stream: MediaStream | null = null;
    try {
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          preferCurrentTab: true,
          selfBrowserSurface: "include",
          systemAudio: "exclude",
        } as any);
      } catch {
        return this.showError("Capture was cancelled. Choose this tab when Chrome asks.");
      }
      // The modal was closed while Chrome's prompt was open.
      if (!this.modalEl.classList.contains("show")) return;
      stream.getVideoTracks().forEach(t => t.stop());
      if (stream.getAudioTracks().length === 0) {
        return this.showError("No audio came through. Keep \"Also share tab audio\" turned on.");
      }

      this.silenceApp();
      if (this.audioContext.state === "suspended") await this.audioContext.resume();
      const result = await this.record(stream, start, stop);
      if (typeof result === "string") return this.showError(result);
      if (!result) return;  // cancelled
      const [left, right] = result;
      if (!left.some(v => v !== 0)) {
        return this.showError("The capture was silent. Is the video muted?");
      }
      const buffer = this.audioContext.createBuffer(2, left.length, this.audioContext.sampleRate);
      buffer.copyToChannel(left, 0);
      buffer.copyToChannel(right, 1);
      this.modal.hide();
      this.onCaptured(buffer);
    } finally {
      stream?.getTracks().forEach(t => t.stop());
      this.setCapturing(false);
    }
  }

  // Plays the video from just before `start` to just after `stop` while
  // recording the tab, then trims the audio to exactly start..stop. Resolves
  // the audio, null if the modal is closed first, or an error message.
  private record(stream: MediaStream, start: number, stop: number): Promise<Float32Array[] | null | string> {
    const ctx = this.audioContext;
    const track = stream.getAudioTracks()[0];
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(CHUNK, 2, 2);
    const mute = ctx.createGain();
    mute.gain.value = 0;  // keeps the graph running without playing the capture twice
    source.connect(processor);
    processor.connect(mute);
    mute.connect(ctx.destination);

    const left: Float32Array[] = [];
    const right: Float32Array[] = [];
    const marks: TimeMark[] = [];
    let samples = 0;

    return new Promise(resolve => {
      let startTimer = 0;
      const teardown = () => {
        clearTimeout(startTimer);
        processor.onaudioprocess = null;
        track.onended = null;
        source.disconnect();
        processor.disconnect();
        mute.disconnect();
        this.player.pauseVideo();
        this.cancel = null;
        this.failCapture = null;
      };
      const fail = (message: string) => { teardown(); resolve(message); };
      const finish = () => {
        teardown();
        const fresh = freshMarks(marks);
        if (fresh.length === 0) return resolve("The video didn't play. Try again.");
        const join = (chunks: Float32Array[]) => {
          const out = new Float32Array(samples);
          let offset = 0;
          for (const c of chunks) { out.set(c, offset); offset += c.length; }
          return out;
        };
        const zero = videoTimeAtSampleZero(fresh, ctx.sampleRate);
        resolve(trimToRange([join(left), join(right)], ctx.sampleRate, zero, start, stop));
      };
      this.cancel = () => { teardown(); resolve(null); };
      this.failCapture = fail;
      track.onended = () => fail("Sharing was stopped before the capture finished.");
      startTimer = window.setTimeout(() => fail("The video didn't start playing. Try again."), START_TIMEOUT_MS);

      const from = Math.max(0, start - LEAD_IN_S);
      let started = false;
      processor.onaudioprocess = (e) => {
        const state = this.player.getPlayerState();
        const playing = state === YT.PlayerState.PLAYING;
        const time = this.player.getCurrentTime();
        if (!started) {
          if (state === YT.PlayerState.ENDED) return fail("The video ended before Start.");
          // Wait until the seek has landed, so no reading from before it counts.
          if (!playing || Math.abs(time - from) > 2) return;
          started = true;
          clearTimeout(startTimer);
        }
        // Keep only audio heard while playing: a pause to buffer would otherwise
        // add silence that the video clock doesn't count.
        if (playing) {
          const input = e.inputBuffer;
          left.push(new Float32Array(input.getChannelData(0)));
          right.push(new Float32Array(input.getChannelData(input.numberOfChannels > 1 ? 1 : 0)));
          samples += input.length;
          marks.push({ sample: samples, videoTime: time });
          this.setProgress((time - start) / (stop - start));
        }
        if (state === YT.PlayerState.ENDED || time >= stop + TAIL_S
            || samples / ctx.sampleRate > MAX_CAPTURE_S + LEAD_IN_S + TAIL_S) {
          finish();
        }
      };

      this.player.unMute();
      this.player.seekTo(from, true);
      this.player.playVideo();
    });
  }
}
