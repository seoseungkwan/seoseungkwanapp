import { beforeAll, describe, expect, it } from 'vitest'
import { NEW_ITEM } from '@/lib/audit/own'
import { NO_SETTINGS } from '@/lib/precheck/rules/engine'
import type { ClaimMonthJson, Tables } from '@/types/precheck'
import type { OwnItem } from '@/types/auditOwn'
import { loadTables } from '@/workers/precheck/tables'
import { fakeMonth, type FakeRx, type FakeVisit } from './fakeMonth.test.data'
import { BLANK_RULE } from './own'
import { scanMonth } from './scan'

// 더한 항목과 차트 글 없는 날 찾기(specs/audit-own REQ-15602 · REQ-15604). 환자와 글은 모두 지어낸 값이다

let tables: Tables
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error(loaded.code)
  tables = loaded.value
}, 60_000)

const OCT = { from: '2026-10-01', to: '2026-10-31' }
const of = (...codes: string[]) => codes.map((code) => ({ code, name: '' }))
const item = (more: Partial<OwnItem>): OwnItem => ({ ...NEW_ITEM, id: 'own-a1', name: '이름', codes: of('MM131'), ...more })
const day = (id: string, chart: number, date: string, rx: FakeRx[], text = 'S) 목이 아픔', dx = 'M791'): FakeVisit => ({ id, chart, date, rx, text, dx })
const scan = (visits: FakeVisit[], items: OwnItem[], change: (raw: ClaimMonthJson) => ClaimMonthJson = (raw) => raw, visible = OCT) =>
  scanMonth(change(fakeMonth(visits)), visible, tables, { settings: NO_SETTINGS, updates: [], own: items })
const found = (visits: FakeVisit[], more: Partial<OwnItem>, change?: (raw: ClaimMonthJson) => ClaimMonthJson) =>
  scan(visits, [item(more)], change).hits.filter(({ ruleId }) => ruleId === 'own-a1').map(({ row }) => [row.chart, row.date, row.detail])
const A: FakeRx = ['MM131']
const B: FakeRx = ['MM010']

describe('더한 항목 찾기', () => {
  it('AC-15602.1: 이 처방을 청구한 날 모두. 앞쪽 날은 빼고 최근 날부터 나온다', () => {
    const visits = [day('a', 1, '2026-09-30', [A]), day('b', 1, '2026-10-02', [A, B]), day('c', 2, '2026-10-05', [B]), day('d', 3, '2026-10-09', [A])]
    expect(found(visits, { kind: 'code' })).toEqual([['900003', '2026-10-09', 'MM131'], ['900001', '2026-10-02', 'MM131']])
    expect(scan(visits, [item({ kind: 'code' })]).hits.find(({ ruleId }) => ruleId === 'own-a1')).toMatchObject({ kind: 'own', grade: '확인필요', row: { key: 'own-a1|900003|2026-10-09', name: '가상환자3' } })
  })

  it('AC-15602.1: 비트 코드로도 보험코드로도 맞추고 다섯 자리는 앞 다섯 자리로 맞춘다', () => {
    const visits = [day('a', 1, '2026-10-02', [['L1']]), day('b', 2, '2026-10-03', [['MM131010']]), day('c', 3, '2026-10-04', [['MM1310']])]
    expect(found(visits, { kind: 'code', codes: of('625300030') })).toEqual([['900001', '2026-10-02', 'L1']])
    expect(found(visits, { kind: 'code', codes: of('L1') })).toHaveLength(1)
    expect(found(visits, { kind: 'code' }).map(([chart]) => chart)).toEqual(['900003', '900002'])
    expect(found(visits, { kind: 'code', codes: of('L1', 'MM131') })).toHaveLength(3)
    expect(found(visits, { kind: 'code', codes: of('MM13') })).toEqual([])
  })

  it('AC-15602.1: 두 처방을 같은 날 함께 · 다른 처방이 없음', () => {
    const visits = [day('a', 1, '2026-10-02', [A, B]), day('b', 2, '2026-10-03', [A]), day('c', 2, '2026-10-04', [B])]
    expect(found(visits, { kind: 'pair', more: of('MM010', 'MM020') })).toEqual([['900001', '2026-10-02', 'MM131 + MM010']])
    expect(found(visits, { kind: 'without', more: of('MM010', 'MM020') })).toEqual([['900002', '2026-10-03', 'MM131 · MM010 · MM020 없음']])
    expect(found(visits, { kind: 'without', more: [{ code: 'MM020', name: '가상 심층열' }] }).map(([, , detail]) => detail)).toEqual(['MM131 · 가상 심층열 없음', 'MM131 · 가상 심층열 없음'])
  })

  it('AC-15602.1: 상병은 앞자리로 맞추고 배제상병은 세지 않는다', () => {
    const visits = [day('a', 1, '2026-10-02', [A], undefined, 'M791'), day('b', 2, '2026-10-03', [A], undefined, 'M5456')]
    expect(found(visits, { kind: 'dx', dx: of('M79') })).toEqual([['900002', '2026-10-03', 'MM131 · 지금 상병 M5456']])
    const ruledOut = (raw: ClaimMonthJson) => ({ ...raw, s83d: raw.s83d.map((row) => ({ ...row, 주상병여부: '배재상병' })) })
    expect(found(visits, { kind: 'dx', dx: of('M79') }, ruledOut).map(([, , detail]) => detail)).toEqual(['MM131 · 상병 없음', 'MM131 · 상병 없음'])
  })

  it('AC-15602.1: 차트의 말은 빈칸과 대소문자를 가리지 않고 하나라도 있으면 걸리지 않는다', () => {
    const visits = [day('a', 1, '2026-10-02', [A], 'P) 스트 레칭 교육'), day('b', 2, '2026-10-03', [A], 'P) c-ARM 사용'), day('c', 3, '2026-10-04', [A], 'P) 주사')]
    expect(found(visits, { kind: 'word', words: ['스트레칭', 'C-arm'] })).toEqual([['900003', '2026-10-04', "MM131 · 차트에 '스트레칭' · 'C-arm' 없음"]])
  })

  it('AC-15602.1: 머리말과 줄 번호도 차트에 적힌 그대로 찾는다', () => {
    const texts = [['PE) ROM 정상', 'pe'], ['Dx: 경추염좌', 'Dx'], ['목 통증 Tx) 스트레칭 교육', 'Tx'], ['Plan: 1주 뒤', 'plan:'], ['1) 주사; 2) 약', '2) 약']]
    for (const [text, word] of texts) expect(found([day('a', 1, '2026-10-02', [A], text)], { kind: 'word', words: [word] }), text).toEqual([])
  })

  it('AC-15602.1: 한 처방이 비트 코드와 보험코드로 두 칸에 들었으면 함께 청구한 것이 아니다', () => {
    const visits = [day('a', 1, '2026-10-02', [['L1']]), day('b', 2, '2026-10-03', [['L1'], ['T1']])]
    expect(found(visits, { kind: 'pair', codes: of('L1'), more: of('625300030') })).toEqual([])
    expect(found(visits, { kind: 'pair', codes: of('L1'), more: of('625300030', 'T1') })).toEqual([['900002', '2026-10-03', 'L1 + T1']])
  })

  it('AC-15602.1: 같은 날 내원번호가 둘이면 글과 상병을 합쳐 본다', () => {
    const visits = [day('a', 1, '2026-10-02', [A], 'S) 목'), day('b', 1, '2026-10-02', [], 'P) 스트레칭', 'M5456')]
    expect(found(visits, { kind: 'word', words: ['스트레칭'] })).toEqual([])
    expect(found(visits, { kind: 'dx', dx: of('M54') })).toEqual([])
    // 글 없는 내원의 상병도 그날 것이다
    expect(found([visits[0], { ...visits[1], text: '' }], { kind: 'dx', dx: of('M54') })).toEqual([])
  })

  it('AC-15602.2: 한 달에 N번을 처음 넘은 날 한 건이고, 하루에 여러 줄이어도 한 번이다', () => {
    const visits = [1, 3, 5, 9].map((date) => day(`a${date}`, 1, `2026-10-0${date}`, [A, A])).concat(day('p', 1, '2026-09-30', [A]), day('b', 2, '2026-10-02', [A]), day('c', 2, '2026-10-03', [A]))
    expect(found(visits, { kind: 'many', max: 2 })).toEqual([['900001', '2026-10-05', 'MM131 · 10월에 4번(1 · 3 · 5 · 9일)']])
    expect(found(visits, { kind: 'many', max: 4 })).toEqual([])
    // AC-15602.3: 글이 없는 날도 세고 어느 날인지 적는다
    const some = visits.map((visit) => (visit.chart === 1 && visit.date > '2026-10-04' ? { ...visit, text: '' } : visit))
    expect(found(some, { kind: 'many', max: 2 })).toEqual([['900001', '2026-10-05', 'MM131 · 10월에 4번(1 · 3 · 5 · 9일) · 차트 글 없음(5 · 9일)']])
  })

  it('AC-15602.4: 비급여로 든 처방도 찾고 그렇게 적는다', () => {
    const visits = [day('a', 1, '2026-10-02', [A, ['MY142', '가상 증식치료', '1', '비급여']])]
    expect(found(visits, { kind: 'pair', more: of('MY142') })).toEqual([['900001', '2026-10-02', 'MM131 + MY142(비급여)']])
  })

  it('AC-15602.5: 상병 자료가 오지 않은 달은 상병 항목을 못 본 달이다', () => {
    const none = (raw: ClaimMonthJson) => ({ ...raw, s83d: [], counts: { ...raw.counts, s83d: 0 } })
    const result = scan([day('a', 1, '2026-10-02', [A])], [item({ kind: 'dx', dx: of('M79') }), item({ id: 'own-b1' })], none)
    expect(result.hits.filter(({ kind }) => kind === 'own').map(({ ruleId }) => ruleId)).toEqual(['own-b1'])
    expect(result.ran).toContain('own-b1')
    expect(result.ran).not.toContain('own-a1')
  })
})

describe('차트 글이 없는 날', () => {
  const blank = day('a', 1, '2026-10-02', [A, B], '')
  const written = day('b', 2, '2026-10-03', [A])
  it('AC-15602.3: 더한 항목은 글이 없는 날도 찾고 그렇게 적는다', () => {
    expect(found([blank, written], { kind: 'word', words: ['목'] })).toEqual([['900001', '2026-10-02', 'MM131 · 차트 글 없음']])
    expect(found([blank, written], { kind: 'code' })).toEqual([['900002', '2026-10-03', 'MM131'], ['900001', '2026-10-02', 'MM131 · 차트 글 없음']])
  })

  it('AC-15602.3: 글이 없는 날의 상병은 내원번호로 잇고, 못 이으면 못 찾았다고 적는다', () => {
    expect(found([blank, written], { kind: 'dx', dx: of('M79') })).toEqual([])
    expect(found([blank, written], { kind: 'dx', dx: of('M17') })).toEqual([['900002', '2026-10-03', 'MM131 · 지금 상병 M791'], ['900001', '2026-10-02', 'MM131 · 지금 상병 M791 · 차트 글 없음']])
    const lost = (raw: ClaimMonthJson) => ({ ...raw, history: raw.history.map((row) => (row.v === 'a' ? { ...row, v: '' } : row)) })
    expect(found([blank, written], { kind: 'dx', dx: of('M79') }, lost)).toEqual([['900001', '2026-10-02', 'MM131 · 상병을 못 찾음 · 차트 글 없음']])
  })

  it('AC-15604.1: 급여 처방이 있는데 글이 하나도 없는 날을 한 건씩 낸다. 비급여뿐인 날 · 글 있는 날 · 앞쪽 날은 아니다', () => {
    const paid = day('c', 3, '2026-10-04', [['MY142', '가상 증식치료', '1', '비급여']], '')
    const half = [day('d', 4, '2026-10-05', [A], ''), day('e', 4, '2026-10-05', [], 'S) 목')]
    const before = day('f', 5, '2026-09-30', [A], '')
    const hits = scan([blank, written, paid, ...half, before], []).hits.filter(({ ruleId }) => ruleId === BLANK_RULE)
    expect(hits).toMatchObject([{ kind: 'blank', grade: '확인필요', title: '청구는 했는데 차트 글이 없는 날', row: { key: `${BLANK_RULE}|900001|2026-10-02`, name: '', detail: '처방 MM131 · MM010' } }])
    expect(BLANK_RULE).not.toContain('|')
  })

  it('AC-15604.1: 차트를 다른 날 적었어도 내원번호가 이어지면 글이 있는 날이다', () => {
    const late = (raw: ClaimMonthJson) => ({ ...raw, s83: raw.s83.map((row) => (row.내원번호 === 'a' ? { ...row, 기록날짜: '2026-10-05' } : row)) })
    const visits = [day('a', 1, '2026-10-02', [A], 'P) 스트레칭'), written]
    expect(scan(visits, [], late).hits.filter(({ kind }) => kind === 'blank')).toEqual([])
    expect(found(visits, { kind: 'word', words: ['스트레칭'] }, late).map(([chart]) => chart)).toEqual(['900002'])
    // 늦게 적은 날에 그 환자의 글 없는 내원이 또 있으면 그날은 글이 없는 날이다
    const again = day('c', 1, '2026-10-05', [A], '', 'S1234')
    expect(scan([...visits, again], [], late).hits.filter(({ kind }) => kind === 'blank').map(({ row }) => [row.chart, row.date])).toEqual([['900001', '2026-10-05']])
    expect(found([...visits, again], { kind: 'dx', dx: of('M79') }, late)).toEqual([['900001', '2026-10-05', 'MM131 · 지금 상병 S1234 · 차트 글 없음']])
  })

  it('AC-15604.1: 처방이 많으면 여섯 개까지 적고 나머지 수를 적는다', () => {
    const many = day('a', 1, '2026-10-02', ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'].map((code): FakeRx => [code]), '')
    expect(scan([many, written], []).hits.find(({ kind }) => kind === 'blank')!.row.detail).toBe('처방 A1 · A2 · A3 · A4 · A5 · A6 외 2개')
  })

  it('AC-15604.2: 같은 달 다른 날에 이름이 있으면 그 이름이다', () => {
    const hits = scan([blank, day('z', 1, '2026-10-20', [B])], []).hits
    expect(hits.find(({ kind }) => kind === 'blank')!.row.name).toBe('가상환자1')
  })
})

describe('처방 이름', () => {
  it('AC-15601.2: 살펴본 달의 처방 목록에서 비트 코드와 보험코드마다 이름을 낸다. 보험코드가 같은 처방이 여럿이면 몇 개인지 적는다', () => {
    const { rxNames } = scan([day('a', 1, '2026-10-02', [A])], [])
    expect(rxNames).toMatchObject({ '625300030': '가상마취주', HA280: '관절조영술', N1: '리도카인 가상주', C2: '가상영상주 큰병' })
    expect(rxNames.L1).toBe('가상마취주')
    const shared = (raw: ClaimMonthJson) => ({ ...raw, catalog: { codes: [['DS30', '가상도수 30분'], ['DS60', '가상도수 60분']].map(([code, name]) => ({ code, name, kind: 'procedure' as const, active: true, standardCode: 'MX122' })), la: [] } })
    expect(scan([day('a', 1, '2026-10-02', [A])], [], shared).rxNames).toEqual({ MX122: '가상도수 30분 외 1개', DS30: '가상도수 30분', DS60: '가상도수 60분' })
  })
})
