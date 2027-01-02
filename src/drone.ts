import { midiToFreq } from "./pitch";
import { Synth } from "./synth";

// The values of the pitch menu, from C up.
const PITCHES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

export default class Drone {
  private synth: Synth;
  private oscillators: OscillatorNode[] = [];
  private masterGain: GainNode;
  private isPlaying: boolean = false;

  private droneButton = document.getElementById("drone") as HTMLElement;
  private pitchSelect = document.getElementById("drone-pitch") as HTMLSelectElement;
  private octaveSelect = document.getElementById("drone-octave") as HTMLSelectElement;

  private pitch: string = this.pitchSelect.value;
  private octave: string = this.octaveSelect.value;

  constructor(audioContext: AudioContext, volume: number = 0.25) {
    this.synth = new Synth(audioContext);

    this.masterGain = audioContext.createGain();
    this.masterGain.gain.value = volume;
    this.masterGain.connect(audioContext.destination);

    this.droneButton.addEventListener("click", this.toggle.bind(this));
    this.pitchSelect.addEventListener("change", this.pitchChange.bind(this));
    this.octaveSelect.addEventListener("change", this.octaveChange.bind(this));
  }

  // Turns the drone off (and its button), if it's on.
  public silence(): void {
    if (this.isPlaying) this.toggle();
  }

  private toggle() {
    if (this.isPlaying) {
      this.stop();
      this.droneButton.classList.add("btn-outline-secondary");
      this.droneButton.classList.remove("btn-primary");

      this.octaveSelect.classList.add("border-secondary");
      this.octaveSelect.classList.remove("bg-primary");
      this.octaveSelect.classList.remove("border-primary");

      this.pitchSelect.classList.add("border-secondary");
      this.pitchSelect.classList.remove("bg-primary");
      this.pitchSelect.classList.remove("border-primary");
    } else {
      this.start();
      this.droneButton.classList.add("btn-primary");
      this.droneButton.classList.remove("btn-outline-secondary");

      this.octaveSelect.classList.add("bg-primary");
      this.octaveSelect.classList.add("border-primary");
      this.octaveSelect.classList.remove("border-secondary");

      this.pitchSelect.classList.add("bg-primary");
      this.pitchSelect.classList.add("border-primary");
      this.pitchSelect.classList.remove("border-secondary");
    }
  }

  private pitchChange(e: Event) {
    const target = e.target as HTMLSelectElement;
    const newPitch = target.value;
    if (newPitch == this.pitch) return;
    this.pitch = newPitch;
    if (this.isPlaying) {
      this.start()
    }
  }

  private octaveChange(e: Event) {
    const target = e.target as HTMLSelectElement;
    const newOctave = target.value;
    if (newOctave == this.octave) return;
    this.octave = newOctave;
    if (this.isPlaying) {
      this.start()
    }
  }

  private start() {
    if (this.isPlaying) {
      this.stop();
    }

    const fundamentalFrequency = midiToFreq(12 * (Number(this.octave) + 1) + PITCHES.indexOf(this.pitch));

    this.oscillators = this.synth.startOvertones(fundamentalFrequency, this.masterGain);

    this.isPlaying = true;
  }

  private stop(): void {
    if (!this.isPlaying) return;

    // Stop all oscillators
    this.oscillators.forEach(oscillator => {
      try {
        oscillator.stop();
      } catch (e) {
        // Oscillator might already be stopped
      }
    });

    this.oscillators = [];
    this.isPlaying = false;
  }
}
