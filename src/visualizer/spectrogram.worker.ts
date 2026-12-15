import { computeSpectrogram, SpectrogramRequest } from './spectrogram';

self.onmessage = (e: MessageEvent<SpectrogramRequest & { id: number }>) => {
  const { id, ...req } = e.data;
  const start = performance.now();
  const result = computeSpectrogram(req);
  console.log(`Spectrogram: ${(performance.now() - start).toFixed(0)} ms for ${(req.samples.length / req.sampleRate).toFixed(1)} s of audio`);
  (self as unknown as Worker).postMessage({ id, result }, [result.db.buffer]);
};
