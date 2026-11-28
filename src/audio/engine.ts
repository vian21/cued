/**
 * Preview engine: plays a PlaybackPlan through one channel per Track, each with
 * volume, pan, mute, and solo, into a master gain.
 *
 * Everything in a play window is scheduled on the AudioContext clock up front,
 * so timing is sample-accurate. With Cycle on, the next pass is scheduled about
 * a second before the current one ends, so the loop is seamless.
 */
import { audioContext } from './context';
import { COUNT_IN_CHANNEL, type PlanHit, type PlaybackPlan } from './plan';
import { FADE, type Voice, type VoiceSource, planVoices, scheduleVoice } from './voices';

export interface LaneMix {
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
}

export interface CycleRange {
  startSec: number;
  endSec: number;
}

const LOOKAHEAD = 1.0;

export class PreviewEngine {
  private readonly ctx = audioContext();
  private readonly master: GainNode;
  private readonly channels = new Map<string, { gain: GainNode; pan: StereoPannerNode }>();
  private mix: Readonly<Record<string, LaneMix>> = {};
  private audio: ReadonlyMap<string, AudioBuffer> = new Map();
  private readonly samples = new Map<string, Promise<AudioBuffer | null>>();
  private readonly decoded = new Map<string, AudioBuffer>();
  private voices: Voice[] = [];
  private nodes: AudioScheduledSourceNode[] = [];
  private plan: PlaybackPlan = { slices: [], hits: [], drones: [], durationSec: 0 };
  private cycle: CycleRange | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private generation = 0;

  /** Context time at which output time `anchorSec` plays. */
  private anchorTime = 0;
  private anchorSec = 0;
  private stoppedAt = 0;
  private running = false;

  constructor() {
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
  }

  get playing(): boolean {
    return this.running;
  }

  /** Output position in seconds (wraps inside the Cycle area). */
  get position(): number {
    if (!this.running) return this.stoppedAt;
    const raw = this.anchorSec + Math.max(0, this.ctx.currentTime - this.anchorTime);
    const c = this.cycle;
    if (c && raw >= c.endSec && this.anchorSec < c.endSec) {
      const len = c.endSec - c.startSec;
      return c.startSec + ((raw - c.endSec) % len);
    }
    return raw;
  }

  get duration(): number {
    return this.plan.durationSec;
  }

  setPlan(plan: PlaybackPlan): void {
    this.plan = plan;
    for (const url of new Set([...plan.hits.map((h) => h.url), ...plan.drones.map((d) => d.url)])) void this.load(url);
    if (this.running) void this.play(this.position);
  }

  setCycle(cycle: CycleRange | null): void {
    const changed = JSON.stringify(cycle) !== JSON.stringify(this.cycle);
    this.cycle = cycle && cycle.endSec - cycle.startSec > 0.05 ? cycle : null;
    if (changed && this.running) void this.play(this.position);
  }

  /** Decoded recordings by audio id. Slices whose recording is missing are skipped. */
  setAudio(audio: ReadonlyMap<string, AudioBuffer>): void {
    const changed = audio !== this.audio;
    this.audio = audio;
    if (changed && this.running) void this.play(this.position);
  }

  /** Track mix by Track id. A Track with no entry plays at unity, centered. */
  setMix(mix: Readonly<Record<string, LaneMix>>, masterVolume: number): void {
    this.mix = mix;
    for (const id of this.channels.keys()) this.applyMix(id);
    this.master.gain.setTargetAtTime(masterVolume, this.ctx.currentTime, 0.01);
  }

  private applyMix(trackId: string): void {
    const channel = this.channel(trackId);
    const m = this.mix[trackId] ?? { volume: 1, pan: 0, mute: false, solo: false };
    // The count-in is heard whatever the Track mutes and solos are.
    const anySolo = Object.entries(this.mix).some(([id, x]) => x.solo && id !== COUNT_IN_CHANNEL);
    const audible = trackId === COUNT_IN_CHANNEL || (anySolo ? m.solo : !m.mute);
    const now = this.ctx.currentTime;
    channel.gain.gain.setTargetAtTime(audible ? m.volume : 0, now, 0.01);
    channel.pan.pan.setTargetAtTime(m.pan, now, 0.01);
  }

  private channel(trackId: string): { gain: GainNode; pan: StereoPannerNode } {
    let channel = this.channels.get(trackId);
    if (!channel) {
      const gain = this.ctx.createGain();
      const pan = this.ctx.createStereoPanner();
      gain.connect(pan).connect(this.master);
      channel = { gain, pan };
      this.channels.set(trackId, channel);
      this.applyMix(trackId);
    }
    return channel;
  }

  /** Starts playback at `fromSec`, optionally after Count-in clicks (negative offsets). */
  async play(fromSec: number, countIn: PlanHit[] = []): Promise<void> {
    const gen = ++this.generation;
    this.silence();
    await this.ctx.resume();
    await Promise.all([...new Set([...this.plan.hits.map((h) => h.url), ...this.plan.drones.map((d) => d.url), ...countIn.map((h) => h.url)])].map((u) => this.load(u)));
    if (gen !== this.generation) return; // a newer play/stop happened while loading

    let from = Math.max(0, fromSec);
    const c = this.cycle;
    if (c && (from >= c.endSec || from < c.startSec)) from = c.startSec;
    const lead = countIn.length ? -Math.min(...countIn.map((h) => h.atSec)) : 0;
    const start = this.ctx.currentTime + 0.05 + lead;
    this.voices = planVoices(this.plan, (source) => this.bufferOf(source)?.duration ?? null);
    // Count-in clicks sound before `from`, which plays at `start`.
    const clicks = planVoices({ slices: [], hits: countIn.map((h) => ({ ...h, atSec: from + h.atSec })), drones: [], durationSec: 0 }, (source) => this.bufferOf(source)?.duration ?? null);
    this.schedule(clicks, from - lead, from, start - lead);

    this.anchorSec = from;
    this.anchorTime = start;
    this.running = true;

    const firstEnd = c ? c.endSec : this.plan.durationSec;
    this.schedule(this.voices, from, firstEnd, start);
    if (c) {
      let passStart = start + (c.endSec - from);
      this.timer = setInterval(() => {
        if (gen !== this.generation) return;
        if (this.ctx.currentTime > passStart - LOOKAHEAD) {
          this.schedule(this.voices, c.startSec, c.endSec, passStart);
          passStart += c.endSec - c.startSec;
        }
      }, 100);
    }
  }

  stop(): void {
    this.stoppedAt = this.position;
    this.generation++;
    this.running = false;
    this.silence();
  }

  seek(sec: number): void {
    if (this.running) void this.play(sec);
    else this.stoppedAt = Math.max(0, sec);
  }

  dispose(): void {
    this.stop();
    this.master.disconnect();
  }

  /** Schedules the voices sounding in output window [from, to), with `from` at context time `at`. */
  private schedule(voices: readonly Voice[], from: number, to: number, at: number): void {
    for (const voice of voices) {
      if (voice.atSec >= to || voice.atSec + voice.durSec <= from) continue;
      const buffer = this.bufferOf(voice.source);
      const node = buffer && scheduleVoice(this.ctx, this.channel(voice.trackId).gain, buffer, voice, { from, to, at }, FADE);
      if (!node) continue;
      node.addEventListener('ended', () => (this.nodes = this.nodes.filter((n) => n !== node)));
      this.nodes.push(node);
    }
  }

  private bufferOf(source: VoiceSource): AudioBuffer | undefined {
    return source.kind === 'recording' ? this.audio.get(source.audioId) : this.decoded.get(source.url);
  }

  private load(url: string): Promise<AudioBuffer | null> {
    let pending = this.samples.get(url);
    if (!pending) {
      pending = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
        .then((bytes) => this.ctx.decodeAudioData(bytes))
        .then((buffer) => (this.decoded.set(url, buffer), buffer))
        .catch(() => null);
      this.samples.set(url, pending);
    }
    return pending;
  }

  private silence(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const n of this.nodes) {
      try {
        n.stop();
      } catch {
        /* not started yet or already stopped */
      }
      n.disconnect();
    }
    this.nodes = [];
  }
}
