import { makeCanvas } from './platform'
import { TITLE_BEATS, TITLE_SECONDS, unit, ease, arc } from './motion'

// The 1774 × 887 sign has one continuous ivory inset. Only its centre
// contains lettering. Work at half resolution once, keeping the original
// wood, snow and flags at full resolution throughout the animation.
const W=1774, X=344, Y=372, BW=544, H=136, CELL=128
const centres=[470,694,904,1116,1320]
const feet=[629,596,592,603,631]
const tilts=[-.13,.095,-.09,.11,.15]
const last=TITLE_BEATS[TITLE_BEATS.length-1]
const finish=Math.min(TITLE_SECONDS,1.2)

let cached:HTMLImageElement|undefined
let atlas:HTMLCanvasElement|undefined

function separate(logo:HTMLImageElement){
  const sheet=makeCanvas(CELL*centres.length,H*2)
  const c=sheet.getContext('2d')!
  c.drawImage(logo,X,Y,BW*2,H*2,0,0,BW,H)
  const plate=c.getImageData(0,0,BW,H)
  const ink=typeof c.createImageData==='function'
    ?c.createImageData(sheet.width,H)
    :c.getImageData(0,H,sheet.width,H)
  const p=plate.data,d=ink.data
  for(let row=0;row<H;row++){
    const y=Y+2*row+1
    // The gap between 行 and 队 slopes left below the crossbar.
    const cut=1234-.24*Math.max(0,y-488)
    for(let col=0;col<BW;col++){
      const x=X+2*col+1
      const i=x<580?0:x<802?1:x<1006?2:x<cut?3:4
      const a=(row*BW+col)*4
      const top=x<486?417-.18*(x-355):x<664?389:x<1160?374:x<1272?393:x<1360?400:412
      const bottom=x<562?640:x<1100?607:x<1200?616:642
      const mask=unit(Math.min(x-350,1430-x,y-top,bottom-y)/7)
      if(!mask){p[a+3]=0;continue}

      // Remove the warm backing colour from antialiased edges before
      // rotating the dark letters. Preserve the original navy highlights.
      const tone=(y-400)/200
      const edge=((x-W*.5)/540)**2
      const r=251-2.5*tone-2*edge,g=240-3*tone-2*edge,b=232-4*tone-2.5*edge
      const opacity=p[a]<38?1:unit((r-p[a])/(r-5))
      if(opacity>.025){
        const dst=4*(row*sheet.width+i*CELL+CELL/2+(X-centres[i])/2+col)
        d[dst]=r+(p[a]-r)/opacity
        d[dst+1]=g+(p[a+1]-g)/opacity
        d[dst+2]=b+(p[a+2]-b)/opacity
        d[dst+3]=255*opacity*mask
      }
      p[a]=r;p[a+1]=g;p[a+2]=b;p[a+3]=255*mask
    }
  }
  c.putImageData(plate,0,0)
  c.putImageData(ink,0,H)
  return sheet
}

function powder(c:CanvasRenderingContext2D,x:number,y:number,t:number){
  if(t<=0||t>=.22)return
  c.save()
  for(let i=0;i<6;i++){
    const u=t/(.16+.03*(i%3))
    if(u>=1)continue
    const dx=(i%2?1:-1)*(48+(i%3)*13+44*u)
    const dy=-(22+(i%3)*12)*arc(u)+8*u
    c.beginPath()
    c.arc(x+dx,y+dy,4+(i%3),0,Math.PI*2)
    c.strokeStyle='rgba(133,186,231,'+(.45*(1-u))+')';c.lineWidth=3;c.stroke()
    c.fillStyle='rgba(255,255,255,'+(1-u*u)+')';c.fill()
  }
  c.restore()
}

function glint(c:CanvasRenderingContext2D,x:number,y:number,t:number,r:number){
  if(t<=0||t>=1)return
  c.save()
  c.translate(x+t*28,y-t*18)
  c.rotate((t-.5)*.58)
  const s=arc(t)*r
  c.scale(s,s)
  c.beginPath();c.moveTo(0,-1)
  c.quadraticCurveTo(.08,-.1,.78,0);c.quadraticCurveTo(.08,.1,0,1)
  c.quadraticCurveTo(-.08,.1,-.78,0);c.quadraticCurveTo(-.08,-.1,0,-1)
  c.lineJoin='round';c.lineWidth=.15;c.strokeStyle='#ffbc37';c.stroke()
  c.fillStyle='#fffff2';c.fill()
  c.restore()
}

export function drawSplashTitle(c:CanvasRenderingContext2D,logo:HTMLImageElement,top:number,width:number,time:number):void{
  if(!logo.width||width<=0)return
  const left=195-width*.5
  c.drawImage(logo,left,top,width,width*.5)
  if(time>=finish)return
  if(logo!==cached){
    cached=logo
    try{atlas=separate(logo)}catch{atlas=undefined}
  }
  if(!atlas)return
  c.save()
  c.translate(left,top);c.scale(width/W,width/W)
  const settle=time-last
  if(settle<.365){
    c.drawImage(atlas,0,0,BW,H,X,Y,BW*2,H*2)
    for(let i=0;i<centres.length;i++){
      const t=time-TITLE_BEATS[i]
      const u=unit(1+t/(i===4?.25:.225))
      if(!u)continue
      const x=centres[i],y=feet[i]
      const lift=(1-u*u)*(i===4?329:266)+arc(t/.15)*(i===4?46:36)+arc((t-.15)/.09)*9
      const squash=.08*arc(t/.07)+.025*arc((t-.15)/.05)
      const rotation=t<0?tilts[i]*(1-u):-tilts[i]*Math.sin(36*t)*Math.exp(-13*t)*(1-ease(t/.24))
      c.save()
      c.globalAlpha*=ease(u*3.2)
      c.translate(x+tilts[i]*185*(1-u),y-lift)
      c.rotate(rotation);c.scale(1+squash*.65,1-squash)
      c.drawImage(atlas,i*CELL,H,CELL,H,-CELL,Y-y,CELL*2,H*2)
      c.restore()
      powder(c,x,y,t)
    }
    // Restore the native-resolution strokes without double-painting
    // the translucent outer silhouette of the wooden sign.
    if(settle>.24){
      c.save()
      c.globalAlpha*=ease((settle-.24)/.125)
      c.drawImage(logo,X,Y,BW*2,H*2,X,Y,BW*2,H*2)
      c.restore()
    }
  }
  const flash=(time-last)/(finish-last)
  glint(c,369,334,flash/.37,52)
  glint(c,645,295,(flash-.15)/.31,31)
  glint(c,873,90,(flash-.28)/.40,58)
  glint(c,1107,308,(flash-.5)/.32,36)
  glint(c,1340,321,(flash-.6)/.4,53)
  c.restore()
}
