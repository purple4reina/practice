import { cookiePlusMinusControls } from "./controls";

export default class LatencyCompensator {
  public getLatency;

  constructor(prefix: string, cookieName: string, defaultLatency: number) {
    this.getLatency = cookiePlusMinusControls(prefix, cookieName, { initial: defaultLatency, min: -500, max: 500 });
  }
}
