import { isPayday, project } from './engine'
import type { Goal, Plan, Result, Revision, ReplanStrategy } from './model'
import type { Contribution } from './records'
import { afterYear } from './plans'

type Problem = 'noFuture' | 'noRoom' | 'protectGoal' | 'needDate' | 'fits' | 'noTarget' | 'alreadyReached'
export type Choice = {
  strategy: ReplanStrategy
  plan: Plan
  until: string
  result: Result
  date: string | null
  target: bigint
  amount: bigint
  free: bigint
  problem?: Problem
}

export function hasShortfall(r: Contribution) {
  return r.status === 'skipped' || (r.status === 'done' && r.actual! < r.suggested)
}

// Keep recorded cash outside the stored budget. Every projection starts from the original
// balances so reapplying a strategy cannot credit a completed transfer twice.
export function historyFor(plan: Plan, records: Contribution[]) {
  const closed = new Set<string>()
  let actual = 0n
  let missed = 0n
  for (const r of records) {
    if (r.currency !== plan.currency || (r.status !== 'skipped' && r.status !== 'done') ||
        closed.has(r.payday) || !isPayday(plan.schedule,r.payday)) continue
    closed.add(r.payday)
    actual += r.actual ?? 0n
    if (hasShortfall(r)) missed += r.suggested - (r.actual ?? 0n)
  }
  return {closed, actual, missed}
}

function goalUpdate(plan: Plan, id: string, change: Partial<Goal>): Plan {
  return {...plan, goals:plan.goals.map(g => g.id === id ? {...g,...change} : g)}
}

// Higher-priority goals consume the same paydays. Shared reserves use one balance.
function required(plan: Plan, result: Result, goalId: string) {
  let total = 0n
  let shared = 0n
  for (const [index,goal] of plan.goals.entries()) {
    const outstanding = result.goals[index].remaining
    if (plan.shared && goal.kind !== 'custom') {
      if (outstanding > shared) shared = outstanding
    } else total += outstanding
    if (goal.id === goalId) break
  }
  return total + shared
}

function distribute(plan: Plan, index: number, result: Result, id: string, until: string) {
  const pause = plan.scenarios[index].pauseUntil
  const eligible = result.calendar.filter(p => p.date <= until && p.date > pause)
  const projected = eligible.reduce((sum,p) => sum + p.amount,0n)
  const missing = required(plan,result,id) - projected
  const extra = new Map<string,bigint>()
  const count = BigInt(eligible.length)
  const needed = missing > 0n && count ? (missing + count - 1n) / count : 0n
  if (missing <= 0n) return {extra, needed, problem:'fits' as const}
  if (!count) return {extra, needed, problem:'noFuture' as const}
  // Fill the tightest checks first, then spread the remainder over checks with room.
  let left = missing
  eligible.sort((a,b) => a.free < b.free ? -1 : a.free > b.free ? 1 : 0)
  for (const [i,pay] of eligible.entries()) {
    if (left <= 0n) break
    if (pay.free <= 0n) continue
    const n = count - BigInt(i)
    const share = (left + n - 1n) / n
    const add = share < pay.free ? share : pay.free
    extra.set(pay.date,add)
    left -= add
  }
  return {extra, needed, problem:left > 0n ? 'noRoom' as const : undefined}
}

/** Same projection for the preview, dashboard, goal rail and exported calendar. */
export function projectPlan(plan: Plan, index: number, today: string, through: string,
  records: Contribution[], revision?: Pick<Revision,'active'|'goalId'|'strategy'|'until'>): Result {
  const scenario = plan.scenarios[index]
  if (!revision) return project(plan,scenario,today,through)
  const {closed,actual} = historyFor(plan,records)
  const funded = {...plan, unassigned:plan.unassigned + actual}
  if (revision.strategy === 'spread' && revision.active === index && revision.until >= today) {
    const baseline = project(funded,scenario,today,revision.until,{closed})
    const split = distribute(plan,index,baseline,revision.goalId,revision.until)
    if (!split.problem) return project(funded,scenario,today,through,{closed,extra:split.extra})
  }
  return project(funded,scenario,today,through,{closed})
}

export function comparePlans(plan: Plan, active: number, records: Contribution[], today: string,
  id: string, reference: Plan = plan, desired?: string) {
  const {closed,actual,missed} = historyFor(plan,records)
  const index = plan.goals.findIndex(g => g.id === id)
  if (index < 0) throw new RangeError('Unknown goal')
  const goal = plan.goals[index]
  const before = reference.currency === plan.currency ? reference : plan
  const anchor = before.schedule.next
  const original = project(before,before.scenarios[active],anchor,anchor).goals.find(g => g.id === id)
  const estimated = !goal.due && !desired
  const deadline = desired || goal.due || original?.eta || ''
  const through = afterYear([today,plan.schedule.next,...closed].sort().at(-1)!)
  const planWithDue = goalUpdate(plan,id,{due:deadline})
  const funded = {...planWithDue,unassigned:plan.unassigned+actual}
  const baseline = project(funded,plan.scenarios[active],today,deadline > through ? deadline : through,{closed})
  const now = baseline.goals[index]
  const split = distribute(plan,active,baseline,id,deadline)
  const unavailable = !now.remaining ? 'alreadyReached' : baseline.available <= 0n ? 'noRoom' : undefined
  const constrained = unavailable ?? (!deadline ? 'needDate' : deadline < today ? 'noFuture' : undefined)
  function preview(strategy: ReplanStrategy, proposal: Plan, until: string, issue?: Problem): Choice {
    const result = projectPlan(proposal,active,today,through,records,{strategy,active,until,goalId:id})
    const {eta,target,remaining} = result.goals[index]
    const problem = issue ?? (remaining && !eta ? 'noFuture' :
      (result.free < 0n || (strategy !== 'move' && eta && eta > until)) ? 'noRoom' : undefined)
    const requested = strategy === 'spread' && problem === 'noRoom' ? split.needed : 0n
    const first = result.calendar[0]
    return {strategy, plan:proposal, until, result, problem, target,
      date:problem && strategy !== 'move' ? until || null : eta,
      amount:(first?.amount ?? 0n) + requested, free:(first?.free ?? 0n) - requested}
  }
  const move = preview('move',goalUpdate(plan,id,{due:now.eta ?? ''}),now.eta ?? '',unavailable)
  const spread = preview('spread',planWithDue,deadline,constrained ?? split.problem)
  let reduced = planWithDue
  let reason: Problem | undefined = constrained
  const affordable = now.target - now.gap
  if (!reason) {
    if (!now.gap) reason = 'fits'
    else if (goal.kind === 'starter') reason = 'protectGoal'
    else if (goal.kind === 'emergency') {
      const months = plan.essentials > 0n ? Number(affordable / plan.essentials) : 0
      if (months < 3) reason = 'protectGoal'
      else reduced = {...planWithDue,months}
    } else if (affordable <= 0n) reason = 'noTarget'
    else reduced = goalUpdate(planWithDue,id,{target:affordable})
  }
  const reduce = preview('reduce',reduced,deadline,reason)
  return {choices:[move,spread,reduce], estimated, deadline, missed, actual, gap:now.gap,
    original:original?.eta, available:baseline.available, closed:closed.size}
}
