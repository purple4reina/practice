// Keeps at least one of two switches on: turning off the last one turns on the
// other. If both start off, `first` is turned on. Call it after everything else
// that listens to the switches is set up.
export default function keepOneOn(first: string, second: string): void {
  const [a, b] = [first, second].map(id => document.getElementById(id) as HTMLInputElement);
  const check = (other: HTMLInputElement) => { if (!a.checked && !b.checked) other.click(); };
  a.addEventListener("click", () => check(b));
  b.addEventListener("click", () => check(a));
  check(a);
}
