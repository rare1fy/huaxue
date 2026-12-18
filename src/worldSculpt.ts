import * as T from 'three'

const PI = Math.PI
const { sin, cos } = Math
const signedPow = (n: number, exp: number) => Math.sign(n) * Math.abs(n) ** exp
type V = [number, number, number]
type Row = [y: number, radius: number, color: number]
const ice = 0xb8dafa, snow = 0xfffefa, white = 0xfff6dc
const red = 0xf04439, amber = 0xffb226, brown = 0x874333, navy = 0x214366, mint = 0x06b6ba

/** Indexed organic lofts. Each assembled sculpture becomes a single instanced draw. */
export class Sculpt {
  readonly points: number[] = []
  readonly indices: number[] = []
  readonly colors: number[] = []
  private readonly tint = new T.Color()
  private lastColor = -1

  vertex(x: number, y: number, z: number, color: number, ao = 1) {
    this.points.push(x, y, z)
    const c = this.tint
    if (this.lastColor !== color) {
      c.setHex(color)
      this.lastColor = color
    }
    this.colors.push(c.r * ao, c.g * ao, c.b * Math.sqrt(ao))
  }

  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, a, c, d)
  }

  /** Horizontal closed rings, bottom up. Warp displaces the surface in object space. */
  loft(x: number, y: number, z: number, rows: Row[], sides = 12, exponent = 1, depth = 1,
       warp?: (p: V, a: number, i: number) => void) {
    const start = this.points.length / 3
    for (let j = 0; j < rows.length; j++) {
      const [h, r, color] = rows[j]
      for (let i = 0; i < sides; i++) {
        const a = 2 * PI * i / sides
        const p: V = [r * signedPow(sin(a), exponent), h, depth * r * signedPow(cos(a), exponent)]
        warp?.(p, a, j)
        this.vertex(x + p[0], y + p[1], z + p[2], color, j === 0 ? .75 : 1)
        if (j) {
          const prev = start + (j - 1) * sides
          const a = prev + i, b = prev + (i + 1) % sides
          // Pinched rings need only one triangle per segment at the end caps.
          if (rows[j-1][1]>0) this.indices.push(a,b,b+sides)
          if (r>0) this.indices.push(a,b+sides,a+sides)
        }
      }
    }
  }

  /** Soft-baked rectangular or round form. Dimensions are half extents. */
  pad(x: number, y: number, z: number, w: number, h: number, d: number, color: number,
      exp = .24, sides = 12, rz = 0, rx = 0, ry = 0) {
    const edge = Math.min(h, w, d) * .38
    const profile: Row[] = exp >= .85
      ? [[-h, 0, color], [-.71*h, .71*w, color], [0,w,color], [.71*h,.71*w,color], [h,0,color]]
      : [[-h,0,color], [-h,w-edge,color], [-h+edge,w,color], [h-edge,w,color], [h,w-edge,color], [h,0,color]]
    const k = this.points.length
    this.loft(x,y,z,profile,sides,exp,d/w)
    if (rz || rx || ry) this.rotate(k, x, y, z, rx, ry, rz)
  }

  rotate(from: number, x: number, y: number, z: number, rx: number, ry: number, rz: number) {
    const q = new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'YXZ'))
    const v = new T.Vector3(), a = this.points
    for (let i = from; i < a.length; i += 3) {
      v.set(a[i]-x,a[i+1]-y,a[i+2]-z).applyQuaternion(q)
      a[i] = v.x + x
      a[i+1] = v.y + y
      a[i+2] = v.z + z
    }
  }

  star(x: number, y: number, z: number, size: number, color: number, n = 5) {
    const k = this.points.length
    const s = size
    this.loft(x,y,z,[[-.14*s,0,color],[-.10*s,s,color],[.10*s,s,color],[.19*s,.73*s,color],[.24*s,0,color]],
      n * 2,1,1,(p,a) => {
        const f = cos(a*n) > 0 ? .51 : 1
        p[0] *= f
        p[2] *= f
      })
    this.rotate(k,x,y,z,PI / 2,0, n % 2 === 0 ? PI / n : 0)
  }

  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.points,3))
    // Lighting and albedo are linear. Pack static attributes once, leaving
    // positions at full precision for the long track and tiny trim details.
    const colors = new Uint8Array(this.colors.length)
    for (let i=0;i<colors.length;i++) colors[i] = Math.round(this.colors[i]*255)
    g.setAttribute('color', new T.BufferAttribute(colors,3,true))
    g.setIndex(this.indices)
    g.computeVertexNormals()
    const normals = g.getAttribute('normal').array
    const packed = new Int8Array(normals.length)
    for (let i=0;i<packed.length;i++) packed[i] = Math.round(normals[i]*127)
    g.setAttribute('normal', new T.BufferAttribute(packed,3,true))
    return g
  }
}

export function spruce(deep: boolean) {
  const g = new Sculpt()
  g.loft(0,0,0,[[-.43,.31,brown],[.35,.22,0xa65e37],[1.9,.17,brown]],8)
  const dark = deep ? 0x284871 : 0x325d70
  const sage = deep ? 0x357694 : 0x46988c
  for (let j=0; j<3; j++) {
    const y = .53 + j*.68, r = 1 - .176*j, h = j === 2 ? 1.55 : 1.36
    // Offset scallops and upcurled eaves distinguish the snow mantle from the needles.
    const rows: Row[] = [[.1,0,dark],[.02,r*.85,dark],[.15,r,sage],[.32,r*.88,sage],
      [.28,r*.99,ice],[.36,r*1.03,0xe2f5ff],[.58,r*.80,snow],[h-.14,r*.34,j===2?snow:0xd5e6f8],
      [h,r*.16,snow],[h+.02,0,snow]]
    g.loft(0,y,0,rows,12,1,1,(p,a,i) => {
      if (i===0 || i===rows.length-1) return
      const petal = cos(a*5 + j*1.3) + .45*sin(a*3+j)
      p[1] -= .065 * petal * (i < 7 ? 1 : .18)
      p[0] += .035*petal*sin(a)*r + (i>6 ? .06 : 0)
      p[2] += .035*petal*cos(a)*r
    })
  }
  return g.geometry()
}

export function crag() {
  const g = new Sculpt()
  g.loft(0,0,0,[[-.3,.38,navy],[0,.74,0x43638a],[.31,.82,0x698eb0],[.74,.65,0x859bbc],
    [.68,.72,ice],[.83,.68,0xe4f6ff],[1.04,.49,snow],[1.12,0,snow]],11,.72,.87,
    (p,a,i) => {
      if (i===7) return
      const v = sin(3*a+.1) * .09 + cos(5*a) * .043
      p[0] += v*sin(a) - .025*i
      p[1] += v*(i===4 ? 1.46 : .5)
      p[2] += v*cos(a)
    })
  return g.geometry()
}

export function chalet() {
  const g = new Sculpt()
  g.pad(0,1.16,0,2.05,1.64,1.78,0xd67c40,.14)
  for (let i=0;i<3;i++) g.pad(0,.38+i*.71,0,2.11,.083,1.81,0xb66232,.14,8)
  g.pad(0,2.65,0,1.42,1.42,1.8,0xaa5737,.18,12,PI/4)
  for(const side of [-1,1]) {
    g.pad(side*1.14,3.28,0,1.54,.16,2.14,brown,.18,12,-side*.63)
    g.pad(side*1.21,3.50,0,1.63,.215,2.23,snow,.29,16,-side*.63)
    const x = side*1.27
    g.pad(x,1.53,1.86,.48,.61,.14,brown,.24,8)
    g.pad(x,1.53,2,.37,.47,.06,0xffde66,.24,8)
    g.pad(x,1.53,2.08,.038,.49,.036,brown,.24,8)
    g.pad(x,1.53,2.08,.41,.041,.036,brown,.24,8)
    g.pad(x,.99,2.02,.55,.12,.17,snow,.24,8)
    g.pad(side*2.08,1.52,0,.088,.53,.68,brown,.24,8)
    g.pad(side*2.15,1.52,0,.06,.41,.55,0xffda65,.24,8)
    g.pad(side*2.21,1.52,0,.046,.44,.041,brown,.24,8)
  }
  g.pad(0,1.01,1.94,.55,1.12,.09,0x14687e)
  g.pad(.31,1,2.05,.08,.08,.07,amber,1,8)
  g.star(0,3.1,1.89,.42,0xffd138)
  g.pad(-1.29,3.83,.36,.32,.91,.3,brown)
  g.pad(-1.29,4.73,.36,.39,.13,.37,snow)
  return g.geometry()
}

/** Width of each section is 5 m. Both ends straddle the post's centreline. */
export function rail() {
  const g = new Sculpt()
  g.pad(0,.67,0,.097,.12,2.54,0xd48652,.26,8)
  g.pad(0,.78,.16,.106,.051,1.88,snow,.5,8)
  return g.geometry()
}

export function marker() {
  const g = new Sculpt()
  g.loft(0,0,0,[[-.37,.17,brown],[.19,.152,0xa75c3c],[.83,.138,0xde9560],[1.1,.134,0xe49659],
    [1.05,.193,ice],[1.16,.208,snow],[1.26,.147,snow],[1.29,0,snow]],10,.6)
  g.pad(-.03,.02,0,.33,.18,.35,snow,1,8)
  return g.geometry()
}

export function tower() {
  const g = new Sculpt()
  g.loft(0,0,0,[[-3,.5,navy],[.6,.43,0x457887],[.62,.39,red],[1.13,.36,red],
    [1.15,.35,white],[1.57,.34,white],[1.6,.32,navy],[9,.23,0x457887]],10)
  g.pad(0,9,0,.46,.19,1.12,navy)
  g.pad(0,9.16,0,.5,.12,1.17,snow)
  g.pad(0,9.46,0,.24,.25,.25,amber,1)
  return g.geometry()
}

export function cableCar() {
  const g = new Sculpt()
  g.pad(0,-.45,0,.065,.46,.06,navy)
  g.pad(0,-1.87,0,1.15,.98,.94,0xf54e21,.43,16)
  g.pad(0,-1.64,0,1.17,.51,.96,navy,.38,16)
  g.pad(0,-1.64,0,1.18,.43,.97,0x4f9fbc,.38,16)
  for(const x of [-.88,0,.88]) g.pad(x,-1.64,0,.075,.5,.98,navy,.2,8)
  g.pad(0,-2.21,0,1.16,.094,.95,0xffbd43)
  g.pad(0,-1,0,1.24,.15,1.04,snow,.39,16)
  g.pad(0,-2.85,0,.84,.092,.65,navy)
  return g.geometry()
}

export function snowFriend() {
  const g = new Sculpt()
  g.pad(0,.55,0,.68,.73,.63,0xeaf5ff,1,16)
  g.pad(0,1.49,0,.54,.53,.52,snow,1,16)
  g.pad(0,1.1,0,.51,.123,.48,red,.66,16)
  g.pad(-.29,.85,.49,.14,.27,.076,red,.31,12,-.27,.29)
  for (const side of [-1,1]) {
    g.pad(side*.19,1.54,.49,.047,.064,.041,navy,.86)
    g.pad(side*.26,1.42,.45,.081,.049,.03,0xff9b78,1)
    g.pad(side*.78,.84,0,.053,.47,.053,brown,.75,8,-side*.97)
  }
  g.pad(.023,1.435,.59,.085,.081,.17,0xff841f,.97,10,0,.21)
  g.pad(0,.89,.57,.063,.063,.04,navy,.9)
  g.pad(0,.58,.639,.063,.063,.043,navy,.9)
  g.loft(0,1.84,0,[[-.09,0,navy],[-.1,.51,mint],[.04,.52,mint],[.05,.47,0x0e6d94],
    [.23,.42,0x138eac],[.32,.28,0x36bec3],[.4,0,mint]],16)
  g.pad(0,2.27,0,.145,.145,.145,0xffb922,1,10)
  return g.geometry()
}

export function pickup(kind: 'coin'|'gem'|'chest'|'magnet'|'boost') {
  const g = new Sculpt()
  if (kind === 'coin') {
    g.loft(0,0,0,[[-.075,0,amber],[-.075,.34,0xffdb33],[-.04,.375,0xff8910],[.04,.375,0xffbc19],
      [.087,.348,0xffea50],[.088,.294,0xfff998],[.061,.271,0xf88a0a],[.061,0,0xffb41c]],20)
    g.rotate(0,0,0,0,PI/2,0,0)
    g.star(0,0,.081,.239,0xfff680)
    g.star(0,0,-.088,.239,0xfff680)
  } else if (kind === 'gem') {
    g.loft(0,0,0,[[-.49,0,0x3168f4],[.076,.474,0x10dcfb],[.153,.476,0x9dffff],
      [.338,.26,0x31a8ff],[.34,0,0x94eeff]],7,.95,.72,
      (p,a,i)=> { if (i===3) p[1] += .044*cos(a*3) })
    g.star(-.13,.09,.33,.16,snow,4)
  } else if (kind === 'chest') {
    g.pad(0,-.08,0,.52,.31,.39,0xb8442e)
    g.pad(0,.225,0,.54,.225,.40,red,.6)
    g.pad(0,.107,0,.55,.048,.412,amber)
    for(const x of [-.39,.39]) g.pad(x,.029,0,.067,.428,.421,amber)
    g.pad(0,.073,.43,.147,.166,.046,0xffde4a)
    g.pad(0,.071,.49,.04,.062,.018,brown)
  } else if (kind === 'magnet') {
    for(let i = 0;i<10;i++) {
      const a = PI*(i+.5)/10
      g.pad(.352*cos(a),.017-.352*sin(a),0,.128,.105,.143,red,.37,8,-a)
    }
    for (const s of [-1,1]) {
      g.pad(s*.35,.127,0,.128,.162,.144,red)
      g.pad(s*.35,.346,0,.128,.109,.144,white)
      g.pad(s*.35,.44,0,.128,.046,.144,0x69ddeb)
    }
  } else {
    g.loft(0,0,0,[[-.72,0,red],[-.44,.14,amber],[-.36,.14,0xffefa2],[-.32,.19,navy],
      [-.22,.18,navy],[-.21,.24,0xffb111],[.18,.253,white],[.23,.241,white],[.25,.24,red],[.49,.158,red],[.659,0,red]],14)
    g.pad(0,.034,.222,.14,.14,.059,navy,1)
    g.pad(0,.034,.267,.10,.10,.04,0x59eeff,1)
    for (const side of [-1,1]) g.pad(side*.26,-.195,0,.123,.209,.075,red,.45,12,side*.42)
    g.rotate(0,0,0,0,0,0,-.34)
  }
  return g.geometry()
}

export function jump() {
  const g = new Sculpt()
  // Pitch comes from the two sampled ground heights when placing the ramp.
  for (const s of [-1,1]) {
    g.pad(s*1.93,-.21,0,.078,.255,2.006,0x3a90c1)
    g.pad(s*1.93,.045,0,.088,.036,2.005,0xe7f5ff)
    g.pad(s*1.72,-.67,-1.62,.101,.75,.102,brown)
  }
  for(let i=0;i<8;i++) {
    g.pad(0,-.114,1.75-i*.5,1.87,.114,.25,i%2===0 ? 0xf1faff : 0xe1efff,.18)
  }
  for(const z of [-1.15,.0,1.15]) {
    for(const s of [-1,1]) g.pad(s*.619,.014,z,.754,.018,.23,0xff6320,.22,12,0,0,-s*.442)
  }
  return g.geometry()
}

export function gateFlag() {
  const g = new Sculpt()
  g.pad(0,2.19,0,.071,1.25,.071,brown,.65,8)
  g.pad(0,3.45,0,.141,.148,.141,snow,1,10)
  // Sweep a tapered flag from the pole to its tip. The back side faces
  // the rider on the left-hand markers.
  const start = g.points.length
  g.loft(0,2.65,0,[[0,0,red],[0,.653,red],[1.82,.09,0xff6d24],[1.89,0,0xff6d24]],10,.44,.115)
  g.rotate(start,0,2.65,0,0,0,PI/2)
  for (const z of [-.068,.068]) g.star(-.62,2.65,z,.34,snow,6)
  return g.geometry()
}

/** One opaque draw for the lake-blue band, its optional continuation on
 * a jump, and a single small pennant. Normals and colours never change. */
export function recordLine(half: number) {
  const g = new Sculpt()
  const lake = 0x087ddf, coral = 0xff503e
  const bands = [[-.197,0x14539d],[-.16,0x128bd9],[-.10,0x4edffa],
    [-.055,0xa0f9ff],[.04,0x25c1f9],[.139,lake],[.197,0x12479a]]
  for (let n=0;n<2;n++) {
    for (let k=0;k<bands.length;k++) {
      const [z,color] = bands[k], i = g.points.length/3
      g.vertex(-half,0,z,color)
      g.vertex(half,0,z,color)
      if (k) g.quad(i-2,i,i+1,i-1)
    }
  }
  const flagStart=g.points.length/3
  g.loft(0,0,0,[[-.054,.052,navy],[.068,.053,navy],[.097,.038,lake],
    [.91,.026,navy],[.96,.034,white]],8)
  g.pad(0,.067,0,.106,.066,.101,snow,.92,8)
  g.pad(0,.977,0,.053,.053,.053,coral,1,8)
  const k = g.points.length
  g.loft(0,.752,0,[[0,0,coral],[0,.168,0xe13e36],[.048,.178,coral],
    [.43,.038,0xff7a42],[.48,0,coral]],8,.55,.137)
  g.rotate(k,0,.752,0,0,0,PI/2)
  for (const z of [-.028,.028]) g.star(-.14,.752,z,.087,white)
  const geometry=g.geometry()
  const positions=geometry.getAttribute('position') as T.BufferAttribute
  positions.setUsage(T.DynamicDrawUsage)
  return {geometry,positions,initial:positions.array.slice(),flagStart}
}

export function goal(half: number) {
  const g = new Sculpt()
  // A checker band remains in sight after the overhead banner leaves
  // the chase camera's field of view.
  for (let i=0;i<32;i++) {
    const x = -half+i*half/16
    for (let j=0;j<2;j++) {
      const z = (j-1)*.4, color = (i+j)%2 ? 0xfffcf3 : 0x41699b
      const k = g.points.length/3
      g.vertex(x,.066,z,color)
      g.vertex(x,.066,z+.4,color)
      g.vertex(x+half/16,.066,z+.4,color)
      g.vertex(x+half/16,.066,z,color)
      g.quad(k,k+1,k+2,k+3)
    }
  }
  for (const s of [-1,1]) {
    const x = s*(half+.33)
    g.loft(x,0,0,[[-.35,.41,navy],[.74,.39,mint],[.77,.34,white],[1.06,.34,white],[1.08,.32,red],
      [6.89,.31,red],[6.93,.31,white],[7.46,.30,white],[7.49,.32,red],[8.89,.32,red],[9,.0,red]],12)
    g.pad(x,9.22,0,.49,.49,.49,amber,1)
  }
  const w = (half+.33) / 12
  for(let i=0;i<24;i++) {
    for(let j=0;j<2;j++) {
      const x = (i-11.5)*w
      g.pad(x,7.22+j*w,0,.51*w,.51*w,.108,(i+j)%2 ? white : navy,.24,8)
    }
  }
  g.pad(0,6.84,0,half+.53,.127,.17,red)
  g.pad(0,8.28,0,half+.59,.171,.18,red)
  g.pad(0,8.46,0,half+.58,.092,.22,snow)
  g.pad(0,7.63,.16,1.51,1.51,.36,0xff9832,1,20)
  g.star(0,7.63,.536,1.24,0xfff27a)
  return g.geometry()
}
