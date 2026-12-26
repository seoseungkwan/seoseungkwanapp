import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { groupKey } from '@/components/stats/treatmentView'
import { addDays, addMonths, compareYmd, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import { DEFAULT_HOURS } from '@/types/clinicProfile'
import type { InjCell, InjWeekMonth, InjWeekSaveBody, InjWeekSpan } from '@/types/injWeek'
import type { SnapshotKey } from '@/types/snapshot'
import { ConsultStoreError, readClinicBoard, readFacts, readInjWeeks, readMonths, readSeries } from './consulting'
import { savedOf } from './snapshots'

// 컨설팅 읽기(spec consulting REQ-13204 AC-13204.1 · AC-13204.2, design.md §3 · §4). 실제 Supabase에 붙지 않는다 — 가짜 rpc에 나간 인자와
// 받은 줄을 바꾼 모양만 본다. 권한 · 한도 · 주는 칸은 supabase/consulting.rls.test.ts가 증명한다. 숫자 · 이름은 모두 지어낸 값이다

type Reply = { data: unknown; error: unknown }
type Args = Record<string, unknown>

const RAW = 'permission denied for function consulting_series (secret detail)'
const H = (n: number) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`
const H1 = H(1)
const H2 = H(2)
const FROM = '2026-10-01'
const TO = '2026-11-30'
const failure = (code?: string): Reply => ({ data: null, error: { code, message: RAW, details: RAW } })
const of = (row: unknown, hospital = H1) => ({ hospital_id: hospital, row })

function fake(answer: (fn: string, args: Args) => Reply | Promise<Reply>) {
  const rpc = vi.fn(async (fn: string, args: Args) => answer(fn, args))
  return { rpc, client: { rpc } as unknown as Pick<SupabaseClient, 'rpc'> }
}
const gives = (...rows: unknown[]) => fake(() => ({ data: rows, error: null }))
const idsOf = (args: Args) => args.p_hospital_ids as string[]

async function caught(work: Promise<unknown>): Promise<ConsultStoreError> {
  try {
    await work
  } catch (error) {
    expect(error).toBeInstanceOf(ConsultStoreError)
    return error as ConsultStoreError
  }
  throw new Error('실패해야 하는데 답이 왔다')
}

// ── 날 숫자 ──────────────────────────────────────────────

const seriesRow = (over: Args = {}) => ({ sales: [], stats: [], sunap: [], appts: [], covers: [], ...over })
const withCells = (cells: unknown[], over: Record<number, unknown>) => cells.map((value, at) => (at in over ? over[at] : value))
/** [날, 내원, 신환, 재진, 총진료비, 공단, 비급여, 본인부담, 기타, 확인 필요, 나눔 확인 필요, 참고 금액] */
const sale = (day: string, over: Record<number, unknown> = {}) => withCells([day, 40, 8, 32, 1_000_000, 500_000, 300_000, 150_000, 50_000, false, false, null], over)
/** [날, 덜 참, 내원, 신환, 재진, 모름, 90일초진, 무리, 7일, 14일, 30일] */
const stat = (day: string, over: Record<number, unknown> = {}) => withCells([day, false, 42, 9, 33, 0, 3, 9, 4, 5, 6], over)
const readOne = async (row: unknown) => (await readSeries(gives(of(row)).client, [H1], FROM, TO)).ok[H1]!

describe('AC-13204.1 readSeries(): 날 숫자', () => {
  it("AC-13204.1: rpc('consulting_series', { p_hospital_ids, p_from, p_to })로 부르고 의원 · 기간을 그대로 담는다", async () => {
    const { client, rpc } = gives(of(seriesRow()))
    const read = await readSeries(client, [H1], FROM, TO)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('consulting_series', { p_hospital_ids: [H1], p_from: FROM, p_to: TO })
    expect(read).toEqual({ ok: { [H1]: { id: H1, from: FROM, to: TO, days: [], appts: [], covers: [], lastDay: null } }, failed: [], code: null, missing: false })
  })

  it('AC-13204.1: 통계 저장값이 먼저, 없으면 매출 값이다 — 재진 = 내원 − 신환, 재방문 네 칸과 90일 초진은 통계만', async () => {
    const { days } = await readOne(seriesRow({ sales: [sale('2026-11-02'), sale('2026-11-03')], stats: [stat('2026-11-02')] }))
    const money = { revenue: 1_000_000, rough: false, insured: 650_000, nonPay: 300_000, other: 50_000 }
    expect(days).toEqual([
      { day: '2026-11-02', visits: 42, fresh: 9, first90: 3, back: 33, ...money, cohort: 9, back7: 4, back14: 5, back30: 6, partial: false, sunap: null },
      { day: '2026-11-03', visits: 40, fresh: 8, first90: null, back: 32, ...money, cohort: null, back7: null, back14: null, back30: null, partial: false, sunap: null },
    ])
  })

  it('AC-13204.1: 통계만 있는 날은 돈 칸이 모름(null)이고, 덜 찬 날과 집계 중(null)을 그대로 둔다', async () => {
    const { days } = await readOne(seriesRow({ stats: [stat('2026-11-29', { 1: true, 6: null, 8: 2, 9: null, 10: null })] }))
    const money = { revenue: null, rough: false, insured: null, nonPay: null, other: null }
    expect(days).toEqual([{ day: '2026-11-29', visits: 42, fresh: 9, first90: null, back: 33, ...money, cohort: 9, back7: 2, back14: null, back30: null, partial: true, sunap: null }])
  })

  it('AC-13204.1: 신환이 내원보다 많은 날의 재진은 0, 한쪽을 모르면 재진도 모름', async () => {
    const { days } = await readOne(seriesRow({ sales: [sale('2026-11-02', { 1: 3, 2: 5 }), sale('2026-11-03', { 2: null })] }))
    expect(days.map(({ visits, fresh, back }) => [visits, fresh, back])).toEqual([
      [3, 5, 0],
      [40, null, null],
    ])
  })

  it('AC-13204.1: 확인 필요한 날은 참고 금액을 쓰고(rough) 나눔은 모름, 나눔 확인이 필요하거나 합이 안 맞는 날은 나눔만 모름', async () => {
    const none = { 4: null, 5: null, 6: null, 7: null, 8: null }
    const { days } = await readOne(
      seriesRow({
        sales: [
          sale('2026-11-02', { ...none, 9: true, 11: 880_000 }),
          sale('2026-11-03', { ...none, 9: true }),
          sale('2026-11-04', { 5: null, 6: null, 7: null, 8: null, 10: true }),
          sale('2026-11-05', { 8: 49_999 }),
        ],
      }),
    )
    const split = { insured: null, nonPay: null, other: null }
    expect(days.map(({ day, revenue, rough, insured, nonPay, other }) => ({ day, revenue, rough, insured, nonPay, other }))).toEqual([
      { day: '2026-11-02', revenue: 880_000, rough: true, ...split },
      { day: '2026-11-03', revenue: null, rough: false, ...split },
      { day: '2026-11-04', revenue: 1_000_000, rough: false, ...split },
      { day: '2026-11-05', revenue: 1_000_000, rough: false, ...split },
    ])
  })

  it('AC-13204.1: 마감한 수납일지 칸을 이름 붙인 칸으로 옮긴다(미수 칸은 쓰지 않음)', async () => {
    const { days } = await readOne(seriesRow({ sunap: [['2026-11-02', 50, 10, 4, 36, 12, 20, 6, 2, 5, 1, 6, 3, 90_000]] }))
    expect(days).toHaveLength(1)
    expect(days[0]).toMatchObject({ day: '2026-11-02', visits: null, fresh: null, revenue: null })
    expect(days[0]!.sunap).toEqual({ visits: 50, fresh: 10, first90: 4, back: 36, block: 12, pt: 20, rsvFresh: 6, rsvFirst90: 2, blockFresh: 5, blockFirst90: 1, blockBack: 6 })
  })

  it('AC-13204.1: 예약 종류 줄 · 불러온 기간을 옮기고, 마지막 날은 내원이나 매출이 든 날이다', async () => {
    const read = await readOne(
      seriesRow({
        sales: [sale('2026-11-02'), sale('2026-11-04', { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0 })],
        stats: [stat('2026-11-03')],
        appts: [['2026-11-02', 'k1', '신환', 5, 3, 1, 1, 2]],
        covers: [['2026-09-15', '2026-11-04']],
      }),
    )
    expect(read.appts).toEqual([{ day: '2026-11-02', kindId: 'k1', kind: '신환', n: 5, came: 3, noshow: 1, cancel: 1, moved: 2 }])
    // 불러온 기간은 읽은 날 안으로 자른다: 안 읽은 날을 '불러왔는데 줄이 없는 날 = 쉰 날'로 세지 않게(consult-report-all AC-21602.3)
    expect(read.covers).toEqual([{ from: FROM, to: '2026-11-04' }])
    expect(read.lastDay).toBe('2026-11-03')
  })

  it('AC-13204.1: 틀린 줄은 그 줄만 빼고 나머지 날은 그대로다(날 차례, 기간 밖 날은 뺌)', async () => {
    const read = await readOne(
      seriesRow({
        sales: [sale('2026-11-05'), sale('2026-13-01'), sale('2026-11-06', { 4: '1000' }), sale('2026-11-07', { 1: -1 }), sale('2026-11-08').slice(0, 11), 'x', sale('2026-12-01')],
        stats: [stat('2026-11-04'), stat('2026-11-05', { 2: 1.5 }), stat('2026-11-09', { 1: 'no' }), stat('2026-11-10', { 8: 10 })],
        sunap: [
          ['2026-11-05', 1, 2],
          ['2026-11-11', 50, 10, 4, 36, 12, 20, 6, 2, 5, 1, null, 3, 90_000],
        ],
        appts: [['2026-11-05', '', '신환', 5, 3, 1, 1, 2], ['2026-11-05', 'k1', '신환', '5', 3, 1, 1, 2], null],
        covers: [
          ['2026-11-05', '2026-11-04'],
          ['2026-11-01', '2026-11-30'],
        ],
      }),
    )
    expect(read.days.map(({ day, visits, revenue }) => [day, visits, revenue])).toEqual([
      ['2026-11-04', 42, null],
      ['2026-11-05', 40, 1_000_000],
    ])
    expect(read.appts).toEqual([])
    expect(read.covers).toEqual([{ from: '2026-11-01', to: '2026-11-30' }])
  })
})

describe('AC-13204.1 · AC-13204.2 나눠 부르기와 실패', () => {
  const ids = Array.from({ length: 14 }, (_, i) => H(i + 1))

  it('AC-13204.2: 날 숫자 · 의원 정보는 여섯 곳씩 나눠 부른다(같은 의원은 한 번, 빈 목록이면 부르지 않음)', async () => {
    const answer = fake((fn, args) => ({ data: idsOf(args).map((id) => of(fn === 'consulting_facts' ? factsRow() : seriesRow(), id)), error: null }))
    const read = await readSeries(answer.client, [...ids, H1], FROM, TO)
    expect(answer.rpc.mock.calls.map(([, args]) => idsOf(args))).toEqual([ids.slice(0, 6), ids.slice(6, 12), ids.slice(12)])
    expect(Object.keys(read.ok)).toHaveLength(14)

    answer.rpc.mockClear()
    const facts = await readFacts(answer.client, ids, FROM, TO)
    expect(answer.rpc.mock.calls.map(([fn, args]) => [fn, idsOf(args).length])).toEqual([
      ['consulting_facts', 6],
      ['consulting_facts', 6],
      ['consulting_facts', 2],
    ])
    expect(Object.keys(facts.ok)).toHaveLength(14)

    answer.rpc.mockClear()
    expect(await readSeries(answer.client, [], FROM, TO)).toEqual({ ok: {}, failed: [], code: null, missing: false })
    expect(answer.rpc).not.toHaveBeenCalled()
  })

  it("AC-13204.2: 달 저장본은 세 곳씩 rpc('consulting_months', { p_hospital_ids })로 나눠 부른다", async () => {
    const { client, rpc } = gives()
    await readMonths(client, ids.slice(0, 7))
    expect(rpc.mock.calls).toEqual([
      ['consulting_months', { p_hospital_ids: ids.slice(0, 3) }],
      ['consulting_months', { p_hospital_ids: ids.slice(3, 6) }],
      ['consulting_months', { p_hospital_ids: ids.slice(6, 7) }],
    ])
  })

  it('AC-13204.2: 한꺼번에 두 묶음까지만 나란히 부른다', async () => {
    let now = 0
    let most = 0
    const { client } = fake(async (_fn, args) => {
      most = Math.max(most, ++now)
      await new Promise((done) => setTimeout(done, 1))
      now--
      return { data: idsOf(args).map((id) => of(seriesRow(), id)), error: null }
    })
    const read = await readSeries(client, Array.from({ length: 30 }, (_, i) => H(i + 1)), FROM, TO)
    expect(most).toBe(2)
    expect(Object.keys(read.ok)).toHaveLength(30)
  })

  it('AC-13204.2: 한 묶음이 실패해도 다른 묶음은 남고, 실패한 의원만 다시 부를 수 있다', async () => {
    let broken = true
    const { client, rpc } = fake((_fn, args) => (broken && idsOf(args).includes(H(7)) ? failure('57014') : { data: idsOf(args).map((id) => of(seriesRow(), id)), error: null }))
    const first = await readSeries(client, ids, FROM, TO)
    expect(Object.keys(first.ok).sort()).toEqual([...ids.slice(0, 6), ...ids.slice(12)])
    expect(first).toMatchObject({ failed: ids.slice(6, 12), code: 'E-CONSULT-READ', missing: false })

    broken = false
    rpc.mockClear()
    const again = await readSeries(client, first.failed, FROM, TO)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('consulting_series', { p_hospital_ids: ids.slice(6, 12), p_from: FROM, p_to: TO })
    expect(again).toMatchObject({ failed: [], code: null })
  })

  it.each(['PGRST202', '42883'])('AC-13204.1: 함수가 DB에 없으면(%s) missing이다', async (code) => {
    const { client } = fake(() => failure(code))
    const want = { ok: {}, failed: [H1], code: 'E-CONSULT-READ', missing: true }
    expect(await readSeries(client, [H1], FROM, TO)).toEqual(want)
    expect(await readFacts(client, [H1], FROM, TO)).toEqual(want)
    expect(await readMonths(client, [H1])).toEqual(want)
    expect(await caught(readClinicBoard(client, H1, 'q30d'))).toMatchObject({ code: 'E-CONSULT-READ', missing: true })
    expect(await caught(readInjWeeks(client, H1))).toMatchObject({ code: 'E-CONSULT-READ', missing: true })
  })

  it('AC-13204.1: 권한 없음 · 네트워크 · 목록 아님 · 줄이 없는 의원은 빈 값이 아니라 실패다', async () => {
    const want = { ok: {}, failed: [H1], code: 'E-CONSULT-READ', missing: false }
    expect(await readSeries(fake(() => failure('42501')).client, [H1], FROM, TO)).toEqual(want)
    expect(await readSeries(fake(() => Promise.reject(new TypeError(RAW))).client, [H1], FROM, TO)).toEqual(want)
    expect(await readSeries(fake(() => ({ data: null, error: null })).client, [H1], FROM, TO)).toEqual(want)
    expect(await readSeries(gives().client, [H1], FROM, TO)).toEqual(want)
    expect(await readFacts(gives().client, [H1], FROM, TO)).toEqual(want)
    expect(await readSeries(gives(of({ ...seriesRow(), stats: null })).client, [H1], FROM, TO)).toEqual(want)
    expect(await readMonths(fake(() => ({ data: {}, error: null })).client, [H1])).toEqual(want)
  })

  it('AC-13204.1: 부르지 않은 의원 줄은 버리고, 줄 모양이 틀린 의원만 실패다', async () => {
    const read = await readSeries(gives(of(seriesRow(), H1), of(null, H2), of(seriesRow(), H(9)), 'x').client, [H1, H2], FROM, TO)
    expect(Object.keys(read.ok)).toEqual([H1])
    expect(read.failed).toEqual([H2])
  })

  it('AC-13204.1: 던지는 오류는 번호뿐이고 원래 오류는 cause에만 있다', async () => {
    const error = await caught(readClinicBoard(fake(() => failure('42501')).client, H1, 'q30d'))
    expect(error.code).toBe('E-CONSULT-READ')
    expect(error.missing).toBe(false)
    expect(`${error.message} ${String(error)}`).not.toContain('secret')
    expect(error.cause).toMatchObject({ message: RAW })
  })
})

// ── 의원 정보 묶음 ───────────────────────────────────────

const HOURS = [...DEFAULT_HOURS.slice(0, 5), { open: 540, close: 840, lunchFrom: null, lunchTo: null }, null]
const payLine = (staffId: string | null, month: string, amounts: Args, over: Args = {}) => ({ month, staff_id: staffId, amounts, incentives: [], adjust: 0, ...over })
function factsRow(over: Args = {}) {
  return {
    joined_on: '2026-03-02',
    emr: 'bit',
    hours: HOURS,
    closed_dates: ['2026-12-25', 'x'],
    doctors: [
      { id: 'd1', name: '가원장' },
      { id: '', name: '나원장' },
    ],
    members: [
      { id: 's1', job: '간호사', employment: 'regular', weekly_hours: 40, hired_on: '2025-01-02', left_on: null },
      { id: 's2', job: '간호사', employment: 'part', weekly_hours: 12.5, hired_on: '2026-02-01', left_on: '2026-11-15' },
      { id: 's3', job: '물리치료사', employment: 'regular', weekly_hours: 40, hired_on: '2025-01-02', left_on: null },
      { id: 's4', job: '의사', employment: 'regular', weekly_hours: 40, hired_on: '2025-01-02', left_on: null },
    ],
    pay: [],
    pay_items: null,
    employer: [],
    plans: [],
    groups: [],
    sunap: null,
    goals: [],
    ads: [],
    offs: [],
    saves: [],
    ...over,
  }
}
const factsOf = async (over: Args = {}) => (await readFacts(gives(of(factsRow(over))).client, [H1], FROM, TO)).ok[H1]!

describe('AC-13204.1 readFacts(): 의원 정보 묶음', () => {
  it("AC-13204.1: rpc('consulting_facts', …)로 부르고 병원 정보 · 원장님 · 직원을 옮긴다(틀린 줄만 뺌)", async () => {
    const { client, rpc } = gives(of(factsRow()))
    const facts = (await readFacts(client, [H1], FROM, TO)).ok[H1]!
    expect(rpc).toHaveBeenCalledExactlyOnceWith('consulting_facts', { p_hospital_ids: [H1], p_from: FROM, p_to: TO })
    expect(facts).toMatchObject({ id: H1, joinedOn: '2026-03-02', emr: 'bit', hours: HOURS, hoursSaved: true, closedDates: ['2026-12-25'], doctors: [{ id: 'd1', name: '가원장' }] })
    expect(facts.members).toEqual([
      { id: 's1', job: '간호사', employment: 'regular', weeklyHours: 40, hiredOn: '2025-01-02', leftOn: null },
      { id: 's2', job: '간호사', employment: 'part', weeklyHours: 12.5, hiredOn: '2026-02-01', leftOn: '2026-11-15' },
      { id: 's3', job: '물리치료사', employment: 'regular', weeklyHours: 40, hiredOn: '2025-01-02', leftOn: null },
    ])
  })

  it('AC-13204.1: 병원 정보를 저장한 적이 없으면 기본 시간표 · hoursSaved 거짓 · emr null이다', async () => {
    const facts = await factsOf({ emr: null, hours: null, closed_dates: null, doctors: [] })
    expect(facts).toMatchObject({ emr: null, hours: DEFAULT_HOURS, hoursSaved: false, closedDates: [], doctors: [] })
  })

  it('AC-13204.1: 급여는 직원 탭 셈(lineTotal)으로 달마다 모은다 — 직원이 지워진 줄은 합에만, 0원 밑도 그대로, 회사 부담금은 안 넣었으면 null', async () => {
    const perCase = { ruleId: 'r1', name: '주사', method: 'per_case', unitAmount: 1_000, percent: null, count: 30, sales: null }
    const facts = await factsOf({
      pay: [
        payLine('s3', '2026-11', { base: 3_000_000 }, { adjust: -100_000 }),
        payLine('s1', '2026-10', { base: 2_500_000, meal: 200_000 }, { incentives: [perCase] }),
        payLine('s2', '2026-10', { base: 900_000 }),
        payLine(null, '2026-10', { base: 400_000 }),
        payLine('s3', '2026-10', { base: 10_000 }, { adjust: -50_000 }),
        payLine('s1', '2026-10', { base: '1' }),
      ],
      employer: [
        ['2026-10', 700_000],
        ['2026-09', 600_000],
        ['2026-11', null],
      ],
    })
    expect(facts.pay).toEqual([
      { month: '2026-10', staff: 2_730_000 + 900_000 + 400_000 - 40_000, employer: 700_000, byJob: { 간호사: { count: 2, total: 3_630_000 }, 물리치료사: { count: 1, total: -40_000 } } },
      { month: '2026-11', staff: 2_900_000, employer: null, byJob: { 물리치료사: { count: 1, total: 2_900_000 } } },
    ])
  })

  it('AC-13802.6: 치료 줄(가격 × %)이 든 급여 줄도 버리지 않고 인센티브로 센다', async () => {
    const care = { ruleId: null, name: '2000타', method: 'priced', unitAmount: 50_000, percent: 10, count: 24, sales: null, itemId: 'i1', group: '충격파' }
    const facts = await factsOf({ pay: [payLine('s1', '2026-10', { base: 2_500_000 }, { incentives: [care] })] })
    expect(facts.pay.map(({ staff }) => staff)).toEqual([2_620_000])
  })

  it('AC-13204.1: 의원이 급여 항목을 고쳤으면 그 항목으로 센다(뺀 달부터 안 셈), 설정이 없으면 기본 항목', async () => {
    const items = [
      { id: 'base', name: '기본급', kind: 'amount', base: true, removedFrom: null },
      { id: 'meal', name: '식대', kind: 'amount', base: true, removedFrom: '2026-11' },
    ]
    const pay = [payLine('s1', '2026-10', { base: 100, meal: 10, bonus: 1 }), payLine('s1', '2026-11', { base: 100, meal: 10, bonus: 1 })]
    expect((await factsOf({ pay_items: items, pay })).pay.map(({ staff }) => staff)).toEqual([110, 100])
    expect((await factsOf({ pay })).pay.map(({ staff }) => staff)).toEqual([111, 111])
  })

  it('AC-13204.1: 근무표 · 치료 묶음 · 블락과 물리치료 묶음 열쇠', async () => {
    const shift = { start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 }
    const week = [shift, shift, shift, shift, shift, null, null]
    const cond = [{ code: 'INJ1', unless: ['INJ2'] }]
    const facts = await factsOf({
      plans: [
        { staff_id: 's1', from_day: '2026-01-01', week, sat_rotation: 'every' },
        { staff_id: 's2', from_day: '2026-01-01', week: [], sat_rotation: 'every' },
      ],
      groups: [
        { id: 'g2', name: '물리치료', codes: ['PT1'], out_codes: null, cond: null, sort_order: 2 },
        { id: 'g1', name: '블락', codes: ['INJ1', 'INJ2'], out_codes: ['X1'], cond, sort_order: 1 },
        { id: 'g3', name: '도수', codes: 'DS', out_codes: [], cond: [], sort_order: 3 },
      ],
      sunap: { block_group: 'g1', pt_group: 'g2' },
    })
    expect(facts.plans).toEqual([{ staffId: 's1', from: '2026-01-01', week, sat: 'every' }])
    expect(facts.groups).toEqual([
      { id: 'g1', name: '블락', codes: ['INJ1', 'INJ2'], out: ['X1'], cond, sortOrder: 1 },
      { id: 'g2', name: '물리치료', codes: ['PT1'], out: [], cond: [], sortOrder: 2 },
    ])
    expect(facts.blockKey).toBe(groupKey(['INJ1', 'INJ2'], { out: ['X1'], cond }))
    expect(facts.ptKey).toBe(groupKey(['PT1']))
    expect(await factsOf({ sunap: { block_group: 'gone', pt_group: null } })).toMatchObject({ blockKey: null, ptKey: null })
  })

  it('AC-13204.1: 목표 · 광고비 · 원장님 휴무 · 저장본 날짜', async () => {
    const facts = await factsOf({
      goals: [
        { month: '2026-11', visits: 1000, new_patients: null, revenue: 90_000_000 },
        { month: '2026-13', visits: 1, new_patients: 1, revenue: 1 },
      ],
      ads: [
        { month: '2026-11', amount: 500_000 },
        { month: '2026-11', amount: -1 },
      ],
      offs: [
        ['2026-11-03', 'd1', null],
        ['2026-11-04', 'd1', 'am'],
        ['2026-11-05', 'd1', 'night'],
        ['x', 'd1', null],
      ],
      saves: [
        ['m11', '2026-12-01'],
        ['q30d', '2026-12-11'],
        ['bad', '2026-12-11'],
        ['m10', 'x'],
      ],
    })
    expect(facts.goals).toEqual([{ month: '2026-11', visits: 1000, fresh: null, revenue: 90_000_000 }])
    expect(facts.ads).toEqual([{ month: '2026-11', amount: 500_000 }])
    expect(facts.offs).toEqual([
      { day: '2026-11-03', doctorId: 'd1', part: null },
      { day: '2026-11-04', doctorId: 'd1', part: 'am' },
    ])
    expect(facts.saves).toEqual({ m11: '2026-12-01', q30d: '2026-12-11' })
  })

  it('AC-13204.1: 있어야 할 목록이 없거나 가입 날이 틀린 의원은 실패다', async () => {
    const broken = async (over: Args) => (await readFacts(gives(of(factsRow(over))).client, [H1], FROM, TO)).failed
    expect(await broken({ members: null })).toEqual([H1])
    expect(await broken({ joined_on: null })).toEqual([H1])
  })
})

// ── 열두 달 저장본 ───────────────────────────────────────

const fresh = (n: number) => ({ n, d7: 1, d14: 2, d30: 3, later: 1 })
const line = (visits: number) => ({ patients: visits, newPatients: 1, visits, returning: 0, prevVisits: null, cohort: 1, back7: 0, back14: 0, back30: 1, once: 0 })
const person = (name: string, visits: number, newPatients: number) => ({ name, patients: visits - 1, newPatients, visits, days: 20, amount: 1_000_000, nonPay: null })
const doc = (code: string, visits: number, newPatients: number) => ({ key: `d:${code}`, now: { visits, newPatients, revenue: 1 }, prev: null })
const KEY = 't0123456789abcdef'
const FLOW = { active: 100, fresh: 20, back: 5, stay: 60, lost: 9, partial: false }
function monthRow(key: string, over: Args = {}) {
  const month = `2026-${key.slice(1)}`
  return {
    period_key: key,
    as_of: '2026-12-01',
    span: { from: `${month}-01`, to: monthRange(month).to, prevFrom: '2026-01-01', prevTo: '2026-01-31' },
    docs: [person('가원장', 300, 30), person('나원장', 200, 20)],
    doc_keys: [doc('01', 300, 30), doc('02', 200, 20)],
    fresh: { all: fresh(50), byDoc: { 'd:01': fresh(30), 'd:02': fresh(20) } },
    keep: { n: 40, kept: 33 },
    flow: { [month]: FLOW, '2026-01': { ...FLOW, active: 1 } },
    lines: { [KEY]: line(7), 'code:DS060': line(3), bad: line(1), 'code:X': { visits: 1 } },
    mix: { [KEY]: [7, 70_000], none: [1, -500], broken: [1] },
    ...over,
  }
}
const monthsOf = async (...months: unknown[]) => (await readMonths(gives(of({ months })).client, [H1])).ok[H1]!

describe('AC-13204.1 readMonths(): 열두 달 저장본', () => {
  it('AC-13204.1: 달은 센 기간의 첫날에서, 그 달 말일까지 센 것만 full이고 달 차례다', async () => {
    const lastYear = { as_of: '2026-01-02', span: { from: '2025-12-01', to: '2025-12-31', prevFrom: '2025-11-01', prevTo: '2025-11-30' }, flow: { '2025-12': FLOW } }
    const months = await monthsOf(monthRow('m10'), monthRow('m11', { as_of: '2026-11-29' }), monthRow('m09', { as_of: '2026-09-30' }), monthRow('m12', lastYear))
    expect(months.map(({ month, asOf, full }) => [month, asOf, full])).toEqual([
      ['2025-12', '2026-01-02', true],
      ['2026-09', '2026-09-30', true],
      ['2026-10', '2026-12-01', true],
      ['2026-11', '2026-11-29', false],
    ])
    expect(months[0]!.flow).toEqual(FLOW)
  })

  it('AC-13204.1: 원장님 실적 · 신환 재방문 · 예약 지킴 · 치료 줄 · 환자 흐름을 옮긴다(틀린 칸만 뺌)', async () => {
    const [month] = await monthsOf(monthRow('m10'))
    expect(month).toEqual({
      month: '2026-10',
      asOf: '2026-12-01',
      full: true,
      doctors: [
        { key: 'd:01', name: '가원장', patients: 299, fresh: 30, visits: 300, days: 20, amount: 1_000_000, nonPay: null, revisit: fresh(30) },
        { key: 'd:02', name: '나원장', patients: 199, fresh: 20, visits: 200, days: 20, amount: 1_000_000, nonPay: null, revisit: fresh(20) },
      ],
      fresh: fresh(50),
      keep: { n: 40, kept: 33 },
      lines: { [KEY]: line(7), 'code:DS060': line(3) },
      mix: { [KEY]: [7, 70_000], none: [1, -500] },
      flow: FLOW,
    })
  })

  it('AC-13204.1: 이름과 열쇠는 내원 · 신환 수가 양쪽에서 한 줄뿐일 때만 잇는다(같은 수 둘 · 진료의 미지정 · 같은 이름 둘째는 null)', async () => {
    const [month] = await monthsOf(
      monthRow('m10', {
        docs: [person('가원장', 300, 30), person('나원장', 300, 30), person('다원장', 120, 12), person(NO_DOCTOR, 9, 1), person('라원장', 80, 8), person('라원장', 70, 7), person('마원장', 60, 6), { name: '틀림' }],
        doc_keys: [doc('01', 300, 30), doc('02', 300, 30), doc('03', 120, 12), doc('04', 9, 1), doc('05', 80, 8), doc('06', 70, 7), { code: '07', now: { visits: 60, newPatients: 6 } }, doc('08', 55, 5)],
      }),
    )
    expect(month!.doctors.map(({ name, key }) => [name, key])).toEqual([
      ['가원장', null],
      ['나원장', null],
      ['다원장', 'd:03'],
      [NO_DOCTOR, null],
      ['라원장', 'd:05'],
      ['라원장', null],
      ['마원장', 'd:07'],
    ])
  })

  it('AC-13204.1: 저장본에 그 탭이 없으면(null) 그 칸만 비고, 열쇠나 기간이 틀린 달은 그 달만 뺀다', async () => {
    const empty = { docs: null, doc_keys: null, fresh: { all: null, byDoc: null }, keep: null, flow: null, lines: null, mix: null }
    const months = await monthsOf(
      monthRow('m10', empty),
      monthRow('m11', { span: null }),
      monthRow('m08', { span: { from: '2026-09-01' } }),
      monthRow('m07', { as_of: 'x' }),
      monthRow('m06', { period_key: 'q30d' }),
    )
    expect(months).toEqual([{ month: '2026-10', asOf: '2026-12-01', full: true, doctors: [], fresh: null, keep: null, lines: {}, mix: {}, flow: null }])
  })

  it('AC-13204.1: 저장본이 하나도 없는 의원은 줄이 없어 빈 목록이다(실패 아님)', async () => {
    const read = await readMonths(gives(of({ months: [monthRow('m10')] }, H1)).client, [H1, H2])
    expect(read).toMatchObject({ failed: [], code: null, missing: false })
    expect(read.ok[H1]).toHaveLength(1)
    expect(read.ok[H2]).toEqual([])
    expect((await readMonths(gives(of({ months: null })).client, [H1])).failed).toEqual([H1])
  })
})

// ── 저장본 하나 · 주차별 주사 ────────────────────────────

const board = (over: Args = {}) => ({
  period_key: 'q30d',
  part: 'board',
  as_of: '2026-12-11',
  span: { from: '2026-11-12', to: '2026-12-11', prevFrom: '2026-10-13', prevTo: '2026-11-11' },
  sig: 's0123456789abcdef',
  updated_at: '2026-12-12T00:10:00.123456+00:00',
  body: { v: 1, totals: { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null } },
  ...over,
})

describe('AC-13204.1 readClinicBoard(): 의원 하나의 저장본', () => {
  it("AC-13204.1: rpc('consulting_board', { p_hospital_id, p_key })의 줄을 의원 비교와 같은 검사(savedOf)로 거른다", async () => {
    const { client, rpc } = gives(of(board()), of(board(), H2), of(board({ period_key: 'q7d' })), of(board({ sig: 'x' })))
    const rows = await readClinicBoard(client, H1, 'q30d')
    expect(rows).toHaveLength(1)
    expect(rows).toEqual(savedOf(board()))
    expect(rpc).toHaveBeenCalledExactlyOnceWith('consulting_board', { p_hospital_id: H1, p_key: 'q30d' })
  })

  it('AC-13204.1: 저장본이 없으면 빈 목록, 저장본 열쇠가 아니면 부르지 않고 실패다', async () => {
    const { client, rpc } = gives()
    expect(await readClinicBoard(client, H1, 'm03')).toEqual([])
    rpc.mockClear()
    expect((await caught(readClinicBoard(client, H1, 'all'))).code).toBe('E-CONSULT-READ')
    expect((await caught(readClinicBoard(client, H1, 'x' as SnapshotKey))).code).toBe('E-CONSULT-READ')
    expect(rpc).not.toHaveBeenCalled()
  })
})

const cell = (n: number): InjCell => ({ days: n, fresh: 2 * n, freshInj: n, again: 3 * n, againInj: n, amount: 10_000 * n })
function injMonth(month: string): InjWeekMonth {
  const { from, to: last } = monthRange(month)
  const weeks: InjWeekSpan[] = []
  for (let start = from; compareYmd(start, last) <= 0; ) {
    let end = start
    while (weekdayOf(end) !== 6 && compareYmd(end, last) < 0) end = addDays(end, 1)
    weeks.push({ from: start, to: end, loaded: true })
    start = addDays(end, 1)
  }
  return { month, from, to: last, last, weeks, doctors: [{ name: '가원장', weeks: weeks.map(() => cell(1)), total: cell(weeks.length) }], total: cell(weeks.length) }
}
const injBody = (month: string): InjWeekSaveBody => ({ v: 1, group: '신경주사', month: injMonth(month), previous: injMonth(addMonths(month, -1)), fates: [], fees: null })
const injRow = (month: string, over: Args = {}) => ({ month, grp: KEY, loaded_to: monthRange(month).to, page: injBody(month), ...over })

describe('AC-13204.1 readInjWeeks(): 주차별 주사 저장본', () => {
  it("AC-13204.1: rpc('consulting_inj', { p_hospital_id })의 새 달 먼저 줄을 달 차례로, 통계 탭과 같은 검사를 지난 것만", async () => {
    const { client, rpc } = gives(
      of(injRow('2026-11')),
      of(injRow('2026-10')),
      of(injRow('2026-09', { loaded_to: '2026-09-01' })),
      of(injRow('2026-08', { grp: 'x' })),
      of(injRow('2026-07', { page: {} })),
      of(injRow('2026-06'), H2),
    )
    const rows = await readInjWeeks(client, H1)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('consulting_inj', { p_hospital_id: H1 })
    const { month, previous, fates, fees } = injBody('2026-10')
    expect(rows.map((row) => row.month)).toEqual(['2026-10', '2026-11'])
    expect(rows[0]).toEqual({ month: '2026-10', grp: KEY, group: '신경주사', savedAt: '', page: { month, previous, fates, fees } })
  })

  it('AC-13204.1: 저장 시각이 답에 있으면 그대로 싣는다', async () => {
    const rows = await readInjWeeks(gives(of(injRow('2026-10', { updated_at: '2026-11-01T00:00:00+00:00' }))).client, H1)
    expect(rows[0]!.savedAt).toBe('2026-11-01T00:00:00+00:00')
  })
})
