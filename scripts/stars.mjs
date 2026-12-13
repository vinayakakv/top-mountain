// node scripts/stars.mjs path/to/stars.6.json
import { readFileSync, writeFileSync } from "node:fs"
const { features } = JSON.parse(readFileSync(process.argv[2], "utf8"))
const bytes = Buffer.alloc(features.length * 6)
features.forEach(
  (
    {
      geometry: {
        coordinates: [ra, dec],
      },
      properties: { mag, bv },
    },
    i,
  ) => {
    const offset = i * 6
    bytes.writeUInt16LE(Math.round((((ra + 360) % 360) * 65535) / 360), offset)
    bytes.writeInt16LE(Math.round((dec * 32767) / 90), offset + 2)
    bytes.writeInt8(Math.round(mag * 16), offset + 4)
    bytes.writeInt8(Math.round(Number(bv || 0.65) * 32), offset + 5)
  },
)
writeFileSync("public/terrain/stars.bin", bytes)
