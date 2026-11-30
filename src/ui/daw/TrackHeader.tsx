/**
 * A Track header: color stripe, icon, name, Track setting, Mute, Solo, volume,
 * pan. Double-click the name to rename; right-click for the Track menu. Drag
 * the header to reorder Tracks (see TracksArea); drag its bottom edge to
 * resize the Track, double-click the edge for the default height.
 */
import type { ReactNode } from 'react';
import type { Track, TrackKind } from '../../domain/set';
import { t } from '../../i18n';
import { commands } from './commands';
import { Icon } from './icons';
import { useContextMenu } from './Menu';
import { trackMenu } from './menus';
import { capturePointer } from './pointer';
import { mixOf, trackRowStyle } from './view';
import { useWorkspace } from './workspace';

export const TRACK_COLORS: Record<TrackKind, string> = { audio: '#1f86d6', metronome: '#9c9c9c', guide: '#0fb57a', drone: '#8355dc' };
export const TRACK_ICONS: Record<TrackKind, () => ReactNode> = { audio: Icon.wave, metronome: Icon.metronome, guide: Icon.voice, drone: Icon.drone };

export function TrackHeader({ track, onGrab, dragging }: { track: Track; onGrab: (e: React.PointerEvent, track: Track) => void; dragging: boolean }) {
  const ws = useWorkspace();
  const { view, setView } = ws;
  const mix = mixOf(view.mix, track);
  const set = (patch: Partial<typeof mix>) => setView({ type: 'mix', track, patch });
  const menu = useContextMenu();
  const cmd = commands(ws);
  const TrackIcon = TRACK_ICONS[track.kind];

  return (
    <div
      className={`row-track track-header${track.kind === 'audio' ? ' audio' : ''}${dragging ? ' dragging' : ''}${view.selectedTrack === track.id ? ' selected' : ''}`}
      style={trackRowStyle(view, track)}
      data-track-header={track.id}
      onPointerDown={(e) => {
        if (e.button === 0 || e.button === 2) setView({ type: 'set', patch: { selectedTrack: track.id } });
        onGrab(e, track);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        menu.open(e, trackMenu(ws, cmd, track));
      }}
    >
      <span className="stripe" style={{ background: TRACK_COLORS[track.kind] }} />
      <span className="icon">
        <TrackIcon />
      </span>
      <div className="name">
        <strong onDoubleClick={() => void cmd.renameTrack(track)}>
          {track.name}
        </strong>
        <TrackSetting track={track} />
      </div>
      <div className="track-controls">
        <div className="ms">
          <button className={`btn mute${mix.mute ? ' on' : ''}`} title={t('track.mute', { track: track.name })} aria-pressed={mix.mute} onClick={() => set({ mute: !mix.mute })}>
            M
          </button>
          <button className={`btn solo${mix.solo ? ' on' : ''}`} title={t('track.solo', { track: track.name })} aria-pressed={mix.solo} onClick={() => set({ solo: !mix.solo })}>
            S
          </button>
        </div>
        <div className="levels">
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.01}
            value={mix.volume}
            title={t('track.volume', { value: Math.round(mix.volume * 100) })}
            aria-label={t('track.trackVolume', { track: track.name })}
            onChange={(e) => set({ volume: Number(e.target.value) })}
            onDoubleClick={() => set({ volume: 1 })}
          />
          <PanKnob value={mix.pan} onChange={(pan) => set({ pan })} label={track.name} />
        </div>
      </div>
      <span
        className="track-resize"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          const el = e.currentTarget;
          capturePointer(el, e.pointerId);
          const startY = e.clientY;
          const start = el.parentElement!.offsetHeight;
          const move = (ev: PointerEvent) => setView({ type: 'trackHeight', trackId: track.id, height: start + ev.clientY - startY });
          const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
          };
          el.addEventListener('pointermove', move);
          el.addEventListener('pointerup', up);
        }}
        onDoubleClick={() => setView({ type: 'trackHeight', trackId: track.id, height: null })}
      />
      {menu.element}
    </div>
  );
}

/** The Track's own setting under its name: the click sound at the current Song, or the Guide language. Audio and Drone Tracks have none. */
function TrackSetting({ track }: { track: Track }) {
  const ws = useWorkspace();
  const { manifest, dispatch } = ws;
  if (track.kind === 'metronome' && manifest) {
    const cmd = commands(ws);
    const songId = cmd.currentSongId();
    return (
      <select
        className={`select${songId && track.songKits?.[songId] ? ' own' : ''}`}
        value={cmd.clickKitShown(track)}
        aria-label={t('track.clickSoundLabel')}
        onChange={(e) => cmd.setClickKit(track, e.target.value)}
      >
        {Object.entries(manifest.clicks).map(([id, kit]) => (
          <option key={id} value={id}>
            {kit.label}
          </option>
        ))}
      </select>
    );
  }
  if (track.kind === 'guide' && manifest) {
    return (
      <select
        className="select"
        value={track.language}
        aria-label={t('track.guideLanguage')}
        onChange={(e) => dispatch({ type: 'track/update', trackId: track.id, patch: { language: e.target.value } })}
      >
        {Object.entries(manifest.guides).map(([code, g]) => (
          <option key={code} value={code}>
            {g.label}
          </option>
        ))}
      </select>
    );
  }
  return null;
}

/** Pan knob: drag up/down to turn, double-click to center. */
function PanKnob({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const onPointerDown = (e: React.PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    capturePointer(el, e.pointerId);
    const startY = e.clientY;
    const start = value;
    const move = (ev: PointerEvent) => onChange(Math.max(-1, Math.min(1, Math.round((start + (startY - ev.clientY) / 60) * 50) / 50)));
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  const text = value === 0 ? t('track.panCenter') : t(value < 0 ? 'track.panLeft' : 'track.panRight', { value: Math.round(Math.abs(value) * 100) });
  return (
    <div
      className="knob"
      role="slider"
      aria-label={t('track.trackPan', { track: label })}
      aria-valuemin={-1}
      aria-valuemax={1}
      aria-valuenow={value}
      tabIndex={0}
      title={t('track.pan', { value: text })}
      style={{ '--angle': `${value * 135}deg` } as React.CSSProperties}
      onPointerDown={onPointerDown}
      onDoubleClick={() => onChange(0)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(Math.min(1, value + 0.1));
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(Math.max(-1, value - 0.1));
      }}
    />
  );
}
