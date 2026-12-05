// Ask the server for every file, every time. GitHub Pages lets browsers
// reuse files for 10 minutes, and a `?v=` on the address only refreshes the
// page, not the modules it imports: after a deploy the Pixel ran the new
// page with old app.js, so a test heard the old sound under the new build.
// Revalidating is cheap (Pages answers 304 when nothing changed).
//
// Offline, or on a connection that stalls without failing (one bar, wifi
// that passes nothing), give up after a few seconds and use whatever the
// browser still has, so the app still opens. A worker stays installed on the
// phone even after this file changes, so it must never leave a blank screen.
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(fresh(req));
});

async function fresh(req) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), NETWORK_TIMEOUT_MS);
  try {
    // Pass the request itself, not its URL: a page load keeps its own
    // redirect handling, so a server redirect still works.
    return await fetch(req, { cache: 'no-cache', signal: stop.signal });
  } catch {
    return fetch(req, { cache: 'force-cache' });
  } finally {
    clearTimeout(timer); // headers arrived (or failed): don't cut the body off
  }
}
