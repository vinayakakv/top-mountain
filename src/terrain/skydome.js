const rad = Math.PI / 180
const clamp = (x) => Math.max(0, Math.min(1, x))
export async function catalogue() {
  const res = await fetch("/terrain/stars.bin")
  if (!res.ok) throw Error("Catalogue unavailable")
  const bytes = new DataView(await res.arrayBuffer())
  if (bytes.byteLength !== 5044 * 6) throw Error("Incomplete catalogue")
  const stars = []
  for (let i = 0; i < bytes.byteLength; i += 6) {
    const ra = (bytes.getUint16(i, true) * 2 * Math.PI) / 65535,
      dec = (bytes.getInt16(i + 2, true) * Math.PI) / 65534
    const bv = bytes.getInt8(i + 5) / 32
    stars.push({
      ra,
      dec,
      mag: bytes.getInt8(i + 4) / 16,
      color:
        bv < 0
          ? "#bad4ff"
          : bv < 0.42
            ? "#e2ecff"
            : bv < 0.8
              ? "#fff9eb"
              : bv < 1.3
                ? "#ffdfb3"
                : "#ffbc8c",
    })
  }
  return stars
}
// J2000 to mean equator of date, then local east, up and north.
function horizontal(stars, date) {
  if (stars.epoch === +date) return
  stars.epoch = +date
  const days = +date / 86400000 - 10957.5,
    t = days / 36525
  const lst = (280.46061837 + 360.98564736629 * days + 75.3739) * rad
  const lat = 13.2861 * rad,
    theta = 0.55675 * t * rad,
    z = 0.64062 * t * rad
  for (const s of stars) {
    const x = Math.cos(s.dec) * Math.cos(s.ra + z),
      y = Math.cos(s.dec) * Math.sin(s.ra + z)
    const a = x * Math.cos(theta) - Math.sin(s.dec) * Math.sin(theta)
    const b = x * Math.sin(theta) + Math.sin(s.dec) * Math.cos(theta)
    const u = Math.cos(lst - z) * a + Math.sin(lst - z) * y
    s.e = Math.cos(lst - z) * y - Math.sin(lst - z) * a
    s.n = Math.cos(lat) * b - Math.sin(lat) * u
    s.up = Math.sin(lat) * b + Math.cos(lat) * u
  }
}
export function dome(
  ctx,
  w,
  h,
  yaw,
  pitch,
  focal,
  state,
  seconds,
  refresh,
  centerX,
) {
  const { sun, day, moon, lunar, instant, stars, air, weather } = state
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch)
  const cloud = weather.cloud
  const twilight =
    clamp(1 - Math.abs(sun.altitude + 0.035) / 0.2) * (1 - cloud * 0.78)
  const aerosol = air.aod * (0.85 + 0.003 * air.humidity)
  // Sample a low resolution sky in camera space. Optical depths approximate
  // single scattering in RGB with a forward Mie lobe and Rayleigh phase.
  if (refresh) {
    const buffer = skyBuffer.getContext("2d")
    const img = buffer.createImageData(144, 90)
    const bearing = yaw + sun.azimuth
    const sx = -Math.sin(bearing) * Math.cos(sun.altitude),
      sf = -Math.cos(bearing) * Math.cos(sun.altitude),
      su = Math.sin(sun.altitude)
    const ray = [0.035, 0.115, 0.32],
      warm = [255, 151, 82],
      rose = [230, 95, 143],
      night = [5, 12, 30],
      haze = [194, 219, 236]
    for (let j = 0; j < 90; j++)
      for (let i = 0; i < 144; i++) {
        const r = (((i + 0.5) / 144 - centerX) * w) / focal,
          v = ((0.5 - (j + 0.5) / 90) * h) / focal
        const len = 1 / Math.sqrt(1 + r * r + v * v),
          up = (v * cp - sp) * len
        const mu = Math.min(1, (r * sx + (cp + v * sp) * sf) * len + up * su)
        const path = 1 / Math.sqrt(0.004 + Math.max(0, up) ** 2)
        const low = Math.exp(-Math.max(0, up) * 5)
        const mie = 0.36 / (1.64 - 1.6 * mu) ** 1.5
        const pink = twilight * low ** 2 * (0.28 + 0.65 * Math.max(0, mu))
        const blush = twilight * 0.44 * Math.exp(-(((up - 0.085) / 0.075) ** 2))
        const glow = day * 17 * Math.min(4, mie)
        const grey = clamp(cloud * 0.78 + aerosol * 0.25)
        for (let k = 0; k < 3; k++) {
          const scatter =
            ray[k] * (0.88 + 0.24 * mu * mu) + aerosol * (0.09 + 0.04 * mie)
          const light = 255 * Math.sqrt(1 - Math.exp(-scatter * path * 1.23))
          const blue = light * (1 - grey) + (154 + 13 * k) * grey
          const base = night[k] + low * (10 + 3 * k)
          const rgb =
            base * (1 - day) +
            day * (blue * (1 - low) + haze[k] * low * (1 - 0.34 * cloud))
          img.data[4 * (j * 144 + i) + k] =
            (rgb * (1 - blush) + rose[k] * blush) * (1 - pink) +
            warm[k] * pink +
            glow
        }
        img.data[4 * (j * 144 + i) + 3] = 255
      }
    // Match the fog to the sky in the current viewing direction.
    const row = Math.min(
      89,
      Math.max(0, Math.round(44.5 - (90 * focal * Math.tan(pitch)) / h)),
    )
    const i = 4 * (row * 144 + 72)
    air.horizon = (img.data[i] << 16) + (img.data[i + 1] << 8) + img.data[i + 2]
    buffer.putImageData(img, 0, 0)
  }
  ctx.drawImage(skyBuffer, 0, 0, w, h)
  if (!stars || sun.altitude > -0.055 || !air.brightness) return false
  let visible = false
  horizontal(stars, instant)
  const limit =
    air.magnitude -
    8 * clamp((sun.altitude + 0.24) / 0.185) -
    moon.fraction * clamp(lunar.altitude * 3) * 1.6 -
    cloud * 2
  for (const s of stars) {
    if (s.up <= 0) continue
    const forward = s.n * cy - s.e * sy,
      depth = forward * cp - s.up * sp
    if (depth <= 0) continue
    const x = w * centerX + (focal * (s.e * cy + s.n * sy)) / depth,
      y = h / 2 - (focal * (s.up * cp + forward * sp)) / depth
    if (x < 0 || x > w || y < 0 || y > h) continue
    const mag = s.mag + (1.086 * (0.1 + aerosol)) / Math.max(0.04, s.up)
    const alpha =
      clamp(limit - mag + 0.5) * clamp(1.35 - mag * 0.17) * (1 - cloud ** 4)
    if (alpha <= 0) continue
    visible = true
    const phase = s.ra * 173 + s.dec * 57
    const pulse =
      seconds == null
        ? 1
        : 1 +
          (0.12 + 0.23 * (1 - s.up)) *
            (0.68 * Math.sin(phase + seconds * (5 + s.ra)) +
              0.32 * Math.sin(phase * 11 + seconds * 16))
    const gain = air.brightness * pulse
    const r = Math.max(0.62, 1.54 - 0.18 * mag) * Math.sqrt(gain)
    if (mag < 4.5) {
      const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 3.7)
      glow.addColorStop(0, s.color)
      glow.addColorStop(1, s.color + "00")
      ctx.fillStyle = glow
      ctx.globalAlpha = clamp(alpha * gain * (4.5 - mag) * 0.075)
      ctx.fillRect(x - r * 4, y - r * 4, 8 * r, 8 * r)
    }
    ctx.globalAlpha = clamp(alpha * gain)
    ctx.fillStyle = s.color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  return visible
}

export const skyBuffer = document.createElement("canvas")
skyBuffer.width = 144
skyBuffer.height = 90
