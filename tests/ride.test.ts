import { describe, expect, it } from 'vitest';
import { ground, HALF_WIDTH, levelLength, MIN_POWER, Ride, type TrackItem } from '../src/ride';

// Small controlled courses exercise collision timing independently of the level layouts.
function course(items: Array<[TrackItem['kind'], number, number]>, upgrades: number[] = [], double = false) {
  const rider = new Ride(1, upgrades, double);
  rider.items.length = 0;
  for (const [kind, s, x] of items) rider.items.push({ kind, s, x, taken: false });
  return rider;
}

function coast(rider: Ride, hz = 60, flip = 0) {
  for (let i = 0; i < 60 * hz && rider.phase === 'run'; i++) rider.step(1 / hz, 0, flip);
  return rider;
}

describe('slingshot and board', () => {
  it('rejects misfires and spends a launch only once', () => {
    const r = new Ride();
    expect(r.jump()).toBe(false);
    expect(r.rocket()).toBe(false);
    expect(r.launch(MIN_POWER - .001, 0)).toBe(false);
    expect(r.launch(NaN, 0)).toBe(false);
    expect(r.launch(1, NaN)).toBe(false);
    r.step(.2);
    expect(r.time).toBe(0);
    expect(r.drainEvents()).toEqual([]);
    expect(r.launch(1, .6)).toBe(true);
    expect(r.launch(1, 0)).toBe(false);
    r.step(.1);
    expect(r.x).toBeGreaterThan(.3);
    expect(r.yaw).toBeLessThan(0);
    expect(r.drainEvents()).toEqual([{ kind: 'launch', value: 1 }]);
    expect(r.drainEvents()).toEqual([]);
  });

  it('steers promptly, banks into turns and never leaves the snow', () => {
    const r = course([]);
    r.launch(1, 0);
    r.step(.05, 1);
    expect(r.vx).toBeGreaterThan(4);
    expect(r.roll).toBeLessThan(0);
    r.step(.08, -1);
    expect(r.vx).toBeLessThan(0);
    for (let i = 0; i < 15; i++) r.step(.1, -1);
    expect(r.x).toBeLessThan(-6);
    expect(r.x).toBeGreaterThan(-HALF_WIDTH);
    expect(r.h).toBeCloseTo(ground(r.s, r.level));
  });

  it('resolves the first downhill course identically from 10 to 144 Hz', () => {
    const outcomes = [10, 30, 60, 90, 144].map(hz => {
      const r = new Ride();
      r.launch(1, 0);
      coast(r, hz);
      expect(r.phase).toBe('finish');
      expect(r.s).toBe(r.length);
      expect(r.coins).toBeGreaterThan(20);
      expect(r.gems).toBeGreaterThan(0);
      expect(r.chests).toBe(1);
      expect(r.airtime).toBeGreaterThan(2);
      expect(r.revive()).toBe(false);
      const events = r.drainEvents();
      expect(events[events.length - 1].kind).toBe('finish');
      r.step(.1, 1, 1);
      expect(r.drainEvents()).toEqual([]);
      return [r.time, r.coins, r.gems, r.airtime, events];
    });
    for (const outcome of outcomes) expect(outcome).toEqual(outcomes[0]);
  });

  it('limits rescue to one per run and keeps unbanked pickups intact', () => {
    const r = course([['coin', 6, 0], ['tree', 16, 0], ['tree', 100, 0]]);
    r.launch(1, 0);
    coast(r);
    expect(r.phase).toBe('crash');
    expect(r.coins).toBe(1);
    const mark = r.s;
    expect(r.revive()).toBe(true);
    expect(r.s).toBe(mark);
    expect(r.shield).toBeGreaterThan(0);
    expect(r.coins).toBe(1);
    coast(r);
    expect(r.phase).toBe('crash');
    expect(r.s).toBeGreaterThan(95);
    expect(r.revive()).toBe(false);
  });

  it('upgrades launch impulse, glide, income and thrust independently', () => {
    function travel(upgrades: number[]) {
      const r = course([['coin', 3, 0], ['coin', 7, 0], ['coin', 11, 0]], upgrades);
      r.launch(.48, 0);
      return coast(r);
    }
    const base = travel([]);
    expect(base.phase).toBe('stop');
    expect(travel([4]).s).toBeGreaterThan(base.s);
    expect(travel([0, 4]).s).toBeGreaterThan(base.s);
    const rich = travel([0, 0, 4]);
    expect(rich.coins).toBeGreaterThan(base.coins);
    expect(rich.s).toBe(base.s);
    expect(base.revive()).toBe(true);
    const rocket = course([], [0, 0, 0, 5]);
    rocket.launch(.91, 0);
    rocket.rocket();
    base.rocket();
    expect(rocket.speed).toBeGreaterThan(base.speed);
    expect(rocket.boost).toBeGreaterThan(base.boost);
  });
});

describe('air control and pickups', () => {
  it('supports directed flips, returns upright and pays only for full turns', () => {
    for (const flip of [-1, 0, 1]) {
      const r = course([['ramp', 15, 0]]);
      r.launch(1, 0);
      let peak = 0;
      let rotation = 0;
      for (let i = 0; i < 150; i++) {
        r.step(1 / 60, 0, flip);
        peak = Math.max(peak, r.h - ground(r.s, r.level));
        rotation = Math.max(rotation, r.pitch * flip);
      }
      expect(peak).toBeGreaterThan(3);
      expect(r.airborne).toBe(false);
      expect(Math.abs(r.pitch)).toBeLessThan(.2);
      const events = r.drainEvents().map(e => e.kind);
      expect(events.filter(k => k === 'ramp')).toHaveLength(1);
      expect(events.filter(k => k === 'land')).toHaveLength(1);
      if (flip) {
        expect(rotation).toBeGreaterThan(5);
        expect(r.tricks).toBeGreaterThan(0);
        expect(r.coins).toBeGreaterThan(0);
      } else {
        expect(r.tricks).toBe(0);
        expect(r.coins).toBe(0);
      }
    }
  });

  it('can jump a rock but cannot double-jump or pass through a tall tree', () => {
    for (const kind of ['rock', 'tree'] as const) {
      const r = course([[kind, 10, 0]]);
      r.launch(1, 0);
      expect(r.jump()).toBe(true);
      expect(r.jump()).toBe(false);
      coast(r);
      expect(r.phase).toBe(kind === 'rock' ? 'finish' : 'crash');
    }
  });

  it('pulls only currency into a magnet and expires after five seconds', () => {
    const r = course([['magnet', 5, 0], ['coin', 8, -5], ['gem', 11, 5],
      ['chest', 15, -5], ['coin', 140, 4]]);
    r.launch(1, 0);
    coast(r);
    expect([r.coins, r.gems, r.chests, r.magnet]).toEqual([1, 1, 0, 0]);
  });

  it('protects the board at full boost and cannot burn both rockets at once', () => {
    const r = course([['tree', 4, 0], ['rock', 15, 0], ['boost', 85, 0], ['tree', 90, 0]], [], true);
    r.launch(1, 0);
    expect(r.rocket()).toBe(true);
    expect(r.rocket()).toBe(false);
    expect(r.rockets).toBe(1);
    for (let i = 0; i < 10; i++) r.step(.2);
    expect(r.rocket()).toBe(true);
    coast(r);
    expect(r.phase).toBe('finish');
    expect(r.rockets).toBe(0);
    expect(r.items.every(item => item.taken)).toBe(true);
  });
});

describe('course progression', () => {
  it.each([0, 20])('leaves a viable line through all gates at equipment rank %i', rank => {
    // Follow the visible ground coin trail at 30 Hz using the public controls.
    // No teleports, purchased consumables, invincibility or rescue.
    for (let level = 1; level <= 100; level++) {
      const r = new Ride(level, [rank, rank, rank, rank]);
      expect(r.items).toEqual(new Ride(level).items);
      expect(r.length).toBe(levelLength(level));
      const line = r.items.filter(item => item.kind === 'coin' && item.y === undefined);
      let target = 0;
      r.launch(1, 0);
      for (let frame = 0; frame < 1800 && r.phase === 'run'; frame++) {
        while (target < line.length - 1 && line[target].s < r.s + 6) target++;
        if (r.speed < 13) r.rocket();
        r.step(1 / 30, .55 * (line[target].x - r.x) - .02 * r.vx, 1);
      }
      expect(r.phase, 'level ' + level + ' at ' + r.s + ' m').toBe('finish');
      expect(r.chests, 'chest on level ' + level).toBe(1);
    }
  });
});
