/** One shared AudioContext, created on first use (browsers need a user gesture). */
import { CuedError } from '../errors';

let context: AudioContext | null = null;

export function audioContext(): AudioContext {
  context ??= new AudioContext({ latencyHint: 'interactive' });
  return context;
}

export async function decodeAudioFile(file: Blob): Promise<AudioBuffer> {
  const bytes = await file.arrayBuffer();
  try {
    return await audioContext().decodeAudioData(bytes);
  } catch {
    throw new CuedError('cannotDecode', 'This file could not be decoded. Try WAV, MP3, or M4A/AAC.');
  }
}

export function channelsOf(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
}
