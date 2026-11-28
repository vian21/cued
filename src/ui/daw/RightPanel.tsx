/** Right panel with two tabs: the Arrangement list and the Browser. */
import { ArrangementList } from './ArrangementList';
import { BrowserTree } from './BrowserTree';
import type { PanelTab } from './view';
import { useWorkspace } from './workspace';

const TABS: Array<{ id: PanelTab; label: string }> = [
  { id: 'arrangement', label: 'Arrangement' },
  { id: 'browser', label: 'Browser' },
];

export function RightPanel() {
  const { view, setView } = useWorkspace();
  return (
    <aside className="right-panel">
      <div className="panel-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={view.panelTab === t.id}
            className={`panel-tab${view.panelTab === t.id ? ' on' : ''}`}
            onClick={() => setView({ type: 'set', patch: { panelTab: t.id } })}
          >
            {t.label}
          </button>
        ))}
      </div>
      {view.panelTab === 'arrangement' ? <ArrangementList /> : <BrowserTree />}
    </aside>
  );
}
