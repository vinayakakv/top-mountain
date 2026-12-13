import {
  Data3DTexture,
  DepthTexture,
  LinearFilter,
  NoBlending,
  RedFormat,
  RepeatWrapping,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from "three"
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js"

// A periodic volume of interpolated noise. Bake the short wavelengths once
// so the sampling cost is independent of the number of cloud formations.
function turbulence() {
  const size = 64
  const data = new Uint8Array(size ** 3)
  let seed = 411
  const values = Float32Array.from(data, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  })
  function noise(x, y, z, n) {
    const u = Math.floor(x),
      v = Math.floor(y),
      w = Math.floor(z)
    const smooth = (t) => t * t * (3 - 2 * t)
    const dx = smooth(x - u),
      dy = smooth(y - v),
      dz = smooth(z - w)
    function row(j, k) {
      const a = n * ((j % n) + n * (k % n))
      return values[a + u] * (1 - dx) + values[a + ((u + 1) % n)] * dx
    }
    const plane = (k) => row(v, k) * (1 - dy) + row(v + 1, k) * dy
    return plane(w) * (1 - dz) + plane(w + 1) * dz
  }
  for (let i = 0; i < data.length; i++) {
    const x = i % 64,
      y = (i >> 6) % 64,
      z = i >> 12
    data[i] = Math.round(
      255 *
        (0.54 * noise(x / 8, y / 8, z / 8, 8) +
          0.26 * noise(x / 4, y / 4, z / 4, 16) +
          0.14 * noise(x / 2, y / 2, z / 2, 32) +
          0.06 * values[i]),
    )
  }
  const texture = new Data3DTexture(data, size, size, size)
  texture.format = RedFormat
  texture.minFilter = texture.magFilter = LinearFilter
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping
  texture.needsUpdate = true
  return texture
}
const vertexShader = `
 varying vec2 st;
 void main(){st=uv; gl_Position=vec4(position.xy,0.,1.);}
`
const march = `
 varying vec2 st;
 uniform highp sampler3D field;
 uniform sampler2D depthMap;
 uniform mat4 inverseProjection, cameraWorld;
 uniform vec3 origin,ambient,sunDir,moonDir,sunlight,moonlight;
 uniform vec2 drift,wind,core;
 uniform float flash,base,storm,extent,rainRate,shear;
 uniform bool valleyFog;
 vec3 world(float depth){
   vec4 v=inverseProjection*vec4(st*2.-1.,depth*2.-1.,1.);
   return (cameraWorld*vec4(v.xyz/v.w,1.)).xyz;
 }
 float noiseAt(vec3 p){return texture(field,p).r-.5;}
 float density(vec3 p){
   float h=p.y-base;
   float edge=1.-smoothstep(.64*extent,extent,length(p.xz));
   if(edge<=0. || h<-.45 || h>3.3+storm*5.)return 0.;
   vec3 q=vec3(p.x-drift.x,h,p.z-drift.y);
   // Layered ascent above the condensation level, with turbulent fragments
   // below the main deck. Stretch the low-level flow in the wind direction.
   vec3 air=q;
   air.xz-=.42*dot(q.xz,wind)*wind;
   float broad=noiseAt(air*vec3(.054,.105,.054));
   float fine=noiseAt(air*.19+vec3(.41,.12,.37));
   float detail=noiseAt(q*.62);
   float billow=2.55*broad+.96*fine+.23*detail;
   float bottom=1.08-.76*billow;
   float top=2.21+.72*billow;
   float deck=smoothstep(bottom-.46,bottom+.31,h)*(1.-smoothstep(top-.42,top+.53,h));
   float scud=smoothstep(-.37,.38,h)*(1.-smoothstep(.35,1.1,h))*smoothstep(.105,.89,billow+fine+.42*detail);
   float mass=deck*max(.24,.82+.94*billow)+.31*scud;
   if(storm>.5){
     // Buoyant updraft, broad inflow base and spreading outflow aloft.
     float rise=clamp(h/6.6,0.,1.);
     vec2 offset=p.xz-core-wind*rise*rise*1.75;
     vec2 axis=vec2(dot(offset,wind),dot(offset,vec2(-wind.y,wind.x)));
     float radius=1.28+1.13*exp(-h*h)+.72*rise*rise;
     float turbulence=2.8*noiseAt(q*.097)+fine*1.3+.35*detail;
     float tower=smoothstep(-.65,.65,radius-length(axis)+turbulence);
     tower*=smoothstep(-.22,.59,h+billow*.46)*(1.-smoothstep(6.3,7.54,h-.55*turbulence));
     // Secondary turrets develop at different heights on the inflow side.
     float flank=length(vec2((axis.x+1.1)*1.25,abs(axis.y)-1.43));
     float turret=smoothstep(-.44,.6,1.14-flank+turbulence)
       *smoothstep(.05,.94,h)*(1.-smoothstep(2.5,4.7,h-.6*axis.y-turbulence));
     tower=max(tower,.86*turret);
     float outflow=length(vec2((axis.x-2.6)*.52,axis.y*.68));
     float anvil=(1.-smoothstep(2.7,4.3,outflow-.7*turbulence))
       *smoothstep(4.9,6.08,h-.16*outflow+.35*turbulence)*(1.-smoothstep(6.54,7.12,h-.2*billow));
     // The gust front bows out downwind and drops in uneven lobes.
     float front=axis.x+.066*axis.y*axis.y-1.85-.84*turbulence;
     float shelf=(1.-smoothstep(.6,2.65,abs(front)))*(1.-smoothstep(4.,8.,abs(axis.y)));
     shelf*=smoothstep(.19,.91,h+.48*turbulence+.27*billow)*(1.-smoothstep(1.1,2.1,h));
     mass=.34*mass+max(1.25*tower,.91*shelf)+.92*anvil;
   }
   return max(0.,mass)*edge;
 }
 // Sample columns in the moving air mass. Displace lower drops
 // downwind as they fall, keeping streaks coherent through the valley.
 float rainfall(vec3 p,float d){
   float h=p.y-base;
   if(h>1.1 || d<1.)return 0.;
   vec2 q=p.xz-drift+wind*(h-.8)*shear;
   vec2 axis=vec2(dot(q,wind),dot(q,vec2(-wind.y,wind.x)));
   float cell=noiseAt(vec3(axis*vec2(.046,.081),.31));
   float streak=noiseAt(vec3(axis*vec2(.14,.49),.15));
   float curtain=smoothstep(-.04,.26,cell+.56*streak);
   float fade=smoothstep(1.,4.,d)*(1.-smoothstep(.36,1.1,h))
     *(1.-smoothstep(.55*extent,extent,length(p.xz)));
   return rainRate*curtain*fade;
 }
 void main(){
   vec3 eye=world(0.);
   vec3 ray=world(texture2D(depthMap,st).r)-eye;
   float reach=length(ray);
   vec3 dir=ray/max(reach,.0001);
   // Intersect the cloud layer, stopping at each terrain pixel.
   float dy=abs(dir.y)<.00001?.00001:dir.y;
   vec2 bounds=valleyFog?vec2(base-.95,base+1.05):vec2(min(-1.8,base-.45),base+3.3+5.*storm);
   vec2 span=(bounds-eye.y)/dy;
   float start=max(0.,min(span.x,span.y));
   float end=min(min(reach,extent+length(eye.xz)),max(span.x,span.y));
   if(end<=start){gl_FragColor=vec4(0.);return;}
   if(valleyFog){
     // A continuous drifting layer in world space. Integrate only as far as
     // the visible slope so fog tapers out naturally at terrain intersections.
     float ds=(end-start)/32.;
     float opticalDepth=0.;
     for(int i=0;i<32;i++){
       vec3 p=eye+dir*(start+(float(i)+.5)*ds);
       vec3 q=vec3(p.x-drift.x*.6,p.y-base,p.z-drift.y*.6);
       float swirl=noiseAt(q*vec3(.046,.12,.046));
       float detail=noiseAt(q*vec3(.14,.36,.14));
       float height=q.y-.19-.85*swirl-.33*detail;
       float layer=exp(-height*height*11.);
       float density=layer*max(.0,.115+.61*swirl+.23*detail);
       opticalDepth+=density*ds*(1.-smoothstep(2.,12.,length(p.xz)))*smoothstep(.45,3.4,distance(eye,p));
     }
     float a=1.-exp(-opticalDepth);
     // Store only coverage. Quantizing dim premultiplied RGB here produces
     // independent colour steps across otherwise smooth night fog.
     gl_FragColor=vec4(0.,0.,0.,a);
     return;
   }
   vec3 hash=fract(gl_FragCoord.xyx*.1031);
   hash+=dot(hash,hash.yzx+33.33);
   float jitter=fract((hash.x+hash.y)*hash.z);
   float trans=1.;
   vec3 sum=vec3(0.);
   vec3 lightDir=sunDir.y>0.?sunDir:moonDir;
   float forward=pow(max(0.,dot(lightDir,dir)),8.);
   for(int i=0;i<48;i++){
     float t=float(i)/48.;
     float next=t+1./48.;
     float stepSize=(end-start)*(next-t)*(.36+.64*(t+next));
     float d=start+(end-start)*t*(.36+.64*t)+stepSize*(.36+.28*jitter);
     vec3 p=eye+d*dir;
     float rho=density(p)*smoothstep(.28,2.8,d);
     float rain=rainfall(p,d);
     float extinction=rho+rain;
     if(extinction<.002)continue;
     vec3 light=ambient*vec3(.78,.82,.88);
     if(rho>.002){
       float shadow=.25*rho+.44*density(p+lightDir*.32)+1.03*density(p+lightDir*1.1);
       float direct=exp(-2.8*shadow);
       float diffuse=exp(-.72*shadow);
       float lifted=smoothstep(.1,2.5+storm*4.,p.y-base);
       vec3 cloud=ambient*(.29+.42*lifted+.27*diffuse)*(1.-.26*storm);
       cloud+=(sunlight+moonlight)*(.2*diffuse+.66*direct)*(.56+.43*forward)*mix(1.,.55+.45*lifted,storm);
       light=mix(light,cloud,rho/extinction);
     }
     vec3 delta=p-origin;
     light+=vec3(.56,.72,1.)*flash*2.6*exp(-dot(delta,delta)*.32);
     float a=1.-exp(-extinction*stepSize*1.32);
     sum+=trans*a*light*light;
     trans*=1.-a;
     if(trans<.012)break;
   }
   gl_FragColor=vec4(sum,1.-trans);
 }
`
const composite = `
 varying vec2 st;
 uniform sampler2D land,volume,depthMap;
 uniform bool valleyFog;
 uniform vec3 ambient,sunlight,moonlight;
 void main(){
   vec4 scene=texture2D(land,st);
   // Reconstruct from the actual march samples. Reject neighbouring
   // rays that stopped at a different ridge or continued into the sky.
   ivec2 size=textureSize(volume,0);
   vec2 pos=st*vec2(size);
   float z=texture2D(depthMap,st).r;
   vec4 fog=vec4(0.);
   float total=0.;
   for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
     ivec2 idx=clamp(ivec2(pos)+ivec2(x,y),ivec2(0),size-1);
     vec2 center=vec2(idx)+.5;
     float sampleZ=texture2D(depthMap,center/vec2(size)).r;
     float gap=abs(sampleZ-z)/max(1.-min(sampleZ,z),.000001);
     vec2 offset=center-pos;
     float weight=exp2(-1.4*dot(offset,offset)-min(16.,64.*gap*gap));
     fog+=weight*texelFetch(volume,idx,0);
     total+=weight;
   }
   fog/=total;
   if(valleyFog){
     vec3 tint=ambient*.79+(sunlight+moonlight)*.09;
     fog.rgb=tint*tint*fog.a;
   }
   vec4 result=fog+scene*(1.-fog.a);
   gl_FragColor=vec4(result.rgb/max(.001,result.a),result.a);
   #include <colorspace_fragment>
   // Stable, neutral subpixel dither for the final 8-bit display conversion.
   float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
   gl_FragColor.rgb=clamp(gl_FragColor.rgb+(noise-.5)/255.,0.,1.)*result.a;
 }
`
export function cloudbank(flashOrigin, playground) {
  const uniforms = {
    origin: { value: flashOrigin },
    flash: { value: 0 },
    base: { value: 0 },
    storm: { value: 0 },
    rainRate: { value: 0 },
    shear: { value: 0 },
    valleyFog: { value: false },
    extent: { value: 20 },
    ambient: { value: new Vector3() },
    sunDir: { value: new Vector3() },
    moonDir: { value: new Vector3() },
    sunlight: { value: new Vector3() },
    moonlight: { value: new Vector3() },
    wind: { value: new Vector2() },
    drift: { value: new Vector2() },
    core: { value: new Vector2() },
  }
  const size = new Vector2()
  let sceneTarget, volumeTarget, integrate, combine
  function setup(camera) {
    sceneTarget = new WebGLRenderTarget(1, 1, {
      depthTexture: new DepthTexture(1, 1),
      colorSpace: SRGBColorSpace,
      samples: playground ? 0 : 2,
    })
    volumeTarget = new WebGLRenderTarget(1, 1, {
      depthBuffer: false,
      colorSpace: SRGBColorSpace,
    })
    function pass(fragmentShader, uniforms) {
      return new FullScreenQuad(
        new ShaderMaterial({
          vertexShader,
          fragmentShader,
          uniforms,
          depthTest: false,
          depthWrite: false,
          blending: NoBlending,
        }),
      )
    }
    integrate = pass(march, {
      ...uniforms,
      field: { value: turbulence() },
      depthMap: { value: sceneTarget.depthTexture },
      inverseProjection: { value: camera.projectionMatrixInverse },
      cameraWorld: { value: camera.matrixWorld },
    })
    combine = pass(composite, {
      valleyFog: uniforms.valleyFog,
      ambient: uniforms.ambient,
      sunlight: uniforms.sunlight,
      moonlight: uniforms.moonlight,
      depthMap: { value: sceneTarget.depthTexture },
      land: { value: sceneTarget.texture },
      volume: { value: volumeTarget.texture },
    })
  }
  function render(renderer, scene, camera) {
    if (!sceneTarget) setup(camera)
    renderer.getDrawingBufferSize(size)
    sceneTarget.setSize(size.x, size.y)
    const ratio = Math.min(
      0.75,
      Math.sqrt((playground ? 240000 : 85000) / (size.x * size.y)),
    )
    volumeTarget.setSize(
      Math.max(1, Math.round(size.x * ratio)),
      Math.max(1, Math.round(size.y * ratio)),
    )
    renderer.setRenderTarget(sceneTarget)
    renderer.render(scene, camera)
    renderer.setRenderTarget(volumeTarget)
    integrate.render(renderer)
    renderer.setRenderTarget(null)
    combine.render(renderer)
  }
  function setLighting({ sun, lunar, moon, day }) {
    for (const [dir, body] of [
      [uniforms.sunDir, sun],
      [uniforms.moonDir, lunar],
    ])
      dir.value.setFromSphericalCoords(
        1,
        Math.PI / 2 - body.altitude,
        -body.azimuth,
      )
    const warm = Math.max(0, 1 - Math.max(0, sun.altitude) * 3)
    uniforms.ambient.value.set(
      0.12 + 0.63 * day,
      0.17 + 0.61 * day,
      0.28 + 0.56 * day,
    )
    uniforms.sunlight.value
      .set(1, 0.97 - 0.43 * warm, 0.9 - 0.66 * warm)
      .multiplyScalar(0.79 * sun.visible)
    uniforms.moonlight.value
      .set(0.38, 0.58, 1)
      .multiplyScalar(
        Math.min(1, Math.max(0, lunar.altitude * 12)) *
          moon.fraction *
          (1 - 0.85 * day),
      )
  }
  function update({
    east,
    south,
    storm,
    rain,
    fog,
    scale,
    deck,
    flash,
    vx,
    vz,
    cx,
    cz,
  }) {
    uniforms.rainRate.value = 0.055 + 0.045 * Math.sqrt(Math.min(16, rain))
    uniforms.shear.value = Math.min(1.5, Math.hypot(vx, vz) / 25)
    uniforms.flash.value = flash
    uniforms.storm.value = Number(storm)
    uniforms.valleyFog.value = fog
    uniforms.base.value = ((deck - 1160) * scale) / 1000
    if (vx || vz) uniforms.wind.value.set(vx, vz).normalize()
    else uniforms.wind.value.set(1, 0)
    uniforms.drift.value.set(east, south)
    uniforms.core.value.set(cx, cz)
  }
  return { render, setLighting, update }
}
