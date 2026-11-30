/** Transport for the Set: play/stop, position, Cycle, Count-in, and the Track mix. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { type CycleRange, PreviewEngine } from '../audio/engine';
import type { LaneMix } from '../audio/mix';
import type { PlanHit, PlaybackPlan } from '../audio/plan';

export interface Transport {
  /** Output position in seconds. */
  position: number;
  playing: boolean;
  play: (fromSec?: number) => void;
  stop: () => void;
  toggle: () => void;
  seek: (sec: number) => void;
}

interface Options {
  plan: PlaybackPlan;
  /** Decoded recordings by audio id. */
  audio: ReadonlyMap<string, AudioBuffer>;
  /** Mix by Track id. */
  mix: Readonly<Record<string, LaneMix>>;
  master: number;
  cycle: CycleRange | null;
  /** Clicks to play before starting at a position (empty when Count-in is off). */
  countIn: (fromSec: number) => PlanHit[];
}

export function useTransport({ plan, audio, mix, master, cycle, countIn }: Options): Transport {
  const engineRef = useRef<PreviewEngine | null>(null);
  const countInRef = useRef(countIn);
  countInRef.current = countIn;
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const engine = new PreviewEngine();
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
      setPlaying(false);
    };
  }, []);

  // Declared after the engine effect, so they run after it on mount (and again under StrictMode).
  useEffect(() => engineRef.current?.setAudio(audio), [audio]);
  useEffect(() => engineRef.current?.setPlan(plan), [plan]);
  useEffect(() => engineRef.current?.setMix(mix, master), [mix, master]);
  useEffect(() => engineRef.current?.setCycle(cycle), [cycle]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.position >= engine.duration && engine.duration > 0) {
        engine.stop();
        engine.seek(engine.duration);
        setPlaying(false);
        setPosition(engine.duration);
        return;
      }
      setPosition(engine.position);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const play = useCallback((fromSec?: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    const from = Math.min(fromSec ?? engine.position, Math.max(0, engine.duration - 0.05));
    void engine.play(from, countInRef.current(from));
    setPlaying(true);
  }, []);
  const stop = useCallback(() => {
    engineRef.current?.stop();
    setPlaying(false);
    setPosition(engineRef.current?.position ?? 0);
  }, []);
  const seek = useCallback((sec: number) => {
    engineRef.current?.seek(Math.max(0, sec));
    setPosition(Math.max(0, sec));
  }, []);
  const toggle = useCallback(() => (engineRef.current?.playing ? stop() : play()), [play, stop]);

  return { position, playing, play, stop, toggle, seek };
}
