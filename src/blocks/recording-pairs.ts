import { BlockOpts } from "./block";

// Start Recording and Stop Recording take turns, in pairs, between Start and Stop.
// These rules work on block types: "start" = Start, "record" = Start Recording,
// "stop" = Stop Recording, "done" = Stop.

export type BlockConfig = [type: string, opts: BlockOpts];

// The blocks of a URL, without those that break the rules and with any missing ones.
export function normalizeConfigs(configs: BlockConfig[]): BlockConfig[] {
  const result: BlockConfig[] = [];
  const has = (type: string) => result.some(([t]) => t === type);
  let recording = false;
  for (const config of configs) {
    const [type] = config;
    if ((type === "start" || type === "done") && has(type)) continue;
    if (type === "record" || type === "stop") {
      if (has("done") || recording === (type === "record")) continue;
      recording = type === "record";
    }
    result.push(config);
  }

  if (!has("start")) result.unshift(["start", {}]);
  if (!has("done")) result.push(["done", {}]);
  const missing: BlockConfig[] = [];
  if (!has("record")) missing.push(["record", {}]);
  if (recording || !has("record")) missing.push(["stop", {}]);
  result.splice(result.findIndex(([type]) => type === "done"), 0, ...missing);
  return result;
}

// Where a pair goes when it is added at `index`, and its blocks in order. Inside
// another pair it splits that one in two, so it stops first.
export function placePair(types: string[], index: number): { index: number, pair: [string, string] } {
  const at = Math.min(Math.max(index, types.indexOf("start") + 1), types.indexOf("done"));
  const before = types.slice(0, at);
  const inside = before.lastIndexOf("record") > before.lastIndexOf("stop");
  return { index: at, pair: inside ? ["stop", "record"] : ["record", "stop"] };
}

// The recording blocks that can be deleted together with the one at `index`: the one
// just before it and the one just after. Any other would leave two of a kind in a row.
export function partnersOf(types: string[], index: number): number[] {
  const isRecording = (type: string) => type === "record" || type === "stop";
  const before = types.slice(0, index).map(isRecording).lastIndexOf(true);
  const after = types.findIndex((type, i) => i > index && isRecording(type));
  return [before, after].filter(i => i >= 0);
}
