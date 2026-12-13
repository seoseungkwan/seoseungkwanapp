import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { boardPeriod, wantOf } from '@/components/stats/board/periods'
import { snapshotJobs } from '@/components/stats/snapshot/spans'
import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { isStale, lastMonthEnd, ringMonths } from '@/lib/snapshot/keys'
import {
  comparePeriod,
  compareRange,
  compareWant,
  goalMonth,
  isLate,
  isMonthsLate,
  isOldMonth,
  monthText,
  noteWords,
  oldTablesMonth,
  spanDates,
  spanText,
  ytdClosed,
  type AnySpan,
  type Span,
} from './period'

// 의원 비교 '통계 나란히 보기' 기간(spec compare-all design.md §3 · §6-3 · §9). 새 날짜 셈 없이 통계 탭 함수를 부르는지 본다
const TODAY = '2026-12-12'
const month = (value: string): Span => ({ kind: 'month', month: value })
const SIX: readonly Span[] = [month('2026-11'), { kind: 'q7d' }, { kind: 'q30d' }, { kind: 'q90d' }, { kind: 'q12m' }, { kind: 'ytd' }]
/** 달 첫날 · 말일 · 윤달 · 해가 바뀐 뒤 */
const DAYS = ['2026-12-12', '2026-12-01', '2026-12-31', '2027-02-10', '2027-03-01', '2028-03-01', '2026-07-31']
const spansOn = (today: string): Span[] => [month(addMonths(monthOf(today), -1)), ...SIX.slice(1)]

describe('AC-12506.3 비교 기간 = 통계 탭이 저장본으로 그릴 때의 기간', () => {
  it('AC-12506.3: 여섯 기간의 범위 · 앞 기간 · 저장본 열쇠', () => {
    const rows = SIX.map((span) => {
      const { name, range, prev } = comparePeriod(span, TODAY)
      return [name, `${range.from}~${range.to}`, prev === null ? null : `${prev.from}~${prev.to}`, compareWant(span, TODAY)]
    })
    expect(rows).toEqual([
      ['2026년 11월', '2026-11-01~2026-11-30', '2026-10-01~2026-10-31', { kind: 'key', key: 'm11', month: '2026-11' }],
      ['최근 7일', '2026-12-05~2026-12-11', '2026-11-28~2026-12-04', { kind: 'key', key: 'q7d', month: null }],
      ['최근 30일', '2026-11-12~2026-12-11', '2026-10-13~2026-11-11', { kind: 'key', key: 'q30d', month: null }],
      ['최근 90일', '2026-09-13~2026-12-11', '2026-06-15~2026-09-12', { kind: 'key', key: 'q90d', month: null }],
      ['최근 12달', '2026-01-01~2026-11-30', '2025-01-01~2025-11-30', { kind: 'key', key: 'q12m', month: null }],
      ['올해 누적', '2026-01-01~2026-11-30', '2025-01-01~2025-11-30', { kind: 'key', key: 'ytd', month: null }],
    ])
  })

  it('AC-12506.3: 통계 탭 함수의 답 그대로다(저장본으로 그릴 때, 달은 달 열쇠)', () => {
    for (const today of DAYS) {
      for (const span of spansOn(today)) {
        const pick = span.kind === 'month' ? ({ key: `m${span.month}` } as const) : ({ key: span.kind } as const)
        expect(comparePeriod(span, today), `${today} ${span.kind}`).toEqual(boardPeriod(pick, { today, savedAt: today }))
        expect(compareWant(span, today), `${today} ${span.kind}`).toEqual(wantOf(pick, today))
      }
    }
  })

  it('AC-12506.3: 저장본을 만드는 쪽(snapshotJobs)이 센 첫날 · 끝 날 · 앞 기간과 같은 날이다', () => {
    for (const today of DAYS) {
      const jobs = [...snapshotJobs(today, 'day'), ...snapshotJobs(today, 'month')]
      for (const span of spansOn(today)) {
        const want = compareWant(span, today)
        const job = jobs.find((one) => want.kind === 'key' && one.key === want.key)
        const { range, prev } = comparePeriod(span, today)
        expect([range.from, range.to, prev?.from, prev?.to], `${today} ${span.kind}`).toEqual([job?.span.from, job?.span.to, job?.span.prevFrom, job?.span.prevTo])
      }
    }
  })

  it('AC-12506.3: 매출을 세는 끝 날 — 한 달은 말일, 7 · 30 · 90일은 어제, 12달 · 올해 누적은 지난달 말일', () => {
    expect(SIX.map((span) => compareRange(span, TODAY).lastDay)).toEqual(['2026-11-30', '2026-12-11', '2026-12-11', '2026-12-11', '2026-11-30', '2026-11-30'])
  })

  it('AC-12506.3: 매출을 세는 첫날과 끝 날은 날 숫자를 세는 범위와 늘 같다(여섯 기간 · 여러 오늘)', () => {
    for (const today of DAYS) {
      for (const span of spansOn(today)) {
        const { range, lastDay } = compareRange(span, today)
        const period = comparePeriod(span, today)
        expect([range.current.from, lastDay], `${today} ${span.kind}`).toEqual([period.range.from, period.range.to])
        expect(lastDay < today, `${today} ${span.kind}: 오늘은 세지 않는다`).toBe(true)
      }
    }
  })

  it('AC-12506.3: 최근 12달 · 올해 누적은 이번 달 날이 하루도 들지 않는다(오늘이 며칠이든 지난달 말일에서 자른다)', () => {
    for (const today of ['2026-12-01', '2026-12-02', '2026-12-12', '2026-12-31', '2026-03-31']) {
      for (const span of [{ kind: 'q12m' }, { kind: 'ytd' }] as Span[]) {
        const { lastDay } = compareRange(span, today)
        expect(lastDay, `${today} ${span.kind}`).toBe(lastMonthEnd(today))
        expect(comparePeriod(span, today).range.to).toBe(lastDay)
        expect(monthOf(lastDay)).not.toBe(monthOf(today))
        expect(comparePeriod(span, today).partial).toBe(false)
      }
    }
  })

  it('AC-12506.3: 최근 12달은 통계 탭 12달 범위, 올해 누적은 1월 1일 ~ 지난달 말일 월별(저장본 ytd와 같은 부름)이다', () => {
    const year = compareRange({ kind: 'q12m' }, TODAY).range
    expect([year.period, year.bucket, year.current.from]).toEqual(['12m', 'month', '2026-01-01'])
    const ytd = compareRange({ kind: 'ytd' }, TODAY).range
    expect([ytd.period, ytd.bucket, ytd.current.from, ytd.current.to]).toEqual([null, 'month', '2026-01-01', '2026-11-30'])
    expect(ytd).toEqual(snapshotJobs(TODAY, 'month').find((job) => job.key === 'ytd')?.range)
    const one = compareRange(month('2026-09'), TODAY).range
    expect([one.bucket, one.current.from, one.current.to]).toEqual(['day', '2026-09-01', '2026-09-30'])
  })

  it('AC-12506.3: 옛 달도 그 달 1일 ~ 말일이고 저장본 열쇠는 old다', () => {
    const old = month('2024-02')
    expect(comparePeriod(old, TODAY)).toMatchObject({ name: '2024년 2월', range: { from: '2024-02-01', to: '2024-02-29' }, prev: { from: '2024-01-01', to: '2024-01-31' } })
    expect(compareRange(old, TODAY).lastDay).toBe('2024-02-29')
    expect(compareWant(old, TODAY)).toEqual({ kind: 'old' })
  })
})

describe('AC-12508.2 날짜 글 · 1월의 올해 누적', () => {
  it('AC-12508.2: 끝에도 달을 쓰고 줄표 앞뒤를 띈다. 해가 걸치면 해를 다 쓴다', () => {
    expect(spanText({ from: '2026-11-01', to: '2026-11-30' })).toBe('11월 1일 – 11월 30일')
    expect(spanText({ from: '2026-11-12', to: '2026-12-11' })).toBe('11월 12일 – 12월 11일')
    expect(spanText({ from: '2025-12-01', to: '2026-11-30' })).toBe('2025년 12월 1일 – 2026년 11월 30일')
  })

  it('AC-12508.2: 기간마다 아래 줄 날짜 글(오늘 2026-12-12) — 최근 12달 · 올해 누적은 첫 날짜에 해를 붙인다', () => {
    expect(SIX.map((span) => spanDates(span, TODAY))).toEqual([
      '11월 1일 – 11월 30일',
      '12월 5일 – 12월 11일',
      '11월 12일 – 12월 11일',
      '9월 13일 – 12월 11일',
      '2026년 1월 1일 – 11월 30일',
      '2026년 1월 1일 – 11월 30일',
    ])
  })

  it('AC-12508.2: 해가 바뀐 뒤(2027-03-05)에는 최근 12달이 해를 걸치고, 2월의 올해 누적도 해를 붙인다', () => {
    expect(spanDates({ kind: 'q12m' }, '2027-03-05')).toBe('2026년 4월 1일 – 2027년 2월 28일')
    expect(spanDates({ kind: 'q30d' }, '2027-01-10')).toBe('2026년 12월 11일 – 2027년 1월 9일')
    expect(spanDates({ kind: 'ytd' }, '2027-02-10')).toBe('2027년 1월 1일 – 1월 31일')
    expect(spanDates(month('2025-02'), '2027-02-10')).toBe('2월 1일 – 2월 28일')
  })

  it('AC-12508.2: 오늘이 1월이면 올해 누적은 막힌다(다른 달은 열려 있음). 그때 불러도 던지지 않는다', () => {
    expect(ytdClosed('2027-01-01')).toBe(true)
    expect(ytdClosed('2027-01-31')).toBe(true)
    expect(ytdClosed('2027-02-01')).toBe(false)
    expect(ytdClosed(TODAY)).toBe(false)
    expect(compareWant({ kind: 'ytd' }, '2027-01-15')).toEqual({ kind: 'custom' })
    expect(() => compareRange({ kind: 'ytd' }, '2027-01-01')).not.toThrow()
  })

  it('AC-12508.2: 달 이름 글', () => {
    expect(monthText('2026-11')).toBe('2026년 11월')
    expect(monthText('2026-03')).toBe('2026년 3월')
  })
})

describe('AC-12508.3 옛 달 판정', () => {
  it('AC-12508.3: 이번 달 −11보다 앞 달만 옛 달이다(오늘 2026-12-12면 2025-12부터 앞)', () => {
    expect(['2026-11', '2026-02', '2026-01', '2025-12', '2024-06'].map((value) => isOldMonth(month(value), TODAY))).toEqual([false, false, false, true, true])
    expect(isOldMonth(month('2026-02'), '2027-01-01')).toBe(false)
    expect(isOldMonth(month('2026-01'), '2027-01-01')).toBe(true)
  })

  it('AC-12508.3: 달이 아닌 기간은 옛 달이 아니고, 답은 저장본 열쇠의 old와 늘 같다', () => {
    expect(SIX.slice(1).map((span) => isOldMonth(span, TODAY))).toEqual([false, false, false, false, false])
    for (const today of DAYS) {
      for (let back = 1; back <= 30; back += 1) {
        const span = month(addMonths(monthOf(today), -back))
        expect(isOldMonth(span, today), `${today} −${back}`).toBe(compareWant(span, today).kind === 'old')
      }
    }
  })
})

describe('AC-12510.8 늦은 저장본', () => {
  it('AC-12510.8: 최근 7 · 30 · 90일은 끝 날이 어제보다 이르면, 지난달 · 12달 · 올해 누적은 지난달 말일보다 이르면 늦다', () => {
    const due = ['2026-11-30', '2026-12-11', '2026-12-11', '2026-12-11', '2026-11-30', '2026-11-30']
    SIX.forEach((span, i) => {
      expect(isLate(due[i]!, span, TODAY), `${span.kind} 끝 날까지 참`).toBe(false)
      expect(isLate(addDays(due[i]!, -1), span, TODAY), `${span.kind} 하루 모자람`).toBe(true)
      expect(isLate(addDays(due[i]!, 1), span, TODAY), `${span.kind} 더 뒤까지`).toBe(false)
    })
    expect(isLate('2026-12-08', { kind: 'q30d' }, TODAY)).toBe(true)
  })

  it('AC-12510.8: 여섯 기간 모두 통계 탭의 오래됨(isStale)과 같은 답이다(오늘 · 끝 날을 하루씩 옮겨 가며)', () => {
    for (const today of DAYS) {
      for (const span of spansOn(today)) {
        const want = compareWant(span, today)
        if (want.kind !== 'key') throw new Error(`${today} ${span.kind}`)
        for (let back = 0; back <= 75; back += 1) {
          const asOf = addDays(today, -back)
          expect(isLate(asOf, span, today), `${today} ${span.kind} ${asOf}`).toBe(isStale(want.key, 'bit', asOf, today))
        }
      }
    }
  })

  it('AC-12510.8: 지난달보다 앞 달은 그 달 말일까지 찼으면 늦지 않다(isStale은 오래됐다고 한다 — 여기만 다름)', () => {
    const september = month('2026-09')
    expect(isLate('2026-09-30', september, TODAY)).toBe(false)
    expect(isLate('2026-10-31', september, TODAY)).toBe(false)
    expect(isLate('2026-09-29', september, TODAY)).toBe(true)
    expect(isStale('m09', 'bit', '2026-09-30', TODAY)).toBe(true)
    for (const value of ringMonths(TODAY).slice(0, -2)) expect(isLate(monthRange(value).to, month(value), TODAY), value).toBe(false)
  })

  it('AC-12510.8: 저장본이 없으면(null) 늦음이 아니다 — 그 칸은 저장 안 됨이지 흐린 칸이 아니다', () => {
    for (const span of SIX) expect(isLate(null, span, TODAY)).toBe(false)
    expect(isMonthsLate(null, TODAY)).toBe(false)
  })

  it('AC-12510.8: 달 조각은 말일까지 찬 가장 새 달이 지난달이 아니면 늦다', () => {
    expect(isMonthsLate('2026-11-30', TODAY)).toBe(false)
    expect(isMonthsLate('2026-10-31', TODAY)).toBe(true)
    expect(isMonthsLate('2026-11-30', '2027-01-01')).toBe(true)
    expect(isMonthsLate('2026-12-31', '2027-01-01')).toBe(false)
  })
})

describe('AC-12516.2 옛 세 표의 달', () => {
  it('AC-12516.2: 한 달이면 그 달, 달이 아닌 기간이면 지난달이고 달 안내를 붙인다(fixed)', () => {
    expect(oldTablesMonth(month('2026-03'), TODAY)).toEqual({ month: '2026-03', fixed: false })
    expect(oldTablesMonth(month('2024-03'), TODAY)).toEqual({ month: '2024-03', fixed: false })
    for (const span of SIX.slice(1)) expect(oldTablesMonth(span, TODAY), span.kind).toEqual({ month: '2026-11', fixed: true })
    expect(oldTablesMonth({ kind: 'q7d' }, '2027-01-05')).toEqual({ month: '2026-12', fixed: true })
  })
})

describe('AC-12518.1 카드 작은 글에 넣는 달 이름', () => {
  it('AC-12518.1: 지난달 · 지지난달은 오늘 기준이고, 목표 달은 한 달을 볼 때만 그 달이다', () => {
    expect(noteWords(month('2026-09'), TODAY)).toEqual({ last: '11월', before: '10월', goal: '9월', prevName: '앞 달' })
    expect(noteWords({ kind: 'q30d' }, '2027-01-05')).toEqual({ last: '12월', before: '11월', goal: '이번 달', prevName: '지난 30일' })
    // 날 기간이 딱 끝난 한 달이면 목표도 그 달이다(카드 모으기가 그 달 결과를 낸다)
    expect(noteWords({ kind: 'q30d' }, '2026-12-01').goal).toBe('11월')
    expect(noteWords({ kind: 'ytd' }, '2027-02-10').goal).toBe('1월')
    expect(noteWords({ kind: 'ytd' }, TODAY).goal).toBe('이번 달')
  })

  it('AC-12518.1: 앞 기간 이름은 시안 글자 그대로다', () => {
    const html = readFileSync(fileURLToPath(new URL('../../../../../docs/mockups/compare-all/index.html', import.meta.url)), 'utf8')
    const names = SIX.map((span) => noteWords(span, TODAY).prevName)
    expect(names).toEqual(['앞 달', '지난 7일', '지난 30일', '지난 90일', '작년 같은 때', '작년 같은 때'])
    for (const name of names) expect(html).toContain(`prev: '${name}'`)
  })
})

describe('AC-13502.1 직접 적은 날짜(MediAi 통계 묻기만 쓴다)', () => {
  const range = (from: string, to: string): AnySpan => ({ kind: 'range', from, to })
  const RANGES = [range('2026-12-11', '2026-12-11'), range('2026-11-30', '2026-12-06'), range('2025-10-01', '2025-10-31'), range('2025-01-01', '2025-12-31')]

  it('AC-13502.1: 통계 탭 직접 고르기와 같은 기간이고, 그 날짜의 저장본은 없다', () => {
    for (const span of RANGES) {
      if (span.kind !== 'range') continue
      const pick = { key: 'custom', from: span.from, to: span.to } as const
      expect(comparePeriod(span, TODAY), span.from).toEqual(boardPeriod(pick, { today: TODAY, savedAt: TODAY }))
      expect(comparePeriod(span, TODAY).range, span.from).toEqual({ from: span.from, to: span.to })
      expect(compareWant(span, TODAY), span.from).toEqual({ kind: 'custom' })
    }
  })

  it('AC-13502.1: 매출을 세는 범위도 적은 날짜 그대로이고 작년 같은 날이 있다', () => {
    const { range: sales, lastDay } = compareRange(range('2026-11-30', '2026-12-06'), TODAY)
    expect(sales.current).toMatchObject({ from: '2026-11-30', to: '2026-12-06' })
    expect(sales.previous).toMatchObject({ from: '2026-11-23', to: '2026-11-29' })
    expect(sales.lastYear).toMatchObject({ from: '2025-11-30', to: '2025-12-06' })
    expect(sales.grain).toBe('day')
    expect(lastDay).toBe('2026-12-06')
  })

  it('AC-13502.1: 옛 달이 아니고, 목표 달은 딱 끝난 한 달일 때만 그 달이다', () => {
    for (const span of RANGES) expect(isOldMonth(span, TODAY)).toBe(false)
    expect(goalMonth(range('2025-10-01', '2025-10-31'), TODAY)).toBe('2025-10')
    expect(goalMonth(range('2026-11-30', '2026-12-06'), TODAY)).toBe('2026-12')
    expect(noteWords(range('2026-11-30', '2026-12-06'), TODAY)).toEqual({ last: '11월', before: '10월', goal: '이번 달', prevName: '바로 전 7일' })
    expect(spanDates(range('2026-11-30', '2026-12-06'), TODAY)).toBe('11월 30일 – 12월 6일')
  })
})
