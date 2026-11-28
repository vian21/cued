import { describe, expect, it } from 'vitest';
import { rangeResponse } from './range';

const body = () => new Response('0123456789', { headers: { 'Content-Type': 'audio/wav' } });
const get = (range?: string) => new Request('https://example.test/a.wav', range ? { headers: { Range: range } } : {});

describe('rangeResponse', () => {
  it('returns the full response without a Range header', async () => {
    const res = await rangeResponse(get(), body());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('0123456789');
  });

  it('serves a closed range', async () => {
    const res = await rangeResponse(get('bytes=2-5'), body());
    expect(res.status).toBe(206);
    expect(res.headers.get('Content-Range')).toBe('bytes 2-5/10');
    expect(res.headers.get('Content-Length')).toBe('4');
    expect(res.headers.get('Content-Type')).toBe('audio/wav');
    expect(await res.text()).toBe('2345');
  });

  it('serves an open range to the end', async () => {
    const res = await rangeResponse(get('bytes=0-'), body());
    expect(res.status).toBe(206);
    expect(res.headers.get('Content-Range')).toBe('bytes 0-9/10');
    expect(await res.text()).toBe('0123456789');
  });

  it('serves a suffix range and clamps the end', async () => {
    expect(await (await rangeResponse(get('bytes=-3'), body())).text()).toBe('789');
    expect(await (await rangeResponse(get('bytes=8-100'), body())).text()).toBe('89');
  });

  it('rejects a range past the end', async () => {
    const res = await rangeResponse(get('bytes=10-'), body());
    expect(res.status).toBe(416);
    expect(res.headers.get('Content-Range')).toBe('bytes */10');
  });

  it('ignores multiple ranges', async () => {
    const res = await rangeResponse(get('bytes=0-1,4-5'), body());
    expect(res.status).toBe(200);
  });
});
