import { chromium, devices, webkit } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import axe from 'axe-core'

const base = process.env.PREVIEW_URL || 'http://localhost:4173/herramientas/saverail/'
const monthEnd = '2027-02-28'
const recordKey = 'saverail.records.v1'
const cases = [
  [chromium, 'Desktop Chrome', 'en-CA', 'Personal reminder', '2,050.35', 'Enter a whole number'],
  [webkit, 'iPhone 13', 'es-MX', 'Recordatorio personal', '2,050.35', 'Escribe un número entero'],
  [chromium, 'Pixel 5', 'fr-CA', 'Rappel personnel', '2 050,35', 'Entrez un nombre entier'],
]

async function run(engine, device, locale, title, amount, validation) {
  const browser = await engine.launch()
  try {
    const context = await browser.newContext({
      ...devices[device], locale, timezoneId:'America/Mexico_City', reducedMotion:'reduce',
      ...(device === 'Desktop Chrome' && {viewport:{width:1440,height:920}}),
    })
    const p = await context.newPage()
    const errors = []
    p.on('pageerror', error => errors.push(error.message))
    p.on('request', req => {
      if (req.method() !== 'GET' || ![base,'blob:','data:'].some(prefix => req.url().startsWith(prefix))) errors.push(req.url())
    })
    await p.addInitScript(() => {
      window.permissionRequests = 0
      if ('Notification' in window) Notification.requestPermission = async () => {
        window.permissionRequests++
        return 'denied'
      }
    })
    await p.clock.setFixedTime(new Date('2027-02-12T18:00:00Z'))
    await p.goto(base,{waitUntil:'networkidle'})
    await p.evaluate(async () => { await navigator.serviceWorker.ready })
    if (!await p.evaluate(() => navigator.serviceWorker.controller !== null)) await p.reload()
    await p.locator('main').waitFor()
    assert.ok(await p.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    await context.setOffline(true)
    await p.reload({waitUntil:'domcontentloaded'})
    await p.locator('main').waitFor()
    await p.evaluate(axe.source)
    assert.equal(await p.locator('html').getAttribute('lang'),locale)
    await p.evaluate(() => localStorage.setItem('another-app.settings', 'untouched'))
    const input = name => p.locator('[name="'+name+'"]')
    const action = name => p.locator('[data-action="'+name+'"]').first().click()
    const close = () => p.locator('dialog > header button').click()
    const records = p.locator('[data-record]')
    const record = p.locator('[data-record="'+monthEnd+'"]')
    const edit = () => record.locator('[data-edit-record]').click()
    const status = mode => p.locator('[data-status="'+mode+'"]').click()
    const save = () => p.locator('button[value=save]').click()
    const stored = () => p.evaluate(key => localStorage.getItem(key),recordKey)
    const audit = async () => {
      const issues = await p.evaluate(async () => (await window.axe.run()).violations.map(v => [v.id,v.nodes.map(n => n.target)]))
      assert.deepEqual(issues,[], 'Accessible dialog on '+device)
      assert.ok(await p.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth))
    }
    const ics = async () => {
      const label = {
        'en-CA': 'Download for my calendar',
        'es-MX': 'Descargar para mi calendario',
        'fr-CA': 'Télécharger pour mon calendrier',
      }[locale]
      assert.equal((await p.locator('button[value=ics]').innerText()).trim(),label)
      assert.doesNotMatch(await p.locator('dialog').innerText(), /\b(?:ics|csv)\b/i)
      const [file] = await Promise.all([p.waitForEvent('download'),p.locator('button[value=ics]').click()])
      assert.match(file.suggestedFilename(),/\.ics$/i)
      const text = (await readFile(await file.path(),'utf8')).replace(/\r\n[ \t]/g,'')
      assert.ok(text.includes('SUMMARY;LANGUAGE='+locale+':'+title+'\r\n'))
      assert.ok(text.includes('URL:'+new URL(base).href+'\r\n'))
      assert.doesNotMatch(text,/MXN|CAD|2400|2050|Montréal|Montreal|[?#]/)
      const uids = text.match(/^UID:.+/gm)
      assert.equal(new Set(uids).size,uids.length)
      return text
    }
    const original = await p.locator('[data-testid=amount]').innerText()
    await action('history')
    assert.equal(await records.count(),0)
    assert.equal(await input('remember').isChecked(),false)
    await close()
    await p.locator('.sr-day-payday').last().click()
    assert.equal(await p.locator('.sr-hero-date-row time').getAttribute('datetime'),monthEnd)
    await action('export')
    assert.equal(await input('multiple').isChecked(),false)
    assert.equal(await input('payday').inputValue(),monthEnd)
    await input('time').fill('09:30')
    await input('timeZone').selectOption('America/Toronto')
    const single = await ics()
    assert.equal(single.match(/BEGIN:VEVENT/g).length,1)
    assert.match(single,/DTSTART:20270228T143000Z/)
    assert.doesNotMatch(single,/VALARM/)
    await input('multiple').check()
    await input('end').fill(monthEnd)
    assert.equal((await ics()).match(/BEGIN:VEVENT/g).length,2)
    await close()

    await action('contribution')
    await input('payday').selectOption('2027-02-15')
    await input('payday').selectOption(monthEnd)
    await input('time').fill('09:30')
    await input('timeZone').selectOption('America/Mexico_City')
    assert.equal(await input('alarm').isChecked(),false)
    await input('alarm').check()
    await input('minutes').fill('0')
    await save()
    assert.ok((await p.locator('#issue').innerText()).startsWith(validation))
    await input('minutes').fill('15')
    await audit()
    const event = await ics()
    assert.doesNotMatch(await p.locator('dialog').innerText(), /\b(?:ics|csv)\b/i)
    assert.equal(event.match(/BEGIN:VEVENT/g).length,1)
    assert.match(event,/DTSTART:20270228T153000Z/)
    assert.match(event,/09:30 \(America\/Mexico_City\)/)
    assert.match(event,/BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION[^\r]+\r\nTRIGGER:-PT15M\r\nEND:VALARM/)
    assert.equal(await records.count(),1)
    assert.equal(await stored(),null)
    await audit()
    await edit()
    await status('postponed')
    await input('postponed').fill(monthEnd)
    await save()
    assert.equal(await input('postponed').getAttribute('aria-invalid'),'true')
    await input('postponed').fill('2027-03-01')
    const later = await ics()
    assert.match(later,/DTSTART:20270301T153000Z/)
    assert.equal(later.match(/^UID:.+/m)[0],event.match(/^UID:.+/m)[0])
    assert.equal(await records.count(),1)
    await edit()
    await status('skipped')
    await save()
    await close()
    await action('export')
    assert.equal(await input('payday').locator('[value="'+monthEnd+'"]').count(),0)
    await close()
    await action('history')
    await edit()
    await status('done')
    await input('actual').fill('0')
    await save()
    assert.equal(await input('actual').getAttribute('aria-invalid'),'true')
    await input('actual').fill(amount)
    await save()
    assert.equal(await records.count(),1)
    assert.match((await record.locator('strong').innerText()).replace(/\D/g,''),/^205035$/)
    assert.equal((await record.locator('small').first().innerText()).replace(/\D/g,''),'240000')
    await close()
    assert.equal(await p.locator('[data-testid=amount]').innerText(),original)
    await p.locator('[data-scenario="0"]').first().click()
    await action('contribution')
    assert.equal(await input('payday').inputValue(),monthEnd)
    assert.equal(await p.locator('[data-status=done]').getAttribute('aria-pressed'),'true')
    await save()
    assert.equal(await records.count(),1)
    assert.equal((await record.locator('small').first().innerText()).replace(/\D/g,''),'240000')
    assert.equal(await stored(),null)
    await input('remember').check()
    const data = JSON.parse(await stored())
    assert.equal(data.records.length,1)
    assert.equal(data.records[0].actual,'205035')
    assert.doesNotMatch(JSON.stringify(data),/essentials|income|goals|Montreal|Montréal/)
    await p.reload({waitUntil:'domcontentloaded'})
    await action('history')
    assert.equal(await records.count(),1)
    assert.equal(await input('remember').isChecked(),true)
    await input('remember').uncheck()
    assert.equal(await stored(),null)
    assert.equal(await records.count(),1)
    await input('remember').check()
    await record.locator('[data-delete-record]').click()
    await p.locator('[data-confirm-delete]').click()
    assert.equal(await records.count(),0)
    await close()
    await action('contribution')
    await save()
    await close()
    await p.locator('select[data-language]').selectOption(locale === 'es-MX' ? 'en-CA' : 'es-MX')
    const language = await p.evaluate(() => localStorage.getItem('saverail.language'))
    await action('history')
    await p.locator('[data-delete-records]').click()
    await p.locator('[data-confirm-delete]').click()
    assert.equal(await records.count(),0)
    assert.equal(await stored(),null)
    assert.equal(await p.evaluate(() => localStorage.getItem('saverail.language')),language)
    assert.equal(await p.evaluate(() => localStorage.getItem('another-app.settings')),'untouched')
    assert.equal(await p.locator('[data-testid=amount]').innerText().then(s => s.replace(/\D/g,'')),'240000')
    await close()
    await p.locator('select[data-language]').selectOption(locale)
    await action('clear')
    await p.locator('dialog .primary').click()
    await action('contribution')
    assert.equal(await input('payday').count(),0)
    assert.ok((await p.locator('dialog [role=status]').innerText()).length > 0)
    await close()
    assert.equal(await p.evaluate(() => window.permissionRequests),0)
    assert.deepEqual(errors,[])
    console.log(device,locale,'offline flow, February 28, two zones, optional alarm, consent, edits, no duplicates, deletion and empty state passed')
  } finally {
    await browser.close()
  }
}

for (const args of cases) await run(...args)
