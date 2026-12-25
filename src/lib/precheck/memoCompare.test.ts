import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { BitMemos, ClaimMemosJson, MemoCompare, Visit, VisitMemo, VisitMemoView } from '@/types/precheck'
import { bitMemoOf, compareMemo, dayMemoCounts, inputPlan, joinedMemo, readBitMemos, replacesOf, visitMemos } from './memoCompare'

// 비트 메모 비교(REQ-016). 메모는 모두 지어낸 것이다.
// 비교 사례는 도우미 시험(helper/tests/Precheck.Core.Tests/Claim/MemoCompare.test.cs)과 같은 파일을 읽는다: 두 쪽이 같은 답을 내야 두 번 입력을 막는다(AC-016.2·AC-035.3)

type Expected = { helper: MemoCompare; web: MemoCompare; webRecord?: MemoCompare; webOtherRecord?: MemoCompare }
/** 줄마다 쪽별 기대값(AC-6611.3): helper = 도우미(정확히 같을 때만 같음), web = 붙임 기록 없음, webRecord = record가 붙임 기록, webOtherRecord = 앞 글이 다른 붙임 기록 */
type SharedCase = { name: string; ours: string; inBit: string | null; expected: Expected; record?: string; ac?: string }
const SHARED: SharedCase[] = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../helper/tests/Precheck.Core.Tests/Claim/memo-compare-cases.test.json', import.meta.url)), 'utf-8'),
)
/** 앞 글이 다른 붙임 기록: 어느 줄의 비트 앞 글과도 같지 않다 */
const OTHER_RECORD = '◈다른 앞 글'

describe('AC-016.2 compareMemo: 줄바꿈만 맞추고 글자 그대로', () => {
  it('AC-016.2: 공유 사례 파일이 네 갈래를 모두 담는다', () => {
    expect(new Set(SHARED.map((c) => c.expected.web))).toEqual(new Set(['같음', '다름', '비트에 없음', '조회 못함']))
  })

  it.each(SHARED.map((c) => [c.name, c] as const))('AC-016.2: 공유 사례 %s', (_, c) => {
    expect(compareMemo(c.ours, c.inBit)).toBe(c.expected.web)
  })

  it.each([
    ['undefined', undefined],
    ['null', null],
  ])('AC-016.2: %s는 읽지 못한 것이고 빈칸으로 보지 않는다', (_, inBit) => {
    expect(compareMemo('합성 메모', inBit)).toBe('조회 못함')
    expect(compareMemo('', inBit)).toBe('조회 못함')
    expect(compareMemo('합성 메모', inBit, '앞 글')).toBe('조회 못함')
  })
})

// 뒤에 붙인 메모(clinic-profile REQ-6611, 사용자 결정 '좁히기'): '앞 글 + 줄바꿈 + 우리 메모'는 그 진료의 붙임 기록(붙일 때 본 앞 글)이 있고 앞 글이 그것과 같을 때만 같음이다.
// 기록이 없으면 다름이다: 처방이 바뀌어 우리 메모의 앞 줄이 빠졌을 때 비트에 남은 옛 줄을 알려 주려고
describe('AC-6611.3 compareMemo: 붙임 기록이 있고 앞 글이 같을 때만 앞 글 + 줄바꿈 + 우리 메모가 같음', () => {
  const APPENDED = SHARED.filter((c) => c.ac === 'AC-6611.3')
  const RECORDED = SHARED.filter((c) => c.record !== undefined)

  it('AC-6611.3: 공유 사례 표는 줄마다 쪽별 기대값을 둔다: 웹의 기록 없음은 도우미와 같고(둘 다 정확히 같을 때만), 붙인 줄은 기록 있음에서만 같음이 있다', () => {
    for (const c of SHARED) expect(c.expected.web, c.name).toBe(c.expected.helper)
    for (const c of RECORDED) {
      expect(c.expected.webRecord, c.name).toBeDefined()
      expect(c.expected.webOtherRecord, c.name).toBe(c.expected.web)
    }
    const joined = APPENDED.filter((c) => c.ours !== c.inBit)
    expect(new Set(joined.map((c) => c.expected.webRecord))).toEqual(new Set(['같음', '다름']))
    expect(joined.filter((c) => c.expected.web === '같음')).toEqual([])
  })

  it.each(RECORDED.map((c) => [c.name, c] as const))('AC-6611.3: 공유 사례 %s — 붙임 기록이 있으면', (_, c) => {
    expect(compareMemo(c.ours, c.inBit, c.record)).toBe(c.expected.webRecord)
  })

  it.each(SHARED.map((c) => [c.name, c] as const))('AC-6611.3: 공유 사례 %s — 앞 글이 다른 붙임 기록이면 기록이 없을 때와 같다', (_, c) => {
    expect(compareMemo(c.ours, c.inBit, OTHER_RECORD)).toBe(c.expected.webOtherRecord ?? c.expected.web)
  })

  it('AC-6611.3: 붙임 기록이 없으면 비트 메모가 옛 줄 + 줄바꿈 + 우리 메모여도 다름이고, 지금 비트 글을 replaces로 묶음에 넣어 옛 줄을 알린다(처방이 바뀌어 우리 메모의 앞 줄이 빠진 때)', () => {
    const inBit = '◈가상 옛 줄\n우리 메모'
    expect(compareMemo('우리 메모', inBit)).toBe('다름')
    const plan = inputPlan([row({ key: 'v1', compare: compareMemo('우리 메모', inBit), inBit })])
    expect(plan.batch.map((r) => [r.key, r.replaces])).toEqual([['v1', inBit]])
    expect(plan.done).toEqual([])
  })

  it('AC-6611.3: 붙임 기록이 있고 앞 글이 같으면 같음, 앞 글이 다르면 다름이다', () => {
    expect(compareMemo('우리 메모', '◈가상 옛 줄\n우리 메모', '◈가상 옛 줄')).toBe('같음')
    expect(compareMemo('우리 메모', '◈가상 옛 줄\n우리 메모', '◈가상 다른 줄')).toBe('다름')
  })

  it('AC-6611.3: 붙임 기록의 앞 글은 끝 공백·줄바꿈을 떼고 견준다(도우미 MemoCompare.Join이 그렇게 붙인다)', () => {
    expect(compareMemo('우리 메모', '직원이 쓴 메모\r\n우리 메모', '직원이 쓴 메모 \r\n\t')).toBe('같음')
    expect(joinedMemo('직원이 쓴 메모 \r\n\u3000', '우리 메모')).toBe('직원이 쓴 메모\n우리 메모')
    expect(joinedMemo(' 앞 공백\r\n둘째 줄', '우리 메모')).toBe(' 앞 공백\r\n둘째 줄\n우리 메모')
  })

  it('AC-6611.3: 붙임 기록으로 같음인 메모는 묶음에 들지 않고 이미 입력됨이다(replaces를 보내 앞 글을 덮어쓰지 않는다)', () => {
    const plan = inputPlan([row({ key: 'v1', compare: compareMemo('우리 메모', '직원이 쓴 메모\r\n우리 메모', '직원이 쓴 메모'), inBit: '직원이 쓴 메모\r\n우리 메모' })])
    expect(plan.batch).toEqual([])
    expect(plan.done).toEqual([{ key: 'v1', reason: '이미 입력됨' }])
  })
})

const row = (over: Partial<VisitMemo> & { key: string }): VisitMemo => ({
  date: '2026-10-12',
  text: '우리 메모',
  hasMemo: true,
  unfinished: false,
  compare: '비트에 없음',
  ...over,
})
const keys = (rows: readonly { key: string }[]) => rows.map((r) => r.key)

describe('AC-016.3 inputPlan: 비트에 다른 메모가 있는 진료', () => {
  const OTHER = row({ key: 'v1', compare: '다름', inBit: '비트 메모' })

  it('AC-016.3: 비트에 없으면 replaces 없이 묶음에 든다', () => {
    const plan = inputPlan([row({ key: 'v1' })])
    expect(keys(plan.batch)).toEqual(['v1'])
    expect(plan.batch[0]).not.toHaveProperty('replaces')
    expect(plan.done).toEqual([])
    expect(plan.skipped).toEqual([])
  })

  it('AC-016.3: 같으면 완료(이미 입력됨)이고 묶음에 없다', () => {
    const plan = inputPlan([row({ key: 'v1', compare: '같음', inBit: '우리 메모' })])
    expect(plan.batch).toEqual([])
    expect(plan.done).toEqual([{ key: 'v1', reason: '이미 입력됨' }])
  })

  it('AC-016.3: 승인하지 않아도 다름이면 지금 비트 글을 replaces로 묶음에 넣는다', () => {
    const plan = inputPlan([OTHER])
    expect(keys(plan.batch)).toEqual(['v1'])
    expect(plan.batch[0].replaces).toBe('비트 메모')
    expect(plan.skipped).toEqual([])
  })

  it('AC-016.3: replaces는 승인해 둔 글이 아니라 지금 쥔 글이다', () => {
    const plan = inputPlan([{ ...OTHER, inBit: '가\n나', approved: '가\r\n나' }])
    expect(plan.batch[0].replaces).toBe('가\n나')
    expect(plan.skipped).toEqual([])
  })

  it('AC-016.3: [바꾸지 않기]를 누른 사람은 묶음에 없고 이미 있음이다(승인이 남아 있어도)', () => {
    for (const declined of [{ ...OTHER, declined: true as const }, { ...OTHER, declined: true as const, approved: '비트 메모' }]) {
      const plan = inputPlan([declined])
      expect(plan.batch).toEqual([])
      expect(plan.skipped).toEqual([{ key: 'v1', reason: '이미 있음' }])
    }
  })

  it('AC-016.3: 마지막 기록이 skippedByHand면 빠지고, [이 메모로 바꾸기]로 승인이 있으면 replaces로 든다', () => {
    const byHand = { ...OTHER, lastJournal: 'skippedByHand' }
    const off = inputPlan([byHand])
    expect(off.batch).toEqual([])
    expect(off.skipped).toEqual([{ key: 'v1', reason: '이미 있음' }])
    const approved = inputPlan([{ ...byHand, approved: '비트 메모' }])
    expect(keys(approved.batch)).toEqual(['v1'])
    expect(approved.batch[0].replaces).toBe('비트 메모')
  })

  it.each(['writing', 'done', 'skipped', 'check', 'writeUnconfirmed'])('AC-016.3: 마지막 기록이 %s이면 막지 않는다(skippedByHand만 막는다)', (state) => {
    const plan = inputPlan([{ ...OTHER, lastJournal: state }])
    expect(keys(plan.batch)).toEqual(['v1'])
    expect(plan.batch[0].replaces).toBe('비트 메모')
  })

  it('AC-016.3: skippedByHand여도 칸이 비었으면(비트에 없음) 그대로 넣는다', () => {
    const plan = inputPlan([row({ key: 'v1', lastJournal: 'skippedByHand' })])
    expect(keys(plan.batch)).toEqual(['v1'])
    expect(plan.batch[0]).not.toHaveProperty('replaces')
  })

  it('AC-016.3: 넣는 차례는 받은 차례 그대로다', () => {
    const plan = inputPlan([row({ key: 'v2' }), { ...OTHER, key: 'v3', approved: 'x' }, row({ key: 'v1' })])
    expect(keys(plan.batch)).toEqual(['v2', 'v3', 'v1'])
  })

  it.each<[string, Partial<VisitMemo>, string]>([
    ['메모 없음', { hasMemo: false }, '메모 없음'],
    ['공백뿐인 메모', { text: '   ' }, '메모 없음'],
    ['확인 표시', { unfinished: true }, '확인 표시'],
  ])('AC-016.3: 앞선 까닭(%s)이 다름보다 먼저라 replaces로 들지 않는다', (_, over, reason) => {
    const plan = inputPlan([{ ...OTHER, ...over }])
    expect(plan.batch).toEqual([])
    expect(plan.skipped).toEqual([{ key: 'v1', reason }])
  })

  it('AC-016.3: 같음·비트에 없음·조회 못함이면 replacesOf는 글을 주지 않는다', () => {
    expect(replacesOf(row({ key: 'v1', compare: '같음', inBit: '우리 메모' }))).toBeUndefined()
    expect(replacesOf(row({ key: 'v1' }))).toBeUndefined()
    expect(replacesOf(row({ key: 'v1', compare: '조회 못함' }))).toBeUndefined()
  })

  it('AC-016.3: 확인 표시가 남은 메모는 다름이어도 replacesOf가 글을 주지 않는다(AC-018.26 차례)', () => {
    expect(replacesOf({ ...OTHER, unfinished: true })).toBeUndefined()
  })

  it('AC-016.3: replacesOf는 inputPlan과 같은 답을 낸다(한 곳에서 정한다)', () => {
    const rows = [OTHER, { ...OTHER, key: 'v2', declined: true as const }, { ...OTHER, key: 'v3', lastJournal: 'skippedByHand' }, { ...OTHER, key: 'v4', lastJournal: 'skippedByHand', approved: '비트 메모' }]
    const plan = inputPlan(rows)
    expect(rows.map(replacesOf)).toEqual(['비트 메모', undefined, undefined, '비트 메모'])
    expect(plan.batch.map((r) => [r.key, r.replaces])).toEqual([['v1', '비트 메모'], ['v4', '비트 메모']])
  })
})

describe('AC-016.2 inputPlan: 조회 못함은 빈칸이 아니다', () => {
  it('AC-016.2: 조회 못함은 승인에 상관없이 묶음에 없다', () => {
    const plan = inputPlan([row({ key: 'v1', compare: '조회 못함' }), row({ key: 'v2', compare: '조회 못함', approved: '옛 글' })])
    expect(plan.batch).toEqual([])
    expect(plan.skipped).toEqual([
      { key: 'v1', reason: '조회 못함' },
      { key: 'v2', reason: '조회 못함' },
    ])
  })
})

describe('AC-016.3 inputPlan: 메모가 없는 진료는 글자가 아니라 hasMemo로 가른다', () => {
  // 메모가 없는 날에 사람이 직접 친 글: 글자는 있고 hasMemo는 거짓, unfinished도 거짓이다
  const TYPED = { hasMemo: false, text: '사람이 직접 친 글', unfinished: false }

  it('AC-016.3: 메모 없는 날에 사람이 친 글은 묶음에 들지 않는다', () => {
    const plan = inputPlan([row({ key: 'v1', ...TYPED }), row({ key: 'v2', ...TYPED, compare: '다름', inBit: '다른 글' }), row({ key: 'v3', ...TYPED, compare: '다름', inBit: '다른 글', approved: '다른 글' })])
    expect(plan.batch).toEqual([])
    expect(plan.skipped).toEqual([
      { key: 'v1', reason: '메모 없음' },
      { key: 'v2', reason: '메모 없음' },
      { key: 'v3', reason: '메모 없음' },
    ])
  })

  it('AC-016.3: 메모 없는 진료도 비트와 같으면 완료가 앞선다(AC-018.26 차례)', () => {
    const plan = inputPlan([row({ key: 'v1', ...TYPED, compare: '같음', inBit: TYPED.text })])
    expect(plan.done).toEqual([{ key: 'v1', reason: '이미 입력됨' }])
    expect(plan.skipped).toEqual([])
  })

  it.each(['', '   ', '\r\n\t'])('AC-016.3: 메모가 있어야 하는 진료인데 글이 공백뿐(%j)이면 넣지 않는다(빈 메모 하나가 묶음 전체를 거절시키지 않게, AC-017.1)', (text) => {
    const plan = inputPlan([row({ key: 'v1', text }), row({ key: 'v2' })])
    expect(keys(plan.batch)).toEqual(['v2'])
    expect(plan.skipped).toEqual([{ key: 'v1', reason: '메모 없음' }])
  })

  it('AC-016.3: 확인 표시가 남은 메모는 승인과 상관없이 넣지 않는다(AC-018.26 차례: 조회 못함·다름보다 앞선다)', () => {
    const plan = inputPlan([
      row({ key: 'v1', unfinished: true }),
      row({ key: 'v2', unfinished: true, compare: '다름', inBit: '다른 글', approved: '다른 글' }),
      row({ key: 'v3', unfinished: true, compare: '조회 못함' }),
    ])
    expect(plan.batch).toEqual([])
    expect(plan.skipped.map((s) => s.reason)).toEqual(['확인 표시', '확인 표시', '확인 표시'])
  })
})

describe('AC-016.4 dayMemoCounts: 날짜마다 메모 필요 수·입력 수·이미 있음 수', () => {
  it('AC-016.4: 날짜 차례로 센다', () => {
    const counts = dayMemoCounts([
      row({ key: 'b1', date: '2026-10-13', compare: '같음' }),
      row({ key: 'a1', date: '2026-10-12', compare: '같음' }),
      row({ key: 'a2', date: '2026-10-12', compare: '다름' }),
      row({ key: 'a3', date: '2026-10-12', compare: '비트에 없음' }),
      row({ key: 'a4', date: '2026-10-12', compare: '조회 못함' }),
    ])
    expect(counts).toEqual([
      { date: '2026-10-12', needMemo: 4, entered: 1, already: 1 },
      { date: '2026-10-13', needMemo: 1, entered: 1, already: 0 },
    ])
  })

  it('AC-016.4: 메모 필요 수는 글자가 아니라 hasMemo로 센다. 사람이 친 글이 있어도 메모 없는 진료는 세지 않는다', () => {
    expect(dayMemoCounts([row({ key: 'a1', hasMemo: false, text: '사람이 직접 친 글' }), row({ key: 'a2', hasMemo: true, text: '' })])).toEqual([
      { date: '2026-10-12', needMemo: 1, entered: 0, already: 0 },
    ])
  })

  // DB 제약(design.md 8-2, AC-019.2): entered는 need_memo를 넘을 수 없다
  it.each<MemoCompare>(['같음', '다름'])('AC-016.4: 메모 없는 진료가 %s여도 입력 수·이미 있음 수에 넣지 않아 입력 수가 메모 필요 수를 넘지 않는다', (compare) => {
    expect(dayMemoCounts([row({ key: 'a1', hasMemo: false, compare })])).toEqual([{ date: '2026-10-12', needMemo: 0, entered: 0, already: 0 }])
  })

  it('AC-016.4: 이미 있음 수는 비교가 다름인 수다: 곧 바뀔 사람과 [바꾸지 않기]를 누른 사람이 함께 든다', () => {
    expect(dayMemoCounts([row({ key: 'a1', compare: '다름', inBit: '글' }), row({ key: 'a2', compare: '다름', inBit: '글', declined: true }), row({ key: 'a3' })])).toEqual([{ date: '2026-10-12', needMemo: 3, entered: 0, already: 2 }])
  })

  it('AC-016.4: 진료가 있었으나 메모가 필요 없는 날도 0으로 남는다(아직 안 불러온 날로 보이지 않게)', () => {
    expect(dayMemoCounts([row({ key: 'a1', hasMemo: false })]).map((d) => d.date)).toEqual(['2026-10-12'])
    expect(dayMemoCounts([])).toEqual([])
  })
})

const json = (over: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ version: 1, period: { from: '2026-10-12', to: '2026-10-13' }, truncated: false, invalidRows: 0, rows: [{ v: 'v1', p: '000123', d: '2026-10-12', m: '비트 메모' }], ...over }) satisfies Partial<Record<keyof ClaimMemosJson, unknown>>

describe('AC-016.1·AC-016.6 readBitMemos: claim.memos 답의 모양', () => {
  it('AC-016.6: 바른 답은 내원번호로 찾을 수 있게 받는다', () => {
    const read = readBitMemos(json())
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.value.period).toEqual({ from: '2026-10-12', to: '2026-10-13' })
    expect(read.value.rows.size).toBe(1)
  })

  it('AC-016.1: truncated면 E-CLAIM-PARTIAL로 멈춘다', () => {
    expect(readBitMemos(json({ truncated: true }))).toEqual({ ok: false, code: 'E-CLAIM-PARTIAL' })
  })

  it.each([1, 300_000])('AC-016.6: invalidRows가 %i이면 E-CLAIM-PARTIAL로 멈춘다(읽지 못한 줄을 비트에 없음으로 보지 않게)', (invalidRows) => {
    expect(readBitMemos(json({ invalidRows }))).toEqual({ ok: false, code: 'E-CLAIM-PARTIAL' })
  })

  it.each<[string, unknown]>([
    ['객체가 아님', []],
    ['null', null],
    ['판이 다름', json({ version: 2 })],
    ['기간 없음', json({ period: undefined })],
    ['기간 모양이 틀림', json({ period: { from: '20261012', to: '2026-10-13' } })],
    ['truncated 칸 없음', json({ truncated: undefined })],
    ['invalidRows 칸 없음', json({ invalidRows: undefined })],
    ['rows 없음', json({ rows: undefined })],
    ['rows가 배열이 아님', json({ rows: {} })],
    ['줄이 객체가 아님', json({ rows: ['v1'] })],
    ['메모가 글자가 아님', json({ rows: [{ v: 'v1', p: '1', d: '2026-10-12', m: 1 }] })],
    ['차트번호 칸 없음', json({ rows: [{ v: 'v1', d: '2026-10-12', m: 'x' }] })],
  ])('AC-016.6: 모양이 틀리면(%s) E-CLAIM-PARTIAL', (_, raw) => {
    expect(readBitMemos(raw)).toEqual({ ok: false, code: 'E-CLAIM-PARTIAL' })
  })

  it('AC-016.6: 오류에 환자 글자를 싣지 않는다', () => {
    expect(JSON.stringify(readBitMemos(json({ truncated: true })))).not.toContain('비트 메모')
  })
})

describe('AC-016.6 bitMemoOf: 줄은 내원번호로 맞추고 차트번호가 다르면 쓰지 않는다', () => {
  const read = readBitMemos(json())
  if (!read.ok) throw new Error(read.code)
  const MEMOS: BitMemos = read.value
  const visit = (over: Partial<Pick<Visit, 'key' | 'chart' | 'date'>> = {}) => ({ key: 'v1', chart: '123', date: '2026-10-12', ...over })

  it('AC-016.6: 차트번호는 앞 0을 무시한다', () => {
    expect(bitMemoOf(MEMOS, visit())).toBe('비트 메모')
    expect(bitMemoOf(MEMOS, visit({ chart: '000123' }))).toBe('비트 메모')
  })

  it('AC-016.6: 차트번호가 다른 줄은 읽지 못한 것이다(비트에 없음이 아니다)', () => {
    expect(bitMemoOf(MEMOS, visit({ chart: '124' }))).toBeUndefined()
    expect(compareMemo('우리 메모', bitMemoOf(MEMOS, visit({ chart: '124' })))).toBe('조회 못함')
  })

  it('AC-016.6: 읽은 기간 안에 줄이 없으면 비어 있는 것이다', () => {
    expect(compareMemo('우리 메모', bitMemoOf(MEMOS, visit({ key: 'v2' })))).toBe('비트에 없음')
  })

  // claim.month는 고른 기간보다 앞쪽까지 읽고 claim.memos는 고른 기간만 읽는다(AC-013.13). 읽지 않은 날을 비었다고 보면 두 번 입력한다
  it.each(['2026-10-11', '2026-10-14'])('AC-016.2: 비트 메모를 읽은 기간 밖의 진료(%s)는 줄이 없어도 조회 못함이다', (date) => {
    expect(bitMemoOf(MEMOS, visit({ key: 'v2', date }))).toBeUndefined()
    expect(bitMemoOf(MEMOS, visit({ date }))).toBeUndefined()
  })

  it.each(['2026-10-12', '2026-10-13'])('AC-016.6: 기간의 처음과 끝 날(%s)은 읽은 기간 안이다', (date) => {
    expect(bitMemoOf(MEMOS, visit({ key: 'v2', date }))).toBe('')
  })

  it('AC-016.8: 받은 자료가 없으면 읽지 못한 것이다', () => {
    expect(bitMemoOf(null, visit())).toBeUndefined()
  })
})

describe('AC-016.6·AC-016.7 visitMemos: 진료마다 비교 상태', () => {
  const memosOf = (rows: { v: string; p: string; m: string }[]) => {
    const read = readBitMemos(json({ rows: rows.map((r) => ({ ...r, d: '2026-10-12' })) }))
    if (!read.ok) throw new Error(read.code)
    return read.value
  }
  const visit = (key: string, chart: string, memosInBit: string[] = []): Visit => ({ key, chart, date: '2026-10-12', month: '2026-10', name: '가상환자01', lines: [], hints: [], rx: [], dx: [], memosInBit })
  const view = (visitKey: string, text = '우리 메모'): VisitMemoView => ({ visitKey, text, edited: false, missing: [], hasMemo: true, unfinished: false })
  const none = new Map<string, string>()

  it('AC-016.6: 비교는 claim.memos로만 한다. 500자에서 잘린 memosInBit을 쓰지 않는다', () => {
    const long = '글'.repeat(600)
    const memos = memosOf([{ v: 'v1', p: '1', m: long }])
    const rows = visitMemos([visit('v1', '1', [long.slice(0, 500)]), visit('v2', '2', ['우리 메모'])], [view('v1', long), view('v2')], { atLoad: memos, latest: memos, journal: none })
    expect(rows.map((r) => r.compare)).toEqual(['같음', '비트에 없음'])
    expect(rows[0].inBit).toBe(long)
    expect(rows[1]).not.toHaveProperty('inBit')
  })

  it('AC-016.7: 처음 조회 못함이던 진료는 다시 받은 자료에 맞는 줄이 있어도 그대로다', () => {
    const atLoad = memosOf([{ v: 'v1', p: '999', m: '남의 메모' }])
    const latest = memosOf([{ v: 'v1', p: '1', m: '우리 메모' }])
    const rows = visitMemos([visit('v1', '1')], [view('v1')], { atLoad, latest, journal: none })
    expect(rows[0].compare).toBe('조회 못함')
    expect(rows[0]).not.toHaveProperty('inBit')
  })

  it('AC-016.3: 입력 기록의 마지막 값을 진료마다 싣는다', () => {
    const memos = memosOf([{ v: 'v1', p: '1', m: '비트 메모' }])
    const rows = visitMemos([visit('v1', '1'), visit('v2', '2')], [view('v1'), view('v2')], { atLoad: memos, latest: memos, journal: new Map([['v1', 'skippedByHand']]) })
    expect(rows[0].lastJournal).toBe('skippedByHand')
    expect(rows[1]).not.toHaveProperty('lastJournal')
  })

  it('AC-016.3: 직접 확인 기록이 있는 사람의 승인은 지금 보이는 비트 메모와 같을 때만 친다(글이 바뀌면 묶음에 replaces로 들지 않는다, AC-018.14)', () => {
    const memos = memosOf([{ v: 'v1', p: '1', m: '새 비트 메모' }])
    const journal = new Map([['v1', 'skippedByHand']])
    const stale = visitMemos([visit('v1', '1')], [view('v1')], { atLoad: memos, latest: memos, journal, approved: new Map([['v1', '옛 비트 메모']]) })
    expect(stale[0]).not.toHaveProperty('approved')
    expect(inputPlan(stale).skipped).toEqual([{ key: 'v1', reason: '이미 있음' }])
    const same = visitMemos([visit('v1', '1')], [view('v1')], { atLoad: memos, latest: memos, journal, approved: new Map([['v1', '새 비트 메모']]) })
    expect(inputPlan(same).batch[0].replaces).toBe('새 비트 메모')
  })

  it('AC-018.14: declined 칸은 비교가 다름일 때만 있다: 같음·비트에 없음이 되면 표시와 상관없이 그 비교대로다', () => {
    const memos = memosOf([{ v: 'v1', p: '1', m: '비트 메모' }, { v: 'v2', p: '2', m: '우리 메모' }])
    const declined = new Set(['v1', 'v2', 'v3'])
    const rows = visitMemos([visit('v1', '1'), visit('v2', '2'), visit('v3', '3')], [view('v1'), view('v2'), view('v3')], { atLoad: memos, latest: memos, journal: none, declined })
    expect(rows.map((r) => r.compare)).toEqual(['다름', '같음', '비트에 없음'])
    expect(rows[0].declined).toBe(true)
    expect(rows[1]).not.toHaveProperty('declined')
    expect(rows[2]).not.toHaveProperty('declined')
    const plan = inputPlan(rows)
    expect(plan.skipped).toEqual([{ key: 'v1', reason: '이미 있음' }])
    expect(plan.done).toEqual([{ key: 'v2', reason: '이미 입력됨' }])
    expect(keys(plan.batch)).toEqual(['v3'])
  })

  it('AC-016.6: 4,000자는 다름이고 replaces로 들고, 4,001자는 그 진료만 조회 못함이라 묶음에 없고 나머지는 산다', () => {
    const full = '글'.repeat(4000)
    const over = '글'.repeat(4001)
    const memos = memosOf([{ v: 'v1', p: '1', m: full }, { v: 'v2', p: '2', m: over }, { v: 'v3', p: '3', m: '비트 메모' }])
    expect(bitMemoOf(memos, visit('v1', '1'))).toBe(full)
    expect(bitMemoOf(memos, visit('v2', '2'))).toBeUndefined()
    const rows = visitMemos([visit('v1', '1'), visit('v2', '2'), visit('v3', '3')], [view('v1'), view('v2'), view('v3')], { atLoad: memos, latest: memos, journal: none })
    expect(rows.map((r) => r.compare)).toEqual(['다름', '조회 못함', '다름'])
    expect(rows[1]).not.toHaveProperty('inBit')
    const plan = inputPlan(rows)
    expect(plan.batch.map((r) => r.replaces)).toEqual([full, '비트 메모'])
    expect(plan.skipped).toEqual([{ key: 'v2', reason: '조회 못함' }])
    for (const r of plan.batch) expect(r.replaces!.length).toBeLessThanOrEqual(4000)
  })

  it('AC-014.8: 메모를 만들지 않은 진료는 줄이 없다', () => {
    const memos = memosOf([])
    expect(visitMemos([visit('v1', '1')], [], { atLoad: memos, latest: memos, journal: none })).toEqual([])
  })

  it('AC-2202.3: entered에 있는 사람은 받은 비트 메모 대신 그때 넣은 글과 견주어 메모 바꿈이 되고, 4,000자를 넘으면 조회 못함이다. 없는 사람은 지금 그대로다', () => {
    // 받은 사본에는 v1·v2 줄이 없다(넣기 전에 비어 있었다)
    const memos = memosOf([{ v: 'v3', p: '3', m: '비트 메모' }])
    const entered = new Map([
      ['v1', '넣은 글'],
      ['v2', '글'.repeat(4001)],
    ])
    const views = [view('v1', '고친 글'), view('v2', '고친 글'), view('v3'), view('v4')]
    const visits = [visit('v1', '1'), visit('v2', '2'), visit('v3', '3'), visit('v4', '4')]
    const rows = visitMemos(visits, views, { atLoad: memos, latest: memos, journal: none, entered })
    expect(rows.map((r) => r.compare)).toEqual(['다름', '조회 못함', '다름', '비트에 없음'])
    expect(rows[0].inBit).toBe('넣은 글')
    expect(replacesOf(rows[0])).toBe('넣은 글')
    expect(rows[1]).not.toHaveProperty('inBit')
    expect(rows[2].inBit).toBe('비트 메모')
    const plan = inputPlan(rows)
    expect(plan.batch.map((r) => [r.key, r.replaces])).toEqual([
      ['v1', '넣은 글'],
      ['v3', '비트 메모'],
      ['v4', undefined],
    ])
    expect(plan.skipped).toEqual([{ key: 'v2', reason: '조회 못함' }])
    // 넣은 글과 우리 글이 같으면 같음이다
    expect(visitMemos([visit('v1', '1')], [view('v1', '넣은 글')], { atLoad: memos, latest: memos, journal: none, entered })[0].compare).toBe('같음')
  })

  it('AC-2202.3: entered는 받은 사본이 없거나 그 진료를 읽지 못했어도 넣은 글로 견준다(도우미가 저장 뒤 다시 읽어 확인한 글이다)', () => {
    const entered = new Map([['v1', '넣은 글']])
    const rows = visitMemos([visit('v1', '1'), visit('v2', '2')], [view('v1', '고친 글'), view('v2')], { atLoad: null, latest: null, journal: none, entered })
    expect(rows.map((r) => r.compare)).toEqual(['다름', '조회 못함'])
    expect(rows[0].inBit).toBe('넣은 글')
  })

  it('AC-6611.3: appendedFrom(붙임 기록)이 있는 진료만 앞 글 + 줄바꿈 + 우리 메모가 같음이다. 기록이 없거나 앞 글이 다르면 다름이고 inBit은 지금 비트 글이다', () => {
    const memos = memosOf([
      { v: 'v1', p: '1', m: '직원이 쓴 메모\n우리 메모' },
      { v: 'v2', p: '2', m: '◈가상 옛 줄\n우리 메모' },
      { v: 'v3', p: '3', m: '◈가상 옛 줄\n우리 메모' },
    ])
    const appendedFrom = new Map([
      ['v1', '직원이 쓴 메모'],
      ['v3', '◈가상 다른 줄'],
    ])
    const rows = visitMemos([visit('v1', '1'), visit('v2', '2'), visit('v3', '3')], [view('v1'), view('v2'), view('v3')], { atLoad: memos, latest: memos, journal: none, appendedFrom })
    expect(rows.map((r) => r.compare)).toEqual(['같음', '다름', '다름'])
    expect(rows.map((r) => r.inBit)).toEqual(['직원이 쓴 메모\n우리 메모', '◈가상 옛 줄\n우리 메모', '◈가상 옛 줄\n우리 메모'])
    const plan = inputPlan(rows)
    expect(plan.done).toEqual([{ key: 'v1', reason: '이미 입력됨' }])
    expect(plan.batch.map((r) => [r.key, r.replaces])).toEqual([
      ['v2', '◈가상 옛 줄\n우리 메모'],
      ['v3', '◈가상 옛 줄\n우리 메모'],
    ])
  })

  it('AC-18803.1: 고치지 않은 메모와 비트 메모가 빈 줄만 다르면 같음이고 비트 글을 보인다', () => {
    const memos = memosOf([
      { v: 'v1', p: '1', m: '◈가\n◈나\n사유.' },
      { v: 'v2', p: '2', m: '◈가\r\n\r\n \r\n◈나\r\n사유.\r\n' },
    ])
    const ours = '◈가\n\n◈나\n\n사유.'
    const rows = visitMemos([visit('v1', '1'), visit('v2', '2')], [view('v1', ours), view('v2', ours)], { atLoad: memos, latest: memos, journal: none })
    expect(rows.map((r) => r.compare)).toEqual(['같음', '같음'])
    expect(rows.map((r) => r.text)).toEqual(['◈가\n◈나\n사유.', '◈가\n\n \n◈나\n사유.\n'])
    expect(rows.map((r) => r.gapOnly)).toEqual([true, true])
    const plan = inputPlan(rows)
    expect(plan.batch).toEqual([])
    expect(plan.done).toEqual([
      { key: 'v1', reason: '이미 입력됨' },
      { key: 'v2', reason: '이미 입력됨' },
    ])
  })

  it('AC-18803.2: 글자 · 빈칸 · 줄 차례가 다르거나 사람이 고친 메모면 지금처럼 다름이고 우리 글 그대로다', () => {
    const ours = '◈가\n\n◈나'
    const inBit = { v1: '◈가\n◈다', v2: '◈가 \n◈나', v3: '◈나\n◈가', v4: '◈가\n◈나', v5: '◈가◈나' }
    const memos = memosOf(Object.entries(inBit).map(([v, m]) => ({ v, p: v.slice(1), m })))
    const keys = Object.keys(inBit)
    const rows = visitMemos(keys.map((key) => visit(key, key.slice(1))), keys.map((key) => ({ ...view(key, ours), edited: key === 'v4' })), { atLoad: memos, latest: memos, journal: none })
    expect(rows.map((r) => r.compare)).toEqual(['다름', '다름', '다름', '다름', '다름'])
    expect(rows.every((r) => r.text === ours && !('gapOnly' in r))).toBe(true)
  })

  // 비트 메모가 있는 진료에는 학습을 쓰지 않는다(claim-learn AC-9302.5). 다른 컴퓨터가 학습을 쓴 글로 넣었으면 그 글과 견준다(specs/memo-same-pc)
  const LEARNED = '◈가 시행\n\n◈나'
  const learned = (keys: readonly string[], text = LEARNED, unfinished = false) => new Map(keys.map((key) => [key, { text, unfinished }]))

  it('AC-20501.1: 비트 글이 학습을 쓴 글과 같으면(줄바꿈 모양 · 공백뿐인 줄만 다른 것 포함) 같음이고 비트 글을 보인다', () => {
    const memos = memosOf([
      { v: 'v1', p: '1', m: LEARNED },
      { v: 'v2', p: '2', m: '◈가 시행\r\n\r\n◈나' },
      { v: 'v3', p: '3', m: '◈가 시행\n◈나\n' },
    ])
    const keys = ['v1', 'v2', 'v3']
    const rows = visitMemos(keys.map((key) => visit(key, key.slice(1))), keys.map((key) => view(key, '◈가\n\n◈나')), { atLoad: memos, latest: memos, journal: none, learned: learned(keys) })
    expect(rows.map((r) => r.compare)).toEqual(['같음', '같음', '같음'])
    expect(rows.map((r) => r.text)).toEqual([LEARNED, LEARNED, '◈가 시행\n◈나\n'])
    expect(rows.map((r) => r.inBit)).toEqual([LEARNED, '◈가 시행\r\n\r\n◈나', '◈가 시행\n◈나\n'])
    expect(rows.every((r) => r.learnedInBit === true && !('gapOnly' in r))).toBe(true)
    const plan = inputPlan(rows)
    expect(plan.batch).toEqual([])
    expect(plan.done.map((r) => r.key)).toEqual(keys)
    expect(dayMemoCounts(rows).map(({ needMemo, entered, already }) => [needMemo, entered, already])).toEqual([[3, 3, 0]])
  })

  it('AC-20501.2: 학습을 쓴 글과 글자 · 줄 차례가 다르거나, 고친 메모이거나, 메모가 필요 없는 진료이거나, 비트를 못 읽었으면 지금과 같다', () => {
    const ours = '◈가\n\n◈나'
    const inBit = { v1: '◈가 시행함\n◈나', v2: '◈나\n◈가 시행', v3: LEARNED, v4: LEARNED }
    const memos = memosOf(Object.entries(inBit).map(([v, m]) => ({ v, p: v.slice(1), m })))
    const keys = Object.keys(inBit)
    const visits = keys.map((key) => visit(key, key.slice(1)))
    const views = keys.map((key) => ({ ...view(key, ours), edited: key === 'v3', hasMemo: key !== 'v4' }))
    const rows = visitMemos(visits, views, { atLoad: memos, latest: memos, journal: none, learned: learned(keys) })
    expect(rows).toEqual(visitMemos(visits, views, { atLoad: memos, latest: memos, journal: none }))
    expect(rows.map((r) => r.compare)).toEqual(['다름', '다름', '다름', '다름'])
    expect(rows.every((r) => r.text === ours && !('learnedInBit' in r))).toBe(true)
    // 비트를 읽지 못했거나 비트에 없으면 학습 글로 바꾸지 않는다
    expect(visitMemos([visit('v1', '1')], [view('v1', ours)], { atLoad: null, latest: null, journal: none, learned: learned(['v1']) })[0]).toMatchObject({ compare: '조회 못함', text: ours })
    const empty = memosOf([])
    expect(visitMemos([visit('v1', '1')], [view('v1', ours)], { atLoad: empty, latest: empty, journal: none, learned: learned(['v1']) })[0]).toMatchObject({ compare: '비트에 없음', text: ours })
    // 우리 글과 빈 줄만 다르면 지금처럼 빈 줄만 다른 줄이다
    const gap = memosOf([{ v: 'v1', p: '1', m: '◈가\n◈나' }])
    expect(visitMemos([visit('v1', '1')], [view('v1', ours)], { atLoad: gap, latest: gap, journal: none, learned: learned(['v1'], '◈가\n◈나') })[0]).toMatchObject({ compare: '같음', gapOnly: true })
  })

  it('AC-20501.3: 학습을 쓴 글로 같음이 된 줄의 확인 표시는 보이는 글의 것이다', () => {
    const memos = memosOf([
      { v: 'v1', p: '1', m: LEARNED },
      { v: 'v2', p: '2', m: '◈가 [부위 확인]' },
    ])
    const views = [{ ...view('v1', '◈가 [부위 확인]'), unfinished: true }, view('v2', '◈가')]
    const texts = new Map([
      ['v1', { text: LEARNED, unfinished: false }],
      ['v2', { text: '◈가 [부위 확인]', unfinished: true }],
    ])
    const rows = visitMemos([visit('v1', '1'), visit('v2', '2')], views, { atLoad: memos, latest: memos, journal: none, learned: texts })
    expect(rows.map((r) => [r.compare, r.unfinished])).toEqual([
      ['같음', false],
      ['같음', true],
    ])
  })
})
