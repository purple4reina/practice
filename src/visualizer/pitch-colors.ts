export const CHROMATIC_NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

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

const CHROMATIC_COLORS = buildChromaticColors();

// The color for a note name with its octave, e.g. "C4", or null if it isn't a note.
export function pitchColor(name: string): string | null {
  // Extract note name without octave (e.g., "C4" -> "C")
  const baseColor = CHROMATIC_COLORS[name.replace(/\d+$/, '')];
  if (!baseColor) return null;

  // Extract octave number
  const octaveMatch = name.match(/\d+$/);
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

  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

// Scaling rgb channels down (shading toward black) muddies saturated hues like pink toward grey/maroon
// rather than reading as a darker version of the same color, so keep this mild.
const ONSET_DARKEN_FACTOR = 0.9;

// Segment alpha can be as low as ~0.1, and at that opacity any color gets diluted almost entirely
// by the near-white canvas background and reads as grey rather than its hue - so the marker is
// always drawn fully opaque, reading as the note's own vivid hue instead of a tint of it.
export function onsetMarkerColor(rgbaColor: string): string {
  const match = rgbaColor.match(/rgba\((\d+), (\d+), (\d+)/);
  if (!match) return rgbaColor;
  const [, r, g, b] = match;
  const dr = Math.round(parseInt(r) * ONSET_DARKEN_FACTOR);
  const dg = Math.round(parseInt(g) * ONSET_DARKEN_FACTOR);
  const db = Math.round(parseInt(b) * ONSET_DARKEN_FACTOR);
  return `rgb(${dr}, ${dg}, ${db})`;
}
