import { describe, expect, it } from 'vitest'
import { CARD_SPECS } from '@/components/admin/compare/stats/cells'
import type { AnySpan, Span } from '@/components/admin/compare/stats/period'
import { WHY_LONG } from '@/components/admin/compare/stats/reasons'
import { modelOf } from '@/components/admin/compare/stats/rows'
import { compareTab, exceptionsOf, tabBoard, testClinic, TEST_TODAY, type FakeClinic } from '@/components/admin/compare/stats/testParts'
import type { HospitalState } from '@/components/admin/compare/stats/types'
import { cellText, fmtValue, isZeroRow } from '@/components/stats/board/format'
import { cardModel } from '@/components/stats/board/models'
import { BOARD_ITEMS, itemById } from '@/components/stats/board/registry'
import { monthRange } from '@/lib/analytics/dates'
import type { BoardCtx, BoardTabId, CardModel, ItemId, RxPick } from '@/types/statsBoard'
import { dimText, tellCard, tellEnd, tellPart, type TellInput } from './tell'
import type { Look } from './types'
import { whenOf } from './when'

// 카드 모델 → 답 글(spec mediai-stats TASK-3, requirements.md '화면 글자'). 지어낸 의원 자료로 통계 89개를 모두 글로 바꿔,
// 통계 탭이 같은 자료로 그린 카드(tabBoard)의 숫자가 글에 그대로 있는지와 글자 모양을 본다

const SLOW = 300_000
type Ready = Extract<HospitalState, { kind: 'ready' }>
type Ok = Extract<CardModel, { kind: 'ok' }>

const NOV: Span = { kind: 'month', month: '2026-11' }
const DEC: Span = { kind: 'month', month: '2026-12' }
const Q30: Span = { kind: 'q30d' }
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const YOY: BoardCtx = { ...ALL, cmp: 'yoy' }
const LOOK: Look = { rows: [], doc: null, rx: null, heard: [] }

const many = testClinic('many')
const single = testClinic('single')
const uis = testClinic('uis')
const late = testClinic('late')
const other = (id: string, change: Partial<FakeClinic>, from = many): FakeClinic => ({ ...from, hospital: { ...from.hospital, id }, ...change })
const bare = other('h-bare', { hospital: { ...many.hospital, id: 'h-bare', name: '지어낸 마루의원' }, snapshots: [] })
const blank = other('h-blank', { days: [], sales: [], dayCodes: [], monthCodes: [], appts: [], sunapDays: [] }, bare)

const made = new WeakMap<FakeClinic, Map<string, Ready>>()
function stateOf(clinic: FakeClinic, tab: BoardTabId, span: AnySpan, yoy = false): Ready {
  const states = made.get(clinic) ?? new Map<string, Ready>()
  made.set(clinic, states)
  const key = `${tab}|${JSON.stringify(span)}|${yoy}`
  const state = states.get(key) ?? compareTab(clinic, tab, span, TEST_TODAY, { yoy })
  states.set(key, state)
  return state
}
const boards = new WeakMap<FakeClinic, Map<string, ReturnType<typeof tabBoard>>>()
/** 통계 탭이 같은 자료로 그리는 것 */
function boardOf(clinic: FakeClinic, span: AnySpan, same = false): ReturnType<typeof tabBoard> {
  const mine = boards.get(clinic) ?? new Map<string, ReturnType<typeof tabBoard>>()
  boards.set(clinic, mine)
  const key = `${JSON.stringify(span)}|${same}`
  const board = mine.get(key) ?? tabBoard(clinic, span, { same })
  mine.set(key, board)
  return board
}

type Opts = { months?: string[]; note?: 'none' | 'lastMonth'; look?: Partial<Look>; ctx?: BoardCtx; daily?: boolean; limit?: number; model?: CardModel; state?: Ready }
function inputOf(clinic: FakeClinic, id: ItemId, span: AnySpan, o: Opts = {}): TellInput {
  const item = itemById(id)!
  const ctx = o.ctx ?? { ...ALL, doc: o.look?.doc?.code ?? null, rx: o.look?.rx?.pick ?? ALL.rx }
  const state = o.state ?? stateOf(clinic, item.tab, span, ctx.cmp === 'yoy')
  return {
    hospital: clinic.hospital,
    item,
    spec: CARD_SPECS.find((spec) => spec.id === id)!,
    when: { span, note: o.note ?? 'none', months: o.months ?? [] },
    look: { ...LOOK, ...o.look },
    model: o.model ?? modelOf(id, state, ctx),
    state,
    today: TEST_TODAY,
    cmp: ctx.cmp,
    daily: o.daily ?? false,
    ...(o.limit === undefined ? {} : { limit: o.limit }),
  }
}
const textOf = (clinic: FakeClinic, id: ItemId, span: AnySpan, o: Opts = {}) => tellPart(inputOf(clinic, id, span, o))
const linesOf = (clinic: FakeClinic, id: ItemId, span: AnySpan, o: Opts = {}) => textOf(clinic, id, span, o).split('\n')
/** 머리 두 줄(병원 · 기간, 통계 이름) 뒤 */
const bodyOf = (clinic: FakeClinic, id: ItemId, span: AnySpan, o: Opts = {}) => linesOf(clinic, id, span, o).slice(2)
const okOf = (clinic: FakeClinic, id: ItemId, span: AnySpan): Ok => {
  const model = modelOf(id, stateOf(clinic, itemById(id)!.tab, span))
  if (model.kind !== 'ok') throw new Error(`빈 카드 ${id}`)
  return model
}
const groupKey = (clinic: FakeClinic, name: string) => stateOf(clinic, 'rx', NOV).data.clinic.groups.find((one) => one.name === name)!.key
const rxOf = (clinic: FakeClinic, name: string): NonNullable<Look['rx']> => ({ pick: { kind: 'group', key: groupKey(clinic, name) }, name })
const codeOf = (code: string, name: string): NonNullable<Look['rx']> => ({ pick: { kind: 'code', code }, name })

const DAY_LINE = /^\d{1,2}\/\d{1,2}: /
const COUNTING = '세는 중'
const UNTIL = '까지 저장된 숫자'
/** 글에 있으면 안 되는 것: 빈 값 자리 · 빈 줄 · HTML · 쌍점만 있는 줄 · 같은 줄 둘 */
function clean(id: ItemId, text: string): void {
  expect([id, text]).not.toEqual([id, expect.stringMatching(/undefined|NaN|null|Infinity|\[object|<[a-z/]/)])
  const lines = text.split('\n')
  for (const line of lines) {
    expect([id, line.trim()]).toEqual([id, line])
    expect([id, line]).not.toEqual([id, expect.stringMatching(/^$|:$|· ·|·$|^·|: ·|–$| {2}/)])
  }
  expect([id, new Set(lines).size]).toEqual([id, lines.length])
}

// ── 89개 모두 ────────────────────────────────────────────────

describe('AC-13504.1 통계 89개의 글', () => {
  /** 글에서는 빈 값 표시(–)를 말로 적는다 */
  const inWords = (cell: string) => cell.replace(/^– 0$/, '변화 없음').replace(' (–)', '').replace(/ –(?= · |$)/g, ' 자료 없음')
  /** 통계 탭 카드의 큰 숫자 · 풀이 · 작은 글 · 표 줄이 글에 그대로 있다(빈 값 표시 · 그림을 말하는 글만 다르다) */
  function sameAsCard(id: ItemId, model: Ok, text: string): void {
    const lines = text.split('\n')
    if (model.num !== null) expect([id, lines[2]?.split(' · ')[0]]).toEqual([id, fmtValue(model.num.value, model.num.unit, model.num.digits)])
    if (model.phrase !== null) expect([id, text.includes(inWords(model.phrase))]).toEqual([id, true])
    for (const part of model.compare?.split('\n') ?? []) expect([id, part, text.includes(part)]).toEqual([id, part, !part.startsWith('세로줄은')])
    const { head, rows, lefts } = model.table
    if (head[0] === '날' && rows.length > 0 && rows.every((row) => /^\d+\/\d+$/.test(String(row[0])))) {
      expect([id, lines.filter((line) => DAY_LINE.test(line))]).toEqual([id, []])
      return
    }
    const hours = head.some((one) => /^\d+시$/.test(one))
    for (const row of rows.filter((one) => !isZeroRow(one, lefts)).slice(0, 12)) {
      const label = String(row[lefts.at(-1) ?? 0])
      const values = row.flatMap((cell, i) => (lefts.includes(i) || ['–', '·', ''].includes(cellText(cell)) || (hours && Number(cell) === 0) ? [] : [inWords(cellText(cell))]))
      const found = lines.some((line) => line.includes(label) && values.every((value) => value.split(' · ').every((piece) => line.includes(piece))))
      expect([id, label, values, found]).toEqual([id, label, values, true])
    }
  }
  /** 다른 정형외과(c92)는 비교가 읽지 않는 자료라 통계 탭의 자료로 본다. 읽기는 TASK-4가 더한다 */
  const withPeers = (span: AnySpan): Opts => ({ state: { ...stateOf(many, 'summary', span), data: boardOf(many, span).data } })

  it.each([['한 달', NOV], ['최근 30일', Q30], ['올해 누적', { kind: 'ytd' }]] as [string, AnySpan][])('AC-13504.1: %s — 89개 모두 글이 있고, 글의 숫자가 통계 탭 카드의 숫자 그대로다', (_name, span) => {
    expect(BOARD_ITEMS).toHaveLength(89)
    const empty: ItemId[] = []
    for (const { id, title } of BOARD_ITEMS) {
      const opts = id === 'c92' ? withPeers(span) : {}
      const text = textOf(many, id, span, opts)
      clean(id, text)
      const lines = text.split('\n')
      expect([id, lines[0]?.startsWith('지어낸 가온의원 · '), lines[1], lines.length > 2]).toEqual([id, true, title, true])

      const hows: string[] = exceptionsOf(id, span).map((one) => one.how)
      // 의원 비교에서 정한 예외: 지난달 목표(c85) · 더 찬 달(c77) · 골라 둔 처방(c43)은 비교 카드의 숫자이고, 통계 탭과 다른 점은 아래에서 따로 본다
      if ((id === 'c85' && span.kind === 'month') || id === 'c77' || id === 'c43') {
        sameAsCard(id, okOf(many, id, span), text)
        continue
      }
      const card = cardModel(itemById(id)!, boardOf(many, span, hows.includes('same-data')).data, ALL)
      if (card.kind !== 'ok') {
        empty.push(id)
        continue
      }
      sameAsCard(id, card, text)
      const theirs = textOf(many, id, span, { ...opts, model: card })
      const rest = (one: string) => one.split('\n').filter((line) => !(hows.includes('lines') && line.startsWith('나머지 ')))
      expect([id, rest(text)]).toEqual([id, rest(theirs)]) // 비교 자료로 낸 글 = 통계 탭 자료로 낸 글
    }
    // 통계 탭 카드도 비어 있는 것: 지난달을 고른 주 목표 · 30일이 안 지난 신환 · 90일이 안 지난 끊긴 환자
    expect(empty.filter((id) => !['c91', 'c30', 'c34', 'c38'].includes(id))).toEqual([])
  }, SLOW)

  it('AC-13504.1: 한 달이면 비는 넷(c91 · c30 · c34 · c38)도 셀 것이 있는 기간이면 글에 숫자가 있다', () => {
    for (const [id, span] of [['c91', { kind: 'q7d' }], ['c30', { kind: 'q90d' }], ['c34', { kind: 'q90d' }], ['c38', { kind: 'ytd' }]] as [ItemId, AnySpan][]) {
      const card = cardModel(itemById(id)!, boardOf(many, span).data, ALL)
      if (card.kind !== 'ok') throw new Error(`빈 카드 ${id}`)
      const text = textOf(many, id, span)
      clean(id, text)
      sameAsCard(id, card, text)
      expect([id, /\d/.test(text.split('\n').slice(2).join())]).toEqual([id, true])
    }
  }, SLOW)

  it.each([['원장님 한 분', single], ['의사랑', uis], ['늦게 저장한 의원', late], ['저장본이 없는 의원', bare], ['아무것도 없는 의원', blank]] as const)('AC-13504.1: %s도 89개 모두 빈 답이 없다', (_name, clinic) => {
    for (const span of [NOV, Q30, DEC]) {
      for (const { id } of BOARD_ITEMS) {
        for (const daily of [false, true]) {
          const text = textOf(clinic, id, span, { daily })
          clean(id, text)
          expect([id, text.split('\n').length > 2]).toEqual([id, true])
        }
      }
    }
  }, SLOW)

  it('AC-13504.1: 큰 숫자 · 작은 글이 정해 둔 글자대로다', () => {
    expect(textOf(many, 'c18', NOV)).toBe(['지어낸 가온의원 · 11월 1일 ~ 11월 30일', '신환 수', '31명 · 10월보다 ▲ 19.2%', '10월 26명 → 2026년 11월 31명'].join('\n'))
    expect(linesOf(many, 'c28', NOV)[2]).toBe('88.8% · 10월보다 ▼ 96.1%→88.8%')
    expect(linesOf(many, 'c10', NOV)[2]).toBe('79.9% · 10월과 같아요')
    expect(linesOf(many, 'c18', Q30)[2]).toMatch(/^\d+명 · 지난 30일(보다 [▲▼] [\d.]+%|과 같아요)$/)
  }, SLOW)

  it('AC-13504.1: 표 줄은 칸 이름과 값이고 값 칸이 하나뿐이면 값만이다', () => {
    expect(textOf(many, 'c4', NOV)).toBe(
      [
        '지어낸 가온의원 · 11월 1일 ~ 11월 30일',
        '치료별 매출',
        '가장 많은 치료는 도수치료 · 매출의 52.7%',
        '도수치료: 매출 324만 원 · 매출 중 52.7% · 처방 건수 44건',
        '주사: 매출 143만 원 · 매출 중 23.3% · 처방 건수 46건',
        '물리치료: 매출 56만 원 · 매출 중 9.2% · 처방 건수 51건',
        '충격파: 매출 45만 원 · 매출 중 7.4% · 처방 건수 9건',
        '그 밖 처방: 매출 43만 원 · 매출 중 7.1% · 진찰료·약·검사 등',
      ].join('\n'),
    )
    expect(linesOf(many, 'c24', NOV)).toContain('도담결: 10명')
  }, SLOW)

  it('AC-13504.1: 빈 칸은 빼고, 단위가 칸 이름에만 있으면 값에 붙이고, 요일 · 시간 표는 0인 칸도 뺀다', () => {
    expect(linesOf(many, 'c22', NOV)).toContain('관절 주사: 신환 8명 · 재진 15명 · 받은 사람 중 신환 34.7%')
    expect(linesOf(many, 'c102', NOV)).toContain('전체: 가운데값 61분 · 평균 57분 · 건수 82건 · 1시간 넘게 50%')
    expect(linesOf(many, 'c21', NOV)).toContain('연령대 70대: 사람 수 15명 · 비율 25.0%')
    expect(linesOf(many, 'c36', NOV)).toContain('1월: 새로 온 35명 · 돌아온 4명 · 계속 다니는 20명 · 끊긴 28명')
    expect(linesOf(many, 'c47', NOV)).toContain('물리치료 → 주사: 23.5%')
    expect(linesOf(many, 'c41', NOV)).toContain('물리치료: 1→2회 6일 · 2→3회 4일 · 3→4회 1일 · 보통 걸린 날(가운데) 5일 · 새로 시작한 환자 28명')
    expect(linesOf(many, 'c37', NOV)).toContain('11월: 신환 31명')
    expect(linesOf(many, 'cRX', NOV)).toContain('충격파: 환자 8명 · 신환 3명 · 재진 6건 · 내원 9건 · 매출 45만원 · 한 번 평균 진료비 51,000원 · 7일 안 다시 받음 0.0% · 14일 안 다시 받음 0.0% · 30일 안 다시 받음 0.0% · 한 번만 받음 100.0% · 10월보다 내원 ▼ −10.0%')
    expect(linesOf(many, 'c25', NOV)).toContain('월: 9시 4명 · 12시 1명 · 14시 1명 · 16시 2명')
    expect(linesOf(many, 'c57', NOV)).toContain('마루솔: 9시 0.2건 · 10시 0.3건 · 11시 0.2건 · 13시 0.2건 · 14시 0.1건 · 15시 0.2건 · 16시 0.1건 · 17시 0.1건')
    expect(linesOf(many, 'c70', NOV)).toContain('월: 9시 1.0건 · 10시 0.2건 · 11시 0.8건 · 12시 0.6건 · 13시 0.4건 · 14시 0.6건 · 15시 0.2건 · 16시 1.4건 · 17시 0.2건')
    expect(linesOf(many, 'c52', NOV)).toContain('나래봄: 6월 20.0% (2/10명) · 7월 28.5% (2/7명) · 8월 46.1% (6/13명) · 9월 27.2% (3/11명) · 10월 57.1% (4/7명) · 11월 44.4% (4/9명)')
    expect(linesOf(many, 'c53d', NOV)).toContain('마루솔: 10.0 (5건, 한 번 평균 2)')
    expect(linesOf(many, 'c54', NOV)).toContain('11/8–11/14: 나래봄 주사 받은 비율 75.0% · 나래봄 도수치료 받은 비율 25.0% · 도담결 주사 받은 비율 0.0% · 도담결 도수치료 받은 비율 75.0% · 마루솔 주사 받은 비율 0.0% · 마루솔 도수치료 받은 비율 63.6%')
  }, SLOW)

  it('AC-13504.1: 첫 줄은 물은 날짜다. 하루면 요일을, 올해가 아닌 해면 해를 적고, 기간이 정해진 통계는 통계 탭의 이름이다', () => {
    const first = (id: ItemId, span: AnySpan, o: Opts = {}) => linesOf(many, id, span, o)[0]!.replace('지어낸 가온의원 · ', '')
    expect(first('c18', { kind: 'range', from: '2026-12-03', to: '2026-12-03' })).toBe('12월 3일 목요일')
    expect(first('c18', { kind: 'range', from: '2025-12-03', to: '2025-12-03' })).toBe('2025년 12월 3일 수요일')
    expect(first('c18', { kind: 'month', month: '2025-10' })).toBe('2025년 10월 1일 ~ 10월 31일')
    expect(first('c18', { kind: 'range', from: '2025-12-20', to: '2026-01-10' })).toBe('2025년 12월 20일 ~ 2026년 1월 10일')
    expect(first('c18', DEC)).toBe('12월 1일 ~ 12월 11일')
    expect((['c88', 'c72', 'c89', 'c27', 'c54', 'c77', 'c33', 'c85'] as const).map((id) => first(id, NOV))).toEqual(['최근 12달', '이번 주', '올해', '최근 6달', '최근 5주', '최근 3년', '지난달 신환', '11월'])
    expect(first('c85', DEC)).toBe('이번 달')
  }, SLOW)

  it('AC-13504.1: 작년과 견주면 작년 같은 때보다이고, 올해 매출은 늘 작년 같은 때, 달마다 세는 통계의 큰 숫자는 그 앞 달과 견준다', () => {
    const card = cardModel(itemById('c1')!, boardOf(many, NOV).data, YOY)
    if (card.kind !== 'ok' || card.delta === null) throw new Error('작년 값이 없음')
    expect(linesOf(many, 'c1', NOV, { ctx: YOY })[2]).toBe(`${fmtValue(card.num!.value, '원')} · 작년 같은 때보다 ${card.delta.abs > 0 ? '▲' : '▼'} ${Math.abs(card.delta.pct!).toFixed(1)}%`)
    expect(linesOf(many, 'c89', NOV)[2]).toBe('81,922,000원 · 작년 같은 때보다 ▼ 0.1%')
    expect(linesOf(many, 'c32', NOV).slice(2, 4)).toEqual(['3.8% · 앞 달보다 ▼ 10.3%→3.8%', '10월 신환 26명 중 1명이 다음 달 말까지 다시 안 왔어요'])
    expect(linesOf(many, 'c93', NOV)[2]).toBe('74건 · 앞 달보다 ▼ 7.5%')
  }, SLOW)

  it('AC-13504.1: 큰 숫자가 없는 통계는 풀이 뒤에 변화를 적되 풀이가 이미 견주었으면 두 번 적지 않고, 풀이에 든 작은 글도 다시 적지 않는다', () => {
    expect(linesOf(many, 'c17', NOV)[2]).toBe('매출의 41.7%가 직원 급여로 나갔어요 · 10월보다 ▲ 26.6%→41.7%')
    expect(linesOf(many, 'c7', NOV)[2]).toBe('10월보다 매출이 13만 원 줄었어요 · 가장 큰 까닭은 한 번에 낸 돈이에요')
    expect(bodyOf(many, 'c19', NOV)).toEqual(['112건 · 10월보다 ▲ 4.6%', '내원 112건 가운데 신환 31건 · 90일초진 7건 · 재진 74건'])
    expect(linesOf(many, 'c102', NOV).filter((line) => line.startsWith('접수부터 수납이'))).toHaveLength(1) // 두 줄짜리 작은 글은 두 줄로
  }, SLOW)

  it('AC-13504.1: 앞 값이 0이면 %가 아니라 달라진 크기를 적고, 아주 조금 달라진 것을 같다고 하지 않는다', () => {
    const base = okOf(many, 'c18', NOV)
    const line = (delta: Ok['delta']) => linesOf(many, 'c18', NOV, { model: { ...base, delta } })[2]
    expect(line({ abs: 5, pct: null, unit: '명', rate: false, better: 'up' })).toBe('31명 · 10월보다 ▲ 5명')
    expect(line({ abs: -100, pct: 0, unit: '원', rate: false, better: 'up' })).toBe('31명 · 10월보다 ▼ 100원')
    expect(line({ abs: -0.1, pct: -6.6, unit: '만원', rate: false, better: 'down' })).toBe('31명 · 10월보다 ▼ 6.6%')
    expect(line({ abs: 0, pct: 0, unit: '명', rate: false, better: 'up' })).toBe('31명 · 10월과 같아요')
    expect(line({ abs: 0, pct: null, unit: '%', rate: true, better: 'up', now: 31 })).toBe('31명 · 10월과 같아요')
    expect(line(null)).toBe('31명')
  }, SLOW)

  it('AC-13504.1: 예외 셋 — 지난달 목표(c85)는 그 달 결과, 해마다 같은 달(c77)은 통계 탭 값에 더 찬 달, 골라 보기(c43)는 골라 둔 처방만이다', () => {
    expect(bodyOf(many, 'c85', NOV)).toEqual([
      '11월 목표 3가지 가운데 2가지를 채웠어요',
      '내원: 그 달 결과 112건 · 목표 101건 · 목표의 110%',
      '신환: 그 달 결과 31명 · 목표 31명 · 목표의 100%',
      '매출: 그 달 결과 7,517,000원 · 목표 910만 원 · 목표의 82%',
    ])
    const years = cardModel(itemById('c77')!, boardOf(many, NOV).data, ALL) as Ok
    const lines = linesOf(many, 'c77', NOV)
    for (const row of years.table.rows) {
      const line = lines.find((one) => one.startsWith(`${row[0]}: `))
      row.forEach((cell, i) => i > 0 && cell !== null && cell !== '–' && expect(line).toContain(`${years.table.head[i]} ${cell}`))
    }
    // 달 하나면 통계 탭처럼 작년 같은 달과도 견준다(rx-pick-yoy AC-17604.3). 재진 뒤 신환율 · 재진율(stats-restore AC-17702.1)
    expect(bodyOf(many, 'c43', NOV)).toEqual([
      'INJ10 관절 주사: 건수 29건 · 신환 8명 · 재진 21건 · 신환율 27.5% · 재진율 72.4% · 10월보다 ▲ +20.8% · 작년 같은 달보다 ▲ +26.0%',
      'EW300 체외충격파: 건수 9건 · 신환 3명 · 재진 6건 · 신환율 33.3% · 재진율 66.6% · 10월보다 ▼ −10.0% · 작년 같은 달보다 ▼ −43.7%',
    ])
  }, SLOW)

  it('AC-13504.1: 원장님 · 처방 하나만 보면 통계 이름 뒤에 적고 그 숫자다', () => {
    const doc = { code: 'DA', name: '나래봄' }
    const rx = rxOf(many, '도수치료')
    const card = cardModel(itemById('c18')!, boardOf(many, NOV).data, { ...ALL, doc: doc.code }) as Ok
    const lines = linesOf(many, 'c18', NOV, { look: { doc } })
    expect(lines[1]).toBe('신환 수 (나래봄 원장님)')
    expect(lines[2]?.split(' · ')[0]).toBe(`${card.num!.value}명`)
    expect(card.num!.value).not.toBe(31)
    expect(linesOf(many, 'c18', NOV, { look: { rx } })[1]).toBe('신환 수 (도수치료)')
    expect(linesOf(many, 'c18', NOV, { look: { doc, rx } })[1]).toBe('신환 수 (나래봄 원장님 · 도수치료)')
    // 처방마다 줄이 있는 표는 그 처방 줄만이다
    expect(linesOf(many, 'c4', NOV, { look: { rx } }).slice(1)).toEqual(['치료별 매출 (도수치료)', '도수치료 324만 원 · 매출의 52.7%', '도수치료: 매출 324만 원 · 매출 중 52.7% · 처방 건수 44건'])
    expect(bodyOf(many, 'c45', NOV, { look: { rx } })).toEqual(['도수치료 44건', '도수치료: 건수 44건 · 10월보다 ▼ −13.7%'])
    // 코드로 나뉘는 표(c22)는 그 묶음의 코드 줄, 한눈에(cRX)는 펼친 코드 줄, 골라 보기(c43)는 물은 코드다
    expect(bodyOf(many, 'c22', NOV, { look: { rx } }).slice(1).map((line) => line.split(':')[0])).toEqual(['도수치료 30분', '도수치료 20분'])
    const code = codeOf('MT200', '도수치료 30분')
    expect(bodyOf(many, 'cRX', NOV, { look: { rx: code } })).toEqual([expect.stringMatching(/^MT200 도수치료 30분: 환자 \d+명이 모두 \d+건 받았어요$/), expect.stringMatching(/^MT200 도수치료 30분: 환자 \d+명 · /)])
    expect(bodyOf(many, 'c43', NOV, { look: { rx: code } })).toEqual([expect.stringMatching(/^MT200 도수치료 30분: 건수 \d+건 · /)])
  }, SLOW)

  it('AC-13504.1: 고른 처방의 줄이 없으면 다른 처방의 숫자로 답하지 않는다', () => {
    const ew = groupKey(many, '충격파')
    const noEw = other('h-no-ew', { days: many.days.map((row) => ({ ...row, groups: row.groups.filter((one) => one.id !== ew) })) }) // 충격파 묶음을 만들기 전에 저장한 날들
    expect(bodyOf(noEw, 'c45', NOV, { look: { rx: rxOf(noEw, '충격파') } })).toEqual(['충격파: 자료가 없어요'])
    // 묶음으로만 세는 표를 코드로 물으면 나눌 수 없다는 글이다
    const code = codeOf('INJ10', '관절 주사')
    for (const id of ['c45', 'c42', 'c16', 'c44'] as const) expect([id, linesOf(many, id, NOV, { look: { rx: code } }).slice(1)]).toEqual([id, [dimText(itemById(id)!, 'rx')]])
    expect(bodyOf(many, 'c4', NOV, { look: { rx: code } })).toEqual([expect.stringMatching(/^처방 INJ10 .* · 주사에 들어 있어요$/)])
    // 처방마다 견준 글(c53c)이 다른 처방을 말하면 뺀다
    const compared = bodyOf(many, 'c53c', NOV, { look: { rx: rxOf(many, '물리치료') } })
    expect(compared.some((line) => line.startsWith('주사:'))).toBe(false)
    expect(compared).toContain('물리치료: 마루솔 56.0% · 나래봄 26.3% · 도담결 54.5% · 100건당 차이 29.7건')
  }, SLOW)

  it('AC-13504.1: 바꾼 치료(c47)는 고른 처방에서 넘어간 줄만이고, 코드로는 나눌 수 없다(카드가 병원 전체 줄을 보여도 답하지 않는다)', () => {
    expect(linesOf(many, 'c47', NOV, { look: { rx: codeOf('EW300', '체외충격파') } }).slice(1)).toEqual([dimText(itemById('c47')!, 'rx')])
    const mine = bodyOf(many, 'c47', NOV, { look: { rx: rxOf(many, '물리치료') } })
    expect(mine[0]).toMatch(/^물리치료 받은 신환 23\.5%가 /)
    expect(mine.slice(1).every((line) => line.startsWith('물리치료 → '))).toBe(true)
    const model = okOf(many, 'c47', NOV)
    const none = { ...model, table: { ...model.table, rows: model.table.rows.filter((row) => row[0] !== '주사') } }
    expect(bodyOf(many, 'c47', NOV, { model: none, look: { rx: rxOf(many, '주사') } })).toEqual(['주사: 자료가 없어요'])
  }, SLOW)

  it('AC-13504.1: 원장님이 한 분이라 큰 숫자만 있는 카드(c24 · c51)는 무엇을 센 것인지 함께 적는다', () => {
    const single = testClinic('single')
    expect(bodyOf(single, 'c24', NOV)).toEqual(['원장님 한 분당 신환: 35명'])
    // 51은 원장님 한 분 병원이면 병원 전체 Block 전환 줄이다(stats-restore AC-17706.3)
    expect(bodyOf(single, 'c51', NOV)).toEqual([
      '병원 전체 · 신환 중 Block 받은 비율 37.1%',
      '신환+Block % = 신환 중 · 90일+Block % = 90일초진 중 · 재진+Block % = Block 받은 사람 중(엑셀과 같음)',
      'Block·물리치료 % = 내원 중 · 수납일지를 마감한 날만 세요',
      '병원 전체: 내원 112건 · 신환 35 (31.2%) · 90일초진 9 (8.0%) · Block 39 (34.8%) · 물리치료 55 (49.1%) · 신환 중 Block 13 (37.1%) · 90일초진 중 Block 1 (11.1%) · Block 중 재진 25 (64.1%)',
    ])
  }, SLOW)

  it('AC-13504.1: 통계 탭 화면을 말하는 글은 대화에서 알아들을 글로 적는다', () => {
    expect(textOf(many, 'c85', DEC)).not.toMatch(/세로줄|막대/) // 그림이 없다
    expect(bodyOf(many, 'c53b', NOV, { look: { rx: rxOf(many, '주사') } })[0]).toMatch(/^이 처방으로 센 줄이 아직 없어요\. 통계 탭에서 처방 고르기를 /)
    expect(bodyOf(many, 'c52', Q30)[0]).toBe('12월 다시 안 온 신환: 나래봄 100.0% · 도담결 60.0% · 마루솔 자료 없음')
  }, SLOW)

  it('AC-13504.1: 처방 · 원장님으로 나누는 카드를 모두 나눠 봐도 빈 자리가 없고, 처방 줄이 있는 표에는 다른 처방 줄이 없다', () => {
    const names = ['물리치료', '도수치료', '주사', '충격파']
    const picks: Partial<Look>[] = [{ doc: { code: 'DB', name: '도담결' } }, { rx: rxOf(many, '주사') }, { rx: codeOf('EW300', '체외충격파') }, { rx: codeOf('없는코드', '없는 처방') }]
    for (const { id } of BOARD_ITEMS) {
      for (const look of picks) {
        const text = textOf(many, id, NOV, { look })
        clean(id, text)
        const keyed = modelOf(id, stateOf(many, itemById(id)!.tab, NOV))
        if (look.rx === undefined || look.rx === null || keyed.kind !== 'ok' || keyed.table.rowKeys === undefined) continue
        const others = names.filter((name) => name !== look.rx?.name)
        expect([id, text.split('\n').slice(2).filter((line) => others.some((name) => line.startsWith(`${name}: `)))]).toEqual([id, []])
      }
    }
  }, SLOW)
})

// ── 줄 ───────────────────────────────────────────────────────

describe('AC-13504.2 긴 표 · 날마다 표 · 고른 줄', () => {
  it('AC-13504.2: 줄은 열두 줄까지이고 나머지 수를 적는다. 0뿐인 줄은 세지 않는다', () => {
    const model = okOf(many, 'c22', NOV)
    const full = model.table.rows.filter((row) => !isZeroRow(row, model.table.lefts)).length
    expect(full).toBeGreaterThan(12)
    const lines = linesOf(many, 'c22', NOV)
    expect(lines.filter((line) => line.includes(' · 재진 '))).toHaveLength(12)
    expect(lines.at(-1)).toBe(`나머지 ${full - 12}줄은 통계 탭에서 볼 수 있어요.`)
    const twelve = linesOf(many, 'c22', NOV, { model: { ...model, table: { ...model.table, rows: model.table.rows.slice(0, 12) } } })
    expect(twelve.filter((line) => line.startsWith('나머지'))).toEqual([])
    // 큰 숫자 · 풀이가 없는 표는 0인 줄도 답이다
    const bareTable = { ...model, phrase: null, table: { ...model.table, rows: [['지어낸 처방', 0, 0, '0.0%']] } }
    expect(bodyOf(many, 'c22', NOV, { model: bareTable })).toEqual(['지어낸 처방: 신환 0명 · 재진 0명 · 받은 사람 중 신환 0.0%'])
  }, SLOW)

  it('AC-13504.2: 병원이 여럿일 때의 줄 수(limit)를 주면 그만큼이고, 줄을 짚어 물었으면 그 줄이다', () => {
    expect(linesOf(many, 'c4', NOV, { limit: 3 }).slice(3)).toEqual([expect.stringMatching(/^도수치료: /), expect.stringMatching(/^주사: /), expect.stringMatching(/^물리치료: /), '나머지 2줄은 통계 탭에서 볼 수 있어요.'])
    expect(bodyOf(many, 'c4', NOV, { limit: 3, look: { rows: ['도수치료', '주사', '물리치료', '충격파'] } }).map((line) => line.split(':')[0])).toEqual(['도수치료', '주사', '물리치료', '충격파'])
  }, SLOW)

  it('AC-13504.2: 병원이 여럿이면 달마다 적힌 표는 옛 달이 아니라 최근 달부터 남긴다', () => {
    const months = (id: ItemId, o: Opts = {}) => linesOf(many, id, NOV, { limit: 3, ...o }).flatMap((line) => /^(?:(?:\d{2}년 )?\d{1,2}월)(?=: |까지 더한 값: )/.exec(line)?.[0] ?? [])
    for (const id of ['c88', 'c35', 'c36', 'c46', 'c93', 'c89', 'c98'] as const) expect([id, months(id)]).toEqual([id, ['10월', '11월', '12월']])
    expect(months('c9')).toEqual(['9월', '10월', '11월']) // 지난달까지 적힌 표
    expect(linesOf(many, 'c88', NOV, { limit: 3 })).toContain('나머지 9줄은 통계 탭에서 볼 수 있어요.')
    // 해가 칸인 표(해마다 같은 달)는 1월부터 적혀 있어 끝 줄이 작년 12월이다 → 지난달까지 세 달
    expect(months('c77')).toEqual(['9월', '10월', '11월'])
    const feb = tellPart({ ...inputOf(many, 'c77', NOV, { limit: 3 }), today: '2026-02-10' }).split('\n')
    expect(feb.flatMap((line) => /^\d+월(?=: )/.exec(line)?.[0] ?? [])).toEqual(['11월', '12월', '1월'])
    expect(months('c88', { months: ['2026-03', '2026-04'] })).toEqual(['3월', '4월']) // 짚은 달은 그대로다
  }, SLOW)

  it('AC-13504.2: 날마다 적힌 표는 날마다로 물었을 때만 줄을 보이고 31줄까지다', () => {
    for (const id of ['c2', 'c18', 'c19', 'c20', 'c101'] as const) {
      expect([id, linesOf(many, id, NOV).filter((line) => DAY_LINE.test(line))]).toEqual([id, []])
      expect([id, linesOf(many, id, NOV, { daily: true }).filter((line) => DAY_LINE.test(line)).length > 3]).toEqual([id, true])
    }
    expect(linesOf(many, 'c2', NOV, { daily: true })).toContain('11/2: 25만원')
    expect(linesOf(many, 'c18', NOV, { daily: true })).toContain('11/2: 2명')
    expect(linesOf(many, 'c19', NOV, { daily: true })).toContain('11/4: 신환 1건 · 90일초진 2건 · 재진 2건 · 합계 5건')
    const long = linesOf(many, 'c2', { kind: 'q90d' }, { daily: true })
    expect(long.filter((line) => DAY_LINE.test(line))).toHaveLength(31)
    expect(long.at(-1)).toMatch(/^나머지 \d+줄은 통계 탭에서 볼 수 있어요\.$/)
    expect(linesOf(many, 'c22', NOV, { daily: true })).toEqual(linesOf(many, 'c22', NOV)) // 날마다 표가 아니면 열두 줄이다
  }, SLOW)

  it('AC-13504.2: 주마다 적힌 표는 하루로 잘못 읽히지 않게 주라고 적는다', () => {
    const lines = linesOf(many, 'c18', { kind: 'q90d' })
    expect(lines.filter((line) => /^\d+\/\d+ 주: \d+명$/.test(line)).length).toBeGreaterThan(10)
    expect(lines.filter((line) => DAY_LINE.test(line))).toEqual([])
  }, SLOW)

  it('AC-13504.2: 고른 줄만 보이고 전체의 큰 숫자 · 풀이 · 다른 줄의 글은 뺀다. 세는 법을 적은 작은 글은 남긴다', () => {
    const picked = (id: ItemId, ...rows: string[]) => bodyOf(many, id, NOV, { look: { rows } })
    expect(picked('c8', '화')).toEqual(['화: 매출 137만 원 · 내원 18건 · 한 번 평균 진료비 76,172원'])
    expect(picked('c69', '화')).toEqual(['화: 4건'])
    expect(picked('c45', '충격파')).toEqual(['충격파: 건수 9건 · 10월보다 ▼ −10.0%'])
    expect(picked('c50', '나래봄')).toEqual(['나래봄: 환자 22명 · 신환 9명 · 내원 38건 · 매출 275만원 · 한 번 평균 진료비 72,563원 · 매출 중 비율 36.7%'])
    expect(picked('c21', '60대')).toEqual(['5명 이상인 항목만 보여요', '연령대 60대: 사람 수 6명 · 비율 10.0%'])
    const stay = picked('c102', '신환')
    expect(stay.filter((line) => line.includes('뺐어요'))).toHaveLength(1)
    expect(stay.at(-1)).toBe('신환: 가운데값 69분 · 평균 63분 · 건수 22건 · 1시간 넘게 59%')
    expect(stay.filter((line) => /^(전체|재진|90일초진): /.test(line))).toEqual([])
  }, SLOW)

  it('AC-13504.2: 고른 줄은 0이어도 0으로, 빈 줄이거나 없는 줄이면 자료가 없다고 적는다', () => {
    expect(bodyOf(many, 'c81', NOV, { look: { rows: ['산재'] } })).toEqual(['산재: 내원 0건 · 매출 0만원 · 매출 비율 0.0%'])
    const model = okOf(many, 'c25', NOV)
    const tuesday = (cells: (number | null)[]) => ({ ...model, table: { ...model.table, rows: model.table.rows.map((row) => (row[0] === '화' ? ['화', ...cells] : row)) } })
    expect(bodyOf(many, 'c25', NOV, { model: tuesday(Array<number>(9).fill(0)), look: { rows: ['화'] } })).toEqual(['화: 0명'])
    expect(bodyOf(many, 'c25', NOV, { model: tuesday(Array<null>(9).fill(null)), look: { rows: ['화'] } })).toEqual(['화: 자료가 없어요'])
    expect(bodyOf(many, 'c25', NOV, { look: { rows: ['월', '일'] } })).toEqual(['월: 9시 4명 · 12시 1명 · 14시 1명 · 16시 2명', '일: 자료가 없어요'])
  }, SLOW)

  it('AC-13504.2: 달마다 적힌 표는 고른 달의 줄만이고, 지난달 값인 큰 숫자 · 풀이 · 작은 글은 뺀다', () => {
    expect(textOf(many, 'c88', NOV, { months: ['2026-03'] })).toBe(['지어낸 가온의원 · 3월 1일 ~ 3월 31일', '달마다 내원 건수', '3월: 109건'].join('\n'))
    expect(textOf(many, 'c46', NOV, { months: ['2026-01', '2026-02'] })).toBe(
      ['지어낸 가온의원 · 1월 1일 ~ 2월 28일', '진찰·약만 받고 간 비율', '1월: 진찰·약만 비율 10.8% · 진찰·약만 받은 내원 12건 · 전체 내원 111건', '2월: 진찰·약만 비율 11.9% · 진찰·약만 받은 내원 11건 · 전체 내원 92건'].join('\n'),
    )
    expect(linesOf(many, 'c9', NOV, { months: ['2025-12'] })).toEqual(['지어낸 가온의원 · 2025년 12월 1일 ~ 12월 31일', '처방 한 건 값 흐름', '12월: 도수치료 30분 80,000원 · 관절 주사 35,000원 · 도수치료 20분 60,000원'])
  }, SLOW)

  it('AC-13504.2: 달마다 세는 아홉 통계는 물은 달의 값이 나온다(날짜 읽기 whenOf와 이어서)', () => {
    for (const id of ['c88', 'c35', 'c36', 'c46', 'c93', 'c9', 'c27', 'c32', 'c77'] as const) {
      const when = whenOf({ days: monthRange('2026-09'), recent: null, cmp: 'prev', than: null }, itemById(id)!, CARD_SPECS.find((spec) => spec.id === id)!, TEST_TODAY)
      if (!('span' in when)) throw new Error(when.text)
      expect([id, when.months]).toEqual([id, ['2026-09']])
      const row = okOf(many, id, when.span).table.rows.find((one) => one[0] === '9월')!
      const lines = linesOf(many, id, when.span, { months: when.months })
      expect([id, lines.length, lines[2]?.startsWith('9월: ')]).toEqual([id, 3, true])
      for (const cell of row.slice(1)) if (cell !== null && cell !== '–') expect([id, lines[2]]).toEqual([id, expect.stringContaining(cellText(cell))])
    }
  }, SLOW)

  it('AC-13504.2: 해가 붙은 달 이름(25년 4월)도 찾고, 그 달 줄이 없으면 자료가 없다고 적는다', () => {
    const model = okOf(many, 'c35', NOV)
    const named = { ...model, table: { ...model.table, rows: [['25년 4월', '77명'], ['1월', '142명'], ['3월', '131명']] } }
    expect(bodyOf(many, 'c35', NOV, { model: named, months: ['2025-03', '2025-04', '2026-01', '2026-02'] })).toEqual(['25년 3월: 자료가 없어요', '25년 4월: 77명', '1월: 142명', '2월: 자료가 없어요'])
  }, SLOW)

  it('AC-13504.2: 원장님이 줄이고 달이 칸인 표는 고른 달 칸만이다', () => {
    expect(linesOf(many, 'c52', NOV, { months: ['2026-11'] })).toEqual([
      '지어낸 가온의원 · 11월 1일 ~ 11월 30일',
      '원장님별 1회 신환',
      '신환 가운데 그 달 말일까지 다시 오지 않은 사람 비율이에요. 줄수록 좋아요.',
      '나래봄: 44.4% (4/9명)',
      '도담결: 50.0% (5/10명)',
      '마루솔: 25.0% (3/12명)',
    ])
    // 칸이 모두 비면 카드가 적은 까닭이 나온다(0이 아니다)
    expect(bodyOf(many, 'c53a', NOV, { months: ['2026-11'] })).toEqual(['30일이 다 지난 날이 없어 아직 셀 수 없어요', '물리치료 받은 뒤 30일 안에 다시 온 비율이에요.'])
  }, SLOW)

  it('AC-13504.2: 고른 달과 짚은 줄 · 처방이 함께 있으면 하나도 빼지 않고 모두 지킨다', () => {
    const doctors = (o: Opts) => bodyOf(many, 'c52', NOV, o).filter((line) => /^(나래봄|도담결|마루솔|지어낸)/.test(line))
    expect(doctors({ months: ['2026-11'], look: { rows: ['나래봄'] } })).toEqual(['나래봄: 44.4% (4/9명)'])
    expect(doctors({ months: ['2026-11'], look: { rows: ['도담결', '지어낸 이름'] } })).toEqual(['도담결: 50.0% (5/10명)', '지어낸 이름: 자료가 없어요'])
    // 처방으로 거른 줄 가운데 짚은 줄만. 묶음으로만 세는 표를 코드로 물으면 줄을 짚어도 나눌 수 없다
    const rx = rxOf(many, '도수치료')
    expect(bodyOf(many, 'c45', NOV, { look: { rows: ['도수치료'], rx } }).filter((line) => line.includes('건수 '))).toEqual([expect.stringMatching(/^도수치료: 건수 44건/)])
    expect(linesOf(many, 'c45', NOV, { look: { rows: ['도수치료'], rx: codeOf('MT200', '도수치료 30분') } }).slice(1)).toEqual([dimText(itemById('c45')!, 'rx')])
  }, SLOW)

  it('AC-13504.2: 올해 매출은 1월부터 더한 값이라고 줄마다 적는다', () => {
    expect(textOf(many, 'c89', NOV, { months: ['2026-03'] })).toBe(['지어낸 가온의원 · 3월 1일 ~ 3월 31일', '올해 매출 합계', '3월까지 더한 값: 21,887,400원'].join('\n'))
    expect(linesOf(many, 'c89', NOV)).toContain('11월까지 더한 값: 79,456,400원')
  }, SLOW)
})

// ── 정해 둔 글 ───────────────────────────────────────────────

describe('AC-13504.3 빈 카드 · 나눌 수 없는 카드 · 늦은 저장본 · 집계 중', () => {
  const END = '12월 8일까지 저장된 숫자예요.'
  const NOW = '이번 달은 아직 세는 중이에요.'
  const without = (text: string, part: string) => expect(text.includes(part) ? text : '').toBe('')

  it('AC-13504.3: 저장 안 됨 · 의사랑 · 옛 달은 의원 비교의 까닭 글이고 숫자가 없다', () => {
    expect(textOf(bare, 'c79', NOV)).toBe(['지어낸 마루의원 · 11월 1일 ~ 11월 30일', '성별', WHY_LONG['저장 안 됨']].join('\n'))
    expect(linesOf(uis, 'c79', NOV).slice(1)).toEqual(['성별', WHY_LONG.의사랑])
    expect(linesOf(many, 'c79', { kind: 'month', month: '2025-10' }).slice(1)).toEqual(['성별', WHY_LONG['옛 달']])
    // 모델이 0건을 내도 저장 안 됨이 먼저다. 달을 골라도 같다
    expect(linesOf(blank, 'c1', NOV).slice(1)).toEqual(['총매출·하루 평균', WHY_LONG['저장 안 됨']])
    expect(bodyOf(blank, 'c88', NOV)).toEqual([WHY_LONG['저장 안 됨']])
    expect(bodyOf(blank, 'c88', NOV, { months: ['2026-03'] })).toEqual([WHY_LONG['저장 안 됨']])
  }, SLOW)

  it('AC-13504.3: 카드가 스스로 빈 까닭을 내면 그 글이다', () => {
    const plain = other('h-plain', { adCosts: [], groups: [], picks: [] })
    expect(bodyOf(plain, 'c27', NOV)).toEqual(['설정에 달마다 광고비를 적으면 보여요'])
    for (const id of ['c45', 'c42', 'cRX', 'c44'] as const) expect([id, bodyOf(plain, id, NOV)]).toEqual([id, [WHY_LONG['묶음 없음']]])
    expect(bodyOf(plain, 'c43', NOV)).toEqual([WHY_LONG['셀 것 없음']])
    expect(bodyOf(many, 'c38', NOV)).toEqual([WHY_LONG['90일 뒤 셈']])
    expect(bodyOf(single, 'c50', NOV)).toEqual(['원장님 한 분', WHY_LONG['원장님 한 분']])
  }, SLOW)

  it('AC-13504.3: 나눌 수 없는 카드는 전체 숫자가 아니라 나눌 수 없다는 글이다', () => {
    expect(textOf(many, 'c102', NOV, { look: { doc: { code: 'DA', name: '나래봄' } } })).toBe(
      ['지어낸 가온의원 · 11월 1일 ~ 11월 30일', '‘환자가 머문 시간’은 원장님 한 분만 따로 셀 수 없어요. 그 말을 빼고 다시 물어봐 주세요.'].join('\n'),
    )
    expect(textOf(many, 'c102', NOV, { look: { rx: rxOf(many, '주사') } }).split('\n').slice(1)).toEqual(['‘환자가 머문 시간’은 처방 하나만 따로 셀 수 없어요. 그 말을 빼고 다시 물어봐 주세요.'])
    expect(dimText(itemById('c10')!, 'doc')).toMatch(/^‘카드·계좌이체·현금 얼마씩\?’은 원장님 한 분만 /)
    // 나눌 수 있는지보다 저장 안 됨이 먼저다
    expect(bodyOf(bare, 'c102', NOV, { look: { doc: { code: 'DA', name: '나래봄' } } })).toEqual([WHY_LONG['저장 안 됨']])
  }, SLOW)

  it('AC-13504.3: 저장본이 물은 기간보다 이르면 저장된 끝 날을 적는다. 날마다 저장한 줄로 세는 통계도 그 줄이 먼저 끝나면 적는다', () => {
    for (const id of ['c13', 'c79', 'c18', 'c1', 'c69', 'c45'] as const) expect([id, linesOf(late, id, Q30).at(-1)]).toEqual([id, END])
    expect(linesOf(late, 'c18', { kind: 'range', from: '2026-12-01', to: '2026-12-11' }).at(-1)).toBe(END)
    expect(linesOf(late, 'c18', DEC).slice(-2)).toEqual([END, NOW])
    // 물은 기간은 다 저장됨 · 사이가 일요일뿐 · 어제까지 저장한 의원
    without(textOf(late, 'c18', NOV), UNTIL)
    without(textOf(late, 'c18', { kind: 'range', from: '2026-11-25', to: '2026-11-29' }), UNTIL)
    for (const { id } of BOARD_ITEMS) without(textOf(many, id, Q30), UNTIL)
  }, SLOW)

  it('AC-13504.3: 달 조각이 늦으면 그 끝 날을 적되, 고른 달이 그 안이면 적지 않는다', () => {
    const oldMonths = other('h-old-months', { snapshots: many.snapshots.filter((row) => row.key !== 'm11') })
    expect(linesOf(oldMonths, 'c46', NOV)).toContain('10월 31일까지 저장된 숫자예요.')
    without(textOf(oldMonths, 'c46', NOV, { months: ['2026-09'] }), UNTIL)
    expect(linesOf(oldMonths, 'c46', NOV, { months: ['2026-11'] })).toContain('10월 31일까지 저장된 숫자예요.')
  }, SLOW)

  it('AC-13504.3: 이번 달이 들면 아직 세는 중이라고 적고, 안 든 답에는 적지 않는다', () => {
    for (const id of ['c1', 'c18', 'c79', 'c85', 'c60'] as const) expect([id, linesOf(many, id, DEC).at(-1)]).toEqual([id, NOW])
    for (const id of ['c88', 'c35', 'c36', 'c46', 'c93', 'c27', 'c89'] as const) {
      expect([id, linesOf(many, id, NOV).at(-1)]).toEqual([id, NOW])
      expect([id, linesOf(many, id, NOV, { months: ['2026-12'] }).at(-1)]).toEqual([id, NOW])
      without(textOf(many, id, NOV, { months: ['2026-10'] }), COUNTING)
    }
    expect(linesOf(many, 'c88', NOV, { months: ['2026-12'] })[0]).toBe('지어낸 가온의원 · 12월 1일 ~ 12월 11일')
    for (const id of ['c1', 'c18', 'c79', 'c85', 'c60', 'c9', 'c77'] as const) without(textOf(many, id, NOV), COUNTING)
    without(textOf(many, 'c18', Q30), COUNTING)
  }, SLOW)

  it('AC-13504.3: 이번 달이 아닌 것이 아직 세는 중이면 그것을 적는다(11월 신환 · 지난달 신환 · 이번 주)', () => {
    expect(linesOf(many, 'c32', NOV).at(-1)).toBe('11월은 아직 세는 중이에요.')
    expect(linesOf(many, 'c32', NOV, { months: ['2026-11'] }).at(-1)).toBe('11월은 아직 세는 중이에요.')
    without(textOf(many, 'c32', NOV, { months: ['2026-10'] }), COUNTING)
    expect(linesOf(many, 'c33', NOV).at(-1)).toBe('지난달 신환은 아직 세는 중이에요.')
    expect(linesOf(many, 'c91', { kind: 'q7d' }).at(-1)).toBe('이번 주는 아직 세는 중이에요.')
    expect(linesOf(many, 'c54', { kind: 'q7d' }).at(-1)).toBe('이번 주는 아직 세는 중이에요.')
    expect(linesOf(many, 'c52', DEC, { months: ['2026-12'] }).at(-1)).toBe(NOW)
  }, SLOW)

  it('AC-13504.3: 빠진 날을 알리는 카드(c101)는 날마다로 묻지 않아도 빠진 날을 적는다', () => {
    const gone = other('h-gone', { sales: many.sales.filter((row) => row.date !== '2026-11-10') })
    expect(textOf(gone, 'c101', NOV)).toContain('1일이 빠졌어요: 11/10 (매출 숫자 빠짐)')
    expect(textOf(many, 'c101', NOV)).toContain('진료한 25일 모두 저장됐어요')
    expect(linesOf(gone, 'c101', NOV, { daily: true })).toContain('11/10: 내원 있음 · 매출 없음')
  }, SLOW)

  it('AC-13504.3: 작년과 견주라고 했는데 작년 값이 없으면 없다고 적는다. 작년 값을 0으로 말하지 않는다', () => {
    const NO_YEAR = '작년 같은 때와 견준 값은 없어요.'
    const none = { ...okOf(many, 'c18', NOV), delta: null, compare: null }
    expect(linesOf(many, 'c18', NOV, { ctx: YOY, model: none }).at(-1)).toBe(NO_YEAR)
    expect(bodyOf(many, 'c69', NOV, { ctx: YOY, look: { rows: ['화'] } })).toEqual(['화: 4건', NO_YEAR]) // 줄에는 작년 값이 없다
    without(textOf(many, 'c18', NOV, { model: none }), '작년')
    for (const id of ['c1', 'c2', 'c18', 'c77', 'c69'] as const) without(textOf(many, id, NOV, { ctx: YOY }), NO_YEAR)
  }, SLOW)

  it('AC-13504.3: 날짜를 적지 않았다는 글과 고쳐 읽은 말은 맨 끝에 한 번이다', () => {
    const input = inputOf(many, 'c18', NOV, { note: 'lastMonth' })
    const heard = [{ from: '신한', to: '신환' }]
    const { when } = input
    expect(tellEnd(when, heard)).toEqual(['날짜를 적지 않아 지난달로 답했어요.', '‘신한’을 ‘신환’으로 보고 답했어요.'])
    expect(tellEnd({ ...when, note: 'none' }, [{ from: '', to: '지난달 매출' }, { from: '도스', to: '도수' }])).toEqual(['‘지난달 매출’로, ‘도스’를 ‘도수’로 보고 답했어요.'])
    expect(tellEnd({ ...when, note: 'none' }, [])).toEqual([])
    expect(tellCard({ ...input, heard })).toBe([tellPart(input), ...tellEnd(when, heard)].join('\n'))
    without(tellPart(input), '지난달로 답했어요')
  }, SLOW)

  it('AC-13504.3: 89개 글 어디에도 차트번호가 없다', () => {
    const rx: RxPick = { kind: 'all' }
    for (const clinic of [many, single]) for (const { id } of BOARD_ITEMS) expect([id, textOf(clinic, id, NOV, { daily: true, ctx: { ...ALL, rx } })]).not.toEqual([id, expect.stringMatching(/T\d{5}/)])
  }, SLOW)
})
