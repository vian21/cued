/** App shell: the start screen, then the main window for the open Set. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SetDoc } from '../domain/set';
import { errorText } from '../i18n/text';
import { asNewSet, isCuedFile, unpackSet } from '../storage/cuedFile';
import { pruneAudio, saveSet, storeSet } from '../storage/db';
import { ensureAudio } from './audioLibrary';
import { DawWindow } from './daw/DawWindow';
import { savedViewOf } from './daw/view';
import { DialogProvider, useDialog } from './Dialog';
import { StartScreen } from './StartScreen';
import { ProjectProvider, newId } from './store';
import { Toast } from './Toast';

export function App() {
  return (
    <DialogProvider>
      <Shell />
    </DialogProvider>
  );
}

function Shell() {
  const [open, setOpen] = useState<SetDoc | null>(null);
  const [opening, setOpening] = useState(false);
  const { prompt } = useDialog();
  const { t } = useTranslation();

  const openSet = useCallback(async (doc: SetDoc, isNew: boolean) => {
    if (isNew) await saveSet(doc);
    else void pruneAudio(doc);
    for (const { song } of Object.values(doc.songs)) void ensureAudio(song);
    setOpen(doc);
  }, []);

  /** Opens a .cued file as a new Set, so it never replaces one already on this computer. */
  const openFile = useCallback(
    async (file: File) => {
      setOpening(true);
      try {
        const { doc, view, audio } = asNewSet(await unpackSet(file), newId);
        await storeSet(doc, view === null ? null : savedViewOf(view as object), audio);
        await openSet(doc, false);
      } catch (e) {
        await prompt({ title: t('start.openFailed'), message: errorText(e), fields: [], submitLabel: t('common.ok') });
      } finally {
        setOpening(false);
      }
    },
    [openSet, prompt, t],
  );
  useCuedFileDrop(opening ? null : openFile);

  return (
    <>
      {open ? (
        // key: a fresh history, view, and transport per Set.
        <ProjectProvider key={open.id} initial={open}>
          <DawWindow onClose={() => setOpen(null)} />
          <Toast />
        </ProjectProvider>
      ) : (
        <StartScreen onOpen={(doc, isNew) => void openSet(doc, isNew)} onOpenFile={(file) => void openFile(file)} />
      )}
      {opening && (
        <div className="importing" role="status">
          {t('start.opening')}
        </div>
      )}
    </>
  );
}

/**
 * A .cued file dropped anywhere in the window opens. Other files dropped
 * outside a drop target are ignored rather than opened by the browser, which
 * would leave the app.
 */
function useCuedFileDrop(onFile: ((file: File) => void) | null) {
  const latest = useRef(onFile);
  latest.current = onFile;
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const onDragOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const file = Array.from(e.dataTransfer?.files ?? []).find(isCuedFile);
      if (file) latest.current?.(file);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
}
