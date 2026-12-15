import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { chromium, devices, webkit } from 'playwright'

const base = process.env.SAVERAIL_BASE || '/herramientas/saverail/'
const files = resolve('dist')
const mime = {
  '.html':'text/html', '.css':'text/css', '.js':'application/javascript',
  '.webmanifest':'application/manifest+json', '.svg':'image/svg+xml', '.png':'image/png', '.woff2':'font/woff2',
}
let revision
// Serve the compiled app with a version marker, without modifying the preview or dist.
const server = createServer(async (req,res) => {
  const url = new URL(req.url, 'http://localhost')
  const path = join(files, url.pathname.slice(base.length) || 'index.html')
  if (!url.pathname.startsWith(base) || !path.startsWith(files)) return res.writeHead(404).end()
  try {
    let data = await readFile(path)
    if (path.endsWith('sw.js')) data = data.toString().replace(/(saverail-[a-f\d]+-)[a-f\d]+/, (_, prefix) => prefix + revision)
    if (path.endsWith('index.html')) data = data.toString().replace('<body>', `<body data-build="${revision}">`)
    res.writeHead(200, {'Content-Type':mime[extname(path)], 'Cache-Control':'no-store'}).end(data)
  } catch { res.writeHead(404).end() }
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const url = `http://127.0.0.1:${server.address().port}${base}`
try {
  for (const [engine, profile, locale, reload] of [
    [chromium, 'Desktop Chrome','en-CA','Reload'],
    [chromium, 'Pixel 5','es-MX','Recargar'],
    [webkit, 'iPhone 13','fr-CA','Recharger'],
  ]) {
    const browser = await engine.launch()
    try {
      revision = 'a'
      const context = await browser.newContext({...devices[profile],locale})
      const page = await context.newPage()
      page.on('pageerror',err => console.error(err.message))
      await page.goto(url)
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
      const amount = page.locator('[data-testid=amount]')
      const demo = await amount.innerText()
      await page.locator('[data-action=plan]').click()
      await page.locator('input[name=income]').fill('35231')
      await page.locator('dialog [type=submit]').click()
      const initial = await amount.innerText()
      assert.notEqual(initial,demo)
      assert.equal(await page.locator('[data-reload]').count(),0)
      revision = 'b'
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      const button = page.locator('[data-reload]')
      await button.waitFor()
      assert.equal(await button.textContent(),reload)
      assert.equal(await page.locator('body').getAttribute('data-build'),'a')
      assert.ok(await page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting))
      await button.click()
      await page.locator('body[data-build=b] [data-testid=amount]').waitFor()
      assert.equal(await amount.innerText(),initial)
      assert.equal(await page.locator('html').getAttribute('lang'),locale)
      assert.equal(await button.count(),0)
      await page.locator('[data-action=plan]').click()
      assert.equal(await page.locator('input[name=income]').inputValue(),'35231')
      assert.equal(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage,history.state]).includes('35231')),false)
      await page.reload()
      await page.locator('[data-action=plan]').click()
      assert.equal(await page.locator('input[name=income]').inputValue(),'30000')
      console.log(profile,locale,'A → B, localized prompt, one-time in-memory handoff, ordinary reload clears amounts')
    } finally { await browser.close() }
  }
} finally { server.close() }
