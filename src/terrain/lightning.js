import {
  AdditiveBlending,
  CatmullRomCurve3,
  Group,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  TubeGeometry,
  Vector3,
} from "three"

const random = Math.random
function channel(start, end, steps) {
  const points = [start]
  // Midpoint displacement keeps both ends attached as the channel branches.
  function divide(a, b, depth) {
    if (!depth) {
      points.push(b)
      return
    }
    const p = a.clone().lerp(b, 0.5)
    p.addScaledVector(
      new Vector3().randomDirection(),
      a.distanceTo(b) * (0.085 + random() * 0.15),
    )
    divide(a, p, depth - 1)
    divide(p, b, depth - 1)
  }
  divide(start, end, steps)
  return points
}

export function lightning(scene, land) {
  const bolts = new Group()
  const light = new PointLight(0x9dbbff, 0, 3.6)
  scene.add(bolts, light)
  const layers = [
    [0.009, 0xf4faff, 1],
    [0.026, 0x8eb4ff, 0.32],
    [0.067, 0x757eff, 0.09],
  ].map(([radius, color, opacity]) => ({
    radius,
    opacity,
    material: new MeshBasicMaterial({
      color,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  }))
  let remaining = 1.2,
    age = Infinity,
    types = []
  function clear() {
    for (const m of bolts.children) m.geometry.dispose()
    bolts.clear()
    light.intensity = 0
  }
  function path(points, width, delay) {
    const curve = new CatmullRomCurve3(points)
    for (const { radius, material } of layers) {
      const geometry = new TubeGeometry(
        curve,
        points.length * 2,
        radius * width,
        5,
        false,
      )
      const mesh = new Mesh(geometry, material)
      mesh.renderOrder = 10
      mesh.userData.delay = delay
      bolts.add(mesh)
    }
  }
  function strike(cx, cz, base) {
    if (!types.length) types = ["cloud-cloud", "cloud-ground", "ground-cloud"]
    const [type] = types.splice(Math.floor(random() * types.length), 1)
    const angle = random() * 2 * Math.PI
    const origin = new Vector3(cx, base + 0.99 + random() * 0.35, cz)
    const end = new Vector3(
      cx + 1.66 * Math.cos(angle),
      base + 0.42,
      cz + 1.66 * Math.sin(angle),
    )
    if (type === "cloud-cloud") {
      origin.x -= Math.cos(angle) * 0.71
      origin.z -= Math.sin(angle) * 0.71
    } else {
      // Snap to a vertex on the currently smoothed and exaggerated DEM.
      const {
        width,
        height,
        widthSegments: nx,
        heightSegments: nz,
      } = land.parameters
      const x = Math.round((end.x / width + 0.5) * nx),
        z = Math.round((end.z / height + 0.5) * nz)
      end.fromBufferAttribute(land.attributes.position, z * (nx + 1) + x)
    }
    const up = type === "ground-cloud"
    const trunk = channel(up ? end : origin, up ? origin : end, 5)
    path(trunk, 1, 0)
    for (let j = 0; j < 5; j++) {
      const i = 5 + Math.floor(random() * 18)
      const tip = trunk[i].clone().lerp(trunk[i + 8], 0.7)
      tip.x += (random() - 0.5) * 0.86
      tip.z += (random() - 0.5) * 0.86
      path(channel(trunk[i], tip, 3), 0.42 + random() * 0.23, i / 32)
    }
    light.position.copy(origin).lerp(end, 0.58)
    age = 0
    remaining = 3.5 + random() * 5
  }
  function stop() {
    if (bolts.children.length) clear()
    age = Infinity
    remaining = 1.2
  }
  function update(dt, cx, cz, base) {
    remaining -= dt
    if (remaining <= 0) strike(cx, cz, base)
    if (age > 0.78) {
      if (bolts.children.length) clear()
      return 0
    }
    const progress = Math.min(1, age / 0.19)
    const power =
      age < 0.19 ? 0.42 + progress * 0.58 : Math.exp(-5.9 * (age - 0.19))
    for (const m of bolts.children) {
      const index = m.geometry.index
      const fraction = Math.max(
        0,
        (progress - m.userData.delay) / (1 - m.userData.delay),
      )
      m.geometry.setDrawRange(0, Math.floor((index.count * fraction) / 3) * 3)
    }
    for (const layer of layers) layer.material.opacity = layer.opacity * power
    light.intensity = power * 3.8
    age += dt
    return power
  }
  return { update, stop, position: light.position }
}
