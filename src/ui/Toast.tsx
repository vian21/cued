/** Shows the reducer's notice (for example "Split Chorus · 2 arrangement items updated") with Undo. */
import { useEffect, useState } from 'react';
import { useProject } from './store';

export function Toast() {
  const { history, dispatch } = useProject();
  const [visible, setVisible] = useState<string | null>(null);

  useEffect(() => {
    if (!history.notice) return;
    setVisible(history.notice);
    const t = setTimeout(() => setVisible(null), 4000);
    return () => clearTimeout(t);
  }, [history]);

  if (!visible) return null;
  return (
    <div className="toast" role="status">
      {visible}
      {history.past.length > 0 && visible !== 'Undone' && <button onClick={() => dispatch({ type: 'history/undo' })}>Undo</button>}
    </div>
  );
}
