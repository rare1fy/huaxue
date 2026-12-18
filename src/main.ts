import { platform as p } from './platform'
import { boot } from './boot'
import { animalReady } from './animals'
import { Game, HERO_IDS } from './game'
import { Stage } from './stage'
import { artReady } from './hud'
import { inputReady } from './uiMotion'

function controls(g:Game,stage:Stage){
  const hud=stage.hud
  const keys=new Set<string>()
  const contacts=new Map<number,{x:number,y:number,hit:string,travel:number}>()
  const clamp=(x:number)=>Math.max(-1,Math.min(1,x))
  let drag=-1, flip=-1, revision=g.inputRevision
  function syncInput(){
    const ready=inputReady(g,hud)
    // Cancel the entire gesture, even if its release lands on a new button
    // with the same id or the same panel is reopened before the next frame.
    if(revision!==g.inputRevision||(!ready&&(contacts.size||keys.size))){
      revision=g.inputRevision
      contacts.clear();keys.clear()
      drag=flip=-1
      g.pressed='';g.steer=g.flip=0
    }
    return ready
  }
  p.pointer((type,px,py,id)=>{
    if(type==='down'){
      g.sound.unlock()
      if(g.skipOpening())return
    }
    if(!syncInput())return
    const x=px/hud.unit,y=py/hud.unit
    const hit=hud.hit(x,y)
    if(type==='down'){
      contacts.set(id,{x,y,hit,travel:0})
      g.pressed=hit
      if(hit==='jump'||hit==='rocket'){
        if(g.mode!=='run'||g.paused)return
        if(hit==='jump'){flip=id;g.flip=1}
        g.act(hit)
      }else if(!hit&&!g.panel&&drag===-1){
        drag=id
        if(g.mode==='ready')g.sound.play('charge')
        if(g.mode==='run'&&g.ride.airborne)g.flip=1
      }
      return
    }
    const a=contacts.get(id)
    if(!a)return
    const dx=x-a.x,dy=y-a.y
    if(id===drag&&!g.panel){
      if(g.mode==='ready'){
        g.power=Math.max(0,clamp(dy/Math.min(155,hud.safe*.2)))
        g.aim=clamp(-dx/133)
      }else if(g.mode==='run'){
        g.steer=clamp(dx/70)
        if(g.ride.airborne)g.flip=dy>55?-1:1
      }else if(g.mode==='garage'){
        a.travel+=Math.abs(dx)
        g.yaw+=dx*.015
        a.x=x
      }
    }
    if(type==='move')return
    contacts.delete(id);g.pressed=''
    if(id===flip){g.flip=0;flip=-1}
    if(id===drag){
      drag=-1;g.steer=0;if(flip===-1)g.flip=0
      if(g.mode==='ready'&&type==='up')g.fire()
      else if(g.mode==='garage'&&!g.outfit&&type==='up'&&a.travel<8&&Math.abs(dy)<9&&
        Math.abs(x-195)<122&&Math.abs(y-hud.top-hud.safe*.5)<hud.safe*.21)g.act('wave')
      else{g.aim=0;g.power=0}
    }else if(type==='up'&&hit&&a.hit===hit&&hit!=='jump'&&hit!=='rocket')g.act(hit)
  })
  if(!p.wx){
    document.addEventListener('keydown',e=>{
      if(e.repeat)return
      g.sound.unlock()
      if(g.skipOpening()){e.preventDefault();return}
      if(!syncInput())return
      keys.add(e.code)
      if(e.code==='Escape'){g.act('back');return}
      if(g.panel)return
      if(e.code==='Space'||e.code==='Enter'){
        e.preventDefault()
        if(g.mode==='home')g.act('go')
        else if(g.mode==='ready'){g.power=1;g.fire()}
        else if(g.mode==='run'){g.act('jump');g.flip=1}
        else if(g.mode==='result')g.act(g.ride.phase==='finish'?'next':g.ride.phase==='stop'?'home':'retry')
        else if(g.mode==='rescue')g.act('end')
      }
      if(g.mode==='run'&&(e.code==='KeyR'||e.code==='ShiftLeft'))g.act('rocket')
      if(g.mode==='garage'&&e.code.startsWith('Arrow'))g.act(e.code==='ArrowLeft'?'prevItem':'nextItem')
    })
    document.addEventListener('keyup',e=>{
      keys.delete(e.code)
      if(e.code==='Space'||e.code==='Enter')g.flip=0
      if(drag<0)g.steer=0
    })
    window.addEventListener('blur',()=>{keys.clear();g.flip=g.steer=0})
  }
  return ()=>{
    if(syncInput()&&!g.paused&&g.mode==='run'&&drag===-1){
      g.steer=Number(keys.has('ArrowRight')||keys.has('KeyD'))-Number(keys.has('ArrowLeft')||keys.has('KeyA'))
    }
  }
}
async function start(){
  if(!p.wx)await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
  const replay=!p.wx&&location.search==='?replay=1'&&!location.hash
  const g=replay?(await import('./replay')).startReplay():new Game()
  // Warm audio only inside a trusted gesture, even during shader compilation.
  const unlock=()=>{g.sound.set(g.d.sound,g.d.music,true);g.sound.unlock()}
  if(!p.wx)document.addEventListener('pointerdown',unlock,{once:true})
  const stage=new Stage()
  await Promise.all([artReady,animalReady(HERO_IDS[g.hero]),stage.prepare(g)])
  if(!p.wx){
    await Promise.all([document.fonts.load('800 28px Round','雪湾'),document.fonts.load('800 24px Latin','123')])
    if(!replay)document.removeEventListener('pointerdown',unlock)
    if(stage.gallery){
      boot('done')
      const {gallery}=await import('./gallery')
      await gallery(state=>stage.render(state,1/60))
      return
    }
    // CompileAsync does not upload hidden meshes or rasterize the race HUD.
    // Exercise one frame while the Web loading cover is still opaque.
    const warm=new Game()
    warm.d=g.d
    warm.preview=true
    warm.ready(g.ride.level)
    warm.ride.launch(1,0)
    warm.ride.step(.1)
    warm.setMode('run')
    stage.render(warm,0)
  }
  if(!replay&&(p.wx||!g.reduced))g.opening=0
  const input=replay?()=>{}:controls(g,stage)
  // Avoid CPU texture conversion spikes in the middle of a run.
  const others=HERO_IDS.filter(id=>id!==HERO_IDS[g.hero])
  const preload=()=>{
    if(!others.length)return
    if(!g.active||g.mode!=='garage'){setTimeout(preload,850);return}
    const id=others.shift()!
    void animalReady(id).catch(()=>{}).finally(()=>setTimeout(preload,350))
  }
  setTimeout(preload,900)
  let last=-1,visible=false,lost=false
  if(!p.wx){
    p.canvas.addEventListener('webglcontextlost',e=>{
      e.preventDefault()
      lost=true
      if(!replay&&g.mode==='run'&&!g.panel)g.show('pause')
      g.save()
      g.sound.set(false,false,false)
      boot('lost')
    })
    p.canvas.addEventListener('webglcontextrestored',()=>{
      stage.resize()
      lost=false;last=-1
      boot('done')
    })
  }
  p.resize(()=>stage.resize())
  p.active(active=>{
    last=-1;g.active=active
    if(!active){
      if(!replay&&g.mode==='run'&&!g.panel)g.show('pause')
      g.save();g.sound.set(false,false,false)
    }
  })
  function frame(time:number){
    p.frame(frame)
    if(!g.active||lost)return
    // Keep high-refresh phones from running the whole scene at 120 Hz.
    if(last>=0&&time-last<(g.d.saver||g.paused?30:10))return
    const dt=last>=0?Math.min(.10,Math.max(0,(time-last)/1000)):0
    last=time
    input();g.update(dt);stage.render(g,dt)
    if(!p.wx&&!visible){
      visible=true;boot('reveal')
    }
  }
  p.frame(frame)
}
start().catch(err=>{
  console.error(err)
  boot('error')
})
