import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BOARD_ITEMS, BOARD_TABS } from '@/components/stats/board/registry'
import { addDays } from '@/lib/analytics/dates'
import { dayRevenue } from '@/lib/revenue/summary'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { BoardTabId, CardModel, ItemId } from '@/types/statsBoard'
import type { AnySpan, Span } from './period'
import { comparePlan, stepsOf, type ReadStep } from './plan'
import { compareReady, compareSources } from './source'
import { cardOf, compareTab, exceptionsOf, faceOf, partsOf, serve, sharedUis, tabBoard, TAB_EXCEPTIONS, TEST_CAPS, testClinic, TEST_TODAY, type ClinicName, type FakeClinic } from './testParts'

// 의원 하나의 줄 → 통계 탭 자료(spec compare-all TASK-8). 같은 줄로 통계 탭 길과 비교 길을 나란히 만들어 카드마다 견준다.
// 이 기능의 숫자가 통계 탭과 같다는 약속은 이 시험이 지킨다 — 예외는 testParts.ts TAB_EXCEPTIONS 여덟뿐

const SLOW = 300_000
const month = (text: string): Span => ({ kind: 'month', month: text })
const LAST = month('2026-11')
const OLD = month('2025-10')
const LATE_END = '2026-12-08'
const spanName = (span: Span) => (span.kind === 'month' ? span.month : span.kind)
const TABS = BOARD_TABS.map((tab) => tab.id)
const itemsOfTab = (tab: BoardTabId) => BOARD_ITEMS.filter((item) => item.tab === tab)
const tabOf = (id: ItemId) => BOARD_ITEMS.find((item) => item.id === id)!.tab

/** 비교 길의 카드 한 장(그 카드 탭이 읽는 것만으로) */
const compared = (clinic: FakeClinic, id: ItemId, span: Span): CardModel => cardOf(id, compareTab(clinic, tabOf(id), span).data)
const okCard = (model: CardModel) => {
  if (model.kind !== 'ok') throw new Error(`빈 카드: ${JSON.stringify(model)}`)
  return model
}

/** 두 길의 카드가 다른 것 모두(카드 번호 · 두 얼굴). same = 통계 탭 셈에 비교와 같은 자료를 넣음 */
function differences(clinic: FakeClinic, span: Span): { id: ItemId; compare: unknown; tab: unknown }[] {
  const real = tabBoard(clinic, span).data
  const same = tabBoard(clinic, span, { same: true }).data
  return TABS.flatMap((tab) => {
    const mine = compareTab(clinic, tab, span).data
    return itemsOfTab(tab).flatMap(({ id }) => {
      const hows = exceptionsOf(id, span).map((one) => one.how)
      if (hows.includes('other')) return []
      const a = faceOf(cardOf(id, mine), hows)
      const b = faceOf(cardOf(id, hows.includes('same-data') ? same : real), hows)
      return JSON.stringify(a) === JSON.stringify(b) ? [] : [{ id, compare: a, tab: b }]
    })
  })
}

describe('AC-12506.1 같은 줄이면 통계 탭과 같은 카드', () => {
  // 저장본이 없는 비트 의원(날 숫자 · 매출 · 예약만) — 통계 탭의 긴 기간은 어제까지 세어 한 달 · 최근 30일만 같다
  const bare = (): FakeClinic => ({ ...testClinic('many'), snapshots: [] })
  const cases: [ClinicName, Span][] = [
    ...([LAST, { kind: 'q7d' }, { kind: 'q30d' }, { kind: 'q90d' }, { kind: 'q12m' }, { kind: 'ytd' }, month('2026-05')] as Span[]).map((span): [ClinicName, Span] => ['many', span]),
    ...([LAST, { kind: 'q30d' }, { kind: 'q12m' }] as Span[]).flatMap((span): [ClinicName, Span][] => [['single', span], ['late', span]]),
    ['uis', LAST],
    ['uis', { kind: 'q30d' }],
  ]
  it.each(cases.map(([name, span]) => [name, spanName(span), span] as const))('%s 의원 · %s: 89개의 종류 · 큰 숫자 · 글 · 변화 · 첫 그림', (name, _text, span) => {
    expect(differences(testClinic(name), span)).toEqual([])
  }, SLOW)

  // 그 기간 저장본이 없으면 원장님별 1회 신환(c52)은 두 길 다 빈 카드이고 빈 글만 다르다. 표는 그 글을 쓰지 않고 '저장 안 됨' · '옛 달'로 적는다(reasons.ts whyOf)
  it.each([
    ['옛 달(2025-10)', () => testClinic('many'), OLD],
    ['저장본 없는 의원 · 2026-11', bare, LAST],
    ['저장본 없는 의원 · q30d', bare, { kind: 'q30d' }],
  ] as [string, () => FakeClinic, Span][])('저장본이 없을 때도 같다: %s — 빈 카드의 글만 c52 하나가 다르다', (_text, make, span) => {
    const found = differences(make(), span)
    expect(found.map(({ id }) => id)).toEqual(['c52'])
    expect(found[0]).toMatchObject({ compare: { kind: 'empty' }, tab: { kind: 'empty' } })
  }, SLOW)

  it('견줄 것이 비어 있지 않다: 비트 여러 분 의원은 c92 말고 여든여덟 장이 어느 기간에서든 숫자나 글이 나온다', () => {
    const clinic = testClinic('many')
    const blankIn = (span: Span) =>
      TABS.flatMap((tab) => {
        const { data } = compareTab(clinic, tab, span)
        return itemsOfTab(tab).filter(({ id }) => cardOf(id, data).kind !== 'ok').map(({ id }) => id)
      })
    const month11 = blankIn(LAST)
    // 지난달: 첫 내원 뒤 30일(c30 · c34) · 마지막 내원 뒤 90일(c38)이 아직 안 지남, 이번 주 목표(c91)는 이번 주가 든 저장본에만
    expect(month11).toEqual(['c91', 'c92', 'c30', 'c34', 'c38'])
    const others = [blankIn({ kind: 'q12m' }), blankIn({ kind: 'q30d' })]
    expect(month11.filter((id) => others.every((blank) => blank.includes(id)))).toEqual(['c92'])
  }, SLOW)

  it('예약 지킴(c39)은 원장님별 · 치료별 막대까지 같다', () => {
    const clinic = testClinic('many')
    const card = okCard(compared(clinic, 'c39', LAST))
    expect(card.viz).toEqual(okCard(cardOf('c39', tabBoard(clinic, LAST).data)).viz)
    expect(JSON.stringify(card.viz)).toContain('나래봄')
    expect(JSON.stringify(card.viz)).toContain('도수치료')
  }, SLOW)

  it('예외 표는 여덟 줄이고 번호가 하나씩이다', () => {
    expect(TAB_EXCEPTIONS.map((one) => one.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('예외 ①: 끝난 달의 목표(c85)는 그 달 목표 결과다 — 통계 탭은 이번 달 목표만 읽어 비고, 다른 기간은 같다', () => {
    const clinic = testClinic('many')
    expect(cardOf('c85', tabBoard(clinic, LAST).data).kind).toBe('empty')
    const { data, src } = compareTab(clinic, 'summary', LAST)
    const goal = data.slices.summary.goal
    const sales = clinic.sales.filter((row) => row.date.startsWith('2026-11-')).reduce((sum, row) => sum + (dayRevenue(row) ?? 0), 0)
    expect(goal).toMatchObject({ kind: 'done', month: '2026-11', lines: [{ key: 'visits', goal: 101 }, { key: 'newPatients', goal: 31 }, { key: 'revenue', goal: 9_100_000, soFar: sales }] })
    expect(src.goals).toMatchObject({ today: '2026-11-30' })
    // 목표 매출 창 = 그 달 말일 앞 56일(읽지 않은 날을 0원으로 세지 않게)
    const days = (src.goals!.revenue as readonly { day: string }[]).map((row) => row.day)
    expect([days[0], days.at(-1)]).toEqual([addDays('2026-11-30', -56), '2026-11-29'])
  }, SLOW)

  it('예외 ②: 해마다 같은 달(c77)은 작년 1월부터 채워진다', () => {
    const clinic = testClinic('many')
    const mine = compareTab(clinic, 'ops', LAST).data.slices.ops.season!
    const tab = tabBoard(clinic, LAST).data.slices.ops.season!
    expect(mine.years).toEqual([2024, 2025, 2026])
    expect(mine.values[1]!.every((value) => value !== null)).toBe(true)
    expect(tab.values[1]!.some((value) => value === null)).toBe(true)
    // 통계 탭에 다 찬 달(열두 달 전 달 뒤)은 같은 값이다
    expect(mine.values[2]).toEqual(tab.values[2])
  }, SLOW)

  it('AC-12509.7: 1월에는 어느 기간을 골라도 c77이 작년 12월과 재작년 12월을 견준다', () => {
    const clinic = testClinic('many')
    for (const span of [{ kind: 'q30d' }, { kind: 'q12m' }, { kind: 'month', month: '2026-12' }, { kind: 'month', month: '2025-06' }, { kind: 'month', month: '2025-12' }] as Span[]) {
      const { years, values } = compareTab(clinic, 'ops', span, '2027-01-10').data.slices.ops.season!
      expect(years).toEqual([2025, 2026, 2027])
      expect(values[0]![11], JSON.stringify(span)).toBeGreaterThan(0)
      expect(values[1]![11], JSON.stringify(span)).toBeGreaterThan(0)
    }
  }, SLOW)

  it('예외 ③: 새환자 · 재진이 받은 처방(c22)은 환자가 많은 서른 줄까지고, 그 서른 줄은 통계 탭의 위 서른 줄과 같다', () => {
    const clinic = testClinic('many')
    const rowsOf = (model: CardModel) => okCard(model).table.rows
    const mine = rowsOf(compared(clinic, 'c22', { kind: 'q90d' }))
    const tab = rowsOf(cardOf('c22', tabBoard(clinic, { kind: 'q90d' }).data))
    expect(mine).toHaveLength(30)
    expect(tab.length).toBeGreaterThan(30)
    expect(mine).toEqual(tab.slice(0, 30))
  }, SLOW)

  it('예외 ④: 다른 병원과 견주기(c92)는 셈하지 않는다', () => {
    expect(compareTab(testClinic('many'), 'summary', LAST).src.server.peers).toBeNull()
  }, SLOW)

  it('AC-13503.5: 가운데값(peers)을 주면 그것만 들어가 c92가 통계 탭과 같고, 주지 않으면 지금과 똑같다', () => {
    const clinic = testClinic('many')
    const parts = partsOf(stepsOf(comparePlan('summary', LAST, TEST_TODAY), clinic.emr), (step) => serve(clinic, step))
    const ask = { hospital: clinic.hospital, parts, span: LAST, today: TEST_TODAY }
    const peers = [{ metric: 'visits', median: 120, n: 5 }]
    const plain = compareReady(ask)
    const given = compareReady({ ...ask, peers })
    expect(compareSources({ ...ask, peers }).src.server).toEqual({ ...plain.src.server, peers })
    expect(compareReady({ ...ask, peers: null }).src.server.peers).toBeNull()
    expect(plain.src.server.peers).toBeNull()
    const tab = tabBoard(clinic, LAST).data
    expect(okCard(cardOf('c92', given.data))).toEqual(okCard(cardOf('c92', tab)))
    for (const { id } of itemsOfTab('summary').filter((item) => item.id !== 'c92')) expect(JSON.stringify(cardOf(id, given.data)), id).toBe(JSON.stringify(cardOf(id, plain.data)))
  }, SLOW)

  it('AC-13502.1: 날짜를 직접 적은 기간도 그대로 받아 통계 탭 직접 고르기와 같다', () => {
    const clinic = testClinic('many')
    const span: AnySpan = { kind: 'range', from: '2026-11-02', to: '2026-11-08' }
    const parts = partsOf(stepsOf(comparePlan('summary', span, TEST_TODAY), clinic.emr), (step) => serve(clinic, step))
    const { data } = compareReady({ hospital: clinic.hospital, parts, span, today: TEST_TODAY })
    expect(faceOf(okCard(cardOf('c1', data)))).toEqual(faceOf(okCard(cardOf('c1', tabBoard(clinic, span).data))))
  }, SLOW)

  it('예외 ⑦: 그림 안 찾기 목록만 짧고 표는 같다(c102 · c53b · c53d)', () => {
    const clinic = testClinic('many')
    const tab = tabBoard(clinic, LAST).data
    for (const id of ['c102', 'c53b', 'c53d']) {
      const a = okCard(compared(clinic, id, LAST)).viz
      const b = okCard(cardOf(id, tab)).viz
      if (a?.kind !== 'custom' || b?.kind !== 'custom') throw new Error(id)
      expect(a.fallback, id).toEqual(b.fallback)
      expect({ ...(a.data as object), catalog: null }, id).toEqual({ ...(b.data as object), catalog: null })
    }
  }, SLOW)
})

describe('AC-12506.5 숫자가 다른 예외는 무엇이 다른지 본다', () => {
  it('c9: 한 달을 보면 통계 탭은 변화가 없고 비교는 ±n%, 같은 열두 달 코드 매출을 넣으면 같다', () => {
    const clinic = testClinic('many')
    const mine = okCard(compared(clinic, 'c9', LAST))
    const real = okCard(cardOf('c9', tabBoard(clinic, LAST).data))
    expect(real.phrase).toMatch(/ 1건 평균 [\d,]+원$/)
    expect(mine.phrase).toMatch(/ 한 건 값이 첫 달보다 \d+\.\d% (올랐어요|내렸어요)$/)
    expect(faceOf(mine)).toEqual(faceOf(okCard(cardOf('c9', tabBoard(clinic, LAST, { same: true }).data))))
  }, SLOW)

  it.each([[{ kind: 'q12m' } as Span], [{ kind: 'ytd' } as Span]])('최근 12달 · 올해 누적: 통계 탭 매출에만 이번 달이 들어 있고, 지난달 말일로 자르면 같다 %#', (span) => {
    const clinic = testClinic('many')
    const sum = (model: CardModel) => okCard(model).num!.value
    const total = (from: string, to: string) => clinic.sales.filter((row) => row.date >= from && row.date <= to).reduce((all, row) => all + (dayRevenue(row) ?? 0), 0)
    const mine = compareTab(clinic, 'revenue', span).data
    const real = tabBoard(clinic, span).data
    expect(mine.slices.revenue.days!.now.total).toBe(total('2026-01-01', '2026-11-30'))
    expect(real.slices.revenue.days!.now.total).toBe(total('2026-01-01', '2026-12-11'))
    expect(sum(cardOf('c1', mine))).toBeLessThan(sum(cardOf('c1', real)))
    expect(faceOf(cardOf('c1', mine))).toEqual(faceOf(cardOf('c1', tabBoard(clinic, span, { same: true }).data)))
  }, SLOW)
})

describe('AC-12506.6 최근 12달 · 올해 누적은 지난달 말일까지만', () => {
  const CUT: ItemId[] = ['c1', 'c5', 'c15', 'c2', 'c3', 'c4', 'c8', 'c10', 'c18', 'c19', 'c87']
  const TODAY_BASED: ItemId[] = ['c72', 'c88', 'c89', 'c93', 'c85']
  // 이번 달을 지운 의원: 날 숫자 · 매출 · 예약이 11월 30일까지
  const before = (clinic: FakeClinic): FakeClinic => ({
    ...clinic,
    days: clinic.days.filter((row) => row.day < '2026-12-01'),
    sales: clinic.sales.filter((row) => row.date < '2026-12-01'),
    dayCodes: clinic.dayCodes.filter(([day]) => day < '2026-12-01'),
    monthCodes: clinic.monthCodes.filter((row) => row.month < '2026-12'),
    appts: clinic.appts.filter((row) => row.day < '2026-12-01'),
  })
  const clinics: [string, () => FakeClinic][] = [
    ['비트', () => testClinic('many')],
    ['저장본 없는 비트', () => ({ ...testClinic('many'), snapshots: [] })],
    ['의사랑', () => testClinic('uis')],
  ]
  it.each(clinics.flatMap(([name, make]) => (['q12m', 'ytd'] as const).map((kind) => [name, kind, make] as const)))('%s 의원 · %s: 12월 1일 ~ 11일 숫자가 없다, 오늘 기준 카드는 자르지 않는다', (_name, kind, make) => {
    const clinic = make()
    const cut = before(clinic)
    const span: Span = { kind }
    for (const tab of ['summary', 'revenue', 'patients', 'ops'] as const) {
      const now = compareTab(clinic, tab, span)
      const then = compareTab(cut, tab, span)
      for (const { id } of itemsOfTab(tab)) {
        const a = JSON.stringify(faceOf(cardOf(id, now.data)))
        const b = JSON.stringify(faceOf(cardOf(id, then.data)))
        if (CUT.includes(id)) expect(a, id).toBe(b)
        if (TODAY_BASED.includes(id)) expect(a, id).not.toBe(b)
      }
      expect(now.src.period.range.to).toBe('2026-11-30')
      expect(now.src.revenue!.lastDay).toBe('2026-11-30')
      expect(now.src.revenue!.days.every((row) => row.date <= '2026-11-30')).toBe(true)
    }
  }, SLOW)

  it('신환 수는 1월 1일 ~ 11월 30일 날 숫자의 합이다', () => {
    const clinic = testClinic('uis')
    const sum = clinic.days.filter((row) => row.day >= '2026-01-01' && row.day <= '2026-11-30').reduce((all, row) => all + row.totals.newPatients, 0)
    expect(okCard(compared(clinic, 'c18', { kind: 'ytd' })).num!.value).toBe(sum)
  }, SLOW)
})

describe('AC-12507.3 그 탭이 쓰는 조각만으로 자료를 만든다', () => {
  it('어떤 차례로 탭을 열어도(읽은 것을 id로 기억) 탭마다 숫자가 같다', () => {
    const clinic = testClinic('many')
    const open = (order: readonly BoardTabId[]) => {
      const kept = new Map<string, unknown[]>()
      const read = (step: ReadStep) => {
        const rows = kept.get(step.id) ?? serve(clinic, step)
        kept.set(step.id, rows)
        return rows
      }
      return new Map(order.map((tab) => [tab, compareReady({ hospital: clinic.hospital, parts: partsOf(comparePlan(tab, LAST, TEST_TODAY), read), span: LAST, today: TEST_TODAY }).data]))
    }
    const forward = open(TABS)
    const backward = open([...TABS].reverse())
    for (const tab of TABS) {
      for (const { id } of itemsOfTab(tab)) expect(faceOf(cardOf(id, backward.get(tab)!)), id).toEqual(faceOf(cardOf(id, forward.get(tab)!)))
    }
  }, SLOW)

  it('읽은 줄을 바꾸지 않는다(기억을 여러 탭이 함께 쓴다)', () => {
    const clinic = testClinic('many')
    const parts = partsOf(comparePlan('rx', LAST, TEST_TODAY), (step) => serve(clinic, step))
    const text = JSON.stringify([[...parts.rows.values()], [...parts.saved.values()]])
    compareReady({ hospital: clinic.hospital, parts, span: LAST, today: TEST_TODAY })
    expect(JSON.stringify([[...parts.rows.values()], [...parts.saved.values()]])).toBe(text)
  }, SLOW)
})

describe('저장본 조각 합치기', () => {
  const partsWith = (clinic: FakeClinic, tab: BoardTabId, span: Span, change: (row: SavedSnapshotRow, step: ReadStep) => SavedSnapshotRow | null) => {
    const parts = partsOf(comparePlan(tab, span, TEST_TODAY), (step) => serve(clinic, step))
    return { ...parts, saved: new Map([...parts.saved].map(([step, rows]) => [step, rows.flatMap((row) => change(row, step) ?? [])])) }
  }
  const sourceOf = (clinic: FakeClinic, parts: ReturnType<typeof partsWith>, span: Span) => compareSources({ hospital: clinic.hospital, parts, span, today: TEST_TODAY })

  it('한 달을 볼 때 같은 열쇠(m11)의 달 조각이 기간 조각을 가리지 않고, 달 조각 자료는 months에만 든다', () => {
    const clinic = testClinic('many')
    const { src } = compareTab(clinic, 'rx', LAST)
    expect(Object.keys(src.totals!.rx!.all.lines).length).toBeGreaterThan(0)
    expect(src.months['2026-11']!.rx!.all.lines).toEqual({})
    expect(Object.keys(src.months)).toHaveLength(12)
    const people = compareTab(clinic, 'people', LAST).src
    expect(people.totals!.people!.long).not.toBeNull()
    expect(people.months['2026-11']!.people!.long).toBeNull()
  }, SLOW)

  it('비트 줄과 다른 저장(끝 날 · 서명 · 센 기간)의 조각은 버린다', () => {
    const clinic = testClinic('many')
    const span: Span = { kind: 'q30d' }
    const changes: ((row: SavedSnapshotRow) => SavedSnapshotRow)[] = [
      (row) => ({ ...row, asOf: '2026-12-10' }),
      (row) => ({ ...row, sig: 's0000000000000000' }),
      (row) => ({ ...row, span: { ...row.span, from: '2026-11-11' } }),
      (row) => ({ ...row, span: { ...row.span, prevFrom: null, prevTo: null } }),
    ]
    for (const change of changes) {
      const source = sourceOf(clinic, partsWith(clinic, 'ops', span, (row, step) => (step.fn === 'snapshot' && step.part === 'board:ops' && step.key !== 'months' ? change(row) : row)), span)
      expect(source.saved).toBe('ready')
      expect(source.src.totals).toBeNull()
      expect(source.src.bit).not.toBeNull()
    }
  }, SLOW)

  it('원장님 이름 조각은 그 탭 조각이 있으면 원장님 표만 얹고, 없으면 통째로 쓴다', () => {
    const clinic = testClinic('many')
    const { src } = compareTab(clinic, 'people', LAST)
    expect(src.totals!.people!.long).not.toBeNull()
    expect(src.doctors.map((doc) => doc.name).sort()).toEqual(['나래봄', '도담결', '마루솔'])
    const retention = compareTab(clinic, 'retention', LAST).src
    expect(retention.doctors.map((doc) => doc.name).sort()).toEqual(['나래봄', '도담결', '마루솔'])
    expect(retention.totals!.revenue).toBeNull()
  }, SLOW)

  it('비트 줄이 없으면 저장 안 됨 — 조각만 남은 합계도 쓰지 않는다', () => {
    const clinic = testClinic('many')
    const source = sourceOf(clinic, partsWith(clinic, 'ops', LAST, (row) => (row.part === 'bit' ? null : row)), LAST)
    expect(source).toMatchObject({ saved: 'none', savedEnd: null })
    expect(source.src.totals).toBeNull()
  }, SLOW)
})

describe('처방 줄', () => {
  it('코드 글자의 크고 작음이 달라도(옛 날 mt200 · 새 날 MT200) 한 처방으로 잇는다', () => {
    const clinic = testClinic('many')
    const { data, src } = compareTab(clinic, 'rx', LAST)
    const line = data.slices.rx.saved!.codes.find((one) => one.key === 'code:MT200')!
    const count = (from: string, to: string) => clinic.days.filter((row) => row.day >= from && row.day <= to).flatMap((row) => row.rx).filter((one) => one.code.toUpperCase() === 'MT200').reduce((all, one) => all + one.patients, 0)
    expect(line).toMatchObject({ name: '도수치료 30분', count: count('2026-11-01', '2026-11-30'), prev: count('2026-10-01', '2026-10-31') })
    expect(line.prev).toBeGreaterThan(0)
    // 합은 기간마다 마지막 저장된 날 줄에만 든다 — 달 하나면 작년 같은 달(2025-11)도(rx-pick-yoy AC-17604.2)
    const filled = src.days!.filter((row) => row.rx.length > 0).map((row) => row.day)
    expect(filled).toEqual(['2025-11-29', '2026-10-31', '2026-11-30'])
  }, SLOW)

  it('한 기간을 나눠 읽어 조각마다 코드 글자가 달라도 한 줄로 더하고, 글자는 새 날 것을 쓴다', () => {
    const clinic = testClinic('many')
    const span: Span = { kind: 'q12m' }
    // 고른 기간(1월 1일 ~ 11월 30일)의 처방 합을 10월 말에서 둘로 나눈다(앞 조각은 mt200, 뒤 조각은 MT200)
    const steps = comparePlan('rx', span, TEST_TODAY).flatMap((step): ReadStep[] =>
      step.fn === 'compare' && step.kind === 'rx_codes' && step.to === '2026-11-30'
        ? [{ ...step, id: `${step.id}|앞`, to: '2026-10-31' }, { ...step, id: `${step.id}|뒤`, from: '2026-11-01' }]
        : [step],
    )
    const parts = partsOf(steps, (step) => serve(clinic, step))
    const spelled = [...parts.rows].flatMap(([step, rows]) => (step.id.endsWith('앞') || step.id.endsWith('뒤') ? [(rows as { code: string }[]).find((row) => row.code.toUpperCase() === 'MT200')?.code] : []))
    expect(spelled).toEqual(['mt200', 'MT200'])
    const { src } = compareSources({ hospital: clinic.hospital, parts, span, today: TEST_TODAY })
    expect(src.days).toEqual(compareTab(clinic, 'rx', span).src.days)
  }, SLOW)

  it('골라 둔 처방(c43)은 그 의원 것을 그대로 준다 · 다른 탭은 빈 목록', () => {
    const clinic = testClinic('many')
    expect(compareTab(clinic, 'rx', LAST).picks).toEqual([{ code: 'inj10', name: '관절 주사' }, { code: 'EW300', name: '체외충격파' }])
    expect(compareTab(clinic, 'summary', LAST).picks).toEqual([])
  }, SLOW)
})

describe('AC-12510.3 의사랑 의원', () => {
  const WANT: ItemId[] = ['c72', 'c85', 'c89', 'c101', 'c87', 'c88', 'c1', 'c5', 'c15', 'c2', 'c3', 'c8', 'c10', 'c17', 'c18', 'c19', 'c27', 'c69', 'c77', 'c71', 'c93', 'c94']
  it.each([[LAST], [{ kind: 'q12m' } as Span]])('숫자나 글이 나오는 카드에 스물둘이 모두 들어 있고, 저장본 · 처방 줄은 없다 %#', (span) => {
    const clinic = testClinic('uis')
    const shown = TABS.flatMap((tab) => {
      const source = compareTab(clinic, tab, span)
      expect(source).toMatchObject({ saved: 'uisarang', savedEnd: null, monthsEnd: null })
      expect(source.src).toMatchObject({ totals: null, bit: null, months: {}, clinic: { emr: 'uisarang' } })
      expect(source.data.notes.uisarang).toBe(true)
      return itemsOfTab(tab).filter(({ id }) => cardOf(id, source.data).kind === 'ok').map(({ id }) => id)
    })
    expect(WANT.filter((id) => !shown.includes(id))).toEqual([])
    // 스물둘 밖에서 모델이 카드를 내는 넷(밀린 진료비 · 빈 처방 표 셋)은 표에서 '의사랑'으로 적는다(reasons.ts whyOf가 모델보다 먼저)
    expect(shown.filter((id) => !WANT.includes(id))).toEqual(['c11', 'c42', 'c45', 'c43'])
  }, SLOW)

  it('의사랑 의원은 처방 줄을 부르지 않는다', () => {
    for (const tab of TABS) {
      expect(stepsOf(comparePlan(tab, LAST, TEST_TODAY), 'uisarang').some((step) => step.fn !== 'snapshot' && (step.kind === 'rx_codes' || step.kind === 'day_groups'))).toBe(false)
    }
  })

  it('AC-18119.6: 올린 저장본에 할 수 있는 것 표가 있으면 그 저장본으로 그리고, 없으면(옛 저장본 · 표를 안 주는 서버) 저장본이 없는 의사랑 의원과 똑같다', () => {
    const shared = sharedUis()
    const plain = { ...shared, snapshots: shared.snapshots.map((row) => (row.part === 'board' ? { ...row, body: { v: 1 as const, totals: row.body.totals } } : row)) }
    for (const tab of TABS) {
      const got = compareTab(shared, tab, LAST)
      expect(got).toMatchObject({ saved: 'ready', savedEnd: '2026-11-30' })
      expect(got.data.notes).toEqual({ helperOld: false, uisarang: false, uisCaps: TEST_CAPS })
      expect(compareTab(plain, tab, LAST), tab).toMatchObject({ saved: 'uisarang', savedEnd: null, monthsEnd: null, data: { notes: { uisarang: true } } })
      expect(JSON.stringify(compareTab(plain, tab, LAST).data), tab).toBe(JSON.stringify(compareTab({ ...shared, snapshots: [] }, tab, LAST).data))
      // 12달이 넘은 달은 저장본 열쇠가 없다
      expect(compareTab(shared, tab, OLD).saved, tab).toBe('uisarang')
    }
  }, SLOW)
})

describe('AC-12510.8 저장본의 끝 날', () => {
  const ends = (name: ClinicName, tab: BoardTabId, span: Span) => {
    const { saved, savedEnd, monthsEnd } = compareTab(testClinic(name), tab, span)
    return { saved, savedEnd, monthsEnd }
  }
  it('savedEnd = 고른 기간 비트 줄의 자료 끝 날, monthsEnd = 말일까지 다 찬 가장 새 달의 말일', () => {
    expect(ends('many', 'rx', { kind: 'q30d' })).toEqual({ saved: 'ready', savedEnd: '2026-12-11', monthsEnd: '2026-11-30' })
    expect(ends('many', 'rx', LAST)).toEqual({ saved: 'ready', savedEnd: '2026-11-30', monthsEnd: '2026-11-30' })
    expect(ends('many', 'summary', LAST)).toEqual({ saved: 'ready', savedEnd: '2026-11-30', monthsEnd: null })
    expect(ends('late', 'rx', { kind: 'q30d' })).toEqual({ saved: 'ready', savedEnd: LATE_END, monthsEnd: '2026-11-30' })
    expect(ends('many', 'rx', OLD)).toEqual({ saved: 'old', savedEnd: null, monthsEnd: '2026-11-30' })
  }, SLOW)

  it('늦은 저장본은 센 기간도 저장한 때 것 그대로다(11/9 ~ 12/8)', () => {
    const row = testClinic('late').snapshots.find((one) => one.key === 'q30d' && one.part === 'bit')!
    expect(row).toMatchObject({ asOf: LATE_END, span: { from: '2026-11-09', to: '2026-12-08' } })
  }, SLOW)

  it('말일까지 안 찬 달 조각은 세지 않는다', () => {
    const clinic = testClinic('many')
    const half: FakeClinic = { ...clinic, snapshots: clinic.snapshots.filter((row) => row.key !== 'm12').map((row) => (row.key === 'm11' ? { ...row, asOf: '2026-11-19' } : row)) }
    expect(compareTab(half, 'rx', { kind: 'q30d' }).monthsEnd).toBe('2026-10-31')
    expect(compareTab({ ...clinic, snapshots: [] }, 'rx', { kind: 'q30d' })).toMatchObject({ saved: 'none', savedEnd: null, monthsEnd: null })
  }, SLOW)
})

describe('모양이 틀린 줄', () => {
  it('줄 하나가 틀리면 그 줄만 빼고 던지지 않는다', () => {
    const clinic = testClinic('many')
    for (const tab of TABS) {
      const parts = partsOf(comparePlan(tab, LAST, TEST_TODAY), (step) => (step.fn === 'snapshot' ? serve(clinic, step) : [...serve(clinic, step), null, 3, {}, { day: 1, month: 2, id: null, payload: 'x' }]))
      const mine = compareReady({ hospital: clinic.hospital, parts, span: LAST, today: TEST_TODAY })
      const whole = compareTab(clinic, tab, LAST)
      for (const { id } of itemsOfTab(tab)) expect(faceOf(cardOf(id, mine.data)), id).toEqual(faceOf(cardOf(id, whole.data)))
    }
  }, SLOW)
})

describe('AC-12517.2 네트워크 없음', () => {
  it('source.ts는 React · Supabase · 서버를 부르는 함수를 값으로 부르지 않는다(타입만 됨)', () => {
    const text = readFileSync(join(process.cwd(), 'src', 'components', 'admin', 'compare', 'stats', 'source.ts'), 'utf8')
    const values = [...text.matchAll(/^import\s+(type\s+)?([^'"]*?)\s*from\s+'([^']+)'/gm)].filter((found) => found[1] === undefined).map((found) => ({ names: found[2]!, from: found[3]! }))
    expect(values.length).toBeGreaterThan(10)
    expect(values.filter(({ from }) => /^react|^next|supabase|\/use[A-Z]|statsClient|workers\/|lib\/auth|compareRows|adminRows/.test(from))).toEqual([])
    // 저장소에서는 병원 정보의 기본값 · 검사(순수 함수) 둘뿐
    expect(values.filter(({ from }) => from.includes('lib/storage'))).toEqual([{ names: '{ dayProblem, defaultProfile }', from: '@/lib/storage/clinicProfile' }])
    expect(text).not.toContain("'use client'")
    expect(text).not.toMatch(/import\(|import\s+'|\bfetch\(|\buse(State|Effect|Memo|Ref|Callback)\b|supabaseBrowser|localStorage|sessionStorage/)
  })
})

describe('AC-17604.2 의원 비교 43도 작년 같은 달과 견준다(rx-pick-yoy)', () => {
  it('AC-17604.2: 달 하나면 의원 비교 43도 작년 같은 달보다 칸이 있고 값이 통계 탭과 같다', () => {
    const clinic = testClinic('many')
    const mine = okCard(compared(clinic, 'c43', LAST))
    const tab = okCard(cardOf('c43', tabBoard(clinic, LAST).data))
    expect(mine.table.head.at(-1)).toBe('작년 같은 달보다')
    expect(mine.table.rows.some((row) => row.at(-1) !== null)).toBe(true)
    expect(mine.table).toEqual(tab.table)
  }, SLOW)
})

describe('AC-17701.7 의원 비교도 달 하나면 작년 같은 날들과 견준다(stats-restore)', () => {
  it.each([
    ['2026-05', month('2026-05')],
    ['옛 달 2025-10(작년 같은 달이 작년 1월 1일보다 앞)', OLD],
  ] as [string, Span][])('AC-17701.7: %s — 3 급여·비급여·기타가 통계 탭과 같은 두 비교 표다', (_text, span) => {
    const clinic = testClinic('many')
    const mine = okCard(compared(clinic, 'c3', span))
    const tab = okCard(cardOf('c3', tabBoard(clinic, span).data))
    if (mine.viz?.kind !== 'table') throw new Error(`표가 아니다: ${mine.viz?.kind}`)
    expect(mine.viz.table.head.at(-1)).toBe('작년 같은 때보다')
    expect(faceOf(mine)).toEqual(faceOf(tab))
  }, SLOW)

  it('AC-17701.7: 진료·처방 탭은 작년 같은 달 묶음 건수(42가 견주는 groups.yoy)가 통계 탭과 같다', () => {
    const clinic = testClinic('many')
    for (const span of [LAST, OLD]) {
      const mine = compareTab(clinic, 'rx', span).data.slices.rx.saved!
      const tab = tabBoard(clinic, span).data.slices.rx.saved!
      expect(Object.values(mine.groups).some((line) => line !== null && line.yoy !== null), spanName(span)).toBe(true)
      expect(mine.groups, spanName(span)).toEqual(tab.groups)
      expect(mine.yoyVisits, spanName(span)).toEqual(tab.yoyVisits)
    }
  }, SLOW)
})
