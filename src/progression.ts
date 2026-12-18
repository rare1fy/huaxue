// Saves count purchases. Standard gear starts at Lv.1. The fifth purchase
// starts the next five-step appearance cycle (Lv.5 -> Lv.6).
export const gearLevel=(i:number,rank:number)=>rank+(i===3?0:1)
export const gearTier=(i:number,rank:number)=>i===3?Math.min(4,rank):Math.min(4,Math.floor(rank/5))
export const fullRank=(i:number,rank:number)=>i===3&&rank>=10
export const upgradeNames=['弹弓','雪橇','收益','火箭']
// Purchases are indexed from zero. Price income independently of launch gear.
const gearCosts=[50,70,100,135,190,270,375,525,740,1035]
const incomeCosts=[100,150,225,340,505,760,1140,1710,2565,3845]
export function upgradePrice(i:number,rank:number){
  if(i===3)return Math.min(10,1+rank)
  const costs=i===2?incomeCosts:gearCosts
  if(rank<costs.length)return costs[rank]
  // After the introduction, a gentler local curve keeps long runs rewarding.
  const last=costs.length-1, extra=rank-last
  return costs[last]+(costs[last]-costs[last-1])*extra+(i===2?20:10)*extra**2
}
export const extraTickets=(stake:number)=>Math.max(0,stake-1)
