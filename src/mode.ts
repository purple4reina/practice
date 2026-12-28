import QueryParams from "./query-params";

export type Mode = "basic" | "scientific";

const TITLES: Record<Mode, string> = {
  basic: "Practice Metronome",
  // The iOS app is sold under its own name.
  scientific: import.meta.env.MODE === "ios" ? "Practice to Perfection" : "Practice Recorder",
};

export function isBasicMode(): boolean {
  return document.body.classList.contains("basic-mode");
}

// Shows the mode from the URL, and calls `onChange` each time the user switches.
// The body class hides the other mode's elements (see style.css).
export function initModes(onChange: (mode: Mode) => void): void {
  const select = document.getElementById("mode") as HTMLSelectElement;
  select.value = QueryParams.get("mode") === "basic" ? "basic" : "scientific";
  show(select.value as Mode);
  select.addEventListener("change", () => {
    const mode = select.value as Mode;
    QueryParams.set("mode", mode);
    show(mode);
    onChange(mode);
  });
}

function show(mode: Mode): void {
  document.body.classList.toggle("basic-mode", mode === "basic");
  document.title = TITLES[mode];
  document.querySelectorAll(".app-title").forEach(el => el.textContent = TITLES[mode]);
}
