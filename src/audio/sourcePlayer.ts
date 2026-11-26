/**
 * Plays a Song's source audio from any position. Used while cutting, to check
 * Cut Markers by ear. Arrangement preview with guides comes later (plan.md, iteration 3).
 */
import { audioContext } from './context';

export class SourcePlayer {
  private source: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private offset = 0;

  constructor(private readonly buffer: AudioBuffer) {}

  get playing(): boolean {
    return this.source !== null;
  }

  /** Current position in seconds. */
  get position(): number {
    if (!this.source) return this.offset;
    return Math.min(this.buffer.duration, this.offset + audioContext().currentTime - this.startedAt);
  }

  play(fromSec = this.position): void {
    this.stopSource();
    const ctx = audioContext();
    void ctx.resume();
    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    source.connect(ctx.destination);
    this.offset = Math.max(0, Math.min(fromSec, this.buffer.duration));
    this.startedAt = ctx.currentTime;
    source.onended = () => {
      if (this.source === source) {
        this.offset = this.position;
        this.source = null;
      }
    };
    source.start(0, this.offset);
    this.source = source;
  }

  pause(): void {
    this.offset = this.position;
    this.stopSource();
  }

  seek(sec: number): void {
    if (this.playing) this.play(sec);
    else this.offset = Math.max(0, Math.min(sec, this.buffer.duration));
  }

  dispose(): void {
    this.stopSource();
  }

  private stopSource(): void {
    const source = this.source;
    this.source = null;
    if (source) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
  }
}
