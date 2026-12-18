/**
 * Start screen, like Logic's project chooser: name a new Set, reopen a recent
 * one, open a .cued file (as a new Set), or open the demo. A new Set starts empty; recordings are added in the
 * main window (Insert Audio File, or drop files on the Audio Track).
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { idFactory } from '../domain/project';
import { type SetDoc, createSet } from '../domain/set';
import { locale } from '../i18n';
import { errorText, trackNames } from '../i18n/text';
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
  const { t } = useTranslation();

  const refresh = () =>
    listSets().then(
      (sets) => setRecent(sets),
      (e: unknown) => {
        setRecent([]);
        setError(t('start.cannotRead', { error: errorText(e) }));
      },
    );
  useEffect(() => void refresh(), []);

  const attempt = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const create = () => onOpen(createSet(newId(), name || t('start.untitledSet'), idFactory(newId()), trackNames()), true);
  const open = (id: string) =>
    void attempt(t('start.opening'), async () => {
      const doc = await loadSet(id);
      if (!doc) throw new Error(t('start.noLongerSaved'));
      onOpen(doc, false);
    });
  const openFile = async () => {
    // No accept filter: Safari hides .cued files when accept lists only an extension.
    const [file] = await pickFiles({ multiple: false });
    if (file) onOpenFile(file);
  };
  const demo = () => void attempt(t('start.buildingDemo'), async () => onOpen(await createDemoSet(), true));

  const rename = async (s: SetSummary) => {
    const values = await dialog.prompt({ title: t('start.renameSet'), fields: [{ key: 'title', label: t('common.name'), kind: 'text', value: s.title }], submitLabel: t('common.rename') });
    const doc = values && (await loadSet(s.id));
    if (!doc || !values) return;
    await saveSet({ ...doc, title: values['title']!.trim() || doc.title });
    await refresh();
  };
  const remove = async (s: SetSummary) => {
    const ok = await dialog.prompt({ title: t('start.deleteTitle', { name: s.title }), message: t('start.deleteMessage'), fields: [], submitLabel: t('command.delete') });
    if (!ok) return;
    await deleteSet(s.id);
    await refresh();
  };

  return (
    <div className="chooser-backdrop">
      <div className="chooser" role="dialog" aria-label={t('start.chooseSet')}>
        <aside>
          <h1>Cued</h1>
          <button className="browser-item active">
            <Icon.plus /> <span className="grow">{t('start.newSet')}</span>
          </button>
          <button className="browser-item" onClick={demo} disabled={!!busy}>
            <Icon.wave /> <span className="grow">{t('start.demoSet')}</span>
          </button>
          <button className="browser-item" onClick={() => void openFile()} disabled={!!busy}>
            <Icon.folder /> <span className="grow">{t('start.openFile')}</span>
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
            <h2>{t('start.newSet')}</h2>
            <label className="sheet-row">
              <span>{t('common.name')}</span>
              <input autoFocus className="field-input" value={name} placeholder={t('start.untitledSet')} onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="actions">
              <button type="submit" className="btn default" disabled={!!busy}>
                {t('common.create')}
              </button>
            </div>
          </form>

          <div className="recent">
            <h3>{t('start.recent')}</h3>
            <div className="recent-list" role="listbox" aria-label={t('start.recentSets')}>
              {recent === null && <span className="muted">{t('common.loading')}</span>}
              {recent?.length === 0 && <span className="muted">{t('start.noSavedSets')}</span>}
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
                      { label: t('common.open'), onSelect: () => open(s.id) },
                      { label: t('start.rename'), onSelect: () => void rename(s) },
                      { kind: 'separator' },
                      { label: t('start.delete'), onSelect: () => void remove(s) },
                    ]);
                  }}
                >
                  <Icon.folder />
                  <span className="grow">{s.title}</span>
                  <span className="muted">{t('start.songs', { count: s.songCount })}</span>
                  <span className="muted when">{formatWhen(s.updatedAt)}</span>
                </button>
              ))}
            </div>
          </div>
          {error && <span className="error">{error}</span>}
          <div className="actions">
            {busy && <span className="muted">{busy}</span>}
            <button className="btn" disabled={!selected || !!busy} onClick={() => selected && open(selected)}>
              {t('common.open')}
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
  return d.toDateString() === today.toDateString() ? d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString(locale());
}
