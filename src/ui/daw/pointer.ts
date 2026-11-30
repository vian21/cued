/** Pointer capture that never throws (an already-released pointer is not an error worth crashing on). */
export function capturePointer(el: Element | null, pointerId: number): void {
  try {
    el?.setPointerCapture(pointerId);
  } catch {
    /* pointer already gone */
  }
}

/**
 * Detects a double click from successive clicks. Needed where a row captures the
 * pointer, because the browser then sends `dblclick` to the row, not the item,
 * and PointerEvent.detail is always 0.
 */
export function createDoubleClick(intervalMs = 400) {
  let last = { id: '', at: 0 };
  return (id: string): boolean => {
    const now = performance.now();
    const isDouble = last.id === id && now - last.at < intervalMs;
    last = isDouble ? { id: '', at: 0 } : { id, at: now };
    return isDouble;
  };
}

/** Follows a pointer drag: `move` on every pointer move, then `up` once when the button is released. */
export function dragPointer(move: (e: PointerEvent) => void, up?: (e: PointerEvent) => void): void {
  const end = (e: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    up?.(e);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
}
