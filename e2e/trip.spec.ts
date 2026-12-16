import { test, expect, type Page } from '@playwright/test'
import type { TripResponse } from '../src/services/api/contracts.ts'

async function localMap(page: Page, failOnce = false) {
  // Only replace the external style, keeping real WebGL.
  await page.addInitScript((fail: boolean) => {
    const fetchOriginal = window.fetch
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.startsWith('https://tiles.openfreemap.org/styles/'))
        return fetchOriginal(input, init)
      if (fail) {
        fail = false
        return Promise.reject(new TypeError('Offline'))
      }
      return Promise.resolve(
        Response.json({
          version: 8,
          sources: {
            names: {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] },
            },
          },
          layers: [
            {
              id: 'background',
              type: 'background',
              paint: { 'background-color': '#edf2f6' },
            },
            { id: 'labels', type: 'symbol', source: 'names' },
          ],
        }),
      )
    }
  }, failOnce)
}
async function submit(page: Page): Promise<TripResponse> {
  const response = page.waitForResponse((r) => r.url().endsWith('/trips/plan/'))
  await page.getByRole('button', { name: 'Plan route' }).click()
  const trip = await response
  expect(trip.ok()).toBe(true)
  if (process.env.E2E_DJANGO === 'true' || process.env.E2E_PREVIEW === 'true') {
    expect(trip.fromServiceWorker()).toBe(false)
    expect(new URL(trip.url()).port).toBe('8197')
  }
  await expect(
    page.getByRole('heading', { name: '3 routes found' }),
  ).toBeVisible()
  return trip.json()
}
const sizes = [
  [1920, 1080],
  [1440, 900],
  [1280, 720],
  [1024, 768],
  [768, 1024],
  [390, 844],
  [360, 800],
]

test('loads live weather tiles with corridor risk disabled', async ({
  page,
}) => {
  test.skip(
    process.env.E2E_DJANGO !== 'true' && process.env.E2E_PREVIEW !== 'true',
    'Uses a Django fixture response with live weather enabled in the UI',
  )
  await page.clock.setFixedTime(new Date('2026-12-20T00:00:00Z'))
  await localMap(page)
  await page.route('**/api/v1/trips/plan/', async (route) => {
    const response = await route.fetch()
    const trip: TripResponse = await response.json()
    await route.fulfill({
      response,
      json: { ...trip, routing_provider: 'tomtom', heatmap_available: false },
    })
  })
  let windAvailable = false
  await page.route('https://weathermaps.weatherapi.com/**', async (route) => {
    const unavailable =
      route.request().url().includes('/wind/') && !windAvailable
    await route.fulfill({
      status: unavailable ? 503 : 200,
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNQaHj/HwAE4gKPKXpksgAAAABJRU5ErkJggg==',
        'base64',
      ),
    })
  })
  const riskRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/heatmap/')) riskRequests.push(request.url())
  })
  await page.goto('/')
  await page.getByLabel('Starting point').fill('Chi')
  await page.getByRole('option', { name: 'Chicago, Illinois, US' }).click()
  await page
    .getByRole('combobox', { name: 'Destination', exact: true })
    .fill('Dal')
  await page.getByRole('option', { name: 'Dallas, Texas, US' }).click()
  await page.getByLabel('Departure date and time').fill('2026-12-20T08:30')
  await page.getByLabel('Cargo weight (lb)').fill('35000')
  const precipitation = page.waitForResponse((response) =>
    response.url().includes('/precip/tiles/2026122014/'),
  )
  await submit(page)
  expect((await precipitation).ok()).toBe(true)
  await expect(page.getByLabel('Overlay layer')).toHaveValue('precip')
  await page.getByLabel('Overlay layer').selectOption('wind')
  const forecast = page.getByRole('region', { name: 'Weather forecast' })
  await expect(forecast.getByRole('status')).toContainText(
    'Live weather tiles unavailable',
  )
  expect(await page.getByText('Some map tiles are unavailable.').count()).toBe(
    0,
  )
  windAvailable = true
  const wind = page.waitForResponse(
    (response) =>
      response.url().includes('/wind/tiles/2026122015/') && response.ok(),
  )
  await page.getByRole('button', { name: 'Next hour' }).click()
  await wind
  await expect(page.getByLabel('Forecast hour')).toHaveValue('1')
  await expect(
    page.getByText('Live weather tiles unavailable.', { exact: false }),
  ).toHaveCount(0)
  expect(riskRequests).toEqual([])
})

for (const [width, height] of sizes) {
  const mobile = width < 768
  test.describe(`${width}×${height}`, () => {
    test.use({
      viewport: { width, height },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: 'reduce',
    })
    test('plan, compare, inspect, scrub and replace a trip', async ({
      page,
    }, testInfo) => {
      const errors: string[] = []
      const requests: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text())
      })
      page.on('response', (r) => {
        if (r.url().includes('/heatmap/')) requests.push(r.url())
      })
      await localMap(page)
      await page.goto('/')
      const button = (name: string | RegExp) =>
        page.getByRole('button', { name })
      if (mobile) await button(/Plan a trip/).click()
      await page.getByLabel('Starting point').fill('Chi')
      await page.getByRole('option', { name: 'Chicago, Illinois, US' }).click()
      await page
        .getByRole('combobox', { name: 'Destination', exact: true })
        .fill('Dal')
      await page.getByRole('option', { name: 'Dallas, Texas, US' }).click()
      await page.getByLabel('Departure date and time').fill('2026-12-20T08:00')
      await page.getByLabel('Cargo weight (lb)').fill('35000')
      await page
        .getByRole('group', { name: 'Weather sample spacing' })
        .getByText('10 mi', { exact: true })
        .click()
      const trip = await submit(page)
      expect(trip.heatmap_available).toBe(true)
      const recommended = trip.routes.find(
        (r) => r.id === trip.recommended_route_id,
      )!
      expect(recommended.checkpoints.length).toBeGreaterThan(100)
      const cards = button(/Average risk/)
      await expect(cards).toHaveCount(3)
      await expect(cards.first()).toContainText(recommended.name)
      await expect(cards.first()).toHaveAttribute('aria-pressed', 'true')
      await cards.nth(1).click()
      await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true')
      await expect(cards.first()).toContainText('Recommended')
      await cards.first().click()
      const sheet = button(/Compare routes/)
      if (mobile) await sheet.click()
      const slider = page.getByLabel('Forecast hour', { exact: true })
      await expect(button('Play forecast')).toBeEnabled()
      await expect(
        page.getByRole('img', { name: /Origin · Chicago/ }),
      ).toBeVisible()
      await expect(
        page.getByRole('img', { name: /Destination · Dallas/ }),
      ).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('routes.png') })
      const overflow = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            'aside,#mobile-planner-panel,[aria-label="Weather forecast"]',
          ),
        ]
          .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
          .map((e) => e.tagName),
      )
      expect(overflow).toEqual([])
      const boxes = await page
        .locator(
          '[aria-label="Weather forecast"],[aria-label^="Select I-"],[aria-label^="Origin ·"],[aria-label^="Destination ·"],.maplibregl-ctrl-group,.maplibregl-ctrl-attrib',
        )
        .evaluateAll((nodes) =>
          nodes.map((n) => n.getBoundingClientRect().toJSON()),
        )
      for (const [i, a] of boxes.entries())
        for (const b of boxes.slice(i + 1)) {
          expect(
            Math.min(a.right, b.right) - Math.max(a.left, b.left) <= 1 ||
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) <= 1,
            JSON.stringify([a, b]),
          ).toBeTruthy()
        }
      const list = page.getByLabel('Weather checkpoints')
      await list.selectOption('15')
      await expect(
        page.getByRole('region', { name: 'Checkpoint weather' }),
      ).toContainText('150 mi from origin')
      await page.keyboard.press('Escape')
      await expect(list).toBeFocused()
      await button('Checkpoints').click()
      await expect(list).toHaveCount(0)
      await button('Checkpoints').click()
      await button('Weather overlay').click()
      await expect(slider).toBeHidden()
      await button('Weather overlay').click()
      await slider.press('End')
      await expect(slider).toHaveValue('48')
      await expect(button('Play forecast')).toBeDisabled()
      await slider.press('Home')
      await button('Play forecast').click()
      await expect(slider).toHaveValue('1')
      await button('Pause forecast').click()
      await page.getByLabel('Opacity', { exact: true }).press('ArrowRight')
      await expect(page.getByLabel('Opacity', { exact: true })).toHaveValue(
        '41',
      )
      await list.selectOption('15')
      await expect(
        page.getByRole('region', { name: 'Checkpoint weather' }),
      ).toContainText('150 mi from origin')
      await button('Close weather').click()
      if (mobile) await sheet.click()
      await button('Edit Trip').click()
      await expect(page.getByLabel('Starting point')).toHaveValue(
        'Chicago, Illinois, US',
      )
      await page.getByLabel('Cargo weight (lb)').fill('0')
      await page
        .getByRole('group', { name: 'Weather sample spacing' })
        .getByText('50 mi', { exact: true })
        .click()
      await expect(page.getByRole('radio', { name: '50 mi' })).toBeChecked()
      const updated = await submit(page)
      expect(updated.trip_id).not.toBe(trip.trip_id)
      await expect(
        page.getByText(/0 lb · Samples every 50 mi/).last(),
      ).toBeVisible()
      if (mobile) await sheet.click()
      await expect(slider).toHaveValue('0')
      await expect(button('Play forecast')).toBeEnabled()
      expect(requests.some((url) => url.includes(updated.trip_id))).toBe(true)
      expect(new Set(requests).size).toEqual(requests.length)
      expect(errors).toEqual([])
    })
  })
}

test('recovers the map without losing keyboard selections', async ({
  page,
}) => {
  await localMap(page, true)
  await page.goto('/')
  const retry = page.getByRole('button', { name: 'Retry map' })
  await expect(retry).toBeVisible()
  const origin = page.getByLabel('Starting point')
  await origin.pressSequentially('Chi')
  await expect(page.getByRole('option').first()).toBeVisible()
  await origin.press('ArrowDown')
  await origin.press('Enter')
  await expect(origin).toHaveValue('Chicago, Illinois, US')
  await retry.press('Enter')
  await expect(
    page.getByRole('img', { name: /Origin · Chicago/ }),
  ).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible()
  await expect(origin).toHaveValue('Chicago, Illinois, US')
  await expect(
    page
      .getByRole('region', { name: 'Trip map' })
      .getByRole('link', { name: /OpenStreetMap/ }),
  ).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')
})
