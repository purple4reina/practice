export interface CustomClick {
  // null until the text writes a level; the block then takes the pattern's level.
  level: number | null;
  ms: number;
}

const ENTRY = /^(?:([0-4]):)?(\d+(?:\.\d+)?)$/;

// Parses "level:ms" entries separated by commas and/or whitespace. An entry
// without a level keeps the last level written before it. Returns null if any
// entry is invalid, and [] for blank text.
export function parseCustomClicks(text: string): CustomClick[] | null {
  const tokens = text.replace(/\s*:\s*/g, ":").split(/[\s,]+/).filter(t => t !== "");
  const clicks: CustomClick[] = [];
  let level: number | null = null;
  for (const token of tokens) {
    const match = token.match(ENTRY);
    if (!match) return null;
    if (match[1] !== undefined) level = parseInt(match[1]);
    clicks.push({ level, ms: parseFloat(match[2]) });
  }
  return clicks;
}

// Block options in the URL are space-separated "key:value" pairs, so the text
// can hold neither ":" nor spaces there.
export function encodeClicksText(text: string): string {
  return text.replace(/:/g, "~").replace(/\s+/g, "+");
}

export function decodeClicksText(s: string): string {
  return s.replace(/~/g, ":").replace(/\+/g, " ");
}
