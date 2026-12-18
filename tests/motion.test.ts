import { describe, expect, it, vi } from 'vitest';
import type { Game } from '../src/game';
import type { Sheet } from '../src/meta';
import { Pickups } from '../src/motion';
import { inputReady, UiMotion } from '../src/uiMotion';

describe('Pickups', () => {
  it('holds every same-frame prize until arrival and chimes once per item', () => {
    const p = new Pickups();
    const chime = vi.fn();
    p.add('coin', 2, false);
    p.add('coin', 5, false);
    p.add('gem', 3, false);
    p.add('chest', 1, false);
    const { arrival } = p.flights[0];
    expect(arrival).toBeGreaterThan(0);
    expect(p.flights).toHaveLength(4);

    p.tick(arrival - .001, chime);
    p.tick(0, chime);
    expect(p.pending).toEqual({ coin: 7, gem: 3, chest: 1 });
    expect(chime).not.toHaveBeenCalled();

    p.tick(arrival - p.time, chime);
    expect(p.pending).toEqual({ coin: 0, gem: 0, chest: 0 });
    expect(p.impact).toEqual({ coin: arrival, gem: arrival, chest: arrival });
    expect(p.flights).toHaveLength(0);
    expect(chime.mock.calls.map(([kind]) => kind).sort()).toEqual(['chest', 'coin', 'coin', 'gem']);
    p.tick(0, chime);
    p.tick(2, chime);
    expect(chime).toHaveBeenCalledTimes(4);
  });

  it('lets a later ordinary pickup arrive before a magnetic one', () => {
    const p = new Pickups();
    const chime = vi.fn();
    p.add('coin', 7, true);
    const magnetic = p.flights[0];
    p.tick(1 / 60, chime);
    p.add('coin', 3, false);
    const ordinary = p.flights.find(f => f.value === 3)!;
    expect(ordinary.arrival).toBeLessThan(magnetic.arrival);

    p.tick((ordinary.arrival + magnetic.arrival) / 2 - p.time, chime);
    expect(p.pending.coin).toBe(7);
    expect(p.impact.coin).toBe(ordinary.arrival);
    expect(p.flights).toEqual([magnetic]);
    expect(chime).toHaveBeenCalledTimes(1);
    p.tick(1, chime);
    expect(p.pending.coin).toBe(0);
    expect(p.impact.coin).toBe(magnetic.arrival);
    expect(chime.mock.calls).toEqual([['coin'], ['coin']]);
  });

  it('keeps the latest impact when one long frame crosses both arrivals in reverse order', () => {
    const p = new Pickups();
    const chime = vi.fn();
    p.add('coin', 1, true);
    p.add('coin', 2, false);
    const last = Math.max(...p.flights.map(f => f.arrival));
    p.tick(last + .1, chime);
    expect(p.impact.coin).toBe(last);
    expect(p.pending.coin).toBe(0);
    expect(chime).toHaveBeenCalledTimes(2);
  });

  it('projects each group at handoff and preserves its exact anchor when the camera moves', () => {
    const p = new Pickups();
    const chime = vi.fn();
    p.add('gem', 1, false);
    p.add('chest', 1, false);
    p.add('coin', 1, true);
    const [first, second, magnetic] = p.flights;
    expect(first.start).toBeGreaterThan(0);
    expect(magnetic.start).toBeGreaterThan(first.start);
    p.project(.1, .4);
    p.tick(first.start, chime);
    p.project(0, .375);
    expect(magnetic.x).toBeNaN();
    expect(magnetic.y).toBeNaN();

    p.tick(magnetic.start - p.time, chime);
    p.project(.625, 1);
    p.project(.8, .9);
    expect(first).toMatchObject({ x: 0, y: .375 });
    expect(second).toMatchObject({ x: 0, y: .375 });
    expect(magnetic).toMatchObject({ x: .625, y: 1 });
    expect(chime).not.toHaveBeenCalled();
  });

  it('resets the clock, impact, pending prizes and flight sequence without a stale chime', () => {
    const p = new Pickups();
    const chime = vi.fn();
    p.add('coin', 2, false);
    const { side, arrival } = p.flights[0];
    p.tick(arrival, chime);
    p.add('gem', 3, true);
    p.add('chest', 1, false);
    p.reset();
    expect(p).toMatchObject({ time: 0, pending: { coin: 0, gem: 0, chest: 0 }, flights: [] });
    expect(p.impact).toEqual(new Pickups().impact);
    p.tick(2, chime);
    expect(chime.mock.calls).toEqual([['coin']]);
    p.add('coin', 2, false);
    expect(p.flights[0].side).toBe(side);
  });
});

// Feed only the clock, route, input and balances read by the animation layer.
function ui() {
  const motion = new UiMotion();
  const g = {
    mode: 'home', stack: [] as string[],
    get panel() { return this.stack[this.stack.length - 1] || ''; },
    active: true, inputRevision: 0, opening: -1, returning: -1, showcase: -1, upgradeAt: -10,
    t: 0, preview: false, pressed: '', tapTime: -1, tapId: '',
    d: { coins: 0, gems: 1, tickets: 0, chests: 0, doubles: 0 },
  } as Game;
  const hud = { inputRevision: -1, get panelBlocked() { return motion.panelBlocked; } };
  function draw(frame: number, sheet?: Sheet) {
    g.t = frame / 30;
    motion.begin(g);
    motion.updateSheet(g, sheet);
    hud.inputRevision = g.inputRevision;
  }
  draw(0);
  return { motion, g, hud, draw };
}

function panel(active = 0): Sheet {
  return {
    title: 'Test',
    tabs: ['A', 'B'].map((id, index) => ({ id, label: id, active: index === active })),
    rows: [{ id: 'claim', icon: 'gift', title: 'Gift' }],
  };
}

describe('UiMotion', () => {
  it('blocks a second tap on the old HUD before opening, swapping and closing a panel', () => {
    const { g, hud, draw } = ui();
    expect(inputReady(g, hud)).toBe(true);
    g.stack.push('test');
    g.inputRevision++;
    expect(inputReady(g, hud)).toBe(false);
    draw(1, panel());
    expect(inputReady(g, hud)).toBe(false);
    draw(4, panel());
    expect(inputReady(g, hud)).toBe(true);

    // A tab switch keeps the same route name and stack depth.
    g.inputRevision++;
    expect(inputReady(g, hud)).toBe(false);
    draw(5, panel(1));
    draw(7, panel(1));
    expect(inputReady(g, hud)).toBe(false);
    draw(8, panel(1));
    expect(inputReady(g, hud)).toBe(true);

    g.stack.pop();
    g.inputRevision++;
    expect(inputReady(g, hud)).toBe(false);
    draw(9);
    draw(12);
    expect(inputReady(g, hud)).toBe(false);
    draw(13);
    expect(inputReady(g, hud)).toBe(true);
  });

  it('rejects stale racing controls immediately on pause and waits for the overlay to clear', () => {
    const { g, hud, draw } = ui();
    g.mode = 'run';
    draw(1);
    expect(inputReady(g, hud)).toBe(true);
    g.stack.push('pause');
    g.inputRevision++;
    expect(inputReady(g, hud)).toBe(false);
    draw(2, panel());
    draw(6, panel());
    expect(inputReady(g, hud)).toBe(true); // The pause menu itself must work.
    g.stack.pop();
    g.inputRevision++;
    draw(7);
    expect(inputReady(g, hud)).toBe(false);
    draw(13);
    expect(inputReady(g, hud)).toBe(true);
  });

  it('keeps showcase, return and background frames noninteractive', () => {
    const { g, hud } = ui();
    g.showcase = 0;
    expect(inputReady(g, hud)).toBe(false);
    g.showcase = -1;
    g.returning = 0;
    expect(inputReady(g, hud)).toBe(false);
    g.returning = -1;
    g.active = false;
    expect(inputReady(g, hud)).toBe(false);
    g.active = true;
    expect(inputReady(g, hud)).toBe(true);
  });

  it('accepts another ordinary upgrade as soon as the new price is displayed', () => {
    const { g, hud, draw } = ui();
    draw(1);
    expect(inputReady(g, hud)).toBe(true);
    g.upgradeAt = g.t;
    expect(inputReady(g, hud)).toBe(false);
    draw(2);
    expect(inputReady(g, hud)).toBe(true);
  });

  it('compresses on press, rebounds across neutral at 30 fps and settles', () => {
    const { motion, g, draw } = ui();
    g.pressed = 'claim';
    draw(1);
    const press = motion.press('claim', false);
    expect(press).toBeGreaterThan(0);
    expect(motion.press('other', false)).toBe(0);
    draw(4);
    expect(motion.press('claim', false)).toBeGreaterThan(press);
    g.pressed = '';
    draw(5);
    expect(motion.press('claim', false)).toBeGreaterThan(0);
    draw(8);
    expect(motion.press('claim', false)).toBeLessThan(0);
    draw(15);
    expect(motion.press('claim', false)).toBe(0);
  });

  it('captures a tap between frames without replaying it on another layer', () => {
    const { motion, g, draw } = ui();
    g.tapId = 'claim';
    g.tapTime = 1 / 60;
    draw(1);
    expect(motion.press('claim', false)).toBeGreaterThan(0);
    g.stack.push('test');
    draw(2, panel());
    expect(motion.press('claim', true)).toBe(0);
    expect(motion.press('claim', false)).toBe(0);
    g.tapTime = g.t;
    draw(3, panel());
    expect(motion.press('claim', true)).toBeGreaterThan(0);
    expect(motion.press('claim', false)).toBe(0);
    draw(12, panel());
    expect(motion.press('claim', true)).toBe(0);
  });

  it('retains the latest rows through tab changes and closing, ignoring countdown updates', () => {
    const { motion, g, draw } = ui();
    g.stack.push('test');
    draw(1, panel());
    expect(motion.transition).toBe('open');
    const updated = { ...panel(), sub: '00:12' };
    draw(12, updated);
    expect(motion.age).toBeGreaterThan(0);
    expect(motion.previous).toBeUndefined();

    const next = panel(1);
    draw(13, next);
    expect(motion.transition).toBe('swap');
    expect(motion.direction).toBe(1);
    expect(motion.current?.sheet).toBe(next);
    draw(14, next);
    expect(motion.previous?.sheet).toBe(updated);
    draw(22, next);
    expect(motion.previous).toBeUndefined();

    draw(23, updated);
    expect(motion.direction).toBe(-1);
    g.stack.pop();
    draw(24);
    expect(motion.transition).toBe('close');
    expect(motion.current).toBeUndefined();
    draw(25);
    expect(motion.previous?.sheet).toBe(updated);
    draw(33);
    expect(motion.previous).toBeUndefined();
  });

  it('animates only positive wallet changes once, from the tapped row', () => {
    const { motion, g, draw } = ui();
    g.stack.push('test');
    const sheet = panel();
    draw(2, sheet);
    motion.rowCenter('claim', 187);
    g.tapId = 'claim';
    g.tapTime = g.t;
    g.d.gems--;
    g.d.coins += 9;
    draw(3, sheet);
    draw(4, sheet);
    expect(motion.awards).toMatchObject([{ icon: 'coin', amount: 9, y: 187 }]);
    draw(34, sheet);
    expect(motion.awards).toHaveLength(0);
  });

  it('keeps gallery frames settled even during a tab change, press and award', () => {
    const { motion, g, draw } = ui();
    g.stack.push('test');
    draw(1, panel());
    g.preview = true;
    g.pressed = 'claim';
    g.d.coins++;
    const next = panel(1);
    draw(2, next);
    expect(motion.quiet).toBe(true);
    expect(motion.panelBlocked).toBe(false);
    expect(motion.current?.sheet).toBe(next);
    expect(motion.previous).toBeUndefined();
    expect(motion.age).toBeGreaterThan(1);
    expect(motion.press('claim', true)).toBe(0);
    expect(motion.awards).toHaveLength(0);
    g.stack.pop();
    draw(3);
    expect(motion.previous).toBeUndefined();
    expect(motion.current).toBeUndefined();
  });
});
