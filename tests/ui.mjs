import { chromium, devices, webkit } from 'playwright'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import axe from 'axe-core'

const url = process.env.PREVIEW_URL || 'http://localhost:4173/herramientas/saverail/'
const output = 'output/playwright'
await mkdir(output, {recursive:true})
const langs = ['en-CA','es-MX','fr-CA']
const labels = ['Savings by payday','Ahorro por día de cobro','Épargne à chaque paie']
const errors = []
const findings = []
const browser = await chromium.launch()
const normalize = text => text.replace(/\s/g,'')
const action = (p, name) => p.locator(`[data-action="${name}"]`).first().click()
const input = (p, key) => p.locator(`[name="${key}"]`)
async function submit(p) { await p.locator('dialog [type=submit]').click() }
async function close(p) { await p.keyboard.press('Escape') }
async function locale(p,code) {
  await p.locator('select[data-language]').selectOption(code)
  assert.equal(await p.locator('html').getAttribute('lang'),code)
  assert.equal(await p.title(),'SaveRail · ' + labels[langs.indexOf(code)])
  assert.ok((await p.locator('link[rel=manifest]').getAttribute('href')).endsWith(code+'.webmanifest'))
}
async function checkView(p, note) {
  const overflow = await p.evaluate(() => {
    const el = document.querySelector('dialog[open]') || document.documentElement
    return el.scrollWidth > el.clientWidth || [...document.querySelectorAll('[data-testid=amount] > span,.sr-scenario-amount > span,.sr-goal-tab-copy small')].some(n => n.scrollWidth > n.clientWidth + 1)
  })
  if (overflow) findings.push(note + ' overflow or clipped amount')
}
async function audit(p, name) {
  const violations = await p.evaluate(async () => (await window.axe.run()).violations.map(v => [v.id, v.nodes.map(n=>n.target.join(' '))]))
  if (violations.length) findings.push([name,violations])
}
function inspect(page) {
  page.on('pageerror', err => errors.push(err.message))
  page.on('request', req => {
    if (!req.url().startsWith(url) && !req.url().startsWith('blob:') && !req.url().startsWith('data:')) errors.push(req.url())
    if (req.method() !== 'GET') errors.push(req.method())
  })
}

try {
  const page = await browser.newPage({locale:'de-DE',viewport:{width:1440,height:940},reducedMotion:'reduce'})
  inspect(page)
  await page.goto(url,{waitUntil:'networkidle'})
  assert.equal(await page.locator('html').getAttribute('lang'),'en-CA')
  const hero = page.locator('[data-testid=amount]')
  await action(page,'plan')
  await input(page,'income').fill('1,00')
  await submit(page)
  assert.equal(await page.locator('[aria-invalid=true]').getAttribute('name'),'income')
  await input(page,'income').fill('31,000')
  await input(page,'frequency').selectOption('monthly')
  await input(page,'day1').selectOption('31')
  await submit(page)
  assert.equal(normalize(await hero.innerText()).match(/5,400\.00/)?.[0],'5,400.00')
  let before = await hero.innerText()
  await action(page,'currency')
  assert.deepEqual(await page.locator('[data-code]').allTextContents(),['CAD','USD','MXN','EUR'])
  assert.equal(await page.locator('[data-currency]').count(),155)
  await page.locator('[data-currency=JPY]').click()
  await page.locator('[data-convert]').click()
  await submit(page)
  assert.equal(await page.locator('[aria-invalid=true]').getAttribute('name'),'rate')
  await close(page)
  assert.equal(await hero.innerText(),before)
  for (const [currency,places] of [['CAD',2],['USD',2],['MXN',2],['EUR',2],['JPY',0],['KWD',3]]) {
    if (!(await hero.innerText()).includes(currency)) {
      await action(page,'currency')
      await page.locator('input[type=search]').fill(currency)
      await page.locator(`[data-currency=${currency}]`).click()
      await page.locator('[data-convert]').click()
      await input(page,'rate').fill('1')
      await input(page,'rateDate').fill('2026-01-01')
      await submit(page)
      assert.equal(await page.locator('[aria-invalid=true]').getAttribute('name'),'source')
      await input(page,'source').fill('Test conversion')
      await submit(page)
    }
    for (const lang of langs) {
      await locale(page,lang)
      const expected = new Intl.NumberFormat(lang,{style:'currency',currency,currencyDisplay:'narrowSymbol',
        minimumFractionDigits:places,maximumFractionDigits:places}).format(5400)
      assert.equal(normalize(await hero.innerText()),normalize(expected+currency))
      await action(page,'plan')
      assert.equal(await input(page,'income').inputValue(),'31000')
      const suffix = places ? (lang === 'fr-CA' ? ',' : '.') + '0'.repeat(places) : ''
      await input(page,'income').fill((lang === 'fr-CA' ? '31 000' : '31,000') + suffix)
      await submit(page)
      assert.equal(normalize(await hero.innerText()),normalize(expected+currency))
      await checkView(page,lang+' '+currency)
    }
  }
  console.log('Single session, 6 currencies × 3 locales, localized input, cancelled conversion, source and rate validation')
  await action(page,'goals')
  await page.locator('[data-add-goal]').click()
  await page.locator('[name$="-name"]').last().fill('Essai privé')
  await page.locator('[name$="-target"]').last().fill('1250,125')
  await page.locator('.goal-editor').last().locator('button').first().click()
  await submit(page)
  assert.ok((await page.locator('main').innerText()).includes('Essai privé'))
  await page.locator('.sr-scenario-edit').nth(1).click()
  await input(page,'percent').fill('0')
  await submit(page)
  assert.match(await hero.innerText(),/0,000/)
  await page.locator('.sr-scenario-select').first().click()
  await action(page,'export')
  for (const ext of ['csv','ics']) {
    const [file] = await Promise.all([page.waitForEvent('download'),page.locator(`button[value="${ext}"]`).click()])
    const content = await readFile(await file.path(),'utf8')
    if (ext === 'ics') {
      assert.ok(content.includes('LANGUAGE=fr-CA'))
      assert.doesNotMatch(content,/KWD|Essai privé|2700\.000/)
    } else assert.match(content,/,KWD,2700\.000,/)
  }
  await close(page)
  const privacy = await page.evaluate(async () => ({
    keys:Object.keys(localStorage),session:Object.keys(sessionStorage),db:await indexedDB.databases(),
    cookies:document.cookie,history:history.state,
  }))
  assert.deepEqual(privacy,{keys:['saverail.language'],session:[],db:[],cookies:'',history:null})
  await action(page,'currency')
  await page.locator('[data-code=EUR]').click()
  await page.locator('[data-new-plan]').click()
  assert.equal(await input(page,'income').inputValue(),'0')
  await close(page)
  assert.ok(!(await page.locator('main').innerText()).includes('Essai privé'))
  await action(page,'demo')
  await page.locator('.sheet .primary').click()
  await action(page,'clear')
  await page.locator('.sheet .primary').click()
  assert.match(await hero.innerText(),/0,00/)
  assert.equal(await page.locator('.sr-demo-tag').count(),0)
  console.log('Goal ordering, zero saving, CSV/ICS download, storage privacy, new plan and erase')
  await page.close()

  const auditPage = await browser.newPage({bypassCSP:true,locale:'es-MX',reducedMotion:'reduce'})
  await auditPage.goto(url,{waitUntil:'networkidle'})
  await auditPage.addScriptTag({content:axe.source})
  await audit(auditPage,'dashboard')
  for (const view of ['plan','currency','goals','scenario','export','install','help','clear','demo']) {
    if (view === 'scenario') await auditPage.locator('.sr-scenario-edit').first().click()
    else await action(auditPage,view)
    await audit(auditPage,view)
    await close(auditPage)
    assert.equal(await auditPage.locator('dialog').count(),0)
  }
  await auditPage.close()
  const iphone = await webkit.launch()
  try {
    for (const [engine,device,lang,tag] of [[browser, 'Desktop Chrome','es-MX','escritorio'],[browser,'Pixel 5','en-CA','android'],[iphone,'iPhone 13','fr-CA','iphone']]) {
      const mobile = tag !== 'escritorio'
      const p = await engine.newPage({...devices[device],locale:lang,deviceScaleFactor:1,reducedMotion:'reduce',
        ...(!mobile && {viewport:{width:1440,height:960}})})
      inspect(p)
      await p.goto(url,{waitUntil:'networkidle'})
      await p.locator('main').waitFor()
      assert.equal(await p.locator('html').getAttribute('lang'),lang)
      await p.evaluate(() => document.fonts.ready)
      await checkView(p,device)
      await p.screenshot({path:`${output}/${tag}.png`,fullPage:true})
      await action(p,'install')
      assert.match(await p.locator('dialog').innerText(),/Safari/)
      assert.equal(await p.locator('dialog .primary').count(),0)
      await p.locator('dialog header button').click()
      if (mobile) {
        for (const name of ['plan','goals','currency']) {
          await action(p,name)
          await checkView(p,device+' '+name)
          await p.locator('dialog header button').click()
        }
      } else {
        const cdp = await p.context().newCDPSession(p)
        const install = await cdp.send('Page.getInstallabilityErrors')
        assert.deepEqual(install.installabilityErrors,[])
        for (const width of [320,375,768,1024]) {
          await p.setViewportSize({width,height:900})
          for (const l of langs) { await locale(p,l); await checkView(p,width+' '+l) }
        }
      }
      await p.close()
    }
  } finally { await iphone.close() }
  assert.deepEqual(errors,[])
  assert.deepEqual(findings,[])
  console.log('Axe, responsive views, browser installability, iPhone WebKit and Android Chromium emulation, local-only requests')
} finally { await browser.close() }
