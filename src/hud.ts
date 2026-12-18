import {Game,HEROES} from './game'
import {METRES} from './ride'
import {gearTier,gearLevel,upgradePrice,upgradeNames,fullRank} from './progression'
import {THEMES} from './world'
import {SLED_NAMES} from './sled'
import {makeCanvas,platform as p,createImage} from './platform'
import logoUri from './assets/logo.webp'
import iconsUri from './assets/icons.webp'
import {UiMotion,clamp01,easeOut,popIn,type Layer} from './uiMotion'
import type {Sheet} from './meta'
import {drawSplashTitle} from './splashTitle'
import {bankFlight, celebrateRecord, drawPickups, loadingTrack, powder, streaks, twinkles} from './overlayFx'
import {arc,ease,pop,unit,bankProgress,BANK_START,BANK_SPAN,RETURN_COVER,RETURN_REVEAL,FINISH_SECONDS,TITLE_SECONDS,type Prize} from './motion'

const navy='#142c50', muted='#526888', paper='#fffaf4',gold='#ffcc3a',teal='#19a8b2',coral='#ed633d'
const mint='#83e2c9',mintEdge='#3caf9d'
const ids:Record<string,number>={coin:0,gem:1,ticket:2,box:3,rocket:4,snow:5,star:6,gift:7,flag:8,heart:9,cup:10,bag:11,gear:12,calendar:13,board:14,ski:15,magnet:6,sound:12,pig:0,lock:2,check:13}
const pretty=(x:number)=>x>99999?(x/10000).toFixed(1)+'万':String(x)
function image(url:string){
  const img=createImage()
  const loaded=new Promise<void>((ok,fail)=>{img.onload=()=>ok();img.onerror=()=>fail(new Error('图片加载失败'))})
  img.src=url
  return {img,loaded}
}
const logo=image(logoUri)
let iconSheet:HTMLCanvasElement|HTMLImageElement
async function prepareIcons(){
  const {img,loaded}=image(iconsUri)
  await loaded
  iconSheet=img
  if(p.wx)return
  // Drawing many differently sized crops can make the browser decode the
  // entire WebP again on pickup and on return. Keep one raster at HUD scale.
  const size=896
  const sheet=makeCanvas(size,size)
  const c=sheet.getContext('2d')
  if(!c)return
  if(img.decode)await img.decode().catch(()=>{})
  c.imageSmoothingQuality='high'
  c.drawImage(img,0,0,size,size)
  iconSheet=sheet
}
export const artReady=Promise.all([logo.loaded,prepareIcons()])
type Hit={id:string,x:number,y:number,w:number,h:number}
export class Hud {
  canvas=makeCanvas(1,1)
  c=this.canvas.getContext('2d')!
  inputRevision=-1
  get panelBlocked(){return this.motion.panelBlocked||this.g?.returning>=0||!!this.g?.payout&&this.g.age<.095}
  hits:Hit[]=[]
  unit=1
  h=800
  top=0
  bottom=0
  private readonly motion=new UiMotion()
  private panelTransform?:{scale:number,dx:number,dy:number,outgoing:boolean}
  private garageTab=0
  private tabTime=-1
  private previousMode=''
  private g!:Game
  resize(){
    this.unit=p.w/390
    this.h=p.h/this.unit
    this.top=p.top/this.unit
    this.bottom=this.h-p.bottom/this.unit
    const s=p.wx?Math.min(1.5,p.dpr):Math.max(1.5,p.dpr)
    this.canvas.width=Math.round(p.w*s)
    this.canvas.height=Math.round(p.h*s)
    this.c=this.canvas.getContext('2d')!
  }
  get safe(){return this.bottom-this.top}
  hit(x:number,y:number){
    for(let i=this.hits.length-1;i>=0;i--){
      const b=this.hits[i]
      if(Math.abs(x-b.x)<=b.w/2&&Math.abs(y-b.y)<=b.h/2)return b.id
    }
    return ''
  }
  private area(id:string,x:number,y:number,w:number,h:number){
    const a=this.panelTransform
    if(!id||a?.outgoing)return
    if(a){
      x=195+(x-195)*a.scale+a.dx
      y=this.h/2+(y-this.h/2)*a.scale+a.dy
      w*=a.scale;h*=a.scale
    }
    this.hits.push({id,x,y,w,h:Math.max(40,h)})
  }
  private rect(x:number,y:number,w:number,h:number,r:number,fill:string|CanvasGradient,shadow=0){
    const c=this.c
    r=Math.min(w*.5,h*.5,r)
    const a=x-w/2,b=y-h/2
    c.beginPath();c.moveTo(a+r,b);c.arcTo(a+w,b,a+w,b+h,r)
    c.arcTo(a+w,b+h,a,b+h,r);c.arcTo(a,b+h,a,b,r);c.arcTo(a,b,a+w,b,r);c.closePath()
    if(shadow){c.shadowColor='rgba(22,58,107,.25)';c.shadowBlur=shadow*2.8;c.shadowOffsetY=shadow*1.25}
    c.fillStyle=fill;c.fill()
    if(shadow){c.shadowBlur=c.shadowOffsetY=0;c.shadowColor='transparent'}
  }
  private label(s:string|number,x:number,y:number,size:number,color=navy,max=380,align:CanvasTextAlign='center',outline=0){
    const c=this.c
    c.font='800 '+size+'px '+p.font
    c.textAlign=align;c.textBaseline='middle';c.lineJoin='round'
    if(outline){c.strokeStyle='#fffaf4';c.lineWidth=outline;c.strokeText(String(s),x,y,max)}
    c.fillStyle=color;c.fillText(String(s),x,y,max)
  }
  private icon(key:string,x:number,y:number,size:number){
    const i=ids[key]??6,img=iconSheet
    const q=img.width/4
    if(!q)return
    this.c.drawImage(img,Math.round(i%4*q)+2,Math.round(Math.floor(i/4)*q)+2,q-4,q-4,x-size/2,y-size/2,size,size)
  }
  private dot(x:number,y:number){
    this.rect(x,y,13,13,7,paper);this.rect(x,y,9,9,5,'#ff5337')
  }
  private video(x:number,y:number,width:number){
    const c=this.c
    c.save()
    c.translate(x,y);c.scale(width/26,width/26)
    this.rect(0,0,26,20,5,navy)
    for(const side of [-1,1]){
      for(let i=-1;i<=1;i++)this.rect(9.5*side,i*5,2,2.6,.65,'#f5fffe')
    }
    c.fillStyle='#fff'
    c.beginPath();c.moveTo(-3.3,-5.3);c.lineTo(5.4,0);c.lineTo(-3.3,5.3);c.closePath();c.fill()
    c.restore()
  }
  private btn(id:string,title:string,x:number,y:number,w:number,h:number,fill=gold,size=18,icon=''){
    const pressure=this.panelTransform?.outgoing?0:this.motion.press(id,!!this.panelTransform)
    const enter=id==='go'&&!this.motion.quiet?popIn((this.g.age-.035)/.33):1
    const s=(1-.055*pressure)*(.91+.09*enter)
    w*=s;h*=s;size*=s
    y+=3*pressure+12*(1-enter)
    this.area(id,x,y,w,h)
    const edge=fill===gold?'#e49a1e':fill===teal?'#137e94':fill===coral?'#ce452d':fill===mint?mintEdge:'#c7d8e6'
    const hi=fill===gold?'#ffdf68':fill===teal?'#39c3c1':fill===coral?'#ff855b':fill
    const bg=this.c.createLinearGradient(0,y-h/2,0,y+h/2)
    bg.addColorStop(0,hi);bg.addColorStop(1,fill)
    if(h>46)this.rect(x,y+1,w+5,h+7,h*.6,paper,4)
    this.rect(x,y+3-2*pressure,w,h,h/2,edge,h>46?0:2)
    this.rect(x,y,w,h,h/2,bg)
    if(icon==='video'){
      const film=Math.min(h*.68,w*.245),gap=6*s
      this.c.font='800 '+size+'px '+p.font
      const text=Math.min(this.c.measureText(title).width,w-film-gap-15*s)
      this.video(x-(gap+text)/2,y,film)
      this.label(title,x+(film+gap)/2,y+1,size,navy,text)
      return
    }
    const move=icon&&title?Math.min(w*.17,h*.37):0
    if(icon)this.icon(icon,title?x-w*.26:x,y,h*.82)
    this.label(title,x+move,y+1,size,fill===teal||fill===coral?'#fff':id?navy:muted,w-move*2-12)
  }
  private progress(x:number,y:number,w:number,h:number,f:number,fill=teal){
    this.rect(x,y,w,h,h/2,'#d4e1e8')
    const a=Math.max(h,Math.min(1,f)*w)
    if(f>0)this.rect(x-w/2+a/2,y,a,h,h/2,fill)
  }
  private topbar(home=false){
    const g=this.g,d=g.d,y=this.top+36
    this.btn(home?'settings':'back',home?'':'‹',38,y,44,44,paper,34,home?'gear':'')
    const stats:[string,number,string][]=[['ticket',d.tickets,'shop'],['coin',d.coins,'shop'],['gem',d.gems,'shop']]
    for(let i=0;i<3;i++){
      const [k,v,id]=stats[i],x=[117,221,326][i],w=[83,104,88][i]
      this.rect(x,y,w,32,18,paper,3)
      const amount=home&&g.payout&&!this.motion.quiet?(i===1?g.payout.coins:i===2?g.payout.gems:0):0
      const elapsed=g.age-BANK_START,span=amount===1?0:BANK_SPAN
      const progress=span?bankProgress(g.age):Number(elapsed>=0)
      const pulse=amount?Math.max(arc(elapsed/.22),arc((elapsed-span)/.22)):0
      const bump=Math.max(this.motion.bump(i),pulse)
      const shown=v-Math.round(amount*(1-progress))
      const cx=x-w/2+17
      this.icon(k,cx,y-3*bump,31+9*bump)
      this.label(pretty(shown),x+12,y+1,18+3*bump,navy,w-35)
      if(amount)twinkles(this.c,cx,y,21,(elapsed-span)/.24,i===1?'#ffaa1c':teal)
      this.area(id,x,y,w,38)
    }
  }
  private sign(){
    const size=Math.min(344,this.safe*.435)
    const top=this.top+55+Math.max(0,this.safe-715)*.076
    if(this.g.opening>=0){
      const time=this.g.opening
      drawSplashTitle(this.c,logo.img,top,size,time)
      const f=unit(time/TITLE_SECONDS)
      const y=this.top+this.safe*.84
      loadingTrack(this.c,y,f,time)
      this.label(Math.floor(f*100)+'%',195,y+33,20,navy,136,'center',4)
    }else if(logo.img.width)this.c.drawImage(logo.img,195-size/2,top,size,size*.5)
  }
  private sling(x:number,y:number,size:number,tier:number){
    const c=this.c
    c.save();c.translate(x,y);c.scale(size/64,size/64);c.rotate(.18);c.lineCap='round'
    const rope=['#ef6552','#16a7a9','#4973e9','#f89a25','#8951d5'][tier]
    for(const side of [-1,1]){
      for(const [w,col] of [[14,'#964626'],[11,'#d97636'],[6,'#f3a24d']] as const){
        c.lineWidth=w;c.strokeStyle=col
        c.beginPath();c.moveTo(0,25);c.lineTo(0,6)
        c.bezierCurveTo(0,-5,side*20,2,side*20,-22);c.stroke()
      }
      c.strokeStyle=rope;c.lineWidth=4;c.beginPath();c.moveTo(side*20,-20);c.lineTo(-6,-6);c.stroke()
      c.fillStyle='#ffd561';c.beginPath();c.arc(side*20,-22,6,0,6.3);c.fill()
      this.rect(side*20,-18,15,6,3,rope)
    }
    this.rect(0,10,18,8,3,'#fff1c5');this.rect(-6,-6,13,8,3,'#6c402e')
    c.restore()
  }
  private workshop(){
    const c=this.c,g=this.g,y=this.bottom
    const h=Math.min(174,this.safe*.226),w=114
    const cy=y-16-h*.5
    for(let i=0;i<3;i++){
      const id='up-'+i
      const x=71+i*124,n=g.d.upgrades[i],tier=gearTier(i,n)
      const price=upgradePrice(i,n),enough=g.d.coins>=price
      const u=this.motion.quiet?1:pop((g.age-i*.047)/.35)
      const press=this.motion.press(id,false)
      const dt=g.upgradeIndex===i&&!this.motion.quiet?g.t-g.upgradeAt:10
      const bump=arc(dt/.33)
      const iy=cy+22*(1-u)+4*press
      const scale=1-.046*press+.035*bump
      const tint=[coral,'#1596b3','#6677c5'][i]
      const s=Math.min(70,h*.4)
      c.save()
      c.translate(x,iy);c.scale(scale,scale)
      this.rect(0,0,w,h,22,paper,4)
      const y0=-h*.5
      this.label(upgradeNames[i],-21,y0+19,18,navy,52)
      const rank=arc((dt-.04)/.31)
      this.rect(27,y0+19-rank,43+5*rank,22+4*rank,11,tint)
      this.label('Lv.'+gearLevel(i,n),27,y0+19-rank,14+2*rank,'white',39+5*rank)
      if(rank)twinkles(c,28,y0+19,19,(dt-.04)/.31,tint)
      const middle=y0+h*.38
      if(!i)this.sling(0,middle,s*.92+6*bump,tier)
      else if(i===1)this.icon('board',0,middle,s*1.21+7*bump)
      else{
        this.icon('coin',-9,middle,s*.99+5*bump)
        this.label('×'+(1+n*.1).toFixed(1),20,middle+13,18,navy,59,'center',4)
      }
      const base=h*.5-29
      for(let k=0;k<5;k++){
        const on=k<=n%5
        const px=(k-2)*19,py=base-27
        if(k===n%5&&dt<.39){
          const w=16*ease(dt/.22)
          this.rect(px,py,16,7,4,'#dce5ed')
          if(w>0)this.rect(px-8+w/2,py,w,7+4*bump,5,tint)
        }else this.rect(px,py,16,7,4,on?tint:'#dce5ed')
      }
      const face=base+2*press,ink=enough?navy:muted
      this.rect(0,base+3,96,38,18,enough?mintEdge:'#bdccdb')
      this.rect(0,face,96,38,18,enough?mint:'#e5edf4')
      this.icon('coin',-31,face,24)
      this.label(pretty(price),4,face+1,18,ink,44)
      c.lineCap='round';c.strokeStyle=enough?'#146758':'#899db2';c.lineWidth=3
      const arrow=face-3*bump
      c.beginPath();c.moveTo(34,arrow+6);c.lineTo(34,arrow-6)
      c.moveTo(29,arrow-1);c.lineTo(34,arrow-6);c.lineTo(39,arrow-1);c.stroke()
      twinkles(c,0,middle,s*.65,dt/.54,tint)
      c.restore()
      this.area(id,x,iy,w*scale,h*scale)
    }
    const goY=y-48-h
    this.btn('go','出发',195,goY,183,48,gold,26,'snow')
  }
  private lobby(){
    const g=this.g,y=this.top
    this.topbar(true)
    if(g.showcase>=0){
      this.showUpgrade()
      return
    }
    const record=g.target
    const level=g.ride.level,bar=y+104
    this.rect(195,bar,210,70,23,paper,4)
    this.icon('flag',119,bar-13,29)
    this.label('第 '+level+' 站 · '+THEMES[(level-1)%4],204,bar-12,19,navy,149)
    this.label('个人纪录  '+record+' m',195,bar+15,16,muted,184)
    this.area('routes',195,bar,210,70)
    const chest=g.meta.chestWait
    const timer=(n:number)=>String(Math.max(0,Math.floor(n))).padStart(2,'0')
    this.rect(195,bar+60,122,33,17,gold,2)
    this.icon('box',150,bar+56,48)
    const clock=(chest>=3600000?Math.floor(chest/3600000)+':':'')+timer(chest/60000%60)+':'+timer(chest/1000%60)
    this.label(g.d.chests?'× '+g.d.chests:chest<=0?'可领取':clock,209,bar+61,16,navy,83)
    this.area('boxes',195,bar+58,130,44)
    let sideIndex=0
    const side=(id:string,key:string,x:number,y:number)=>{
      const t=this.motion.quiet?1:clamp01((g.age-sideIndex++*.042)/.32)
      const enter=popIn(t),press=this.motion.press(id,false)
      x+=(x<195?-1:1)*25*(1-enter)
      y+=4*press+9*(1-enter)
      this.c.save()
      this.c.globalAlpha*=.36+.64*easeOut(t)
      this.rect(x,y,49,49,18,paper,3)
      this.icon(key,x,y,48*(.77+.23*enter-.105*press))
      this.area(id,x,y,56,56)
      if(g.meta.badge(id))this.dot(x+18,y-17)
      this.c.restore()
    }
    const mid=y+103
    side('garage','heart',37,mid);side('tasks','calendar',37,mid+64)
    side('shop','bag',37,mid+128);side('events','cup',353,mid)
    side('daily','gift',353,mid+64)
    const rocket=g.d.upgrades[3],max=fullRank(3,rocket)
    const by=y+Math.max(258,this.safe*.374)+3*this.motion.press('up-3',false)
    this.rect(347,by,70,106,19,paper,3)
    this.icon('rocket',347,by-28,52)
    this.label(rocket?'Lv.'+rocket:'解锁',347,by+4,15)
    this.rect(347,by+30,58,29,15,max?'#e1ebf1':'#b0eaf7')
    if(!max)this.icon('gem',333,by+30,22)
    this.label(max?'满级':upgradePrice(3,rocket),max?347:356,by+31,16)
    if(!max)this.area('up-3',347,by,72,110)
    this.workshop()
    this.area('go',195,y+this.safe*.448,197,this.safe*.265)
  }
  private showUpgrade(){
    const g=this.g,i=g.showcase,t=g.showAge
    const y=this.top+this.safe*.752
    if(t<1.02)return
    const k=pop((t-1.02)/.31)
    const cy=y+20*(1-k)
    const title=['弹弓换装','雪橇换装','收益提升',g.d.upgrades[3]>1?'火箭升级':'火箭解锁'][i]
    this.label(title,195,cy,32*k,navy,300,'center',6)
    this.label(upgradeNames[i]+'  Lv.'+gearLevel(i,g.d.upgrades[i]),195,cy+37,20*k,navy,260,'center',4)
    for(const side of [-1,1]){
      const x=195+side*(i===0?129:55)
      twinkles(this.c,x,this.top+this.safe*.47,54,(t-1.02)/.72)
      twinkles(this.c,195+side*99,cy,42,(t-1.14)/.62)
    }
  }
  private garage(){
    const g=this.g,y=this.bottom
    this.topbar()
    this.rect(195,this.top+96,270,54,25,paper,3)
    this.tabs([{id:'heroes',label:'小伙伴',active:!g.outfit},{id:'sleds',label:'雪橇',active:!!g.outfit}],this.top+96,245)
    const names=g.outfit?SLED_NAMES:HEROES
    this.label(names[g.index],195,this.top+154,32,navy,270,'center',5)
    const cy=this.top+this.safe*.48
    this.btn('prevItem','‹',38,cy,45,45,paper,32)
    this.btn('nextItem','›',352,cy,45,45,paper,32)
    this.rect(195,y-82,356,135,25,paper,3)
    this.label((g.index+1)+' / '+names.length+'     '+(g.owned?(g.outfit?'已收藏  ·  左右拖动旋转':'拖动旋转  ·  点小伙伴挥手'):g.free?'已达到解锁条件':'第 '+(g.index*3+1)+' 站免费解锁'),195,y-119,16,muted)
    this.btn(g.priceText==='使用中'?'':'choose',g.priceText,195,y-59,212,55,g.priceText==='使用中'?'#e0edf5':gold,22)
  }
  private ready(){
    const g=this.g,r=g.ride,y=this.bottom,t=this.top
    this.btn('home','‹',37,t+37,44,44,paper,32)
    this.rect(195,t+45,205,62,23,paper,3)
    this.label('第 '+r.level+' 站  ·  '+THEMES[(r.level-1)%4],195,t+33,21)
    this.label('最远 '+g.target+' m   ·   '+Math.floor(100*g.target/(r.length*METRES))+'%',195,t+58,14,muted)
    this.btn('upgrades','',353,t+37,44,44,paper,18,'ski')
    const pull=g.power>0
    const full=g.power>=.999,age=g.t-g.fullDrawAt
    const beat=full&&!this.motion.quiet?arc(age/.27):0
    const cy=t+this.safe*.18
    this.label(pull?Math.min(full?100:99,Math.round(g.power*100))+' %':'向下拉，松手出发',195,cy-4*beat,pull?36+7*beat:25,full?'#df512b':navy,320,'center',5)
    this.rect(195,cy+35,218,17+4*beat,11,paper,2)
    this.progress(195,cy+35,211,10+4*beat,g.power,full?coral:g.power>.85?gold:teal)
    if(full&&!this.motion.quiet){
      const u=(age*1.45)%1
      if(u<.58)this.rect(105+180*u/.58,cy+33,26,3,2,'rgba(255,255,255,.76)')
      twinkles(this.c,119,cy,25,age/.49,coral)
      twinkles(this.c,271,cy,25,age/.49,coral)
    }
    if(!pull){
      this.label('↓',195,t+this.safe*.51+6*Math.sin(g.t*4),43,coral,50,'center',5)
      this.label('滑动转向   ·   空中长按翻转',195,t+this.safe*.18+65,16,navy,300,'center',4)
      this.rect(195,y-56,362,80,23,paper,4)
      this.btn('less','−',42,y-56,36,36,'#d9edf9',23)
      this.btn('more','+',189,y-56,36,36,'#d9edf9',23)
      this.icon('ticket',85,y-68,27)
      this.label(g.ticketCost?g.ticketCost+' / '+g.d.tickets:'免费',132,y-67,17,navy,65)
      this.label('收益 ×'+g.stake,115,y-40,15,muted)
      this.btn('double',!g.d.upgrades[3]?'解锁火箭':!g.d.doubles?'补给':g.double?'已加倍':'双火箭',292,y-56,132,44,g.double?teal:mint,16,'rocket')
    }else this.label('松开发射',195,y-65,22,navy,260,'center',4)
  }
  private readonly flightIcon=this.icon.bind(this)
  private counter(key:Prize,x:number,value:number,s:number){
    const p=this.g.pickups
    const dt=p.time-p.impact[key]
    const k=arc(dt/.23)
    const gem=key==='gem',chest=key==='chest'
    const y=this.top+82
    this.icon(chest?'box':key,x,y-3*k,s+9*k)
    this.label(value-p.pending[key],x+s*.65,y+1-k*2,(chest?17:19)+k*4,navy,gem?54:chest?44:58,'left',3)
    twinkles(this.c,x,y,24,dt/.3,gem?'#20cddb':'#ffb819')
  }
  private finish(){
    const c=this.c,g=this.g,t=g.age
    if(t<.12)return
    const y=this.top+this.safe*(.265-.058*ease((t-.24)/.85))
    const title='冲线啦！'
    c.save()
    c.translate(195,y)
    c.rotate(-.045)
    for(let i=0;i<4;i++){
      const u=unit((t-.12-i*.066)/.295)
      if(!u)continue
      const x=-69+48*i,d=(i-1.5)**2*3-31*(1-u)**3
      c.save()
      c.globalAlpha=unit(4*u)
      c.translate(x,d)
      c.rotate((i-1.5)*(.074+.23*(1-u)))
      const s=.34+.66*pop(u)
      c.scale(s,s)
      this.label(title[i],0,3,46,'#ca7722',64,'center',10)
      this.label(title[i],0,-1,46,navy,64,'center',6)
      c.restore()
    }
    const expand=pop((t-.36)/.34)
    if(expand>0){
      for(const side of [-1,1]){
        const x=side*(101+22*expand)
        this.icon('star',x,-2+Math.sin(5*t+side)*3,35*expand)
        twinkles(c,x,-2,29,(t-.54)/.62)
      }
    }
    c.restore()
    const s=pop((t-.91)/.32)
    if(s>0){
      const cy=this.top+this.safe*.811+11*(1-s)
      this.rect(195,cy,138*s,45*s,25,paper,4)
      this.icon('flag',195-41*s,cy-1,33*s)
      this.label(g.ride.length*METRES+' m',195+17*s,cy+1,24*s,navy,84)
    }
  }
  private runProgress(){
    const g=this.g,r=g.ride,c=this.c
    const f=unit(r.s/r.length),best=g.previous
    const top=this.top+this.safe*.292
    const h=this.safe*.395
    const x=359
    this.rect(x,top+h/2,14,h+10,9,'#233b60a8')
    if(f>0)this.rect(x,top+h-h*f*.5,8,8+h*f,5,'#6be9e0')
    this.icon('flag',x,top-8,34)
    const marker=top+h*(1-f)
    if(best>0){
      const y=top+h*(1-unit(best/(r.length*METRES)))
      this.rect(x,y,25,7,3,'#107bca')
      this.rect(x,y,23,3,2,'#73f5ff')
      this.label(best+' m',x-18,y,15,navy,72,'right',3)
    }
    this.icon('heart',x,marker,27)
    this.label(Math.floor(f*100)+'%',x,top+h+26,15,navy,53,'center',4)
    const elapsed=g.raceTime-g.passedAt
    if(g.passedAt>=0&&elapsed<1.12){
      const t=pop(elapsed/.24),y=this.top+119
      if(!this.motion.quiet)twinkles(c,x,marker,24,elapsed/.46,'#279cdc')
      c.save();c.globalAlpha=unit((1.12-elapsed)/.23)
      this.label('新纪录！',195,y-14*(1-t),23+8*t,coral,190,'center',6)
      twinkles(c,110,y,30,elapsed/.6)
      twinkles(c,277,y,30,elapsed/.65)
      c.restore()
    }
  }
  private stopped(){
    const g=this.g,r=g.ride,c=this.c
    const t=this.motion.quiet?2:g.age
    const cy=this.top+this.safe*.755
    const u=pop(t/.32)
    const label=g.newRecord?'个人新纪录':r.distance===g.previous?'追平纪录':'本次滑行'
    this.label(label,195,this.top+this.safe*.12-25*(1-u),30+5*u,g.newRecord?coral:navy,308,'center',6)
    this.label(r.distance+' m',195,this.top+this.safe*.199,47,navy,325,'center',5)
    const delta=r.distance-g.lastRun
    const compare=g.lastRun&&delta?'上次 '+g.lastRun+' m   ·   '+(delta>0?'+':'')+delta+' m':
      g.previous>r.distance?'距纪录还差 '+(g.previous-r.distance)+' m':''
    if(compare)this.label(compare,195,this.top+this.safe*.26,19,navy,288,'center',4)
    if(g.newRecord){
      for(const side of [-1,1]){
        const y=this.top+this.safe*.117
        this.icon('star',195+side*118,y,37*u)
        twinkles(c,195+side*118,y,37,(t-.22)/.64)
        twinkles(c,195+side*83,cy-86,46,(t-.52)/.64)
      }
    }
    const q=pop((t-.055)/.33),y=cy+38*(1-q)
    const a=g.summary()
    this.rect(195,y,330,110,24,paper,5)
    const z=g.t-g.impulse.triple
    const count=z<.7?1/3+2/3*easeOut(z/.48):easeOut((t-.17)/.6)
    this.icon('coin',a.gems?70:154,y-22,36+7*arc((t-.3)/.32))
    this.label('+'+pretty(Math.round(a.coins*count)),a.gems?94:178,y-21,23,navy,115,'left')
    if(a.gems){
      this.icon('gem',245,y-22,33)
      this.label('+'+Math.round(a.gems*easeOut((t-.42)/.35)),270,y-21,22,navy,59,'left')
    }
    if(g.bonus===1)this.btn('triple','金币 ×3',195,y+22,202,39,gold,18,g.d.noAds?'':'video')
    else this.label('金币已三倍',195,y+22,18,coral)
    this.btn('home','继续',195,this.bottom-53+20*(1-pop((t-.125)/.32)),206,54,teal,24)
  }
  private racing(){
    const g=this.g,r=g.ride,t=this.top,y=this.bottom-68,c=this.c
    const win=g.mode==='outcome'&&r.phase==='finish'
    const fade=win?ease((g.age-.58)/.3):0
    const rush=Math.max(arc((g.raceTime-g.impulse.rocket)/.84),r.revived?0:arc(r.time/.56)*g.launchPower)
    if(!this.motion.quiet&&g.mode==='run'&&!g.paused)streaks(c,this.h,r.time,rush,g.d.saver)
    if(fade<1){
      drawPickups(c,g.pickups,t,this.h,this.flightIcon)
      c.save()
      c.globalAlpha*=1-fade
      c.translate(0,-42*fade)
      if(g.mode==='run')this.btn('pause','Ⅱ',36,t+38,42,42,paper,21)
      if(g.mode==='run')this.runProgress()
      this.label(r.distance+' m',195,t+39,32,navy,239,'center',5)
      if(g.previous>r.distance)this.label('还差 '+(g.previous-r.distance)+' m',312,t+82,16,navy,132,'center',4)
      if(r.coins)this.counter('coin',32,r.coins,30)
      if(r.gems)this.counter('gem',112,r.gems,28)
      if(r.chests)this.counter('chest',185,r.chests,27)
      c.restore()
    }
    if(g.mode==='outcome'){
      if(win)this.finish()
      return
    }
    if(g.mode!=='run')return
    const crossed=g.raceTime-g.passedAt<1.12
    const notify=g.raceTime<g.noticeUntil
    if(notify){
      const elapsed=g.raceTime-g.noticeUntil+1.04
      const q=pop(elapsed/.19)
      const cy=t+(crossed?163:143)+(1-q)*12-ease((elapsed-.68)/.36)*10
      c.save()
      c.globalAlpha=unit((g.noticeUntil-g.raceTime)/.19)
      this.label(g.notice,195,cy,20+7*q,navy,330,'center',5)
      twinkles(c,115,cy,22,elapsed/.48)
      twinkles(c,275,cy,22,(elapsed-.04)/.48)
      c.restore()
    }
    const msg=r.boost>0?'火箭加速  '+r.boost.toFixed(1)+' s':r.shield>0?'救援保护  '+r.shield.toFixed(1)+' s':r.magnet>0?'磁铁  '+r.magnet.toFixed(1)+' s':notify||crossed?'':r.airborne?'按住翻转':g.d.runs===0&&g.age<2.2?'左右滑动转向':''
    if(msg)this.label(msg,195,t+(crossed?notify?201:162:notify?182:137),19,navy,280,'center',4)
    this.btn('jump',r.airborne?'翻转':r.jumpCooldown>.1?r.jumpCooldown.toFixed(1):'跳跃',58,y,74,66,teal,20)
    if(g.d.upgrades[3]){
      this.btn('rocket','',332,y,74,66,r.rockets?gold:'#c7d5df',20,'rocket')
    this.rect(357,y+24,29,23,13,paper,2);this.label(r.rockets,357,y+25,15)
    }
    const boostAge=g.raceTime-g.impulse.rocket
    if(g.d.upgrades[3])twinkles(c,332,y,41,boostAge/.51)
    twinkles(c,58,y,42,(g.raceTime-g.impulse.jump)/.41,'#49dcff')
    this.label(Math.round(r.speed*3.6)+' km/h',195,y-8,24+5*arc(boostAge/.42),navy,164,'center',4)
    if(r.airtime||r.tricks)this.label('滞空 '+r.airtime.toFixed(1)+' s  ·  '+r.tricks+' 圈',195,y+19,14,navy,184,'center',3)
  }
  private result(){
    if(this.g.ride.phase==='stop'){this.stopped();return}
    const g=this.g,a=g.summary(),y=this.bottom,t=this.top,c=this.c
    const age=this.motion.quiet?2:g.age
    this.btn('home','‹',35,t+34,42,42,paper,32)
    const hp=pop(age/.325),dp=easeOut((age-.075)/.565)
    this.label(a.win?'抵达终点':g.ride.phase==='crash'?'撞到障碍':'雪橇停下啦',195,t+this.safe*.093-23*(1-hp),31+5*hp,navy,264,'center',5)
    this.label(Math.round(a.distance*dp)+' m',195,t+this.safe*.168,45+4*dp+5*arc((age-.52)/.18),navy,320,'center',5)
    if(g.newRecord&&age>.52){
      const k=pop((age-.52)/.29),ry=t+this.safe*.225
      this.label('个人新纪录',195,ry+6*(1-k),18*k,coral,200,'center',4)
      twinkles(c,130,ry,21,(age-.6)/.54)
      twinkles(c,260,ry,21,(age-.68)/.54)
    }
    const q=pop((age-.075)/.38)
    const cy=y-177+110*(1-q)
    this.rect(195,cy,354,156,22,paper,4)
    this.icon('flag',49,cy-50,31)
    this.label('滞空 '+a.airtime.toFixed(1)+' 秒   ·   空翻 '+a.tricks+' 圈',77,cy-48,16,navy,211,'left')
    this.label('×'+g.stake,344,cy-48,16,muted,63,'right')
    this.rect(195,cy-25,311,1,0,'#e0dcd4')
    const award=(key:string,x:number,total:number,start:number,s:number,w:number)=>{
      const extra=key==='coin'&&g.t-g.impulse.triple<.7
      const dt=extra?g.t-g.impulse.triple:age-start
      const u=easeOut(dt/.36),k=arc(dt/.3)
      const base=extra?total/3:0
      this.icon(key,x,cy-4*k,s+9*k)
      this.label('+'+Math.round(base+(total-base)*u),x+s*.76,cy,20+3*k,navy,w,'left')
      if(total)twinkles(c,x,cy,24,(dt-.05)/.42,key==='gem'?'#21d1d2':'#ffb828')
    }
    award('coin',49,a.coins,.32,33,78)
    award('gem',177,a.gems,.48,31,58)
    award('box',285,a.chests,.61,34,50)
    if(g.bonus===1)this.btn('triple','金币 ×3',130,cy+45,183,36,gold,17,g.d.noAds?'':'video')
    else this.label('金币已三倍',130,cy+45,16,coral)
    this.btn('upgrades','升级',293,cy+45,105,36,mint,16)
    this.btn('retry','再来一局',104,y-54+26*(1-pop((age-.14)/.34)),157,54,gold,20)
    this.btn(a.win?'next':'home',a.win?'下一关  ›':'回大厅',286,y-54+26*(1-pop((age-.215)/.34)),157,54,teal,21)
  }
  private tabs(tabs:{label:string;id:string;active:boolean}[],y:number,w=318){
    const segment=w/tabs.length
    const onPanel=!!this.panelTransform,outgoing=this.panelTransform?.outgoing
    const active=tabs.findIndex(t=>t.active)
    const was=this.motion.previous
    let marker=active
    if(!outgoing&&!this.motion.quiet){
      if(onPanel&&was&&was.route===this.g.panel&&was.tab>=0){
        marker=was.tab+(active-was.tab)*easeOut(this.motion.age/.17)
      }else if(!onPanel){
        if(this.garageTab!==active){
          this.garageTab=active;this.tabTime=this.g.t
        }
        marker=active+(1-active*2)*(1-easeOut((this.g.t-this.tabTime)/.19))
      }
    }
    this.rect(195,y+22,w,1.5,.7,'#dedddd')
    tabs.forEach(({id,active,label},i)=>{
      const press=outgoing?0:this.motion.press(id,onPanel)
      const x=195-w/2+(i+.5)*segment
      this.area(id,x,y,segment,44)
      this.label(label,x,y+1.6*press,18-1.5*press,active?coral:navy,segment-6)
    })
    if(active>=0)this.rect(195-w/2+(marker+.5)*segment,y+22,segment*.67,4,2,coral)
  }

  private sheet(){
    const g=this.g,m=this.motion
    const data:Sheet|undefined=g.panel?g.sheet():g.mode==='rescue'?{
      title:g.ride.phase==='crash'?'撞到障碍啦':'滑行结束',sub:'已滑行 '+g.ride.distance+' m  ·  每局可救援一次',
      rows:[
        {icon:'rocket',title:'原地重新出发',desc:'附带 2 秒保护',button:'救援',video:!g.d.noAds,id:'revive'},
        {icon:'flag',title:'收下本局奖励',button:'结算',id:'end'},
      ],
    }:undefined
    m.updateSheet(g,data)
    if(m.current)this.hits=[]
    if(m.previous||m.current){
      const opacity=m.transition==='close'?1-easeOut(m.age/.17):m.transition==='open'?.22+.78*easeOut(m.age/.18):1
      this.rect(195,this.h/2,390,this.h,0,'rgba(15,41,74,'+opacity*.47+')')
      if(m.previous)this.paintSheet(m.previous,true)
      if(m.current)this.paintSheet(m.current,false)
    }
    if(m.awards.length)this.awardFlight()
  }

  private paintSheet(layer:Layer,outgoing:boolean){
    const {sheet,route}=layer,m=this.motion,c=this.c,g=this.g
    const age=m.age,swap=m.transition==='swap'
    const change=clamp01(age/.17)
    const enter=outgoing?1:popIn(age/.28)
    const s=outgoing?1-(swap?.028:.066)*change:swap?1:.9+.1*enter
    const dx=swap?m.direction*(outgoing?-38*change:48*(1-easeOut(change))):0
    const dy=outgoing?(swap?0:26*change):swap?0:24*(1-enter)
    const alpha=outgoing?1-easeOut(change):swap?.08+.92*easeOut(change):.34+.66*easeOut(age/.15)
    if(alpha<.015)return
    const h=Math.min(this.safe-72,176+sheet.rows.length*82+(sheet.tabs?50:0))
    const top=this.top+(this.safe-h)/2+17
    this.panelTransform={scale:s,dx,dy,outgoing}
    c.save()
    c.globalAlpha*=alpha
    c.translate(195+dx,this.h/2+dy)
    c.scale(s,s);c.translate(-195,-this.h/2)
    this.rect(195,top+h/2,362,h,30,paper,7)
    const prize=route==='prize'||route==='rank'||sheet.title==='已收下'
    if(prize&&!outgoing&&!m.quiet){
      const f=clamp01(age/.76)
      if(f<1){
        c.save()
        c.globalAlpha*=Math.sin(Math.PI*f)
        for(let i=0;i<10;i++){
          const side=i%2===0?-1:1
          const x=195+side*(28+(30+i*11)*easeOut(f))
          const y=top-15+Math.sin(i*2.7)*32*f+75*f*f-35*Math.sin(f*Math.PI)
          this.icon(i%3?'star':'coin',x,y,14+10*Math.sin(f*Math.PI))
        }
        c.restore()
      }
    }
    const emblem=route==='rank'?'cup':route==='prize'?'box':prize?'gift':'heart'
    const lift=outgoing?1:popIn((age-.015)/.33)
    this.icon(emblem,195,top-(prize?16:20)+7*(1-lift),(prize?82:75)*(.74+.26*lift))
    this.label(sheet.title,195,top+46,27,navy,282)
    this.btn(route==='rescue'?'end':'back','×',342,top+24,38,38,'#ffefe2',26)
    let y=top+77
    if(sheet.sub){this.label(sheet.sub,195,y+4,15,muted,313);y+=26}
    if(sheet.tabs){this.tabs(sheet.tabs,y+16);y+=49}
    const space=top+h-y-(sheet.note?51:19)
    const rh=Math.min(91,space/Math.max(1,sheet.rows.length))
    y+=Math.max(0,(space-rh*sheet.rows.length)*.45)
    sheet.rows.forEach((row,i)=>{
      const t=outgoing?1:clamp01((age-i*.025)/.23)
      const cy=y+rh*(i+.5)+10*(1-popIn(t))
      const press=outgoing?0:m.press(row.id||'',true)
      const action=row.button,dim=row.disabled
      const width=action?162:259
      c.save()
      c.globalAlpha*=.57+.43*easeOut(t)
      if(i)this.rect(195,cy-rh*.5,314,1,0,'#dedddd')
      const pulse=row.hot&&!m.quiet?1.9*Math.sin(g.t*4+i):0
      this.icon(row.icon,57,cy,43*(.86+.14*popIn(t)-.075*press)+pulse)
      this.label(row.title,86,cy-(row.desc||row.progress!=null?11:0),17,navy,width,'left')
      if(row.desc)this.label(row.desc,86,cy+(row.progress!=null?9:13),14,muted,width,'left')
      if(row.progress!=null)this.progress(86+width/2,cy+23,width,5,row.progress*easeOut(t))
      if(action)this.btn(dim?'':row.id||'',action,302,cy,94,37,dim?'#e2e8ea':row.video||route==='upgrades'?mint:row.hot?gold:'#cceff0',16,row.video&&!dim?'video':'')
      if(row.id&&!dim&&!outgoing){
        this.area(row.id,195,cy,320,rh-3)
        m.rowCenter(row.id,this.h/2+(cy-this.h/2)*s+dy)
      }
      c.restore()
    })
    if(sheet.note)this.label(sheet.note,195,top+h-27,14,muted,316)
    c.restore()
    this.panelTransform=undefined
  }

  private awardFlight(){
    const m=this.motion,c=this.c
    let n=0
    for(const a of m.awards){
      const t=clamp01((this.g.t-a.born)/.77)
      if(t===0||t===1)continue
      const f=easeOut(t)
      const target=a.icon==='coin'?186:a.icon==='gem'?299:a.icon==='ticket'?93:195
      const endY=this.top+36
      const fromY=a.y>0?a.y:this.top+this.safe*.64
      c.save()
      c.globalAlpha*=Math.min(1,t*10,(1-t)*5)
      const labelX=249-n*91,labelY=fromY-23-43*f
      const w=Math.min(96,52+String(a.amount).length*9)
      this.rect(labelX,labelY,w,32,16,navy)
      this.icon(a.icon,labelX-w/2+15,labelY,27)
      this.label('+'+pretty(a.amount),labelX+11,labelY+1,16,paper,w-32)
      for(let i=0;i<3;i++){
        const q=clamp01((t-i*.08)/.79)
        if(q<=0||q>=1)continue
        const arc=Math.sin(q*Math.PI)
        const x=a.x+(target-a.x)*q-(51-16*i)*arc
        const y=fromY+(endY-fromY)*q*q-52*arc
        this.icon(a.icon,x,y,16+12*arc)
      }
      c.restore()
      n=(n+1)%3
    }
  }
  draw(g:Game){
    const c=this.c
    this.g=g;this.hits=[]
    this.motion.begin(g)
    c.setTransform(this.canvas.width/390,0,0,this.canvas.height/this.h,0,0)
    c.clearRect(0,0,390,this.h)
    if(g.opening>=0){this.inputRevision=-1;this.sign();return}
    const page=g.mode==='garage'||g.mode==='ready'||g.mode==='home'
    const shift=page&&!this.motion.quiet?(1-pop(g.age/.29))*(g.mode==='home'?0:16):0
    c.save()
    if(shift)c.translate(0,shift)
    if(!this.motion.quiet&&g.recordAge>=0)celebrateRecord(c,this.top,this.safe,g.recordAge,g.d.saver)
    if(g.mode==='home')this.lobby()
    else if(g.mode==='garage')this.garage()
    else if(g.mode==='result')this.result()
    else if(g.mode==='ready')this.ready()
    else this.racing()
    c.restore()
    if(shift)for(const hit of this.hits)hit.y+=shift
    this.sheet()
    if(g.t<g.toastUntil){
      const y=g.panel?this.top+33:g.mode==='result'?this.top+this.safe*.35:g.mode==='run'?this.top+187:g.mode==='home'?this.top+this.safe*.29:this.bottom-132
      const left=g.toastUntil-g.t,enter=pop((1.65-left)/.24)
      c.save()
      c.translate(0,(1-enter)*14-ease((.17-left)/.17)*12)
      c.globalAlpha=Math.min(1,enter*3,left/.15)
      this.rect(195,y,277,40,20,'rgba(15,39,72,.93)')
      this.label(g.toast,195,y+1,16,paper,244)
      c.restore()
    }
    if(!this.motion.quiet){
      if(this.seenMode!==g.mode){this.previousMode=this.seenMode;this.seenMode=g.mode}
      const win=g.mode==='outcome'&&g.ride.phase==='finish'
      if(g.returning>=0)powder(c,this.h,ease(g.returning/RETURN_COVER))
      else if(g.payout){
        if(g.age<RETURN_REVEAL)powder(c,this.h,1-ease(g.age/RETURN_REVEAL))
        bankFlight(c,this.top,this.safe,g.age,g.payout,g.d.saver,this.flightIcon)
      }else if(win&&g.age>FINISH_SECONDS-.21)powder(c,this.h,ease((g.age-FINISH_SECONDS+.21)/.21))
      else if(g.mode==='result'&&g.ride.phase!=='stop'&&g.age<.26)powder(c,this.h,1-ease(g.age/.26))
      else if(g.age<.245&&g.mode==='home'&&this.previousMode==='ready'){
        powder(c,this.h,.84*(1-easeOut(g.age/.245)))
      }
      if(g.replayCover>0)powder(c,this.h,g.replayCover)
    }
    this.inputRevision=g.inputRevision
  }
  private seenMode=''
}
