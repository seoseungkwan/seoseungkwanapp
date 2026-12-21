import { describe, expect, it } from 'vitest'
import { onceDoctorsView } from '@/components/stats/onceDoctorsView'
import { addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { blankSources } from './index'
import { collectPeople } from './people'
import { PEOPLE_CHARTS, PEOPLE_KEYS, PEOPLE_PERIODS, PEOPLE_TODAY, peopleSources } from '../fixtures/people'

// 원장님 탭 모으기(spec stats-board REQ-10015 · REQ-10032, design.md §2 · §17): 화면 자료 → 합계 slice. 숫자 · 이름은 모두 fixtures/people.ts의 지어낸 값이다

const LAST = PEOPLE_PERIODS.last

describe('AC-10015.1 원장님 칸은 지금 셈 결과를 그대로 싣는다', () => {
  it('AC-10015.1: 원장님별 환자·매출(50 · 24)은 저장본 bit doctors(고친 doctorStats) 표 그대로', () => {
    const src = peopleSources(LAST)
    const slice = collectPeople(src)
    expect(src.bit?.doctors.kind).toBe('table')
    expect(slice.doctors).toEqual(src.bit!.doctors)
    expect(slice.single).toBe(false)
  })

  it('AC-10015.1: 원장님별 Block·물리치료(51)는 bit sunapDoctors(sunapRates) 줄 그대로, 묶음을 안 골랐으면 nogroups', () => {
    const src = peopleSources(LAST)
    const slice = collectPeople(src)
    expect(slice.sunap).toEqual({ state: 'ready', rows: src.bit!.sunapDoctors!.rows, total: src.bit!.sunapDoctors!.total })
    const none = collectPeople({ ...src, sunap: { ...src.sunap!, groups: 'none' } })
    expect(none.sunap).toEqual({ state: 'nogroups' })
  })

  it('AC-10015.1: 처방별 · 진료일 · 비급여 · 시간대 · 1회 신환 · 주사 합계는 Worker 합계(totals.people)에서 온다', () => {
    const src = peopleSources(LAST)
    const people = src.totals!.people!
    const slice = collectPeople(src)
    expect(slice.byRx).toEqual(people.rx)
    expect(slice.docs).toEqual(people.docs)
    expect(slice.hours).toEqual(people.hours)
    expect(slice.long).toEqual(people.long)
    expect(slice.nonPay).toBe(true)
    expect(slice.inj?.map((row) => row.key)).toEqual(people.inj.map((row) => row.group))
    expect(slice.inj?.find((row) => row.key === PEOPLE_KEYS.주사)?.name).toBe('주사')
  })

  it('AC-10015.1: 1회 신환(52) 최근 6달 — 처방 전체 · 묶음은 달마다 저장본 months(없으면 이 기간 합계), 코드는 지금 onceDoctorsView', () => {
    const src = peopleSources(LAST)
    const slice = collectPeople(src)
    const end = monthOf(LAST.range.to)
    const months = Array.from({ length: 6 }, (_, i) => addMonths(end, i - 5))
    expect(slice.once?.months).toEqual(months)
    for (const month of months) {
      const saved = src.months[month]?.people?.once.all.find((row) => row.month === month)
      expect(slice.once?.all.find((row) => row.month === month)).toEqual(saved)
    }
    const range = { from: monthRange(months[0]!).from, to: LAST.range.to }
    const view = onceDoctorsView(src.days!, { kind: 'rx', code: 'DS060' }, range, PEOPLE_TODAY, ['원장 A', '원장 B'])
    if (view.kind !== 'ready') throw new Error('1회 신환 보기가 없다')
    const rows = slice.once!.byRx['code:DS060']!
    expect(rows.map((row) => row.month)).toEqual(view.rows.map((row) => row.month))
    for (const [i, row] of view.rows.entries()) {
      expect(rows[i]!.docs).toEqual(view.doctors.map((name, at) => ({ name, newPatients: row.cells[at]!.newPatients, once: row.cells[at]!.once })))
    }
  })
})

describe('AC-10015.6 · AC-10032.1 · AC-10032.4 치료사 칸(예약 · 시행자 · 물리치료사 근무)은 모으지 않는다', () => {
  it('AC-10015.6 · AC-10032.1 · AC-10032.4: slice 칸은 원장님 카드가 읽는 것만이고 calendar · staff · pt는 없다', () => {
    const slice = collectPeople(peopleSources(LAST))
    expect(Object.keys(slice).sort()).toEqual(
      ['single', 'doctors', 'byRx', 'docs', 'prevDocs', 'nonPay', 'long', 'hours', 'once', 'doctorRx', 'inj', 'sunap', 'goals', 'catalog'].sort(),
    )
    for (const gone of ['calendar', 'staff', 'pt']) expect(slice, gone).not.toHaveProperty(gone)
  })
})

describe('AC-10015.2 원장님 한 분', () => {
  it('AC-10015.2: 저장본 원장님 표가 single이면 single', () => {
    const src = peopleSources(LAST)
    expect(collectPeople({ ...src, bit: { ...src.bit!, doctors: { kind: 'single' } } }).single).toBe(true)
  })
})

// 원장님 한 분 병원 51(stats-restore REQ-17706, design.md §6): 원장님별 표 대신 병원 전체 Block 전환 수(bit.sunap) 하나를 싣는다
describe('AC-17706.3 원장님 한 분 병원은 병원 전체 Block 전환 수', () => {
  const src = peopleSources(LAST)
  const single = { ...src, bit: { ...src.bit!, doctors: { kind: 'single' as const } } }

  it('AC-17706.3: 원장님 한 분이면 51 수납일지 조각은 병원 전체(bit.sunap) 하나이고 원장님 줄이 없다', () => {
    expect(collectPeople(single).single).toBe(true)
    expect(collectPeople(single).sunap).toEqual({ state: 'ready', rows: [], total: src.bit!.sunap })
    // 원장님별 표(sunapDoctors)가 없어도 같다
    expect(collectPeople({ ...single, bit: { ...single.bit, sunapDoctors: null } }).sunap).toEqual({ state: 'ready', rows: [], total: src.bit!.sunap })
  })

  it('AC-17706.3: 묶음을 안 골랐거나 · 안 불러왔거나 · Block 전환 수가 없으면 지금 갈래(nogroups · none · missing) 그대로다', () => {
    expect(collectPeople({ ...single, sunap: { ...src.sunap!, groups: 'none' } }).sunap).toEqual({ state: 'nogroups' })
    expect(collectPeople({ ...single, bit: { ...single.bit, sunap: null } }).sunap).toEqual({ state: 'missing' })
    const unloaded = collectPeople({ ...blankSources(LAST), doctorRx: { kind: 'one' } })
    expect(unloaded.single).toBe(true)
    expect(unloaded.sunap).toEqual({ state: 'none' })
  })

  it('AC-17706.3: 원장님 두 분 이상이면 지금처럼 원장님별 표 줄(sunapDoctors)이다', () => {
    expect(collectPeople(src).sunap).toEqual({ state: 'ready', rows: src.bit!.sunapDoctors!.rows, total: src.bit!.sunapDoctors!.total })
  })
})

describe('AC-10015.5 원장님별 목표(60) — 목표 달 · 이름으로 잇기', () => {
  it('AC-10015.5: 기간 끝 달 목표를 원장님 이름으로 그 달 합계와 잇는다(코드가 아니라 이름)', () => {
    const src = peopleSources(LAST)
    const slice = collectPeople(src)
    const month = monthOf(LAST.range.to)
    expect(slice.goals.month).toBe(month)
    const docs = src.months[month]!.people!.docs
    expect(slice.goals.rows.map((row) => row.name)).toEqual(['원장 A', '원장 B'])
    for (const row of slice.goals.rows) {
      const doc = docs.find((d) => d.name === row.name)!
      expect(row.cur).toEqual({ visits: doc.visits, newPatients: doc.newPatients, amount: doc.amount })
    }
    expect(slice.goals.rows[0]!.goal).toEqual({ visits: 60, newPatients: 8, revenue: 3000000 })
  })

  it('AC-10015.5: 다른 달 목표 · 코드로 적힌 목표는 잇지 않는다', () => {
    const src = peopleSources(LAST)
    const goals = [
      { month: '2026-10', doctor: '원장 A', visits: 1, newPatients: 1, revenue: 1 },
      { month: '2026-11', doctor: '01', visits: 1, newPatients: 1, revenue: 1 },
    ]
    const slice = collectPeople({ ...src, server: { ...src.server, doctorGoals: goals } })
    expect(slice.goals.rows).toEqual([{ name: '01', goal: { visits: 1, newPatients: 1, revenue: 1 }, cur: null }])
  })
})

describe('AC-10015.1 slice는 합계만(차트번호 · 환자별 날짜 줄 없음)', () => {
  it.each(Object.entries(PEOPLE_PERIODS))('AC-10015.1: %s 기간 slice JSON에 지어낸 차트번호 · 차트 모양 글이 없다', (_key, period) => {
    const text = JSON.stringify(collectPeople(peopleSources(period)))
    for (const chart of PEOPLE_CHARTS) expect(text).not.toContain(chart)
    expect(text).not.toMatch(/"\d{5,}"/)
    expect(text).not.toMatch(/[[,]"\d{4}-\d{2}-\d{2}"/) // 배열 안 날짜 글(환자별 날짜 줄) 없음 — 주차 칸 from · to 같은 값은 열쇠 뒤
  })

  it('AC-10015.1: 자료가 하나도 없으면 비어 있는 slice(던지지 않음)', () => {
    const slice = collectPeople(blankSources(LAST))
    expect(slice.doctors).toBeNull()
    expect(slice.docs).toBeNull()
    expect(slice.goals.rows).toEqual([])
    expect(slice.single).toBe(false)
  })
})
