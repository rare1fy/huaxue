import * as T from 'three'
import { ground, HALF_WIDTH, METRES, type Ride, type TrackItem } from './ride'

const { PI, sin, cos } = Math
const sides = [-1, 1] as const
const unit = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (v: number) => v * v * (3 - 2 * v)
const gold = 0xffab08, cyan = 0x02dafa, honey = 0xffdf45, white = 0xfffdf0
const blue = 0x1379ff
const festival = [0xff4051, 0xffaa00, 0x00bdb9, 0xff6094, 0x5380ff, 0xffdc20]
const pointsX = Float32Array.from({length:8}, (_,i) => cos(i*PI*.25))
const pointsY = Float32Array.from({length:8}, (_,i) => sin(i*PI*.25))

export function finishSlide(age: number) {
  return 6.4 * (1 - (1 - unit(age / .88)) ** 3)
}

// Small strips and four-point glints share the same transparent draw. All
// vertices are in world space, so the sled can occlude a ribbon behind it.
const MAX_VERTICES = 2048
class Strokes {
  readonly mesh: T.Mesh
  private readonly geometry = new T.BufferGeometry()
  private readonly points = new T.BufferAttribute(new Float32Array(MAX_VERTICES * 3), 3)
  private readonly colors = new T.BufferAttribute(new Float32Array(MAX_VERTICES * 4), 4)
  private readonly faces = new T.BufferAttribute(new Uint16Array(MAX_VERTICES * 3), 1)
  private readonly ink = new T.Color()
  private lastInk = -1
  private count = 0
  private indices = 0

  constructor(scene: T.Scene) {
    this.geometry.setAttribute('position', this.points.setUsage(T.DynamicDrawUsage))
    this.geometry.setAttribute('color', this.colors.setUsage(T.DynamicDrawUsage))
    this.geometry.setIndex(this.faces.setUsage(T.DynamicDrawUsage))
    const mat = new T.MeshBasicMaterial({ transparent: true, vertexColors: true, depthWrite: false, side: T.DoubleSide })
    mat.forceSinglePass = true
    this.mesh = new T.Mesh(this.geometry, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
    this.mesh.visible = false
    scene.add(this.mesh)
  }

  begin() { this.count = this.indices = 0 }

  private tint(color: number) {
    if (this.lastInk !== color) {
      this.ink.setHex(color)
      this.lastInk = color
    }
    return this.ink
  }

  private face(a: number, b: number, c: number) {
    const array = this.faces.array
    array[this.indices++] = a
    array[this.indices++] = b
    array[this.indices++] = c
  }

  // Each successive pair is a cross-section. The first pair of a new
  // stroke never connects to the end of the preceding one.
  pair(x: number, y: number, s: number, dx: number, dy: number, color: number, alpha: number, first: boolean, ds = 0) {
    const i = this.count
    if (i + 2 > MAX_VERTICES) return
    this.points.setXYZ(i, x + dx, y + dy, -s - ds)
    this.points.setXYZ(i + 1, x - dx, y - dy, -s + ds)
    const c = this.tint(color)
    this.colors.setXYZW(i, c.r, c.g, c.b, alpha)
    this.colors.setXYZW(i + 1, c.r, c.g, c.b, alpha * .66)
    if (!first) {
      this.face(i - 2, i - 1, i)
      this.face(i - 1, i + 1, i)
    }
    this.count += 2
  }

  star(x: number, y: number, s: number, r: number, color: number, alpha: number, angle = 0) {
    if (this.count + 9 > MAX_VERTICES || r < .005 || alpha <= 0) return
    const start = this.count++
    this.points.setXYZ(start, x, y, -s)
    this.colors.setXYZW(start, 1, 1, .94, alpha)
    const c = this.tint(color), dx = cos(angle), dy = sin(angle)
    for (let j = 0; j < 8; j++) {
      const v = this.count++
      const rad = r * (j % 2 ? .225 : j % 4 ? 1 : .81)
      this.points.setXYZ(v, x + rad * (dx * pointsX[j] - dy * pointsY[j]),
        y + rad * (dy * pointsX[j] + dx * pointsY[j]), -s)
      this.colors.setXYZW(v, c.r, c.g, c.b, alpha * (j % 2 ? 1 : .53))
      this.face(start, v, start + 1 + ((j + 1) % 8))
    }
  }

  end() {
    this.mesh.visible = this.indices > 0
    if (!this.indices) return
    this.geometry.setDrawRange(0, this.indices)
    this.points.clearUpdateRanges()
    this.colors.clearUpdateRanges()
    this.faces.clearUpdateRanges()
    this.points.addUpdateRange(0, this.count * 3)
    this.colors.addUpdateRange(0, this.count * 4)
    this.faces.addUpdateRange(0, this.indices)
    this.points.needsUpdate = this.colors.needsUpdate = this.faces.needsUpdate = true
  }
}

interface Batch {
  place(x: number, y: number, s: number, w?: number, yaw?: number, pitch?: number, h?: number, d?: number, tilt?: number): void
}
const flight = () => ({
  live: false, gem: false, start: 0, duration: 0, side: 1, x: 0, y: 0, ds: 0, yaw: 0, scale: 1, seed: 0,
})
type Flight = ReturnType<typeof flight>

export class RaceFx extends Strokes {
  private readonly flights = Array.from({ length: 12 }, flight)
  private captured = new Uint8Array(0)
  private ride?: Ride
  private cursor = 0
  private lean = false
  private clock = 0
  private lastT = 0
  private lastRace = 0
  private crashAt = -1
  private recordAt = -1
  private recordX = 0
  private takeoffTricks = 0
  private inAir = false
  private landedAt = -1
  private landedS = 0
  private landedX = 0
  private x = 0
  private y = 0
  private s = 0

  frame(r: Ride, t: number, lean: boolean) {
    this.begin()
    this.lean = lean
    if (this.ride !== r || this.lastRace > r.time) {
      this.ride = r
      this.captured = Uint8Array.from(r.items, i => Number(i.taken))
      for (const f of this.flights) f.live = false
      this.cursor = 0
      this.crashAt = -1
      this.recordAt = this.landedAt = -1
      this.inAir = false
      this.clock = t
    } else {
      // Paused runs freeze at the simulation time, even if UI time advances.
      this.clock += r.phase === 'run' ? r.time - this.lastRace : Math.max(0, Math.min(.08, t - this.lastT))
    }
    if (r.phase !== 'run' || r.airborne) {
      this.landedAt = -1
      if (!this.inAir) this.takeoffTricks = r.tricks
    } else if (this.inAir && r.tricks > this.takeoffTricks) {
      this.landedAt = r.time
      this.landedS = r.s
      this.landedX = r.x
    }
    this.inAir = r.phase === 'run' && r.airborne
    this.lastT = t
    this.lastRace = r.time
    if (r.phase !== 'crash') this.crashAt = -1
    else if (this.crashAt < 0) this.crashAt = this.clock
  }

  pickup(r: Ride, item: TrackItem, index: number, batch: Batch) {
    if (item.taken && this.captured[index]) return
    const gem = item.kind === 'gem', t = this.clock, { x, s } = item
    const y = ground(s, r.level) + (item.y ?? .9) + .085 * sin(t * 3.2 + s * .31)
    const a = t * 2.16 + s * .061
    // The face hangs briefly before the thinner edge swings past.
    const yaw = gem ? .5 * sin(t * 2 + s) : a - .37 * sin(2 * a)
    const w = gem ? 1.18 : 1.04
    if (item.taken) {
      this.captured[index] = 1
      const f = this.flights[this.cursor++ % this.flights.length]
      f.live = true
      f.gem = gem
      f.duration = r.magnet > 0 ? .28 : .12
      f.start = t
      f.side = Math.abs(x - r.x) > .44 ? Math.sign(x - r.x) : this.cursor % 2 ? 1 : -1
      f.x = x
      f.y = y
      f.ds = s - r.s
      f.yaw = yaw
      f.scale = w
      f.seed = s
      return
    }
    batch.place(x, y, s, w, yaw)
    const dist = s - r.s
    if (dist < 0 || dist > (this.lean ? 14 : 26)) return
    const face = gem ? 1 : Math.abs(cos(yaw))
    const shine = Math.max(0, 1 - 4 * Math.abs(sin(t * 2.31 + s * .127)))
    const kick = Math.max(shine, unit(1 - Math.abs(dist - 7) * .5))
    if (kick > .04) this.star(x + .18 * face, y + .24, s - .24, .245 * kick, gem ? cyan : honey, kick, .12 + t * .71)
  }

  // Evaluate in the rider's moving frame: a fixed world-space Bezier would
  // push the coin behind the chase camera at rocket speed.
  private sample(f: Flight, r: Ride, s: number, h: number, t: number) {
    const arc = sin(t * PI), pull = smooth(t), grab = f.duration > .2
    const bend = Math.abs(f.x - r.x) > .6 ? .23 : grab ? .98 : .65
    this.x = f.x + (r.x - f.x) * pull + f.side * (bend * arc + .34 * pull)
    this.y = f.y + (h + 1.03 - f.y) * pull + arc * (grab ? .94 : .52)
    this.s = s + f.ds * (1 - t) - .56 * pull
  }

  private collect(f: Flight, r: Ride, s: number, h: number, coin: Batch, gem: Batch) {
    const elapsed = this.clock - f.start
    const k = elapsed / f.duration, color = f.gem ? cyan : gold
    if (elapsed > f.duration + .225) {
      f.live = false
      return
    }
    if (k < 1.26) {
      const steps = this.lean ? 5 : 9
      let px = 0, py = 0, ps = 0
      for (let j = 0; j <= steps; j++) {
        const u = j / steps, a = unit(k - (1 - u) * .46)
        this.sample(f, r, s, h, a)
        const width = (f.gem ? .067 : .056) * u * (1 - unit((k - .9) / .36))
        const dx = this.x - px, dy = this.y - py + .3 * (this.s - ps)
        const scale = width / Math.max(.001, Math.hypot(dx, dy))
        this.pair(this.x, this.y, this.s, -dy * scale, dx * scale, j === steps ? white : color, .93 * u, j === 0)
        px = this.x
        py = this.y
        ps = this.s
      }
      this.sample(f, r, s, h, unit(k - .21))
      this.star(this.x, this.y, this.s, .079, color, .86, k * 2)
    }
    if (k < 1) {
      this.sample(f, r, s, h, k)
      const size = f.scale * (1 + .14 * sin(PI * k)) * (1 - smooth(unit((k - .61) / .39)))
      const yaw = f.yaw + f.side * PI * (f.duration > .2 ? 2 : 1) * smooth(k)
      if (size > .018) (f.gem ? gem : coin).place(this.x, this.y, this.s, size, yaw, .33 * sin(k * PI))
      return
    }
    const u = unit((elapsed - f.duration) / .225)
    const x = r.x + .37 * f.side, y = h + 1.08, z = s - .62
    this.star(x, y, z, .365 * (1 - u) ** 1.35, color, 1 - u, .08 + u * .65)
    for (let j = 0; j < (this.lean ? 3 : 5); j++) {
      const a = f.seed + j * 2.4, d = .09 + .49 * (1 - (1 - u) ** 3)
      this.star(x + cos(a) * d, y + sin(a) * d + u * .34, z - .06,
        (.045 + .085 * sin(PI * u)) * (1 - u), j % 2 ? color : white, 1 - u * u, a + u)
    }
  }

  private field(r: Ride) {
    const fade = unit(r.magnet * 3)
    for (const side of sides) {
      const color = side > 0 ? 0x12cdea : 0xff5261
      const steps = this.lean ? 10 : 17
      for (let i = 0; i <= steps; i++) {
        const k = i / steps
        const a = r.time * 6.5 + (side > 0 ? 0 : PI) + k * 1.85
        const x = r.x + cos(a) * .98, y = r.h + .52 + .13 * cos(a + .17), s = r.s + sin(a) * .94
        const wide = .026 * fade * k
        this.pair(x, y, s, wide * cos(a), wide, color, k * .77 * fade, i === 0)
        if (i === steps) this.star(x, y, s, .105, color, fade, a)
      }
    }
  }

  // Light propagates along the painted line itself, even if we fly over it.
  private seam(x: number, y: number, s: number, t: number, reach: number) {
    if (t < 0 || t >= 1) return
    const head = 1 - .86 * (1 - t) ** 3, tail = smooth(t)
    for (const side of sides) {
      for (let j = 0; j <= 4; j++) {
        const k = j / 4, w = sin(PI * k)
        const offset = reach * (tail + k * (head - tail))
        this.pair(x + side * offset, y, s, 0, .038 * w, j === 2 ? white : cyan,
          (1 - t * t) * w, j === 0, .18 * w)
      }
    }
  }

  // The leading edge cuts up and out from the runner. Its shorter echo
  // stays with the sled after the painted line drops behind the camera.
  private cut(r: Ride, t: number, echo: boolean) {
    if (t < 0 || t >= 1) return
    const start = smooth(unit((t - .28) / .72)), end = 1 - .87 * (1 - t) ** 3
    const alpha = (1 - t ** 3) * (echo ? .81 : 1), steps = this.lean ? 6 : 10
    for (const side of sides) {
      for (let pass = 0; pass < (echo ? 1 : 2); pass++) {
        for (let j = 0; j <= steps; j++) {
          const k = j / steps, u = start + (end - start) * k
          const x = r.x + side * (.39 + (echo ? 1.25 : 1.65) * u)
          const y = r.h + .12 + (echo ? .46 : .96) * u ** 3
          const s = r.s - .26 - (echo ? .28 : 0) - .78 * u - .52 * t
          const w = (echo ? .056 : .116) * sin(PI * k) * (1 - .32 * t)
          const width = pass ? w * .37 : w
          this.pair(x, y + (pass ? w * .36 : 0), s, -side * u * u * width, width,
            pass ? white : k > (echo ? .43 : .78) ? cyan : blue, alpha, j === 0)
          if (pass && j === steps) this.star(x, y, s, .18 * alpha, blue, alpha, side * t)
        }
      }
    }
  }

  record(r: Ride, best: number) {
    if (r.phase !== 'run' || r.distance <= best * METRES) return
    if (this.recordAt < 0) {
      // Also recover the crossing for a preview starting mid-run.
      const over = r.s - best - 1 / METRES
      this.recordAt = Math.max(0, r.time - Math.max(0, over) / Math.max(.52, r.speed))
      this.recordX = r.x - r.vx * (r.time - this.recordAt)
    }
    const age = r.time - this.recordAt
    if (age >= .5) return
    if (age < .24) this.seam(this.recordX, ground(best, r.level) + .083, best, age / .24, 3.1)
    this.cut(r, age / .39, false)
    if (!this.lean) this.cut(r, (age - .11) / .39, true)
  }

  plant(r: Ride, age: number, x: number, y: number) {
    // The pole hits at .32s. Follow the outcome clock after physics stops.
    const t = (age - .32) / .43
    if (t < 0 || t >= 1) return
    this.seam(x, y + .083, r.s, t * 1.6, 1.37)
    const head = 1 - (1 - unit(t * 2.6)) ** 2, tail = smooth(unit(t * 1.36))
    for (let j = 0; j <= 4; j++) {
      const u = j / 4
      this.pair(x, y + .075 + .93 * (tail + u * (head - tail)), r.s - .057,
        .052 * sin(PI * u), 0, j > 2 ? white : cyan, 1 - t, j === 0)
    }
    this.star(x, y + .075 + .93 * head, r.s - .067, .224 * sin(PI * t), honey, 1 - t * t, t * .83)
  }

  // Sample the signed rotation directly so the stroke also tracks reversed
  // flips, variable frame rates and a frozen pose in the gallery.
  private flip(r: Ride) {
    const angle = Math.abs(r.pitch)
    const fade = unit((angle - .47) * 1.7) * unit((2 * PI - .31 - angle) * 1.43)
    if (fade <= 0) return
    const steps = this.lean ? 7 : 12, span = Math.min(2.9, angle)
    for (const side of sides) {
      for (let j = 0; j <= steps; j++) {
        const u = j / steps, a = r.pitch - Math.sign(r.pitch) * span * (1 - u)
        const down = sin(a), up = cos(a), width = .079 * fade * u
        const x = r.x + side * (1.23 - .43 * down)
        const y = r.h + .89 + up, s = r.s - .95 * down
        this.pair(x, y, s, -side * down * width, up * width,
          u < .67 ? gold : j === steps ? white : honey, (1 - (1 - u) ** 2) * fade, j === 0, -down * width)
        if (j === steps) this.star(x, y, s, .138 * fade, honey, fade, a)
      }
    }
  }

  private landing(r: Ride) {
    const t = (r.time - this.landedAt) / .42
    if (t >= 1) {
      this.landedAt = -1
      return
    }
    const distance = r.s - this.landedS + .35, length = Math.min(3.4, distance)
    const fade = 1 - t * t, steps = this.lean ? 4 : 7
    for (const side of sides) {
      for (let j = 0; j <= steps; j++) {
        const k = j / steps, s = r.s - .3 - length * k
        const x = r.x + (this.landedX - r.x) * k * length / distance
        const y = ground(s, r.level) + .068
        const width = .121 * fade * sin(PI * k)
        this.pair(x + side * (.4 + .69 * k * k), y, s, width, 0,
          k < .3 ? white : k < .6 ? honey : gold, fade, j === 0)
      }
    }
  }

  private impact(r: Ride, age: number) {
    // Short, asymmetric impact strokes precede a slower arc of dazed stars.
    if (age < .19) {
      const t = age / .19
      for (let j = 0; j < 12; j++) {
        const a = j * PI / 6 + .12, x = cos(a), y = sin(a)
        const size = (j % 2 ? .69 : 1.15) * (1 - (1 - t) ** 3)
        for (let i = 0; i < 3; i++) {
          const d = .29 + size * (.12 + i * .43)
          const w = (i === 1 ? .115 : .003) * (1 - t)
          this.pair(r.x + x*d, r.h + .8 + y*d, r.s - .16, -w*y, w*x,
            i === 1 ? 0xff7d38 : white, .97 - t*.9, i === 0)
        }
      }
    }
    if (age < .08 || age > .76) return
    for (let i = 0; i < 3; i++) {
      const a = i * 2.094 + age * 8.4
      const k = sin((age-.08) * PI / .68)
      this.star(r.x + .63*cos(a), r.h + 1.62 + .12*sin(a), r.s + .39*sin(a), k * .185, gold, k, a)
    }
  }

  private tape(r: Ride, age: number) {
    const ended = r.phase === 'finish'
    if (ended && age >= .57) return
    const t = ended ? unit(age / .57) : 0
    const y = ground(r.length, r.level)
    const fade = 1 - smooth(unit((t - .59) / .41))
    // Each half stays anchored to its own post. Take up the slack on
    // contact, carry the split ends forward, then let them peel sideways.
    const contact = ended ? 1 : smooth(unit(1 - (r.length - r.s) / 1.02))
    const reel = 1 - (1 - t) ** 3
    for (const side of sides) {
      const span = HALF_WIDTH + .29 - side * r.x
      const steps = this.lean ? 12 : 21
      for (let i = 0; i <= steps; i++) {
        const k = i / steps
        const offset = k * k * k
        const curl = t * 13 + k * 8 + side
        const end = offset * contact
        const x = side * (HALF_WIDTH + .29) - side * span * k +
          side * reel * end * Math.min(span * .88, 3.45 + .27 * sin(curl))
        const s = r.length + end * (.76 + 3.95 * reel + .38 * t * sin(curl))
        const sag = .11 * (1 - (x / (HALF_WIDTH + .29)) ** 2)
        const lift = 1 - sag + end * (.13 + t * (3.97 - 3.2 * t) + .37 * t * cos(curl))
        const twist = end * reel * (1.4 + 1.5 * sin(curl))
        this.pair(x, y + lift, s, 0, .095 * cos(twist), 0xfa4652, fade, !i, .095 * sin(twist))
      }
      if (ended && t < .62) {
        const u = t / .62
        this.star(r.x + side * (.6 + 1.75 * reel), y + .98 + .69 * u,
          r.length + .73 + 3.2 * reel, .26 * sin(PI * u), honey, 1 - u * u, side * u)
      }
    }
  }

  private finish(r: Ride, age: number, h: number) {
    const dist = r.length - r.s
    this.tape(r, age)
    if (r.phase !== 'finish') {
      if (dist < 40 && dist > 3) {
        const beat = this.clock * 3.2
        for (const side of sides) {
          const x = side * (.81 + .24 * cos(beat))
          this.star(x, ground(r.length, r.level) + 8.38 + .17 * sin(beat), r.length - .59, .26, honey, .8, beat)
        }
      }
      return
    }
    // Corkscrew streamers rise from the gate, then from a second pair
    // of fountains beyond it. The ribbons have independent drag and sag.
    for (const side of sides) for (let n = 0; n < (this.lean ? 4 : 7); n++) {
      const late = n % 2 !== 0, launch = (late ? .35 : 0) + n * .029 + (side > 0 ? .022 : 0)
      const time = age - launch, span = late ? 1.38 : .94
      if (time < 0 || time > span) continue
      const color = festival[(n * 3 + (side < 0 ? 0 : 2) + Math.floor(n / 2)) % festival.length]
      const step = this.lean ? 9 : 16, seed = n * .93 + side
      const base = r.length + (late ? 7.23 : 1.08)
      const height = ground(base, r.level)
      for (let j = 0; j <= step; j++) {
        const u = j / step, t = Math.max(0, time - (1 - u) * .36)
        const phi = t * 21 + seed, curl = .05 + .15 * t
        const x = r.x + side * ((late ? 1.56 : 2.38) - (.53 + n * .21) * t + .21 * sin(seed) + curl * sin(phi))
        const y = height + .04 + (late ? 2.04 : 0) + t * ((late ? 4.7 : 8.1) + 1.44 * cos(seed)) - t * t * (late ? 4.02 : 6.4)
        const s = base + (late ? -.67 : 5.4) * t + curl * cos(phi)
        const width = .044 * (.38 + .62 * Math.abs(sin(phi * 1.4))) * (.25 + .75 * u)
        this.pair(x, y, s, width, width * .49 * cos(phi), color, unit((span - time) * 4) * unit(u * 4), j === 0)
        if (j === step) this.star(x, y, s, .084, color, unit((span - time) * 4), seed + t * 2)
      }
    }
    // The turn ends on a compact gold sunburst behind the rider.
    const s = r.length + 6.4
    for (let j = 0; j < 18; j++) {
      const k = (age - .87 - (j % 3) * .045) / .57
      if (k < 0 || k > 1) continue
      const a = j * 2 * PI / 18 + .045
      const x = cos(a), y = sin(a)
      const length = (1 - (1 - k) ** 3) * (j % 2 ? 1.34 : .92)
      for (let i = 0; i < 3; i++) {
        const d = .47 + length * (.45 + .275 * i + .34 * k)
        const w = (i === 1 ? .055 : .002) * (1 - k)
        this.pair(r.x + x * d, h + 1 + y * d, s + 1.06, -w * y, w * x, i === 2 ? gold : honey, (1 - k) * .94, i === 0)
      }
      if (!(j % 2)) this.star(r.x + x * (.48 + length), h + 1 + y * (.48 + length), s + .83, .19 * sin(PI * k), gold, 1 - k, a)
    }
    for (let j = 0; j < 8; j++) {
      const k = (age - .98 - .11 * j) / .38
      if (k < 0 || k > 1) continue
      this.star(r.x + (j % 2 ? 1 : -1) * (.76 + .23 * sin(j * 2)), h + .56 + .19 * j + .21 * k, s - .32,
        .17 * sin(k * PI), j % 3 ? honey : cyan, .96, k * .66)
    }
  }

  render(r: Ride, age: number, coin: Batch, gem: Batch) {
    const finish = r.phase === 'finish'
    const s = r.s + (finish ? finishSlide(age) : 0)
    const h = finish ? ground(s, r.level) : r.h
    for (const f of this.flights) if (f.live) this.collect(f, r, s, h, coin, gem)
    if (r.phase === 'run') {
      if (r.magnet > 0) this.field(r)
      if (r.airborne) this.flip(r)
      else if (this.landedAt >= 0) this.landing(r)
    }
    if (r.phase === 'crash') this.impact(r, this.clock - this.crashAt)
    if (r.length - r.s < 40) this.finish(r, age, h)
    this.end()
  }
}
