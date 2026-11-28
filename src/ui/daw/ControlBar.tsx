/**
 * Control bar: Set name and history (left), transport and LCD (center),
 * Count-in and Metronome (each a toggle with a settings popover), master
 * volume, right panel (right). The LCD tempo is edited in place: drag it up or
 * down, or click to type.
 */
import { useRef, useState } from 'react';
import { MAX_BPM, MIN_BPM, barBeatAt, meterText, segmentAt } from '../../domain/tempo';
import { hasAudio } from '../../domain/song';
import { SAMPLES_BASE } from '../sampleManifest';
import { useProject } from '../store';
import { capturePointer } from './pointer';
import { commands } from './commands';
import { Icon } from './icons';
import { Menu, useContextMenu } from './Menu';
import { keyEntries } from './menus';
import { Popover, Segmented } from './Popover';
import { TempoPopover } from './TempoPopover';
import { COUNT_IN_LENGTHS, mixOf } from './view';
import { useWorkspace } from './workspace';

export function ControlBar({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const { history, saveStatus } = useProject();
  const { set, projection, transport, view, setView, dispatch, currentSong, playheadBeat } = ws;
  const [keyMenu, setKeyMenu] = useState<DOMRect | null>(null);
  const [tempoOpen, setTempoOpen] = useState<DOMRect | null>(null);
  const [popover, setPopover] = useState<{ kind: 'count-in' | 'metronome'; anchor: DOMRect } | null>(null);
  const keyRef = useRef<HTMLButtonElement>(null);
  const countInRef = useRef<HTMLDivElement>(null);
  const clickRef = useRef<HTMLDivElement>(null);

  const pos = barBeatAt(projection.tempo, playheadBeat);
  const seg = segmentAt(projection.tempo, playheadBeat);
  const song = currentSong ? set.songs[currentSong.songId]?.song : undefined;
  // Outside any Song (an empty Set), the Set's own key.
  const key = song ? song.key : set.key;
  const cmd = commands(ws);
  const hasClick = cmd.clickTracks().length > 0;
  const metronomeOn = cmd.clickOn();
  const openPopover = (kind: 'count-in' | 'metronome') => {
    const el = kind === 'count-in' ? countInRef.current : clickRef.current;
    if (el) setPopover((p) => (p?.kind === kind ? null : { kind, anchor: el.getBoundingClientRect() }));
  };
  const renameSet = () => renameSetWith(ws);

  return (
    <header className="control-bar">
      <div className="left">
        <button className="btn" title="Close Set" onClick={onClose}>
          <Icon.open />
        </button>
        <div className="group">
          <button className="btn" title="Undo (⌘Z)" disabled={!history.past.length} onClick={() => dispatch({ type: 'history/undo' })}>
            <Icon.undo />
          </button>
          <button className="btn" title="Redo (⇧⌘Z)" disabled={!history.future.length} onClick={() => dispatch({ type: 'history/redo' })}>
            <Icon.redo />
          </button>
        </div>
        <button className="song-title" title="Rename Set" onDoubleClick={() => void renameSet()}>
          {set.title}
        </button>
        <span className={`save-status ${saveStatus}`} title={saveStatus === 'failed' ? 'Saving failed' : undefined}>
          {saveStatus === 'saved' ? 'Saved' : saveStatus === 'saving' ? 'Saving…' : 'Not saved'}
        </span>
      </div>

      <div className="center">
        <div className="group transport">
          <button className="btn" title="Go to Beginning (Return)" onClick={() => transport.seek(0)}><Icon.toStart /></button>
          <button className="btn" title="Rewind one bar (,)" onClick={() => cmd.jumpBar(-1)}><Icon.rewind /></button>
          <button className="btn" title="Forward one bar (.)" onClick={() => cmd.jumpBar(1)}><Icon.forward /></button>
          <button className="btn" title="Stop" onClick={() => (transport.playing ? transport.stop() : transport.seek(0))}><Icon.stop /></button>
          <button className={`btn play${transport.playing ? ' on' : ''}`} title="Play (Space)" onClick={transport.toggle}><Icon.play /></button>
          <button className={`btn cycle${view.cycleOn ? ' on' : ''}`} title="Cycle (C)" disabled={!view.cycle} onClick={() => setView({ type: 'toggle', key: 'cycleOn' })}><Icon.cycle /></button>
        </div>

        <div className="lcd">
          <div className="lcd-cell lcd-pos">
            <span className="lcd-big">
              {pos.bar}
              <span className="dim">.</span>
              {pos.beat}
            </span>
            <span className="lcd-label">bar · beat</span>
          </div>
          <div className="lcd-cell lcd-time">
            <span className="lcd-mid">{formatClock(transport.position)}</span>
            <span className="lcd-label">time</span>
          </div>
          <LcdTempo bpm={seg.bpm} onOpenGrid={song && hasAudio(song) ? (r) => setTempoOpen(r) : undefined} />
          <button ref={keyRef} className="lcd-cell" title="Time signature and key" onClick={() => setKeyMenu(keyRef.current!.getBoundingClientRect())}>
            <span className="lcd-mid">
              {meterText(seg)} <span style={{ color: key ? undefined : 'var(--lcd-dim)' }}>{key ?? '—'}</span>
            </span>
            <span className="lcd-label">sig · key</span>
          </button>
        </div>

        {/* Taps on press, like a hardware switch; Enter and Space (a click with no pointer, detail 0) tap too. */}
        <button
          className="btn tap"
          title="Tap Tempo (⇧T)"
          onPointerDown={(e) => e.button === 0 && cmd.tapTempo()}
          onClick={(e) => e.detail === 0 && cmd.tapTempo()}
        >
          TAP
        </button>

        <div className="split" ref={countInRef} onContextMenu={(e) => (e.preventDefault(), openPopover('count-in'))}>
          <button className={`btn${view.countIn ? ' on blue' : ''}`} title="Count-in (⇧K)" onClick={() => setView({ type: 'toggle', key: 'countIn' })} style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.5 }}>
            1234
          </button>
          <button className={`btn split-arrow${popover?.kind === 'count-in' ? ' open' : ''}`} title="Count-in settings" aria-label="Count-in settings" onClick={() => openPopover('count-in')}>
            <Icon.chevron />
          </button>
        </div>
        <div className="split" ref={clickRef} onContextMenu={(e) => (e.preventDefault(), openPopover('metronome'))}>
          <button className={`btn${metronomeOn ? ' on blue' : ''}`} title="Metronome (K)" disabled={!hasClick} onClick={cmd.toggleClick}>
            <Icon.metronome />
          </button>
          <button className={`btn split-arrow${popover?.kind === 'metronome' ? ' open' : ''}`} title="Metronome settings" aria-label="Metronome settings" onClick={() => openPopover('metronome')}>
            <Icon.chevron />
          </button>
        </div>
      </div>

      <div className="right">
        <label className="master" title="Master volume">
          <Icon.speaker />
          <input type="range" min={0} max={1.2} step={0.01} value={view.master} onChange={(e) => setView({ type: 'set', patch: { master: Number(e.target.value) } })} />
        </label>
        <button className={`btn${view.showPanel ? ' on blue' : ''}`} title="Arrangement list and Browser (B)" onClick={() => setView({ type: 'toggle', key: 'showPanel' })}>
          <Icon.browser />
        </button>
      </div>

      {keyMenu && (
        <Menu
          x={keyMenu.left}
          y={keyMenu.bottom + 4}
          onClose={() => setKeyMenu(null)}
          entries={[
            { kind: 'heading', label: song?.title ?? set.title },
            { label: `Time Signature ${meterText(seg)}…`, onSelect: () => void cmd.editSignatureAt(playheadBeat) },
            { kind: 'separator' },
            { kind: 'submenu', label: `Key: ${key ?? 'Not Set'}`, entries: keyEntries(key, (k) => (song ? cmd.setKey(song.id, k) : cmd.setSetKey(k))) },
          ]}
        />
      )}
      {tempoOpen && song && <TempoPopover songId={song.id} anchor={tempoOpen} onClose={() => setTempoOpen(null)} />}
      {popover?.kind === 'count-in' && <CountInPopover anchor={popover.anchor} onClose={() => setPopover(null)} />}
      {popover?.kind === 'metronome' && <MetronomePopover anchor={popover.anchor} onClose={() => setPopover(null)} />}
    </header>
  );
}

/**
 * The LCD tempo, edited in place: drag up or down to change it, click to type
 * a value. It edits the tempo heard at the playhead (the Set tempo in an empty
 * Set). Right-click for more.
 */
function LcdTempo({ bpm, onOpenGrid }: { bpm: number; onOpenGrid?: (anchor: DOMRect) => void }) {
  const ws = useWorkspace();
  const cmd = commands(ws);
  const ref = useRef<HTMLDivElement>(null);
  const [scrub, setScrub] = useState<{ startY: number; start: number; value: number; moved: boolean } | null>(null);
  const [editing, setEditing] = useState(false);
  const menu = useContextMenu();
  const clamp = (n: number) => Math.min(MAX_BPM, Math.max(MIN_BPM, n));

  if (editing) {
    const commit = (value: string) => {
      setEditing(false);
      const n = Number(value);
      if (Number.isFinite(n) && n > 0) cmd.setTempoAt(ws.playheadBeat, clamp(n));
    };
    return (
      <div className="lcd-cell editing">
        <input
          className="lcd-input"
          autoFocus
          type="number"
          min={MIN_BPM}
          max={MAX_BPM}
          step={0.01}
          defaultValue={round(bpm)}
          aria-label="Tempo"
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => commit(e.currentTarget.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') setEditing(false);
          }}
        />
        <span className="lcd-label">tempo</span>
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className={`lcd-cell tempo-cell${scrub?.moved ? ' scrubbing' : ''}`}
      role="spinbutton"
      tabIndex={0}
      aria-label="Tempo"
      aria-valuenow={bpm}
      aria-valuemin={MIN_BPM}
      aria-valuemax={MAX_BPM}
      title="Tempo"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        capturePointer(ref.current, e.pointerId);
        setScrub({ startY: e.clientY, start: Math.round(bpm), value: Math.round(bpm), moved: false });
      }}
      onPointerMove={(e) => {
        if (!scrub) return;
        const dy = scrub.startY - e.clientY;
        if (!scrub.moved && Math.abs(dy) < 3) return;
        setScrub({ ...scrub, value: clamp(scrub.start + Math.round(dy / 3)), moved: true });
      }}
      onPointerUp={() => {
        if (!scrub) return;
        setScrub(null);
        if (scrub.moved) cmd.setTempoAt(ws.playheadBeat, scrub.value);
        else setEditing(true);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') setEditing(true);
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          cmd.setTempoAt(ws.playheadBeat, clamp(Math.round(bpm) + (e.key === 'ArrowUp' ? 1 : -1)));
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const rect = ref.current!.getBoundingClientRect();
        menu.open(e, [
          { label: 'Edit Tempo', onSelect: () => setEditing(true) },
          { label: 'Tempo Change at Playhead…', onSelect: () => void cmd.editTempoAt(ws.playheadBeat) },
          ...(onOpenGrid ? [{ label: 'Tempo & Grid…', onSelect: () => onOpenGrid(rect) }] : []),
        ]);
      }}
    >
      <span className="lcd-mid">{scrub?.moved ? scrub.value : round(bpm)}</span>
      <span className="lcd-label">tempo</span>
      {menu.element}
    </div>
  );
}

/** Count-in before playback, and the spoken count-in before each Section. */
function CountInPopover({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  const ws = useWorkspace();
  const { view, setView, set } = ws;
  const cmd = commands(ws);
  const sectionCounts = new Set(Object.values(set.songs).map((d) => d.arrangement.defaultCountInBars));
  const sectionCount = sectionCounts.size === 1 ? [...sectionCounts][0]! : null;
  return (
    <Popover anchor={anchor} onClose={onClose} label="Count-in">
      <h3>Count-in</h3>
      <div className="field">
        <span>Before playback</span>
        <Segmented
          label="Count-in before playback"
          value={view.countIn ? view.countInBars : 0}
          options={[{ value: 0, label: 'Off' }, ...COUNT_IN_LENGTHS.map((n) => ({ value: n, label: `${n} bar${n > 1 ? 's' : ''}` }))]}
          onChange={(n) => setView({ type: 'set', patch: n === 0 ? { countIn: false } : { countIn: true, countInBars: n } })}
        />
      </div>
      <div className="field">
        <span>Spoken before each Section</span>
        <Segmented
          label="Spoken count-in before each Section"
          value={sectionCount}
          disabled={set.order.length === 0}
          options={([0, 1, 2] as const).map((n) => ({ value: n, label: n === 0 ? 'None' : `${n} bar${n > 1 ? 's' : ''}` }))}
          onChange={(n) => cmd.setDefaultCountIn(n)}
        />
      </div>
    </Popover>
  );
}

let preview: HTMLAudioElement | null = null;

/** The click: on or off, sound, and volume, for every Click Track. */
function MetronomePopover({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  const ws = useWorkspace();
  const { manifest, view, setView } = ws;
  const cmd = commands(ws);
  const tracks = cmd.clickTracks();
  const first = tracks[0];
  if (!first) {
    return (
      <Popover anchor={anchor} onClose={onClose} label="Metronome">
        <h3>Metronome</h3>
        <button
          className="btn"
          onClick={() => {
            cmd.addTrack('metronome');
            onClose();
          }}
        >
          <Icon.plus /> New Click Track
        </button>
      </Popover>
    );
  }
  const volume = mixOf(view.mix, first).volume;
  const audition = (kit: string) => {
    const file = manifest?.clicks[kit]?.accents ?? manifest?.clicks[kit]?.quarter;
    if (!file) return;
    preview?.pause();
    preview = new Audio(SAMPLES_BASE + file);
    void preview.play().catch(() => undefined);
  };
  return (
    <Popover anchor={anchor} onClose={onClose} label="Metronome">
      <h3>Metronome</h3>
      <div className="field">
        <span>Click</span>
        <Segmented label="Click" value={cmd.clickOn() ? 'on' : 'off'} options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]} onChange={(v) => setView({ type: 'mixAll', tracks, patch: { mute: v === 'off' } })} />
      </div>
      <div className="field">
        <span>Sound</span>
        <div className="kit-list" role="radiogroup" aria-label="Click sound">
          {Object.entries(manifest?.clicks ?? {}).map(([id, kit]) => (
            <button
              key={id}
              role="radio"
              aria-checked={cmd.clickKitShown(first) === id}
              className={`kit${cmd.clickKitShown(first) === id ? ' on' : ''}`}
              onClick={() => {
                for (const t of tracks) cmd.setClickKit(t, id);
                audition(id);
              }}
            >
              {kit.label}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Volume</span>
        <input
          type="range"
          min={0}
          max={1.5}
          step={0.01}
          value={volume}
          aria-label="Click volume"
          onChange={(e) => setView({ type: 'mixAll', tracks, patch: { volume: Number(e.target.value) } })}
        />
      </div>
    </Popover>
  );
}

async function renameSetWith(ws: ReturnType<typeof useWorkspace>) {
  const v = await ws.prompt({ title: 'Rename Set', fields: [{ key: 'title', label: 'Name:', kind: 'text', value: ws.set.title }], submitLabel: 'Rename' });
  if (v) ws.dispatch({ type: 'set/rename', title: v['title']! });
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

const round = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
