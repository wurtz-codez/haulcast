export type LiveWeather = 'precip' | 'wind'

const tileHost = 'https://weathermaps.weatherapi.com'
export const weatherSourceId = 'live-weather'
export const weatherLegends = {
  precip: `${tileHost}/img/legend_precip_gradient.png`,
  wind: `${tileHost}/img/legend_wind_ms_gradient.png`,
}
const msPerHour = 3_600_000

export function weatherTileUrl(
  layer: LiveWeather,
  timestamp: Date,
  now = new Date(),
) {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  )
  const currentHour = Math.floor(now.getTime() / msPerHour) * msPerHour
  const time = timestamp.getTime()
  if (!(time >= currentHour && time < today + 72 * msPerHour)) return

  const utcHour = timestamp.toISOString().slice(0, 13).replace(/[-T]/g, '')
  return `${tileHost}/${layer}/tiles/${utcHour}/{z}/{x}/{y}.png`
}
