/** Tracks area menu bar: File, Edit, Track, Functions, View menus; tools; Snap; Catch; zoom. */
import { useTranslation } from 'react-i18next';
import { LANGUAGES, LANGUAGE_NAMES, language, setLanguage, tip } from '../../i18n';
import { commands } from './commands';
import { Icon } from './icons';
import { MenuTrigger } from './Menu';
import { newTrackEntries } from './menus';
import { MAX_ZOOM, MIN_ZOOM } from './view';
import { useWorkspace } from './workspace';

export function AreaBar() {
  const ws = useWorkspace();
  const { view, setView, set } = ws;
  const cmd = commands(ws);
  const { t } = useTranslation();
  const counts = new Set(Object.values(set.songs).map((d) => d.arrangement.defaultCountInBars));
  const defaultCountIn = counts.size === 1 ? [...counts][0] : null;
  const contentWidth = () => document.querySelector('.content')?.clientWidth ?? 1000;

  return (
    <div className="area-bar">
      <MenuTrigger
        label={t('menu.file')}
        entries={() => [
          { label: t('command.insertAudioFile'), shortcut: '⇧⌘I', onSelect: () => void cmd.insertAudio(cmd.insertIndexAt(ws.playheadBeat)) },
          { kind: 'separator' },
          {
            kind: 'submenu',
            label: t('command.exportProjectAs'),
            entries: [
              { label: '.cued', onSelect: () => void cmd.exportCued() },
              { label: t('command.exportAbleton'), disabled: ws.set.order.length === 0, onSelect: () => void ws.exportAbleton() },
            ],
          },
          { label: t('command.exportAllTracks'), shortcut: '⇧⌘E', disabled: ws.set.order.length === 0, onSelect: () => void ws.exportStems() },
          { label: t('command.bounce'), shortcut: '⌘B', disabled: ws.set.order.length === 0, onSelect: () => void ws.bounce() },
        ]}
      />
      <MenuTrigger
        label={t('menu.edit')}
        entries={() => [
          { label: t('command.undo'), shortcut: '⌘Z', onSelect: cmd.undo },
          { label: t('command.redo'), shortcut: '⇧⌘Z', onSelect: cmd.redo },
          { kind: 'separator' },
          { label: t('command.splitSectionAtPlayhead'), shortcut: '⌘T', disabled: !cmd.canSplit(), onSelect: cmd.splitAtPlayhead },
          { label: t('command.duplicate'), shortcut: '⌘D', disabled: !cmd.canDuplicate(), onSelect: cmd.duplicateSelected },
          { label: t('command.delete'), shortcut: '⌫', disabled: !cmd.canDelete(), onSelect: cmd.deleteSelected },
          { kind: 'separator' },
          { label: t('command.setCycleToSelection'), shortcut: '⌘U', disabled: view.selection?.kind !== 'item' && view.selection?.kind !== 'song', onSelect: cmd.cycleSelected },
        ]}
      />
      <MenuTrigger
        label={t('menu.track')}
        entries={() => [
          { kind: 'submenu', label: t('command.newTrack'), entries: newTrackEntries(cmd) },
          { kind: 'separator' },
          { label: t('command.newSong'), shortcut: '⌥⌘N', onSelect: () => void cmd.newSong(cmd.insertIndexAt(ws.playheadBeat)) },
          { label: t('command.insertAudioFile'), shortcut: '⇧⌘I', onSelect: () => void cmd.insertAudio(cmd.insertIndexAt(ws.playheadBeat)) },
        ]}
      />
      <MenuTrigger
        label={t('menu.functions')}
        entries={() => [
          {
            kind: 'submenu',
            label: t('command.defaultCountInAll'),
            entries: ([0, 1, 2] as const).map((n) => ({
              label: n === 0 ? t('countIn.none') : t('common.bars', { count: n }),
              checked: defaultCountIn === n,
              onSelect: () => cmd.setDefaultCountIn(n),
            })),
          },
          { kind: 'separator' },
          { label: t('command.tempoChangeAtPlayhead'), onSelect: () => void cmd.editTempoAt(ws.playheadBeat) },
          { label: t('command.timeSignatureAtPlayhead'), onSelect: () => void cmd.editSignatureAt(ws.playheadBeat) },
          { kind: 'separator' },
          {
            label: t('command.resetArrangement'),
            disabled: !ws.currentSong,
            onSelect: () => ws.currentSong && cmd.resetArrangement(ws.currentSong.songId),
          },
        ]}
      />
      <MenuTrigger
        label={t('menu.view')}
        entries={() => [
          { label: t('command.globalTracks'), shortcut: 'G', checked: view.showGlobalTracks, onSelect: () => setView({ type: 'toggle', key: 'showGlobalTracks' }) },
          { label: t('command.arrangementList'), shortcut: 'B', checked: view.showPanel && view.panelTab === 'arrangement', onSelect: () => setView({ type: 'set', patch: { showPanel: true, panelTab: 'arrangement' } }) },
          { label: t('command.browser'), checked: view.showPanel && view.panelTab === 'browser', onSelect: () => setView({ type: 'set', patch: { showPanel: true, panelTab: 'browser' } }) },
          { label: t('command.catchPlayhead'), checked: view.catchPlayhead, onSelect: () => setView({ type: 'toggle', key: 'catchPlayhead' }) },
          { kind: 'separator' },
          { label: t('command.zoomIn'), shortcut: '⌘→', onSelect: cmd.zoomIn },
          { label: t('command.zoomOut'), shortcut: '⌘←', onSelect: cmd.zoomOut },
          { label: t('command.zoomToFit'), shortcut: 'Z', onSelect: () => cmd.zoomToFit(contentWidth()) },
          { kind: 'separator' },
          {
            kind: 'submenu',
            label: t('command.language'),
            entries: LANGUAGES.map((lang) => ({ label: LANGUAGE_NAMES[lang], checked: language() === lang, onSelect: () => setLanguage(lang) })),
          },
        ]}
      />
      <span className="sep" />

      <div className="group tool-group" role="radiogroup" aria-label={t('tools.tool')}>
        <button className={`btn${view.tool === 'pointer' ? ' on' : ''}`} title={tip(t('tools.pointer'), 'T')} onClick={() => setView({ type: 'set', patch: { tool: 'pointer' } })}>
          <Icon.pointer />
        </button>
        <button className={`btn${view.tool === 'scissors' ? ' on' : ''}`} title={tip(t('tools.scissors'), 'T')} onClick={() => setView({ type: 'set', patch: { tool: 'scissors' } })}>
          <Icon.scissors />
        </button>
      </div>

      <label>
        {t('tools.snap')}
        <select className="select" value={view.snap} onChange={(e) => setView({ type: 'set', patch: { snap: e.target.value as 'bar' | 'beat' } })}>
          <option value="bar">{t('tools.bar')}</option>
          <option value="beat">{t('tools.beat')}</option>
        </select>
      </label>

      <button className={`btn${view.catchPlayhead ? ' on blue' : ''}`} title={t('command.catchPlayhead')} onClick={() => setView({ type: 'toggle', key: 'catchPlayhead' })} style={{ height: 22 }}>
        {t('tools.catch')}
      </button>

      <span className="spacer" />
      <label title={t('tools.horizontalZoom')}>
        <input
          className="zoom"
          type="range"
          min={Math.log(MIN_ZOOM)}
          max={Math.log(MAX_ZOOM)}
          step={0.01}
          value={Math.log(view.pxPerBeat)}
          onChange={(e) => setView({ type: 'set', patch: { pxPerBeat: Math.exp(Number(e.target.value)) } })}
        />
      </label>
    </div>
  );
}
