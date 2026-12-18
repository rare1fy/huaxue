// Change resolution only after sustained pressure. A long GC, a tab switch
// or a brief shader compile must not lock the next race into the low tier.
export class Quality {
  private tier=0
  private seconds=0
  private count=0
  private steady=0
  private misses=0
  private smoothFrames=0
  private saving=false
  get lean(){return this.saving||this.tier>=2}
  get level(){return this.saving?2:this.tier}
  pixels(dpr:number,w:number,h:number){
    const cap=Math.sqrt(980000/Math.max(1,w*h))
    const high=Math.min(dpr,cap,1.7)
    const scale=this.level===0?1:this.level===1?.82:this.level===2?.65:.52
    return Math.max(.8,Math.min(high,this.saving?1:1.7,high*scale))
  }
  sample(dt:number,saver:boolean,active:boolean) {
    const previous=this.level
    if(this.saving!==saver||!active||dt<=0||dt>.15){
      this.saving=saver
      this.seconds=this.count=this.steady=this.misses=this.smoothFrames=0
      return previous!==this.level
    }
    if(saver)return false
    this.seconds+=dt;this.count++
    this.smoothFrames=dt<=.020?this.smoothFrames+1:0
    if(dt>.027)this.misses++
    if(this.seconds<1.15)return false
    const fps=this.count/this.seconds,slow=this.misses/this.count
    // Don't drop quality on the strength of a stale window if frame pacing
    // has already stabilised over the last few frames.
    if((fps<43||slow>.29)&&this.smoothFrames<6){
      this.tier=Math.min(3,this.tier+1)
      this.steady=0
    }else if(fps>55&&slow<.05){
      if(++this.steady>=6){this.tier=Math.max(0,this.tier-1);this.steady=0}
    }else this.steady=0
    this.seconds=this.count=this.misses=0
    return previous!==this.level
  }
}
