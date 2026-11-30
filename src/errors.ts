/**
 * Errors the user sees, thrown by the adapters (storage, audio, export). The
 * message is the English text, for logs; the UI shows `code` in the user's
 * language (src/i18n/text.ts). Other errors (from the browser) show their own message.
 */
export type ErrorCode = 'notCued' | 'newerVersion' | 'damaged' | 'cannotDecode' | 'tooLongForWav' | 'storageOpen' | 'storageFailed' | 'storageAborted';

export class CuedError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    /** Values for the message, e.g. the damaged file's name. */
    readonly values: Readonly<Record<string, string>> = {},
  ) {
    super(message);
    this.name = 'CuedError';
  }
}
