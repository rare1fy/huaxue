import { describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { createRiggedAnimal } from '../src/animals'
import { penguin } from '../src/assets/penguin'

// Exercise the packed, quantized mesh actually used on both targets.
vi.mock('../src/platform',()=>({platform:{wx:true},createImage:()=>({})}))

const bird=createRiggedAnimal('penguin')
const geo=bird.mesh.geometry
const positions=geo.getAttribute('position')
const weights=geo.getAttribute('skinWeight')
const joints=geo.getAttribute('skinIndex')
const index=geo.index!.array
const arm=(n:number)=> /Arm_L$/.test(penguin.bones[n].n)?1:/Arm_R$/.test(penguin.bones[n].n)?2:0

describe('penguin wing articulation',()=>{
  it('has two separate sleeves, with no cross-weighting or triangles stretching into the sweater',()=>{
    expect(index.length/3).toBe(3800)
    const labels:number[]=[]
    const counts=[0,0,0]
    let mixed=0,bridges=0,badWeights=0
    for(let i=0;i<positions.count;i++){
      const side=arm(joints.getX(i))
      counts[side]++
      labels.push(side)
      let sum=0
      for(let k=0;k<4;k++){
        const w=weights.array[4*i+k]
        if(w>0 && arm(joints.array[4*i+k])!==side)mixed++
        sum+=w
      }
      if(Math.abs(sum-1)>1e-5)badWeights++
    }
    for(let i=0;i<index.length;i+=3){
      const first=labels[index[i]]
      if(first!==labels[index[i+1]]||first!==labels[index[i+2]])bridges++
    }
    expect(Math.min(...counts)).toBeGreaterThan(24)
    expect({mixed,bridges,badWeights}).toEqual({mixed:0,bridges:0,badWeights:0})
  })
  it('keeps the patched sweater and both wings closed on the mobile position grid',()=>{
    // UV charts split vertices. Weld equal coordinates before checking topology.
    const lookup=new Map<string,number>()
    const parent:number[]=[]
    const vertices:number[]=[]
    for(let i=0;i<positions.count;i++){
      const key=[positions.getX(i),positions.getY(i),positions.getZ(i)].join(',')
      if(!lookup.has(key)){
        lookup.set(key,parent.length)
        parent.push(parent.length)
      }
      vertices.push(lookup.get(key)!)
    }
    const find=(i:number)=>{while(parent[i]!==i)i=parent[i];return i}
    const edges=new Map<number,number>()
    for(let i=0;i<index.length;i+=3)for(let j=0;j<3;j++){
      const a=vertices[index[i+j]],b=vertices[index[i+(j+1)%3]]
      if(a===b)throw Error('collapsed edge at triangle '+i/3)
      parent[find(b)]=find(a)
      const edge=Math.min(a,b)*parent.length+Math.max(a,b)
      edges.set(edge,(edges.get(edge)??0)+1)
    }
    expect(new Set(parent.map(find)).size).toBe(3)
    expect(Array.from(edges.values()).every(n=>n===2)).toBe(true)
  })
  it('lifts the left flipper while the hem and the opposite side stay put',()=>{
    bird.resetPose()
    bird.rotWorld('UpperArm_L',-.15,0,1.48)
    bird.rotWorld('ForeArm_L',-.03,0,.15)
    bird.root.updateMatrixWorld(true)
    const p=new Vector3(),moved=new Vector3()
    let lifted=0,drift=0,tip=0
    for(let i=0;i<positions.count;i++){
      p.fromBufferAttribute(positions,i)
      bird.mesh.applyBoneTransform(i,moved.copy(p))
      if(p.x>.30&&p.y<.39){
        if(moved.y-p.y>.20)lifted++
        tip=Math.max(tip,moved.y)
      }
      if(p.x<0||arm(joints.getX(i))===0)drift=Math.max(drift,p.distanceTo(moved))
    }
    expect(lifted).toBeGreaterThan(6)
    expect(tip).toBeGreaterThan(.5)
    expect(drift).toBeLessThan(1e-5)
  })
})
