/**
 * Connects React to the domain reducer for the open Set. Components read state
 * with useProject() and change it only by dispatching domain Actions. Every
 * change is saved to local storage shortly after it happens.
 */
import { type ReactNode, createContext, useContext, useEffect, useReducer, useRef, useState } from 'react';
import { type History, type HistoryAction, historyReducer, initialHistory } from '../domain/history';
import type { SetDoc } from '../domain/set';
import { saveSet } from '../storage/db';

export type SaveStatus = 'saved' | 'saving' | 'failed';

interface ProjectContextValue {
  history: History;
  dispatch: (action: HistoryAction) => void;
  saveStatus: SaveStatus;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);
const SAVE_DELAY_MS = 400;

export function ProjectProvider({ initial, children }: { initial: SetDoc; children: ReactNode }) {
  const [history, dispatch] = useReducer(historyReducer, initial, initialHistory);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const latest = useRef(history.present);
  const saved = useRef(history.present);
  latest.current = history.present;

  useEffect(() => {
    if (history.present === saved.current) return;
    setSaveStatus('saving');
    const doc = history.present;
    const timer = setTimeout(() => {
      saveSet(doc).then(
        () => {
          saved.current = doc;
          if (latest.current === doc) setSaveStatus('saved');
        },
        () => setSaveStatus('failed'),
      );
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [history.present]);

  // Closing the Set saves anything still pending.
  useEffect(
    () => () => {
      if (latest.current !== saved.current) void saveSet(latest.current);
    },
    [],
  );

  return <ProjectContext.Provider value={{ history, dispatch, saveStatus }}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const value = useContext(ProjectContext);
  if (!value) throw new Error('useProject must be used inside <ProjectProvider>');
  return value;
}

/**
 * A short random id. Uses getRandomValues, which (unlike randomUUID) also works
 * when the app is opened over plain http on the local network.
 */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
