/**
 * The analysis adapter (ADR 0004: our own code, no outside libraries): tempo,
 * bar 1, meter, and key of a recording, as a Detection plus the grid offset.
 */
import type { Detection } from '../domain/song';
import { chromagram, detectKey } from './key';
import { detectMeter } from './meter';
import { decimate } from './signal';
import { detectTempo, spectralFlux } from './tempo';

export interface Analysis {
  detected: Detection;
  /** Audio time of bar 1's downbeat (the Tempo Map's originSec). */
  originSec: number;
}

/** A downbeat guess below this meter confidence is not used: bar 1 stays where the music starts. */
const DOWNBEAT_MIN_CONFIDENCE = 0.3;

/** Analyzes mono PCM. Returns null when the recording is too short or has no steady beat. */
export function analyzeRecording(pcm: Float32Array, sampleRate: number): Analysis | null {
  const { signal, rate } = decimate(pcm, sampleRate);
  const flux = spectralFlux(signal, rate);
  const tempo = detectTempo(signal, rate, flux);
  if (!tempo) return null;
  const chroma = chromagram(signal, rate);
  const key = detectKey(chroma);
  const period = 60 / tempo.bpm;
  const meter = detectMeter(flux, chroma, tempo.firstBeatSec, period, signal.length / rate);
  const downbeat = meter.confidence >= DOWNBEAT_MIN_CONFIDENCE ? meter.downbeat : 0;
  return {
    detected: {
      bpm: tempo.bpm,
      tempoConfidence: tempo.confidence,
      beatsPerBar: meter.beatsPerBar,
      meterConfidence: meter.confidence,
      key: key?.key ?? null,
      keyConfidence: key?.confidence ?? 0,
    },
    originSec: Math.round((tempo.firstBeatSec + downbeat * period) * 1e4) / 1e4,
  };
}
