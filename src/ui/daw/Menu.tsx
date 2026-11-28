/**
 * macOS-style menus: a menu bar trigger, a right-click context menu, and nested
 * submenus. Closes on outside click, Escape, or after choosing an item.
 */
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';

export type MenuEntry =
  | { kind?: 'item'; label: string; shortcut?: string; checked?: boolean; disabled?: boolean; swatch?: string; onSelect: () => void }
  | { kind: 'submenu'; label: string; disabled?: boolean; entries: MenuEntry[] }
  | { kind: 'separator' }
  | { kind: 'heading'; label: string };

interface MenuProps {
  entries: MenuEntry[];
  x: number;
  y: number;
  onClose: () => void;
}

export function Menu({ entries, x, y, onClose }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const [openSub, setOpenSub] = useState<number | null>(null);

  // Keep the menu on screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.min(x, window.innerWidth - r.width - 6), y: Math.min(y, window.innerHeight - r.height - 6) });
  }, [x, y]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDown = (e: PointerEvent) => !(e.target as Element).closest('.menu') && onClose();
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [onClose]);

  return createPortal(
    <div className="menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {entries.map((entry, i) => {
        if (entry.kind === 'separator') return <div key={i} className="menu-sep" />;
        if (entry.kind === 'heading') return <div key={i} className="menu-heading">{entry.label}</div>;
        if (entry.kind === 'submenu') {
          return (
            <SubmenuItem key={i} entry={entry} open={openSub === i} onOpen={() => setOpenSub(i)} onClose={onClose} />
          );
        }
        return (
          <button
            key={i}
            role="menuitem"
            className="menu-item"
            disabled={entry.disabled}
            onPointerEnter={() => setOpenSub(null)}
            onClick={() => {
              onClose();
              entry.onSelect();
            }}
          >
            <span className="check">{entry.checked ? '✓' : ''}</span>
            {entry.swatch && <span className="swatch" style={{ background: entry.swatch }} />}
            <span className="label">{entry.label}</span>
            {entry.shortcut && <span className="shortcut">{entry.shortcut}</span>}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

function SubmenuItem({ entry, open, onOpen, onClose }: { entry: Extract<MenuEntry, { kind: 'submenu' }>; open: boolean; onOpen: () => void; onClose: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const rect = open ? ref.current?.getBoundingClientRect() : undefined;
  return (
    <>
      <button ref={ref} role="menuitem" className={`menu-item${open ? ' open' : ''}`} disabled={entry.disabled} onPointerEnter={onOpen} onClick={onOpen}>
        <span className="check" />
        <span className="label">{entry.label}</span>
        <span className="shortcut">▸</span>
      </button>
      {open && rect && <Menu entries={entry.entries} x={rect.right + 2} y={rect.top - 5} onClose={onClose} />}
    </>
  );
}

/** A menu bar title ("Edit ▾") that opens its menu below it. */
export function MenuTrigger({ label, entries }: { label: ReactNode; entries: () => MenuEntry[] }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const rect = open ? ref.current?.getBoundingClientRect() : undefined;
  return (
    <>
      <button ref={ref} className={`menu-trigger${open ? ' open' : ''}`} onPointerDown={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>
        {label}
        <span style={{ width: 10, display: 'inline-flex' }}>
          <Icon.chevron />
        </span>
      </button>
      {open && rect && <Menu entries={entries()} x={rect.left} y={rect.bottom + 3} onClose={() => setOpen(false)} />}
    </>
  );
}

/** State helper for right-click menus. */
export function useContextMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; entries: MenuEntry[] } | null>(null);
  const element = menu ? <Menu entries={menu.entries} x={menu.x} y={menu.y} onClose={() => setMenu(null)} /> : null;
  return { open: (e: { clientX: number; clientY: number }, entries: MenuEntry[]) => setMenu({ x: e.clientX, y: e.clientY, entries }), element };
}
