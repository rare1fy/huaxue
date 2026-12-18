import * as T from 'three'
import { platform as p, makeCanvas } from './platform'
import { Game,HERO_IDS } from './game'
import { createRiggedAnimal, type RiggedAnimalInstance } from './animals'
import { World, finishSlide } from './world'
import { ease, arc, unit, releasePull } from './motion'
import { Effects, makeSled, disposeSled } from './sled'
import { gearTier } from './progression'
import { ground, METRES } from './ride'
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
  private board?:T.Group
  private boardKey=-1
  private aimed?:Game['ride']
  private aimedAt=0
  private leavingIntro=false
  private shadow=softShadow()
  private overlay=new T.Scene()
  private planeCam=new T.OrthographicCamera(-1,1,1,-1,.01,4)
  private hudMat=new T.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false})
  private sun=new T.DirectionalLight(0xfff3de,2)
  private quality=new Quality()
  private pickupOrigin=new T.Vector3()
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
  private actor(g:Game,orbit=1,show=0){
    if(!this.actors.has(g.hero)){
      const a=createRiggedAnimal(HERO_IDS[g.hero])
      this.actors.set(g.hero,a)
      this.pivot.add(a.root)
    }
    const ranks=g.displayRanks
    const key=g.sled*25+gearTier(1,ranks[1]??0)*5+gearTier(3,ranks[3]??0)
    if(!this.board||key!==this.boardKey){
      if(this.board)disposeSled(this.board)
      const model=makeSled(g.sled,ranks)
      model.scale.set(.87,1,.86)
      this.board=model
      this.boardKey=key
      this.pivot.add(model)
    }
    const result=g.mode==='result', garage=g.mode==='garage'
    this.actors.forEach((a,i)=>a.root.visible=i===g.hero)
    const stopped=result&&g.ride.phase==='stop'
    this.board.visible=!result||stopped
    const a=this.actors.get(g.hero)!
    const r=g.ride
    const win=g.mode==='outcome'&&r.phase==='finish'
    const air=r.airborne&&!g.lobby&&(!win||g.age<.28)
    const cheer=win?ease((g.age-.66)/.32):0
    const celebrating=show>0?arc((g.showAge-1.02)/.55)+.41*arc((g.showAge-1.62)/.31):0
    const wave=g.opening>=0?ease((g.opening-.22)/.44):win?cheer:stopped?ease((g.age-.32)/.42):show>0?
      1-show+show*ease((g.showAge-.88)/.25):Math.max(g.greeting,1-orbit)
    const bob=Math.sin(g.t*3.1)
    const scale=g.hero===8?1.05:1.58
    const load=Math.min(1,(g.raceTime-g.impulse.land)/.32)
    const spring=load<1?Math.sin(load*Math.PI*2)*(1-load)*g.landStrength:0
    const start=g.mode==='run'&&!r.revived
    const draw=start?releasePull(r.time,g.launchPower):g.power
    const push=start?g.launchPower*arc(r.time/.3):0
    const tuck=air?.5-.5*Math.cos(r.pitch):0
    const brace=air?ease(-r.vy/8)*(1-tuck):0
    const perk=g.mode==='home'&&g.showcase<0&&!g.reduced?arc((g.t-g.upgradeAt-.04)/.38):0
    const thrust=Math.max(0,1-(g.raceTime-g.impulse.rocket)/.4)
    const crouch=g.lobby?(show>0?.094*arc((g.showAge-.77)/.25):0):
      orbit*(draw*.16-.045*push+(air?.075+.104*tuck-.034*brace:g.mode==='run'?.118-.078*draw:.04)+Math.min(1,Math.abs(r.vx)*.1)*.05+.152*spring+.055*thrust+(win?.11*arc((g.age-.48)/.38):0))
    const hop=result&&r.phase==='finish'?arc(g.age/.47):win?arc((g.age-.86)/.48)+.42*arc((g.age-1.39)/.3):g.opening>=0?.48*arc((g.opening-.69)/.4):1.32*celebrating+.64*perk
    a.resetPose()
    a.root.position.set(0,(result&&!stopped?.015:.273)+.24*hop,0)
    a.root.scale.set(scale,scale*(1-crouch+.009*bob),scale)
    const resting=g.lobby?1:1-orbit
    a.root.rotation.y=garage?0:resting*(.53+Math.sin(g.t*1.25)*.09)
    a.rotWorld('Head',-.045+.04*bob+.14*spring-.11*push+.14*tuck-.11*perk,resting*.08*Math.sin(g.t*1.5)-(1-resting)*.035*r.vx,.125*wave+.035*bob)
    a.rotWorld('Spine',g.lobby?0:(.19*orbit+crouch)*(1-cheer),.1*wave,resting*.09*wave+(1-resting)*(win?-.09*Math.sin(g.age*9)*cheer:-r.vx*.017))
    const rest=g.lobby?.08+.45*perk:air?1.1-.51*tuck+.26*brace:.64-.22*draw+.28*push-.2*spring
    a.rotWorld('UpperArm_L',-.15,0,rest+(1.28+.2*Math.sin(6*g.t)+.26*celebrating-rest)*wave)
    a.rotWorld('ForeArm_L',-.03,0,.15*wave)
    a.rotWorld('UpperArm_R',-.18,0,air?-rest:resting*(-.17-.1*bob-.67*hop)-(1-resting)*(rest+cheer*(.65+hop*.24)))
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
    const r=g.ride,cam=this.camera,ready=g.mode==='ready',home=g.mode==='home'&&g.opening<0
    if(ready&&g.power>0&&this.aimed!==r){this.aimed=r;this.aimedAt=g.age}
    const accelerate=this.aimed===r?Math.max(0,g.age-this.aimedAt)*4:0
    const orbit=ready&&!g.reduced?ease((g.age+accelerate)/.8):1
    const showcasing=home&&g.showcase>=0
    const show=showcasing?ease(g.showAge/.68)*(1-ease((g.showAge-1.92)/.68)):0
    if(g.opening>=0)this.leavingIntro=true
    if(g.opening<0&&(!home||g.age>.36))this.leavingIntro=false
    const settle=home&&this.leavingIntro?ease(g.age/.36):1
    const garage=g.mode==='garage',result=g.mode==='result'
    const win=g.mode==='outcome'&&r.phase==='finish'
    const finishAge=win?g.age:0
    const glide=finishSlide(finishAge)
    const floor=g.lobby?0:ground(r.s+glide,r.level)
    const slope=g.lobby?0:Math.atan((ground(r.s+.4,r.level)-ground(r.s-.4,r.level))/.8)
    this.actor(g,orbit,show)
    // Keep the sled on the elastic until it has released the actual draw.
    const releasing=g.mode==='run'&&!r.revived
    const pull=ready?g.power:releasing?releasePull(r.time,g.launchPower):0
    const slide=1.35*pull
    const x=g.lobby?0:r.x-.7*(ready?g.aim:g.launchAim)*pull,z=g.lobby?0:-r.s+slide-glide
    const aspect=cam.aspect
    const wide=ease((aspect-.455)/.145),homeDist=(7.42-.25*wide)*Math.max(1,.455/aspect)
    const homeYaw=.24,bodyYaw=-.26+.04*Math.sin(g.t)
    const standWidth=.735+.19*wide
    const homeFocus=.612-.022*wide
    const readyFocus=.99-.23*wide,readyAhead=4.45
    const airborne=Math.max(0,r.h-floor)
    if(home){
      const sling=g.showcase===0, rocket=g.showcase===3
      const zoom=sling?1.09:g.showcase===2?.88:.726
      const d=homeDist*(1+(zoom-1)*show)
      const a=homeYaw+show*(rocket?.44:sling?-.24:.31)
      const old=(1.14+.08*unit((aspect-.46)/.1))*Math.max(1,.46/aspect)
      cam.position.set(2*old*(1-settle)+d*Math.sin(a)*settle,1.405+.425*settle+show*(rocket?.53:.23),
        4*old*(1-settle)+d*Math.cos(a)*settle)
      cam.lookAt(0,1.01+(homeFocus-1.01)*settle+show*(sling?.27:rocket?.09:.056),0)
      cam.fov=45
      const showcaseYaw=rocket?-2.05+2.26*ease((g.showAge-1.33)/.57):g.showcase===1?-.38:sling?.19:.33
      this.rider.position.set(0,.82,0)
      this.rider.rotation.set(0,bodyYaw+show*showcaseYaw,0)
    }else if(g.lobby){
      const short=Math.min(1,Math.max(0,(aspect-.46)/.1))
      const shift=garage?0:result?-.46-.12*short:-.075
      const entry=g.opening>=0?1-ease(g.opening/1.26):0
      const distance=(result?1.39:garage?1.25:1.14+.08*short)*Math.max(1,.46/aspect)
      cam.position.set((2-.66*entry)*distance,1.48+shift+.39*entry,(4+1.34*entry)*distance)
      cam.lookAt(0,1.085+shift,0)
      cam.fov=45
      const turn=garage?Math.max(0,1-(g.t-g.impulse.change)/.3):0
      this.rider.position.set(0,.82+.065*Math.sin(turn*Math.PI),0)
      this.rider.rotation.set(0,garage?g.yaw-.13+.6*g.switchDirection*turn**3:-.26+.04*Math.sin(g.t),0)
    }else if(ready){
      // Split the half-turn between a real camera arc and the sled. Crest
      // over the launch deck before the downhill run comes into view.
      const sweep=Math.sin(Math.PI*orbit)
      const angle=homeYaw*(1-orbit)+.89*sweep
      const d=homeDist*(1-orbit)+(Math.max(7.6,3.83/aspect)+slide*.72)*orbit
      const ahead=readyAhead*ease((orbit-.32)/.68)
      cam.position.set(.15*x+d*Math.sin(angle),1.83+2.37*orbit+3.25*sweep,d*Math.cos(angle)+slide)
      cam.lookAt(.93*x-ahead*Math.sin(angle),homeFocus+(readyFocus-homeFocus)*orbit,-ahead*Math.cos(angle))
      cam.fov=45+3*orbit
      this.rider.position.set(x,.82,z)
      this.rider.rotation.set(0,bodyYaw*(1-orbit)-Math.PI*orbit-g.aim*.39,0)
    }else{
      const diff=ease(releasing?r.time*2.8:1)
      const boost=Math.min(1,r.boost*3,Math.max(0,(g.raceTime-g.impulse.rocket)*7))*(1-ease(finishAge/.55))
      const launch=releasing?arc(r.time/.42)*g.launchPower:0
      // At t=0 the camera is still behind the sled by the full draw plus
      // the ready view's 72% dolly. Ease that offset out after the release.
      const lag=releasing?1.35*1.72*g.launchPower*(1-unit(r.time/.26))**2-slide:0
      cam.fov=48+diff*(9+Math.min(r.speed/8,5))+(g.reduced?0:boost*4+launch*5.4)
      const dist=Math.max(7.6,3.83/aspect)*(1-diff)+9.84*diff
      const impact=(g.raceTime-g.impulse.land)*24
      const lift=airborne*.71-(g.mode==='run'&&!g.reduced?.175*g.landStrength*Math.sin(impact)*Math.exp(-impact*.37):0)
      const stop=result&&r.phase==='stop'?ease(g.age/.75):0
      const close=stop||ease(finishAge/1.11),turn=stop||ease((finishAge-.18)/.73)
      const turnBank=Math.sin(turn*Math.PI)
      const fall=1-ease(finishAge/.43)
      cam.fov+=(45-cam.fov)*close
      const shake=r.phase==='crash'&&!g.reduced?Math.sin(g.age*68)*Math.exp(-11*g.age):0
      const drift=close*(.75+turnBank*.65)+stop*.55
      cam.position.set(x*(.15+.68*diff+.17*close)+drift+.16*shake,
        floor+(4.2-.6*diff+lift)*(1-close)+1.64*close,
        z+(dist+lag)*(1-close)+close*(4.9+1.64*stop)*Math.max(1,.46/aspect))
      cam.lookAt(x*(.93+.07*close)+Math.max(-.6,Math.min(.6,r.vx*.08))*diff,
        floor+1.05+(readyFocus-1.05)*(1-diff)+airborne*.71*fall+.1*close+.42*diff*(1-close)-.52*stop,
        z-slide-readyAhead*(1-diff)*(1-close))
      if(!g.reduced)cam.rotateZ(.022*diff*Math.tanh(r.vx/7)+turnBank*.04+.028*shake)
      this.rider.position.set(x,(win?floor+airborne*fall:r.h)+.82,z)
      const crash=r.phase==='crash'?Math.min(1,g.mode==='rescue'?1:g.age*3.5):0
      const pitch=win?Math.atan2(Math.sin(r.pitch),Math.cos(r.pitch))*fall:r.pitch
      this.rider.rotation.set(-pitch-crash*1.3+.06*turnBank,Math.PI+r.yaw*fall-g.aim*.39+crash*.91+Math.PI*turn,-r.roll*fall+crash*.48-.15*turnBank,'YXZ')
    }
    cam.updateProjectionMatrix()
    const shade=this.shadow
    shade.position.set(x+.11,floor+.033,z-.065)
    shade.rotation.x=-Math.PI/2+slope
    shade.scale.set(2.5,2.9,1)
    shade.material.opacity=g.lobby?1:1/(1+airborne*.9*(1-ease(finishAge/.43)))
    const best=result?g.previous:g.d.best[r.level]||0
    this.world.update(r,g.t,best/METRES,cam,g.lobby||orbit<.39,lean,finishAge,g.recordAge)
    this.effects.update(r,g.paused?0:dt,g.power,g.aim,ready,!g.lobby&&!ready,lean||g.reduced,finishAge,
      home,standWidth,home?1:1-orbit,home?settle*(1-show*(g.showcase===1||g.showcase===3?1:0)):1,g.launchPower,g.launchAim)
    if(showcasing)this.effects.showUpgrade(g.showcase,g.showAge,this.rider.rotation.y)
    if(g.pickups.flights.length){
      const v=this.pickupOrigin.copy(this.rider.position)
      v.y+=.3
      v.project(cam)
      g.pickups.project(unit((1+v.x)*.5),unit((1-v.y)*.5))
    }
    this.renderer.clear()
    this.renderer.render(this.scene,cam)
    this.hudAge+=dt
    const stamp=(g.opening>=0?'intro':g.mode)+'|'+g.panel+'|'+g.pressed+'|'+g.toastUntil
    // A mini-game has a single onscreen canvas. Keep the last uploaded HUD
    // between updates. Touch response and aiming always bypass this throttle.
    if(this.gallery||this.hud.inputRevision!==g.inputRevision||stamp!==this.previousHud||ready||showcasing||this.hudAge>=.031||
        (!p.wx&&!lean&&(g.mode==='run'||g.mode==='outcome'||g.opening>=0||g.age<1||g.panelAge<.5||g.t-g.tapTime<.44||Math.abs(g.t-g.toastUntil)<.27))){
      this.previousHud=stamp
      this.hudAge=0
      this.hud.draw(g)
      if(this.composite)this.hudMat.map!.needsUpdate=true
    }
    if(this.composite)this.renderer.render(this.overlay,this.planeCam)
    return p.canvas
  }
}
