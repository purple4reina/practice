import { Click } from "./blocks/clicks";
import { ClipSettings, Clip } from "./clips";
import {
  boolSwitchControls,
  slideControls,
} from "./controls";
import { PART_PAUSE_MS, addPauses, joinsAfter } from "./part-pauses";
import { Synth } from "./synth";

interface ClickSound {
  hz: number,
  vol: number,
}

abstract class Metronome {
  private audioContext: AudioContext;
  private synth: Synth;

  private clickSounds: { [key: number]: ClickSound } = {
    1: { hz: 1000, vol: 2 },
    2: { hz: 900, vol: 2 },
    3: { hz: 800, vol: 1 },
    4: { hz: 700, vol: 1 },
    0: { hz: 0, vol: 0 },
  };

  private oscillatorType: OscillatorType = "square";
  private flashBox = document.getElementById("click-flash-box") as HTMLElement;

  private isPlaying: boolean = false;
  private schedulerTimer: ReturnType<typeof setTimeout> | undefined;
  private nextClickTime: number = 0;
  private clickIter: Iterator<Click> | null = null;
  private playbackRate: number = 1;
  private pitchMultiplier: number = 1;
  private skipBefore: number = -Infinity; // clicks due before this (ctx seconds) stay silent
  private activeMidiNodes: { masterGain: GainNode, oscillators: OscillatorNode[] }[] = [];

  private scheduleLookahead: number = 25.0; // Look ahead 25ms
  private scheduleInterval: number = 25.0; // Schedule every 25ms

  public enabled;
  protected clickSilencing = () => 0;
  protected flash = () => false;
  protected maxLateSec = Infinity; // clicks later than this are dropped

  constructor(audioContext: AudioContext, enabled: () => boolean) {
    this.audioContext = audioContext;
    this.synth = new Synth(audioContext);
    this.enabled = enabled;
  }

  private createClickSound(when: number, click: Click) {
    if (this.enabled()) {
      // Show flash even if volume all the way down or click is silenced
      if (this.flash()) {
        const delay = Math.max((when - this.audioContext.currentTime) * 1000, 0);
        setTimeout(() => this.flashBox.hidden = false, delay);
        setTimeout(() => this.flashBox.hidden = true, delay + 50);
      }

      // Random click silencing — skips both the click sound and MIDI for this beat
      if (click.recording && Math.random() * 100 < this.clickSilencing()) {
        return;
      }

      const clickSound = this.clickSounds[click.level];
      if (clickSound.vol > 0) {
        this.synth.scheduleClick(when, clickSound.hz, clickSound.vol, this.oscillatorType);
      }
    }

    // Schedule any MIDI notes attached to this click — independent of metronome enabled
    if (click.midiNotes) {
      for (const note of click.midiNotes) {
        const noteWhen = when + note.offsetMs / this.playbackRate / 1000;
        const noteDuration = note.durationMs / this.playbackRate / 1000;
        this.scheduleMidiNote(noteWhen, note.frequency * this.pitchMultiplier, noteDuration);
      }
    }
  }

  private scheduleMidiNote(when: number, frequency: number, durationSec: number): void {
    const nodeSet = this.synth.scheduleNote(when, frequency, durationSec);

    // Track this note so stop() can cancel it if needed
    this.activeMidiNodes.push(nodeSet);

    // Auto-remove from tracking list once the note has naturally finished
    const duration = Math.max(durationSec, 0.02);
    const cleanupDelay = Math.max((when - this.audioContext.currentTime + duration + 0.1) * 1000, 0);
    setTimeout(() => {
      const idx = this.activeMidiNodes.indexOf(nodeSet);
      if (idx !== -1) this.activeMidiNodes.splice(idx, 1);
    }, cleanupDelay);
  }

  private scheduler = (): void => {
    if (!this.clickIter) return;
    while (this.nextClickTime < this.audioContext.currentTime + (this.scheduleLookahead / 1000)) {
      const { value, done } = this.clickIter.next();
      if (done) return;
      const late = this.audioContext.currentTime - this.nextClickTime;
      if (this.nextClickTime >= this.skipBefore && late <= this.maxLateSec) {
        this.createClickSound(this.nextClickTime, value);
      }
      this.nextClickTime += (value.delay / this.playbackRate / 1000);
    }

    if (this.isPlaying) {
      this.schedulerTimer = setTimeout(this.scheduler, this.scheduleInterval);
    }
  };

  // `skipBefore`: clicks due before this audio-context time are passed over
  // silently, so playback that starts mid-clip doesn't sound them all at once.
  _start(startTime: number, clicks: Iterable<Click>, playbackRate: number, pitchMultiplier: number = 1, skipBefore: number = -Infinity) {
    if (this.isPlaying) {
      this.stop();
    }

    this.nextClickTime = startTime;
    this.clickIter = clicks[Symbol.iterator]();
    this.playbackRate = playbackRate;
    this.pitchMultiplier = pitchMultiplier;
    this.skipBefore = skipBefore;
    this.isPlaying = true;
    this.scheduler();
  }

  // Natural end of a session: stop scheduling, but let MIDI notes already in
  // flight (e.g. the one on the closing downbeat) sound out their own duration.
  finish(): void {
    this.isPlaying = false;
    clearTimeout(this.schedulerTimer);
  }

  // Hard stop: silences everything immediately.
  stop(): void {
    this.finish();
    const now = this.audioContext.currentTime;
    for (const { masterGain, oscillators } of this.activeMidiNodes) {
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(0, now);
      for (const osc of oscillators) {
        try { osc.stop(now); } catch (_) {}
      }
    }
    this.activeMidiNodes = [];
  }
}

export class RecordingMetronome extends Metronome {
  public flash = boolSwitchControls("rec-click-flash", { initial: false });
  public clickSilencing = slideControls("rec-silencing", {
    initial: 0,
    min: 0,
    max: 100,
    step: 1,
    valueSuffix: "%",
    label: "Random Click Silencing",
  });

  constructor(audioContext: AudioContext) {
    super(audioContext, boolSwitchControls("rec-metronome-enabled", { initial: true }));
  }

  start(startTime: number, clipSettings: ClipSettings) {
    super._start(
      startTime + clipSettings.recordingPrelay / 1000,  // in seconds
      clipSettings.recordClicks,
      clipSettings.recordSpeed,
    );
  }
}

export class PlaybackMetronome extends Metronome {
  constructor(audioContext: AudioContext) {
    super(audioContext, boolSwitchControls("play-metronome-enabled", { initial: true }));
  }

  start(audioStartTime: number, clip: Clip, playbackRate: number, offsetMs: number = 0) {
    const startTime = audioStartTime + (clip.clickOffsetMs - offsetMs) / playbackRate / 1000;
    const clickRate = playbackRate * clip.recordSpeed;
    const passed = clip.joinsMs.length - joinsAfter(clip.joinsMs, offsetMs).length;
    const clicks = addPauses(clip.playClicks.filter(c => c.recording), PART_PAUSE_MS * clickRate, passed);
    super._start(startTime, clicks, clickRate, playbackRate, audioStartTime - 0.001);
  }
}

// Basic mode's metronome: always audible, and runs until stopped. If the page
// stalls it drops the clicks it missed rather than sounding them all at once.
export class EndlessMetronome extends Metronome {
  protected maxLateSec = 0.1;

  constructor(audioContext: AudioContext, flash: () => boolean, clickSilencing: () => number) {
    super(audioContext, () => true);
    this.flash = flash;
    this.clickSilencing = clickSilencing;
  }

  start(startTime: number, clicks: Iterable<Click>) {
    super._start(startTime, clicks, 1);
  }
}
