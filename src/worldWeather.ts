import * as T from 'three'

export const THEMES = ['晴雪湾', '薄荷林', '落日岬', '星灯港'] as const
// Zenith, low sky, distant haze, snow, shadow, sea, sunlight, clouds, flurry.
const weather = [
  [0x2289e9,0x69b8ff,0xd0eaff,0xfffefa,0x86ace4,0x54b8d6,0xfff8ea,0xfffefa,.22],
  [0x27a0c5,0x79e5df,0xd5fff0,0xf2fffd,0x67acbe,0x20bea4,0xffffe6,0xf6fff7,.76],
  [0x7267ca,0xff9395,0xffdfb6,0xffe8d9,0xa28ac5,0x7773d8,0xffda94,0xffe4d1,.12],
  [0x151e5b,0x4464c1,0x7e9cdb,0xc6dafa,0x4b6db9,0x2768b8,0xb9ebff,0x8a99e2,.54],
] as const

/** Seamless albedo, normal XY and rare crystalline specks. No canvas or I/O on boot. */
function powder() {
  const n = 128, data = new Uint8Array(n*n*4)
  let seed = 46
  for(let y=0; y<n; y++) for(let x=0; x<n; x++) {
    const a = 2*Math.PI*x/n, b = 2*Math.PI*y/n, i = (y*n+x)*4
    seed = Math.imul(1664525, seed) + 1013904223 | 0
    data[i] = 127 + 43*Math.sin(a-b) + 26*Math.cos(3*b+2*a)
      + 18*Math.sin(7*a+11*b) + 9*Math.cos(a*21-b*17) + 17*(seed/2147483648)
    data[i+1] = seed & 255
    data[i+2] = (seed >>> 8) & 255
    data[i+3] = (seed >>> 16) & 255
  }
  const map = new T.DataTexture(data,n,n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.needsUpdate = true
  return map
}

const skyVertex = `
varying vec3 ray;
varying vec2 skyPlane;
void main(){
  // Draw only uncovered pixels. Sky orientation follows the camera, never its position.
  ray = (vec4(position.x / projectionMatrix[0][0],position.y / projectionMatrix[1][1],-1.,0.) * viewMatrix).xyz;
  skyPlane = (position.xy*.5+vec2(.34,-.36))*vec2(projectionMatrix[1][1]/projectionMatrix[0][0],1.);
  gl_Position = vec4(position.xy,1.,1.);
}`

const skyFragment = `
varying vec3 ray;
varying vec2 skyPlane;
uniform vec3 zenith, low, horizon, sun;
uniform float clock, night, lobby, lean;
uniform sampler2D grain;
void main(){
  vec3 d = normalize(ray);
  float h = max(0.,d.y);
  vec3 col = mix(horizon,low,smoothstep(-.04,.23,h));
  col = mix(col,zenith,smoothstep(.09,.73,h));
  vec3 light = normalize(vec3(-.148,.248,-1.));
  float disk = length(d-light);
  float halo = (.18*exp(-disk*5.)+.47*exp(-disk*18.))*(1.-lobby);
  col += sun * halo;
  float moon = 1.-night * (1.-smoothstep(.032,.034,length(d-light-vec3(.012,.012,0.))));
  col = mix(col,sun*1.22,(1.-lobby)*moon*(1.-smoothstep(.033,.035,disk)));
  if(lean<.5){
    vec2 breeze = vec2(d.x*2.+clock*.0018,d.y*4.-d.z) + .045*sin(d.xy*13.);
    float wisps = texture2D(grain,breeze*.74).r;
    col += .047*smoothstep(.54,.81,wisps)*sun*smoothstep(.0,.4,h);
  }
  if(night>.5){
    float veil = .19+.06*sin(d.x*6.+clock*.21)+.04*sin(d.x*13.-clock*.24);
    float streak = .78+.17*sin(d.x*124.)+.05*cos(d.x*255.);
    col += vec3(.03,.32,.2)*exp(-13.*abs(h-veil))*streak*smoothstep(.1,.22,h);
    vec2 uv = d.xy * 35.;
    float seed = fract(sin(dot(floor(uv),vec2(141.,27.)))*12344.);
    col += step(.89,seed)*(1.-smoothstep(0.,.072,length(fract(uv)-.5)))*(.6+.4*sin(seed*140.+clock));
  }
  if (lobby>.5) {
    // The small sun sits beside the title. Screen-height units preserve
    // the circular silhouette on both compact and tall phones.
    float r = length(skyPlane);
    if (r<.105) {
      col += vec3(.19,.12,.03)*exp(-r*31.);
      float body = 1.-smoothstep(.023,.0246,r);
      if (night<.5) {
        float a = mod(atan(skyPlane.y,skyPlane.x+.00001)+.058*sin(clock*.73)+.3927,.785398)-.3927;
        vec2 arc = r*vec2(cos(a),sin(a));
        arc.x -= clamp(arc.x,.034,.043);
        float spokes = 1.-smoothstep(.0031,.0043,length(arc));
        vec3 gold = mix(vec3(1.,.54,.046),vec3(1.,.88,.42),clamp(.5+skyPlane.y*15.,0.,1.));
        col = mix(col,gold,max(body,spokes));
      } else {
        col = mix(col,vec3(.94,.97,1.),body*smoothstep(.020,.022,length(skyPlane-vec2(.011,.009))));
      }
    }
  }
  gl_FragColor = vec4(col,1.);
  #include <colorspace_fragment>
}`

const sculptVertex = `
varying vec3 p, n, albedo;
void main(){
  vec4 v = vec4(position,1.);
  vec3 N = normal;
  #ifdef USE_INSTANCING
    mat3 m = mat3(instanceMatrix);
    N = m * (N / vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
    v = instanceMatrix * v;
  #endif
  p = (modelMatrix * v).xyz;
  n = normalize(mat3(modelMatrix) * N);
  albedo = color;
  gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
}`

const sculptFragment = `
varying vec3 p, n, albedo;
uniform vec3 horizon, snow, shade, sun, cloud, sea;
uniform sampler2D grain;
uniform float clock, edge, night, lean;
void main(){
  vec3 eye = cameraPosition - p;
  float dist = length(eye);
  vec3 v = eye/max(.001,dist);
  vec3 N = normalize(n);
  vec3 L = normalize(vec3(-.6,1.,.6));
  float fog = smoothstep(14.,108.-lean*32.,dist);
  fog *= .48+.52*fog;
  vec3 col;
  #ifdef CLOUD
    gl_FragColor = vec4(mix(horizon,cloud,.48+.52*smoothstep(-.85,.73,N.y)),1.);
    #include <colorspace_fragment>
    return;
  #endif
  #ifdef SEA
    vec2 a = p.xz * vec2(.033,.21);
    float current = texture2D(grain,a+vec2(clock*.033,clock*.019)).r;
    float wave = texture2D(grain,a*1.8+vec2(-clock*.054,0.)).r;
    col = mix(sea,horizon,.11*current+.5*pow(1.-v.y,6.));
    col += .5*smoothstep(1.39,1.54,current+wave);
  #else
    vec2 uv = p.xz + p.y*vec2(.29,.81);
    vec4 grainy = vec4(.5);
    #if defined(SNOWFIELD) || defined(PORCH)
      grainy = texture2D(grain,uv*.41);
      N = normalize(N+vec3(grainy.gb-.5,0.)*.045);
    #endif
    float lambert = max(0.,(dot(N,L)+.36)/1.36);
    float rim = max(0.,1.-dot(N,v));
    rim = rim*rim*rim;
    vec3 dark = mix(vec3(.27,.38,.63),shade,.59);
    vec3 lit = mix(dark,sun*1.08,lambert);
    col = albedo * lit * (.98+.042*grainy.r);
    col += .07*rim*mix(albedo,sun,.42);
    #ifdef SNOWFIELD
      float axis = abs(p.x), margin = axis-edge;
      float s = p.z;
      float tone=.75+grainy.r*.135;
      float spark = smoothstep(.86,.99,grainy.a);
      if(lean<.5){
        float compacted = texture2D(grain,vec2(p.x*.16,s*.048)).r;
        float grooves = cos(p.x*58.)*.5+.5;
        spark *= .5+.5*sin(clock*4.+p.x*32.+p.z*14.);
        tone=.76+compacted*.135 - .058*grooves*exp(-dist*.075);
      }
      vec3 base = mix(shade,snow,tone);
      // Snow-groomer marks, broad shallow sled ruts and alternating blue gate paint.
      float track = abs(abs(p.x+.46*sin(s*.24)+.72*cos(s*.12))-.53);
      float rut = 1.-smoothstep(.025,.080,track);
      base = mix(base,shade,rut*.12*(1.-smoothstep(3.,30.,dist)));
      base = mix(base,shade,.52*smoothstep(-1.9,.45,margin));
      float edgeLine = 1.-smoothstep(.031,.091,abs(margin+.63));
      base = mix(base,sea,.64*edgeLine*(.45+.55*step(.23,fract(s*.21))));
      base = mix(base,shade,.085*sin(.53*s+.27*p.x)+.075);
      col = mix(base*mix(.84,1.05,lambert),col,smoothstep(-.12,.84,margin));
      col += spark*.45;
    #endif
    #ifdef PORCH
      float glitter = smoothstep(.84,.98,grainy.a)*(.5+.5*sin(clock*4.+p.x*32.+p.z*14.));
      float cover = .48+.38*lambert+.089*grainy.r+.043*sin(p.x*2.1+p.z*1.88);
      col = mix(shade,snow,cover)-.036*(1.-grainy.r)+glitter*.31;
      col *= mix(.76,1.04,smoothstep(-.27,.68,dot(N,L)));
      col = mix(col,shade,.22*smoothstep(3.,22.,dist));
      fog = .49*smoothstep(12.,80.,dist);
    #endif
    #ifdef TOY
      float amber = step(.91,albedo.r)*step(.19,albedo.g)*step(albedo.b,.26);
      float band = max(0.,1.-abs(dot(N,v)-.81)*9.);
      col += .19*albedo;
      col += vec3(.28,.18,.046)*amber*band*band;
      col += .34*pow(max(0.,dot(N,normalize(L+v))),25.);
    #endif
    #ifdef PEAK
      col = mix(col,horizon,.17+.52*(1.-smoothstep(-6.,22.,p.y)));
      fog = .0;
    #endif
    #ifdef SCENERY
      float glass = step(.94,albedo.r)*step(.57,albedo.g)*step(albedo.b,.22);
      col += glass * vec3(1.,.56,.04) * (.2+.64*night);
    #endif
  #endif
  gl_FragColor = vec4(mix(col,horizon,fog),1.);
  #include <colorspace_fragment>
}`

const snowVertex = `
uniform float clock, intensity;
varying float fade;
void main() {
  vec3 pos = position;
  pos.y = mod(pos.y-clock*(.29+.06*sin(pos.x)),14.)-4.;
  pos.x += .72*sin(clock*.61+pos.z)+.57*cos(pos.y*.51+pos.z);
  pos.z = mod(pos.z-cameraPosition.z,22.)-22.;
  vec4 mv = viewMatrix*vec4(pos+cameraPosition,1.);
  fade = smoothstep(2.,5.,-mv.z)*(1.-smoothstep(11.,21.,-mv.z))*intensity;
  gl_PointSize = clamp(36./max(.01,-mv.z),1.,8.);
  gl_Position = projectionMatrix*mv;
}`

export class Weather {
  private readonly dust = new T.BufferGeometry()
  readonly uniforms = {
    lean: {value: 0},
    zenith: {value: new T.Color()}, low: {value: new T.Color()}, horizon: {value: new T.Color()},
    snow: {value: new T.Color()}, shade: {value: new T.Color()}, sea: {value: new T.Color()},
    sun: {value: new T.Color()}, cloud: {value: new T.Color()}, night: {value: 0}, lobby:{value:0},
    grain: {value: powder()}, clock: {value: 0}, intensity: {value: 0}, edge: {value: 8},
  }
  private readonly fog = new T.Fog(0xc4eeff,25,125)

  constructor(scene: T.Scene, width: number) {
    this.uniforms.edge.value = width
    scene.fog = this.fog
    const sky = new T.Mesh(new T.PlaneGeometry(2,2), new T.ShaderMaterial({
      uniforms:this.uniforms, vertexShader:skyVertex, fragmentShader:skyFragment, depthWrite:false,
    }))
    sky.frustumCulled = false
    sky.renderOrder = 1
    const dust = this.dust
    const seeds = Float32Array.from({length:3*490},(_,i) => Math.sin(i*211.37+Math.sin(i)*321.)*10)
    dust.setAttribute('position',new T.BufferAttribute(seeds,3))
    const flakes = new T.Points(dust, new T.ShaderMaterial({
      transparent:true, depthWrite:false, uniforms:this.uniforms,
      vertexShader: snowVertex, fragmentShader: `
        varying float fade;
        void main(){
          float a = 1.-smoothstep(.21,.50,length(gl_PointCoord-.5));
          gl_FragColor = vec4(1.,1.,1.,fade*a);
        }`,
    }))
    flakes.frustumCulled = false
    scene.add(sky,flakes)
    this.change(1)
  }

  quality(lean:boolean) {
    this.uniforms.lean.value = lean ? 1 : 0
    this.dust.setDrawRange(0,lean?224:490)
  }

  change(level:number) {
    const i = (level-1)%THEMES.length
    const palette = weather[i]
    const u = this.uniforms
    ;[u.zenith,u.low,u.horizon,u.snow,u.shade,u.sea,u.sun,u.cloud].forEach((c,j)=>c.value.setHex(palette[j]))
    this.fog.color.copy(u.horizon.value)
    u.intensity.value = palette[8]
    u.night.value = i === 3 ? 1 : 0
  }

  material(mode: 'SNOWFIELD'|'SCENERY'|'PEAK'|'CLOUD'|'TOY'|'SEA'|'PORCH') {
    return new T.ShaderMaterial({ vertexColors:true, uniforms:this.uniforms,
      vertexShader:sculptVertex, fragmentShader:sculptFragment, defines:{[mode]:1} })
  }

  shadow() {
    return new T.ShaderMaterial({
      uniforms:this.uniforms, transparent:true, depthWrite:false,
      vertexShader:`
        varying vec2 at;
        varying float inside;
        void main(){
          at = uv*2.-1.;
          vec4 p = viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.);
          inside = 1.-smoothstep(25.,78.,-p.z);
          gl_Position = projectionMatrix*p;
        }`,
      fragmentShader:`
        varying vec2 at;
        varying float inside;
        uniform vec3 shade;
        void main(){
          float a = inside*(1.-smoothstep(.17,1.,dot(at,at)));
          gl_FragColor = vec4(shade*.67,a*.42);
          #include <colorspace_fragment>
        }`,
    })
  }
}
