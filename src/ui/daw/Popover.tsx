/**
 * A panel anchored under a control, like Logic's control bar popovers. Closes
 * on outside click or Escape; stays on screen.
 */
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface PopoverProps {
  anchor: DOMRect;
  onClose: () => void;
  children: ReactNode;
  label: string;
}

export function Popover({ anchor, onClose, children, label }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(anchor.left);

  useLayoutEffect(() => {
    const width = ref.current?.offsetWidth ?? 280;
    setLeft(Math.max(6, Math.min(anchor.left, window.innerWidth - width - 6)));
  }, [anchor.left]);

  useEffect(() => {
    // Clicks inside menus opened from the popover do not close it.
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.menu') && onClose();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return createPortal(
    <div className="popover" role="dialog" aria-label={label} ref={ref} style={{ left, top: anchor.bottom + 6 }}>
      {children}
    </div>,
    document.body,
  );
}

/** A row of mutually exclusive buttons. */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  disabled,
  label,
}: {
  value: T | null;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} role="radio" aria-checked={o.value === value} className={o.value === value ? 'on' : ''} disabled={disabled} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
