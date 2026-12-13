// Run with node scripts/terrain.mjs tile.hgt landsat_refl.tif (GDAL on PATH).
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"
const [, , tile, image] = process.argv
const src = readFileSync(tile)
if (src.length !== 3601 ** 2 * 2)
  throw Error("Expected N13E075, 1 arc-second HGT")
const w = 167,
  h = 189,
  x0 = 1263,
  y0 = 2476
const bounds = [
  75 + (x0 - 0.5) / 3600,
  14 - (y0 + h - 0.5) / 3600,
  75 + (x0 + w - 0.5) / 3600,
  14 - (y0 - 0.5) / 3600,
]
const path = "public/terrain/"
execFileSync(
  "gdalwarp",
  [
    "--config",
    "GDAL_PAM_ENABLED",
    "NO",
    "-overwrite",
    "-t_srs",
    "EPSG:4326",
    "-te",
    ...bounds,
    "-ts",
    w,
    h,
    "-r",
    "bilinear",
    "-of",
    "PNG",
    image,
    path + "landsat.png",
  ].map(String),
)
const rgb = await sharp(path + "landsat.png")
  .removeAlpha()
  .raw()
  .toBuffer()
const data = Buffer.alloc(w * h * 3)
for (let i = 0; i < w * h; i++) {
  const elevation = src.readInt16BE(
    ((y0 + Math.floor(i / w)) * 3601 + x0 + (i % w)) * 2,
  )
  if (elevation < 0) throw Error("Missing elevation")
  data.writeUInt16LE(elevation, 3 * i)
  // Dry January grass is less green than the neighbouring tree canopy.
  const red = rgb[3 * i],
    green = rgb[3 * i + 1]
  const greenness = (green - red) / Math.max(1, green + red)
  const grass = Math.max(0, Math.min(1, (0.165 - greenness) / 0.105))
  data[3 * i + 2] = Math.round(255 * grass * grass * (3 - 2 * grass))
}
writeFileSync(path + "horanadu.bin", data)

// Low-resolution coverage for the surrounding 24 km square, available offline.
const centreLon = 75 + (x0 + 83) / 3600,
  centreLat = 14 - (y0 + 94) / 3600
const dx = 12.075 / 108.36,
  dy = 12.075 / 110.63
function overview(source, method) {
  return execFileSync(
    "gdalwarp",
    [
      "-q",
      "-t_srs",
      "EPSG:4326",
      "-te",
      centreLon - dx,
      centreLat - dy,
      centreLon + dx,
      centreLat + dy,
      "-ts",
      161,
      161,
      "-r",
      method,
      "-of",
      "PNG",
      source,
      "/vsistdout/",
    ].map(String),
  )
}
const coarse = await sharp(overview(image, "average"))
  .removeAlpha()
  .raw()
  .toBuffer()
const region = Buffer.alloc(161 * 161 * 3)
for (let i = 0; i < 161 * 161; i++) {
  const col = Math.round(x0 + 83 + (((i % 161) - 80) * 0.15 * 3600) / 108.36)
  const row = Math.round(
    y0 + 94 + ((Math.floor(i / 161) - 80) * 0.15 * 3600) / 110.63,
  )
  const elevation = src.readInt16BE((row * 3601 + col) * 2)
  if (elevation < 0) throw Error("Missing regional elevation")
  region.writeUInt16LE(elevation, 3 * i)
  const red = coarse[3 * i],
    green = coarse[3 * i + 1]
  const cover = Math.max(
    0,
    Math.min(1, (0.165 - (green - red) / Math.max(1, green + red)) / 0.105),
  )
  region[3 * i + 2] = Math.round(255 * cover * cover * (3 - 2 * cover))
}
writeFileSync(path + "region.bin", region)
