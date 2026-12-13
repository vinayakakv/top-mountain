import { skyBuffer } from "./skydome"
import { blur } from "./smooth"
import { canopyTexture } from "./vegetation"
import { atmosphere } from "./atmosphere"
import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  Fog,
  CanvasTexture,
  LinearFilter,
  Vector2,
  SRGBColorSpace,
  PlaneGeometry,
  Mesh,
  DirectionalLight,
  HemisphereLight,
  MeshStandardMaterial,
  PCFShadowMap,
  FrontSide,
  Color,
  BufferGeometry,
  Float32BufferAttribute,
  DoubleSide,
} from "three"
const W = 167,
  H = 189
export async function model(canvas, playground, paintSky) {
  const buffer = new DataView(
    await (await fetch("/terrain/horanadu.bin")).arrayBuffer(),
  )
  const raw = Float32Array.from({ length: W * H }, (_, i) =>
    buffer.getUint16(i * 3, true),
  )
  const smooth = blur(blur(raw, 1, W), W, H)
  const grass = Float32Array.from(
    raw,
    (_, i) => buffer.getUint8(i * 3 + 2) / 255,
  )
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  const scene = new Scene(),
    camera = new PerspectiveCamera(26, 1, 0.025, 165)
  const root = canvas.closest(".terrain")
  const readout = root.querySelector(".camera-readout")
  const tileStatus = root.querySelector(".tile-status")
  let surroundings
  scene.fog = new Fog(0x819399, 5.2, 17)
  const geo = new PlaneGeometry(5, 5.78, W - 1, H - 1).rotateX(-Math.PI / 2)
  geo.setAttribute(
    "water",
    new Float32BufferAttribute(new Float32Array(W * H), 1),
  )
  geo.setAttribute("grass", new Float32BufferAttribute(grass, 1))
  // Feather the transition across about one Landsat pixel without changing the raw mask view.
  const feather = blur(blur(grass, 1, W), W, H)
  geo.setAttribute("feather", new Float32BufferAttribute(feather, 1))
  // The camera can orbit without invalidating the light's depth buffer.
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  const key = new DirectionalLight()
  const fill = new HemisphereLight(0xc9deff, 0x897759, 1)
  scene.add(key, fill)
  key.castShadow = true
  const shadow = key.shadow
  const resolution = playground ? 2048 : 1024
  shadow.mapSize.set(resolution, resolution)
  Object.assign(shadow.camera, {
    left: -4.3,
    right: 4.3,
    top: 4.3,
    bottom: -4.3,
    near: 4,
    far: 16,
  })
  shadow.camera.updateProjectionMatrix()
  shadow.bias = -0.00012
  shadow.normalBias = 9 / resolution
  shadow.radius = 1.4
  const shadowMap = new CanvasTexture(document.createElement("canvas"))
  shadowMap.image.width = shadowMap.image.height = 384
  shadowMap.generateMipmaps = false
  shadowMap.minFilter = LinearFilter
  // Sample the sky before discs and stars are painted. A distant ridge
  // must fade into the colour behind that pixel, even on a wide lens.
  const skyMap = new CanvasTexture(skyBuffer)
  skyMap.colorSpace = SRGBColorSpace
  skyMap.generateMipmaps = false
  skyMap.minFilter = LinearFilter
  const uniforms = {
    skyMap: { value: skyMap },
    viewport: { value: new Vector2() },
    cloudMap: { value: shadowMap },
    mode: { value: 0 },
    factor: { value: 2 },
    green: { value: 0 },
    forest: { value: new Color() },
    dryGrass: { value: new Color() },
    wetGrass: { value: new Color() },
  }
  // Keep the procedural land cover as albedo. Three handles illumination,
  // material response, shadow sampling and conversion to display colour.
  const mat = new MeshStandardMaterial({
    roughness: 0.96,
    bumpMap: canopyTexture(),
    bumpScale: 0.56,
    shadowSide: FrontSide,
  })
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    const shared = `
      varying vec2 terrainGrid;
      varying float elevation,grassCover,transitionMask,waterCover;
    `
    shader.vertexShader =
      shared +
      `
      attribute float grass,feather,water;
      uniform float factor;
    ` +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      waterCover=water;grassCover=grass;transitionMask=feather;
      terrainGrid=vec2(position.x/5.+.5,.5-position.z/5.78)*vec2(166.,188.);
      elevation=position.y*1000./factor+1160.;
    `,
      )
    shader.fragmentShader =
      shared +
      `
      uniform sampler2D skyMap, cloudMap; uniform vec2 viewport;uniform int mode;
      uniform float green;
      uniform vec3 forest,dryGrass,wetGrass;
      float gridLine(float x,float w){
        float d=abs(fract(x-.5)-.5);
        float dx=max(fwidth(x),.0001);
        return (1.-smoothstep(0.,w,d/dx))*(1.-smoothstep(.45,1.3,dx));
      }
    ` +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
      #include <color_fragment>
      float altitude=clamp((elevation-810.)/849.,0.,1.);
      vec2 ground=terrainGrid*vec2(5./166.,5.78/188.);
      vec2 grain=texture2D(bumpMap,ground*2.1).rg;
      float variation=texture2D(bumpMap,ground*.23).r-.5;
      float broad=texture2D(bumpMap,ground*.041).g-.5;
      float cover=clamp(mix(transitionMask,grassCover,.15),0.,1.);
      cover+=cover*(1.-cover)*(.5*variation+.24*(grain.g-.5));
      vec3 trees=forest*(.74+.49*altitude+.34*variation+.26*broad+.63*(grain.r-.5));
      vec3 meadow=mix(dryGrass,wetGrass,green)*(1.+.16*variation+.22*broad+.14*(grain.g-.5));
      diffuseColor.rgb=mix(mix(trees,meadow,cover),vec3(.035,.113,.154),waterCover);
      if(mode<2) diffuseColor.rgb*=1.-.46*texture2D(cloudMap,vec2((ground.x-2.5)/200.+.5,(ground.y-2.89)/200.+.5)).a;
      if(mode==2) diffuseColor.rgb=sRGBTransferEOTF(vec4(mix(vec3(.09,.29,.235),vec3(.94,.88,.71),altitude),1.)).rgb;
    `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
          if(mode!=2 && mode<4){
            float relief=grain.r*bumpScale*(1.-cover)*(1.-waterCover);
            normal=perturbNormalArb(-vViewPosition,normal,vec2(dFdx(relief),dFdy(relief)),faceDirection);
          }
        `,
        )
        .replace(
          "#include <fog_fragment>",
          `
        #ifdef USE_FOG
        vec3 haze=mode<2?linearToOutputTexel(texture2D(skyMap,gl_FragCoord.xy/viewport)).rgb:fogColor;
        gl_FragColor.rgb=mix(gl_FragColor.rgb,haze,smoothstep(fogNear,fogFar,length(vViewPosition)));
        #endif
        `,
        )
        .replace(
          "#include <colorspace_fragment>",
          `
      #include <colorspace_fragment>
      float net=max(gridLine(terrainGrid.x*.5,.9),gridLine(terrainGrid.y*.5,.9));
      if(mode==1) gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.78,.95,.82),net*.52);
      if(mode==3) gl_FragColor.rgb=mix(gl_FragColor.rgb*.69,vec3(1.,.95,.78),gridLine(elevation/50.,1.2)*.88);
      if(mode==4) gl_FragColor.rgb=mix(vec3(.062,.108,.095),vec3(.73,.92,.8)*(.58+.42*altitude),net);
      if(mode==5) gl_FragColor.rgb=mix(vec3(.06,.24,.19),vec3(.98,.85,.55),grassCover);
      if(mode==5)gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.15,.4,.56),waterCover);
    `,
        )
  }
  const land = new Mesh(geo, mat)
  land.castShadow = land.receiveShadow = true
  scene.add(land)
  renderer.shadowMap.needsUpdate = true
  const border = []
  for (let x = 0; x < W; x++) border.push(x)
  for (let z = 1; z < H; z++) border.push(z * W + W - 1)
  for (let x = W - 2; x >= 0; x--) border.push((H - 1) * W + x)
  for (let z = H - 2; z >= 0; z--) border.push(z * W)
  const sides = new BufferGeometry(),
    edge = new Mesh(
      sides,
      new MeshStandardMaterial({
        color: 0x28453b,
        roughness: 1,
        side: DoubleSide,
      }),
    )
  edge.receiveShadow = true
  scene.add(edge)
  const verts = new Float32BufferAttribute(
      new Float32Array(border.length * 6),
      3,
    ),
    indices = []
  border.forEach((_, j) => {
    const a = j * 2,
      b = (a + 2) % (border.length * 2)
    indices.push(a, b, a + 1, b, b + 1, a + 1)
  })
  sides.setAttribute("position", verts)
  sides.setIndex(indices)
  let smoothing = true
  function rebuild(scale, soft) {
    smoothing = soft
    renderer.shadowMap.needsUpdate = true
    const p = geo.attributes.position
    uniforms.factor.value = scale
    const heights = soft ? smooth : raw
    heights.forEach((h, i) => p.setY(i, ((h - 1160) * scale) / 1000))
    p.needsUpdate = true
    geo.computeVertexNormals()
    geo.computeBoundingSphere()
    surroundings?.rebuild(scale, soft)
    border.forEach((i, j) => {
      const x = p.getX(i),
        z = p.getZ(i)
      verts.setXYZ(2 * j, x, p.getY(i), z)
      verts.setXYZ(2 * j + 1, x, -0.35 * scale - 0.08, z)
    })
    verts.needsUpdate = true
    sides.computeVertexNormals()
    sides.computeBoundingSphere()
  }
  let yaw, pitch, zoom, state, targetZoom
  let looking = false,
    anchorYaw,
    anchorPitch,
    changed
  let zoomFrame = 0
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")
  const weatherLayer = atmosphere(scene, canvas, geo, () =>
    weatherLayer.render(renderer, camera),
  )
  const minOrbitZoom = 1.15
  let shift
  const initialZoom = playground ? 2.57743409 : 1.25
  function reset() {
    looking = false
    yaw = playground ? -0.72506252 : -7.28237502
    shift = playground ? 0 : 0.055
    pitch = playground ? 0.11944921 : 0.09
    cancelAnimationFrame(zoomFrame)
    zoomFrame = 0
    zoom = targetZoom = initialZoom
  }
  function draw() {
    const aspect = canvas.clientWidth / canvas.clientHeight

    // Orbit the same geographic point. Vary focal length, not the map centre.
    const scale = uniforms.factor.value
    const radius = 5.7
    const target = 0.26 * scale
    camera.fov = (2 * Math.atan(0.56 / zoom) * 180) / Math.PI
    camera.position.setFromSphericalCoords(
      radius,
      Math.PI / 2 - (looking ? anchorPitch : pitch),
      looking ? anchorYaw : yaw,
    )
    camera.position.y += target
    if (looking)
      camera.lookAt(
        camera.position.x - Math.sin(yaw) * Math.cos(pitch),
        camera.position.y - Math.sin(pitch),
        camera.position.z - Math.cos(yaw) * Math.cos(pitch),
      )
    else camera.lookAt(0, target, 0)
    // Offset the projection without rotating away from the selected ridge.
    camera.setViewOffset(aspect, 1, aspect * shift, 0, aspect, 1)
    if (readout) {
      const bearing = (360 - (Math.round((yaw * 180) / Math.PI) % 360)) % 360
      const lat = 13.286111 - camera.position.z / 110.63
      const lon = 75.373889 + camera.position.x / 108.36
      readout.textContent =
        "Camera · " +
        lat.toFixed(4) +
        "° N · " +
        lon.toFixed(4) +
        "° E · " +
        Math.round(1160 + (camera.position.y * 1000) / scale) +
        " m AMSL · " +
        String(bearing).padStart(3, "0") +
        "° " +
        ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][
          Math.round(bearing / 45) % 8
        ] +
        " · " +
        camera.fov.toFixed(1) +
        "° vertical FOV"
    }
    if (state) {
      paintSky(state, yaw, pitch, camera.fov, shift)
      skyMap.needsUpdate = state.mode < 2
      if (state.mode < 2 && state.air.horizon != null)
        scene.fog.color.setHex(state.air.horizon)
    }
    weatherLayer.render(renderer, camera)
  }
  function easeZoom() {
    const delta = targetZoom - zoom
    zoom = Math.abs(delta) < 0.001 ? targetZoom : zoom + delta * 0.32
    draw()
    zoomFrame = zoom === targetZoom ? 0 : requestAnimationFrame(easeZoom)
  }
  function move(dx, dy, f = 1) {
    yaw -= dx * 0.008
    pitch = Math.max(
      looking ? -1.5707 : 0.09,
      Math.min(1.56, pitch + dy * (looking ? -0.007 : 0.007)),
    )
    targetZoom = Math.min(
      4,
      Math.max(!looking ? minOrbitZoom : 0.55, targetZoom * f),
    )
    changed?.()
    if (reducedMotion.matches) zoom = targetZoom
    if (zoom !== targetZoom && !zoomFrame)
      zoomFrame = requestAnimationFrame(easeZoom)
    if (dx || dy || zoom === targetZoom) draw()
  }
  function bindCamera() {
    let last
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId)
      last = [e.clientX, e.clientY]
    }
    canvas.onpointermove = (e) => {
      if (canvas.hasPointerCapture(e.pointerId)) {
        move(e.clientX - last[0], e.clientY - last[1])
        last = [e.clientX, e.clientY]
      }
    }
    if (playground)
      canvas.onwheel = (e) => {
        e.preventDefault()
        move(0, 0, Math.exp(-e.deltaY * 0.0015))
      }
    canvas.onkeydown = (e) => {
      const v = {
        ArrowLeft: [20, 0],
        ArrowRight: [-20, 0],
        ArrowUp: [0, 16],
        ArrowDown: [0, -16],
        "+": [0, 0, 1.1],
        "-": [0, 0, 0.9],
      }[e.key]
      if (v) {
        e.preventDefault()
        move(...v)
      }
    }
  }
  bindCamera()
  reset()
  rebuild(1.5, true)
  {
    let pending = false
    const refresh = () => {
      if (pending) return
      pending = true
      requestAnimationFrame(() => {
        pending = false
        surroundings.rebuild(uniforms.factor.value, smoothing)
        surroundings.mesh.receiveShadow = land.receiveShadow
        edge.visible = false
        draw()
      })
    }
    const report = (n, total, done) => {
      if (!tileStatus) return
      tileStatus.textContent = done
        ? n === total
          ? "200 km · Mapterhorn"
          : n + " of " + total + " tiles · Local overview in gaps"
        : "Loading terrain · " + n + "/" + total
    }
    import("./region")
      .then(({ region }) =>
        region(scene, geo, mat, refresh, report, !playground),
      )
      .then((result) => {
        surroundings = result
        refresh()
        return result.stream()
      })
      .catch(() => {
        if (tileStatus) tileStatus.textContent = "Regional terrain unavailable"
      })
  }
  new ResizeObserver(() => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, playground ? 1.5 : 1.25))
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
    renderer.getDrawingBufferSize(uniforms.viewport.value)
    draw()
  }).observe(canvas)
  return {
    rebuild,
    camera() {
      const round = (x) => +x.toFixed(8)
      return {
        view: looking ? "look" : "orbit",
        yaw: round(yaw),
        pitch: round(pitch),
        zoom: round(targetZoom),
        shift,
        anchorYaw: looking ? round(anchorYaw) : undefined,
        anchorPitch: looking ? round(anchorPitch) : undefined,
      }
    },
    restore(params, notify) {
      changed = notify
      function read(k, def, min, max) {
        const v = params.get(k)
        return v?.trim() && Number.isFinite(+v)
          ? Math.min(max, Math.max(min, +v))
          : def
      }
      shift = read("shift", shift, -0.25, 0.25)
      looking = params.get("view") === "look"
      anchorYaw = read("anchorYaw", yaw, -1e6, 1e6)
      anchorPitch = read("anchorPitch", pitch, 0.09, 1.56)
      yaw = read("yaw", yaw, -1e6, 1e6)
      pitch = read("pitch", pitch, looking ? -1.5707 : 0.09, 1.56)
      zoom = targetZoom = read("zoom", zoom, looking ? 0.55 : minOrbitZoom, 4)
    },
    look() {
      if (looking) {
        yaw = anchorYaw
        pitch = anchorPitch
        zoom = targetZoom = Math.max(minOrbitZoom, targetZoom)
      } else {
        anchorYaw = yaw
        anchorPitch = pitch
      }
      looking = !looking
      draw()
    },
    reset() {
      reset()
      changed?.()
      draw()
    },
    move,
    update(data) {
      state = data
      const { sun, lunar, moon, day, green, weather, mode, shadows } = data
      const sunlight = sun.visible > 0
      const body = sunlight ? sun : lunar
      const overcast = weather.cloud
      const warm = Math.max(0, 1 - Math.abs(sun.altitude) * 3)
      key.position.setFromSphericalCoords(
        10,
        Math.PI / 2 - Math.max(0, body.altitude),
        -body.azimuth,
      )
      key.color.set(sunlight ? 0xfff8e8 : 0x94bdff)
      if (sunlight) key.color.lerp(new Color(0xff9855), warm)
      key.intensity =
        (sunlight
          ? 3.5 *
            sun.visible *
            Math.min(1, 0.08 + Math.max(0, sun.altitude) * 6)
          : lunar.altitude > 0
            ? 0.55 *
              moon.fraction *
              Math.max(0, 1 - 2.4 * day) *
              Math.min(1, lunar.altitude * 10)
            : 0) *
        (1 - 0.9 * overcast)
      fill.color.set(0x648edf).lerp(new Color(0xc9deff), day)
      fill.intensity = 0.24 + day * (0.81 + overcast * 0.72)
      if (!playground) {
        // Lift the shadow detail against the light portfolio background.
        fill.intensity += 0.45 * (1 - day)
        root.style.setProperty("--exposure", String(1 + 0.58 * (1 - day)))
      }
      uniforms.mode.value = mode
      uniforms.green.value = green
      for (const [name, colour] of Object.entries(data.colours))
        uniforms[name].value.set(colour)
      land.receiveShadow = edge.receiveShadow = shadows
      renderer.shadowMap.needsUpdate = true
      edge.visible = !surroundings && mode !== 4
      if (surroundings) surroundings.mesh.receiveShadow = shadows
      {
        const haze = scene.fog
        // Warm the distant haze close to sunrise and sunset.
        const twilight =
          Math.max(0, 1 - Math.abs(sun.altitude) / 0.19) * (1 - 0.78 * overcast)
        const { visibility, aod, humidity } = data.air
        const depth = (aod + 0.09) / Math.max(0.08, Math.sin(sun.altitude))
        if (sunlight) key.intensity *= Math.exp(-0.52 * depth)
        haze.near = Math.min(5.5, visibility * 0.21)
        haze.far = Math.min(
          92,
          Math.max(7, visibility * (1 - 0.002 * humidity)),
        )
        haze.color
          .set(0x0f1728)
          .lerp(new Color(0xc2dbec).multiplyScalar(1 - 0.56 * overcast), day)
          .lerp(new Color(0xff794b), twilight * 0.66)
        shadowMap.image.getContext("2d").clearRect(0, 0, 384, 384)
        shadowMap.needsUpdate = true
        root.style.setProperty("--sky-haze", haze.color.getStyle())
        root.style.setProperty(
          "--sky-top",
          new Color(0x070e1e)
            .lerp(new Color(0x466980), day * (1 - overcast * 0.6))
            .getStyle(),
        )
      }
      weatherLayer.update({ ...data, shadowMap, scale: uniforms.factor.value })
      draw()
    },
  }
}
