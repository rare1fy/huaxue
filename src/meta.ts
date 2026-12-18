import { Economy, MAX_TICKETS, seasonGifts, thresholds, type Counters, type Gift } from './metaEconomy';
export { MAX_TICKETS };
export type { Save, Summary } from './metaEconomy';

export type Row = {
  icon: string; title: string; desc?: string; button?: string; id?: string;
  disabled?: boolean; progress?: number; hot?: boolean; video?: boolean;
};
export type Sheet = {
  title: string; sub?: string;
  tabs?: { label: string; id: string; active: boolean }[];
  rows: Row[]; note?: string;
};

type Action = () => string | void;
type Item = Row & { tap?: Action; demo?: '购买' | '广告' };
type Page = Omit<Sheet,'rows'> & { rows: Item[] };
type Target = [keyof Counters, number];
type Order = { key: string; day: number; row: Item; status: 'ready'|'paid'|'failed'|'cancelled'|'expired' };

const sections: Record<string, string[]> = {
  tasks: ['今日', '本周', '奖章'], daily: ['签到', '里程', '回归'],
  events: ['雪季', '礼历', '储蓄'], shop: ['补给', '礼包', '特权'],
  settings: ['偏好','帮助','关于'],
};
const weekdays = ['一','二','三','四','五','六','日'];
const weeklyTargets: [Target, Target][] = [
  [['runs', 1], ['distance', 150]], [['coins', 120], ['airtime', 2]],
  [['tickets', 3], ['tricks', 1]], [['runs', 4], ['wins', 1]],
  [['airtime', 6], ['distance', 700]], [['tricks', 3], ['coins', 500]],
  [['tickets', 8], ['wins', 3]],
];
const goalNames: Record<keyof Counters, [string, string]> = {
  runs: ['flag','雪道出发'], distance: ['board','滑行米数'], coins: ['coin','滑行收入累计'],
  airtime: ['snow','腾空秒数'], tricks: ['star','空中特技'], wins: ['cup','抵达终点'],
  tickets: ['ticket','使用雪票'], upgrades: ['rocket','升级装备'],
};
const stamps: Gift[] = [
  { coins: 80 }, { tickets: 2 }, { gems: 4 }, { coins: 160 },
  { doubles: 1 }, { chests: 1 }, { gems: 12 },
];
const giftIcons = { coins:'coin', gems:'gem', chests:'box', tickets:'ticket', doubles:'rocket' };
const giftNames = { coins:'金币', gems:'晶石', chests:'雪箱', tickets:'雪票', doubles:'双火箭' };
const summary = (g: Gift) => (Object.keys(g) as (keyof Gift)[]).map(k => giftNames[k] + '×' + g[k]).join('  ');
const giftIcon = (g: Gift) => giftIcons[Object.keys(g)[0] as keyof Gift];
const ratio = (now: number, total: number) => Math.max(0, Math.min(1, now / total));
const action = (icon:string, title:string, desc:string, button:string, id:string, tap?:Action): Item =>
  ({ icon, title, desc, button, id, tap });
function reward(id:string, title:string, gift:Gift, done:boolean, ready:boolean, tap:Action): Item {
  return {
    ...action(done ? 'check' : giftIcon(gift), title, summary(gift), done ? '已领' : ready ? '领取' : '未达成', id, tap),
    hot: ready && !done, disabled: done || !ready,
  };
}
function timer(ms: number) {
  const n = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map(v => String(v).padStart(2,'0')).join(':');
}

export class Meta extends Economy {
  private tabs: Record<string,number> = {};
  private order?: Order;
  private weekFocus?: number;
  private calendarFocus?: number;
  private message = '';
  private until = 0;
  private prize?: Gift;

  private notify(text: string) {
    this.message = text;
    this.until = this.now + 2300;
  }

  private receive(gift: Gift) {
    this.grant(gift);
    this.notify('已获得  ' + summary(gift));
  }

  private take(list: number[], index: number, gift: Gift) {
    if (list.includes(index)) return;
    list.push(index);
    this.receive(gift);
  }

  private switchTab(page:string, i:number) {
    if (!sections[page]?.[i]) return;
    this.tabs[page] = i;
    this.weekFocus = this.calendarFocus = undefined;
    this.until = 0;
  }

  // Rebuild a row at activation time. Stale taps and delayed confirmations
  // must pass the same checks as a freshly opened sheet.
  private find(key:string): Item | undefined {
    const [page, tab, id] = key.slice(1).split(':');
    if ((this.tabs[page] || 0) !== Number(tab)) return;
    const row = this.build(page, Number(tab)).rows.find(row => row.id === id);
    if (row && !row.disabled) return row;
  }

  act(id:string): string | void {
    if (!id) return;
    if (id.startsWith('@')) {
      const [page, index] = id.slice(1).split(':');
      this.switchTab(page, Number(index));
      return;
    }
    if (!id.startsWith('~')) {
      this.until = 0;
      return id;
    }
    const row = this.find(id);
    if (!row) return;
    if (row.demo && !(row.demo === '广告' && this.data.noAds)) {
      this.order = { key: id, day: this.data.day, row, status:'ready' };
      this.until = 0;
      return 'demo';
    }
    return row.tap?.();
  }

  view(page:string): Sheet {
    const n = this.tabs[page] || 0;
    const sheet = this.build(page, n);
    if (sections[page]) sheet.tabs = sections[page].map((label,i) => ({ label, id:'@' + page + ':' + i, active: i === n }));
    const rows = sheet.rows.map(({ tap, demo, ...r }) => {
      if (tap && r.id) r.id = '~' + page + ':' + n + ':' + r.id;
      if (demo === '广告' && !r.disabled) {
        r.video = !this.data.noAds;
        if (!r.video) r.button = '领取';
      }
      return r;
    });
    if (this.until > this.now) sheet.note = this.message;
    return { ...sheet, rows };
  }

  badge(page:string): boolean {
    const d = this.data;
    if (!d.reminders) return false;
    if (page === 'shop') return d.chain < 5 && d.chain % 2 === 0;
    if (page === 'tasks') {
      if (weeklyTargets.some((pair,i) => i <= this.weekday && pair.some(([k,goal], j) =>
        !d.weeklyClaims.includes(i*2+j) && d.weekly[k] >= goal))) return true;
    }
    if (page === 'events' && !d.calendarClaims.includes(this.giftDay)) return true;
    return (sections[page] || ['']).some((_,i) => this.build(page,i).rows.some(row => row.hot && !row.disabled));
  }

  private build(page:string, tab:number): Page {
    switch(page) {
      case 'tasks': return this.tasks(tab);
      case 'daily': return this.daily(tab);
      case 'boxes': return this.boxes();
      case 'prize': return { title:'雪箱已开启', sub:'奖励已放入背包', rows:[
        ...Object.entries(this.prize || {}).map(([key,n]) => ({
          icon:giftIcons[key as keyof Gift], title:giftNames[key as keyof Gift], desc:'获得 ' + n,
        })),
        action('check','收好啦','可以继续出发','返回','back'),
      ] };
      case 'events': return tab === 0 ? this.pass() : tab === 1 ? this.calendar() : this.bank();
      case 'seasonGuide': return this.seasonGuide();
      case 'bankGuide': return { title:'储蓄说明', rows:[
        { icon:'coin',title:'雪场额外赠送',desc:'每局另存收入的四分之一' },
        { icon:'pig',title:'攒满就能开启',desc:'可用晶石取出全部金币' },
        { icon:'star',title:'容量升级',desc:'每次加100，最多1000' },
      ] };
      case 'shop': return this.shop(tab);
      case 'specials': return this.specials();
      case 'chain': return this.chain();
      case 'demo': return this.demo();
      case 'settings': return this.settings(tab);
      case 'privacy': return this.privacy();
      case 'rating': return this.rating();
      default: return { title:'雪湾小站', rows:[action('snow','暂未开放','先去雪道玩一圈吧','返回','back')] };
    }
  }

  private taskRow([key, total]: Target, index:number, weekly:boolean): Item {
    const d = this.data;
    const value = Math.floor((weekly ? d.weekly : d.today)[key]);
    const list = weekly ? d.weeklyClaims : d.dailyClaims;
    const gift = weekly ? { gems:2 } : { coins:50 };
    const [icon, name] = goalNames[key];
    const row = reward('goal'+index, name, gift, list.includes(index), value>=total, () => this.take(list,index,gift));
    if (!list.includes(index)) row.icon = icon;
    row.progress = ratio(value,total);
    row.desc = Math.min(value,total) + '/' + total + '  ' + summary(gift);
    return row;
  }

  private tasks(tab:number): Page {
    const d = this.data;
    if (tab === 0) {
      const daily: Target[] = [['runs',1],['distance',150], d.day % 2 ? ['coins',80] : ['airtime',1]];
      const claimed = d.dailyClaims.includes(3);
      const complete = d.dailyClaims.length >= 3;
      return { title:'雪场任务', sub:'每天零点更新', rows:[
        ...daily.map((goal,i) => this.taskRow(goal,i,false)),
        reward('chest','收齐三项奖励',{ chests:1 },claimed,complete, () => this.take(d.dailyClaims,3,{ chests:1 })),
      ], note:'领取全部日任务后可得雪箱' };
    }
    if (tab === 1) {
      const day = this.weekFocus ?? this.weekday;
      const flip = (offset:number) => { this.weekFocus = day + offset; };
      const done = [0,1].every(j => d.weeklyClaims.includes(day*2+j));
      const locked = day > this.weekday;
      return { title:'雪场任务', sub:'周'+weekdays[day]+ (done ? ' · 全部领取' : locked ? ' · 尚未开放' : ' · 进度按周累计'), rows:[
        ...weeklyTargets[day].map((goal,j) => {
          const row = this.taskRow(goal,day*2+j,true);
          return locked ? { ...row,icon:'lock',disabled:true,hot:false,button:'未开放' } : row;
        }),
        { ...action('calendar','前一天','查看已开放的任务','上一天','prev',() => flip(-1)), disabled:day===0 },
        { ...action('calendar','后一天','预览本周后续任务','下一天','next',() => flip(1)), disabled:day===6 },
      ], note:'每天开放两项，可在周日结束前补领' };
    }
    const count = d.weeklyClaims.length;
    const gifts: Gift[] = [{ tickets:2 },{ coins:300 },{ chests:2 },{ gems:20 }];
    return { title:'雪场任务', sub:'本周奖章  ' + count + '/14', rows:
      [2,5,9,14].map((target,i) => ({
        ...reward('medal'+i,'集齐'+target+'枚奖章',gifts[i],d.medalClaims.includes(i),count>=target,
          () => this.take(d.medalClaims,i,gifts[i])), progress:ratio(count,target),
      })), note:'每领一项周任务得一枚，下周一重置' };
  }

  private daily(tab:number): Page {
    const d = this.data;
    if (tab === 0) {
      const signed = d.signDay === d.day;
      const next = (d.signs % 7 + (signed ? 6 : 0)) % 7;
      const gift = stamps[next];
      return { title:'雪湾签到', sub:'累计签到 ' + d.signs + ' 天', rows:[
        { ...reward('stamp'+d.day,'第'+(next+1)+'天',gift,signed,true,() => {
          d.signDay = d.day;
          d.signs++;
          this.receive(gift);
        }), progress:(next+Number(signed))/7 },
        ...[1,2,3].map(n => ({ icon:'lock',title:'第'+((next+n)%7+1)+'天',desc:summary(stamps[(next+n)%7]),button:n+'天后',disabled:true })),
      ],note:'七天一轮，漏签保留进度' };
    }
    if (tab === 1) {
      const gifts: Gift[] = [{ coins:120 },{ doubles:2 },{ gems:20 },{ chests:3 }];
      return { title:'雪湾签到', sub:'累计签到 ' + d.signs + ' 天', rows:[2,5,10,21].map((target,i) => ({
        ...reward('mile'+i,'累计'+target+'天',gifts[i],d.milestones.includes(i),d.signs>=target,
          () => this.take(d.milestones,i,gifts[i])),progress:ratio(d.signs,target),
      })) };
    }
    const delta = d.day - d.returnDay;
    const active = d.returnDay > 0 && delta >= 0 && delta < 3;
    return { title:'雪湾签到', sub:active ? '欢迎回到雪湾！' : d.returnDay>0 ? '本轮回归礼已到期' : '离开三天再回来可领', rows:
      ([{ tickets:4 },{ coins:250 },{ chests:2 }] as Gift[]).map((gift,i) =>
        reward('return'+i,'回归第'+(i+1)+'天',gift,d.returnClaims.includes(i),active && delta>=i,
          () => this.take(d.returnClaims,i,gift))),note:'回归礼保留三天，期间可以补领' };
  }

  private boxes(): Page {
    const d = this.data;
    const claim = (type:string) => {
      if (type === 'slope') d.chests--;
      if (type === 'pier') d.chestAt = this.now + 4*3600000;
      const bonuses: Gift[] = [{ gems:3 },{ tickets:2 },{ doubles:1 },{ gems:6 }];
      this.prize = { coins: 70 + Math.min(d.level,20)*10, ...bonuses[d.opened++ % bonuses.length] };
      this.grant(this.prize);
      return 'prize';
    };
    const ready = this.now >= d.chestAt;
    return { title:'雪箱码头', sub:'已开启 ' + d.opened + ' 个雪箱',rows:[
      { ...action('box','雪道宝箱','拥有 ' + d.chests + ' 个',d.chests ? '打开' : '暂无','slope',() => claim('slope')),hot:d.chests>0,disabled:d.chests<=0 },
      { ...action('gift','码头补给', ready ? '每四小时可领一次' : timer(d.chestAt-this.now),ready ? '打开' : '等待','pier',() => claim('pier')),hot:ready,disabled:!ready },
      { ...action('star','加赠雪箱','今日剩余 ' + (2-d.adChests) + ' 次',d.adChests>=2?'已领完':'雪箱 +1','promo',() => {
        d.adChests++;
        this.receive({chests:1});
      }),demo:'广告',disabled:d.adChests>=2 },
      action('flag','任务奖励','完成日任务再拿一箱','任务','tasks'),
    ],note:'开箱必得金币，另有晶石、雪票或双火箭' };
  }

  private pass(): Page {
    const d = this.data;
    const state = d.season === 0 ? '首局后开启' : d.season >= 20 ? '本周已达顶' : '还剩'+(7-this.weekday)+'天';
    return { title:'雪季集会', sub:'雪花 ' + d.season + ' · ' + state,rows:[
      { ...action('snow','雪季通行证',d.premium ? '进阶奖励已开启' : '基础与进阶奖励',
        d.unclaimed ? '补领' : '详情','seasonGuide'), hot:d.unclaimed>0 },
      ...thresholds.map((goal,i) => {
        const free = d.freeClaims.includes(i);
        const paid = d.paidClaims.includes(i);
        const extra = d.premium && !paid;
        const gift = seasonGifts[i];
        const multiplier = Number(!free) + Number(extra);
        const amount: Gift = {};
        for (const key of Object.keys(gift) as (keyof Gift)[]) amount[key] = gift[key]! * Math.max(1,multiplier);
        return {
          ...reward('pass'+i,goal+' 枚雪花'+(extra ? ' · 进阶' : ''),amount,free && !extra,d.season>=goal,() => {
            if (!free) d.freeClaims.push(i);
            if (extra) d.paidClaims.push(i);
            this.receive(amount);
          }),
          progress:ratio(d.season,goal),
        };
      }),
    ],note:'每局得一枚，通关和特技另加' };
  }

  private seasonGuide(): Page {
    const d = this.data;
    const available = thresholds.filter((goal,i) => d.season >= goal &&
      (!d.freeClaims.includes(i) || (d.premium && !d.paidClaims.includes(i)))).length;
    return { title:'雪季通行证',sub:'周一刷新 · 每局最多四枚',rows:[
      {icon:'snow',title:'如何获得雪花',desc:'滑行、通关各一枚，特技至多两枚'},
      { ...action('star','本周进阶','每档再领一份奖励',d.premium ? '已开启' : '演示','premium',() => {
        d.premium = true;
      }),demo:'购买',disabled:d.premium },
      { ...action('gift','收下全部奖励','当前可领 ' + available + ' 档','全领','all',() => {
        for (let i=0;i<thresholds.length;i++) {
          if (d.season < thresholds[i]) continue;
          this.take(d.freeClaims,i,seasonGifts[i]);
          if (d.premium) this.take(d.paidClaims,i,seasonGifts[i]);
        }
        this.notify('本周已达成的奖励全部到账');
      }),disabled:!available,hot:!!available },
      { ...action('box','上周遗留奖励','可补领 ' + d.unclaimed + ' 个雪箱','补领','old',() => {
        this.receive({chests:d.unclaimed});
        d.unclaimed=0;
      }),disabled:d.unclaimed===0,hot:d.unclaimed>0 },
    ],note:'每周未领的达标奖励各折成一个雪箱' };
  }

  private calendar(): Page {
    const d = this.data;
    const index = this.calendarFocus ?? Math.floor((this.giftDay-1)/3);
    const days = [1,2,3].map(n => n+index*3).filter(n => n<=25);
    return { title:'雪季集会', sub:'礼历第 ' + this.giftDay + '/25 天 · 已领 '+d.calendarClaims.length+' 份',rows:[
      ...days.map(day => {
        const done = d.calendarClaims.includes(day);
        const past = day < this.giftDay;
        const gift: Gift = day===25 ? { gems:25,chests:2 } : day%5===0 ? { chests:1 } : stamps[(day-1)%7];
        const row = reward('gift'+day,'第'+day+'天'+(day===this.giftDay ? ' · 今天' : ''),gift,done,day<=this.giftDay,
          () => this.take(d.calendarClaims,day,gift));
        if (!done && past) { row.demo='广告'; row.button='补领'; row.hot=false; }
        if (day > this.giftDay) row.button='未到';
        return row;
      }),
      { ...action('calendar','往前翻','查看漏领礼物','上一页','prev',() => { this.calendarFocus=index-1; }),disabled:index===0 },
      { ...action('calendar','往后翻','预览后续礼物','下一页','next',() => { this.calendarFocus=index+1; }),disabled:index===8 },
    ],note:'每25天更新，错过的礼物可以补领' };
  }

  private bank(): Page {
    const d = this.data;
    const ready = d.bank>=this.bankLimit;
    const cost = 5 + Math.min(7,d.bankLevel);
    return { title:'雪季集会',sub:'雪猪储蓄罐 · 第'+(d.bankLevel+1)+'罐',rows:[
      {icon:'pig',title:ready ? '装满啦！' : '滑行存金币',desc:d.bank+' / '+this.bankLimit+' 金币',progress:ratio(d.bank,this.bankLimit)},
      { ...action('gem','开启储蓄罐',ready ? '取出 '+d.bank+' 枚金币' : '满罐即可取出',cost+'晶石','cash',() => {
        if (d.gems < cost) { this.notify('晶石不足，雪道上有晶石可捡'); return; }
        d.gems -= cost;
        this.receive({ coins:d.bank });
        d.bank=0;
        d.bankLevel++;
      }),disabled:!ready,hot:ready && d.gems>=cost },
      action('star','储蓄说明','每局额外存入金币','查看','bankGuide'),
    ],note:'当前晶石 '+d.gems+' 枚' };
  }

  private shop(tab:number): Page {
    const d = this.data;
    const title='雪湾商店';
    const sub='金币 '+d.coins+' · 晶石 '+d.gems;
    const trade = (name:string, gift:Gift, price:number): Item => action(giftIcon(gift),name,summary(gift),price+'晶石',name,() => {
      if (d.gems < price) { this.notify('晶石不足，完成周任务可赚取'); return; }
      d.gems -= price;
      this.receive(gift);
    });
    if (tab === 0) return { title,sub,rows:[
      trade('雪票夹',{tickets:5},5),
      trade('金币袋',{coins:300},6),
      trade('双火箭',{doubles:2},4),
      { ...action('ticket','免费雪票','今日剩余 '+(3-d.adTickets)+' 次',d.adTickets>=3?'已领完':'雪票 +3','ad',() => {
        d.adTickets++;
        this.receive({tickets:3});
      }),demo:'广告',disabled:d.adTickets>=3 },
      { ...action('gem','蓝冰晶石','晶石×30','演示','gem',() => this.grant({gems:30})),demo:'购买' },
    ],note:d.tickets >= MAX_TICKETS ? '雪票已满 · 额外雪票可保留' : '雪票 '+d.tickets+'/10 · '+timer(this.waitSeconds*1000)+' 后恢复一张' };
    if (tab === 1) return { title,sub,rows:[
      { ...action('gift','初航礼盒','晶石×15  双火箭×2',d.starter ? '已领取' : '演示','starter',() => {
        d.starter=true;
        this.grant({gems:15,doubles:2});
      }),demo:'购买',disabled:d.starter },
      { ...action('bag','连环礼包','本周已领 '+d.chain+'/5','查看','chain'),hot:d.chain<5 && d.chain%2===0 },
      action('calendar','节日集市','限定组合与回购补给','前往','specials'),
      { ...action('flag','雪坡救援','连续两次失利后开放',d.failures>=2 ? '领取' : '未开放','rescue',() => {
        d.failures=0;
        this.grant({coins:200,doubles:1});
      }),demo:'广告',disabled:d.failures<2 },
    ],note:'全部演示仅在本地运行，不会扣款' };
    return {title,sub,rows:[
      { ...action('star','自动三倍','每局自动三倍结算',d.autoTriple ? '已启用' : '演示','triple',() => {
        d.autoTriple=true;
      }),demo:'购买',disabled:d.autoTriple },
      { ...action('snow','免广告特权','可直接收下广告奖励',d.noAds ? '已启用' : '演示','noAds',() => {
        d.noAds=true;
      }),demo:'购买',disabled:d.noAds },
      action('cup','雪季进阶','解锁本周额外奖励','查看','seasonGuide'),
      action('bag','恢复本机权益','检查已获得的特权','检查','sync',() => {
        this.notify('本机已启用 '+(Number(d.noAds)+Number(d.autoTriple)+Number(d.premium))+' 项权益');
      }),
    ],note:'演示权益仅保存在本机存档中' };
  }

  private specials(): Page {
    const d = this.data;
    const names = ['雪夜礼袜','迎新福袋','折扣补给','金币冲刺'];
    const gifts: Gift[] = [{ gems:12 }, { tickets:10 }, { doubles:3 }, { coins:500 }];
    const rows:Item[] = gifts.map((gift,i) => ({
      ...action(giftIcon(gift),names[i],summary(gift),d.deals.includes(i) ? '已领' : '演示','deal'+i,() => {
        this.take(d.deals,i,gift);
      }),disabled:d.deals.includes(i),demo:'购买',
    }));
    return { title:'节日集市',sub:'本周还剩'+(7-this.weekday)+'天',rows:[
      ...rows,
      { ...action('bag','回购加赠',d.deals.length ? '雪箱×2' : '领取任意礼包后开放',
        d.comebackDeal ? '已领' : '演示','again',() => {
          d.comebackDeal=true;
          this.grant({chests:2});
        }),demo:'购买',disabled:!d.deals.length || d.comebackDeal },
    ],note:'节庆主题本地演示 · 不会扣款' };
  }

  private chain(): Page {
    const d = this.data;
    const gifts:Gift[] = [{coins:60},{tickets:6},{chests:1},{gems:20},{doubles:2}];
    return { title:'连环礼包',sub:d.chain===5 ? '已全部收下' : '依次领取 · 周一更新',rows:gifts.map((gift,i) => {
      const row = reward('link'+i,'第'+(i+1)+'份'+(i%2 ? ' · 加购' : ' · 免费'),gift,i<d.chain,i===d.chain,() => {
        d.chain++;
        this.receive(gift);
      });
      if (i>d.chain) row.button='锁定';
      if (i===d.chain && i%2) { row.demo='购买'; row.button='演示'; row.hot=false; }
      return row;
    }),note:'加购仅为本地演示，不会扣款' };
  }

  failOrder() {
    if (this.order?.status === 'ready') this.order.status = 'failed';
  }

  private demo(): Page {
    const order = this.order;
    if (!order) return { title:'演示已结束', rows:[action('check','返回雪湾','没有待处理的演示','返回','back')] };
    const {status,row} = order;
    const video = row.demo === '广告';
    const title = video ? '额外奖励' : '模拟购买';
    const sub = video ? undefined : '仅在本机模拟，不会扣款';
    const item = { icon:row.icon,title:row.title,desc:row.desc };
    if (status === 'paid') return {title:'已收下',sub,rows:[
      {...item,desc:row.id==='ad'?'获得 3 张雪票':row.id==='promo'?'获得 1 个雪箱':row.desc},action('check','领取成功','奖励或权益已到账','返回','back'),
    ]};
    if (status === 'expired') return {title:'已过期',sub,rows:[action('calendar','内容已刷新','请返回重新选择','返回','back')]};
    if (status === 'failed' || status === 'cancelled') return { title:status==='failed'?'未能完成':'已取消',sub,rows:[
      item,action('snow','未发放奖励','可重新尝试','重试','retry',() => { order.status='ready'; }),
      action('check','稍后再来','已保留原有余额','返回','back'),
    ]};
    return {title,sub,rows:[
      item,
      { ...action('check',video?'收下奖励':'确认模拟购买','','确认','confirm',() => {
        const current = this.find(order.key);
        if (order.day!==this.data.day || !current?.tap || current.demo!==row.demo) { order.status='expired'; return; }
        order.status='paid';
        current.tap();
        this.until=0;
      }),video },
      action('snow','稍后再来','不会领取奖励','取消','cancel',() => { order.status='cancelled'; }),
    ]};
  }

  private settings(tab:number): Page {
    const d = this.data;
    const title='雪场设置';
    if (tab===0) {
      const toggles = [
        ['sound','sound','游戏音效'],['music','sound','背景音乐'],['haptic','heart','振动反馈'],
        ['saver','snow','省电模式'],['reminders','calendar','站内提醒'],
      ] as const;
      return { title,sub:'偏好保存在本机',rows:toggles.map(([key,icon,name]) =>
        action(icon,name,key==='reminders'?'仅在游戏内显示提醒':d[key]?'已开启':'已关闭',d[key]?'关闭':'开启',key,() => { d[key]=!d[key]; })),
      note:'振动反馈取决于设备支持' };
    }
    if (tab===1) return { title,sub:'雪道手册',rows:[
      { icon:'board',title:'挑战纪录',desc:'首页升级装备，下拉松手发射' },
      { icon:'flag',title:'控制方向',desc:'左右拖动，避开树和岩石' },
      { icon:'snow',title:'空中表演',desc:'冲上跳台，腾空完成特技' },
      { icon:'rocket',title:'火箭助推',desc:'用晶石解锁，滑行时点击加速' },
      { icon:'ticket',title:'出发免费',desc:'仅加倍消耗雪票，十分钟恢复一张' },
    ]};
    return { title,sub:'雪湾飞行队 · 1.0.0',rows:[
      action('lock','隐私与条款','本地数据与体验说明','查看','privacy'),
      action('star','给雪场打分',d.rating ? '上次给了 '+d.rating+' 星' : '评分仅存本机','评分','rating'),
      action('bag','恢复本机权益','前往商店查看','前往','rights',() => { this.switchTab('shop',2); return 'shop'; }),
      { icon:'heart',title:'联系制作组',desc:'请通过游戏获取渠道反馈' },
    ],note:'所有支付和广告均为本地演示' };
  }

  private privacy(): Page {
    return { title:'隐私与条款',sub:'本机体验版',rows:[
      {icon:'lock',title:'游戏存档',desc:'进度和偏好保存在本机'},
      {icon:'gear',title:'管理数据',desc:'清理应用数据将移除进度'},
      {icon:'coin',title:'虚拟物品',desc:'仅供游戏使用，不可提现'},
      {icon:'snow',title:'广告和购买',desc:'演示不收款，不发起交易'},
      {icon:'star',title:'评分与提醒',desc:'不提交评分，不发送系统通知'},
    ] };
  }

  private rating(): Page {
    return { title:'雪场评分',sub:this.data.rating ? '本机评分 '+this.data.rating+' 星' : '喜欢今天的雪道吗？',
      rows:[5,4,3,2,1].map(n => action(this.data.rating===n?'check':'star',n+' 星','★'.repeat(n),this.data.rating===n?'已选':'选择','star'+n,() => {
        this.data.rating=n;
        this.notify('感谢打分，已保存在本机');
      })),note:'不会提交到应用商店' };
  }
}
