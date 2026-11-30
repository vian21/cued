/** Undo/redo wrapper around the project reducer. */
import { type Action, type Notice, reduce } from './project';
import type { SetDoc } from './set';

export const HISTORY_LIMIT = 200;

export interface History {
  past: readonly SetDoc[];
  present: SetDoc;
  future: readonly SetDoc[];
  notice: Notice | null;
  /** Key of the last coalesced action: the next one with the same key joins its undo step. */
  coalesceKey?: string | null;
}

export type HistoryAction =
  | Action
  | { type: 'history/undo' }
  | { type: 'history/redo' }
  /** Applies `action`; actions with the same `key` in a row make one undo step (e.g. a run of tempo taps). */
  | { type: 'history/coalesce'; key: string; action: Action };

export const initialHistory = (present: SetDoc): History => ({
  past: [],
  present,
  future: [],
  notice: null,
});

export function historyReducer(history: History, action: HistoryAction): History {
  if (action.type === 'history/undo') {
    const prev = history.past[history.past.length - 1];
    if (!prev) return history;
    return { past: history.past.slice(0, -1), present: prev, future: [history.present, ...history.future], notice: { kind: 'undone' }, coalesceKey: null };
  }
  if (action.type === 'history/redo') {
    const [next, ...future] = history.future;
    if (!next) return history;
    return { past: [...history.past, history.present], present: next, future, notice: { kind: 'redone' }, coalesceKey: null };
  }
  if (action.type === 'history/coalesce') {
    const { state, notice } = reduce(history.present, action.action);
    if (state === history.present) return history;
    if (history.coalesceKey === action.key) return { ...history, present: state, future: [], notice };
    return { past: [...history.past, history.present].slice(-HISTORY_LIMIT), present: state, future: [], notice, coalesceKey: action.key };
  }

  const { state, notice } = reduce(history.present, action);
  if (state === history.present) return history;
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: state,
    future: [],
    notice,
    coalesceKey: null,
  };
}
