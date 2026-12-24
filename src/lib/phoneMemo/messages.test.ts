import { describe, expect, it } from 'vitest'
import { REPORT_WHY } from '../../../erp-fill/src/main'
import { ERP_REPORT_WHY } from '@/types/phoneMemo'
import commands from '@/lib/bridge/commands.json'
import { isListSpan, MAX_ITEMS, MAX_LIST_DAYS, readErpEnd, readErpRun, readPcSay, readPhoneAsk } from './messages'

const ID = 'a'.repeat(64)
const PAIR = `${'a'.repeat(64)}:${'b'.repeat(64)}`
const SIG = 'A'.repeat(86) + '=='
const ITEM = { id: ID, c: 'b'.repeat(64), name: '김민수', date: '2026-12-22', rx: [{ name: '충격파', qty: 1, benefit: false }, { name: '물리치료', qty: null, benefit: true }], dx: [{ c: 'M5456', n: '요통', m: true }, { c: 'M7531', n: '석회성 건염', m: false }, { c: 'M4806', n: '협착', m: 'x' }, { c: 'M5416', n: '방사통', m: null }], memo: '요통 지속', only: false, on: true, warns: [], today: false, manual: false, chart: [{ kind: 'subj', text: '허리 아픔' }] }

describe('AC-19109.2 폰 → PC 글 모양', () => {
  it.each([
    [{ k: 'ask', q: 'state' }],
    [{ k: 'list', day: '2026-12-22' }],
    [{ k: 'list', day: '2026-12-22', auto: true }],
    [{ k: 'edit', day: '2026-12-22', id: ID, memo: '고친 글' }],
    [{ k: 'edit', day: '2026-12-22', id: ID, notes: [{ code: 'MM421', text: 'Rt' }], picks: [{ code: 'M7531', on: false }] }],
    [{ k: 'input', day: '2026-12-22', at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: SIG, all: [PAIR] }],
    [{ k: 'stop' }],
  ])('AC-19109.2 맞는 모양 %j을 그대로 읽는다', (value) => {
    expect(readPhoneAsk(value)).toEqual(value)
  })

  it.each([
    [null],
    ['stop'],
    [{ k: 'ask', q: 'other' }],
    [{ k: 'list', day: '2026-13-01' }],
    [{ k: 'list', day: '2026-12-22', extra: 1 }],
    [{ k: 'list', day: '2026-12-22', auto: false }],
    [{ k: 'edit', day: '2026-12-22', id: 'x' }],
    [{ k: 'edit', day: '2026-12-22', id: ID, memo: 'x'.repeat(4001) }],
    [{ k: 'edit', day: '2026-12-22', id: ID, notes: [{ code: 'MM 421', text: 'Rt' }] }],
    [{ k: 'edit', day: '2026-12-22', id: ID, picks: [{ code: 'M7531', on: 'yes' }] }],
    [{ k: 'input', day: '2026-12-22', at: '17664000000001234', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: SIG, all: [PAIR] }],
    [{ k: 'input', day: '2026-12-22', at: '1766400000000', nonce: 'short', sig: SIG, all: [PAIR] }],
    [{ k: 'input', day: '2026-12-22', at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: SIG, all: [] }],
    [{ k: 'input', day: '2026-12-22', at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: SIG, all: ['nope'] }],
    [{ k: 'input', day: '2026-12-22', at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: SIG, all: Array(501).fill(PAIR) }],
    [{ k: 'run', order: [], done: 0, total: 0 }],
  ])('AC-19109.2 틀린 모양 %j는 null이다', (value) => {
    expect(readPhoneAsk(value)).toBeNull()
  })
})

describe('AC-19112.5 PC → 폰 글 모양', () => {
  it.each([
    [{ k: 'state', period: { from: '2026-12-01', to: '2026-12-23' }, institution: '12345678', ready: true }],
    [{ k: 'state', period: null, institution: '', ready: false }],
    [{ k: 'state', period: null, institution: '12345678', ready: true, opens: true }], // AC-19603.2
    [{ k: 'state', period: null, institution: '12345678', ready: true, opens: true, always: true }], // phone-always AC-19702.1
    [{ k: 'bye', always: true }], // phone-always AC-19706.2: 늘 연결을 켜서 끊긴다는 마지막 글
    [{ k: 'list', day: '2026-12-22', items: [ITEM], counts: { go: 1, check: 0, done: 2 } }],
    [{ k: 'list', day: '2026-12-22', items: [{ ...ITEM, only: true, memo: '', extra: { medicaid: false, notes: [{ code: 'MM421', name: '체외충격파', text: 'Rt' }], picks: [{ code: 'M7531', name: '석회성 건염', n: 41, on: true }] } }], counts: { go: 1, check: 0, done: 0 } }],
    // AC-19107.7 비트에 있는 메모: 바꾸거나 뒤에 붙인다
    [{ k: 'list', day: '2026-12-22', items: [{ ...ITEM, old: { how: 'replace', text: '어깨 충격파' } }], counts: { go: 1, check: 0, done: 0 } }],
    [{ k: 'list', day: '2026-12-22', items: [{ ...ITEM, old: { how: 'append', text: '어깨 충격파' } }], counts: { go: 1, check: 0, done: 0 } }],
    [{ k: 'run', order: [ID], done: 0, total: 1 }],
    [{ k: 'done', entered: 1, lines: [{ id: ID, name: '이○영', date: '2026-12-22', reason: '이미 있음' }], stopped: false, code: null, left: 0 }],
    // AC-19109.7 멈춘 끝은 오류 번호와 못 넣고 남은 수를 함께 싣는다
    [{ k: 'done', entered: 2, lines: [], stopped: true, code: 'E-PHONE-NEED-PC', left: 5 }],
    [{ k: 'error', code: 'E-PHONE-BUSY', about: 'list' }],
  ])('AC-19112.5 맞는 모양 %j을 그대로 읽는다', (value) => {
    expect(readPcSay(value)).toEqual(value)
  })

  it.each([
    [{ k: 'state', period: { from: '2026-12-01' }, institution: '1', ready: true }],
    [{ k: 'state', period: null, institution: '1', ready: true, opens: false }],
    [{ k: 'state', period: null, institution: '1', ready: true, always: false }],
    [{ k: 'bye' }],
    [{ k: 'bye', always: false }],
    [{ k: 'bye', always: true, name: '김민수' }],
    [{ k: 'done', entered: 1, lines: [], stopped: false }],
    [{ k: 'done', entered: 1, lines: [], stopped: true, code: 'not-a-code', left: 0 }],
    [{ k: 'done', entered: 1, lines: [], stopped: true, code: 'E-PHONE-NEED-PC', left: -1 }],
    [{ k: 'list', day: '2026-12-22', items: [{ ...ITEM, id: 'x' }], counts: { go: 1, check: 0, done: 0 } }],
    [{ k: 'list', day: '2026-12-22', items: [{ ...ITEM, chart: [{ kind: 'subj' }] }], counts: { go: 1, check: 0, done: 0 } }],
    [{ k: 'list', day: '2026-12-22', items: [{ ...ITEM, rx: '충격파' }], counts: { go: 1, check: 0, done: 0 } }],
    [{ k: 'list', day: '2026-12-22', items: [{ ...ITEM, rx: [{ name: '충격파', qty: '1', benefit: false }] }], counts: { go: 1, check: 0, done: 0 } }],
    [{ k: 'list', day: '2026-12-22', items: [{ ...ITEM, dx: [{ c: 'M5456', n: '요통', m: 'y' }] }], counts: { go: 1, check: 0, done: 0 } }],
    [{ k: 'list', day: '2026-12-22', items: [{ ...ITEM, old: { how: 'delete', text: '어깨' } }], counts: { go: 1, check: 0, done: 0 } }],
    [{ k: 'list', day: '2026-12-22', items: [ITEM], counts: { go: -1, check: 0, done: 0 } }],
    [{ k: 'list', day: '2026-12-22', items: Array(MAX_ITEMS + 1).fill(ITEM), counts: { go: 1, check: 0, done: 0 } }],
    [{ k: 'run', order: ['x'], done: 0, total: 1 }],
    [{ k: 'run', order: [ID], done: 2, total: 1 }],
    [{ k: 'error', code: 'bad code', about: 'list' }],
    [{ k: 'error', code: 'E-PHONE-BUSY', about: 'other' }],
    [{ k: 'stop' }],
  ])('AC-19112.5 틀린 모양 %j는 null이다', (value) => {
    expect(readPcSay(value)).toBeNull()
  })
})

describe('REQ-19120 기간 글 모양', () => {
  const SPAN = { day: '2026-12-14', to: '2026-12-19' }
  const INPUT = { at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: SIG, all: [PAIR] }

  it.each([[{ k: 'list', ...SPAN }], [{ k: 'edit', ...SPAN, id: ID, memo: '고친 글' }], [{ k: 'input', ...SPAN, ...INPUT }]])('AC-19120.3 AC-19120.5 폰 글 %j에 기간의 끝(to)을 읽는다', (value) => {
    expect(readPhoneAsk(value)).toEqual(value)
  })

  it('AC-19120.4 PC 목록도 기간의 끝(to)을 읽는다', () => {
    const say = { k: 'list', ...SPAN, items: [{ ...ITEM, date: '2026-12-15' }], counts: { go: 1, check: 0, done: 2 } }
    expect(readPcSay(say)).toEqual(say)
  })

  it.each([
    ['끝이 시작보다 앞', '2026-12-13'],
    ['하루(끝 = 시작)는 싣지 않는다', '2026-12-14'],
    ['36일', '2027-01-18'],
    ['없는 날', '2026-12-32'],
    ['날짜가 아님', null],
  ])('AC-19120.3 %s이면 모양이 틀린 글이다', (_, to) => {
    const span = { day: SPAN.day, to }
    for (const ask of [{ k: 'list', ...span }, { k: 'edit', ...span, id: ID, memo: '글' }, { k: 'input', ...span, ...INPUT }]) expect(readPhoneAsk(ask)).toBeNull()
    expect(readPcSay({ k: 'list', ...span, items: [], counts: { go: 0, check: 0, done: 0 } })).toBeNull()
  })

  it('AC-19120.6 저절로 부르는 글에는 기간을 실을 수 없다', () => {
    expect(readPhoneAsk({ k: 'list', day: SPAN.day, auto: true })).toEqual({ k: 'list', day: SPAN.day, auto: true })
    expect(readPhoneAsk({ k: 'list', ...SPAN, auto: true })).toBeNull()
  })

  it('AC-19120.2 AC-19120.3 35일까지이고, 한도는 불러오기 명령(claim.month)과 같다', () => {
    expect(isListSpan('2026-12-14', '2027-01-17')).toBe(true)
    expect(isListSpan('2026-12-14', '2027-01-18')).toBe(false)
    expect(MAX_LIST_DAYS).toBe(commands.commands['claim.month'].maxDays)
  })
})

describe('AC-19121.8 처방코드 칸', () => {
  const listWith = (rx: unknown) => ({ k: 'list', day: '2026-12-22', items: [{ ...ITEM, rx: [rx] }], counts: { go: 1, check: 0, done: 0 } })

  it('AC-19121.8 처방 줄에 코드가 있으면 읽고, 없는 옛 PC의 줄도 받는다. 글이 아니거나 길면 받지 않는다', () => {
    const line = { name: '충격파', qty: 1, benefit: false }
    for (const rx of [{ code: 'SZ084', ...line }, { code: 'SZ084', ...line, proc: true }, line]) expect(readPcSay(listWith(rx))).toEqual(listWith(rx))
    for (const code of [84, 'x'.repeat(21)]) expect(readPcSay(listWith({ code, ...line }))).toBeNull()
    expect(readPcSay(listWith({ ...line, proc: false }))).toBeNull()
  })
})

// 특정내역 코드는 PC 목록 코드 모양(lib/precheck/extras isNoteCode), 상병은 그 파일의 상병 모양(cleanDxCode)과 같다: 한 사람 코드 하나로 그날 목록 전체가 E-PHONE-BAD가 되지 않게(fix-round1 K1)
describe('AC-19108.2 · AC-19107.4 특정내역 · 상병 코드 모양은 PC와 같다', () => {
  const DAY = '2026-12-22'
  const listWith = (notes: unknown[], picks: unknown[]) => ({ k: 'list', day: DAY, items: [{ ...ITEM, extra: { medicaid: false, notes, picks } }], counts: { go: 1, check: 0, done: 0 } })

  it.each([['도수'], ['a_b'], ['a-b'], ['eb422'], ['MM421']])('AC-19107.4 · AC-19108.2 특정내역 코드 %s도 목록과 고치기에서 읽는다', (code) => {
    expect(readPcSay(listWith([{ code, name: '체외충격파', text: 'Rt' }], []))).not.toBeNull()
    expect(readPhoneAsk({ k: 'edit', day: DAY, id: ID, notes: [{ code, text: 'Rt' }] })).not.toBeNull()
  })

  it.each([['MM 421'], ['x'.repeat(11)], ['a/b']])('AC-19108.2 특정내역 코드 모양이 아닌 %j는 받지 않는다', (code) => {
    expect(readPhoneAsk({ k: 'edit', day: DAY, id: ID, notes: [{ code, text: 'Rt' }] })).toBeNull()
  })

  it('AC-19107.4 더 긴 세부 코드가 있는 추천(more)은 짧은 모양 그대로 읽는다', () => {
    expect(readPcSay(listWith([], [{ code: 'M5', name: '상병', n: 2, more: true, on: false }, { code: 'M5456', name: '요통', n: 3, on: true }]))).not.toBeNull()
  })

  it.each([['M54.56'], ['m5456'], ['M5']])('AC-19108.2 고를 상병 %j는 상병 모양(점 · 작은 글자 없음)이 아니면 받지 않는다', (code) => {
    expect(readPhoneAsk({ k: 'edit', day: DAY, id: ID, picks: [{ code, on: true }] })).toBeNull()
    expect(readPcSay(listWith([], [{ code, name: '상병', n: 1, on: true }]))).toBeNull()
  })
})

// 폰으로 ERP 마감일지 채우기(specs/phone-erp design.md 2절)
const JOB = {
  v: 1,
  id: 'perp-1',
  hospital: '샘플정형외과의원',
  source: 'bit',
  madeAt: 1766399990000,
  cells: [{ j: 1, box: '환자현황', row: '신환' }, { j: 2, field: '예약 부도' }],
  days: [{ date: '2026-12-20', zero: true, values: [null, null] }, { date: '2026-12-21', zero: false, values: ['12', null] }],
}
const NUMS = { k: 'erpNums', from: '2026-12-20', to: '2026-12-21', job: JSON.stringify(JOB), whys: [[null, null], [null, 'unpicked']], warns: [{ date: '2026-12-21', text: '치료재료 중 ERP 줄에 넣지 않은 것: 도수치료 12,000원' }], notes: ['예약은 비트 메모 번호로 셌어요.'] }
const RUN = { id: 'perp-1', from: '2026-12-20', to: '2026-12-21', days: 1, i: 1, of: 1, day: '2026-12-21', step: 'fill' }
const REPORT = { s: 'done', days: 1, cells: 111, skipped: 0, failed: 0, missed: 0, why: 'none' }
const END = { id: 'perp-1', at: 1766400000000, from: '2026-12-20', to: '2026-12-21', days: 1, blank: 20, report: REPORT }
const FILL = { k: 'erpFill', h: 'a'.repeat(64), at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: SIG }

describe('AC-19402.4 · AC-19403.2 폰 → PC ERP 글 모양', () => {
  it.each([[{ k: 'erp' }], [{ k: 'erpNums', from: '2026-12-01', to: '2026-12-31' }], [{ k: 'erpNums', from: '2026-12-23', to: '2026-12-23' }], [FILL], [{ k: 'erpStop', id: 'perp-1' }]])('AC-19403.2 맞는 모양 %j을 그대로 읽는다', (value) => {
    expect(readPhoneAsk(value)).toEqual(value)
  })

  it.each([
    [{ k: 'erp', q: 'state' }],
    [{ k: 'erpNums', from: '2026-12-23' }],
    [{ k: 'erpNums', from: '2026-12-24', to: '2026-12-23' }],
    // 32일
    [{ k: 'erpNums', from: '2026-11-30', to: '2026-12-31' }],
    [{ k: 'erpNums', from: '2026-12-23', to: '2026-12-23', auto: true }],
    [{ ...FILL, h: 'A'.repeat(64) }],
    [{ ...FILL, at: '0' }],
    [{ ...FILL, nonce: 'x' }],
    [{ ...FILL, sig: 'x' }],
    [{ ...FILL, job: '{}' }],
    [{ k: 'erpStop', id: 'perp-1', now: true }],
    [{ k: 'erpStop' }],
    [{ k: 'erpStop', id: '' }],
    [{ k: 'erpStop', id: 'x'.repeat(65) }],
  ])('AC-19403.2 틀린 모양 %j는 null이다', (value) => {
    expect(readPhoneAsk(value)).toBeNull()
  })
})

describe('AC-19402.4 PC → 폰 ERP 글 모양', () => {
  it.each([
    [{ k: 'erpState', institution: '12345678', hospital: '샘플정형외과의원', code: null, run: null, end: null }],
    [{ k: 'erpState', institution: '12345678', hospital: '샘플정형외과의원', code: 'E-PHONE-ERP-SETUP', run: null, end: END }],
    [{ k: 'erpState', institution: '12345678', hospital: '샘플정형외과의원', code: null, run: RUN, end: null }],
    [NUMS],
    [{ k: 'erpRun', run: { ...RUN, i: 0, of: 0, day: null, step: 'open' } }],
    [{ k: 'erpEnd', end: END }],
    [{ k: 'erpEnd', end: { ...END, report: null } }],
    [{ k: 'error', code: 'E-PHONE-ERP-CHANGED', about: 'erpFill' }],
    [{ k: 'error', code: 'E-PHONE-ERP-SETUP', about: 'erpNums' }],
    [{ k: 'error', code: 'E-PHONE-BUSY', about: 'erp' }],
    [{ k: 'error', code: 'E-PHONE-BUSY', about: 'erpStop' }],
  ])('AC-19402.4 맞는 모양 %j을 그대로 읽는다', (value) => {
    expect(readPcSay(value)).toEqual(value)
  })

  const jobWith = (change: object) => ({ ...NUMS, job: JSON.stringify({ ...JOB, ...change }) })
  it.each([
    ['쪽지가 글이 아님', { ...NUMS, job: JOB }],
    ['쪽지 JSON이 깨짐', { ...NUMS, job: '{' }],
    ['쪽지에 모르는 칸', jobWith({ names: ['김민수'] })],
    ['의사랑 쪽지', jobWith({ source: 'uisarang' })],
    ['까닭의 날 수가 다름', { ...NUMS, whys: [[null, 'unpicked']] }],
    ['까닭의 칸 수가 다름', { ...NUMS, whys: [[null, null], ['unpicked']] }],
    ['모르는 까닭', { ...NUMS, whys: [[null, null], [null, 'other']] }],
    ['값이 있는 칸에 까닭', { ...NUMS, whys: [[null, null], ['unpicked', null]] }],
    ['쪽지에 없는 날의 확인', { ...NUMS, warns: [{ date: '2026-12-22', text: 'x' }] }],
    ['모르는 칸', { ...NUMS, patients: [] }],
    ['숫자 기간 없음', { ...NUMS, from: undefined }],
    ['숫자 기간 밖의 날', { ...NUMS, from: '2026-12-21' }],
    ['진행 이름표 없음', { k: 'erpRun', run: { ...RUN, id: undefined } }],
    ['결과 이름표 없음', { k: 'erpEnd', end: { ...END, id: '' } }],
    ['진행 단계', { k: 'erpRun', run: { ...RUN, step: 'other' } }],
    ['진행 차례', { k: 'erpRun', run: { ...RUN, i: 2 } }],
    ['진행 날짜', { k: 'erpRun', run: { ...RUN, day: '12월 21일' } }],
    ['결과 상태', { k: 'erpEnd', end: { ...END, report: { ...REPORT, s: 'ok' } } }],
    ['결과 까닭', { k: 'erpEnd', end: { ...END, report: { ...REPORT, why: 'other' } } }],
    ['결과 음수', { k: 'erpEnd', end: { ...END, report: { ...REPORT, cells: -1 } } }],
    ['결과에 글', { k: 'erpEnd', end: { ...END, hospital: '샘플' } }],
    ['상태 까닭 번호', { k: 'erpState', institution: '1', hospital: '샘플', code: 'setup', run: null, end: null }],
    ['모르는 일', { k: 'error', code: 'E-PHONE-BUSY', about: 'erpOther' }],
  ])('AC-19402.4 %s이면 null이다', (_name, value) => {
    expect(readPcSay(value)).toBeNull()
  })

  it('AC-19402.4 한 번에 31일 쪽지까지 읽고 32일은 읽지 않는다', () => {
    const days = (n: number) => Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10), zero: false, values: ['1', null] }))
    const nums = (n: number) => ({ ...NUMS, from: '2026-11-01', to: '2026-12-01', job: JSON.stringify({ ...JOB, days: days(n) }), whys: Array(n).fill([null, 'unpicked']), warns: [] })
    expect(readPcSay(nums(31))).not.toBeNull()
    expect(readPcSay(nums(32))).toBeNull()
  })

  it('AC-19404.2 진행 · 결과 하나씩 읽기는 도우미 답을 볼 때도 쓴다. 까닭 목록은 erp-fill과 같다', () => {
    expect(readErpRun(RUN)).toEqual(RUN)
    expect(readErpRun({ ...RUN, hospital: '샘플' })).toBeNull()
    expect(readErpEnd(END)).toEqual(END)
    expect(readErpEnd({ ...END, at: -1 })).toBeNull()
    expect([...ERP_REPORT_WHY]).toEqual([...REPORT_WHY])
  })
})

// 의사랑 병원의 폰 ERP(specs/phone-erp-uis design.md 4절): 도우미가 만든 쪽지 · 받는 걸음 · 받아 둔 숫자
const UIS_ID = 'c'.repeat(32)
const UIS_JOB = { ...JOB, source: 'uisarang' }
const UIS_NUMS = { ...NUMS, job: JSON.stringify(UIS_JOB), whys: [[null, null], [null, 'none']], notes: [], uis: { id: UIS_ID, at: 1766400000000 } }
const PULL = { id: UIS_ID, from: '2026-12-20', to: '2026-12-21', i: 1, of: 2, day: '2026-12-20', step: 'income' }
const UIS_STATE = { k: 'erpState', institution: 'a'.repeat(20), hospital: '샘플정형외과의원', code: null, run: null, end: null }

describe('REQ-20004 · 20005 의사랑 폰 ERP 글 모양', () => {
  it.each([
    [{ k: 'erpNums', from: '2026-12-20', to: '2026-12-21', kept: true }],
    [{ k: 'erpDrop', id: UIS_ID }],
    [{ k: 'erpStop', id: UIS_ID }],
  ])('AC-20004.5 폰 → PC %j을 그대로 읽는다', (value) => {
    expect(readPhoneAsk(value)).toEqual(value)
  })

  it.each([
    [{ k: 'erpNums', from: '2026-12-20', to: '2026-12-21', kept: false }],
    [{ k: 'erpDrop' }],
    [{ k: 'erpDrop', id: '' }],
    [{ k: 'erpDrop', id: UIS_ID, now: true }],
  ])('AC-20004.5 틀린 폰 글 %j는 null이다', (value) => {
    expect(readPhoneAsk(value)).toBeNull()
  })

  it.each([
    [{ ...UIS_STATE, uis: { pull: null, ready: null } }],
    [{ ...UIS_STATE, uis: { pull: PULL, ready: null } }],
    [{ ...UIS_STATE, uis: { pull: null, ready: { id: UIS_ID, from: '2026-12-20', to: '2026-12-21' } } }],
    [{ k: 'erpPull', pull: PULL }],
    [{ k: 'erpPull', pull: { ...PULL, step: 'wait' } }],
    [UIS_NUMS],
  ])('AC-20004.2 · AC-20005.2 PC → 폰 %#번째 모양을 그대로 읽는다', (value) => {
    expect(readPcSay(value)).toEqual(value)
  })

  it.each([
    ['상태의 모르는 칸', { ...UIS_STATE, uis: { pull: null, ready: null, name: '김민수' } }],
    ['상태의 빠진 칸', { ...UIS_STATE, uis: { pull: null } }],
    ['모르는 걸음', { k: 'erpPull', pull: { ...PULL, step: 'patients' } }],
    ['0일째', { k: 'erpPull', pull: { ...PULL, i: 0 } }],
    ['모두보다 큰 날', { k: 'erpPull', pull: { ...PULL, i: 3 } }],
    ['기간 밖 날', { k: 'erpPull', pull: { ...PULL, day: '2026-12-22' } }],
    ['32일', { k: 'erpPull', pull: { ...PULL, from: '2026-11-30', to: '2026-12-31' } }],
    ['이름표가 붙은 비트 쪽지', { ...UIS_NUMS, job: JSON.stringify(JOB) }],
    ['받은 때 없음', { ...UIS_NUMS, uis: { id: UIS_ID } }],
    ['다른 종류의 쪽지', { ...UIS_NUMS, job: JSON.stringify({ ...JOB, source: 'excel' }) }],
  ])('AC-20004.2 · AC-20005.2 틀린 모양(%s)은 null이다', (_, value) => {
    expect(readPcSay(value)).toBeNull()
  })

  it('AC-20007.2 비트 병원의 글은 지금 모양 그대로다: uis 칸이 생기지 않는다', () => {
    expect(Object.keys(readPcSay({ ...UIS_STATE, institution: '12345678' })!)).not.toContain('uis')
    expect(Object.keys(readPcSay(NUMS)!)).not.toContain('uis')
  })
})
