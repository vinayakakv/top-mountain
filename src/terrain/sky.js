import { diskRadius } from "./sun"
// Project distant lights behind the mesh using the camera angles.
export function sky(canvas) {
  const ctx = canvas.getContext("2d")

  let yaw = 0,
    pitch = 0,
    fov,
    centerX,
    state,
    w,
    h
  function glow(x, y, r, colour, alpha) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, colour)
    g.addColorStop(1, colour + "00")
    ctx.globalAlpha = alpha
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)")
  let timer,
    inView = true
  function paint(refresh = true) {
    clearTimeout(timer)
    if (!state || !w || !h) return
    const { sun, lunar, day, weather, moon, mode } = state
    ctx.clearRect(0, 0, w, h)
    if (mode > 1) return

    ctx.save()
    const focal = h / (2 * Math.tan((fov * Math.PI) / 360))
    const animate =
      inView && state.air.twinkle && !reduced.matches && !document.hidden
    const visible = state.dome(
      ctx,
      w,
      h,
      yaw,
      pitch,
      focal,
      state,
      animate ? performance.now() / 1000 : null,
      refresh,
      centerX,
    )
    if (animate && visible) timer = setTimeout(() => paint(false), 67)
    const horizon = h * 0.5 - focal * Math.tan(pitch)
    canvas.parentElement.style.setProperty(
      "--horizon",
      Math.max(0, horizon) + "px",
    )
    for (const body of [sun, lunar]) {
      const isSun = body === sun
      // SunCalc already applies refraction to the moon.
      const radius = isSun ? diskRadius : Math.asin(1737.4 / lunar.distance)
      if (body.altitude <= -radius) continue
      const bearing = body.azimuth + yaw
      const horizontal = Math.cos(body.altitude)
      const vertical = Math.sin(body.altitude)
      const forward = -Math.cos(bearing) * horizontal
      // Use the same east/up/south basis as the directional light and camera.
      const depth = forward * Math.cos(pitch) - vertical * Math.sin(pitch)
      if (depth <= 0) continue
      const projected = focal / depth
      const x = w * centerX - projected * Math.sin(bearing) * horizontal
      const r = projected * Math.tan(radius)
      const y =
        h * 0.5 -
        projected * (vertical * Math.cos(pitch) + forward * Math.sin(pitch))
      if (y - r > h || y + 4 * r < 0 || x + 4 * r < 0 || x - 4 * r > w) continue
      const colour = isSun ? (day < 0.95 ? "#ffaf65" : "#ffce74") : "#dce9f6"
      const intensity =
        (isSun ? 1 : 1 - day * 0.84) * (1 - weather.cloud * 0.44)
      ctx.save()
      ctx.beginPath()
      ctx.rect(x - 4 * r, y - 4 * r, 8 * r, horizon - y + 4 * r)
      ctx.clip()
      glow(
        x,
        y,
        r * 2.9,
        colour,
        0.44 * intensity * (isSun ? sun.visible : moon.fraction),
      )
      ctx.globalAlpha = intensity
      ctx.fillStyle = colour
      ctx.beginPath()
      if (isSun) ctx.arc(x, y, r, 0, Math.PI * 2)
      else {
        // Project the direction toward the Sun into the lunar disc's tangent plane.
        {
          const solarBearing = sun.azimuth + yaw
          const sx = -Math.sin(solarBearing) * Math.cos(sun.altitude)
          const sf = -Math.cos(solarBearing) * Math.cos(sun.altitude)
          const sy = Math.sin(sun.altitude)
          const alignment =
            sy * vertical +
            Math.cos(sun.altitude) *
              horizontal *
              Math.cos(sun.azimuth - lunar.azimuth)
          const dx = sx + alignment * Math.sin(bearing) * horizontal
          const dy =
            -(sy - alignment * vertical) * Math.cos(pitch) -
            (sf - alignment * forward) * Math.sin(pitch)
          ctx.translate(x, y)
          ctx.rotate(Math.atan2(dy, dx) + (moon.phase < 0.5 ? 0 : Math.PI))
          ctx.translate(-x, -y)
        }
        const side = moon.phase < 0.5 ? 1 : -1
        for (let i = 0; i <= 60; i++) {
          const a = (i * Math.PI) / 60
          ctx.lineTo(x + side * r * Math.sin(a), y - r * Math.cos(a))
        }
        for (let i = 60; i >= 0; i--) {
          const a = (i * Math.PI) / 60
          ctx.lineTo(
            x + side * r * Math.sin(a) * (1 - 2 * moon.fraction),
            y - r * Math.cos(a),
          )
        }
      }
      ctx.fill()
      ctx.restore()
    }
    ctx.restore()
  }
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting
    paint()
  }).observe(canvas)
  document.addEventListener("visibilitychange", () => paint())
  reduced.addEventListener("change", () => paint())
  new ResizeObserver(() => {
    const d = Math.min(2, devicePixelRatio)
    w = canvas.clientWidth
    h = canvas.clientHeight
    canvas.width = w * d
    canvas.height = h * d
    ctx.setTransform(d, 0, 0, d, 0, 0)
    paint()
  }).observe(canvas)
  return (data, angle, tilt, verticalFov, shift) => {
    centerX = 0.5 - shift
    fov = verticalFov
    state = data
    yaw = angle
    pitch = tilt
    paint()
  }
}
