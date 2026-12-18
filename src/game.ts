import { Ride, levelLength } from './ride'
import { Meta, type Sheet, type Summary } from './meta'
import { platform } from './platform'
import { Sound } from './audio'
import { SLED_NAMES } from './sled'

export const HEROES=['雪球','阿柴','水手熊','小白兔','阿栗','橘团','小狐狸','奶糖','小钳']
export const HERO_IDS=['penguin','shiba','bear','bunny','red_panda','cat','fox','puppy','crab'] as const
const upgrades=['弹弓拉力','雪橇滑行','旅途收益','火箭推力']
const caps=[20,20,20,20]
export type Mode='home'|'garage'|'ready'|'run'|'outcome'|'rescue'|'result'
export class Game {
  meta=new Meta(platform.read())
  d=this.meta.data
  sound=new Sound()
  ride=new Ride(this.d.level,this.d.upgrades)
  mode:Mode='home'
  stack:string[]=[]
  get panel(){return this.stack[this.stack.length-1]||''}
  t=0
  age=0
  panelAge=0
  power=0
  aim=0
  steer=0
  flip=0
  yaw=0
  stake=1
  double=false
  outfit=0
  index=0
  active=true
  toast=''
  toastUntil=0
  notice=''
  noticeUntil=0
  pressed=''
  bonus=1
  newRecord=false
  stage=0
  previous=0
  requested=''
  jumps=0
  impulse={land:-10,rocket:-10,coin:-10,gem:-10,chest:-10,trick:-10,change:-10}
  switchDirection=1
  waveTime=-10
  get greeting(){
    if(this.mode==='home'||(this.mode==='result'&&this.ride.phase==='finish'))return 1
    if(this.mode!=='garage')return 0
    const t=this.t-this.waveTime
    const u=Math.max(0,Math.min(1,t/.26,(2.5-t)/.4))
    return u*u*(3-2*u)
  }
  lastSave=''
  private tick=0
  get hero(){return this.mode==='garage'&&!this.outfit?this.index:this.d.hero}
  get sled(){return this.mode==='garage'&&this.outfit?this.index:this.d.sled}
  get inventory(){return this.outfit?this.d.sleds:this.d.heroes}
  get owned(){return this.inventory.includes(this.index)}
  get price(){return this.index*(this.outfit?190:250)}
  get free(){return this.index===0||this.d.level>=this.index*3+1}
  get priceText(){return this.owned?((this.outfit?this.d.sled:this.d.hero)===this.index?'使用中':'选用'):this.free?'免费解锁':this.price+' 金币'}
  get lobby(){return ['home','garage','result'].includes(this.mode)}
  get paused(){return !this.active||!!this.panel}
  setMode(m:Mode){
    this.mode=m;this.age=0;this.waveTime=-10;this.stack=[];this.power=this.aim=this.steer=this.flip=this.yaw=0
    this.noticeUntil=this.toastUntil=0;this.pressed=''
  }
  save(){
    const raw=JSON.stringify(this.d)
    if(this.lastSave===raw)return
    if(platform.save(raw)) this.lastSave=raw
    else this.say('未能保存，进度仅在本次有效')
  }
  say(s:string){this.toast=s;this.toastUntil=this.t+1.65}
  pop(s:string){this.notice=s;this.noticeUntil=this.t+1.04}
  show(id:string){
    if(id==='empty'||id==='funds'||id==='short')this.sound.play('error')
    this.panelAge=0;this.stack.push(id);this.steer=this.flip=this.power=this.aim=0
  }
  back(){
    if(this.panel){
      this.stack.pop()
      if(this.panel==='short' && this.d.coins>=100+this.d.upgrades[this.stage]*70)this.stack.pop()
      if(this.panel==='empty' && this.d.tickets>=this.stake)this.stack.pop()
      this.panelAge=1
      return
    }
    if(this.mode==='run')this.show('pause')
    else if(this.mode==='rescue')this.settle()
    else if(this.mode!=='outcome')this.home()
    else return
  }
  home(){
    this.double=false;this.stake=1
    this.ride=new Ride(this.d.level,this.d.upgrades)
    this.setMode('home')
  }
  ready(level=this.d.level){
    this.setMode('ready');this.double=this.double&&this.d.doubles>0
    this.ride=new Ride(level,this.d.upgrades,this.double)
    if(!this.d.tickets)this.show('empty')
  }
  fire(){
    if(this.paused||this.mode!=='ready')return
    if(this.d.tickets<this.stake){this.show('empty');return}
    const r=new Ride(this.ride.level,this.d.upgrades,this.double)
    if(!r.launch(this.power,this.aim)){
      this.sound.play('error')
      this.power=this.aim=0;this.say('再向下拉一点，松开发射');return
    }
    this.ride=r;this.jumps=0;
    for(const k of Object.keys(this.impulse) as (keyof typeof this.impulse)[])this.impulse[k]=-10
    this.previous=this.d.best[r.level]||0
    this.d.tickets-=this.stake
    if(this.double)this.d.doubles--
    this.double=false;this.bonus=1
    this.meta.refresh(Date.now());this.save()
    this.setMode('run')
  }
  summary():Summary{
    const r=this.ride, win=r.phase==='finish'
    const base=r.coins+Math.floor(r.airtime*2)+r.tricks*5+(win?30:Math.floor(r.s/16))
    return {level:r.level,win,distance:Math.floor(r.s),tickets:this.stake,
      coins:base*this.stake*this.bonus,gems:r.gems*this.stake,chests:r.chests,
      tricks:r.tricks,airtime:r.airtime}
  }
  private settle(){
    if(this.mode!=='outcome'&&this.mode!=='rescue')return
    this.newRecord=Math.floor(this.ride.s)>this.previous
    this.bonus=this.d.autoTriple?3:1
    this.meta.record(this.summary());this.setMode('result')
    this.save()
  }
  private improve(i:number){
    const n=this.d.upgrades[i],price=100+n*70
    if(n>=caps[i])return
    if(this.d.coins<price){this.stage=i;this.show('short');return}
    this.d.coins-=price;this.raise(i)
  }
  private raise(i:number){
    this.d.upgrades[i]++;this.sound.play('reward');this.meta.refresh(Date.now())
    this.say(upgrades[i]+'  Lv.'+this.d.upgrades[i])
    if(this.d.upgrades[i]%5===0){this.stage=i;this.show('rank')}
  }
  private ad(action:string){
    this.requested=action
    if(this.d.noAds)this.applyReward()
    else this.show('ad')
  }
  private applyReward(){
    const id=this.requested;this.requested=''
    if(id==='revive'&&this.mode==='rescue'&&this.ride.revive())this.setMode('run')
    if(id==='triple'&&this.mode==='result'&&this.bonus===1){
      const extra=this.summary().coins*2
      this.meta.addBonus(this.summary().coins,extra)
      this.bonus=3;this.say('额外金币  +'+extra)
    }
    if(id==='rankUp'&&this.panel==='short'){this.back();this.raise(this.stage)}
    this.sound.play('reward')
  }
  act(id:string){
    const d=this.d,r=this.ride
    if(!id)return
    this.sound.play('click')
    switch(id){
      case 'back':this.back();break
      case 'home':this.home();break
      case 'pause':if(this.mode==='run'&&!this.panel)this.show('pause');break
      case 'quit':this.show('quit');break
      case 'retry':this.ready(r.level);break
      case 'go':this.ready();break
      case 'next':this.stake=1;this.ready();break
      case 'end':this.settle();break
      case 'triple':case 'revive':case 'rankUp':this.ad(id);break
      case 'accept':if(this.panel==='ad'){this.back();this.applyReward()}break
      case 'skip':this.requested='';this.back();break
      case 'less':this.stake=Math.max(1,this.stake-1);break
      case 'more':this.stake=Math.min(3,this.stake+1);break
      case 'double':if(!d.doubles)this.show('shop');else this.double=!this.double;break
      case 'rocket':if(!r.rocket())this.say(r.rockets?'加速中':'火箭已用完');break
      case 'jump':r.jump();break
      case 'wave':if(this.mode==='garage'&&!this.outfit)this.waveTime=this.t;break
      case 'garage':this.setMode('garage');this.outfit=0;this.index=d.hero;break
      case 'heroes':case 'sleds':this.outfit=Number(id==='sleds');this.index=this.outfit?d.sled:d.hero;this.yaw=0;this.waveTime=-10;break
      case 'prevItem':case 'nextItem':{
        const n=this.outfit?SLED_NAMES.length:HEROES.length
        this.switchDirection=id==='prevItem'?-1:1
        this.impulse.change=this.t
        this.waveTime=-10
        this.index=(this.index+n+this.switchDirection)%n;this.yaw=0;break
      }
      case 'choose':{
        if(!this.owned){
          if(!this.free&&d.coins<this.price){this.show('funds');break}
          if(!this.free)d.coins-=this.price
          this.inventory.push(this.index);this.sound.play('reward')
        }
        if(this.outfit)d.sled=this.index
        else d.hero=this.index
        this.say('已选用 '+(this.outfit?SLED_NAMES:HEROES)[this.index]);break
      }
      case 'payGem':{
        if(this.panel!=='short'||!(d.upgrades[this.stage]<caps[this.stage]))break
        const cost=6+this.d.upgrades[this.stage]*3
        if(d.gems<cost){this.show('funds');break}
        d.gems-=cost;this.back();this.raise(this.stage);break
      }
      default:{
        if(id.startsWith('up-'))this.improve(Number(id.slice(3)))
        else if(id.startsWith('level-')){this.stake=1;this.ready(Number(id.slice(6)))}
        else if(id==='earlier'||id==='later')this.stage+=id==='earlier'?-3:3
        else{
          if(id==='routes')this.stage=Math.floor((d.level-1)/3)*3
          const result=this.meta.act(id)
          if(result==='back')this.back()
          else if(result)this.show(result)
          if(result==='prize'||d.coins>this.lastCoins)this.sound.play('reward')
        }
      }
    }
    this.lastCoins=d.coins;this.save()
  }
  private lastCoins=this.d.coins
  sheet():Sheet{
    const d=this.d
    const cost=6+d.upgrades[this.stage]*3
    switch(this.panel){
      case 'routes':return {title:'选择雪道',sub:'已抵达第 '+d.level+' 站',rows:[
        ...Array.from({length:Math.min(3,d.level-this.stage)},(_,i)=>{
          const lv=this.stage+i+1
          return {icon:'snow',title:'第 '+lv+' 站',desc:levelLength(lv)+' m · 最远 '+(d.best[lv]||0)+' m',button:'前往',id:'level-'+lv}
        }),
        {icon:'flag',title:'前段雪道',button:'上一页',id:'earlier',disabled:!this.stage},
        {icon:'flag',title:'后段雪道',button:'下一页',id:'later',disabled:this.stage+3>d.level-1}
      ]}
      case 'pause':return {title:'歇口气',sub:'第 '+this.ride.level+' 站   ·   '+Math.floor(this.ride.s)+' m',rows:[
        {icon:'board',title:'返回雪道',button:'继续',id:'back',hot:true},
        {icon:'gear',title:'声音与操作',button:'设置',id:'settings'},
        {icon:'ticket',title:'结束本局',button:'离开',id:'quit'}]}
      case 'quit':return {title:'结束本局',sub:'离开后不退雪票，本局奖励不会保留',rows:[
        {icon:'board',title:'留在雪道',id:'back',button:'返回'},
        {icon:'flag',title:'再滑一次',id:'retry',button:'重来'},
        {icon:'snow',title:'回到雪湾',id:'home',button:'离开'}]}
      case 'upgrades':return {title:'雪具工坊',sub:'拥有 '+d.coins+' 金币    ·    '+d.gems+' 晶石',rows:upgrades.map((title,i)=>{
        const n=d.upgrades[i], full=n>=caps[i]
        return {icon:['flag','board','coin','rocket'][i],title:title+'   Lv.'+n,desc:['初速 +0.6 m/s','减速损耗 -0.04','金币加成 +18%','加速时长 +0.14 s'][i],progress:n/caps[i],id:'up-'+i,button:full?'满级':(100+70*n)+' 币',disabled:full}
      }),note:'每次升一级，效果持续生效'}
      case 'short':return {title:'升级材料不足',sub:upgrades[this.stage]+' 还差 '+(100+d.upgrades[this.stage]*70-d.coins)+' 金币',rows:[
        {icon:'gem',title:'用晶石升级',button:cost+' 晶石',id:'payGem'},
        {icon:'star',title:'免费升一级',button:d.noAds?'领取':'广告体验',id:'rankUp'},
        {icon:'bag',title:'前往商店',button:'补给',id:'shop'}]}
      case 'rank':return {title:'雪具进阶',rows:[{icon:'cup',title:upgrades[this.stage],desc:'达到 Lv.'+d.upgrades[this.stage],button:'太好啦',id:'back'}]}
      case 'ad':return {title:'奖励体验',sub:'本地模拟，不接入真实广告',rows:[
        {icon:'gift',title:this.requested==='triple'?'本局金币三倍':this.requested==='revive'?'原地救援一次':'免费升一级',button:'模拟完成',id:'accept',hot:true},
        {icon:'gear',title:'放弃本次奖励',button:'取消',id:'skip'}]}
      case 'funds':case 'empty':return {title:this.panel==='empty'?'雪票不足':'余额不足',sub:this.panel==='empty'?('现有 '+d.tickets+' 张   ·   '+this.meta.waitSeconds+' 秒后恢复一张'):'滑行、完成任务或开雪箱都能获得奖励',rows:[
        {icon:'gift',title:'领取今日礼物',id:'daily',button:'去签到'},
        {icon:'bag',title:'雪湾商店',id:'shop',button:'去补给'},
        {icon:'box',title:'打开雪箱',id:'boxes',button:'查看'}]}
      default:return this.meta.view(this.panel)
    }
  }
  update(dt:number){
    this.t+=dt;this.panelAge+=dt;this.tick-=dt
    if(this.tick<=0){
      this.tick=.5;this.meta.refresh(Date.now())
      if(this.panel==='empty' && this.d.tickets>=this.stake)this.back()
    }
    this.sound.set(this.d.sound,this.d.music,this.active&&!(this.mode==='run'&&this.paused),!this.lobby,this.mode==='run'&&!this.paused?this.ride.speed:0)
    if(this.paused)return
    this.age+=dt
    const r=this.ride
    if(this.mode==='run'){
      r.step(dt,this.steer,this.flip)
      if(Math.abs(this.steer)>.5&&!r.airborne)this.sound.play('turn')
      for(const {kind,value} of r.drainEvents()){
        this.sound.play(kind)
        if(kind==='land'||kind==='coin'||kind==='gem'||kind==='chest'||kind==='trick')this.impulse[kind]=this.t
        if(kind==='rocket'||kind==='boost'||kind==='revive')this.impulse.rocket=this.t
        if(['crash','rocket','launch','finish','land'].includes(kind)&&this.d.haptic)platform.vibrate()
        if(kind==='trick')this.pop('空翻  × '+value)
        if(kind==='magnet')this.pop('磁铁吸附')
        if(kind==='chest')this.pop('雪箱  +1')
        if(kind==='ramp'||kind==='jump')this.jumps++
        if(kind==='land'&&value>.7)this.pop('腾空 '+value.toFixed(1)+' 秒')
      }
      if(r.phase!=='run')this.setMode('outcome')
    }else if(this.mode==='outcome'&&this.age>(r.phase==='finish'?1.08:.78)){
      if(r.phase!=='finish'&&!r.revived)this.setMode('rescue')
      else this.settle()
    }
  }
}
