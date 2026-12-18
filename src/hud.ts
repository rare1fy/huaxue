import {Game,HEROES} from './game'
import {THEMES} from './world'
import {SLED_NAMES} from './sled'
import {makeCanvas,platform as p,createImage} from './platform'
import logoUri from './assets/logo.webp'
import iconsUri from './assets/icons.webp'

const navy='#142c50', muted='#526888', paper='#fffaf4',gold='#ffcc3a',teal='#19a8b2',coral='#ed633d'
const ids:Record<string,number>={coin:0,gem:1,ticket:2,box:3,rocket:4,snow:5,star:6,gift:7,flag:8,heart:9,cup:10,bag:11,gear:12,calendar:13,board:14,ski:15,magnet:6,sound:12,pig:0,lock:2,check:13}
const pretty=(x:number)=>x>99999?(x/10000).toFixed(1)+'万':String(x)
function image(url:string){
  const img=createImage()
  const loaded=new Promise<void>((ok,fail)=>{img.onload=()=>ok();img.onerror=()=>fail(new Error('图片加载失败'))})
  img.src=url
  return {img,loaded}
}
const logo=image(logoUri),atlas=image(iconsUri)
export const artReady=Promise.all([logo.loaded,atlas.loaded])
type Hit={id:string,x:number,y:number,w:number,h:number}
export class Hud {
  canvas=makeCanvas(1,1)
  c=this.canvas.getContext('2d')!
  hits:Hit[]=[]
  unit=1
  h=800
  top=0
  bottom=0
  private down=''
  private tokens:{icon:string,fromX:number,toX:number,born:number}[]=[]
  private seen={coin:-1,gem:-1,chest:-1}
  private lastGame?:Game
  private lastRide?:Game['ride']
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
    if(id)this.hits.push({id,x,y,w,h:Math.max(40,h)})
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
    const i=ids[key]??6,img=atlas.img
    const q=img.width/4
    if(!q)return
    this.c.drawImage(img,Math.round(i%4*q)+2,Math.round(Math.floor(i/4)*q)+2,q-4,q-4,x-size/2,y-size/2,size,size)
  }
  private dot(x:number,y:number){
    this.rect(x,y,13,13,7,paper);this.rect(x,y,9,9,5,'#ff5337')
  }
  private btn(id:string,title:string,x:number,y:number,w:number,h:number,fill=gold,size=18,icon=''){
    const dy=this.down===id&&id?3:0
    y+=dy
    this.area(id,x,y,w,h)
    const edge=fill===gold?'#e49a1e':fill===teal?'#137e94':fill===coral?'#ce452d':'#c7d8e6'
    const hi=fill===gold?'#ffdf68':fill===teal?'#39c3c1':fill===coral?'#ff855b':fill
    const bg=this.c.createLinearGradient(0,y-h/2,0,y+h/2)
    bg.addColorStop(0,hi);bg.addColorStop(1,fill)
    if(h>46)this.rect(x,y+1,w+5,h+7,h*.6,paper,4)
    this.rect(x,y+(dy?1:3),w,h,h/2,edge,h>46?0:2)
    this.rect(x,y,w,h,h/2,bg)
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
      this.icon(k,x-w/2+17,y,31);this.label(pretty(v),x+12,y+1,18,navy,w-35)
      this.area(id,x,y,w,38)
    }
  }
  private lobby(){
    const g=this.g,y=this.bottom
    this.topbar(true)
    const size=Math.min(344,this.safe*.435)
    const enter=Math.min(1,g.age/.52)
    const top=this.top+55+Math.max(0,this.safe-715)*.076-55*(1-enter)**3+6*Math.sin(enter*2*Math.PI)*(1-enter)
    if(logo.img.width)this.c.drawImage(logo.img,195-size/2,top,size,size*.5)
    const side=(id:string,key:string,x:number,y:number)=>{
      const b=this.down===id?5:0
      this.icon(key,x,y+b,61-b)
      this.area(id,x,y,66,66)
      if(g.meta.badge(id))this.dot(x+20,y-20)
    }
    const mid=this.top+this.safe*.43
    side('daily','gift',40,mid);side('tasks','calendar',350,mid)
    side('boxes','box',40,mid+74);side('events','cup',350,mid+74)
    const bh=Math.max(64,Math.min(79,this.safe*.097))
    const by=y-bh/2-13
    this.rect(195,by,366,bh,24,paper,4)
    const items=[['upgrades','ski','升级'],['garage','board','装备'],['routes','flag','雪道'],['shop','bag','商店']]
    items.forEach(([id,k,title],i)=>{
      const x=58+i*91
      if(i)this.rect(x-46,by,1,bh*.55,1,'#e0dcd4')
      this.icon(k,x,by-10+(id===this.down?3:0),bh*.56)
      this.label(title,x,by+bh*.29,16)
      this.area(id,x,by,88,bh)
      if(g.meta.badge(id))this.dot(x+20,by-19)
    })
    const cy=y-bh-64+Math.sin(g.t*2.9)*1.4
    this.btn('go','出发',195,cy,211,64,gold,34,'snow')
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
    this.label('终点 '+r.length+' m   最远 '+(g.d.best[r.level]||0)+' m',195,t+58,14,muted)
    this.btn('upgrades','',353,t+37,44,44,paper,18,'ski')
    const pull=g.power>0
    this.label(pull?Math.round(g.power*100)+' %':'向下拉，松手出发',195,t+this.safe*.18,pull?36:25,navy,320,'center',5)
    this.rect(195,t+this.safe*.18+35,218,17,10,paper,2)
    this.progress(195,t+this.safe*.18+35,211,10,g.power,g.power>.85?gold:teal)
    if(!pull){
      this.label('↓',195,t+this.safe*.51+6*Math.sin(g.t*4),43,coral,50,'center',5)
      this.label('滑动转向   ·   空中长按翻转',195,t+this.safe*.18+65,16,navy,300,'center',4)
      this.rect(195,y-56,362,80,23,paper,4)
      this.btn('less','−',42,y-56,36,36,'#d9edf9',23)
      this.btn('more','+',189,y-56,36,36,'#d9edf9',23)
      this.icon('ticket',85,y-68,27)
      this.label(g.stake+' / '+g.d.tickets,132,y-67,17,navy,65)
      this.label('收益 ×'+g.stake,115,y-40,15,muted)
      this.btn('double',!g.d.doubles?'补给':g.double?'已加倍':'双火箭',292,y-56,132,44,g.double?teal:gold,16,'rocket')
    }else this.label('松开发射',195,y-65,22,navy,260,'center',4)
  }
  private pickups(){
    const g=this.g,c=this.c
    if(g!==this.lastGame||g.ride!==this.lastRide){
      this.lastGame=g;this.lastRide=g.ride
      this.tokens.length=0
      this.seen={coin:-1,gem:-1,chest:-1}
    }
    for(const key of ['coin','gem','chest'] as const){
      const born=g.impulse[key]
      if(this.seen[key]===born||g.t-born>.4)continue
      this.seen[key]=born
      this.tokens.push({icon:key==='chest'?'box':key,fromX:195+g.ride.vx*1.75,toX:key==='coin'?32:key==='gem'?112:185,born})
    }
    while(this.tokens.length&&g.t-this.tokens[0].born>.43)this.tokens.shift()
    c.save()
    for(const item of this.tokens){
      const f=Math.min(1,(g.t-item.born)/.43)
      const q=f*f
      const x=item.fromX+(item.toX-item.fromX)*q-82*Math.sin(Math.PI*f)
      const y=(this.top+this.safe*.57)*(1-f)+(this.top+82)*f-36*Math.sin(Math.PI*f)
      c.globalAlpha=Math.min(1,f*10,5*(1-f))
      this.icon(item.icon,x,y,20+12*Math.sin(Math.PI*f))
    }
    c.restore()
  }
  private racing(){
    const g=this.g,r=g.ride,t=this.top,y=this.bottom-68
    this.pickups()
    const bump=(key:'coin'|'gem'|'chest')=>8*Math.max(0,1-(g.t-g.impulse[key])/.2)
    if(g.mode==='run')this.btn('pause','Ⅱ',36,t+38,42,42,paper,21)
    const f=r.s/r.length
    this.rect(209,t+37,260,18,12,paper,2)
    this.progress(209,t+37,252,11,f,gold)
    this.icon('heart',83+252*f,t+35,34);this.icon('flag',349,t+32,37)
    this.rect(316,t+82,109,35,20,paper,2);this.label(Math.floor(r.s)+' m',316,t+83,21)
    this.icon('coin',32,t+82,30+bump('coin'));this.label(r.coins,52,t+83,19,navy,64,'left',3)
    this.icon('gem',112,t+82,28+bump('gem'));this.label(r.gems,131,t+83,19,navy,58,'left',3)
    if(r.chests){this.icon('box',185,t+82,27+bump('chest'));this.label(r.chests,203,t+83,17,navy,45,'left',3)}
    if(g.t<g.noticeUntil)this.label(g.notice,195,t+146,27,navy,330,'center',5)
    if(g.mode==='outcome'){
      if(r.phase==='finish'){
        const k=Math.min(1,g.age/.32)
        this.label('冲线啦！',195,t+this.safe*.32,36+6*Math.sin(Math.PI*k),navy,308,'center',6)
      }
      return
    }
    if(g.mode!=='run')return
    const msg=r.boost>0?'火箭加速  '+r.boost.toFixed(1)+' s':r.shield>0?'救援保护  '+r.shield.toFixed(1)+' s':r.magnet>0?'磁铁  '+r.magnet.toFixed(1)+' s':r.airborne?'按住翻转':g.age<3?'左右滑动转向':''
    if(msg)this.label(msg,195,t+(g.t<g.noticeUntil?182:137),19,navy,280,'center',4)
    this.btn('jump',r.airborne?'翻转':r.jumpCooldown>.1?r.jumpCooldown.toFixed(1):'跳跃',58,y,74,66,teal,20)
    this.btn('rocket','',332,y,74,66,r.rockets?gold:'#c7d5df',20,'rocket')
    this.rect(357,y+24,29,23,13,paper,2);this.label(r.rockets,357,y+25,15)
    this.label(Math.round(r.speed*3.6)+' km/h',195,y-8,24,navy,164,'center',4)
    this.label('滞空 '+r.airtime.toFixed(1)+' s  ·  '+r.tricks+' 圈',195,y+19,14,navy,184,'center',3)
  }
  private result(){
    const g=this.g,a=g.summary(),y=this.bottom,t=this.top
    this.btn('home','‹',35,t+34,42,42,paper,32)
    this.label(a.win?'抵达终点':g.ride.phase==='crash'?'撞到障碍':'雪橇停下啦',195,t+this.safe*.093,36,navy,264,'center',5)
    this.label(Math.round(a.distance*Math.min(1,g.age*2.5))+' m',195,t+this.safe*.168,49,navy,320,'center',5)
    if(g.newRecord)this.label('个人新纪录',195,t+this.safe*.225,18,coral,200,'center',4)
    const q=Math.min(1,g.age/.45)
    const cy=y-177+130*(1-q)**3-6*Math.sin(2*Math.PI*q)
    const count=(n:number)=>'+'+Math.round(n*(1-(1-q)**3))
    this.rect(195,cy,354,156,22,paper,4)
    this.icon('flag',49,cy-50,31)
    this.label('滞空 '+a.airtime.toFixed(1)+' 秒   ·   空翻 '+a.tricks+' 圈',77,cy-48,16,navy,211,'left')
    this.label('票 ×'+g.stake,344,cy-48,16,muted,63,'right')
    this.rect(195,cy-25,311,1,0,'#e0dcd4')
    this.icon('coin',49,cy,33);this.label(count(a.coins),76,cy,21,navy,78,'left')
    this.icon('gem',177,cy,31);this.label(count(a.gems),199,cy,21,navy,58,'left')
    this.icon('box',285,cy,34);this.label(count(a.chests),310,cy,20,navy,50,'left')
    if(g.bonus===1)this.btn('triple',g.d.noAds?'领取三倍金币':'三倍金币 · 广告体验',130,cy+45,183,36,gold,15)
    else this.label('金币已三倍',130,cy+45,16,coral)
    this.btn('upgrades','升级',293,cy+45,105,36,'#d8eff4',16)
    this.btn('retry','再来一局',104,y-54,157,54,gold,20)
    this.btn(a.win?'next':'home',a.win?'下一关  ›':'回大厅',286,y-54,157,54,teal,21)
  }
  private tabs(tabs:{label:string;id:string;active:boolean}[],y:number,w=318){
    const segment=w/tabs.length
    this.rect(195,y+22,w,1.5,.7,'#dedddd')
    tabs.forEach(({id,active,label},i)=>{
      const x=195-w/2+(i+.5)*segment
      this.area(id,x,y,segment,44)
      this.label(label,x,y,18,active?coral:navy,segment-6)
      if(active)this.rect(x,y+22,segment*.67,4,2,coral)
    })
  }
  private sheet(){
    const g=this.g,c=this.c,rescue=g.mode==='rescue'&&!g.panel
    const sheet=rescue?{title:g.ride.phase==='crash'?'撞到障碍啦':'滑行结束',sub:'已滑行 '+Math.floor(g.ride.s)+' m  ·  每局可救援一次',rows:[
      {icon:'rocket',title:'原地重新出发',desc:'附带 2 秒保护',button:g.d.noAds?'救援':'广告体验',id:'revive'},
      {icon:'flag',title:'收下本局奖励',button:'结算',id:'end'}],tabs:undefined,note:''}:g.sheet()
    this.hits=[]
    this.rect(195,this.h/2,390,this.h,0,'rgba(15,41,74,.47)')
    const h=Math.min(this.safe-72,176+sheet.rows.length*82+(sheet.tabs?50:0))
    const top=this.top+(this.safe-h)/2+17
    const q=Math.min(1,(rescue?g.age:g.panelAge)/.23)
    const s=1+.89*Math.pow(q-1,3)+.76*Math.pow(q-1,2)
    c.save();c.translate(195,this.h/2);c.scale(s,s);c.translate(-195,-this.h/2)
    this.rect(195,top+h/2,362,h,30,paper,7)
    const prize=g.panel==='prize'||g.panel==='rank'||sheet.title==='已收下'
    if(prize){
      const f=Math.min(1,g.panelAge/.86)
      if(f<1){
        c.save()
        c.globalAlpha=Math.sin(Math.PI*f)
        for(let i=0;i<10;i++){
          const side=i%2===0?-1:1
          const x=195+side*(28+(30+i*11)*(1-(1-f)**3))
          const y=top-15+Math.sin(i*2.7)*32*f+75*f*f-35*Math.sin(f*Math.PI)
          this.icon(i%3?'star':'coin',x,y,14+10*Math.sin(f*Math.PI))
        }
        c.restore()
      }
      this.icon(g.panel==='rank'?'cup':g.panel==='prize'?'box':'gift',195,top-16,82+10*Math.sin(Math.PI*q))
    }else this.icon('heart',195,top-20,75)
    this.label(sheet.title,195,top+46,27,navy,282)
    this.btn(rescue?'end':'back','×',342,top+24,38,38,'#ffefe2',26)
    let y=top+77
    if(sheet.sub){this.label(sheet.sub,195,y+4,15,muted,313);y+=26}
    if(sheet.tabs){this.tabs(sheet.tabs,y+16);y+=49}
    const rh=Math.min(91,(top+h-y-(sheet.note?51:19))/Math.max(1,sheet.rows.length))
    y+=Math.max(0,(top+h-y-rh*sheet.rows.length-(sheet.note?51:19))*.45)
    sheet.rows.forEach((row,i)=>{
      const cy=y+rh*(i+.5)
      if(i)this.rect(195,cy-rh*.5,314,1,0,'#dedddd')
      const action=row.button,dim=row.disabled
      const width=action?162:259
      this.icon(row.icon,57,cy,43+(row.hot?1.9*Math.sin(g.t*4+i):0))
      this.label(row.title,86,cy-(row.desc||row.progress!=null?11:0),17,navy,width,'left')
      if(row.desc)this.label(row.desc,86,cy+(row.progress!=null?9:13),14,muted,width,'left')
      if(row.progress!=null)this.progress(86+width/2,cy+23,width,5,row.progress*(1-(1-q)**3))
      if(action)this.btn(dim?'':row.id||'',action,302,cy,94,37,dim?'#e2e8ea':row.hot?gold:'#cceff0',16)
      if(row.id&&!dim)this.area(row.id,195,cy,320,rh-3)
    })
    if(sheet.note)this.label(sheet.note,195,top+h-27,14,muted,316)
    c.restore()
  }
  draw(g:Game){
    const c=this.c
    this.g=g;this.down=g.pressed;this.hits=[]
    c.setTransform(this.canvas.width/390,0,0,this.canvas.height/this.h,0,0)
    c.clearRect(0,0,390,this.h)
    if(g.mode==='home')this.lobby()
    else if(g.mode==='garage')this.garage()
    else if(g.mode==='result')this.result()
    else if(g.mode==='ready')this.ready()
    else this.racing()
    if(g.panel||g.mode==='rescue')this.sheet()
    if(g.t<g.toastUntil){
      const y=g.panel?this.top+33:g.mode==='result'?this.bottom-284:g.mode==='run'?this.top+187:this.bottom-132
      this.rect(195,y,277,40,20,'rgba(15,39,72,.93)')
      this.label(g.toast,195,y+1,16,paper,244)
    }
  }
}
