import { describe, expect, it, vi } from 'vitest'
import { compareWant, type AnySpan } from '@/components/admin/compare/stats/period'
import { comparePlan, stepsOf, type ReadStep } from '@/components/admin/compare/stats/plan'
import { compareTab, exceptionsOf, faceOf, serve, sharedUis, tabBoard, TEST_TODAY, testClinic, type FakeClinic } from '@/components/admin/compare/stats/testParts'
import { cardModel } from '@/components/stats/board/models'
import { BOARD_ITEMS, BOARD_TABS, itemById } from '@/components/stats/board/registry'
import { addDays, addMonths, diffDays, monthOf } from '@/lib/analytics/dates'
import type { AskHospital } from '@/lib/mediai/numbers/types'
import { MediaiError } from '@/lib/storage/mediai'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { BoardCtx, BoardTabId, ItemId, PeerMedian } from '@/types/statsBoard'
import { createLoader, type LoadMore, type LoadReads, type ReadyState } from './load'
import { YOY } from './when'

// 병원 하나의 탭 하나 읽기(spec mediai-stats REQ-13502 · REQ-13503, design.md 5절). 지어낸 의원(compare/stats/testParts.ts)의 줄로 답하는 가짜 읽기다.
// 같은 줄로 만든 통계 탭 길(tabBoard)과 카드를 견주고, 무엇을 부르고 무엇을 부르지 않는지 센다

const server = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => server.client }))

const SLOW = 300_000
const TABS = BOARD_TABS.map((tab) => tab.id)
const month = (value: string): AnySpan => ({ kind: 'month', month: value })
const NOV = month('2026-11')
const Q30: AnySpan = { kind: 'q30d' }
const WEEK: AnySpan = { kind: 'range', from: '2026-11-02', to: '2026-11-08' }
const JAN15 = '2027-01-15'
const MEDIANS: PeerMedian[] = [{ metric: 'visits', median: 120, n: 5 }]
const FAILED = expect.objectContaining({ name: 'MediaiError', code: 'E-MEDIAI-NUMBERS' })

const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const hospitalOf = ({ hospital }: FakeClinic): AskHospital => ({ id: hospital.id, name: hospital.name, mine: hospital.own })
/** 원장 계정이 묻는 자기 병원(병원 id 없이 RLS로 읽는 길) */
const DIRECTOR: AskHospital = { id: null, name: '지어낸 가온의원', mine: true }
/** 카드가 읽는 것 모두(손잡이 함수는 빠진다) */
const faceOfState = ({ data, picks, saved, savedEnd, monthsEnd }: ReadyState) => copy({ data, picks, saved, savedEnd, monthsEnd })
const planIds = (tab: BoardTabId, span: AnySpan, today = TEST_TODAY, yoy = false) => comparePlan(tab, span, today, { yoy }).map((step) => step.id)

/** 가짜 읽기: 무엇을 불렀는지 적고(의원|읽기), 자르지 않은 저장본을 한꺼번에 몇 개 부르는지 센다 */
function fake(clinics: readonly FakeClinic[], broken: (call: string) => boolean = () => false) {
  const calls: string[] = []
  const full = { now: 0, most: 0 }
  const of = (id: string) => clinics.find(({ hospital }) => hospital.id === id)!
  async function give<T>(call: string, rows: () => T[]): Promise<T[]> {
    calls.push(call)
    await new Promise((resolve) => setTimeout(resolve, 0))
    if (broken(call)) throw new Error('가짜 실패(안쪽 글)')
    return rows()
  }
  const step = (id: string, one: object, name: string) => give(`${id}|${name}`, () => serve(of(id), { id: name, ...one } as ReadStep))
  const reads: LoadReads = {
    admin: async (kind, ids, from, to) => {
      const fn = kind === 'clinic_emr' ? 'admin_uis_rows' : 'admin_rows'
      const rows = await step(ids.join(), { fn, kind, from, to }, `${fn}|${kind}|${from}|${to}`)
      return rows.map((row) => ({ hospitalId: ids[0]!, row: row as Record<string, unknown> }))
    },
    compare: (kind, id, from, to) => step(id, { fn: 'compare', kind, from, to }, `compare|${kind}|${from}|${to}`),
    snapshot: async (id, key, part) => (await step(id, { fn: 'snapshot', key, part }, `snapshot|${key}|${part}`)) as SavedSnapshotRow[],
    board: async (id, key) => {
      full.most = Math.max(full.most, (full.now += 1))
      try {
        return await give(`${id}|board|${key}`, () => copy(of(id).snapshots.filter((row) => row.part === 'board' && row.key === key)))
      } finally {
        full.now -= 1
      }
    },
    peers: (key) => give(`peers|${key}`, () => copy(MEDIANS)),
  }
  /** 지금까지 부른 것을 주고 비운다 */
  const taken = () => calls.splice(0)
  return { reads, calls, taken, full }
}

const idsIn = (clinic: FakeClinic, ids: readonly string[]) => ids.map((id) => `${clinic.hospital.id}|${id}`)

/** 지어낸 의원의 줄을 그 오늘의 어제까지로 민다(저장본은 옛 오늘 것이라 뺀다) — when.test.ts의 until과 같은 방법 */
function until(clinic: FakeClinic, today: string): FakeClinic {
  const days = diffDays(TEST_TODAY, today)
  const months = Array.from({ length: 12 }, (_, i) => i).find((n) => addMonths(monthOf(TEST_TODAY), n) === monthOf(today))!
  return {
    ...clinic,
    snapshots: [],
    days: clinic.days.map((row) => ({ ...row, day: addDays(row.day, days) })),
    sales: clinic.sales.map((row) => ({ ...row, date: addDays(row.date, days) })),
    appts: clinic.appts.map((row) => ({ ...row, day: addDays(row.day, days) })),
    monthCodes: clinic.monthCodes.map((row) => ({ ...row, month: addMonths(row.month, months) })),
    adCosts: clinic.adCosts.map((row) => ({ ...row, month: addMonths(row.month, months) })),
  }
}

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const YEAR: BoardCtx = { ...ALL, cmp: 'yoy' }
const howsOf = (id: ItemId, span: AnySpan) => exceptionsOf(id, span).map((one) => one.how)

describe('AC-13503.1 관리자가 물은 병원의 그 통계가 든 탭만 읽는다', () => {
  it.each(TABS.flatMap((tab) => [NOV, Q30, WEEK].map((span) => [tab, span.kind, span] as const)))(
    'AC-13503.1: %s · %s — 의원 비교가 읽는 줄만 한 번씩 읽고 같은 자료를 만든다',
    async (tab, _kind, span) => {
      const clinic = testClinic('many')
      const { reads, calls } = fake([clinic])
      const state = await createLoader(reads)(hospitalOf(clinic), tab, span, TEST_TODAY)
      expect([...calls].sort()).toEqual(idsIn(clinic, planIds(tab, span)).sort())
      expect(faceOfState(state)).toEqual(faceOfState(compareTab(clinic, tab, span)))
    },
    SLOW,
  )

  it('AC-13503.1: 89개 카드의 숫자 · 글이 통계 탭과 같다(의원 비교가 정한 예외는 그대로)', async () => {
    const clinic = testClinic('many')
    const load = createLoader(fake([clinic]).reads)
    const [real, same] = [tabBoard(clinic, NOV).data, tabBoard(clinic, NOV, { same: true }).data]
    let compared = 0
    for (const item of BOARD_ITEMS) {
      const hows = howsOf(item.id, NOV)
      if (hows.includes('other')) continue
      const { data } = await load(hospitalOf(clinic), item.tab, NOV, TEST_TODAY)
      expect(copy(faceOf(cardModel(item, data, ALL), hows)), item.id).toEqual(copy(faceOf(cardModel(item, hows.includes('same-data') ? same : real, ALL), hows)))
      compared += 1
    }
    expect(compared).toBe(86) // 89 − 값이 다르다고 정한 셋(c85 · c77 · c92)
  }, SLOW)

  it('AC-13503.1: 의원 종류를 먼저 읽고, 그 답이 온 뒤에 나머지를 함께 부른다', async () => {
    const clinic = testClinic('many')
    const { reads, calls } = fake([clinic])
    let open = () => {}
    const gate = new Promise<void>((resolve) => (open = resolve))
    const answer = createLoader({ ...reads, admin: async (...args) => (args[0] === 'clinic_emr' && (await gate), reads.admin(...args)) })(hospitalOf(clinic), 'summary', NOV, TEST_TODAY)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(calls).toEqual([])
    open()
    await answer
    expect(calls[0]).toBe(`h-many|admin_uis_rows|clinic_emr|${TEST_TODAY}|${TEST_TODAY}`)
    expect(calls).toHaveLength(planIds('summary', NOV).length)
  }, SLOW)

  it('AC-13503.1: 한 번 읽은 것은 다시 읽지 않고, 다른 탭 · 기간은 모자란 것만, 다른 병원은 따로 읽는다', async () => {
    const [many, late] = [testClinic('many'), testClinic('late')]
    const { reads, taken } = fake([many, late])
    const load = createLoader(reads)
    const first = await load(hospitalOf(many), 'summary', NOV, TEST_TODAY)
    const read = new Set(taken())
    const again = await load(hospitalOf(many), 'summary', NOV, TEST_TODAY)
    expect(taken()).toEqual([])
    expect(faceOfState(again)).toEqual(faceOfState(first))

    await load(hospitalOf(many), 'rx', NOV, TEST_TODAY)
    const more = idsIn(many, planIds('rx', NOV)).filter((one) => !read.has(one))
    expect(more.length).toBeGreaterThan(0)
    expect(taken().sort()).toEqual(more.sort())

    await load(hospitalOf(late), 'summary', NOV, TEST_TODAY)
    expect(taken().sort()).toEqual(idsIn(late, planIds('summary', NOV)).sort())
    // 새로 만든 것(화면을 다시 열었을 때)은 아무것도 기억하지 않는다
    await createLoader(reads)(hospitalOf(many), 'summary', NOV, TEST_TODAY)
    expect(taken()).toHaveLength(read.size)
  }, SLOW)

  it('AC-13503.1: 함께 물은 두 통계가 같은 읽기를 쓰면 가는 중인 답을 함께 기다린다', async () => {
    const clinic = testClinic('many')
    const { reads, calls } = fake([clinic])
    const load = createLoader(reads)
    await Promise.all([load(hospitalOf(clinic), 'summary', NOV, TEST_TODAY), load(hospitalOf(clinic), 'revenue', NOV, TEST_TODAY)])
    expect(new Set(calls).size).toBe(calls.length)
  }, SLOW)

  it('AC-13503.1: 어느 읽기 하나라도 실패하면 반쪽 숫자 대신 실패이고, 다시 물으면 실패한 것만 다시 부른다', async () => {
    const clinic = testClinic('many')
    const more: LoadMore = { full: true, year: true, codes: true, peers: true }
    const whole = fake([clinic])
    await createLoader(whole.reads)(hospitalOf(clinic), 'summary', NOV, TEST_TODAY, more)
    expect(new Set(whole.calls).size).toBeGreaterThan(20)
    for (const one of whole.calls) {
      let down = true
      const { reads, taken } = fake([clinic], (call) => down && call === one)
      const load = createLoader(reads)
      const failed = await load(hospitalOf(clinic), 'summary', NOV, TEST_TODAY, more).catch((error: unknown) => error)
      expect(failed, one).toEqual(FAILED)
      expect(failed).toBeInstanceOf(MediaiError)
      expect(String(failed), one).not.toContain('안쪽 글')
      const tried = taken()
      down = false
      await load(hospitalOf(clinic), 'summary', NOV, TEST_TODAY, more)
      const left = whole.calls.filter((call) => call === one || !tried.includes(call))
      expect(taken().sort(), one).toEqual(left.sort())
    }
  }, SLOW)

  it('AC-13503.1 · AC-18119.6: 의사랑 병원이면 의사랑에 있는 것만(올린 저장본 · 처방량) 부른다. 처방 줄 · 처방 이름은 부르지 않고, 저장본이 없으면 가운데값도 부르지 않는다', async () => {
    const clinic = testClinic('uis')
    for (const tab of TABS) {
      const { reads, calls, taken } = fake([clinic])
      const plain = await createLoader(reads)({ ...hospitalOf(clinic), mine: true }, tab, NOV, TEST_TODAY, { peers: true })
      expect(taken().sort(), tab).toEqual(idsIn(clinic, stepsOf(comparePlan(tab, NOV, TEST_TODAY), 'uisarang').map((step) => step.id)).sort())
      const state = await createLoader(reads)({ ...hospitalOf(clinic), mine: true }, tab, NOV, TEST_TODAY, { full: true, year: true, codes: true, peers: true })
      expect(calls.join('\n')).not.toMatch(/rx_codes|day_groups|sales_code|^peers/m)
      for (const one of [plain, state]) expect(faceOfState(one), tab).toEqual(faceOfState(compareTab(clinic, tab, NOV)))
    }
  }, SLOW)

  it('AC-18119.6: 저장본을 올린 의사랑 병원은 의원 비교와 같은 자료이고, 자기 병원이면 다른 정형외과 가운데값(c92)도 읽는다', async () => {
    const clinic = sharedUis()
    const { reads, taken } = fake([clinic])
    const state = await createLoader(reads)(hospitalOf(clinic), 'summary', NOV, TEST_TODAY, { peers: true })
    expect(state.saved).toBe('ready')
    expect(faceOfState(state)).toEqual(faceOfState(compareTab(clinic, 'summary', NOV)))
    expect(taken().filter((call) => call.startsWith('peers'))).toEqual([])
    const mine = await createLoader(reads)({ ...hospitalOf(clinic), mine: true }, 'summary', NOV, TEST_TODAY, { peers: true })
    expect(taken().filter((call) => call.startsWith('peers'))).toEqual(['peers|m11'])
    expect(cardModel(itemById('c92')!, mine.data, ALL).kind).toBe('ok')
  }, SLOW)

  it('AC-13503.1: 원장 계정(병원 id 없음)이면 어떤 읽기도 부르지 않고 실패다', async () => {
    const { reads, calls } = fake([testClinic('many')])
    for (const tab of TABS) {
      for (const more of [{}, { full: true, year: true, yoy: true, codes: true, peers: true }]) {
        await expect(createLoader(reads)(DIRECTOR, tab, NOV, TEST_TODAY, more)).rejects.toEqual(FAILED)
      }
    }
    expect(calls).toEqual([])
  })
})

describe('AC-13503.2 원장님 · 처방으로 나눈 숫자', () => {
  const CODES = ['MT200', 'INJ10', 'PT010', '645300120']
  /** 처방 코드로 나누면 통계 탭과 같은 숫자를 낼 자료가 없는 둘(design.md 5절) — 나눌 수 없다는 글로 답한다 */
  const NO_CODE: readonly ItemId[] = ['c88', 'c52']
  /** 올해 · 달마다 카드 */
  const YEARLY: readonly ItemId[] = ['c88', 'c89']

  it.each([NOV, Q30].map((span) => [span.kind, span] as const))('AC-13503.2: 통계 탭에서 그 원장님 · 처방을 고른 것과 같다(%s)', async (_kind, span) => {
    const clinic = testClinic('many')
    const load = createLoader(fake([clinic]).reads)
    const [real, same] = [tabBoard(clinic, span).data, tabBoard(clinic, span, { same: true }).data]
    const { doctors, groups } = real.clinic
    const picks: BoardCtx[] = [
      ...doctors.map(({ code }) => ({ ...ALL, doc: code })),
      ...groups.map(({ key }) => ({ ...ALL, rx: { kind: 'group' as const, key } })),
      ...CODES.map((code) => ({ ...ALL, rx: { kind: 'code' as const, code } })),
      { ...ALL, doc: doctors[0]!.code, rx: { kind: 'code', code: 'MT200' } },
    ]
    expect([doctors.length, groups.length]).toEqual([3, 4])
    const split = new Set<ItemId>()
    for (const item of BOARD_ITEMS) {
      const hows = howsOf(item.id, span)
      for (const ctx of picks) {
        const want = cardModel(item, hows.includes('same-data') ? same : real, ctx)
        if (want.kind === 'dim' || (ctx.rx.kind === 'code' && NO_CODE.includes(item.id))) continue
        const { data } = await load(hospitalOf(clinic), item.tab, span, TEST_TODAY, { full: true, year: YEARLY.includes(item.id) })
        expect(copy(faceOf(cardModel(item, data, ctx), hows)), `${item.id} ${JSON.stringify(ctx)}`).toEqual(copy(faceOf(want, hows)))
        if (want.kind === 'ok') split.add(item.id)
      }
    }
    for (const id of ['c88', 'c89', 'c52', 'c46', 'c77', 'c32', 'c33', 'cRX'] as ItemId[]) expect([...split], id).toContain(id)
  }, SLOW)

  it('AC-13503.2: 자르지 않은 저장본은 나눌 때만 부르고, 그 병원의 그 기간 하나와 m01~m12를 세 개씩 부른다', async () => {
    const clinic = testClinic('many')
    const { reads, taken, full } = fake([clinic])
    const load = createLoader(reads)
    await load(hospitalOf(clinic), 'retention', NOV, TEST_TODAY)
    expect(taken().filter((call) => call.includes('|board|'))).toEqual([])
    // 재방문 탭: 기간 조각 · 이름 조각이 같은 한 줄이고, 열두 달 조각의 m11도 그 줄이다
    const want = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12'].map((key) => `h-many|board|${key}`)
    await load(hospitalOf(clinic), 'retention', NOV, TEST_TODAY, { full: true })
    expect(taken().sort()).toEqual(want)
    expect(full.most).toBeGreaterThan(1)
    expect(full.most).toBeLessThanOrEqual(4) // 기간 하나 + 달 셋
    // 다른 탭의 열두 달 조각은 같은 줄이라 다시 부르지 않는다
    await load(hospitalOf(clinic), 'ops', NOV, TEST_TODAY, { full: true })
    expect(taken().filter((call) => call.includes('|board|'))).toEqual([])
    // 자른 것과 자르지 않은 것은 따로 기억한다
    await load(hospitalOf(clinic), 'retention', NOV, TEST_TODAY)
    expect(taken()).toEqual([])
  }, SLOW)

  it('AC-13503.2: 나눌 때는 원장님 목록이 차고, 처방 이름표는 codes를 줄 때만 rx_codes를 읽어 찬다', async () => {
    const clinic = testClinic('many')
    const { reads, taken } = fake([clinic])
    const load = createLoader(reads)
    const cut = await load(hospitalOf(clinic), 'summary', NOV, TEST_TODAY)
    expect(cut.data.slices.rx.names['code:MT200']).toBeUndefined()
    const whole = await load(hospitalOf(clinic), 'summary', NOV, TEST_TODAY, { full: true })
    expect(whole.data.clinic.doctors.map(({ name }) => name)).toEqual(tabBoard(clinic, NOV).data.clinic.doctors.map(({ name }) => name))
    expect(whole.data.clinic.doctors).toHaveLength(3)
    taken()
    const named = await load(hospitalOf(clinic), 'summary', NOV, TEST_TODAY, { full: true, codes: true })
    expect(taken().sort()).toEqual(idsIn(clinic, planIds('rx', NOV).filter((id) => id.startsWith('compare|rx_codes|'))).sort())
    const tab = tabBoard(clinic, NOV).data.slices.rx.names
    expect(named.data.slices.rx.names['code:MT200']).toBe(tab['code:MT200'])
    expect(named.data.slices.rx.names['code:MT200']).toMatch(/[가-힣]/)
    // 이름표를 더 읽어도 그 탭 카드는 그대로다
    for (const item of BOARD_ITEMS.filter(({ tab: id }) => id === 'summary')) expect(copy(cardModel(item, named.data, ALL)), item.id).toEqual(copy(cardModel(item, whole.data, ALL)))
  }, SLOW)

  it('AC-13503.2: 올해 · 달마다 카드를 나눌 때는 그 카드가 보는 열두 달의 처방 묶음 줄을 더 읽는다(1월이면 작년 2월부터)', async () => {
    for (const [today, from, to] of [[TEST_TODAY, '2026-01-01', '2026-12-11'], [JAN15, '2026-02-01', '2027-01-14']] as const) {
      const clinic = today === TEST_TODAY ? testClinic('many') : until(testClinic('many'), today)
      const { reads, calls } = fake([clinic])
      const { data } = await createLoader(reads)(hospitalOf(clinic), 'summary', month('2026-12'), today, { year: true })
      expect(calls).toContain(`h-many|compare|day_groups|${from}|${to}`)
      expect(calls.filter((call) => call.includes('|board|m'))).toHaveLength(12)
      expect(calls.join('\n')).not.toContain('snapshot|months|')
      const item = itemById('c88')!
      const tab = tabBoard(clinic, month('2026-12'), { today }).data
      for (const { key } of tab.clinic.groups) {
        const ctx: BoardCtx = { ...ALL, rx: { kind: 'group', key } }
        const want = cardModel(item, tab, ctx)
        expect(copy(cardModel(item, data, ctx)), `${today} ${key}`).toEqual(copy(want))
      }
      expect(tab.clinic.groups.some(({ key }) => cardModel(item, tab, { ...ALL, rx: { kind: 'group', key } }).kind === 'ok')).toBe(true)
    }
  }, SLOW)

  it('AC-13503.2: 날짜를 직접 고른 기간은 저장본이 없어 자르지 않은 저장본도 부르지 않는다(열두 달 조각만)', async () => {
    const clinic = testClinic('many')
    const { reads, calls } = fake([clinic])
    await createLoader(reads)(hospitalOf(clinic), 'summary', WEEK, TEST_TODAY, { full: true })
    expect(calls.filter((call) => call.includes('|board|'))).toEqual([])
  }, SLOW)
})

describe('AC-13502.4 작년과 견주기', () => {
  const DEC = month('2026-12')
  const LAST_YEAR = ['h-many|compare|day_lite|2025-12-01|2025-12-31', 'h-many|admin_rows|sales_days|2025-12-01|2025-12-31']

  it('AC-13502.4: 오늘이 1월 15일이면 작년 쪽 날(재작년 12월)까지 읽어 통계 탭과 같은 변화를 낸다', async () => {
    const clinic = until(testClinic('many'), JAN15)
    const [year, plain] = [fake([clinic]), fake([clinic])]
    const [load, loadPlain] = [createLoader(year.reads), createLoader(plain.reads)]
    const tab = tabBoard(clinic, DEC, { today: JAN15 }).data
    const changed: ItemId[] = []
    for (const item of BOARD_ITEMS.filter(({ id }) => YOY.has(id) && id !== 'c77')) {
      const before = await loadPlain(hospitalOf(clinic), item.tab, DEC, JAN15)
      const { data } = await load(hospitalOf(clinic), item.tab, DEC, JAN15, { yoy: true })
      const want = cardModel(item, tab, YEAR)
      expect(copy(faceOf(cardModel(item, data, YEAR), howsOf(item.id, DEC))), item.id).toEqual(copy(faceOf(want, howsOf(item.id, DEC))))
      if (JSON.stringify(cardModel(item, before.data, YEAR)) !== JSON.stringify(cardModel(item, data, YEAR))) changed.push(item.id)
    }
    // 작년을 묻지 않으면 그 날들을 읽지 않고, 그래서 작년과 견준 값이 달랐을 카드가 있다(이 시험이 빈 검사가 아님)
    expect(LAST_YEAR.filter((one) => year.calls.includes(one))).toEqual(LAST_YEAR)
    // 날 숫자는 운영 탭이 해마다 같은 달(c77) 때문에 늘 읽고, 매출은 달 하나면 매출 탭이 작년 같은 날들을 늘 읽는다(stats-restore AC-17701.7)
    expect(plain.calls).toContain(LAST_YEAR[1])
    // 매출 카드(c1 · c15)는 작년 매출을 늘 읽어 묻지 않아도 같고, 날 숫자 카드는 다르다
    expect(changed).toContain('c18')
    expect(changed).toContain('c19')
    expect(changed).not.toContain('c1')
  }, SLOW)

  it('AC-13502.4: 작년 쪽 줄만 더 부르고(이미 읽은 것은 그대로), 그 줄을 못 읽으면 반쪽 대신 실패다', async () => {
    const clinic = until(testClinic('many'), JAN15)
    const { reads, taken } = fake([clinic])
    const load = createLoader(reads)
    await load(hospitalOf(clinic), 'summary', DEC, JAN15)
    taken()
    await load(hospitalOf(clinic), 'summary', DEC, JAN15, { yoy: true })
    expect(taken().sort()).toEqual([...LAST_YEAR].sort())
    for (const one of LAST_YEAR) {
      await expect(createLoader(fake([clinic], (call) => call === one).reads)(hospitalOf(clinic), 'summary', DEC, JAN15, { yoy: true }), one).rejects.toEqual(FAILED)
    }
  }, SLOW)
})

describe('AC-13503.5 다른 정형외과와 견주기', () => {
  it('AC-13503.5: 자기 병원이고 저장본 열쇠인 기간이면 가운데값을 한 번 읽어 통계 탭과 같은 카드를 낸다', async () => {
    const clinic = testClinic('many')
    const { reads, calls } = fake([clinic])
    const load = createLoader(reads)
    for (const [span, key] of [[NOV, 'm11'], [Q30, 'q30d'], [{ kind: 'ytd' }, 'ytd']] as [AnySpan, string][]) {
      const { data } = await load(hospitalOf(clinic), 'summary', span, TEST_TODAY, { peers: true })
      const item = itemById('c92')!
      const want = cardModel(item, tabBoard(clinic, span).data, ALL)
      expect(want.kind).toBe('ok')
      expect(copy(cardModel(item, data, ALL)), key).toEqual(copy(want))
      await load(hospitalOf(clinic), 'summary', span, TEST_TODAY, { peers: true })
      expect(calls.filter((call) => call === `peers|${key}`)).toHaveLength(1)
    }
    expect(calls.filter((call) => call.startsWith('peers|'))).toHaveLength(3)
  }, SLOW)

  it('AC-13503.5: 다른 병원이거나 저장본이 없는 기간이거나 묻지 않았으면 가운데값을 읽지 않는다', async () => {
    const [many, late] = [testClinic('many'), testClinic('late')]
    const { reads, calls } = fake([many, late])
    const load = createLoader(reads)
    expect(hospitalOf(late).mine).toBe(false)
    await load(hospitalOf(late), 'summary', NOV, TEST_TODAY, { peers: true })
    expect(compareWant(WEEK, TEST_TODAY).kind).toBe('custom')
    await load(hospitalOf(many), 'summary', WEEK, TEST_TODAY, { peers: true })
    await load(hospitalOf(many), 'summary', month('2025-10'), TEST_TODAY, { peers: true })
    const { src } = await load(hospitalOf(many), 'summary', NOV, TEST_TODAY)
    expect(src.server.peers).toBeNull()
    expect(calls.filter((call) => call.startsWith('peers|'))).toEqual([])
  }, SLOW)
})

describe('AC-13503.1 · AC-13503.2 · AC-13503.5 실제로 부르는 서버 함수', () => {
  type Call = { fn: string; args: Record<string, unknown>; from: number | null }
  /** 저장본 줄을 표 칸 이름으로 */
  const stored = (row: SavedSnapshotRow) => ({ period_key: row.key, part: row.part, as_of: row.asOf, span: row.span, sig: row.sig, body: row.body, updated_at: row.updatedAt })

  /** 가짜 Supabase: 함수 이름과 인자를 적고 한 번에 1,000줄까지만 준다. broken이면 그 부름이 실패한다 */
  function connect(clinic: FakeClinic, broken: (call: Call) => boolean = () => false) {
    const calls: Call[] = []
    const rowsFor = (fn: string, args: Record<string, unknown>): unknown[] => {
      const wrap = (rows: unknown[]) => rows.map((row) => ({ hospital_id: clinic.hospital.id, row }))
      const { p_kind: kind, p_from: from, p_to: to, p_key: key, p_part: part } = args
      switch (fn) {
        case 'admin_rows':
        case 'admin_uis_rows':
          return wrap(serve(clinic, { id: '', fn, kind, from, to } as ReadStep))
        case 'admin_compare_rows':
          return wrap(serve(clinic, { id: '', fn: 'compare', kind, from, to } as ReadStep))
        case 'admin_snapshot_rows':
          return wrap((serve(clinic, { id: '', fn: 'snapshot', key, part } as ReadStep) as SavedSnapshotRow[]).map(stored))
        case 'consulting_board':
          return wrap(copy(clinic.snapshots.filter((row) => row.part === 'board' && row.key === key)).map(stored))
        case 'stats_peer_medians':
          return copy(MEDIANS)
        default:
          throw new Error(`부르면 안 되는 함수: ${fn}`)
      }
    }
    const reply = async (call: Call, first: number, last: number) => {
      calls.push(call)
      return broken(call) ? { data: null, error: { code: '57014', message: '가짜 시간 초과' } } : { data: rowsFor(call.fn, call.args).slice(first, last + 1), error: null }
    }
    server.client = {
      rpc: (fn: string, args: Record<string, unknown>) => ({
        range: (first: number, last: number) => reply({ fn, args, from: first }, first, last),
        then: (done: (value: unknown) => unknown, bad: (error: unknown) => unknown) => reply({ fn, args, from: null }, 0, 999).then(done, bad),
      }),
    } // from이 없다 — 표를 바로 읽으면 실패한다
    return calls
  }
  const names = (calls: readonly Call[]) => [...new Set(calls.map(({ fn }) => fn))].sort()

  it('AC-13503.1 · AC-13503.2 · AC-13503.5: 관리자 — 보통은 의원 비교 함수 넷, 나누면 consulting_board, 견주면 stats_peer_medians를 더 부른다', async () => {
    const clinic = testClinic('many')
    const calls = connect(clinic)
    const load = createLoader()
    const FOUR = ['admin_compare_rows', 'admin_rows', 'admin_snapshot_rows', 'admin_uis_rows']
    for (const tab of TABS) expect(faceOfState(await load(hospitalOf(clinic), tab, NOV, TEST_TODAY)), tab).toEqual(faceOfState(compareTab(clinic, tab, NOV)))
    expect(names(calls)).toEqual(FOUR)
    await load(hospitalOf(clinic), 'summary', NOV, TEST_TODAY, { full: true, year: true, codes: true })
    expect(names(calls)).toEqual([...FOUR, 'consulting_board'].sort())
    await load(hospitalOf(clinic), 'summary', NOV, TEST_TODAY, { peers: true })
    expect(names(calls)).toEqual([...FOUR, 'consulting_board', 'stats_peer_medians'].sort())
    // 나가는 것은 병원 id · 날짜 · 정해 둔 이름(종류 · 열쇠 · 조각)뿐이다
    for (const { args } of calls) {
      for (const [key, value] of Object.entries(args)) {
        if (key === 'p_hospital_id' || key === 'p_hospital_ids') expect([value].flat()).toEqual(['h-many'])
        else expect(`${key}=${String(value)}`).toMatch(/^(p_(from|to)=\d{4}-\d{2}-\d{2}|p_(kind|key|part)=[a-z0-9_:]+)$/)
      }
    }
  }, SLOW)

  it('AC-13503.1: 원장 계정 — 서버 함수를 하나도 부르지 않는다', async () => {
    const calls = connect(testClinic('many'))
    for (const tab of TABS) await expect(createLoader()(DIRECTOR, tab, NOV, TEST_TODAY, { full: true, year: true, yoy: true, codes: true, peers: true })).rejects.toEqual(FAILED)
    expect(calls).toEqual([])
  })

  it('AC-13503.1: 1,000줄이 넘는 것은 끝까지 읽고, 뒤쪽에서 끊기면 앞쪽만으로 답하지 않는다', async () => {
    const base = testClinic('many')
    const codes = Array.from({ length: 2300 }, (_, i) => ({ ...base.monthCodes[0]!, month: '2026-11', code: `X${String(i).padStart(4, '0')}` }))
    const clinic: FakeClinic = { ...base, monthCodes: [...base.monthCodes, ...codes] }
    const pages = (calls: readonly Call[]) => calls.filter(({ args }) => args.p_kind === 'sales_codes').map(({ from }) => from)
    const calls = connect(clinic)
    const state = await createLoader()(hospitalOf(clinic), 'revenue', NOV, TEST_TODAY)
    expect(pages(calls)).toEqual([0, 1000, 2000])
    expect(faceOfState(state)).toEqual(faceOfState(compareTab(clinic, 'revenue', NOV)))
    const cut = connect(clinic, ({ args, from }) => args.p_kind === 'sales_codes' && from === 2000)
    await expect(createLoader()(hospitalOf(clinic), 'revenue', NOV, TEST_TODAY)).rejects.toEqual(FAILED)
    expect(pages(cut)).toEqual([0, 1000, 2000])
  }, SLOW)
})
