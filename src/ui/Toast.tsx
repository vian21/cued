/** Shows the reducer's notice (for example "Split Chorus · 2 arrangement items updated") with Undo. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Notice } from '../domain/project';
import { noticeText } from '../i18n/text';
import { useProject } from './store';

export function Toast() {
  const { history, dispatch } = useProject();
  const { t } = useTranslation();
  const [visible, setVisible] = useState<Notice | null>(null);

  useEffect(() => {
    if (!history.notice) return;
    setVisible(history.notice);
    const timer = setTimeout(() => setVisible(null), 4000);
    return () => clearTimeout(timer);
  }, [history]);

  if (!visible) return null;
  return (
    <div className="toast" role="status">
      {noticeText(visible)}
      {history.past.length > 0 && visible.kind !== 'undone' && <button onClick={() => dispatch({ type: 'history/undo' })}>{t('notice.undo')}</button>}
    </div>
  );
}
