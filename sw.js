// App-Dateien: zuerst Netz, offline aus dem Speicher. vendor/ ändert sich nie: zuerst Speicher.
const APP = 'abspieler-app-15';
const VENDOR = 'abspieler-vendor-1'; // nur hochzählen, wenn sich eine Datei in vendor/ ändert (neue werden so nachgeladen)
const APP_DATEIEN = ['./', 'app.css', 'js/app.js', 'js/midi.js', 'js/player.js', 'js/store.js', 'js/yamaha.js', 'js/evs.js', 'js/akkorde.js', 'js/band.js', 'js/midiaus.js', 'js/midimonitor.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/logo-mstudio.png', 'favicon.ico'];
const VENDOR_DATEIEN = ['vendor/spessasynth.js', 'vendor/spessasynth_processor.min.js', 'vendor/GeneralUserGS.sf3', 'vendor/qrcode.js', 'vendor/jsqr.js'];

self.addEventListener('install', (e) => e.waitUntil((async () => {
  await (await caches.open(APP)).addAll(APP_DATEIEN);
  const v = await caches.open(VENDOR);
  for (const d of VENDOR_DATEIEN) if (!(await v.match(d))) await v.add(d);
  await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('abspieler-') && k !== APP && k !== VENDOR) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || /\/(band|anmelden)\.php$/.test(url.pathname) || url.pathname.includes('/aufnahmen/')) return; // Band-Vermittlung immer live, Aufnahmen (MP3) nicht auf dem Gerät ablegen
  if (url.pathname.includes('/vendor/')) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
    return;
  }
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && !r.redirected) { // umgeleitet = Anmeldeseite, nicht statt der Datei ablegen
      const kopie = r.clone(); e.waitUntil(caches.open(APP).then((c) => c.put(e.request, kopie))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
