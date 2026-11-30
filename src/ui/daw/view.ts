/**
 * Workspace view state: tools, zoom, selection, Cycle, panels, and the preview
 * mix. This is session state, so it is not part of undo/redo; the parts worth
 * keeping (zoom, panels, mix) are saved per Set (see SAVED_VIEW_KEYS).
 */
import type { LaneMix } from '../../audio/mix';
import type { Track, TrackKind } from '../../domain/set';

export type Tool = 'pointer' | 'scissors';
export type Snap = 'bar' | 'beat';
export type PanelTab = 'arrangement' | 'browser';
export type Selection =
  | { kind: 'item'; id: string; songId: string }
  | { kind: 'cue'; id: string; songId: string }
  /** The spoken Count-In before an Arrangement Item, on a Guide Vocal Track. */
  | { kind: 'countIn'; id: string; songId: string }
  /** A Song's region on a Click Track. It follows the Song's settings, so it cannot be deleted. */
  | { kind: 'region'; trackId: string; songId: string }
  /** One Drone region: a stretch of the Song that drones, in its own or the Song's key. */
  | { kind: 'drone'; id: string; songId: string }
  | { kind: 'song'; id: string }
  | null;

export interface ViewState {
  tool: Tool;
  snap: Snap;
  pxPerBeat: number;
  catchPlayhead: boolean;
  showGlobalTracks: boolean;
  showPanel: boolean;
  panelTab: PanelTab;
  countIn: boolean;
  /** Bars of count-in before playback when `countIn` is on. */
  countInBars: CountInLength;
  cycleOn: boolean;
  /** Output beats. */
  cycle: { startBeat: number; endBeat: number } | null;
  /** Mix by Track id; a Track without an entry uses its kind's default. */
  mix: Readonly<Record<string, LaneMix>>;
  master: number;
  selection: Selection;
  /** The selected Track: clicked in its header, or the Track of the region clicked last. */
  selectedTrack: string | null;
  /** Open Browser folders. A new Set starts with all of them closed. */
  browserExpanded: readonly string[];
  /** The empty-Set prompt was closed. */
  emptyHintHidden: boolean;
  /** Width of the Track header column; null for the default. */
  headerWidth: number | null;
  /** Track heights in px by Track id; a Track without an entry uses its kind's default. */
  trackHeights: Readonly<Record<string, number>>;
}

export const COUNT_IN_LENGTHS = [1, 2, 4] as const;
export type CountInLength = (typeof COUNT_IN_LENGTHS)[number];

export const HEADER_WIDTH = { min: 190, max: 560 } as const;
export const TRACK_HEIGHT = { min: 34, max: 260 } as const;

/** Inline height for a Track's header and lane, when it was resized. */
export function trackRowStyle(view: ViewState, track: Track): { height: number } | undefined {
  const height = view.trackHeights[track.id];
  return height === undefined ? undefined : { height };
}

export const MIN_ZOOM = 2;
export const MAX_ZOOM = 160;

const DEFAULT_VOLUME: Record<TrackKind, number> = { audio: 0.9, metronome: 0.6, guide: 1, drone: 0.45 };

export function mixOf(mix: ViewState['mix'], track: Track): LaneMix {
  return mix[track.id] ?? { volume: DEFAULT_VOLUME[track.kind], pan: 0, mute: false, solo: false };
}

export const initialView: ViewState = {
  tool: 'pointer',
  snap: 'bar',
  pxPerBeat: 10,
  catchPlayhead: true,
  showGlobalTracks: true,
  showPanel: true,
  panelTab: 'arrangement',
  countIn: false,
  countInBars: 1,
  cycleOn: false,
  cycle: null,
  mix: {},
  master: 0.9,
  selection: null,
  selectedTrack: null,
  browserExpanded: [],
  emptyHintHidden: false,
  headerWidth: null,
  trackHeights: {},
};

/** View fields saved with the Set. */
export const SAVED_VIEW_KEYS = [
  'snap',
  'pxPerBeat',
  'catchPlayhead',
  'showGlobalTracks',
  'showPanel',
  'panelTab',
  'countIn',
  'countInBars',
  'mix',
  'master',
  'browserExpanded',
  'emptyHintHidden',
  'headerWidth',
  'trackHeights',
] as const;
export type SavedView = Pick<ViewState, (typeof SAVED_VIEW_KEYS)[number]>;

/** The saved fields of a view, leaving out any others (a view read from a file may have more). */
export function savedViewOf(view: ViewState): SavedView;
export function savedViewOf(view: object): Partial<SavedView>;
export function savedViewOf(view: object): Partial<SavedView> {
  const fields = view as Record<string, unknown>;
  return Object.fromEntries(SAVED_VIEW_KEYS.flatMap((k) => (k in fields ? [[k, fields[k]]] : []))) as Partial<SavedView>;
}

export type ViewAction =
  | { type: 'set'; patch: Partial<ViewState> }
  | { type: 'zoom'; factor: number }
  | { type: 'mix'; track: Track; patch: Partial<LaneMix> }
  /** The same mix change on several Tracks, e.g. muting every Click Track. */
  | { type: 'mixAll'; tracks: readonly Track[]; patch: Partial<LaneMix> }
  /** null goes back to the default height. */
  | { type: 'trackHeight'; trackId: string; height: number | null }
  | { type: 'toggle'; key: 'catchPlayhead' | 'showGlobalTracks' | 'showPanel' | 'countIn' | 'cycleOn' };

export const clampZoom = (px: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, px));

export function viewReducer(state: ViewState, action: ViewAction): ViewState {
  switch (action.type) {
    case 'set':
      return { ...state, ...action.patch };
    case 'zoom':
      return { ...state, pxPerBeat: clampZoom(state.pxPerBeat * action.factor) };
    case 'mix':
      return { ...state, mix: { ...state.mix, [action.track.id]: { ...mixOf(state.mix, action.track), ...action.patch } } };
    case 'mixAll':
      return { ...state, mix: { ...state.mix, ...Object.fromEntries(action.tracks.map((t) => [t.id, { ...mixOf(state.mix, t), ...action.patch }])) } };
    case 'trackHeight': {
      const { [action.trackId]: _old, ...rest } = state.trackHeights;
      const height = action.height === null ? null : Math.round(Math.min(TRACK_HEIGHT.max, Math.max(TRACK_HEIGHT.min, action.height)));
      return { ...state, trackHeights: height === null ? rest : { ...rest, [action.trackId]: height } };
    }
    case 'toggle':
      if (action.key === 'cycleOn' && !state.cycle) return state;
      return { ...state, [action.key]: !state[action.key] };
  }
}
