import { lightning } from "./lightning"
import { cloudbank } from "./cloudbank"
import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
} from "three"

const fract = (x) => x - Math.floor(x)
const rand = (i) => fract(Math.sin(i * 93.41 + 12) * 3745.13)

function texture(seed, mist = false) {
  const canvas = document.createElement("canvas")
  canvas.width = 384
  canvas.height = 192
  const ctx = canvas.getContext("2d")
  for (let j = 0; j < 310; j++) {
    const k = seed * 1600 + j * 5
    const u = rand(k) * 2 - 1
    const x = 192 + u * 151
    const y = 123 - 68 * (1 - u * u) * rand(k + 1) + 12 * rand(k + 2)
    const r = mist ? 40 + rand(k + 3) * 12 : 16 + rand(k + 3) * 22
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    const color = y < 92 ? "#f5f6f1" : y < 115 ? "#d3dee2" : "#92acbe"
    g.addColorStop(0, mist ? "#cbe1eb15" : color + "65")
    g.addColorStop(0.6, mist ? "#bad8e507" : color + "2e")
    g.addColorStop(1, color + "00")
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  return map
}

export function atmosphere(scene, canvas, land, draw) {
  const group = new Group()
  scene.add(group)
  const textures = [texture(1), texture(2)]
  const mist = texture(3, true)
  const bolt = lightning(scene, land)
  const playground = !!canvas.closest(".playground")
  const bank = cloudbank(bolt.position, playground)
  let volumetric = false
  const clouds = Array.from({ length: 16 }, (_, cloudsIndex) => {
    const sprite = new Sprite(
      new SpriteMaterial({ transparent: true, depthWrite: false }),
    )
    sprite.material.map = textures[cloudsIndex % 2]
    group.add(sprite)
    return sprite
  })
  const drops = new Float32BufferAttribute(
    new Float32Array((playground ? 1260 : 420) * 6),
    3,
  )
  const geo = new BufferGeometry()
  geo.setAttribute("position", drops)
  const streaks = new LineSegments(
    geo,
    new LineBasicMaterial({
      color: 0xbcdbed,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    }),
  )
  streaks.frustumCulled = false
  group.add(streaks)
  const reduced = matchMedia("(prefers-reduced-motion: reduce)")
  let regional
  let visible = false,
    frame = 0,
    last = 0,
    elapsed = 0,
    east = 0,
    south = 0,
    state
  function paint(dt) {
    const { day, weather: w, scale } = state
    const storm = w.name === "Thunderstorm",
      rain = w.name === "Rain",
      fog = w.name === "Fog"
    // Wind is reported FROM clockwise degrees north. +X is east and +Z south.
    const angle = (w.direction * Math.PI) / 180
    const vx = -Math.sin(angle) * w.wind,
      vz = Math.cos(angle) * w.wind
    // Accelerate cloud motion for the scale of the diorama, preserving direction.
    elapsed += dt
    const drift = 0.21 / (12 + w.wind)
    east += dt * vx * drift
    south += dt * vz * drift
    const altitude = (metres) => ((metres - 1160) * scale) / 1000
    const deck = state.air?.base ?? (storm ? 1250 : 1330)
    const cx = 0.63 * Math.sin(east * 0.9),
      cz = 0.63 * Math.sin(south * 0.9)
    const active = storm && !reduced.matches && state.lightning
    if (!active) bolt.stop()
    const flash = active ? bolt.update(dt, cx, cz, altitude(deck)) : 0
    volumetric = storm || rain || fog
    if (volumetric)
      bank.update({
        rain: w.rain ?? 0,
        east,
        south,
        storm,
        fog,
        scale,
        deck,
        flash,
        vx,
        vz,
        cx,
        cz,
      })
    clouds.forEach((c, i) => {
      c.visible =
        !volumetric && i < Math.round((w.layers?.[0].cover ?? w.cloud) * 10)
      if (!c.visible) return
      // Lower wisps drift more slowly and rise independently, even in still air.
      const layer = rand(i + 80)
      const phase = elapsed * (0.24 + 0.14 * layer) + i * 2.4
      const speed = 0.86 + layer * 0.42
      const x = fract(
        rand(i + 10) + (east * speed + 0.11 * Math.sin(phase)) / 5.2,
      )
      const z = fract(
        rand(i + 30) + (south * speed + 0.09 * Math.cos(phase)) / 5.2,
      )
      const fade = Math.min(1, 8 * Math.min(x, z, 1 - x, 1 - z))
      const width = 1.75 + rand(i + 60) * 0.85 + 0.1 * Math.sin(phase)
      c.scale.set(width, width * 0.42, 1)
      const metres =
        (state.air?.base ?? 1710) + layer * 315 + 42 * Math.sin(phase)
      c.position.set((x - 0.5) * 5.2, altitude(metres), (z - 0.5) * 5.2)
      c.material.opacity = fade * 0.64
      c.material.color.setScalar(0.37 + 0.63 * day)
    })
    regional?.(state, dt, elapsed, clouds, volumetric, deck)
    const amount = Math.min(
      420,
      Math.round(w.rain * 55) + (rain || storm ? 90 : 0),
    )
    const count = playground ? amount * 3 : amount
    geo.setDrawRange(0, count * 2)
    streaks.visible = amount > 0
    for (let i = 0; i < count; i++) {
      const fall = fract(rand(i + 95) + elapsed * (0.6 + rand(i) * 0.4))
      const x =
        (fract(rand(i + 719) + fall * vx * 0.003) - 0.5) *
        (i % 3 === 0 || !playground ? 4.9 : 25)
      const z =
        (fract(rand(i + 1235) + fall * vz * 0.003) - 0.5) *
        (i % 3 === 0 || !playground ? 5.6 : 25)
      const y = altitude(deck + 110 - fall * (deck + 110 - 810))
      drops.setXYZ(i * 2, x, y, z)
      drops.setXYZ(
        i * 2 + 1,
        x + vx * 0.0009,
        y - (playground ? 0.057 : 0.105),
        z + vz * 0.0009,
      )
    }
    drops.needsUpdate = true
  }
  function animate(t) {
    frame = 0
    if (
      !visible ||
      !state ||
      !group.visible ||
      reduced.matches ||
      document.hidden
    )
      return
    if (t - last >= 42) {
      paint(Math.min(0.1, (t - last) / 1000))
      last = t
      draw()
    }
    frame = requestAnimationFrame(animate)
  }
  function restart() {
    if (!frame) animate(performance.now())
  }
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
    restart()
  }).observe(canvas)
  reduced.addEventListener("change", () => {
    if (reduced.matches && state && group.visible) {
      paint(0)
      draw()
    }
    restart()
  })
  document.addEventListener("visibilitychange", restart)
  function update(data) {
    state = data
    if (data.banks && !regional) regional = data.banks(group, textures, mist)
    bank.setLighting(data)
    const w = data.weather
    group.visible =
      data.mode < 2 &&
      (w.grid?.some((p) => p.cloud > 0 || p.rain > 0 || p.name === "Fog") ||
        w.cloud > 0 ||
        w.rain > 0 ||
        ["Fog", "Rain", "Thunderstorm"].includes(w.name))
    if (!group.visible) {
      bolt.stop()
      return
    }
    paint(0)
    restart()
  }
  return {
    update,
    render(renderer, camera) {
      if (group.visible && volumetric) bank.render(renderer, scene, camera)
      else renderer.render(scene, camera)
    },
  }
}
