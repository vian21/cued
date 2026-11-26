/** React wrapper around SourcePlayer with a playhead position updated each animation frame. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { SourcePlayer } from '../audio/sourcePlayer';

export function useSourcePlayer(buffer: AudioBuffer | null) {
  const playerRef = useRef<SourcePlayer | null>(null);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!buffer) return;
    const player = new SourcePlayer(buffer);
    playerRef.current = player;
    setPosition(0);
    return () => {
      player.dispose();
      playerRef.current = null;
      setPlaying(false);
    };
  }, [buffer]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const player = playerRef.current;
      if (!player) return;
      setPosition(player.position);
      if (!player.playing) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const play = useCallback((fromSec?: number) => {
    playerRef.current?.play(fromSec);
    setPlaying(true);
  }, []);
  const pause = useCallback(() => {
    playerRef.current?.pause();
    setPlaying(false);
  }, []);
  const seek = useCallback((sec: number) => {
    playerRef.current?.seek(sec);
    setPosition(sec);
  }, []);
  const toggle = useCallback(() => (playerRef.current?.playing ? pause() : play()), [pause, play]);

  return { position, playing, play, pause, seek, toggle };
}
