import { describe, expect, it } from 'vitest';
import { ground, HALF_WIDTH, ICE_HALF_WIDTH, ICE_LENGTH, levelLength, METRES, MIN_POWER, Ride, type TrackItem } from '../src/ride';

// Small controlled courses exercise collision timing independently of the level layouts.
function course(items: Array<[TrackItem['kind'], number, number]>, upgrades: number[] = [], double = false) {
  const rider = new Ride(1, upgrades, double);
  rider.items.length = 0;
  for (const [kind, s, x] of items) rider.items.push({ kind, s, x, taken: false });
  return rider;
}

function coast(rider: Ride, hz = 60, flip = 0) {
  for (let i = 0; i < 100 * hz && rider.phase === 'run'; i++) rider.step(1 / hz, 0, flip);
  return rider;
}

// Use the visible coin trail and normal controls, including steering inertia.
function follow(r: Ride, flip = 1) {
  const line = r.items.filter(i => i.kind === 'coin' && i.y === undefined);
  let target = 0;
  r.launch(1, 0);
  if (r.rockets) r.rocket();
  for (let frame = 0; frame < 3000 && r.phase === 'run'; frame++) {
    while (target < line.length - 1 && line[target].s < r.s + 5) target++;
    r.step(1 / 30, .56 * (line[target].x - r.x) - .026 * r.vx, flip);
  }
  return r;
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
    expect(r.x).toBeGreaterThan(.2);
    expect(r.yaw).toBeLessThan(0);
    expect(r.drainEvents()).toEqual([{ kind: 'launch', value: 1 }]);
    expect(r.drainEvents()).toEqual([]);
  });

  it('steers promptly, banks into turns and never leaves the snow', () => {
    const r = course([]);
    r.launch(1, 0);
    r.step(.05, 1);
    expect(r.vx).toBeGreaterThan(3);
    expect(r.roll).toBeLessThan(0);
    r.step(.08, -1);
    expect(r.vx).toBeLessThan(0);
    for (let i = 0; i < 15; i++) r.step(.1, -1);
    expect(r.x).toBeLessThan(-6);
    expect(r.x).toBeGreaterThan(-HALF_WIDTH);
    expect(r.h).toBeCloseTo(ground(r.s, r.level));
  });

  it('repeats the same unsteered record from 10 to 144 Hz', () => {
    const outcomes = [10, 30, 60, 90, 144].map(hz => {
      const r = new Ride(1, [5, 6, 4, 0]);
      r.launch(1, 0);
      expect(Math.round(3.6 * r.speed)).toBe(53);
      coast(r, hz);
      expect(r.phase).toBe('stop');
      expect(r.distance).toBe(Math.floor(r.s * METRES));
      expect(Math.abs(r.distance - 430)).toBeLessThan(12);
      expect(Math.abs(r.time - 15)).toBeLessThan(.6);
      expect(r.coins).toBeGreaterThan(0);
      expect(r.tricks).toBe(0);
      const events = r.drainEvents();
      expect(events[events.length - 1].kind).toBe('stop');
      r.step(.1, 1, 1);
      expect(r.drainEvents()).toEqual([]);
      return [r.time, r.distance, r.s, r.coins, r.gems, r.airtime, events];
    });
    for (const outcome of outcomes) expect(outcome).toEqual(outcomes[0]);
  });

  it('limits rescue to one per run and keeps unbanked pickups intact', () => {
    const r = course([['coin', 6, 0], ['tree', 16, 0], ['tree', 100, 0]], [5, 6, 4, 0]);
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

  it('gives a novice a shorter run and extends it with either equipment upgrade', () => {
    function record(launch: number, sled: number) {
      const r = new Ride(1, [launch, sled, 0, 0]);
      r.launch(1, 0);
      coast(r);
      expect(r.phase).toBe('stop');
      return r.distance;
    }
    const starter = record(0, 0);
    expect(starter).toBeGreaterThan(150);
    expect(starter).toBeLessThan(300);
    for (let i = 0; i < 7; i++) {
      expect(record(i + 1, 6)).toBeGreaterThan(record(i, 6));
      expect(record(5, i + 1)).toBeGreaterThan(record(5, i));
    }
    const old = new Ride(1, [20, 20]);
    const next = new Ride(1, [21, 21]);
    const high = new Ride(1, [1e6, 1e6]);
    expect(next.launchSpeed).toBeGreaterThan(old.launchSpeed);
    expect(next.drag).toBeLessThan(old.drag);
    expect(high.launchSpeed).toBeLessThan(41);
    expect(high.drag).toBeGreaterThan(0);
  });

  it('lets the player extend a short run once without losing their record', () => {
    const r = new Ride();
    r.launch(1, 0);
    coast(r);
    const metres = r.distance;
    expect(r.revive()).toBe(true);
    expect(r.distance).toBe(metres);
    coast(r);
    expect(r.distance).toBeGreaterThan(metres);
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
    expect(base.rocket()).toBe(false);
    expect(rocket.speed).toBeGreaterThan(base.speed);
    expect(rocket.boost).toBeGreaterThan(base.boost);
  });
});

describe('air control and pickups', () => {
  it('carries 10% income fractions across pickups and emits the credited amounts', () => {
    for (const rank of [0, 1, 4, 13, 28]) {
      const items: Array<[TrackItem['kind'], number, number]> = Array.from(
        { length: 50 }, (_, i) => ['coin', i + 1, 0]);
      const r = course(items, [5, 6, rank]);
      r.launch(1, 0);
      coast(r);
      expect(r.coins).toBe(50 + rank * 5);
      expect(r.drainEvents().filter(e => e.kind === 'coin').reduce((sum, e) => sum + e.value, 0)).toBe(r.coins);
    }
  });

  it('makes an ice strip useful only when riding on it', () => {
    const a = course([]), b = course([]);
    const ice = a.ice[0];
    a.x = ice.x;
    b.x = ice.x - ICE_HALF_WIDTH - .1;
    for (const r of [a, b]) r.launch(1, 0);
    while (a.s < ice.s && a.phase === 'run') {
      a.step(1 / 60);
      b.step(1 / 60);
    }
    expect(a.onIce).toBe(true);
    expect(b.onIce).toBe(false);
    expect(a.speed).toBeGreaterThan(b.speed);
    expect(a.jump()).toBe(true);
    expect(a.onIce).toBe(false);
    coast(a);
    coast(b);
    expect(a.distance).toBeGreaterThan(b.distance);
  });

  it('supports directed flips, returns upright and pays only for full turns', () => {
    for (const flip of [-1, 0, 1]) {
      const r = course([['ramp', 15, 0]]);
      r.launch(1, 0);
      let peak = 0;
      let rotation = 0;
      // The starter sling reaches the take-off lip at roughly 1.45 s.
      for (let i = 0; i < 200; i++) {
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
      const r = course([[kind, 7, 0]]);
      r.launch(1, 0);
      expect(r.jump()).toBe(true);
      expect(r.jump()).toBe(false);
      coast(r);
      expect(r.phase).toBe(kind === 'rock' ? 'stop' : 'crash');
    }
  });

  it('pulls only currency into a magnet and expires after five seconds', () => {
    const r = course([['magnet', 5, 0], ['coin', 8, -5], ['gem', 11, 5],
      ['chest', 15, -5], ['coin', 140, 4]]);
    r.launch(1, 0);
    coast(r);
    expect([r.coins, r.gems, r.chests, r.magnet]).toEqual([1, 1, 0, 0]);
  });

  it('requires the rocket upgrade, caps old saves at 10 and doubles only unlocked rockets', () => {
    for (const double of [false, true]) {
      const r = new Ride(1, [], double);
      expect(r.rockets).toBe(0);
      r.launch(1, 0);
      expect(r.rocket()).toBe(false);
      expect(new Ride(1, [0, 0, 0, 1], double).rockets).toBe(double ? 2 : 1);
    }
    function activation(rank: number) {
      const r = new Ride(1, [0, 0, 0, rank]);
      r.launch(1, 0);
      expect(r.rocket()).toBe(true);
      return [r.speed, r.boost, r.upgrades[3]];
    }
    expect(activation(20)).toEqual(activation(10));
    expect(activation(10)[0]).toBeGreaterThan(activation(1)[0]);
  });

  it('protects the board at full boost and cannot burn both rockets at once', () => {
    const r = course([['tree', 4, 0], ['rock', 15, 0], ['boost', 85, 0], ['tree', 90, 0]], [0, 0, 0, 1], true);
    r.launch(1, 0);
    expect(r.rocket()).toBe(true);
    expect(r.rocket()).toBe(false);
    expect(r.rockets).toBe(1);
    for (let i = 0; i < 10; i++) r.step(.2);
    expect(r.rocket()).toBe(true);
    coast(r);
    expect(r.phase).toBe('stop');
    expect(r.rockets).toBe(0);
    expect(r.items.every(item => item.taken)).toBe(true);
  });
});

describe('course progression', () => {
  it('rewards steering and optional tricks without a shortcut past the first map', () => {
    const u = [5, 6, 4, 0];
    const straight = new Ride(1, u);
    straight.launch(1, 0);
    coast(straight);
    const route = follow(new Ride(1, u), 0);
    const stunts = follow(new Ride(1, u), 1);
    expect(route.tricks).toBe(0);
    expect(stunts.tricks).toBeGreaterThan(0);
    expect(route.distance).toBeGreaterThan(straight.distance);
    expect(stunts.distance).toBeGreaterThan(route.distance);
    expect(stunts.phase).toBe('stop');
    const novice = new Ride();
    novice.launch(1, 0);
    for (let i = 0; i < 3000 && novice.phase === 'run'; i++) {
      novice.jump();
      novice.step(1 / 30, 0, 1);
    }
    expect(novice.phase).toBe('stop');
    expect(novice.distance).toBeLessThan(stunts.distance);
  });

  it('can finish by improving the board and sling, with or without rockets and flips', () => {
    for (const r of [follow(new Ride(1, [10, 10, 4, 1])), follow(new Ride(1, [15, 15, 4, 1]), 0),
      follow(new Ride(1, [30, 30, 4, 0]))]) {
      expect(r.phase).toBe('finish');
      expect(r.distance).toBe(3280);
      expect(r.chests).toBe(1);
      expect(r.revived).toBe(false);
      expect(r.revive()).toBe(false);
      const events = r.drainEvents();
      expect(events[events.length - 1].kind).toBe('finish');
    }
  });

  it('leaves a viable coin trail on every map within the world budget', () => {
    for (let level = 1; level <= 100; level++) {
      const r = new Ride(level, [20, 20, 4, 1]);
      const retry = new Ride(level);
      expect(r.items).toEqual(retry.items);
      expect(r.ice).toEqual(retry.ice);
      expect(r.length).toBe(levelLength(level));
      expect(r.length).toBeGreaterThanOrEqual(820);
      expect(r.length).toBeLessThanOrEqual(1200);
      expect(r.ice.length).toBeLessThanOrEqual(14);
      for (let i = 1; i < r.ice.length; i++) {
        expect(r.ice[i].s - r.ice[i - 1].s).toBeGreaterThanOrEqual(90);
      }
      expect(r.ice.every(i => i.s + ICE_LENGTH / 2 < r.length)).toBe(true);
      follow(r);
      expect(r.phase, 'level ' + level + ' at ' + r.distance + ' m').toBe('finish');
      expect(r.chests, 'chest on level ' + level).toBe(1);
      expect(r.distance).toBe(r.length * METRES);
    }
  });
});
