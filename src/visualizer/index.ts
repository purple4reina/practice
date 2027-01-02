import { Click } from "../blocks/clicks";
import { Clip } from "../clips";
import { sharpNoteName } from "../pitch";
import { PART_PAUSE_MS } from "../part-pauses";
import QueryParams from "../query-params";
import {
  LoudnessAnalyzer,
  LoudnessData,
} from './loudness-analyzer';
import {
  Tuner,
  IntonationData,
} from './tuner';
import { noteDisplayName } from '../pitch-track';
import {
  onsetMarkerColor,
  pitchColor,
} from './pitch-colors';
import TimeBar from './time-bar';
import {
  SpectrogramResult,
  SPECTROGRAM_BINS,
  binMidi,
} from './spectrogram';
import {
  loudBinRange,
  renderSpectrogram,
} from './spectrogram-view';

type VisualizationType = 'waveform' | 'spectrogram' | 'none';

const SPECTROGRAM_HOP_MS = 5.8; // ~256 samples at 44.1 kHz

const WIDTH = 800; // canvas pixels; CSS scales the canvas to the page
const HEIGHT = 300;
const MIN_GAP_PX = 6; // so that boxes stay apart when the pause between them is too short to see, in CSS pixels
const POSITION_LINE_WIDTH = 2;
const SAME_MS = 0.001; // closer than this is the same time, after rounding
const BACKGROUND_COLOR = '#f8f9fa';
const WAVEFORM_COLOR = '#a55dfc';
const GRID_COLOR = '#babcbf';
const SCROLL_THRESHOLD_MS = 15000; // recordings longer than this scroll
const VIEWPORT_MS = 10000; // how much of a scrolling recording shows at first
const MIN_ZOOM_MS = 500; // least and most time that zooming can show
const MAX_ZOOM_MS = 30000;

type Point = [x: number, y: number];

// A visible loudness point's pitch wash: the rgba fill plus the note name (with
// octave, e.g. "C4") it came from, so repeated-note onsets can be detected.
interface WaveformPitch {
  color: string;
  note: string;
}

// Ctrl+wheel (trackpad pinch) zoom step, applied as WHEEL_ZOOM_SENSITIVITY ** deltaY per
// event. deltaY is clamped to WHEEL_ZOOM_MAX_DELTA first so no single anomalous/large event
// can jump the zoom to an extreme in one step.
const WHEEL_ZOOM_SENSITIVITY = 1.01;
const WHEEL_ZOOM_MAX_DELTA = 60;
// Largest single-event zoom step allowed, shared with touch-pinch so a distance-tracking
// glitch (currentDistance briefly reading near zero) can't jump the zoom to an extreme either.
const MAX_SINGLE_STEP_ZOOM_FACTOR = Math.pow(WHEEL_ZOOM_SENSITIVITY, WHEEL_ZOOM_MAX_DELTA);

export default class Visualizer {
  private canvas = document.getElementById('waveform-canvas') as HTMLCanvasElement;
  private ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
  private timeBar = new TimeBar(document.getElementById('time-bar') as HTMLElement);

  // external analyzers
  private tuner;
  private loudnessAnalyzer = LoudnessAnalyzer;

  private loudnessData: LoudnessData[] = [];
  private maxLoudness: number = 0; // loudest value in loudnessData
  private intonationData: IntonationData | null = null;
  private intonationCache: { clip: Clip; offsetSamples: number; data: IntonationData } | null = null;
  private clicks: Click[] = [];
  private recordSpeed: number = 1;
  private latency: number = 0;
  private joins: number[] = []; // where the recorded parts meet, in clip ms
  private gapsDiv = document.getElementById('part-gaps') as HTMLElement;
  private gapLine = document.getElementById('gap-line') as HTMLElement;
  private playbackStartTime: number = 0;
  private playbackStartMs: number = 0; // where on the timeline playback started
  private playbackRate: number = 1;
  private nextPlaybackRate: number | null = null; // chosen during playback, for after it
  private isPlaybackActive: boolean = false;
  private animationFrameId: number | null = null;

  private clickLines: { [key: number]: string } = {
    1: '#f50505',  // red
    2: '#2905f5',  // blue
    3: '#02b025',  // green
    4: '#000000',  // black
  }

  // Viewport/scrolling properties. These are times on the timeline, which also has the
  // pauses between the recorded parts: see toTimeline().
  private isScrollingEnabled: boolean = false;
  private viewStartTime: number = 0; // Start time of current viewport in ms
  private viewDuration: number = VIEWPORT_MS; // Duration of viewport in ms
  private totalDuration: number = 0; // Total duration of the recording
  private playbackMarkerPosition: number = 0.33; // Position where marker stops and scrolling begins (0-1)

  // Drag/navigation properties
  private isDragging: boolean = false;
  private dragStartX: number = 0;
  private dragStartViewTime: number = 0;

  // Zoom/pinch properties
  private isZooming: boolean = false;
  private lastPinchDistance: number = 0;
  private pinchCenterX: number = 0;
  private scheduledDurationMs: number = 0; // "total time" denominator for the current clip
  private audioBufferDurationMs: number = 0; // actual recorded buffer length (offset-adjusted) - ground truth for totalDuration
  private savedZoomFraction: number | null = null; // fraction of scheduledDurationMs visible; null = never manually zoomed

  private typeSelect = document.getElementById('visualization-type') as HTMLSelectElement;
  private type: VisualizationType = 'waveform';

  // Spectrogram: computed in a worker per clip/offset, then drawn per view.
  private currentClip: Clip | null = null;
  private currentOffsetSamples = 0;
  private spectrogramWorker: Worker | null = null;
  private spectrogramRequestId = 0;
  private spectrogram: {
    clip: Clip;
    offsetSamples: number;
    result: SpectrogramResult | null; // null while the worker is busy, or if it failed
    done: boolean;
    loBin: number; // trimmed row range, inclusive
    hiBin: number;
  } | null = null;
  private spectrogramImage: { key: string; image: HTMLCanvasElement } | null = null;
  // Called when analysisReady() may have become true.
  onAnalysisReady: (() => void) | null = null;
  private statsDiv = document.getElementById('visualization-stats') as HTMLElement;

  // Hover tooltip naming the detected note under the cursor
  private tooltipEl = document.getElementById('pitch-tooltip') as HTMLElement;
  private tooltipTimer: number | null = null; // pending "arm" timeout; null once armed or idle
  private tooltipArmed: boolean = false; // delay has elapsed - track the cursor with no further delay
  private lastMouseX: number = 0; // CSS pixels (offsetX)
  private lastMouseY: number = 0;

  constructor(audioContext: AudioContext) {
    this.tuner = new Tuner(audioContext);
    this.setupCanvas();
    this.setupMouseEvents();
    this.setupTooltip();
    // While stopped, the waveform's view and red line follow the dot as it moves.
    this.timeBar.onInput = (ms) => {
      if (!this.isPlaybackActive) this.setCursor(ms);
    };
    this.setupTypeSelect();
  }

  private setupTypeSelect(): void {
    let initial = QueryParams.get('visualization-type');
    // The old on/off switch's saved "off" maps to None.
    if (initial === null && QueryParams.get('visualization-enabled') === 'false') initial = 'none';
    this.setType((initial as VisualizationType) ?? 'waveform');
    this.typeSelect.addEventListener('change', () => this.setType(this.typeSelect.value as VisualizationType));
  }

  private setType(type: VisualizationType): void {
    if (!['waveform', 'spectrogram', 'none'].includes(type)) type = 'waveform';
    this.type = type;
    this.typeSelect.value = type;
    QueryParams.set('visualization-type', type);
    document.getElementById('visualization')?.classList.toggle('show', type !== 'none');
    if (type === 'spectrogram') this.ensureSpectrogram();
    this.draw();
    this.notifyIfReady();
  }

  // Whether everything being shown for the clip has been analyzed. What's turned
  // off or hidden doesn't count, and a failed analysis counts as finished.
  analysisReady(): boolean {
    if (this.type === 'none') return true;
    if (this.tuner.enabled() && this.intonationData?.done === false) return false;
    return this.type !== 'spectrogram' || this.spectrogram?.done !== false;
  }

  private notifyIfReady(): void {
    if (this.analysisReady()) this.onAnalysisReady?.();
  }

  private setupCanvas(): void {
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '300px';
    this.canvas.style.border = '1px solid #dee2e6';
    this.canvas.style.borderRadius = '8px';
    this.canvas.style.touchAction = 'none';
  }

  private setupMouseEvents(): void {
    // Set initial cursor style
    this.canvas.style.cursor = 'default';

    this.canvas.addEventListener('mouseleave', () => {
      this.endDrag();
      this.clearTooltipTimer();
      this.tooltipArmed = false;
      this.hideTooltip();
    });

    // Mouse events for dragging
    this.canvas.addEventListener('mousedown', (e) => {
      this.clickDownX = e.offsetX;
      if (!this.isPlaybackActive && this.isScrollingEnabled && this.totalDuration > 0) {
        this.startDrag(e.offsetX);
        e.preventDefault(); // no text selection during the drag
      }
    });

    this.canvas.addEventListener('mousemove', (e) => {
      if (this.isDragging) {
        this.updateDrag(e.offsetX);
      } else {
        // Update cursor based on whether dragging is available
        this.updateCursor();
      }
    });

    this.canvas.addEventListener('mouseup', (e) => {
      this.endDrag();
      // A click that didn't drag, while not playing, goes to the click handler.
      const handler = this.clickHandler;
      if (handler && !this.isPlaybackActive && this.clickDownX !== null
          && Math.abs(e.offsetX - this.clickDownX) <= Visualizer.CLICK_SLOP_PX) {
        handler((this.xToTime(this.cssToCanvasX(e.offsetX)) - this.latency) * this.recordSpeed);
      }
      this.clickDownX = null;
    });

    // Wheel events - only handle trackpad pinch (Ctrl+wheel), ignore regular scrolling
    this.canvas.addEventListener('wheel', (e) => {
      if (e.ctrlKey && !this.isPlaybackActive && this.totalDuration > 0) {
        e.preventDefault();
        const clampedDeltaY = Math.max(-WHEEL_ZOOM_MAX_DELTA, Math.min(WHEEL_ZOOM_MAX_DELTA, e.deltaY));
        const zoomFactor = Math.pow(WHEEL_ZOOM_SENSITIVITY, clampedDeltaY);
        this.zoom(zoomFactor, this.cssToCanvasX(e.offsetX));
      }
    }, { passive: false });

    // Touch events for pinch-to-zoom (mobile devices)
    this.canvas.addEventListener('touchstart', (e) => {
      if (!this.isPlaybackActive && this.totalDuration > 0) {
        this.handleTouchStart(e);
      }
    }, { passive: false });

    this.canvas.addEventListener('touchmove', (e) => {
      if (!this.isPlaybackActive && this.totalDuration > 0) {
        this.handleTouchMove(e);
      }
    }, { passive: false });

    this.canvas.addEventListener('touchend', (e) => {
      this.handleTouchEnd(e);
    }, { passive: false });

    // Prevent default context menu on right click
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });
  }

  private static readonly CLICK_SLOP_PX = 4;
  private clickHandler: ((offsetMs: number) => void) | null = null;
  private clickDownX: number | null = null;

  // While set, a click on the waveform (not a drag) calls `handler` with the
  // clicked time in ms after the first recorded click, in click-delay units.
  public setClickHandler(handler: ((offsetMs: number) => void) | null): void {
    this.clickHandler = handler;
    this.canvas.classList.toggle("adding-clicks", handler !== null);
    this.updateCursor();
  }

  private updateCursor(): void {
    if (this.clickHandler) {
      this.canvas.style.cursor = 'crosshair';
    } else if (!this.isPlaybackActive && this.isScrollingEnabled && this.totalDuration > 0) {
      this.canvas.style.cursor = 'grab';
    } else {
      this.canvas.style.cursor = 'default';
    }
  }

  private static readonly TOOLTIP_DELAY_MS = 1000;
  private static readonly TOOLTIP_CURSOR_OFFSET = 4; // px, up-and-right of the cursor - close enough to read as pointing at it

  // Hover-only feature; touch has no hover state to arm it from. Skipped the same
  // way src/blocks/block.ts skips its hover listeners in touch mode - matters because
  // `touch-mode` is runtime-detected (CLAUDE.md Layer B) from `matchMedia('(hover:
  // hover) and (pointer: fine)')`, so a Bluetooth mouse on an iPad reports hover
  // capability and still gets this listener attached.
  private setupTooltip(): void {
    if (document.body.classList.contains('touch-mode')) return;

    this.canvas.addEventListener('mouseenter', (e) => {
      this.lastMouseX = e.offsetX;
      this.lastMouseY = e.offsetY;
      this.armTooltipTimer();
    });

    this.canvas.addEventListener('mousemove', (e) => {
      this.lastMouseX = e.offsetX;
      this.lastMouseY = e.offsetY;

      if (this.isDragging) {
        // Scrubbing shouldn't drag a stale readout along with it.
        this.clearTooltipTimer();
        this.tooltipArmed = false;
        this.hideTooltip();
        return;
      }

      if (this.tooltipArmed) {
        this.updateTooltip();
      }
    });
  }

  private armTooltipTimer(): void {
    this.clearTooltipTimer();
    this.tooltipTimer = window.setTimeout(() => {
      this.tooltipTimer = null;
      this.tooltipArmed = true;
      this.updateTooltip();
    }, Visualizer.TOOLTIP_DELAY_MS);
  }

  private clearTooltipTimer(): void {
    if (this.tooltipTimer !== null) {
      clearTimeout(this.tooltipTimer);
      this.tooltipTimer = null;
    }
  }

  // Re-derives the tooltip's content (and, when shown, position) from the last known
  // cursor position. Called on mousemove once armed, and again at the end of every
  // draw() so autoscroll during playback can't leave a stale note under a still cursor.
  private updateTooltip(): void {
    const note = this.type === 'spectrogram'
      ? this.spectrogramNoteAt(this.lastMouseY)
      : this.detectedNoteAt(this.lastMouseX);
    if (!note) {
      this.hideTooltip();
      return;
    }
    this.tooltipEl.textContent = note;
    this.tooltipEl.hidden = false;
    this.positionTooltip();
  }

  private hideTooltip(): void {
    this.tooltipEl.hidden = true;
  }

  // cssX is in CSS pixels from the canvas's left edge, like a mouse event's offsetX.
  private detectedNoteAt(cssX: number): string | null {
    if (!this.tuner.detectionEnabled() || !this.intonationData || this.intonationData.points.length === 0) {
      return null;
    }

    const time = this.xToTime(this.cssToCanvasX(cssX));

    const index = Math.round(time / this.intonationData.msPerPoint);
    const points = this.intonationData.points;
    if (index < 0 || index >= points.length) {
      return null;
    }

    const point = points[index];
    return point ? noteDisplayName(point.name) : null;
  }

  private positionTooltip(): void {
    const offset = Visualizer.TOOLTIP_CURSOR_OFFSET;
    const tooltipWidth = this.tooltipEl.offsetWidth;
    const tooltipHeight = this.tooltipEl.offsetHeight;

    const parent = this.canvas.parentElement;
    const boundsWidth = parent?.clientWidth || this.canvas.clientWidth || WIDTH;
    const boundsHeight = parent?.clientHeight || this.canvas.clientHeight || HEIGHT;

    let left = this.canvas.offsetLeft + this.lastMouseX + offset;
    let top = this.canvas.offsetTop + this.lastMouseY - offset - tooltipHeight;

    left = Math.max(0, Math.min(left, boundsWidth - tooltipWidth));
    top = Math.max(0, Math.min(top, boundsHeight - tooltipHeight));

    this.tooltipEl.style.left = `${left}px`;
    this.tooltipEl.style.top = `${top}px`;
  }

  // Drag positions are in CSS pixels from the canvas's left edge.
  private startDrag(cssX: number): void {
    this.isDragging = true;
    this.dragStartX = cssX;
    this.dragStartViewTime = this.viewStartTime;
    this.canvas.style.cursor = 'grabbing';
  }

  private updateDrag(cssX: number): void {
    const deltaX = this.cssToCanvasX(cssX - this.dragStartX);
    const deltaTime = (deltaX / WIDTH) * this.viewDuration;

    // Dragging left moves forward in time, right moves backward
    this.viewStartTime = this.clampViewStart(this.dragStartViewTime - deltaTime);
    this.draw();
  }

  private endDrag(): void {
    if (this.isDragging) {
      this.isDragging = false;
      this.updateCursor();
    }
  }

  private handleTouchStart(e: TouchEvent): void {
    e.preventDefault();

    if (e.touches.length === 2) {
      // Start pinch gesture
      this.isZooming = true;
      this.isDragging = false; // Cancel any drag operation

      const touch1 = e.touches[0];
      const touch2 = e.touches[1];

      this.lastPinchDistance = Math.hypot(
        touch1.clientX - touch2.clientX,
        touch1.clientY - touch2.clientY
      );

      // Calculate center point of pinch
      const rect = this.canvas.getBoundingClientRect();
      this.pinchCenterX = ((touch1.clientX + touch2.clientX) / 2) - rect.left;
    } else if (e.touches.length === 1 && !this.isZooming) {
      // Single touch - start drag
      const touch = e.touches[0];
      const rect = this.canvas.getBoundingClientRect();
      // Convert touch to mouse coordinates relative to canvas
      const offsetX = touch.clientX - rect.left;

      if (this.isScrollingEnabled) {
        this.startDrag(offsetX);
      }
    }
  }

  private handleTouchMove(e: TouchEvent): void {
    e.preventDefault();

    if (e.touches.length === 2 && this.isZooming) {
      // Continue pinch gesture
      const touch1 = e.touches[0];
      const touch2 = e.touches[1];

      const currentDistance = Math.hypot(
        touch1.clientX - touch2.clientX,
        touch1.clientY - touch2.clientY
      );

      if (this.lastPinchDistance > 0) {
        const rawFactor = this.lastPinchDistance / currentDistance;
        const zoomFactor = Math.max(1 / MAX_SINGLE_STEP_ZOOM_FACTOR, Math.min(MAX_SINGLE_STEP_ZOOM_FACTOR, rawFactor));
        this.zoom(zoomFactor, this.cssToCanvasX(this.pinchCenterX));
      }

      this.lastPinchDistance = currentDistance;
    } else if (e.touches.length === 1 && this.isDragging && !this.isZooming) {
      // Single touch drag
      const touch = e.touches[0];
      const rect = this.canvas.getBoundingClientRect();
      this.updateDrag(touch.clientX - rect.left);
    }
  }

  private handleTouchEnd(e: TouchEvent): void {
    if (e.touches.length < 2) {
      this.isZooming = false;
      this.lastPinchDistance = 0;
    }

    if (e.touches.length === 0) {
      this.endDrag();
    }
  }

  private zoom(factor: number, centerCanvasX: number): void {
    if (!this.totalDuration) return;

    // Calculate the time point at the center of the zoom
    const centerTime = this.viewStartTime + (centerCanvasX / WIDTH) * this.viewDuration;

    // Calculate new view duration with better bounds checking
    let newViewDuration = this.viewDuration * factor;

    // Apply zoom limits more conservatively
    newViewDuration = Math.max(MIN_ZOOM_MS, newViewDuration);
    newViewDuration = Math.min(MAX_ZOOM_MS, newViewDuration);
    newViewDuration = Math.min(newViewDuration, this.totalDuration);

    if (Math.abs(newViewDuration - this.viewDuration) < this.viewDuration * 0.001) return; // Prevent tiny changes

    // Calculate new view start time to keep the center point stable
    const centerRatio = centerCanvasX / WIDTH;
    this.viewDuration = newViewDuration;
    this.viewStartTime = this.clampViewStart(centerTime - (newViewDuration * centerRatio));
    const denominator = this.scheduledDurationMs > 0 ? this.scheduledDurationMs + this.pausesMs() : this.totalDuration;
    if (denominator > 0) {
      this.savedZoomFraction = this.viewDuration / denominator;
    }

    // Update scrolling state
    this.isScrollingEnabled = this.viewDuration < this.totalDuration;
    this.updateCursor();

    this.draw();
  }

  // New click lines for the same audio: keeps the view where it is, and skips
  // re-analyzing the audio.
  refreshClicks(clicks: Click[]): void {
    this.clicks = clicks;
    this.draw();
  }

  drawVisualization(clip: Clip, offsetMs: number = 0) {
    const offsetSamples = Math.floor((offsetMs / 1000) * clip.audioBuffer.sampleRate);
    this.loudnessData = this.loudnessAnalyzer.calculateLoudnessFromBuffer(clip.audioBuffer, undefined, offsetSamples);
    this.maxLoudness = this.loudnessData.reduce((m, d) => Math.max(m, d.loudness), 0);
    this.intonationData = this.computeIntonationData(clip, offsetSamples);
    this.currentClip = clip;
    this.currentOffsetSamples = offsetSamples;
    if (this.type === 'spectrogram') this.ensureSpectrogram();
    this.clicks = clip.playClicks;
    this.recordSpeed = clip.recordSpeed;
    this.latency = clip.clickOffsetMs - offsetMs;
    this.joins = clip.joinsMs.map(ms => ms - offsetMs).filter(ms => ms > 0);
    this.scheduledDurationMs = clip.scheduledDurationMs;
    this.audioBufferDurationMs =
      ((clip.audioBuffer.length - offsetSamples) / clip.audioBuffer.sampleRate) * 1000;
    this.updateScrollingState();
    this.scrollToShow(this.timeBar.getPosition());
    this.draw();
  }

  // Re-runs pitch analysis (reusing a cached result when available) and repaints,
  // without resetting loudness/scroll/viewport state, so it's safe to call from a
  // toggle handler while playback is active.
  refreshIntonation(clip: Clip, offsetMs: number = 0): void {
    const offsetSamples = Math.floor((offsetMs / 1000) * clip.audioBuffer.sampleRate);
    this.intonationData = this.computeIntonationData(clip, offsetSamples);
    this.draw();
    this.notifyIfReady();
  }

  // The YIN sliding-window analysis is expensive, so once it's been started for a given
  // clip/offset (with the tuner or pitch-detection toggle on), cache its data, which fills
  // in as the analysis runs. This lets toggling the tuner off and back on reuse the data
  // instead of re-deriving it.
  private computeIntonationData(clip: Clip, offsetSamples: number): IntonationData | null {
    if (this.intonationCache?.clip === clip && this.intonationCache.offsetSamples === offsetSamples) {
      return this.intonationCache.data;
    }

    this.tuner.cancel(); // still on an old clip/offset
    this.intonationCache = null;
    if (!this.tuner.enabled()) return null;
    const data = this.tuner.analyze(clip.audioBuffer, offsetSamples, () => {
      this.draw();
      if (data.done) this.notifyIfReady();
    });
    this.intonationCache = { clip, offsetSamples, data };
    return data;
  }

  // Starts the worker analysis for the current clip/offset unless it's cached or
  // already running; draws when the result arrives.
  private ensureSpectrogram(): void {
    const clip = this.currentClip;
    if (!clip) return;
    const offsetSamples = this.currentOffsetSamples;
    if (this.spectrogram?.clip === clip && this.spectrogram.offsetSamples === offsetSamples) return;
    if (typeof Worker === 'undefined') return;

    if (!this.spectrogramWorker) {
      this.spectrogramWorker = new Worker(new URL('./spectrogram.worker.ts', import.meta.url), { type: 'module' });
      this.spectrogramWorker.onmessage = (e: MessageEvent<{ id: number; result: SpectrogramResult }>) => {
        if (e.data.id !== this.spectrogramRequestId || !this.spectrogram) return;
        this.setSpectrogramResult(e.data.result);
        this.draw();
        this.notifyIfReady();
      };
      this.spectrogramWorker.onerror = e => {
        console.error('Spectrogram failed:', e.message);
        this.spectrogramWorker?.terminate();
        this.spectrogramWorker = null;
        if (this.spectrogram) this.spectrogram.done = true;
        this.notifyIfReady();
      };
    }

    const sampleRate = clip.audioBuffer.sampleRate;
    // Hop must be a multiple of 64 so every octave's decimated hop stays whole.
    const hop = Math.max(64, Math.round((SPECTROGRAM_HOP_MS / 1000) * sampleRate / 64) * 64);
    const samples = clip.audioBuffer.getChannelData(0).slice(offsetSamples);
    this.spectrogram = { clip, offsetSamples, result: null, done: false, loBin: 0, hiBin: SPECTROGRAM_BINS - 1 };
    this.spectrogramImage = null;
    this.spectrogramWorker.postMessage(
      { id: ++this.spectrogramRequestId, samples, sampleRate, hop },
      [samples.buffer],
    );
  }

  // Stores the result and trims the row range to pitches that ever get loud.
  private setSpectrogramResult(result: SpectrogramResult): void {
    if (!this.spectrogram) return;
    Object.assign(this.spectrogram, { result, done: true, ...loudBinRange(result) });
    this.spectrogramImage = null;
  }

  isPlaying(): boolean {
    return this.isPlaybackActive;
  }

  private updateScrollingState(): void {
    if (this.loudnessData.length === 0) {
      this.totalDuration = 0;
      this.isScrollingEnabled = false;
      this.timeBar.setDuration(0);
      this.updateCursor();
      return;
    }

    // The loudness sliding window can still land shy of the buffer's true end
    // (whenever the tail doesn't fall on a hop boundary), so the last
    // recorded click could land just past this and never render. Floor at
    // audioBufferDurationMs - the recording's *actual* length - never at
    // scheduledDurationMs (only a timer-scheduled estimate): if the real
    // capture ever comes up short of what was scheduled, flooring at the
    // estimate would extend the viewport into space with no audio at all,
    // not just unanalyzed audio.
    this.totalDuration = Math.max(
      this.loudnessData[this.loudnessData.length - 1].timestamp,
      this.audioBufferDurationMs,
    ) + this.pausesMs();
    this.timeBar.setDuration(this.totalDuration);

    // Always reset to beginning
    this.viewStartTime = 0;

    if (this.savedZoomFraction === null) {
      // Never manually zoomed: fall back to the fixed default viewport for long
      // recordings, or show the whole clip for short ones.
      this.isScrollingEnabled = this.totalDuration > SCROLL_THRESHOLD_MS;
      this.viewDuration = this.isScrollingEnabled ? VIEWPORT_MS : this.totalDuration;
    } else {
      // A saved zoom fraction applies regardless of clip length, so it sticks
      // across recordings even when a take is shorter than SCROLL_THRESHOLD_MS.
      const desiredViewDuration = this.savedZoomFraction * (this.scheduledDurationMs + this.pausesMs());
      const clampedDuration = Math.max(
        MIN_ZOOM_MS,
        Math.min(MAX_ZOOM_MS, desiredViewDuration)
      );
      this.viewDuration = Math.min(clampedDuration, this.totalDuration);
      this.isScrollingEnabled = this.viewDuration < this.totalDuration;
    }

    this.updateCursor();
  }

  // `startMs`: where in the clip playback starts (the time bar's cursor).
  startPlayback(playbackRate: number = 1, startMs: number = 0): void {
    this.isPlaybackActive = false;
    this.setPlaybackRate(playbackRate);
    this.playbackStartTime = Date.now();
    this.playbackStartMs = this.toTimeline(startMs);
    this.isPlaybackActive = true;

    // Reset any drag state when starting playback
    this.endDrag();

    // Show the start point, where the marker would sit if playback had scrolled there.
    if (this.isScrollingEnabled) {
      this.viewStartTime = this.clampViewStart(this.playbackStartMs - this.viewDuration * this.playbackMarkerPosition);
    }

    this.animatePlayback();
  }

  // `natural`: playback reached the end, so the cursor goes to the end;
  // otherwise it stays where playback stopped.
  stopPlayback(natural: boolean = false): void {
    if (this.isPlaybackActive) {
      this.timeBar.setPosition(natural ? this.totalDuration : this.elapsedMs());
    }
    this.isPlaybackActive = false;
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    if (this.nextPlaybackRate !== null) this.setPlaybackRate(this.nextPlaybackRate);
    this.updateCursor(); // Update cursor when playback stops
    this.draw(); // Redraw without playback line
  }

  // The speed of the next playback. The pauses between the parts last as long at any
  // speed, so at a lower speed they are shorter next to the audio.
  setPlaybackRate(rate: number): void {
    if (this.isPlaybackActive) {
      this.nextPlaybackRate = rate;
      return;
    }
    this.nextPlaybackRate = null;
    if (rate === this.playbackRate) return;

    const cursor = this.timeBar.getPosition();
    const atEnd = cursor >= this.totalDuration;
    const cursorMs = this.toClip(cursor);
    const viewStartMs = this.toClip(this.viewStartTime);
    const durationMs = this.totalDuration - this.pausesMs();
    this.playbackRate = rate;
    if (this.joins.length === 0) return;

    this.totalDuration = durationMs + this.pausesMs();
    this.viewDuration = this.isScrollingEnabled ? Math.min(this.viewDuration, this.totalDuration) : this.totalDuration;
    this.isScrollingEnabled = this.viewDuration < this.totalDuration;
    this.viewStartTime = this.clampViewStart(this.toTimeline(viewStartMs));
    this.timeBar.setDuration(this.totalDuration);
    this.timeBar.setPosition(atEnd ? this.totalDuration : this.toTimeline(cursorMs));
    this.updateCursor();
    this.draw();
  }

  // How long the pause between two parts is on the timeline.
  private pauseMs(): number {
    return PART_PAUSE_MS * this.playbackRate;
  }

  private pausesMs(): number {
    return this.joins.length * this.pauseMs();
  }

  // The timeline is the clip with a pause at each join, so everything on it moves at one
  // speed during playback. A join itself is at the end of its pause, where its part starts.
  private toTimeline(clipMs: number): number {
    let passed = 0;
    while (passed < this.joins.length && clipMs > this.joins[passed] - SAME_MS) passed++;
    return clipMs + passed * this.pauseMs();
  }

  private toClip(timelineMs: number): number {
    const pauseMs = this.pauseMs();
    for (let i = 0; i < this.joins.length; i++) {
      const pauseStart = this.joins[i] + i * pauseMs;
      if (timelineMs <= pauseStart) return timelineMs - i * pauseMs;
      if (timelineMs < pauseStart + pauseMs) return this.joins[i];
    }
    return timelineMs - this.pausesMs();
  }

  // The cursor, in ms after the clip's start (the silence offset).
  cursorMs(): number {
    return this.toClip(this.isPlaybackActive
      ? Math.max(0, Math.min(this.totalDuration, this.elapsedMs()))
      : this.timeBar.getPosition());
  }

  setCursorMs(ms: number): void {
    this.setCursor(this.toTimeline(ms));
  }

  private setCursor(timelineMs: number): void {
    this.timeBar.setPosition(timelineMs);
    if (!this.isPlaybackActive) {
      this.scrollToShow(this.timeBar.getPosition());
      this.draw();
    }
  }

  durationMs(): number {
    return this.toClip(this.totalDuration);
  }

  // Where Play starts: the cursor, or the beginning once the cursor is at the end.
  playStartMs(): number {
    const cursor = this.cursorMs();
    return cursor >= this.durationMs() - SAME_MS ? 0 : cursor;
  }

  set onSeek(handler: ((ms: number) => void) | null) {
    this.timeBar.onSeek = handler && (ms => handler(this.toClip(ms)));
  }

  private elapsedMs(): number {
    return this.playbackStartMs + (Date.now() - this.playbackStartTime) * this.playbackRate;
  }

  private clampViewStart(viewStart: number): number {
    return Math.max(0, Math.min(this.totalDuration - this.viewDuration, viewStart));
  }

  // Scrolls (never zooms) so `ms` is in view, at the playback marker's position.
  private scrollToShow(ms: number): void {
    if (!this.isScrollingEnabled) return;
    if (ms < this.viewStartTime || ms >= this.viewStartTime + this.viewDuration) {
      this.viewStartTime = this.clampViewStart(ms - this.viewDuration * this.playbackMarkerPosition);
    }
  }

  // Each recorded click with its time in the clip.
  private *recordedClicks(): Generator<{ click: Click, time: number }> {
    let time = this.latency;
    for (const click of this.clicks) {
      if (!click.recording) continue;
      yield { click, time };
      time += click.delay / this.recordSpeed;
    }
  }

  clear(): void {
    this.loudnessData = [];
    this.maxLoudness = 0;
    this.tuner.cancel();
    this.intonationData = null;
    this.intonationCache = null;
    this.currentClip = null;
    this.spectrogram = null;
    this.spectrogramImage = null;
    this.clicks = [];
    this.joins = [];
    this.totalDuration = 0;
    this.isScrollingEnabled = false;
    this.viewStartTime = 0;
    this.timeBar.setDuration(0);
    this.stopPlayback();
    this.draw();
  }

  private setStats(maxLoudness?: number) {
    if (maxLoudness === undefined) {
      this.statsDiv.innerText = "";
    } else {
      let value = (maxLoudness * 1000).toFixed(0);
      let statusInfo = "";

      if (this.isScrollingEnabled) {
        const zoomPercent = Math.round((VIEWPORT_MS / this.viewDuration) * 100);
        statusInfo = ` (${zoomPercent}% zoom)`;
      }

      this.statsDiv.innerText = `Max Vol: ${value}${statusInfo}`;

      // The last click is the end marker, and each earlier part has a closing one. Their
      // lengths say nothing about the tempo.
      const delays = this.clicks.slice(0, -1).filter(click => !click.closing).map(click => click.delay).filter(delay => delay > 0);
      if (delays.length) {
        const fastestClick = Math.min(...delays) / this.recordSpeed;
        this.statsDiv.innerText += `, Click Dur: ${Math.round(fastestClick)}ms`;
      }
    }
  }

  private draw(): void {
    // Re-derive the tooltip from the last known cursor position (not just on
    // mousemove) - autoscroll during playback moves viewStartTime under a
    // stationary cursor, which would otherwise leave a stale note showing.
    if (this.tooltipArmed) {
      this.updateTooltip();
    }

    this.placeGaps();

    // Clear canvas
    this.ctx.fillStyle = BACKGROUND_COLOR;
    this.ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const spectrogramMode = this.type === 'spectrogram';
    if (this.loudnessData.length >= 2 && this.tuner.detectionEnabled()) {
      // Draw pitch-colored background bands
      this.drawPitchBackground(this.loudnessData);
    }
    if (spectrogramMode) {
      this.drawSpectrogram();
    }

    if (this.loudnessData.length === 0) {
      // Draw grid
      this.drawGrid();
      this.setStats();
      return;
    }

    if (spectrogramMode) {
      this.setStats(this.maxLoudness);
    } else {
      this.drawWaveform(this.loudnessData);
    }

    // Draw grid on top of waveform fill so lines remain visible
    this.drawGrid();

    // Draw metronome beat markers on top
    if (this.clicks) {
      this.drawMetronomeBeats();
    }

    // Draw intonation line
    if (this.tuner.tunerEnabled()) {
      this.drawIntonation();
    }

    // Draw playback position indicator; while stopped, mark where Play will start.
    if (this.isPlaybackActive) {
      this.drawPlaybackPosition();
    } else {
      const cursor = this.timeBar.getPosition();
      if (cursor > 0 && cursor < this.totalDuration) {
        this.drawPositionLine(this.timelineToX(cursor));
      }
    }
  }

  private drawGrid(): void {
    this.ctx.strokeStyle = GRID_COLOR;
    this.ctx.lineWidth = 0.5;

    // Horizontal grid lines (amplitude) - fewer lines since we have mirrored waveform
    const centerY = HEIGHT / 2;

    // Center line (emphasized) - the waveform's zero line; the spectrogram has none,
    // so there it stays as faint as the other lines (the loop below draws it).
    if (this.type !== 'spectrogram') {
      this.ctx.lineWidth = 1;
      this.drawHorizontalLine(centerY);
    }

    const lineEveryLoudness = 50;
    const maxLoudness = this.maxLoudness * 1000;
    const maxAmplitude = HEIGHT * 0.4; // Use 40% of height for each side (80% total)
    const offsetDistance = lineEveryLoudness * maxAmplitude / maxLoudness;

    if (offsetDistance <= 0) {
      return;
    }

    // Amplitude grid lines
    this.ctx.lineWidth = 0.5;
    let offset = 0;
    while (offset < (HEIGHT / 2)) {
      // Upper lines
      this.drawHorizontalLine(centerY - offset);

      // Lower lines
      this.drawHorizontalLine(centerY + offset);

      offset += offsetDistance;
    }

    // Time grid lines (vertical) - more useful when scrolling
    if (this.isScrollingEnabled) {
      this.ctx.strokeStyle = GRID_COLOR + '80'; // More transparent
      this.ctx.lineWidth = 0.5;

      // Draw time markers every second
      const secondInterval = 1000; // 1 second in ms
      const startSecond = Math.floor(this.toClip(this.viewStartTime) / secondInterval) * secondInterval;

      for (let time = startSecond; time <= this.toClip(this.viewStartTime + this.viewDuration); time += secondInterval) {
        if (this.inView(time)) {
          const x = this.timeToX(time);
          this.drawVerticalLine(x);
        }
      }
    }
  }

  private timelineToX(timelineMs: number): number {
    return ((timelineMs - this.viewStartTime) / this.viewDuration) * WIDTH;
  }

  private timeToX(clipMs: number): number {
    return this.timelineToX(this.toTimeline(clipMs));
  }

  private inView(clipMs: number): boolean {
    const time = this.toTimeline(clipMs);
    return time >= this.viewStartTime && time <= this.viewStartTime + this.viewDuration;
  }

  // The gaps in view, as canvas x ranges. Each is as wide as its pause is long.
  private viewGaps(): { left: number, right: number }[] {
    if (this.totalDuration === 0) return [];
    const widen = Math.max(0, this.cssToCanvasX(MIN_GAP_PX) - this.pauseMs() / this.viewDuration * WIDTH) / 2;
    return this.joins.map((join, i) => {
      const start = this.timelineToX(join + i * this.pauseMs());
      const end = this.timelineToX(join + (i + 1) * this.pauseMs());
      return { left: start - widen, right: end + widen };
    }).filter(({ left, right }) => right > 0 && left < WIDTH);
  }

  // Lays the gaps over the canvas, which splits it into a box for each part.
  private placeGaps(): void {
    const gaps = this.viewGaps();
    this.gapLine.hidden = true; // until the position line is drawn
    const elements = this.gapsDiv.getElementsByClassName('part-gap');
    while (elements.length < gaps.length) {
      const gap = document.createElement('div');
      gap.className = 'part-gap';
      this.gapsDiv.appendChild(gap);
    }
    [...elements].forEach((child, i) => {
      const el = child as HTMLElement;
      el.hidden = i >= gaps.length;
      if (el.hidden) return;
      el.style.left = `${gaps[i].left / WIDTH * 100}%`;
      el.style.width = `${(gaps[i].right - gaps[i].left) / WIDTH * 100}%`;
    });
  }

  // Mouse and touch positions are in CSS pixels, but the canvas is drawn
  // WIDTH pixels wide and stretched to fit the page.
  private cssToCanvasX(cssX: number): number {
    const cssWidth = this.canvas.clientWidth || WIDTH;
    return cssX * (WIDTH / cssWidth);
  }

  private xToTime(canvasX: number): number {
    return this.toClip(this.viewStartTime + (canvasX / WIDTH) * this.viewDuration);
  }

  private static readonly PITCH_BG_LOUDNESS_THRESHOLD = 0.015; // RMS below this = no background color
  private static readonly PITCH_ONSET_MARKER_WIDTH = 1; // px, darker sliver marking where each new pitch color begins
  private getWaveformColors(visibleData: LoudnessData[]): (WaveformPitch | null)[] {
    if (!this.intonationData || this.intonationData.points.length === 0) {
      return visibleData.map(() => null);
    }

    const loudnessThreshold = Visualizer.PITCH_BG_LOUDNESS_THRESHOLD;

    // Map each loudness data point to its corresponding intonation color
    return visibleData.map(point => {
      if (point.loudness < loudnessThreshold) return null;

      const intonationIndex = Math.round(point.timestamp / this.intonationData!.msPerPoint);
      if (intonationIndex >= 0 && intonationIndex < this.intonationData!.points.length) {
        const intonationPoint = this.intonationData!.points[intonationIndex];

        if (!intonationPoint) return null;

        const color = pitchColor(intonationPoint.name);
        return color ? { color, note: intonationPoint.name } : null;
      }
      return null;
    });
  }

  // Paints the spectrogram over the whole canvas: time on x (same mapping as the
  // waveform), pitch on y over the trimmed row range, louder = deeper purple. Quiet
  // parts are see-through, so it goes through an offscreen canvas: putImageData would
  // replace what's already drawn behind it instead of blending.
  private drawSpectrogram(): void {
    const result = this.spectrogram?.result;
    if (!this.spectrogram || !result) return;
    const key = `${this.viewStartTime}|${this.viewDuration}|${this.playbackRate}|${result.frames}`;
    if (this.spectrogramImage?.key !== key) {
      const { loBin, hiBin } = this.spectrogram;
      const image = renderSpectrogram(result, loBin, hiBin, WIDTH, HEIGHT, x => this.xToTime(x));
      this.spectrogramImage = { key, image };
    }
    this.ctx.drawImage(this.spectrogramImage.image, 0, 0);
  }

  // Note name nearest the given canvas y in spectrogram mode, e.g. "C#4/Db4".
  private spectrogramNoteAt(canvasOffsetY: number): string | null {
    if (!this.spectrogram?.result) return null;
    const cssHeight = this.canvas.clientHeight || HEIGHT;
    const y = canvasOffsetY * (HEIGHT / cssHeight);
    const { loBin, hiBin } = this.spectrogram;
    const bin = hiBin - (y / HEIGHT) * (hiBin - loBin);
    const midi = Math.round(binMidi(bin));
    return noteDisplayName(sharpNoteName(midi));
  }

  private drawPitchBackground(data: LoudnessData[]): void {
    const visibleData = data.filter(point => this.inView(point.timestamp));
    if (visibleData.length < 2) return;

    const colors = this.getWaveformColors(visibleData);

    // Build segments of consecutive same-colored points
    let segStart = 0;
    let prevNote: string | null = null;
    while (segStart < visibleData.length) {
      const seg = colors[segStart];
      const color = seg?.color ?? null;
      let segEnd = segStart;
      while (segEnd < visibleData.length && (colors[segEnd]?.color ?? null) === color) {
        segEnd++;
      }

      // Skip segments where no pitch was detected
      if (seg !== null && color !== null) {
        const x1 = Math.max(0, this.timeToX(visibleData[segStart].timestamp));
        const x2 = segEnd < visibleData.length
          ? this.timeToX(visibleData[segEnd].timestamp)
          : this.timeToX(visibleData[segEnd - 1].timestamp) + 1;

        // Darker onset marker at the start of the segment, so the moment a new pitch
        // begins is visible even though the pitch wash itself is pastel/translucent.
        // Skip it when this segment is the same pitch (note + octave) as the previous
        // detected one - a repeated note shouldn't get a divider that reads like a
        // note change, and it's easy to confuse with the metronome beat lines.
        if (seg.note !== prevNote) {
          const markerEnd = Math.min(x2, x1 + Visualizer.PITCH_ONSET_MARKER_WIDTH);
          this.ctx.fillStyle = onsetMarkerColor(color);
          this.ctx.fillRect(x1, 0, markerEnd - x1, HEIGHT);

          // Color already includes opacity from getWaveformColors
          this.ctx.fillStyle = color;
          this.ctx.fillRect(markerEnd, 0, x2 - markerEnd, HEIGHT);
        } else {
          this.ctx.fillStyle = color;
          this.ctx.fillRect(x1, 0, x2 - x1, HEIGHT);
        }

        prevNote = seg.note;
      }

      segStart = segEnd;
    }
  }

  private drawWaveform(data: LoudnessData[]): void {
    if (data.length < 2) return;

    // Filter data to only include points in the current viewport
    const visibleData = data.filter(point => this.inView(point.timestamp));

    if (visibleData.length === 0) return;

    if (this.maxLoudness === 0) return; // Avoid division by zero

    this.setStats(this.maxLoudness);

    const centerY = HEIGHT / 2;
    const maxAmplitude = HEIGHT * 0.4; // Use 40% of height for each side (80% total)

    // The outline's upper half, and its mirror image below the center line
    const upper: Point[] = [];
    const lower: Point[] = [];
    for (const point of visibleData) {
      const x = Math.max(0, this.timeToX(point.timestamp));
      const amplitude = (point.loudness / this.maxLoudness) * maxAmplitude;
      upper.push([x, centerY - amplitude]);
      lower.push([x, centerY + amplitude]);
    }

    // Mask pitch background bands under the waveform with opaque background,
    // then draw translucent waveform fill on top
    this.tracePath([...upper, ...lower.slice().reverse()]);
    this.ctx.closePath();
    for (const fillColor of [BACKGROUND_COLOR, WAVEFORM_COLOR + '20']) {
      this.ctx.fillStyle = fillColor;
      this.ctx.fill();
    }

    // Draw outline on top of fills
    this.ctx.strokeStyle = WAVEFORM_COLOR;
    this.ctx.lineWidth = 1;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    for (const half of [upper, lower]) {
      this.tracePath(half);
      this.ctx.stroke();
    }
  }

  // Starts a new path through the points.
  private tracePath(points: Point[]): void {
    this.ctx.beginPath();
    points.forEach(([x, y], i) => i === 0 ? this.ctx.moveTo(x, y) : this.ctx.lineTo(x, y));
  }

  private drawLine(from: Point, to: Point): void {
    this.tracePath([from, to]);
    this.ctx.stroke();
  }

  private drawVerticalLine(x: number): void {
    this.drawLine([x, 0], [x, HEIGHT]);
  }

  private drawHorizontalLine(y: number): void {
    this.drawLine([0, y], [WIDTH, y]);
  }

  private drawMetronomeBeats(): void {
    // Draw beat markers
    this.ctx.lineWidth = 1;

    // Draw beats within the viewport
    for (const { click, time } of this.recordedClicks()) {
      // Stop if we've gone past the end of the visible viewport
      if (this.toTimeline(time) > this.viewStartTime + this.viewDuration) {
        return;
      }

      // Only draw if within the visible viewport
      if (this.inView(time)) {
        const x = this.timeToX(time);

        // Only draw if within canvas bounds and has a level
        if (x >= 0 && x <= WIDTH && click.level > 0) {
          this.ctx.strokeStyle = this.clickLines[click.level];
          this.drawVerticalLine(x);
        }
      }
    }
  }

  private drawIntonation(): void {
    if (!this.tuner.tunerEnabled() || !this.intonationData) return;

    const { msPerPoint } = this.intonationData;
    const y0 = HEIGHT / 2;
    let currentTime = 0;

    this.ctx.lineWidth = 2;
    this.ctx.strokeStyle = '#29755c';
    this.ctx.beginPath();

    let pathStarted = false;

    this.intonationData.points.forEach(point => {
      if (point && this.inView(currentTime)) {
        const x = this.timeToX(currentTime);
        const y = y0 - (point.cents * HEIGHT / 100);

        if (!pathStarted) {
          this.ctx.moveTo(x, y);
          pathStarted = true;
        } else {
          this.ctx.lineTo(x, y);
        }
      } else if (!point) {
        // Null point - break the line
        if (pathStarted) {
          this.ctx.stroke();
          this.ctx.beginPath();
          pathStarted = false;
        }
      }
      currentTime += msPerPoint;
    });

    if (pathStarted) {
      this.ctx.stroke();
    }
  }

  private updateViewport(currentPlaybackTime: number): void {
    if (!this.isScrollingEnabled) return;

    const markerTimePosition = this.viewStartTime + (this.viewDuration * this.playbackMarkerPosition);

    // If playback has reached the scroll threshold and we're not at the end
    if (currentPlaybackTime >= markerTimePosition &&
        this.viewStartTime + this.viewDuration < this.totalDuration) {

      // Keep the playback marker at the threshold position
      this.viewStartTime = this.clampViewStart(
        currentPlaybackTime - (this.viewDuration * this.playbackMarkerPosition));
    }
  }

  private drawPlaybackPosition(): void {
    // Calculate current playback position in milliseconds
    const elapsedTime = this.elapsedMs();

    // Don't draw if we're past the end of the recording
    if (elapsedTime > this.totalDuration) {
      this.stopPlayback(true);
      return;
    }

    this.timeBar.setPosition(elapsedTime);

    // Update viewport if scrolling is enabled
    this.updateViewport(elapsedTime);

    // While scrolling, updateViewport() has just put the view where this lands on
    // the fixed marker position, so there's no need to special-case it.
    this.drawPositionLine(this.timelineToX(elapsedTime));
  }

  private drawPositionLine(x: number): void {
    this.ctx.strokeStyle = '#FF0000'; // Red color for playback indicator
    this.ctx.lineWidth = POSITION_LINE_WIDTH;
    this.drawVerticalLine(x);

    // The gaps lie over the canvas, so in and right beside one an element shows the line.
    const nearGap = this.viewGaps().some(({ left, right }) =>
      x >= left - POSITION_LINE_WIDTH && x <= right + POSITION_LINE_WIDTH);
    this.gapLine.hidden = !nearGap;
    if (nearGap) {
      this.gapLine.style.left = `${x / WIDTH * 100}%`;
      this.gapLine.style.width = `${POSITION_LINE_WIDTH / WIDTH * 100}%`;
    }
  }

  private animatePlayback(): void {
    if (!this.isPlaybackActive) return;

    this.draw();
    this.animationFrameId = requestAnimationFrame(() => this.animatePlayback());
  }
}
