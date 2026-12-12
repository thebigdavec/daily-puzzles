// Keep the shell atomic. Increment this version whenever a shell file changes.
const prefix = 'daily-puzzles-shell-' + self.registration.scope;
const version = prefix + '4';
const files = [
    './', 'library/', 'main.css?v=36', 'library.css?v=5', 'script.js?v=54',
    'library.js?v=15', 'library-games.js?v=7', 'reset-schedule.js?v=3',
    'suggestions.js', 'sharing.js?v=3', 'vendor/Sortable-1.15.0.min.js',
    'vendor/Manrope.ttf', 'favicon.svg', 'app.webmanifest', 'icons/daily-180.png',
    'icons/daily-192.png', 'icons/daily-512.png', 'icons/the-or-no-the.png'
].map(path => new URL(path, self.registration.scope).href);

self.addEventListener('install', event => {
    event.waitUntil(caches.open(version).then(cache =>
        cache.addAll(files.map(url => new Request(url, { cache: 'reload' })))
    ));
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        for (const key of await caches.keys()) {
            if (key.startsWith(prefix) && /^\d+$/.test(key.slice(prefix.length)) && key !== version) await caches.delete(key);
        }
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    if (event.request.mode === 'navigate') {
        url.search = '';
        url.hash = '';
        url.pathname = url.pathname.replace(/\/index\.html$/, '/');
    }
    // Only public shell files. Never cache review pages, API data or puzzle sites.
    if (!files.includes(url.href)) return;
    event.respondWith(caches.open(version).then(async cache =>
        await cache.match(url.href) || fetch(event.request)
    ));
});
