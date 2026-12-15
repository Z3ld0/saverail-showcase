import { chromium, webkit, devices } from 'playwright'
import axe from 'axe-core'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const url = process.env.PREVIEW_URL || 'http://localhost:4173/herramientas/saverail/'
const folder = 'output/playwright/replan'
const password = 'Exemple privé · Café 123'
const date = '2027-01-15'
await mkdir(folder,{recursive:true})
const cases = [
  [chromium, 'Desktop Chrome','es-MX','escritorio'],
  [webkit, 'iPhone 13','es-MX','movil'],
  [chromium, 'Pixel 5','fr-CA','android-fr'],
  [chromium, 'Desktop Chrome','en-CA','desktop-en'],
]
for (const [engine,device,locale,tag] of cases) {
  const browser = await engine.launch()
  try {
    const ctx = await browser.newContext({...devices[device],locale,deviceScaleFactor:1,reducedMotion:'reduce',
      timezoneId:'America/Mexico_City', ...(device === 'Desktop Chrome' && {viewport:{width:1440,height:940}})})
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror',err=>errors.push(err.message))
    page.on('request',req=>{
      if (req.method() !== 'GET' || ![url,'blob:','data:'].some(prefix=>req.url().startsWith(prefix))) errors.push(req.url())
    })
    await page.clock.setFixedTime(new Date(date+'T15:00:00Z'))
    await page.goto(url,{waitUntil:'networkidle'})
    await page.evaluate(async()=>{await navigator.serviceWorker.ready})
    if (!await page.evaluate(()=>navigator.serviceWorker.controller !== null)) await page.reload()
    await ctx.setOffline(true)
    await page.reload({waitUntil:'domcontentloaded'})
    const el = key => page.locator('['+key+']')
    const field = key => el('name="'+key+'"')
    const byAction = key => el('data-action="'+key+'"').first().click()
    const option = key => el('data-option="'+key+'"')
    const open = async key => {await byAction(key);await page.locator('dialog[open]').waitFor()}
    const close = () => page.locator('dialog header button').click()
    const amount = async () => (await el('data-testid=amount').innerText()).replace(/\D/g,'')
    const selected = () => page.locator('.sr-hero-date-row time').getAttribute('datetime')
    const mode = key => el('data-status='+key).click()
    const submit = () => page.locator('dialog button[type=submit]').first().click()
    const preview = async name => {
      const bounding = await page.locator('dialog').evaluate(d=>{
        d.scrollTop = 0
        const rect = d.getBoundingClientRect()
        return {fits: d.clientWidth>=d.scrollWidth && rect.left>=0 && rect.right<=innerWidth,
          narrow: [...d.querySelectorAll('button, .option-values span')].filter(b=> b.offsetWidth && b.scrollWidth>b.clientWidth+1).map(e=>e.textContent)}
      })
      assert.deepEqual(bounding,{fits:true,narrow:[]},tag+' '+name+' fits')
      if (locale !== 'en-CA') {
        await page.evaluate(()=>document.fonts.ready)
        if (device !== 'Desktop Chrome' && ['opciones','dos-omisiones'].includes(name)) {
          await page.locator('.replan-options').evaluate(options=>{
            const dialog = options.closest('dialog')
            dialog.scrollTop += options.getBoundingClientRect().top-dialog.querySelector('header').getBoundingClientRect().bottom-6
          })
        }
        await page.screenshot({path:folder+'/'+tag+'-'+name+'.png'})
      }
    }
    const audit = async name => {
      const violations = await page.evaluate(async()=> (await window.axe.run()).violations.map(v=>[v.id,v.nodes.map(n=>n.target)]))
      assert.deepEqual(violations,[],name+' '+tag)
    }
    const saveFile = async (parts,subset=false) => {
      await open('backup')
      assert.equal(await el('data-backup-create').isDisabled(),true)
      for(const part of parts) await el('data-backup-include='+part).check()
      if (subset) await el('data-backup-record').last().uncheck()
      await el('data-backup-password').fill(password)
      await el('data-backup-password-confirm').fill(password)
      if (parts.length === 3) {await preview('respaldo'); await audit('backup')}
      const [download] = await Promise.all([page.waitForEvent('download'),el('data-backup-create').click()])
      assert.equal(download.suggestedFilename(),'SaveRail.saverail')
      const file = await readFile(await download.path(),'utf8')
      const envelope = JSON.parse(file)
      assert.equal(envelope.app,'SaveRail')
      assert.equal(envelope.version,1)
      assert.equal(envelope.cipher,'AES-GCM-256')
      assert.doesNotMatch(file,/Café|Québec|2027-01-15|1410000|actual|payday|emergency/)
      await close()
      return file
    }
    const restoreFile = async (contents,secret=password,valid=true) => {
      await open('backup')
      await el('data-backup-tab=restore').click()
      await el('data-backup-file').setInputFiles({name:'SaveRail.saverail',mimeType:'application/octet-stream',buffer:Buffer.from(contents)})
      await el('data-backup-restore-password').fill(secret)
      await el('data-backup-unlock').click()
      await el(valid ? 'data-backup-summary' : 'data-backup-error').waitFor()
      if (!valid) assert.equal(await el('data-backup-confirm').count(),0)
    }
    const fingerprint = async () => page.evaluate(()=>({
      dashboard:document.querySelector('main').innerText, keys:Object.entries(localStorage), session:Object.entries(sessionStorage),
    }))
    const checkUnchanged = async before => {
      await close()
      assert.deepEqual(await fingerprint(),before,'Failed or cancelled restore leaves the current state intact')
    }
    await page.locator('main').waitFor()
    await page.evaluate(axe.source)
    assert.equal(await page.locator('html').getAttribute('lang'),locale)
    assert.equal(await page.evaluate(()=>navigator.onLine),false)
    await open('goals')
    const trip = page.locator('.goal-editor').filter({has:field('trip-target')})
    await field('trip-name').fill(locale === 'es-MX' ? 'Viaje a Québec' : locale === 'fr-CA' ? 'Voyage à Québec' : 'Trip to Québec')
    await field('trip-target').fill('14100')
    await field('trip-due').fill('')
    await trip.locator('button').first().click()
    await trip.locator('button').first().click()
    await submit()
    await open('contribution')
    await mode('done')
    await field('actual').fill('1200')
    await submit()
    await el('data-replan-history').click()
    await option('spread').click()
    assert.equal(await field('deadline').inputValue(),'2027-02-28')
    assert.equal(await el('data-option').count(),3)
    assert.equal(await amount(),'240000')
    assert.equal(await selected(),date)
    await preview('opciones')
    await audit('comparison')
    await page.locator('.preview-paydays summary').click()
    assert.match((await page.locator('.preview-paydays tbody td').nth(1).innerText()).replace(/\D/g,''),/^280000$/)
    await el('data-apply-plan').click()
    assert.equal(await selected(),'2027-01-31')
    assert.equal(await amount(),'280000')
    await open('export')
    const [csv] = await Promise.all([page.waitForEvent('download'),page.locator('button[value=csv]').click()])
    const csvText = await readFile(await csv.path(),'utf8')
    assert.match(csvText,/2027-01-31,[A-Z]{3},2800\.00,1200\.00/)
    assert.doesNotMatch(csvText,/2027-01-15/)
    await close()
    const full = await saveFile(['plan','goals','records'])
    await open('replan')
    await el('data-undo').click()
    await el('data-confirm-undo').click()
    assert.equal(await amount(),'240000')
    assert.equal(await selected(),date)
    await open('history')
    assert.equal(await el('data-record').count(),1)
    await el('data-edit-record').click()
    await mode('skipped')
    await submit()
    await close()
    await page.locator('.sr-payday-row').last().click()
    await open('contribution')
    await mode('skipped')
    await submit()
    await el('data-replan-history').click()
    assert.equal(await option('spread').isDisabled(),true)
    assert.equal(await option('reduce').isEnabled(),true)
    await preview('dos-omisiones')
    await field('replanIncome').fill('21000')
    assert.equal(await el('data-apply-plan').isDisabled(),true)
    if (tag === 'escritorio') {
      await field('replanIncome').fill('30000')
      for (const [method, target, deadline] of [['reduce','9300','2027-02-28'],['move','14100','2027-03-31']]) {
        await option(method).click()
        await el('data-apply-plan').click()
        assert.equal(await selected(),'2027-02-15')
        await open('goals')
        assert.equal(await field('trip-target').inputValue(),target)
        assert.equal(await field('trip-due').inputValue(),deadline)
        await close()
        await open('replan')
        await el('data-undo').click()
        await el('data-confirm-undo').click()
        if (method === 'reduce') await open('replan')
      }
    } else await close()
    const subset = await saveFile(['records'],true)
    await open('plan')
    await field('income').fill('29000')
    await submit()
    await open('replan')
    assert.equal(await field('replanIncome').inputValue(),'29000')
    await close()
    const unchanged = await fingerprint()
    await restoreFile(full,'incorrect',false)
    await checkUnchanged(unchanged)
    await restoreFile(full.slice(0,-8),password,false)
    await checkUnchanged(unchanged)
    await restoreFile(full)
    await preview('restaurar')
    for (const details of await page.locator('.backup-summary summary').all()) await details.click()
    assert.match(await el('data-backup-summary-goals').innerText(),/Québec/)
    assert.match(await el('data-backup-summary-records').innerText(),/2027/)
    await audit('restore')
    await el('data-backup-cancel-review').click()
    await checkUnchanged(unchanged)
    await restoreFile(subset)
    assert.equal(await el('data-backup-summary-plan').count(),0)
    assert.equal(await el('data-backup-summary-goals').count(),0)
    await el('data-backup-confirm').click()
    assert.equal(await amount(),'210000')
    await open('history')
    assert.equal(await el('data-record').count(),1)
    assert.equal(await field('remember').isChecked(),false)
    await close()
    await restoreFile(full)
    assert.equal(await el('data-backup-summary-revision').count(),1)
    await el('data-backup-confirm').click()
    assert.equal(await amount(),'280000')
    await open('history')
    assert.equal(await el('data-record').count(),1)
    assert.equal((await el('data-record').locator('strong').innerText()).replace(/\D/g,''),'120000')
    await close()
    await open('replan')
    await el('data-undo').click()
    await el('data-confirm-undo').click()
    assert.equal(await amount(),'240000')
    if (tag === 'escritorio') {
      const goals = await saveFile(['goals'])
      await open('currency')
      await el('data-code=EUR').click()
      await el('data-new-plan').click()
      await close()
      const euro = await fingerprint()
      await restoreFile(goals)
      assert.equal(await el('data-backup-currency-block').isVisible(),true)
      assert.equal(await el('data-backup-confirm').isDisabled(),true)
      await checkUnchanged(euro)
    }
    assert.deepEqual(await page.evaluate(()=>[Object.keys(localStorage),Object.keys(sessionStorage)]),[[],[]])
    assert.deepEqual(errors,[])
    console.log(device,locale,'offline preview, apply, undo, original, history, CSV, selective backup, cancel, wrong password, damage and confirmed restore passed')
  } finally { await browser.close() }
}
