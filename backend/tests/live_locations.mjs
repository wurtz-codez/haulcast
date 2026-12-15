import assert from 'node:assert/strict'
import { createServer } from 'vite'
const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
})
const base = process.env.HAULCAST_SMOKE_URL || 'http://127.0.0.1:8000'
try {
  const { locationSchema } = await vite.ssrLoadModule(
    '/src/services/api/schemas.ts',
  )
  async function search(q) {
    const start = performance.now()
    const response = await fetch(
      base + '/api/v1/locations/search/?' + new URLSearchParams({ q }),
    )
    assert.equal(response.status, 200)
    const data = locationSchema.array().parse(await response.json())
    return [data, Math.round(performance.now() - start)]
  }
  for (const city of [
    'Chicago',
    'Dallas',
    'New York',
    'Los Angeles',
    'Springfield',
    'London',
    'Mumbai',
    'Bengaluru',
    'Qzxvnnnnqq',
  ]) {
    const [results, cold] = await search(city)
    const [repeat, warm] = await search(
      ' ' + city.toUpperCase().replace(' ', '   ') + ' ',
    )
    assert.deepEqual(results, repeat)
    assert.equal(results.length === 0, city === 'Qzxvnnnnqq')
    const p = results[0]
    console.log(
      city,
      cold,
      warm,
      results.length,
      p?.label,
      p?.lat,
      p?.lng,
      p?.zone,
    )
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
} finally {
  await vite.close()
}
