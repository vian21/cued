/** Tracks area menu bar: File, Edit, Track, Functions, View menus; tools; Snap; Catch; zoom. */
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
  const counts = new Set(Object.values(set.songs).map((d) => d.arrangement.defaultCountInBars));
  const defaultCountIn = counts.size === 1 ? [...counts][0] : null;
  const contentWidth = () => document.querySelector('.content')?.clientWidth ?? 1000;

  return (
    <div className="area-bar">
      <MenuTrigger
        label="File"
        entries={() => [
          { label: 'Insert Audio File…', shortcut: '⇧⌘I', onSelect: () => void cmd.insertAudio(cmd.insertIndexAt(ws.playheadBeat)) },
          { kind: 'separator' },
          {
            kind: 'submenu',
            label: 'Export Project as',
            entries: [
              { label: '.cued', onSelect: () => void cmd.exportCued() },
              { label: 'Ableton Live Set (.als)…', disabled: ws.set.order.length === 0, onSelect: () => void ws.exportAbleton() },
            ],
          },
          { label: 'Export All Tracks as Audio Files…', shortcut: '⇧⌘E', disabled: ws.set.order.length === 0, onSelect: () => void ws.exportStems() },
          { label: 'Bounce Set…', shortcut: '⌘B', disabled: ws.set.order.length === 0, onSelect: () => void ws.bounce() },
        ]}
      />
      <MenuTrigger
        label="Edit"
        entries={() => [
          { label: 'Undo', shortcut: '⌘Z', onSelect: cmd.undo },
          { label: 'Redo', shortcut: '⇧⌘Z', onSelect: cmd.redo },
          { kind: 'separator' },
          { label: 'Split Section at Playhead', shortcut: '⌘T', disabled: !cmd.canSplit(), onSelect: cmd.splitAtPlayhead },
          { label: 'Duplicate', shortcut: '⌘D', disabled: !cmd.canDuplicate(), onSelect: cmd.duplicateSelected },
          { label: 'Delete', shortcut: '⌫', disabled: !cmd.canDelete(), onSelect: cmd.deleteSelected },
          { kind: 'separator' },
          { label: 'Set Cycle to Selection', shortcut: '⌘U', disabled: view.selection?.kind !== 'item' && view.selection?.kind !== 'song', onSelect: cmd.cycleSelected },
        ]}
      />
      <MenuTrigger
        label="Track"
        entries={() => [
          { kind: 'submenu', label: 'New Track', entries: newTrackEntries(cmd) },
          { kind: 'separator' },
          { label: 'New Song…', shortcut: '⌥⌘N', onSelect: () => void cmd.newSong(cmd.insertIndexAt(ws.playheadBeat)) },
          { label: 'Insert Audio File…', shortcut: '⇧⌘I', onSelect: () => void cmd.insertAudio(cmd.insertIndexAt(ws.playheadBeat)) },
        ]}
      />
      <MenuTrigger
        label="Functions"
        entries={() => [
          {
            kind: 'submenu',
            label: 'Default Count-In (all Songs)',
            entries: ([0, 1, 2] as const).map((n) => ({
              label: n === 0 ? 'None' : `${n} bar${n > 1 ? 's' : ''}`,
              checked: defaultCountIn === n,
              onSelect: () => cmd.setDefaultCountIn(n),
            })),
          },
          { kind: 'separator' },
          { label: 'Tempo Change at Playhead…', onSelect: () => void cmd.editTempoAt(ws.playheadBeat) },
          { label: 'Time Signature at Playhead…', onSelect: () => void cmd.editSignatureAt(ws.playheadBeat) },
          { kind: 'separator' },
          {
            label: 'Reset Arrangement to Song Order',
            disabled: !ws.currentSong,
            onSelect: () => ws.currentSong && cmd.resetArrangement(ws.currentSong.songId),
          },
        ]}
      />
      <MenuTrigger
        label="View"
        entries={() => [
          { label: 'Global Tracks', shortcut: 'G', checked: view.showGlobalTracks, onSelect: () => setView({ type: 'toggle', key: 'showGlobalTracks' }) },
          { label: 'Arrangement List', shortcut: 'B', checked: view.showPanel && view.panelTab === 'arrangement', onSelect: () => setView({ type: 'set', patch: { showPanel: true, panelTab: 'arrangement' } }) },
          { label: 'Browser', checked: view.showPanel && view.panelTab === 'browser', onSelect: () => setView({ type: 'set', patch: { showPanel: true, panelTab: 'browser' } }) },
          { label: 'Catch Playhead', checked: view.catchPlayhead, onSelect: () => setView({ type: 'toggle', key: 'catchPlayhead' }) },
          { kind: 'separator' },
          { label: 'Zoom In', shortcut: '⌘→', onSelect: cmd.zoomIn },
          { label: 'Zoom Out', shortcut: '⌘←', onSelect: cmd.zoomOut },
          { label: 'Zoom to Fit', shortcut: 'Z', onSelect: () => cmd.zoomToFit(contentWidth()) },
        ]}
      />
      <span className="sep" />

      <div className="group tool-group" role="radiogroup" aria-label="Tool">
        <button className={`btn${view.tool === 'pointer' ? ' on' : ''}`} title="Pointer tool (T)" onClick={() => setView({ type: 'set', patch: { tool: 'pointer' } })}>
          <Icon.pointer />
        </button>
        <button className={`btn${view.tool === 'scissors' ? ' on' : ''}`} title="Scissors (T)" onClick={() => setView({ type: 'set', patch: { tool: 'scissors' } })}>
          <Icon.scissors />
        </button>
      </div>

      <label>
        Snap
        <select className="select" value={view.snap} onChange={(e) => setView({ type: 'set', patch: { snap: e.target.value as 'bar' | 'beat' } })}>
          <option value="bar">Bar</option>
          <option value="beat">Beat</option>
        </select>
      </label>

      <button className={`btn${view.catchPlayhead ? ' on blue' : ''}`} title="Catch Playhead" onClick={() => setView({ type: 'toggle', key: 'catchPlayhead' })} style={{ height: 22 }}>
        Catch
      </button>

      <span className="spacer" />
      <label title="Horizontal zoom">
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
