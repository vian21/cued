/**
 * Builds a synthetic demo Song (120 bpm, 4/4, bar 1 at 0.5 s), so the
 * prototype can be tried without an audio file. Each Section has its own chord
 * and loudness, which makes the structure visible in the waveform.
 */
export const DEMO = {
  title: 'Demo Song (synthetic)',
  bpm: 120,
  beatsPerBar: 4,
  originSec: 0.5,
  sections: [
    ['Intro', 4, [220, 277.2, 329.6], 0.25],
    ['Verse', 8, [196, 246.9, 293.7], 0.35],
    ['Chorus', 8, [261.6, 329.6, 392], 0.7],
    ['Verse', 8, [196, 246.9, 293.7], 0.35],
    ['Chorus', 8, [261.6, 329.6, 392], 0.7],
    ['Bridge', 4, [174.6, 220, 261.6], 0.5],
    ['Chorus', 8, [261.6, 329.6, 392], 0.8],
    ['Outro', 4, [220, 277.2, 329.6], 0.2],
  ] as Array<[string, number, number[], number]>,
};

export async function renderDemoSong(): Promise<AudioBuffer> {
  const sampleRate = 44100;
  const beatSec = 60 / DEMO.bpm;
  const totalBars = DEMO.sections.reduce((n, [, bars]) => n + bars, 0);
  const duration = DEMO.originSec + totalBars * DEMO.beatsPerBar * beatSec + 1;
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);

  let t = DEMO.originSec;
  for (const [, bars, chord, level] of DEMO.sections) {
    for (let bar = 0; bar < bars; bar++) {
      const barSec = DEMO.beatsPerBar * beatSec;
      for (const freq of chord) note(ctx, 'triangle', freq, t, barSec * 0.95, level * 0.12);
      for (let beat = 0; beat < DEMO.beatsPerBar; beat++) kick(ctx, t + beat * beatSec, level * (beat === 0 ? 1 : 0.6));
      t += barSec;
    }
  }
  return ctx.startRendering();
}

function note(ctx: BaseAudioContext, type: OscillatorType, freq: number, at: number, length: number, gain: number) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  amp.gain.setValueAtTime(0, at);
  amp.gain.linearRampToValueAtTime(gain, at + 0.05);
  amp.gain.setValueAtTime(gain, at + length - 0.1);
  amp.gain.linearRampToValueAtTime(0, at + length);
  osc.connect(amp).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length);
}

function kick(ctx: BaseAudioContext, at: number, level: number) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.frequency.setValueAtTime(140, at);
  osc.frequency.exponentialRampToValueAtTime(45, at + 0.12);
  amp.gain.setValueAtTime(level * 0.9, at);
  amp.gain.exponentialRampToValueAtTime(0.001, at + 0.2);
  osc.connect(amp).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + 0.21);
}
