import { createHash } from 'node:crypto';

// public/ files are copied as they are, so they are listed by hand
const STATIC = ['icon.svg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'];

// Writes sw.js with the exact files of this build, so the app opens offline.
function serviceWorker() {
  return {
    name: 'posecraft-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const built = Object.keys(bundle).filter(f => !f.endsWith('.woff') && f !== 'index.html');
      const files = ['./', ...built.map(f => './' + f), ...STATIC.map(f => './' + f)];
      const html = String(bundle['index.html']?.source ?? '');
      const version = createHash('sha256').update(files.join() + html).digest('hex').slice(0, 10);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `const CACHE = 'posecraft-${version}';
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))));
// other apps can share this origin, so only our own old caches are removed
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys =>
  Promise.all(keys.filter(k => k.startsWith('posecraft-') && k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit || fetch(e.request)));
});
`,
      });
    },
  };
}

export default { base: './', plugins: [serviceWorker()] };
