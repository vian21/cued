/**
 * Serves a byte range of a cached response, the way a static server would.
 * Media elements (`new Audio(url)`) ask for ranges, and Safari needs a 206.
 * Only a single `bytes=` range is supported; anything else gets the full body.
 */
export async function rangeResponse(request: Request, response: Response): Promise<Response> {
  const header = request.headers.get('range');
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!match || (match[1] === '' && match[2] === '')) return response;
  const blob = await response.blob();
  const size = blob.size;
  let start: number;
  let end: number;
  if (match[1] === '') {
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Content-Length': String(end - start + 1),
    'Content-Range': `bytes ${start}-${end}/${size}`,
  });
  const type = response.headers.get('Content-Type');
  if (type) headers.set('Content-Type', type);
  return new Response(blob.slice(start, end + 1), { status: 206, headers });
}
