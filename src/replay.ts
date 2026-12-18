import { Game } from './game'
import { Meta } from './meta'
import { ease } from './motion'
import { finalStretch } from './gallery'

// A short, hands-free cut of the real game, only on the opt-in Web URL.
// Never persist example rewards, including when the page goes into hiding.
export class Replay extends Game {
  private part:'launch'|'slide'|'stop'|'bank'|'upgrade'|'gate'='launch'
  private reveal=0
  private gate!:Game['ride']
  override save(){}
  constructor(){
    super()
    this.restart()
  }
  private restart(){
    const {sound,music,saver}=this.d
    this.meta=new Meta(undefined)
    this.d=this.meta.data
    // Seek the long course behind the cover. Only the final 22 world units
    // need to run live, so the cut never simulates thousands of substeps.
    finalStretch(this,'gate')
    this.gate=this.ride
    this.gate.drainEvents()
    Object.assign(this.d,{sound,music,saver,haptic:false,coins:320,upgrades:[5,6,4,0]})
    this.d.best[1]=this.d.lastDistance[1]=155
    this.part='launch'
    this.ready()
  }
  private cut(){
    this.reveal=.23
    this.replayCover=1
  }
  override update(dt:number){
    if(this.paused)return
    this.reveal=Math.max(0,this.reveal-dt)
    this.replayCover=ease(this.reveal/.23)
    const age=this.age
    switch(this.part){
      case 'launch':
        this.power=ease((age-.81)/.54)
        if(age<.81&&age+dt>=.81)this.sound.play('charge')
        if(age>=1.76){this.fire();this.part='slide'}
        break
      case 'slide':
        if(age>=.71&&!this.jumps)this.act('jump')
        this.flip=age>.72&&age<1.34?1:0
        if(age>4.05)this.replayCover=ease((age-4.05)/.18)
        if(age>=4.23){
          // Skip an uneventful straight, retaining actual physics and distance.
          const r=this.ride
          for(let i=0;i<1800&&r.phase==='run'&&r.speed>1.38;i++)r.step(1/60)
          r.drainEvents()
          this.part='stop'
          this.cut()
        }
        break
      case 'stop':
        if(this.mode==='result'&&age>1.24){this.act('home');this.part='bank'}
        break
      case 'bank':
        if(this.mode==='home'&&age>1.03){this.act('up-1');this.part='upgrade'}
        break
      case 'upgrade':
        if(age>1.79)this.replayCover=ease((age-1.79)/.19)
        if(age>=1.98){
          this.setMode('run')
          this.ride=this.gate
          this.d.upgrades=[...this.ride.upgrades]
          this.previous=this.target
          this.pickups.reset()
          this.part='gate'
          this.cut()
        }
        break
      case 'gate':
        if(this.mode==='result'&&age>1.45){
          this.replayCover=ease((age-1.45)/.2)
          if(age>=1.65){this.restart();this.cut()}
        }
        break
    }
    super.update(dt)
  }
}

export function startReplay(){
  const exit=document.createElement('a')
  exit.href=location.pathname
  exit.textContent='动效回放　·　进入游戏 ›'
  exit.style.cssText='position:fixed;bottom:env(safe-area-inset-bottom);z-index:2;padding:2px 13px 3px;border-radius:12px 12px 0 0;background:#183456de;color:white;text-decoration:none;font:700 12px/15px Round,system-ui,sans-serif'
  document.body.appendChild(exit)
  return new Replay()
}
