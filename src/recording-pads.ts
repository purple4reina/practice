import { cookiePlusMinusControls } from "./controls";
import { DEFAULT_PRELAY_MS, DEFAULT_POSTLAY_MS } from "./clips";

// The Recording Prelay/Postlay settings in the Advanced menu, in ms. The
// postlay can never be less than the audio latency compensation: a smaller
// postlay, or a latency raised above it, sets the postlay to the latency.
export function recordingPadControls(audioLatency: () => number) {
  const prelay = cookiePlusMinusControls("prelay", "recording-prelay", { initial: DEFAULT_PRELAY_MS, min: 0, max: 2000 });
  const postlay = cookiePlusMinusControls("postlay", "recording-postlay", {
    initial: DEFAULT_POSTLAY_MS,
    min: () => Math.max(0, audioLatency()),
    max: 5000,
  });
  const postlayInput = document.getElementById("postlay-val")!;
  document.getElementById("audio-latency-compensator-val")!.addEventListener("input", () => {
    postlayInput.dispatchEvent(new Event("change"));
  });
  return { prelay, postlay };
}
