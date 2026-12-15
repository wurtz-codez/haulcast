import { chromium, expect } from '@playwright/test'
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  await page.route('https://tiles.openfreemap.org/styles/**', (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {},
        layers: [{ id: 'background', type: 'background' }],
      },
    }),
  )
  await page.goto(process.env.HAULCAST_WEB_URL || 'http://127.0.0.1:5173')
  const origin = page.getByLabel('Starting point')
  const destination = page.getByRole('combobox', {
    name: 'Destination',
    exact: true,
  })
  await page.route(
    '**/locations/search/**',
    (route) =>
      route.fulfill({
        status: 503,
        json: { detail: 'Temporarily unavailable' },
      }),
    { times: 1 },
  )
  await origin.fill('retry')
  await expect(page.getByText(/unavailable/i).first()).toBeVisible()
  await origin.fill('Qzxvnnnnqq')
  await expect(page.getByText('No matching cities.')).toBeVisible({
    timeout: 10000,
  })
  async function select(input, city) {
    const response = page.waitForResponse((r) =>
      r.url().includes('/locations/search/?q=' + city),
    )
    await input.fill(city)
    const res = await response
    expect(res.ok()).toBeTruthy()
    const [first] = await res.json()
    await page.getByRole('option').first().click()
    await expect(input).toHaveValue(first.label)
    return { lat: first.lat, lng: first.lng }
  }
  const chicago = await select(origin, 'Chicago')
  const live = process.env.HAULCAST_ROUTING_PROVIDER === 'tomtom'
  const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  await page.getByLabel('Departure date and time').fill(day + 'T08:00')
  await page.getByLabel('Cargo weight (lb)').fill('35000')
  async function plan() {
    const start = performance.now()
    const result = page.waitForResponse((r) => r.url().endsWith('/trips/plan/'))
    await page.getByRole('button', { name: 'Plan route' }).click()
    const response = await result
    await response.finished()
    console.log('Browser trip HTTP ms', Math.round(performance.now() - start))
    return response
  }
  if (!live) {
    await select(destination, 'London')
    const swap = page.getByRole('button', { name: /Swap origin/ })
    await swap.click()
    await expect(page.locator('#departure-zone')).toHaveText('Europe/London')
    await expect(
      page.getByRole('img', { name: /Origin · London/ }),
    ).toBeVisible()
    expect((await (await plan()).json()).routes).toHaveLength(0)
    await swap.click()
    await expect(page.locator('#departure-zone')).toHaveText('America/Chicago')
  }
  const dallas = await select(destination, 'Dallas')
  await expect(
    page.getByRole('img', { name: /Destination · Dallas/ }),
  ).toBeVisible()
  const res = await plan()
  expect(res.request().postDataJSON()).toMatchObject({
    origin: chicago,
    destination: dallas,
    origin_timezone: 'America/Chicago',
  })
  const trip = await res.json()
  expect(trip.routes).toHaveLength(3)
  await expect(
    page.getByRole('heading', { name: '3 routes found' }),
  ).toBeVisible()
  if (live) {
    const weather = process.env.HAULCAST_WEATHER_PROVIDER === 'openmeteo'
    if (weather) {
      expect(trip.forecast_updated_at).toBeTruthy()
      expect(trip.recommended_route_id).toBeNull()
      for (const r of trip.routes) {
        for (const p of r.checkpoints) {
          expect(p.weather).toBeTruthy()
          expect(p.risk).toBe('unknown')
          expect(Date.parse(p.weather.forecast_time)).toEqual(
            Math.ceil(Date.parse(p.eta_utc) / 3600000) * 3600000,
          )
        }
        console.log(
          r.id,
          r.checkpoints.map((p) => [p.eta_utc, p.weather]),
        )
      }
      for (const value of ['0', '1']) {
        await page.locator('#weather-checkpoints').selectOption(value)
        await expect(
          page.getByRole('region', { name: 'Checkpoint weather' }),
        ).toContainText('mph')
        await page.keyboard.press('Escape')
      }
    } else expect(trip.forecast_updated_at).toBeNull()
    const cards = page.getByRole('button', { name: /Average risk/ })
    await cards.nth(1).click()
    await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true')
    for (const name of [/Origin · Chicago/, /Destination · Dallas/]) {
      const marker = page.getByRole('img', { name })
      await expect(marker).toBeInViewport()
    }
    await page.getByRole('button', { name: 'Edit Trip' }).click()
    const next = await (await plan()).json()
    expect(next.trip_id).not.toEqual(trip.trip_id)
    expect(next.routes.length).toBeGreaterThan(0)
  }
  console.log('Django location journey passed')
} finally {
  await browser.close()
}
