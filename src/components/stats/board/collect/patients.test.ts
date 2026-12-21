import { describe, expect, it } from 'vitest'
import { sumClosed } from '@/components/stats/sections/SunapSection'
import { statsRange, summaryCells, visitMix } from '@/components/stats/view'
import { liteMix, patientBuckets } from '@/lib/analytics/board/patients'
import type { MixRow, PatientMix, PeriodValue } from '@/types/stats'
import type { BoardPeriod } from '@/types/statsBoard'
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
    const period = src.bit!.period!
    expect(slice.value).toEqual({ n: period.n, average: period.average, times: period.times, perVisit: period.perVisit, lines: period.lines })
    expect(slice.valueMonths).toEqual((src.wide?.values ?? []).map((one) => ({ month: one.month, n: one.n, average: one.average })))
  })

  it('AC-10012.1: 신환 예약률은 보는 기간 안 마감한 날의 sumClosed 합이다', () => {
    const inRange = PT_CLOSED.filter((one) => one.day >= Q30.range.from && one.day <= Q30.range.to)
    const sums = sumClosed(inRange)
    expect(slice.rsv).toMatchObject({ days: sums.days, late: sums.late, first: sums.first, rsvFirst: sums.rsvFirst, d90: sums.d90, rsvD90: sums.rsvD90 })
    const prev = sumClosed(PT_CLOSED.filter((one) => one.day >= '2026-10-06' && one.day <= '2026-11-04'))
    expect(slice.rsvPrev).toMatchObject({ days: prev.days, late: prev.late, first: prev.first, rsvFirst: prev.rsvFirst, d90: prev.d90, rsvD90: prev.rsvD90 })
    const reading = collectPatients({ ...ptSources(Q30), sunap: { closed: 'reading', groups: 'chosen', onReread: () => {} } })
    expect(reading.rsv).toBe('reading')
    expect(collectPatients({ ...ptSources(Q30), sunap: null }).rsv).toBeNull()
  })

  it('AC-10012.1: 처방별 신환·재진은 저장된 split 줄(code: 앞말) · 환자층은 비트 칸 mix를 liteMix로', () => {
    const src = ptSources(Q30)
    expect(slice.split).toEqual((src.split?.lines ?? []).map((line) => [`code:${line.code}`, line.label, line.newPatients, line.total]))
    expect(slice.mix?.all).toEqual(liteMix(src.bit!.mix.all))
    expect(slice.mix?.new).toEqual(liteMix(src.bit!.mix.new))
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

// ── stats-restore TASK-3: 23 90일초진 · 6 받은 치료별 · 21 구·시/동(시험 자료는 모두 지어낸 값이다) ──

const M11: BoardPeriod = { ...ptPeriod('m11'), key: 'm2026-11' }
const inQ30 = (day: string) => day >= Q30.range.from && day <= Q30.range.to

describe('AC-17706.1 23 마감한 날 90일초진 · 마감 안 한 날', () => {
  it('AC-17706.1: rsv는 마감한 날 90일초진 · 예약 잡은 90일초진(sumClosed와 같은 합)과 진료한 날 가운데 마감 안 한 날 수를 싣는다', () => {
    const slice = collectPatients(ptSources(Q30))
    const sums = sumClosed(PT_CLOSED.filter((one) => inQ30(one.day)))
    const worked = PT_DAYS.filter((row) => inQ30(row.day) && row.totals.patients > 0).map((row) => row.day)
    const notClosed = worked.filter((day) => !sums.dates.has(day)).length
    expect(sums.d90).toBe(2)
    expect(notClosed).toBeGreaterThan(0)
    expect(slice.rsv).toEqual({ days: sums.days, late: sums.late, first: sums.first, rsvFirst: sums.rsvFirst, d90: sums.d90, rsvD90: sums.rsvD90, notClosed })
  })

  it('AC-17706.1: 환자가 0명인 날은 진료한 날이 아니고, 날 숫자가 없으면 마감 안 한 날은 0일이다', () => {
    const notClosedOf = (got: ReturnType<typeof collectPatients>) => (got.rsv !== null && typeof got.rsv === 'object' ? got.rsv.notClosed : null)
    const base = notClosedOf(collectPatients(ptSources(Q30)))
    const quiet = PT_DAYS.find((row) => inQ30(row.day) && !PT_CLOSED.some((one) => one.day === row.day))!.day
    const days = PT_DAYS.map((row) => (row.day === quiet ? { ...row, totals: { ...row.totals, patients: 0 } } : row))
    expect(notClosedOf(collectPatients({ ...ptSources(Q30), days }))).toBe((base ?? 0) - 1)
    expect(notClosedOf(collectPatients({ ...ptSources(Q30), days: null }))).toBe(0)
  })
})

describe('AC-17709.1 · AC-17709.3 6 받은 치료별 줄', () => {
  it('AC-17709.3: 옛 저장본 period에 받은 치료별 줄 · 한 번 올 때 평균이 없으면 둘 다 null이고 던지지 않는다', () => {
    const src = ptSources(Q30)
    const { n, average, times } = src.bit!.period!
    const old = { from: Q30.range.from, to: Q30.range.to, n, average, times } as unknown as PeriodValue
    const got = collectPatients({ ...src, bit: { ...src.bit!, period: old } })
    expect(got.value).toEqual({ n, average, times, perVisit: null, lines: null })
  })
})

const row = (label: string, people: number, visits: number, previous: number | null, kind: MixRow['kind'] = 'row'): MixRow => ({ label, people, visits, share: 0, kind, previous })

describe('AC-17710.1 21 동네 구·시 / 동 줄', () => {
  it('AC-17710.1: mix.towns = 전체 · 신환마다 구·시 · 동 줄(저장본이 이미 접은 목록은 그대로)', () => {
    const src = ptSources(M11)
    const { towns } = collectPatients(src).mix!
    const bit = src.bit!.mix
    expect(towns?.all.city).toEqual(bit.all.city)
    expect(towns?.all.town).toEqual(bit.all.town)
    expect(towns?.new.city).toEqual(bit.new.city)
    expect(towns?.new.town).toEqual(bit.new.town)
    expect(towns?.new.town.map((one) => one.label)).toEqual(['그 밖 3곳', '주소 없음'])
  })

  it('AC-17710.1: 안 접힌 목록도 5명 미만 보통 줄을 그 밖 N곳 한 줄로 접고(명 · 건을 더함) 사람 없는 줄은 뺀다 · 차트번호 모양 이름은 알 수 없음', () => {
    const src = ptSources(M11)
    const town = [
      row('가람동', 214, 498, 191),
      row('새솔동', 4, 9, 2),
      row('123456', 6, 7, 6),
      row('그 밖 12곳', 27, 40, null, 'rest'),
      row('한빛동', 3, 3, 1),
      row('동 없는 주소', 5, 6, null, 'noTown'),
      row('주소 없음', 0, 2, null, 'none'),
    ]
    const mixAll: PatientMix = { ...src.bit!.mix.all, total: { people: 1284, visits: 3000 }, town }
    const got = collectPatients({ ...src, bit: { ...src.bit!, mix: { all: mixAll, new: src.bit!.mix.new } } })
    expect(got.mix?.towns?.all.town).toEqual([
      row('가람동', 214, 498, 191),
      row('알 수 없음', 6, 7, 6),
      { label: '그 밖 14곳', people: 34, visits: 52, share: 34 / 1284, kind: 'rest', previous: null },
      row('동 없는 주소', 5, 6, null, 'noTown'),
    ])
  })

  it('AC-17710.3: 비트 칸 환자층에 구·시 목록이 없으면(옛 저장본) towns만 null이다', () => {
    const src = ptSources(M11)
    const noCity: Partial<PatientMix> = { ...src.bit!.mix.all }
    delete noCity.city
    const bit = { ...src.bit!, mix: { all: noCity, new: src.bit!.mix.new } } as unknown as NonNullable<typeof src.bit>
    const got = collectPatients({ ...src, bit })
    expect(got.mix?.towns).toBeNull()
    expect(got.mix?.all).toEqual(liteMix(src.bit!.mix.all))
  })
})

describe('AC-17710.2 21 증감을 보일지(바로 앞 기간과 견줬을 때만)', () => {
  const src = ptSources(M11)
  const at = (period: BoardPeriod, bit = src.bit) => collectPatients({ ...src, period, bit }).mix?.compared

  it('AC-17710.2: 견줄 기간도 세었고 비교 기간이 바로 앞 기간이면(여러 날 빠른 기간 · 한 달 보기 바로 앞 달) 참', () => {
    expect(collectPatients(ptSources(Q30)).mix?.compared).toBe(true)
    expect(at(M11)).toBe(true)
    expect(at({ ...M11, key: 'custom', span: 'month', range: { from: '2026-12-01', to: '2026-12-04' }, prev: { from: '2026-11-01', to: '2026-11-04' }, prevName: '11월' })).toBe(true)
    expect(at({ ...M11, span: 'month' })).toBe(true)
  })

  it('AC-17710.2: 비교 기간이 바로 앞이 아니거나(작년 · 다른 달 · 하루 · 한 주 · 직접 고르기 · 비교 없음) 견주지 않았으면 거짓', () => {
    expect(at({ ...M11, prev: M11.yoy, prevName: '작년 같은 때', vs: 'year' })).toBe(false)
    expect(at({ ...M11, span: 'month', prev: { from: '2026-09-01', to: '2026-09-30' }, prevName: '9월' })).toBe(false)
    expect(at({ ...M11, key: 'custom', span: 'month', range: { from: '2026-12-01', to: '2026-12-04' }, prev: { from: '2026-10-01', to: '2026-10-04' }, prevName: '10월' })).toBe(false)
    expect(at({ ...M11, key: 'custom', span: 'week', range: { from: '2026-11-23', to: '2026-11-29' }, prev: { from: '2026-11-16', to: '2026-11-22' }, prevName: '11/16 주' })).toBe(false)
    expect(at({ ...M11, key: 'custom', span: 'day', range: { from: '2026-11-30', to: '2026-11-30' }, prev: { from: '2026-11-29', to: '2026-11-29' }, prevName: '11/29' })).toBe(false)
    expect(at({ ...M11, key: 'custom' })).toBe(false)
    expect(at({ ...M11, prev: null })).toBe(false)
    const mix = src.bit!.mix
    expect(at(M11, { ...src.bit!, mix: { all: { ...mix.all, compared: false }, new: { ...mix.new, compared: false } } })).toBe(false)
  })
})
