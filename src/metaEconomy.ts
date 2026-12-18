export const MAX_TICKETS = 10;
const REFILL_MS = 600_000;
const DAY = 86_400_000;

export type Summary = {
  level: number; distance: number; win: boolean; coins: number; gems: number;
  chests: number; tricks: number; airtime: number; tickets: number;
};
export type Gift = Partial<Record<'coins'|'gems'|'tickets'|'doubles'|'chests', number>>;
export type Counters = ReturnType<typeof emptyCounters>;

function emptyCounters() {
  return { runs: 0, wins: 0, distance: 0, coins: 0, airtime: 0, tricks: 0, tickets: 0, upgrades: 0 };
}

// Calendar events follow the player's local dates, even across a daylight-saving change.
function localDay(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY;
}
function monday(day: number) { return day - ((day + 3) % 7); }

function newSave(now: number) {
  const day = localDay(now);
  return {
    coins: 300, gems: 30, tickets: MAX_TICKETS, doubles: 1, autoTriple: false, noAds: false,
    level: 1, best: {} as Record<number, number>, lastDistance: {} as Record<number, number>, upgrades: [0, 0, 0, 0],
    hero: 0, sled: 0, heroes: [0], sleds: [0],
    sound: true, music: true, haptic: true, saver: false, reminders: true, rating: 0,
    last: now, refillAt: 0, day, week: monday(day),
    today: emptyCounters(), weekly: emptyCounters(), dailyBase: 0, weeklyBase: 0,
    dailyClaims: [] as number[], weeklyClaims: [] as number[], medalClaims: [] as number[],
    signDay: 0, signs: 0, milestones: [] as number[], returnDay: 0, returnClaims: [] as number[],
    chests: 0, chestAt: 0, opened: 0, adChests: 0, adTickets: 0,
    bank: 0, bankLevel: 0, runs: 0, season: 0, premium: false,
    freeClaims: [] as number[], paidClaims: [] as number[], unclaimed: 0,
    calendarStart: day, calendarClaims: [] as number[],
    starter: false, chain: 0, deals: [] as number[], comebackDeal: false, failures: 0,
  };
}
export type Save = ReturnType<typeof newSave>;

function load(raw: string | undefined, now: number): Save {
  const out = newSave(now);
  if (!raw) return out;
  let values: Partial<Save>;
  try { values = JSON.parse(raw); } catch { return out; }
  if (!values || typeof values !== 'object' || Array.isArray(values)) return out;
  const valid = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v < 1e15;
  for (const key of Object.keys(out) as (keyof Save)[]) {
    const v = values[key];
    if (typeof out[key] === 'number' && valid(v)) Object.assign(out, { [key]: Math.floor(v) });
    if (typeof out[key] === 'boolean' && typeof v === 'boolean') Object.assign(out, { [key]: v });
    if (Array.isArray(out[key]) && Array.isArray(v))
      Object.assign(out, { [key]: v.filter(n => valid(n) && Number.isInteger(n)) });
  }
  for (const scope of ['today','weekly'] as const) {
    for (const key of Object.keys(out[scope]) as (keyof Counters)[]) {
      const value = values[scope]?.[key];
      if (valid(value)) out[scope][key] = value;
    }
  }
  for (const field of ['best','lastDistance'] as const) {
    for(const [key, score] of Object.entries(values[field] || {})){
      if (/^[1-9]\d*$/.test(key) && valid(score)) out[field][Number(key)] = score;
    }
  }
  out.level = Math.max(1, out.level);
  out.week = monday(out.day);
  if (out.calendarStart > out.day || out.day - out.calendarStart >= 25) out.calendarStart = out.day;
  out.upgrades = Array.from({ length: 4 }, (_, i) => Math.min(out.upgrades[i] || 0, i===3?20:99999));
  out.heroes = [...new Set([0, ...out.heroes.filter(n => n < 9)])];
  out.sleds = [...new Set([0, ...out.sleds.filter(n => n < 8)])];
  if (!out.heroes.includes(out.hero)) out.hero = 0;
  if (!out.sleds.includes(out.sled)) out.sled = 0;
  return out;
}

export const thresholds = [2, 6, 12, 20];
export const seasonGifts: Gift[] = [{ coins: 100 }, { chests: 1 }, { doubles: 2 }, { gems: 18 }];

export class Economy {
  readonly data: Save;
  protected now: number;

  constructor(raw?: string, now = Date.now()) {
    this.now = now;
    this.data = load(raw, now);
    this.refresh(now);
  }

  get chestWait(): number { return Math.max(0, this.data.chestAt - this.now); }

  get waitSeconds(): number {
    if (this.data.tickets >= MAX_TICKETS) return 0;
    return this.data.refillAt ? Math.max(0, Math.ceil((this.data.refillAt - this.now) / 1000)) : REFILL_MS / 1000;
  }

  protected get weekday() { return this.data.day - this.data.week; }
  protected get giftDay() { return this.data.day - this.data.calendarStart + 1; }
  protected get bankLimit() { return 300 + 100 * Math.min(7, this.data.bankLevel); }
  protected get rank() { return this.data.upgrades.reduce((a,b) => a+b, 0); }

  refresh(now: number) {
    this.now = now;
    const d = this.data;
    const day = localDay(now);
    if (d.tickets < MAX_TICKETS) {
      if (!d.refillAt) d.refillAt = Math.min(now, d.last) + REFILL_MS;
      if (now >= d.refillAt) {
        const gained = 1 + Math.floor((now - d.refillAt) / REFILL_MS);
        d.tickets = Math.min(MAX_TICKETS, d.tickets + gained);
        d.refillAt += gained * REFILL_MS;
      }
    }
    if (d.tickets >= MAX_TICKETS) d.refillAt = 0;
    if (day > d.day) {
      if (day - d.day >= 3) {
        d.returnDay = day;
        d.returnClaims = [];
      }
      if (monday(day) > d.week) {
        // Keep earned pass gifts available after the change of week.
        thresholds.forEach((score, i) => {
          if (d.season >= score) {
            if (!d.freeClaims.includes(i)) d.unclaimed++;
            if (d.premium && !d.paidClaims.includes(i)) d.unclaimed++;
          }
        });
        d.week = monday(day);
        d.weekly = emptyCounters();
        d.weeklyBase = this.rank;
        d.weeklyClaims = [];
        d.medalClaims = [];
        d.season = 0;
        d.freeClaims = [];
        d.paidClaims = [];
        d.premium = false;
        d.chain = 0;
        d.deals = [];
        d.comebackDeal = false;
      }
      d.day = day;
      d.today = emptyCounters();
      d.dailyBase = this.rank;
      d.dailyClaims = [];
      d.adChests = d.adTickets = 0;
      if (this.giftDay > 25) {
        d.calendarStart += 25 * Math.floor((this.giftDay - 1) / 25);
        d.calendarClaims = [];
      }
    }
    d.today.upgrades = Math.max(0, this.rank - d.dailyBase);
    d.weekly.upgrades = Math.max(0, this.rank - d.weeklyBase);
    d.last = now;
  }

  protected grant(gift: Gift) {
    const d = this.data;
    for (const key of Object.keys(gift) as (keyof Gift)[]) d[key] += gift[key] || 0;
    if (d.tickets >= MAX_TICKETS) d.refillAt = 0;
  }

  private bankShare(coins:number) { return Math.max(5, Math.floor(coins / 4)); }

  addBonus(original:number, extra:number) {
    const d = this.data;
    d.coins += extra;
    d.today.coins += extra;
    d.weekly.coins += extra;
    // An optional bonus must produce the same deposit as automatic triple earnings.
    d.bank = Math.min(this.bankLimit,d.bank + this.bankShare(original+extra) - this.bankShare(original));
  }

  // The launcher has already spent the tickets and any double rocket.
  // The amounts supplied by the tally include all run multipliers.
  record(r: Summary) {
    this.refresh(this.now);
    const d = this.data;
    this.grant({ coins: r.coins, gems: r.gems, chests: r.chests });
    d.runs++;
    d.best[r.level] = Math.max(d.best[r.level] || 0, r.distance);
    d.lastDistance[r.level] = r.distance;
    if (r.win) d.level = Math.max(d.level, r.level + 1);
    d.failures = r.win ? 0 : d.failures + 1;
    d.bank = Math.min(this.bankLimit, d.bank + this.bankShare(r.coins));
    d.season += 1 + Number(r.win) + Math.min(2, Math.floor(r.tricks));
    for (const stats of [d.today, d.weekly]) {
      stats.runs++;
      stats.distance += r.distance;
      stats.wins += Number(r.win);
      stats.coins += r.coins;
      stats.airtime += r.airtime;
      stats.tricks += r.tricks;
      stats.tickets += r.tickets;
    }
  }
}
