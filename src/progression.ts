// Saves count purchases. Standard gear starts at Lv.1. The fifth purchase
// starts the next five-step appearance cycle (Lv.5 -> Lv.6).
export const gearLevel=(i:number,rank:number)=>rank+(i===3?0:1)
export const gearTier=(i:number,rank:number)=>i===3?Math.min(4,rank):Math.min(4,Math.floor(rank/5))
export const fullRank=(i:number,rank:number)=>i===3&&rank>=10
export const upgradeNames=['弹弓','雪橇','收益','火箭']
// Local curve. Only a handful of shop prices were visible in play.
const opening=[35,60,90,135,190,270,375]
export function upgradePrice(i:number,rank:number){
  if(i===3)return Math.min(10,1+rank)
  const base=opening[rank]??(375+125*(rank-6)+5*(rank-6)**2)
  return i===2?Math.round(base*.53)*5:base
}
export const extraTickets=(stake:number)=>Math.max(0,stake-1)
