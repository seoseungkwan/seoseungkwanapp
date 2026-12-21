import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { comparePlan, stepsOf, type ReadStep } from '@/components/admin/compare/stats/plan'
import { compareReady } from '@/components/admin/compare/stats/source'
import { cardOf, partsOf, serve, tabBoard, testClinic, TEST_TODAY } from '@/components/admin/compare/stats/testParts'
import type { ClinicProfileView } from '@/components/clinic/useClinicProfile'
import { rangeOf } from '@/components/stats/view'
import { addDays } from '@/lib/analytics/dates'
import type { BoardTotals } from '@/lib/analytics/board'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import type { DayPayload } from '@/types/payload'
import type { SavedRevenueDay } from '@/types/revenue'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { PayItem, PayLine } from '@/types/staff'
import { blankSources, collectAll } from './collect'
import { boardPeriod } from './periods'
import * as pure from './sources'
import * as hook from './useBoardSources'

// 통계 탭 자료 모으기 순수 함수(spec compare-all TASK-2, design.md §2): useBoardSources.ts에 있던 순수 함수를 React · Supabase 없는 파일로 꺼냈다.
// 통계 탭 훅과 의원 비교가 같은 함수를 함께 쓴다. 셈은 그대로라 자세한 시험은 useBoardSources.test.ts(고치지 않음)가 하고,
// 여기서는 새 파일만으로 돌아가는지 · 훅 파일이 같은 함수를 다시 내보내는지 · 부름 글자가 없는지를 본다. 이름 · 숫자는 모두 지어낸 값이다

vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => {
    throw new Error('순수 함수는 서버를 부르지 않는다')
  },
}))

const FILE = 'src/components/stats/board/sources.ts'
const TODAY = '2026-12-05'
const PERIOD = boardPeriod({ key: 'q30d' }, { today: TODAY, savedAt: null })
const RANGE = rangeOf(TODAY, '30d', false)

const totalsOf = (): BoardTotals => ({ v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null })
const day = (ymd: string, patients: number): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial: false,
  totals: { patients, newPatients: 1, returning: patients - 1, unknown: 0 },
  rx: [],
  groups: [],
  revisit: { cohort: 1, within7: 0, within14: 0 },
})
const sale = (date: string, total: number): SavedRevenueDay => ({
  date,
  visits: 1,
  newPatients: 0,
  returnVisits: 1,
  total,
  insurer: null,
  noncovered: null,
  copay: null,
  otherTotal: null,
  cash: null,
  card: null,
  transfer: null,
  receivableIn: null,
  unconfirmed: false,
  splitUnconfirmed: false,
  dayCodes: false,
})

const parts = (over: Partial<pure.BoardSourceParts> = {}): pure.BoardSourceParts => ({
  period: PERIOD,
  hospitalName: '가짜의원',
  profile: { state: 'ready', profile: { ...defaultProfile(), emr: 'bit' }, saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined } as ClinicProfileView,
  days: [day('2026-11-10', 9)],
  wide: { state: 'ready', days: [day('2026-10-01', 5), day('2026-11-10', 6)], retry: () => undefined },
  revenue: { state: 'ready', days: [sale('2026-11-10', 1000)], codes: [], monthCodes: [], noDayCodes: false },
  range: RANGE,
  lastDay: '2026-12-04',
  groups: { state: 'ready', groups: [], suggested: false, saving: false, saveFailed: false, reread: () => undefined, save: async () => true, forLoad: async () => [] },
  sunap: null,
  calendar: null,
  goals: null,
  bit: null,
  checks: null,
  split: null,
  lines: null,
  report: null,
  totals: null,
  months: {},
  helperVersion: null,
  ...over,
})
const EXTRAS: pure.BoardExtras = { server: { adCosts: [], doctorGoals: [], groupGoals: [], peers: null }, staff: null, schedule: null, inventory: null }

describe('AC-12506.4: 순수 함수를 새 파일로 옮김 — 통계 탭 훅 파일은 같은 함수를 다시 내보낸다', () => {
  it('AC-12506.4: 훅 파일의 boardSources · reportSources · withYtd · savedExports · exportSources는 새 파일의 그 함수 자체다', () => {
    expect(hook.boardSources).toBe(pure.boardSources)
    expect(hook.reportSources).toBe(pure.reportSources)
    expect(hook.withYtd).toBe(pure.withYtd)
    expect(hook.savedExports).toBe(pure.savedExports)
    expect(hook.exportSources).toBe(pure.exportSources)
  })

  it('AC-12506.4: 서버를 부르는 boardWithAppts · readExportSources와 훅은 훅 파일에만 있다', () => {
    for (const name of ['boardWithAppts', 'readExportSources', 'useBoardSources'] as const) {
      expect(typeof hook[name], name).toBe('function')
      expect(Object.keys(pure), name).not.toContain(name)
    }
  })

  it('AC-12506.4: 새 파일은 React · Supabase · 저장소를 값으로 부르지 않는다(타입만 됨)', () => {
    const text = readFileSync(join(process.cwd(), FILE), 'utf8')
    const imports = [...text.matchAll(/^(import|export)\s+(type\s+)?[^'"]*?from\s+'([^']+)'/gm)].map((found) => ({ type: found[2] !== undefined, from: found[3]! }))
    expect(imports.length).toBeGreaterThan(0)
    const values = imports.filter((one) => !one.type).map((one) => one.from)
    expect(values.filter((from) => /^react|supabase|lib\/storage|\/use[A-Z]|statsClient|lib\/auth/.test(from))).toEqual([])
    expect(imports.map((one) => one.from).filter((from) => /^react|supabase/.test(from))).toEqual([])
    expect(text).not.toContain("'use client'")
    expect(text).not.toMatch(/import\(|import\s+'|\bfetch\(|\buse(State|Effect|Memo|Ref|Callback)\b|supabaseBrowser\(/)
  })
})

describe('AC-12517.1: 새 파일만으로 통계 탭과 같은 자료를 모은다(모으기 쪽)', () => {
  it('AC-12517.1: boardSources — 같은 날은 보는 기간 값, 매출은 다 읽었을 때만, 읽지 못한 것은 null', () => {
    const src = pure.boardSources(parts(), EXTRAS)
    expect(src.days?.map((row) => [row.day, row.totals.patients])).toEqual([
      ['2026-10-01', 5],
      ['2026-11-10', 9],
    ])
    expect(src.revenue).toEqual({ range: RANGE, lastDay: '2026-12-04', days: [sale('2026-11-10', 1000)], codes: [], monthCodes: [], groups: [], noDayCodes: false })
    expect(src.clinic).toEqual({ name: '가짜의원', emr: 'bit', hours: defaultProfile().hours, closedDates: [] })
    expect(src.helper).toEqual({ version: null, board: false })
    expect([src.bit, src.wide, src.split, src.totals, src.uis]).toEqual([null, null, null, null, null])
    expect(pure.boardSources(parts({ revenue: null }), EXTRAS).revenue).toBeNull()
  })

  it('AC-12517.1: spanOf — 견줄 기간 첫날 ~ 기간 끝, 견줄 기간이 없으면 기간 그대로', () => {
    expect(pure.spanOf(PERIOD)).toEqual({ from: PERIOD.prev!.from, to: PERIOD.range.to })
    expect(pure.spanOf({ ...PERIOD, prev: null })).toEqual(PERIOD.range)
  })

  it('AC-12517.1: ytdSpan · ytdOf · withYtd — 작년 1월 1일 ~ 어제를 읽어 올해 · 작년 같은 때 합을 요약 자료에만 얹는다', () => {
    expect(pure.ytdSpan(TODAY)).toEqual({ from: '2025-01-01', to: '2026-12-04' })
    // 1월 1일에는 어제가 든 해(작년)가 '올해'다
    expect(pure.ytdSpan('2026-01-01')).toEqual({ from: '2024-01-01', to: '2025-12-31' })
    const src = pure.boardSources(parts(), EXTRAS)
    const ytd = pure.ytdOf(src, [sale('2025-03-01', 300), sale('2025-12-10', 999), sale('2026-02-01', 1000), sale('2026-12-04', 50)])
    expect(ytd).toMatchObject({ kind: 'ok', now: 1050, prev: 300 })
    const data = collectAll(src)
    const shown = pure.withYtd(data, ytd)
    expect(shown.slices.summary.ytd).toBe(ytd)
    expect({ ...shown, slices: { ...shown.slices, summary: { ...shown.slices.summary, ytd: data.slices.summary.ytd } } }).toEqual(data)
    expect(pure.withYtd(data, null)).toBe(data)
  })

  it('AC-12517.1: staffMonths — 급여 줄이 있는 달만, 달 차례로, 병원 부담분을 더한 인건비', () => {
    const items: PayItem[] = [{ id: 'base', name: '기본급', kind: 'amount', base: true, removedFrom: null }]
    const line = (month: string, staffId: string, won: number): PayLine => ({ id: null, month, staffId, amounts: { base: won }, incentives: [], adjust: 0, adjustReason: null, adjustMemo: null })
    const months = [
      { month: '2026-11', employerCost: 200, costSavedOn: null, copiedOn: null },
      { month: '2026-09', employerCost: 999, costSavedOn: null, copiedOn: null },
    ]
    expect(pure.staffMonths(months, [line('2026-11', 's1', 1000), line('2026-11', 's2', 500), line('2026-10', 's1', 900)], items)).toEqual([
      { month: '2026-10', employerCost: null, costSavedOn: null, copiedOn: null, pay: 900, cost: 900, count: 1 },
      { month: '2026-11', employerCost: 200, costSavedOn: null, copiedOn: null, pay: 1500, cost: 1700, count: 2 },
    ])
  })

  it('AC-12517.1·AC-12701.5: savedExports · exportSources — 저장본 기간마다 그 기간 합계와 그 기간 · 견줄 앞 기간 저장 매출만(받는 HTML 기간 목록)', () => {
    const totals = totalsOf()
    const row = (key: 'ytd' | 'm11' | 'm10', from: string, to: string): SavedSnapshotRow =>
      ({ key, part: 'board', asOf: to, span: { from, to }, sig: 's', body: { v: 1, totals }, updatedAt: '2026-12-05T01:00:00Z' }) as unknown as SavedSnapshotRow
    const saved = pure.savedExports([row('m10', '2026-10-01', '2026-10-31'), row('m11', '2026-11-01', '2026-11-30'), row('ytd', '2026-01-01', '2026-11-30')])
    expect(saved.map((one) => one.pick.key)).toEqual(['ytd', 'm2026-11', 'm2026-10'])
    const main = pure.boardSources(parts(), EXTRAS)
    const list = pure.exportSources(main, [], saved, { days: [sale('2026-10-05', 10), sale('2026-11-05', 20), sale('2026-12-01', 30)], groups: [] })
    expect(list.map((one) => one.period.key)).toEqual(['q30d', 'ytd', 'm2026-11', 'm2026-10'])
    expect(list[0]).toBe(main)
    expect(list[2]!.revenue?.days.map((one) => one.date)).toEqual(['2026-10-05', '2026-11-05'])
    expect(list[3]!.revenue?.days.map((one) => one.date)).toEqual(['2026-10-05'])
    expect(list[2]!.totals).toBe(totals)
    // AC-12701.5: 올해 누적은 기간 글(1/1–11/30)과 같은 날까지의 매출만 — 이번 달 줄은 들지 않는다
    expect(list[1]!.period.range).toEqual({ from: '2026-01-01', to: '2026-11-30' })
    expect(list[1]!.revenue).toMatchObject({ lastDay: '2026-11-30', range: { current: { from: '2026-01-01', to: '2026-11-30' } } })
    expect(list[1]!.revenue?.days.map((one) => one.date)).toEqual(['2026-10-05', '2026-11-05'])
  })
})

describe('AC-12605.1 비교할 쪽을 고른 기간(stats-compare)', () => {
  it('AC-12605.1: spanOf — 비교할 쪽이 뒤여도 두 쪽을 다 담는다', () => {
    const later = { ...PERIOD, range: { from: '2026-08-01', to: '2026-08-31' }, prev: { from: '2026-11-01', to: '2026-11-30' } }
    expect(pure.spanOf(later)).toEqual({ from: '2026-08-01', to: '2026-11-30' })
  })

  // 독립 검토: 보는 달 11월을 작년 11월과 견주는 동안 보고 탭에서 같은 11월을 열면 비트 칸 카드(시간대 · 원장님 진료)가 비었다
  it('AC-12611.1: reportSources — 같은 날을 다른 상대와 견준 보고 기간이면 그 날들의 비트 칸 · 처방별은 그대로 쓰고 합계 · 매출만 바꾼다', () => {
    const main = { ...blankSources({ ...PERIOD, span: 'month' }), bit: { v: 1 }, split: { patients: 3 }, doctorRx: { kind: 'one' }, lines: { fresh: [], dose: [] } } as unknown as Parameters<typeof pure.reportSources>[0]
    const period = { ...PERIOD, prev: { from: '2025-11-05', to: '2025-12-04' } }
    const totals = totalsOf()
    const given = pure.reportSources(main, period, { totals, revenue: null })
    expect(given).toMatchObject({ period, revenue: null })
    expect(given.totals).toBe(totals)
    for (const key of ['bit', 'split', 'doctorRx', 'lines'] as const) expect(given[key], key).toBe(main[key])
  })

  it('AC-12605.1: reportSources — 그 기간 비트 칸 · 처방별 · 만든 줄을 주면 그것을 쓰고, 안 주면 지금처럼 비운다', () => {
    const main = blankSources(PERIOD)
    const other = { ...PERIOD, range: { from: '2026-10-19', to: '2026-10-23' }, prev: null }
    const bit = { kind: 'ready', mix: { total: 7 }, hours: null, doctors: { kind: 'single' }, doctorRx: { kind: 'one' } } as unknown as NonNullable<Parameters<typeof pure.reportSources>[2]['bit']>
    const split = { kind: 'split', split: { patients: 3 } } as unknown as NonNullable<Parameters<typeof pure.reportSources>[2]['split']>
    const lines = { lines: [] } as unknown as NonNullable<Parameters<typeof pure.reportSources>[2]['lines']>
    const given = pure.reportSources(main, other, { totals: totalsOf(), revenue: null, bit, split, lines })
    expect(given.bit).toMatchObject({ v: 1, mix: { total: 7 } })
    expect(given.doctorRx).toEqual({ kind: 'one' })
    expect(given.split).toEqual({ patients: 3 })
    expect(given.lines).toBe(lines)
    expect(pure.reportSources(main, other, { totals: totalsOf(), revenue: null })).toMatchObject({ bit: null, split: null, doctorRx: null, lines: null })
  })
})

describe('AC-17711.1 · AC-17711.3 병원 정보 휴진일을 71 셈에 넘김', () => {
  // 지어낸 휴진일. 2026-08-14(금)는 최근 12달 안이다
  const CLOSED = ['2026-08-14', '2026-09-09']
  const ready = (closedDates: string[]): ClinicProfileView =>
    ({ state: 'ready', profile: { ...defaultProfile(), emr: 'bit', closedDates }, saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }) as ClinicProfileView
  const tagsOf = (model: ReturnType<typeof cardOf>) => (model.kind === 'ok' ? model.tags : null)

  it('AC-17711.1: boardSources는 병원 정보 휴진일(profile.closedDates)을 clinic.closedDates로 채운다(병원 정보를 저장하지 않았으면 빈 목록)', () => {
    expect(pure.boardSources(parts({ profile: ready(CLOSED) }), EXTRAS).clinic).toEqual({ name: '가짜의원', emr: 'bit', hours: defaultProfile().hours, closedDates: CLOSED })
    expect(pure.boardSources(parts({ profile: ready([]) }), EXTRAS).clinic.closedDates).toEqual([])
    // 읽는 중 · 실패는 진료시간처럼 쓰지 않는다(없으면 [] — 공휴일만)
    const loading = { ...ready(CLOSED), state: 'loading' } as unknown as ClinicProfileView
    expect(pure.boardSources(parts({ profile: loading }), EXTRAS).clinic.closedDates ?? []).toEqual([])
  })

  it('AC-17711.1: 휴진일을 채운 자료로 모으면 71 카드에 꼬리표 병원 휴진일 포함이 붙는다', () => {
    const days = Array.from({ length: 300 }, (_, i) => day(addDays(TODAY, -300 + i), 20)).filter((row) => !CLOSED.includes(row.day))
    const src = pure.boardSources(parts({ profile: ready(CLOSED), days, wide: { state: 'ready', days, retry: () => undefined } }), EXTRAS)
    expect(tagsOf(cardOf('c71', collectAll(src)))).toEqual(['병원 휴진일 포함'])
    const plain = pure.boardSources(parts({ profile: ready([]), days, wide: { state: 'ready', days, retry: () => undefined } }), EXTRAS)
    expect(tagsOf(cardOf('c71', collectAll(plain)))).toEqual([])
  })

  it(
    'AC-17711.3: 의원 비교는 그 의원 clinic_profiles.closed_dates로 통계 탭과 같은 71 카드를 낸다. 병원 정보를 저장하지 않은 의원은 공휴일만이다',
    () => {
      const clinic = testClinic('many')
      const span = { kind: 'month', month: '2026-11' } as const
      const steps = stepsOf(comparePlan('ops', span, TEST_TODAY), clinic.emr)
      const withClosed = (step: ReadStep) =>
        serve(clinic, step).map((row) => (step.fn !== 'snapshot' && step.kind === 'clinic_profiles' ? { ...(row as object), closed_dates: CLOSED } : row))
      const compared = compareReady({ hospital: clinic.hospital, parts: partsOf(steps, withClosed), span, today: TEST_TODAY })
      expect(compared.src.clinic.closedDates).toEqual(CLOSED)
      const tab = tabBoard(clinic, span).src
      const tabCard = cardOf('c71', collectAll({ ...tab, clinic: { ...tab.clinic, closedDates: CLOSED } }))
      const card = cardOf('c71', compared.data)
      expect(tagsOf(card)).toEqual(['병원 휴진일 포함'])
      expect(card).toEqual(tabCard)
      // 병원 정보 줄이 없는(휴진일 없음) 의원
      const none = compareReady({ hospital: clinic.hospital, parts: partsOf(steps, (step) => serve(clinic, step)), span, today: TEST_TODAY })
      expect(tagsOf(cardOf('c71', none.data))).toEqual([])
      expect(cardOf('c71', none.data)).toEqual(cardOf('c71', tabBoard(clinic, span).data))
    },
    300_000,
  )
})

describe('AC-17801.4 reportSources — 보고 기간에 맞는 목표', () => {
  const goalsAt = (today: string) => ({ today, goal: { visits: 1, newPatients: null, revenue: null }, revenue: [], onReread: () => undefined, onSave: async () => undefined })
  const LAST_MONTH = boardPeriod({ key: 'last' }, { today: TODAY, savedAt: null })
  it('AC-17801.4: 판이 끝난 달 목표면 이번 달 · 최근 n일 보고는 오늘 목표(goalsNow)를, 판과 같은 달 보고는 판 목표를 쓴다', () => {
    const done = goalsAt(LAST_MONTH.range.to)
    const now = goalsAt(TODAY)
    const main = { ...blankSources(LAST_MONTH), goals: done, goalsNow: now }
    expect(pure.reportSources(main, PERIOD, { totals: totalsOf(), revenue: null }).goals).toBe(now)
    expect(pure.reportSources(main, { ...LAST_MONTH, prev: null }, { totals: totalsOf(), revenue: null }).goals).toBe(done)
  })
  it('AC-17801.4: 판 · 오늘 목표 어느 날과도 다르면 보고가 읽은 목표(own.goals)를 쓰고, 없으면 못 읽음(null)이다', () => {
    const now = goalsAt(TODAY)
    const main = { ...blankSources(PERIOD), goals: now }
    const own = goalsAt(LAST_MONTH.range.to)
    expect(pure.reportSources(main, LAST_MONTH, { totals: totalsOf(), revenue: null, goals: own }).goals).toBe(own)
    expect(pure.reportSources(main, LAST_MONTH, { totals: totalsOf(), revenue: null }).goals).toBeNull()
  })
})
