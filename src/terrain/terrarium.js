import { decode } from "fast-png"

// Terrarium stores numbers, not display colours. Canvas readback can alter
// the least significant bit of red, which changes the height by 256 metres.
export function decodeElevations(bytes) {
  const { width, height, channels, depth, data } = decode(bytes)
  if (
    width !== 512 ||
    height !== 512 ||
    depth !== 8 ||
    ![3, 4].includes(channels)
  )
    throw Error("Expected a 512px RGB or RGBA Terrarium tile")
  const elevations = new Float32Array(width * height)
  for (let i = 0; i < elevations.length; i++) {
    const offset = i * channels
    elevations[i] =
      data[offset] * 256 + data[offset + 1] + data[offset + 2] / 256 - 32768
  }
  return elevations
}
