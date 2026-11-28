/**
 * Logic-style sheets: a small modal form with Cancel and a default button.
 * `useDialog().prompt(...)` opens one from anywhere (menus, key commands) and
 * resolves with the entered values, or null when cancelled.
 */
import { type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Text after a field: fixed (a unit), or worked out from the values as they are typed. */
type Suffix = string | ((values: Record<string, string>) => string);

export type Field =
  | { key: string; label: string; kind: 'text'; value: string; placeholder?: string }
  | { key: string; label: string; kind: 'number'; value: number; min?: number; max?: number; step?: number; suffix?: Suffix }
  | { key: string; label: string; kind: 'select'; value: string; options: Array<{ value: string; label: string }>; suffix?: Suffix }
  /** A check box with its own text beside it; its value is "true" or "false". */
  | { key: string; label: string; kind: 'checkbox'; value: boolean; text: string }
  /** Read-only text worked out from the other fields as they are typed, e.g. a duration. Not part of the values. */
  | { key: string; label: string; kind: 'computed'; compute: (values: Record<string, string>) => string };

export interface PromptSpec {
  title: string;
  message?: string;
  fields: Field[];
  submitLabel?: string;
  /** Returns an error message to show, or null when the values are fine. */
  validate?: (values: Record<string, string>) => string | null;
  /** Adjusts other fields when one changes, e.g. a name that follows a type. Gets the new and the previous values. */
  update?: (next: Record<string, string>, prev: Record<string, string>) => Record<string, string>;
}

type Values = Record<string, string>;

interface Pending extends PromptSpec {
  resolve: (values: Values | null) => void;
}

const DialogContext = createContext<((spec: PromptSpec) => Promise<Values | null>) | null>(null);

export function DialogProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const prompt = useCallback((spec: PromptSpec) => new Promise<Values | null>((resolve) => setPending({ ...spec, resolve })), []);
  const close = (values: Values | null) => {
    pending?.resolve(values);
    setPending(null);
  };
  return (
    <DialogContext.Provider value={prompt}>
      {children}
      {pending && <Sheet spec={pending} onClose={close} />}
    </DialogContext.Provider>
  );
}

export function useDialog() {
  const prompt = useContext(DialogContext);
  if (!prompt) throw new Error('useDialog must be used inside <DialogProvider>');
  return { prompt };
}

function Sheet({ spec, onClose }: { spec: PromptSpec; onClose: (values: Values | null) => void }) {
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
        className="sheet"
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
        <div className="sheet-fields">
          {spec.fields.map((f, i) => (
            <label key={f.key} className="sheet-row">
              <span>{f.label}</span>
              {f.kind === 'computed' ? (
                <output className="sheet-computed">{f.compute(values)}</output>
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
                <span className="sheet-input">
                  <select
                    ref={i === 0 ? (el) => void (first.current = el) : undefined}
                    className="select"
                    value={values[f.key]}
                    onChange={(e) => change(f.key, e.target.value)}
                  >
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <SuffixText suffix={f.suffix} values={values} />
                </span>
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
                  {f.kind === 'number' && <SuffixText suffix={f.suffix} values={values} />}
                </span>
              )}
            </label>
          ))}
        </div>
        {error && <p className="error">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={() => onClose(null)}>
            Cancel
          </button>
          <button type="submit" className="btn default">
            {spec.submitLabel ?? 'OK'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

function SuffixText({ suffix, values }: { suffix: Suffix | undefined; values: Values }) {
  const text = typeof suffix === 'function' ? suffix(values) : suffix;
  return text ? <span className="muted sheet-suffix">{text}</span> : null;
}
