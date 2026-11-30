/**
 * Control bar: Set name and history (left), transport and LCD (center),
 * Count-in and Metronome (each a toggle with a settings popover), master
 * volume, right panel (right). The LCD tempo is edited in place: drag it up or
 * down, or click to type.
 */
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_BPM, MIN_BPM, barBeatAt, segmentAt } from '../../domain/tempo';
import { hasAudio } from '../../domain/song';
import { formatBpm, locale, t as translate, tip } from '../../i18n';
import { SAMPLES_BASE } from '../sampleManifest';
import { useProject } from '../store';
import { capturePointer } from './pointer';
import { commands } from './commands';
import { Icon } from './icons';
import { useContextMenu } from './Menu';
import { Popover, Segmented } from './Popover';
import { TempoPopover } from './TempoPopover';
import { COUNT_IN_LENGTHS, mixOf } from './view';
import { meterText } from '../../domain/meter';
import { useWorkspace } from './workspace';

export function ControlBar({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const { history, saveStatus } = useProject();
  const { t } = useTranslation();
  const { set, projection, transport, view, setView, dispatch, currentSong, playheadBeat } = ws;
  const [tempoOpen, setTempoOpen] = useState<DOMRect | null>(null);
  const [popover, setPopover] = useState<{ kind: 'count-in' | 'metronome'; anchor: DOMRect } | null>(null);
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
        <button className="btn" title={t('control.closeSet')} onClick={onClose}>
          <Icon.open />
        </button>
        <div className="group">
          <button className="btn" title={tip(t('command.undo'), '⌘Z')} disabled={!history.past.length} onClick={() => dispatch({ type: 'history/undo' })}>
            <Icon.undo />
          </button>
          <button className="btn" title={tip(t('command.redo'), '⇧⌘Z')} disabled={!history.future.length} onClick={() => dispatch({ type: 'history/redo' })}>
            <Icon.redo />
          </button>
        </div>
        <button className="song-title" title={t('control.renameSet')} onDoubleClick={() => void renameSet()}>
          {set.title}
        </button>
        <span className={`save-status ${saveStatus}`} title={saveStatus === 'failed' ? t('control.saveFailed') : undefined}>
          {saveStatus === 'saved' ? t('control.saved') : saveStatus === 'saving' ? t('control.saving') : t('control.notSaved')}
        </span>
      </div>

      <div className="center">
        <div className="group transport">
          <button className="btn" title={tip(t('control.goToBeginning'), 'Return')} onClick={() => transport.seek(0)}><Icon.toStart /></button>
          <button className="btn" title={tip(t('control.rewind'), ',')} onClick={() => cmd.jumpBar(-1)}><Icon.rewind /></button>
          <button className="btn" title={tip(t('control.forward'), '.')} onClick={() => cmd.jumpBar(1)}><Icon.forward /></button>
          <button className="btn" title={t('control.stop')} onClick={() => (transport.playing ? transport.stop() : transport.seek(0))}><Icon.stop /></button>
          <button className={`btn play${transport.playing ? ' on' : ''}`} title={tip(t('control.play'), 'Space')} onClick={transport.toggle}><Icon.play /></button>
          <button className={`btn cycle${view.cycleOn ? ' on' : ''}`} title={tip(t('control.cycle'), 'C')} disabled={!view.cycle} onClick={() => setView({ type: 'toggle', key: 'cycleOn' })}><Icon.cycle /></button>
        </div>

        <div className="lcd">
          <div className="lcd-cell lcd-pos">
            <span className="lcd-big">
              {pos.bar}
              <span className="dim">.</span>
              {pos.beat}
            </span>
            <span className="lcd-label">{t('lcd.barBeat')}</span>
          </div>
          <div className="lcd-cell lcd-time">
            <span className="lcd-mid">{formatClock(transport.position)}</span>
            <span className="lcd-label">{t('lcd.time')}</span>
          </div>
          <LcdTempo bpm={seg.bpm} onOpenGrid={song && hasAudio(song) ? (r) => setTempoOpen(r) : undefined} />
          <button className="lcd-cell" title={t('control.timeSignature')} onClick={() => void cmd.editSignatureAt(playheadBeat)}>
            <span className="lcd-mid">{meterText(seg)}</span>
            <span className="lcd-label">{t('lcd.signature')}</span>
          </button>
          <div className="lcd-cell">
            <span className="lcd-mid" style={{ color: key ? undefined : 'var(--lcd-dim)' }}>{key ?? '—'}</span>
            <span className="lcd-label">{t('lcd.key')}</span>
          </div>
        </div>

        {/* Taps on press, like a hardware switch; Enter and Space (a click with no pointer, detail 0) tap too. */}
        <button
          className="btn tap"
          title={tip(t('control.tapTempo'), '⇧T')}
          onPointerDown={(e) => e.button === 0 && cmd.tapTempo()}
          onClick={(e) => e.detail === 0 && cmd.tapTempo()}
        >
          {t('control.tap')}
        </button>

        <div className="split" ref={countInRef} onContextMenu={(e) => (e.preventDefault(), openPopover('count-in'))}>
          <button className={`btn${view.countIn ? ' on blue' : ''}`} title={tip(t('control.countIn'), '⇧K')} onClick={() => setView({ type: 'toggle', key: 'countIn' })} style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.5 }}>
            1234
          </button>
          <button className={`btn split-arrow${popover?.kind === 'count-in' ? ' open' : ''}`} title={t('control.countInSettings')} aria-label={t('control.countInSettings')} onClick={() => openPopover('count-in')}>
            <Icon.chevron />
          </button>
        </div>
        <div className="split" ref={clickRef} onContextMenu={(e) => (e.preventDefault(), openPopover('metronome'))}>
          <button className={`btn${metronomeOn ? ' on blue' : ''}`} title={tip(t('control.metronome'), 'K')} disabled={!hasClick} onClick={cmd.toggleClick}>
            <Icon.metronome />
          </button>
          <button className={`btn split-arrow${popover?.kind === 'metronome' ? ' open' : ''}`} title={t('control.metronomeSettings')} aria-label={t('control.metronomeSettings')} onClick={() => openPopover('metronome')}>
            <Icon.chevron />
          </button>
        </div>
      </div>

      <div className="right">
        <label className="master" title={t('control.masterVolume')}>
          <Icon.speaker />
          <input type="range" min={0} max={1.2} step={0.01} value={view.master} onChange={(e) => setView({ type: 'set', patch: { master: Number(e.target.value) } })} />
        </label>
        <button className={`btn${view.showPanel ? ' on blue' : ''}`} title={tip(t('control.panel'), 'B')} onClick={() => setView({ type: 'toggle', key: 'showPanel' })}>
          <Icon.browser />
        </button>
      </div>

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
  const { t } = useTranslation();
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
          aria-label={t('control.tempo')}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => commit(e.currentTarget.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') setEditing(false);
          }}
        />
        <span className="lcd-label">{t('lcd.tempo')}</span>
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className={`lcd-cell tempo-cell${scrub?.moved ? ' scrubbing' : ''}`}
      role="spinbutton"
      tabIndex={0}
      aria-label={t('control.tempo')}
      aria-valuenow={bpm}
      aria-valuemin={MIN_BPM}
      aria-valuemax={MAX_BPM}
      title={t('control.tempo')}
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
          { label: t('control.editTempo'), onSelect: () => setEditing(true) },
          { label: t('command.tempoChangeAtPlayhead'), onSelect: () => void cmd.editTempoAt(ws.playheadBeat) },
          ...(onOpenGrid ? [{ label: t('command.tempoGrid'), onSelect: () => onOpenGrid(rect) }] : []),
        ]);
      }}
    >
      <span className="lcd-mid">{formatBpm(scrub?.moved ? scrub.value : bpm)}</span>
      <span className="lcd-label">{t('lcd.tempo')}</span>
      {menu.element}
    </div>
  );
}

/** Count-in before playback, and the spoken count-in before each Section. */
function CountInPopover({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  const ws = useWorkspace();
  const { view, setView, set } = ws;
  const cmd = commands(ws);
  const { t } = useTranslation();
  const bars = (count: number) => t('common.bars', { count });
  const sectionCounts = new Set(Object.values(set.songs).map((d) => d.arrangement.defaultCountInBars));
  const sectionCount = sectionCounts.size === 1 ? [...sectionCounts][0]! : null;
  return (
    <Popover anchor={anchor} onClose={onClose} label={t('countIn.title')}>
      <h3>{t('countIn.title')}</h3>
      <div className="field">
        <span>{t('countIn.beforePlayback')}</span>
        <Segmented
          label={t('countIn.beforePlaybackLabel')}
          value={view.countIn ? view.countInBars : 0}
          options={[{ value: 0, label: t('common.off') }, ...COUNT_IN_LENGTHS.map((n) => ({ value: n, label: bars(n) }))]}
          onChange={(n) => setView({ type: 'set', patch: n === 0 ? { countIn: false } : { countIn: true, countInBars: n } })}
        />
      </div>
      <div className="field">
        <span>{t('countIn.spoken')}</span>
        <Segmented
          label={t('countIn.spokenLabel')}
          value={sectionCount}
          disabled={set.order.length === 0}
          options={([0, 1, 2] as const).map((n) => ({ value: n, label: n === 0 ? t('countIn.none') : bars(n) }))}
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
  const { t } = useTranslation();
  const tracks = cmd.clickTracks();
  const first = tracks[0];
  if (!first) {
    return (
      <Popover anchor={anchor} onClose={onClose} label={t('metronome.title')}>
        <h3>{t('metronome.title')}</h3>
        <button
          className="btn"
          onClick={() => {
            cmd.addTrack('metronome');
            onClose();
          }}
        >
          <Icon.plus /> {t('metronome.newClickTrack')}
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
    <Popover anchor={anchor} onClose={onClose} label={t('metronome.title')}>
      <h3>{t('metronome.title')}</h3>
      <div className="field">
        <span>{t('metronome.click')}</span>
        <Segmented label={t('metronome.click')} value={cmd.clickOn() ? 'on' : 'off'} options={[{ value: 'off', label: t('common.off') }, { value: 'on', label: t('common.on') }]} onChange={(v) => setView({ type: 'mixAll', tracks, patch: { mute: v === 'off' } })} />
      </div>
      <div className="field">
        <span>{t('metronome.sound')}</span>
        <div className="kit-list" role="radiogroup" aria-label={t('metronome.clickSound')}>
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
        <span>{t('metronome.volume')}</span>
        <input
          type="range"
          min={0}
          max={1.5}
          step={0.01}
          value={volume}
          aria-label={t('metronome.clickVolume')}
          onChange={(e) => setView({ type: 'mixAll', tracks, patch: { volume: Number(e.target.value) } })}
        />
      </div>
    </Popover>
  );
}

async function renameSetWith(ws: ReturnType<typeof useWorkspace>) {
  const v = await ws.prompt({ title: translate('control.renameSet'), fields: [{ key: 'title', label: translate('common.name'), kind: 'text', value: ws.set.title }], submitLabel: translate('common.rename') });
  if (v) ws.dispatch({ type: 'set/rename', title: v['title']! });
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${new Intl.NumberFormat(locale(), { minimumIntegerDigits: 2, minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }).format(Number(s.toFixed(1)))}`;
}

const round = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
