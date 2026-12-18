import { Ride, levelLength, METRES } from './ride'
import { fullRank,gearLevel,upgradeNames as upgrades,upgradePrice,extraTickets } from './progression'
import { Meta, type Sheet, type Summary } from './meta'
import { platform } from './platform'
import { Sound } from './audio'
import { SLED_NAMES } from './sled'
import { BANK_START, BANK_SPAN, FINISH_SECONDS, Pickups, RETURN_COVER, TITLE_BEATS, TITLE_SECONDS, type Prize } from './motion'

export const HEROES=['雪球','阿柴','水手熊','小白兔','阿栗','橘团','小狐狸','奶糖','小钳']
export const HERO_IDS=['penguin','shiba','bear','bunny','red_panda','cat','fox','puppy','crab'] as const
export type Mode='home'|'garage'|'ready'|'run'|'outcome'|'rescue'|'result'
const STOP_SECONDS=.82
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
  preview=false
  replayCover=0
  readonly reduced=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches
  inputRevision=0
  returning=-1
  payout?:{coins:number,gems:number,stopped:boolean}
  launchPower=0
  launchAim=0
  fullDrawAt=-10
  landStrength=1
  landedTricks=0
  private fullDraw=false
  private airborneTricks=0
  opening=-1
  showcase=-1
  showAge=0
  private before:readonly number[]=[]
  get displayRanks(){return this.showcase>=0&&this.showAge<1.02?this.before:this.d.upgrades}
  get target(){return Math.floor(this.d.best[this.ride.level]||0)}
  get ticketCost(){return extraTickets(this.stake)}
  upgradeAt=-10
  upgradeIndex=-1
  lastRun=0
  passedAt=-10
  private racePaused=0
  get raceTime(){return this.t-this.racePaused}
  // The stop animation starts before the results are credited. Keep the
  // previous record here so saving the new best cannot restart the effect.
  get recordAge(){
    if(this.ride.phase!=='stop')return -1
    if(this.mode==='outcome'&&this.ride.distance>this.previous)return this.age
    if(this.mode==='result'&&this.newRecord)return STOP_SECONDS+this.age
    return -1
  }
  tapId=''
  tapTime=-10
  pickups=new Pickups()
  private chime=(kind:Prize)=>this.sound.play(kind)
  skipOpening(){
    if(this.opening<0)return false
    this.opening=-1
    this.age=0
    return true
  }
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
  impulse={land:-10,rocket:-10,magnet:-10,trick:-10,change:-10,jump:-10,revive:-10,triple:-10}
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
  get lobby(){return this.mode==='home'||this.mode==='garage'||(this.mode==='result'&&this.ride.phase!=='stop')}
  get paused(){return !this.active||!!this.panel}
  setMode(m:Mode){
    this.inputRevision++
    this.payout=undefined
    this.returning=-1
    this.fullDraw=false;this.fullDrawAt=-10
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
  pop(s:string){this.notice=s;this.noticeUntil=this.raceTime+1.04}
  show(id:string){
    this.inputRevision++
    if(id==='empty'||id==='funds'||id==='short')this.sound.play('error')
    this.panelAge=0;this.stack.push(id);this.steer=this.flip=this.power=this.aim=0
  }
  back(){
    if(this.panel){
      this.inputRevision++
      this.stack.pop()
      if(this.panel==='short' && this.d.coins>=upgradePrice(this.stage,this.d.upgrades[this.stage]))this.stack.pop()
      if(this.panel==='empty' && this.d.tickets>=this.ticketCost)this.stack.pop()
      this.panelAge=1
      return
    }
    if(this.mode==='run')this.show('pause')
    else if(this.mode==='rescue')this.settle()
    else if(this.mode!=='outcome')this.home()
    else return
  }
  home(){
    // The wallet was already credited in settle. These values only drive
    // the flight and counter on the first visit back to the upgrade screen.
    const stopped=this.ride.phase==='stop'
    const receipt=this.mode==='result'&&!this.reduced?this.summary():undefined
    this.double=false;this.stake=1
    this.ride=new Ride(this.d.level,this.d.upgrades)
    this.setMode('home')
    if(receipt)this.payout={stopped,coins:Math.min(receipt.coins,this.d.coins),gems:Math.min(receipt.gems,this.d.gems)}
  }
  ready(level=this.d.level){
    this.setMode('ready');this.double=this.double&&this.d.doubles>0&&this.d.upgrades[3]>0
    this.ride=new Ride(level,this.d.upgrades,this.double)
    if(this.d.tickets<this.ticketCost)this.show('empty')
  }
  fire(){
    if(this.paused||this.mode!=='ready')return
    if(this.d.tickets<this.ticketCost){this.show('empty');return}
    const r=new Ride(this.ride.level,this.d.upgrades,this.double)
    if(!r.launch(this.power,this.aim)){
      this.sound.play('error')
      this.power=this.aim=0;this.say('再向下拉一点，松开发射');return
    }
    this.ride=r;this.jumps=0;this.racePaused=0;this.pickups.reset()
    this.launchPower=this.power;this.launchAim=this.aim
    this.landStrength=1;this.airborneTricks=this.landedTricks=0
    for(const k of Object.keys(this.impulse) as (keyof typeof this.impulse)[])this.impulse[k]=-10
    this.previous=this.target
    this.lastRun=this.d.lastDistance[r.level]||0
    this.passedAt=-10
    this.d.tickets-=this.ticketCost
    if(this.double)this.d.doubles--
    this.double=false;this.bonus=1
    this.meta.refresh(Date.now());this.save()
    this.setMode('run')
  }
  summary():Summary{
    const r=this.ride, win=r.phase==='finish'
    const base=r.coins+Math.floor(r.distance*(10+r.upgrades[2])/10)+r.tricks*5+(win?30:0)
    return {level:r.level,win,distance:r.distance,tickets:this.ticketCost,
      coins:base*this.stake*this.bonus,gems:r.gems*this.stake,chests:r.chests,
      tricks:r.tricks,airtime:r.airtime}
  }
  private settle(){
    if(this.mode!=='outcome'&&this.mode!=='rescue')return
    this.newRecord=this.ride.distance>this.previous
    this.bonus=this.d.autoTriple?3:1
    this.meta.record(this.summary());this.setMode('result')
    this.save()
  }
  private improve(i:number){
    const n=this.d.upgrades[i],price=upgradePrice(i,n)
    if(!Number.isInteger(i)||i<0||i>3||fullRank(i,n))return
    if(i===3){
      if(this.d.gems<price){this.show('funds');return}
      this.d.gems-=price
      this.raise(i)
      return
    }
    if(this.d.coins<price){this.stage=i;this.show('short');return}
    this.d.coins-=price;this.raise(i)
  }
  private raise(i:number){
    this.inputRevision++
    this.before=this.d.upgrades.slice()
    const rank=++this.d.upgrades[i]
    this.upgradeAt=this.t;this.upgradeIndex=i
    this.sound.play('reward');this.meta.refresh(Date.now())
    if(this.mode==='home'&&!this.panel&&(i===3||rank%5===0)){
      this.showcase=i;this.showAge=0;this.toastUntil=0
      return
    }
    if(this.mode==='home'||this.mode==='ready')this.ride=new Ride(this.ride.level,this.d.upgrades,this.double)
    if(this.mode!=='home'||this.panel||this.reduced)this.say(upgrades[i]+'  Lv.'+gearLevel(i,rank))
    if(i!==3&&rank%5===0){this.stage=i;this.show('rank')}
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
      this.impulse.triple=this.t
      this.meta.addBonus(this.summary().coins,extra)
      this.bonus=3;this.say('额外金币  +'+extra)
    }
    if(id==='rankUp'&&this.panel==='short'){this.back();this.raise(this.stage)}
    this.sound.play('reward')
  }
  act(id:string){
    const d=this.d,r=this.ride
    if(!id||this.showcase>=0||this.opening>=0||this.returning>=0)return
    if((id==='rocket'||id==='jump')&&(this.mode!=='run'||this.paused))return
    if(this.mode==='result'&&!this.panel&&!this.reduced&&(id==='home'||id==='back')){
      this.returning=0;this.inputRevision++;this.sound.play('click');return
    }
    if(this.panel||id==='heroes'||id==='sleds')this.inputRevision++
    this.payout=undefined
    this.tapId=id;this.tapTime=this.t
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
      case 'double':if(!d.upgrades[3])this.show('upgrades');else if(!d.doubles)this.show('shop');else this.double=!this.double;break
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
        if(this.panel!=='short'||this.stage>=3)break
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
          return {icon:'snow',title:'第 '+lv+' 站',desc:levelLength(lv)*METRES+' m · 最远 '+(d.best[lv]||0)+' m',button:'前往',id:'level-'+lv}
        }),
        {icon:'flag',title:'前段雪道',button:'上一页',id:'earlier',disabled:!this.stage},
        {icon:'flag',title:'后段雪道',button:'下一页',id:'later',disabled:this.stage+3>d.level-1}
      ]}
      case 'pause':return {title:'歇口气',sub:'第 '+this.ride.level+' 站   ·   '+this.ride.distance+' m',rows:[
        {icon:'board',title:'返回雪道',button:'继续',id:'back',hot:true},
        {icon:'gear',title:'声音与操作',button:'设置',id:'settings'},
        {icon:'ticket',title:'结束本局',button:'离开',id:'quit'}]}
      case 'quit':return {title:'结束本局',sub:this.ticketCost?'离开后不退雪票，本局奖励不会保留':'离开后，本局奖励不会保留',rows:[
        {icon:'board',title:'留在雪道',id:'back',button:'返回'},
        {icon:'flag',title:'再滑一次',id:'retry',button:'重来'},
        {icon:'snow',title:'回到雪湾',id:'home',button:'离开'}]}
      case 'upgrades':return {title:'雪具工坊',sub:'拥有 '+d.coins+' 金币    ·    '+d.gems+' 晶石',rows:upgrades.map((title,i)=>{
        const n=d.upgrades[i],full=fullRank(i,n)
        return {icon:['flag','board','coin','rocket'][i],title:title+'   Lv.'+gearLevel(i,n),desc:['提高发射初速','滑得更远','金币加成 +10%',n?'增强火箭助推':'解锁火箭助推'][i],progress:i===3?Math.min(1,n/10):(n%5+1)/5,id:'up-'+i,button:full?'满级':upgradePrice(i,n)+(i===3?' 晶石':' 币'),disabled:full}
      }),note:'每次升一级，效果持续生效'}
      case 'short':return {title:'升级材料不足',sub:upgrades[this.stage]+' 还差 '+(upgradePrice(this.stage,d.upgrades[this.stage])-d.coins)+' 金币',rows:[
        {icon:'gem',title:'用晶石升级',button:cost+' 晶石',id:'payGem'},
        {icon:'star',title:'免费强化',button:'升一级',video:!d.noAds,id:'rankUp'},
        {icon:'bag',title:'前往商店',button:'补给',id:'shop'}]}
      case 'rank':return {title:'雪具进阶',rows:[{icon:'cup',title:upgrades[this.stage],desc:'达到 Lv.'+gearLevel(this.stage,d.upgrades[this.stage]),button:'太好啦',id:'back'}]}
      case 'ad':return {title:'额外奖励',rows:[
        {icon:this.requested==='triple'?'coin':this.requested==='revive'?'rocket':'star',title:this.requested==='triple'?'本局金币 ×3':this.requested==='revive'?'原地救援一次':'免费升一级',button:'领取',video:true,id:'accept',hot:true},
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
      if(this.panel==='empty' && this.d.tickets>=this.ticketCost)this.back()
    }
    this.sound.set(this.d.sound,this.d.music,this.active&&!(this.mode==='run'&&this.paused),!this.lobby,this.mode==='run'&&!this.paused?this.ride.speed:0)
    if(this.paused){
      if(this.mode==='run'||this.mode==='outcome')this.racePaused+=dt
      return
    }
    if(this.returning>=0){
      this.returning+=dt
      if(this.returning>=RETURN_COVER)this.home()
      return
    }
    if(this.showcase>=0){
      const prev=this.showAge
      this.showAge+=dt
      if(prev<1.02&&this.showAge>=1.02){
        this.ride=new Ride(this.ride.level,this.d.upgrades)
        this.sound.play('revive')
      }
      if(this.showAge>=2.6){this.showcase=-1;this.age=0}
      return
    }
    if(this.opening>=0){
      const from=this.opening
      this.opening+=dt
      if(TITLE_BEATS.some(beat=>from<beat&&beat<=this.opening))this.sound.play('coin')
      if(this.opening>=TITLE_SECONDS+.08)this.skipOpening()
      return
    }
    const prev=this.age
    this.age+=dt
    const r=this.ride
    if(this.mode==='ready'){
      if(this.power<.9)this.fullDraw=false
      if(!this.fullDraw&&this.power>=.999){
        this.fullDraw=true;this.fullDrawAt=this.t
        this.sound.play('gem')
        if(this.d.haptic)platform.vibrate()
      }
    }
    if(this.payout){
      for(let i=0;i<3;i++){
        const beat=BANK_START+BANK_SPAN*i/2
        if(prev<beat&&this.age>=beat)this.sound.play(i===2&&this.payout.gems?'gem':'coin')
      }
      if(this.age>=BANK_START+BANK_SPAN+.24)this.payout=undefined
    }
    if(this.mode==='run'||this.mode==='outcome')this.pickups.tick(dt,this.chime)
    if(this.mode==='run'){
      r.step(dt,this.steer,this.flip)
      if(this.previous>0&&r.distance>this.previous&&this.passedAt<0){
        this.passedAt=this.raceTime
        if(r.phase==='run'&&r.length-r.s>12)this.sound.play('reward')
      }
      if(Math.abs(this.steer)>.5&&!r.airborne)this.sound.play('turn')
      for(const {kind,value,magnetic} of r.drainEvents()){
        if(kind==='coin'||kind==='gem'||kind==='chest'){
          this.pickups.add(kind,value,!!magnetic)
          if(kind==='chest')this.pop('雪箱  +1')
          continue
        }
        if(kind==='stop')continue
        this.sound.play(kind)
        if(kind==='land'||kind==='trick'||kind==='magnet'||kind==='revive')this.impulse[kind]=this.raceTime
        if(kind==='rocket'||kind==='boost'||kind==='revive')this.impulse.rocket=this.raceTime
        if(['crash','rocket','launch','finish','land'].includes(kind)&&this.d.haptic)platform.vibrate()
        if(kind==='trick'){this.airborneTricks=value;this.pop('空翻  × '+value)}
        if(kind==='magnet')this.pop('磁铁吸附')
        if(kind==='ramp'||kind==='jump'){this.jumps++;this.impulse.jump=this.raceTime;this.airborneTricks=0}
        if(kind==='land'){
          this.landedTricks=this.airborneTricks
          this.landStrength=Math.min(1.35,.46+value*.4+this.landedTricks*.32)
          if(this.landedTricks)this.pop('空翻 ×'+this.landedTricks+'  ·  稳稳落地')
          else if(value>.7)this.pop('腾空 '+value.toFixed(1)+' 秒')
        }
      }
      if(r.phase!=='run')this.setMode('outcome')
    }else if(this.mode==='outcome'){
      if(this.recordAge>=.32&&prev<.32){
        this.sound.play('trick')
        if(this.d.haptic)platform.vibrate()
      }
      if(this.age<(r.phase==='finish'?FINISH_SECONDS:STOP_SECONDS))return
      if(r.phase==='crash'&&!r.revived)this.setMode('rescue')
      else this.settle()
    }else if(this.mode==='result'){
      if(prev<.35&&this.age>=.35)this.sound.play('reward')
      if(prev<.65&&this.age>=.65&&r.gems)this.sound.play('gem')
      if(prev<.79&&this.age>=.79&&r.chests)this.sound.play('chest')
    }
  }
}
