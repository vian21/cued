/**
 * Shared context for the main window: the open Set, its projection and guide
 * schedule, decoded audio, the view state, the transport, and timeline
 * geometry. Every row reads the same mapping from output beats to pixels.
 */
import { createContext, useContext } from 'react';
import type { GuideEvent } from '../../domain/guides';
import type { HistoryAction } from '../../domain/history';
import type { SetDoc } from '../../domain/set';
import type { SetProjection, SongSpan } from '../../domain/setProjection';
import { nearestBarLine } from '../../domain/tempo';
import type { AudioEntry } from '../audioLibrary';
import type { PromptSpec } from '../Dialog';
import type { SampleManifest } from '../sampleManifest';
import type { Transport } from '../useTransport';
import type { ViewAction, ViewState } from './view';

export interface Workspace {
  set: SetDoc;
  projection: SetProjection;
  events: GuideEvent[];
  audio: ReadonlyMap<string, AudioEntry>;
  manifest: SampleManifest | null;
  view: ViewState;
  setView: (action: ViewAction) => void;
  dispatch: (action: HistoryAction) => void;
  transport: Transport;
  /** Opens a sheet and resolves with its values, or null when cancelled. */
  prompt: (spec: PromptSpec) => Promise<Record<string, string> | null>;
  /** Inserts recordings as new Songs at a position in the Set, on an Audio Track (the first one by default). */
  insertFiles: (files: readonly File[], index: number, trackId?: string) => Promise<void>;
  /** Export All Tracks as Audio Files: the sheet, then a zip of WAV stems. */
  exportStems: () => Promise<void>;
  /** Export Project as Ableton Live Set: the same sheet, then a zip of the stems and a `.als`. */
  exportAbleton: () => Promise<void>;
  /** Bounce Set: the sheet, then one WAV of the preview mix. */
  bounce: () => Promise<void>;
  /** Width of the timeline in beats, including empty space after the end. */
  timelineBeats: number;
  /** Output beat under the playhead. */
  playheadBeat: number;
  /** The Song under the playhead (the last one past the end), or null in an empty Set. */
  currentSong: SongSpan | null;
}

export const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace(): Workspace {
  const ws = useContext(WorkspaceContext);
  if (!ws) throw new Error('useWorkspace must be used inside the workspace');
  return ws;
}

/** Pixel helpers for the output timeline. */
export function useGeometry() {
  const { view, projection } = useWorkspace();
  const px = view.pxPerBeat;
  return {
    x: (beat: number) => beat * px,
    beatAt: (clientX: number, el: Element) => (clientX - el.getBoundingClientRect().left) / px,
    /** Snap an output beat to the grid. `free` (Option held) snaps to the nearest beat. */
    snap: (beat: number, free = false) => {
      if (free || view.snap === 'beat') return Math.max(0, Math.round(beat));
      return Math.max(0, nearestBarLine(projection.tempo, beat));
    },
  };
}
