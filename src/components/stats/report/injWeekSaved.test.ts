import { describe, expect, it } from 'vitest'
import { groupKey } from '@/components/stats/treatmentView'
import { addDays, compareYmd, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { validateInjWeekSave } from '@/lib/payload/validate'
import type { DateRange } from '@/types/dates'
import type { InjCell, InjWeekAskFn, InjWeekMonth, InjWeekPage, InjWeekSaved, InjWeekSpan, InjWeekView } from '@/types/injWeek'
import type { StatsRxGroup } from '@/types/rxGroups'
import { INJ_SAVE_MAX_BYTES, TAB_SAVE_MONTHS, collectInjPages, defaultInjGroup, injGroupChoice, otherInjGroups, savedAsk, saveInjGroup, saveRowsOf } from './injWeekSaved'

// 주사치료 현황 저장본 공용 순수 함수(spec inj-save REQ-8202 AC-8202.5~8202.7, design.md §2).
// 원장님 이름·묶음 이름·처방 코드·숫자·시각은 모두 시험 안에서 지은 가짜다

const KEY = 't0123456789abcdef'

// ── 가짜 장 ──
const cell = (n: number): InjCell => ({ days: n, fresh: 2 * n, freshInj: n, again: 3 * n, againInj: n, amount: 10_000 * n })

function spansOf(month: string, to: string): InjWeekSpan[] {
  const { from, to: last } = monthRange(month)
  const spans: InjWeekSpan[] = []
  for (let start = from; compareYmd(start, last) <= 0; ) {
    let end = start
    while (weekdayOf(end) !== 6 && compareYmd(end, last) < 0) end = addDays(end, 1)
    spans.push({ from: start, to: end, loaded: compareYmd(start, to) <= 0 })
    start = addDays(end, 1)
  }
  return spans
}

function fakeMonth(month: string, to = monthRange(month).to): InjWeekMonth {
  const weeks = spansOf(month, to)
  const loaded = weeks.filter((week) => week.loaded).length
  const doctor = { name: '가원장', weeks: weeks.map((week) => (week.loaded ? cell(1) : null)), total: cell(loaded) }
  return { month, from: `${month}-01`, to, last: monthRange(month).to, weeks, doctors: [doctor], total: cell(loaded) }
}

const page = (month: string, to = monthRange(month).to): InjWeekPage => ({
  month: fakeMonth(month, to),
  previous: null,
  fates: [{ name: '가원장', cohort: 1, same: 1, other: 0, none: 0, waiting: 0 }],
  fees: null,
})

const savedRow = (month: string, to = monthRange(month).to, savedAt = `${month}-15T01:00:00+00:00`): InjWeekSaved => ({
  month,
  grp: KEY,
  group: '신경주사',
  savedAt,
  page: page(month, to),
})

const group = (name: string, codes: string[], over: Partial<StatsRxGroup> = {}): StatsRxGroup => ({ id: `g-${name}`, name, codes, sortOrder: 0, ...over })

describe('AC-8202.5 defaultInjGroup: 기본 주사 묶음', () => {
  it("AC-8202.5: 처방이 든 묶음 가운데 이름에 '주사'가 든 첫 묶음의 { key: groupKey(codes, 묶음), name }", () => {
    const nerve = group('신경주사', ['INJ1', 'INJ2'], { out: ['XOUT'], cond: [{ code: 'INJ1', unless: ['PT1'] }] })
    const groups = [group('물리치료', ['PT1']), group('빈 주사', []), nerve, group('관절주사', ['INJ3'])]
    expect(defaultInjGroup(groups)).toEqual({ key: groupKey(nerve.codes, nerve), name: '신경주사' })
    // 빼는 처방·조건까지 열쇠에 든다
    expect(defaultInjGroup(groups)!.key).not.toBe(groupKey(nerve.codes))
  })

  it("AC-8202.5: '주사'가 든 처방 묶음이 없으면 처방이 든 첫 묶음", () => {
    const manual = group('도수', ['MAN1'])
    expect(defaultInjGroup([group('주사', []), manual, group('물리', ['PT1'])])).toEqual({ key: groupKey(manual.codes, manual), name: '도수' })
  })

  it('AC-8202.5: 처방이 든 묶음이 없으면 null', () => {
    expect(defaultInjGroup([])).toBeNull()
    expect(defaultInjGroup([group('주사', []), group('도수', [])])).toBeNull()
  })
})

describe('AC-8302.3 injGroupChoice · saveInjGroup: 저장 묶음(고른 묶음 → 기본 규칙)', () => {
  const nerve = group('신경주사', ['INJ1', 'INJ2'])
  const block = group('block', ['BLK1'], { out: ['XOUT'], cond: [{ code: 'BLK1', unless: ['PT1'] }] })
  const emptyPick = group('빈 묶음', [])
  const groups = [group('물리치료', ['PT1']), emptyPick, nerve, block]

  it('AC-8302.3: 고른 묶음 id가 처방이 든 묶음에 있으면 그 줄이다(이름에 주사가 없어도, 앞에 주사 묶음이 있어도)', () => {
    expect(injGroupChoice(groups, 'g-block')).toBe(block)
    expect(saveInjGroup(groups, 'g-block')).toEqual({ key: groupKey(block.codes, block), name: 'block' })
    // 빼는 처방·조건까지 열쇠에 든다
    expect(saveInjGroup(groups, 'g-block')!.key).not.toBe(groupKey(block.codes))
  })

  it("AC-8302.3: 고른 묶음이 null이면 기본 규칙(이름에 '주사'가 든 처방 묶음 → 처방이 든 첫 묶음)", () => {
    expect(injGroupChoice(groups, null)).toBe(nerve)
    expect(saveInjGroup(groups, null)).toEqual({ key: groupKey(nerve.codes, nerve), name: '신경주사' })
    const manual = group('도수', ['MAN1'])
    expect(injGroupChoice([group('주사', []), manual, block], null)).toBe(manual)
  })

  it('AC-8302.3: 고른 묶음이 지워졌거나(목록에 없음) 처방이 비었으면 기본 규칙이다', () => {
    expect(injGroupChoice(groups, 'g-gone')).toBe(nerve)
    expect(injGroupChoice(groups, 'g-빈 묶음')).toBe(nerve)
    expect(saveInjGroup(groups, 'g-빈 묶음')).toEqual(saveInjGroup(groups, null))
  })

  it('AC-8302.3: 처방이 든 묶음이 없으면 고른 묶음이 있어도 null', () => {
    expect(injGroupChoice([], 'g-block')).toBeNull()
    expect(injGroupChoice([group('block', [])], 'g-block')).toBeNull()
    expect(saveInjGroup([group('block', [])], 'g-block')).toBeNull()
    expect(saveInjGroup([], null)).toBeNull()
  })

  it('AC-8302.3: defaultInjGroup(groups)는 saveInjGroup(groups, null)과 같다(inj-save 동작 그대로)', () => {
    const cases: StatsRxGroup[][] = [groups, [], [emptyPick], [group('도수', ['MAN1']), block], [block, nerve]]
    for (const list of cases) expect(defaultInjGroup(list)).toEqual(saveInjGroup(list, null))
  })
})

describe('AC-1906.1 otherInjGroups: 저장 묶음 밖 처방 든 묶음', () => {
  const nerve = group('신경주사', ['INJ1', 'INJ2'])
  const block = group('block', ['BLK1'], { out: ['XOUT'], cond: [{ code: 'BLK1', unless: ['PT1'] }] })
  const pt = group('물리치료', ['PT1'])
  const manual = group('도수', ['MAN1'])
  const keyOf = (one: StatsRxGroup) => groupKey(one.codes, one)

  it('AC-1906.1: 처방이 든 묶음 가운데 저장 묶음(고른 묶음)을 뺀 { key: groupKey(codes, 묶음), name }이 목록 차례로 온다', () => {
    const groups = [pt, group('빈 묶음', []), nerve, block, manual]
    expect(otherInjGroups(groups, 'g-block')).toEqual([
      { key: keyOf(pt), name: '물리치료' },
      { key: keyOf(nerve), name: '신경주사' },
      { key: keyOf(manual), name: '도수' },
    ])
    // 빼는 처방·조건까지 열쇠에 든다
    expect(otherInjGroups([block, nerve], 'g-신경주사')).toEqual([{ key: keyOf(block), name: 'block' }])
    expect(keyOf(block)).not.toBe(groupKey(block.codes))
  })

  it('AC-1906.1: 고른 묶음이 null·지워짐·처방 빔이면 기본 규칙의 저장 묶음(이름에 주사가 든 첫 묶음)을 뺀다', () => {
    const groups = [pt, group('빈 묶음', []), nerve, block]
    const others = [
      { key: keyOf(pt), name: '물리치료' },
      { key: keyOf(block), name: 'block' },
    ]
    expect(otherInjGroups(groups, null)).toEqual(others)
    expect(otherInjGroups(groups, 'g-gone')).toEqual(others)
    expect(otherInjGroups(groups, 'g-빈 묶음')).toEqual(others)
    // 주사 묶음이 없으면 처방이 든 첫 묶음이 저장 묶음
    expect(otherInjGroups([group('빈 주사', []), manual, pt], null)).toEqual([{ key: keyOf(pt), name: '물리치료' }])
  })

  it('AC-1906.1: 열쇠가 같은 묶음은 처음 것만 오고, 저장 묶음과 열쇠가 같은 묶음은 오지 않는다', () => {
    const twinOfNerve = group('신경주사 2', ['INJ2', 'INJ1']) // 처방 차례만 달라 열쇠가 같다
    const twinOfPt = group('물리 사본', ['PT1'], { id: 'g-pt-copy' })
    expect(keyOf(twinOfNerve)).toBe(keyOf(nerve))
    expect(keyOf(twinOfPt)).toBe(keyOf(pt))
    expect(otherInjGroups([nerve, pt, twinOfNerve, twinOfPt, manual], 'g-신경주사')).toEqual([
      { key: keyOf(pt), name: '물리치료' },
      { key: keyOf(manual), name: '도수' },
    ])
  })

  it('AC-1906.1: 저장 묶음 열쇠는 결과에 없고 결과 열쇠는 서로 다르다', () => {
    const groups = [pt, nerve, block, manual, group('물리 사본', ['PT1'])]
    for (const chosen of [null, 'g-block', 'g-도수', 'g-물리치료']) {
      const saved = saveInjGroup(groups, chosen)!
      const others = otherInjGroups(groups, chosen)
      expect(others.map((one) => one.key)).not.toContain(saved.key)
      expect(new Set(others.map((one) => one.key)).size).toBe(others.length)
      expect(others).toHaveLength(3)
    }
  })

  it('AC-1906.1: 저장 묶음이 없으면(처방이 든 묶음이 없음) 빈 목록', () => {
    expect(otherInjGroups([], null)).toEqual([])
    expect(otherInjGroups([], 'g-block')).toEqual([])
    expect(otherInjGroups([group('주사', []), group('도수', [])], 'g-도수')).toEqual([])
  })

  it('AC-1906.1: 처방이 든 묶음이 저장 묶음 하나뿐이면 빈 목록', () => {
    expect(otherInjGroups([group('빈 묶음', []), nerve], null)).toEqual([])
    expect(otherInjGroups([nerve], 'g-신경주사')).toEqual([])
  })
})

describe('AC-8202.5 saveRowsOf: 장마다 보낼 줄', () => {
  it('AC-8202.5: { month, grp: key, loaded_to: page.month.to, page: { v: 1, group: name, ...page } }', () => {
    const pages = [page('2026-11', '2026-11-20'), page('2026-10')]
    const rows = saveRowsOf(pages, { key: KEY, name: '신경주사' })
    expect(rows).toEqual([
      { month: '2026-11', grp: KEY, loaded_to: '2026-11-20', page: { v: 1, group: '신경주사', ...pages[0]! } },
      { month: '2026-10', grp: KEY, loaded_to: '2026-10-31', page: { v: 1, group: '신경주사', ...pages[1]! } },
    ])
    // 만든 몸은 저장 검사를 넘는다
    for (const row of rows) expect(validateInjWeekSave(row.page)).toEqual(row.page)
  })

  it('AC-8202.5: 장이 없으면 빈 목록', () => {
    expect(saveRowsOf([], { key: KEY, name: '주사' })).toEqual([])
  })

  it('AC-8202.2: 저장 크기 한도는 표 check와 같은 65,536바이트, 통계 탭은 가장 새 13달(TAB_SAVE_MONTHS)', () => {
    expect(INJ_SAVE_MAX_BYTES).toBe(65_536)
    expect(TAB_SAVE_MONTHS).toBe(13)
  })
})

// ── 가짜 묻기: 불러온 범위 RANGE, 고를 수 있는 달 AVAILABLE. 달 목록이 비면 기본 달 하나의 장(Worker와 같음) ──
const RANGE: DateRange = { from: '2026-06-01', to: '2026-11-20' }
const AVAILABLE = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
const FALLBACK = '2026-10'

function fakeAsk(answer?: (months: readonly string[], n: number) => InjWeekView | Promise<InjWeekView>) {
  const asked: { months: string[]; group: string }[] = []
  const ready = (months: readonly string[]): InjWeekView => {
    const wanted = months.length > 0 ? months : [FALLBACK]
    return { kind: 'ready', range: RANGE, available: AVAILABLE, pages: wanted.filter((m) => AVAILABLE.includes(m)).map((m) => page(m, m === '2026-11' ? '2026-11-20' : undefined)) }
  }
  const ask: InjWeekAskFn = async (request) => {
    asked.push({ months: [...request.months], group: request.group })
    return answer === undefined ? ready(request.months) : answer(request.months, asked.length)
  }
  return { ask, asked, ready }
}

const monthsOf = (pages: readonly InjWeekPage[]) => pages.map((one) => one.month.month)

describe('AC-8202.6 collectInjPages: 장 모으기', () => {
  it('AC-8202.6: { newest: N }이면 달 목록 없이 한 번 물어 available을 받고 가장 새 N달을 새것부터 한 달씩 물어 모은다', async () => {
    const { ask, asked } = fakeAsk()
    const pages = await collectInjPages(ask, KEY, { newest: 3 })
    expect(asked).toEqual([
      { months: [], group: KEY },
      { months: ['2026-11'], group: KEY },
      { months: ['2026-10'], group: KEY },
      { months: ['2026-09'], group: KEY },
    ])
    // 첫 묻기의 기본 달 장은 쓰지 않는다(겹치지 않음)
    expect(monthsOf(pages)).toEqual(['2026-11', '2026-10', '2026-09'])
    expect(pages[0]!.month.to).toBe('2026-11-20') // 덜 불러온 이번 달도 그대로
  })

  it('AC-8202.6: N이 available보다 크면 available 전부를 새것부터', async () => {
    const { ask, asked } = fakeAsk()
    const pages = await collectInjPages(ask, KEY, { newest: TAB_SAVE_MONTHS })
    expect(asked).toHaveLength(1 + AVAILABLE.length)
    expect(monthsOf(pages)).toEqual([...AVAILABLE].reverse())
  })

  it.each([{ kind: 'none' }, { kind: 'old-helper' }, { kind: 'no-group' }] as const)('AC-8202.6: 첫 답이 ready가 아니면($kind) 더 묻지 않고 빈 목록', async (view) => {
    const { ask, asked } = fakeAsk(() => view)
    await expect(collectInjPages(ask, KEY, { newest: 3 })).resolves.toEqual([])
    expect(asked).toHaveLength(1)
  })

  it('AC-8202.6: { months }이면 달 목록 묻기 없이 그 달들을 한 달씩 묻는다', async () => {
    const { ask, asked } = fakeAsk()
    const pages = await collectInjPages(ask, KEY, { months: ['2026-09', '2026-10', '2026-11'] })
    expect(asked).toEqual([
      { months: ['2026-09'], group: KEY },
      { months: ['2026-10'], group: KEY },
      { months: ['2026-11'], group: KEY },
    ])
    expect(monthsOf(pages)).toEqual(['2026-09', '2026-10', '2026-11'])
  })

  it('AC-8202.6: 답이 ready가 아닌 달은 빼고 나머지는 모은다', async () => {
    const { ready } = fakeAsk()
    const answer = (months: readonly string[]): InjWeekView => (months[0] === '2026-10' ? { kind: 'none' } : ready(months))
    const pages = await collectInjPages(fakeAsk(answer).ask, KEY, { months: ['2026-09', '2026-10', '2026-11'] })
    expect(monthsOf(pages)).toEqual(['2026-09', '2026-11'])
  })

  it('AC-8202.6: 묻기 앞에 alive()가 거짓이면 묻지 않고 빈 목록', async () => {
    const { ask, asked } = fakeAsk()
    await expect(collectInjPages(ask, KEY, { newest: 3 }, () => false)).resolves.toEqual([])
    await expect(collectInjPages(ask, KEY, { months: ['2026-10'] }, () => false)).resolves.toEqual([])
    expect(asked).toEqual([])
  })

  it('AC-8202.6: 답을 받은 뒤 alive()가 거짓이 되면 그 답도 쓰지 않고 더 묻지 않으며, 모은 것까지 버리고 빈 목록', async () => {
    let live = true
    const { ready } = fakeAsk()
    const { ask, asked } = fakeAsk((months, n) => {
      if (n === 3) live = false // 세 번째 답(두 번째 달)을 기다리는 사이 새 불러오기
      return ready(months)
    })
    await expect(collectInjPages(ask, KEY, { newest: 3 }, () => live)).resolves.toEqual([])
    expect(asked).toHaveLength(3)
  })

  it('AC-8202.6: 달 목록 답을 받은 뒤 alive()가 거짓이면 한 달씩 묻지 않는다', async () => {
    let live = true
    const { ready } = fakeAsk()
    const { ask, asked } = fakeAsk((months) => {
      live = false
      return ready(months)
    })
    await expect(collectInjPages(ask, KEY, { newest: 3 }, () => live)).resolves.toEqual([])
    expect(asked).toHaveLength(1)
  })

  it('AC-8202.6: alive()가 늘 참이면 alive가 없는 것과 같다', async () => {
    const { ask } = fakeAsk()
    expect(monthsOf(await collectInjPages(ask, KEY, { months: ['2026-11'] }, () => true))).toEqual(['2026-11'])
  })

  it('AC-8202.6: 묻기 실패는 그대로 던진다', async () => {
    const failure = new Error('Worker가 멈췄어요')
    const { ready } = fakeAsk()
    const { ask } = fakeAsk((months, n) => (n === 2 ? Promise.reject(failure) : ready(months)))
    await expect(collectInjPages(ask, KEY, { newest: 3 })).rejects.toBe(failure)
    await expect(collectInjPages(fakeAsk(() => Promise.reject(failure)).ask, KEY, { months: ['2026-10'] })).rejects.toBe(failure)
  })
})

describe('AC-8202.7 savedAsk: 저장본으로 답하는 묻기', () => {
  const rows = [savedRow('2026-09'), savedRow('2026-10'), savedRow('2026-11', '2026-11-20')]

  it('AC-8202.7: 답은 ready이고 available = 저장된 달(오래된 차례), range = 첫 달 1일 ~ 가장 늦은 loaded_to', async () => {
    const view = await savedAsk(rows)({ months: ['2026-10'], group: 'saved' })
    expect(view).toEqual({ kind: 'ready', range: { from: '2026-09-01', to: '2026-11-20' }, available: ['2026-09', '2026-10', '2026-11'], pages: [rows[1]!.page] })
  })

  it('AC-8202.7: 줄 차례가 섞여 와도 available은 오래된 차례다', async () => {
    const view = await savedAsk([rows[2]!, rows[0]!, rows[1]!])({ months: [], group: 'saved' })
    expect(view.kind === 'ready' && view.available).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(view.kind === 'ready' && view.range).toEqual({ from: '2026-09-01', to: '2026-11-20' })
  })

  it('AC-8202.7: 장 = 묻은 달 가운데 저장된 달의 장(묻은 차례, 저장 안 된 달은 뺌)', async () => {
    const view = await savedAsk(rows)({ months: ['2026-08', '2026-09', '2026-10', '2026-11'], group: 'saved' })
    expect(view.kind === 'ready' && view.pages).toEqual([rows[0]!.page, rows[1]!.page, rows[2]!.page])
    const outside = await savedAsk(rows)({ months: ['2026-12'], group: 'saved' })
    expect(outside).toEqual({ kind: 'ready', range: { from: '2026-09-01', to: '2026-11-20' }, available: ['2026-09', '2026-10', '2026-11'], pages: [] })
  })

  it('AC-8202.7: 달 목록이 비면 loaded_to가 말일인 가장 새 달의 장 하나', async () => {
    const view = await savedAsk(rows)({ months: [], group: 'saved' })
    expect(view.kind === 'ready' && view.pages).toEqual([rows[1]!.page])
  })

  it('AC-8202.7: 말일까지 저장된 달이 없으면 가장 새 달의 장 하나', async () => {
    const partial = [savedRow('2026-10', '2026-10-20'), savedRow('2026-11', '2026-11-20')]
    const view = await savedAsk(partial)({ months: [], group: 'saved' })
    expect(view.kind === 'ready' && view.pages).toEqual([partial[1]!.page])
  })

  it('AC-8202.7: 묶음 열쇠는 보지 않는다(저장할 때 쓴 묶음의 장)', async () => {
    const a = await savedAsk(rows)({ months: ['2026-09'], group: 'saved' })
    const b = await savedAsk(rows)({ months: ['2026-09'], group: KEY })
    expect(b).toEqual(a)
  })

  it('AC-8202.7: 줄이 없으면 none(카드는 줄 0이면 묻지 않는다)', async () => {
    await expect(savedAsk([])({ months: [], group: 'saved' })).resolves.toEqual({ kind: 'none' })
  })
})
