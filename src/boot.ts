import { platform as p, makeCanvas, createImage } from './platform'
import logoUri from './assets/logo.webp'

export type BootState = 'loading'|'error'|'lost'

// Use a separate 2D canvas so recovery remains available if WebGL fails.
let emblem: HTMLImageElement | undefined
export function bootPicture(state:BootState,t:number,target=makeCanvas(p.canvas.width,p.canvas.height)) {
  const c=target.getContext('2d')!
  const w=390,h=w*target.height/target.width,y=h*.46
  const unit=target.width/w
  c.setTransform(unit,0,0,unit,0,0)
  const grad=c.createLinearGradient(0,0,0,h)
  grad.addColorStop(0,'#72b9f5')
  grad.addColorStop(.62,'#e0f1ff')
  grad.addColorStop(1,'#fff8ec')
  c.fillStyle=grad;c.fillRect(0,0,w,h)
  function hill(x:number,a:number,r:number,color:string){
    c.beginPath();c.arc(x,a,r,0,2*Math.PI);c.fillStyle=color;c.fill()
  }
  hill(28,h*.75+338,390,'#e7f1ff')
  hill(372,h*.78+315,382,'#f6fcff')
  hill(89,h*.91+382,436,'#fffdfa')
  for(let i=0;i<50;i++){
    const r=.75+1.4*(i%4)/3
    hill((113*i+Math.sin(t+i)*8+390)%390,(207*i+t*12*r)%h,r,'#ffffffbd')
  }
  c.textAlign='center';c.textBaseline='middle';c.fillStyle='#142c50'
  if(!emblem){emblem=createImage();emblem.src=logoUri}
  if(emblem.width)c.drawImage(emblem,36,y-123+Math.sin(3*t)*3,318,159)
  else {c.font='800 36px '+p.font;c.fillText('雪湾飞行队',195,y-37)}
  c.font='800 19px '+p.font
  c.fillText(state==='lost'?'画面暂时中断':state==='error'?'雪场加载失败':'准备雪橇中…',195,y+77)
  if(state==='loading'){
    c.lineCap='round'
    for(const [width,color,progress] of [[16,'#fffcf6',1],[10,'#ffbb39',.08+.88*(1-Math.exp(-t*1.9))]] as const){
      c.lineWidth=width;c.strokeStyle=color;c.beginPath()
      c.moveTo(100,y+111);c.lineTo(100+190*progress,y+111);c.stroke()
    }
  }else{
    c.font='700 15px '+p.font
    c.fillText(state==='lost'?'恢复后可从暂停页继续':'请检查浏览器图形加速是否开启',195,y+112)
    c.lineCap='round';c.lineWidth=49;c.strokeStyle='#ffcc3a';c.beginPath()
    c.moveTo(137,y+170);c.lineTo(253,y+170);c.stroke()
    c.font='800 20px '+p.font;c.fillText('点击重试',195,y+172)
  }
  return target
}

let request=0
export function boot(state:BootState|'done'){
  if(p.wx)return
  cancelAnimationFrame(request)
  const overlay=document.getElementById('boot')!
  overlay.hidden=state==='done'
  if(state==='done'){overlay.replaceChildren();return}
  const screen=makeCanvas(Math.round(p.w*p.dpr),Math.round(p.h*p.dpr))
  screen.style.cssText='width:'+p.w+'px;height:'+p.h+'px;box-shadow:none'
  overlay.replaceChildren(screen)
  overlay.style.pointerEvents=state==='loading'?'none':'auto'
  overlay.onclick=state==='loading'?null:()=>location.reload()
  overlay.ariaLabel=state==='loading'?'正在准备雪橇':'加载中断，点此重试'
  const start=performance.now()
  function draw(){
    bootPicture(state as BootState,(performance.now()-start)/1000,screen)
    if(state==='loading')request=requestAnimationFrame(draw)
  }
  draw()
}
