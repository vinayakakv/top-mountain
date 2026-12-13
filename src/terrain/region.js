import { decodeElevations } from "./terrarium"
import { blur } from "./smooth"
import { BufferGeometry, Float32BufferAttribute, Mesh } from "three"

// Local coordinates are kilometres, with +Z pointing south.
const latitude = 13.2861111111,
  longitude = 75.3738888889
const zoom = 11,
  tiles = 2 ** zoom
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
function axis(n, half, inner, outer) {
  const pad = inner + outer
  const a = []
  for (let i = -pad; i <= n + pad; i++) {
    const t = Math.max(-i, i - n, 0) / inner
    const edge =
      t > 1
        ? 12 + 88 * (((t - 1) * inner) / outer) ** 1.4
        : half + (12 - half) * t * (0.52 + 0.48 * t)
    a.push(i < 0 ? -edge : i > n ? edge : half * ((2 * i) / n - 1))
  }
  return a
}
function interpolate(data, n, x, y) {
  const i = Math.min(n - 2, Math.floor(x)),
    j = Math.min(n - 2, Math.floor(y))
  const k = i + n * j,
    dx = x - i,
    dy = y - j
  return (
    (data[k] * (1 - dx) + data[k + 1] * dx) * (1 - dy) +
    (data[k + n] * (1 - dx) + data[k + n + 1] * dx) * dy
  )
}
async function tile(x, y) {
  const response = await fetch("/terrain/" + x + "-" + y + ".png", {
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw Error("Missing elevation tile")
  return decodeElevations(new Uint8Array(await response.arrayBuffer()))
}

export async function region(
  scene,
  centre,
  material,
  draw,
  report,
  compact = false,
) {
  const buf = new DataView(
    await (await fetch("/terrain/region.bin")).arrayBuffer(),
  )
  const low = Float32Array.from({ length: 161 ** 2 }, (_, i) =>
    buf.getUint16(3 * i, true),
  )
  const mask = Float32Array.from(low, (_, i) => buf.getUint8(3 * i + 2) / 255)
  const far = new DataView(
    await (await fetch("/terrain/horizon.bin")).arrayBuffer(),
  )
  const n = 501
  if (far.byteLength !== n * n * 4) throw Error("Invalid regional terrain")
  const horizon = Float32Array.from({ length: n * n }, (_, i) =>
    far.getUint16(4 * i, true),
  )
  const open = Float32Array.from(
    horizon,
    (_, i) => far.getUint8(4 * i + 2) / 255,
  )
  const water = Float32Array.from(
    horizon,
    (_, i) => far.getUint8(4 * i + 3) / 255,
  )
  // Keep the same footprint and seam, with fewer distant vertices in the hero.
  const inner = compact ? 78 : 132,
    outer = compact ? 68 : 146,
    pad = inner + outer
  const xs = axis(166, 2.5, inner, outer),
    zs = axis(188, 2.89, inner, outer),
    w = xs.length,
    h = zs.length
  const geo = new BufferGeometry(),
    indices = []
  const p = new Float32BufferAttribute(new Float32Array(w * h * 3), 3)
  const grass = new Float32BufferAttribute(new Float32Array(w * h), 1)
  const lake = new Float32BufferAttribute(new Float32Array(w * h), 1)
  const heights = new Float32Array(w * h),
    border = [],
    requests = new Map()
  const px = xs.map((x) => tiles * ((longitude + x / 108.36 + 180) / 360))
  const py = zs.map(
    (z) =>
      (tiles *
        (1 -
          Math.asinh(Math.tan(((latitude - z / 110.63) * Math.PI) / 180)) /
            Math.PI)) /
      2,
  )
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i,
        x = xs[i],
        z = zs[j]
      if (
        i < w - 1 &&
        j < h - 1 &&
        !(i >= pad && i < pad + 166 && j >= pad && j < pad + 188)
      )
        indices.push(k, k + w, k + 1, k + 1, k + w, k + w + 1)
      const dist = Math.max(Math.abs(x) - 2.5, Math.abs(z) - 2.89)
      const radius = Math.max(Math.abs(x), Math.abs(z))
      const u = clamp(80 + x / 0.15, 0, 160),
        v = clamp(80 + z / 0.15, 0, 160)
      const blend = clamp(radius - 11, 0, 1)
      const hx = clamp(250 + x / 0.4, 0, 500),
        hz = clamp(250 + z / 0.4, 0, 500)
      heights[k] =
        interpolate(low, 161, u, v) * (1 - blend) +
        blend * interpolate(horizon, n, hx, hz)
      if (dist < -1e-6) continue
      p.setXYZ(k, x, 0, z)
      const regional = clamp((radius - 9) / 3, 0, 1)
      grass.setX(
        k,
        interpolate(mask, 161, u, v) * (1 - regional) +
          regional * interpolate(open, n, hx, hz),
      )
      lake.setX(k, interpolate(water, n, hx, hz) * clamp(dist, 0, 1))
      if (dist < 0.32) {
        const index = clamp(j - pad, 0, 188) * 167 + clamp(i - pad, 0, 166)
        const blend = clamp(1 - dist / 0.32, 0, 1)
        border.push([k, index, blend])
        grass.setX(
          k,
          grass.getX(k) * (1 - blend) +
            centre.attributes.feather.getX(index) * blend,
        )
      }
      if (radius >= 12) continue
      const tx = Math.floor(px[i]),
        ty = Math.floor(py[j]),
        id = tx + tiles * ty
      if (!requests.has(id)) requests.set(id, { tx, ty, points: [] })
      requests.get(id).points.push(k)
    }
  geo.setIndex(indices)
  geo.setAttribute("position", p)
  geo.setAttribute("grass", grass)
  geo.setAttribute("water", lake)
  geo.setAttribute("feather", grass)
  const mesh = new Mesh(geo, material)
  mesh.receiveShadow = true
  scene.add(mesh)
  // Smooth after stitching, so each filter window can span tile boundaries.
  let filtered
  function rebuild(scale, soft) {
    if (soft && !filtered) filtered = blur(blur(heights, 1, w), w, h)
    const surface = soft ? filtered : heights
    for (let k = 0; k < surface.length; k++) {
      // Preserve ridge definition as vertex spacing increases in the distance.
      const d2 = p.getX(k) ** 2 + p.getZ(k) ** 2
      const softness = clamp((d2 - 144) / 1400, 0, 0.78)
      const height = surface[k] + (heights[k] - surface[k]) * softness
      p.setY(k, ((height - 1160) * scale) / 1000 - Math.max(0, d2 - 16) / 12742)
    }
    for (const [k, i, t] of border)
      p.setY(k, p.getY(k) * (1 - t) + centre.attributes.position.getY(i) * t)
    p.needsUpdate = true
    geo.computeVertexNormals()
    // Use identical edge normals on both meshes to avoid a lighting seam.
    for (const [k, i, weight] of border)
      if (weight > 0.99999)
        geo.attributes.normal.copyAt(k, centre.attributes.normal, i)
    geo.computeBoundingSphere()
  }
  let loaded = 0
  async function stream() {
    const list = [...requests.values()].sort(
      (a, b) => b.points.length - a.points.length,
    )
    const total = list.length
    report(0, total, false)
    async function worker() {
      while (list.length) {
        const { tx, ty, points } = list.shift()
        try {
          const dem = await tile(tx, ty)
          for (const k of points) {
            const x = clamp((px[k % w] - tx) * 512 - 0.5, 0, 511)
            const y = clamp((py[Math.floor(k / w)] - ty) * 512 - 0.5, 0, 511)
            const value = interpolate(dem, 512, x, y)
            if (value > 0 && value < 3000) {
              const t = clamp(
                12 - Math.max(Math.abs(p.getX(k)), Math.abs(p.getZ(k))),
                0,
                1,
              )
              heights[k] += (value - heights[k]) * t
            }
          }
        } catch {
          continue
        } // Keep the local overview for missing tiles.
        filtered = undefined
        report(++loaded, total, false)
        draw()
      }
    }
    await Promise.all([worker(), worker(), worker()])
    report(loaded, total, true)
  }
  return { rebuild, stream, mesh }
}
