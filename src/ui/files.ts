/** The system file picker and downloads. */

/**
 * Safari's open panel hides files whose extension has no registered MIME type,
 * such as `.cued`, when `accept` lists only extensions. Those pickers get no
 * filter there and the chosen file is checked by name instead.
 */
export function pickerAccept(accept: string, userAgent: string, touchMac: boolean): string {
  const parts = accept.split(',').map((part) => part.trim()).filter(Boolean);
  const extensionsOnly = parts.length > 0 && parts.every((part) => part.startsWith('.'));
  if (!extensionsOnly) return accept;
  const ios = /iP(hone|ad|od)/.test(userAgent) || touchMac;
  const safari = ios || (/AppleWebKit/.test(userAgent) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android/.test(userAgent));
  return safari ? '' : accept;
}

/** Opens the system file picker and resolves with the chosen files (none when cancelled). */
export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = pickerAccept(
      accept,
      navigator.userAgent,
      navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1,
    );
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

/** Saves a Blob as a download named `name`. */
export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
