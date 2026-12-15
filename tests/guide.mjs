import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import axe from 'axe-core'

const url = process.env.PREVIEW_URL || 'http://localhost:4173/herramientas/saverail/'
const startLabels = {
  'en-CA': 'See how it works',
  'es-MX': 'Ver cómo funciona',
  'fr-CA': 'Voir comment ça marche',
}
const titles = {
  'en-CA': 'Savings by payday',
  'es-MX': 'Ahorro por día de cobro',
  'fr-CA': 'Épargne à chaque paie',
}

const browser = await chromium.launch()

function digits(value) {
  return value.replace(/\D/gu, '')
}

async function guide(page) {
  const dialog = page.locator('dialog[data-guide][open]')
  await dialog.waitFor()
  return dialog
}

async function step(page, number) {
  const dialog = await guide(page)
  assert.equal(await dialog.getAttribute('data-step'), String(number))
  return dialog
}

async function setGuideLanguage(page, locale) {
  const dialog = await guide(page)
  const selector = dialog.locator('select[data-language]')
  assert.equal(await selector.count(), 1)
  await selector.selectOption(locale)
  await page.waitForFunction((expected) => document.documentElement.lang === expected, locale)
  assert.equal(await page.title(), `SaveRail · ${titles[locale]}`)
  return dialog
}

async function guideValues(dialog) {
  const values = {}
  for (const name of ['amount', 'free', 'eta']) {
    const item = dialog.locator(`[data-guide-${name}]`)
    assert.equal(await item.count(), 1, `Guide step exposes one ${name} example.`)
    values[name] = name === 'eta' ? await item.getAttribute('datetime') : digits(await item.innerText())
  }
  return values
}

async function checkNoHorizontalCutoff(page) {
  const result = await page.evaluate(() => {
    const dialog = document.querySelector('dialog[data-guide][open]')
    if (!dialog) return { missing: true }
    const bounds = dialog.getBoundingClientRect()
    const content = [...dialog.querySelectorAll('[data-guide-amount],[data-guide-free],[data-guide-eta],button,select')]
      .filter((element) => element.getClientRects().length)
      .map((element) => {
        const rect = element.getBoundingClientRect()
        return { left: rect.left, right: rect.right, width: rect.width, clientWidth: element.clientWidth, scrollWidth: element.scrollWidth }
      })
    return {
      viewport: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      left: bounds.left,
      right: bounds.right,
      clientWidth: dialog.clientWidth,
      scrollWidth: dialog.scrollWidth,
      content,
    }
  })
  assert.equal(result.missing, undefined, 'The guide is open during the viewport check.')
  assert.ok(result.documentWidth <= result.viewport + 1, `Page overflows horizontally at ${result.viewport}px.`)
  assert.ok(result.left >= -1 && result.right <= result.viewport + 1, 'Guide dialog fits within the viewport.')
  assert.ok(result.scrollWidth <= result.clientWidth + 1, 'Guide dialog has no horizontal clipping.')
  for (const item of result.content) {
    assert.ok(item.left >= result.left - 1 && item.right <= result.right + 1, 'Guide controls and values fit inside the dialog.')
    assert.ok(item.scrollWidth <= item.clientWidth + 1 || item.clientWidth === 0,
      'Guide control text is not clipped horizontally.')
  }
}

async function checkAccessibleGuide(page) {
  const dialog = await guide(page)
  const details = await dialog.evaluate((element) => {
    const id = element.getAttribute('aria-labelledby')
    const title = id ? document.getElementById(id) : null
    const activeInside = element.contains(document.activeElement)
    const unnamed = [...element.querySelectorAll('button,select,input')].filter((control) => {
      const label = control.getAttribute('aria-label') || control.getAttribute('title') ||
        (control.getAttribute('aria-labelledby') && document.getElementById(control.getAttribute('aria-labelledby'))?.textContent) ||
        control.textContent || (control instanceof HTMLInputElement ? control.labels?.[0]?.textContent : '')
      return !label?.trim()
    }).map((control) => control.outerHTML.slice(0, 180))
    return {
      modal: element.matches(':modal'),
      labelled: Boolean(title?.textContent?.trim() || element.getAttribute('aria-label')?.trim()),
      activeInside,
      unnamed,
    }
  })
  assert.equal(details.modal, true)
  assert.equal(details.labelled, true)
  assert.equal(details.activeInside, true, 'Keyboard focus remains inside the guide.')
  assert.deepEqual(details.unnamed, [], 'Every guide control has an accessible name.')
  if (!await page.evaluate(() => Boolean(window.axe))) await page.evaluate(axe.source)
  const violations = await page.evaluate(async () => (await window.axe.run(document.querySelector('dialog[data-guide][open]')))
    .violations.map((violation) => ({ id: violation.id, targets: violation.nodes.map((node) => node.target.join(' ')) })))
  assert.deepEqual(violations, [], 'The guide has no axe-core accessibility violations.')
}

async function startWithKeyboard(page) {
  const start = page.locator('[data-guide-start]')
  assert.equal(await start.count(), 1)
  assert.ok(await start.isVisible())
  const label = (await start.innerText()).trim()
  assert.ok(Object.values(startLabels).includes(label), `Unknown guide start label: ${label}`)
  const focusables = page.locator('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')
  const count = await focusables.count()
  let focused = false
  for (let index = 0; index < count; index += 1) {
    if (await start.evaluate((element) => document.activeElement === element)) {
      focused = true
      break
    }
    await page.keyboard.press('Tab')
  }
  assert.ok(focused || await start.evaluate((element) => document.activeElement === element),
    'The guide start control is reachable by keyboard tab navigation.')
  const offset = await page.evaluate(() => window.scrollY)
  await page.keyboard.press('Enter')
  await step(page, 1)
  await checkAccessibleGuide(page)
  return {label, offset}
}

async function dashboardState(page) {
  return page.evaluate(() => {
    const detail = document.querySelector('.sr-goal-detail')
    const amount = document.querySelector('[data-testid="amount"]')?.textContent ?? ''
    const free = document.querySelector('.sr-hero-funds strong')?.textContent ?? ''
    return {
      amount: amount.replace(/\D/gu, ''),
      free: free.replace(/\D/gu, ''),
      scenario: document.querySelector('.sr-scenario-select[aria-pressed="true"]')?.getAttribute('data-scenario'),
      payday: document.querySelector('.sr-hero-date-row time')?.getAttribute('datetime'),
      month: document.querySelector('.sr-calendar-head h2')?.textContent?.trim(),
      goal: [...document.querySelectorAll('.sr-goal-tab')].findIndex((button) => button.getAttribute('aria-pressed') === 'true'),
      goalDetail: (detail?.textContent ?? '').replace(/\D/gu, ''),
      currency: document.querySelector('.sr-currency-button')?.textContent?.trim(),
    }
  })
}

async function assertDashboardState(page, expected) {
  assert.deepEqual(await dashboardState(page), expected, 'The modified plan and dashboard selections remain unchanged.')
}

async function nextStep(dialog) {
  const next = dialog.locator('[data-guide-next]')
  assert.equal(await next.count(), 1)
  await next.scrollIntoViewIfNeeded()
  await next.click()
}

async function selectGuideScenario(dialog, index) {
  const control = dialog.locator(`[data-scenario="${index}"]`)
  assert.equal(await control.count(), 1)
  assert.equal(await control.getAttribute('aria-pressed'), 'false')
  await control.scrollIntoViewIfNeeded()
  await control.click()
  assert.equal(await control.getAttribute('aria-pressed'), 'true')
  return guideValues(dialog)
}

try {
  const context = await browser.newContext({
    locale: 'en-CA',
    viewport: { width: 1440, height: 960 },
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  await page.goto(url, { waitUntil: 'networkidle' })
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true)
  assert.equal(await page.locator('main').count(), 1)

  const initialAmount = await page.locator('[data-testid="amount"]').innerText()
  await page.locator('[data-action="plan"]').click()
  await page.locator('dialog [name="income"]').fill('47,321.89')
  await page.locator('dialog [name="day1"]').selectOption('12')
  await page.locator('dialog [type="submit"]').click()
  assert.notEqual(await page.locator('[data-testid="amount"]').innerText(), initialAmount,
    'Editing income changes the calculated dashboard amount.')
  await page.locator('.sr-scenario-select[data-scenario="2"]').click()
  assert.equal(await page.locator('.sr-scenario-select[aria-pressed="true"]').getAttribute('data-scenario'), '2')

  const oldMonth = await page.locator('.sr-calendar-head h2').innerText()
  await page.getByRole('button', { name: 'Next month' }).click()
  assert.notEqual(await page.locator('.sr-calendar-head h2').innerText(), oldMonth,
    'The dashboard month selection changes.')
  const paydayRows = page.locator('.sr-payday-row')
  assert.ok(await paydayRows.count() > 0, 'The selected month has paydays.')
  await paydayRows.last().click()
  await page.locator('.sr-goal-tab').nth(2).click()
  assert.equal(await page.locator('.sr-goal-tab[aria-pressed="true"]').count(), 1)
  assert.equal(await page.locator('.sr-goal-tab[aria-pressed="true"]').evaluate((element) =>
    [...document.querySelectorAll('.sr-goal-tab')].indexOf(element)), 2)
  const work = await dashboardState(page)
  assert.equal(work.scenario, '2')
  assert.equal(work.goal, 2)
  assert.ok(work.payday)
  assert.ok(work.month)

  const {label:startLabel, offset} = await startWithKeyboard(page)
  let currentGuide = await step(page, 1)
  assert.equal(startLabel, startLabels['en-CA'])
  await checkNoHorizontalCutoff(page)
  const firstTextNumbers = digits(await currentGuide.innerText())
  currentGuide = await setGuideLanguage(page, 'es-MX')
  assert.equal(await currentGuide.getAttribute('data-step'), '1', 'Language change keeps the current guide step.')
  assert.equal(digits(await currentGuide.innerText()), firstTextNumbers, 'Language change keeps the guide example values.')
  await checkAccessibleGuide(page)

  await nextStep(currentGuide)
  currentGuide = await step(page, 2)
  assert.equal(await currentGuide.locator('[data-scenario="0"]').getAttribute('aria-pressed'), 'true',
    'The guide example starts at scenario zero.')
  await checkNoHorizontalCutoff(page)
  const beforeScenario = await guideValues(currentGuide)
  const afterScenario = await selectGuideScenario(currentGuide, 2)
  assert.notEqual(afterScenario.amount, beforeScenario.amount, 'Scenario change updates the example amount.')
  assert.notEqual(afterScenario.free, beforeScenario.free, 'Scenario change updates the free amount.')
  assert.notEqual(afterScenario.eta, beforeScenario.eta, 'Scenario change updates the estimated finish.')
  const beforeLocale = await guideValues(currentGuide)
  currentGuide = await setGuideLanguage(page, 'fr-CA')
  assert.equal(await currentGuide.getAttribute('data-step'), '2', 'Language change keeps step two open.')
  assert.equal(await currentGuide.locator('[data-scenario="2"]').getAttribute('aria-pressed'), 'true',
    'Language change keeps the chosen example scenario.')
  assert.deepEqual(await guideValues(currentGuide), beforeLocale, 'Language change keeps the same example values.')
  await checkAccessibleGuide(page)

  const restart = currentGuide.locator('[data-guide-restart]')
  assert.equal(await restart.count(), 1)
  await restart.click()
  currentGuide = await step(page, 1)
  await nextStep(currentGuide)
  currentGuide = await step(page, 2)
  assert.equal(await currentGuide.locator('[data-scenario="0"]').getAttribute('aria-pressed'), 'true',
    'Restart returns the guide example to scenario zero.')
  await setGuideLanguage(page, 'en-CA')
  const skip = currentGuide.locator('[data-guide-skip]')
  assert.equal(await skip.count(), 1)
  await skip.click()
  assert.equal(await page.evaluate(() => document.activeElement.hasAttribute('data-guide-start')),true)
  assert.equal(await page.evaluate(() => window.scrollY),offset)
  assert.equal(await page.locator('dialog[data-guide][open]').count(), 0, 'Skip returns to the dashboard.')
  await assertDashboardState(page, work)

  await page.locator('[data-action="help"]').click()
  const help = page.locator('dialog[open]:has([data-guide-replay])')
  await help.waitFor()
  await help.locator('[data-guide-replay]').click()
  currentGuide = await step(page, 1)
  await currentGuide.locator('[data-guide-exit]').click()
  assert.equal(await page.locator('dialog[data-guide][open]').count(), 0)
  assert.equal(await page.locator('dialog[open]:has([data-guide-replay])').count(), 1,
    'Exiting a guide opened from Help restores the Help dialog.')
  await page.locator('dialog[open]:has([data-guide-replay]) header button').click()
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await assertDashboardState(page, work)

  await page.locator('[data-guide-start]').click()
  await step(page, 1)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('dialog[data-guide][open]').count(), 0, 'Escape exits the guide.')
  await assertDashboardState(page, work)

  await page.locator('[data-guide-start]').click()
  currentGuide = await step(page, 1)
  await currentGuide.locator('[data-guide-exit]').click()
  assert.equal(await page.locator('dialog[data-guide][open]').count(), 0, 'The exit control returns to the dashboard.')
  await assertDashboardState(page, work)

  await page.locator('[data-guide-start]').click()
  currentGuide = await step(page, 1)
  await checkAccessibleGuide(page)
  await nextStep(currentGuide)
  currentGuide = await step(page, 2)
  await checkNoHorizontalCutoff(page)
  await nextStep(currentGuide)
  currentGuide = await step(page, 3)
  await checkNoHorizontalCutoff(page)
  await currentGuide.locator('[data-guide-back]').click()
  currentGuide = await step(page, 2)
  await currentGuide.locator('[data-guide-next]').click()
  currentGuide = await step(page, 3)
  const usePlan = currentGuide.locator('[data-use-plan]')
  assert.equal(await usePlan.count(), 1)
  await usePlan.scrollIntoViewIfNeeded()
  await usePlan.click()
  assert.equal(await page.locator('dialog[data-guide][open]').count(), 0,
    'Using the plan ends the guide and returns to the dashboard.')
  await assertDashboardState(page, work)

  await page.locator('[data-action="plan"]').click()
  assert.equal(digits(await page.locator('dialog [name="income"]').inputValue()), '4732189',
    'The edited income remains in the saved in-memory plan.')
  await page.keyboard.press('Escape')
  await assertDashboardState(page, work)

  const privacy = await page.evaluate(async () => ({
    local: Object.keys(localStorage).sort(),
    session: Object.keys(sessionStorage),
    indexedDb: (await indexedDB.databases()).map((database) => database.name),
  }))
  assert.deepEqual(privacy, { local: ['saverail.language'], session: [], indexedDb: [] },
    'Plan edits and guide choices are kept out of browser storage.')

  const registration = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready
    return { scope: ready.scope, active: Boolean(ready.active), controlled: Boolean(navigator.serviceWorker.controller) }
  })
  assert.ok(registration.active, 'The PWA service worker is prepared.')
  assert.ok(registration.scope.endsWith(new URL(url).pathname), 'The PWA service worker is scoped to the SaveRail route.')
  if (!registration.controlled) {
    await page.reload({ waitUntil: 'networkidle' })
  }
  assert.ok(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    'The prepared PWA controls its page before offline use.')
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('main').waitFor()
  for (const locale of Object.keys(startLabels)) {
    await page.locator('select[data-language]').selectOption(locale)
    assert.equal((await page.locator('[data-guide-start]').innerText()).trim(), startLabels[locale])
    await page.locator('[data-guide-start]').click()
    currentGuide = await step(page, 1)
    await nextStep(currentGuide)
    currentGuide = await step(page, 2)
    const selected = await selectGuideScenario(currentGuide, 1)
    await nextStep(currentGuide)
    currentGuide = await step(page, 3)
    assert.deepEqual(await guideValues(currentGuide),selected)
    await currentGuide.locator('[data-use-plan]').click()
  }
  assert.equal(await page.locator('dialog[data-guide][open]').count(), 0,
    'The prepared guide opens, advances, and exits without a network connection.')
  await context.setOffline(false)
  await context.close()

  const mobileContext = await browser.newContext({
    locale: 'fr-CA',
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  })
  const mobile = await mobileContext.newPage()
  await mobile.goto(url, { waitUntil: 'networkidle' })
  assert.equal(await mobile.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true)
  assert.equal(await mobile.locator('html').getAttribute('lang'), 'fr-CA')
  await mobile.locator('[data-guide-start]').click()
  currentGuide = await step(mobile, 1)
  await checkNoHorizontalCutoff(mobile)
  await checkAccessibleGuide(mobile)
  await nextStep(currentGuide)
  currentGuide = await step(mobile, 2)
  await checkNoHorizontalCutoff(mobile)
  await checkAccessibleGuide(mobile)
  await nextStep(currentGuide)
  currentGuide = await step(mobile, 3)
  await checkNoHorizontalCutoff(mobile)
  await currentGuide.locator('[data-guide-back]').click()
  currentGuide = await step(mobile, 2)
  await currentGuide.locator('[data-guide-skip]').click()
  assert.equal(await mobile.locator('dialog[data-guide][open]').count(), 0)
  await mobileContext.close()

  const currencyContext = await browser.newContext({ locale: 'en-CA', viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' })
  const currencyPage = await currencyContext.newPage()
  await currencyPage.goto(url, { waitUntil: 'networkidle' })
  await currencyPage.locator('[data-action="currency"]').click()
  await currencyPage.locator('[data-currency="JPY"]').click()
  await currencyPage.locator('[data-new-plan]').click()
  await currencyPage.locator('dialog [name=income]').waitFor()
  await currencyPage.keyboard.press('Escape')
  assert.match(await currencyPage.locator('.sr-currency-button').innerText(), /JPY/)
  await currencyPage.locator('[data-guide-start]').click()
  let currencyGuide = await step(currencyPage, 1)
  await nextStep(currencyGuide)
  currencyGuide = await step(currencyPage, 2)
  await checkNoHorizontalCutoff(currencyPage)
  assert.match(await currencyGuide.locator('[data-guide-amount]').innerText(), /1,200\s*JPY/u)
  assert.equal((await guideValues(currencyGuide)).amount,'1200')
  await currencyPage.locator('[data-guide-next]').click()
  currencyGuide = await step(currencyPage, 3)
  assert.match(await currencyGuide.innerText(), /JPY|¥/u, 'The final guide example keeps the selected JPY plan currency.')
  await currencyPage.locator('[data-use-plan]').click()
  await currencyContext.close()

  console.log('Guide integration checks passed for plan preservation, keyboard and dialog flow, three locales, reduced motion, accessibility, offline PWA, 390px and desktop layouts, and JPY.')
} finally {
  await browser.close()
}
