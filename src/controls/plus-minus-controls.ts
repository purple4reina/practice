import Cookies from "../cookies";

// `min` and `max` may be functions, for limits that move. Dispatch "change" on the
// control's input to apply a new limit to the current value.
// `saved` is a value from the URL or a cookie. If it isn't a number, `initial` is used.
type PlusMinusOpts = { saved?: string | number, initial: number, min: number | (() => number), max: number | (() => number) };

class PlusMinusControls {
  private _value: number = 0;

  private valueInput: HTMLInputElement | null = null;
  private minusButton: HTMLButtonElement | null = null;
  private plusButton: HTMLButtonElement | null = null;

  private minValue: () => number;
  private maxValue: () => number;

  constructor(name: string, opts: PlusMinusOpts) {
    const saved = parseInt(String(opts.saved), 10);  // whole numbers only, as in parseValue()
    this._value = isNaN(saved) ? opts.initial : saved;
    const min = opts.min;
    this.minValue = typeof min === "function" ? min : () => min;
    const max = opts.max;
    this.maxValue = typeof max === "function" ? max : () => max;

    this.valueInput = document.getElementById(`${name}-val`) as HTMLInputElement | null;
    this.minusButton = document.getElementById(`${name}-minus`) as HTMLButtonElement | null;
    this.plusButton = document.getElementById(`${name}-plus`) as HTMLButtonElement | null;

    this.valueInput?.addEventListener("change", this.setVal.bind(this));
    this.minusButton?.addEventListener("click", this.minusVal.bind(this));
    this.plusButton?.addEventListener("click", this.plusVal.bind(this));

    this.valueInput?.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        this.plusVal();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        this.minusVal();
      }
    });

    this.updateValueInputs();
  }

  public value(): number {
    return this._value;
  }

  private setVal(event: Event): void {
    const val = this.parseValue(event.target);
    this._value = val !== null ? val : this._value;
    this.updateValueInputs();
  }

  private minusVal(): void {
    this._value--;
    this.updateValueInputs();
  }

  private plusVal(): void {
    this._value++;
    this.updateValueInputs();
  }

  private updateValueInputs(): void {
    this._value = Math.max(this.minValue(), Math.min(this.maxValue(), this._value));
    if (this.valueInput) {
      this.valueInput.value = this._value.toString();
      this.valueInput.dispatchEvent(new CustomEvent("input", { bubbles: true }));
    }
  }

  private parseValue(target: EventTarget | null): number | null {
    if (!(target instanceof HTMLInputElement)) {
      console.error("Invalid target for input.");
      return null;
    }
    const value = parseInt(target.value.trim(), 10);
    if (isNaN(value)) {
      console.error("Value must be a valid integer.");
      return null;
    }
    return value;
  }
}

export default function plusMinusControls(name: string, opts: PlusMinusOpts): () => number {
  const c = new PlusMinusControls(name, opts);
  return c.value.bind(c);
}

// A plusMinusControls whose value persists in a cookie: per device, not in the URL.
export function cookiePlusMinusControls(
  name: string,
  cookieName: string,
  opts: PlusMinusOpts,
): () => number {
  const value = plusMinusControls(name, { ...opts, saved: Cookies.get(cookieName) });
  document.getElementById(`${name}-val`)!.addEventListener("input", () => {
    Cookies.set(cookieName, value().toString());
  });
  return value;
}
