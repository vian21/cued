/**
 * Start screen, like Logic's project chooser: name a new Set, reopen a recent
 * one, open a .cued file (as a new Set), or open the demo. A new Set starts empty; recordings are added in the
 * main window (Insert Audio File, or drop files on the Audio Track).
 */
import { useEffect, useState } from 'react';
import { idFactory } from '../domain/project';
import { type SetDoc, createSet } from '../domain/set';
import { CUED_EXTENSION } from '../storage/cuedFile';
import { type SetSummary, deleteSet, listSets, loadSet, saveSet } from '../storage/db';
import { Icon } from './daw/icons';
import { useContextMenu } from './daw/Menu';
import { useDialog } from './Dialog';
import { pickFiles } from './files';
import { createDemoSet } from './importAudio';
import { newId } from './store';

export function StartScreen({ onOpen, onOpenFile }: { onOpen: (doc: SetDoc, isNew: boolean) => void; onOpenFile: (file: File) => void }) {
  const [name, setName] = useState('');
  const [recent, setRecent] = useState<SetSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const menu = useContextMenu();
  const dialog = useDialog();

  const refresh = () =>
    listSets().then(
      (sets) => setRecent(sets),
      (e: unknown) => {
        setRecent([]);
        setError(`Saved Sets could not be read: ${e instanceof Error ? e.message : String(e)}`);
      },
    );
  useEffect(() => void refresh(), []);

  const attempt = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const create = () => onOpen(createSet(newId(), name || 'Untitled Set', idFactory(newId())), true);
  const open = (id: string) =>
    void attempt('Opening…', async () => {
      const doc = await loadSet(id);
      if (!doc) throw new Error('This Set is no longer saved on this computer.');
      onOpen(doc, false);
    });
  const openFile = async () => {
    const [file] = await pickFiles(CUED_EXTENSION, false);
    if (file) onOpenFile(file);
  };
  const demo = () => void attempt('Building the demo…', async () => onOpen(await createDemoSet(), true));

  const rename = async (s: SetSummary) => {
    const values = await dialog.prompt({ title: 'Rename Set', fields: [{ key: 'title', label: 'Name:', kind: 'text', value: s.title }], submitLabel: 'Rename' });
    const doc = values && (await loadSet(s.id));
    if (!doc || !values) return;
    await saveSet({ ...doc, title: values['title']!.trim() || doc.title });
    await refresh();
  };
  const remove = async (s: SetSummary) => {
    const ok = await dialog.prompt({ title: `Delete “${s.title}”?`, message: 'The Set and its recordings are removed from this computer. This cannot be undone.', fields: [], submitLabel: 'Delete' });
    if (!ok) return;
    await deleteSet(s.id);
    await refresh();
  };

  return (
    <div className="chooser-backdrop">
      <div className="chooser" role="dialog" aria-label="Choose a Set">
        <aside>
          <h1>Cued</h1>
          <button className="browser-item active">
            <Icon.plus /> <span className="grow">New Set</span>
          </button>
          <button className="browser-item" onClick={demo} disabled={!!busy}>
            <Icon.wave /> <span className="grow">Demo Set</span>
          </button>
          <button className="browser-item" onClick={() => void openFile()} disabled={!!busy}>
            <Icon.folder /> <span className="grow">Open…</span>
          </button>
        </aside>
        <main>
          <form
            className="new-set"
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <h2>New Set</h2>
            <label className="sheet-row">
              <span>Name:</span>
              <input autoFocus className="field-input" value={name} placeholder="Untitled Set" onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="actions">
              <button type="submit" className="btn default" disabled={!!busy}>
                Create
              </button>
            </div>
          </form>

          <div className="recent">
            <h3>Recent</h3>
            <div className="recent-list" role="listbox" aria-label="Recent Sets">
              {recent === null && <span className="muted">Loading…</span>}
              {recent?.length === 0 && <span className="muted">No saved Sets</span>}
              {recent?.map((s) => (
                <button
                  key={s.id}
                  role="option"
                  aria-selected={selected === s.id}
                  className={`recent-item${selected === s.id ? ' active' : ''}`}
                  onClick={() => setSelected(s.id)}
                  onDoubleClick={() => open(s.id)}
                  onKeyDown={(e) => e.key === 'Enter' && open(s.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setSelected(s.id);
                    menu.open(e, [
                      { label: 'Open', onSelect: () => open(s.id) },
                      { label: 'Rename…', onSelect: () => void rename(s) },
                      { kind: 'separator' },
                      { label: 'Delete…', onSelect: () => void remove(s) },
                    ]);
                  }}
                >
                  <Icon.folder />
                  <span className="grow">{s.title}</span>
                  <span className="muted">{s.songCount === 1 ? '1 Song' : `${s.songCount} Songs`}</span>
                  <span className="muted when">{formatWhen(s.updatedAt)}</span>
                </button>
              ))}
            </div>
          </div>
          {error && <span className="error">{error}</span>}
          <div className="actions">
            {busy && <span className="muted">{busy}</span>}
            <button className="btn" disabled={!selected || !!busy} onClick={() => selected && open(selected)}>
              Open
            </button>
          </div>
        </main>
      </div>
      {menu.element}
    </div>
  );
}

function formatWhen(ms: number): string {
  const d = new Date(ms);
  const today = new Date();
  return d.toDateString() === today.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString();
}
