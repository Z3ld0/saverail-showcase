import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = path.join(projectRoot, 'dist');
const sessionWorkerPath = path.join(projectRoot, 'scripts', 'session-worker.js');
const sessionWorkerSource = await readFile(sessionWorkerPath, 'utf8');
const pwaScriptSource = await readFile(fileURLToPath(import.meta.url));
const base = process.env.SAVERAIL_BASE || '/herramientas/saverail/';

if (!base.startsWith('/') || !base.endsWith('/') || base.includes('?') || base.includes('#') || base.includes('..')) {
  throw new Error('SAVERAIL_BASE must be a route beginning and ending with /, such as /herramientas/saverail/.');
}

const localeDetails = {
  'en-CA': { description: 'See how much you can save on payday. Compare three scenarios and export your calendar.' },
  'es-MX': { description: 'Calcula cuánto apartar en tu próximo cobro. Compara tres escenarios y exporta tu calendario.' },
  'fr-CA': { description: 'Voyez combien mettre de côté à chaque paie. Comparez trois scénarios et exportez votre calendrier.' },
};

const icons = [
  { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: 'icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
  { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];

await readFile(path.join(distRoot, 'index.html'));

for (const [lang, { description }] of Object.entries(localeDetails)) {
  const manifest = {
    id: base,
    scope: base,
    start_url: base,
    display: 'standalone',
    name: 'SaveRail',
    short_name: 'SaveRail',
    description,
    lang,
    dir: 'ltr',
    background_color: '#000000',
    theme_color: '#000000',
    icons,
  };
  await writeFile(path.join(distRoot, `manifest.${lang}.webmanifest`), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

const staticExtensions = new Set([
  '.avif', '.css', '.gif', '.ico', '.jpeg', '.jpg', '.js', '.json', '.mjs', '.otf', '.png', '.svg', '.ttf',
  '.webmanifest', '.webp', '.woff', '.woff2', '.html',
]);

async function listStaticFiles(directory, relative = '') {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const childRelative = path.posix.join(relative, entry.name);
    const childAbsolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      result.push(...await listStaticFiles(childAbsolute, childRelative));
    } else if (entry.isFile() && entry.name !== 'sw.js' && staticExtensions.has(path.extname(entry.name).toLowerCase())) {
      result.push(childRelative);
    }
  }
  return result;
}

const files = (await listStaticFiles(distRoot)).sort();
if (!files.includes('index.html')) throw new Error('The Vite build must include dist/index.html.');

const assetPaths = [];
const digest = createHash('sha256').update(base).update('\0');
digest.update('pwa-script\0').update(pwaScriptSource).update('\0session-worker\0').update(sessionWorkerSource).update('\0');
for (const relativePath of files) {
  const contents = await readFile(path.join(distRoot, relativePath));
  digest.update(relativePath).update('\0').update(contents).update('\0');
  const publicPath = relativePath.split(path.sep).join('/').split('/').map(encodeURIComponent).join('/');
  assetPaths.push(`${base}${publicPath}`);
}

const version = digest.digest('hex');
const routeKey = createHash('sha256').update(base).digest('hex').slice(0, 10);
const cacheName = `saverail-${routeKey}-${version.slice(0, 20)}`;
const worker = `/* SaveRail static cache, generated from this route's build contents. */
const BASE = ${JSON.stringify(base)};
const CACHE_NAME = ${JSON.stringify(cacheName)};
const CACHE_PREFIX = ${JSON.stringify(`saverail-${routeKey}-`)};
const ASSET_PATHS = new Set(${JSON.stringify(assetPaths, null, 2)});
const APP_SHELL = new URL('index.html', self.location.origin + BASE).href;
const APP_SHELL_PATH = new URL(APP_SHELL).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll([...ASSET_PATHS]);
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;

  if (request.mode === 'navigate' && (url.pathname === BASE || url.pathname === APP_SHELL_PATH)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const shell = await cache.match(APP_SHELL);
      const preferredLanguage = (url.searchParams.get('lang') || request.headers.get('Accept-Language') || self.navigator.language || 'en').toLowerCase();
      const offlineMessage = preferredLanguage.startsWith('es')
        ? 'SaveRail no está disponible sin conexión.'
        : preferredLanguage.startsWith('fr')
          ? 'SaveRail est indisponible hors connexion.'
          : 'SaveRail is unavailable offline.';
      return shell || new Response(offlineMessage, {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    })());
    return;
  }

  if (ASSET_PATHS.has(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cachedAsset = await cache.match(new URL(url.pathname, url.origin).href);
      return cachedAsset || fetch(request);
    })());
  }
});

${sessionWorkerSource}
`;

await writeFile(path.join(distRoot, 'sw.js'), worker, 'utf8');
console.log(`Generated 3 localized manifests and route-scoped service worker (${files.length} static assets, ${cacheName}).`);
