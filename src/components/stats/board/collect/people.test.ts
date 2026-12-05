import { describe, expect, it } from 'vitest'
import { onceDoctorsView } from '@/components/stats/onceDoctorsView'
import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { rateSummary, monthTrend } from '@/lib/calendar/counts'
import { occupancy } from '@/lib/calendar/occupancy'
import { rebookRates } from '@/lib/calendar/rebook'
import type { CalCountRow, CalSlotRow } from '@/types/calendar'
import { blankSources } from './index'
import { collectPeople } from './people'
import { PEOPLE_CHARTS, PEOPLE_KEYS, PEOPLE_PERIODS, PEOPLE_TODAY, peopleSources } from '../fixtures/people'

// 원장님·치료사 탭 모으기(spec stats-board REQ-10015, design.md §2): 화면 자료 → 합계 slice. 숫자 · 이름은 모두 fixtures/people.ts의 지어낸 값이다

const LAST = PEOPLE_PERIODS.last

describe('AC-10015.1 원장님 칸은 지금 셈 결과를 그대로 싣는다', () => {
  it('AC-10015.1: 원장님별 환자·매출(50 · 24)은 저장본 bit doctors(고친 doctorStats) 표 그대로', () => {
    const src = peopleSources(LAST)
    const slice = collectPeople(src)
    expect(src.bit?.doctors.kind).toBe('table')
    expect(slice.doctors).toEqual(src.bit!.doctors)
    expect(slice.single).toBe(false)
  })

  it('AC-10015.1: 원장님별 예약·전환(51)은 bit sunapDoctors(sunapRates) 줄 그대로, 묶음을 안 골랐으면 nogroups', () => {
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

  it('AC-10015.1: 시행자별 예약(61) · 다시 예약(62) · 12달(63) · 빈자리(64)는 지금 lib/calendar 셈을 기간에 맞춰 부른 값', () => {
    const src = peopleSources(LAST)
    const calendar = src.calendar!
    const rows = calendar.rows as readonly CalCountRow[]
    const slots = (calendar.slots as { rows: readonly CalSlotRow[] }).rows
    const slice = collectPeople(src)
    if (slice.calendar.state !== 'ready') throw new Error('예약 칸이 없다')
    const inRange = (day: string, from: string, to: string) => day >= from && day <= to
    expect(slice.calendar.rates).toEqual(rateSummary(rows.filter((row) => inRange(row.day, LAST.range.from, LAST.range.to))))
    expect(slice.calendar.prevRates).toEqual(rateSummary(rows.filter((row) => inRange(row.day, LAST.prev!.from, LAST.prev!.to))))
    const end = addDays(LAST.range.to, 14)
    const today = end < PEOPLE_TODAY ? end : PEOPLE_TODAY
    expect(slice.calendar.rebook).toEqual(rebookRates(slots.filter((row) => inRange(row.day, LAST.range.from, end)), today))
    const months = Array.from({ length: 12 }, (_, i) => addMonths(monthOf(LAST.range.to), i - 11))
    expect(slice.calendar.trend.months).toEqual(months)
    for (const line of slice.calendar.trend.rows) {
      expect(line.values).toEqual(monthTrend(rows.filter((row) => (row.staffId ?? '') === line.id), months).map((m) => m.total))
    }
    expect(slice.calendar.trend.rows.map((line) => line.name).slice(0, 2)).toEqual(['치료사 1', '치료사 2'])
    const next = addDays(LAST.range.to, 1)
    expect(slice.calendar.occupancy).toEqual(
      occupancy({ rows: slots, offs: [], settings: calendar.settings!, today: next < PEOPLE_TODAY ? next : PEOPLE_TODAY, staffId: null }),
    )
  })

  it('AC-10015.1: 예약을 읽는 중 · 못 읽음 · 없음은 그 상태만 싣는다', () => {
    const src = peopleSources(LAST)
    expect(collectPeople({ ...src, calendar: { ...src.calendar!, rows: 'reading' } }).calendar).toEqual({ state: 'reading' })
    expect(collectPeople({ ...src, calendar: { ...src.calendar!, rows: 'failed' } }).calendar).toEqual({ state: 'failed' })
    expect(collectPeople({ ...src, calendar: null }).calendar).toEqual({ state: 'none' })
  })
})

describe('AC-10015.2 원장님 한 분', () => {
  it('AC-10015.2: 저장본 원장님 표가 single이면 single', () => {
    const src = peopleSources(LAST)
    expect(collectPeople({ ...src, bit: { ...src.bit!, doctors: { kind: 'single' } } }).single).toBe(true)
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

describe('AC-10015.6 물리치료사 근무 시간(67) · 시행자 매출(65 · 66)', () => {
  it('AC-10015.6: 물리치료 건수는 bit sunap pt_n, 근무 시간은 근무표 물리치료사만(점심 빼고, 하루 휴가 0, 반차 반)', () => {
    const slice = collectPeople(peopleSources(LAST))
    // 11월 평일 21일: 치료사 1 = 하루 480분(점심 1시간 뺌) − 11/10 하루 휴가, 치료사 2 = 하루 540분 − 11/12 오전 반차(270분). 간호사는 뺀다
    expect(slice.pt).toEqual({ count: 410, minutes: 21 * 480 - 480 + 21 * 540 - 270 })
  })

  it('AC-10015.6: 시행자 이름은 예약 설정에서, 지난달 담당 매출은 그 달 저장본에서', () => {
    const src = peopleSources(LAST)
    const slice = collectPeople(src)
    const people = src.totals!.people!
    expect(slice.staff?.map((row) => row.id)).toEqual(people.staff.map((row) => row.staff))
    const s1 = slice.staff!.find((row) => row.id === 's1')!
    expect(s1.name).toBe('치료사 1')
    expect(s1.amount).toBe(people.staff.find((row) => row.staff === 's1')!.amount)
    expect(s1.prevAmount).toBe(src.months['2026-10']!.people!.staff.find((row) => row.staff === 's1')!.amount)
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
    expect(slice.calendar).toEqual({ state: 'none' })
    expect(slice.goals.rows).toEqual([])
    expect(slice.single).toBe(false)
  })
})
