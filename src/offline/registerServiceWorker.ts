/**
 * Registers the offline service worker (src/offline/serviceWorker.ts) in
 * production builds only, then asks it to cache the sample pack in the background.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
    void navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({ type: 'cache-samples' }));
  });
}
