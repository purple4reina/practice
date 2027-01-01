import { Click } from "../blocks/clicks";
import { Clip } from "../clips";
import {
  plusMinusControls,
} from "../controls";
import QueryParams from "../query-params";
import {
  LoudnessAnalyzer,
  LoudnessData,
} from './loudness-analyzer';
import {
  Tuner,
  IntonationData,
} from './tuner';
import { noteDisplayName } from './pitch-track';
import TimeBar from './time-bar';
import {
  SpectrogramResult,
  SPECTROGRAM_BINS,
  binMidi,
} from './spectrogram';

type VisualizationType = 'waveform' | 'spectrogram' | 'none';

// Spectrogram display tuning (experimental).
const SPECTROGRAM_FLOOR_DB = -55; // quieter than this (vs the clip's loudest bin) = background
const SPECTROGRAM_TRIM_DB = -35; // pitch rows whose loudest moment is under this are trimmed off
const SPECTROGRAM_TRIM_PAD_BINS = 3; // one semitone of margin above/below the trimmed range
const SPECTROGRAM_HOP_MS = 5.8; // ~256 samples at 44.1 kHz
// Heatmap that stays purple for most of the range: background -> light purple ->
// app purple -> deep purple, then only the loudest parts go magenta -> orange -> yellow.
const SPECTROGRAM_COLOR_STOPS: [number, number, number][] = [
  [0xf8, 0xf9, 0xfa], [0xe6, 0xd4, 0xfe], [0xa5, 0x5d, 0xfc], [0x5b, 0x1d, 0xa8],
  [0xc0, 0x26, 0x8a], [0xf5, 0x6a, 0x2a], [0xff, 0xd0, 0x3a],
];

// RGBA per level. The background -> light purple step is a fade-in of light purple
// rather than a color blend: it looks the same over the plain background, but lets
// the pitch colors show through from behind.
function buildSpectrogramLut(): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4);
  const segs = SPECTROGRAM_COLOR_STOPS.length - 1;
  for (let i = 0; i < 256; i++) {
    const v = (i / 255) * segs, k = Math.min(segs - 1, Math.floor(v)), fr = v - k;
    const from = SPECTROGRAM_COLOR_STOPS[Math.max(1, k)], to = SPECTROGRAM_COLOR_STOPS[k + 1];
    for (let c = 0; c < 3; c++) {
      lut[i * 4 + c] = from[c] * (1 - fr) + to[c] * fr;
    }
    lut[i * 4 + 3] = Math.min(1, v) * 255;
  }
  return lut;
}

export interface VisualizerOptions {
  width?: number;
  height?: number;
  backgroundColor?: string;
  waveformColor?: string;
  gridColor?: string;
  showGrid?: boolean;
  maxTime?: number; // Maximum time range in milliseconds
  scrollThreshold?: number; // When recording is longer than this, enable scrolling (in ms)
  viewportDuration?: number; // How much time to show in viewport when scrolling (in ms)
  minZoomDuration?: number; // Minimum zoom duration in ms
  maxZoomDuration?: number; // Maximum zoom duration in ms
}

const CHROMATIC_NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

// A visible loudness point's pitch wash: the rgba fill plus the note name (with
// octave, e.g. "C4") it came from, so repeated-note onsets can be detected.
interface WaveformPitch {
  color: string;
  note: string;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hPrime = (h % 360) / 60;
  const x = c * (1 - Math.abs((hPrime % 2) - 1));
  const m = l - c / 2;

  let r = 0, g = 0, b = 0;
  if (hPrime < 1) [r, g, b] = [c, x, 0];
  else if (hPrime < 2) [r, g, b] = [x, c, 0];
  else if (hPrime < 3) [r, g, b] = [0, c, x];
  else if (hPrime < 4) [r, g, b] = [0, x, c];
  else if (hPrime < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  return [r + m, g + m, b + m];
}

// WCAG relative luminance - weights green far higher than red or blue, which is exactly
// why pure yellow-green hues (around E/F/F#/G) look far brighter than red or blue hues
// at the same HSL lightness.
function relativeLuminance(r: number, g: number, b: number): number {
  const linearize = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

// Binary search the HSL lightness that makes a given hue hit a target relative luminance.
// Luminance increases monotonically with lightness for a fixed hue/saturation (l=0 is
// always black, l=1 is always white), so bisection is safe.
function lightnessForLuminance(hue: number, saturation: number, targetLuminance: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const [r, g, b] = hslToRgb(hue, saturation, mid);
    if (relativeLuminance(r, g, b) < targetLuminance) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (c: number) => {
    const hex = Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16);
    return hex.length === 1 ? `0${hex}` : hex;
  };
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

const CHROMA_SATURATION = 0.75;
const CHROMA_TARGET_LUMINANCE = 0.3;

// Ctrl+wheel (trackpad pinch) zoom step, applied as WHEEL_ZOOM_SENSITIVITY ** deltaY per
// event. deltaY is clamped to WHEEL_ZOOM_MAX_DELTA first so no single anomalous/large event
// can jump the zoom to an extreme in one step.
const WHEEL_ZOOM_SENSITIVITY = 1.01;
const WHEEL_ZOOM_MAX_DELTA = 60;
// Largest single-event zoom step allowed, shared with touch-pinch so a distance-tracking
// glitch (currentDistance briefly reading near zero) can't jump the zoom to an extreme either.
const MAX_SINGLE_STEP_ZOOM_FACTOR = Math.pow(WHEEL_ZOOM_SENSITIVITY, WHEEL_ZOOM_MAX_DELTA);

// Equal-luminance chromatic palette: every note gets the same saturation and the same
// WCAG relative luminance, varying only hue (evenly spaced around the wheel in note order).
// This replaces a hand-picked ROYGBIV hex palette where yellow-green notes (E/F/F#/G) were
// several times brighter than red/blue notes at the same opacity, making them wash out
// against the light canvas background.
function buildChromaticColors(): { [key: string]: string } {
  const colors: { [key: string]: string } = {};
  CHROMATIC_NOTE_NAMES.forEach((name, i) => {
    const hue = i * 30;
    const l = lightnessForLuminance(hue, CHROMA_SATURATION, CHROMA_TARGET_LUMINANCE);
    const [r, g, b] = hslToRgb(hue, CHROMA_SATURATION, l);
    colors[name] = rgbToHex(r, g, b);
  });
  return colors;
}

export default class Visualizer {
  private canvas = document.getElementById('waveform-canvas') as HTMLCanvasElement;
  private ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
  private timeBar = new TimeBar(document.getElementById('time-bar') as HTMLElement);

  // external analyzers
  private tuner;
  private loudnessAnalyzer = LoudnessAnalyzer;

  private options: Required<VisualizerOptions>;
  private loudnessData: LoudnessData[] = [];
  private intonationData: IntonationData | null = null;
  private intonationCache: { clip: Clip; offsetSamples: number; data: IntonationData } | null = null;
  private clicks: Click[] = [];
  private recordSpeed: number = 1;
  private latency: number = 0;
  private playbackStartTime: number = 0;
  private playbackRate: number = 1;
  private isPlaybackActive: boolean = false;
  private animationFrameId: number | null = null;

  private clickLines: { [key: number]: string } = {
    1: '#f50505',  // red
    2: '#2905f5',  // blue
    3: '#02b025',  // green
    4: '#000000',  // black
  }

  // Viewport/scrolling properties
  private isScrollingEnabled: boolean = false;
  private viewStartTime: number = 0; // Start time of current viewport in ms
  private viewDuration: number = 10000; // Duration of viewport in ms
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
  private static readonly SPECTROGRAM_LUT = buildSpectrogramLut();
  // Called when analysisReady() may have become true.
  onAnalysisReady: (() => void) | null = null;
  private statsDiv = document.getElementById('visualization-stats') as HTMLElement;

  // Hover tooltip naming the detected note under the cursor
  private tooltipEl = document.getElementById('pitch-tooltip') as HTMLElement;
  private tooltipTimer: number | null = null; // pending "arm" timeout; null once armed or idle
  private tooltipArmed: boolean = false; // delay has elapsed - track the cursor with no further delay
  private lastMouseX: number = 0; // canvas-space (offsetX), not CSS pixels
  private lastMouseY: number = 0;

  constructor(audioContext: AudioContext) {
    this.options = {
      width: 800,
      height: 300,
      backgroundColor: '#f8f9fa',
      waveformColor: '#a55dfc',
      gridColor: '#babcbf',
      showGrid: true,
      maxTime: 30000, // 30 seconds default
      scrollThreshold: 15000, // 15 seconds
      viewportDuration: 10000, // 10 seconds
      minZoomDuration: 500, // 0.5 seconds minimum zoom
      maxZoomDuration: 30000, // 30 seconds maximum zoom
    };

    this.tuner = new Tuner(audioContext);
    this.viewDuration = this.options.viewportDuration;
    this.setupCanvas();
    this.setupMouseEvents();
    this.setupTooltip();
    // While stopped, the waveform's view and red line follow the dot as it moves.
    this.timeBar.onInput = (ms) => {
      if (!this.isPlaybackActive) this.setCursorMs(ms);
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
    this.canvas.width = this.options.width;
    this.canvas.height = this.options.height;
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
        this.startDrag(e);
      }
    });

    this.canvas.addEventListener('mousemove', (e) => {
      if (this.isDragging) {
        this.updateDrag(e);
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
        // offsetX is in CSS pixels; xToTime wants canvas pixels.
        const cssWidth = this.canvas.clientWidth || this.options.width;
        const canvasX = e.offsetX * (this.options.width / cssWidth);
        handler((this.xToTime(canvasX) - this.latency) * this.recordSpeed);
      }
      this.clickDownX = null;
    });

    // Wheel events - only handle trackpad pinch (Ctrl+wheel), ignore regular scrolling
    this.canvas.addEventListener('wheel', (e) => {
      if (e.ctrlKey && !this.isPlaybackActive && this.totalDuration > 0) {
        e.preventDefault();
        const clampedDeltaY = Math.max(-WHEEL_ZOOM_MAX_DELTA, Math.min(WHEEL_ZOOM_MAX_DELTA, e.deltaY));
        const zoomFactor = Math.pow(WHEEL_ZOOM_SENSITIVITY, clampedDeltaY);
        this.zoom(zoomFactor, e.offsetX);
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

  // canvasOffsetX is in canvas-backing-pixel space (e.offsetX, or e.offsetX scaled -
  // see setupMouseEvents/handleTouchMove for the same offsetX-is-not-CSS-space caveat
  // that applies throughout this class).
  private detectedNoteAt(canvasOffsetX: number): string | null {
    if (!this.tuner.detectionEnabled() || !this.intonationData || this.intonationData.points.length === 0) {
      return null;
    }

    const cssWidth = this.canvas.clientWidth || this.options.width;
    const canvasX = canvasOffsetX * (this.options.width / cssWidth);
    const time = this.xToTime(canvasX);

    const toneIntervalMs = (60 / this.intonationData.sampleRate) * 1000;
    const index = Math.round(time / toneIntervalMs);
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
    const boundsWidth = parent?.clientWidth || this.canvas.clientWidth || this.options.width;
    const boundsHeight = parent?.clientHeight || this.canvas.clientHeight || this.options.height;

    let left = this.canvas.offsetLeft + this.lastMouseX + offset;
    let top = this.canvas.offsetTop + this.lastMouseY - offset - tooltipHeight;

    left = Math.max(0, Math.min(left, boundsWidth - tooltipWidth));
    top = Math.max(0, Math.min(top, boundsHeight - tooltipHeight));

    this.tooltipEl.style.left = `${left}px`;
    this.tooltipEl.style.top = `${top}px`;
  }

  private startDrag(e: MouseEvent): void {
    this.isDragging = true;
    this.dragStartX = e.offsetX;
    this.dragStartViewTime = this.viewStartTime;
    this.canvas.style.cursor = 'grabbing';

    // Prevent text selection during drag
    e.preventDefault();
  }

  private updateDrag(e: MouseEvent): void {
    if (!this.isDragging) return;

    const deltaX = e.offsetX - this.dragStartX;
    const deltaTime = (deltaX / this.options.width) * this.viewDuration;

    // Calculate new view start time (dragging left moves forward in time, right moves backward)
    const newViewStartTime = this.dragStartViewTime - deltaTime;

    // Clamp to valid boundaries
    const maxViewStartTime = Math.max(0, this.totalDuration - this.viewDuration);
    this.viewStartTime = Math.max(0, Math.min(maxViewStartTime, newViewStartTime));

    // Redraw with new viewport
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
      const mouseEvent = new MouseEvent('mousedown', {
        clientX: touch.clientX,
        clientY: touch.clientY
      });
      // Convert touch to mouse coordinates relative to canvas
      const offsetX = touch.clientX - rect.left;
      const offsetY = touch.clientY - rect.top;

      if (this.isScrollingEnabled) {
        this.isDragging = true;
        this.dragStartX = offsetX;
        this.dragStartViewTime = this.viewStartTime;
        this.canvas.style.cursor = 'grabbing';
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
        this.zoom(zoomFactor, this.pinchCenterX);
      }

      this.lastPinchDistance = currentDistance;
    } else if (e.touches.length === 1 && this.isDragging && !this.isZooming) {
      // Single touch drag
      const touch = e.touches[0];
      const rect = this.canvas.getBoundingClientRect();
      const offsetX = touch.clientX - rect.left;

      const deltaX = offsetX - this.dragStartX;
      const deltaTime = (deltaX / this.options.width) * this.viewDuration;
      const newViewStartTime = this.dragStartViewTime - deltaTime;

      const maxViewStartTime = Math.max(0, this.totalDuration - this.viewDuration);
      this.viewStartTime = Math.max(0, Math.min(maxViewStartTime, newViewStartTime));

      this.draw();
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

  private zoom(factor: number, centerX: number): void {
    if (!this.totalDuration) return;

    const oldViewDuration = this.viewDuration;
    const oldViewStartTime = this.viewStartTime;

    // Calculate the time point at the center of the zoom
    const centerTime = this.viewStartTime + (centerX / this.options.width) * this.viewDuration;

    // Calculate new view duration with better bounds checking
    let newViewDuration = this.viewDuration * factor;

    // Apply zoom limits more conservatively
    newViewDuration = Math.max(this.options.minZoomDuration, newViewDuration);
    newViewDuration = Math.min(this.options.maxZoomDuration, newViewDuration);
    newViewDuration = Math.min(newViewDuration, this.totalDuration);

    if (Math.abs(newViewDuration - this.viewDuration) < this.viewDuration * 0.001) return; // Prevent tiny changes

    // Calculate new view start time to keep the center point stable
    const centerRatio = centerX / this.options.width;
    let newViewStartTime = centerTime - (newViewDuration * centerRatio);

    // Apply bounds more carefully
    const maxViewStartTime = this.totalDuration - newViewDuration;
    newViewStartTime = Math.max(0, Math.min(maxViewStartTime, newViewStartTime));

    // Ensure we don't go beyond the data bounds
    if (newViewStartTime >= 0 && newViewStartTime + newViewDuration <= this.totalDuration + 1) {
      this.viewDuration = newViewDuration;
      this.viewStartTime = newViewStartTime;
      const denominator = this.scheduledDurationMs > 0 ? this.scheduledDurationMs : this.totalDuration;
      if (denominator > 0) {
        this.savedZoomFraction = this.viewDuration / denominator;
      }

      // Update scrolling state
      this.isScrollingEnabled = this.viewDuration < this.totalDuration;
      this.updateCursor();

      this.draw();
    } else {
      // If bounds check fails, revert to old values
      console.warn('Zoom bounds check failed, reverting', {
        newViewStartTime,
        newViewDuration,
        totalDuration: this.totalDuration
      });
    }
  }

  private resetZoom(): void {
    if (!this.totalDuration) return;

    this.viewStartTime = 0;
    this.viewDuration = this.totalDuration > this.options.scrollThreshold
      ? this.options.viewportDuration
      : this.totalDuration;

    this.updateScrollingState();
    this.savedZoomFraction = null;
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
    this.intonationData = this.computeIntonationData(clip, offsetSamples);
    this.currentClip = clip;
    this.currentOffsetSamples = offsetSamples;
    if (this.type === 'spectrogram') this.ensureSpectrogram();
    this.clicks = clip.playClicks;
    this.recordSpeed = clip.recordSpeed;
    this.latency = clip.clickOffsetMs - offsetMs;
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
    const { frames, bins, db } = result;
    const rowMax = new Float32Array(bins).fill(-Infinity);
    for (let f = 0; f < frames; f++) {
      for (let b = 0; b < bins; b++) {
        const v = db[f * bins + b];
        if (v > rowMax[b]) rowMax[b] = v;
      }
    }
    let lo = 0, hi = bins - 1;
    while (lo < hi && rowMax[lo] < SPECTROGRAM_TRIM_DB) lo++;
    while (hi > lo && rowMax[hi] < SPECTROGRAM_TRIM_DB) hi--;
    this.spectrogram.result = result;
    this.spectrogram.done = true;
    this.spectrogram.loBin = Math.max(0, lo - SPECTROGRAM_TRIM_PAD_BINS);
    this.spectrogram.hiBin = Math.min(bins - 1, hi + SPECTROGRAM_TRIM_PAD_BINS);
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
    );
    this.timeBar.setDuration(this.totalDuration);

    // Always reset to beginning
    this.viewStartTime = 0;

    if (this.savedZoomFraction === null) {
      // Never manually zoomed: fall back to the fixed default viewport for long
      // recordings, or show the whole clip for short ones.
      this.isScrollingEnabled = this.totalDuration > this.options.scrollThreshold;
      this.viewDuration = this.isScrollingEnabled ? this.options.viewportDuration : this.totalDuration;
    } else {
      // A saved zoom fraction applies regardless of clip length, so it sticks
      // across recordings even when a take is shorter than scrollThreshold.
      const desiredViewDuration = this.savedZoomFraction * this.scheduledDurationMs;
      const clampedDuration = Math.max(
        this.options.minZoomDuration,
        Math.min(this.options.maxZoomDuration, desiredViewDuration)
      );
      this.viewDuration = Math.min(clampedDuration, this.totalDuration);
      this.isScrollingEnabled = this.viewDuration < this.totalDuration;
    }

    this.updateCursor();
  }

  // `startMs`: where in the clip playback starts (the time bar's cursor).
  startPlayback(playbackRate: number = 1, startMs: number = 0): void {
    this.playbackStartTime = Date.now() - startMs / playbackRate;
    this.playbackRate = playbackRate;
    this.isPlaybackActive = true;

    // Reset any drag state when starting playback
    this.endDrag();

    // Show the start point, where the marker would sit if playback had scrolled there.
    if (this.isScrollingEnabled) {
      this.viewStartTime = this.clampViewStart(startMs - this.viewDuration * this.playbackMarkerPosition);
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
    this.updateCursor(); // Update cursor when playback stops
    this.draw(); // Redraw without playback line
  }

  // The cursor, in ms after the clip's start (the silence offset).
  cursorMs(): number {
    return this.isPlaybackActive
      ? Math.max(0, Math.min(this.totalDuration, this.elapsedMs()))
      : this.timeBar.getPosition();
  }

  setCursorMs(ms: number): void {
    this.timeBar.setPosition(ms);
    if (!this.isPlaybackActive) {
      this.scrollToShow(this.timeBar.getPosition());
      this.draw();
    }
  }

  durationMs(): number {
    return this.totalDuration;
  }

  // Where Play starts: the cursor, or the beginning once the cursor is at the end.
  playStartMs(): number {
    const cursor = this.cursorMs();
    return cursor >= this.totalDuration ? 0 : cursor;
  }

  set onSeek(handler: ((ms: number) => void) | null) {
    this.timeBar.onSeek = handler;
  }

  private elapsedMs(): number {
    return (Date.now() - this.playbackStartTime) * this.playbackRate;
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

  // Replicates drawMetronomeBeats()'s accumulation to get each recording click's absolute
  // timestamp, in the same coordinate space as viewStartTime/viewDuration.
  private recordingClickTimestamps(): number[] {
    const timestamps: number[] = [];
    let currentTime = this.latency;
    for (const click of this.clicks) {
      if (!click.recording) continue;
      timestamps.push(currentTime);
      currentTime += click.delay / this.recordSpeed;
    }
    return timestamps;
  }

  clear(): void {
    this.loudnessData = [];
    this.tuner.cancel();
    this.intonationData = null;
    this.intonationCache = null;
    this.currentClip = null;
    this.spectrogram = null;
    this.spectrogramImage = null;
    this.clicks = [];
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
        const zoomPercent = Math.round((this.options.viewportDuration / this.viewDuration) * 100);
        statusInfo = ` (${zoomPercent}% zoom)`;
      }

      this.statsDiv.innerText = `Max Vol: ${value}${statusInfo}`;

      let fastestClick = Infinity;
      for (const click of this.clicks) {
        fastestClick = Math.min(fastestClick, click.delay);
      }
      fastestClick /= this.recordSpeed;
      this.statsDiv.innerText += `, Click Dur: ${Math.round(fastestClick)}ms`;
    }
  }

  private draw(): void {
    const { width, height, backgroundColor, waveformColor, gridColor, showGrid } = this.options;

    // Re-derive the tooltip from the last known cursor position (not just on
    // mousemove) - autoscroll during playback moves viewStartTime under a
    // stationary cursor, which would otherwise leave a stale note showing.
    if (this.tooltipArmed) {
      this.updateTooltip();
    }

    // Clear canvas
    this.ctx.fillStyle = backgroundColor;
    this.ctx.fillRect(0, 0, width, height);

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
      if (showGrid) {
        this.drawGrid();
      }
      this.drawEmptyState();
      return;
    }

    if (spectrogramMode) {
      this.setStats(this.loudnessData.reduce((m, d) => Math.max(m, d.loudness), 0));
    } else {
      this.drawWaveform(this.loudnessData);
    }

    // Draw grid on top of waveform fill so lines remain visible
    if (showGrid) {
      this.drawGrid();
    }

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
        this.drawPositionLine(this.timeToX(cursor));
      }
    }
  }

  private drawGrid(): void {
    const { width, height, gridColor } = this.options;
    this.ctx.strokeStyle = gridColor;
    this.ctx.lineWidth = 0.5;

    // Horizontal grid lines (amplitude) - fewer lines since we have mirrored waveform
    const centerY = height / 2;

    // Center line (emphasized) - the waveform's zero line; the spectrogram has none,
    // so there it stays as faint as the other lines (the loop below draws it).
    if (this.type !== 'spectrogram') {
      this.ctx.lineWidth = 1;
      this.ctx.beginPath();
      this.ctx.moveTo(0, centerY);
      this.ctx.lineTo(width, centerY);
      this.ctx.stroke();
    }

    const lineEveryLoudness = 50;
    const maxLoudness = this.loudnessData.reduce((m, d) => Math.max(m, d.loudness), 0) * 1000;
    const maxAmplitude = height * 0.4; // Use 40% of height for each side (80% total)
    const offsetDistance = lineEveryLoudness * maxAmplitude / maxLoudness;

    if (offsetDistance <= 0) {
      return;
    }

    // Amplitude grid lines
    this.ctx.lineWidth = 0.5;
    let offset = 0;
    while (offset < (height / 2)) {
      // Upper lines
      this.ctx.beginPath();
      this.ctx.moveTo(0, centerY - offset);
      this.ctx.lineTo(width, centerY - offset);
      this.ctx.stroke();

      // Lower lines
      this.ctx.beginPath();
      this.ctx.moveTo(0, centerY + offset);
      this.ctx.lineTo(width, centerY + offset);
      this.ctx.stroke();

      offset += offsetDistance;
    }

    // Time grid lines (vertical) - more useful when scrolling
    if (this.isScrollingEnabled) {
      this.ctx.strokeStyle = gridColor + '80'; // More transparent
      this.ctx.lineWidth = 0.5;

      // Draw time markers every second
      const secondInterval = 1000; // 1 second in ms
      const startSecond = Math.floor(this.viewStartTime / secondInterval) * secondInterval;

      for (let time = startSecond; time <= this.viewStartTime + this.viewDuration; time += secondInterval) {
        if (time >= this.viewStartTime && time <= this.viewStartTime + this.viewDuration) {
          const x = this.timeToX(time);
          this.ctx.beginPath();
          this.ctx.moveTo(x, 0);
          this.ctx.lineTo(x, height);
          this.ctx.stroke();
        }
      }
    }
  }

  private timeToX(timestamp: number): number {
    return ((timestamp - this.viewStartTime) / this.viewDuration) * this.options.width;
  }

  private xToTime(canvasX: number): number {
    return this.viewStartTime + (canvasX / this.options.width) * this.viewDuration;
  }

  private static readonly CHROMATIC_COLORS: { [key: string]: string } = buildChromaticColors();
  private static readonly PITCH_BG_LOUDNESS_THRESHOLD = 0.015; // RMS below this = no background color
  private static readonly PITCH_ONSET_MARKER_WIDTH = 1; // px, darker sliver marking where each new pitch color begins
  // Scaling rgb channels down (shading toward black) muddies saturated hues like pink toward grey/maroon
  // rather than reading as a darker version of the same color, so keep this mild.
  private static readonly PITCH_ONSET_DARKEN_FACTOR = 0.9;

  // Segment alpha can be as low as ~0.1, and at that opacity any color gets diluted almost entirely
  // by the near-white canvas background and reads as grey rather than its hue - so the marker is
  // always drawn fully opaque, reading as the note's own vivid hue instead of a tint of it.
  private darkenColor(rgbaColor: string, factor: number): string {
    const match = rgbaColor.match(/rgba\((\d+), (\d+), (\d+)/);
    if (!match) return rgbaColor;
    const [, r, g, b] = match;
    const dr = Math.round(parseInt(r) * factor);
    const dg = Math.round(parseInt(g) * factor);
    const db = Math.round(parseInt(b) * factor);
    return `rgb(${dr}, ${dg}, ${db})`;
  }

  private getWaveformColors(visibleData: LoudnessData[]): (WaveformPitch | null)[] {
    if (!this.intonationData || this.intonationData.points.length === 0) {
      return visibleData.map(() => null);
    }

    const toneIntervalMs = (60 / this.intonationData.sampleRate) * 1000;
    const loudnessThreshold = Visualizer.PITCH_BG_LOUDNESS_THRESHOLD;

    // Map each loudness data point to its corresponding intonation color
    return visibleData.map(point => {
      if (point.loudness < loudnessThreshold) return null;

      const intonationIndex = Math.round(point.timestamp / toneIntervalMs);
      if (intonationIndex >= 0 && intonationIndex < this.intonationData!.points.length) {
        const intonationPoint = this.intonationData!.points[intonationIndex];

        if (!intonationPoint) return null;

        // Extract note name without octave (e.g., "C4" -> "C")
        const noteName = intonationPoint.name.replace(/\d+$/, '');
        const baseColor = Visualizer.CHROMATIC_COLORS[noteName];

        if (!baseColor) return null;

        // Extract octave number
        const octaveMatch = intonationPoint.name.match(/\d+$/);
        const octave = octaveMatch ? parseInt(octaveMatch[0]) : 4;

        // Map octave to opacity: lower octaves = less opaque, higher = more opaque
        // Range spans octave 1-7 (bass clarinet reaches concert octave 1)
        // Map octave 1 -> 0.1 opacity, octave 7 -> 0.3 opacity (pastel effect)
        const minOctave = 1;
        const maxOctave = 7;
        const minOpacity = 0.1;
        const maxOpacity = 0.3;

        const clampedOctave = Math.max(minOctave, Math.min(maxOctave, octave));
        const opacity = minOpacity + (clampedOctave - minOctave) * (maxOpacity - minOpacity) / (maxOctave - minOctave);

        // Convert hex color to rgba with opacity
        const r = parseInt(baseColor.slice(1, 3), 16);
        const g = parseInt(baseColor.slice(3, 5), 16);
        const b = parseInt(baseColor.slice(5, 7), 16);

        return { color: `rgba(${r}, ${g}, ${b}, ${opacity})`, note: intonationPoint.name };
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
    const { width, height } = this.options;
    const key = `${this.viewStartTime}|${this.viewDuration}|${result.frames}`;
    if (this.spectrogramImage?.key !== key) {
      const image = document.createElement('canvas');
      image.width = width;
      image.height = height;
      image.getContext('2d')!.putImageData(
        this.renderSpectrogram(result, this.spectrogram.loBin, this.spectrogram.hiBin, width, height), 0, 0);
      this.spectrogramImage = { key, image };
    }
    this.ctx.drawImage(this.spectrogramImage.image, 0, 0);
  }

  private renderSpectrogram(result: SpectrogramResult, lo: number, hi: number, width: number, height: number): ImageData {
    const { frames, bins, frameMs, db } = result;
    const image = this.ctx.createImageData(width, height);
    const px = image.data, lut = Visualizer.SPECTROGRAM_LUT;
    const column = new Float32Array(bins);
    const floor = SPECTROGRAM_FLOOR_DB;
    // Precompute each pixel row's (fractional) bin; row 0 is the top (highest pitch).
    const rowBin = new Float32Array(height);
    for (let y = 0; y < height; y++) rowBin[y] = hi - ((y + 0.5) / height) * (hi - lo);

    for (let x = 0; x < width; x++) {
      const t0 = this.xToTime(x), t1 = this.xToTime(x + 1);
      // Frames whose centers fall in this pixel column; at least the nearest one.
      let f0 = Math.ceil(t0 / frameMs), f1 = Math.floor(t1 / frameMs);
      if (f1 < f0) { f0 = f1 = Math.round((t0 + t1) / 2 / frameMs); }
      f0 = Math.max(0, f0); f1 = Math.min(frames - 1, f1);
      if (f0 > f1) continue; // no data: stays transparent
      column.fill(-Infinity);
      // Zoomed out, a column spans many frames: take the loudest (stride caps the cost).
      const stride = Math.max(1, Math.floor((f1 - f0 + 1) / 16));
      for (let f = f0; f <= f1; f += stride) {
        const base = f * bins;
        for (let b = lo; b <= hi; b++) {
          const v = db[base + b];
          if (v > column[b]) column[b] = v;
        }
      }
      for (let y = 0; y < height; y++) {
        const i = (y * width + x) * 4;
        const fb = rowBin[y], b0 = Math.floor(fb), b1 = Math.min(hi, b0 + 1), fr = fb - b0;
        const v = column[b0] * (1 - fr) + column[b1] * fr;
        const level = Math.max(0, Math.min(255, Math.round(((v - floor) / -floor) * 255)));
        for (let c = 0; c < 4; c++) px[i + c] = lut[level * 4 + c];
      }
    }
    return image;
  }

  // Note name nearest the given canvas y in spectrogram mode, e.g. "C#4/Db4".
  private spectrogramNoteAt(canvasOffsetY: number): string | null {
    if (!this.spectrogram?.result) return null;
    const cssHeight = this.canvas.clientHeight || this.options.height;
    const y = canvasOffsetY * (this.options.height / cssHeight);
    const { loBin, hiBin } = this.spectrogram;
    const bin = hiBin - (y / this.options.height) * (hiBin - loBin);
    const midi = Math.round(binMidi(bin));
    return noteDisplayName(`${CHROMATIC_NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`);
  }

  private drawPitchBackground(data: LoudnessData[]): void {
    const visibleData = data.filter(point =>
      point.timestamp >= this.viewStartTime &&
      point.timestamp <= this.viewStartTime + this.viewDuration
    );
    if (visibleData.length < 2) return;

    const { height } = this.options;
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
          this.ctx.fillStyle = this.darkenColor(color, Visualizer.PITCH_ONSET_DARKEN_FACTOR);
          this.ctx.fillRect(x1, 0, markerEnd - x1, height);

          // Color already includes opacity from getWaveformColors
          this.ctx.fillStyle = color;
          this.ctx.fillRect(markerEnd, 0, x2 - markerEnd, height);
        } else {
          this.ctx.fillStyle = color;
          this.ctx.fillRect(x1, 0, x2 - x1, height);
        }

        prevNote = seg.note;
      }

      segStart = segEnd;
    }
  }

  private drawWaveform(data: LoudnessData[]): void {
    if (data.length < 2) return;

    const { width, height, waveformColor, backgroundColor } = this.options;

    // Filter data to only include points in the current viewport
    const visibleData = data.filter(point =>
      point.timestamp >= this.viewStartTime &&
      point.timestamp <= this.viewStartTime + this.viewDuration
    );

    if (visibleData.length === 0) return;

    // Find maximum loudness for dynamic scaling
    const maxLoudness = data.reduce((m, d) => Math.max(m, d.loudness), 0);
    if (maxLoudness === 0) return; // Avoid division by zero

    this.setStats(maxLoudness);

    const centerY = height / 2;
    const maxAmplitude = height * 0.4; // Use 40% of height for each side (80% total)

    // Mask pitch background bands under the waveform with opaque background,
    // then draw translucent waveform fill on top
    for (const fillColor of [backgroundColor, waveformColor + '20']) {
      this.ctx.fillStyle = fillColor;
      this.ctx.beginPath();

      // Upper path
      let firstPoint = true;
      for (const point of visibleData) {
        const x = this.timeToX(point.timestamp);
        const normalizedLoudness = point.loudness / maxLoudness;
        const amplitude = normalizedLoudness * maxAmplitude;
        const y = centerY - amplitude;

        if (firstPoint) {
          this.ctx.moveTo(Math.max(0, x), y);
          firstPoint = false;
        } else {
          this.ctx.lineTo(Math.max(0, x), y);
        }
      }

      // Lower path (in reverse)
      for (let i = visibleData.length - 1; i >= 0; i--) {
        const point = visibleData[i];
        const x = this.timeToX(point.timestamp);
        const normalizedLoudness = point.loudness / maxLoudness;
        const amplitude = normalizedLoudness * maxAmplitude;
        const y = centerY + amplitude;
        this.ctx.lineTo(Math.max(0, x), y);
      }

      this.ctx.closePath();
      this.ctx.fill();
    }

    // Draw outline on top of fills
    this.ctx.strokeStyle = waveformColor;
    this.ctx.lineWidth = 1;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';

    // Draw upper half
    this.ctx.beginPath();
    let firstPoint = true;
    for (const point of visibleData) {
      const x = this.timeToX(point.timestamp);
      const normalizedLoudness = point.loudness / maxLoudness; // Scale to 0-1
      const amplitude = normalizedLoudness * maxAmplitude;
      const y = centerY - amplitude; // Upper half

      if (firstPoint) {
        this.ctx.moveTo(Math.max(0, x), y);
        firstPoint = false;
      } else {
        this.ctx.lineTo(Math.max(0, x), y);
      }
    }
    this.ctx.stroke();

    // Draw lower half (mirrored)
    this.ctx.beginPath();
    firstPoint = true;
    for (const point of visibleData) {
      const x = this.timeToX(point.timestamp);
      const normalizedLoudness = point.loudness / maxLoudness; // Scale to 0-1
      const amplitude = normalizedLoudness * maxAmplitude;
      const y = centerY + amplitude; // Lower half

      if (firstPoint) {
        this.ctx.moveTo(Math.max(0, x), y);
        firstPoint = false;
      } else {
        this.ctx.lineTo(Math.max(0, x), y);
      }
    }
    this.ctx.stroke();
  }

  private drawMetronomeBeats(): void {
    const { width, height } = this.options;

    // Draw beat markers
    this.ctx.lineWidth = 1;

    // Start from the first beat that's visible in the viewport
    let currentTime = this.latency;

    // Draw beats within the viewport
    for (const click of this.clicks) {
      // Stop if we've gone past the end of the visible viewport
      if (currentTime > this.viewStartTime + this.viewDuration) {
        return;
      }
      if (!click.recording) {
        continue;
      }

      // Only draw if within the visible viewport
      if (currentTime >= this.viewStartTime && currentTime <= this.viewStartTime + this.viewDuration) {
        const x = this.timeToX(currentTime);

        // Only draw if within canvas bounds and has a level
        if (x >= 0 && x <= width && click.level > 0) {
          this.ctx.strokeStyle = this.clickLines[click.level];
          this.ctx.beginPath();
          this.ctx.moveTo(x, 0);
          this.ctx.lineTo(x, height);
          this.ctx.stroke();
        }
      }

      currentTime += click.delay / this.recordSpeed;
    }
  }

  private drawIntonation(): void {
    if (!this.tuner.tunerEnabled() || !this.intonationData) return;

    // Time between each intonation sample, in ms
    const toneIntervalMs = (60 / this.intonationData.sampleRate) * 1000;
    const { height } = this.options;
    const y0 = height / 2;
    let currentTime = 0;

    this.ctx.lineWidth = 2;
    this.ctx.strokeStyle = '#29755c';
    this.ctx.beginPath();

    let pathStarted = false;

    this.intonationData.points.forEach(point => {
      if (point && currentTime >= this.viewStartTime && currentTime <= this.viewStartTime + this.viewDuration) {
        const x = this.timeToX(currentTime);
        const y = y0 - (point.cents * height / 100);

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
      currentTime += toneIntervalMs;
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

      // Calculate new viewport start time to keep the playback marker at the threshold position
      const newViewStartTime = currentPlaybackTime - (this.viewDuration * this.playbackMarkerPosition);

      // Don't scroll past the end
      const maxViewStartTime = this.totalDuration - this.viewDuration;
      this.viewStartTime = Math.min(newViewStartTime, Math.max(0, maxViewStartTime));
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
    this.drawPositionLine(this.timeToX(elapsedTime));
  }

  private drawPositionLine(x: number): void {
    const { height } = this.options;
    this.ctx.strokeStyle = '#FF0000'; // Red color for playback indicator
    this.ctx.lineWidth = 2;
    this.ctx.beginPath();
    this.ctx.moveTo(x, 0);
    this.ctx.lineTo(x, height);
    this.ctx.stroke();
  }

  private animatePlayback(): void {
    if (!this.isPlaybackActive) return;

    this.draw();
    this.animationFrameId = requestAnimationFrame(() => this.animatePlayback());
  }

  private drawEmptyState(): void {
    const { width, height } = this.options;
    this.ctx.fillStyle = '#6c757d';
    this.ctx.font = '16px system-ui, -apple-system, sans-serif';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    this.setStats();
  }
}
