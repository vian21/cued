/** App shell: the start screen, then the main window for the open Set. */
import { useState } from 'react';
import type { SetDoc } from '../domain/set';
import { pruneAudio, saveSet } from '../storage/db';
import { ensureAudio } from './audioLibrary';
import { DawWindow } from './daw/DawWindow';
import { DialogProvider } from './Dialog';
import { StartScreen } from './StartScreen';
import { ProjectProvider } from './store';
import { Toast } from './Toast';

export function App() {
  const [open, setOpen] = useState<SetDoc | null>(null);

  const openSet = async (doc: SetDoc, isNew: boolean) => {
    if (isNew) await saveSet(doc);
    else void pruneAudio(doc);
    for (const { song } of Object.values(doc.songs)) void ensureAudio(song);
    setOpen(doc);
  };

  return (
    <DialogProvider>
      {open ? (
        // key: a fresh history, view, and transport per Set.
        <ProjectProvider key={open.id} initial={open}>
          <DawWindow onClose={() => setOpen(null)} />
          <Toast />
        </ProjectProvider>
      ) : (
        <StartScreen onOpen={(doc, isNew) => void openSet(doc, isNew)} />
      )}
    </DialogProvider>
  );
}
