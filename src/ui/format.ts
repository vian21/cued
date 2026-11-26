/** "8 bars", "4 bars + 1 beat". */
export function formatLength(beats: number, beatsPerBar: number): string {
  const bars = Math.floor(beats / beatsPerBar);
  const rest = beats - bars * beatsPerBar;
  const barText = `${bars} bar${bars === 1 ? '' : 's'}`;
  return rest ? `${barText} + ${rest} beat${rest === 1 ? '' : 's'}` : barText;
}

export function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
