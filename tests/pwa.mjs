import assert from 'node:assert/strict';
import { chromium, devices, webkit } from 'playwright';

const previewUrl = process.env.PREVIEW_URL || 'http://localhost:4173/herramientas/saverail/';
const appUrl = new URL(previewUrl);
const basePath = appUrl.pathname.endsWith('/') ? appUrl.pathname : `${appUrl.pathname}/`;
const locales = [
  {
    tag: 'en-CA',
    language: 'en',
    description: 'See how much you can save on payday. Compare three scenarios and export your calendar.',
  },
  {
    tag: 'es-MX',
    language: 'es',
    description: 'Calcula cuánto apartar en tu próximo cobro. Compara tres escenarios y exporta tu calendario.',
  },
  {
    tag: 'fr-CA',
    language: 'fr',
    description: 'Voyez combien mettre de côté à chaque paie. Comparez trois scénarios et exportez votre calendrier.',
  },
];

function routeUrl(pathname) {
  return new URL(pathname, appUrl.origin).href;
}

function isLanguage(value, language) {
  return value.toLowerCase().split('-')[0] === language;
}

async function chooseLanguage(page, language) {
  const selector = page.locator('select[data-language]');
  await selector.waitFor();
  const options = await selector.locator('option').evaluateAll((items) => items.map((item) => item.value));
  const value = options.find((item) => isLanguage(item, language));
  assert.ok(value, `Language selector has no option for ${language}.`);
  await selector.selectOption(value);
  await page.waitForFunction((expected) => {
    const current = document.documentElement.lang.toLowerCase().split('-')[0];
    return current === expected;
  }, language);
  const selected = await selector.inputValue();
  assert.ok(isLanguage(selected, language), `Selector did not retain ${language}.`);
  const htmlLanguage = await page.locator('html').getAttribute('lang');
  assert.ok(htmlLanguage && isLanguage(htmlLanguage, language), `Document language did not change to ${language}.`);
}

async function checkManifestAndIcons(request, locale) {
  const response = await request.get(routeUrl(`${basePath}manifest.${locale.tag}.webmanifest`));
  assert.equal(response.status(), 200, `${locale.tag} manifest is served.`);
  const manifest = await response.json();
  assert.equal(manifest.name, 'SaveRail');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.lang, locale.tag);
  assert.equal(manifest.scope, basePath);
  assert.equal(manifest.id, basePath);
  assert.equal(manifest.start_url, basePath);
  assert.equal(manifest.description, locale.description);
  assert.equal(manifest.background_color, '#000000');
  assert.equal(manifest.theme_color, '#000000');
  for (const [size, purpose] of [['192x192', 'any'], ['512x512', 'any'], ['192x192', 'maskable'], ['512x512', 'maskable']]) {
    assert.ok(manifest.icons.some((icon) => icon.sizes === size && icon.purpose === purpose),
      `${locale.tag} manifest includes ${size} ${purpose} icon.`);
  }

  for (const icon of manifest.icons) {
    const iconResponse = await request.get(new URL(icon.src, routeUrl(basePath)).href);
    assert.equal(iconResponse.status(), 200, `${icon.src} is served.`);
    assert.match(iconResponse.headers()['content-type'] || '', /image\/png/i);
    const image = await iconResponse.body();
    const expectedSize = Number(icon.sizes.split('x')[0]);
    assert.deepEqual([...image.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${icon.src} is a PNG.`);
    assert.equal(image.readUInt32BE(16), expectedSize, `${icon.src} has the declared width.`);
    assert.equal(image.readUInt32BE(20), expectedSize, `${icon.src} has the declared height.`);
  }
  const appleIcon = await request.get(routeUrl(`${basePath}apple-touch-icon.png`));
  assert.equal(appleIcon.status(), 200, 'Apple touch icon is served.');
  assert.match(appleIcon.headers()['content-type'] || '', /image\/png/i);
  const appleImage = await appleIcon.body();
  assert.equal(appleImage.readUInt32BE(16), 180, 'Apple touch icon is 180 pixels wide.');
  assert.equal(appleImage.readUInt32BE(20), 180, 'Apple touch icon is 180 pixels high.');

  const svgIcon = await request.get(routeUrl(`${basePath}icon.svg`));
  assert.equal(svgIcon.status(), 200, 'Transparent vector icon is served.');
  assert.match(await svgIcon.text(), /<svg[^>]+fill="none"/);
}

async function verifyPrivacyAndScope(page) {
  const data = await page.evaluate(async (base) => {
    const cacheNames = await caches.keys();
    const entries = [];
    for (const cacheName of cacheNames) {
      const cache = await caches.open(cacheName);
      for (const request of await cache.keys()) entries.push({ cacheName, url: request.url });
    }
    return { cacheNames, entries, base, origin: location.origin };
  }, basePath);

  assert.ok(data.cacheNames.some((name) => name.startsWith('saverail-')), 'SaveRail has an app cache.');
  assert.ok(data.cacheNames.every((name) => /^saverail-[\da-f]{10}-[\da-f]{20}$/.test(name)),
    'Cache names are versioned for this SaveRail route.');
  assert.ok(data.entries.length > 0, 'Static app assets are cached.');
  for (const entry of data.entries) {
    const url = new URL(entry.url);
    assert.equal(url.origin, data.origin, 'Cache contains no cross-origin resources.');
    assert.ok(url.pathname.startsWith(data.base), `Cache remains within ${data.base}.`);
    assert.equal(url.search, '', 'Cache contains no parameterized requests or user data.');
    assert.match(url.pathname, /\.(?:avif|css|gif|html|ico|jpe?g|js|json|mjs|otf|png|svg|ttf|webmanifest|webp|woff2?)$/i,
      'Cache contains only static build assets.');
    assert.doesNotMatch(url.pathname, /(?:^|\/)(?:api|account|accounts|transaction|transactions|profile|profiles)(?:\/|$)/i,
      'Cache contains only static app assets.');
  }
}

async function runDevice(browser, deviceName) {
  const context = await browser.newContext({ ...devices[deviceName] });
  try {
    const page = await context.newPage();
    await page.goto(previewUrl, { waitUntil: 'networkidle' });
    assert.equal(await page.locator('select[data-language]').count(), 1, 'Language selector exists.');

    const registrations = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return [];
      const registration = await navigator.serviceWorker.ready;
      return [{ scope: registration.scope, active: Boolean(registration.active) }];
    });
    assert.equal(registrations.length, 1, `${deviceName} supports service workers.`);
    assert.ok(registrations[0].active, `${deviceName} has an active service worker.`);
    assert.ok(registrations[0].scope.endsWith(basePath), 'Service worker scope ends at the SaveRail route.');
    await verifyPrivacyAndScope(page);

    for (const locale of locales) await checkManifestAndIcons(context.request, locale);

    const { year, december, january } = await page.evaluate(() => {
      const year = new Date().getFullYear();
      return {
        year,
        december: new Date(year, 11, 31, 23, 59).getTime(),
        january: new Date(year + 1, 0, 1, 0, 1).getTime(),
      };
    });
    const signature = page.locator('.sr-footer .sr-signature');
    await page.clock.setFixedTime(december);
    await context.setOffline(true);
    for (const locale of locales) {
      await chooseLanguage(page, locale.language);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('select[data-language]').waitFor();
      await page.waitForFunction((expected) => {
        return document.documentElement.lang.toLowerCase().split('-')[0] === expected;
      }, locale.language);
      const htmlLanguage = await page.locator('html').getAttribute('lang');
      assert.ok(htmlLanguage && isLanguage(htmlLanguage, locale.language),
        `Offline startup retains the ${locale.tag} language on ${deviceName}.`);
      const selectedLanguage = await page.locator('select[data-language]').inputValue();
      assert.ok(isLanguage(selectedLanguage, locale.language), `Offline selector retains ${locale.tag}.`);
      assert.equal(await signature.textContent(), `Made by Yediel Cojuc · Z3ld0 · ${year}`);
      const author = signature.getByRole('link', { name: 'Yediel Cojuc', exact: true });
      assert.equal(await author.getAttribute('href'), 'https://www.ycojuc.dev/');
    }
    await page.clock.setFixedTime(january);
    await page.reload({ waitUntil: 'domcontentloaded' });
    assert.equal(await signature.textContent(), `Made by Yediel Cojuc · Z3ld0 · ${year + 1}`,
      'The footer follows the local calendar on the next offline launch.');
  } finally {
    await context.close();
  }
}

const iosBrowser = await webkit.launch({ headless: true });
try {
  await runDevice(iosBrowser, 'iPhone 13');
} finally {
  await iosBrowser.close();
}

const androidBrowser = await chromium.launch({ headless: true });
try {
  await runDevice(androidBrowser, 'Pixel 5');
  console.log('PWA checks passed for WebKit iPhone and Chromium Pixel emulation, all locales, route-scoped cache, and offline startup.');
} finally {
  await androidBrowser.close();
}
