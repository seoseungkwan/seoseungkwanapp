import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BOARD_TOTALS_TABS, type BoardTotals } from '@/lib/analytics/board'
import { computeOps } from '@/lib/analytics/board/ops'
import { eachDay, weekdayOf } from '@/lib/analytics/dates'
import type { BoardCtx, BoardPeriod } from '@/types/statsBoard'
import { peopleSources } from '../fixtures/people'
import { ptPeriod, ptSources } from '../fixtures/patients'
import { fakeInput, OCT, Q30 as RETENTION_Q30, retentionPatients, retentionSources, SEP } from '../fixtures/retention'
import { revenueSources } from '../fixtures/revenue'
import { rxSources } from '../fixtures/rx'
import { summarySources } from '../fixtures/summary'
import { cardModel } from '../models'
import { BOARD_ITEMS } from '../registry'
import { blankSources, collectAll, type BoardSources } from './index'

// 묶음 파일(stats-board design.md §2): collectAll은 탭 모으기 일곱을 부르고 병원 이름 · 원장님 · 처방 묶음 · 알림 두 가지만 더한다.
// 묶음 파일만 보는 시험은 탭 모으기를 가짜로 바꾸고(mode.real 거짓), 합친 뒤 맞추기 시험(AC-10026.3 · AC-10026.4)은 진짜 모으기를 부른다(mode.real 참)
const { calls, fake, mode, seen } = vi.hoisted(() => {
  const calls: { tab: string; blank: boolean }[] = []
  // 탭 모으기가 받은 합친 의사랑 자료(uis) — AC-11110.1 시험만 본다
  const seen: { tab: string; uis: unknown; clinic: unknown }[] = []
  const mode = { real: false, throwOn: null as string | null }
  const fake = (tab: string) => (src: unknown) => {
    const from = src as { clinic: { name: string }; totals: unknown; helper: { version: string | null }; uis?: unknown }
    const blank = from.totals === null
    calls.push({ tab, blank })
    seen.push({ tab, uis: from.uis, clinic: from.clinic })
    if (mode.throwOn === tab && !blank) throw new TypeError("Cannot read properties of undefined (reading 'total')")
    return { tab, saw: from.clinic.name, version: from.helper.version, blank }
  }
  return { calls, fake, mode, seen }
})
vi.mock('./summary', async (importOriginal) => {
  const real = await importOriginal<typeof import('./summary')>()
  return { ...real, collectSummary: (src: BoardSources) => (mode.real ? real.collectSummary(src) : fake('summary')(src)) }
})
vi.mock('./revenue', async (importOriginal) => {
  const real = await importOriginal<typeof import('./revenue')>()
  return { ...real, collectRevenue: (src: BoardSources) => (mode.real ? real.collectRevenue(src) : fake('revenue')(src)) }
})
vi.mock('./patients', async (importOriginal) => {
  const real = await importOriginal<typeof import('./patients')>()
  return { ...real, collectPatients: (src: BoardSources) => (mode.real ? real.collectPatients(src) : fake('patients')(src)) }
})
vi.mock('./retention', async (importOriginal) => {
  const real = await importOriginal<typeof import('./retention')>()
  return { ...real, collectRetention: (src: BoardSources) => (mode.real ? real.collectRetention(src) : fake('retention')(src)) }
})
vi.mock('./rx', async (importOriginal) => {
  const real = await importOriginal<typeof import('./rx')>()
  return { ...real, collectRx: (src: BoardSources) => (mode.real ? real.collectRx(src) : fake('rx')(src)) }
})
vi.mock('./people', async (importOriginal) => {
  const real = await importOriginal<typeof import('./people')>()
  return { ...real, collectPeople: (src: BoardSources) => (mode.real ? real.collectPeople(src) : fake('people')(src)) }
})
vi.mock('./ops', async (importOriginal) => {
  const real = await importOriginal<typeof import('./ops')>()
  return { ...real, collectOps: (src: BoardSources) => (mode.real ? real.collectOps(src) : fake('ops')(src)) }
})

const PERIOD: BoardPeriod = {
  key: 'q30d',
  name: '최근 30일',
  range: { from: '2026-11-05', to: '2026-12-04' },
  prev: { from: '2026-10-06', to: '2026-11-04' },
  prevName: '지난 30일',
  yoy: null,
  partial: false,
  savedAt: null,
  today: '2026-12-05',
}

const TABS = ['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops']

function sources(over: Partial<BoardSources> = {}): BoardSources {
  return { ...blankSources(PERIOD), clinic: { name: '샘플정형외과의원', emr: 'bit', hours: null }, ...over }
}

beforeEach(() => {
  calls.length = 0
  seen.length = 0
  mode.real = false
  mode.throwOn = null
})

describe('AC-10001.1 묶음 파일 collectAll: 탭 일곱의 모으기를 모아 BoardData 하나로', () => {
  it('AC-10001.1: 탭 모으기 일곱을 한 번씩 같은 자료로 부르고 그 답을 탭 열쇠 자리에 둔다', () => {
    const data = collectAll(sources())
    expect(calls.map((call) => call.tab).sort()).toEqual([...TABS].sort())
    expect(Object.keys(data.slices)).toEqual(TABS)
    for (const tab of TABS) expect(data.slices[tab as keyof typeof data.slices]).toEqual({ tab, saw: '샘플정형외과의원', version: null, blank: true })
    expect(data.period).toBe(PERIOD)
  })

  it('AC-10001.1: 병원 이름 · 원장님 목록을 옮기고, 처방 묶음은 코드 든 것만 차례(sortOrder)대로 통계 탭과 같은 열쇠로 둔다', () => {
    const data = collectAll(
      sources({
        doctors: [
          { code: '01', name: '원장 A' },
          { code: '02', name: '원장 B' },
        ],
        rxGroups: [
          { id: 'g2', name: '주사', codes: ['INJ1', 'INJ2'], sortOrder: 2 },
          { id: 'g1', name: '도수치료', codes: ['DS060'], sortOrder: 1 },
          { id: 'g3', name: '빈 묶음', codes: [], sortOrder: 3 },
          { id: 'g4', name: '같은 코드', codes: ['DS060'], sortOrder: 4 },
        ],
      }),
    )
    expect(data.clinic.name).toBe('샘플정형외과의원')
    expect(data.clinic.doctors).toEqual([
      { code: '01', name: '원장 A' },
      { code: '02', name: '원장 B' },
    ])
    expect(data.clinic.groups.map((group) => [group.name, group.codes])).toEqual([
      ['도수치료', ['DS060']],
      ['주사', ['INJ1', 'INJ2']],
    ])
    for (const group of data.clinic.groups) expect(group.key).toMatch(/^t[0-9a-f]{16}$/)
  })

  it('AC-10001.1: 알림 두 가지 — 옛 도우미(판을 알고 0.18.0 아래) · 의사랑 의원', () => {
    expect(collectAll(sources()).notes).toEqual({ helperOld: false, uisarang: false })
    expect(collectAll(sources({ helper: { version: '0.17.0', board: false } })).notes.helperOld).toBe(true)
    expect(collectAll(sources({ helper: { version: '0.18.0', board: true } })).notes.helperOld).toBe(false)
    // 이 기기에 도우미가 없으면(저장본으로 봄) 옛 도우미라 하지 않는다
    expect(collectAll(sources({ helper: { version: null, board: false } })).notes.helperOld).toBe(false)
    expect(collectAll(sources({ clinic: { name: 'x', emr: 'uisarang', hours: null } })).notes.uisarang).toBe(true)
  })

  it('AC-11110.7: 합친 의사랑 자료(uis)가 없으면 알림은 지금 그대로다(의사랑 의원 참 · uisCaps 칸 없음)', () => {
    const uisarang = { name: 'x', emr: 'uisarang' as const, hours: null }
    expect(collectAll(sources({ clinic: uisarang })).notes).toEqual({ helperOld: false, uisarang: true })
    expect(collectAll(sources({ clinic: uisarang, uis: null })).notes).toEqual({ helperOld: false, uisarang: true })
    const noField: Partial<BoardSources> = sources({ clinic: uisarang })
    delete noField.uis
    expect(collectAll(noField as BoardSources).notes).toEqual({ helperOld: false, uisarang: true })
    expect('uisCaps' in collectAll(sources({ clinic: uisarang })).notes).toBe(false)
  })

  it('AC-11110.1: 합친 의사랑 자료(uis)가 있으면 의사랑 의원 알림은 거짓이고 notes.uisCaps가 그 caps다', () => {
    const caps = { time: false, dx: false, dose: false, stay: false, receivable: false, nextRsv: false, pay: true, rxAmount: false, payNote: '최근 30일 일일수입통계 아래쪽 표가 없어요.', rxMonths: ['11월'] } as const
    const notes = collectAll(sources({ clinic: { name: 'x', emr: 'uisarang', hours: null }, uis: { caps: { ...caps, rxMonths: ['11월'] } } })).notes
    expect(notes).toEqual({ helperOld: false, uisarang: false, uisCaps: { ...caps, rxMonths: ['11월'] } })
  })

  it('AC-11110.1: blankSources의 uis는 null이다(합친 자료 없음)', () => {
    expect(blankSources(PERIOD).uis).toBeNull()
  })

  it('AC-10001.1: blankSources는 자료가 하나도 없는 모양이다(탭 시험 자료의 바탕)', () => {
    const blank = blankSources(PERIOD)
    expect(blank.period).toBe(PERIOD)
    expect(blank.totals).toBeNull()
    expect(blank.months).toEqual({})
    expect(blank.rxGroups).toEqual([])
    expect(blank.doctors).toEqual([])
    expect(blank.server).toEqual({ adCosts: [], doctorGoals: [], groupGoals: [], peers: null })
    expect(blank.helper).toEqual({ version: null, board: false })
    expect(blank.clinic).toEqual({ name: '', emr: 'bit', hours: null, closedDates: [] })
  })
})

describe('AC-17711.1 병원 정보 휴진일(BoardSources.clinic.closedDates)', () => {
  // 지어낸 날 숫자: 2025-12-01 ~ 어제, 일요일 · 휴진일은 쉬고 내원 = 30 + 요일
  const days = (closed: readonly string[]) =>
    eachDay({ from: '2025-12-01', to: '2026-12-04' }).flatMap((ymd) =>
      weekdayOf(ymd) === 7 || closed.includes(ymd)
        ? []
        : [{ schemaVersion: 2 as const, quality: 'valid' as const, day: ymd, partial: false, totals: { patients: 30 + weekdayOf(ymd), newPatients: 0, returning: 30 + weekdayOf(ymd), unknown: 0 }, rx: [], groups: [], revisit: { cohort: 0, within7: null, within14: null } }],
    )
  const c71 = (src: BoardSources) => {
    const item = BOARD_ITEMS.find((one) => one.id === 'c71')!
    return cardModel(item, collectAll(src), { doc: null, rx: { kind: 'all' }, cmp: 'prev' })
  }

  it('AC-17711.1: 빈 자료의 휴진일은 빈 목록이고, 탭 모으기가 던져 빈 자료로 다시 모아도 휴진일은 그대로 넘긴다', () => {
    expect(blankSources(PERIOD).clinic.closedDates).toEqual([])
    mode.throwOn = 'ops'
    const clinic = { name: '샘플정형외과의원', emr: 'bit' as const, hours: null, closedDates: ['2026-08-14'] }
    collectAll(sources({ clinic, helper: { version: '0.18.0', board: true }, totals: { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null } }))
    expect(calls.filter((call) => call.tab === 'ops')).toEqual([
      { tab: 'ops', blank: false },
      { tab: 'ops', blank: true },
    ])
    expect(seen.filter((one) => one.tab === 'ops').map((one) => one.clinic)).toEqual([clinic, clinic])
  })

  it('AC-17711.1: 휴진일(2026-08-14 금)이 최근 12달 안이면 71 카드에 꼬리표 병원 휴진일 포함이 붙고, 없거나 범위 밖이면 없다', () => {
    mode.real = true
    const closed = ['2026-08-14']
    const withClosed = c71(sources({ days: days(closed), clinic: { name: '샘플정형외과의원', emr: 'bit', hours: null, closedDates: closed } }))
    expect(withClosed.kind).toBe('ok')
    if (withClosed.kind !== 'ok') return
    expect(withClosed.tags).toContain('병원 휴진일 포함')
    for (const closedDates of [undefined, [], ['2025-08-14'], ['2027-01-04']]) {
      const got = c71(sources({ days: days(closed), clinic: { name: '샘플정형외과의원', emr: 'bit', hours: null, ...(closedDates === undefined ? {} : { closedDates }) } }))
      expect(got.kind, JSON.stringify(closedDates)).toBe('ok')
      if (got.kind === 'ok') expect(got.tags, JSON.stringify(closedDates)).not.toContain('병원 휴진일 포함')
    }
  })
})

describe('AC-10026.3 collectAll은 탭 모으기 하나가 던져도 멈추지 않는다', () => {
  const loaded = (): BoardSources => sources({ totals: { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }, helper: { version: '0.18.0', board: true } })

  it('AC-10026.3: 던진 탭만 빈 자료(병원 이름 · 도우미 판은 그대로)로 다시 모으고 다른 탭은 받은 자료 그대로다', () => {
    mode.throwOn = 'patients'
    let data: ReturnType<typeof collectAll> | undefined
    expect(() => (data = collectAll(loaded()))).not.toThrow()
    expect(data!.slices.patients).toEqual({ tab: 'patients', saw: '샘플정형외과의원', version: '0.18.0', blank: true })
    for (const tab of TABS.filter((one) => one !== 'patients')) expect(data!.slices[tab as keyof ReturnType<typeof collectAll>['slices']]).toEqual({ tab, saw: '샘플정형외과의원', version: '0.18.0', blank: false })
    expect(calls.filter((call) => call.tab === 'patients')).toEqual([
      { tab: 'patients', blank: false },
      { tab: 'patients', blank: true },
    ])
  })

  it('AC-11110.1: 던진 탭을 빈 자료로 다시 모을 때도 합친 의사랑 자료(uis)는 그대로 넘긴다(의사랑 글로 돌아가지 않게)', () => {
    mode.throwOn = 'summary'
    const caps = { time: false, dx: false, dose: false, stay: false, receivable: false, nextRsv: false, pay: true, rxAmount: true, payNote: '', rxMonths: [] } as const
    const uis = { caps: { ...caps, rxMonths: [] } }
    collectAll({ ...loaded(), clinic: { name: '샘플정형외과의원', emr: 'uisarang', hours: null }, uis })
    expect(seen.filter((one) => one.tab === 'summary').map((one) => one.uis)).toEqual([uis, uis])
  })

  it('AC-10026.3: 원장님 시험 자료처럼 bit에 mix가 없어도 던지지 않고 환자 탭 mix만 비운다(원장님 조각은 그대로)', () => {
    mode.real = true
    const src = peopleSources()
    const noMix: BoardSources = { ...src, bit: src.bit === null ? null : ({ ...src.bit, mix: {} } as unknown as typeof src.bit) }
    let data: ReturnType<typeof collectAll> | undefined
    expect(() => (data = collectAll(noMix))).not.toThrow()
    expect(data!.slices.patients.mix).toBeNull()
    expect(data!.slices.people).toEqual(collectAll(src).slices.people)
  })
})

// 모델이 낸 모든 값에 NaN · undefined · Infinity가 없는지(글자 안의 'NaN' 등 포함)
function dirty(value: unknown, path: string): string[] {
  if (value === undefined) return [`${path}: undefined`]
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [`${path}: ${value}`]
  if (typeof value === 'string') return /NaN|undefined|Infinity/.test(value) ? [`${path}: ${value}`] : []
  if (Array.isArray(value)) return value.flatMap((item, i) => dirty(item, `${path}[${i}]`))
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => dirty(item, `${path}.${key}`))
  return []
}

/** Phase 2 탭 시험 자료 일곱을 한 BoardSources로 합친다: 탭 합계는 그 탭 시험 자료 것, 저장본 달은 달 · 탭마다 먼저 있는 것, 나머지 칸은 먼저 있는 것 */
function mergedSources(): BoardSources {
  const summary = summarySources()
  const revenue = revenueSources('q30d')
  const patients = ptSources(ptPeriod('q30d'))
  const retention = retentionSources(RETENTION_Q30)
  const rx = rxSources()
  const people = peopleSources()
  const parts = [summary, revenue, patients, retention, rx, people]
  const filled = (value: unknown) => value !== null && value !== undefined && !(Array.isArray(value) && value.length === 0)
  const first = <K extends keyof BoardSources>(key: K): BoardSources[K] => parts.find((part) => filled(part[key]))?.[key] ?? summary[key]
  const ops = computeOps(fakeInput(retentionPatients(), { range: OCT, prev: SEP }))
  const totals: BoardTotals = {
    v: 1,
    summary: summary.totals?.summary ?? null,
    revenue: revenue.totals?.revenue ?? null,
    patients: patients.totals?.patients ?? null,
    retention: retention.totals?.retention ?? null,
    rx: rx.totals?.rx ?? null,
    people: people.totals?.people ?? null,
    ops,
  }
  const months: Record<string, BoardTotals> = {}
  for (const month of new Set(parts.flatMap((part) => Object.keys(part.months)))) {
    const one: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
    for (const tab of BOARD_TOTALS_TABS) {
      const got = parts.map((part) => part.months[month]?.[tab] ?? null).find((value) => value !== null)
      if (got !== undefined) Object.assign(one, { [tab]: got })
    }
    months[month] = one
  }
  const server = {
    adCosts: parts.find((part) => part.server.adCosts.length > 0)?.server.adCosts ?? [],
    doctorGoals: parts.find((part) => part.server.doctorGoals.length > 0)?.server.doctorGoals ?? [],
    groupGoals: parts.find((part) => part.server.groupGoals.length > 0)?.server.groupGoals ?? [],
    peers: parts.find((part) => part.server.peers !== null)?.server.peers ?? null,
  }
  return {
    period: summary.period,
    totals,
    months,
    bit: first('bit'),
    split: first('split'),
    doctorRx: first('doctorRx'),
    lines: first('lines'),
    wide: first('wide'),
    report: first('report'),
    days: first('days'),
    revenue: first('revenue'),
    calendar: first('calendar'),
    goals: first('goals'),
    sunap: first('sunap'),
    rxGroups: first('rxGroups'),
    doctors: first('doctors'),
    clinic: { name: '샘플정형외과의원', emr: 'bit', hours: parts.find((part) => part.clinic.hours !== null)?.clinic.hours ?? null },
    staff: first('staff'),
    schedule: first('schedule'),
    inventory: first('inventory'),
    server,
    helper: { version: '0.18.0', board: true },
  }
}

describe('AC-10026.4 합친 갈래: 모든 탭 시험 자료를 합친 BoardSources로 모든 항목 모델이 던지지 않고 NaN이 없다', () => {
  it('AC-10026.4: 항목 전부(BOARD_ITEMS) × 거르기(전체 · 원장님 · 처방 묶음 · 원장님×묶음 · 작년 비교)', () => {
    mode.real = true
    const src = mergedSources()
    let data: ReturnType<typeof collectAll> | undefined
    expect(() => (data = collectAll(src))).not.toThrow()
    const doc = data!.clinic.doctors[0]!.code
    const group = data!.clinic.groups[0]!.key
    const all: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
    const ctxs: BoardCtx[] = [all, { ...all, doc }, { ...all, rx: { kind: 'group', key: group } }, { ...all, doc, rx: { kind: 'group', key: group } }, { ...all, cmp: 'yoy' }]
    const problems: string[] = []
    for (const item of BOARD_ITEMS)
      for (const ctx of ctxs) {
        try {
          problems.push(...dirty(cardModel(item, data!, ctx), `${item.id} ${JSON.stringify(ctx)}`))
        } catch (error) {
          problems.push(`${item.id} ${JSON.stringify(ctx)}: 던짐 ${String(error)}`)
        }
      }
    expect(problems).toEqual([])
  })
})
