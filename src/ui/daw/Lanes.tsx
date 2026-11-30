/**
 * Track lanes. An Audio Track shows the arranged recordings of the Songs on
 * it; Click, Guide Vocal, and Drone Tracks show what they will play. Every lane
 * has a right-click menu for what is under the pointer, and takes drops from
 * the Browser: Guide Vocal samples at a bar, click sounds, and keys.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { peakRange } from '../../audio/peaks';
import { resolveSectionSample } from '../../domain/guideVocal';
import { type Track, audioTrackOf, clickKitFor } from '../../domain/set';
import { itemAt } from '../../domain/setProjection';
import { getSection } from '../../domain/song';
import { barBeatAt, barLines, beatToSec } from '../../domain/tempo';
import { t } from '../../i18n';
import { CLICK_MIME, CUE_MIME, type CueDrag, cueLabel } from '../sampleManifest';
import { sectionColor, textOn } from '../sectionColors';
import { newId } from '../store';
import { commands } from './commands';
import { type MenuEntry, useContextMenu } from './Menu';
import { itemMenu, keyEntries, songMenu, timelineMenu } from './menus';
import { capturePointer } from './pointer';
import { KEY_MIME } from './SongRow';
import { TRACK_COLORS } from './TrackHeader';
import { trackRowStyle } from './view';
import { type Workspace, useGeometry, useWorkspace } from './workspace';

const MAX_CANVAS = 16000;

export function TrackLane({ track }: { track: Track }) {
  switch (track.kind) {
    case 'audio':
      return <AudioLane track={track} />;
    case 'metronome':
      return <ClickLane track={track} />;
    case 'guide':
      return <GuideLane track={track} />;
    case 'drone':
      return <DroneLane track={track} />;
  }
}

/** Drop position on a lane, labelled with its bar (and beat when off the bar line). */
function DropCaret({ beat }: { beat: number }) {
  const { projection } = useWorkspace();
  const geo = useGeometry();
  const { t } = useTranslation();
  const pos = barBeatAt(projection.tempo, beat);
  return (
    <div className="lane-caret" style={{ left: geo.x(beat) }}>
      <span>{pos.beat === 1 ? t('timeline.bar', { bar: pos.bar }) : `${pos.bar}.${pos.beat}`}</span>
    </div>
  );
}

/** Menu for a region at a position: its Section item, the Song, then the timeline commands. */
function regionMenu(ws: Workspace, beat: number, songId: string, itemId: string | null): MenuEntry[] {
  const cmd = commands(ws);
  const doc = ws.set.songs[songId];
  const item = doc?.arrangement.items.find((i) => i.id === itemId);
  const section = doc && item ? getSection(doc.song, item.sectionId) : undefined;
  const itemEntries = doc && item && section ? itemMenu(ws, cmd, songId, item, () => void cmd.renameSection(songId, section.id)) : [];
  const timeline = timelineMenu(ws, cmd, beat, undefined, false);
  const audioTracks = ws.set.tracks.filter((t) => t.kind === 'audio');
  const current = doc ? audioTrackOf(ws.set, doc.song) : null;
  const moveTo: MenuEntry[] =
    audioTracks.length > 1
      ? [{ kind: 'submenu', label: t('song.moveToTrack'), entries: audioTracks.map((t) => ({ label: t.name, checked: t.id === current, onSelect: () => cmd.moveRecordingToTrack(songId, t.id) })) }]
      : [];
  return [
    ...itemEntries,
    ...moveTo,
    { kind: 'separator' },
    { kind: 'submenu', label: t('song.song', { song: doc?.song.title ?? '' }), entries: songMenu(ws, cmd, songId, beat).slice(1) },
    { kind: 'separator' },
    ...timeline,
  ];
}

function AudioLane({ track }: { track: Extract<Track, { kind: 'audio' }> }) {
  const { t } = useTranslation();
  const ws = useWorkspace();
  const { set, projection, view } = ws;
  const geo = useGeometry();
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const menu = useContextMenu();
  const cmd = commands(ws);
  const scissors = view.tool === 'scissors';
  const beatAt = (clientX: number, free = false) => geo.snap(geo.beatAt(clientX, ref.current!), free);
  const bars = (beats: number) => beats / (projection.tempo.segments[0]?.beatsPerBar ?? 4);

  return (
    <div ref={ref} className={laneClass(ws, track, ' audio')} style={trackRowStyle(ws.view, track)} data-track-id={track.id} onPointerDown={onLaneDown(ws, track)} onPointerLeave={() => setHover(null)}>
      {projection.placements.map((p, i) => {
        if (p.kind === 'pre-roll' || !p.sectionId) return null;
        const doc = set.songs[p.songId];
        const section = doc && getSection(doc.song, p.sectionId);
        const item = doc?.arrangement.items.find((i) => i.id === p.itemId);
        if (!doc?.song.audioId || !section || audioTrackOf(set, doc.song, item) !== track.id) return null;
        const left = geo.x(p.outStartBeat);
        const width = geo.x(p.lengthBeats);
        const selected = view.selection?.kind === 'item' && view.selection.id === p.itemId;
        const select = () => p.itemId && cmd.selectOnTrack(track.id, { kind: 'item', id: p.itemId, songId: p.songId });
        const onContextMenu = (e: React.MouseEvent) => {
          e.preventDefault();
          select();
          menu.open(e, regionMenu(ws, beatAt(e.clientX, e.altKey), p.songId, p.itemId));
        };
        if (p.kind === 'extension') {
          return (
            <div key={i} className={`region extension${selected ? ' selected' : ''}`} style={{ left, width }} onPointerDown={select} onContextMenu={onContextMenu}>
              <div className="region-head">{t('lane.extension', { count: bars(p.lengthBeats) })}</div>
            </div>
          );
        }
        // Unmarked audio looks like any audio region; marked Sections take their Section colour.
        const color = section.type ? sectionColor(section.type) : TRACK_COLORS.audio;
        const entry = ws.audio.get(doc.song.audioId);
        return (
          <div
            key={i}
            className={`region audio-region${selected ? ' selected' : ''}`}
            style={{ left, width, background: color }}
            onPointerMove={(e) => scissors && setHover(beatAt(e.clientX, e.altKey))}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              if (scissors) {
                const beat = beatAt(e.clientX, e.altKey);
                if (beat > p.outStartBeat && beat < p.outStartBeat + p.lengthBeats) cmd.splitAt(beat);
                return;
              }
              select();
              if (p.itemId) dragToAudioTrack(e, track.id, (trackId) => cmd.moveItemToTrack(p.songId, p.itemId!, trackId));
            }}
            onContextMenu={onContextMenu}
          >
            <div className="region-head" style={{ color: textOn(color) }}>
              {section.name || doc.song.title}
              {p.repeatIndex > 0 ? ` (${p.repeatIndex + 1})` : ''}
            </div>
            <div className="region-body">
              {entry?.status === 'ready' ? (
                <RegionWave songId={p.songId} sourceStartBeat={p.sourceStartBeat!} lengthBeats={p.lengthBeats} width={width} />
              ) : (
                <span className="region-note">{entry?.status === 'missing' ? t('song.recordingMissing') : t('lane.loadingAudio')}</span>
              )}
            </div>
          </div>
        );
      })}
      {scissors && hover !== null && <div className="cut-guide" style={{ left: geo.x(hover) }} />}
      {menu.element}
    </div>
  );
}

/**
 * Dragging an audio region up or down onto another Audio Track moves that
 * region (its Arrangement item) there, as in Logic. The region follows the
 * pointer and snaps onto the Audio Track lane under it, which lights up;
 * dropped anywhere else, it goes back.
 */
function dragToAudioTrack(e: React.PointerEvent<HTMLElement>, fromTrackId: string, onDrop: (trackId: string) => void) {
  const region = e.currentTarget;
  const startY = e.clientY;
  let moving = false;
  let target: HTMLElement | null = null;
  const laneAt = (x: number, y: number) =>
    document
      .elementsFromPoint(x, y)
      .map((el) => el.closest<HTMLElement>('.lane.audio[data-track-id]'))
      .find((lane) => lane && lane.dataset['trackId'] !== fromTrackId) ?? null;
  const setTarget = (lane: HTMLElement | null) => {
    if (lane === target) return;
    target?.classList.remove('drop-target');
    target = lane;
    target?.classList.add('drop-target');
  };
  // Inline styles, not a class: React owns the region's className and may re-render it mid-drag.
  const lift = (dy: number | null) => {
    region.style.transform = dy === null ? '' : `translateY(${dy}px)`;
    region.style.zIndex = dy === null ? '' : '10';
    region.style.boxShadow = dy === null ? '' : '0 6px 16px rgb(0 0 0 / 0.5)';
    region.style.pointerEvents = dy === null ? '' : 'none';
  };
  const move = (ev: PointerEvent) => {
    if (!moving && Math.abs(ev.clientY - startY) < 6) return;
    moving = true;
    document.body.classList.add('is-moving-region');
    const lane = laneAt(ev.clientX, ev.clientY);
    setTarget(lane);
    const home = region.parentElement!.getBoundingClientRect();
    lift(lane ? lane.getBoundingClientRect().top - home.top : ev.clientY - startY);
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    document.body.classList.remove('is-moving-region');
    lift(null);
    const trackId = target?.dataset['trackId'];
    setTarget(null);
    if (moving && trackId) onDrop(trackId);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function RegionWave({ songId, sourceStartBeat, lengthBeats, width }: { songId: string; sourceStartBeat: number; lengthBeats: number; width: number }) {
  const { set, audio } = useWorkspace();
  const song = set.songs[songId]!.song;
  const entry = song.audioId ? audio.get(song.audioId) : undefined;
  const peaks = entry?.status === 'ready' ? entry.peaks : null;
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !peaks) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.min(MAX_CANVAS, Math.round(width)));
    const h = canvas.parentElement!.clientHeight || 60;
    canvas.width = Math.round(Math.min(MAX_CANVAS, w * dpr));
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    const mid = h / 2;
    const beatsPerPx = lengthBeats / w;
    for (let x = 0; x < w; x++) {
      const b0 = sourceStartBeat + x * beatsPerPx;
      const [lo, hi] = peakRange(peaks, beatToSec(song.tempo, b0), beatToSec(song.tempo, b0 + beatsPerPx));
      ctx.fillRect(x, mid - hi * mid * 0.92, 1, Math.max(1, (hi - lo) * mid * 0.92));
    }
  }, [peaks, song.tempo, sourceStartBeat, lengthBeats, width]);
  return <canvas ref={ref} />;
}

/** Lane classes: the selected Track's lane is lit, as in Logic. */
const laneClass = (ws: Workspace, track: Track, extra = '') => `row-track lane${ws.view.selectedTrack === track.id ? ' track-selected' : ''}${extra}`;

/** Pressing empty lane space selects the Track and clears the region selection. */
const onLaneDown = (ws: Workspace, track: Track) => (e: React.PointerEvent) => {
  if (e.button === 0 && e.target === e.currentTarget) commands(ws).selectOnTrack(track.id, null);
};

/** Shared lane frame: a right-click menu for the Song under the pointer. */
function useSongLane() {
  const ws = useWorkspace();
  const geo = useGeometry();
  const ref = useRef<HTMLDivElement>(null);
  const menu = useContextMenu();
  const beatAt = (clientX: number) => geo.beatAt(clientX, ref.current!);
  const songAtX = (clientX: number) => {
    const beat = beatAt(clientX);
    return ws.projection.songs.find((s) => beat >= s.startBeat && beat < s.endBeat) ?? null;
  };
  return { ws, geo, ref, menu, beatAt, songAtX };
}

function ClickLane({ track }: { track: Extract<Track, { kind: 'metronome' }> }) {
  const { t } = useTranslation();
  const { ws, geo, ref, menu, beatAt, songAtX } = useSongLane();
  const [drop, setDrop] = useState(false);
  const cmd = commands(ws);
  const label = (kit: string) => ws.manifest?.clicks[kit]?.label ?? kit;
  const beatPx = ws.view.pxPerBeat;
  const kitEntries = (checked: string | null, onSelect: (kit: string) => void): MenuEntry[] =>
    Object.entries(ws.manifest?.clicks ?? {}).map(([id, k]) => ({ label: k.label, checked: checked === id, onSelect: () => onSelect(id) }));
  return (
    <div
      ref={ref}
      className={laneClass(ws, track, drop ? ' drop-target' : '')}
      style={trackRowStyle(ws.view, track)}
      data-accepts="click"
      onPointerDown={onLaneDown(ws, track)}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(CLICK_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDrop(true);
      }}
      onDragLeave={() => setDrop(false)}
      onDrop={(e) => {
        setDrop(false);
        const id = e.dataTransfer.getData(CLICK_MIME);
        if (!id) return;
        e.preventDefault();
        // On a Song, the sound is that Song's; elsewhere it is the Track's.
        const span = songAtX(e.clientX);
        if (span) cmd.setSongClickKit(track, span.songId, id);
        else ws.dispatch({ type: 'track/update', trackId: track.id, patch: { clickKit: id } });
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const span = songAtX(e.clientX);
        const song = span && ws.set.songs[span.songId]?.song;
        const own = span ? (track.songKits?.[span.songId] ?? null) : null;
        // Over a Song, the sound is that Song's; elsewhere (or in an empty Set), the Track's.
        const sound: MenuEntry =
          span && song
            ? {
                kind: 'submenu',
                label: t('lane.clickSoundFor', { song: song.title }),
                entries: [
                  { label: t('lane.trackSound', { kit: label(track.clickKit) }), checked: own === null, onSelect: () => cmd.setSongClickKit(track, span.songId, null) },
                  { kind: 'separator' },
                  ...kitEntries(own, (kit) => cmd.setSongClickKit(track, span.songId, kit)),
                ],
              }
            : { kind: 'submenu', label: t('lane.clickSoundForTrack'), entries: kitEntries(track.clickKit, (kit) => ws.dispatch({ type: 'track/update', trackId: track.id, patch: { clickKit: kit } })) };
        if (span) cmd.selectOnTrack(track.id, { kind: 'region', trackId: track.id, songId: span.songId });
        menu.open(e, [sound, { kind: 'separator' }, ...timelineMenu(ws, cmd, geo.snap(beatAt(e.clientX), e.altKey))]);
      }}
    >
      {ws.projection.songs.map((span) => {
        const own = track.songKits?.[span.songId];
        return (
          <div
            key={span.songId}
            className={`region click-region${own ? ' own' : ''}${isRegionSelected(ws, track, span.songId) ? ' selected' : ''}`}
            style={{ left: geo.x(span.startBeat), width: geo.x(span.endBeat - span.startBeat) }}
            onPointerDown={(e) => e.button === 0 && cmd.selectOnTrack(track.id, { kind: 'region', trackId: track.id, songId: span.songId })}
          >
            <div className="region-head">{label(clickKitFor(track, span.songId))}</div>
            <div
              className="region-body"
              style={{
                background: beatPx >= 4 ? `repeating-linear-gradient(90deg, rgb(255 255 255 / 0.55) 0 1px, transparent 1px ${beatPx}px)` : 'rgb(0 0 0 / 0.2)',
                backgroundSize: `${beatPx}px 60%`,
                backgroundRepeat: 'repeat-x',
                backgroundPosition: '0 50%',
              }}
            />
          </div>
        );
      })}
      {menu.element}
    </div>
  );
}

/** A Song's region on a Click or Drone Track is selected. */
function isRegionSelected(ws: Workspace, track: Track, songId: string): boolean {
  const sel = ws.view.selection;
  return sel?.kind === 'region' && sel.trackId === track.id && sel.songId === songId;
}

/** Drop target id for the Set's own Drone in an empty Set. */
const SET_DRONE = '__set__';

/** A Drone region: the pad in a key, or "No Key". */
function KeyRegion(props: { keyName: string | null; left: number; width: number; target: boolean; selected: boolean; onPointerDown: (e: React.PointerEvent) => void }) {
  const { t } = useTranslation();
  const state = `${props.target ? ' key-target' : ''}${props.selected ? ' selected' : ''}`;
  const style = { left: props.left, width: props.width };
  return props.keyName ? (
    <div className={`region${state}`} style={{ ...style, background: TRACK_COLORS.drone }} onPointerDown={props.onPointerDown}>
      <div className="region-head">{props.keyName}</div>
      <div className="region-body" style={{ background: 'radial-gradient(ellipse at 50% 120%, rgb(255 255 255 / 0.25), transparent 70%)' }} />
    </div>
  ) : (
    <div className={`region extension${state}`} style={style} onPointerDown={props.onPointerDown}>
      <div className="region-head">{t('lane.noKey')}</div>
    </div>
  );
}

function DroneLane({ track }: { track: Extract<Track, { kind: 'drone' }> }) {
  const { t } = useTranslation();
  const { ws, geo, ref, menu, beatAt, songAtX } = useSongLane();
  const [drop, setDrop] = useState<string | null>(null);
  const cmd = commands(ws);
  const empty = ws.set.order.length === 0;
  return (
    <div
      ref={ref}
      className={laneClass(ws, track)}
      style={trackRowStyle(ws.view, track)}
      data-accepts="key"
      onPointerDown={onLaneDown(ws, track)}
      onContextMenu={(e) => {
        e.preventDefault();
        const span = songAtX(e.clientX);
        if (span) cmd.selectOnTrack(track.id, { kind: 'region', trackId: track.id, songId: span.songId });
        const doc = span && ws.set.songs[span.songId];
        const beat = geo.snap(beatAt(e.clientX), e.altKey);
        // In an empty Set the Drone plays the Set's key.
        const keyMenu: MenuEntry[] = doc
          ? [
              { kind: 'heading', label: `${doc.song.title} · ${track.name}` },
              { kind: 'submenu', label: t('song.key', { key: doc.song.key ?? t('common.notSet') }), entries: keyEntries(doc.song.key, (k) => cmd.setKey(doc.song.id, k)) },
              { kind: 'separator' },
            ]
          : empty
            ? [
                { kind: 'heading', label: `${ws.set.title} · ${track.name}` },
                { kind: 'submenu', label: t('song.key', { key: ws.set.key ?? t('common.notSet') }), entries: keyEntries(ws.set.key, cmd.setSetKey) },
                { kind: 'separator' },
              ]
            : [];
        menu.open(e, [...keyMenu, ...timelineMenu(ws, cmd, beat)]);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(KEY_MIME)) return;
        const span = songAtX(e.clientX);
        if (!span && !empty) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDrop(span?.songId ?? SET_DRONE);
      }}
      onDragLeave={() => setDrop(null)}
      onDrop={(e) => {
        const key = e.dataTransfer.getData(KEY_MIME);
        const span = songAtX(e.clientX);
        setDrop(null);
        if (!key || (!span && !empty)) return;
        e.preventDefault();
        if (span) cmd.setKey(span.songId, key);
        else cmd.setSetKey(key);
      }}
    >
      {empty && <KeyRegion keyName={ws.set.key} left={0} width={geo.x(ws.timelineBeats)} target={drop === SET_DRONE} selected={false} onPointerDown={() => undefined} />}
      {ws.projection.songs.map((span) => {
        const song = ws.set.songs[span.songId]?.song;
        if (!song) return null;
        return (
          <KeyRegion
            key={span.songId}
            keyName={song.key}
            left={geo.x(span.startBeat)}
            width={geo.x(span.endBeat - span.startBeat)}
            target={drop === span.songId}
            selected={isRegionSelected(ws, track, span.songId)}
            onPointerDown={(e) => e.button === 0 && cmd.selectOnTrack(track.id, { kind: 'region', trackId: track.id, songId: span.songId })}
          />
        );
      })}
      {menu.element}
    </div>
  );
}

function GuideLane({ track }: { track: Extract<Track, { kind: 'guide' }> }) {
  const { t } = useTranslation();
  const { ws, geo, ref, menu, beatAt } = useSongLane();
  const { set, projection, manifest, view, dispatch } = ws;
  const [drop, setDrop] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ id: string; songId: string; beat: number; moved: boolean } | null>(null);
  const lang = manifest?.guides[track.language];
  const available = new Set(Object.keys(lang?.sections ?? {}));
  const snapped = (clientX: number, free: boolean) => geo.snap(beatAt(clientX), free);
  const cmd = commands(ws);

  /** The Arrangement Item a cue placed at `beat` belongs to; none outside a Section (Gaps, pre-roll, past the end). */
  const targetAt = (beat: number) => (beat < projection.totalBeats ? itemAt(projection, beat) : null);
  const addCue = (beat: number, cue: CueDrag) => {
    const target = targetAt(beat);
    if (target) dispatch({ type: 'cue/add', songId: target.songId, itemId: target.itemId, cue: cue.key, kind: cue.kind, atBeat: target.atBeat, idSeed: newId() });
  };

  const cueEntries = (beat: number): MenuEntry[] => {
    if (!lang || !targetAt(beat)) return [];
    const entry = (kind: CueDrag['kind'], key: string) => ({ label: cueLabel(lang, kind, key), onSelect: () => addCue(beat, { kind, key }) });
    return [
      ...Object.keys(lang.cues).map((key) => entry('cue', key)),
      { kind: 'separator' },
      { kind: 'submenu', label: t('lane.sectionNames'), entries: Object.keys(lang.sections).map((key) => entry('name', key)) },
      { kind: 'submenu', label: t('lane.counts'), entries: Object.keys(lang.counts).map((key) => entry('count', key)) },
    ];
  };

  return (
    <div
      ref={ref}
      className={laneClass(ws, track)}
      style={trackRowStyle(ws.view, track)}
      data-accepts="cue"
      onPointerDown={onLaneDown(ws, track)}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(CUE_MIME)) return;
        const beat = snapped(e.clientX, e.altKey);
        // Outside a Section the drop is refused, so the pointer shows it.
        if (!targetAt(beat)) return setDrop(null);
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDrop(beat);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDrop(null)}
      onDrop={(e) => {
        setDrop(null);
        const raw = e.dataTransfer.getData(CUE_MIME);
        if (!raw) return;
        e.preventDefault();
        addCue(snapped(e.clientX, e.altKey), JSON.parse(raw) as CueDrag);
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, beat: snapped(e.clientX, e.altKey), moved: true })}
      onPointerUp={() => {
        if (!drag) return;
        setDrag(null);
        if (!drag.moved) return;
        const target = itemAt(projection, Math.min(drag.beat, projection.totalBeats - 1));
        // A cue stays in its Song; dropped in another Song it snaps back.
        if (target && target.songId === drag.songId) dispatch({ type: 'cue/move', songId: drag.songId, cueId: drag.id, toItemId: target.itemId, atBeat: target.atBeat });
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const beat = snapped(e.clientX, e.altKey);
        const languages: MenuEntry[] = Object.entries(manifest?.guides ?? {}).map(([code, g]) => ({
          label: g.label,
          checked: track.language === code,
          onSelect: () => dispatch({ type: 'track/update', trackId: track.id, patch: { language: code } }),
        }));
        const cues = cueEntries(beat);
        menu.open(e, [
          { kind: 'submenu', label: t('lane.addGuideSample'), disabled: cues.length === 0, entries: cues },
          { kind: 'submenu', label: t('track.language'), entries: languages },
          { kind: 'separator' },
          ...timelineMenu(ws, cmd, beat),
        ]);
      }}
    >
      {projection.countIns.map((c) => {
        const section = getSection(set.songs[c.songId]!.song, c.sectionId);
        if (!section) return null;
        const sample = lang ? resolveSectionSample(section.name, section.type, available) : null;
        return (
          <div
            key={c.itemId}
            className={`region count-in-clip${sample ? '' : ' silent'}${view.selection?.kind === 'countIn' && view.selection.id === c.itemId ? ' selected' : ''}`}
            style={{ left: geo.x(c.outStartBeat), width: geo.x(c.lengthBeats), background: '#0f8a63' }}
            onPointerDown={(e) => e.button === 0 && cmd.selectOnTrack(track.id, { kind: 'countIn', id: c.itemId, songId: c.songId })}
            title={sample ? t('lane.countInClip', { section: section.name }) : t('lane.noSample', { section: section.name, language: lang?.label ?? t('lane.thisLanguage') })}
          >
            <div className="region-head">
              {sample ? section.name : t('lane.silent', { name: section.name })}
            </div>
            <div className="region-body" style={{ padding: '2px 5px', fontSize: 10.5, opacity: 0.85 }}>
              {c.bars === 1 ? '… 2 3 4' : '… · 1 2 3 4'}
            </div>
          </div>
        );
      })}
      {projection.cues.map((c) => {
        const selected = view.selection?.kind === 'cue' && view.selection.id === c.id;
        const beat = drag?.id === c.id ? drag.beat : c.outBeat;
        // A placed sample is drawn as a clip to the end of its bar, or to the next one in the bar.
        const nextBar = barLines(projection.tempo, beat + 1, beat + 65)[0] ?? beat + 4;
        const nextCue = Math.min(...projection.cues.filter((o) => o.id !== c.id && o.outBeat > beat).map((o) => o.outBeat));
        const end = Math.min(nextBar, nextCue);
        const label = cueLabel(lang, c.kind, c.cue);
        return (
          <div
            key={c.id}
            className={`region cue-clip${selected ? ' selected' : ''}`}
            style={{ left: geo.x(beat), width: Math.max(6, geo.x(end - beat)), background: TRACK_COLORS.guide, color: textOn(TRACK_COLORS.guide) }}
            title={label}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              capturePointer(ref.current, e.pointerId);
              cmd.selectOnTrack(track.id, { kind: 'cue', id: c.id, songId: c.songId });
              setDrag({ id: c.id, songId: c.songId, beat: c.outBeat, moved: false });
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              menu.open(e, [
                { kind: 'heading', label: cueLabel(lang, c.kind, c.cue) },
                { label: t('command.playFromHere'), onSelect: () => cmd.playFrom(Math.max(0, c.outBeat - 4)) },
                { label: t('lane.deleteCue'), shortcut: '⌫', onSelect: () => dispatch({ type: 'cue/remove', songId: c.songId, cueId: c.id }) },
              ]);
            }}
          >
            <div className="region-head">{label}</div>
            <div className="region-body" />
          </div>
        );
      })}
      {drop !== null && <DropCaret beat={drop} />}
      {menu.element}
    </div>
  );
}
