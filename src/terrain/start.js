import { palette } from "./palette"
import { apparentSun } from "./sun"
import { joystick } from "./joystick"
import SunCalc from "suncalc"
import { conditions, interval, preset } from "./weather"
import { sky } from "./sky"
const ist = 330 * 60000
const local = () => new Date(Date.now() + ist)
const season = [0.25, 0.11, 0.03, 0, 0.13, 0.6, 0.95, 1, 0.93, 0.82, 0.66, 0.43]
export async function start(root, notify) {
  const controls = root.querySelector(".controls")
  const ui = Object.fromEntries(
    [...root.querySelectorAll("[name]")].map((el) => [el.name, el]),
  )
  const status = root.querySelector(".status")
  let terrain,
    live,
    manual = false,
    loading = true
  try {
    const { model } = await import("./model")
    terrain = await model(
      root.querySelector(".land"),
      !!controls,
      sky(root.querySelector(".sky")),
    )
  } catch {
    status.textContent = "3D unavailable"
    notify({ status: status.textContent })
    if (controls) controls.hidden = true
    root.querySelector(".stage").hidden = true
    return
  }
  const { viewer, regional } = await import("./viewer")
  const panel = viewer(root, ui, terrain, render, notify)
  if (controls) {
    manual = ui.weather.value !== "Live"
    rebuild()
    joystick(root, terrain.move)
  } else {
    root.querySelector(".hero-camera").hidden = false
    root.querySelector(".home-view").onclick = terrain.reset
  }
  root
    .querySelectorAll("[data-zoom]")
    .forEach((b) => (b.onclick = () => terrain.move(0, 0, +b.dataset.zoom)))
  function render() {
    const date = local()
    if (manual) {
      if (ui.date.value && ui.date.validity.valid)
        date.setTime(ui.date.valueAsNumber)
      const [hour, minute] = (ui.time.value || "12:00").split(":").map(Number)
      date.setUTCHours(hour, minute, 0, 0)
    } else if (controls) {
      ui.date.value = date.toISOString().slice(0, 10)
      ui.time.value = date.toISOString().slice(11, 16)
    }
    const i = date.getUTCMonth(),
      p = (date.getUTCDate() - 1) / 31
    const green = season[i] * (1 - p) + season[(i + 1) % 12] * p
    const instant = new Date(+date - ist)
    const geometric = SunCalc.getPosition(instant, 13.2861, 75.3739)
    const sun = apparentSun(geometric)
    const lunar = SunCalc.getMoonPosition(instant, 13.2861, 75.3739)
    const moon = SunCalc.getMoonIllumination(instant)
    const day = Math.min(1, Math.max(0, (geometric.altitude + 0.14) / 0.3))
    const weather = manual ? preset(ui.weather.value) : live || preset("Clear")
    if (controls) {
      if (manual) {
        weather.wind = +ui.wind.value
        weather.direction = +ui.direction.value
      } else {
        ui.wind.value = weather.wind
        ui.direction.value = weather.direction
      }
      const compass = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][
        Math.round(weather.direction / 45) % 8
      ]
      const unknown = !manual && !live
      root.querySelector(".bearing").value = unknown
        ? "—"
        : weather.direction + "° " + compass
      root.querySelector(".speed").value = unknown
        ? "—"
        : weather.wind + " km/h"
    }
    const mode = controls ? ui.style.selectedIndex : 0
    const state = {
      sun,
      lunar,
      moon,
      day,
      green,
      weather,
      mode,
      colours: Object.fromEntries(
        Object.entries(palette).map(([name, value]) => [
          name,
          ui[name]?.value ?? value,
        ]),
      ),
      lightning: ui.lightning?.checked ?? true,
      shadows: ui.shadows?.checked ?? true,
    }
    state.instant = instant
    panel.apply(state)
    terrain.update(state)

    const clock = date.toISOString().slice(11, 16) + " IST"
    status.textContent =
      clock +
      " · " +
      (manual
        ? "Preview · " +
          date.toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            timeZone: "UTC",
          }) +
          " · " +
          weather.name
        : live
          ? (live.cached ? "Cached · " : "") + live.temp + "°C · " + live.name
          : loading
            ? "Updating…"
            : "Weather unavailable")
    notify({ status: status.textContent })
  }
  async function update() {
    live = (await regional()) ?? (await conditions())
    loading = false
    if (!manual) render()
  }
  if (controls) {
    controls.oninput = ({ target }) => {
      panel.schedule()
      if (
        ["date", "time", "weather", "direction", "wind"].includes(target.name)
      ) {
        if (target !== ui.weather && ui.weather.value === "Live")
          ui.weather.value = live?.name || "Clear"
        manual = ui.weather.value !== "Live"
      }
      if (["smooth", "height"].includes(target.name)) {
        rebuild()
      }
      render()
    }
    controls.querySelector(".restore").onclick = () => {
      for (const [name, value] of Object.entries(palette))
        ui[name].value = value
      panel.schedule()
      render()
    }
    controls.querySelector(".reset").onclick = () => {
      manual = false
      controls.reset()
      terrain.reset()
      rebuild()
      panel.sync()
      panel.schedule()
      render()
    }
  }
  function rebuild() {
    terrain.rebuild(+ui.height.value, ui.smooth.checked)
    root.querySelector(".height-value").value =
      (+ui.height.value).toFixed(1) + "×"
  }
  render()
  update()
  setInterval(() => {
    if (!manual && !document.hidden) render()
  }, 60000)
  setInterval(() => {
    if (!document.hidden) update()
  }, interval)
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) update()
  })
}
