import { compare } from '@/lib/revenue/summary'
import type { BoardCtx, BoardItem, CardModel, Delta, ItemId, Num, Viz } from '@/types/statsBoard'
import type { BoardBase, BoardData } from './collect'
import { NONE, numParts } from './format'
import { josa } from './periods'
import { pairViz, type Span } from './pairViz'

// 카드 짝짓기(spec stats-compare REQ-12608 · REQ-12609 · REQ-12610, design.md §8): 하루 · 한 주 · 한 달로 볼 때 보는 쪽 카드 모델에
// 비교할 쪽 카드 모델(같은 모델 · 같은 거르기로 한 번 더 센 것)을 얹어 ▲▼ · 짝 그림 · 꼬리 글을 만든다. 카드마다 비교 식을 새로 쓰지 않는다.
// 순수 모듈이다. 부르는 자리는 models/index.ts 하나이고, 순환을 피하려고 그쪽 모델은 인자로 받는다

type Ok = Extract<CardModel, { kind: 'ok' }>

// 달로만 셀 수 있는 카드(AC-12610.1)
const MONTH_ONLY: Readonly<Partial<Record<ItemId, string>>> = {
  c17: '급여는 달마다 적어서 한 달로 볼 때만 보여요',
  c37: '첫 내원 달마다 세는 카드라 한 달로 볼 때만 보여요',
}
// 제 글이 이미 비교를 말하는 카드: 그쪽 글을 더하지 않는다(AC-12608.2)
const SELF_TOLD: ReadonlySet<ItemId> = new Set(['c7', 'c42', 'c43', 'c87', 'c92', 'c101', 'c102', 'cRX'])
// 글에 그쪽 숫자가 없는 카드(53d: '약·처방 1가지 · 보는 기간 총 투여량')
const NO_PHRASE: ReadonlySet<ItemId> = new Set([...SELF_TOLD, 'c53d'])
// 비교할 기간이 없는 카드(다른 병원과 견줌 · 저장했는지): 까닭도 붙이지 않는다
const NO_BASE: ReadonlySet<ItemId> = new Set(['c92', 'c101'])
const CHANGES: ItemId = 'c87' // 달라진 것만 말하는 카드
const VISITS: ItemId = 'c19'
const VISIT_PARTS = '신환 ' // c19 꼬리 글이 세 종류 숫자일 때의 첫 글자(90일초진을 모르면 비교 글이거나 없다)
const ONE_DOCTOR = '원장님 한 분' // 원장님이 한 분이라 나눌 것이 없는 카드의 글(models/people.ts · retention.ts)
const CLOSED = '쉰 날이라 비교할 숫자가 없어요'
const NO_COMPARE = '비교할 자료가 없어요' // models/revenue.ts와 같은 글
const WON_PER_MAN = 10_000
const EPSILON = 1e-9 // format.ts와 같은 규칙: 부동소수 오차를 막고 버린다

// ── 견줄 수 없는 매출 ─────────────────────────────────────

// 저장된 매출 날 숫자로 그리는 카드와, 그때의 거르기(all = 거르기 없음, doc = 원장님 거르기 없음, any = 늘).
// 그 밖의 거르기에서는 비트 합계로 세어 빠진 날이 없다. 2 매출 추이는 막대마다 저장 안 된 칸이 비어 보여 넣지 않는다
const DAY_SALES: Readonly<Partial<Record<ItemId, 'all' | 'doc' | 'any'>>> = { c1: 'all', c5: 'all', c8: 'all', c3: 'doc', c15: 'doc', c4: 'any', c10: 'any', c11: 'any' }
const SPLIT_CARD: ItemId = 'c3'

/**
 * 매출 카드를 견줄 수 없나: 두 쪽 가운데 하루라도 저장되지 않은 날이 있으면 그 합은 작게 나와 모델이 일부러 견주지 않는다
 * (collect/revenue.ts pairSums). 짝짓기가 두 숫자를 빼면 거짓 ▲▼가 되므로 비교할 쪽 모델을 쓰지 않는다(AC-12608.3).
 * 3 급여 · 비급여는 나누지 못한 날이 있어도 견주지 않는다
 */
export function salesGap(item: BoardItem, data: BoardData, ctx: BoardCtx): boolean {
  const when = DAY_SALES[item.id]
  if (when === undefined || (when !== 'any' && ctx.doc !== null) || (when === 'all' && ctx.rx.kind !== 'all')) return false
  const days = data.slices?.revenue?.days ?? null
  if (days === null) return false
  return days.main === null || (item.id === SPLIT_CARD && days.now.noSplit + days.main.now.noSplit + days.main.before.noSplit > 0)
}

// ── ▲▼ ──────────────────────────────────────────────────

const cut = (value: number, digits: 0 | 1) => (digits === 1 ? Math.trunc(value * 10 + Math.sign(value) * EPSILON) / 10 : Math.trunc(value + Math.sign(value) * EPSILON))

/** 두 큰 숫자의 차이. 보이는 자리까지 버린 뒤 빼서 카드에 보이는 두 글의 차이와 같다. 한쪽이 없거나 단위가 다르면 null */
function gapOf(now: Num | null, was: Num | null, item: BoardItem): Delta {
  if (now === null || was === null || now.unit !== was.unit) return null
  const better = item.lowerIsBetter ? 'down' : 'up'
  const rate = now.unit === '%'
  const digits = rate ? 1 : now.digits
  const shown = cut(now.value, digits)
  const abs = Math.round((shown - cut(was.value, digits)) * 10) / 10
  if (rate) return { abs, pct: null, unit: now.unit, rate, better, now: shown }
  const pct = compare(now.value, was.value)?.rate ?? null
  // 만원 글은 소수를 버려(fmtMan) 14.2만원과 13.7만원의 차이가 '0'이 된다 → 원으로 쓴다
  if (now.unit === '만원' && digits === 1) return { abs: Math.round(abs * WON_PER_MAN), pct, unit: '원', rate, better }
  return { abs, pct, unit: now.unit, rate, better }
}

/** 위 네 칸 · 접힌 묶음 줄의 값(SummaryRow pickValue와 같은 모양) */
export type PairValue = { num: Num | null; phrase: string | null; delta: Delta }

/** 위 칸 · 접힌 줄도 카드와 같은 ▲▼(AC-12608.5): 있으면 그대로, 없으면 두 숫자의 차이. 쉰 날이면 부르는 쪽이 was를 null로 준다 */
export function pairValue(now: PairValue | null, was: PairValue | null, item: BoardItem): PairValue | null {
  return now === null || now.delta !== null ? now : { ...now, delta: gapOf(now.num, was?.num ?? null, item) }
}

// ── 글 ──────────────────────────────────────────────────

/** 글에 그 이름이 있나. 다른 날짜의 끝에 걸린 것('12/6 (일)' 속의 '2/6 (일)')은 아니다 */
function says(text: string | null, name: string): boolean {
  if (text === null) return false
  for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + 1)) if (i === 0 || !/[\d/]/.test(text[i - 1]!)) return true
  return false
}

/** 꼬리 글에서 ' · '로 나눈 조각 가운데 drop인 것을 뺀다(줄마다). 다 빠진 줄은 없앤다 */
const without = (text: string | null, drop: (part: string) => boolean): string[] =>
  (text ?? '')
    .split('\n')
    .map((line) => line.split(' · ').filter((part) => !drop(part)).join(' · '))
    .filter((line) => line !== '')

/** 보는 쪽 카드가 이미 그쪽 값을 말하고 있나 — 저장본 합계의 비교 칸은 그쪽 자료가 없어도 있을 수 있다(AC-12606.4) */
function toldBy(id: ItemId, now: Ok, name: string): boolean {
  if (now.delta !== null || says(now.phrase, name) || says(now.compare, name)) return true
  if (!SELF_TOLD.has(id)) return false
  if (now.viz?.kind === 'custom' && id === 'c102') return says(JSON.stringify(now.viz.data), name)
  const column = now.table.head.findIndex((head) => says(head, name))
  return column >= 0 && now.table.rows.some((row) => ![null, undefined, '', NONE].includes(row[column] as string | null | undefined))
}

/** 비교할 쪽 값이 없는 까닭 한 줄(requirements.md 화면 글자 표). 읽는 중이면 없다 */
function reasonOf({ lack, name }: BoardBase, was: CardModel | null): string | null {
  const about = `${name}${josa(name, '은')}`
  switch (lack) {
    case 'reading':
      return null
    case 'closed':
      return CLOSED
    case 'load':
      return `${about} 불러오면 비교해요`
    case 'away':
      return `${about} 비트 컴퓨터에서만 비교할 수 있어요`
    case 'merge':
      return `${about} 엑셀을 더 합치면 비교해요`
    case 'far':
      return `${about} 날마다 저장된 숫자만 비교해요`
    case null: {
      if (was === null) return NO_COMPARE // 두 쪽 매출이 다 저장되지 않음(salesGap)
      const why = was?.kind === 'empty' ? was.note.text || was.note.title : ''
      return why === '' ? null : `${name}: ${why}`
    }
  }
}

const visitLine = (name: string, model: Ok) => `${name}: ${model.compare?.startsWith(VISIT_PARTS) ? model.compare : model.phrase}`

// ── 짝짓기 ────────────────────────────────────────────────

const textOf = (num: Num): string => {
  const { text, unit } = numParts(num)
  return `${text}${unit}`
}
const emptyCard = (text: string): CardModel => ({ kind: 'empty', note: { title: '', text } })
const noDelta = (viz: Viz | null): Viz | null => (viz?.kind === 'stat4' ? { ...viz, cells: viz.cells.map((cell) => ({ ...cell, delta: null })) } : viz)

/**
 * 카드 하나 짝짓기. was = 비교할 쪽 모델(자료가 없거나 견줄 수 없는 매출이면 null). 보는 쪽이 ok가 아니면 그대로다.
 * 그쪽 모델이 ok면 base.lack이 있어도 보통처럼 짝짓는다(날마다 저장된 숫자만으로 되는 카드). 쉰 날만 값이 0으로 나와도 견주지 않는다
 */
export function pairCard(item: BoardItem, now: CardModel, was: CardModel | null, data: BoardData): CardModel {
  // 한 해는 날 칸(7일씩 · 요일)으로 두 해를 묶지 않는다 — 카드 제 그림(달 칸) 그대로(stats-restore AC-17704.4)
  const span: Span | undefined = data.period.span === 'year' ? undefined : data.period.span
  const monthOnly = span === 'day' || span === 'week' ? MONTH_ONLY[item.id] : undefined
  if (monthOnly !== undefined) return emptyCard(monthOnly)
  const { base } = data
  if (base === undefined || now.kind !== 'ok' || (now.num === null && now.phrase === ONE_DOCTOR)) return now
  const { name, nowName } = base
  const closed = base.lack === 'closed'
  if (closed && item.id === CHANGES) return emptyCard(CLOSED)
  const other = !closed && was?.kind === 'ok' ? was : null
  const delta = closed ? null : (now.delta ?? gapOf(now.num, other?.num ?? null, item))

  // 비교할 쪽 큰 숫자: 그쪽 카드의 값, 없으면 지금 ▲▼에서 되짚은 값
  const back = (num: Num): Num | null => (delta !== null && delta.unit === num.unit ? { ...num, value: num.value - delta.abs } : null)
  const wasNum = now.num === null ? null : other?.num?.unit === now.num.unit ? other.num : back(now.num)

  const twoBars = item.size === 'S' && now.num !== null && (now.viz === null || now.viz.kind === 'spark')
  const viz: Viz | null = twoBars
    ? {
        kind: 'pair',
        rows: [
          { name, value: wasNum?.value ?? null, text: wasNum === null ? NONE : textOf(wasNum) },
          { name: nowName, value: now.num!.value, text: textOf(now.num!) },
        ],
      }
    : pairViz(item.id, closed ? noDelta(now.viz) : now.viz, other?.viz ?? null, {
        span,
        name,
        nowName,
        now: data.period.range,
        was: base.data?.period.range ?? data.period.prev,
        total: wasNum?.value ?? null,
        // 한 달 보기에서 고른 그래프 칸(stats-restore AC-17704.6): 매출 추이 막대를 다시 7일씩 묶지 않는다
        ...(data.period.grain === undefined ? {} : { grain: data.period.grain }),
      })

  let lines = without(now.compare, (part) => (closed ? says(part, name) : twoBars && part.startsWith(`${name} `)))
  if (item.id === VISITS) lines = [...(other === null ? [] : [visitLine(name, other)]), visitLine(nowName, now)]
  else if (now.num === null && other !== null && other.phrase !== null && !NO_PHRASE.has(item.id) && !lines.some((line) => line.startsWith(`${name}엔 `))) {
    lines.push(`${name}: ${other.phrase}`)
  }
  if (other === null && !NO_BASE.has(item.id) && (closed || !toldBy(item.id, now, name))) lines.push(reasonOf(base, was) ?? '')
  const compareText = lines.filter((line, i) => line !== '' && lines.indexOf(line) === i).join('\n')
  return { ...now, delta, viz, alt: twoBars ? null : closed ? noDelta(now.alt) : now.alt, compare: compareText === '' ? null : compareText }
}
