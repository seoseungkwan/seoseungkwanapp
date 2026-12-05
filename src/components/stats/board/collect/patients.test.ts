import { describe, expect, it } from 'vitest'
import { sumClosed } from '@/components/stats/sections/SunapSection'
import { statsRange, summaryCells, visitMix } from '@/components/stats/view'
import { liteMix, patientBuckets } from '@/lib/analytics/board/patients'
import { blankSources } from './index'
import { collectPatients } from './patients'
import { PT_AD_COSTS, PT_CLOSED, PT_DAYS, PT_PEOPLE, PT_TODAY, ptPeriod, ptSources } from '../fixtures/patients'

// 환자 탭 모으기(spec stats-board REQ-10012 · design.md §2). 화면 자료 → 합계 조각(slice). 시험 자료는 모두 지어낸 값이다(fixtures/patients.ts)

const Q30 = ptPeriod('q30d')
const range30 = statsRange(PT_TODAY, '30d')

// slice 안 어디에도 차트번호 모양 글 · 배열 안 'YYYY-MM-DD' 글이 없는지
function leaks(value: unknown, inArray = false): string[] {
  if (typeof value === 'string') return /^\d{5,}$/.test(value) || (inArray && /^\d{4}-\d{2}-\d{2}$/.test(value)) ? [value] : []
  if (Array.isArray(value)) return value.flatMap((item) => leaks(item, true))
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => [...(/^\d{5,}$/.test(key) ? [key] : []), ...leaks(item)])
  return []
}

describe('AC-10012.1 환자 탭 모으기: 저장된 숫자는 지금 셈과 같다', () => {
  const slice = collectPatients(ptSources(Q30))

  it('AC-10012.1: 날 숫자 합(신환 · 90일초진 · 내원)은 PeriodSummary · 내원 구성과 같다', () => {
    const input = { days: PT_DAYS, covered: [], range: range30 }
    const cells = summaryCells(input)
    expect(slice.days?.now.newPatients).toBe(cells.find((cell) => cell.key === 'new')?.value)
    expect(slice.days?.now.first90).toBe(cells.find((cell) => cell.key === 'first90')?.value)
    expect(slice.days?.now.returning).toBe(cells.find((cell) => cell.key === 'returning')?.value)
    expect(slice.days?.now.visits).toBe(visitMix(input)?.total)
  })

  it('AC-10012.1: 지난 기간 합 · 일별 칸(칸 이름 · [신환, 90일초진, 재진])', () => {
    const before = PT_DAYS.filter((row) => row.day >= '2026-10-06' && row.day <= '2026-11-04')
    expect(slice.days?.prev?.newPatients).toBe(before.reduce((n, row) => n + row.totals.newPatients, 0))
    expect(slice.days?.yoy).toBeNull()
    const buckets = patientBuckets(Q30.range)
    expect(slice.days?.bucket).toBe('day')
    expect(slice.days?.labels).toEqual(buckets.labels)
    const at = buckets.indexOf('2026-11-05')
    const row = PT_DAYS.find((one) => one.day === '2026-11-05')
    expect(slice.days?.series[at]).toEqual([row?.totals.newPatients, row?.totals.first90, row?.totals.returning])
  })

  it('AC-10012.1: 날 줄에 90일초진이 없는 날이 있으면 90일초진은 null이고 재진에 더한다', () => {
    const cut = PT_DAYS.find((row) => row.day >= '2026-11-10')?.day
    const days = PT_DAYS.map((row) => (row.day === cut ? { ...row, totals: { ...row.totals, first90: undefined } } : row))
    const got = collectPatients({ ...ptSources(Q30), days })
    const cells = summaryCells({ days, covered: [], range: range30 })
    expect(got.days?.now.first90).toBeNull()
    expect(got.days?.now.returning).toBe(cells.find((cell) => cell.key === 'returning')?.value)
    expect(got.days?.series.every(([, f90]) => f90 === null)).toBe(true)
  })

  it('AC-10012.1: 신환 1명당 매출은 비트 칸 period(patientValue) 그대로 · 달 값은 wide.values', () => {
    const src = ptSources(Q30)
    expect(slice.value).toEqual({ n: src.bit?.period?.n, average: src.bit?.period?.average, times: src.bit?.period?.times })
    expect(slice.valueMonths).toEqual((src.wide?.values ?? []).map((one) => ({ month: one.month, n: one.n, average: one.average })))
  })

  it('AC-10012.1: 신환 예약률은 보는 기간 안 마감한 날의 sumClosed 합이다', () => {
    const inRange = PT_CLOSED.filter((one) => one.day >= Q30.range.from && one.day <= Q30.range.to)
    const sums = sumClosed(inRange)
    expect(slice.rsv).toEqual({ days: sums.days, late: sums.late, first: sums.first, rsvFirst: sums.rsvFirst })
    const prev = sumClosed(PT_CLOSED.filter((one) => one.day >= '2026-10-06' && one.day <= '2026-11-04'))
    expect(slice.rsvPrev).toEqual({ days: prev.days, late: prev.late, first: prev.first, rsvFirst: prev.rsvFirst })
    const reading = collectPatients({ ...ptSources(Q30), sunap: { closed: 'reading', groups: 'chosen', onReread: () => {} } })
    expect(reading.rsv).toBe('reading')
    expect(collectPatients({ ...ptSources(Q30), sunap: null }).rsv).toBeNull()
  })

  it('AC-10012.1: 처방별 신환·재진은 저장된 split 줄(code: 앞말) · 환자층은 비트 칸 mix를 liteMix로', () => {
    const src = ptSources(Q30)
    expect(slice.split).toEqual((src.split?.lines ?? []).map((line) => [`code:${line.code}`, line.label, line.newPatients, line.total]))
    expect(slice.mix).toEqual({ all: liteMix(src.bit!.mix.all), new: liteMix(src.bit!.mix.new) })
    expect(slice.mix?.all.people).toBe(src.bit?.mix.all.total.people)
  })

  it('AC-10012.1: Worker 합계(환자 탭)는 그대로 싣는다', () => {
    const src = ptSources(Q30)
    expect(slice.totals).toEqual(src.totals?.patients)
  })
})

describe('AC-10012.3 27 광고비 대비 신환: 최근 6달', () => {
  it('AC-10012.3: 오늘이 든 달까지 6달 · 달마다 광고비(없으면 null)와 그 달 신환(날 숫자 합)', () => {
    const slice = collectPatients(ptSources(Q30))
    expect(slice.ad.map((one) => one.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
    expect(slice.ad.map((one) => one.amount)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((month) => PT_AD_COSTS.find((one) => one.month === month)?.amount ?? null))
    const nov = PT_DAYS.filter((row) => row.day.startsWith('2026-11')).reduce((n, row) => n + row.totals.newPatients, 0)
    expect(slice.ad[4]).toEqual({ month: '2026-11', amount: 1_500_000, newPatients: nov, partial: false })
    expect(slice.ad[0]?.newPatients).toBeNull() // 7월은 날 숫자가 없다
    expect(slice.ad[5]?.partial).toBe(true)
  })
})

describe('AC-10004.6 자료가 없으면 빈 조각', () => {
  it('AC-10004.6: 빈 화면 자료면 모두 null · 빈 목록이고 던지지 않는다', () => {
    const slice = collectPatients(blankSources(Q30))
    expect(slice).toMatchObject({ days: null, mix: null, value: null, valueMonths: [], rsv: null, rsvPrev: null, split: null, totals: null })
    expect(slice.ad).toHaveLength(6)
    expect(slice.ad.every((one) => one.amount === null)).toBe(true)
  })
})

describe('AC-10026.3 비트 칸 mix가 빠지거나 모양이 틀려도 던지지 않는다', () => {
  it('AC-10026.3: bit에 mix가 없거나 전체 · 신환 칸이 빠지면 환자층(mix)만 null이고 다른 칸은 그대로다', () => {
    const src = ptSources(Q30)
    const whole = collectPatients(src)
    for (const mix of [undefined, {}, { all: src.bit!.mix.all }, { all: {}, new: {} }]) {
      const bit = { ...src.bit!, mix } as unknown as NonNullable<typeof src.bit>
      let got: ReturnType<typeof collectPatients> | undefined
      expect(() => (got = collectPatients({ ...src, bit })), JSON.stringify(mix)).not.toThrow()
      expect(got!.mix).toBeNull()
      expect({ ...got!, mix: whole.mix }).toEqual(whole)
    }
  })
})

describe('AC-10007.2 slice에는 환자 자료가 없다', () => {
  it('AC-10007.2: 차트번호 · 생년월일 · 주소 글 · 날짜 줄 목록이 없다', () => {
    for (const key of ['q30d', 'm11', 'q12m'] as const) {
      const slice = collectPatients(ptSources(ptPeriod(key)))
      expect(leaks(slice), key).toEqual([])
      const text = JSON.stringify(slice)
      for (const one of PT_PEOPLE) {
        if (one.birth !== null) expect(text).not.toContain(one.birth)
        if (one.area !== null) expect(text).not.toContain(one.area)
      }
    }
  })
})
