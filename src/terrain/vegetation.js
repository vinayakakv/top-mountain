import {
  DataTexture,
  RepeatWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
} from "three"

// Seamless canopy relief. Each overlapping crown covers roughly 7–18 m.
// The red channel stores height for lighting, green stores fine surface grain.
export function canopyTexture() {
  const size = 256
  const pixels = new Uint8Array(size * size * 4)
  let seed = 279
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < 3800; i++) {
    const cx = random() * size,
      cy = random() * size,
      r = 2 + random() * 3
    const height = 110 + random() * 145
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const d = ((x - cx) ** 2 + (y - cy) ** 2) / (r * r)
        if (d >= 1) continue
        const offset = 4 * (((y + size) % size) * size + ((x + size) % size))
        pixels[offset] = Math.max(pixels[offset], height * Math.sqrt(1 - d))
      }
    }
  }
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i + 1] = random() * 255
    pixels[i + 3] = 255
  }
  const texture = new DataTexture(pixels, size, size)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}
