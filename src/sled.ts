import * as T from 'three';
import { makeAcnhMat } from './clay';
import { ground, MIN_POWER, type Ride } from './ride';
import { Sculpt } from './worldSculpt';
import { finishSlide } from './raceFx';
import { gearTier } from './progression';
import { fitGuard, fitMotors, motors, slings } from './equipment';

export const SLED_NAMES = ['枫糖号', '薄荷糖', '小蜜蜂', '蓝鲸号', '莓果派', '竹叶舟', '星夜号', '焰尾号'] as const;
// Rails, deck, alternate deck, hardware, front sweep.
const styles = [
  [0xf0604e, 0xff8d66, 0xf87c59, 0xffefcf, 1.25],
  [0x10b9b0, 0x71e0cc, 0xfff4da, 0xff6865, 1.22],
  [0xffae18, 0xffd649, 0x66402e, 0xfff7ca, 1.06],
  [0x1768bb, 0x31b5eb, 0xacedfa, 0xf9ffff, .92],
  [0xc74573, 0xff8d9e, 0xffbbad, 0xffebcb, 1.16],
  [0x277962, 0xb3cd53, 0x85b258, 0xffdb70, .85],
  [0x5749bb, 0x7252d1, 0x9783ff, 0xffc74b, 1.23],
  [0xce3530, 0xff6a29, 0xffbd1a, 0xffcf36, .79],
] as const;
const { PI, sin, cos } = Math;
const sides = [-1, 1] as const;
const snow = 0xfff8ea, caramel = 0xb36135, rope = 0xffdb99;

// A shared grain map in object space. The thin fibres wrap around the edges
// of the bent runners as well as the planks on top.
function timber() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = 4 * (y * size + x), u = x * 2 * PI / size, v = y * 2 * PI / size;
    const rings = 7 * u + 1.5 * sin(v + 2 * u) + .39 * cos(2 * v - u);
    const tone = 232 + 9 * sin(rings) + 6 * sin(3 * rings + u)
      - 26 * Math.max(0, cos(4 * u + sin(v - u))) ** 19 + 5 * sin(i * 166.12);
    data[i] = data[i + 1] = data[i + 2] = tone;
    data[i + 3] = 255;
  }
  const map = new T.DataTexture(data, size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return makeAcnhMat({ vertexColors: true, roughness: .51, map });
}
const wood = timber();
function carved(g: Sculpt, vertical = false) {
  const geo = g.geometry();
  const uv = [];
  for (let i = 0; i < g.points.length; i += 3) {
    const x = g.points[i], y = g.points[i + 1], z = g.points[i + 2];
    uv.push(2.3 * (x + (vertical ? z : y)), vertical ? y : z);
  }
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  const mesh = new T.Mesh(geo, wood);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Sweep a softened rectangular section continuously around both curled ends. */
function runner(g: Sculpt, x: number, color: number, sweep: number) {
  const n = 10;
  let previous = -1;
  function ring(z: number, y: number, bend: number, taper = 1) {
    const start = g.points.length / 3;
    for (let j = 0; j < n; j++) {
      const a = (j + .5) * 2 * PI / n;
      const dx = Math.sign(cos(a)) * Math.abs(cos(a)) ** .48 * .074 * taper;
      const dy = Math.sign(sin(a)) * Math.abs(sin(a)) ** .48 * .057 * taper;
      const height = y + cos(bend) * dy;
      g.vertex(x + dx, height, z - sin(bend) * dy, color, .61 + .39 * Math.min(1, height * 9));
      if (previous >= 0) {
        const k = (j + 1) % n;
        g.quad(previous + j, previous + k, start + k, start + j);
      }
    }
    previous = start;
  }
  for (let i = 0; i <= 9; i++) {
    const a = (i - 9) * PI * .09;
    ring(-.573 + .143 * sin(a), .057 + .143 * (1 - cos(a)), a, [0, .76, .98][i] ?? 1);
  }
  for (let i = 0; i <= 13; i++) {
    const a = i * PI * sweep / 13;
    ring(.561 + .19 * sin(a), .057 + .19 * (1 - cos(a)), a, [0, .8, .98][13 - i] ?? 1);
  }
}

function binding(g: Sculpt, y: number, z: number, color: number) {
  const profile: Array<[number, number, number]> = [[-.427, 0, caramel]];
  for (let k = 0; k < 16; k++) {
    const h = (k - 8) * .053;
    profile.push([h, .038, 0xe6a15e], [h + .0265, .046, color]);
  }
  profile.push([.427, 0, caramel]);
  const from = g.points.length;
  g.loft(0, y, z, profile, 8);
  g.rotate(from, 0, y, z, 0, 0, PI / 2);
}

/** One draw per sled. Local +Z is the bow and the seat is at y=.27. */
export function makeSled(id: number, upgrades: readonly number[] = []): T.Group {
  const [rail, plank, accent, trim, sweep] = styles[id] ?? styles[0];
  const chassis = gearTier(1, upgrades[1] ?? 0);
  const motor = gearTier(3, upgrades[3] ?? 0);
  const g = new Sculpt();
  const count = id === 5 ? 7 : 5, spacing = .807 / count;
  for (let k = 0; k < count; k++) {
    const x = (k - (count - 1) * .5) * spacing;
    g.pad(x, .227, -.027, spacing * .463, .043, .595 - .15 * x * x,
      k % 2 ? accent : plank, id === 5 ? .44 : .115, 16);
  }
  if (!chassis) binding(g, .196, .697, id === 1 || id === 4 ? snow : rope);
  for (const sign of sides) {
    const x = .431 * sign;
    runner(g, x, rail, sweep);
    g.pad(x, .202, -.012, .071, .077, .656, rail, .14, 16);
    for (const z of [-.427, .403]) {
      g.pad(x, .115, z, .063, .099, .075, caramel, .32, 8, 0, -.21);
      g.pad(sign * .503, .204, z, .026, .048, .048, trim, 1, 10);
    }
    if (id === 1 || id === 5) {
      for (const z of [-.302, .302]) {
        g.pad(x, .201, z, .077, .098, .032, trim, .29, 8, 0, .29);
      }
    } else if (id === 2) {
      for (let j = -1; j <= 1; j++)
        g.pad(x, .201, j * .156, .077, .094, .035, accent, .25, 8, 0, -.36);
      g.pad(sign * .508, .303, -.42, .078, .047, .134, snow, 1, 10, sign * .45, .46);
    } else if (id === 3) {
      g.pad(sign * .25, .309, -.606, .181, .05, .084, rail, .56, 12, sign * .43);
      g.pad(x, .307, .608, .054, .048, .057, trim, 1, 8);
    } else if (id === 4) {
      g.pad(x, .509, .598, .068, .066, .068, 0xed2349, 1, 12);
      g.pad(x + sign * .036, .576, .598, .062, .021, .032, 0x79bd57, .79, 8, sign * .52);
    } else if (id === 6) {
      g.star(x, .28, .813, .093, trim);
      g.star(sign * .23, .217, -.629, .066, trim);
    } else if (id === 7) {
      g.pad(sign * .468, .306, -.46, .047, .136, .169, trim, .36, 8, sign * .25, -.62);
      g.pad(sign * .464, .288, -.23, .046, .075, .116, accent, .42, 8, sign * .25, -.58);
    }
  }
  for (const z of [-.485, .462]) g.pad(0, .148, z, .44, .046, .062, caramel, .17);
  g.pad(0, .186, -.642, .431, .071, .056, rail, .18, 16);
  g.pad(0, .172, .607, .436, .062, .072, rail, .18, 16);
  fitGuard(g, chassis, rail, trim);
  fitMotors(g, motor, rail);
  const group = new T.Group();
  group.name = SLED_NAMES[id] ?? SLED_NAMES[0];
  group.add(carved(g));
  return group;
}

// The timber texture and material are shared by every sled and launcher.
export function disposeSled(sled: T.Group) {
  sled.removeFromParent();
  for (const part of sled.children) if (part instanceof T.Mesh) part.geometry.dispose();
  sled.clear();
}

function posts(tier: number) {
  const g = new Sculpt();
  const trim = slings[tier], top = .995 + tier * .046;
  for (const sign of sides) {
    const x = sign * 1.46;
    g.loft(x, 0, 0, [
      [-.1, .15, caramel], [.15, .15, 0x9f502a], [.22, .121, 0xea9956],
      [.73, .112, 0xca7137], [.81, .149, 0xffbb75], [top-.045, .146, trim.post],
      [top+.015, .121, trim.post], [top+.025, 0, 0xaf421b],
    ], 14, .68);
    g.pad(x, .023, 0, .25, .107, .236, 0xe8f4ff, .98, 14);
    for (let j = 0; j < 3; j++)
      g.pad(x, .422 + j * .051, 0, .13, .039, .13, tier && j===1 ? trim.cap : rope, .58, 10);
    g.pad(x, .674, 0, .143, .11, .143, trim.collar, .62);
    g.pad(x, top-.098, 0, .152, .078, .152, trim.cap, .68);
    g.pad(x, top, 0, .163, .092, .163, snow, .94);
    g.pad(x, .668, .14, tier ? .098 : .068, tier ? .094 : .063, .031, 0xffc645, .94, 10);
    g.star(x, .668, .173, tier ? .068 : .044, snow);
    if (!tier) continue;
    g.loft(x,0,0,[
      [.048,.196,trim.collar],[.115,.214,trim.collar],[.145,.191,0xffc549],
      [.161,.179,trim.post],[.303,.148,trim.post],[.324,.158,0xffc549],[.355,.116,rope],
    ],10,.54);
    g.pad(x, .802, 0, .174, .041, .174, 0xffc245, .62, 10);
    if (tier >= 2) {
      g.pad(x, top+.057, 0, .143, .124, .142, trim.collar, .91, 12);
      g.star(x, top+.067, .133, .113, 0xffcf32);
      g.pad(x, .313, .15, .079, .063, .033, snow, .88, 8);
    }
    if (tier >= 3) {
      g.pad(x+sign*.184, top+.026, 0, .068, .152, .081, 0xffc746, .6, 10, -sign*.81);
      g.pad(x+sign*.184, top-.085, 0, .058, .118, .073, snow, .58, 8, -sign*1.01);
    }
    if (tier === 4) {
      g.pad(x,top+.194,0,.102,.074,.104,0xffbc24,.42,10);
      g.star(x, top+.304, 0, .168, 0xffcb25);
      g.star(x, top+.304, .042, .083, snow);
    }
  }
  return carved(g, true);
}

function sling(tier: number) {
  const g = new Sculpt();
  const trim = slings[tier], w = .051 + tier*.007;
  g.pad(0, 0, 0, w, .5, .027, trim.rubber, .17, 12);
  g.pad(.018, 0, .021, .009, .495, .009, trim.thread, .28, 8);
  if (tier) for (const side of sides) {
    g.pad(-w*.69, 0, side*.021, .012, .49, .011, trim.thread, .39, 8);
    g.pad(0, side*.439, 0, w+.008, .046, .041, trim.collar, .28, 8);
    if (tier>=2) g.pad(side*(w+.012), 0, 0, .019, .487, .022, trim.thread, .39, 8);
    if (tier>=3) g.pad(0, side*.402, 0, w+.019, .01, .046, 0xffc53b, .32, 8);
    if (tier===4) g.pad(0, 0, side*.029, .009, .47, .009, trim.cap, .42, 8);
  }
  return carved(g);
}

function cradle(tier: number) {
  const g = new Sculpt();
  const trim = slings[tier];
  g.pad(0, 0, 0, .376, .09, .048, tier ? trim.collar : 0xac482c, .24);
  g.pad(0, 0, .04, .29, .068, .02, tier ? trim.rubber : 0xfc783e, .25);
  for (const sign of sides) g.pad(.317 * sign, 0, .04, .037, .037, .02, rope, 1, 8);
  if (tier) {
    g.pad(0,0,.067,.091,.097,.034,0xffbd23,.89,10);
    g.star(0,0,.103,.067,snow);
    if (tier >= 2) for (const sign of sides)
      g.pad(sign*.174,0,.067,.049,.014,.011,trim.thread,.27,8,sign*.48);
  }
  return carved(g);
}

function dynamic(count: number, size: number) {
  return new T.BufferAttribute(new Float32Array(count * size), size).setUsage(T.DynamicDrawUsage);
}

const RUNNER = .431 * .87, BACK = .777 * .86;
// Follow the same rotation centre as the rider. The jets, sparks and ribbons
// stay attached to the rear crossbar through a full aerial somersault.
class Tail {
  readonly origin = new T.Vector3();
  readonly socket = new T.Vector3();
  tier = 0;
  readonly right = new T.Vector3();
  readonly turn = new T.Euler(0, 0, 0, 'YXZ');
  readonly rotation = new T.Quaternion();
  readonly back = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), PI);
  update(r: Ride) {
    this.turn.set(-r.pitch, PI + r.yaw, -r.roll, 'YXZ');
    this.rotation.setFromEuler(this.turn).multiply(this.back);
    this.origin.set(0, .173 - .82, .67 * .86).applyQuaternion(this.rotation);
    this.origin.x += r.x;
    this.origin.y += r.h + .82;
    this.origin.z -= r.s;
    const motor = motors[this.tier];
    this.socket.set(0, motor.y - .82, motor.z * .86).applyQuaternion(this.rotation);
    this.socket.x += r.x;
    this.socket.y += r.h + .82;
    this.socket.z -= r.s;
    this.right.set(1, 0, 0).applyQuaternion(this.rotation);
  }
}

// Store board contact points, not camera-relative streaks. This keeps both
// tracks glued to the slope when the camera banks or rises over a ramp.
const TRAIL = 52;
class Tracks {
  private readonly position = dynamic(TRAIL * 6, 3);
  private readonly color = dynamic(TRAIL * 6, 4);
  private readonly history = Array.from({ length: TRAIL }, () => ({
    time: 0, x: 0, s: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, air: false, boost: false, ice: false,
  }));
  private readonly geo = new T.BufferGeometry();
  private count = 0;
  private head = 0;
  readonly mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;

  constructor() {
    const index: number[] = [];
    // A shaded groove and raised lip for each runner, also used for the
    // two-tone ribbons that unfurl from the same points in the air.
    for (let i = 6; i < TRAIL * 6; i++) {
      if (i % 3 !== 0) index.push(i - 7, i - 6, i, i - 7, i, i - 1);
    }
    this.geo.setIndex(index);
    this.geo.setAttribute('position', this.position);
    this.geo.setAttribute('color', this.color);
    this.mesh = new T.Mesh(this.geo, new T.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false,
    }));
    this.mesh.material.forceSinglePass = true;
    this.mesh.frustumCulled = false;
  }

  clear() {
    this.count = 0;
    this.mesh.visible = false;
  }

  update(r: Ride, tail: Tail, lean: boolean, finishAge: number) {
    const finish = r.phase === 'finish', t = finish ? finishAge : 0;
    const s = r.s + finishSlide(t), clock = r.time + t;
    const turn = Math.min(1, Math.max(0, (t - .18) / .73));
    const yaw = finish ? PI * turn * turn * (3 - 2 * turn) : r.yaw;
    const floor = finish ? ground(s, r.level) : 0;
    const fall = Math.min(1, t / .43);
    const clearance = finish ? Math.max(0, r.h - floor) * (1 - fall*fall*(3 - 2*fall)) : 0;
    const air = finish ? clearance > .09 : r.airborne;
    const last = this.history[this.head];
    if (!this.count || s !== last.s || last.air !== air) {
      this.head = (this.head + 1) % TRAIL;
      this.count = Math.min(this.count + 1, TRAIL);
    }
    const a = this.history[this.head];
    a.x = air && !finish ? tail.origin.x : r.x;
    a.s = s;
    a.y = finish ? floor + clearance : air ? tail.origin.y : r.h;
    a.z = air && !finish ? tail.origin.z : -s;
    a.dx = air && !finish ? tail.right.x : cos(yaw);
    a.dy = air && !finish ? tail.right.y : 0;
    a.dz = air && !finish ? tail.right.z : -sin(yaw);
    a.time = clock;
    a.air = air;
    a.boost = !finish && r.boost > 0;
    a.ice = !finish && r.onIce;
    let vertices = 0;
    const limit = lean ? 30 : TRAIL;
    for (let i = 0; i < Math.min(limit, this.count); i++) {
      const p = this.history[(this.head - i + TRAIL) % TRAIL];
      const age = clock - p.time;
      if (age > 1 || s - p.s > 14) break;
      const alpha = Math.min(1 - age, 1 - i / limit, 1 - (s - p.s) / 14);
      const wave = p.air ? sin(p.time * 13) * Math.min(.14, age * .86) : 0;
      const height = p.air ? 0 : p.ice ? .032 : .019;
      const w = p.air ? .107 * alpha : p.boost ? .089 * alpha : .051;
      for (const sign of sides) {
        for (let j = -1; j <= 1; j++) {
          const x = sign * (RUNNER + j * w);
          const y = p.y + height + (p.air ? x * p.dy + sign * wave : 0);
          this.position.setXYZ(vertices, p.x + x * p.dx, y, p.z + x * p.dz);
          if (p.air || p.boost) {
            const warm = sign > 0 || p.boost;
            const edge = j === 1;
            this.color.setXYZW(vertices, warm ? 1 : edge ? .36 : .01, edge ? .91 : warm ? .23 : .65,
              warm ? edge ? .18 : .042 : 1, alpha * (j ? .39 : .93));
          } else if (p.ice) {
            this.color.setXYZW(vertices, j ? .11 : .88, .96, 1, alpha * (j ? .46 : .98));
          } else if (j === 1) {
            this.color.setXYZW(vertices, 1, 1, 1, alpha * .81);
          } else {
            this.color.setXYZW(vertices, .086, .246, .55, alpha * (j ? .19 : .76));
          }
          vertices++;
        }
      }
    }
    this.position.needsUpdate = this.color.needsUpdate = true;
    this.mesh.visible = vertices > 6;
    this.geo.setDrawRange(0, (vertices - 6) * 4);
  }
}

// Rings are continuous strips, with no fullscreen blit or distortion pass. A
// surface ring samples the piste at each vertex; air rings travel with the board.
const SEGS = 48, BURSTS = 5;
class Ripples {
  private readonly waves = Array.from({ length: BURSTS }, () => ({
    age: 0, duration: 0, x: 0, s: 0, radius: 0, air: false, warm: false,
  }));
  private readonly pos = dynamic((SEGS + 1) * BURSTS * 2, 3);
  private readonly tint = dynamic((SEGS + 1) * BURSTS * 2, 4);
  private readonly geo = new T.BufferGeometry();
  readonly mesh: T.Mesh;
  private cursor = 0;

  constructor() {
    this.geo.setAttribute('position', this.pos);
    this.geo.setAttribute('color', this.tint);
    const indices: number[] = [];
    for (let i = 0; i < BURSTS; i++) for (let k = 0; k < SEGS; k++) {
      const j = (i * (SEGS + 1) + k) * 2;
      indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
    }
    this.geo.setIndex(indices);
    const mat = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, vertexColors: true });
    mat.forceSinglePass = true;
    this.mesh = new T.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  clear() {
    this.mesh.visible = false;
    for (const wave of this.waves) wave.age = 2;
  }

  pulse(r: Ride, radius: number, air: boolean, warm = false, delay = 0) {
    const wave = this.waves[this.cursor];
    this.cursor = (this.cursor + 1) % BURSTS;
    wave.age = -delay;
    wave.duration = air ? .36 : .275;
    wave.x = r.x;
    wave.s = r.s;
    wave.radius = radius;
    wave.air = air;
    wave.warm = warm;
  }

  update(r: Ride, dt: number) {
    let n = 0;
    for (const wave of this.waves) {
      if (wave.age >= wave.duration) continue;
      wave.age += dt;
      if (wave.age < 0 || wave.age >= wave.duration) continue;
      const t = wave.age / wave.duration;
      const rad = .48 + wave.radius * (1 - (1 - t) ** 2);
      const alpha = (1 - t) ** 1.45;
      for (let j = 0; j <= SEGS; j++) {
        const a = j * PI * 2 / SEGS, u = cos(a), v = sin(a);
        const crest = Math.max(0, sin(3 * a + t * 2.7) + .3);
        const strip = (.055 + .044 * crest) * (1 - t);
        for (let edge = 0; edge < 2; edge++) {
          const width = rad + strip * edge;
          if (wave.air) {
            this.pos.setXYZ(n, r.x + width * u, r.h + .92 + width * v, -r.s - .42 + t * 1.7);
          } else {
            const s = wave.s + width * v;
            this.pos.setXYZ(n, wave.x + width * u, ground(s, r.level) + .036, -s);
          }
          const glow = edge ? .95 : .58;
          this.tint.setXYZW(n, wave.warm ? 1 : edge ? .92 : .12, wave.warm ? .65 : .9, wave.warm ? .18 : 1,
            alpha * glow * Math.min(1, .24 + crest));
          n++;
        }
      }
    }
    this.geo.setDrawRange(0, n / (SEGS + 1) * SEGS * 3);
    this.mesh.visible = n > 0;
    this.pos.needsUpdate = this.tint.needsUpdate = true;
  }
}

const MAX_DUST = 280;
const { random } = Math;
const POWDER = 0, EMBER = 1, STAR = 2, PAPER = 3, WIND = 4;
const festival = [0xff5728, 0xffbc0a, 0x16c3c5, 0xfc709c, 0x338cf5, 0xffed87];
class Spray {
  private readonly pool = Array.from({ length: MAX_DUST }, () => ({
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, age: 2, size: 0, kind: 0, gravity: 0,
    angle: 0, spin: 0, alpha: 0, tint: new T.Color(),
  }));
  private readonly position = dynamic(MAX_DUST, 3);
  private readonly tint = dynamic(MAX_DUST, 4);
  private readonly style = dynamic(MAX_DUST, 4);
  private readonly geo = new T.BufferGeometry();
  readonly mesh: T.Points;
  readonly ripples = new Ripples();
  private index = 0;
  private rate = 0;
  private plume = 0;
  private wind = 0;
  private flakes = 0;
  private ignite = -10;
  private inAir = false;
  private phase: Ride['phase'] = 'ready';
  private coins = 0;
  private salute = 0;
  private perfect = false;
  private chests = 0;
  private tricks = 0;
  private magnet = 0;
  private shield = 0;
  private boost = 0;
  private pulseAt = 0;
  private lean = false;

  constructor() {
    this.geo.setAttribute('position', this.position);
    this.geo.setAttribute('tint', this.tint);
    this.geo.setAttribute('style', this.style);
    const resolution = new T.Vector2();
    this.mesh = new T.Points(this.geo, new T.ShaderMaterial({
      uniforms: { screen: { value: resolution } }, transparent: true, depthWrite: false,
      vertexShader: `
        uniform vec2 screen;
        attribute vec4 style;
        attribute vec4 tint;
        varying vec4 col;
        varying vec4 shape;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*p;
          gl_PointSize=clamp(.5*screen.y*projectionMatrix[1][1]*style.x/max(.6,-p.z),1.,144.);
          col=tint;
          col.a*=smoothstep(.55,1.8,-p.z);
          shape=vec4(style.y,cos(style.z),sin(style.z),style.w);
        }`,
      fragmentShader: `
        varying vec4 col;
        varying vec4 shape;
        void main(){
          vec2 p=2.*gl_PointCoord-1.;
          vec2 a=abs(mat2(shape.y,-shape.z,shape.z,shape.y)*p);
          vec3 rgb=col.rgb;
          float r=dot(p,p), alpha;
          if(shape.x<.5){
            // Sharp snow granules surrounded by a soft powder halo.
            alpha=(1.-smoothstep(.06,.96,r))*.53+.47*(1.-smoothstep(.27,.52,r));
            rgb*=1.-.18*max(0.,p.y);
          } else if(shape.x<1.5){
            alpha=(1.-smoothstep(.0,.97,r));
            rgb+=vec3(.28,.14,.032)*exp(-5.*r);
          } else if(shape.x<2.5){
            // Curved, tapered four-point star and a pin of warm white.
            float crossD=sqrt(a.x)+sqrt(a.y);
            alpha=(1.-smoothstep(.88,1.06,crossD))+.18*(1.-smoothstep(.02,.84,r));
            rgb=mix(rgb,vec3(1.,1.,.94),1.-smoothstep(.38,.83,crossD));
          } else if(shape.x<3.5){
            float ribbon=abs(cos(shape.w*9.42));
            alpha=1.-smoothstep(.68,.86,max(a.x/(.16+.49*ribbon),a.y));
            rgb*=.69+.37*ribbon;
          } else {
            alpha=1.-smoothstep(.65,.98,a.x*13.+a.y);
          }
          gl_FragColor=vec4(rgb,col.a*min(1.,alpha));
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.onBeforeRender = renderer => { renderer.getDrawingBufferSize(resolution); };
  }

  clear(r: Ride) {
    for (const p of this.pool) p.age = 2;
    this.phase = 'ready';
    this.coins = r.coins; this.chests = r.chests; this.tricks = r.tricks;
    this.salute = 0;
    this.perfect = false;
    this.boost = this.shield = this.magnet = this.pulseAt = 0;
    this.rate = this.plume = this.wind = this.flakes = 0;
    this.ignite = -10;
    this.inAir = r.airborne;
    this.mesh.visible = false;
    this.geo.setDrawRange(0, 0);
    this.ripples.clear();
  }

  private emit(kind: number, x: number, y: number, z: number, life: number, size: number, color: number) {
    const p = this.pool[this.index];
    this.index = (this.index + 1) % MAX_DUST;
    p.kind = kind;
    p.x = x; p.y = y; p.z = z;
    p.life = life; p.size = size; p.tint.setHex(color);
    p.vx = p.vy = p.vz = p.angle = p.spin = p.age = p.gravity = 0;
    p.alpha = 1;
    return p;
  }

  private glints(r: Ride, count: number, color: number) {
    for (let j = 0; j < count; j++) {
      const side = (j + this.coins) % 2 ? 1 : -1;
      const p = this.emit(STAR, r.x + side * (.29 + .19 * random()), r.h + .61 + random() * .68, -r.s + .16,
        .26 + random() * .13, (j % 3 ? .21 : .34) + random() * .115, color);
      p.vx = r.vx * .79 + side * (1.65 + random() * 1.48);
      p.vy = .82 + random() * 2.64;
      p.vz = -r.speed * (.84 + .13 * random());
      p.gravity = 6;
      p.angle = random() * .52;
      p.spin = side * (1.4 + random() * 1.9);
      p.age = (j === 0 ? .038 : -random() * .066);
      if (p.age < 0) {
        p.x -= p.age * r.vx;
        p.z += p.age * r.speed;
      }
    }
  }

  private snow(r: Ride, side: number, strength: number, burst: boolean) {
    const x = side * (.383 + random() * .09), z = burst ? random() - .5 : .21 + random() * .29;
    const granule = random() < .6;
    const p = this.emit(POWDER, r.x + cos(r.yaw) * x + sin(r.yaw) * z, r.h + .08 + random() * .09,
      -r.s - x * sin(r.yaw) + z * cos(r.yaw), .22 + random() * .19,
      granule ? .035 + random() * .09 : .12 + random() * .16, granule ? 0xfffffe : 0xf5fbff);
    p.vx = r.vx * .43 + side * (.55 + random() * (1.26 + strength * 2.42));
    p.vy = (granule ? 1.4 : .38) + random() * (1.08 + strength * 1.52);
    p.vz = -r.speed * (.45 + random() * .36);
    p.gravity = granule ? 10 : 5.6;
    p.alpha = granule ? .96 : .61;
    p.age = burst ? random() * .069 : random() * .02;
  }

  private burst(r: Ride, strong: boolean) {
    const count = (strong ? 52 : 26) * (this.lean ? .62 : 1);
    for (let j = 0; j < count; j++) this.snow(r, j % 2 ? 1 : -1, strong ? 1.43 : .92, true);
    this.ripples.pulse(r, strong ? 1.64 : 1.18, false);
  }

  private party(r: Ride, stage: number) {
    // The first jets race through the gate. A wider, higher second shot
    // rises ahead of the braking sled, followed by a light foil shower.
    const count = Math.floor((stage === 0 ? 70 : stage === 1 ? 84 : 54) * (this.lean ? .62 : 1));
    const floor = ground(r.length + (stage ? 6.4 : 0), r.level);
    for (let j = 0; j < count; j++) {
      const side = j % 2 ? -1 : 1;
      const fall = stage === 2;
      const x = r.x + side * (fall ? .54 + random() * 1.27 : stage ? 1.68 : 2.21);
      const s = r.length + (fall ? 5.95 + random() * 2.7 : stage ? 7.18 + random() * 1.26 : 1.1);
      const y = floor + (fall ? 2.42 + random() * 2.4 : .31 + random() * .44);
      const hue = j % 5 ? festival[(j + stage) % festival.length] : 0xffdf42;
      const p = this.emit(fall && j % 4 === 0 ? STAR : PAPER, x, y, -s,
        (fall ? .91 : stage ? 1.19 : .78) + random() * .39, .076 + random() * .12, hue);
      p.vx = fall ? .95 * (random() - .5) : -side * (.48 + random() * (stage ? 3.1 : 4.3));
      p.vy = fall ? .38 - random() : (stage ? 6.42 : 5.8) + random() * 4.61;
      p.vz = stage ? random() * 1.49 - .54 : -3.81 - random() * 4.2;
      p.gravity = fall ? 4.58 : stage ? 14.6 : 17.2;
      p.age = -random() * (fall ? .21 : .086);
      p.angle = random() * PI;
      p.spin = side * (3.1 + random() * 9);
    }
  }

  private finale(r: Ride, dt: number, age: number) {
    if (age >= .33 && this.salute === 1) {
      this.party(r, 1);
      this.salute++;
    }
    if (age >= .91 && this.salute === 2) {
      this.party(r, 2);
      this.salute++;
    }
    if (age >= .91) return;
    const slide = finishSlide(age), s = r.length + slide;
    const floor = ground(s, r.level);
    if (r.airborne && age < .36 && r.h > floor + .16) return;
    // Powder fans out from the outer rail at maximum sideways slip.
    const skid = Math.max(0, sin((age - .14) * PI / .75));
    this.rate += dt * (38 + 69 * skid) * (this.lean ? .62 : 1);
    for (; this.rate >= 1; this.rate--) {
      const side = random() < .5 ? -1 : 1;
      const p = this.emit(POWDER, r.x + side * (.28 + .28 * random()), floor + .08, -s + random() * .56,
        .27 + .23 * random(), .091 + (.24 + .16 * skid) * random(), 0xf8fdff);
      p.vx = side * (.68 + random() * (1.62 + skid * 2.19));
      p.vy = .81 + random() * (1.1 + skid * 1.83);
      p.vz = 1.69 * random() - 14 * (1 - age / .91) ** 2;
      p.gravity = 7.6;
      p.alpha = .59;
    }
  }

  private impact(r: Ride) {
    this.burst(r, true);
    const count = this.lean ? 10 : 17;
    for (let i = 0; i < count; i++) {
      const a = PI * 2 * i / count;
      const p = this.emit(i % 3 ? PAPER : STAR, r.x + .27 * cos(a), r.h + .62, -r.s - .34,
        .35 + random() * .39, .09 + random() * .18, i % 3 ? 0x65b5e2 : 0xff8721);
      p.vx = cos(a) * (1 + random() * 3.4);
      p.vy = 2.1 + random() * 3.8;
      p.vz = sin(a) * 3;
      p.gravity = 15.5;
      p.spin = 7.3 * cos(a);
    }
  }

  private events(r: Ride) {
    if (r.phase === 'run') {
      if (this.phase === 'ready' && r.time < .15) {
        this.burst(r, r.speed > 14);
        this.ripples.pulse(r, 1.54, true, false, .04);
      }
      if (r.tricks > this.tricks) {
        this.perfect = true;
        this.glints(r, 9, 0xffab15);
        this.ripples.pulse(r, 1.48, true, true);
      }
      if (r.airborne !== this.inAir) {
        if (r.airborne) {
          this.ripples.pulse(r, 1.08, true);
          const ramp = r.h - ground(r.s, r.level) > 1;
          for (let j = 0; j < (this.lean ? 9 : 16); j++)
            this.snow(r, j % 2 ? 1 : -1, ramp ? .95 : .47, true);
          if (ramp) this.glints(r, 5, 0xffb935);
        } else {
          this.burst(r, true);
          if (this.perfect) {
            this.ripples.pulse(r, 2.06, false, true, .069);
            this.glints(r, 7, 0xffcb31);
          }
          this.perfect = false;
        }
      }
      if (r.chests > this.chests) this.glints(r, 10, 0xff6322);
      if (r.magnet > this.magnet) this.glints(r, 7, 0x17bced);
      if (r.shield > this.shield) {
        this.ripples.pulse(r, 1.28, true);
        this.glints(r, 10, 0x28d8fa);
      }
      if (r.boost > this.boost) {
        this.ignite = r.time;
        this.plume = 1;
        this.ripples.pulse(r, 1.76, true, true);
        this.ripples.pulse(r, 1.93, true, false, .075);
        this.pulseAt = r.time + .49;
      } else if (r.boost > 0 && r.time > this.pulseAt) {
        this.ripples.pulse(r, 1.49, true);
        this.pulseAt = r.time + .49;
      }
    } else if (r.phase !== this.phase) {
      if (r.phase === 'finish') {
        this.party(r, 0);
        this.salute = 1;
      }
      if (r.phase === 'crash') this.impact(r);
    }
    this.inAir = r.airborne;
    this.phase = r.phase;
    this.boost = r.boost; this.shield = r.shield; this.magnet = r.magnet;
    this.tricks = r.tricks; this.coins = r.coins; this.chests = r.chests;
  }

  private flow(r: Ride, dt: number, tail: Tail) {
    const skid = Math.min(1, Math.abs(r.vx) / 9);
    if (!r.airborne) {
      this.rate += dt * (16 + r.speed * 1.55 + 38 * skid) * (r.onIce ? .28 : 1);
      for (; this.rate >= 1; this.rate--) {
        for (const side of sides) this.snow(r, side, skid * (side * r.vx < 0 ? 1.15 : .36), false);
      }
      // A hard carve throws icy glints and a broad skirt of displaced snow
      // from the outside runner, separating the two edges even at full tilt.
      if (skid > .34 || r.onIce) {
        this.flakes += dt * (r.onIce ? 21 : 31 * skid);
        for (; this.flakes >= 1; this.flakes--) {
          const side = r.onIce ? (random()<.5 ? 1 : -1) : -Math.sign(r.vx);
          const glint = r.onIce || random() < .28;
          const p = this.emit(glint ? STAR : POWDER, r.x + side * .51, r.h + .14,
            .31 - r.s, .23 + .14 * random(), glint ? .156 : .26 + .14 * random(),
            glint ? 0x8ae8ff : 0xdaf4ff);
          p.vx = side * (1.4 + skid * 2.3);
          p.vy = .86 + random() * 1.96;
          p.vz = -r.speed * .69;
          p.gravity = 8.8;
          p.spin = side * 4;
          p.alpha = glint ? .96 : .46;
        }
      }
    }
    if (r.boost > 0) {
      const ignition = Math.max(0, 1 - (r.time - this.ignite) / .26);
      this.plume += dt * 94;
      for (; this.plume >= 1; this.plume--) for (const side of sides) {
        const motor = motors[tail.tier], x = side * motor.x * .87;
        const spark = random() < .076 + .17 * ignition;
        const p = this.emit(EMBER, tail.socket.x + x * tail.right.x, tail.socket.y + x * tail.right.y,
          tail.socket.z + x * tail.right.z, .1 + random() * .095, .14 + motor.r + random() * .13 + .1 * ignition, motor.fire);
        p.vx = r.vx * .76 + side * random() * .69;
        p.vy = r.vy * .66 + .05 + random() * .82;
        p.vz = -r.speed * (.56 + random() * .2);
        p.age = random() * .03;
        if (spark) {
          p.kind = STAR;
          p.life = .15 + .13 * random();
          p.size = .125 + .086 * random();
          p.vx += side * (1.21 + .97 * random());
          p.vy += .56 + random() * 1.44;
          p.spin = side * 4.9;
        }
      }
    }
    // Peripheral air streaks, outside the player's line of sight.
    if (r.boost > 0 || r.airborne || r.speed > 30) {
      this.wind += dt * (r.boost > 0 ? 34 : 16);
      for (; this.wind >= 1; this.wind--) {
        const side = random() < .5 ? 1 : -1;
        const p = this.emit(WIND, r.x + side * (1.06 + random() * .86), r.h + .36 + random() * 2.45,
          -r.s - 1.7, .15 + random() * .14, .46 + random() * .45, 0xffffff);
        p.vx = r.vx * .86 + side * .6;
        p.vy = r.vy * .72;
        p.vz = -r.speed * .48;
        p.angle = side * (.44 + random() * .21);
        p.alpha = r.boost > 0 ? .83 : .48;
      }
    }
  }

  // Advance only old particles. Spawn at the board's current pose even on
  // a slow frame where advancing a new particle would put it ahead of its jet.
  private advance(dt: number) {
    for (const p of this.pool) {
      if (p.age >= p.life) continue;
      const step = Math.min(dt, p.age + dt);
      p.age += dt;
      if (p.age < 0 || p.age >= p.life) continue;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.z += p.vz * step;
      p.vy -= p.gravity * step;
      p.angle += p.spin * step;
      if (p.kind === PAPER) p.x += sin(p.age / p.life * 11 + p.spin) * .36 * step;
    }
  }

  update(r: Ride, dt: number, tail: Tail, lean: boolean, finishAge: number) {
    this.lean = lean;
    if (dt > 0) {
      this.advance(dt);
      this.events(r);
      if (r.phase === 'run') this.flow(r, lean ? dt * .61 : dt, tail);
      if (r.phase === 'finish') this.finale(r, dt, finishAge);
    }
    this.ripples.update(r, dt);
    let i = 0;
    for (const p of this.pool) {
      if (p.age < 0 || p.age >= p.life) continue;
      const t = p.age / p.life;
      let alpha = p.alpha * (1 - t * t), size = p.size;
      const c = p.tint;
      if (p.kind === POWDER) size *= 1 + .63 * t;
      if (p.kind === EMBER) {
        size *= 1 - .88 * t;
        if (tail.tier >= 3) c.setRGB(.12 + .48*(1-t)**4, .16 + .84*(1-t)**2, 1);
        else c.setRGB(1, .81 * (1 - t) ** 3 + .04, .23 * (1 - t) ** 5);
        alpha *= .6;
      }
      if (p.kind === STAR) {
        size *= .2 + sin(t * PI) ** .62;
        alpha = Math.min(1, alpha * 1.8);
      }
      if (p.kind === PAPER) alpha = Math.min(1, alpha * 2);
      if (p.kind === WIND) alpha *= sin(PI * t);
      this.position.setXYZ(i, p.x, p.y, p.z);
      this.style.setXYZW(i, size, p.kind, p.angle, t);
      this.tint.setXYZW(i, c.r, c.g, c.b, alpha);
      i++;
    }
    this.position.needsUpdate = this.tint.needsUpdate = this.style.needsUpdate = true;
    this.geo.setDrawRange(0, i);
    this.mesh.visible = i > 0;
  }
}

function jets(tier: number) {
  const g = new Sculpt();
  const { x: mount, fire, tip, lip } = motors[tier];
  const core = tier > 2 ? 0xc8ffff : 0xfffa9b;
  for (const sign of sides) {
    const start = g.points.length;
    const x = sign * mount * .87;
    if (tier === 0) {
      // Disposable cartridge: mounted only during the consumable burst.
      g.loft(x,0,0,[[-.163,0,0x424968],[-.113,.098,0x5d6485],
        [-.059,.097,0x252e50],[-.036,.108,lip],[.018,.091,lip],[.021,0,snow]],10);
    }
    g.loft(x, 0, 0, [
      [0, 0, snow], [.082, .072, snow], [.197, .091 + .01*tier, core],
      [.38, .088, tier>2?0x7ef5ff:0xffcb12], [.51, .058, fire],
      [.78, .039, fire], [1.08, 0, tip],
    ], 9, 1, 1, (p, a, j) => {
      p[0] += j * j * .0016 * sign;
      p[2] += .011 * sin(3 * a + j);
    });
    g.rotate(start, x, 0, 0, PI / 2, 0, 0);
    if (!tier) continue;
    // A shorter flame tongue on the outside, with a brighter root.
    const jet = g.points.length;
    g.loft(x, 0, 0, [[.12, 0, snow], [.24, .059, core],
      [.38, .038, fire], [.68, 0, tip]], 7, 1, 1,
      (p, _a, j) => { p[0] += sign * (.04 + .046*j); p[2] -= .026*j; });
    if (tier >= 3) {
      g.loft(x, 0, 0, [[.19,0,snow],[.34,.052,core],[.48,.04,fire],[.87,0,tip]],7,1,1,
        (p,_a,j) => { p[0] -= sign * (.044 + .024*j); p[2] -= .012*j; });
    }
    g.rotate(jet, x, 0, 0, PI / 2, 0, 0);
  }
  return g.geometry();
}

export class Effects {
  private readonly launcher = new T.Group();
  private slingTier = 0;
  private poles = posts(0);
  private band = sling(0);
  private readonly bands = [this.band, this.band.clone()];
  private pad = cradle(0);
  private readonly markers: T.InstancedMesh;
  private readonly tracks = new Tracks();
  private readonly spray = new Spray();
  private readonly flames = new T.Mesh(jets(0), new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  private readonly tail = new Tail();
  private readonly place = new T.Object3D();
  private readonly stem = new T.Vector3(0, 1, 0);
  private readonly delta = new T.Vector3();
  private previous?: Ride;
  private finishAge = 0;
  private tick = 0;

  constructor(scene: T.Scene) {
    this.launcher.add(this.poles, ...this.bands, this.pad);
    const g = new Sculpt();
    g.pad(0, 0, 0, .116, .061, .133, snow, 1, 9);
    this.markers = new T.InstancedMesh(g.geometry(), new T.MeshBasicMaterial({ color: 0x00b8d3 }), 15);
    this.markers.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.markers.frustumCulled = false;
    scene.add(this.launcher, this.markers, this.tracks.mesh, this.spray.ripples.mesh, this.spray.mesh, this.flames);
    this.launcher.visible = this.markers.visible = this.flames.visible = false;
    this.tracks.clear();
    this.spray.mesh.visible = this.spray.ripples.mesh.visible = false;
  }

  private equip(r: Ride) {
    const launcher = gearTier(0, r.upgrades[0] ?? 0);
    const boost = gearTier(3, r.upgrades[3] ?? 0);
    if (launcher !== this.slingTier) {
      this.slingTier = launcher;
      this.launcher.clear();
      this.poles.geometry.dispose();
      this.pad.geometry.dispose();
      this.band.geometry.dispose(); // Both straps share the same geometry.
      this.poles = posts(launcher);
      this.pad = cradle(launcher);
      this.band = this.bands[0] = sling(launcher);
      this.bands[1] = this.band.clone();
      this.launcher.add(this.poles, ...this.bands, this.pad);
    }
    if (boost !== this.tail.tier) {
      this.tail.tier = boost;
      this.flames.geometry.dispose();
      this.flames.geometry = jets(boost);
    }
  }

  private pull(x: number, y: number, z: number, yaw = 0) {
    this.pad.position.set(x, y, z);
    this.pad.rotation.y = yaw;
    for (const sign of sides) {
      const band = this.bands[sign > 0 ? 1 : 0];
      const end = this.delta.set(x + sign * .346 * cos(yaw), y, z - sign * .346 * sin(yaw));
      const start = band.position.set(sign * 1.46, .667, 0);
      end.sub(start);
      start.addScaledVector(end, .5);
      band.scale.y = end.length();
      band.scale.x = band.scale.z = Math.max(.77, 1.14 - .132*band.scale.y);
      band.quaternion.setFromUnitVectors(this.stem, end.normalize());
    }
  }

  private predict(r: Ride, power: number, aim: number) {
    const angle = aim * .39, speed = (.16 + .84 * power) * r.launchSpeed;
    const count = this.markers.count = 5 + Math.round(power * 10);
    // Match the steering release damping in Ride: a free coast during the
    // first .34 s followed by a quick return to the fall line.
    let s = 0, x = 0, vx = speed * sin(angle), forward = speed * cos(angle);
    let i = 0;
    const step = .78 + .28 * power;
    for (let j = 0; i < count && j < 360 && forward > 1.15; j++) {
      vx *= 1 - (j < 40 ? 2.5 : 10) / 120;
      x += vx / 120;
      const slope = ground(s + 1, r.level) - ground(s, r.level);
      forward -= (r.drag + slope * 7) / 120;
      s += forward / 120;
      const target = step * (1 + i + (this.tick * 2 % 1));
      if (s < target) continue;
      this.place.position.set(x - vx * (s - target) / forward, ground(target, r.level) + .092, -target);
      this.place.scale.setScalar(.85 + .25 * sin(i - this.tick * 7));
      this.place.updateMatrix();
      this.markers.setMatrixAt(i++, this.place.matrix);
    }
    this.markers.count = i;
    (this.markers.material as T.MeshBasicMaterial).color.setHex(power > .84 ? 0xff9c16 : 0x00b8d3);
    this.markers.instanceMatrix.needsUpdate = true;
  }

  // Short test pulse when a new component seats. Reuse the racing jets
  // and the actual board transform, independent of simulation time.
  showUpgrade(index: number, age: number, yaw: number) {
    const t = age - 1.02;
    if (t < 0 || t >= .48) return;
    if (index === 0) {
      this.launcher.scale.y += .09 * Math.sin(22*t) * Math.exp(-7*t);
    } else if (index === 3 && this.tail.tier > 0) {
      const motor = motors[this.tail.tier];
      this.flames.visible = true;
      this.flames.position.set(-motor.z*.86*sin(yaw), motor.y, -motor.z*.86*cos(yaw));
      this.flames.rotation.set(0, yaw+PI, 0);
      this.flames.scale.z = Math.max(.01, sin(PI*t/.48)) * (.65 + .09*cos(t*62));
    }
  }

  update(r: Ride, dt: number, power: number, aim: number, ready: boolean, active: boolean, lean = false,
      finishAge?: number, home = false, homeWidth = 1, homeMix = home ? 1 : 0, reveal = 1): void {
    this.tick += dt;
    if (home || ready || active) this.equip(r);
    this.launcher.visible = reveal > .001 && (home || ready || active && r.s < 8);
    this.launcher.position.z = homeMix ? -.30 * homeMix : 0;
    this.launcher.position.y = -.77 * (1 - reveal);
    this.launcher.scale.set(1 + (homeWidth - 1) * homeMix, .6 + .4 * reveal, 1);
    this.markers.visible = ready && power >= MIN_POWER;
    if (active) this.tail.update(r);
    this.flames.visible = active && r.phase === 'run' && r.boost > 0;
    if (this.flames.visible) {
      this.flames.position.copy(this.tail.socket);
      this.flames.quaternion.copy(this.tail.rotation);
      const length = .83 + this.tail.tier*.126;
      this.flames.scale.z = (length + .16 * sin(49 * r.time) + .13 * sin(72 * r.time)) * Math.min(1, r.boost * 6);
    }
    if (homeMix > 0) {
      // Behind the bow-facing lobby sled. The race starts facing the
      // opposite way, so restore the support plane before the next pull.
      const turn = 1 - homeMix;
      const sweep = Math.sin(turn * Math.PI);
      this.pull(.172 * homeMix + .67 * sweep, .225, -.348 * homeMix + BACK * turn, -.26 * homeMix - .56 * sweep);
    } else if (ready) {
      const yaw = -aim * .39;
      this.pull(-aim * power * .70 + BACK * sin(yaw), .222, power * 1.35 + BACK * cos(yaw), yaw);
      if (this.markers.visible) this.predict(r, power, aim);
    } else if (this.launcher.visible) {
      const spring = cos(r.time * 32) * Math.exp(-r.time * 9);
      this.pull(0, .667, spring * .59);
    }
    if (this.previous !== r || !active && (this.tracks.mesh.visible || this.spray.mesh.visible)) {
      this.tracks.clear();
      this.spray.clear(r);
    }
    this.previous = r;
    this.finishAge = r.phase === 'finish' ? finishAge ?? this.finishAge + dt : 0;
    if (active) {
      this.tracks.update(r, this.tail, lean, this.finishAge);
      this.spray.update(r, Math.min(dt, .075), this.tail, lean, this.finishAge);
    } else {
      this.tracks.mesh.visible = this.spray.mesh.visible = this.spray.ripples.mesh.visible = false;
    }
  }
}
