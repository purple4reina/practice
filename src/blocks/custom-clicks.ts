export interface CustomClick {
  // null until the text writes a level; the block then takes the pattern's level.
  level: number | null;
  ms: number;
}

const ENTRY = /^(?:([0-4]):)?(\d+(?:\.\d+)?)$/;

// Entries as written: `written` is the entry's own level, or null if it has none.
interface WrittenEntry {
  written: number | null;
  ms: number;
}

function parseWritten(text: string): WrittenEntry[] | null {
  const tokens = text.replace(/\s*:\s*/g, ":").split(/[\s,]+/).filter(t => t !== "");
  const entries: WrittenEntry[] = [];
  for (const token of tokens) {
    const match = token.match(ENTRY);
    if (!match) return null;
    entries.push({ written: match[1] === undefined ? null : parseInt(match[1]), ms: parseFloat(match[2]) });
  }
  return entries;
}

// Parses "level:ms" entries separated by commas and/or whitespace. An entry
// without a level keeps the last level written before it. Returns null if any
// entry is invalid, and [] for blank text.
export function parseCustomClicks(text: string): CustomClick[] | null {
  const entries = parseWritten(text);
  if (entries === null) return null;
  let level: number | null = null;
  return entries.map(e => {
    if (e.written !== null) level = e.written;
    return { level, ms: e.ms };
  });
}

// Adds a click `offsetMs` after the block's start. The block's own clicks sit at
// the block's start and at the end of each gap but the last; the last gap ends
// at whatever follows the block. A click inside a gap splits it, and a click
// past the end adds a gap. Returns the new text, or null when nothing changes:
// invalid text, a click at or before the block's start, or on an existing click.
export function insertClickAt(text: string, offsetMs: number): string | null {
  const entries = parseWritten(text);
  if (entries === null || offsetMs <= 0) return null;
  let position = 0;
  for (let i = 0; i < entries.length; i++) {
    const end = position + entries[i].ms;
    if (offsetMs < end) {
      const first = Math.round(offsetMs - position);
      const second = entries[i].ms - first;
      if (first <= 0 || second <= 0) return null;
      entries.splice(i, 1, { written: entries[i].written, ms: first }, { written: null, ms: second });
      return formatWritten(entries);
    }
    position = end;
  }
  const gap = Math.round(offsetMs - position);
  if (gap <= 0) return null;
  entries.push({ written: null, ms: gap });
  return formatWritten(entries);
}

function formatWritten(entries: WrittenEntry[]): string {
  return entries.map(e => (e.written === null ? `${e.ms}` : `${e.written}:${e.ms}`)).join(" ");
}

// Block options in the URL are space-separated "key:value" pairs, so the text
// can hold neither ":" nor spaces there.
export function encodeClicksText(text: string): string {
  return text.replace(/:/g, "~").replace(/\s+/g, "+");
}

export function decodeClicksText(s: string): string {
  return s.replace(/~/g, ":").replace(/\+/g, " ");
}
