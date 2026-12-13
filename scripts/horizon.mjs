// node scripts/horizon.mjs CACHE_DIR with GDAL on PATH.
// Mapterhorn https://tiles.mapterhorn.com/{z}/{x}/{y}.webp saved as x-y.webp
// z9 x361..364 y235..238, z11 x1452..1453 y947..948.
// ESA WorldCover 2021 v200 Map GeoTIFFs N12E072 and N12E075 saved as TILE.tif.
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import sharp from "sharp"
const dir = process.argv[2]
const dest = "public/terrain/"
function readCover(name, start, width) {
  const file = join(dir, name + ".raw")
  execFileSync("gdal_translate", [
    "-q",
    "-of",
    "ENVI",
    "-srcwin",
    start,
    9500,
    width,
    22000,
    join(dir, name + ".tif"),
    file,
  ])
  return readFileSync(file)
}
const west = readCover("N12E072", 29200, 6800),
  east = readCover("N12E075", 0, 15800)
async function load(x, y) {
  const { data, info } = await sharp(join(dir, x + "-" + y + ".webp"))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.width !== 512 || info.height !== 512 || info.channels !== 3)
    throw Error("Invalid Mapterhorn tile")
  return data
}
// Store the four detailed tiles as lossless PNG so browser colour conversion
// and canvas privacy noise cannot change the numeric Terrarium samples.
for (let x = 1452; x <= 1453; x++)
  for (let y = 947; y <= 948; y++) {
    const rgb = await load(x, y)
    await sharp(rgb, { raw: { width: 512, height: 512, channels: 3 } })
      .png()
      .toFile(dest + x + "-" + y + ".png")
  }
const tiles = {}
for (let x = 361; x <= 364; x++)
  for (let y = 235; y <= 238; y++) tiles[x + "-" + y] = await load(x, y)
const n = 501
const data = Buffer.alloc(n * n * 4)
const mix = new Float32Array(256)
// Open vegetation gets the seasonal palette. Partially blend shrubs and fields.
mix[30] = 1
mix[20] = 0.53
mix[40] = 0.38
mix[60] = 0.63
mix[90] = 0.45
for (let j = 0; j < n; j++)
  for (let i = 0; i < n; i++) {
    const lon = 75.373889 + ((i - 250) * 0.4) / 108.36,
      lat = 13.286111 - ((j - 250) * 0.4) / 110.63
    const x = ((lon + 180) / 360) * 512,
      y = (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 256
    const tile = tiles[Math.floor(x) + "-" + Math.floor(y)]
    const p =
      3 * ((Math.floor(y * 512) % 512) * 512 + (Math.floor(x * 512) % 512))
    const height = tile.readUInt16BE(p) - 32768 + tile[p + 2] / 256
    const k = 4 * (i + j * n)
    if (!Number.isFinite(height) || height > 3000) throw Error("Invalid height")
    data.writeUInt16LE(Math.max(0, Math.round(height)), k)
    const col = Math.floor((lon - 75) * 12000),
      row = Math.floor((15 - lat) * 12000) - 9500
    let grass = 0,
      water = 0
    for (let v = row - 22; v < row + 22; v++)
      for (let u = col - 22; u < col + 22; u++) {
        const code = u < 0 ? west[v * 6800 + 6800 + u] : east[v * 15800 + u]
        if (code == null) throw Error("Missing land cover")
        grass += mix[code]
        if (code === 80 || (!code && height <= 0)) water++
      }
    data[k + 2] = Math.round((255 * grass) / (44 * 44))
    data[k + 3] = Math.round((255 * water) / (44 * 44))
  }
writeFileSync(dest + "horizon.bin", data)
