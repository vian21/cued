/** WAV (RIFF, integer PCM) writing, in pieces, so long stems never sit in memory as one array. */

export type BitDepth = 16 | 24;

/** The 44-byte header of a WAV file holding `frames` frames. */
export function wavHeader(frames: number, channels: number, sampleRate: number, bitDepth: BitDepth): Uint8Array<ArrayBuffer> {
  const bytes = bitDepth / 8;
  const dataSize = frames * channels * bytes;
  const header = new DataView(new ArrayBuffer(44));
  const ascii = (at: number, text: string) => [...text].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  header.setUint32(4, 36 + dataSize, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, channels, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * channels * bytes, true);
  header.setUint16(32, channels * bytes, true);
  header.setUint16(34, bitDepth, true);
  ascii(36, 'data');
  header.setUint32(40, dataSize, true);
  return new Uint8Array(header.buffer);
}

/** Interleaved little-endian PCM for the first `frames` frames of `channels`, clipped to full scale. */
export function encodePcm(channels: readonly Float32Array[], bitDepth: BitDepth, frames = channels[0]?.length ?? 0): Uint8Array<ArrayBuffer> {
  const bytes = bitDepth / 8;
  const out = new Uint8Array(frames * channels.length * bytes);
  const max = bitDepth === 16 ? 0x7fff : 0x7fffff;
  let o = 0;
  for (let i = 0; i < frames; i++) {
    for (const data of channels) {
      const x = Math.max(-1, Math.min(1, data[i] ?? 0));
      const v = Math.round(x < 0 ? x * (max + 1) : x * max);
      out[o++] = v & 0xff;
      out[o++] = (v >> 8) & 0xff;
      if (bytes === 3) out[o++] = (v >> 16) & 0xff;
    }
  }
  return out;
}
