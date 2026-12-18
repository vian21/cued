import { describe, expect, it } from 'vitest';
import { pickerAccept } from './files';

const safari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36';
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

describe('pickerAccept', () => {
  it('drops an extension-only filter in Safari so custom extensions can be chosen', () => {
    expect(pickerAccept('.cued', safari, false)).toBe('');
    expect(pickerAccept('.cued', iphone, false)).toBe('');
    expect(pickerAccept('.cued', safari, true)).toBe('');
  });

  it('keeps the filter for MIME types and other browsers', () => {
    expect(pickerAccept('audio/*,.wav,.mp3', safari, false)).toBe('audio/*,.wav,.mp3');
    expect(pickerAccept('.cued', chrome, false)).toBe('.cued');
  });
});
