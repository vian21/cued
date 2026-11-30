/** Right panel with two tabs: the Arrangement list and the Browser. */
import { useTranslation } from 'react-i18next';
import { ArrangementList } from './ArrangementList';
import { BrowserTree } from './BrowserTree';
import type { PanelTab } from './view';
import { useWorkspace } from './workspace';

const TABS = [
  { id: 'arrangement', label: 'browser.arrangement' },
  { id: 'browser', label: 'browser.browser' },
] as const satisfies ReadonlyArray<{ id: PanelTab; label: string }>;

export function RightPanel() {
  const { view, setView } = useWorkspace();
  const { t } = useTranslation();
  return (
    <aside className="right-panel">
      <div className="panel-tabs" role="tablist">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={view.panelTab === tab.id}
            className={`panel-tab${view.panelTab === tab.id ? ' on' : ''}`}
            onClick={() => setView({ type: 'set', patch: { panelTab: tab.id } })}
          >
            {t(tab.label)}
          </button>
        ))}
      </div>
      {view.panelTab === 'arrangement' ? <ArrangementList /> : <BrowserTree />}
    </aside>
  );
}
