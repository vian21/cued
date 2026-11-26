/** Undo/redo wrapper around the project reducer. */
import { type Action, type ProjectState, emptyProject, reduce } from './project';

export const HISTORY_LIMIT = 200;

export interface History {
  past: readonly ProjectState[];
  present: ProjectState;
  future: readonly ProjectState[];
  notice: string | null;
}

export type HistoryAction = Action | { type: 'history/undo' } | { type: 'history/redo' };

export const initialHistory = (present: ProjectState = emptyProject()): History => ({
  past: [],
  present,
  future: [],
  notice: null,
});

export function historyReducer(history: History, action: HistoryAction): History {
  if (action.type === 'history/undo') {
    const prev = history.past[history.past.length - 1];
    if (!prev) return history;
    return { past: history.past.slice(0, -1), present: prev, future: [history.present, ...history.future], notice: 'Undone' };
  }
  if (action.type === 'history/redo') {
    const [next, ...future] = history.future;
    if (!next) return history;
    return { past: [...history.past, history.present], present: next, future, notice: 'Redone' };
  }

  const { state, notice } = reduce(history.present, action);
  if (state === history.present) return history;
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: state,
    future: [],
    notice,
  };
}
