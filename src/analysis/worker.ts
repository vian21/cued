/** Runs analysis off the main thread: a 5-minute recording takes a few hundred milliseconds. */
import { type Analysis, analyzeRecording } from './analyze';

export interface AnalysisRequest {
  id: number;
  pcm: Float32Array;
  sampleRate: number;
}

export interface AnalysisReply {
  id: number;
  analysis: Analysis | null;
}

self.onmessage = (event: MessageEvent<AnalysisRequest>) => {
  const { id, pcm, sampleRate } = event.data;
  let analysis: Analysis | null = null;
  try {
    analysis = analyzeRecording(pcm, sampleRate);
  } catch {
    // A recording that cannot be analyzed is imported at the default tempo.
  }
  self.postMessage({ id, analysis } satisfies AnalysisReply);
};
