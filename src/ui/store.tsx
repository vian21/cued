/**
 * Connects React to the domain reducer. Components read state with
 * useProject() and change it only by dispatching domain Actions.
 */
import { type ReactNode, createContext, useContext, useReducer } from 'react';
import { type History, type HistoryAction, historyReducer, initialHistory } from '../domain/history';

interface ProjectContextValue {
  history: History;
  dispatch: (action: HistoryAction) => void;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [history, dispatch] = useReducer(historyReducer, undefined, () => initialHistory());
  return <ProjectContext.Provider value={{ history, dispatch }}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const value = useContext(ProjectContext);
  if (!value) throw new Error('useProject must be used inside <ProjectProvider>');
  return value;
}

export const newId = (): string => crypto.randomUUID().slice(0, 8);
