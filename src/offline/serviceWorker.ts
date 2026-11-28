/**
 * Cued's service worker: the app opens and plays offline after one visit.
 *
 * Built by scripts/serviceWorkerPlugin.ts into `sw.js` at the root of the build,
 * which prepends `CUED_OFFLINE` (the files of this build and a revision per
 * sample). Only production builds have it; `npm run dev` never registers one.
 *
 * - App shell (index.html, hashed JS/CSS): precached on install in a cache per
 *   build, served cache-first. A new deploy changes `sw.js`, so the browser
 *   installs the new worker, which takes over at once and drops the old cache;
 *   the open page keeps running and the next load is the new version.
 * - Samples: the whole pack is cached in the background after install (so a
 *   venue can switch keys, click sounds, or cues offline), and any sample is
 *   cached when first used. Each entry carries its revision, so a new pack only
 *   re-downloads the files that changed.
 */
import { rangeResponse } from './range';

declare const self: ServiceWorkerGlobalScope;
declare const CUED_OFFLINE: {
  /** Changes whenever any shell file changes. */
  version: string;
  /** Shell files, relative to the scope (index.html first). */
  shell: string[];
  /** Sample path relative to the scope → content revision. */
  samples: Record<string, string>;
};

const SHELL_CACHE = `cued-shell-${CUED_OFFLINE.version}`;
const SAMPLES_CACHE = 'cued-samples';
const REVISION = 'X-Cued-Revision';
const MANIFEST = 'samples/manifest.json';
const FILL_CONCURRENCY = 4;

const scope = () => self.registration.scope;
const absolute = (path: string) => new URL(path, scope()).href;
/** The path of `url` relative to the scope, or null outside it. */
function scopedPath(url: string): string | null {
  const base = scope();
  if (!url.startsWith(base)) return null;
  return decodeURI(url.slice(base.length).split(/[?#]/)[0] ?? '');
}

const shellUrls = new Set(CUED_OFFLINE.shell.map(absolute));
const indexUrl = absolute('index.html');

/** Fetches a sample past the HTTP cache and stores it with its revision. */
async function storeSample(cache: Cache, path: string): Promise<Response> {
  const response = await fetch(absolute(path), { cache: 'no-cache' });
  if (!response.ok) return response;
  const headers = new Headers(response.headers);
  headers.set(REVISION, CUED_OFFLINE.samples[path] ?? '');
  const body = await response.blob();
  await cache.put(absolute(path), new Response(body, { status: response.status, statusText: response.statusText, headers }));
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

const isCurrent = (path: string, cached: Response | undefined): cached is Response =>
  !!cached && cached.headers.get(REVISION) === CUED_OFFLINE.samples[path];

let filling: Promise<void> | null = null;

/** Caches every sample not cached yet. Safe to stop at any point; the next load resumes it. */
function fillSamples(): Promise<void> {
  filling ??= (async () => {
    const cache = await caches.open(SAMPLES_CACHE);
    const missing: string[] = [];
    for (const path of Object.keys(CUED_OFFLINE.samples)) {
      if (!isCurrent(path, await cache.match(absolute(path)))) missing.push(path);
    }
    const next = async (): Promise<void> => {
      const path = missing.shift();
      if (path === undefined) return;
      await storeSample(cache, path).catch(() => undefined);
      return next();
    };
    await Promise.all(Array.from({ length: FILL_CONCURRENCY }, next));
  })().finally(() => {
    filling = null;
  });
  return filling;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE);
      await shell.addAll(CUED_OFFLINE.shell.map((path) => new Request(absolute(path), { cache: 'reload' })));
      if (MANIFEST in CUED_OFFLINE.samples) await storeSample(await caches.open(SAMPLES_CACHE), MANIFEST);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('cued-shell-') && name !== SHELL_CACHE) await caches.delete(name);
      }
      const samples = await caches.open(SAMPLES_CACHE);
      for (const request of await samples.keys()) {
        const path = scopedPath(request.url);
        if (path === null || !isCurrent(path, await samples.match(request))) await samples.delete(request);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'cache-samples') event.waitUntil(fillSamples());
});

async function shellResponse(request: Request, url: string): Promise<Response> {
  const cached = await caches.match(url, { cacheName: SHELL_CACHE }) ?? (await caches.match(url));
  return cached ?? fetch(request);
}

async function sampleResponse(request: Request, path: string): Promise<Response> {
  const cache = await caches.open(SAMPLES_CACHE);
  const cached = await cache.match(absolute(path));
  if (isCurrent(path, cached)) return rangeResponse(request, cached);
  try {
    const fresh = await storeSample(cache, path);
    return fresh.ok ? rangeResponse(request, fresh) : (cached ? rangeResponse(request, cached) : fresh);
  } catch (error) {
    if (cached) return rangeResponse(request, cached);
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const path = scopedPath(request.url);
  if (path === null) return;
  if (request.mode === 'navigate') {
    if (!path.includes('.') || path === 'index.html') event.respondWith(shellResponse(request, indexUrl));
    return;
  }
  if (path in CUED_OFFLINE.samples) {
    event.respondWith(sampleResponse(request, path));
    return;
  }
  const url = request.url.split('#')[0]!;
  if (shellUrls.has(url)) event.respondWith(shellResponse(request, url));
});
