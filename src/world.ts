import * as T from 'three'
import { ground, HALF_WIDTH, ICE_HALF_WIDTH, ICE_LENGTH, RAMP_HEIGHT, RAMP_LENGTH, RAMP_HALF_WIDTH, type Ride } from './ride'
import * as S from './worldSculpt'
import { Weather } from './worldWeather'
import { RaceFx } from './raceFx'
export { finishSlide } from './raceFx'
export { THEMES } from './worldWeather'

const { cos, sin, PI, floor } = Math
const W = HALF_WIDTH
const sides = [-1,1] as const
const hash = (n: number) => {
  const a = sin(n * 163.28 + 23.44)*213.173
  return a - floor(a)
}

/** Keep only the local 164 m of piste on the GPU. The second half of
 * the index buffer wraps onto the same vertices, so even a window crossing
 * the seam draws once. Normal play only rewrites one or two rows per frame. */
function groom() {
  const xs=[0,W-.65,W,W+.48,W+1.4,W+2.1,W+3.6,W+5.5,W+7.6,W+9.5,W+10.6,W+11,W+11.4,W+12]
  const offsets=[...xs.slice(1).reverse().map(x=>-x),...xs]
  const rows=164, cols=offsets.length, stride=(cols-1)*6
  const slot=(s:number)=>((s%rows)+rows)%rows
  const indices=new Uint16Array(rows*2*stride)
  const points=new Float32Array(rows*cols*3)
  const colors=new Uint8Array(points.length)
  const normals=new Int8Array(points.length)
  const geometry=new T.BufferGeometry()
  const pos=new T.BufferAttribute(points,3).setUsage(T.DynamicDrawUsage)
  const norm=new T.BufferAttribute(normals,3,true).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position',pos)
  geometry.setAttribute('normal',norm)
  geometry.setAttribute('color',new T.BufferAttribute(colors,3,true))
  const color=new T.Color()
  for(let j=0;j<cols;j++) {
    const d=Math.abs(offsets[j])-W
    color.setHex(d<=10.7?0xf9fcff:d<=11?0xa7dff6:d<=11.4?0x6cbacf:0x3b869c)
    for(let i=0;i<rows;i++) {
      const start=(i*cols+j)*3
      colors[start]=Math.round(color.r*255)
      colors[start+1]=Math.round(color.g*255)
      colors[start+2]=Math.round(color.b*255)
    }
  }
  for(let i=0,k=0;i<rows*2;i++) for(let j=0;j<cols-1;j++) {
    const a=slot(i)*cols+j,b=slot(i+1)*cols+j
    indices[k++]=a;indices[k++]=a+1;indices[k++]=b+1
    indices[k++]=a;indices[k++]=b+1;indices[k++]=b
  }
  geometry.setIndex(new T.BufferAttribute(indices,1))
  let level=-1,end=-Infinity
  function row(s:number){
    const base=ground(s,level),slope=(ground(s+1,level)-ground(s-1,level))*.5
    const first=slot(s)*cols*3
    let previousSide=0,drift=0,bend=0
    for(let j=0;j<cols;j++){
      const x=offsets[j], side=Math.sign(x),d=Math.abs(x)-W
      const location=s*side+71*level
      if(side!==previousSide&&side!==0){
        drift=.46+.26*sin(location*.17)+.17*cos(location*.39)
        bend=2.36*sin(.095*location)+1.27*sin(.23*location)
        previousSide=side
      }
      let grade=0
      if(d>0){
        if(d<=.5)grade=d*.08
        else if(d<1.5)grade=.17+drift*(d-.46)*.84
        else grade=.19+drift*(.72+.6*cos(.5*d))+.15*sin(location*.41+d*1.63)
        if(d>9)grade-=(d-9)**2*.34
        if(d>10.7)grade-=(d-10.7)*2.86
      }
      const at=first+3*j
      points[at]=x+side*bend*Math.max(0,(d-4)/8)
      points[at+1]=base+grade
      points[at+2]=-s
    }
    for(let j=0;j<cols;j++){
      const at=first+3*j, l=j?at-3:at, r=j<cols-1?at+3:at
      const nx=(points[l+1]-points[r+1])/(points[r]-points[l])
      const q=127/Math.sqrt(1+nx*nx+slope*slope)
      normals[at]=Math.round(nx*q)
      normals[at+1]=Math.round(q)
      normals[at+2]=Math.round(slope*q)
    }
  }
  function update(s:number,nextLevel:number,lean:boolean){
    const first=floor(s)-13, length=lean?110:150, last=first+length
    if(level!==nextLevel || first<=end-rows || first>end+1) end=first-1
    level=nextLevel
    if(last>end){
      const from=slot(end+1), count=last-end
      for(let m=end+1;m<=last;m++)row(m)
      for(const attribute of [pos,norm]){
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(from*cols*3,Math.min(count,rows-from)*cols*3)
        if(from+count>rows)attribute.addUpdateRange(0,(from+count-rows)*cols*3)
        attribute.needsUpdate=true
      }
      end=last
    }
    geometry.setDrawRange(slot(first)*stride,length*stride)
  }
  return {geometry,update}
}

function icePatches(ride:Ride){
  const g=new S.Sculpt()
  const columns=[-1,-.93,-.69,0,.69,.93,1]
  const paint=[0xf6ffff,0xb9def9,0x75b8e9,0x93d7fc,0x6eb2ec,0xb8dcff,0xf4ffff]
  for(const lane of ride.ice) {
    const start=lane.s-ICE_LENGTH*.5
    for(let j=0;j<=ICE_LENGTH;j++){
      const s=start+j,y=ground(s,ride.level)+.013
      const edge=j===0||j===ICE_LENGTH
      for(let k=0;k<columns.length;k++){
        const edgeFade=Math.min(1,Math.min(j,ICE_LENGTH-j)/3)
        const ripple=.052*cos(s*1.1)+.036*sin(s*2.3+k*.16)
        const x=lane.x+ICE_HALF_WIDTH*(columns[k]*(.67+.33*edgeFade)+ripple)
        const id=g.points.length/3
        g.vertex(x,y,-s,edge?0xe3ffff:paint[k])
        if(j&&k)g.quad(id-1-columns.length,id-columns.length,id,id-1)
      }
    }
    // Inlaid arrows are split at the centre to follow the same slope.
    for(const offset of [-6,-5,2,3])for(const side of sides){
      const s=lane.s+offset, n=g.points.length/3
      for(const [x,d] of [[0,.33],[0,0],[side*.86,-.44],[side*.86,-.11]]){
        g.vertex(lane.x+x,ground(s+d,ride.level)+.024,-s-d,0xeaffff)
      }
      if(side>0)g.quad(n,n+1,n+2,n+3)
      else g.quad(n+3,n+2,n+1,n)
    }
  }
  return {geometry:g.geometry(),stride:g.indices.length/Math.max(1,ride.ice.length)}
}

function water() {
  const g = new S.Sculpt()
  g.vertex(-220,-3.5,160,0xffffff)
  g.vertex(220,-3.5,160,0xffffff)
  g.vertex(220,-3.5,-240,0xffffff)
  g.vertex(-220,-3.5,-240,0xffffff)
  g.quad(0,1,2,3)
  return g.geometry()
}

function peak() {
  const g = new S.Sculpt()
  g.loft(0,0,0,[[-14,0,0x74a1c7],[-10,54,0x70a1c8],[3,44,0x83a4d2],[9,36,0x8fadd8],
    [14,30,0x9dbbe0],[13,30,0xb4d4f2],[16,28,0xe5f4fe],[24,16,0xfafcfa],
    [29,8,0xfffef8],[34,2,0xfffdf7],[35.5,0,0xffffff]],38,.93,1,
    (p,a,j) => {
      if (j===0 || j===10) return
      const fold = .094*sin(5*a+.8)+.07*cos(3*a)+.085*cos(9*a)+.072*sin(17*a)
      p[0] = p[0]*(1+fold) + 3.3*sin(.31*j)
      p[2] *= 1+fold
      p[1] += fold*(j>3&&j<7?25:10)
    })
  return g.geometry()
}

function cloud() {
  const g = new S.Sculpt()
  for (const [x,y,z,w,h,d] of [
    [0,0,0,13,2.32,5],[-5,1.2,0,4.7,3.4,4],[-1,2.2,0,5.1,5.2,4.8],
    [4.32,1.56,.5,3.85,3.84,3.8],[8.04,1.2,-1,3.3,2.21,3.1],[.5,.65,3,6.1,2.23,3.3],
  ]) g.pad(x,y,z,w,h,d,0xffffff,.97,12)
  return g.geometry()
}

const cableHalf = W + 6
const wireY = (x: number) => 9.75+.23*x+.005*x*x
// Sweep one continuous tube for each wire. Adjacent sections share a ring.
function wires(y:(x:number)=>number,half:number,n:number,z:number,gap:number,r:number) {
  const g = new S.Sculpt()
  for(const side of sides) for(let j=0;j<=n;j++) {
    const x = (j*2/n-1)*half, start = g.points.length/3
    for(let i=0;i<5;i++) {
      const a = i*2*PI/5
      g.vertex(x,y(x)+r*cos(a),z+gap*side+r*sin(a),0x335984)
      const k=start+i, l=start+(i+1)%5
      if(j) g.quad(k-5,l-5,l,k)
    }
  }
  return g.geometry()
}

// The lobby looks out from a small, level terrace with a shallow hollow behind it.
function terraceY(x: number,s: number) {
  const fall = Math.min(1,Math.max(0,(s-1.5)/9))
  const bank = Math.min(1,Math.max(0,(Math.abs(x)-.8)*.67))
  return fall*(.38*sin(x*.79+s*.27)-.81*sin(s*.13)+.34*cos(x*.24-s*.52))
    + bank*(.15+.13*sin(x*2+s*.92))
}

function porch() {
  const g = new S.Sculpt()
  for(let s=-8;s<=76;s++) {
    for(let i=-24;i<=24;i++) {
      const x = i*(.37+Math.max(0,s-12)*.032)
      const j = g.points.length/3
      g.vertex(x,terraceY(x,s),-s,0xfffcf7)
      if(s>-8 && i>-24) g.quad(j-50,j-49,j,j-1)
    }
  }
  return g.geometry()
}

const liftY = (x:number) => 5.3+.40*x+.008*x*x

class Row {
  private readonly mesh: T.InstancedMesh
  private readonly local = new T.Object3D()
  private readonly bounds = new T.Sphere()
  private view?: T.Frustum

  constructor(scene:T.Scene, geo:T.BufferGeometry, material:T.Material, private readonly size:number) {
    geo.computeBoundingSphere()
    this.mesh = new T.InstancedMesh(geo,material,size)
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    scene.add(this.mesh)
  }
  place(x:number,y:number,s:number,w=1,yaw=0,pitch=0,h=w,d=w,tilt=0) {
    if (this.mesh.count>=this.size) return
    this.local.position.set(x,y,-s)
    this.local.scale.set(w,h,d)
    if (pitch===0 && tilt===0) {
      const a=cos(yaw), b=sin(yaw)
      this.local.matrix.set(a*w,0,b*d,x, 0,h,0,y, -b*w,0,a*d,-s, 0,0,0,1)
    } else {
      this.local.rotation.set(pitch,yaw,tilt,'YXZ')
      this.local.updateMatrix()
    }
    if (this.view) {
      this.bounds.copy(this.mesh.geometry.boundingSphere!).applyMatrix4(this.local.matrix)
      if (!this.view.intersectsSphere(this.bounds)) return
    }
    this.mesh.setMatrixAt(this.mesh.count++,this.local.matrix)
  }
  reset(view?: T.Frustum) {
    this.mesh.count = 0
    this.view = view
  }
  commit() {
    this.mesh.visible = this.mesh.count>0
    if (this.mesh.visible) this.mesh.instanceMatrix.needsUpdate = true
  }
}

// Exactly one record in the world. A new stop replaces the historical
// position, so close results cannot produce overlapping depth surfaces.
class PersonalBest extends Row {
  private readonly parts: ReturnType<typeof S.recordLine>
  private ride?: Ride
  private position = -1
  private stamp = -1
  private planted = false
  private pinX = 0
  private pinY = 0
  private side = -1
  private rampX = 0
  private rampEnd = -1

  constructor(scene:T.Scene,material:T.Material) {
    const parts=S.recordLine(W)
    super(scene,parts.geometry,material,1)
    this.parts=parts
  }

  mark(r:Ride,best:number,recordAge:number,fx:RaceFx) {
    const planted=r.phase==='stop' && recordAge>=0
    const s=planted?r.s:best
    if (!(s>0 && s<r.length)) return
    if (!planted && r.length-r.s>12) fx.record(r,s)
    if (s-r.s>74 || s<r.s-9) return
    const y=ground(s,r.level)
    const age=planted?Math.min(.54,recordAge):.54
    if (this.ride!==r || this.position!==s || this.planted!==planted) {
      this.position=s
      this.ride=r
      this.planted=planted
      this.stamp=-1
      this.rampEnd=-1
      // Fixed once placed. Face the open side when the sled stops near
      // either fence, and keep the tip inside the portrait close-up.
      this.side=r.x<-W+1.4?1:-1
      this.pinX=r.x+this.side*.79
      this.pinY=y
      for (const item of r.items) {
        if (item.s>s+RAMP_LENGTH) break
        if (item.kind!=='ramp' || item.s<s) continue
        this.rampX=item.x
        this.rampEnd=item.s
        if (Math.abs(item.x-this.pinX)<RAMP_HALF_WIDTH) this.pinY=this.rampHeight(s,r.level)
        break
      }
    }
    if (age!==this.stamp) {
      this.stamp=age
      this.shape(r,s,y,age)
    }
    this.place(0,y,s)
    if (planted && recordAge<.77) fx.plant(r,recordAge,this.pinX,this.pinY)
  }

  private rampHeight(s:number,level:number) {
    const end=this.rampEnd, start=end-RAMP_LENGTH
    const y=ground(start,level)
    return y+(ground(end,level)+RAMP_HEIGHT-y)*(s-start)/RAMP_LENGTH
  }

  private shape(r:Ride,s:number,y:number,age:number) {
    const {positions,initial,flagStart}=this.parts
    const spread=1-(1-Math.min(1,age/.32))**3
    const left=r.x+(-W-r.x)*spread, right=r.x+(W-r.x)*spread
    const gap=s>r.length-.84?.094:.047
    const land=Math.min(1,Math.max(0,(age-.085)/.235))
    const bounce=age<.32?0:.045*sin(PI*(age-.32)/.22)
    const scale=Math.min(1,land*2.9)
    for (let i=0;i<flagStart;i++) {
      const z=initial[i*3+2]
      let x=i%2?right:left, h=ground(s-z,r.level)+gap, offset=z
      if (i>=flagStart/2) {
        if (this.rampEnd<0) {
          positions.setXYZ(i,0,0,0)
          continue
        }
        const span=RAMP_HALF_WIDTH-.121
        x=Math.min(this.rampX+span,Math.max(this.rampX-span,x))
        offset=Math.min(s-this.rampEnd+RAMP_LENGTH,Math.max(s-this.rampEnd,z))
        h=this.rampHeight(s-offset,r.level)+.062
      }
      positions.setXYZ(i,x,h-y,offset)
    }
    for (let i=flagStart;i<positions.count;i++) {
      const k=i*3
      positions.setXYZ(i,this.pinX-this.side*initial[k]*scale,
        this.pinY-y+initial[k+1]*scale+.56*(1-land*land)+bounce,-this.side*initial[k+2]*scale)
    }
    positions.needsUpdate=true
  }
}

export class World {
  private readonly accents: RaceFx
  private readonly weather: Weather
  private readonly batches: ReturnType<typeof batchesFor>
  private readonly all: Row[]
  private readonly sea: T.Mesh
  private readonly piste: T.Mesh
  private readonly view = new T.Frustum()
  private readonly projection = new T.Matrix4()
  private readonly deck: T.Mesh
  private readonly lift: T.Mesh
  private readonly bed = groom()
  private readonly ice: T.Mesh
  private iceStride = 0
  private iceLevel = 0
  private level = 0
  private lean = false
  private origin = 0

  constructor(scene:T.Scene) {
    this.accents = new RaceFx(scene)
    this.weather = new Weather(scene,W)
    this.batches = batchesFor(scene,this.weather)
    this.all = Object.values(this.batches)
    this.sea = new T.Mesh(water(),this.weather.material('SEA'))
    this.piste = new T.Mesh(this.bed.geometry,this.weather.material('SNOWFIELD'))
    this.piste.frustumCulled = false
    this.ice = new T.Mesh(new T.BufferGeometry(),this.weather.material('SCENERY'))
    this.ice.frustumCulled = false
    this.deck = new T.Mesh(porch(),this.weather.material('PORCH'))
    this.lift = new T.Mesh(wires(liftY,8,12,-19,.23,.028),this.weather.material('SCENERY'))
    scene.add(this.sea,this.piste,this.deck,this.lift,this.ice)
  }

  private shadow(x:number,s:number,r:number,d=r) {
    if (s-this.origin>(this.lean?39:74)) return
    const y = ground(s,this.level)
    const slope = ground(s+.5,this.level)-ground(s-.5,this.level)
    this.batches.shade.place(x,y+.038,s,r,0,Math.atan(slope),1,d)
  }

  private horizon(s:number,t:number,lobby:boolean,yaw:number) {
    const {peaks,clouds} = this.batches
    for(let i=0;i<19;i++) {
      const a = i*2*PI/19 + .16 - yaw
      const r = 151 + 15*sin(i*11)
      const scale = i===0 ? .9 : i===18 ? 1.12 : .52+.42*hash(i+5)
      peaks.place(sin(a)*r,-3,s+cos(a)*r,.98+.36*hash(i),a+i*.35,0,scale*(lobby?.82:.85),1)
    }
    for(let i=0;i<9;i++) {
      const a = -1.51+i*.43+.043*sin(t*.082+i)-yaw
      const r = 141+8*sin(i)
      clouds.place(sin(a)*r,16+hash(i+7)*27,s+cos(a)*r,1.37+hash(i+3)*1.09,-a,0,.72+hash(i+9)*.61,1.5)
    }
  }

  private resort(s:number,t:number) {
    const b = this.batches
    const level = this.level
    const last=floor(s/5)+(this.lean?14:20)
    for (let i=floor(s/5)-3; i<=last; i++) {
      const m = i*5
      const y = ground(m,level), next = ground(m+5,level)
      const grade = Math.atan2(next-y,5)
      for (const side of sides) {
        const x = side*(W+.34)
        // Timber guards at the launch deck and on exposed ridges. Leave
        // natural snow banks along the rest of the descent.
        const section=(i+level*2+side*3+14)%14
        if(m<10 || section<4){
          b.post.place(x,y,m)
          if(i<last&&(m<5||section<3))b.rail.place(x,(y+next)*.5,m+2.5,1,0,grade,1,1/cos(grade))
          if(!this.lean && m-s<72) b.shade.place(x+.12,y+.038,m,.39,0,grade,1,.51)
        }
        if(section===0)b.flag.place(x,y,m,.69,(side<0?PI:0)+side*.35)
        const seed = i*77+level*29+side*173
        const scale = .73+hash(seed)*1.12
        const treeX = side*(W+2.79+hash(seed+3)*5.9)
        const chalet = (i+side)%7===0
        const lodge = side<0 && Math.abs(m-18)<7
        if (hash(seed+2)<.76 && !lodge && !chalet && (i-1+side)%7!==0) {
          const fir = i%2===0 ? b.fir : b.pine
          fir.place(treeX,y+.13,m,scale,hash(seed)*2*PI)
        }
        if (chalet) {
          const u = m+2.5
          b.cabin.place(side*(W+5.4),ground(u,level)+.24,u,1.24,-side*.62)
        }
        if ((i+side)%3===0 && !lodge && (!this.lean || m-s<42)) {
          b.rock.place((W+1.81)*side,y+.36,m,1.22,i*.7)
          b.rock.place((W+1.47)*side,y+.16,m+1.29,.77,i)
        }
      }
    }
    if (s<32) b.cabin.place(-W-5.4,.24+ground(18,level),18,1.51,.48)
    for(let i=Math.max(0,Math.ceil((s-46)/73));i<=floor((s+76)/73);i++) {
      const z = 34+i*73
      for (const sign of sides) {
        const x = sign*cableHalf
        b.towers.place(x,0,z,1,0,0,wireY(x)/9.28,1)
      }
      b.cable.place(0,0,z)
      const x = cableHalf*(.54+.42*sin(t*.21-.19+i*1.9))
      b.car.place(x,wireY(x),z,1,.21,0,1,1,.026*cos(t*2))
    }
  }

  private welcome(t:number,yaw:number) {
    const b = this.batches
    this.deck.rotation.y = this.lift.rotation.y = yaw
    const c = cos(yaw), u = sin(yaw)
    const stand = (batch:Row,x:number,s:number,scale:number,turn=0) =>
      batch.place(x*c-s*u,terraceY(x,s),s*c+x*u,scale,yaw+turn)
    stand(b.snowman,-1.70,5.8,.58,.23)
    stand(b.cabin,4.92,25,.74,-.27)
    stand(b.cabin,-4.58,27,.68,.46)
    stand(b.pine,-4.23,15,1.13,.33)
    stand(b.fir,-4.83,21,.56,.86)
    stand(b.fir,3.99,14,1.02,.21)
    stand(b.pine,2.81,7.32,.59)
    for(let i=0;i<(this.lean?14:23);i++) {
      const x = 24*hash(i+23)-12
      stand(i%2?b.pine:b.fir,x,32+hash(i)*27,.52+.67*hash(i+19),i)
    }
    for(const x of [-8,8]) {
      const base = terraceY(x,19)
      b.towers.place(x*c-19*u,base,19*c+x*u,.48,yaw,0,(liftY(x)-base)/9.29,.48)
    }
    const carX = 4.31+.29*sin(t*.41)
    b.car.place(carX*c-19*u,liftY(carX),19*c+carX*u,.62,yaw-.22,0,.62,.62,.033*sin(t*1.6))
  }

  private track(ride:Ride,t:number,best:number,finishAge:number,recordAge:number) {
    const b = this.batches, level = ride.level
    this.accents.frame(ride,t,this.lean)
    for(let index=0;index<ride.items.length;index++) {
      const item=ride.items[index]
      const {kind,x,s} = item
      if (s<ride.s-12) continue
      if (s>ride.s+(this.lean?77:105)) break
      if (kind==='coin'||kind==='gem') {
        this.accents.pickup(ride,item,index,b[kind])
        if (!item.taken) this.shadow(x,s,kind==='coin'?.35:.6,.33)
        continue
      }
      // A launch consumes its trigger, while the board and chase camera
      // still need to clear the back of the physical ramp.
      if (item.taken && kind!=='ramp') continue
      const y = ground(s,level)
      if (kind==='tree' || kind==='rock') {
        const r = kind==='tree' ? 1.37 : .99
        b[kind].place(x,y,s,1,s*.2)
        this.shadow(x+.22*r,s+.31*r,r,1.17*r)
      } else if (kind==='ramp') {
        const end = y+RAMP_HEIGHT, start = ground(s-RAMP_LENGTH,level)
        const angle = Math.atan2(end-start,RAMP_LENGTH)
        b.ramp.place(x,(start+end)/2,s-RAMP_LENGTH/2,1,0,angle,1,1/cos(angle))
        this.shadow(x+.24,s-1.45,2.3,2.43)
      } else {
        const h = y+(item.y??.9)+.082*sin(t*3+s*.31)
        b[kind].place(x,h,s,1.18,.33*sin(t*2+s))
        this.shadow(x,s,.6,.33)
      }
    }
    b.record.mark(ride,best,recordAge,this.accents)
    this.accents.render(ride,finishAge,b.coin,b.gem)
    if (ride.length-ride.s<137) b.goal.place(0,ground(ride.length,level),ride.length)
  }

  update(ride:Ride,t:number,best:number,camera?: T.Camera,lobby=false,lean=false,finishAge=0,recordAge=-1) {
    this.lean=lean
    this.weather.quality(lean)
    if (this.level!==ride.level) {
      this.level = ride.level
      this.weather.change(ride.level)
    }
    this.weather.uniforms.clock.value = t
    this.weather.uniforms.lobby.value = lobby ? 1 : 0
    // Debrief uses the terrace at the origin but retains the final race
    // distance in the ride so the result screen can show its rewards.
    const origin = this.origin = lobby ? 0 : ride.s
    this.sea.position.z = -origin
    this.ice.visible = false
    if(!lobby){
      this.bed.update(ride.s,ride.level,lean)
      if(this.iceLevel!==ride.level) {
        const patches=icePatches(ride)
        this.ice.geometry.dispose()
        this.ice.geometry=patches.geometry
        this.iceLevel=ride.level
        this.iceStride=patches.stride
      }
      let i=0
      while(i<ride.ice.length && ride.ice[i].s<ride.s-12-ICE_LENGTH/2)i++
      let j=i
      while(j<ride.ice.length && ride.ice[j].s<ride.s+(lean?74:105)+ICE_LENGTH/2)j++
      this.ice.visible=j>i
      this.ice.geometry.setDrawRange(i*this.iceStride,(j-i)*this.iceStride)
    }
    if (camera) {
      camera.updateMatrixWorld()
      this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      this.view.setFromProjectionMatrix(this.projection)
    }
    for(const batch of this.all) batch.reset(camera ? this.view : undefined)
    this.deck.visible = this.lift.visible = lobby
    this.piste.visible = !lobby
    const yaw = lobby && camera ? Math.atan2(camera.position.x,camera.position.z) : 0
    this.horizon(origin,t,lobby,yaw)
    if (lobby) {
      this.accents.mesh.visible = false
      this.welcome(t,yaw)
    }
    else {
      this.resort(ride.s,t)
      this.track(ride,t,best,finishAge,recordAge)
    }
    for(const batch of this.all) batch.commit()
  }
}

function batchesFor(scene:T.Scene,weather:Weather) {
  const field = weather.material('SCENERY'), toy = weather.material('TOY')
  const row = (geo:T.BufferGeometry,count:number,mat=field) => new Row(scene,geo,mat,count)
  const tree = S.spruce(false)
  return {
    peaks:row(peak(),19,weather.material('PEAK')),
    clouds:row(cloud(),9,weather.material('CLOUD')),
    fir:row(S.spruce(true),30), pine:row(tree,30), cabin:row(S.chalet(),10),
    tree:row(tree,12), rock:row(S.crag(),52), snowman:row(S.snowFriend(),1),
    post:row(S.marker(),54), rail:row(S.rail(),54), flag:row(S.gateFlag(),18),
    towers:row(S.tower(),6), cable:row(wires(wireY,cableHalf,14,0,.36,.041),3), car:row(S.cableCar(),3),
    ramp:row(S.jump(),4), record:new PersonalBest(scene,field), goal:row(S.goal(W),1),
    coin:row(S.pickup('coin'),40,toy), gem:row(S.pickup('gem'),10,toy),
    boost:row(S.pickup('boost'),4,toy), magnet:row(S.pickup('magnet'),4,toy),
    chest:row(S.pickup('chest'),3,toy),
    shade:row(new T.PlaneGeometry(2,2).rotateX(-PI/2),122,weather.shadow()),
  }
}
