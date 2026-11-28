/**
 * Analysis of a decoded recording, in a Web Worker. Resolves with null when the
 * recording has no steady beat or the analysis fails, so import never waits on
 * an error.
 */
import type { Analysis } from './analyze';
import { downmix } from './signal';
import type { AnalysisReply, AnalysisRequest } from './worker';

export type { Analysis } from './analyze';

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, (analysis: Analysis | null) => void>();

function analysisWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (event: MessageEvent<AnalysisReply>) => {
    pending.get(event.data.id)?.(event.data.analysis);
    pending.delete(event.data.id);
  };
  w.onerror = () => {
    for (const resolve of pending.values()) resolve(null);
    pending.clear();
    w.terminate();
    worker = null;
  };
  worker = w;
  return w;
}

export function analyzeChannels(channels: readonly Float32Array[], sampleRate: number): Promise<Analysis | null> {
  const pcm = downmix(channels);
  if (pcm.length === 0) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    try {
      analysisWorker().postMessage({ id, pcm, sampleRate } satisfies AnalysisRequest, [pcm.buffer]);
    } catch {
      pending.delete(id);
      resolve(null);
    }
  });
}
