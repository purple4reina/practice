import { pitchTrack, IntonationPoint } from '../pitch-track';

export interface PitchRequest {
  samples: Float32Array;
  sampleRate: number;
}

export interface PitchBatch {
  points: (IntonationPoint | null)[]; // follow on from the previous batch's
  done: boolean;
}

const BATCH_MS = 250;

self.onmessage = (e: MessageEvent<PitchRequest>) => {
  const { samples, sampleRate } = e.data;
  const post = (batch: PitchBatch) => (self as unknown as Worker).postMessage(batch);
  const start = performance.now();
  let lastPost = start;
  let points: PitchBatch['points'] = [];
  for (const point of pitchTrack(samples, { sampleRate })) {
    points.push(point);
    if (performance.now() - lastPost >= BATCH_MS) {
      post({ points, done: false });
      points = [];
      lastPost = performance.now();
    }
  }
  post({ points, done: true });
  console.log(`Pitch analysis: ${(performance.now() - start).toFixed(0)} ms for ${(samples.length / sampleRate).toFixed(1)} s of audio`);
};
