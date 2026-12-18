// Fio service worker. Its only job is the Web Share Target: when someone shares a WhatsApp voice
// message to Fio (Android, installed app), the browser POSTs the file here. We park it in a
// cache and redirect to the app, which picks it up and deletes it. Nothing is sent to a server,
// and nothing else is cached, so new deploys are never held back by a stale copy.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'POST' || !url.pathname.endsWith('/share-target')) return;
  e.respondWith((async () => {
    const app = new URL('./', self.registration.scope);
    try {
      const form = await e.request.formData();
      const file = form.getAll('audio').find((f) => typeof f !== 'string');
      if (file) {
        const cache = await caches.open('fio-share');
        await cache.put('shared-file', new Response(file, {
          headers: { 'content-type': file.type || 'audio/ogg', 'x-file-name': encodeURIComponent(file.name || 'audio.opus') },
        }));
        app.searchParams.set('shared', '1');
      }
    } catch { /* fall through to the landing page */ }
    return Response.redirect(app.href, 303);
  })());
});
