import type { Game } from './game'
import type { Sheet } from './meta'

export const clamp01=(x:number)=>Math.max(0,Math.min(1,x))
export function easeOut(u:number){return 1-(1-clamp01(u))**3}
// One short overshoot, then settle exactly at 1, independent of frame rate.
export function popIn(u:number){
  const x=clamp01(u)-1
  return 1+2.35*x*x*x+1.35*x*x
}

export interface Layer {
  sheet:Sheet
  route:string
  depth:number
  tab:number
  page:string
}

const currencies=['tickets','coins','gems','chests','doubles'] as const
const icons=['ticket','coin','gem','box','rocket']
interface Award { icon:string; amount:number; born:number; x:number; y:number }

// A route change can happen between two pointer events in the same frame.
// Only the HUD that painted the current route knows where its actions are.
export function inputReady(g:Game,hud:{inputRevision:number;panelBlocked:boolean}){
  return g.active&&g.opening<0&&g.returning<0&&g.showcase<0&&
    g.upgradeAt!==g.t&&hud.inputRevision===g.inputRevision&&!hud.panelBlocked
}

export class UiMotion {
  private game?:Game
  private scope=''
  private hold=''
  private heldAt=0
  private release=''
  private releasedAt=0
  private tapTime=-10
  private now=0
  private sheetUp=false
  private wallet:number[]=[]
  private bumped:number[]=[]
  private sources=new Map<string,number>()
  readonly awards:Award[]=[]
  current?:Layer
  previous?:Layer
  transition:'open'|'swap'|'close'='open'
  direction=1
  private enteredAt=-1
  quiet=false
  private readonly reduced=typeof matchMedia==='function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  begin(g:Game){
    this.now=g.t
    this.quiet=!!g.preview||this.reduced
    const reset=this.game!==g||this.quiet
    if(reset){
      this.game=g
      this.current=this.previous=undefined
      this.awards.length=0
      this.sources.clear()
      this.enteredAt=-1
    }
    const scope=g.mode+'|'+g.panel+'|'+g.stack.length
    const entered=reset||this.scope!==scope
    this.sheetUp=!!g.panel||g.mode==='rescue'
    // A tap can begin and end between two frames. Latch that release on the
    // next draw, but never replay it on a new route with the same button id.
    if(entered){
      this.hold=this.release=''
      this.scope=scope
    }else if(!g.pressed&&(this.hold||this.tapTime!==g.tapTime)){
      this.release=this.hold||g.tapId
      this.releasedAt=g.t
    }
    if(g.pressed!==this.hold){
      this.hold=g.pressed
      this.heldAt=g.t
    }
    this.tapTime=g.tapTime
    if(this.release&&g.t-this.releasedAt>.26)this.release=''
    while(this.awards.length&&g.t-this.awards[0].born>.77)this.awards.shift()
    for(let i=0;i<currencies.length;i++){
      const amount=g.d[currencies[i]]
      const delta=amount-this.wallet[i]
      this.wallet[i]=amount
      if(reset){this.bumped[i]=-10;continue}
      if(delta===0||g.mode==='run'||g.mode==='result'&&!g.panel)continue
      this.bumped[i]=g.t
      if(delta>0&&this.sheetUp){
        const y=this.sources.get(g.tapId)??-1
        this.awards.push({icon:icons[i],amount:delta,born:g.t,x:302,y})
      }
    }
    this.sources.clear()
  }

  press(id:string,onPanel:boolean){
    if(this.quiet||!id||onPanel!==this.sheetUp)return 0
    if(id===this.hold)return .57+.43*easeOut((this.now-this.heldAt)/.072)
    if(id!==this.release)return 0
    const t=clamp01((this.now-this.releasedAt)/.245)
    return Math.cos(t*Math.PI*2.25)*(1-t)**2
  }

  bump(index:number){
    const t=clamp01((this.now-this.bumped[index])/.32)
    return Math.sin(t*Math.PI*1.55)*(1-t)
  }

  rowCenter(id:string,y:number){this.sources.set(id,y)}

  get age(){return this.quiet?10:this.now-this.enteredAt}

  get panelBlocked(){
    // Match the outgoing sheet's cubic fade. On close, let it disappear
    // before exposing the page. On swap the incoming sheet takes over sooner.
    return !this.quiet&&!!(this.current||this.previous)&&this.age<(this.transition==='close'?.13:.09)
  }

  updateSheet(g:Game,sheet?:Sheet){
    const old=this.current
    if(!sheet&&!old&&!this.previous)return
    const route=g.panel||'rescue'
    const tab=sheet?.tabs?.findIndex(t=>t.active)??-1
    // Page identity deliberately excludes countdown values and changing
    // balances. Keep the actual former rows, not a screenshot of the screen.
    let page=''
    if(sheet){
      if(route==='routes'||route==='tasks'||route==='events')page=sheet.rows[0]?.id||''
      if(route==='demo')page=sheet.title
    }
    const changed=!!sheet!==!!old || (!!sheet&&!!old&&(
      route!==old.route||old.tab!==tab||old.page!==page||old.depth!==g.stack.length))
    if(changed){
      this.previous=this.quiet?undefined:old
      this.transition=!sheet?'close':old?'swap':'open'
      this.direction=old&&(g.stack.length<old.depth||(old.tab>tab&&old.route===route)||
        (old.route===route&&old.tab===tab&&(g.tapId==='earlier'||g.tapId.endsWith(':prev'))))?-1:1
      this.enteredAt=this.now
      this.release=''
    }
    this.current=sheet?{sheet,route,tab,page,depth:g.stack.length}:undefined
    if(this.age>=.17)this.previous=undefined
  }
}
