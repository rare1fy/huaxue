import * as T from 'three'
import { platform as p, makeCanvas } from './platform'
import { Game,HERO_IDS } from './game'
import { createRiggedAnimal, type RiggedAnimalInstance } from './animals'
import { World } from './world'
import { Effects, makeSled } from './sled'
import { ground } from './ride'
import { Hud } from './hud'
import { Quality } from './performance'

function softShadow(){
  const cv=makeCanvas(128,128),c=cv.getContext('2d')!
  const shade=c.createRadialGradient(64,64,1,64,64,63)
  shade.addColorStop(0,'rgba(29,52,101,.72)')
  shade.addColorStop(.52,'rgba(27,59,115,.48)')
  shade.addColorStop(1,'rgba(41,72,150,0)')
  c.fillStyle=shade;c.fillRect(0,0,128,128)
  const mat=new T.MeshBasicMaterial({map:new T.CanvasTexture(cv),transparent:true,depthWrite:false})
  const m=new T.Mesh(new T.PlaneGeometry(1,1),mat)
  m.rotation.x=-Math.PI/2
  return m
}

export class Stage {
  readonly renderer=new T.WebGLRenderer({canvas:p.canvas,antialias:p.dpr<1.5,alpha:false,powerPreference:'high-performance'})
  private scene=new T.Scene()
  private camera=new T.PerspectiveCamera(45,1,.04,450)
  private world=new World(this.scene)
  private effects=new Effects(this.scene)
  private rider=new T.Group()
  private pivot=new T.Group()
  private actors=new Map<number,RiggedAnimalInstance>()
  private boards=new Map<number,T.Group>()
  private shadow=softShadow()
  private overlay=new T.Scene()
  private planeCam=new T.OrthographicCamera(-1,1,1,-1,.01,4)
  private hudMat=new T.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false})
  private sun=new T.DirectionalLight(0xfff3de,2)
  private quality=new Quality()
  readonly gallery=!p.wx&&/^#design(?:$|\/)/.test(location.hash)
  // Browsers composite the HUD independently. This avoids a full-screen
  // CanvasTexture upload on every frame and keeps type crisp at lower 3D DPR.
  private composite=p.wx||this.gallery
  private hudAge=1
  private previousHud=''
  hud=new Hud()
  constructor(){
    this.scene.add(this.rider,this.shadow)
    this.rider.add(this.pivot)
    this.pivot.position.y=-.82
    this.sun.position.set(-6,10,6)
    const rim=new T.DirectionalLight(0xbeeaff,.8)
    rim.position.set(3,5,-7)
    this.scene.add(new T.HemisphereLight(0xfffaff,0xd4e0ff,1.85),this.sun,rim)
    this.renderer.autoClear=false
    if(this.composite){
      this.overlay.add(new T.Mesh(new T.PlaneGeometry(2,2),this.hudMat))
      this.planeCam.position.z=1
    }else{
      const c=this.hud.canvas
      c.id='hud'
      c.style.cssText='position:absolute;inset:0;margin:auto;pointer-events:none;box-shadow:none'
      document.body.insertBefore(c,document.getElementById('boot'))
    }
    this.resize()
  }
  async prepare(g:Game){
    // Compile the first rocket, tracks and powder shaders while the loading
    // screen is up. Traverse hidden effects too, without spawning particles.
    this.actor(g)
    this.world.update(g.ride,0,0,this.camera,true,false)
    await this.renderer.compileAsync(this.scene,this.camera)
    if(this.composite)await this.renderer.compileAsync(this.overlay,this.planeCam)
  }
  private resolution(){
    const dpr=this.gallery?p.dpr:this.quality.pixels(p.dpr,p.w,p.h)
    this.renderer.setDrawingBufferSize(p.w,p.h,dpr)
  }
  resize(){
    this.resolution()
    this.camera.aspect=p.w/p.h
    this.camera.updateProjectionMatrix()
    this.hud.resize()
    this.hudAge=1
    if(!this.composite){
      this.hud.canvas.style.width=p.w+'px'
      this.hud.canvas.style.height=p.h+'px'
      return
    }
    this.hudMat.map?.dispose()
    const texture=new T.CanvasTexture(this.hud.canvas)
    texture.colorSpace=T.SRGBColorSpace
    texture.generateMipmaps=false
    texture.minFilter=T.LinearFilter
    this.hudMat.map=texture
    this.hudMat.needsUpdate=true
  }
  private actor(g:Game){
    if(!this.actors.has(g.hero)){
      const a=createRiggedAnimal(HERO_IDS[g.hero])
      this.actors.set(g.hero,a)
      this.pivot.add(a.root)
    }
    if(!this.boards.has(g.sled)){
      const model=makeSled(g.sled)
      model.scale.set(.87,1,.86)
      this.boards.set(g.sled,model)
      this.pivot.add(model)
    }
    const result=g.mode==='result', garage=g.mode==='garage'
    this.actors.forEach((a,i)=>a.root.visible=i===g.hero)
    this.boards.forEach((a,i)=>a.visible=i===g.sled&&!result)
    const a=this.actors.get(g.hero)!
    const r=g.ride,air=r.airborne&&!g.lobby
    const wave=g.greeting
    const bob=Math.sin(g.t*3.1)
    const scale=g.hero===8?1.05:1.58
    const load=Math.min(1,(g.t-g.impulse.land)/.32)
    const spring=load<1?Math.sin(load*Math.PI*2)*(1-load):0
    const thrust=Math.max(0,1-(g.t-g.impulse.rocket)/.4)
    const crouch=g.lobby?0:g.power*.16+(air?.08:.04)+Math.min(1,Math.abs(r.vx)*.1)*.05+.135*spring+.055*thrust
    const hop=result&&r.phase==='finish'?Math.sin(Math.min(1,g.age/.47)*Math.PI):0
    a.resetPose()
    a.root.position.set(0,result?.015+.24*hop:.273,0)
    a.root.scale.set(scale,scale*(1-crouch+.009*bob),scale)
    a.root.rotation.y=garage?0:g.lobby?.53+Math.sin(g.t*1.25)*.09:0
    a.rotWorld('Head',-.045+.04*bob,g.lobby?.08*Math.sin(g.t*1.5):-.035*r.vx,.125*wave+.035*bob)
    a.rotWorld('Spine',g.lobby?0:.19+crouch,.1*wave,g.lobby?.09*wave:-r.vx*.017)
    const rest=g.lobby?.08:air?1.18:.64
    a.rotWorld('UpperArm_L',-.15,0,rest+(1.28+.2*Math.sin(6*g.t)-rest)*wave)
    a.rotWorld('ForeArm_L',-.03,0,.15*wave)
    a.rotWorld('UpperArm_R',-.18,0,air?-1.25:g.lobby?-.17-.1*bob:-.6)
    a.rotWorld('ClawArm_L',0,0,bob*.3)
    a.rotWorld('ClawArm_R',0,0,-bob*.3)
    const swish=g.t*(g.lobby?3.6:6.4)
    a.rotWorld('Tail',.06*bob,.3*Math.sin(swish),0)
    a.rotWorld('TailCurl',.05*Math.cos(swish),.18*Math.sin(swish-.55),0)
    a.rotWorld('TailTip',0,.21*Math.sin(swish-1.1),0)
    const ear=.042*Math.sin(g.t*4.2)+(g.lobby?hop*.19:.22*spring)
    a.rotWorld('Ear_L',ear,0,ear*.48)
    a.rotWorld('Ear_R',ear,0,-ear*.48)
    return a
  }
  render(g:Game,dt:number){
    if(!this.gallery&&this.quality.sample(dt,g.d.saver,!g.paused&&g.age>.36))this.resolution()
    const lean=this.quality.lean
    const r=g.ride,cam=this.camera,ready=g.mode==='ready'
    const garage=g.mode==='garage',result=g.mode==='result'
    const floor=g.lobby?0:ground(r.s,r.level)
    const slope=g.lobby?0:Math.atan((ground(r.s+.4,r.level)-ground(r.s-.4,r.level))/.8)
    this.actor(g)
    const slide=ready?1.35*g.power:0
    const x=g.lobby?0:r.x-.7*g.aim*g.power,z=g.lobby?0:-r.s+slide
    const aspect=cam.aspect
    const airborne=Math.max(0,r.h-floor)
    if(g.lobby){
      const short=Math.min(1,Math.max(0,(aspect-.46)/.1))
      const shift=garage?0:result?-.46-.12*short:-.075
      const distance=(result?1.39:garage?1.25:1.14+.08*short)*Math.max(1,.46/aspect)
      cam.position.set(2*distance,1.48+shift,4*distance)
      cam.lookAt(0,1.085+shift,0)
      cam.fov=45
      const turn=garage?Math.max(0,1-(g.t-g.impulse.change)/.3):0
      this.rider.position.set(0,.82+.065*Math.sin(turn*Math.PI),0)
      this.rider.rotation.set(0,garage?g.yaw-.13+.6*g.switchDirection*turn**3:-.26+.04*Math.sin(g.t),0)
    }else{
      const diff=ready?0:Math.min(1,g.mode==='run'?g.age*2.8:1)
      const boost=Math.min(1,r.boost*3,Math.max(0,(g.t-g.impulse.rocket)*7))
      const launch=g.mode==='run'&&!r.revived?Math.sin(Math.min(1,g.age/.5)*Math.PI):0
      cam.fov=48+diff*(5+Math.min(r.speed/8,5))+boost*5+launch*3
      const dist=ready?Math.max(7.6,3.83/aspect)+slide*.72:5.9+diff*.75
      const impact=(g.t-g.impulse.land)*24
      const lift=airborne*.62-(g.mode==='run'?.105*Math.sin(impact)*Math.exp(-impact*.37):0)
      cam.position.set(x*(ready?.15:.83),floor+3.6+lift+(ready?.6:0),-r.s+dist)
      cam.lookAt(x*.93+Math.max(-.6,Math.min(.6,r.vx*.08)),floor+1.05+airborne*.61,-r.s-5.8)
      cam.rotateZ(.022*Math.tanh(r.vx/7))
      this.rider.position.set(x,r.h+.82,z)
      const crash=r.phase==='crash'?Math.min(1,g.mode==='rescue'?1:g.age*3.5):0
      this.rider.rotation.set(-r.pitch-crash*1.3,Math.PI+r.yaw-g.aim*.39+crash*.91,-r.roll+crash*.48,'YXZ')
    }
    cam.updateProjectionMatrix()
    const shade=this.shadow
    shade.position.set(x+.11,floor+.033,z-.065)
    shade.rotation.x=-Math.PI/2+slope
    shade.scale.set(2.5,2.9,1)
    shade.material.opacity=g.lobby?1:1/(1+airborne*.9)
    this.world.update(r,g.t,g.d.best[r.level]||0,cam,g.lobby,lean)
    this.effects.update(r,g.paused?0:dt,g.power,g.aim,ready,!g.lobby&&!ready,lean)
    this.renderer.clear()
    this.renderer.render(this.scene,cam)
    this.hudAge+=dt
    const stamp=g.mode+'|'+g.panel+'|'+g.pressed+'|'+g.toastUntil
    // A mini-game has a single onscreen canvas. Keep the last uploaded HUD
    // between updates. Touch response and aiming always bypass this throttle.
    if(this.gallery||stamp!==this.previousHud||ready||this.hudAge>=.031||(!p.wx&&!lean&&g.mode==='run')){
      this.previousHud=stamp
      this.hudAge=0
      this.hud.draw(g)
      if(this.composite)this.hudMat.map!.needsUpdate=true
    }
    if(this.composite)this.renderer.render(this.overlay,this.planeCam)
    return p.canvas
  }
}

