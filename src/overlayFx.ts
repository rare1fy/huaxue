import { unit, ease, arc, type Pickups } from './motion'

type Pen=CanvasRenderingContext2D
function glint(c:Pen,x:number,y:number,r:number,fill:string){
  if(r<.25)return
  c.fillStyle=fill
  c.beginPath()
  c.moveTo(x,y-r)
  c.quadraticCurveTo(x+r*.1,y-r*.1,x+r*.78,y)
  c.quadraticCurveTo(x+r*.1,y+r*.1,x,y+r)
  c.quadraticCurveTo(x-r*.1,y+r*.1,x-r*.78,y)
  c.quadraticCurveTo(x-r*.1,y-r*.1,x,y-r)
  c.fill()
}
export function twinkles(c:Pen,x:number,y:number,r:number,t:number,color='#ffbd23'){
  if(t<0||t>=1)return
  c.save()
  for(let i=0;i<6;i++){
    const a=i*2.399,u=unit((t-.046*i)*1.33)
    const d=r*(.48+.75*(1-(1-u)**3))
    glint(c,x+Math.cos(a)*d,y+Math.sin(a)*d*.84+u*u*r*.22,arc(u)*(i%2?4:7),i%3?color:'#fffef2')
  }
  c.restore()
}

const ribbons=['#13bdec','#ff7354','#ffb727','#39d5b3']
// Two short arcs from the runners leave the centre and the flag legible.
export function celebrateRecord(c:Pen,top:number,h:number,age:number,saver:boolean){
  const t=age-.31
  if(t<=0||t>=1.38)return
  c.save()
  const origin=top+h*(.56+.043*ease((age-.82)/.68))
  for(let i=0;i<(saver?12:26);i++){
    const q=(t-(i%5)*.038)/(1.01+(i%4)*.06)
    if(q<=0||q>=1)continue
    const k=(i*43%29)/29, side=i%2?1:-1
    const x=195+side*(33+(82+k*68)*(1-(1-q)**3)+Math.sin(10*q+i)*9)
    const y=origin-h*(.26+.135*((i*13)%17)/17)*arc(q)+h*.12*q
    c.save()
    c.globalAlpha=Math.min(1,q*11,(1-q)*4)
    c.fillStyle=ribbons[(i+Math.floor(i/3))%4]
    c.translate(x,y)
    c.rotate(i+side*q*(5+k*4))
    c.scale(.37+.63*Math.abs(Math.cos(13*q+i)),1)
    c.fillRect(-2.9,-5,5.8,10)
    c.restore()
  }
  c.restore()
}

// Gold bands are clipped to the same inset ellipse at every fill amount.
export function loadingTrack(c:Pen,y:number,fraction:number,clock:number){
  const x=81,w=228
  c.save()
  c.lineCap='round'
  function line(y:number,width:number,color:string){
    c.beginPath()
    c.moveTo(x,y);c.lineTo(x+w,y)
    c.lineWidth=width;c.strokeStyle=color;c.stroke()
  }
  line(y+2,24,'#617ca852')
  line(y,24,'#fffdfa')
  line(y,16,'#a4c3d8')
  line(y+1,14,'#c3deed')
  const end=x+w*fraction
  c.beginPath()
  c.arc(x,y,8,Math.PI/2,Math.PI*1.5)
  c.arc(end,y,8,-Math.PI/2,Math.PI/2)
  c.closePath();c.clip()
  const g=c.createLinearGradient(0,y-8,0,y+8)
  g.addColorStop(0,'#ffdf4e');g.addColorStop(.68,'#ffb31b');g.addColorStop(1,'#ec8718')
  c.fillStyle=g;c.fillRect(x-9,y-8,w+18,16)
  c.fillStyle='#fff68972'
  for(let i=x-32+(clock*50)%18;i<end+12;i+=18){
    c.beginPath();c.moveTo(i,y+8);c.lineTo(i+7,y-8);c.lineTo(i+15,y-8);c.lineTo(i+8,y+8);c.fill()
  }
  line(y-5,2,'#ffffc896')
  c.restore()
  twinkles(c,x+w,y,19,(fraction-.85)/.21)
}

export function drawPickups(c:Pen,p:Pickups,top:number,h:number,icon:(key:string,x:number,y:number,s:number)=>void){
  for(const f of p.flights){
    if(p.time<f.start||!Number.isFinite(f.x))continue
    const u=unit((p.time-f.start)/(f.arrival-f.start))
    const coin=f.kind==='coin',gem=f.kind==='gem'
    const tx=coin?32:gem?112:185,ty=top+82
    const x0=f.x*390,y0=f.y*h
    // The first few pixels fan away from the rider. The last part accelerates
    // into the icon from the side, leaving the upcoming racing line visible.
    const dx=coin?-1:gem?1:f.side
    const cx=x0+dx*(119+f.side*21)
    const cy=y0-(y0-ty)*.24
    const color=coin?'#ffb014':gem?'#1cc6d2':'#ed6645'
    c.save()
    for(let j=5;j>=0;j--){
      const v=Math.max(0,u-j*.036)
      const q=v*(.65+.35*v),b=1-q
      const x=b*b*x0+2*b*q*cx+q*q*tx
      const y=b*b*y0+2*b*q*cy+q*q*ty-arc(v)*14
      if(j){
        if(v===0)continue
        c.globalAlpha=(1-j/6)*.75
        c.fillStyle=j%2?'#fffcec':color
        c.beginPath();c.arc(x,y,(7-j)*1.13,0,Math.PI*2);c.fill()
      }else{
        c.globalAlpha=unit(u*9)
        c.translate(x,y)
        c.rotate(f.side*.39*arc(u))
        if(coin)c.scale(.5+.5*Math.abs(Math.cos(u*6.28)),1)
        icon(coin?'coin':gem?'gem':'box',0,0,22+10*arc(u))
        glint(c,9,-9,4*arc(u),'#fffff2')
      }
    }
    c.restore()
  }
}

// An arc of loose powder bridges the piste and the terrace. The uncovered
// region stays transparent, so the 3D view continues behind the cut.
export function powder(c:Pen,h:number,amount:number){
  if(amount<=0)return
  const y=h-(h+82)*amount
  c.save()
  for(let layer=0;layer<2;layer++){
    c.fillStyle=layer?'#f4fbff':'#c9e8ff'
    c.beginPath();c.moveTo(-10,h+4)
    for(let i=0;i<8;i++){
      const x=-8+i*58,v=y+20*layer+20*Math.sin(i*1.41+amount*2)+.095*x
      c.lineTo(x-36,v)
      c.quadraticCurveTo(x-6,v-54,x+32,v)
    }
    c.lineTo(440,h+4);c.closePath();c.fill()
  }
  c.fillStyle='#fff'
  for(let i=1;i<16;i++){
    c.beginPath();c.arc((i*83+amount*40)%390,y-56+Math.cos(i*29)*34,1+i%5,0,Math.PI*2);c.fill()
  }
  c.restore()
}

export function streaks(c:Pen,h:number,clock:number,strength:number){
  if(strength<=0)return
  c.save()
  c.strokeStyle='#ffffff';c.lineCap='round'
  for(let i=0;i<16;i++){
    const v=(clock*2.8+i*.618)%1
    const direction=i%2?1:-1,x=direction*(135+92*v)
    const dy=((i*53)%167-73)*h*.0039
    const y=h*.46+dy*(.8+.6*v)
    c.globalAlpha=strength*arc(v)*.65
    c.lineWidth=1.3+2.5*v
    c.beginPath();c.moveTo(195+x,y)
    c.lineTo(195+x+direction*(7+29*v),y+dy*.24*v)
    c.stroke()
  }
  c.restore()
}
