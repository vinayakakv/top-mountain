# Top Mountain

An interactive 3D view of the Western Ghats around 13.2861° N, 75.3739° E.
[Read the story behind the mountain](https://me.vinayakakv.com/p/the-top-mountain).

Drag to orbit the summit or choose **Look around** to turn in place. The
controls let you preview a different time in India, change the weather, inspect
land cover and adjust the lighting. **Copy link** saves the settings in the URL.

## Local development

Use Bun and Node.js 22.12 or newer.

```sh
bun install --frozen-lockfile
bun run dev
```

Open http://localhost:5173/ in a WebGL 2 browser. For a production build,
run `bun run build` and serve `dist/` at the root of a static host.
`bun run preview` serves the build locally on port 4173. The Vite entry point
uses TypeScript and the Three.js rendering modules use JavaScript.

## Embed

```html
<iframe
  title="Top Mountain in the Western Ghats"
  src="https://top-mountain.vinayakakv.com/?embed=true"
  loading="lazy"
  style="width:100%;aspect-ratio:1.32;border:0"
></iframe>
```

The compact view follows live weather, uses a smaller mesh and leaves wheel
scrolling to the page. Set `yaw`, `pitch`, `zoom` and `shift` in the URL to
adjust the initial view. The iframe sends public updates to its parent through
`postMessage`. Check both the expected origin and the iframe's `contentWindow`
before reading the messages.

- `{ type: "top-mountain", status: string }` reports the current time and weather.
- `{ type: "top-mountain", camera: { yaw, pitch, zoom, shift } }` gives the
  numeric parameters for opening the same view at the root URL.

## Terrain, weather and sky

The repository includes the small derivatives in `public/terrain/` so a
normal build needs no GIS downloads. To refresh them, run the relevant
script from the project root with the source files stored outside the repo.
The terrain scripts need GDAL on the path.

- `node scripts/terrain.mjs N13E075.hgt landsat_refl.tif` samples the
  1 arc-second elevation tile and estimates a grass mask from USGS Landsat 8
  imagery, path 145 row 051, 29 January 2024.
- `node scripts/horizon.mjs CACHE_DIR` converts [Mapterhorn elevation
  tiles](https://mapterhorn.com/attribution/) into lossless PNGs and a
  regional overview. It combines the heights with a resampled land cover
  mask adapted from [ESA WorldCover 2021 v200](https://doi.org/10.5281/zenodo.7254221),
  © ESA WorldCover project 2021, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  The script header lists the tile coordinates and filenames.
- `node scripts/stars.mjs stars.6.json` packs 5,044 XHIP stars.
  See the [D3-Celestial credits and license](public/terrain/stars-LICENSE.txt).

[Open-Meteo](https://open-meteo.com/) supplies regional weather and CAMS
aerosol data at runtime. SunCalc provides the solar and lunar positions.
Cloud volumes, lightning, rain and seasonal colour are simulations. Cloud
motion is accelerated. When aerosol data is unavailable, the renderer uses
an optical depth of 0.14. The About dialog contains more details.
