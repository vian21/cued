/**
 * The Track mix: volume, pan, mute, and solo per Track. Pure, so the preview
 * engine and the bounce share one rule for what is heard.
 */
import { COUNT_IN_CHANNEL } from './plan';

export interface LaneMix {
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
}

const UNITY: LaneMix = { volume: 1, pan: 0, mute: false, solo: false };

/**
 * The level a Track plays at: its volume, or 0 when it is muted or another
 * Track is soloed. A Track with no entry plays at unity. The count-in is heard
 * whatever the Track mutes and solos are.
 */
export function audibleVolume(mix: Readonly<Record<string, LaneMix>>, trackId: string): number {
  const m = mix[trackId] ?? UNITY;
  if (trackId === COUNT_IN_CHANNEL) return m.volume;
  const anySolo = Object.entries(mix).some(([id, x]) => x.solo && id !== COUNT_IN_CHANNEL);
  return (anySolo ? m.solo : !m.mute) ? m.volume : 0;
}

export function panOf(mix: Readonly<Record<string, LaneMix>>, trackId: string): number {
  return (mix[trackId] ?? UNITY).pan;
}
