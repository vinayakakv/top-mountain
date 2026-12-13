import { dismissOnTap } from "../dismiss"
import { banks } from "./banks"
import { catalogue, dome } from "./skydome"
import { interval } from "./weather"
const points = Array.from({ length: 25 }, (_, i) => [
  13.2861 + ((Math.floor(i / 5) - 2) * 45) / 110.63,
  75.3739 + (((i % 5) - 2) * 45) / 108.36,
])
const layers = ["850hPa", "700hPa", "300hPa"]
const fields = [
  "temperature_2m",
  "dew_point_2m",
  "relative_humidity_2m",
  "visibility",
  "weather_code",
  "precipitation",
  "cloud_cover",
  "cloud_cover_low",
  "cloud_cover_mid",
  "cloud_cover_high",
  ...["10m", ...layers].flatMap((x) => [
    "wind_speed_" + x,
    "wind_direction_" + x,
  ]),
]
const forecast =
  "https://api.open-meteo.com/v1/forecast?" +
  new URLSearchParams({
    latitude: points.map((p) => p[0].toFixed(4)),
    longitude: points.map((p) => p[1].toFixed(4)),
    current: fields,
    timeformat: "unixtime",
  })
const quality =
  "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=13.2861&longitude=75.3739&current=aerosol_optical_depth&timeformat=unixtime"
async function cached(key, url, ttl, parse) {
  let prior
  try {
    prior = JSON.parse(localStorage.getItem(key))
  } catch {}
  if (prior && Date.now() - prior.saved < ttl) return prior.data
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) throw Error()
    const data = parse(await res.json())
    try {
      localStorage.setItem(key, JSON.stringify({ data, saved: Date.now() }))
    } catch {}
    return data
  } catch {
    return prior && Date.now() - prior.saved < 4 * ttl
      ? { ...prior.data, cached: true }
      : null
  }
}
function sample({ current: c, elevation }) {
  if (
    !Number.isFinite(c.temperature_2m) ||
    !Number.isFinite(c.weather_code) ||
    !Number.isFinite(c.cloud_cover) ||
    Date.now() - c.time * 1000 > 2 * interval
  )
    throw Error()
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
  const wind = c.wind_speed_10m ?? 0,
    direction = c.wind_direction_10m ?? 0
  return {
    name,
    cloud: c.cloud_cover / 100,
    rain: c.precipitation ?? 0,
    temp: Math.round(c.temperature_2m),
    wind,
    direction,
    humidity: c.relative_humidity_2m,
    visibility: c.visibility == null ? null : c.visibility / 1000,
    base:
      c.dew_point_2m == null
        ? null
        : Math.round(
            (elevation ?? 1160) +
              125 * Math.max(0, c.temperature_2m - c.dew_point_2m),
          ),
    layers: ["low", "mid", "high"].map((k, i) => ({
      cover: (c["cloud_cover_" + k] ?? (i ? 0 : c.cloud_cover)) / 100,
      wind: c["wind_speed_" + layers[i]] ?? wind,
      direction: c["wind_direction_" + layers[i]] ?? direction,
    })),
  }
}
export async function regional() {
  const [area, air] = await Promise.all([
    cached("ghats-grid-v4", forecast, interval, (rows) => {
      const grid = rows.map(sample)
      if (grid.length !== points.length) throw Error()
      return { ...grid[12], grid }
    }),
    cached("ghats-air-v1", quality, 4 * interval, ({ current: c }) => {
      if (
        !Number.isFinite(c.aerosol_optical_depth) ||
        Date.now() - c.time * 1000 > 7200000
      )
        throw Error()
      return { aod: c.aerosol_optical_depth }
    }),
  ])
  return area && { ...area, aod: air?.aod, airCached: air?.cached }
}
function airDefaults(w) {
  return {
    base: w.base ?? (w.name === "Fog" ? 1100 : w.rain ? 1280 : 1710),
    humidity: w.humidity ?? Math.round(53 + 43 * w.cloud),
    visibility:
      w.visibility ?? (w.name === "Fog" ? 3 : w.rain ? 12 : 64 - 25 * w.cloud),
    aod: w.aod ?? 0.14,
    magnitude: 6,
  }
}
export function viewer(root, ui, terrain, render, notify) {
  let stars,
    failed = false
  catalogue()
    .then((data) => {
      stars = data
      render()
    })
    .catch(() => {
      failed = true
      render()
    })

  if (!root.classList.contains("playground")) {
    const sync = () => {
      const { yaw, pitch, zoom, shift } = terrain.camera()
      notify({ camera: { yaw, pitch, zoom, shift } })
    }
    terrain.restore(new URLSearchParams(location.search), sync)
    sync()
    return {
      sync,
      apply(state) {
        const air = {
          ...airDefaults(state.weather),
          brightness: 1.6,
          twinkle: true,
        }
        Object.assign(state, { air, stars, dome, banks })
      },
    }
  }

  const form = root.querySelector(".controls")
  const params = new URLSearchParams(location.search)
  if (
    !params.has("weather") &&
    ["date", "time", "wind", "direction"].some((k) => params.has(k))
  )
    params.set("weather", "Clear")
  const toggle = document.querySelector("#toggle"),
    look = document.querySelector("#look")
  const groups = [...form.querySelectorAll("details")]
  const airKeys = ["aod", "base", "visibility", "humidity", "magnitude"]
  const today = new Date(Date.now() + 19800000).toISOString()
  ui.date.defaultValue = today.slice(0, 10)
  ui.time.defaultValue = today.slice(11, 16)
  for (const [key, el] of Object.entries(ui)) {
    const v = params.get(key)
    if (v === null) continue
    if (el.type === "checkbox") {
      if (["0", "1"].includes(v)) el.checked = v === "1"
      continue
    }
    const old = el.value
    el.value = v
    if (
      !el.value ||
      !el.validity.valid ||
      (el.type === "color" && !/^#[a-f0-9]{6}$/i.test(v))
    )
      el.value = old
  }
  if (params.has("sections"))
    for (const g of groups)
      g.open = params.get("sections").split(",").includes(g.id)
  form.hidden = params.get("panel") !== "1"
  toggle.setAttribute("aria-expanded", String(!form.hidden))
  let timer
  function save() {
    clearTimeout(timer)
    const q = new URLSearchParams(location.search)
    for (const [name, el] of Object.entries(ui)) {
      if (
        (ui.weather.value === "Live" &&
          ["date", "time", "wind", "direction"].includes(name)) ||
        !el.value ||
        !el.validity.valid
      )
        q.delete(name)
      else q.set(name, el.type === "checkbox" ? Number(el.checked) : el.value)
    }
    const camera = terrain.camera()
    for (const key of [
      "yaw",
      "pitch",
      "zoom",
      "shift",
      "anchorYaw",
      "anchorPitch",
      "view",
    ]) {
      if (camera[key] === undefined) q.delete(key)
      else q.set(key, camera[key])
    }
    q.set("panel", Number(!form.hidden))
    q.set(
      "sections",
      groups
        .filter((g) => g.open)
        .map((g) => g.id)
        .join(","),
    )
    history.replaceState(history.state, "", "?" + q + location.hash)
  }
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(save, 150)
  }
  terrain.restore(params, schedule)
  function sync() {
    look.setAttribute("aria-pressed", String(terrain.camera().view === "look"))
    look.textContent =
      terrain.camera().view === "look" ? "Orbit" : "Look around"
  }
  sync()
  look.onclick = () => {
    terrain.look()
    sync()
    save()
  }
  function setPanel(open, focus = true) {
    form.hidden = !open
    toggle.setAttribute("aria-expanded", String(open))
    if (focus) (open ? form : toggle).focus({ preventScroll: true })
    save()
  }
  toggle.onclick = () => setPanel(form.hidden)
  form.querySelector(".close").onclick = () => setPanel(false)
  document.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      !form.hidden &&
      !event.defaultPrevented &&
      !document.querySelector("dialog[open]")
    ) {
      event.preventDefault()
      setPanel(false)
    }
  })
  dismissOnTap(
    form,
    () => !form.hidden,
    () => setPanel(false, false),
    toggle,
  )
  for (const g of groups) g.ontoggle = schedule
  form.onsubmit = (e) => e.preventDefault()
  form.querySelector(".auto").onclick = () => {
    for (const k of airKeys) ui[k].value = ""
    ui.brightness.value = ui.brightness.defaultValue
    ui.twinkle.checked = ui.twinkle.defaultChecked
    render()
    save()
  }
  const share = form.querySelector(".share")
  share.onclick = async () => {
    save()
    try {
      await navigator.clipboard.writeText(location.href)
      share.textContent = "Copied"
      setTimeout(() => (share.textContent = "Copy link"), 1800)
    } catch {
      prompt("Copy this link", location.href)
    }
  }
  return {
    schedule,
    sync,
    apply(state) {
      const w = state.weather
      const defaults = airDefaults(w)
      const air = {
        brightness: +ui.brightness.value,
        twinkle: ui.twinkle.checked,
      }
      form.querySelector(".intensity").value = air.brightness.toFixed(1) + "×"
      for (const k of airKeys) {
        const el = ui[k]
        el.placeholder = String(+defaults[k].toFixed(2))
        air[k] = el.value && el.validity.valid ? el.valueAsNumber : defaults[k]
      }
      air.fixedBase = !!ui.base.value && ui.base.validity.valid
      form.querySelector(".report").textContent = [
        w.grid ? w.grid.length + " forecast points" : "Simulated weather",
        air.fixedBase
          ? "Custom base"
          : w.base != null
            ? "Estimated LCL"
            : "Preset base",
        ui.aod.value
          ? "Custom AOD"
          : w.aod == null
            ? "Estimated AOD"
            : w.airCached
              ? "Cached CAMS"
              : "CAMS",
        failed
          ? "Stars unavailable"
          : stars
            ? "XHIP · 5,044 stars"
            : "Loading stars",
      ].join(" · ")
      Object.assign(state, { air, stars, dome, banks })
    },
  }
}
