import BasicMetronome from "./basic/basic-metronome";
import BasicTuner from "./basic/basic-tuner";
import BlockManager from "./blocks";
import Drone from "./drone";
import CustomClicksBlock from "./blocks/custom-clicks-block";
import LatencyCompensator from "./latency";
import PlayerDevice from "./player";
import RecorderDevice, { MAX_RECORDING_MINUTES } from "./recorder";
import Saves from "./saves/saves";
import Tapper from "./tapper";
import VideoPlayerDevice from "./video-player";
import VideoRecorderDevice from "./video-recorder";
import Visualizer from "./visualizer";
import googleLogin, { googleSignOut } from "./login";
import QueryParams from "./query-params";
import { addTooltip } from "./bootstrap";
import { Mode, initModes, isBasicMode } from "./mode";
import { cutAudio } from "./cuts";
import { recordingPadControls } from "./recording-pads";
import { syncEnabled } from "./saves/firebase-config";
import {
  ClipSettings,
  Clip,
} from "./clips";
import {
  PlayRecordControls,
  boolSwitchControls,
  fractionControls,
  keepOneOn,
  slideControls,
} from "./controls";
import {
  EndlessMetronome,
  RecordingMetronome,
  PlaybackMetronome,
} from "./metronome";
import {
  initializeMonitoring,
  sendPlaybackEvent,
  sendRecordingEvent,
} from "./monitoring";
import {
  sleep,
} from "./utils";
import { LoudnessAnalyzer } from "./visualizer/loudness-analyzer";

const monitoringEnabled =
  window.location.hostname === "purple4reina.github.io" || import.meta.env.VITE_ENABLE_MONITORING === 'true';
if (monitoringEnabled) {
  initializeMonitoring();
}
if (monitoringEnabled || syncEnabled) {
  googleLogin({ monitoring: monitoringEnabled, sync: syncEnabled });
}

if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
  document.body.classList.add('touch-mode');
}

document.querySelectorAll('[data-bs-toggle="tooltip"]').forEach(el => addTooltip(el));

class WebAudioRecorderController {
  private audioContext = new AudioContext();
  private recorder = new RecorderDevice(this.audioContext);
  private player = new PlayerDevice(this.audioContext);
  private blockManager = new BlockManager();
  private recordingMetronome = new RecordingMetronome(this.audioContext);
  private playbackMetronome = new PlaybackMetronome(this.audioContext);
  private basicMetronome = new BasicMetronome(
    this.audioContext,
    new EndlessMetronome(this.audioContext, this.recordingMetronome.flash, this.recordingMetronome.clickSilencing),
  );
  private basicTuner: BasicTuner;
  private visualizer = new Visualizer(this.audioContext);
  private audioLatencyCompensator = new LatencyCompensator("audio-latency-compensator", "latency-compensation", 145);
  private videoLatencyCompensator = new LatencyCompensator("video-latency-compensator", "video-latency-compensation", 0);
  private pads = recordingPadControls(this.audioLatencyCompensator.getLatency);
  private videoRecorder = new VideoRecorderDevice();
  private videoPlayer = new VideoPlayerDevice();

  // tools
  private drone = new Drone(this.audioContext);

  private startRecordingTimeout: number = 0;
  private stopRecordingTimeout: number = 0;
  private stopTimeout: number = 0;
  private videoGapTimeouts: number[] = [];  // pause and resume the video between the recorded parts
  private autoPlayPending = false; // waiting for the analysis, or the pause after it
  private autoPlayTimeout: number = 0;
  private videoStopPromise: Promise<Blob | null> | null = null;

  private clipSettings: ClipSettings;
  private clip: Clip | null = null;
  private addingBlock: CustomClicksBlock | null = null;
  private recording = false;
  private gettingReady = false;  // record() was called, but isn't shown as recording yet
  private microphone: Promise<boolean> | null = null;  // null until it is asked for, and again if that fails
  private capturing = false;  // the microphone (and camera) setup has been started
  private recordingMessage = document.getElementById("recording-message") as HTMLElement;
  private addingClicksLabel = document.getElementById("adding-clicks-label") as HTMLElement;

  private recordSpeed = slideControls("rec-speed", {
    initial: 100,
    min: 1,
    max: 100,
    step: 1,
    valueSuffix: "%",
    label: "Recording Speed",
  });
  private playbackSpeed = fractionControls("playback", {
    initNum: 1, initDen: 4, arrowKeys: true, onChange: speed => this.visualizer.setPlaybackRate(speed),
  });
  private playRecordControls = new PlayRecordControls();
  private autoPlay = boolSwitchControls("auto-play", { initial: true });
  private skipSilence = boolSwitchControls("skip-silence", { initial: false });
  private videoEnabled = boolSwitchControls("video-enabled", { initial: false });

  constructor() {
    new Tapper();
    this.playRecordControls.initializeEventListeners({
      record: this.record.bind(this),
      stopRecording: this.stopRecording.bind(this),
      play: this.play.bind(this),
      stopPlaying: this.stopPlaying.bind(this),
      toStart: () => this.seek(0),
      toggleBasic: () => this.basicMetronome.toggle(),
    });
    this.recorder.onMaxLength = () => {
      this.showRecordingMessage(`The recording stopped because it reached the limit of ${MAX_RECORDING_MINUTES} minutes.`);
      void this.stopRecording();
    };
    this.recorder.onMicrophoneLost = () => {
      if (!this.recording) return;  // the next recording opens it again
      this.showRecordingMessage("The recording stopped because the microphone was disconnected or blocked.");
      void this.stopRecording();
    };
    this.visualizer.setPlaybackRate(this.playbackSpeed());
    this.visualizer.onSeek = ms => this.seek(ms);
    this.visualizer.onAnalysisReady = () => this.tryAutoPlay();
    this.clipSettings = this.getClipSettings();

    document.getElementById("download")?.addEventListener("click", () => {
      this.clip ? this.clip.download() : console.error("No clip available for download");
    });

    if (import.meta.env.MODE !== "ios" && "getDisplayMedia" in (navigator.mediaDevices ?? {})) {
      import("./youtube-capture")
        .then(({ default: YouTubeCapture }) =>
          new YouTubeCapture(
            this.audioContext,
            buffer => this.loadCapturedClip(buffer),
            () => { this.cancelAutoPlay(); this.endPlaying(false); this.drone.silence(); },
          ))
        .catch(e => console.warn("YouTube capture unavailable", e));
    }

    this.setupVideoExpandButton();

    document.getElementById("skip-silence")?.addEventListener("click", () => {
      if (this.clip && !this.visualizer.isPlaying()) {
        this.visualizer.drawVisualization(this.clip, this.silenceOffsetMs());
        this.visualizer.setCursorMs(0); // the clip's start moved, so the old cursor means nothing
      }
    });

    this.setupTunerToggle("tuner-enabled");
    this.setupTunerToggle("pitch-detection-enabled");

    this.blockManager.onPlaybackChanged = () => this.refreshPlayClicks();
    this.blockManager.onAddClicksToggle = block => this.toggleAddClicks(block);
    document.addEventListener("keydown", e => { if (e.key === "Escape") this.stopAddClicks(); });
    this.blockManager.onBlocksChanged = () => {
      // The block in add mode was removed.
      if (this.addingBlock && !this.blockManager.blocksOfType("clicks").includes(this.addingBlock)) {
        this.stopAddClicks();
      }
      this.followBlocks();
    };

    initModes(mode => this.onModeChange(mode));
    this.basicTuner = new BasicTuner(this.audioContext, () => this.recorder.getMediaStream());
    keepOneOn("basic-metronome-enabled", "basic-tuner-enabled");
    if (!isBasicMode()) this.setupCapture();

    const unlockAudio = () => {
      this.audioContext.resume();
      document.removeEventListener('touchstart', unlockAudio);
      document.removeEventListener('click', unlockAudio);
    };
    document.addEventListener('touchstart', unlockAudio);
    document.addEventListener('click', unlockAudio);
  }

  // Asks for the microphone, and the camera if video is on. Basic mode never
  // records (its tuner opens its own microphone), so this waits until Scientific mode is first shown.
  private setupCapture(): void {
    if (this.capturing) return;
    this.capturing = true;
    void this.openMicrophone();
    this.setupVideoToggle();
  }

  // Whether the microphone can be used. Waits while the browser is still asking
  // for it, and asks again if it couldn't be opened last time or was lost since.
  private openMicrophone(): Promise<boolean> {
    if (this.recorder.microphoneLost()) this.microphone = null;
    this.microphone ??= this.recorder.initialize().then(() => true, error => {
      console.error("Failed to initialize recorder:", error);
      this.microphone = null;
      return false;
    });
    return this.microphone;
  }

  // Stops whatever the mode being left was doing.
  private onModeChange(mode: Mode): void {
    this.basicTuner.update();
    if (mode === "scientific") {
      this.basicMetronome.stop();
      this.setupCapture();
      return;
    }
    this.stopAddClicks();
    this.cancelAutoPlay();
    if (this.recording) void this.stopRecording();
    if (this.visualizer.isPlaying()) this.stopPlaying();
  }

  // Auto-plays the new clip, once everything shown for it has been analyzed.
  private autoPlaySoon(): void {
    if (isBasicMode()) return;
    this.autoPlayPending = true;
    this.tryAutoPlay();
  }

  private tryAutoPlay(): void {
    clearTimeout(this.autoPlayTimeout);
    if (!this.autoPlayPending || !this.visualizer.analysisReady()) return;
    this.autoPlayTimeout = window.setTimeout(() => {
      // Something may have been turned on since; onAnalysisReady tries again.
      if (this.visualizer.analysisReady()) this.play();
    }, 500);
  }

  private cancelAutoPlay(): void {
    this.autoPlayPending = false;
    clearTimeout(this.autoPlayTimeout);
  }

  private setupVideoToggle(): void {
    const videoToggle = document.getElementById("video-enabled") as HTMLInputElement | null;
    if (!videoToggle) return;
    videoToggle.addEventListener("click", () => this.handleVideoToggle());
    if (this.videoEnabled()) {
      this.handleVideoToggle();
    }
  }

  private async handleVideoToggle(): Promise<void> {
    const videoCol = document.getElementById("video-col");
    if (this.videoEnabled()) {
      if (!this.videoRecorder.isInitialized()) {
        try {
          await this.videoRecorder.initialize();
          if (!this.videoEnabled()) return this.releaseCamera();  // turned off while opening
          this.videoPlayer.setLiveStream(this.videoRecorder.getMediaStream());
        } catch (err) {
          console.error("Failed to initialize video recorder:", err);
          const toggle = document.getElementById("video-enabled") as HTMLInputElement;
          toggle.checked = false;
          toggle.dispatchEvent(new Event("click"));
          return;
        }
      }
      if (videoCol) videoCol.hidden = false;
      const saved = QueryParams.get("video-expanded");
      const expanded = saved === null ? true : saved === "true";
      this.setVideoExpanded(expanded, false);
    } else {
      if (videoCol) videoCol.hidden = true;
      this.setVideoExpanded(false, false);
      this.releaseCamera();
    }
  }

  // Turns the camera off if Video is off. A take that is using it keeps it until
  // endRecording() calls this again.
  private releaseCamera(): void {
    if (this.videoEnabled() || (this.recording && this.clipSettings.videoEnabled)) return;
    this.videoRecorder.release();
    this.videoPlayer.setLiveStream(null);
  }

  private setupVideoExpandButton(): void {
    const btn = document.getElementById("video-expand-toggle");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const videoCol = document.getElementById("video-col");
      const isExpanded = videoCol?.classList.contains("expanded") ?? false;
      this.setVideoExpanded(!isExpanded);
    });
  }

  private setVideoExpanded(expanded: boolean, persist: boolean = true): void {
    const videoCol = document.getElementById("video-col");
    const btnIcon = document.querySelector("#video-expand-toggle i");
    if (!videoCol) return;
    videoCol.classList.toggle("expanded", expanded);
    document.body.classList.toggle("video-expanded", expanded);
    if (btnIcon) {
      btnIcon.classList.toggle("bi-fullscreen", !expanded);
      btnIcon.classList.toggle("bi-fullscreen-exit", expanded);
    }
    if (persist) {
      QueryParams.set("video-expanded", expanded.toString());
    }
  }

  private setupTunerToggle(toggleId: string): void {
    const toggle = document.getElementById(toggleId) as HTMLInputElement | null;
    if (!toggle) return;
    toggle.addEventListener("click", () => {
      // Defer so the checkbox's own toggle animation isn't blocked by copying a
      // long clip for the analysis.
      setTimeout(() => {
        if (!this.clip) return;
        try {
          this.visualizer.refreshIntonation(this.clip, this.silenceOffsetMs());
        } catch (err) {
          console.error(`Failed to refresh tuner visualization for ${toggleId}:`, err);
          toggle.checked = !toggle.checked;
          toggle.dispatchEvent(new Event("click"));
        }
      }, 0);
    });
  }

  private silenceOffsetMs(): number {
    return (this.clip && this.skipSilence()) ? this.clip.silenceOffsetMs : 0;
  }

  // A MIDI block's Playback was switched.
  private refreshPlayClicks(): void {
    if (!this.clip) return;
    this.clip.playClicks = this.clip.captured ? this.blockManager.playClicks() : this.clip.currentPlayClicks();
  }

  // A captured clip wasn't recorded against the blocks, so its clicks follow
  // the blocks as they're edited. A recording keeps the clicks it was made with.
  // Edits made during playback wait until it ends.
  private followBlocks(): void {
    if (!this.clip?.captured || this.visualizer.isPlaying()) return;
    this.clip.playClicks = this.blockManager.playClicks();
    this.visualizer.refreshClicks(this.clip.playClicks);
  }

  private getClipSettings(): ClipSettings {
    const currentPlayClicks = this.blockManager.playClicksForTake();
    const settings = new ClipSettings(
      this.blockManager.recordClicks(),
      currentPlayClicks(),
      this.recordSpeed() / 100,
      this.audioLatencyCompensator.getLatency(),
      this.videoEnabled() && this.videoRecorder.isInitialized(),
      this.videoLatencyCompensator.getLatency(),
      this.pads.prelay(),
      this.pads.postlay(),
    );
    settings.currentPlayClicks = currentPlayClicks;
    return settings;
  }

  private showRecordingMessage(message: string | null): void {
    this.recordingMessage.textContent = message ?? "";
    this.recordingMessage.hidden = !message;
  }

  async record(): Promise<void> {
    if (this.gettingReady) return;  // a second run would overwrite the first one's timers
    this.gettingReady = true;
    this.cancelAutoPlay();
    this.showRecordingMessage(null);
    try {
      if (!await this.openMicrophone()) {
        this.showRecordingMessage("Recording can't use the microphone. Allow it, then press record again.");
        return;
      }
      if (isBasicMode() || this.visualizer.isPlaying()) return;  // moved on while the browser was asking
      await this.startRecording();
    } finally {
      this.gettingReady = false;
    }
  }

  private async startRecording(): Promise<void> {
    this.stopAddClicks();
    this.cancelAutoPlay();
    this.recording = true;
    if (this.audioContext.state === "suspended") {
      await this.audioContext.resume();
    }

    this.videoPlayer.stop();
    await this.recorder.reset();
    this.videoRecorder.reset();
    this.videoStopPromise = null;
    this.stopMetronomes();
    this.visualizer.clear();
    await sleep(100);
    if (isBasicMode() || this.recorder.microphoneLost()) return;  // changed while getting ready

    this.clipSettings = this.getClipSettings();

    this.recordingMetronome.start(this.audioContext.currentTime, this.clipSettings);

    this.startRecordingTimeout = window.setTimeout(() => {
      const audioStartPerfTime = performance.now();
      this.recorder.start();
      if (this.clipSettings.videoEnabled) {
        this.videoRecorder.start(audioStartPerfTime, this.recorder.getMediaStream());
      }
    }, this.clipSettings.startRecordingDelay);
    this.stopRecordingTimeout = window.setTimeout(() => {
      // Deliberately not awaited so the recorder's flush can't delay the video
      // stop; stopRecording() awaits this same in-flight stop before it reads
      // the buffer.
      void this.recorder.stop();
      if (this.clipSettings.videoEnabled && !this.videoStopPromise) {
        this.videoStopPromise = this.videoRecorder.stop();
      }
    }, this.clipSettings.stopRecordingDelay);
    // The audio recorder runs through the gaps, which endRecording() cuts out.
    this.videoGapTimeouts = [];
    if (this.clipSettings.videoEnabled) {
      const { startRecordingDelay, audioCuts } = this.clipSettings;
      for (const { fromMs, toMs } of audioCuts) {
        this.videoGapTimeouts.push(
          window.setTimeout(() => this.videoRecorder.pause(), startRecordingDelay + fromMs),
          window.setTimeout(() => this.videoRecorder.resume(), startRecordingDelay + toMs),
        );
      }
    }
    this.stopTimeout = window.setTimeout(() => this.endRecording(true), this.clipSettings.stopDelay);
    this.playRecordControls.markRecording();
  }

  // User-initiated stop. Bound straight to click/keyboard listeners, so it takes no
  // arguments (a stray event object must never read as `natural`).
  async stopRecording(): Promise<void> {
    await this.endRecording(false);
  }

  // `natural`: the scheduled end of a take rather than the user cutting it short, so
  // a MIDI note still sounding (the one on the closing downbeat) is left to finish.
  private async endRecording(natural: boolean): Promise<void> {
    clearTimeout(this.startRecordingTimeout);
    clearTimeout(this.stopRecordingTimeout);
    clearTimeout(this.stopTimeout);
    this.videoGapTimeouts.forEach(timeout => clearTimeout(timeout));
    // ensure recorder is stopped, when space bar hit before stop recorder detay
    await this.recorder.stop();
    this.stopMetronomes(natural);
    this.playRecordControls.markStopped();

    if (this.clipSettings.videoEnabled && !this.videoStopPromise) {
      this.videoStopPromise = this.videoRecorder.stop();
    }
    const videoBlob = this.videoStopPromise ? await this.videoStopPromise : null;
    this.videoStopPromise = null;

    this.recording = false;
    this.releaseCamera();
    const recorded = this.recorder.getAudioBuffer();
    const audioBuffer = recorded && cutAudio(this.audioContext, recorded, this.clipSettings.audioCuts);
    if (audioBuffer) {
      this.stopAddClicks();  // a recording replaces the captured clip
      this.clip = new Clip(this.clipSettings, audioBuffer);
      this.clip.silenceOffsetMs = LoudnessAnalyzer.findFirstSoundMs(audioBuffer);
      if (videoBlob) {
        this.clip.videoBlob = videoBlob;
        this.clip.videoOffsetMs = this.videoRecorder.getVideoOffsetMs();
        this.clip.videoFileExtension = this.videoRecorder.getFileExtension();
      }
      sendRecordingEvent({ duration: this.clip.audioBuffer.duration });
    }
    if (this.clip) {
      this.visualizer.drawVisualization(this.clip, this.silenceOffsetMs());
      if (audioBuffer) this.visualizer.setCursorMs(0);
    }
    if (audioBuffer && this.autoPlay()) {
      this.autoPlaySoon();
    }
  }

  // Add mode: clicks on the waveform add clicks to one Custom Clicks block.
  private toggleAddClicks(block: CustomClicksBlock): void {
    if (this.addingBlock === block) return this.stopAddClicks();
    if (this.recording) {
      block.showNotice("Not while recording.");
      return;
    }
    if (!this.clip?.captured) {
      block.showNotice("Capture a clip from YouTube first.");
      return;
    }
    this.stopAddClicks();
    this.addingBlock = block;
    block.setAddMode(true);
    this.addingClicksLabel.hidden = false;
    this.visualizer.setClickHandler(offsetMs => {
      const blockStart = this.blockManager.blockStartMs(block);
      if (blockStart !== null) block.addClickAt(offsetMs - blockStart);
    });
  }

  private stopAddClicks(): void {
    this.addingBlock?.setAddMode(false);
    this.addingBlock = null;
    this.visualizer.setClickHandler(null);
    this.addingClicksLabel.hidden = true;
  }

  // Installs captured audio (Capture from YouTube) as the current clip, as
  // endRecording() does for a recording.
  private loadCapturedClip(audioBuffer: AudioBuffer): void {
    this.endPlaying(false);
    this.showRecordingMessage(null);
    this.clipSettings = this.getClipSettings();
    this.clip = Clip.fromCapture(this.clipSettings, audioBuffer);
    this.clip.silenceOffsetMs = LoudnessAnalyzer.findFirstSoundMs(audioBuffer);
    this.visualizer.drawVisualization(this.clip, this.silenceOffsetMs());
    this.visualizer.setCursorMs(0);
    if (this.autoPlay()) {
      this.autoPlaySoon();
    }
  }

  play() {
    this.cancelAutoPlay();
    if (!this.clip?.audioBuffer) {
      console.error("No audio buffer available for playback");
      this.playRecordControls.reset();
      return;
    }

    this.stopMetronomes();

    const playbackSpeed = this.playbackSpeed();
    // Where in the buffer playback starts: past the trimmed silence, then the time bar's cursor.
    const startMs = this.visualizer.playStartMs();
    const offsetMs = this.silenceOffsetMs() + startMs;
    const startTime = this.player.play(this.clip.audioBuffer, playbackSpeed, () => {
      this.endPlaying(true);
    }, offsetMs / 1000, this.clip.joinsMs);

    this.playbackMetronome.start(startTime, this.clip, playbackSpeed, offsetMs);

    if (this.clip.videoBlob) {
      this.videoPlayer.play(
        this.clip.videoBlob,
        playbackSpeed,
        this.audioContext,
        startTime,
        this.clip.videoOffsetMs + offsetMs,
        this.videoLatencyCompensator.getLatency(),
        this.clip.joinsMs.map(ms => ms - offsetMs),
      ).catch(err => console.error("Video playback error:", err));
    }

    this.visualizer.startPlayback(playbackSpeed, startMs);
    sendPlaybackEvent({ duration: this.clip.audioBuffer.duration, playbackSpeed });
    this.playRecordControls.markPlaying();
  }

  // User-initiated stop; see stopRecording() for why this takes no arguments.
  stopPlaying(): void {
    this.endPlaying(false);
  }

  // Moves the time bar cursor; during playback, playback restarts from there.
  private seek(ms: number): void {
    if (this.recording || !this.clip) return;
    this.cancelAutoPlay();
    const wasPlaying = this.visualizer.isPlaying();
    if (wasPlaying) this.endPlaying(false);
    this.visualizer.setCursorMs(ms);
    // A seek to the very end stops there, rather than Play's restart from the top.
    if (wasPlaying && ms < this.visualizer.durationMs()) this.play();
  }

  // `natural`: the buffer played out on its own, so a MIDI note still sounding (the
  // one on the closing downbeat, which lands within `latency` of the buffer's end)
  // is left to finish rather than being zeroed.
  private endPlaying(natural: boolean): void {
    this.player.stop();
    this.videoPlayer.stop();
    this.stopMetronomes(natural);
    this.visualizer.stopPlayback(natural);
    this.followBlocks();
    this.playRecordControls.markStopped();
  }

  private stopMetronomes(natural: boolean = false) {
    if (natural) {
      this.recordingMetronome.finish();
      this.playbackMetronome.finish();
    } else {
      this.recordingMetronome.stop();
      this.playbackMetronome.stop();
    }
  }
}

// Initialize the controller when the page is completely loaded
let saves: Saves;
window.addEventListener("load", () => {
  new WebAudioRecorderController();
  saves = new Saves();
  if (syncEnabled) {
    import("./saves/cloud").then(cloud => {
      saves.enableSync(() => {
        cloud.signOut();
        googleSignOut();
      });
      cloud.onAuthChange(session => saves.setSession(session));
    }).catch(e => console.warn("cloud sync unavailable", e));
  }
})
