const key = "horanadu-weather-v1"
const url =
  "https://api.open-meteo.com/v1/forecast?latitude=13.2861&longitude=75.3739&current=temperature_2m,weather_code,cloud_cover,precipitation,wind_speed_10m,wind_direction_10m&timeformat=unixtime"
export const interval = 15 * 60 * 1000
export async function conditions() {
  let last
  try {
    last = JSON.parse(localStorage.getItem(key))
  } catch {}
  if (
    last &&
    Date.now() - last.saved < interval &&
    Date.now() - last.time < 2 * interval
  )
    return last
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) })
    if (!response.ok) throw Error("Weather unavailable")
    const { current: c } = await response.json()
    const code = c.weather_code
    const name =
      code >= 95
        ? "Thunderstorm"
        : code >= 51
          ? "Rain"
          : code >= 45
            ? "Fog"
            : code >= 2
              ? "Cloudy"
              : "Clear"
    const data = {
      saved: Date.now(),
      time: c.time * 1000,
      name,
      cloud: c.cloud_cover / 100,
      rain: c.precipitation,
      temp: Math.round(c.temperature_2m),
      wind: c.wind_speed_10m,
      direction: c.wind_direction_10m,
    }
    if (
      !Object.values(data).every(
        (x) => typeof x === "string" || Number.isFinite(x),
      ) ||
      Date.now() - data.time > 2 * interval
    )
      throw Error("Stale weather")
    try {
      localStorage.setItem(key, JSON.stringify(data))
    } catch {}
    return data
  } catch {
    return last && Date.now() - last.time < 4 * interval
      ? { ...last, cached: true }
      : null
  }
}
export function preset(name) {
  return {
    name,
    cloud: { Clear: 0, Cloudy: 0.62, Fog: 0.85, Rain: 0.9, Thunderstorm: 1 }[
      name
    ],
    rain: name === "Rain" ? 2 : name === "Thunderstorm" ? 8 : 0,
    wind: 12,
    direction: 255,
  }
}
