import QueryParams from "./query-params";

export type Mode = "basic" | "scientific";

// The iOS app is sold under its own name.
const SCIENTIFIC_TITLE = import.meta.env.MODE === "ios" ? "Practice to Perfection" : "Practice Recorder";

function title(): string {
  if (!isBasicMode()) return SCIENTIFIC_TITLE;
  const on = (id: string) => (document.getElementById(id) as HTMLInputElement).checked;
  return on("basic-tuner-enabled") && !on("basic-metronome-enabled") ? "Practice Tuner" : "Practice Metronome";
}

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
  for (const id of ["basic-metronome-enabled", "basic-tuner-enabled"]) {
    document.getElementById(id)!.addEventListener("click", showTitle);
  }
}

function show(mode: Mode): void {
  document.body.classList.toggle("basic-mode", mode === "basic");
  showTitle();
}

function showTitle(): void {
  document.title = title();
  document.querySelectorAll(".app-title").forEach(el => el.textContent = document.title);
}
