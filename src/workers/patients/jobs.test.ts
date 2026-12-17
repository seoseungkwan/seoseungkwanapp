import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { readLapsed } from '@/lib/patients/lapsed'
import { RECALL_DEFAULTS, type RecallHistory, type RecallRecord } from '@/lib/patients/recall'
import { readReservations } from '@/lib/patients/reservations'
import { PatientsSourceError } from '@/lib/patients/sourceError'
import type { ContactStoreData, FollowupFilters, FollowupRow, FollowupView, RecallFilters, RecallRow, RecallView, ReservationFilters } from '@/types/patients'
import type { StoreFile, TargetsFile, TargetsReply } from '../../../fixtures/patients/make-fake-patients'
import {
  MAX_STORE_BYTES,
  buildFollowup,
  buildRecall,
  contactCounts,
  filterFollowup,
  filterRecall,
  fitStore,
  followupPhones,
  lapsedListView,
  markKey,
  mergeRecall,
  pruneMarks,
  REVISIT_CELL_MAX,
  REVISIT_ROWS_MAX,
  readRevisitRows,
  readStore,
  readStoreReply,
  readTargets,
  reservationsHead,
  reservationsListView,
  setMark,
  storePayload,
  withMarks,
  withRecallMarks,
} from './jobs'

// 보기 모양·건수·저장 글자(AC-604.3·604.5·604.6·604.7). 자료는 모두 가짜다(fixtures/patients/fake)

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const fake = <T>(name: string): T => JSON.parse(readFileSync(join(ROOT, 'fixtures/patients/fake', name), 'utf8')) as T

const FOLLOWUP = fake<TargetsFile>('targets-followup.json')
const INJECTION = fake<TargetsFile>('targets-injection.json')
const MARKED = fake<StoreFile>('store-marked.json')
const TODAY = FOLLOWUP.today

const CHART_HEAD = ['내원번호', '차트번호', '환자명', '증상', '기록날짜']
const FU_RX_HEAD = ['차트번호', '휴대폰']
const INJ_RX_HEAD = ['처방코드', '차트번호', '처방일자', '휴대폰']

const empty = (): RecallHistory => ({ from: null, readThrough: null, records: [] })
const noMarks = () => Object.create(null) as Record<string, string>
const tables = (file: TargetsFile) => file.pieces.map((p) => ({ chart: p.chart, rx: p.rx }))
const ranged = (pieces: TargetsReply[]) => pieces.map((p) => ({ range: { from: p.from, to: p.to }, chart: p.chart, rx: p.rx }))
const byChart = <T extends { chart: string }>(rows: T[], chart: string) => {
  const row = rows.find((r) => r.chart === chart)
  if (!row) throw new Error('줄 없음')
  return row
}

// 처음 읽어 합친 기록과 보기 모양
const firstHistory = () => mergeRecall(empty(), ranged(INJECTION.pieces), RECALL_DEFAULTS, TODAY)
const followupView = (marks = noMarks()) => buildFollowup(tables(FOLLOWUP), marks, TODAY)
const recallView = (history = firstHistory(), marks = noMarks(), trimmed = 0) =>
  buildRecall(history, RECALL_DEFAULTS, marks, followupPhones(tables(FOLLOWUP)), TODAY, trimmed)

const fuRow = (over: Partial<FollowupRow>): FollowupRow => ({
  key: 'f|V1|900001|2026-11-03',
  chart: '900001',
  name: '가상환자01',
  phone: '010-0000-0001',
  lastVisit: '2026-10-27',
  next: '2026-11-03',
  nextLabel: '2026-11-03 (화)',
  plan: '예정',
  visitKind: 'F/U',
  site: '',
  tx: '',
  evidence: '1주 뒤 f/u',
  contacted: false,
  ...over,
})
const rcRow = (over: Partial<RecallRow>): RecallRow => ({
  key: 'r|vitamin-d|900001|2026-11-02',
  ruleId: 'vitamin-d',
  label: '비타민D',
  months: 3,
  chart: '900001',
  name: '가상환자01',
  phone: '010-0000-0001',
  last: '2026-08-02',
  due: '2026-11-02',
  status: '오늘',
  evidence: '비타민D',
  contacted: false,
  ...over,
})
const fuView = (rows: FollowupRow[]): FollowupView => ({
  read: { from: '2026-07-06', to: TODAY },
  base: TODAY,
  rows,
  undecided: [],
  phoneLoaded: true,
  marksLoaded: true,
})
const rcView = (rows: RecallRow[]): RecallView => ({ rows, coverage: { records: rows.length, from: null, short: [], trimmed: 0 } })

const expectCode = (fn: () => unknown, code: string) => {
  let caught: unknown = null
  try {
    fn()
  } catch (error) {
    caught = error
  }
  expect((caught as { code?: unknown } | null)?.code).toBe(code)
}

describe('readTargets', () => {
  const asked = { kind: 'followup', from: '2026-10-07', to: '2026-11-02' } as const
  const reply = (over: Record<string, unknown> = {}) => ({
    v: 1,
    kind: 'followup',
    from: asked.from,
    to: asked.to,
    chart: [CHART_HEAD, ['V1', '900001', '가상환자01', '1주 뒤 f/u', '2026-10-27']],
    rx: [FU_RX_HEAD, ['900001', '010-0000-0001']],
    ...over,
  })
  const injected = { kind: 'injection', from: '2026-10-01', to: '2026-10-31' } as const

  it('AC-604.3 맞는 답은 chart·rx 두 표만 돌려준다', () => {
    expect(readTargets(reply(), asked)).toEqual({ chart: reply().chart, rx: reply().rx })
  })

  it('AC-604.3 머리 줄뿐인 표(그 기간에 자료 없음)도 맞는 답이다', () => {
    expect(readTargets(reply({ chart: [CHART_HEAD], rx: [FU_RX_HEAD] }), asked).chart).toEqual([CHART_HEAD])
  })

  it('AC-604.3 전화 칸이 없는 47 표도 받는다', () => {
    expect(readTargets(reply({ rx: [['차트번호'], ['900001']] }), asked).rx).toEqual([['차트번호'], ['900001']])
  })

  it('AC-604.3 정기 주사 47 표는 처방코드·차트번호·처방일자가 있어야 한다', () => {
    const good = { v: 1, ...injected, chart: [CHART_HEAD], rx: [INJ_RX_HEAD] }
    expect(readTargets(good, injected).rx).toEqual([INJ_RX_HEAD])
    for (const [index, head] of [
      ['차트번호', '처방일자'],
      ['처방코드', '처방일자'],
      ['처방코드', '차트번호'],
    ].entries()) {
      expect(() => readTargets({ ...good, rx: [head] }, injected), `사례 ${index}`).toThrow('E-BRIDGE-BAD-REPLY')
    }
  })

  it.each<[string, Record<string, unknown>]>([
    ['v가 다름', { v: 2 }],
    ['kind가 다름', { kind: 'injection' }],
    ['from이 다름', { from: '2026-10-08' }],
    ['to가 다름', { to: '2026-11-01' }],
    ['chart가 배열이 아님', { chart: 'x' }],
    ['rx가 없음', { rx: undefined }],
    ['chart가 빈 표', { chart: [] }],
    ['rx가 빈 표', { rx: [] }],
    ['chart에 null 줄', { chart: [CHART_HEAD, null] }],
    ['rx에 null 줄', { rx: [FU_RX_HEAD, null] }],
    ['글자가 아닌 칸', { chart: [CHART_HEAD, ['V1', 900001, '가상환자01', '', '2026-10-27']] }],
    ['null 칸', { rx: [FU_RX_HEAD, ['900001', null]] }],
    ['차트번호 칸 없음', { chart: [['내원번호', '환자명', '증상', '기록날짜']] }],
    ['내원번호 칸 없음', { chart: [['차트번호', '환자명', '증상', '기록날짜']] }],
    ['약속 밖의 칸(주민번호)', { chart: [[...CHART_HEAD, '주민번호']] }],
    ['47 표에 차트번호 없음', { rx: [['휴대폰']] }],
    ['47 표에 약속 밖의 칸(주소)', { rx: [['차트번호', '휴대폰', '주소']] }],
    ['F/U 47 표에 처방 칸', { rx: [['처방코드', '차트번호', '처방일자']] }],
  ])('AC-604.3 틀린 답은 E-BRIDGE-BAD-REPLY: %s', (_id, over) => {
    expectCode(() => readTargets(reply(over), asked), 'E-BRIDGE-BAD-REPLY')
  })

  it.each([null, 1, 'x', []])('AC-604.3 객체가 아닌 답은 E-BRIDGE-BAD-REPLY (사례 %#)', (json) => {
    expectCode(() => readTargets(json, asked), 'E-BRIDGE-BAD-REPLY')
  })
})

describe('readStore', () => {
  const record: RecallRecord = { chart: '900001', name: '가상환자01', date: '2026-10-01', codes: ['A32'], text: '비타민D', phone: '' }
  const good = (over: Record<string, unknown> = {}) => ({
    v: 1,
    marks: { 'r|vitamin-d|900001|2026-11-02': '2026-11-01' },
    recall: { from: '2026-04-01', readThrough: '2026-10-15', records: [record] },
    ...over,
  })

  it('AC-604.8 {}(저장 파일 없음)는 빈 것으로 시작한다', () => {
    expect(readStore({})).toEqual({ v: 1, marks: {}, recall: { from: null, readThrough: null, records: [] } })
  })

  it('AC-604.6 맞는 모양을 그대로 읽는다', () => {
    expect(readStore(good())).toEqual(good())
  })

  it('AC-604.6 기록 하나가 이상하면 그 기록만 뺀다', () => {
    const store = readStore(good({ recall: { from: '2026-04-01', readThrough: null, records: [record, { chart: '' }] } }))
    expect(store.recall.records).toEqual([record])
  })

  it.each<[string, unknown]>([
    ['null', null],
    ['배열', []],
    ['글자', 'x'],
    ['v가 다름', good({ v: 2 })],
    ['v 없음', { marks: {}, recall: empty() }],
    ['marks 없음', { v: 1, recall: empty() }],
    ['marks가 배열', good({ marks: [] })],
    ['marks가 null', good({ marks: null })],
    ['표시 값이 글자가 아님', good({ marks: { 'f|V1|900001|2026-11-03': 1 } })],
    ['표시 값이 날짜가 아님', good({ marks: { 'f|V1|900001|2026-11-03': '어제' } })],
    ['recall 없음', { v: 1, marks: {} }],
    ['records가 배열이 아님', good({ recall: { from: null, readThrough: null, records: {} } })],
    ['from이 날짜가 아님', good({ recall: { from: '어제', readThrough: null, records: [] } })],
  ])('AC-604.8 모양이 틀리면 빈 것으로 시작하지 않고 E-STORE-BROKEN: %s', (_id, json) => {
    expectCode(() => readStore(json), 'E-STORE-BROKEN')
  })

  it('AC-604.6 열쇠가 __proto__·constructor여도 그냥 값이고 객체 원형을 건드리지 않는다', () => {
    const json = JSON.parse('{"v":1,"marks":{"__proto__":"2026-11-01","constructor":"2026-11-01"},"recall":{"from":null,"readThrough":null,"records":[]}}') as unknown
    const store = readStore(json)
    expect(Object.keys(store.marks).sort()).toEqual(['__proto__', 'constructor'])
    expect(Object.getPrototypeOf(store.marks)).toBeNull()
    expect(({} as Record<string, unknown>)['2026-11-01']).toBeUndefined()
    expect(Object.keys(JSON.parse(storePayload(store)).contact.marks).sort()).toEqual(['__proto__', 'constructor'])
  })

  it('AC-604.6 표시가 없는 줄은 constructor 같은 열쇠여도 표시된 것으로 읽지 않는다', () => {
    expect(readStore({}).marks['constructor']).toBeUndefined()
  })
})

// 도우미 0.3.0의 store.load {contact: true} 답은 {contact: {…}}다. Worker는 그 contact만 읽는다
describe('readStoreReply', () => {
  it('AC-604.8 {contact: {}}(저장 파일 없음)는 빈 것으로 시작한다', () => {
    expect(readStoreReply({ contact: {} })).toEqual({ v: 1, marks: {}, recall: { from: null, readThrough: null, records: [] } })
  })

  it('AC-604.8 {contact: {v: 1, marks, recall}}는 그 contact를 읽은 것과 같다', () => {
    expect(readStoreReply({ contact: MARKED.contact })).toEqual(readStore(MARKED.contact))
  })

  it('AC-604.8 contact 밖의 칸은 읽지 않는다', () => {
    expect(readStoreReply({ contact: {}, months: {} })).toEqual(readStore({}))
    expect(readStoreReply({ contact: MARKED.contact, note: { v: 2 } })).toEqual(readStore(MARKED.contact))
  })

  it.each<[string, unknown]>([
    ['null', null],
    ['배열', []],
    ['글자', 'x'],
    ['contact 없음(옛 답 {})', {}],
    ['contact 없음(안쪽 모양을 바로 준 옛 답)', MARKED.contact],
    ['contact가 null', { contact: null }],
    ['contact가 배열', { contact: [] }],
    ['contact가 글자', { contact: 'x' }],
    ['안쪽 모양이 틀림(v가 다름)', { contact: { v: 2, marks: {}, recall: empty() } }],
  ])('AC-604.8 빈 것으로 시작하지 않고 E-STORE-BROKEN: %s', (_id, json) => {
    expectCode(() => readStoreReply(json), 'E-STORE-BROKEN')
  })
})

describe('buildFollowup', () => {
  it('AC-2401.3 오늘 포함 30일 조각 하나로 차례대로 줄을 만든다(마지막 내원만·지난 예정·조건부·전화 없음 사례 그대로)', () => {
    const view = followupView()
    expect(view.rows.map((r) => r.chart)).toEqual(['900106', '900104', '900101', '900102', '900103', '900108', '900105'])
    expect(view.read).toEqual({ from: '2026-10-04', to: TODAY })
    expect(view.base).toBe(TODAY)
    expect(view.phoneLoaded).toBe(true)
    expect(view.marksLoaded).toBe(true)
  })

  it('AC-604.3 줄 모양: 이름·전화·마지막 진료·다음 날짜·구분·근거·연락함', () => {
    const view = followupView()
    expect(byChart(view.rows, '900101')).toEqual({
      key: 'f|V0401|900101|2026-11-03',
      chart: '900101',
      name: '가상환자01',
      phone: '010-0000-0101',
      lastVisit: '2026-10-27',
      next: '2026-11-03',
      nextLabel: '2026-11-03 (화)',
      plan: '예정',
      visitKind: 'F/U',
      site: '무릎',
      tx: '',
      evidence: '1주 뒤 f/u',
      contacted: false,
      revisit: false,
    })
    expect(byChart(view.rows, '900103').plan).toBe('조건부')
    expect(byChart(view.rows, '900105')).toMatchObject({ visitKind: '주사', site: '어깨', phone: '' })
  })

  it('AC-2401.3 날짜 미정 줄은 따로 모은다', () => {
    expect(followupView().undecided).toEqual([
      {
        key: 'f|V0201|900107|',
        chart: '900107',
        name: '가상환자07',
        phone: '010-0000-0107',
        lastVisit: '2026-10-20',
        nextLabel: '미정',
        evidence: '추후 재내원',
        revisit: false,
      },
    ])
  })

  it('AC-604.3 연락 표시는 줄 열쇠로 맞춘다', () => {
    const view = followupView(setMark(readStore({}), 'f|V0401|900101|2026-11-03', true, TODAY).marks)
    expect(view.rows.filter((r) => r.contacted).map((r) => r.chart)).toEqual(['900101'])
  })

  it('AC-604.3 조각마다 머리 줄이 다르면 칸이 어긋나지 않게 E-BRIDGE-BAD-REPLY', () => {
    const pieces = [
      { chart: [CHART_HEAD], rx: [FU_RX_HEAD] },
      { chart: [CHART_HEAD], rx: [['휴대폰', '차트번호'], ['010-0000-0001', '900001']] },
    ]
    expectCode(() => buildFollowup(pieces, noMarks(), TODAY), 'E-BRIDGE-BAD-REPLY')
  })

  it('AC-604.3 모든 조각에 자료가 없으면 빈 명단이다(지어낸 줄 없음)', () => {
    const view = buildFollowup([{ chart: [CHART_HEAD], rx: [FU_RX_HEAD] }], noMarks(), TODAY)
    expect(view).toEqual({ read: { from: '2026-10-04', to: TODAY }, base: '', rows: [], undecided: [], phoneLoaded: true, marksLoaded: true })
  })

  it('AC-604.3 47 표에 전화 칸이 없으면 phoneLoaded false이고 전화는 빈 글자다', () => {
    const view = buildFollowup(
      [{ chart: [CHART_HEAD, ['V1', '900001', '가상환자01', '1주 뒤 f/u', '2026-10-27']], rx: [['차트번호'], ['900001']] }],
      noMarks(),
      TODAY,
    )
    expect(view.phoneLoaded).toBe(false)
    expect(view.rows[0].phone).toBe('')
  })

  it('AC-604.3 전화를 하나도 못 불러도 차트번호 constructor에 함수가 돌아오지 않는다', () => {
    const view = buildFollowup(
      [{ chart: [CHART_HEAD, ['V1', 'constructor', '가상환자01', '1주 뒤 f/u', '2026-10-27']], rx: [['차트번호']] }],
      noMarks(),
      TODAY,
    )
    expect(view.rows[0].phone).toBe('')
    expect(view.rows[0].contacted).toBe(false)
  })

  it('AC-604.3 원본이 멈추는 자료는 번호 있는 오류로 던진다(환자 값 없음)', () => {
    const chart = [CHART_HEAD, ['V1', '900001', '가상환자01', '', '2026-10-27'], ['V1', '900002', '가상환자02', '', '2026-10-27']]
    let caught: unknown = null
    try {
      buildFollowup([{ chart, rx: [FU_RX_HEAD] }], noMarks(), TODAY)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(PatientsSourceError)
    expect((caught as PatientsSourceError).message).toBe('E-PATIENTS-SOURCE (visit-conflict)')
  })
})

describe('mergeRecall', () => {
  it('AC-604.3 처음 읽은 달 조각을 모두 합치고 from·readThrough를 정한다', () => {
    const history = firstHistory()
    expect(history.from).toBe('2026-04-01')
    expect(history.readThrough).toBe(TODAY)
    expect(history.records.map((r) => r.date)).toEqual([...history.records.map((r) => r.date)].sort())
    expect(new Set(history.records.map((r) => r.chart))).toEqual(new Set(['900101', '900201', '900202', '900203', '900204', '900302']))
  })

  it('AC-604.3 자료 없는 달(머리 줄뿐)이 있어도 멈추지 않는다', () => {
    const last = INJECTION.pieces[INJECTION.pieces.length - 1]
    expect(last.chart).toHaveLength(1)
    const history = mergeRecall(empty(), ranged([last]), RECALL_DEFAULTS, TODAY)
    expect(history).toEqual({ from: last.from, readThrough: last.to, records: [], asked: { codes: ['A32', 'A49'], from: last.from } })
  })

  it('AC-604.3 다시 읽은 달은 새것으로 바꾼다(정정 반영)', () => {
    const october = INJECTION.pieces.filter((p) => p.from === '2026-10-01')
    const old: RecallRecord = { chart: '900205', name: '가상환자05', date: '2026-10-02', codes: ['A32'], text: '비타민D', phone: '' }
    const kept: RecallRecord = { chart: '900206', name: '가상환자06', date: '2026-09-30', codes: ['A32'], text: '비타민D', phone: '' }
    const history = mergeRecall({ from: '2026-04-01', readThrough: '2026-10-15', records: [kept, old] }, ranged(october), RECALL_DEFAULTS, TODAY)
    expect(history.records.some((r) => r.chart === '900205')).toBe(false)
    expect(history.records.some((r) => r.chart === '900206')).toBe(true)
    expect(history.readThrough).toBe('2026-10-31')
  })

  it('AC-604.3 조각이 없으면 기록을 그대로 둔다', () => {
    const history = firstHistory()
    expect(mergeRecall(history, [], RECALL_DEFAULTS, TODAY)).toEqual(history)
  })

  it('AC-604.3 꺼 둔 규칙의 주사도 기록에는 쌓는다(나중에 켤 때를 위해)', () => {
    const rules = RECALL_DEFAULTS.map((rule) => ({ ...rule, enabled: false }))
    expect(mergeRecall(empty(), ranged(INJECTION.pieces), rules, TODAY).records.length).toBe(firstHistory().records.length)
  })

  it('AC-604.3 null 줄은 원본처럼 던진다(handler가 번호로 바꾼다)', () => {
    const piece = { range: { from: '2026-10-01', to: '2026-10-31' }, chart: [CHART_HEAD, null as unknown as string[]], rx: [INJ_RX_HEAD] }
    expect(() => mergeRecall(empty(), [piece], RECALL_DEFAULTS, TODAY)).toThrow(TypeError)
  })
})

// 도우미가 보내는 83 표 끝 총계 줄(patients-total-row): 【 총 계 】 글자가 있던 No 칸은 도우미가 고르지 않아 빠지고, 차트번호 칸에 건수만 남는다
const totalRow = (head: readonly string[], count: string) => head.map((name) => (name.replace(/\s/g, '') === '차트번호' ? count : ''))
const withTotal = <P extends { chart: string[][] }>(piece: P, count = '1,295건'): P => ({ ...piece, chart: [...piece.chart, totalRow(piece.chart[0], count)] })
const COUNTS = ['2건', '1,295건', ' 1,295 건 ', '7건']

describe('도우미 83 표 끝 총계 줄(patients-total-row)', () => {
  it('AC-2201.1 F/U 조각마다 끝에 총계 줄이 있어도 멈추지 않고 그 줄이 없는 조각과 같은 보기 모양이다', () => {
    const totaled = FOLLOWUP.pieces.map((piece, i) => withTotal({ chart: piece.chart, rx: piece.rx }, COUNTS[i % COUNTS.length]))
    expect(buildFollowup(totaled, noMarks(), TODAY)).toEqual(followupView())
  })

  it('AC-2201.2 정기 주사 달 조각마다 끝에 총계 줄이 있어도 그 줄이 없는 조각과 같은 기록으로 합친다', () => {
    const totaled = ranged(INJECTION.pieces).map((piece, i) => withTotal(piece, COUNTS[i % COUNTS.length]))
    expect(mergeRecall(empty(), totaled, RECALL_DEFAULTS, TODAY)).toEqual(firstHistory())
  })

  it('AC-2201.3 칸 차례가 달라도(차트번호가 셋째 칸) 머리 줄의 차트번호 칸을 보고 거른다', () => {
    const order = ['환자명', '내원번호', '차트번호', '증상', '기록날짜']
    const reorder = (chart: string[][]) => chart.map((row) => order.map((name) => row[CHART_HEAD.indexOf(name)]))
    const moved = FOLLOWUP.pieces.map((piece) => ({ chart: reorder(piece.chart), rx: piece.rx }))
    const totaled = moved.map((piece) => withTotal(piece))
    expect(totaled[0].chart.at(-1)).toEqual(['', '', '1,295건', '', ''])
    expect(buildFollowup(totaled, noMarks(), TODAY)).toEqual(buildFollowup(moved, noMarks(), TODAY))
  })

  it.each([
    ['내원번호 칸에 글자', ['V9', '3건', '', '', '']],
    ['환자명 칸에 글자', ['', '3건', '가상환자01', '', '']],
    ['증상 칸에 글자', ['', '3건', '', '1주 뒤 f/u', '']],
    ['기록날짜 칸에 글자', ['', '3건', '', '', '20261027']],
    ['건수 모양 아님: 3명', ['', '3명', '', '', '']],
    ['건수 모양 아님: 총 3건', ['', '총 3건', '', '', '']],
    ['건수 모양 아님: 3', ['', '3', '', '', '']],
    ['건수 모양 아님: 건', ['', '건', '', '', '']],
  ])('AC-2201.4 총계와 닮았지만 다른 줄(%s)은 거르지 않고 원본처럼 멈춘다', (_name, row) => {
    const pieces = FOLLOWUP.pieces.map((piece, i) => ({ chart: i === 0 ? [...piece.chart, row] : piece.chart, rx: piece.rx }))
    let caught: unknown = null
    try {
      buildFollowup(pieces, noMarks(), TODAY)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(PatientsSourceError)
    expect((caught as PatientsSourceError).reason).toBe('row-unreadable')
  })
})

describe('buildRecall', () => {
  it('AC-604.3 줄 모양: 종류·이름·전화·마지막 주사·다음 예정일·상태·근거·연락함', () => {
    const view = recallView()
    expect(view.rows.map((r) => r.chart)).toEqual(['900101', '900202', '900201', '900203', '900204', '900302'])
    expect(byChart(view.rows, '900201')).toEqual({
      key: 'r|cartilage|900201|2026-11-02',
      ruleId: 'cartilage',
      label: '연골주사',
      months: 6,
      chart: '900201',
      name: '가상환자21',
      phone: '010-0000-0201',
      last: '2026-05-02',
      due: '2026-11-02',
      status: '오늘',
      evidence: '아라간 3차',
      contacted: false,
      revisit: false,
    })
    expect(byChart(view.rows, '900202').status).toBe('지남 32일')
    expect(byChart(view.rows, '900203').status).toBe('1일 남음')
  })

  it('AC-604.3 전화는 F/U 47 표가 먼저, 없으면 기록의 전화', () => {
    const view = recallView()
    expect(byChart(view.rows, '900101').phone).toBe('010-0000-0101')
    expect(byChart(view.rows, '900203').phone).toBe('010-0000-0203')
    expect(byChart(view.rows, '900202').phone).toBe('')
  })

  it('AC-604.6 쌓인 기록 안내: 합친 기록으로 만들고 trimmed는 handler가 준 수 그대로', () => {
    const history = firstHistory()
    expect(recallView(history, noMarks(), 7).coverage).toEqual({ records: history.records.length, from: '2026-04-01', short: [], trimmed: 7 })
  })

  it('AC-604.6 기록이 간격보다 짧으면 short에 그 규칙이 있다', () => {
    const history: RecallHistory = { from: '2026-10-01', readThrough: TODAY, records: [] }
    expect(recallView(history).coverage.short).toEqual([
      { label: '연골주사', months: 6 },
      { label: '비타민D', months: 3 },
    ])
  })

  it('AC-604.3 전화 표가 빈 {}여도 차트번호 constructor·toString에 함수가 돌아오지 않는다', () => {
    const records: RecallRecord[] = ['constructor', 'toString'].map((chart) => ({ chart, name: '가상환자01', date: '2026-10-01', codes: ['A32'], text: '비타민D', phone: '' }))
    const view = buildRecall({ from: '2026-04-01', readThrough: TODAY, records }, RECALL_DEFAULTS, {}, {}, TODAY, 0)
    expect(view.rows.map((r) => r.phone)).toEqual(['', ''])
    expect(view.rows.map((r) => r.contacted)).toEqual([false, false])
  })
})

describe('filterFollowup', () => {
  const filters = (over: Partial<FollowupFilters> = {}): FollowupFilters => ({ kind: '', includeCond: false, includePast: false, ...over })
  const charts = (rows: { chart: string }[]) => rows.map((r) => r.chart)

  it('AC-604.3 AC-611.1 기본: 예정만, 오늘(이 명단을 읽은 날)부터', () => {
    expect(charts(filterFollowup(followupView(), filters()).rows)).toEqual(['900104', '900101', '900102', '900108', '900105'])
  })

  it('AC-604.3 조건부 포함·지난 예정 포함', () => {
    expect(charts(filterFollowup(followupView(), filters({ includeCond: true })).rows)).toContain('900103')
    expect(charts(filterFollowup(followupView(), filters({ includePast: true })).rows)).toContain('900106')
  })

  it('AC-604.3 기간: 시작·끝 날짜를 포함한다', () => {
    const view = followupView()
    expect(charts(filterFollowup(view, filters({ from: '2026-11-03', to: '2026-11-03' })).rows)).toEqual(['900101', '900102'])
    expect(charts(filterFollowup(view, filters({ from: '2026-11-04', to: '2026-11-06' })).rows)).toEqual(['900108', '900105'])
  })

  it('AC-604.3 구분: 주사·F/U, 날짜 미정 명단도 구분으로만 거른다', () => {
    const view = followupView()
    const injected = filterFollowup(view, filters({ kind: '주사' }))
    expect(charts(injected.rows)).toEqual(['900105'])
    expect(injected.undecided).toEqual([])
    expect(charts(filterFollowup(view, filters({ kind: 'F/U' })).undecided)).toEqual(['900107'])
    expect(charts(filterFollowup(view, filters({ from: '2026-11-03', to: '2026-11-03' })).undecided)).toEqual(['900107'])
  })

  it('AC-604.3 복사 글: 4칸 명단(원본 글 그대로), 날짜 머리 줄 있는 것과 없는 것', () => {
    const { copy } = filterFollowup(followupView(), filters({ from: '2026-11-03', to: '2026-11-03' }))
    expect(copy.list).toBe('가상환자01\t010-0000-0101\t가상환자01\tfu\n가상환자02\t010-0000-0102\t가상환자02\tfu')
    expect(copy.listWithDate).toBe(`2026-11-03 (화) — 2명\t\t\t\n${copy.list}`)
  })

  it('AC-604.3 복사 글: 전화 자료가 있으면 번호 없는 사람은 뺀다', () => {
    const { rows, copy } = filterFollowup(followupView(), filters({ kind: '주사' }))
    expect(charts(rows)).toEqual(['900105'])
    expect(copy.list).toBe('')
  })

  it('AC-604.3 복사 글: 주사는 부위, 주사가 먼저, 날짜가 바뀌면 빈 줄', () => {
    const rows = [
      fuRow({ key: 'a', chart: '900001', name: '가상환자01', next: '2026-11-03' }),
      fuRow({ key: 'b', chart: '900002', name: '가상환자02', phone: '010-0000-0002', next: '2026-11-03', visitKind: '주사', site: '무릎', evidence: '1주 뒤 주사' }),
      fuRow({ key: 'c', chart: '900003', name: '가상환자03', phone: '010-0000-0003', next: '2026-11-04' }),
    ]
    expect(filterFollowup(fuView(rows), filters()).copy.list).toBe(
      [
        '가상환자02\t010-0000-0002\t가상환자02\t무릎',
        '가상환자01\t010-0000-0001\t가상환자01\tfu',
        '\t\t\t',
        '가상환자03\t010-0000-0003\t가상환자03\tfu',
      ].join('\n'),
    )
  })

  it('AC-604.3 차트번호 constructor 줄도 그대로 걸러진다', () => {
    const rows = [fuRow({ key: 'a', chart: 'constructor', phone: '' })]
    expect(charts(filterFollowup(fuView(rows), filters()).rows)).toEqual(['constructor'])
    expect(filterFollowup(fuView(rows), filters()).copy.list).toBe('')
  })
})

describe('filterFollowup: 지난 예정 포함 (AC-611.1)', () => {
  const WED = '2026-11-04' // 이 명단을 읽은 날(수요일)
  const THU = '2026-11-05'
  const TOMORROW = { from: THU, to: THU }
  const THIS_WEEK = { from: '2026-11-02', to: '2026-11-08' }
  const NEXT_WEEK = { from: '2026-11-09', to: '2026-11-15' }

  const row = (chart: string, next: string, over: Partial<FollowupRow> = {}) =>
    fuRow({ key: `f|V|${chart}|${next}`, chart, name: `가상환자${chart}`, phone: `010-0000-${chart}`, next, ...over })
  const onWed = (rows: FollowupRow[], over: Partial<FollowupView> = {}): FollowupView => ({ ...fuView(rows), read: { from: '2026-07-08', to: WED }, base: WED, ...over })
  const select = (view: FollowupView, over: Partial<FollowupFilters>) => filterFollowup(view, { kind: '', includeCond: false, includePast: false, ...over })
  const charts = (rows: { chart: string }[]) => rows.map((r) => r.chart)

  const LAST_WEEK = '2026-10-30'
  const MONDAY = '2026-11-02'
  const YESTERDAY = '2026-11-03'
  const ROWS = [
    row('0001', LAST_WEEK),
    row('0002', MONDAY),
    row('0003', YESTERDAY),
    row('0004', WED),
    row('0005', THU),
    row('0006', '2026-11-07'),
    row('0007', '2026-11-10'),
  ]

  it('AC-611.1 내일: 끄면 내일 줄만, 켜면 지난 줄을 더한다', () => {
    expect(charts(select(onWed(ROWS), { ...TOMORROW }).rows)).toEqual(['0005'])
    expect(charts(select(onWed(ROWS), { ...TOMORROW, includePast: true }).rows)).toEqual(['0001', '0002', '0003', '0005'])
  })

  it('AC-611.1 다음 주: 끄면 다음 주 줄만, 켜면 지난 줄을 더한다(오늘부터 시작일 전까지는 지난 줄이 아니다)', () => {
    expect(charts(select(onWed(ROWS), { ...NEXT_WEEK }).rows)).toEqual(['0007'])
    expect(charts(select(onWed(ROWS), { ...NEXT_WEEK, includePast: true }).rows)).toEqual(['0001', '0002', '0003', '0007'])
  })

  it('AC-611.1 이번 주: 끄면 오늘 전 줄은 기간 안이어도 빠지고(수~일), 켜면 보이고 기간 앞 줄도 더한다', () => {
    expect(charts(select(onWed(ROWS), { ...THIS_WEEK }).rows)).toEqual(['0004', '0005', '0006'])
    expect(charts(select(onWed(ROWS), { ...THIS_WEEK, includePast: true }).rows)).toEqual(['0001', '0002', '0003', '0004', '0005', '0006'])
  })

  it('AC-611.1 그날 진료가 아직 없어 base가 어제여도 어제 줄은 끄면 빠진다(base로 가르지 않는다)', () => {
    const view = onWed(ROWS, { base: YESTERDAY })
    expect(charts(select(view, { ...THIS_WEEK }).rows)).toEqual(['0004', '0005', '0006'])
    expect(charts(select(view, { from: YESTERDAY, to: YESTERDAY }).rows)).toEqual([])
    expect(select(view, { ...THIS_WEEK }).copy.list).not.toContain('가상환자0003')
  })

  it('AC-611.1 base가 오늘보다 오래되어도 켠 결과는 같다', () => {
    const view = onWed(ROWS, { base: '2026-10-01' })
    expect(charts(select(view, { ...TOMORROW, includePast: true }).rows)).toEqual(['0001', '0002', '0003', '0005'])
  })

  it('AC-611.1 오늘 줄은 시작일이 내일이면 켜도 더하지 않는다(지난 줄이 아니다)', () => {
    expect(charts(select(onWed(ROWS), { ...TOMORROW, includePast: true }).rows)).not.toContain('0004')
  })

  it('AC-611.1 기간이 통째로 지났으면: 끄면 없고, 켜면 기간 줄과 기간 앞 줄이다(기간 뒤의 지난 줄은 아니다)', () => {
    const past = { from: MONDAY, to: MONDAY }
    expect(charts(select(onWed(ROWS), past).rows)).toEqual([])
    expect(charts(select(onWed(ROWS), { ...past, includePast: true }).rows)).toEqual(['0001', '0002'])
  })

  it('AC-611.1 지난 줄에도 구분이 걸린다', () => {
    // 구분은 Worker가 근거 문구로 다시 가른다(visitKind)
    const injection = (site: string) => ({ visitKind: '주사' as const, site, evidence: '1주 뒤 주사' })
    const rows = [row('0001', LAST_WEEK), row('0002', LAST_WEEK, injection('무릎')), row('0003', THU), row('0004', THU, injection('어깨'))]
    expect(charts(select(onWed(rows), { ...TOMORROW, includePast: true, kind: '주사' }).rows)).toEqual(['0002', '0004'])
    expect(charts(select(onWed(rows), { ...TOMORROW, includePast: true, kind: 'F/U' }).rows)).toEqual(['0001', '0003'])
  })

  it('AC-611.1 지난 줄에도 조건부 거르기가 걸린다', () => {
    const rows = [row('0001', LAST_WEEK), row('0002', LAST_WEEK, { plan: '조건부' }), row('0003', THU)]
    expect(charts(select(onWed(rows), { ...TOMORROW, includePast: true }).rows)).toEqual(['0001', '0003'])
    expect(charts(select(onWed(rows), { ...TOMORROW, includePast: true, includeCond: true }).rows)).toEqual(['0001', '0002', '0003'])
  })

  it('AC-611.1 복사 글은 고른 줄에서 번호 없는 분만 뺀 것이다(지난 줄 포함)', () => {
    const rows = [row('0001', LAST_WEEK), row('0002', LAST_WEEK, { phone: '' }), row('0003', THU), row('0004', THU, { phone: '' })]
    const { rows: shown, copy } = select(onWed(rows), { ...TOMORROW, includePast: true })
    expect(charts(shown)).toEqual(['0001', '0002', '0003', '0004'])
    expect(copy.list).toBe(['가상환자0001\t010-0000-0001\t가상환자0001\tfu', '\t\t\t', '가상환자0003\t010-0000-0003\t가상환자0003\tfu'].join('\n'))
    expect(copy.listWithDate).toBe(
      [
        '2026-10-30 (금) — 1명\t\t\t',
        '가상환자0001\t010-0000-0001\t가상환자0001\tfu',
        '\t\t\t',
        '2026-11-05 (목) — 1명\t\t\t',
        '가상환자0003\t010-0000-0003\t가상환자0003\tfu',
      ].join('\n'),
    )
  })

  it('AC-611.1 끄면 복사 글에도 오늘 전 줄이 없다', () => {
    const { copy } = select(onWed(ROWS), { ...THIS_WEEK })
    for (const hidden of ['가상환자0001', '가상환자0002', '가상환자0003']) expect(copy.list).not.toContain(hidden)
    expect(copy.list).toContain('가상환자0004')
  })

  it('AC-611.1 전화 자료를 못 읽었으면 번호 없는 분도 복사 글에 남는다(pasteRows 규칙 그대로)', () => {
    const rows = [row('0001', LAST_WEEK, { phone: '' })]
    const { copy } = select(onWed(rows, { phoneLoaded: false }), { ...TOMORROW, includePast: true })
    expect(copy.list).toBe('가상환자0001\t\t가상환자0001\tfu')
  })

  it('AC-611.1 날짜 미정 명단은 켜도 꺼도 그대로다', () => {
    const undecided = [{ key: 'f|V|0009|', chart: '0009', name: '가상환자0009', phone: '', lastVisit: '2026-10-27', nextLabel: '12월 초', evidence: '12월 초' }]
    const view = onWed(ROWS, { undecided })
    expect(charts(select(view, { ...TOMORROW }).undecided)).toEqual(['0009'])
    expect(charts(select(view, { ...TOMORROW, includePast: true }).undecided)).toEqual(['0009'])
  })
})

describe('filterRecall', () => {
  const filters = (over: Partial<RecallFilters> = {}): RecallFilters => ({ from: TODAY, to: '2026-12-02', overdue: true, ...over })
  const charts = (rows: { chart: string }[]) => rows.map((r) => r.chart)

  it('AC-604.3 기간: 지난 예정 포함을 켜면 지난 줄도', () => {
    expect(charts(filterRecall(recallView(), filters(), TODAY).rows)).toEqual(['900101', '900202', '900201', '900203'])
    expect(charts(filterRecall(recallView(), filters({ overdue: false }), TODAY).rows)).toEqual(['900201', '900203'])
  })

  it('AC-604.3 기간 끝은 포함한다', () => {
    expect(charts(filterRecall(recallView(), filters({ to: TODAY, overdue: false }), TODAY).rows)).toEqual(['900201'])
    expect(charts(filterRecall(recallView(), filters({ to: '2027-01-05', overdue: false }), TODAY).rows)).toEqual(['900201', '900203', '900204', '900302'])
  })

  it('AC-604.3 복사 글: 4칸 명단·번호 목록·번호 없는 사람 수', () => {
    const { copy } = filterRecall(recallView(), filters(), TODAY)
    expect(copy.list.split('\n')).toEqual([
      '가상환자01\t010-0000-0101\t가상환자01\t비타민D',
      '가상환자22\t\t가상환자22\t비타민D',
      '가상환자21\t010-0000-0201\t가상환자21\t연골주사',
      '가상환자23\t010-0000-0203\t가상환자23\t비타민D',
    ])
    expect(copy.phones).toBe('01000000101\n01000000201\n01000000203')
    expect(copy.missingPhones).toBe(1)
  })
})

describe('markKey', () => {
  it('AC-604.6 줄 열쇠: F/U는 내원번호·차트번호·다음 날짜, 정기 주사는 규칙·차트번호·다음 예정일', () => {
    expect(markKey({ kind: 'f', visitNo: 'V1', chart: '900001', next: '2026-11-03' })).toBe('f|V1|900001|2026-11-03')
    expect(markKey({ kind: 'r', ruleId: 'vitamin-d', chart: '900001', due: '2026-11-02' })).toBe('r|vitamin-d|900001|2026-11-02')
  })
})

describe('setMark', () => {
  const store = (): ContactStoreData => readStore({})

  it('AC-604.4 켜면 연락한 날을 적고 끄면 지운다', () => {
    const on = setMark(store(), 'f|V1|900001|2026-11-03', true, TODAY)
    expect(on.marks).toEqual({ 'f|V1|900001|2026-11-03': TODAY })
    expect(setMark(on, 'f|V1|900001|2026-11-03', false, TODAY).marks).toEqual({})
  })

  it('AC-604.4 받은 store를 바꾸지 않는다', () => {
    const before = store()
    setMark(before, 'f|V1|900001|2026-11-03', true, TODAY)
    expect(before.marks).toEqual({})
  })

  it('AC-604.4 없는 표시를 꺼도 아무 일 없다', () => {
    expect(setMark(store(), 'f|V1|900001|2026-11-03', false, TODAY).marks).toEqual({})
  })

  it('AC-604.6 __proto__ 열쇠도 원형을 바꾸지 않는 값이고 다시 끌 수 있다', () => {
    const on = setMark(store(), '__proto__', true, TODAY)
    expect(Object.keys(on.marks)).toEqual(['__proto__'])
    expect(Object.getPrototypeOf(on.marks)).toBeNull()
    expect(Object.keys(setMark(on, '__proto__', false, TODAY).marks)).toEqual([])
    expect(Object.keys(setMark(on, 'constructor', true, TODAY).marks).sort()).toEqual(['__proto__', 'constructor'])
  })
})

describe('pruneMarks', () => {
  const keyF = 'f|V1|900001|2026-11-03'
  const keyR = 'r|vitamin-d|900001|2025-04-10'
  const fu = fuView([fuRow({ key: keyF })])
  const rc = rcView([rcRow({ key: keyR, due: '2025-04-10' })])

  it('AC-604.6 보기 모양에 열쇠가 있는 표시만 남기고 열쇠가 바뀐 표시는 뺀다', () => {
    const marks = { [keyF]: TODAY, [keyR]: TODAY, 'f|V0|900001|2026-07-01': TODAY, 'r|vitamin-d|900001|2024-01-01': TODAY }
    expect(pruneMarks(marks, { followup: fu, recall: rc }, TODAY)).toEqual({ [keyF]: TODAY, [keyR]: TODAY })
  })

  it('AC-604.7 날짜는 보지 않는다: 보기 모양에 있으면 1년 지나도 남는다', () => {
    const marks = { [keyR]: '2025-04-11' }
    expect(pruneMarks(marks, { followup: fu, recall: rc }, '2030-01-01')).toEqual(marks)
  })

  it('AC-604.6 정기 주사 보기 모양이 없으면 정기 주사 표시는 그대로, F/U는 정리한다', () => {
    const marks = { [keyF]: TODAY, 'f|V0|900001|2026-07-01': TODAY, 'r|vitamin-d|900009|2020-01-01': '2020-01-01' }
    expect(pruneMarks(marks, { followup: fu, recall: null }, TODAY)).toEqual({ [keyF]: TODAY, 'r|vitamin-d|900009|2020-01-01': '2020-01-01' })
  })

  it('AC-604.6 F/U 보기 모양이 없으면 F/U 표시는 그대로, 정기 주사는 정리한다', () => {
    const marks = { 'f|V0|900001|2026-07-01': TODAY, [keyR]: TODAY, 'r|vitamin-d|900009|2020-01-01': '2020-01-01' }
    expect(pruneMarks(marks, { followup: null, recall: rc }, TODAY)).toEqual({ 'f|V0|900001|2026-07-01': TODAY, [keyR]: TODAY })
  })

  it('AC-15503.2 예정 날이 오늘−92일부터 어제까지인 F/U 표시는 보기 모양에 없어도 남는다(예정 인원의 안 오신 분). 앞날 · 오늘은 지금처럼 뺀다', () => {
    const day = (n: number) => `f|V0|900001|${addDays(TODAY, n)}`
    const marks = { [keyF]: TODAY, [day(-1)]: TODAY, [day(-92)]: TODAY, [day(-93)]: TODAY, [day(0)]: TODAY, [day(5)]: TODAY }
    expect(pruneMarks(marks, { followup: fu, recall: null }, TODAY)).toEqual({ [keyF]: TODAY, [day(-1)]: TODAY, [day(-92)]: TODAY })
  })

  it('AC-604.6 둘 다 없으면 모두 그대로', () => {
    const marks = { [keyF]: TODAY, [keyR]: TODAY }
    expect(pruneMarks(marks, { followup: null, recall: null }, TODAY)).toEqual(marks)
  })

  it('AC-604.6 머리가 다른 열쇠(__proto__·constructor)는 건드리지 않고 원형도 바꾸지 않는다', () => {
    const marks = readStore(JSON.parse('{"v":1,"marks":{"__proto__":"2026-11-01","constructor":"2026-11-01"},"recall":{"from":null,"readThrough":null,"records":[]}}')).marks
    const pruned = pruneMarks(marks, { followup: fu, recall: rc }, TODAY)
    expect(Object.keys(pruned).sort()).toEqual(['__proto__', 'constructor'])
    expect(Object.getPrototypeOf(pruned)).toBeNull()
  })

  it('AC-604.6 정기 주사 기록을 합쳐 저장해도 내일 오실 F/U 줄의 연락함 표시가 남는다', () => {
    const tomorrow = 'f|V0401|900101|2026-11-03'
    const store = setMark(readStore({}), tomorrow, true, TODAY)
    const merged = firstHistory()
    const views = { followup: followupView(store.marks), recall: recallView(merged, store.marks) }
    const saved = JSON.parse(storePayload(fitStore({ ...store, marks: pruneMarks(store.marks, views, TODAY), recall: merged }).store)).contact
    expect(saved.marks).toEqual({ [tomorrow]: TODAY })
    expect(saved.recall.records.length).toBe(merged.records.length)
  })
})

// ── 비트 명단: 예약 문자 명단 · 장기 미방문 명단(spec patients-bit-lists) ─────
// 이름·전화·차트번호·날짜는 모두 지어낸 값이다. 오늘은 2026-11-02 월요일이다

const BIT_TODAY = '2026-11-02'
const RSV = readReservations({
  v: 1,
  kind: 'reservation',
  from: '2026-10-03',
  to: '2026-11-16',
  today: BIT_TODAY,
  rows: [
    ['770001', '가상예약01', '010-0000-7701', '202611030900', 'WR', null, 0, null],
    ['770002', '가상예약02', '010-0000-7702', '202611031430', 'WR', null, 0, null],
    ['770003', '가상예약03', '', '202611031000', 'NR', null, 0, null],
    ['770004', '가상예약04', '010-0000-7704', '202611040930', 'WR', null, 0, null],
    ['770005', '가상예약05', '010-0000-7705', '202610301700', 'CR', null, 0, null],
    ['770007', '가상예약07', '010-0000-7707', '202610291100', 'CR', null, 0, '20261031'],
  ],
})
const LAP = readLapsed({
  v: 1,
  kind: 'lapsed',
  from: '2024-11-03',
  to: '2026-10-02',
  today: BIT_TODAY,
  rows: [
    ['880001', '가상미방01', '010-0000-8801', '20260915', 5, 0, [['MM042', '도수치료 30분']]],
    ['880002', '가상미방02', '', '20260820', 2, 1, [['X1', '물리치료']]],
    ['880003', '가상미방03', '010-0000-8803', '20260301', 3, 0, []],
  ],
})
const S1 = 's|770001|202611030900'
const S2 = 's|770002|202611031430'
const S3 = 's|770003|202611031000'
const L1 = 'l|880001|20260915'
const L2 = 'l|880002|20260820'
const L3 = 'l|880003|20260301'
const withoutKeys = (value: unknown) => JSON.stringify(value, (name, inner: unknown) => (name === 'key' || name === 'keys' ? undefined : inner))

describe('pruneMarks: 예약·장기 미방문 표시 (AC-2806.4)', () => {
  const none = { followup: null, recall: null }

  it('AC-2806.4 s| 열쇠는 예약 날이 오늘−31일보다 앞이면 지우고 그날부터는 남긴다(차례가 붙은 열쇠·차트번호 없는 예약도 같다)', () => {
    const marks = {
      's|770001|202610010900': '2026-09-30', // 10월 1일 < 오늘−31일(10월 2일)
      's|770002|202610020900': '2026-10-01',
      's|770003|202611031000': BIT_TODAY,
      's|770004|202609301000|2': '2026-09-29',
      's||202610011100': '2026-09-30',
      's||202611031100|2': BIT_TODAY,
    }
    expect(pruneMarks(marks, none, BIT_TODAY)).toEqual({
      's|770002|202610020900': '2026-10-01',
      's|770003|202611031000': BIT_TODAY,
      's||202611031100|2': BIT_TODAY,
    })
  })

  it('AC-2806.4 오늘을 모르면(빈 글) s| 열쇠를 날짜로 지우지 않는다', () => {
    const marks = { 's|770001|202001010900': '2019-12-31' }
    expect(pruneMarks(marks, none, '')).toEqual(marks)
  })

  it('AC-2806.4 l| 열쇠는 장기 미방문을 읽은 뒤 그 명단에 없으면 지운다(다시 왔다가 또 끊기면 새 열쇠)', () => {
    const marks = { [L1]: '2026-10-20', [L3]: '2026-10-21', 'l|880001|20250101': '2025-02-01', 'l|880009|20260901': '2026-10-01' }
    expect(pruneMarks(marks, { ...none, lapsed: LAP }, BIT_TODAY)).toEqual({ [L1]: '2026-10-20', [L3]: '2026-10-21' })
  })

  it('AC-2806.4 장기 미방문을 아직 못 읽었으면(null·없음) l| 열쇠는 그대로다', () => {
    const marks = { 'l|880009|20260901': '2026-10-01' }
    expect(pruneMarks(marks, { ...none, lapsed: null }, BIT_TODAY)).toEqual(marks)
    expect(pruneMarks(marks, none, BIT_TODAY)).toEqual(marks)
  })

  it('AC-2806.4 F/U f|·정기 주사 r| 규칙은 그대로다(s|·l|가 섞여도)', () => {
    const keyF = 'f|V1|900001|2026-11-03'
    const keyR = 'r|vitamin-d|900001|2025-04-10'
    const views = { followup: fuView([fuRow({ key: keyF })]), recall: rcView([rcRow({ key: keyR, due: '2025-04-10' })]), lapsed: LAP }
    const marks = { [keyF]: BIT_TODAY, [keyR]: BIT_TODAY, 'f|V0|900001|2026-07-01': BIT_TODAY, 'r|vitamin-d|900001|2024-01-01': BIT_TODAY, [S1]: BIT_TODAY, [L1]: BIT_TODAY }
    expect(pruneMarks(marks, views, BIT_TODAY)).toEqual({ [keyF]: BIT_TODAY, [keyR]: BIT_TODAY, [S1]: BIT_TODAY, [L1]: BIT_TODAY })
    // 둘 다 없으면 f|·r|는 모두 그대로
    expect(pruneMarks({ 'f|V0|900001|2026-07-01': BIT_TODAY, [S1]: BIT_TODAY }, none, BIT_TODAY)).toEqual({ 'f|V0|900001|2026-07-01': BIT_TODAY, [S1]: BIT_TODAY })
  })
})

// 구글 예약 명단 '리비짓에 넣음' 표시 v|g|{YYYYMMDD}|{차트번호 또는 #예약 id}(spec revisit-gcal). 값은 모두 지어낸 것이다
describe('pruneMarks: 구글 예약 명단 v|g| 표시 (AC-9007.4)', () => {
  const none = { followup: null, recall: null }

  it('AC-9007.4 v|g| 열쇠는 그 날이 오늘−31일보다 앞이면 지우고 그날부터는 남긴다(차트번호 없는 #예약 id 열쇠도 같다)', () => {
    const marks = {
      'v|g|20261001|900101': '2026-09-30', // 10월 1일 < 오늘−31일(10월 2일)
      'v|g|20261002|900102': '2026-10-01', // 그날
      'v|g|20261103|900103': BIT_TODAY,
      'v|g|20250101|#gcal-old': '2024-12-31',
      'v|g|20261001|#gcal-01': '2026-09-30',
      'v|g|20261102|#gcal-02': BIT_TODAY,
    }
    expect(pruneMarks(marks, none, BIT_TODAY)).toEqual({
      'v|g|20261002|900102': '2026-10-01',
      'v|g|20261103|900103': BIT_TODAY,
      'v|g|20261102|#gcal-02': BIT_TODAY,
    })
  })

  it('AC-9007.4 날짜 모양이 아니면(줄표 있는 날짜·없는 날·글자·빈칸) 지우지 않는다', () => {
    const marks = {
      'v|g|2026-10-01|900101': '2026-09-30',
      'v|g|20260231|900102': '2026-02-01', // 2월 31일은 없는 날
      'v|g|2026101|900103': '2026-01-01',
      'v|g|abc|900104': '2026-01-01',
      'v|g||900105': '2026-01-01',
      'v|g|': '2026-01-01',
    }
    expect(pruneMarks(marks, none, BIT_TODAY)).toEqual(marks)
  })

  it('AC-9007.4 오늘을 모르면(빈 글·날짜 아님) v|g| 열쇠를 날짜로 지우지 않는다', () => {
    const marks = { 'v|g|20200101|900101': '2019-12-31', 'v|g|20200101|#gcal-01': '2019-12-31' }
    expect(pruneMarks(marks, none, '')).toEqual(marks)
    expect(pruneMarks(marks, none, '어제')).toEqual(marks)
  })

  it('AC-9007.4 v|f|·v|r|·s|·l| 규칙은 그대로다(v|g|가 섞여도), F/U·정기 주사 보기 모양이 있어도 v|g|는 날짜로만 본다', () => {
    const keyF = 'f|V1|900001|2026-11-03'
    const keyR = 'r|vitamin-d|900001|2025-04-10'
    const views = { followup: fuView([fuRow({ key: keyF })]), recall: rcView([rcRow({ key: keyR, due: '2025-04-10' })]), lapsed: LAP }
    const marks = {
      [`v|${keyF}`]: BIT_TODAY,
      'v|f|V0|900001|2026-10-01': BIT_TODAY,
      [`v|${keyR}`]: BIT_TODAY,
      'v|r|vitamin-d|900001|2024-01-01': BIT_TODAY,
      's|770001|202610010900': '2026-09-30',
      [S1]: BIT_TODAY,
      [L1]: BIT_TODAY,
      'l|880009|20260901': '2026-10-01',
      'v|x|other': BIT_TODAY,
      'v|g|20261001|900101': '2026-09-30',
      'v|g|20261103|900102': BIT_TODAY,
    }
    expect(pruneMarks(marks, views, BIT_TODAY)).toEqual({
      [`v|${keyF}`]: BIT_TODAY,
      [`v|${keyR}`]: BIT_TODAY,
      [S1]: BIT_TODAY,
      [L1]: BIT_TODAY,
      'v|x|other': BIT_TODAY,
      'v|g|20261103|900102': BIT_TODAY,
    })
  })
})

describe('예약 문자 명단 보기 모양 (AC-2802.2·AC-2802.7·AC-2803.8)', () => {
  const filters = (over: Partial<ReservationFilters> = {}): ReservationFilters => ({
    day: '2026-11-03',
    withDate: false,
    unsentOnly: true,
    missedDays: 7,
    notYetOnly: false,
    ...over,
  })

  it('AC-2802.2 reservationsHead: 처음 고를 날과 내일·모레 인원수(그 날 문자 보낼 예약 수)', () => {
    expect(reservationsHead(RSV, BIT_TODAY)).toEqual({ pick: { preset: 'tomorrow', day: '2026-11-03', note: null }, dayCounts: { tomorrow: 3, after: 1 } })
  })

  it('AC-2803.8 고른 날 줄의 보냄은 s| 표시로 맞추고, 복사 글과 그 글에 든 줄 열쇠(안 보낸 분만·번호 있는 분)를 함께 준다', () => {
    const marks = { [S1]: '2026-11-01' }
    const view = reservationsListView(RSV, BIT_TODAY, filters(), marks)
    expect(view.marksLoaded).toBe(true)
    expect(view.day).toBe('2026-11-03')
    expect(view.rows.map((r) => [r.key, r.sent])).toEqual([
      [S1, true],
      [S3, false],
      [S2, false],
    ])
    expect(view.copy).toEqual({ list: '가상예약02\t010-0000-7702\t가상예약02\t오후 2:30', keys: [S2] })
    const all = reservationsListView(RSV, BIT_TODAY, filters({ unsentOnly: false, withDate: true }), marks)
    expect(all.copy.keys).toEqual([S1, S2])
    expect(all.copy.list.split('\n')[0]).toBe('2026-11-03 (화) — 2명\t\t\t')
  })

  it('AC-2803.8 표시를 못 불러왔으면(null) marksLoaded false이고 모두 안 보낸 분이다', () => {
    const view = reservationsListView(RSV, BIT_TODAY, filters(), null)
    expect(view.marksLoaded).toBe(false)
    expect(view.rows.every((r) => !r.sent)).toBe(true)
    expect(view.copy.keys).toEqual([S1, S2])
  })

  it('AC-2802.7 날을 모르면(null) 처음 고를 날로 거르고, 지난 예약 칸은 고른 기간·아직 안 오신 분만을 따른다', () => {
    const week = reservationsListView(RSV, BIT_TODAY, filters({ day: null, notYetOnly: true }), {})
    expect(week.day).toBe('2026-11-03')
    expect(week.missed.range).toEqual({ from: '2026-10-26', to: '2026-11-01' })
    expect(week.missed.summary).toEqual({ total: 2, missed: 2, percent: 100, notYet: 1 })
    expect(week.missed.rows.map((r) => r.key)).toEqual(['s|770005|202610301700'])
    expect(week.missed.copy).toEqual({ list: '가상예약05\t010-0000-7705\t가상예약05\t10월 30일', count: 1 })
    const month = reservationsListView(RSV, BIT_TODAY, filters({ missedDays: 30 }), {})
    expect(month.missed.range).toEqual({ from: '2026-10-03', to: '2026-11-01' })
    expect(month.missed.rows.map((r) => r.key)).toEqual(['s|770005|202610301700', 's|770007|202610291100'])
  })

  it('AC-2802.7 화면 줄에는 차트번호 칸이 없다: 차트번호는 줄 열쇠 안에만 있다', () => {
    const text = withoutKeys(reservationsListView(RSV, BIT_TODAY, filters({ missedDays: 30 }), {}))
    for (const entry of RSV.rows) expect(text.includes(entry.chart as string)).toBe(false)
  })
})

describe('장기 미방문 명단 보기 모양 (AC-2802.7·AC-2804.5)', () => {
  const groups = [{ name: '도수치료', codes: ['MM042'] }]

  it('AC-2804.5 연락함은 l| 표시로 맞추고 복사 글·복사한 수를 함께 준다(번호 없는 분은 빠진다)', () => {
    const view = lapsedListView(LAP, BIT_TODAY, { bucket: '1-3', rx: { kind: 'all' }, groups }, { [L2]: '2026-10-20' })
    expect(view.marksLoaded).toBe(true)
    expect(view.rows.map((r) => [r.key, r.contacted, r.groups, r.rxNames])).toEqual([
      [L1, false, ['도수치료'], []],
      [L2, true, [], ['물리치료']],
    ])
    expect(view.counts).toEqual({ '1-3': 2, '3-6': 0, '6-12': 1, '12-24': 0 })
    expect(view.range).toEqual({ from: '2026-08-03', to: '2026-10-02' })
    expect(view.groupNames).toEqual(['도수치료'])
    expect(view.copy).toEqual({ list: '가상미방01\t010-0000-8801\t가상미방01\t9월 15일', count: 1 })
  })

  it('AC-2804.5 표시를 못 불러왔으면(null) marksLoaded false이고 연락함은 모두 꺼져 있다. 묶음을 못 읽었으면(null) 처방 이름으로만', () => {
    const view = lapsedListView(LAP, BIT_TODAY, { bucket: '1-3', rx: { kind: 'all' }, groups: null }, null)
    expect(view.marksLoaded).toBe(false)
    expect(view.rows.map((r) => r.contacted)).toEqual([false, false])
    expect(view.rows[0].rxNames).toEqual(['도수치료 30분'])
  })

  it('AC-2802.7 화면 줄에는 차트번호 칸이 없다: 차트번호는 줄 열쇠 안에만 있다', () => {
    const text = withoutKeys(lapsedListView(LAP, BIT_TODAY, { bucket: '6-12', rx: { kind: 'all' }, groups }, {}))
    for (const entry of LAP.rows) expect(text.includes(entry.chart)).toBe(false)
  })
})

describe('연락함 뒤 다시 오지 않은 정기 주사 환자', () => {
  const overdueKey = 'r|vitamin-d|900301|2025-04-10'
  const reopened = (store: ContactStoreData) => {
    const october = INJECTION.pieces.filter((p) => p.from >= '2026-10-01')
    const merged = mergeRecall(store.recall, ranged(october), RECALL_DEFAULTS, TODAY)
    return { merged, recall: recallView(merged, store.marks), followup: followupView(store.marks) }
  }

  it('AC-604.7 예정일이 1년 넘게 지나도 다음 열기에 연락함이고 injection_left에 안 들어간다', () => {
    const store = readStore(MARKED.contact)
    const { recall, followup } = reopened(store)
    const row = byChart(recall.rows, '900301')
    expect(row.due).toBe('2025-04-10')
    expect(row.contacted).toBe(true)
    expect(contactCounts(followup, recall, TODAY).injection_left).toBe(2)
  })

  it('AC-604.7 저장했다 다시 열어도 그대로(표시가 안 지워진다)', () => {
    const store = readStore(MARKED.contact)
    const first = reopened(store)
    const marks = pruneMarks(store.marks, { followup: first.followup, recall: first.recall }, TODAY)
    expect(marks[overdueKey]).toBe('2025-04-11')
    const payload = storePayload(fitStore({ ...store, marks, recall: first.merged }).store)
    const second = reopened(readStore(JSON.parse(payload).contact))
    expect(byChart(second.recall.rows, '900301').contacted).toBe(true)
    expect(contactCounts(second.followup, second.recall, TODAY).injection_left).toBe(2)
  })

  it('AC-604.7 다시 주사하면 열쇠가 바뀌어 표시가 풀린다', () => {
    const store = readStore(MARKED.contact)
    const { recall, followup } = reopened(store)
    expect(byChart(recall.rows, '900302')).toMatchObject({ key: 'r|vitamin-d|900302|2027-01-05', contacted: false })
    expect(pruneMarks(store.marks, { followup, recall }, TODAY)['r|vitamin-d|900302|2026-01-01']).toBeUndefined()
  })
})

describe('contactCounts', () => {
  const T = '2026-10-31' // 내일이 다음 달인 날
  const count = (fu: FollowupRow[], rc: RecallRow[], today = T) => contactCounts(fuView(fu), rcView(rc), today)

  it('AC-604.5 F/U는 다음 내원일이 꼭 내일인 줄만 센다', () => {
    const left = (next: string) => count([fuRow({ next })], []).followup_left
    expect(left('2026-11-01')).toBe(1)
    expect(left('2026-10-31')).toBe(0)
    expect(left('2026-11-02')).toBe(0)
    expect(left('2026-10-01')).toBe(0)
  })

  it('AC-604.5 F/U 조건부는 내일이어도 빼고, 연락함도 뺀다', () => {
    expect(count([fuRow({ next: '2026-11-01', plan: '조건부' })], []).followup_left).toBe(0)
    expect(count([fuRow({ next: '2026-11-01', contacted: true })], []).followup_left).toBe(0)
  })

  it('AC-604.5 정기 주사는 예정일이 오늘까지(지난 것 포함)인 줄을 센다', () => {
    const left = (due: string) => count([], [rcRow({ due })]).injection_left
    expect(left('2026-10-31')).toBe(1)
    expect(left('2026-10-30')).toBe(1)
    expect(left('2025-01-01')).toBe(1)
    expect(left('2026-11-01')).toBe(0)
  })

  it('AC-604.5 정기 주사 연락함은 뺀다', () => {
    expect(count([], [rcRow({ due: '2026-10-31', contacted: true })]).injection_left).toBe(0)
  })

  it('AC-604.5 두 칸을 따로 세고 늘 0 이상 정수 둘이다', () => {
    const none = count([], [])
    expect(none).toEqual({ followup_left: 0, injection_left: 0 })
    const both = count([fuRow({ next: '2026-11-01' }), fuRow({ next: '2026-11-01', key: 'x' })], [rcRow({ due: '2026-10-01' })])
    expect(both).toEqual({ followup_left: 2, injection_left: 1 })
    expect(Object.keys(both).sort()).toEqual(['followup_left', 'injection_left'])
  })

  it('AC-604.5 가짜 조각 전체: 화면 고르기와 상관없이 센다', () => {
    const fu = followupView()
    const rc = recallView()
    expect(contactCounts(fu, rc, TODAY)).toEqual({ followup_left: 2, injection_left: 3 })
  })
})

describe('fitStore · storePayload', () => {
  // 큰 가짜 기록은 파일로 두지 않고 그때 만든다. 긴 글은 글자 하나를 나눠 쓴다(메모리·시간을 아낀다)
  const LONG = '가'.repeat(4000)
  const record = (i: number, date: string, text = LONG): RecallRecord => ({ chart: String(900000 + i), name: '가상환자01', date, codes: ['A32'], text, phone: '' })
  const dayAt = (i: number) => `20${24 + Math.floor(i / 360)}-${String(Math.floor(i / 30) % 12 + 1).padStart(2, '0')}-${String(i % 30 + 1).padStart(2, '0')}`
  const bytes = (store: ContactStoreData) => Buffer.byteLength(JSON.stringify(store), 'utf8')
  const storeOf = (records: RecallRecord[], from: string | null = '2024-01-01'): ContactStoreData => ({ v: 1, marks: { k: TODAY }, recall: { from, readThrough: TODAY, records } })
  const BIG = { timeout: 60_000 } // 30MB 글자를 다룬다. 여러 작업이 나눠 쓰는 PC에서도 시간 때문에 실패하지 않게

  it('AC-604.6 한도는 30MB', () => {
    expect(MAX_STORE_BYTES).toBe(30 * 1024 * 1024)
  })

  it('AC-604.6 저장 글자는 {contact: {v: 1, marks, recall}} 모양이다', () => {
    const store = storeOf([record(0, '2026-10-01', '비타민D')])
    expect(JSON.parse(storePayload(store))).toEqual({ contact: { v: 1, marks: { k: TODAY }, recall: store.recall } })
  })

  it('AC-604.6 한도 안이면 그대로, 뺀 수 0', () => {
    const store = storeOf([record(0, '2026-10-01', '비타민D')])
    expect(fitStore(store)).toEqual({ store, trimmed: 0 })
  })

  it('AC-604.6 꼭 30MB면 그대로, 1바이트 넘으면 뺀다', BIG, () => {
    const skeleton = storeOf([record(0, '2026-01-01', ''), record(1, '2026-02-01', '')])
    const room = MAX_STORE_BYTES - bytes(skeleton)
    const fill = 'x'.repeat(room)
    const exact = storeOf([record(0, '2026-01-01', fill), record(1, '2026-02-01', '')])
    expect(bytes(exact)).toBe(MAX_STORE_BYTES)
    expect(fitStore(exact).trimmed).toBe(0)

    const over = storeOf([record(0, '2026-01-01', `${fill}x`), record(1, '2026-02-01', '')])
    const fitted = fitStore(over)
    expect(fitted.trimmed).toBe(1)
    expect(fitted.store.recall.records.map((r) => r.date)).toEqual(['2026-02-01'])
    expect(fitted.store.recall.from).toBe('2026-02-01')
  })

  it('AC-604.6 넘으면 가장 오래된 기록부터 빼고 증상 글은 자르지 않고 from을 늦춘다', BIG, () => {
    const count = 3000 // 4000자(12KB) × 3000 = 36MB
    const records = Array.from({ length: count }, (_, i) => record(i, dayAt(i)))
    const store = storeOf(records)
    const before = bytes(store)
    expect(before).toBeGreaterThan(MAX_STORE_BYTES)

    const { store: fitted, trimmed } = fitStore(store)
    expect(trimmed).toBeGreaterThan(0)
    expect(fitted.recall.records).toHaveLength(count - trimmed)
    expect(bytes(fitted)).toBeLessThanOrEqual(MAX_STORE_BYTES)
    // 하나만 덜 뺐다면 넘는다(너무 많이 빼지 않는다)
    expect(bytes({ ...fitted, recall: { ...fitted.recall, records: [records[trimmed - 1], ...fitted.recall.records] } })).toBeGreaterThan(MAX_STORE_BYTES)
    expect(fitted.recall.records[0]).toEqual(records[trimmed])
    expect(fitted.recall.records.every((r) => r.text.length === LONG.length)).toBe(true)
    expect(fitted.recall.from).toBe(records[trimmed].date)
    expect(fitted.recall.readThrough).toBe(TODAY)
    expect(fitted.marks).toEqual({ k: TODAY })
    // 받은 값은 그대로
    expect(store.recall.records).toHaveLength(count)
    expect(store.recall.from).toBe('2024-01-01')
  })

  it('AC-604.6 기록 차례가 섞여 있어도 날짜가 가장 오래된 것부터 뺀다', BIG, () => {
    const big = 'x'.repeat(16 * 1024 * 1024)
    const records = [record(1, '2026-03-01', big), record(0, '2026-01-01', big), record(2, '2026-02-01', '')]
    const { store, trimmed } = fitStore(storeOf(records))
    expect(trimmed).toBe(1)
    expect(store.recall.records.map((r) => r.date)).toEqual(['2026-02-01', '2026-03-01'])
    expect(store.recall.from).toBe('2026-02-01')
  })

  it('AC-604.6 from이 null이던 기록은 날짜가 들어가며 길어지는 몫까지 세어 크기를 지킨다', BIG, () => {
    const small = record(0, '2026-01-01', '')
    const skeleton = storeOf([small, record(1, '2026-02-01', '')], null)
    // 작은 기록 하나를 빼면 from이 null인 채로는 한도 안이지만, from에 날짜가 들어가면(4바이트 → 12바이트) 4바이트 넘는다
    const drop = Buffer.byteLength(JSON.stringify(small), 'utf8') + 1
    const fill = 'x'.repeat(MAX_STORE_BYTES - bytes(skeleton) + drop - 4)
    const { store, trimmed } = fitStore(storeOf([small, record(1, '2026-02-01', fill)], null))
    expect(trimmed).toBe(2)
    expect(store.recall).toEqual({ from: null, readThrough: TODAY, records: [] })
    expect(bytes(store)).toBeLessThanOrEqual(MAX_STORE_BYTES)
  })

  it('AC-604.6 표시가 __proto__ 열쇠여도 저장 글자에 그대로 남는다', () => {
    const store = setMark(readStore({}), '__proto__', true, TODAY)
    const text = storePayload(fitStore(store).store)
    expect(text).toContain('"__proto__":"2026-11-02"')
  })
})

// ── 리비짓에 넣음 표시(spec patients-excel TASK-4) ─────
// 표시 열쇠는 v|{줄 열쇠}다. 연락함(f|·r|)과 따로이고 휴대폰 남은 건수에 들어가지 않는다

describe('리비짓에 넣음 표시 (AC-9606.5·AC-9606.8)', () => {
  const v = (key: string) => `v|${key}`
  const marksOf = (table: Record<string, string>) => Object.assign(noMarks(), table)
  const FU_A = 'f|V0401|900101|2026-11-03'
  const FU_B = 'f|V0402|900102|2026-11-03'
  const UNDECIDED = 'f|V0201|900107|'
  const RC_C = 'r|cartilage|900201|2026-11-02'

  it('AC-9606.5 buildFollowup: 줄과 날짜 미정 줄의 revisit은 v|줄 열쇠 표시로 맞추고 연락함(f|)과 따로다', () => {
    const view = followupView(marksOf({ [v(FU_A)]: TODAY, [v(UNDECIDED)]: TODAY, [FU_B]: TODAY }))
    expect(view.rows.filter((r) => r.revisit).map((r) => r.chart)).toEqual(['900101'])
    expect(view.rows.filter((r) => r.contacted).map((r) => r.chart)).toEqual(['900102'])
    expect(view.rows.every((r) => r.revisit === true || r.revisit === false)).toBe(true)
    expect(view.undecided.map((r) => r.revisit)).toEqual([true])
    // 연락함 표시(f|)만으로는 리비짓에 넣음이 아니다
    expect(byChart(view.rows, '900102').revisit).toBe(false)
  })

  it('AC-9606.5 buildFollowup: 표시가 없으면 줄·날짜 미정 줄 모두 revisit false', () => {
    const view = followupView()
    expect(view.rows.map((r) => r.revisit)).toEqual(view.rows.map(() => false))
    expect(view.undecided.map((r) => r.revisit)).toEqual([false])
  })

  it('AC-9606.5 buildRecall: 정기 주사 줄의 revisit은 v|r| 표시로 맞추고 연락함(r|)과 따로다', () => {
    const view = recallView(firstHistory(), marksOf({ [v(RC_C)]: TODAY, 'r|vitamin-d|900101|2026-11-02': TODAY }))
    expect(view.rows.filter((r) => r.revisit).map((r) => r.key)).toEqual([RC_C])
    expect(byChart(view.rows, '900201').contacted).toBe(false)
    expect(view.rows.every((r) => r.revisit === true || r.revisit === false)).toBe(true)
  })

  it('AC-9606.5 withMarks: 표시만 바뀌면 줄의 contacted·revisit과 날짜 미정 줄의 revisit을 맞춘다', () => {
    const before = followupView()
    const after = withMarks(before, marksOf({ [v(FU_A)]: TODAY, [v(UNDECIDED)]: TODAY, [FU_B]: TODAY }))
    expect(after.rows.filter((r) => r.revisit).map((r) => r.key)).toEqual([FU_A])
    expect(after.rows.filter((r) => r.contacted).map((r) => r.key)).toEqual([FU_B])
    expect(after.undecided.map((r) => r.revisit)).toEqual([true])
    // 받은 보기 모양은 그대로
    expect(before.rows.some((r) => r.revisit)).toBe(false)
    expect(before.undecided[0].revisit).toBe(false)
    // 표시를 끄면 다시 false
    expect(withMarks(after, noMarks()).undecided.map((r) => r.revisit)).toEqual([false])
    const recall = withMarks(recallView(), marksOf({ [v(RC_C)]: TODAY }))
    expect(recall.rows.filter((r) => r.revisit).map((r) => r.key)).toEqual([RC_C])
    expect('undecided' in recall).toBe(false)
  })

  it('AC-11321.3 정기 주사 줄은 표시한 날(contactedOn)을 함께 준다. 안 한 줄 · 날짜가 아닌 값은 비어 있다', () => {
    const marks = marksOf({ [RC_C]: '2026-10-30' })
    const view = recallView(firstHistory(), marks)
    expect(view.rows.filter((r) => r.contactedOn !== undefined).map((r) => [r.key, r.contactedOn, r.contacted])).toEqual([[RC_C, '2026-10-30', true]])
    const after = withRecallMarks(view, marksOf({ [RC_C]: '모름', [v(RC_C)]: TODAY }))
    expect(byChart(after.rows, '900201')).toMatchObject({ contacted: true, revisit: true })
    expect(after.rows.every((r) => r.contactedOn === undefined)).toBe(true)
    expect(withRecallMarks(view, noMarks()).rows.every((r) => !r.contacted && r.contactedOn === undefined)).toBe(true)
  })

  it('AC-9606.8 contactCounts는 v| 표시를 세지 않는다(내일 F/U·오늘 정기 주사에 리비짓 표시가 있어도 그대로)', () => {
    const marks = marksOf({ [v(FU_A)]: TODAY, [v(FU_B)]: TODAY, [v(RC_C)]: TODAY })
    expect(contactCounts(followupView(marks), recallView(firstHistory(), marks), TODAY)).toEqual({ followup_left: 2, injection_left: 3 })
  })

  const keyF = 'f|V1|900001|2026-11-03'
  const keyU = 'f|V2|900002|'
  const keyR = 'r|vitamin-d|900001|2025-04-10'
  const undecidedRow = { key: keyU, chart: '900002', name: '가상환자02', phone: '', lastVisit: '2026-10-20', nextLabel: '미정', evidence: '추후 재내원' }
  const fu = { ...fuView([fuRow({ key: keyF })]), undecided: [undecidedRow] }
  const rc = rcView([rcRow({ key: keyR, due: '2025-04-10' })])

  it('AC-9606.8 pruneMarks: v|f|는 F/U 보기 모양이 있으면 줄이나 날짜 미정 줄에 있어야 남고, 없으면 그대로다', () => {
    const marks = { [v(keyF)]: TODAY, [v(keyU)]: TODAY, [v('f|V0|900001|2026-07-01')]: TODAY, [v('f|V9|900009|')]: TODAY }
    expect(pruneMarks(marks, { followup: fu, recall: rc }, TODAY)).toEqual({ [v(keyF)]: TODAY, [v(keyU)]: TODAY })
    expect(pruneMarks(marks, { followup: null, recall: rc }, TODAY)).toEqual(marks)
  })

  it('AC-9606.8 pruneMarks: v|r|는 정기 주사 보기 모양이 있으면 그 줄에 있어야 남고, 없으면 그대로다(F/U 날짜 미정 열쇠와 섞이지 않는다)', () => {
    const marks = { [v(keyR)]: TODAY, [v('r|vitamin-d|900001|2024-01-01')]: TODAY }
    expect(pruneMarks(marks, { followup: fu, recall: rc }, TODAY)).toEqual({ [v(keyR)]: TODAY })
    expect(pruneMarks(marks, { followup: fu, recall: null }, TODAY)).toEqual(marks)
    // 정기 주사 줄 열쇠를 v|f|로 감싸도 F/U 줄이 아니면 지운다
    expect(pruneMarks({ [v(keyR)]: TODAY, [`v|f|${keyR.slice(2)}`]: TODAY }, { followup: fu, recall: rc }, TODAY)).toEqual({ [v(keyR)]: TODAY })
  })

  it('AC-9606.8 pruneMarks: 안쪽이 f|·r|가 아닌 v| 열쇠는 그대로이고, v|가 섞여도 f|·r|·s|·l| 규칙은 그대로다', () => {
    const others = { 'v|': TODAY, 'v|s|770001|202611030900': TODAY, 'v|x': TODAY }
    expect(pruneMarks(others, { followup: fu, recall: rc }, TODAY)).toEqual(others)
    const marks = {
      [v(keyF)]: TODAY,
      [keyF]: TODAY,
      [keyR]: TODAY,
      'f|V0|900001|2026-07-01': TODAY,
      'r|vitamin-d|900001|2024-01-01': TODAY,
      [keyU]: TODAY, // 날짜 미정 줄의 연락함 열쇠는 지금처럼 F/U 줄에만 맞춘다
      's|770001|202001010900': '2019-12-31',
      's|770002|202611030900': TODAY,
      'l|880009|20250101': '2025-02-01',
    }
    expect(pruneMarks(marks, { followup: fu, recall: rc }, TODAY)).toEqual({
      [v(keyF)]: TODAY,
      [keyF]: TODAY,
      [keyR]: TODAY,
      's|770002|202611030900': TODAY,
      'l|880009|20250101': '2025-02-01',
    })
  })
})

describe('리비짓 양식 파일 줄 readRevisitRows (AC-8605.1·AC-8605.2)', () => {
  // 화면이 보낸 7칸 글(환자명·전화번호·주민등록번호·차트번호·예약시간·진료항목·담당자). 값은 모두 지어낸 것이다
  const ROW = ['가상환자01', '010-0000-0101', '', '0900101', '14:30', '진료', '']
  const OLD_ROW = ['예약 예정', '가상환자01', '010-0000-0101', '', '0900101', '2026-11-03', '14:30', '진료', '', '']

  it('AC-8605.1: 줄마다 7칸 글이고 1~1,000줄·칸 100자까지면 그 값 그대로(새 배열) 돌려준다', () => {
    expect(REVISIT_ROWS_MAX).toBe(1000)
    expect(REVISIT_CELL_MAX).toBe(100)
    const rows = [ROW, ['가'.repeat(100), '', '', '', '', '', '']]
    const read = readRevisitRows(rows)
    expect(read).toEqual(rows)
    expect(read?.[0]).not.toBe(ROW)
    expect(readRevisitRows(Array.from({ length: 1000 }, () => ROW))).toHaveLength(1000)
  })

  it('AC-8605.2: 옛 10칸·6칸·8칸 줄, 글 아닌 칸, 101자 칸, 0줄·1,001줄, 배열 아님은 null', () => {
    const bad: unknown[] = [
      [OLD_ROW],
      [ROW.slice(0, 6)],
      [[...ROW, '']],
      [[...ROW.slice(0, 6), 1]],
      [[...ROW.slice(0, 6), null]],
      [['가'.repeat(101), '', '', '', '', '', '']],
      [],
      Array.from({ length: 1001 }, () => ROW),
      [ROW, 'x'],
      'rows',
      null,
      undefined,
    ]
    for (const [index, rows] of bad.entries()) expect(readRevisitRows(rows), `사례 ${index}`).toBeNull()
  })
})

describe('울타리 (AC-2806.2)', () => {
  // 새 계산·Worker·환자 줄 파일을 실제 eslint.config.mjs로 검사한다. 환자 자료 구역 규칙(네트워크·console·저장소·supabase 막기)이 걸려 있다
  const NEW_FILES = [
    'src/lib/patients/reservations.ts',
    'src/lib/patients/lapsed.ts',
    'src/workers/patients/jobs.ts',
    'src/workers/patients/handler.ts',
    'src/components/patients/rows/ReservationRows.tsx',
    'src/components/patients/rows/LapsedRows.tsx',
  ]

  it('AC-2806.2: 새 rows 부품과 Worker·계산 파일은 lint 오류가 없다', { timeout: 60_000 }, async () => {
    const results = await new ESLint({ cwd: ROOT }).lintFiles(NEW_FILES)
    expect(results.map((r) => r.filePath.replaceAll('\\', '/').split('/src/')[1]).sort()).toEqual(NEW_FILES.map((f) => f.slice(4)).sort())
    const errors = results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${r.filePath}:${m.line} ${m.ruleId}`))
    expect(errors).toEqual([])
  })
})
