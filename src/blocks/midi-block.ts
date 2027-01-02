import { Block } from "./block";
import { ClickState } from "./clicks";
import { keepSpaceKey } from "./html";
import { parseLilypond, MidiSequencer, TRANSPOSE_KEYS, transposeFrequency } from "../midi";

const TIME_SIGNATURES = [
  { label: "2/2", bottom: 2 },
  { label: "4/4", bottom: 4 },
  { label: "6/8", bottom: 8 },
];

export default class MidiBlock extends Block {
  static readonly type = "midi";

  private timeSig: () => number;
  private notation: () => string;
  private recEnable: () => boolean;
  private playEnable: () => boolean;
  private transpose: () => string;

  constructor(parent: HTMLElement, opts: any) {
    super();

    const initBottom = parseInt(opts.timeSig) || 4;
    const initNotation = (opts.notation || "").replace(/\+/g, ' ');
    // Strings from the URL, but booleans when copied from another block's getOpts().
    const initRecEnable = String(opts.recEnable) !== "false";
    const initPlayEnable = String(opts.playEnable) === "true";

    this.newBlockDiv(parent, opts.index, {
      title: "MIDI",
      col_1: `
        <div class="container">
          <div class="row-col input-group">
            <select class="form-select form-select" id="${this.id}-timesig">
              ${TIME_SIGNATURES.map(ts =>
                `<option value="${ts.bottom}"${ts.bottom === initBottom ? ' selected' : ''}>${ts.label}</option>`
              ).join('')}
            </select>
          </div>
        </div>`,
      col_2: `
        <div class="container">
          <div class="col input-group">
            <input type="text" class="form-control text-left" id="${this.id}-notation">
          </div>
        </div>`,
        col_4: `
          <div class="container">
            <div class="row">
              <div class="col-6 hanging-left">
                Recording:
              </div>
              <div class="col">
                <div class="form-check form-switch d-flex justify-content-center">
                  <input class="form-check-input" type="checkbox" id="${this.id}-rec-enable"${initRecEnable ? ' checked' : ''}>
                </div>
              </div>
            </div>
            <div class="row">
              <div class="col-6 hanging-left">
                Playback:
              </div>
              <div class="col">
                <div class="form-check form-switch d-flex justify-content-center">
                  <input class="form-check-input" type="checkbox" id="${this.id}-play-enable"${initPlayEnable ? ' checked' : ''}>
                </div>
              </div>
            </div>
          </div>`,
      gearMenu: {
        title: "Transpose",
        render: this.renderTransposeMenu.bind(this),
      },
    });

    const timeSigSelect = document.getElementById(`${this.id}-timesig`) as HTMLSelectElement;
    const notationInput = document.getElementById(`${this.id}-notation`) as HTMLTextAreaElement;
    notationInput.value = initNotation;  // not in the HTML above: it comes from the URL
    const recEnableCheckbox = document.getElementById(`${this.id}-rec-enable`) as HTMLInputElement;
    const playEnableCheckbox = document.getElementById(`${this.id}-play-enable`) as HTMLInputElement;

    this.timeSig = () => parseInt(timeSigSelect.value, 10);
    this.notation = () => notationInput.value;
    this.recEnable = () => recEnableCheckbox.checked;
    this.playEnable = () => playEnableCheckbox.checked;
    this.transpose = () => opts.transpose || "C";

    playEnableCheckbox.addEventListener("click", () => this.notifyPlaybackChanged());

    const validate = () => {
      const text = notationInput.value.trim();
      if (text === '') {
        notationInput.classList.remove('is-invalid');
        return;
      }
      const result = parseLilypond(text, this.timeSig());
      if (result === null) {
        notationInput.classList.add('is-invalid');
      } else {
        notationInput.classList.remove('is-invalid');
      }
    };

    timeSigSelect.addEventListener('change', validate);
    notationInput.addEventListener('blur', validate);
    notationInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') validate();
    });
    keepSpaceKey(notationInput);
  }

  private renderTransposeMenu(body: HTMLElement) {
    const current = this.transpose();
    body.innerHTML = `
      <select class="form-select" id="${this.id}-transpose">
        ${TRANSPOSE_KEYS.map(k =>
          `<option value="${k.value}"${k.value === current ? ' selected' : ''}>${k.label}</option>`
        ).join('')}
      </select>`;
    const select = document.getElementById(`${this.id}-transpose`) as HTMLSelectElement;
    this.transpose = () => select.value;
  }

  *clickIntervalGen(phase: "record" | "play", state: ClickState) {
    if (phase === "record" && !this.recEnable()) return;

    const notes = parseLilypond(this.notation(), this.timeSig());
    if (notes === null || notes.length === 0) return;

    const semitones = TRANSPOSE_KEYS.find(k => k.value === this.transpose())?.semitones || 0;
    const transposedNotes = semitones === 0 ? notes : notes.map(note => ({
      ...note,
      frequency: note.frequency === null ? null : transposeFrequency(note.frequency, semitones),
    }));

    // In playback the switch can change after the clicks are made, so its notes are always included.
    state.midiSequencers.push(new MidiSequencer(transposedNotes, phase === "play" ? this.playEnable : undefined));
  }

  getOpts(): any {
    return {
      timeSig: this.timeSig(),
      notation: this.notation(),
      recEnable: this.recEnable(),
      playEnable: this.playEnable(),
      transpose: this.transpose(),
    };
  }

  queryString(): string {
    return [
      `timeSig:${this.timeSig()}`,
      `notation:${this.notation().replace(/ /g, '+')}`,
      `recEnable:${this.recEnable()}`,
      `playEnable:${this.playEnable()}`,
      `transpose:${this.transpose()}`,
    ].join(' ');
  }
}
