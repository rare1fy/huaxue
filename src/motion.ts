export const TITLE_SECONDS=1.35
export const TITLE_BEATS=[.26,.366,.472,.578,.736]
export const FINISH_SECONDS=2.16
export const RETURN_COVER=.14
export const RETURN_REVEAL=.22
export const BANK_START=.51
export const BANK_SPAN=.28
export const unit=(x:number)=>Math.max(0,Math.min(1,x))
export const releasePull=(seconds:number,power:number)=>power*(1-unit(seconds/.105))**3
export const bankProgress=(seconds:number)=>unit((seconds-BANK_START)/BANK_SPAN)
export function ease(t:number){
  t=unit(t)
  return t*t*(3-2*t)
}
export function pop(t:number){
  const x=unit(t)-1
  return 1+2.65*x*x*x+1.65*x*x
}
export function arc(t:number){
  return t<=0||t>=1?0:4*t*(1-t)
}

export type Prize='coin'|'gem'|'chest'
type Flight={kind:Prize,value:number,start:number,arrival:number,x:number,y:number,side:number}

// Use active play time. A WebGL pause, menu or app switch must not consume
// the trail, play a backlog of chimes, or change the underlying rewards.
export class Pickups{
  time=0
  private serial=0
  readonly pending={coin:0,gem:0,chest:0}
  readonly impact={coin:-2,gem:-2,chest:-2}
  readonly flights:Flight[]=[]
  reset(){
    this.flights.length=this.serial=this.time=0
    this.pending.coin=this.pending.gem=this.pending.chest=0
    this.impact.coin=this.impact.gem=this.impact.chest=-2
  }
  add(kind:Prize,value:number,magnetic:boolean){
    const start=this.time+(magnetic?.28:.12)
    const side=this.serial++%2?1:-1
    this.pending[kind]+=value
    this.flights.push({kind,value,start,arrival:start+.415,x:NaN,y:NaN,side})
  }
  tick(dt:number,chime:(kind:Prize)=>void){
    this.time+=dt
    for(let i=0;i<this.flights.length;){
      const f=this.flights[i]
      if(this.time<f.arrival){i++;continue}
      this.pending[f.kind]-=f.value
      this.impact[f.kind]=Math.max(this.impact[f.kind],f.arrival)
      chime(f.kind)
      this.flights.splice(i,1)
    }
  }
  // Save the world-to-screen projection at handoff, not the position on a
  // later frame after a jump, a turn or a change in the camera's field of view.
  project(x:number,y:number){
    for(const f of this.flights){
      if(this.time>=f.start&&!Number.isFinite(f.x)){f.x=x;f.y=y}
    }
  }
}
