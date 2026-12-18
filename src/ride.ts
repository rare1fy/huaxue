// x points right, s measures distance along -Z. Positions are in metres,
// heights are at the underside of the board, rotations are in radians.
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
};

const TICK = 1 / 120;
const TAU = Math.PI * 2;
const MAX_SPEED = 41;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const smooth = (u: number) => u * u * (3 - 2 * u);

export function ground(s: number, level: number): number {
  // The launch deck stays flat, even for the spectator camera behind the starting line.
  const rise = smooth(clamp(s / 16, 0, 1));
  return rise * (.72 * Math.sin(s * (.076 + (level % 5) * .006) + level) +
    .25 * Math.sin(s * .18 + level * .7));
}

function course(level: number) {
  const sections = Math.min(11, 3 + Math.ceil((level - 1) / 2));
  const spacing = 54 + (level % 3) * 2;
  return { sections, spacing };
}

export function levelLength(level: number): number {
  const { sections, spacing } = course(level);
  return sections * spacing + 24;
}

// A seed is a course, so retrying preserves the racing line. Each gate leaves
// one safe lane and signals the next one ahead of time with a curve of coins.
function makeTrack(level: number): TrackItem[] {
  const { sections, spacing } = course(level);
  const items: TrackItem[] = [];
  let seed = Math.imul(level, 0x1bf5a9c3);
  function pick() {
    seed = Math.imul(seed, 1664525) + 1013904223;
    return (seed >>> 0) / 4294967296;
  }
  function add(kind: TrackItem['kind'], x: number, s: number, y?: number) {
    items.push({ kind, x, s, y, taken: false });
  }
  let prev = 0;
  let direction = pick() > .5 ? 1 : -1;
  for (let i = 0; i < sections; i++) {
    const gate = 36 + i * spacing;
    if (prev === 0 && pick() < .55) direction *= -1;
    let x = 0;
    if (level > 1 && i > 0) {
      if (prev === 0) x = direction * 4.2;
      else if (level > 3 && pick() < .25) x = prev;
    }
    const ramp = i === 0 || (i + level) % 3 === 0;
    const special = i === sections - 1 ? 'chest' : i % 2 ? 'boost' : 'magnet';
    // Each bend signals a lane change over 20 metres. Cut a gap in the trail
    // for the special pickup so the two silhouettes don't visually overlap.
    for (let j = 0; j < 6; j++) {
      if (ramp && j === 4) continue;
      const t = smooth(j / 5);
      add('coin', prev + (x - prev) * t, gate - 28 + 4 * j);
    }
    for (const lane of [-4.2, 0, 4.2]) {
      if (lane === x) continue;
      add(pick() < .47 ? 'tree' : 'rock', lane, gate - 4);
      // A short, riskier side line for players who cut back after a gate.
      if (i > 0 && lane !== 0) add('gem', lane, gate + 13);
    }
    if (ramp) {
      add('ramp', x, gate);
      // A shallow reward arch above the jump, reachable at cruising speed.
      for (let j = 1; j <= 6; j++) {
        const t = j / 7;
        add(j === 4 ? 'gem' : 'coin', x, gate + j * 4, 1.65 + 11 * t * (1 - t));
      }
      add(special, x, gate - 12);
    } else {
      add(special, x, gate + 1);
      for (let j = 1; j <= 5; j++) add('coin', x, gate + j * 4.5);
    }
    prev = x;
  }
  const finish = levelLength(level);
  for (let j = 0; j < 4; j++) add(j === 3 ? 'gem' : 'coin', prev, finish - 16 + j * 4);
  return items.sort((a, b) => a.s - b.s);
}

export class Ride {
  phase: RidePhase = 'ready';
  readonly level: number;
  readonly length: number;
  readonly items: TrackItem[];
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
  private readonly income: number;
  private readonly rocketLevel: number;
  private events: RideEvent[] = [];
  private remainder = 0;
  private firstItem = 0;
  private flight = 0;
  private flips = 0;
  private spin = 0;
  private pitchBase = 0;
  private jumpBuffer = 0;
  private coinUnits = 0;

  constructor(level = 1, upgrades: readonly number[] = [], doubleRocket = false) {
    this.level = Math.max(1, Math.floor(level));
    this.length = levelLength(this.level);
    this.items = makeTrack(this.level);
    const rank = (idx: number) => clamp(upgrades[idx] ?? 0, 0, 20);
    this.launchSpeed = 25 + rank(0) * .6;
    this.drag = 1.72 - rank(1) * .04;
    this.income = 1 + rank(2) * .18;
    this.rocketLevel = rank(3);
    this.rockets = doubleRocket ? 2 : 1;
  }

  private emit(kind: RideEvent['kind'], value = 1) {
    this.events.push({ kind, value });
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
    this.boost = 1.45 + .14 * this.rocketLevel;
    this.speed = Math.min(MAX_SPEED, this.speed + 10 + this.rocketLevel);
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
    // Bound launch height: a fully upgraded rocket must land in time for the
    // next gate, rather than flying over a reward it cannot reach.
    this.vy = ramp ? 8.55 + Math.min(25, this.speed) * .021 : 8.7;
    this.jumpCooldown = ramp ? .67 : 1.52;
    this.airborne = true;
    this.flight = this.flips = this.spin = this.jumpBuffer = 0;
    this.emit(ramp ? 'ramp' : 'jump');
  }

  private end(phase: 'finish' | 'crash' | 'stop') {
    this.phase = phase;
    this.vx = this.vy = this.speed = 0;
    this.emit(phase);
  }

  private reward(units: number) {
    this.coinUnits += units;
    const total = Math.floor(this.coinUnits * this.income);
    this.emit('coin', total - this.coins);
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
      case 'coin': this.reward(1); break;
      case 'gem': this.gems++; this.emit('gem'); break;
      case 'chest': this.chests++; this.emit('chest'); break;
      case 'magnet': this.magnet = 5; this.emit('magnet'); break;
      case 'boost':
        this.boost = Math.max(this.boost, .95);
        this.speed = Math.min(MAX_SPEED, this.speed + 5.6);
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
      this.speed = Math.min(MAX_SPEED, this.speed + this.flips * 1.35);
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
    const targetX = input * Math.min(12, 4 + this.speed * .36);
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
    const loss = this.airborne ? .53 : this.drag + .5 * Math.abs(input) + slope * 7;
    this.speed = clamp(this.speed + (this.boost > 0 ? 2.6 : -loss) * TICK, 0, MAX_SPEED);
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
    else if (!this.airborne && this.speed < 1.15) this.end('stop');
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
