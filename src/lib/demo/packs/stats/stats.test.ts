import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { saveBitDays } from '@/components/dashboard/live/saveBitDays'
import { leadRange, mendLead, partSave, planLoad, type LoadSpan } from '@/components/stats/loadPlan'
import { pickSetOf } from '@/components/stats/pickSet'
import { composeSnapshot } from '@/components/stats/snapshot/compose'
import { groupItems } from '@/components/stats/deep/treated/items'
import { groupDefs, groupKey } from '@/components/stats/treatmentView'
import { statsRange } from '@/components/stats/view'
import { countCourse } from '@/lib/analytics/course/count'
import { courseSpan } from '@/lib/analytics/course/span'
import { createYearBook } from '@/lib/analytics/freshYear/count'
import { yearParts, yearSpan } from '@/lib/analytics/freshYear/span'
import { addDays, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import { parseAiReport } from '@/lib/ai/output'
import { daySalesOf } from '@/lib/revenue/daySales'
import { againPair, againRange, freshIn, lackOf, makeAgain, stateOf } from '@/lib/revenue/deep/again/book'
import { againItems, rxView } from '@/lib/revenue/deep/again/rx'
import { diffDays } from '@/lib/revenue/deep/check'
import { deepSpan, toDeepDays } from '@/lib/revenue/deep/days'
import { makeDaily, dailyRange } from '@/lib/revenue/deep/daily/book'
import { codeItems, figuresOf, makeTreated, treatedShown, treatedSpan, treatedView } from '@/lib/revenue/deep/treated/book'
import { makeWho, whoRange } from '@/lib/revenue/deep/who/book'
import { readMyUploadPlan, readStatsMarks } from '@/lib/storage/autoUpload'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians, saveAdCost, saveDoctorGoal, saveGroupGoal } from '@/lib/storage/boardTables'
import { readCourse, saveCourse } from '@/lib/storage/courses'
import { readFreshYear, saveFreshYear } from '@/lib/storage/freshYears'
import { saveDashDays } from '@/lib/storage/dashDays'
import { listDaySales } from '@/lib/storage/daySales'
import { readDeskUploadPlan } from '@/lib/storage/deskUpload'
import { addDoctorLine, readDoctorLines, removeDoctorLine } from '@/lib/storage/doctorLines'
import { loadGoal, saveGoal } from '@/lib/storage/goals'
import { readInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeeks, saveInjWeeks } from '@/lib/storage/injWeeks'
import { readReportTemplates, saveReportTemplate } from '@/lib/storage/reportTemplates'
import { createRevenueStore } from '@/lib/storage/revenue'
import { addRxPick, readRxPicks, removeRxPick } from '@/lib/storage/rxPicks'
import { readSnapshots } from '@/lib/storage/snapshots'
import { readCoverage, readDays, readMonths, readMonthSections, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups, saveStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { addStayCode, readStayCodes, removeStayCode } from '@/lib/storage/stayCodes'
import type { DateRange } from '@/types/dates'
import type { RevenueDaysResult } from '@/types/revenue'
import { loadJob } from '@/workers/stats/jobs'
import { openTestDemo, TEST_TODAY, type TestDemo } from '../../helper/kit.test.data'
import type { DemoWorld } from '../../types'
import { BLOCK_GROUP, PT_GROUP } from '../money/groups'
import { makeWorld, sumByCode, sumVisits, visitsIn, worldMonths } from '../../world'
import { pack } from './index'
import { savedWorks } from './saved'
import { statsRows } from './raw'
import { DEFS, INJ_GROUPS, SUNAP } from './settings'
import { thinWorld } from './thin.test.data'
import { createWarm, runWarm, type WarmAsk, type WarmWorker } from './warm'

// 화면의 저장 함수를 그대로 부르고 클라이언트만 체험 것으로 준다
const at = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/browser', async (original) => ({ ...(await original<object>()), supabaseBrowser: () => at.client }))

const TODAY = TEST_TODAY
const YESTERDAY = addDays(TODAY, -1)
const SLOW = 240_000

let w: DemoWorld
let demo: TestDemo
const open = (world: DemoWorld): TestDemo => {
  const opened = openTestDemo({ world, packs: [pack] })
  at.client = opened.client
  return opened
}
const client = () => at.client as SupabaseClient
beforeAll(() => {
  w = makeWorld(TODAY)
})
/** 화면이 [이 기간 불러오기]를 눌렀을 때와 같은 차례: 묶음 읽기 → 비트 원본 줄 → 진짜 셈 → 저장 */
/** 화면(StatsScreen readParts)과 같은 차례. lead = false면 첫 30일을 바로잡지 않던 옛 방법 */
async function reload(of: TestDemo, span: LoadSpan, lead = true) {
  const groups = groupDefs(await listStatsRxGroups())
  const picks = pickSetOf(await readRxPicks())
  const plan = planLoad(TODAY, statsRange(TODAY, '30d'), span)
  const read = async (range: DateRange) => loadJob(JSON.stringify(await of.ask('stats.rows', range)), { ...range, today: TODAY, closeToday: false, groups, sunap: SUNAP, monthOnce: { picks } }).view
  for (const part of plan.parts) {
    const view = await read(part.read)
    expect(view.quality).toBe('valid')
    const save = partSave(view, part)
    const range = lead && part === plan.parts.at(-1) ? leadRange(save, part.save.from, TODAY) : null
    await saveStats(range === null ? save : mendLead(save, part.save.from, (await read(range)).days))
  }
  return plan
}

describe('통계 묶음(specs/demo TASK-5)', { timeout: SLOW }, () => {
  it('AC-14005.1 비트 원본 줄을 진짜 통계 셈이 받아들이고, 내원 · 신환 · 90일초진이 세계와 같다', async () => {
    demo = open(w)
    const from = addDays(TODAY, -100)
    const text = JSON.stringify(await demo.ask('stats.rows', { from, to: TODAY }))
    const { view, bit } = loadJob(text, { from, to: TODAY, today: TODAY, closeToday: false, groups: groupDefs(await listStatsRxGroups()) })
    expect(view.quality).toBe('valid')
    const all = sumVisits(visitsIn(w, from, TODAY))
    const of = (pick: (totals: { patients: number; newPatients: number; first90?: number }) => number) => view.days!.reduce((sum, day) => sum + pick(day.totals), 0)
    expect([of((t) => t.patients), of((t) => t.newPatients), of((t) => t.first90 ?? 0)]).toEqual([all.visits, all.new, all.first90])
    // 환자 구성 · 원장님 · 금액 · 투여량 · 머문 시간 카드까지 셀 수 있는 최신 도우미의 답이다
    expect(bit.pays).not.toBeNull()
    expect(bit.doses).not.toBeNull()
    expect(bit.data.v).toBe(8)
    // 보고 숫자: 오늘 · 어제(일요일이라 0) · 이번 달 · 지난달
    const { daily, monthly } = view.report
    expect([...daily, ...monthly].map((set) => set.period)).toEqual(expect.arrayContaining([TODAY, YESTERDAY, '2026-12', '2026-11']))
    for (const set of [...daily, ...monthly]) {
      const span = set.period.length === 7 ? monthRange(set.period) : { from: set.period, to: set.period }
      const sum = sumVisits(visitsIn(w, span.from, span.to))
      expect(set).toMatchObject({ ok: true, totalVisits: sum.visits, newPatients: sum.new, totalAmount: sum.total, insurerAmount: sum.claim, cashAmount: sum.cash, cardAmount: sum.card, transferAmount: sum.transfer })
    }
  })

  it('AC-14005.1 · AC-20908.2 · AC-21109.1 매출 명령의 답이 세계의 수납과 같고, 저장해도 저장된 매출이 그대로다', async () => {
    demo = open(w)
    const range = monthRange('2026-11')
    const answer = (await demo.ask('revenue.days', range)) as RevenueDaysResult
    const all = sumVisits(visitsIn(w, range.from, range.to))
    const of = (key: 'visits' | 'total' | 'insurer' | 'noncovered' | 'cash' | 'card' | 'transfer') => answer.days.reduce((sum, day) => sum + (day[key] ?? 0), 0)
    expect(answer.days).toHaveLength(30)
    expect([of('visits'), of('total'), of('insurer'), of('noncovered'), of('cash'), of('card'), of('transfer')]).toEqual([
      all.visits, all.total, all.claim, all.noncovered, all.cash, all.card, all.transfer,
    ])
    for (const { total, insurer, noncovered, copay, otherTotal } of answer.days) expect(insurer! + noncovered! + copay! + otherTotal!).toBe(total)
    expect(answer.codes.reduce((sum, code) => sum + code.amount!, 0)).toBe(all.total)
    // 진짜 도우미(0.28.0부터)처럼 처방 줄 끝에 총투여량이 있다 → [비트와 맞춰 보기]가 옛 도우미로 보지 않는다(stats-deep AC-20908.2)
    expect(answer.dayCodes!.length).toBeGreaterThan(100)
    expect(answer.dayCodes!.every((row) => row.length === 5 && typeof row[4] === 'number')).toBe(true)

    const store = createRevenueStore(client())
    const read = async () => ({ days: await store.loadDays(range), codes: await store.codeTotals(range) })
    const before = await read()
    expect(before.days.map(({ date, total }) => [date, total])).toEqual(answer.days.map(({ date, total }) => [date, total]))
    expect(before.codes.reduce((sum, code) => sum + code.amount, 0)).toBe(all.total)
    expect(diffDays(before.days, answer.days, range)).toEqual({ days: 30, saved: 30, diffs: [], unread: [], unsure: [] }) // 맞춰 보면 모두 같다
    // 처방 줄까지 맞춰 봐도 모두 같다
    const saved = await store.dayCodes(range)
    expect(saved.length).toBe(answer.dayCodes!.length)
    expect(diffDays(before.days, answer.days, range, { saved, bit: answer.dayCodes!, blank: new Set() }).diffs).toEqual([])
    // 하루 치료량(stats-deep-daily AC-21302.1): 같은 줄을 하루 한 줄로 묶어 준다
    const counts = await store.dayCounts(range)
    expect(counts.map(({ day }) => day)).toEqual([...new Set(saved.map(([day]) => day))].sort())
    expect(counts.flatMap(({ day, counts }) => Object.entries(counts).map(([code, count]) => `${day} ${code} ${count}`)).sort()).toEqual(saved.map(([day, code, count]) => `${day} ${code} ${count}`).sort())
    await store.saveRange(range, answer)
    expect(await read()).toEqual(before)
    // 하루만 다시 저장하면 그날 처방 줄만 바뀐다
    const one = { from: '2026-11-03', to: '2026-11-03' }
    const part = (await demo.ask('revenue.days', one)) as RevenueDaysResult
    await store.saveRange(one, { ...part, dayCodes: part.dayCodes!.slice(0, 1) })
    expect(await store.codeTotals(one)).toHaveLength(1)
    expect((await store.codeTotals({ from: '2026-11-04', to: '2026-11-30' })).length).toBeGreaterThan(10)
  })

  it('AC-14005.1 통계를 다시 불러와 저장해도 날 · 달 숫자가 바뀌지 않는다', async () => {
    demo = open(w)
    const read = async () => ({ days: (await readDays({ from: '2026-09-01', to: TODAY })).rows, months: (await readMonths({ from: '2026-10', to: '2026-12' })).rows })
    const before = await read()
    expect(before.days.length).toBeGreaterThan(70)
    expect(before.months.map((month) => [month.month, month.partial])).toEqual([['2026-10', false], ['2026-11', false], ['2026-12', true]])
    await reload(demo, 'view')
    expect(await read()).toEqual(before)
  })

  it('AC-21202.2 체험판의 끝난 달은 모두 하루 매출 줄과 접수가 맞고 원장님 매출 합도 맞는다', async () => {
    const thin = thinWorld(TODAY)
    demo = open(thin)
    const sales = await createRevenueStore(client()).loadDays(deepSpan(YESTERDAY))
    const book = makeWho(toDeepDays(sales, []), YESTERDAY, await readMonthSections(whoRange(YESTERDAY)))
    expect(book.months.length).toBeGreaterThan(20)
    expect(book.months.filter(({ state }) => state !== 'ok').map(({ month }) => month)).toEqual([])
    for (const { doctors } of book.months) for (const { amount } of doctors ?? []) expect(amount).not.toBeNull()
  })

  it('AC-21402.2 · AC-21402.3 체험판의 끝난 달은 묶음 · 처방마다 받은 분과 건수를 모두 안다', async () => {
    const thin = thinWorld(TODAY)
    demo = open(thin)
    const store = createRevenueStore(client())
    const sales = await store.loadDays(deepSpan(YESTERDAY))
    const span = treatedSpan(YESTERDAY)
    const who = makeWho(toDeepDays(sales, []), YESTERDAY, await readMonthSections(whoRange(YESTERDAY)))
    const lines = await store.dayCounts(dailyRange(span))
    const book = makeTreated(who, (await readMonths(whoRange(YESTERDAY))).rows, makeDaily(sales, span, lines, []), lines)
    for (const items of [groupItems(await listStatsRxGroups()), codeItems(book)]) {
      const view = treatedView(book, items)
      expect(view.items.length).toBeGreaterThan(3)
      for (const month of treatedShown(book))
        for (const item of view.items) {
          const { people, count } = figuresOf(month, item)
          expect(people, `${month.month} ${item.name}`).not.toBeNull()
          if (item.plain) expect(count, `${month.month} ${item.name}`).not.toBeNull()
        }
    }
  })

  it('AC-21502.2 체험판의 끝난 달은 날 수가 다 지났으면 재방문을 모두 안다', async () => {
    const thin = thinWorld(TODAY)
    demo = open(thin)
    const sales = await createRevenueStore(client()).loadDays(againRange(YESTERDAY))
    const book = makeAgain(toDeepDays(sales, []), YESTERDAY, (await readDays(againRange(YESTERDAY))).rows)
    expect(book.months.length).toBeGreaterThan(20)
    expect(book.months.flatMap((month) => ([7, 14, 30] as const).flatMap((win) => (['ok', 'soon'].includes(stateOf(month, win)) ? [] : [`${month.month} ${win} ${lackOf(month, win)}`])))).toEqual([])
    expect(freshIn(book.months[2]!, 30)!.back).toBeGreaterThan(0)
    expect(rxView(againItems(book, null), againPair(book, book.months[2]!.month, 'year', 30)).rows.length).toBeGreaterThan(3)
  })

  it("AC-21510.2 지금 보는 기간만 다시 불러와 저장해도 첫 30일의 '시작한 분'이 앞 달까지 읽어 센 것과 같고, 앞을 안 읽고 저장한 달은 비운다", async () => {
    demo = open(w)
    const { from } = statsRange(TODAY, '30d').load
    const read = async () => (await readDays({ from, to: YESTERDAY })).rows.map(({ day, again }) => ({ day, again }))
    const bookOf = async () => makeAgain(toDeepDays(await createRevenueStore(client()).loadDays(againRange(YESTERDAY)), []), YESTERDAY, (await readDays(againRange(YESTERDAY))).rows)
    const unled = async () => (await bookOf()).months.filter(({ led }) => !led).map(({ month }) => month)
    const [before, blank] = [await read(), await unled()]
    expect(before.length).toBeGreaterThan(50)
    expect(blank).not.toContain(monthOf(from))
    await reload(demo, 'view')
    expect(await read()).toEqual(before)
    expect(await unled()).toEqual(blank)
    // 옛 방법: 저장할 날만 읽으면 첫 30일에 시작한 분이 많게 저장된다
    await reload(demo, 'view', false)
    const sum = (rows: typeof before) => rows.slice(0, 20).reduce((all, { again }) => all + again!.rx.reduce((n, { starts }) => n + starts, 0), 0)
    expect(sum(await read())).toBeGreaterThan(sum(before))
    expect(await unled()).toContain(monthOf(from))
  })

  it('AC-14005.1 24달을 통째로 다시 불러와도(작은 의원) 처음 준 줄과 같다', async () => {
    const thin = thinWorld(TODAY)
    demo = open(thin)
    const read = async () => {
      const { data } = await client().from('stats_months').select('month, partial, source, payload, sections').order('month')
      return { days: (await readDays({ from: thin.from, to: TODAY })).rows, months: data }
    }
    const before = await read()
    expect(before.months).toHaveLength(25)
    const text = JSON.stringify(await demo.ask('stats.rows', { from: thin.from, to: TODAY }))
    const groups = groupDefs(await listStatsRxGroups())
    const { view } = loadJob(text, { from: thin.from, to: TODAY, today: TODAY, closeToday: false, groups, sunap: SUNAP, monthOnce: { picks: pickSetOf(await readRxPicks()) } })
    await saveStats({ months: view.months!, days: view.days!, covered: view.covered, source: 'bit', sections: view.sections })
    const after = await read()
    expect(after.days.length).toBe(view.days!.length)
    expect(after).toEqual(before)
    expect((await readCoverage({ from: thin.from, to: TODAY }))[0]).toEqual({ from: thin.from, to: YESTERDAY })
  })

  it('AC-14005.1 대시보드가 비트에서 읽은 날 줄을 저장하면 오늘 숫자가 통계 · 세계와 같다', async () => {
    demo = open(w)
    const from = addDays(TODAY, -100)
    const text = JSON.stringify(await demo.ask('stats.rows', { from, to: TODAY }))
    const { view } = loadJob(text, { from, to: TODAY, today: TODAY, closeToday: false, groups: groupDefs(await listStatsRxGroups()) })
    await saveBitDays({ today: TODAY, days: view.days!, institutionCode: '00000000' })
    const { data } = await client().from('dash_days').select('day, partial, totals:payload->totals, again:payload->again')
    const now = sumVisits(visitsIn(w, TODAY, TODAY))
    expect(now.visits).toBeGreaterThan(20)
    expect(data).toEqual([{ day: TODAY, partial: true, totals: expect.objectContaining({ patients: now.visits, newPatients: now.new }), again: null }])
    const stats = (await readDays({ from: TODAY, to: TODAY })).rows[0]!
    expect((data![0]!.totals as { patients: number }).patients).toBe(stats.totals.patients)

    // 진짜 함수처럼: 끝난 줄을 끝나지 않은 줄로 바꾸지 않고, 100일보다 앞이나 내일은 받지 않는다
    const yesterday = view.days!.find((day) => day.day === YESTERDAY || day.day === '2026-12-12')!
    expect(await saveDashDays(null, [yesterday])).toBe(true)
    expect(await saveDashDays(null, [{ ...yesterday, partial: true }])).toBe(true)
    expect((await client().from('dash_days').select('partial').eq('day', yesterday.day)).data).toEqual([{ partial: false }])
    const late = await client().rpc('save_dash_days', { p_bit_mark: null, p_rows: [{ day: addDays(TODAY, 1), partial: true, payload: {} }] })
    expect(late.error?.code).toBe('22023')
  })

  it('AC-18703.1 대시보드 매출 읽기: 지난 날은 통계 매출, 오늘은 체험 비트에서 읽어 저장한 합계다', async () => {
    demo = open(w)
    const asked = (await demo.ask('revenue.days', { from: TODAY, to: TODAY })) as RevenueDaysResult
    const value = daySalesOf(asked.days[0]!)!
    expect(value.total).toBeGreaterThan(0)
    const range = { from: addDays(TODAY, -7), to: TODAY }
    expect((await listDaySales(range)).has(TODAY)).toBe(false)
    const text = JSON.stringify(await demo.ask('stats.rows', { from: TODAY, to: TODAY }))
    const { view } = loadJob(text, { from: TODAY, to: TODAY, today: TODAY, closeToday: false, groups: [] })
    expect(await saveDashDays(null, view.days!, undefined, { day: TODAY, value })).toBe(true)
    const sales = await listDaySales(range)
    expect(sales.get(TODAY)).toEqual(value)
    expect(sales.size).toBeGreaterThan(4)
    // 매출 없이 다시 저장해도 그대로 남는다(AC-18701.2)
    expect(await saveDashDays(null, view.days!)).toBe(true)
    expect((await listDaySales(range)).get(TODAY)).toEqual(value)
  })

  it('AC-14005.1 저절로 올리기는 할 일이 없다는 답을 받아 오류 없이 끝난다', async () => {
    demo = open(w)
    expect(await readMyUploadPlan()).toBeNull()
    expect(await readDeskUploadPlan()).toBeNull()
    const marks = await readStatsMarks('2026-11-01', TODAY)
    expect(marks.days.length).toBeGreaterThan(30)
    const groups = await listStatsRxGroups()
    expect(groups.find((group) => group.id === groups.find(({ name }) => name === '주사치료')!.id)?.id).toBe(await readInjGroupChoice())
  })

  it('AC-14006.3 달마다 내원 · 신환 · 매출이 통계 날 줄 · 달 줄 · 매출 날 줄 · 세계에서 모두 같다', async () => {
    demo = open(w)
    const days = (await readDays({ from: w.from, to: TODAY })).rows
    const months = new Map((await readMonths({ from: monthOf(w.from), to: monthOf(TODAY) })).rows.map((row) => [row.month, row]))
    const sales = await createRevenueStore(client()).loadDays({ from: w.from, to: YESTERDAY })
    expect(sales).toHaveLength(eachDay({ from: w.from, to: YESTERDAY }).length)
    for (const month of worldMonths(w)) {
      const { from, to } = monthRange(month)
      const all = sumVisits(visitsIn(w, from, to))
      const mine = days.filter((day) => day.day >= from && day.day <= to)
      expect([month, mine.reduce((sum, day) => sum + day.totals.patients, 0)]).toEqual([month, all.visits])
      expect(mine.reduce((sum, day) => sum + day.totals.newPatients, 0)).toBe(all.new)
      expect([months.get(month)!.totals.patients, months.get(month)!.totals.newPatients]).toEqual([all.visits, all.new])
      const closed = sumVisits(visitsIn(w, from, to < YESTERDAY ? to : YESTERDAY))
      const sold = sales.filter((day) => day.date >= from && day.date <= to)
      const of = (key: 'visits' | 'newPatients' | 'total') => sold.reduce((sum, day) => sum + (day[key] ?? 0), 0)
      expect([of('visits'), of('newPatients'), of('total')]).toEqual([closed.visits, closed.new, closed.total])
    }
    // 처방별 매출도 세계에서 센 것
    const november = new Map((await createRevenueStore(client()).codeTotals(monthRange('2026-11'))).map((row) => [row.code, row.amount]))
    for (const { code, amount } of sumByCode(visitsIn(w, '2026-11-01', '2026-11-30'))) expect([code, november.get(code)]).toEqual([code, amount])
  })

  it('AC-14006.3 켜자마자 보이는 저장본(최근 30일 · 보고 숫자)이 진짜 검사를 지나고 세계와 같다', async () => {
    demo = open(w)
    const rows = await readSnapshots(['q30d', 'all'])
    const { key, report } = composeSnapshot(rows, { kind: 'key', key: 'q30d', month: null }, TODAY)
    if (key.kind !== 'ready') throw new Error(`저장본이 ${key.kind}`)
    expect([key.asOf, key.stale]).toEqual([YESTERDAY, false])
    const all = sumVisits(visitsIn(w, addDays(YESTERDAY, -29), YESTERDAY))
    expect(key.split!.split).toMatchObject({ visits: all.visits, newPatients: all.new })
    expect(key.board).not.toBeNull()
    for (const [tab, totals] of Object.entries(key.board!)) expect([tab, totals]).not.toEqual([tab, null])
    const november = sumVisits(visitsIn(w, '2026-11-01', '2026-11-30'))
    expect(report!.numbers.monthly.find((set) => set.period === '2026-11')).toMatchObject({ ok: true, totalVisits: november.visits, totalAmount: november.total })
    const peers = await readPeerMedians(client(), 'q30d')
    expect(peers!.map((row) => row.metric).sort()).toEqual(['newPatients', 'onceRate', 'perDay', 'revenuePerVisit', 'revisit30', 'visits'])
  })

  it('AC-14006.3 뒤에서 채우는 저장본(달마다 · 올해 · 12달 · 주차별 치료 현황)도 모두 진짜 검사를 지난다(작은 의원)', async () => {
    const thin = thinWorld(TODAY)
    demo = open(thin)
    const made = new Map<string, unknown>()
    for (const work of savedWorks(thin)) {
      const parts = work.run()
      expect([work.name, parts.map(([slot]) => slot)]).toEqual([work.name, work.slots])
      for (const [slot, body] of parts) made.set(slot, body)
    }
    const empty = [...made].filter(([, body]) => body === null).map(([slot]) => slot)
    expect(empty).toEqual([])
    const { data } = await client().from('stats_snapshots').select('period_key, part')
    expect(data).toHaveLength(17 * 4 + 2)
    for (const row of data!) expect(made.has(`${row.period_key}/${row.part}`)).toBe(true)
    const { data: weeks } = await client().from('stats_inj_weeks').select('month, grp, loaded_to')
    expect(weeks).toHaveLength(3 * INJ_GROUPS.length)
    const pages = weeks!.map(({ month, grp, loaded_to }) => ({ month, grp, loaded_to, page: made.get(`inj/${month}/${grp}`) as { month: { to: string } } }))
    for (const row of pages) expect([row.month, row.grp, row.loaded_to]).toEqual([row.month, row.grp, row.page.month.to])
    // 저장 함수에 그대로 넣어도 걸리지 않고, 읽는 쪽의 진짜 검사도 모두 지난다
    expect(await saveInjWeeks(pages as never)).toEqual({ saved: pages.length })
    expect((await readInjWeeks()).length).toBe(pages.length)
  })

  it('AC-21801.4, AC-14005.1: 우리 의원 경험 한 줄이 있고, 체험 비트에서 다시 세어도 같다', async () => {
    demo = open(w)
    const saved = await readCourse()
    expect(saved!.body.dx.length).toBeGreaterThan(4)
    expect(saved!.body.dx[0]!.rx.length).toBeGreaterThan(0)
    const { span, read } = courseSpan(addDays(TODAY, -1))
    expect(saved!.body.span).toEqual(span)
    const { rows, extra } = loadJob(statsRows(demo.world, read), { ...read, today: TODAY, closeToday: false }).bit.data
    expect(saved!.body.dx).toEqual(countCourse({ dx: extra!.dx!, rows, span, groups: DEFS }).dx)
    expect(await saveCourse(saved!.body)).toMatchObject({ body: saved!.body })
  })

  it('AC-21901.4, AC-14005.1: 신환 1년 한 줄이 있고, 체험 비트에서 다시 세어도 같다', async () => {
    demo = open(w)
    const saved = await readFreshYear()
    const span = yearSpan(addDays(TODAY, -1))
    expect(saved!.body).toMatchObject(span)
    expect(saved!.body.months.every(({ n }) => n > 0)).toBe(true)
    expect(saved!.body.first.length).toBeGreaterThan(1)
    expect(saved!.body.top.tops.length).toBeGreaterThan(3)
    const book = createYearBook(span, DEFS)
    for (const part of yearParts(span)) {
      const { patientDays, rows, extra } = loadJob(statsRows(demo.world, part), { ...part, today: TODAY, closeToday: false }).bit.data
      book.add({ patientDays, rows, pays: extra!.pays! })
    }
    const { v: _v, names: _names, ...totals } = saved!.body
    expect(totals).toEqual(book.finish())
    expect(await saveFreshYear(saved!.body)).toMatchObject({ body: saved!.body })
  })

  it('AC-14006.3 뒤에서 센 저장본은 도착하는 대로 채워지고 화면에 다시 읽으라고 알린다. 세는 것이 멈추면 그 자리에서 센다', async () => {
    const asks: WarmAsk[] = []
    const worker: WarmWorker = { onmessage: null, onerror: null, postMessage: (ask: WarmAsk) => void asks.push(ask), terminate: vi.fn() }
    const tell = vi.fn()
    const warm = createWarm(TODAY, () => worker, tell)
    expect(warm.get('q30d/bit', 0)).toBeNull()
    expect(asks).toMatchObject([{ today: TODAY }, { want: 'q30d/bit' }])
    const works = ['q7d', 'q30d'].map((name) => ({ lane: 0 as const, name, slots: [`${name}/bit`], run: (): [string, object][] => [[`${name}/bit`, { v: 1, name }]] }))
    const order: string[] = []
    await runWarm(works, new Set(['q30d/bit']), (data) => {
      if ('parts' in data) order.push(...data.parts.map(([slot]) => slot))
      worker.onmessage!({ data } as MessageEvent)
    })
    expect(order).toEqual(['q30d/bit', 'q7d/bit']) // 화면이 기다리는 것을 먼저
    expect(warm.get('q30d/bit', 0)).toEqual({ v: 1, name: 'q30d' })
    await vi.waitFor(() => expect(tell).toHaveBeenCalledTimes(1), { timeout: 20_000 })
    // 그 뒤로는 모아서 알린다: 기다리던 것이 남았으면 여덟 초, 다 왔으면 곧
    vi.useFakeTimers()
    const arrive = (slot: string) => worker.onmessage!({ data: { parts: [[slot, '{"v":1}']] } } as MessageEvent)
    for (const slot of ['m01/bit', 'm02/bit', 'm03/bit']) expect(warm.get(slot, 0)).toBeNull()
    arrive('m01/bit')
    vi.advanceTimersByTime(7_000)
    arrive('m02/bit')
    expect(tell).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1_500)
    expect(tell).toHaveBeenCalledTimes(2)
    arrive('m03/bit')
    vi.advanceTimersByTime(1_500)
    expect(tell).toHaveBeenCalledTimes(3)
    arrive('m04/bit') // 아무도 묻지 않은 자리는 알리지 않는다
    vi.advanceTimersByTime(9_000)
    expect(tell).toHaveBeenCalledTimes(3)
    vi.useRealTimers()
    const late = warm.when('q90d/bit', 0)
    expect(asks.at(-1)).toEqual({ want: 'q90d/bit' }) // 기다리는 것도 먼저 세게 한다
    worker.onerror!(undefined as never)
    await late
    expect(warm.get('q90d/bit', 0)).toBeUndefined()
    expect(createWarm(TODAY, () => null, tell).get('q30d/bit', 0)).toBeUndefined()
  })

  it('AC-14006.3 세다가 오류가 나도 기다리는 화면이 멈추지 않는다: 알려 오면 그 자리에서 센다', async () => {
    const worker: WarmWorker = { onmessage: null, onerror: null, postMessage: vi.fn(), terminate: vi.fn() }
    const warm = createWarm(TODAY, () => worker, vi.fn())
    const late = warm.when('m01/bit', 0)
    const broken = { lane: 0 as const, name: 'm01', slots: ['m01/bit'], run: (): [string, object][] => { throw new Error('셀 수 없음') } }
    const never = vi.fn((): [string, object][] => [])
    await runWarm([broken, { lane: 0 as const, name: 'm02', slots: ['m02/bit'], run: never }], new Set(), (data) => worker.onmessage!({ data } as MessageEvent))
    await late
    expect(warm.get('m01/bit', 0)).toBeUndefined()
    expect(worker.terminate).toHaveBeenCalledTimes(1)
    expect(never).not.toHaveBeenCalled()
  })

  it('AC-14007.1 AI 리포트가 예시 답임을 알리고, 근거 숫자는 통계 표에서 나온다', async () => {
    demo = open(thinWorld(TODAY))
    const ask = async (method: 'GET' | 'POST', month: string) => {
      const init = method === 'POST' ? { method, body: JSON.stringify({ month }) } : { method }
      const reply = await demo.answer(`/api/ai/report${method === 'GET' ? `?month=${month}` : ''}`, init)
      const text = await reply!.text()
      return { status: reply!.status, body: (text === '' ? {} : JSON.parse(text)) as Record<string, never> }
    }
    const first = await ask('GET', '2026-11')
    const view = first.body as unknown as { report: { month: string; summary: string; model: string; cards: { text: string; metric: string; basis: string }[] }; stale: boolean; usage: { calls: number } }
    expect(view.report.month).toBe('2026-11')
    expect(view.report.model).toContain('체험판 예시')
    expect(view.report.summary).toContain('체험판 예시')
    expect(view.report.cards.length).toBeGreaterThanOrEqual(5)
    expect(view.stale).toBe(false)
    const [november] = (await readMonths({ from: '2026-11', to: '2026-11' })).rows
    const fresh = view.report.cards.find((card) => card.metric === 'total.newPatients')!
    expect(fresh.basis).toContain(String(november!.totals.newPatients))

    // 아직 만들지 않은 달: 없다고 답하고, 만들면 남는다
    expect((await ask('GET', '2026-09')).body.report).toBeNull()
    const made = await ask('POST', '2026-09')
    expect(made.status).toBe(200)
    expect((await ask('GET', '2026-09')).body).toMatchObject({ report: made.body.report, usage: { calls: view.usage.calls + 1 } })
    expect(await ask('POST', '2024-01')).toMatchObject({ status: 404, body: { code: 'E-AI-NO-DATA' } })
    expect((await ask('GET', '2026-13')).status).toBe(400)
    expect(parseAiReport('{}', { metrics: [] } as never)).toBeNull()
  })

  it('AC-14005.1 통계 설정 · 목표 · 처방 묶음 · 고른 처방이 저장되고 다시 읽힌다', async () => {
    demo = open(w)
    // 처방 묶음: 이름 고치기 · 더하기 · 빼기 · 겹침
    const groups = await listStatsRxGroups()
    expect(groups.length).toBeGreaterThanOrEqual(6)
    // 수입지출 화면이 이 묶음에 재료를 잇는다: 부를 때마다 같은 id이고, 한 처방은 한 묶음에만 있다
    const { data: raw } = await client().from('stats_rx_groups').select('id, codes')
    expect(openTestDemo({ world: w, packs: [pack] }).db.rows('stats_rx_groups').map(({ id }) => id)).toEqual(raw!.map(({ id }) => id))
    const { data: sunap } = await client().from('stats_rx_groups').select('id, name, codes, out_codes, cond, sort_order').in('id', [BLOCK_GROUP.id, PT_GROUP.id]).order('sort_order')
    expect(sunap).toEqual([BLOCK_GROUP, PT_GROUP]) // 수납일지 장부가 세는 묶음 그대로
    const codes = raw!.flatMap((row) => row.codes as string[]).map((code) => code.toUpperCase())
    expect(new Set(codes).size).toBe(codes.length)
    const [first, second, ...rest] = groups
    const saved = await saveStatsRxGroups([{ ...first!, name: '신경 주사' }, ...rest, { id: null, name: '진찰료', codes: ['AA154', 'AA254'], sortOrder: 40 }])
    expect(saved.map(({ name }) => name)).toEqual(['신경 주사', ...rest.map(({ name }) => name), '진찰료'])
    expect(saved[0]!.id).toBe(first!.id)
    expect(await listStatsRxGroups()).toEqual(saved)
    expect(saved.some(({ id }) => id === second!.id)).toBe(false)
    const twice = await client().rpc('save_stats_rx_groups', { groups: [{ id: null, name: '가', codes: ['ESWT'], out_codes: [], cond: [], sort_order: 0 }, { id: null, name: '나', codes: ['eswt'], out_codes: [], cond: [], sort_order: 1 }] })
    expect(twice.error?.code).toBe('23505')
    expect(await listStatsRxGroups()).toEqual(saved)

    // 고른 처방
    const picks = await readRxPicks()
    expect(picks.length).toBeGreaterThanOrEqual(3)
    expect(await addRxPick({ code: 'KK061', name: '신경간내주사' })).toBe('added')
    expect(await addRxPick({ code: 'kk061', name: '신경간내주사' })).toBe('already')
    expect((await readRxPicks()).map(({ code }) => code)).toEqual([...picks.map(({ code }) => code), 'KK061'])
    await removeRxPick('KK061')
    expect(await readRxPicks()).toEqual(picks)

    // 목표 · 광고비 · 원장님 목표 · 묶음 목표
    expect((await loadGoal(client(), '2026-12')).visits).toBeGreaterThan(1000)
    await saveGoal(client(), '2026-12', { visits: 2100, newPatients: null, revenue: 180_000_000 })
    expect(await loadGoal(client(), '2026-12')).toEqual({ visits: 2100, newPatients: null, revenue: 180_000_000 })
    await saveGoal(client(), '2026-12', { visits: null, newPatients: null, revenue: null })
    expect(await loadGoal(client(), '2026-12')).toEqual({ visits: null, newPatients: null, revenue: null })
    await saveAdCost(client(), '2026-12', 1_234_000)
    expect((await loadAdCosts(client())).at(-1)).toEqual({ month: '2026-12', amount: 1_234_000 })
    const goal = { month: '2026-12', doctor: '한○우', visits: 900, newPatients: 80, revenue: null }
    await saveDoctorGoal(client(), goal)
    expect(await loadDoctorGoals(client())).toContainEqual(goal)
    const grp = groupKey(['ESWT'])
    await saveGroupGoal(client(), grp, 33)
    expect(await loadGroupGoals(client())).toContainEqual({ grp, weekly: 33 })

    // 원장님별 진료 줄 · 머문 시간 코드 · 보고 틀
    const lines = await readDoctorLines()
    await addDoctorLine({ kind: 'dose', name: '충격파 횟수', codes: ['ESWT'] })
    const more = await readDoctorLines()
    expect(more.map(({ name }) => name)).toEqual([...lines.map(({ name }) => name), '충격파 횟수'])
    await removeDoctorLine(more.at(-1)!.id)
    expect(await readDoctorLines()).toEqual(lines)
    await addStayCode('view', 'MM010')
    await addStayCode('skip', 'MM010')
    expect((await readStayCodes()).filter(({ code }) => code === 'MM010')).toEqual([{ kind: 'skip', code: 'MM010' }])
    await removeStayCode('MM010')
    await saveReportTemplate({ tpl: 'weekly', items: ['c1', 'c2'] })
    expect((await readReportTemplates()).find(({ tpl }) => tpl === 'weekly')?.items).toEqual(['c1', 'c2'])
  })
})
