import { existsSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { inputTargets } from '@/lib/precheck/inputTargets'
import type { InputSelection, InputTargets, MemoScreenView, MemoTableRow, TargetRow } from '@/types/precheck'

// 구현 전에도 각 경우를 수집한다. 파일이 생기면 실제 모듈을 읽고, 그 안의 오류는 그대로 드러낸다.
const file = './headline.ts'
const subject = existsSync(new URL(file, import.meta.url))
  ? await vi.importActual<{ memoHeadline(view: MemoScreenView | null): unknown }>(file)
  : null

function headline(view: MemoScreenView | null) {
  expect(subject?.memoHeadline, 'headline.ts의 memoHeadline 구현이 필요합니다').toBeTypeOf('function')
  return subject!.memoHeadline(view)
}

const period = { from: '2026-10-27', to: '2026-10-29' }
function row(key: string, over: Partial<MemoTableRow> = {}): MemoTableRow {
  return {
    key, date: period.from, name: '가상환자', chart: '가상번호', rxNames: ['가상시술'],
    hasMemo: true, text: '예시 메모', compare: '비트에 없음', unfinished: false,
    edited: false, missing: [], done: false, unsaved: false, afterEntry: false, ...over,
  }
}

function target(item: MemoTableRow): TargetRow {
  return {
    ...item, rx: ['TEST1'], warned: false, chartLines: [], rxRows: [],
    sameDay: 1, foundByPc: false, chip: null,
  }
}

function view(table: MemoTableRow[], targets: Partial<InputTargets> = {}): MemoScreenView {
  return {
    period, table, memoBlocked: null, noAsk: false, stuck: null,
    bit: { has: false, count: 0, period: null },
    targets: {
      problem: null, range: period, code: null, batch: [], left: [], chips: [],
      typedOverChip: false, replacing: 0, ...targets,
    },
  }
}

const finished = row('완료', { done: true })
const noMemo = row('없음', { hasMemo: false })
const empty = row('빈 글', { text: '' })

function selected(table: MemoTableRow[], selection: Partial<InputSelection> = {}, keep?: Set<string>) {
  const targets = inputTargets(
    table.map(target),
    { mode: 'date', ...period, typed: '', chip: '', kind: 'range', day: period.from, rangeFrom: period.from, rangeTo: period.to, ...selection },
    { visible: period, done: new Set(table.filter((r) => r.done).map((r) => r.key)), held: new Map(), foundByPc: new Set(), codeInfo: () => null, keep },
  )
  return view(table, targets)
}

describe('실제 inputTargets의 안내와 메모 머리말', () => {
  it.each([noMemo, empty])('AC-17115.3 미완료 진료가 $key 뿐이라 입력 대상이 없으면 완료다', (item) => {
    const data = selected([finished, item])
    expect(data.targets.problem).toContain('입력할 환자가 없습니다')
    expect(data.targets.left.map((group) => group.reason)).toEqual(['done', 'nomemo'])
    expect(headline(data)).toStrictEqual({ kind: 'done' })
  })

  it('AC-17115.3 코드로 골랐을 때 자리를 지키는 완료 줄만 있어도 완료다', () => {
    const data = selected([finished], { mode: 'code', typed: 'TEST1' }, new Set([finished.key]))
    expect(data.targets.problem).toContain('처방코드 TEST1로 입력할 환자가 없습니다')
    expect(data.targets.batch[0]?.done).toBe(true)
    expect(headline(data)).toStrictEqual({ kind: 'done' })
  })

  it.each([{ rangeFrom: '' }, { mode: 'code', typed: '-' }] as const)('AC-17115.4 날짜·코드 오류는 완료가 아니다 (%j)', (selection) => {
    const data = selected([finished], selection)
    expect(data.targets.problem).not.toBeNull()
    expect(headline(data)).toStrictEqual({ kind: 'plain' })
  })

  it('AC-17115.4 필요한 메모가 처음부터 없는 경우는 같은 안내가 있어도 완료가 아니다', () => {
    const data = selected([noMemo, empty])
    expect(data.targets.problem).toContain('입력할 환자가 없습니다')
    expect(headline(data)).toStrictEqual({ kind: 'plain' })
  })
})

describe('청구 메모 확인 머리말', () => {
  it('AC-17115.4 준비 중에는 메모 확인이다', () => {
    expect(headline(null)).toStrictEqual({ kind: 'plain' })
  })

  it('AC-17115.2 고른 날짜와 코드 칩 밖의 진료까지 표 전체에서 미완료 줄을 센다', () => {
    const first = row('가')
    const otherDay = row('나', { date: period.to })
    const otherCode = row('다', { rxNames: ['다른 가상시술'] })
    const data = view([first, otherDay, otherCode, finished], {
      range: { from: period.from, to: period.from }, code: 'TEST1',
      chips: [{ code: 'TEST1', name: '가상시술', count: 1 }], batch: [target(first)],
    })
    expect(headline(data)).toStrictEqual({ kind: 'left', count: 3 })
  })

  it('AC-17115.2 글이 있어도 hasMemo가 거짓인 진료는 세지 않는다', () => {
    expect(headline(view([row('가'), noMemo]))).toStrictEqual({ kind: 'left', count: 1 })
  })

  it('AC-17115.2 hasMemo가 참이어도 빈 글과 isBlankMemo의 공백뿐인 글은 세지 않는다', () => {
    const blank = row('공백', { text: ' \t\n\u0085\u3000' })
    expect(headline(view([row('가'), empty, blank]))).toStrictEqual({ kind: 'left', count: 1 })
  })

  it('AC-17115.2 isBlankMemo에서 공백이 아닌 U+FEFF는 한 건이다', () => {
    expect(headline(view([row('가', { text: '\uFEFF' })]))).toStrictEqual({ kind: 'left', count: 1 })
  })

  it('AC-17115.2 입력 대상에 문제가 있어도 표에 남은 메모가 있으면 건수가 먼저다', () => {
    const item = row('가')
    const data = view([item], { problem: '가상 문제', left: [{ reason: 'held', rows: [target(item)] }] })
    expect(headline(data)).toStrictEqual({ kind: 'left', count: 1 })
  })

  it('AC-17115.3 필요한 메모를 모두 확인하면 완료다', () => {
    expect(headline(view([finished]))).toStrictEqual({ kind: 'done' })
  })

  it.each([noMemo, empty])('AC-17115.3 미완료 진료가 메모 없는 줄($key)뿐이면 완료다', (item) => {
    const data = view([finished, item], {
      left: [{ reason: 'done', rows: [target(finished)] }, { reason: 'nomemo', rows: [target(item)] }],
    })
    expect(headline(data)).toStrictEqual({ kind: 'done' })
  })

  it('AC-17115.3 남은 묶음에 줄이 없으면 완료를 막지 않는다', () => {
    expect(headline(view([finished], { left: [{ reason: 'mark', rows: [] }] }))).toStrictEqual({ kind: 'done' })
  })

  it('AC-17115.4 모두 확인해도 targets.problem이 있으면 단계 이름만 보인다', () => {
    expect(headline(view([finished], { problem: '가상 문제' }))).toStrictEqual({ kind: 'plain' })
  })

  it('AC-17115.4 표가 비어 있으면 완료가 아니다', () => {
    expect(headline(view([]))).toStrictEqual({ kind: 'plain' })
  })

  it('AC-17115.4 진료가 있어도 필요한 메모가 0건이면 완료가 아니다', () => {
    expect(headline(view([noMemo, empty]))).toStrictEqual({ kind: 'plain' })
  })

  it.each(['mark', 'manual', 'diff', 'unread', 'held'] as const)(
    'AC-17115.4 표가 완료여도 %s 묶음에 줄이 있으면 단계 이름만 보인다',
    (reason) => {
      const data = view([finished], { left: [{ reason, rows: [target(row('남음'))] }] })
      expect(headline(data)).toStrictEqual({ kind: 'plain' })
    },
  )
})
