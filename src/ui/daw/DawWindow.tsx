/**
 * The main window for the open Set: control bar, Tracks area menu bar, Tracks
 * area, and the right panel (Arrangement list and Browser). Holds the view
 * state, derives projection → guide schedule → playback plan, and handles
 * Logic's key commands.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { LaneMix } from '../../audio/mix';
import { COUNT_IN_CHANNEL, type SampleLibrary, buildPlan, countInHits } from '../../audio/plan';
import { droneRegionsOf } from '../../domain/drone';
import { setGuideSchedule } from '../../domain/guides';
import { projectSet, songAt } from '../../domain/setProjection';
import { beatToSec, secToBeat } from '../../domain/tempo';
import { exportProblems } from '../../export/checks';
import { loadView, saveView } from '../../storage/db';
import { useAudioLibrary } from '../audioLibrary';
import { t } from '../../i18n';
import { errorText } from '../../i18n/text';
import { useDialog } from '../Dialog';
import { insertRecordings } from '../importAudio';
import { SAMPLES_BASE, type SampleManifest, useSampleManifest } from '../sampleManifest';
import { useProject } from '../store';
import { useTransport } from '../useTransport';
import { AreaBar } from './AreaBar';
import { useAudioExport } from './AudioExport';
import { commands } from './commands';
import { ControlBar } from './ControlBar';
import { RightPanel } from './RightPanel';
import { TracksArea } from './TracksArea';
import { type SavedView, initialView, mixOf, savedViewOf, viewReducer } from './view';
import { type Workspace, WorkspaceContext } from './workspace';

const TAIL_BARS = 32;

function toLibrary(manifest: SampleManifest | null): SampleLibrary | null {
  return manifest ? { guides: manifest.guides, clicks: manifest.clicks, drones: manifest.drones } : null;
}

export function DawWindow({ onClose }: { onClose: () => void }) {
  const { history, dispatch } = useProject();
  const set = history.present;
  const manifest = useSampleManifest();
  const audio = useAudioLibrary();
  const { prompt } = useDialog();
  const [view, setView] = useReducer(viewReducer, initialView);
  const [importing, setImporting] = useState<string | null>(null);

  // Reopen the Set the way it was left: zoom, panels, mix.
  const [viewLoaded, setViewLoaded] = useState(false);
  useEffect(() => {
    void loadView<SavedView>(set.id)
      .then((saved) => saved && setView({ type: 'set', patch: saved }))
      .finally(() => setViewLoaded(true));
  }, [set.id]);
  const saved = useMemo(() => savedViewOf(view), [view]);
  useEffect(() => {
    if (!viewLoaded) return;
    const t = setTimeout(() => void saveView(set.id, saved).catch(() => undefined), 600);
    return () => clearTimeout(t);
  }, [saved, set.id, viewLoaded]);

  const library = useMemo(() => toLibrary(manifest), [manifest]);
  const projection = useMemo(() => projectSet(set), [set]);
  const last = projection.tempo.segments[projection.tempo.segments.length - 1];
  const tailBeats = TAIL_BARS * (last?.beatsPerBar ?? 4);
  // Playback stops at the end of the Set; an empty Set plays its empty bars, with the click.
  const endBeat = projection.totalBeats > 0 ? projection.totalBeats : tailBeats;
  const events = useMemo(() => setGuideSchedule(set, projection, endBeat), [set, projection, endBeat]);
  const plan = useMemo(() => buildPlan(set, projection, events, library, SAMPLES_BASE, endBeat), [set, projection, events, library, endBeat]);
  const buffers = useMemo(() => {
    const map = new Map<string, AudioBuffer>();
    for (const [id, entry] of audio) if (entry.status === 'ready') map.set(id, entry.buffer);
    return map;
  }, [audio]);
  const mix = useMemo(() => {
    const byTrack: Record<string, LaneMix> = Object.fromEntries(set.tracks.map((t) => [t.id, mixOf(view.mix, t)]));
    const click = set.tracks.find((t) => t.kind === 'metronome');
    byTrack[COUNT_IN_CHANNEL] = { volume: click ? mixOf(view.mix, click).volume : 0.6, pan: 0, mute: false, solo: false };
    return byTrack;
  }, [set.tracks, view.mix]);
  const cycleArea = useMemo(
    () => (view.cycle ? { startSec: beatToSec(projection.tempo, view.cycle.startBeat), endSec: beatToSec(projection.tempo, view.cycle.endBeat) } : null),
    [view.cycle, projection],
  );
  const cycle = view.cycleOn ? cycleArea : null;
  const countIn = useCallback(
    (from: number) => (view.countIn ? countInHits(projection, set, library, from, view.countInBars, SAMPLES_BASE) : []),
    [view.countIn, view.countInBars, projection, set, library],
  );
  const transport = useTransport({ plan, audio: buffers, mix, master: view.master, cycle, countIn });

  const insertFiles = useCallback(
    async (files: readonly File[], index: number, trackId?: string) => {
      setImporting(files.length === 1 ? t('import.importingOne', { name: files[0]!.name }) : t('import.importingMany', { count: files.length }));
      try {
        await insertRecordings(files, set.id, index, dispatch, trackId);
      } catch (e) {
        await prompt({ title: t('import.failed'), message: errorText(e), fields: [], submitLabel: t('common.ok') });
      } finally {
        setImporting(null);
      }
    },
    [set.id, dispatch, prompt],
  );

  const problems = useMemo(
    () => exportProblems(set, (audioId) => audio.get(audioId)?.status === 'ready'),
    [set, audio],
  );
  // In a non-empty Set the plan runs to the end of the Set, which is what stems and a bounce cover.
  const audioExport = useAudioExport({ set, projection, plan, recordings: buffers, problems, mix, master: view.master, cycle: cycleArea, cycleOn: view.cycleOn, prompt });

  const playheadBeat = secToBeat(projection.tempo, transport.position);
  const ws: Workspace = {
    set,
    projection,
    events,
    audio,
    manifest,
    view,
    setView,
    dispatch,
    transport,
    prompt,
    insertFiles,
    exportStems: audioExport.exportStems,
    exportAbleton: audioExport.exportAbleton,
    bounce: audioExport.bounce,
    timelineBeats: projection.totalBeats + tailBeats,
    playheadBeat,
    currentSong: songAt(projection, playheadBeat) ?? projection.songs[0] ?? null,
  };

  // Drop a selection that no longer exists (after delete, merge, or undo).
  const sel = view.selection;
  useEffect(() => {
    if (!sel) return;
    const exists = (() => {
      switch (sel.kind) {
        case 'song':
          return !!set.songs[sel.id];
        case 'item':
          return !!set.songs[sel.songId]?.arrangement.items.some((i) => i.id === sel.id);
        case 'countIn':
          return projection.countIns.some((c) => c.itemId === sel.id);
        case 'region':
          return !!set.songs[sel.songId] && set.tracks.some((t) => t.id === sel.trackId);
        case 'drone': {
          const doc = set.songs[sel.songId];
          return !!doc && droneRegionsOf(doc.song).some((r) => r.id === sel.id);
        }
        case 'cue':
          return projection.cues.some((c) => c.id === sel.id);
      }
    })();
    if (!exists) setView({ type: 'set', patch: { selection: null } });
  }, [sel, set, projection]);
  useEffect(() => {
    if (view.selectedTrack && !set.tracks.some((t) => t.id === view.selectedTrack)) setView({ type: 'set', patch: { selectedTrack: null } });
  }, [view.selectedTrack, set.tracks]);

  // Logic key commands.
  const wsRef = useRef(ws);
  wsRef.current = ws;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, select, textarea, .menu, .sheet, [role="tree"]')) return;
      const w = wsRef.current;
      const cmd = commands(w);
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const handled = () => e.preventDefault();

      if (e.code === 'Space') return handled(), w.transport.toggle();
      if (e.key === 'Enter') return handled(), cmd.goToStart();
      if (mod && key === 'z') return handled(), e.shiftKey ? cmd.redo() : cmd.undo();
      if (mod && key === 't') return handled(), cmd.splitAtPlayhead();
      if (mod && key === 'd') return handled(), cmd.duplicateSelected();
      if (mod && key === 'u') return handled(), cmd.cycleSelected();
      if (mod && e.shiftKey && key === 'i') return handled(), void cmd.insertAudio(cmd.insertIndexAt(w.playheadBeat));
      if (mod && e.shiftKey && key === 'e') return handled(), void w.exportStems();
      if (mod && key === 'b') return handled(), void w.bounce();
      if (mod && e.altKey && e.code === 'KeyN') return handled(), void cmd.newSong(cmd.insertIndexAt(w.playheadBeat));
      if (mod && e.key === 'ArrowRight') return handled(), cmd.zoomIn();
      if (mod && e.key === 'ArrowLeft') return handled(), cmd.zoomOut();
      if (mod) return;
      if (e.key === 'Delete' || e.key === 'Backspace') return handled(), cmd.deleteSelected();
      if (e.key === 'Home') return handled(), cmd.goToSongStart();
      if (e.key === 'Escape') return w.setView({ type: 'set', patch: { selection: null } });
      if (key === 'c') return w.setView({ type: 'toggle', key: 'cycleOn' });
      if (key === 'k' && e.shiftKey) return w.setView({ type: 'toggle', key: 'countIn' });
      if (key === 'k') return cmd.toggleClick();
      if (key === 'g') return w.setView({ type: 'toggle', key: 'showGlobalTracks' });
      if (key === 'b' || key === 'y') return w.setView({ type: 'toggle', key: 'showPanel' });
      if (key === 't' && e.shiftKey) return cmd.tapTempo();
      if (key === 't') return w.setView({ type: 'set', patch: { tool: w.view.tool === 'pointer' ? 'scissors' : 'pointer' } });
      if (key === 'z') return cmd.zoomToFit(document.querySelector('.content')?.clientWidth ?? 1000);
      if (e.key === ',') return cmd.jumpBar(-1);
      if (e.key === '.') return cmd.jumpBar(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <WorkspaceContext.Provider value={ws}>
      <div className="daw">
        <ControlBar onClose={onClose} />
        <AreaBar />
        <div className="daw-body">
          <TracksArea />
          {view.showPanel && <RightPanel />}
        </div>
        {audioExport.element}
        {importing && (
          <div className="importing" role="status">
            {importing}
          </div>
        )}
      </div>
    </WorkspaceContext.Provider>
  );
}
