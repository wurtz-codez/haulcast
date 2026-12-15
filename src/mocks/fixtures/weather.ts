import type {
  Coordinates,
  KnownRisk,
  Risk,
  Weather,
} from '@/services/api/contracts'

export const riskLevels: KnownRisk[] = [
  'low',
  'moderate',
  'high',
  'severe',
  'no-travel',
]

export function forecastAt(
  point: Coordinates,
  timestamp: number,
  missing: boolean,
): Weather | null {
  if (missing && point.lng < -94 && point.lat > 36) return null

  const hour = new Date(timestamp).getUTCHours()
  const storm = Math.exp(
    -((point.lng + 91.2 + hour / 48) ** 2 / 3 + (point.lat - 36) ** 2 / 6),
  )
  const snowBand = Math.exp(
    -((point.lng + 95.5) ** 2 / 4 + (point.lat - 39) ** 2 / 2),
  )

  return {
    forecast_time: new Date(
      Math.floor(timestamp / 3600000) * 3600000,
    ).toISOString(),
    wind_mph: Math.round(16 + 28 * storm + 3 * Math.sin(hour / 4)),
    rain_in_hr: Number((0.02 + 0.74 * storm).toFixed(2)),
    snow_in_hr: Number((0.9 * snowBand).toFixed(2)),
  }
}

export function assessWeather(
  weather: Weather | null,
  weight: number,
): { risk: Risk; reasons: string[] } {
  if (!weather) return { risk: 'unknown', reasons: ['Forecast unavailable'] }

  const { wind_mph: wind, rain_in_hr: rain, snow_in_hr: snow } = weather
  const windScore =
    wind >= 55 || (wind >= 45 && weight > 30000)
      ? 4
      : wind >= 45 || (wind >= 35 && weight > 40000)
        ? 3
        : wind >= 35
          ? 2
          : wind >= 25
            ? 1
            : 0
  const rainScore =
    rain > 1 ? 4 : rain >= 0.5 ? 3 : rain >= 0.25 ? 2 : rain >= 0.1 ? 1 : 0
  const snowScore =
    snow > 3 ? 4 : snow >= 2 ? 3 : snow >= 1 ? 2 : snow >= 0.5 ? 1 : 0
  const score = Math.max(windScore, rainScore, snowScore)
  const reasons = [
    ...(score === 0
      ? ['Wind, rain and snow are below elevated risk thresholds.']
      : []),
    ...(windScore === score && score > 0
      ? [`Wind ${wind} mph at ${weight} lb`]
      : []),
    ...(rainScore === score && score > 0 ? [`Rain ${rain} in/hr`] : []),
    ...(snowScore === score && score > 0 ? [`Snow ${snow} in/hr`] : []),
  ]

  return { risk: riskLevels[score], reasons }
}
