import { describe, expect, it } from 'vitest'
import { Quality } from '../src/performance'

describe('phone rendering',()=>{
  it('cuts the scene pixel count after sustained missed frames, never on a single stall',()=>{
    const q=new Quality()
    const frames=(n:number,hz:number)=>{for(let i=0;i<n;i++)q.sample(1/hz,false,true)}
    const initial=q.pixels(2,390,844)
    frames(40,60)
    q.sample(.1,false,true)
    frames(50,60)
    expect(q.level).toBe(0)
    frames(120,30)
    expect(q.lean).toBe(true)
    expect(q.pixels(2,390,844)).toBeLessThan(initial*.75)
    expect(q.level).toBe(3)
    const tier=q.level
    frames(280,60)
    expect(q.level).toBe(tier)
    frames(1100,60)
    expect(q.level).toBe(0)
  })
  it('excludes pause and battery-saving frames from automatic adaptation',()=>{
    const q=new Quality()
    for(let i=0;i<120;i++)q.sample(.067,false,false)
    expect(q.level).toBe(0)
    for(let i=0;i<200;i++)q.sample(.034,true,true)
    expect(q.lean).toBe(true)
    expect(q.pixels(2,428,926)).toBeLessThanOrEqual(1)
    expect(q.sample(.034,false,true)).toBe(true)
    expect(q.level).toBe(0)
  })
})
