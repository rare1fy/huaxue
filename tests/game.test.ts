import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game, type Mode } from '../src/game';
import { Replay } from '../src/replay';
import { bankProgress, releasePull } from '../src/motion';
import { MAX_TICKETS } from '../src/meta';
import { gearLevel, upgradePrice } from '../src/progression';
import { ground, HALF_WIDTH, MIN_POWER } from '../src/ride';

// Keep Game, Ride and Meta real. Only the device, audio and clock are substitutes.
const storage = vi.hoisted(() => ({ raw: undefined as string | undefined }));
vi.mock('../src/platform', () => ({
  platform: {
    read: () => storage.raw,
    save: (raw: string) => { storage.raw = raw; return true; },
    vibrate() {},
  },
}));
vi.mock('../src/audio', () => ({ Sound: class { set() {} play() {} } }));

const start = new Date(2026, 11, 14, 12).getTime();
beforeEach(() => {
  storage.raw = undefined;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
});
afterEach(() => { vi.useRealTimers(); });

function fire(game: Game, power = 1) {
  game.power = power;
  game.fire();
}

function runUntil(game: Game, mode: Mode) {
  for (let i = 0; i < 60 * 30 && game.mode !== mode; i++) game.update(1 / 60);
  expect(game.mode).toBe(mode);
}

function crossFinish(game: Game) {
  expect(game.mode).toBe('run');
  const r = game.ride;
  r.s = r.length - .04;
  r.h = ground(r.s, r.level);
  const runs = game.d.runs;
  runUntil(game, 'outcome');
  expect(r.phase).toBe('finish');
  expect(r.s).toBe(r.length);
  expect(game.d.runs).toBe(runs);
  runUntil(game, 'result');
  expect(game.d.runs).toBe(runs + 1);
}

function tapRow(game: Game, icon: string) {
  const row = game.sheet().rows.find(row => row.icon === icon && row.id && !row.disabled);
  expect(row?.id, game.panel + ' / ' + icon).toBeTruthy();
  game.act(row!.id!);
}

describe('feedback clocks and wallet presentation', () => {
  it('signals a full draw once per pull and keeps launch position through the mode change', () => {
    const g = new Game();
    const sound = vi.spyOn(g.sound, 'play');
    g.act('go');
    g.power = 1;
    g.update(.02);
    const at = g.fullDrawAt;
    for (const power of [1, .97, 1, .94, 1]) {
      g.power = power;
      g.update(.04);
      expect(g.fullDrawAt).toBe(at);
    }
    g.power = .75;
    g.update(.03);
    g.power = 1;
    g.update(.03);
    expect(sound.mock.calls.filter(([id]) => id === 'gem')).toHaveLength(2);
    g.aim = -.65;
    g.fire();
    expect(g).toMatchObject({ mode:'run', launchPower:1, launchAim:-.65, power:0, aim:0 });
    expect(releasePull(0, g.launchPower)).toBe(1);
    expect(releasePull(.105, g.launchPower)).toBe(0);
  });

  it('holds the record, notifications and boost while the pause menu is open', () => {
    const g = new Game();
    g.d.best[1] = 4;
    g.d.upgrades[3] = 1;
    g.act('go');
    fire(g);
    for (let i=0; i<30 && g.passedAt<0; i++) g.update(1/60);
    expect(g.passedAt).toBeGreaterThan(0);
    g.pop('雪箱  +1');
    g.act('pause');
    const rockets=g.ride.rockets;
    g.act('rocket');
    g.act('jump');
    for (let i=0;i<100;i++) g.update(.05);
    expect(g.ride.rockets).toBe(rockets);
    expect(g.raceTime).toBeCloseTo(g.passedAt);
    expect(g.noticeUntil-g.raceTime).toBeCloseTo(1.04);
    g.act('back');
    g.update(.05);
    expect(g.ride.airborne).toBe(false);
    expect(g.raceTime-g.passedAt).toBeCloseTo(.05);
  });

  it('shows the tripled receipt once and never increments the saved balance in flight', () => {
    const g = new Game();
    g.act('go');
    fire(g);
    runUntil(g,'result');
    const base=g.summary().coins;
    g.act('triple');
    g.act('accept');
    const paid=g.d.coins;
    expect(paid).toBe(base*3);
    g.act('home');
    g.act('retry');
    g.act('go');
    expect(g.mode).toBe('result');
    runUntil(g,'home');
    expect(g.payout).toMatchObject({coins:paid,stopped:true});
    for(let i=0; i<66; i++) {
      g.update(1/60);
      expect(g.d.coins).toBe(paid);
    }
    expect(g.payout).toBeUndefined();
    expect(new Game().d.coins).toBe(paid);
    expect(bankProgress(.5)).toBe(0);
    expect(bankProgress(.65)).toBeCloseTo(.5);
    expect(bankProgress(.8)).toBe(1);
  });

  it('cancels the presentation on upgrade without losing either reward type', () => {
    const g = new Game();
    g.act('go');
    fire(g);
    g.ride.gems=2;
    crossFinish(g);
    const balance=g.d.coins;
    g.act('back');
    runUntil(g,'home');
    expect(g.payout).toMatchObject({coins:balance,gems:2,stopped:false});
    g.update(.25);
    g.act('up-0');
    expect(g.payout).toBeUndefined();
    expect(g.d.coins).toBe(balance-upgradePrice(0,0));
    expect(new Game().d.gems).toBe(2);
  });

  it.each([20,30,60])('loops the real replay at %i Hz without saving any sample data', fps => {
    const raw=JSON.stringify({coins:777,upgrades:[4,1,1,1],hero:3});
    storage.raw=raw;
    const g = new Replay();
    const seen=new Set<string>();
    let flips=0, deposits=0;
    for (let i=0;i<34*fps;i++){
      g.update(1/fps);
      seen.add(g.mode+'-'+g.ride.phase);
      if(g.landedTricks>0)flips++;
      if(g.payout)deposits++;
      if(i%fps===0)g.save();
    }
    expect(seen.has('result-stop')).toBe(true);
    expect(seen.has('result-finish')).toBe(true);
    expect(flips).toBeGreaterThan(0);
    expect(deposits).toBeGreaterThan(fps);
    expect(storage.raw).toBe(raw);
  });
});

describe('launch, interruption and recovery', () => {
  it('can launch for free without tickets or rocket ownership', () => {
    const g = new Game();
    expect(g.d).toMatchObject({coins:0,gems:0,doubles:0});
    g.d.tickets = 0;
    const doubles = g.d.doubles;
    g.act('go');
    expect(g.panel).toBe('');
    expect(g.stake).toBe(1);
    g.act('double');
    expect(g.double).toBe(false);
    expect(g.panel).toBe('upgrades');
    g.act('back');
    fire(g);
    expect(g.mode).toBe('run');
    expect(g.ride.rockets).toBe(0);
    g.act('rocket');
    expect(g.ride.boost).toBe(0);
    expect(g.d.doubles).toBe(doubles);
    expect(g.d.tickets).toBe(0);
    expect(g.summary().tickets).toBe(0);
  });

  it('charges only the extra multipliers and double rocket on the first valid release', () => {
    const g = new Game();
    g.d.doubles = 1;
    g.d.upgrades[3] = 1;
    g.act('go');
    g.act('more');
    g.act('more');
    g.act('more');
    g.act('double');
    expect(g.stake).toBe(3);
    fire(g, MIN_POWER / 2);
    expect(g.mode).toBe('ready');
    expect(g.d.tickets).toBe(MAX_TICKETS);
    expect(g.d.doubles).toBe(1);
    fire(g);
    fire(g);
    expect(g.ride.rockets).toBe(2);
    expect(g.d.tickets).toBe(MAX_TICKETS - 2);
    expect(g.d.doubles).toBe(0);
    expect(g.mode).toBe('run');
    const restored = new Game();
    expect(restored.d.tickets).toBe(MAX_TICKETS - 2);
    expect(restored.d.doubles).toBe(0);
    expect(restored.d.runs).toBe(0);
  });

  it('leaves the launcher usable after returning from ticket supplies', () => {
    const g = new Game();
    g.d.gems = 5;
    g.d.tickets = 1;
    g.act('go');
    g.act('more');
    g.act('more');
    fire(g);
    expect(g.panel).toBe('empty');
    expect(g.d.tickets).toBe(1);
    tapRow(g, 'bag');
    expect(g.panel).toBe('shop');
    tapRow(g, 'ticket');
    expect(g.d.tickets).toBe(6);
    g.act('back');
    expect(g.paused).toBe(false);
    expect(g.mode).toBe('ready');
    fire(g);
    expect(g.mode).toBe('run');
    expect(g.d.tickets).toBe(4);
  });

  it('clears an empty-ticket notice when natural recovery reaches the stake', () => {
    const g = new Game();
    g.d.tickets = 0;
    g.act('go');
    g.act('more');
    fire(g);
    g.update(.01);
    expect(g.panel).toBe('empty');
    vi.setSystemTime(start + g.meta.waitSeconds * 1000);
    g.update(.6);
    expect(g.panel).toBe('');
    expect(g.d.tickets).toBe(1);
    fire(g);
    expect(g.mode).toBe('run');
    expect(g.d.tickets).toBe(0);
  });

  it('freezes physics while paused or backgrounded and never refunds an abandoned run', () => {
    const g = new Game();
    g.act('go');
    g.act('more');
    fire(g);
    g.update(.2);
    const at = g.ride.s;
    g.act('pause');
    g.act('pause');
    expect(g.stack).toEqual(['pause']);
    tapRow(g, 'gear');
    g.update(1);
    g.act('back');
    expect(g.panel).toBe('pause');
    g.update(1);
    g.act('back');
    g.active = false;
    g.update(1);
    expect(g.ride.s).toBe(at);
    g.active = true;
    g.update(.1);
    expect(g.ride.s).toBeGreaterThan(at);
    g.act('pause');
    g.act('quit');
    g.act('retry');
    expect(g.mode).toBe('ready');
    expect(g.d.tickets).toBe(MAX_TICKETS - 1);
    expect(g.d.runs).toBe(0);
    fire(g);
    expect(g.d.tickets).toBe(MAX_TICKETS - 2);
  });

  it('keeps hard steering in bounds and permits a single rescue before the next crash', () => {
    const g = new Game();
    g.act('go');
    g.act('more');
    fire(g);
    // Place two obstacles at the edge, separated by more than the rescue shield's range.
    const x = HALF_WIDTH - .6;
    g.ride.items.length = 0;
    g.ride.items.push({ kind: 'tree', s: 30, x, taken: false }, { kind: 'rock', s: 60, x, taken: false });
    g.steer = 1;
    runUntil(g, 'rescue');
    expect(g.ride.x).toBeLessThan(HALF_WIDTH);
    expect(g.ride.x).toBeGreaterThan(HALF_WIDTH - 1);
    expect(g.ride.phase).toBe('crash');
    const checkpoint = g.ride.s;
    g.act('revive');
    g.act('skip');
    expect(g.mode).toBe('rescue');
    expect(g.d.runs).toBe(0);
    g.act('revive');
    g.act('accept');
    expect(g.mode).toBe('run');
    expect(g.ride.s).toBe(checkpoint);
    expect(g.ride.shield).toBeGreaterThan(0);
    runUntil(g, 'result');
    expect(g.ride.phase).toBe('crash');
    expect(g.ride.s).toBeGreaterThan(58);
    expect(g.d.tickets).toBe(MAX_TICKETS - 1);
    expect(g.d.runs).toBe(1);
    expect(g.d.level).toBe(1);
  });

  it('allows declining a rescue and settles the collision once', () => {
    const g = new Game();
    const coins = g.d.coins;
    g.act('go');
    fire(g);
    g.ride.items.length = 0;
    g.ride.items.push({ kind: 'tree', s: 8, x: 0, taken: false });
    runUntil(g, 'rescue');
    const earned = g.summary();
    expect(g.d.runs).toBe(0);
    expect(g.d.coins).toBe(coins);
    g.act('end');
    g.act('end');
    expect(g.mode).toBe('result');
    expect(g.d.coins).toBe(coins + earned.coins);
    expect(g.d.runs).toBe(1);
    expect(g.d.best[1]).toBe(earned.distance);
  });

  it('settles a clean stop automatically and records the measured distance exactly once', () => {
    const g = new Game();
    g.act('go');
    fire(g);
    const before = g.d.coins;
    runUntil(g, 'result');
    expect(g.ride.phase).toBe('stop');
    const distance = Math.floor(g.ride.s * 4);
    const earned = g.summary();
    expect(g.ride.distance).toBe(distance);
    expect(earned.distance).toBe(distance);
    expect(earned.win).toBe(false);
    expect(g.newRecord).toBe(true);
    expect(g.ride.coins).toBe(0);
    expect(g.ride.gems).toBe(0);
    expect(earned.coins).toBe(distance);
    expect(g.recordAge).toBeGreaterThan(.8);
    g.act('end');
    g.act('end');
    g.update(2);
    expect(g.mode).toBe('result');
    expect(g.d.coins).toBe(before + earned.coins);
    expect(g.d.tickets).toBe(MAX_TICKETS);
    expect(g.d.runs).toBe(1);
    expect(g.d.level).toBe(1);
    expect(g.d.best[1]).toBe(distance);
    expect(g.d.lastDistance[1]).toBe(distance);

    g.act('retry');
    fire(g, MIN_POWER);
    expect(g.lastRun).toBe(distance);
    expect(g.previous).toBe(distance);
    runUntil(g, 'result');
    expect(g.ride.phase).toBe('stop');
    expect(g.newRecord).toBe(false);
    expect(g.recordAge).toBe(-1);
    expect(g.ride.distance).toBeLessThan(distance);
    const restored = new Game();
    expect(restored.d.best[1]).toBe(distance);
    expect(restored.d.lastDistance[1]).toBe(g.ride.distance);
    expect(restored.d.runs).toBe(2);
  });
});

describe('tally and long-term progress', () => {
  it('plants only a better stop, signals once at impact, and keeps the line through settlement', () => {
    const g = new Game();
    g.d.best[1] = 80;
    g.act('go');
    fire(g);
    runUntil(g, 'outcome');
    expect(g.recordAge).toBe(0);
    expect(g.d.best[1]).toBe(80);
    const cue = vi.spyOn(g.sound, 'play');
    g.update(.31);
    expect(cue).not.toHaveBeenCalledWith('trick');
    g.update(.04);
    expect(cue).toHaveBeenCalledWith('trick');
    expect(g.recordAge).toBeCloseTo(.35);
    runUntil(g, 'result');
    expect(g.previous).toBe(80);
    expect(g.d.best[1]).toBe(g.ride.distance);
    expect(g.recordAge).toBeGreaterThan(.8);
    expect(cue.mock.calls.filter(([id])=>id==='trick')).toHaveLength(1);
    g.act('home');
    runUntil(g,'home');
    expect(g.recordAge).toBe(-1);
    g.act('go');
    fire(g);
    runUntil(g, 'outcome');
    expect(g.recordAge).toBe(-1);
    expect(g.ride.distance).toBe(g.previous);
    runUntil(g, 'result');
    expect(g.newRecord).toBe(false);
    expect(g.recordAge).toBe(-1);
  });

  it('signals passing the old record once and applies a manual triple to a short run', () => {
    const g = new Game();
    g.d.coins = 100;
    g.d.best[1] = 8;
    g.d.lastDistance[1] = 4;
    g.act('go');
    fire(g, .5);
    expect(g.previous).toBe(8);
    expect(g.lastRun).toBe(4);
    expect(g.passedAt).toBeLessThan(0);
    for (let frame = 0; frame < 120 && g.ride.distance <= g.previous; frame++) g.update(1 / 60);
    expect(g.ride.distance).toBeGreaterThan(g.previous);
    const crossed = g.passedAt;
    expect(crossed).toBe(g.t);
    expect(g.d.best[1]).toBe(8);
    runUntil(g, 'result');
    expect(g.passedAt).toBe(crossed);
    expect(g.newRecord).toBe(true);
    expect(g.d.best[1]).toBe(g.ride.distance);
    const earned = g.summary().coins;
    g.act('upgrades');
    g.act('up-2');
    expect(g.d.upgrades[2]).toBe(1);
    g.act('back');
    expect(g.summary().coins).toBe(earned);
    g.act('triple');
    g.act('accept');
    expect(g.d.today.coins).toBe(earned * 3);
    expect(g.d.bank).toBe(Math.max(5, Math.floor(earned * 3 / 4)));
  });

  it('credits a real finish once and only triples coins once, including after repeated callbacks', () => {
    const g = new Game();
    const { coins, gems, chests } = g.d;
    g.act('go');
    g.act('more');
    fire(g);
    // Guarantee non-zero pickups so multiplying crystals or chests twice is observable.
    g.ride.items.length = 0;
    g.ride.items.push({ kind: 'gem', x: 0, s: 1, taken: false }, { kind: 'chest', x: 0, s: 2, taken: false });
    g.update(.2);
    expect(g.ride.gems).toBe(1);
    expect(g.ride.chests).toBe(1);
    crossFinish(g);
    const earned = g.summary();
    expect(earned.win).toBe(true);
    expect(earned.distance).toBe(Math.floor(g.ride.length * 4));
    expect(g.d.best[1]).toBe(earned.distance);
    expect(g.d.lastDistance[1]).toBe(earned.distance);
    expect(g.d.tickets).toBe(MAX_TICKETS - 1);
    expect(earned.tickets).toBe(1);
    expect(earned.gems).toBe(g.ride.gems * 2);
    expect(earned.chests).toBe(g.ride.chests);
    expect(g.newRecord).toBe(true);
    expect(g.d.coins).toBe(coins + earned.coins);
    g.act('triple');
    g.act('skip');
    expect(g.bonus).toBe(1);
    for (let i = 0; i < 2; i++) {
      g.act('triple');
      g.act('accept');
      g.act('accept');
    }
    g.act('end');
    expect(g.bonus).toBe(3);
    expect(g.d.coins).toBe(coins + earned.coins * 3);
    // A long course fills the starter bank even before the optional triple.
    expect(g.d.bank).toBe(300);
    expect(g.d.gems).toBe(gems + earned.gems);
    expect(g.d.chests).toBe(chests + earned.chests);
    expect(g.d.today.coins).toBe(earned.coins * 3);
    expect(g.d.weekly.coins).toBe(earned.coins * 3);
    expect(g.d.runs).toBe(1);
    expect(new Game().d.level).toBe(2);
    g.act('next');
    expect(g.ride.level).toBe(2);
    expect(g.stake).toBe(1);
  });

  it('does not stack a manual multiplier on the automatic perk or advance on replay', () => {
    const g = new Game();
    g.d.autoTriple = g.d.noAds = true;
    g.d.level = 4;
    g.d.best[4] = 100;
    g.d.lastDistance[4] = 80;
    g.act('routes');
    g.act('earlier');
    tapRow(g, 'snow');
    expect(g.ride.level).toBe(1);
    fire(g);
    crossFinish(g);
    expect(g.bonus).toBe(3);
    const paid = g.d.coins;
    g.act('triple');
    expect(g.d.coins).toBe(paid);
    expect(g.d.level).toBe(4);
    expect(g.d.best).toEqual({ 1: g.ride.distance, 4: 100 });
    expect(g.d.lastDistance).toEqual({ 1: g.ride.distance, 4: 80 });
  });

  it('lets the player turn and wave without buying or switching characters',()=>{
    const g=new Game()
    g.act('garage')
    g.yaw=-1
    g.act('wave')
    expect(g.greeting).toBe(0)
    g.update(.32)
    expect(g.greeting).toBe(1)
    expect(g.yaw).toBe(-1)
    g.update(2.3)
    expect(g.greeting).toBe(0)
    g.act('wave')
    g.act('nextItem')
    g.update(.3)
    expect(g.greeting).toBe(0)
    expect(g.d.hero).toBe(0)
    expect(g.d.heroes).toEqual([0])
  })

  it('keeps preview separate from ownership and persists paid and free equipment', () => {
    const g = new Game();
    g.d.coins = 300;
    g.act('garage');
    g.act('nextItem');
    expect(g.hero).toBe(1);
    expect(g.d.hero).toBe(0);
    const balance = g.d.coins - g.price;
    g.act('choose');
    g.act('choose');
    expect(g.d.coins).toBe(balance);
    expect(g.d.heroes).toEqual([0, 1]);
    g.act('sleds');
    g.act('nextItem');
    g.act('choose');
    expect(g.panel).toBe('funds');
    expect(g.d.sled).toBe(0);
    g.act('back');
    g.d.level = 4;
    g.act('choose');
    expect(g.d.coins).toBe(balance);
    const restored = new Game();
    expect(restored.hero).toBe(1);
    expect(restored.sled).toBe(1);
    expect(restored.d.sleds).toEqual([0, 1]);
  });
});

describe('gear purchases and showcases', () => {
  it('prices launch gear and income independently across the first visual upgrade', () => {
    expect([0,1,2].map(i=>upgradePrice(i,0))).toEqual([50,50,100]);
    expect([0,1,2].map(i=>upgradePrice(i,4))).toEqual([190,190,505]);
    expect([0,1,2].map(i=>upgradePrice(i,5))).toEqual([270,270,760]);
    for(const slot of [0,1,2]){
      for(let rank=1;rank<32;rank++)expect(upgradePrice(slot,rank)).toBeGreaterThan(upgradePrice(slot,rank-1));
    }
  });

  it('returns from coin supplies to the workshop and handles an ad-assisted upgrade', () => {
    const g = new Game();
    g.d.gems = 6;
    g.d.coins = 0;
    g.act('upgrades');
    g.act('up-2');
    expect(g.panel).toBe('short');
    tapRow(g, 'bag');
    tapRow(g, 'coin');
    g.act('back');
    expect(g.panel).toBe('upgrades');
    const coins = g.d.coins;
    g.act('up-2');
    expect(g.d.coins).toBe(coins - upgradePrice(2, 0));
    expect(g.d.upgrades[2]).toBe(1);
    g.d.coins = 0;
    g.act('up-1');
    expect(g.panel).toBe('short');
    g.act('rankUp');
    g.act('skip');
    expect(g.d.upgrades[1]).toBe(0);
    g.act('rankUp');
    g.act('accept');
    g.act('accept');
    expect(g.panel).toBe('upgrades');
    expect(g.d.coins).toBe(0);
    expect(g.d.upgrades).toEqual([0, 1, 1, 0]);
  });

  it('sells standard gear from home past 20 purchases and showcases each fifth purchase', () => {
    const g = new Game();
    const { launchSpeed, drag } = g.ride;
    const gems = g.d.gems;
    g.d.coins = 1_000_000;
    for (let slot = 0; slot < 3; slot++) {
      expect(gearLevel(slot, g.d.upgrades[slot])).toBe(1);
      for (let rank = 0; rank < 21; rank++) {
        const balance = g.d.coins;
        g.act('up-' + slot);
        expect(g.d.coins).toBe(balance - upgradePrice(slot, rank));
        expect(g.d.upgrades[slot]).toBe(rank + 1);
        expect(g.panel).toBe('');
        if ((rank + 1) % 5 === 0) {
          expect(g.showcase).toBe(slot);
          expect(g.showAge).toBe(0);
          expect(g.displayRanks[slot]).toBe(rank);
          g.act('up-' + slot);
          expect(g.d.coins).toBe(balance - upgradePrice(slot, rank));
          g.update(1.3);
          expect(g.showcase).toBe(slot);
          expect(g.displayRanks[slot]).toBe(rank + 1);
          g.update(1.4);
        }
        expect(g.showcase).toBe(-1);
      }
    }
    expect(g.d.gems).toBe(gems);
    const restored = new Game();
    expect(restored.d.upgrades).toEqual([21, 21, 21, 0]);
    restored.act('go');
    fire(restored);
    expect(restored.ride.upgrades).toEqual(restored.d.upgrades);
    expect(restored.ride.launchSpeed).toBeGreaterThan(launchSpeed);
    expect(restored.ride.drag).toBeLessThan(drag);
    expect(restored.ride.rockets).toBe(0);
  });

  it('unlocks rockets with one crystal, refuses coins and stops charging at rank ten', () => {
    const g = new Game();
    const coins = g.d.coins;
    g.d.gems = 0;
    g.act('up-3');
    expect(g.panel).toBe('funds');
    expect(g.d.upgrades[3]).toBe(0);
    g.act('back');
    g.d.gems = 100;
    expect(upgradePrice(3, 0)).toBe(1);
    for (let rank = 0; rank < 10; rank++) {
      const gems = g.d.gems;
      g.act('up-3');
      expect(g.d.gems).toBe(gems - upgradePrice(3, rank));
      expect(g.d.upgrades[3]).toBe(rank + 1);
      expect(g.showcase).toBe(3);
      expect(g.showAge).toBe(0);
      g.update(3);
      expect(g.showcase).toBe(-1);
    }
    const gems = g.d.gems;
    g.act('up-3');
    expect(g.d.gems).toBe(gems);
    expect(g.d.coins).toBe(coins);
    expect(g.d.upgrades[3]).toBe(10);
    expect(g.showcase).toBe(-1);
    g.act('upgrades');
    expect(g.sheet().rows.find(row => row.id === 'up-3')?.disabled).toBe(true);
    const restored = new Game();
    expect(restored.d.upgrades[3]).toBe(10);
    restored.act('go');
    fire(restored);
    expect(restored.ride.rockets).toBe(1);
    restored.act('rocket');
    expect(restored.ride.boost).toBeGreaterThan(0);
    expect(restored.ride.rockets).toBe(0);
  });

  it('preserves previously paid rocket ranks above ten without allowing further purchases', () => {
    storage.raw = JSON.stringify({ upgrades: [21, 0, 0, 20] });
    const g = new Game();
    expect(g.d.upgrades).toEqual([21, 0, 0, 20]);
    const gems = g.d.gems;
    g.act('up-3');
    expect(g.d.gems).toBe(gems);
    expect(g.d.upgrades[3]).toBe(20);
    expect(g.showcase).toBe(-1);
  });

  it('rejects a duplicate crystal upgrade after leaving the purchase sheet', () => {
    const g = new Game();
    g.d.upgrades[0] = 19;
    g.d.coins = 0;
    g.d.gems = 200;
    g.act('upgrades');
    g.act('up-0');
    tapRow(g, 'gem');
    const gems = g.d.gems;
    expect(gems).toBeLessThan(200);
    g.act('payGem');
    expect(g.d.gems).toBe(gems);
    expect(g.d.upgrades[0]).toBe(20);
    expect(g.panel).toBe('rank');
    expect(g.sheet().rows[0].desc).toBe('达到 Lv.21');
  });
});
