import { describe, expect, it } from 'vitest'
import { createPlan } from '../src/plans'
import { comparePlans, projectPlan } from '../src/replan'
import type { Contribution } from '../src/records'
import type { Plan } from '../src/model'

const start = '2027-01-31'
const last = '2027-04-30'
function fixture(): Plan {
  const plan = createPlan('CAD', start, true)
  return {...plan, income:200000n, essentials:80000n, other:10000n, reserve:10000n,
    schedule:{frequency:'monthly', next:start, day1:31, day2:31},
    goals:[{id:'trip',kind:'custom',name:'Trip',target:240000n,assigned:0n,due:last}]}
}
const skip = (payday:string): Contribution => ({
  currency:'CAD',status:'skipped',date:payday,payday,suggested:60000n,time:'12:00',timeZone:'UTC',
})
const partial = {...skip(start), status:'done' as const, actual:30000n}

describe('Replanning with real paydays',() => {
  it('credits a partial deposit once, catches up exactly and preserves the plan and records',() => {
    const plan = fixture()
    const records = [partial]
    const snapshot = structuredClone({plan,records})
    const {choices:[move,spread,reduce],missed} = comparePlans(plan,1,records,start,'trip')
    expect(missed).toBe(30000n)
    expect(move).toMatchObject({date:'2027-05-31',amount:60000n,free:40000n})
    expect(spread).toMatchObject({date:last,amount:70000n,free:30000n})
    expect(reduce).toMatchObject({date:last,target:210000n,amount:60000n,free:40000n})
    expect(spread.result.calendar[0].date).toBe('2027-02-28')
    const applied = projectPlan(spread.plan,1,start,last,records,{strategy:'spread',active:1,goalId:'trip',until:last})
    expect(applied.calendar.map(p => p.amount)).toEqual([70000n,70000n,70000n])
    expect(applied.goals[0]).toMatchObject({funded:30000n,perPay:70000n,eta:last,gap:0n})
    expect(comparePlans(spread.plan,1,records,start,'trip').choices[1].result.goals[0].funded).toBe(30000n)
    expect({plan,records}).toEqual(snapshot)
  })
  it('excludes two skipped paydays and refuses to spend the margin',() => {
    const {missed,choices:[move,spread,reduce]} = comparePlans(fixture(),1,[skip(start),skip('2027-02-28')],start,'trip')
    expect(missed).toBe(120000n)
    expect(move.date).toBe('2027-06-30')
    expect(spread).toMatchObject({problem:'noRoom',amount:120000n,free:-20000n})
    expect(reduce.target).toBe(120000n)
    expect(reduce.result.calendar[0].date).toBe('2027-03-31')
  })
  it('uses the prior estimate for an undated goal and never invents a date for a zero contribution',() => {
    const plan = fixture()
    plan.goals[0].due = ''
    const report = comparePlans(plan,1,[partial],start,'trip')
    expect(report).toMatchObject({deadline:last,estimated:true})
    expect(report.choices[1].date).toBe(last)
    expect(plan.goals[0].due).toBe('')
    plan.scenarios[1].percent = 0
    const none = comparePlans(plan,1,[],start,'trip')
    expect(none.deadline).toBe('')
    expect(none.choices.every(c => c.problem && c.date === null)).toBe(true)
  })
  it('reassesses a changed budget without touching the protected reserve',() => {
    const original = fixture()
    original.goals[0].due = ''
    const changed = {...original, income:180000n}
    const comparison = comparePlans(changed,1,[],start,'trip',original)
    expect(comparison.choices[1]).toMatchObject({amount:60000n,free:20000n,date:last})
    expect(comparison.choices[2].target).toBe(192000n)
    const low = comparePlans({...changed,income:95000n},1,[],start,'trip',original)
    expect(low.choices.every(c => c.problem === 'noRoom')).toBe(true)
    expect(low.choices.every(c => c.plan.reserve === original.reserve)).toBe(true)
  })
  it('carries earlier paydays into a later offline session without projecting them a second time',() => {
    const plan = fixture()
    const entries = [partial,skip('2027-02-28')]
    const report = comparePlans(plan,1,entries,'2027-03-01','trip')
    expect(report.actual).toBe(30000n)
    expect(report.missed).toBe(90000n)
    expect(report.choices[0].date).toBe('2027-06-30')
    expect(report.choices[1].problem).toBe('noRoom')
    expect(report.choices[2].target).toBe(150000n)
    expect(report.choices[2].result.calendar[0].date).toBe('2027-03-31')
  })
  it('respects pauses, priority, actual cents, closed dates and currency boundaries',() => {
    const plan = fixture()
    plan.goals.unshift({id:'starter',kind:'starter',name:'',target:10000n,assigned:0n,due:''})
    plan.scenarios[1].pauseUntil = '2027-02-28'
    const entries = [{...partial,actual:50001n}, {...skip('2027-03-31'), currency:'MXN'}]
    const {choices:[,spread]} = comparePlans(plan,1,entries,start,'trip')
    expect(spread.problem).toBeUndefined()
    expect(spread.result.calendar.slice(0,3).map(p=>p.amount)).toEqual([0n,100000n,99999n])
    expect(spread.result.goals[1].funded).toBe(40001n)
    expect(spread.result.goals[1].eta).toBe(last)
  })
  it('counts the shared starter once and protects the emergency minimum',() => {
    const plan = fixture()
    plan.goals = [{id:'starter',kind:'starter',name:'',assigned:5000n,target:50000n,due:''},
      {id:'emergency',kind:'emergency',name:'',assigned:5000n,target:0n,due:last}]
    const {choices:[,spread,reduce]} = comparePlans(plan,1,[partial],start,'emergency')
    expect(spread.problem).toBeUndefined()
    expect(spread.result.calendar.slice(0,3).reduce((sum,p) => sum + p.amount,0n)).toBe(200000n)
    expect(reduce.problem).toBe('protectGoal')
  })
})
