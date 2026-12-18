import { describe, it, expect } from 'vitest';
import { Meta, MAX_TICKETS, type Summary } from '../src/meta';

const MON = new Date(2026, 11, 14, 12).getTime();
const DAY = 86_400_000;
const RACE: Summary = {
  level:1, distance:192.4, win:true, coins:100, gems:2, tickets:1, chests:1, tricks:2, airtime:1.5,
};
const make = () => new Meta(undefined, MON);
const saved = (m: Meta) => JSON.stringify(m.data);

function click(m:Meta,page:string,label:string|number) {
  const sheet = m.view(page);
  const row = typeof label==='number' ? sheet.rows[label] : sheet.rows.find(r=>r.button===label || r.title===label);
  expect(row?.id, page+' · '+label).toBeTruthy();
  expect(row?.disabled, page+' · '+label).not.toBe(true);
  return m.act(row!.id!);
}
function tab(m:Meta,page:string,label:string) {
  const t = m.view(page).tabs!.find(v=>v.label===label);
  m.act(t!.id);
  expect(m.view(page).tabs!.find(v=>v.active)!.label).toBe(label);
}

describe('snow bay save and progression', () => {
  it('accepts interrupted or old saves without losing valid ownership', () => {
    expect(new Meta('not json', MON).data).toEqual(make().data);
    const m = new Meta(JSON.stringify({ tickets:-3, level:0, coins:17, upgrades:[5],
      heroes:[0,1,2,99],hero:1,sled:4,best:{1:42,2:-3},weekly:{runs:5},week:8888 }),MON);
    expect(m.data).toMatchObject({ tickets:10,level:1,coins:17,hero:1,sled:0,best:{'1':42},weekly:{runs:5} });
    expect(m.data.heroes).toEqual([0,1,2]);
    expect(m.data.upgrades).toEqual([5,0,0,0]);
    expect(m.data.best[2]).toBeUndefined();
    tab(m,'tasks','本周');
    expect(m.view('tasks').sub).toContain('周一');
  });

  it('recovers one ticket per 10 min offline, preserves overflow and restarts after spending it', () => {
    const m=make();
    m.data.tickets-=3;
    m.refresh(MON+599999);
    expect(m.waitSeconds).toBe(1);
    const n = new Meta(saved(m), MON+600000);
    expect(n.data.tickets).toBe(MAX_TICKETS-2);
    expect(n.waitSeconds).toBe(600);
    n.refresh(MON+3500000);
    expect(n.data.tickets).toBe(MAX_TICKETS);
    n.data.gems=5;
    click(n,'shop','雪票夹');
    n.refresh(MON+2*DAY);
    expect(n.data.tickets).toBe(15);
    expect(n.waitSeconds).toBe(0);
    n.data.tickets-=6;
    n.refresh(MON+2*DAY+10000);
    expect(n.waitSeconds).toBe(590);
  });

  it('credits the supplied tally once without spending a second ticket and keeps per-level PBs', () => {
    const m=make();
    m.data.tickets--;
    m.record(RACE);
    expect(m.data).toMatchObject({ tickets:9,coins:100,gems:2,chests:1,level:2,season:4,
      today:{runs:1,wins:1,distance:192.4,airtime:1.5,coins:100},bank:25 });
    m.record({...RACE,win:false,distance:150});
    expect(m.data.best[1]).toBe(192.4);
    expect(m.data.level).toBe(2);
    m.record({...RACE,level:2});
    expect(m.data.level).toBe(3);
    expect(new Meta(saved(m),MON).data).toEqual(m.data);
  });

  it('guards claim buttons, resets daily and weekly counters, and converts missed pass gifts', () => {
    const m=make();
    expect(m.badge('tasks')).toBe(false);
    m.record(RACE);
    expect(m.badge('tasks')).toBe(true);
    const stale = m.view('tasks').rows[0].id!;
    for(let i=0; i<4; i++) click(m,'tasks',i);
    m.act(stale);
    expect(m.data.coins).toBe(250);
    expect(m.data.chests).toBe(2);
    tab(m,'tasks','本周');
    click(m,'tasks',0);click(m,'tasks',1);click(m,'tasks','下一天');
    expect(m.view('tasks').rows[0].disabled).toBe(true);
    tab(m,'tasks','奖章');
    click(m,'tasks',0);
    expect(m.data.tickets).toBe(12);
    m.refresh(MON+DAY);
    expect(m.data.dailyClaims).toEqual([]);
    expect(m.data.today.runs).toBe(0);
    expect(m.data.weekly.runs).toBe(1);
    m.refresh(MON+7*DAY);
    expect(m.data.season).toBe(0);
    expect(m.data.weekly.runs).toBe(0);
    expect(m.data.weeklyClaims).toEqual([]);
    expect(m.data.unclaimed).toBe(1);
    click(m,'seasonGuide','补领');
    expect(m.data.chests).toBe(3);
    expect(m.data.unclaimed).toBe(0);
  });

  it('tracks daily stamps, milestone rewards, comeback windows and the 25-day calendar', () => {
    const m=make();
    click(m,'daily',0);
    expect(m.view('daily').rows[0].disabled).toBe(true);
    m.refresh(MON+DAY);
    click(m,'daily',0);
    tab(m,'daily','里程');click(m,'daily',0);
    m.refresh(MON+4*DAY);
    tab(m,'daily','回归');click(m,'daily',0);
    expect(m.data.tickets).toBe(16);
    tab(m,'events','礼历');
    expect(click(m,'events',0)).toBe('demo');
    click(m,'demo','确认');
    click(m,'events',1);
    expect(m.data.calendarClaims).toEqual([4,5]);
    m.refresh(MON+24*DAY);
    click(m,'events',0);
    expect(m.data.calendarClaims).toEqual([4,5,25]);
    m.refresh(MON+25*DAY);
    expect(m.data.calendarClaims).toEqual([]);
    expect(m.view('events').rows[0].title).toContain('第1天');
  });

  it('uses a video badge only for eligible rewarded actions', () => {
    const m=make();
    const offer=()=>m.view('shop').rows.find(row=>row.title==='免费雪票')!;
    expect(offer()).toMatchObject({video:true,button:'雪票 +3'});
    expect(m.view('shop').rows.find(row=>row.title==='蓝冰晶石')?.video).toBeFalsy();
    m.data.noAds=true;
    expect(offer()).toMatchObject({video:false,button:'领取'});
    m.data.noAds=false;
    m.data.adTickets=3;
    expect(offer().video).toBeFalsy();
    expect(offer()).toMatchObject({disabled:true,button:'已领完'});
  });

  it('opens collectible and timed chests, honors cooldowns and ad limits', () => {
    const m=make();
    m.record(RACE);
    expect(click(m,'boxes','雪道宝箱')).toBe('prize');
    expect(m.data.chests).toBe(0);
    expect(m.view('prize').rows[0].title).toBe('金币');
    click(m,'boxes','码头补给');
    expect(m.badge('boxes')).toBe(false);
    m.refresh(MON+4*3600000);
    expect(m.badge('boxes')).toBe(true);
    for (let i=0;i<2;i++) {
      click(m,'boxes','加赠雪箱');
      click(m,'demo','确认');
    }
    expect(m.view('boxes').rows[2].disabled).toBe(true);
    expect(m.data.chests).toBe(2);
  });

  it('keeps demo purchases local, checks eligibility again and does not duplicate rewards', () => {
    const m=make();
    tab(m,'shop','礼包');
    expect(click(m,'shop','初航礼盒')).toBe('demo');
    expect(m.view('demo').rows.some(row=>row.button==='失败')).toBe(false);
    m.failOrder();
    expect(m.data.starter).toBe(false);
    click(m,'demo','重试');
    click(m,'demo','取消');
    expect(m.data.starter).toBe(false);
    click(m,'demo','重试');
    const id=m.view('demo').rows[1].id!;
    m.act(id);
    m.failOrder();
    m.act(id);
    expect(m.data.gems).toBe(15);
    expect(m.data.starter).toBe(true);
    click(m,'chain',0);
    click(m,'chain',1);
    m.refresh(MON+DAY);
    click(m,'demo','确认');
    expect(m.view('demo').title).toBe('已过期');
    expect(m.data.tickets).toBe(10);
    click(m,'chain',1);
    click(m,'demo','确认');
    expect(m.data.tickets).toBe(16);
    expect(m.data.chain).toBe(2);
  });

  it('supports premium retroactive claims, a full piggy bank, entitlements and settings', () => {
    const m=make();
    m.record({...RACE,coins:1200});
    m.data.gems=30;
    click(m,'events',1);
    const start=m.data.coins;
    click(m,'seasonGuide','本周进阶');
    click(m,'demo','确认');
    click(m,'seasonGuide','全领');
    expect(m.data.coins).toBe(start+100);
    tab(m,'events','储蓄');
    click(m,'events','开启储蓄罐');
    expect(m.data.coins).toBe(start+400);
    expect(m.data.bank).toBe(0);
    tab(m,'shop','特权');
    click(m,'shop','免广告特权');
    click(m,'demo','确认');
    expect(click(m,'boxes','加赠雪箱')).toBeUndefined();
    expect(m.data.chests).toBe(2);
    click(m,'settings','游戏音效');
    click(m,'settings','站内提醒');
    click(m,'rating',0);
    const after=new Meta(saved(m),MON);
    expect(after.data).toMatchObject({sound:false,noAds:true,reminders:false,rating:5});
    expect(after.badge('daily')).toBe(false);
  });

  it('keeps every sheet within the renderer limits', () => {
    const m=make();
    for (const page of ['daily','tasks','events','shop','boxes','settings','seasonGuide','bankGuide','rating','privacy','specials','chain','demo','prize']) {
      const count=m.view(page).tabs?.length || 1;
      for (let i=0;i<count;i++) {
        if (count>1) m.act(m.view(page).tabs![i].id);
        const sheet=m.view(page);
        expect(sheet.rows.length).toBeGreaterThan(0);
        expect(sheet.rows.length).toBeLessThanOrEqual(5);
        expect(sheet.tabs?.length||0).toBeLessThanOrEqual(3);
        for(const row of sheet.rows) {
          if(row.button && !row.disabled) expect(row.id).toBeTruthy();
          expect(row.title.length).toBeLessThanOrEqual(11);
          expect(row.button?.length||0).toBeLessThanOrEqual(5);
          expect(row.progress||0).toBeGreaterThanOrEqual(0);
          expect(row.progress||0).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});
