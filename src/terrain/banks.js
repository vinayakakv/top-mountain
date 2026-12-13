import { CanvasTexture, Sprite, SpriteMaterial, Color } from "three"
const clamp = (x) => Math.min(1, Math.max(0, x))
const random = (i) => (((Math.sin(i * 48.7) * 40519) % 1) + 1) % 1
function sample(grid, x, z, fn) {
  const a = 4 * clamp(0.5 + x / 180),
    b = 4 * clamp(0.5 - z / 180)
  const i = Math.min(3, Math.floor(a)),
    j = Math.min(3, Math.floor(b))
  const k = i + 5 * j
  const row = (n) => fn(grid[n]) * (1 - a + i) + fn(grid[n + 1]) * (a - i)
  return row(k) * (1 - b + j) + row(k + 5) * (b - j)
}
function curtain() {
  const canvas = document.createElement("canvas")
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext("2d")
  for (let x = 0; x < 128; x++) {
    const g = ctx.createLinearGradient(x, 0, x, 128)
    g.addColorStop(0, "#fff0")
    g.addColorStop(0.24, "#fff")
    g.addColorStop(1, "#fff0")
    ctx.globalAlpha = Math.sin((Math.PI * x) / 128) * (0.35 + random(x) * 0.6)
    ctx.fillStyle = g
    ctx.fillRect(x, 0, 1, 128)
  }
  return new CanvasTexture(canvas)
}
export function banks(group, textures, mist) {
  const rain = curtain()
  function sprite(map) {
    const s = new Sprite(
      new SpriteMaterial({
        map,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    )
    // Fade large billboards before they cross the observer. Using depth
    // here also catches grazing views where the centre is off to one side.
    s.onBeforeRender = (_renderer, _scene, camera) => {
      const m = camera.matrixWorldInverse.elements
      const { x, y, z } = s.position
      const depth = -(m[2] * x + m[6] * y + m[10] * z + m[14])
      const near = clamp((depth - 3) / Math.max(5, s.scale.x * 0.44))
      const far = clamp(1.22 - depth / s.userData.range)
      s.material.opacity = s.userData.alpha * near * near * (3 - 2 * near) * far
    }
    group.add(s)
    return s
  }
  const cells = Array.from({ length: 300 }, (_, i) => {
    const layer = i % 3,
      x = ((Math.floor(i / 3) % 10) + random(i + 1)) * 20 - 100,
      z = (Math.floor(i / 30) + random(i + 87)) * 20 - 100
    return {
      layer,
      variation: random(i + 154),
      flash: 0,
      x,
      z,
      cloud: sprite(textures[i % 2]),
      veil: layer === 0 ? sprite(rain) : null,
      width: 17 + random(i + 33) * 17,
    }
  })
  let nextShadow = 0
  return (state, dt, elapsed, local, bank, deck) => {
    const { weather: w, air, scale, day, sun, lunar, moon, shadowMap } = state
    const grid = w.grid
    const lit = sun.altitude > 0 ? sun : lunar
    const shadow =
      state.shadows &&
      lit.altitude > 0.02 &&
      (dt === 0 || elapsed >= nextShadow)
    const ctx = shadowMap.image.getContext("2d")
    if (shadow) {
      ctx.clearRect(0, 0, 384, 384)
      nextShadow = elapsed + 0.28
    }
    function cast(x, z, y, width, opacity, map) {
      if (!shadow) return
      const shift = Math.max(0, y) / Math.tan(lit.altitude)
      const u = x + Math.sin(lit.azimuth) * shift,
        v = z - Math.cos(lit.azimuth) * shift
      ctx.globalAlpha = clamp(opacity)
      ctx.drawImage(
        map.image,
        ((u + 100 - width * 0.5) * 384) / 200,
        ((v + 100 - width * 0.32) * 384) / 200,
        (width * 384) / 200,
        (width * 0.64 * 384) / 200,
      )
    }
    for (const c of local)
      if (c.visible)
        cast(
          c.position.x,
          c.position.z,
          c.position.y,
          c.scale.x,
          c.material.opacity,
          c.material.map,
        )
    if (bank && w.name !== "Fog")
      cast(0, 0, ((deck - 1160) * scale) / 1000, 6, 0.96, textures[0])
    const tint = new Color(0x52668a)
      .multiplyScalar(0.42 + moon.fraction * clamp(lunar.altitude * 3))
      .lerp(new Color(0xfffcf4), day)
    tint.lerp(
      new Color(0xff997a),
      0.55 * clamp(1 - Math.abs(sun.altitude) / 0.18),
    )
    for (const c of cells) {
      const { layer, cloud, veil, width } = c
      const value = (fn) => (grid ? sample(grid, c.x, c.z, fn) : fn(w))
      const wind = (fn) => value((p) => fn(p.layers?.[layer] ?? p))
      const vx = wind((p) => -Math.sin((p.direction * Math.PI) / 180) * p.wind)
      const vz = wind((p) => Math.cos((p.direction * Math.PI) / 180) * p.wind)
      c.x = ((c.x + 300 + vx * dt * 0.006) % 200) - 100
      c.z = ((c.z + 300 + vz * dt * 0.006) % 200) - 100
      const { x, z } = c
      const edge = clamp((100 - Math.max(Math.abs(x), Math.abs(z))) / 10)
      const wet = value((p) =>
        Math.max(
          p.rain,
          p.name === "Thunderstorm" ? 2 : p.name === "Rain" ? 0.3 : 0,
        ),
      )
      const storm =
        layer === 0 ? value((p) => (p.name === "Thunderstorm" ? 1 : 0)) : 0
      const fog = layer === 0 && value((p) => (p.name === "Fog" ? 1 : 0)) > 0.4
      const cover = wind((p) => p.cover ?? p.cloud * [1, 0.65, 0.45][layer])
      const opacity =
        edge * clamp(Math.max(cover, layer ? 0 : wet * 0.45, fog ? 0.8 : 0))
      if (veil) veil.visible = false
      cloud.visible = opacity > 0.015 && !(fog && w.name === "Fog")
      if (!cloud.visible) continue
      const base = air.fixedBase ? air.base : value((p) => p.base ?? air.base)
      const y =
        (((layer === 0
          ? base
          : Math.max(base + 800, layer === 1 ? 3500 : 8400)) -
          1160) *
          scale) /
        1000
      const height = fog
        ? 0.8 + c.variation
        : layer === 2
          ? 1.3
          : 2.4 + Math.min(2, wet) + storm * (2 + c.variation * 5)
      cloud.position.set(
        x,
        y + height * 0.22 + (c.variation - 0.5) * (fog ? 0.65 : 1.5),
        z,
      )
      cloud.scale.set(width * (fog ? 0.65 : 1), height, 1)
      cloud.material.map = fog ? mist : textures[layer % 2]
      cloud.material.color.copy(tint).multiplyScalar(1 - 0.55 * clamp(wet / 4))
      if (!dt || !state.lightning) c.flash = 0
      else if (
        !layer &&
        wet > 0 &&
        value((p) => (p.name === "Thunderstorm" ? 1 : 0)) > 0.35 &&
        Math.random() < dt * 0.018
      )
        c.flash = 1
      else c.flash = Math.max(0, c.flash - dt * 5)
      if (c.flash) cloud.material.color.lerp(new Color(0xdde3ff), c.flash)
      cloud.userData.range =
        Math.max(24, Math.min(130, air.visibility * 1.5)) + layer * 20
      // Keep flat distant layers beyond the ray-marched deck.
      const distant = bank ? clamp((Math.hypot(x, z) - 15) / 13) : 1
      cloud.userData.alpha =
        opacity * distant * (fog ? 0.36 : layer === 2 ? 0.45 : 0.83)
      cast(x, z, y, width, cloud.userData.alpha, cloud.material.map)
      if (veil && wet > 0.05) {
        veil.visible = true
        const length = Math.max(0.5, y + 1.5 * scale)
        veil.position.set(x, y - length * 0.37, z)
        veil.scale.set(width * 0.72, length, 1)
        veil.material.color.copy(tint).multiplyScalar(0.45)
        veil.userData.range = cloud.userData.range
        veil.userData.alpha =
          clamp(wet * 0.35) * edge * (0.35 + c.variation * 0.4)
      }
    }
    if (shadow) shadowMap.needsUpdate = true
  }
}
