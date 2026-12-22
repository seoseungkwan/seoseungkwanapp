import { beforeEach, describe, expect, it, vi } from 'vitest'
import { packBlob, unpackBlob } from '@/lib/uispull/blob'
import type { InjectionItem } from '@/types/patients'
import type { UisIndexBlob, UisPeopleBlob, UisRsvBlob } from '@/types/uisPull'
import { lapsedListView, reservationsHead, reservationsListView } from '@/workers/patients/jobs'
import { createUisLocal } from '@/workers/patients/uisLocal'
import type { UisLocalReply } from '@/workers/patients/uisMessages'
import { clinicOf, fakeDoor } from '@/workers/uispull/testDoor'
import { bookOf, isMarksBlob, keepMarks, placeOf } from './local'
import { localLapsed, localReservations } from './localLists'
import { localRecall } from './localRecall'
import { localMonths, type LocalTestDays } from './localTest'

// 이 PC에 둔 의사랑 자료로 만드는 명단(spec uis-helper REQ-18115). 이름 · 번호 · 차트번호는 모두 지어낸 값이고 도우미는 가짜다

const TODAY = '2026-12-18' // 금요일
const PEOPLE: UisPeopleBlob = {
  v: 1,
  rows: [
    ['000101', '홍가명', '010-0000-0101'],
    ['000202', '김가명', '010-0000-0202'],
    ['000303', '박가명', null],
    ['000404', '최가명', '010-0000-0404'],
  ],
}
const RSV: UisRsvBlob = {
  v: 1,
  at: '2026-12-18 09:10',
  span: { from: TODAY, to: '2026-12-19' },
  rows: [
    [TODAY, '000404', true],
    [TODAY, '000303', false],
    ['2026-12-19', '000101', false],
    ['2026-12-19', '000303', false],
  ],
}
const CAME: LocalTestDays = {
  '2026-06-02': [{ chart: '000101', isNew: true, rx: { PT01: 1 } }],
  '2026-06-10': [{ chart: '101' }], // 앞 0이 빠진 같은 분
  '2026-07-01': [{ chart: '000202', isNew: true }], // 처음 한 번만 오신 분
  '2026-08-20': [{ chart: '000101', rx: { IN03: 2 } }],
  '2026-10-05': [{ chart: '000303' }], // 신규가 아니라 이 자료 앞에도 오셨던 분
  '2026-12-10': [{ chart: '000404', isNew: true }],
  '2026-12-14': [{ chart: '000404' }],
}
const HALF_YEAR = { from: '2026-06-01', to: '2026-12-17' }
const filters = { bucket: '3-6', rx: { kind: 'all' }, groups: null } as const

describe('AC-18115.1 이 PC 자료로 장기 미방문 명단', () => {
  const book = () => bookOf(localMonths({ ...HALF_YEAR, today: TODAY, came: CAME }))

  it('AC-18115.1: 한 달 넘게 안 오신 분만, 앞 0이 다른 차트는 한 분으로, 이름 · 번호 · 마지막 처방과 함께 나온다', () => {
    const { data } = localLapsed({ book: book(), people: PEOPLE, rsv: RSV, today: TODAY })
    expect(data.rows).toHaveLength(2)
    expect(data.rows.find((row) => row.name === '홍가명')).toMatchObject({
      chart: '000101', phone: '010-0000-0101', last: '2026-08-20', visits: 3, reserved: true, rx: [{ code: 'IN03', name: '관절강내주사' }],
    })
    // 이 자료에는 한 번이지만 신규가 아니다 → 두 번 이상. 정확한 수는 지어내지 않는다
    expect(data.rows.find((row) => row.name === '박가명')).toMatchObject({ phone: '', last: '2026-10-05', visits: 2, atLeast: true })
    // 처음 한 번만 오신 분 · 요즘 오신 분은 명단이 아니다
    expect(data.rows.some((row) => row.chart === '000202' || row.chart === '000404')).toBe(false)
  })

  it('AC-18115.1: 자료가 시작한 날보다 앞 묶음의 사람 수는 0이 아니라 모름(null)이고, 언제부터의 자료인지 알린다', () => {
    const { data, notes } = localLapsed({ book: book(), people: PEOPLE, rsv: RSV, today: TODAY })
    const view = lapsedListView(data, TODAY, filters, {})
    expect(view.counts).toEqual({ '1-3': 1, '3-6': 1, '6-12': null, '12-24': null })
    expect(view.rows.map((row) => row.name)).toEqual(['홍가명'])
    expect(notes.join('\n')).toContain('2026년 6월 1일')
  })

  it('AC-18115.1: 자료가 길게 빠진 기간이 있으면 그 사이에 오셨는지 모르는 분은 빼고 몇 분인지 알린다', () => {
    const missing = ['2026-09-01', '2026-09-20'] as const
    const gapped = bookOf(localMonths({ ...HALF_YEAR, today: TODAY, came: CAME, missing: [{ from: missing[0], to: missing[1] }] }))
    const { data, notes } = localLapsed({ book: gapped, people: PEOPLE, rsv: RSV, today: TODAY })
    expect(data.rows.map((row) => row.name)).toEqual(['박가명'])
    expect(notes.some((line) => line.includes('빠진 기간') && line.includes('1명'))).toBe(true)
  })

  it('AC-18115.1: 앞으로의 예약을 못 받았으면 예약 있음을 지어내지 않고 모른다고 알린다', () => {
    const { data, notes } = localLapsed({ book: book(), people: null, rsv: null, today: TODAY })
    expect(data.rows.every((row) => !row.reserved)).toBe(true)
    expect(data.rows.every((row) => row.name === '' && row.phone === '')).toBe(true)
    expect(notes.some((line) => line.includes('예약 있음'))).toBe(true)
  })
})

describe('AC-18115.2 예약 시각을 지어내지 않는다', () => {
  const book = bookOf(
    localMonths({
      ...HALF_YEAR,
      today: TODAY,
      came: { ...CAME, '2026-12-16': [{ chart: '000101' }] },
      rsv: { '2026-12-14': [['000404', true], ['000101', false]], '2026-12-15': [] },
    }),
  )
  const { data, notes } = localReservations({ book, people: PEOPLE, rsv: RSV, today: TODAY })

  it('AC-18115.2: 시각은 모두 null이고 복사 글 넷째 칸은 날짜뿐이다', () => {
    expect(data.rows.every((row) => row.at === null)).toBe(true)
    const view = reservationsListView(data, TODAY, { day: '2026-12-19', withDate: false, unsentOnly: true, missedDays: 7, notYetOnly: false }, {})
    expect(view.rows.map((row) => [row.name, row.time])).toEqual([['박가명', null], ['홍가명', null]])
    expect(view.copy.list).toBe('홍가명\t010-0000-0101\t홍가명\t12월 19일')
  })

  it('AC-18115.2: 받지 않은 날의 예약 수는 0이 아니라 모름이다. 이미 오신 분은 문자 명단에서 뺀다', () => {
    expect(reservationsHead(data, TODAY).dayCounts).toEqual({ tomorrow: 2, after: null })
    const all = { withDate: false, unsentOnly: true, missedDays: 7, notYetOnly: false } as const
    expect(reservationsListView(data, TODAY, { ...all, day: '2026-12-22' }, {}).unknown).toBe(true)
    expect(reservationsListView(data, TODAY, { ...all, day: TODAY }, {}).rows.map((row) => row.name)).toEqual(['박가명'])
    expect(notes.join('\n')).toContain('12월 18일 09:10')
  })

  it('AC-18115.2: 지난 예약은 아는 날만 세고, 취소인지는 지어내지 않는다', () => {
    const { missed } = reservationsListView(data, TODAY, { day: null, withDate: false, unsentOnly: true, missedDays: 7, notYetOnly: false }, {})
    expect(missed.rows).toEqual([expect.objectContaining({ day: '2026-12-14', name: '홍가명', time: null, mark: null, after: '2026-12-16' })])
    expect(missed.summary).toMatchObject({ total: 2, missed: 1, notYet: 0, blank: 5 })
  })
})

const shot = (over: Partial<InjectionItem>): InjectionItem => ({
  id: 'knee', enabled: true, label: '연골주사', codes: [{ code: 'in03', name: '' }], words: [], times: 3, gapDays: 7, months: 6, ...over,
})

describe('AC-18115.3 여러 번 맞는 주사는 맞은 날 수로 센다', () => {
  const came: LocalTestDays = {}
  const give = (chart: string, days: string[]) => {
    for (const day of days) (came[day] ??= []).push({ chart, rx: { IN03: 1 } })
  }
  give('000101', ['2026-06-17', '2026-06-24', '2026-07-01']) // 세 번 다
  give('000202', ['2026-06-17', '2026-06-24']) // 두 번째까지
  give('000303', ['2026-05-04', '2026-05-11']) // 자료가 시작한 날 바로 뒤
  give('000404', ['2026-06-17', '2026-06-24', '2026-07-01', '2026-11-30']) // 다 맞고 새로 첫 번째
  const span = { from: '2026-05-01', to: '2026-12-17' }

  it('AC-18115.3: 다 맞은 분만 다음 날짜가 나오고 근거에 몇 번째인지와 맞은 날이 있다', () => {
    const view = localRecall({ book: bookOf(localMonths({ ...span, today: TODAY, came })), people: PEOPLE, rsv: null, today: TODAY }, [shot({})])
    expect(view.rows).toEqual([
      expect.objectContaining({
        ruleId: 'knee', name: '홍가명', phone: '010-0000-0101', last: '2026-07-01', due: '2027-01-01', contacted: false,
        evidence: '3번 중 3번째 · 6월 17일 · 6월 24일 · 7월 1일',
      }),
    ])
  })

  it('AC-18115.3: 자료가 시작한 날보다 앞은 모른다고 알리고, 아직 다 안 맞은 분도 수로 알린다', () => {
    const { coverage } = localRecall({ book: bookOf(localMonths({ ...span, today: TODAY, came })), people: PEOPLE, rsv: null, today: TODAY }, [shot({})])
    expect(coverage.from).toBe('2026-05-01')
    const text = (coverage.notes ?? []).join('\n')
    expect(text).toContain('1번째 1명 · 2번째 1명')
    expect(text).toMatch(/2026년 5월 1일.*몇 번째.*1명/)
  })

  it('AC-18115.3: 의사랑 자료에 없는 코드 · 환자별로 안 불러온 처방은 빈 명단으로 끝내지 않고 까닭을 말한다', () => {
    const book = bookOf(localMonths({ ...span, today: TODAY, came, pulled: ['PT01'] }))
    const items = [shot({}), shot({ id: 'vd', label: '비타민D', codes: [{ code: 'A32', name: '' }], times: 1, months: 3 })]
    const { rows, coverage } = localRecall({ book, people: PEOPLE, rsv: null, today: TODAY }, items)
    expect(rows).toEqual([])
    const notes = coverage.notes ?? []
    expect(notes.some((line) => line.includes('연골주사') && line.includes('누가 맞았는지'))).toBe(true)
    expect(notes.some((line) => line.includes('비타민D') && line.includes('A32') && line.includes('의사랑 처방코드'))).toBe(true)
  })
})

describe('AC-18115.4 보냄 표시는 이 PC(marks)에만', () => {
  const store = new Map<string, string>()
  let door = fakeDoor({ clinic: clinicOf(TODAY, TODAY), store })
  let posted: UisLocalReply[] = []
  let local = createUisLocal({ post: (message) => posted.push(structuredClone(message)) })
  const said = async <T extends UisLocalReply['type']>(type: T) => {
    await vi.waitFor(() => expect(posted.some((message) => message.type === type)).toBe(true))
    return posted.find((message): message is Extract<UisLocalReply, { type: T }> => message.type === type)!
  }

  beforeEach(async () => {
    store.clear()
    const months = localMonths({ ...HALF_YEAR, today: TODAY, came: CAME })
    const index: UisIndexBlob = { v: 1, at: '2026-12-18 09:10', months: Object.fromEntries(months.map((m) => [m.month, { done: m.done, worked: [] }])) }
    for (const month of months) store.set(`m-${month.month}`, await packBlob(month))
    store.set('index', await packBlob(index))
    store.set('people', await packBlob(PEOPLE))
    store.set('rsv', await packBlob(RSV))
    door = fakeDoor({ clinic: clinicOf(TODAY, TODAY), store })
    posted = []
    local = createUisLocal({ post: (message) => posted.push(structuredClone(message)) })
    local.port(door.port)
  })
  const read = () => local.receive({ type: 'uis-read', turn: 1, today: TODAY, injections: { ok: true, items: [] } })

  it('AC-18115.4: 누르면 marks 덩이 하나만 저장하고, 줄이 켜진 채로 다시 온다', async () => {
    read()
    expect(await said('uis-lists')).toMatchObject({ ok: true, storeCode: null, lapsed: { total: 2 } })
    local.receive({ type: 'filter', tool: 'lapsed', filters })
    const listed = await said('filtered')
    const key = listed.rows[0]!.key
    posted.length = 0
    local.receive({ type: 'mark', key, on: true, today: TODAY })
    expect(await said('marked')).toEqual({ type: 'marked', key, ok: true, counts: null })
    expect(door.saves).toEqual(['marks'])
    const saved = await unpackBlob(store.get('marks')!)
    expect(saved).toEqual({ v: 1, marks: { [key]: TODAY } })
    expect(isMarksBlob(saved)).toBe(true)
    expect(await said('filtered')).toMatchObject({ tool: 'lapsed', rows: [{ key, contacted: true }] })
    // 끄면 지워진다
    posted.length = 0
    local.receive({ type: 'mark', key, on: false, today: TODAY })
    await said('marked')
    expect(await unpackBlob(store.get('marks')!)).toEqual({ v: 1, marks: {} })
  })

  it('AC-18115.4: 다른 창이 그 사이 적은 표시를 덮지 않는다', async () => {
    read()
    await said('uis-lists')
    local.receive({ type: 'filter', tool: 'lapsed', filters })
    const key = (await said('filtered')).rows[0]!.key
    store.set('marks', await packBlob({ v: 1, marks: { 's|404|20261219': TODAY } }))
    local.receive({ type: 'mark', key, on: true, today: TODAY })
    await said('marked')
    expect(await unpackBlob(store.get('marks')!)).toEqual({ v: 1, marks: { 's|404|20261219': TODAY, [key]: TODAY } })
  })

  it('AC-18115.4: 저장해 둔 표시를 못 읽으면 명단은 보이고 표시는 막으며, 깨진 것을 새것으로 덮지 않는다', async () => {
    store.set('marks', '깨진 글')
    read()
    expect(await said('uis-lists')).toMatchObject({ ok: true, storeCode: 'E-UIS-STORE' })
    local.receive({ type: 'filter', tool: 'lapsed', filters })
    const listed = await said('filtered')
    expect(listed).toMatchObject({ marksLoaded: false })
    local.receive({ type: 'mark', key: listed.rows[0]!.key, on: true, today: TODAY })
    expect(await said('marked')).toMatchObject({ ok: false, code: 'E-UIS-STORE' })
    expect(door.saves).toEqual([])
    expect(store.get('marks')).toBe('깨진 글')
  })

  it('AC-18115.4: 이 명단에 없는 줄 열쇠는 저장하지 않는다', async () => {
    read()
    await said('uis-lists')
    local.receive({ type: 'mark', key: 'l|999|20260101', on: true, today: TODAY })
    expect(await said('marked')).toMatchObject({ ok: false })
    expect(door.saves).toEqual([])
  })

  it('AC-18115.4: 달 자료를 하나라도 못 읽으면 빠진 명단 대신 번호만 준다(환자 글자 없음)', async () => {
    store.set('m-2026-08', '깨진 글')
    read()
    expect(await said('uis-lists')).toEqual({ type: 'uis-lists', turn: 1, ok: false, code: 'E-UIS-STORE' })
  })

  it('AC-18115.4: 예약 날이 한 달 넘게 지난 표시와 3년 넘은 표시만 저장할 때 버린다', () => {
    expect(keepMarks({ 's|101|20261101': '2026-10-31', 's|101|20261219': TODAY, 'l|101|20260820': '2026-11-01', 'r|knee|101|2024-05-01': '2023-11-01' }, TODAY)).toEqual({
      's|101|20261219': TODAY,
      'l|101|20260820': '2026-11-01',
    })
  })
})

describe('AC-18115.6 이 PC에서 볼 수 있는가', () => {
  const place = (over: { on?: boolean; state?: string; index?: object | null; epoch?: number }) =>
    placeOf({ on: over.on ?? true, link: { state: over.state ?? 'ready' }, index: over.index === undefined ? {} : over.index, epoch: over.epoch ?? 1 })
  it('AC-18115.6: 도우미 없는 PC · 데스크 · 보는 중은 다른 PC이고, 이어졌는데 자료가 없으면 불러오기 안내다', () => {
    expect(place({})).toBe('ready')
    expect(place({ on: false, state: 'off' })).toBe('away')
    for (const state of ['no-helper', 'not-allowed', 'other-clinic']) expect(place({ state, epoch: 0, index: null })).toBe('away')
    for (const state of ['connecting', 'asking']) expect(place({ state, epoch: 0, index: null })).toBe('finding')
    expect(place({ epoch: 0, index: null })).toBe('finding')
    expect(place({ epoch: 0 })).toBe('empty')
  })
})
