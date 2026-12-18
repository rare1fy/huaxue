// x points right, s measures travel along -Z. Keep all scene positions,
// physics and velocities in world units. Only records and the odometer
// use the trail's display scale. Angles are radians.
export const METRES = 4;
export const ICE_HALF_WIDTH = 1.8;
export const ICE_LENGTH = 18;
export const HALF_WIDTH = 8;
export const RAMP_LENGTH = 4;
export const RAMP_HEIGHT = 1.4;
export const RAMP_HALF_WIDTH = 2;
export const MIN_POWER = .12;

export type TrackItem = {
  kind: 'coin' | 'gem' | 'chest' | 'magnet' | 'boost' | 'ramp' | 'rock' | 'tree';
  x: number;
  s: number;
  y?: number; // pickup centre above ground, defaults to .9 m
  taken: boolean;
};
export type RidePhase = 'ready' | 'run' | 'finish' | 'stop' | 'crash';
export type RideEvent = {
  kind: Exclude<TrackItem['kind'], 'rock' | 'tree'> | 'launch' | 'jump' | 'land' |
    'trick' | 'rocket' | 'revive' | 'finish' | 'crash' | 'stop';
  value: number;
  magnetic?: boolean;
};

const TICK = 1 / 120;
const TAU = Math.PI * 2;
const MAX_SPEED = 41;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const smooth = (u: number) => u * u * (3 - 2 * u);

export function ground(s: number, level: number): number {
  // The launch deck is flat. Low rollers in sight of the start give way
  // to long swells beyond the first bend. A hill can return some speed.
  const roll = smooth(clamp(s / 20, 0, 1));
  const hills = smooth(clamp((s - 120) / 90, 0, 1));
  return roll * (.36 * Math.sin(s * .052 + level) + .12 * Math.sin(s * .128 + level * .7)) +
    hills * (1.5 + Math.min(level, 10) * .085) * Math.sin(s * (.032 + (level % 5) * .003) + level);
}

function levelNumber(n: number) {
  return Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1;
}

export function levelLength(level: number): number {
  return Math.min(1200, 820 + 38 * (levelNumber(level) - 1));
}

// Keep the first fork within reach of starter gear. Taking the inside line
// earns a magnet, the outside line leads to a short ice run and a boost.
// Fixed layouts make a record reproducible across retries and upgrades.
function makeTrack(level: number, ice: { x: number; s: number }[]): TrackItem[] {
  const length = levelLength(level);
  const items: TrackItem[] = [];
  let seed = Math.imul(level, 0x1bf5a9c3);
  function pick() {
    seed = Math.imul(seed, 1664525) + 1013904223;
    return (seed >>> 0) / 4294967296;
  }
  function add(kind: TrackItem['kind'], x: number, s: number, y?: number) {
    items.push({ kind, x, s, y, taken: false });
  }
  function ramp(x: number, s: number, span: number) {
    add('ramp', x, s);
    for (let j = 1; j <= 5; j++) {
      const t = j / 6;
      add(j === 3 ? 'gem' : 'coin', x, s + span * t, 2.25 - t + 11 * t * (1 - t));
    }
  }
  const side = level % 2 ? 4.2 : -4.2;
  for (let j = 0; j < 5; j++) add('coin', side * smooth(j / 4), 5 + 4 * j);
  add('magnet', 0, 21);
  ice.push({ x: side, s: 28 });
  for (let s = 25; s < 55; s += 5) add('coin', side, s);
  add('gem', side, 55);
  add('boost', side, 61);
  add('coin', side, 67);
  ramp(-side, 35, 13);

  const count = Math.floor((length - 95) / 98);
  const span = (length - 95) / count;
  let prev = side;
  for (let i = 0; i < count; i++) {
    const start = 70 + span * i;
    // The coin trail marks an optional route past a single obstacle.
    // Keep ample snow to either side, with no walls or mandatory gates.
    const x = prev ? (i > 0 && pick() < .29 ? prev : 0) : (pick() < .5 ? side : -side);
    const alternate = x ? -x : (pick() < .5 ? side : -side);
    const beat = (i + level - 1) % 3;
    const iceLane = beat === 1 ? alternate : x;
    for (let j = 0; j < 7; j++) {
      add('coin', prev + (x - prev) * smooth((j + 1) / 7), start + 4 + j * 5);
    }
    if (i || level > 1) {
      let block = x && (i > 1 || level > 2) && pick() < .72 ? 0 : alternate;
      if (block === iceLane) block = x ? 0 : -alternate;
      add(pick() < .55 ? 'rock' : 'tree', block, start + 41);
    }
    if (level > 3 && i > 1 && pick() < .65) {
      add('rock', alternate, start + 75);
    } else {
      add('gem', alternate, start + 78);
    }
    const special = i === count - 1 ? 'chest' : beat === 1 ? 'magnet' : 'gem';
    add(special, x, start + 41);
    ice.push({ x: iceLane, s: start + 51 });
    for (let j = 0; j < 3; j++) add('coin', x, start + 48 + 6 * j);
    if (beat === 0) {
      ramp(x, start + 69, 28);
    } else {
      add('boost', beat === 1 ? x : alternate, start + 68);
      for (let s = 76; s < span; s += 6) add('coin', x, start + s);
    }
    prev = x;
  }
  for (let j = 0; j < 4; j++) add(j === 3 ? 'gem' : 'coin', prev, length - 16 + j * 4);
  return items.sort((a, b) => a.s - b.s);
}

export class Ride {
  phase: RidePhase = 'ready';
  readonly level: number;
  readonly upgrades: readonly number[];
  readonly length: number;
  readonly items: TrackItem[];
  readonly ice: readonly { x: number; s: number }[];
  onIce = false;
  get distance() { return Math.floor(this.s * METRES); }
  x = 0;
  s = 0;
  h = 0;
  vx = 0;
  speed = 0;
  vy = 0;
  roll = 0;
  pitch = 0;
  yaw = 0;
  coins = 0;
  gems = 0;
  chests = 0;
  tricks = 0;
  airtime = 0;
  rockets: number;
  magnet = 0;
  boost = 0;
  shield = 0;
  jumpCooldown = 0;
  airborne = false;
  revived = false;
  time = 0;

  readonly launchSpeed: number;
  readonly drag: number;
  private readonly incomeTenths: number;
  private readonly rocketLevel: number;
  private events: RideEvent[] = [];
  private remainder = 0;
  private firstItem = 0;
  private firstIce = 0;
  private fromRamp = false;
  private flight = 0;
  private flips = 0;
  private spin = 0;
  private pitchBase = 0;
  private jumpBuffer = 0;
  private coinUnits = 0;

  constructor(level = 1, upgrades: readonly number[] = [], doubleRocket = false) {
    this.level = levelNumber(level);
    this.length = levelLength(this.level);
    const ice: { x: number; s: number }[] = [];
    this.items = makeTrack(this.level, ice);
    this.ice = ice;
    const rank = (idx: number) => Number.isSafeInteger(upgrades[idx]) ? Math.max(0, upgrades[idx]) : 0;
    // Rank zero is the starter kit. Give each upgrade a marginal benefit
    // without unbounded launch velocity or friction ever reaching zero.
    this.launchSpeed = 11.35 + 24 * (rank(0) / (30.6 + rank(0)));
    this.drag = .26 + 1.015 / (1 + rank(1) / 16);
    this.incomeTenths = 10 + rank(2);
    this.rocketLevel = Math.min(10, rank(3));
    this.upgrades = [rank(0), rank(1), rank(2), this.rocketLevel];
    this.rockets = this.rocketLevel > 0 ? (doubleRocket ? 2 : 1) : 0;
  }

  private emit(kind: RideEvent['kind'], value = 1, magnetic = false) {
    this.events.push(magnetic ? { kind, value, magnetic } : { kind, value });
  }

  drainEvents(): RideEvent[] {
    return this.events.splice(0);
  }

  launch(power: number, aim: number): boolean {
    if (this.phase !== 'ready' || !Number.isFinite(power + aim) || power < MIN_POWER) return false;
    const angle = clamp(aim, -1, 1) * .39;
    const impulse = this.launchSpeed * (.16 + .84 * Math.min(power, 1));
    this.phase = 'run';
    this.vx = impulse * Math.sin(angle);
    this.speed = impulse * Math.cos(angle);
    this.yaw = -angle;
    this.emit('launch');
    return true;
  }

  rocket(): boolean {
    if (this.phase !== 'run' || this.rockets < 1 || this.boost > 0) return false;
    this.rockets--;
    this.boost = 1.25 + .16 * this.rocketLevel;
    this.speed = Math.min(MAX_SPEED, this.speed + 3 + this.rocketLevel * .66);
    this.emit('rocket');
    return true;
  }

  jump(): boolean {
    if (this.phase !== 'run' || this.jumpCooldown > .12) return false;
    if (this.airborne || this.jumpCooldown > 0) {
      if (this.airborne && (this.vy > 0 || this.h - ground(this.s, this.level) > -this.vy * .12)) return false;
      this.jumpBuffer = .12;
    } else {
      this.takeOff(false);
    }
    return true;
  }

  revive(): boolean {
    if (this.revived || (this.phase !== 'crash' && this.phase !== 'stop')) return false;
    this.revived = true;
    this.phase = 'run';
    this.h = ground(this.s, this.level);
    this.airborne = false;
    this.speed = this.launchSpeed * .91;
    this.remainder = 0;
    this.vx = this.vy = this.spin = this.jumpBuffer = this.jumpCooldown = 0;
    this.roll = this.yaw = this.pitch = this.pitchBase = 0;
    this.shield = 2;
    this.emit('revive');
    return true;
  }

  private takeOff(ramp: boolean) {
    this.onIce = false;
    this.fromRamp = ramp;
    this.vy = ramp ? 8.55 + Math.min(25, this.speed) * .021 : 8.7;
    this.jumpCooldown = ramp ? .67 : 1.52;
    this.airborne = true;
    this.flight = this.flips = this.spin = this.jumpBuffer = 0;
    this.emit(ramp ? 'ramp' : 'jump');
  }

  private end(phase: 'finish' | 'crash' | 'stop') {
    this.phase = phase;
    this.onIce = false;
    this.vx = this.vy = this.speed = 0;
    this.emit(phase);
  }

  private reward(units: number, magnetic = false) {
    this.coinUnits += units;
    // Apply the 10% increments to the whole run, carrying partial coins.
    const total = Math.floor(this.coinUnits * this.incomeTenths / 10);
    this.emit('coin', total - this.coins, magnetic);
    this.coins = total;
  }

  private touch(item: TrackItem) {
    item.taken = true;
    switch (item.kind) {
      case 'tree':
      case 'rock':
        if (this.boost > 0 || this.shield > 0) this.reward(2);
        else {
          item.taken = false; // keep the obstacle visible during the crash
          this.end('crash');
        }
        break;
      case 'coin': this.reward(1, this.magnet > 0); break;
      case 'gem': this.gems++; this.emit('gem', 1, this.magnet > 0); break;
      case 'chest': this.chests++; this.emit('chest'); break;
      case 'magnet': this.magnet = 5; this.emit('magnet'); break;
      case 'boost':
        this.boost = Math.max(this.boost, .72);
        this.speed = Math.min(MAX_SPEED, this.speed + 2.35);
        this.emit('boost');
        break;
    }
  }

  private contacts() {
    while (this.firstItem < this.items.length && this.items[this.firstItem].s < this.s - 6) this.firstItem++;
    let ramp = 0;
    for (let i = this.firstItem; i < this.items.length; i++) {
      const item = this.items[i];
      const ds = item.s - this.s;
      if (ds > 6) break;
      if (item.taken) continue;
      const dx = item.x - this.x;
      if (item.kind === 'ramp') {
        if (this.airborne || Math.abs(dx) > RAMP_HALF_WIDTH || ds > RAMP_LENGTH || ds < -this.speed * TICK) continue;
        ramp = RAMP_HEIGHT * (1 - Math.max(0, ds) / RAMP_LENGTH);
        this.h = ground(this.s, this.level) + ramp;
        if (ds <= 0) {
          item.taken = true;
          this.takeOff(true);
        }
        continue;
      }
      if (item.kind === 'rock' || item.kind === 'tree') {
        const rock = item.kind === 'rock';
        if (dx * dx + ds * ds > (rock ? 1.4 ** 2 : 1)) continue;
        if (this.h - ground(item.s, this.level) >= (rock ? 1.1 : 3.4)) continue;
      } else {
        const radius = this.magnet > 0 && (item.kind === 'coin' || item.kind === 'gem') ? 6 : 1.3;
        if (dx * dx + ds * ds > radius * radius) continue;
        const dy = this.h + .9 - (ground(item.s, this.level) + (item.y ?? .9));
        if (Math.abs(dy) > radius) continue;
      }
      this.touch(item);
      if (this.phase !== 'run') break;
    }
    return ramp;
  }

  private fly(flip: number, floor: number) {
    this.airtime += TICK;
    this.flight += TICK;
    // Gentle apex, quicker descent. Reserve enough landing time to finish a
    // full rotation even if the player releases as soon as a trick begins.
    const gravity = Math.abs(this.vy) < 1.25 ? 12 : this.vy > 0 ? 17 : 23;
    this.vy -= gravity * TICK;
    this.h += this.vy * TICK;
    const turnDuration = .54;
    const clearance = this.h - floor;
    if (!this.spin && Math.abs(flip) > .3 &&
        clearance + this.vy * turnDuration - 10.5 * turnDuration ** 2 > .4) {
      this.spin = Math.sign(flip) * TICK / turnDuration;
    } else if (this.spin) {
      this.spin += Math.sign(this.spin) * TICK / turnDuration;
      if (Math.abs(this.spin) >= 1) {
        this.spin = 0;
        this.tricks++;
        this.emit('trick', ++this.flips);
        this.reward(3 * this.flips);
      }
    }
    if (clearance <= 0 && this.vy < 0) {
      this.h = floor;
      this.vy = this.spin = 0;
      this.airborne = false;
      // A ramp returns more energy than a standing jump. Repeated hops
      // can earn coins, but cannot replace a better board.
      this.speed = Math.min(MAX_SPEED, this.speed + this.flips * (this.fromRamp ? 1.25 : .18));
      this.emit('land', this.flight);
    }
  }

  private tick(steer: number, flip: number) {
    this.time += TICK;
    this.boost = Math.max(0, this.boost - TICK);
    this.magnet = Math.max(0, this.magnet - TICK);
    this.shield = Math.max(0, this.shield - TICK);
    this.jumpCooldown = Math.max(0, this.jumpCooldown - TICK);
    if (this.jumpBuffer > 0 && !this.airborne && this.jumpCooldown === 0) this.takeOff(false);
    this.jumpBuffer = Math.max(0, this.jumpBuffer - TICK);
    const input = Math.sign(steer) * Math.pow(Math.max(0, Math.abs(steer) - .08) / .92, 1.3);
    const targetX = input * Math.min(12, 4 + this.speed * .36, this.speed * 1.3);
    const coasting = this.time < .34 && input === 0;
    const response = coasting ? 2.5 : this.airborne ? 6.5 : targetX * this.vx < 0 ? 16 : 10;
    this.vx += (targetX - this.vx) * response * TICK;
    this.x += this.vx * TICK;
    if (Math.abs(this.x) > HALF_WIDTH - .55) {
      this.x = Math.sign(this.x) * (HALF_WIDTH - .55);
      this.vx = 0;
    }
    const floor = ground(this.s, this.level);
    const slope = ground(this.s + 1, this.level) - floor;
    while (this.firstIce < this.ice.length && this.ice[this.firstIce].s + ICE_LENGTH / 2 < this.s) this.firstIce++;
    const ice = this.ice[this.firstIce];
    this.onIce = !this.airborne && !!ice && this.s >= ice.s - ICE_LENGTH / 2 && Math.abs(ice.x - this.x) <= ICE_HALF_WIDTH;
    const friction = this.drag * (this.onIce ? .22 : 1);
    // Ease the last few metres into a stop, keeping full launch resistance
    // at speed. A steep descent can still overcome this resistance.
    const coast = .55 + .45 * smooth(clamp((this.speed - .52) / 4, 0, 1));
    const loss = (friction + .24 * Math.abs(input) + (this.airborne ? 0 : slope * 7)) * coast;
    this.speed = clamp(this.speed + (this.boost > 0 ? 1.4 : -loss) * TICK, 0, MAX_SPEED);
    this.s = Math.min(this.length, this.s + this.speed * TICK);
    const newFloor = ground(this.s, this.level);
    if (this.airborne) this.fly(flip, newFloor);
    else this.h = newFloor;
    const ramp = this.contacts();
    if (this.phase !== 'run') return;
    this.yaw += (-Math.atan2(this.vx, Math.max(this.speed, 8)) - this.yaw) * 15 * TICK;
    this.roll += (-this.vx * .035 - this.roll) * 10 * TICK;
    const incline = this.airborne ? clamp(this.vy * .039, -.29, .43) : slope + (ramp ? .34 : 0);
    this.pitchBase += (incline - this.pitchBase) * 15 * TICK;
    this.pitch = this.pitchBase + Math.sign(this.spin) * smooth(Math.abs(this.spin)) * TAU;
    if (this.s >= this.length) this.end('finish');
    else if (!this.airborne && this.speed < .52) this.end('stop');
  }

  step(dt: number, steer = 0, flip = 0) {
    if (this.phase !== 'run' || dt <= 0 || !Number.isFinite(dt + steer + flip)) return;
    // Fixed substeps keep high-speed collisions and trick timing independent
    // of display refresh rate. Do not simulate time spent in a background tab.
    this.remainder += Math.min(dt, .25);
    while (this.remainder + 1e-10 >= TICK && this.phase === 'run') {
      this.tick(clamp(steer, -1, 1), clamp(flip, -1, 1));
      this.remainder -= TICK;
    }
  }
}
