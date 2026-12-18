import { animalReady } from './animals'
import { Game, HEROES, HERO_IDS } from './game'
import { bootPicture, type BootState } from './boot'
import { Meta } from './meta'
import { Ride, HALF_WIDTH, levelLength, METRES, RAMP_LENGTH } from './ride'
import { gearLevel, upgradePrice } from './progression'
import { SLED_NAMES } from './sled'
import logo from './assets/logo.webp'

type Setup = (g: Game) => void
type Card = { boot?:BootState, group:string, name:string, setup:Setup, number:string }
const monday = new Date(2026,11,14,12).getTime()
const day = 86400000
const sequence = (n:number) => Array.from({length:n},(_,i)=>i)
const courseMetres = (level:number) => Math.floor(levelLength(level)*METRES)

// A fixed local week keeps the calendar, cooldowns and expiring orders reproducible.
// Never dispatch Game.act, fire or update. Only the in-memory example economy changes.
function example(item:Card) {
  const g = new Game()
  g.preview=true
  g.meta = new Meta(undefined,monday)
  g.d = g.meta.data
  Object.assign(g.d,{coins:300,gems:30,doubles:1})
  g.home()
  g.t = 2.46
  item.setup(g)
  g.panelAge = g.age = 2
  if(g.mode==='run')g.age=g.ride.time
  if(g.mode==='outcome')g.age=g.ride.phase==='finish'?1.17:.46
  // The gallery renders a single frame. Sample messages after they have faded in.
  if(g.toastUntil>g.t)g.toastUntil-=.34
  if(g.noticeUntil>g.t)g.noticeUntil-=.34
  return g
}

function panel(g:Game,id:string,tab=0) {
  g.show(id)
  if (tab) g.meta.act('@'+id+':'+tab)
}

function tap(g:Game,id:string) {
  const row = g.meta.view(g.panel).rows.find(r=>r.id?.endsWith(':'+id))
  if (!row?.id || row.disabled) throw Error('不可用的图集样例 '+g.panel+' / '+id)
  const next = g.meta.act(row.id)
  if (next && next!=='back') g.show(next)
}

// Run the actual physics on the example's private Ride. The map determines
// which pickups are in reach, and only those contacts affect its counters.
function glide(r:Ride,s=Infinity,x=0) {
  for(let frame=0;frame<6000&&r.phase==='run'&&r.s<s;frame++){
    r.step(1/60,.56*(x-r.x)-.026*r.vx)
  }
}

function run(g:Game,s=16,level=1,power=1) {
  g.d.level=Math.max(level,g.d.level)
  g.ride = new Ride(level,g.d.upgrades,g.double)
  g.previous=g.target
  g.lastRun=g.d.lastDistance[level]||0
  g.d.tickets-=g.ticketCost
  if(g.double)g.d.doubles--
  g.double=false
  g.setMode('run')
  const r = g.ride
  r.launch(power,0)
  glide(r,s)
  return r
}

function jump(g:Game,level:number,shot:'ramp'|'air'|'flip'|'land') {
  g.d.upgrades=[12,12,0,0]
  const r=run(g,0,level)
  const ramp=r.items.find(i=>i.kind==='ramp')!
  glide(r,ramp.s-(shot==='ramp'?RAMP_LENGTH*.4:0),ramp.x)
  if(shot==='air'){
    r.step(.22)
    r.step(.22)
  }else if(shot==='flip')r.step(.22,0,1)
  else if(shot==='land'){
    while(r.airborne&&r.phase==='run')r.step(1/60)
    g.impulse.land=g.t-.1
    g.pop('腾空 '+r.airtime.toFixed(1)+' 秒')
  }
}

export function finalStretch(g:Game,shot:'chest'|'gate'|'finish') {
  g.d.upgrades=[30,30,0,4]
  const r=run(g,0)
  const coin=r.items.find(i=>i.kind==='coin'&&i.y===undefined)!
  const chest=r.items.find(i=>i.kind==='chest')!
  r.rocket()
  // Follow the first shoulder, skirt the obstacles and turn in for the chest.
  glide(r,coin.s+2,coin.x)
  glide(r,chest.s-43,Math.sign(coin.x)*(HALF_WIDTH-1.3))
  glide(r,shot==='chest'?chest.s+2:shot==='gate'?r.length-22:r.length,chest.x)
  if(shot==='chest')g.pop('雪箱  +'+r.chests)
}

function end(g:Game,phase:'crash'|'stop'|'finish',mode:'outcome'|'rescue'|'result',power=1) {
  if(phase==='crash'){
    g.d.upgrades=[20,20,0,0]
    const r=run(g,0)
    const obstacle=r.items.find(i=>i.kind==='rock'||i.kind==='tree')!
    glide(r,obstacle.s,obstacle.x)
  }else if(phase==='stop')run(g,Infinity,1,power)
  else finalStretch(g,'finish')
  g.setMode(mode)
  if (mode==='result') {
    g.newRecord=g.ride.distance>g.previous
    g.meta.record(g.summary())
  }
}

function straightRecord(rank:number) {
  const r=new Ride(1,[rank,rank])
  r.launch(1,0)
  glide(r)
  return r.distance
}

function equip(g:Game,ranks:number[],sled=0,coins=3680) {
  g.d.upgrades=ranks
  g.d.coins=coins
  g.d.sled=sled
  if(sled)g.d.sleds=[0,sled]
  g.home()
}

function catalogue() {
  const cards:Card[]=[]
  let group=''
  const add=(name:string,setup:Setup=()=>{})=>{
    cards.push({group,name,setup,number:String(cards.length+1).padStart(3,'0')})
  }
  const sheet=(name:string,id:string,tab=0,setup?:Setup)=>add(name,g=>{
    panel(g,id,tab)
    setup?.(g)
  })
  const demo=(g:Game,key:string,tab=0)=>{
    panel(g,'shop',tab)
    tap(g,key)
  }

  // All the blue-line shots share two real, reproducible first-course runs.
  const first=straightRecord(0),improved=straightRecord(2)
  const retry=(g:Game,best=first,last=first)=>{
    g.d.upgrades=[2,2,0,0]
    g.d.best[1]=best
    g.d.lastDistance[1]=last
  }
  const approach=(g:Game)=>{
    retry(g)
    run(g,first/METRES-10)
  }
  const pass=(g:Game)=>{
    retry(g)
    const r=run(g,first/METRES)
    r.step(.24)
    g.passedAt=g.t-.24
  }
  const improve=(g:Game)=>{
    retry(g)
    end(g,'stop','result')
  }
  const fallShort=(g:Game)=>{
    retry(g,improved,improved)
    end(g,'stop','result',.984)
  }

  group='大厅与出发'
  add('初次抵达',g=>{g.d.coins=g.d.gems=g.d.doubles=0})
  add('老玩家回到雪湾',g=>{
    Object.assign(g.d,{level:7,coins:3680,gems:540,runs:13,tickets:6,hero:1,heroes:[0,1],reminders:false})
    g.d.best[7]=1275
    g.d.lastDistance[7]=1123
    equip(g,[13,10,8,3],2)
  })
  sheet('雪道选择 · 初次解锁','routes')
  sheet('雪道选择 · 中间页','routes',0,g=>{
    g.d.level=9
    g.stage=3
    g.d.best={4:courseMetres(4),5:courseMetres(5),6:courseMetres(6)}
  })
  sheet('雪道选择 · 最后一页','routes',0,g=>{g.d.level=8;g.stage=6;g.d.best={7:courseMetres(7),8:119}})
  add('起点 · 免费出发',g=>g.ready())
  add('拉弓 · 调整方向',g=>{g.ready();g.aim=-.64;g.power=.62})
  add('满蓄力 · 两张雪票与双火箭',g=>{g.d.upgrades[3]=1;g.double=true;g.stake=3;g.ready();g.power=1})
  add('蓄力不足 · 发射取消',g=>{g.ready();g.say('再向下拉一点，松开发射')})
  add('零张雪票 · 仍可免费出发',g=>{g.d.tickets=0;g.meta.refresh(monday+320000);g.ready()})
  add('三倍收益 · 雪票不足',g=>{g.d.tickets=1;g.stake=3;g.ready()})

  group='滑行与特技'
  add('滑行 · 晴雪湾',g=>run(g,14))
  add('转向 · 薄荷林',g=>{const r=run(g,19,2);g.steer=-.72;r.step(.23,g.steer)})
  add('冲上跳台 · 落日岬',g=>jump(g,3,'ramp'))
  add('腾空 · 星灯港',g=>jump(g,4,'air'))
  add('空翻 · 空中转体',g=>jump(g,1,'flip'))
  add('落地 · 滞空奖励',g=>jump(g,1,'land'))
  add('磁铁吸附 · 第二站',g=>{
    g.d.upgrades=[12,12,0,0]
    const r=run(g,0,2)
    const magnet=r.items.find(i=>i.kind==='magnet')!
    glide(r,magnet.s+1,magnet.x)
    g.pop('磁铁吸附')
  })
  add('双火箭 · 第一次助推',g=>{
    g.d.upgrades=[5,5,0,1]
    g.double=true
    run(g,73)
    g.ride.rocket()
    g.impulse.rocket=g.t-.24
  })
  add('火箭已用完',g=>{
    g.d.upgrades=[5,5,0,1]
    const r=run(g,16)
    r.rocket()
    glide(r,104)
    g.say('火箭已用完')
  })
  add('雪道宝箱',g=>finalStretch(g,'chest'))
  add('个人纪录旗 · 蓝线',approach)
  add('冲刺 · 终点门',g=>finalStretch(g,'gate'))
  add('暂停',g=>{run(g);g.show('pause')})
  add('暂停 · 局内设置',g=>{run(g);g.show('pause');g.show('settings')})
  add('离开雪道 · 确认',g=>{run(g);g.show('pause');g.show('quit')})

  group='救援与结算'
  add('碰撞摔倒',g=>end(g,'crash','outcome'))
  add('减速滑停',g=>end(g,'stop','outcome'))
  add('越过终点',g=>end(g,'finish','outcome'))
  add('碰撞 · 等待救援',g=>end(g,'crash','rescue'))
  add('碰撞 · 免广告救援',g=>{end(g,'crash','rescue');g.d.noAds=true})
  add('救援 · 确认领取',g=>{end(g,'crash','rescue');g.requested='revive';g.show('ad')})
  add('原地救援 · 保护期',g=>{end(g,'crash','rescue');g.ride.revive();g.setMode('run')})
  add('结算 · 碰撞未完成',g=>{g.d.best[1]=1150;end(g,'crash','result')})
  add('滑停 · 刷新个人纪录',improve)
  add('结算 · 首次通关',g=>end(g,'finish','result'))
  add('结算 · 重玩已通关雪道',g=>{g.d.level=6;g.d.best[1]=courseMetres(1);end(g,'finish','result')})
  add('三倍金币 · 确认领取',g=>{end(g,'finish','result');g.requested='triple';g.show('ad')})
  add('三倍金币 · 已到账',g=>{g.bonus=3;end(g,'finish','result');g.say('额外金币  +'+g.summary().coins/3*2)})

  group='角色'
  HEROES.forEach((name,i)=>add(name+' · '+(i===0?'使用中':i===1?'已拥有':i===2?'免费解锁':'金币解锁'),g=>{
    g.setMode('garage')
    g.d.level=7
    g.d.coins=2200
    g.d.heroes=[0,1]
    g.index=i
  }))
  add('角色 · 侧面预览',g=>{g.setMode('garage');g.yaw=1.93})
  add('角色 · 背面预览',g=>{g.setMode('garage');g.yaw=3.75})
  add('解锁 · 余额不足',g=>{g.setMode('garage');g.index=4;g.show('funds')})

  group='雪橇与升级'
  SLED_NAMES.forEach((name,i)=>add(name+' · '+(i===0?'使用中':i===1?'已拥有':i===2?'免费解锁':'金币解锁'),g=>{
    g.setMode('garage')
    g.d.level=7
    g.d.coins=1840
    g.d.sleds=[0,1]
    g.index=i
    g.outfit=1
    g.yaw=1.54
  }))
  sheet('雪具工坊 · 初始','upgrades')
  add('雪具工坊 · 升级中',g=>{equip(g,[7,12,5,4],0,1080);panel(g,'upgrades')})
  add('雪具工坊 · 火箭满级',g=>{equip(g,[21,25,20,10],7,18750);panel(g,'upgrades')})
  sheet('升级 · 金币不足','short',0,g=>{g.d.coins=15;g.d.upgrades[0]=3})
  sheet('升级 · 晶石不足','funds',0,g=>{g.d.coins=g.d.gems=0})
  sheet('免费升级 · 确认领取','ad',0,g=>g.requested='rankUp')
  add('工坊进阶 · 雪橇 Lv.6',g=>{equip(g,[4,5,3,1]);panel(g,'upgrades');g.stage=1;panel(g,'rank')})

  group='任务与奖章'
  const progress = {runs:6,wins:4,distance:1024,tricks:4,coins:859,tickets:9,airtime:10}
  sheet('今日任务 · 未达成','tasks')
  sheet('今日任务 · 进行中','tasks',0,g=>Object.assign(g.d.today,{runs:1,distance:83,coins:41,airtime:.6}))
  sheet('今日任务 · 可领取','tasks',0,g=>Object.assign(g.d.today,progress))
  sheet('今日任务 · 雪箱可领','tasks',0,g=>{Object.assign(g.d.today,progress);g.d.dailyClaims=[0,1,2]})
  sheet('今日任务 · 全部已领','tasks',0,g=>{Object.assign(g.d.today,progress);g.d.dailyClaims=sequence(4)})
  sheet('周任务 · 进行中','tasks',1,g=>Object.assign(g.d.weekly,{runs:1,distance:91}))
  sheet('周任务 · 尚未开放','tasks',1,g=>tap(g,'next'))
  sheet('周任务 · 已领与可领','tasks',1,g=>{
    g.meta.refresh(monday+3*day)
    Object.assign(g.d.weekly,progress)
    tap(g,'prev')
    g.d.weeklyClaims=[4]
  })
  sheet('周任务 · 周日全部领取','tasks',1,g=>{
    g.meta.refresh(monday+6*day)
    Object.assign(g.d.weekly,progress)
    g.d.weeklyClaims=sequence(14)
  })
  sheet('奖章 · 未达成','tasks',2)
  sheet('奖章 · 里程奖励','tasks',2,g=>{
    g.meta.refresh(monday+4*day)
    g.d.weeklyClaims=sequence(6)
    g.d.medalClaims=[0]
  })
  sheet('奖章 · 收集完成','tasks',2,g=>{
    g.meta.refresh(monday+6*day)
    g.d.weeklyClaims=sequence(14)
    g.d.medalClaims=sequence(4)
  })

  group='签到与回归'
  sheet('签到 · 第一天','daily')
  sheet('签到 · 今日已领','daily',0,g=>tap(g,'stamp'+g.d.day))
  sheet('签到 · 第七天','daily',0,g=>g.d.signs=6)
  sheet('累计签到 · 里程奖励','daily',1,g=>{g.d.signs=8;g.d.milestones=[0]})
  sheet('累计签到 · 已领完','daily',1,g=>{g.d.signs=21;g.d.milestones=sequence(4)})
  sheet('回归礼 · 未开启','daily',2)
  sheet('回归礼 · 首日','daily',2,g=>g.meta.refresh(monday+3*day))
  sheet('回归礼 · 次日可补领','daily',2,g=>{g.meta.refresh(monday+3*day);g.meta.refresh(monday+4*day)})
  sheet('回归礼 · 三日已领完','daily',2,g=>{g.d.returnDay=g.d.day-2;g.d.returnClaims=sequence(3)})
  sheet('回归礼 · 已到期','daily',2,g=>g.d.returnDay=g.d.day-3)

  group='雪箱码头'
  sheet('雪道宝箱 · 暂无','boxes')
  sheet('雪箱 · 可开启','boxes',0,g=>g.d.chests=2)
  sheet('码头补给 · 冷却中','boxes',0,g=>g.d.chestAt=monday+3820000)
  sheet('加赠雪箱 · 机会用完','boxes',0,g=>g.d.adChests=2)
  sheet('加赠雪箱 · 广告确认','boxes',0,g=>tap(g,'promo'))
  ;['晶石','雪票','双火箭'].forEach((gift,i)=>sheet('开箱奖励 · '+gift,'boxes',0,g=>{
    g.d.chests=1
    g.d.opened=i
    tap(g,'slope')
  }))

  group='雪季与礼历'
  sheet('雪季 · 首局前','events')
  sheet('雪季 · 基础奖励','events',0,g=>{g.d.season=8;g.d.freeClaims=[0]})
  sheet('雪季 · 进阶奖励','events',0,g=>{g.d.season=17;g.d.freeClaims=[0,1];g.d.premium=true;g.d.paidClaims=[0]})
  sheet('雪季 · 满级已领','events',0,g=>{g.d.season=20;g.d.freeClaims=sequence(4)})
  sheet('通行证 · 进阶未开启','seasonGuide')
  sheet('通行证 · 进阶购买','seasonGuide',0,g=>tap(g,'premium'))
  sheet('通行证 · 全领与跨周补领','seasonGuide',0,g=>{g.d.premium=true;g.d.season=12;g.d.unclaimed=2})
  sheet('通行证 · 全部到账','seasonGuide',0,g=>{g.d.season=12;tap(g,'all')})
  sheet('礼历 · 当日可领','events',1)
  sheet('礼历 · 已领与补领','events',1,g=>{g.d.calendarStart-=4;g.d.calendarClaims=[1,2,3,5]})
  sheet('礼历 · 补领确认','events',1,g=>{g.d.calendarStart-=4;tap(g,'gift4')})
  sheet('礼历 · 后续预览','events',1,g=>tap(g,'next'))
  sheet('礼历 · 第二十五天大奖','events',1,g=>{g.d.calendarStart-=24;g.d.calendarClaims=sequence(24).map(i=>i+1)})
  sheet('礼历 · 本轮领完','events',1,g=>{g.d.calendarStart-=24;g.d.calendarClaims=sequence(25).map(i=>i+1)})

  group='储蓄罐'
  sheet('储蓄 · 积攒中','events',2,g=>g.d.bank=135)
  sheet('储蓄 · 满罐','events',2,g=>g.d.bank=300)
  sheet('储蓄 · 晶石不足','events',2,g=>{g.d.bank=300;g.d.gems=0;tap(g,'cash')})
  sheet('储蓄 · 开罐并扩容','events',2,g=>{g.d.bank=300;tap(g,'cash')})
  sheet('储蓄 · 最大容量','events',2,g=>{g.d.bankLevel=7;g.d.bank=1000})
  sheet('储蓄说明','bankGuide')

  group='商店与特权'
  sheet('补给 · 雪票已满','shop')
  sheet('补给 · 雪票恢复中','shop',0,g=>{g.d.tickets=3;g.meta.refresh(monday+180000)})
  sheet('补给 · 兑换成功','shop',0,g=>tap(g,'金币袋'))
  sheet('补给 · 晶石不足','shop',0,g=>{g.d.gems=1;tap(g,'金币袋')})
  sheet('补给 · 免费次数用完','shop',0,g=>g.d.adTickets=3)
  sheet('礼包 · 初航礼盒','shop',1)
  sheet('礼包 · 雪坡救援开放','shop',1,g=>{g.d.starter=true;g.d.failures=2})
  sheet('连环礼包 · 免费','chain')
  sheet('连环礼包 · 加购','chain',0,g=>g.d.chain=1)
  sheet('连环礼包 · 已领完','chain',0,g=>g.d.chain=5)
  sheet('节日集市 · 回购未开放','specials')
  sheet('节日集市 · 回购加赠','specials',0,g=>g.d.deals=[1,2])
  sheet('节日集市 · 全部已领','specials',0,g=>{g.d.deals=sequence(4);g.d.comebackDeal=true})
  sheet('特权 · 未启用','shop',2)
  sheet('特权 · 恢复本机权益','shop',2,g=>{
    g.d.noAds=g.d.autoTriple=g.d.premium=true
    tap(g,'sync')
  })
  sheet('免广告 · 直接领取','shop',0,g=>g.d.noAds=true)

  group='模拟订单'
  for (const [label,key] of [['购买','gem'],['广告','ad']]) {
    add(label+' · 待确认',g=>demo(g,key))
    add(label+' · 成功',g=>{demo(g,key);tap(g,'confirm')})
    add(label+' · 失败可重试',g=>{demo(g,key);g.meta.failOrder()})
    add(label+' · 已取消',g=>{demo(g,key);tap(g,'cancel')})
    add(label+' · 跨日过期',g=>{demo(g,key);g.meta.refresh(monday+day);tap(g,'confirm')})
  }
  sheet('没有待处理订单','demo')

  group='设置与帮助'
  sheet('声音与操作偏好','settings')
  sheet('静音与省电模式','settings',0,g=>Object.assign(g.d,{music:false,sound:false,haptic:false,saver:true,reminders:false}))
  sheet('帮助 · 雪道手册','settings',1)
  sheet('关于 · 本机权益','settings',2)
  sheet('隐私与条款','privacy')
  sheet('评分 · 未选择','rating')
  sheet('评分 · 已选择','rating',0,g=>tap(g,'star5'))
  add('本机存档失败提示',g=>g.say('未能保存，进度仅在本次有效'))
  group='启动与恢复'
  add('准备雪橇 · 标题入场',g=>g.opening=.56)
  add('准备雪橇 · 雪湾集合',g=>g.opening=1.03)
  for(const [name,boot] of [['加载失败与重试','error'],['图形中断与恢复','lost']] as const){
    add(name)
    cards[cards.length-1].boot=boot
  }
  group='企鹅动作'
  const pose=(yaw:number,wave:boolean)=> (g:Game)=>{
    g.setMode('garage')
    g.t=Math.PI*.75
    g.yaw=.594+yaw
    if(wave)g.waveTime=g.t-.65
  }
  add('企鹅 · 自然垂翅',pose(0,false))
  add('企鹅 · 挥手正面',pose(0,true))
  add('企鹅 · 抬翅侧面',pose(-1.07,true))
  add('企鹅 · 展翅背面',pose(Math.PI,true))

  // Append new states so existing review numbers stay stable across releases.
  group='大厅与出发'
  add('双倍收益 · 一张雪票',g=>{g.d.upgrades[3]=1;g.stake=2;g.ready()})
  add('三倍收益 · 两张雪票与双火箭',g=>{
    g.d.upgrades[3]=2
    g.double=true
    g.stake=3
    g.ready()
  })
  add('双火箭耗尽 · 前往补给',g=>{g.d.upgrades[3]=1;g.d.doubles=0;g.ready()})
  group='滑行与特技'
  add('越过个人纪录旗',pass)
  group='救援与结算'
  add('滑停 · 未刷新纪录',fallShort)

  group='装备进阶'
  add('换装前 · 三项 Lv.5',g=>equip(g,[4,4,4,0]))
  add('换装后 · 三项 Lv.6',g=>equip(g,[5,5,5,0]))
  add('余额不足 · 仅收益升级变灰',g=>equip(g,[5,5,5,1],0,upgradePrice(0,5)))
  add('余额不足 · 三项升级变灰',g=>{equip(g,[5,5,5,1],0,0);g.d.gems=0})
  // The replacement part is visible after the swap. Sample the rocket earlier
  // in its camera orbit to show the exhaust while the nozzle is still in view.
  const showcase=(name:string,slot:number,ranks:number[],sled=0)=>{
    add(name+' · Lv.'+gearLevel(slot,ranks[slot]),g=>{
      equip(g,ranks,sled)
      g.showcase=slot
      g.showAge=slot===3?1.29:1.43
    })
  }
  showcase('弹弓换装',0,[5,4,4,0])
  showcase('雪橇换装',1,[5,5,4,0])
  showcase('收益提升',2,[5,5,5,0])
  showcase('火箭解锁',3,[5,5,5,1])
  showcase(SLED_NAMES[1],1,[5,5,5,1],1)
  showcase(SLED_NAMES[3],1,[10,10,10,2],3)
  showcase(SLED_NAMES[6],1,[15,15,15,3],6)
  showcase(SLED_NAMES[7],1,[20,20,20,4],7)
  showcase('高阶弹弓',0,[20,20,20,4],7)
  showcase('火箭满级',3,[20,20,20,10],7)
  add('火箭满级 · 大厅',g=>equip(g,[25,25,25,10],7,24680))
  add('火箭满级 · 雪道助推',g=>{
    equip(g,[25,25,25,10],7)
    run(g,90)
    g.ride.rocket()
    g.impulse.rocket=g.t-.24
  })

  group='纪录蓝线'
  add('首次滑停 · 留下蓝线',g=>end(g,'stop','result'))
  add('再次出发 · 接近蓝线',approach)
  add('滑行中 · 越过蓝线',pass)
  add('刷新纪录 · 蓝线前移',improve)
  add('未刷新 · 保留历史落点',fallShort)
  add('追平纪录 · 蓝线不变',g=>{
    retry(g,improved)
    end(g,'stop','result')
  })
  return cards
}

const style = `
html,body{height:auto;overflow:auto;background:#eff6ff;display:block}
body{color:#122d51;font:600 15px/1.45 Latin,Round,system-ui,sans-serif}
#boot,#game{display:none!important}
html,body,#atlas,#atlas *,#viewer,#viewer *{touch-action:auto}
#atlas button,#viewer button,#atlas input{font:inherit;color:inherit;border:0;cursor:pointer}
#atlas input{user-select:text;-webkit-user-select:text;cursor:text;background:transparent;min-width:0;width:100%;outline:none;font-size:16px}
#atlas :focus-visible,#viewer :focus-visible{outline:3px solid #1b8fec;outline-offset:4px}
#atlas input:focus-visible{outline:none}
#atlas{min-height:100vh;background:linear-gradient(#cce8ff,#eff6ff 490px);padding:0 max(20px,env(safe-area-inset-left)) 48px}
#atlas .wrap{max-width:1480px;margin:auto}
#atlas header{display:flex;align-items:center;gap:18px;padding:calc(18px + env(safe-area-inset-top)) 0 18px}
#atlas header img{width:112px;display:block}
#atlas h1{font-size:24px;line-height:1.25;letter-spacing:.025em;white-space:nowrap}
#atlas .search{display:flex;align-items:center;gap:9px;margin-left:auto;background:#ffffffdd;border-radius:23px;padding:10px 15px;width:min(31vw,365px)}
.search:focus-within{box-shadow:0 0 0 3px #3690e8}
#atlas input::placeholder{color:#577392}
#atlas #play{background:#ffca41;box-shadow:0 3px 0 #ec9514;border-radius:22px;font-size:15px;padding:10px 22px;white-space:nowrap}
#atlas .layout{display:grid;grid-template-columns:180px 1fr;gap:32px}
#atlas nav{display:flex;flex-direction:column;align-self:start;position:sticky;top:14px;max-height:calc(100vh - 28px);overflow:auto;gap:4px}
#atlas nav button{display:flex;align-items:center;justify-content:space-between;background:transparent;text-align:left;border-radius:14px;padding:11px 14px;gap:8px;white-space:nowrap}
#atlas nav button:hover{background:#ffffff99}
#atlas nav button[aria-pressed=true]{background:#14365c;color:white}
#atlas nav small{font-size:14px;font-variant-numeric:tabular-nums;opacity:.76}
#atlas h2{font-size:24px}
#atlas .heading{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin:4px 0 17px}
#atlas p{color:#496783;font-size:14px;font-weight:500}
#atlas .cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px 16px}
#atlas .card{display:block;min-width:0;padding:7px;border-radius:22px;background:#fff;box-shadow:0 5px 12px #2858880c;transition:transform .17s ease,box-shadow .17s ease}
#atlas .card:hover{transform:translateY(-3px);box-shadow:0 8px 16px #24598422}
#atlas .shot{display:flex;align-items:center;justify-content:center;border-radius:16px;overflow:hidden;aspect-ratio:var(--ratio);background:linear-gradient(#aad7ff,#fff);font-size:13px;color:#5980a7}
#atlas .shot img{width:100%;height:100%;display:block;object-fit:contain}
#atlas .caption{display:flex;align-items:flex-start;gap:10px;padding:12px 8px 7px;line-height:1.4;text-align:left;min-height:46px}
#atlas .caption small{color:#597899;font-size:14px;letter-spacing:.04em}
#atlas .caption b{font-size:14px;font-weight:700}
#atlas .caption em{display:block;color:#597899;font-size:12px;font-weight:500;font-style:normal}
#atlas footer{margin-top:24px;color:#526e8a;font-size:13px;max-width:64em}
#viewer{position:fixed;inset:0;margin:auto;border:0;background:#f5faff;color:#123054;padding:10px;border-radius:22px;max-width:95vw;width:fit-content;max-height:96vh;max-height:96dvh}
#viewer::backdrop{background:#061c38cd;backdrop-filter:blur(5px)}
#viewer .slide{cursor:zoom-in;overflow:auto;display:block;border-radius:14px;max-width:min(86vw,710px);max-height:calc(92vh - 64px);max-height:calc(92dvh - 64px);background:#cee8ff}
#viewer .slide img{display:block;margin:auto;width:auto;height:calc(92vh - 64px);height:calc(92dvh - 64px);max-width:86vw;object-fit:contain}
#viewer .zoom{cursor:zoom-out}
#viewer .zoom img{height:calc(184vh - 128px);height:calc(184dvh - 128px);max-width:none}
#viewer .controls{display:flex;align-items:center;justify-content:space-between;gap:5px;margin-bottom:8px}
#viewer button{font-family:Arial,sans-serif;font-size:25px;font-weight:bold;line-height:1;width:38px;height:38px;background:#e2effe;border-radius:50%;flex-shrink:0}
#viewer #close{background:#ffe4d6;color:#c23817}
#viewer .controls b{padding:0 5px;font-size:14px;line-height:1.25;max-width:42vw}
body:has(#viewer[open]){overflow:hidden}
@media(max-width:1250px){#atlas .cards{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:940px){
 #atlas .layout{display:block}
 #atlas nav{flex-direction:row;top:0;max-height:none;padding:8px 0;background:#ddecff;z-index:2;border-radius:16px;scrollbar-width:thin}
 #atlas nav button{padding:7px 12px}
 #atlas .heading{margin:14px 0}
}
@media(max-width:680px){
 #atlas{padding:0 12px 30px}
 #atlas header{flex-wrap:wrap;gap:10px;padding-bottom:12px}
 #atlas header img{width:78px}
 #atlas h1,#atlas h2{font-size:19px}
 #atlas #play{margin-left:auto;padding:8px 14px;font-size:14px}
 #atlas .search{order:3;width:100%;padding:8px 14px}
 #atlas .cards{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
 #atlas .card{padding:5px;border-radius:16px}
 #atlas .shot{border-radius:12px}
 #atlas .caption{gap:4px;padding:8px 2px 4px;min-height:48px}
 #atlas .caption small{font-size:12px}
 #atlas .caption b,#atlas p{font-size:13px}
}
`
const markup = `
  <div class="wrap">
    <header>
      <img alt="雪湾飞行队">
      <h1>界面图集</h1>
      <label class="search">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#466384" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <circle cx="8" cy="8" r="6"/><path d="M13 13L18 18"/>
        </svg>
        <input type="search" aria-label="搜索全部界面" placeholder="搜索页面、状态或编号" autocomplete="off">
      </label>
      <button id="play">进入游戏</button>
    </header>
    <div class="layout">
      <nav aria-label="界面分组"></nav>
      <section>
        <div class="heading"><h2></h2><p aria-live="polite"></p></div>
        <div class="cards"></div>
        <footer>画面由本机游戏实时绘制，使用独立的示例进度。购买、广告与奖励均为本地模拟。图集展示已实现的界面和关键状态，未收录系统弹窗、外部服务页面或每一帧过渡动效。</footer>
      </section>
    </div>
  </div>
  <dialog id="viewer" aria-labelledby="shot-name">
    <div class="controls">
      <button id="prev" aria-label="上一张">‹</button>
      <b id="shot-name"></b>
      <button id="next" aria-label="下一张">›</button>
      <button id="close" aria-label="关闭" autofocus>×</button>
    </div>
    <div class="slide" tabindex="0" role="button" aria-label="放大或还原画面"><img alt=""></div>
  </dialog>
`

export async function gallery(paint:(g:Game)=>HTMLCanvasElement):Promise<void> {
  const cards = catalogue()
  const groups = [...new Set(cards.map(c=>c.group))]
  const css = document.createElement('style')
  css.textContent=style
  document.head.appendChild(css)
  const root = document.createElement('main')
  const source = document.querySelector<HTMLCanvasElement>('#game')!
  root.id='atlas'
  root.style.setProperty('--ratio',source.width<source.height ? String(source.width/source.height) : '9/16')
  root.innerHTML=markup
  document.body.appendChild(root)
  const el = <K extends HTMLElement=HTMLElement>(query:string)=>root.querySelector<K>(query)!
  el<HTMLImageElement>('header img').src=logo
  const nav=el('nav'), list=el('.cards'), search=el<HTMLInputElement>('input')
  const viewer=el<HTMLDialogElement>('dialog')
  const slide=el('.slide'), preview=el<HTMLImageElement>('.slide img')
  const scratch=document.createElement('canvas')
  const ctx=scratch.getContext('2d')!
  const links:Record<string,string>={
    '#design/penguin':'企鹅动作','#design/start':'启动与恢复','#design/finish':'救援与结算',
    '#design/ride':'滑行与特技','#design/gear':'装备进阶','#design/record':'纪录蓝线',
  }
  let active=links[location.hash]||groups[0], selected=0, visible:Card[]=[]
  const warmed=new Set<number>()
  const nextFrame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
  const fontReady=Promise.all([document.fonts.load('700 18px Round','雪湾'),document.fonts.load('700 18px Latin','123')])
    .catch(()=>undefined)

  // The WebGL context may discard its buffer at the next frame. Copy the
  // result immediately; never retain a reference to it as a preview image.
  async function capture(item:Card,large:boolean) {
    await fontReady
    const g=example(item)
    if(!item.boot&&!warmed.has(g.hero)){
      await animalReady(HERO_IDS[g.hero])
      warmed.add(g.hero)
    }
    await nextFrame()
    const src=item.boot?bootPicture(item.boot,.66):paint(g)
    scratch.width=Math.min(src.width,large?1440:480)
    scratch.height=Math.max(1,Math.round(src.height*scratch.width/src.width))
    ctx.drawImage(src,0,0,scratch.width,scratch.height)
    return scratch.toDataURL('image/jpeg',large?.97:.92)
  }

  let generation=0
  async function enlarge(index:number) {
    if (!visible.length) return
    const request=++generation
    selected=(index+visible.length)%visible.length
    const item=visible[selected]
    el('#shot-name').textContent=item.number+'  '+item.name
    slide.classList.remove('zoom')
    slide.scrollTo(0,0)
    const thumb=list.children[selected]?.querySelector('img')
    if (thumb) preview.src=thumb.src
    else preview.removeAttribute('src')
    preview.alt=item.name
    if (!viewer.open) viewer.showModal()
    try {
      const url=await capture(item,true)
      if (viewer.open && request===generation) preview.src=url
    } catch {
      if (request===generation) preview.alt='本页绘制失败，请关闭后重试'
    }
  }
  el('#prev').onclick=()=>void enlarge(selected-1)
  el('#next').onclick=()=>void enlarge(selected+1)
  el('#close').onclick=()=>viewer.close()
  viewer.onclose=()=>{generation++;preview.removeAttribute('src');void fill()}
  viewer.onclick=e=>{if(e.target===viewer)viewer.close()}
  viewer.onkeydown=e=>{
    if (e.key==='ArrowRight' || e.key==='ArrowLeft') {
      e.preventDefault()
      void enlarge(selected+(e.key==='ArrowRight'?1:-1))
    }
  }
  slide.onclick=()=>{
    const zoom=slide.classList.toggle('zoom')
    slide.scrollTo(zoom?(slide.scrollWidth-slide.clientWidth)*.5:0,zoom?(slide.scrollHeight-slide.clientHeight)*.5:0)
  }
  slide.onkeydown=e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();slide.click()}
  }

  // One card per frame, only in or near the viewport. Changing groups
  // cancels obsolete work and releases the corresponding images.
  const jobs=new Map<HTMLElement,Card>()
  const pending=new Set<HTMLElement>()
  let busy=false
  const observer=typeof IntersectionObserver==='undefined'?undefined:new IntersectionObserver(entries=>{
    for (const entry of entries) {
      const target=entry.target as HTMLElement
      if(entry.isIntersecting && jobs.has(target)) pending.add(target)
      else pending.delete(target)
    }
    void fill()
  },{rootMargin:'160px'})
  async function fill() {
    if(busy || viewer.open) return
    busy=true
    try {
      while(pending.size && !viewer.open) {
        const box=pending.values().next().value!
        pending.delete(box)
        const item=jobs.get(box)
        if(!item) continue
        jobs.delete(box)
        observer?.unobserve(box)
        try {
          const url=await capture(item,false)
          if(!box.isConnected) continue
          const img=new Image()
          img.src=url
          img.alt=item.name
          img.decoding='async'
          box.replaceChildren(img)
        } catch {
          box.textContent='绘制失败，点击重试'
        }
      }
    } finally {busy=false}
  }

  const tabs:HTMLButtonElement[]=[]
  function display() {
    const word=search.value.trim().toLowerCase()
    visible=cards.filter(item=>word
      ? (item.group+' '+item.name+' '+item.number).toLowerCase().includes(word)
      : item.group===active)
    for (const [i,button] of tabs.entries()) button.setAttribute('aria-pressed',String(!word && groups[i]===active))
    el('h2').textContent=word?'搜索结果':active
    el('.heading p').textContent=visible.length
      ? visible.length+' 张  /  共 '+cards.length+' 张  ·  点击放大'
      : '没有找到匹配的界面，试试“救援”或“签到”'
    observer?.disconnect()
    pending.clear()
    jobs.clear()
    list.replaceChildren()
    visible.forEach((item,i)=>{
      const card=document.createElement('button')
      card.className='card'
      card.setAttribute('aria-label','查看 '+item.name)
      card.innerHTML='<span class="shot">绘制中…</span><span class="caption"><small>'+item.number+'</small><b></b></span>'
      const label=card.querySelector('b')!
      label.textContent=item.name
      if(word){
        const group=document.createElement('em')
        group.textContent=item.group
        label.appendChild(group)
      }
      card.onclick=()=>void enlarge(i)
      list.appendChild(card)
      const box=card.querySelector<HTMLElement>('.shot')!
      jobs.set(box,item)
      if (observer) observer.observe(box)
      else pending.add(box)
    })
    window.scrollTo(0,0)
    void fill()
  }
  for (const name of groups) {
    const tab=document.createElement('button')
    const count=document.createElement('small')
    count.textContent=String(cards.filter(c=>c.group===name).length)
    tab.textContent=name
    tab.appendChild(count)
    tab.onclick=()=>{
      active=name
      search.value=''
      display()
      tab.scrollIntoView({block:'nearest',inline:'nearest'})
    }
    tabs.push(tab)
    nav.appendChild(tab)
  }
  search.oninput=display
  el('#play').onclick=()=>{
    location.hash=''
    location.reload()
  }
  display()
}
