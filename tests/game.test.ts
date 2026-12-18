import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game, type Mode } from '../src/game';
import { MAX_TICKETS } from '../src/meta';
import { HALF_WIDTH, MIN_POWER } from '../src/ride';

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

function tapRow(game: Game, icon: string) {
  const row = game.sheet().rows.find(row => row.icon === icon && row.id && !row.disabled);
  expect(row?.id, game.panel + ' / ' + icon).toBeTruthy();
  game.act(row!.id!);
}

describe('launch, interruption and recovery', () => {
  it('charges the chosen tickets and double rocket only on the first valid release', () => {
    const g = new Game();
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
    expect(g.d.tickets).toBe(MAX_TICKETS - 3);
    expect(g.d.doubles).toBe(0);
    expect(g.mode).toBe('run');
    const restored = new Game();
    expect(restored.d.tickets).toBe(MAX_TICKETS - 3);
    expect(restored.d.doubles).toBe(0);
    expect(restored.d.runs).toBe(0);
  });

  it('leaves the launcher usable after returning from ticket supplies', () => {
    const g = new Game();
    g.d.tickets = 1;
    g.act('go');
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
    g.update(.01);
    expect(g.panel).toBe('empty');
    vi.setSystemTime(start + g.meta.waitSeconds * 1000);
    g.update(.6);
    expect(g.panel).toBe('');
    expect(g.d.tickets).toBe(1);
    fire(g);
    expect(g.mode).toBe('run');
  });

  it('freezes physics while paused or backgrounded and never refunds an abandoned run', () => {
    const g = new Game();
    g.act('go');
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
    fire(g);
    // Place two obstacles at the edge, separated by more than the rescue shield's range.
    const x = HALF_WIDTH - .6;
    g.ride.items.length = 0;
    g.ride.items.push({ kind: 'tree', s: 30, x, taken: false }, { kind: 'rock', s: 106, x, taken: false });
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
    expect(g.ride.s).toBeGreaterThan(100);
    expect(g.d.tickets).toBe(MAX_TICKETS - 1);
    expect(g.d.runs).toBe(1);
    expect(g.d.level).toBe(1);
  });

  it('allows ending a stalled run without a rescue and settles exactly once', () => {
    const g = new Game();
    g.act('go');
    fire(g, MIN_POWER);
    runUntil(g, 'rescue');
    expect(g.ride.phase).toBe('stop');
    const before = g.d.coins;
    const earned = g.summary().coins;
    g.act('end');
    g.act('end');
    g.update(2);
    expect(g.mode).toBe('result');
    expect(g.d.coins).toBe(before + earned);
    expect(g.d.runs).toBe(1);
    expect(g.d.best[1]).toBe(Math.floor(g.ride.s));
  });
});

describe('tally and long-term progress', () => {
  it('credits a real finish once and only triples coins once, including after repeated callbacks', () => {
    const g = new Game();
    const { coins, gems, chests } = g.d;
    g.act('go');
    g.act('more');
    fire(g);
    runUntil(g, 'result');
    const earned = g.summary();
    expect(earned.win).toBe(true);
    expect(earned.tickets).toBe(2);
    expect(earned.gems).toBe(g.ride.gems * 2);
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
    expect(g.d.bank).toBe(Math.max(5, Math.floor(earned.coins * 3 / 4)));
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
    g.act('routes');
    g.act('earlier');
    tapRow(g, 'snow');
    expect(g.ride.level).toBe(1);
    fire(g);
    runUntil(g, 'result');
    expect(g.bonus).toBe(3);
    const paid = g.d.coins;
    g.act('triple');
    expect(g.d.coins).toBe(paid);
    expect(g.d.level).toBe(4);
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

  it('returns from coin supplies to the workshop and handles an ad-assisted upgrade', () => {
    const g = new Game();
    g.d.coins = 0;
    g.act('upgrades');
    g.act('up-2');
    expect(g.panel).toBe('short');
    tapRow(g, 'bag');
    tapRow(g, 'coin');
    g.act('back');
    expect(g.panel).toBe('upgrades');
    g.act('up-2');
    expect(g.d.upgrades[2]).toBe(1);
    g.d.coins = 0;
    g.act('up-3');
    g.act('rankUp');
    g.act('accept');
    expect(g.panel).toBe('upgrades');
    expect(g.d.upgrades).toEqual([0, 0, 1, 1]);
  });

  it('caps all four upgrades at level 20 and applies the resulting equipment on launch', () => {
    const g = new Game();
    g.d.coins = 100000;
    g.act('upgrades');
    for (let slot = 0; slot < 4; slot++) {
      for (let n = 1; n <= 20; n++) {
        g.act('up-' + slot);
        if (n % 5 === 0) {
          expect(g.panel).toBe('rank');
          g.act('back');
        }
      }
      const balance = g.d.coins;
      expect(g.sheet().rows[slot].disabled).toBe(true);
      g.act('up-' + slot);
      expect(g.d.coins).toBe(balance);
    }
    const restored = new Game();
    expect(restored.d.upgrades).toEqual([20, 20, 20, 20]);
    restored.act('go');
    fire(restored);
    expect(restored.ride.launchSpeed).toBeCloseTo(37);
    expect(restored.ride.drag).toBeCloseTo(.92);
    restored.act('rocket');
    expect(restored.ride.boost).toBeGreaterThan(4);
  });

  it('rejects a duplicate crystal upgrade after leaving the purchase sheet', () => {
    const g = new Game();
    g.d.upgrades[0] = 19;
    g.d.gems = 200;
    g.act('upgrades');
    g.act('up-0');
    tapRow(g, 'gem');
    const gems = g.d.gems;
    g.act('payGem');
    expect(g.d.gems).toBe(gems);
    expect(g.d.upgrades[0]).toBe(20);
    expect(g.panel).toBe('rank');
  });
});
