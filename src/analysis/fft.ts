/** A radix-2 complex FFT, in place, with tables made once per size. */
export class Fft {
  readonly size: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly reversed: Uint32Array;

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) throw new Error('FFT size must be a power of two');
    this.size = size;
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((-2 * Math.PI * i) / size);
      this.sin[i] = Math.sin((-2 * Math.PI * i) / size);
    }
    this.reversed = new Uint32Array(size);
    const bits = Math.log2(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.reversed[i] = r;
    }
  }

  /** Forward transform of (re, im), in place. */
  transform(re: Float64Array, im: Float64Array): void {
    const n = this.size;
    for (let i = 0; i < n; i++) {
      const j = this.reversed[i]!;
      if (j > i) {
        const tr = re[i]!;
        re[i] = re[j]!;
        re[j] = tr;
        const ti = im[i]!;
        im[i] = im[j]!;
        im[j] = ti;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const step = n / len;
      for (let start = 0; start < n; start += len) {
        for (let k = 0; k < half; k++) {
          const wr = this.cos[k * step]!;
          const wi = this.sin[k * step]!;
          const a = start + k;
          const b = a + half;
          const xr = re[b]! * wr - im[b]! * wi;
          const xi = re[b]! * wi + im[b]! * wr;
          re[b] = re[a]! - xr;
          im[b] = im[a]! - xi;
          re[a] = re[a]! + xr;
          im[a] = im[a]! + xi;
        }
      }
    }
  }
}

/** The periodic Hann window. */
export function hann(size: number): Float64Array {
  const w = new Float64Array(size);
  for (let i = 0; i < size; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  return w;
}

/**
 * Magnitude spectra (bins 0..size/2) of the windowed frames of `x` starting at
 * `startA` and `startB`, from one complex FFT (the two real frames are packed as
 * real and imaginary parts). Samples outside `x` count as silence.
 */
export function twoMagnitudes(
  fft: Fft,
  window: Float64Array,
  x: Float32Array,
  startA: number,
  startB: number,
  outA: Float64Array,
  outB: Float64Array,
  re: Float64Array,
  im: Float64Array,
): void {
  const n = fft.size;
  for (let i = 0; i < n; i++) {
    const w = window[i]!;
    re[i] = (x[startA + i] ?? 0) * w;
    im[i] = (x[startB + i] ?? 0) * w;
  }
  fft.transform(re, im);
  for (let k = 0; k <= n / 2; k++) {
    const j = (n - k) % n;
    // A = (Z[k] + conj Z[n-k]) / 2, B = (Z[k] - conj Z[n-k]) / 2i
    const ar = (re[k]! + re[j]!) / 2;
    const ai = (im[k]! - im[j]!) / 2;
    const br = (im[k]! + im[j]!) / 2;
    const bi = (re[j]! - re[k]!) / 2;
    outA[k] = Math.hypot(ar, ai);
    outB[k] = Math.hypot(br, bi);
  }
}
