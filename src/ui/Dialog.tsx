/**
 * Logic-style sheets: a small modal form with Cancel and a default button.
 * `useDialog().prompt(...)` opens one from anywhere (menus, key commands) and
 * resolves with the entered values, or null when cancelled.
 */
import { type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { accentsText, nextAccent, parseAccents } from '../domain/meter';

export type Field =
  | { key: string; label: string; kind: 'text'; value: string; placeholder?: string }
  | { key: string; label: string; kind: 'number'; value: number; min?: number; max?: number; step?: number; suffix?: string }
  /** `wide` stretches the menu to the width of the text fields. */
  | { key: string; label: string; kind: 'select'; value: string; options: Array<{ value: string; label: string }>; wide?: boolean }
  /**
   * The pulses of a bar as dots, like the Quad Cortex metronome; clicking a dot
   * cycles plain, accented, silent. The value is accent text (meter.ts), and
   * `groupStarts` puts a gap before the pulses that start a group.
   */
  | { key: string; label: string; kind: 'accents'; value: string; groupStarts?: (values: Record<string, string>) => readonly number[] }
  /** A check box with its own text beside it; its value is "true" or "false". */
  | { key: string; label: string; kind: 'checkbox'; value: boolean; text: string }
  /** Read-only text worked out from the other fields as they are typed, e.g. a duration. Not part of the values. */
  | { key: string; label: string; kind: 'computed'; compute: (values: Record<string, string>) => string };

export interface PromptSpec {
  title: string;
  message?: string;
  /** Short values shown as a list under the title, e.g. problems before an export. */
  list?: readonly string[];
  fields: Field[];
  submitLabel?: string;
  /** A wider sheet, for fields with long values. */
  wide?: boolean;
  /** Returns an error message to show, or null when the values are fine. */
  validate?: (values: Record<string, string>) => string | null;
  /** Adjusts other fields when one changes, e.g. a name that follows a type. Gets the new and the previous values. */
  update?: (next: Record<string, string>, prev: Record<string, string>) => Record<string, string>;
}

type Values = Record<string, string>;

interface Pending extends PromptSpec {
  resolve: (values: Values | null) => void;
  id: number;
}

const DialogContext = createContext<((spec: PromptSpec) => Promise<Values | null>) | null>(null);

export function DialogProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  // Each sheet gets its own key, so a sheet opened straight after another starts from its own values.
  const opened = useRef(0);
  const prompt = useCallback((spec: PromptSpec) => new Promise<Values | null>((resolve) => setPending({ ...spec, resolve, id: ++opened.current })), []);
  const close = (values: Values | null) => {
    pending?.resolve(values);
    setPending(null);
  };
  return (
    <DialogContext.Provider value={prompt}>
      {children}
      {pending && <Sheet key={pending.id} spec={pending} onClose={close} />}
    </DialogContext.Provider>
  );
}

export function useDialog() {
  const prompt = useContext(DialogContext);
  if (!prompt) throw new Error('useDialog must be used inside <DialogProvider>');
  return { prompt };
}

function Sheet({ spec, onClose }: { spec: PromptSpec; onClose: (values: Values | null) => void }) {
  const { t } = useTranslation();
  const [values, setValues] = useState<Values>(() => Object.fromEntries(spec.fields.flatMap((f) => (f.kind === 'computed' ? [] : [[f.key, String(f.value)]]))));
  const [error, setError] = useState<string | null>(null);
  const change = (key: string, value: string) => {
    setError(null);
    const next = { ...values, [key]: value };
    setValues(spec.update ? spec.update(next, values) : next);
  };
  const first = useRef<HTMLInputElement | HTMLSelectElement | null>(null);

  useEffect(() => {
    first.current?.focus();
    if (first.current instanceof HTMLInputElement) first.current.select();
  }, []);

  const submit = () => {
    const problem = spec.validate?.(values) ?? null;
    if (problem) return setError(problem);
    onClose(values);
  };

  return createPortal(
    <div className="sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose(null)}>
      <form
        className={spec.wide ? 'sheet wide' : 'sheet'}
        role="dialog"
        aria-label={spec.title}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose(null);
        }}
      >
        <h2>{spec.title}</h2>
        {spec.message && <p className="muted">{spec.message}</p>}
        {spec.list && spec.list.length > 0 && (
          <ul className="sheet-list">
            {spec.list.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        )}
        <div className="sheet-fields">
          {spec.fields.map((f, i) => {
            // A label activates its first control when clicked; a row of beat dots must not.
            const Row = f.kind === 'accents' ? 'div' : 'label';
            return (
            <Row key={f.key} className="sheet-row">
              <span>{f.label}</span>
              {f.kind === 'computed' ? (
                <output className="sheet-computed">{f.compute(values)}</output>
              ) : f.kind === 'accents' ? (
                <AccentDots value={values[f.key] ?? ''} groupStarts={f.groupStarts?.(values)} onChange={(v) => change(f.key, v)} />
              ) : f.kind === 'checkbox' ? (
                <span className="sheet-check">
                  <input
                    type="checkbox"
                    checked={values[f.key] === 'true'}
                    onChange={(e) => change(f.key, String(e.target.checked))}
                  />
                  {f.text}
                </span>
              ) : f.kind === 'select' ? (
                <select
                  ref={i === 0 ? (el) => void (first.current = el) : undefined}
                  className={f.wide ? 'select wide' : 'select'}
                  value={values[f.key]}
                  onChange={(e) => change(f.key, e.target.value)}
                >
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="sheet-input">
                  <input
                    ref={i === 0 ? (el) => void (first.current = el) : undefined}
                    className="field-input"
                    type={f.kind}
                    value={values[f.key]}
                    placeholder={f.kind === 'text' ? f.placeholder : undefined}
                    min={f.kind === 'number' ? f.min : undefined}
                    max={f.kind === 'number' ? f.max : undefined}
                    step={f.kind === 'number' ? (f.step ?? 'any') : undefined}
                    // Sheet fields are never logins: keep browser and password-manager autofill out.
                    autoComplete="off"
                    data-1p-ignore=""
                    data-lpignore="true"
                    data-form-type="other"
                    onChange={(e) => change(f.key, e.target.value)}
                  />
                  {f.kind === 'number' && f.suffix && <span className="muted">{f.suffix}</span>}
                </span>
              )}
            </Row>
            );
          })}
        </div>
        {error && <p className="error">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={() => onClose(null)}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn default">
            {spec.submitLabel ?? t('common.ok')}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

/** One dot per pulse: white when accented, grey when plain, a ring when silent. */
function AccentDots({ value, groupStarts: starts, onChange }: { value: string; groupStarts?: readonly number[]; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  const accents = parseAccents(value);
  const groupStarts = new Set(starts);
  return (
    <span className="accent-dots" role="group" aria-label={t('sheet.accentDots')}>
      {accents.map((a, i) => (
        <button
          key={i}
          type="button"
          className={`accent-dot ${a}${i > 0 && groupStarts.has(i) ? ' group-start' : ''}`}
          aria-label={t('sheet.pulseState', { n: i + 1, state: t(a === 'strong' ? 'sheet.accentStrong' : a === 'off' ? 'sheet.accentOff' : 'sheet.accentNormal') })}
          title={t('sheet.pulse', { n: i + 1 })}
          onClick={() => onChange(accentsText(accents.map((x, j) => (j === i ? nextAccent(x) : x))))}
        />
      ))}
    </span>
  );
}
