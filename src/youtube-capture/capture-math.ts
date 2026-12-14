const ID = /^[\w-]{11}$/;

// The 11-character video id from a YouTube URL in any common form, or a bare id.
export function parseYouTubeId(input: string): string | null {
  const text = input.trim();
  if (ID.test(text)) return text;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") {
    id = url.pathname.slice(1);
  } else if (host === "youtube.com") {
    id = url.searchParams.get("v") ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] ?? null;
  }
  return id && ID.test(id) ? id : null;
}

// Seconds from "s", "m:ss" or "h:mm:ss" (the last part may have decimals).
export function parseTime(input: string): number | null {
  const parts = input.trim().split(":");
  if (parts.length > 3) return null;
  let seconds = 0;
  for (let i = 0; i < parts.length; i++) {
    const last = i === parts.length - 1;
    if (!(last ? /^\d+(\.\d+)?$/ : /^\d+$/).test(parts[i])) return null;
    const value = parseFloat(parts[i]);
    if (i > 0 && value >= 60) return null;
    seconds = seconds * 60 + value;
  }
  return seconds;
}

// "m:ss" with one decimal when there is one, e.g. 150.54 -> "2:30.5".
export function formatTime(seconds: number): string {
  const tenths = Math.round(seconds * 10);
  const minutes = Math.floor(tenths / 600);
  const rest = (tenths % 600) / 10;
  const secs = rest.toFixed(1).replace(/\.0$/, "");
  return `${minutes}:${rest < 10 ? "0" : ""}${secs}`;
}

// A reading of the player's clock, taken when `sample` samples had been captured.
export interface TimeMark {
  sample: number;
  videoTime: number;
}

// The video time of the first captured sample. Each mark gives one estimate; the
// player's clock is coarse and sometimes stale, so take the median.
export function videoTimeAtSampleZero(marks: TimeMark[], sampleRate: number): number {
  const offsets = marks.map(m => m.videoTime - m.sample / sampleRate).sort((a, b) => a - b);
  const mid = Math.floor(offsets.length / 2);
  return offsets.length % 2 ? offsets[mid] : (offsets[mid - 1] + offsets[mid]) / 2;
}

// The samples from video time `start` to `stop`, where sample 0 is at `zeroTime`.
export function trimToRange(
  channels: Float32Array[], sampleRate: number, zeroTime: number, start: number, stop: number,
): Float32Array[] {
  const length = channels[0]?.length ?? 0;
  const clamp = (t: number) => Math.min(length, Math.max(0, Math.round((t - zeroTime) * sampleRate)));
  const from = clamp(start);
  const to = clamp(stop);
  return channels.map(c => c.slice(from, to));
}

// The player's clock is a cached value that only changes when the player
// reports in; a repeated value is stale and would pull the estimate late.
export function freshMarks(marks: TimeMark[]): TimeMark[] {
  return marks.filter((m, i) => i === 0 || m.videoTime !== marks[i - 1].videoTime);
}
