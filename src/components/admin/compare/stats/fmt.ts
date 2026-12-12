import { MINUS, NONE, fmtMan, fmtNumber } from '@/components/stats/board/format'

// 의원 비교 숫자 글 꼴(spec compare-all design.md §7 끝). 통계 탭 format.ts의 버림을 그대로 쓴다(반올림 없음, 빼기는 U+2212).
// 값은 이미 그 단위다 — 만 원 꼴(man · manOne · manSigned)은 원이 아니라 만 원 값(카드 모델 Num '만원'과 같음), 비율은 12.3 = 12.3%

type Fmt = (value: number) => string

const unit = (digits: 0 | 1, name: string): Fmt => (value) => (Number.isFinite(value) ? `${fmtNumber(value, digits)}${name}` : NONE)

/** '1억 2,345만 원' · '3,456만 원', 딱 억이면 '1억 원' */
const man: Fmt = (value) => {
  if (!Number.isFinite(value)) return NONE
  const text = fmtMan(value)
  return `${text}${text.endsWith('억') ? '' : '만'} 원`
}

/** 늘면 +, 줄면 −. 버려서 0이면 부호가 없다 */
const signed = (fmt: Fmt): Fmt => (value) => {
  const text = fmt(Math.abs(value))
  if (text === NONE || !/[1-9]/.test(text)) return text
  return `${value > 0 ? '+' : MINUS}${text}`
}

const pct = unit(1, '%')

export const FMT = {
  /** 만 원 */
  man,
  /** 원 */
  won: unit(0, '원'),
  pct,
  people: unit(0, '명'),
  count: unit(0, '건'),
  minutes: unit(0, '분'),
  kinds: unit(0, '가지'),
  days: unit(0, '일'),
  /** n.n만 원(c6 · c27) */
  manOne: unit(1, '만 원'),
  /** n.n건(c76 · 하루 평균 글) */
  countOne: unit(1, '건'),
  /** n.n일(c41 작은 글) */
  daysOne: unit(1, '일'),
  /** ±만 원(c7) */
  manSigned: signed(man),
  /** ±%(c77 · c71 · 글 카드의 변화) */
  pctSigned: signed(pct),
} as const satisfies Readonly<Record<string, Fmt>>
