'use client'

import { useId, useState, type CSSProperties, type ReactNode } from 'react'
import { truncatedOne } from '@/components/charts/format'
import type { ItemSize, NumUnit, Viz } from '@/types/statsBoard'
import { MINUS, NONE, autoDigits, fmtMan, fmtNumber, fmtValue } from '../format'
import { TERM_CLASS, termTip } from '../glossary'
import { useChartWidth, WIDTH, type ChartWidth } from './chartWidth'
import { evenLabels, labelWidth, NARROW_LABEL, roomyLabels, roomyValues, scaled, type VizScale } from './scale'

// SVG 그림 여섯(stats-board TASK-6, 시안 index.html spark · vbars · linechart · stackbars · waterfall · donut): 작은 선 · 막대 · 여러 줄 선 · 쌓은 막대 · 매출 증감 원인(가운데 줄 가로 막대, TASK-25) · 도넛.
// 폭은 카드 크기(작은 285 · 중간 456 · 큰 960, viewBox — 폰 · 태블릿에서는 카드 폭에 맞춰 다시 짬, chartWidth.ts), 높이는 작은 48px · 중간 220px 안(AC-10004.1). 색은 토큰 클래스 + currentColor(16진수 색 없음).
// 끝나지 않는 수 · null은 그리지 않는다(AC-10004.7). 집계 중 마지막 막대는 같은 그림 안 빗금 무늬 + 흐리게(AC-10003.4).
// 움직임 자리 클래스: 막대 .gb · 선 .gl(pathLength 1) · 칸 · 점 · 값 글 .gf, 차례는 style --i(움직임 CSS는 TASK-20, 받은 파일에서만)
// 앱 화면 선 긋기(ui-glow AC-17109.1): 여러 줄 선의 실선 .gl에만 data-draw(globals.css ui-draw, 움직임 줄이기면 없음). 덜 끝난 구간 점선(data-partial)과
// 늘려 맞춘 작은 선(vectorEffect non-scaling-stroke — 크롬이 대시를 화면 길이로 셈하지 않아 긋는 동안 토막 나 보임)에는 달지 않는다. 받은 파일에서는 카드가 보일 때 .gl 전환이 같은 값을 이겨 지금처럼 긋는다
// 마우스를 대면 숫자(REQ-10031, design.md §16): 막대 · 쌓은 막대(x마다) · 도넛 조각에 <title>, 여러 줄 선은 x마다 보이지 않는 세로 칸 + <title>.
// 글은 그림 자료에 있는 이름 · 값만, 숫자는 화면 글과 같은 단위 · 모양. 범례 이름이 낱말 목록에 있으면 점선 밑줄 + 뜻(title)
// 선택 칸 scale(의원 비교의 같은 눈금, compare-all REQ-12514): 있으면 자기 자료의 가장 큰 값(선은 작은 값도) 대신 쓴다. 통계 탭은 주지 않는다
// 막대 · 쌓은 막대의 선택 칸 prev(비교할 쪽, stats-compare REQ-12609): 있으면 칸마다 회색 막대를 나란히 세운다(PairColumns). 없으면 지금 그림 그대로다
// 시안 B 그래프(ui-mockb AC-17205.4, 시안 plot()): 한 줄 선은 3.3 굵기 그라데이션 선(data-line-grad 빛) + 면 그라데이션 채움(data-fill) + 흰 빛(data-trace, 투명),
// 가로 눈금 점선 · 마지막 x 글자 강조, 마우스를 댄 x(없으면 마지막 점)에 세로 점선 + 강조 점, 마우스를 대면 말풍선(data-tip). 여러 줄은 줄 색 그대로(2.2) + 같은 점선 · 말풍선.
// 세로 막대(.gb)는 data-grow(바닥에서 솟음, fill-box), 가로 막대(.gw)는 data-stretch — 차례는 지금 --i. 받은 파일은 .gb · .gw · .gl 전환을 그대로 쓴다

type Bars = Extract<Viz, { kind: 'bars' }>
type Spark = Extract<Viz, { kind: 'spark' }>
type Lines = Extract<Viz, { kind: 'lines' }>
type Stack = Extract<Viz, { kind: 'stack' }>
type Waterfall = Extract<Viz, { kind: 'waterfall' }>
type Donut = Extract<Viz, { kind: 'donut' }>
type ChartProps<V> = { viz: V; size: ItemSize; scale?: VizScale | null; narrow?: boolean }

const BAR_H: Readonly<Record<ItemSize, number>> = { S: 48, M: 188, L: 200 }
const LINE_H: Readonly<Record<ItemSize, number>> = { S: 48, M: 160, L: 200 }

/** 여러 줄 · 쌓은 칸 · 원 그래프의 색 차례(글자색 = SVG currentColor, 바탕 = 범례 네모). 원장님 색 12가지(REQ-10048 AC-10048.2, design.md §32 '색') —
 *  그림에 보이는 차례대로 붙고(원장님마다 고정하지 않음, §28) 열세 번째부터 1번 색이 다시 돈다. Tailwind가 클래스를 만들도록 글자 그대로 둔다 */
export const SERIES = [
  { text: 'text-st-doc-1', bg: 'bg-st-doc-1' },
  { text: 'text-st-doc-2', bg: 'bg-st-doc-2' },
  { text: 'text-st-doc-3', bg: 'bg-st-doc-3' },
  { text: 'text-st-doc-4', bg: 'bg-st-doc-4' },
  { text: 'text-st-doc-5', bg: 'bg-st-doc-5' },
  { text: 'text-st-doc-6', bg: 'bg-st-doc-6' },
  { text: 'text-st-doc-7', bg: 'bg-st-doc-7' },
  { text: 'text-st-doc-8', bg: 'bg-st-doc-8' },
  { text: 'text-st-doc-9', bg: 'bg-st-doc-9' },
  { text: 'text-st-doc-10', bg: 'bg-st-doc-10' },
  { text: 'text-st-doc-11', bg: 'bg-st-doc-11' },
  { text: 'text-st-doc-12', bg: 'bg-st-doc-12' },
] as const
export const seriesAt = (i: number) => SERIES[i % SERIES.length]!

// 막대 색 이름(모델 bars.color) → 글자색 클래스. 통계 색은 'st-' 없이(f90 · ret · ref · ref-2 · h3 · h4 · up, 'st-f90'처럼 붙여도 읽는다). 모르는 이름은 accent
const BAR_COLOR: Readonly<Record<string, string>> = {
  accent: 'text-accent',
  'accent-strong': 'text-accent-strong',
  positive: 'text-positive',
  negative: 'text-negative',
  warning: 'text-warning',
  f90: 'text-st-f90',
  ret: 'text-st-ret',
  ref: 'text-st-ref',
  'ref-2': 'text-st-ref-2',
  h3: 'text-st-h3',
  h4: 'text-st-h4',
  up: 'text-st-up',
  'cat-1': 'text-cat-1',
  'cat-2': 'text-cat-2',
  'cat-3': 'text-cat-3',
  'cat-4': 'text-cat-4',
  'cat-5': 'text-cat-5',
  'chart-1': 'text-chart-1',
  'chart-2': 'text-chart-2',
  'chart-3': 'text-chart-3',
  'chart-4': 'text-chart-4',
  'chart-5': 'text-chart-5',
}
const barColor = (color: string | undefined) => {
  const name = color?.replace(/^st-/, '')
  return name !== undefined && Object.hasOwn(BAR_COLOR, name) ? BAR_COLOR[name]! : 'text-accent'
}

const fin = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
const px = (v: number) => v.toFixed(1)
const order = (i: number) => ({ '--i': i }) as CSSProperties
const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

/** 막대 · 축 값 글: 비율은 '%'까지, 만 원은 억 · 만, 나머지는 숫자만 */
export function shortValue(v: number, unit: NumUnit): string {
  if (unit === '%') return `${fmtNumber(v, 1)}%`
  if (unit === '만원') return fmtMan(v)
  return fmtNumber(v, autoDigits(v, unit))
}

/** 아래 이름표를 몇 칸마다 쓸지(글자가 겹치지 않게) */
const labelStep = (n: number, span: number) => Math.max(1, Math.ceil(n / Math.max(1, Math.floor(span / 36))))

/** 그림 안 이름표 · 숫자 글자 크기 */
const LABEL_FONT = 11
/** 겹치는 이름표를 뺄 때 볼 글자 크기: 좁은 카드(의원 비교)는 크게 쓴 글자, 카드 폭에 맞춘 그림(폰 · 태블릿)은 보통 글자. 없으면 칸 수로만 고른다 */
const roomFont = (narrow: boolean, fitted: boolean) => (narrow ? NARROW_LABEL : fitted ? LABEL_FONT : null)

/**
 * 아래 이름표를 쓸 차례 번호. 보통은 step칸마다 + 맨 끝, 글자 크기(font)를 주면 겹치는 것을 뺀다(카드 폭에 맞춘 그림은 같은 간격으로).
 * edged = 맨 앞은 왼쪽 · 맨 끝은 오른쪽 맞춤(선 그림)
 */
function labelsShown(labels: readonly string[], n: number, step: number, font: number | null, center: (i: number) => number, edged = false): (i: number) => boolean {
  const has = (i: number) => (labels[i] ?? '') !== ''
  if (font === null) return (i) => has(i) && (i % step === 0 || i === n - 1)
  const keep = (font === LABEL_FONT ? evenLabels : roomyLabels)(
    Array.from({ length: n }, (_, i) => {
      if (!has(i)) return null
      const w = labelWidth(labels[i]!) * (font / NARROW_LABEL)
      const left = center(i) - (edged && n > 1 && i === 0 ? 0 : edged && n > 1 && i === n - 1 ? w : w / 2)
      return [left, left + w] as const
    }),
  )
  return (i) => keep.has(i)
}
/** 좁은 카드의 이름표 칸. 부르는 쪽이 그림 글자를 한꺼번에 키워도(클래스) 이 크기가 이긴다 */
const narrowLabel = (narrow: boolean) => (narrow ? { 'data-part': 'xlabel', style: { fontSize: NARROW_LABEL } } : {})

function Svg({ w, h, none, box, children }: { w: number; h: number; none?: boolean; box?: ChartWidth['ref']; children: ReactNode }) {
  return (
    <svg
      ref={box}
      viewBox={`0 0 ${w} ${h}`}
      width="100%"
      height={h}
      preserveAspectRatio={none ? 'none' : 'xMidYMid meet'}
      aria-hidden="true"
      className="block overflow-visible"
    >
      {children}
    </svg>
  )
}

/** 비교할 쪽(회색) 범례 네모 */
export const PREV_BG = 'bg-chart-prev'

/** 범례(여러 줄 선 · 쌓은 막대): 색 네모 + 이름. lead = 종류 앞에 더하는 칸(비교할 쪽 회색 등) */
export function Legend({ names, lead = [] }: { names: readonly string[]; lead?: readonly { name: string; bg: string }[] }) {
  return (
    <div className="mb-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-caption text-st-muted">
      {[...lead, ...names.map((name, i) => ({ name, bg: seriesAt(i).bg }))].map(({ name, bg }, i) => {
        const tip = termTip(name)
        return (
          <span key={`${i}:${name}`} className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className={`inline-block size-2.5 ${bg}`} />
            {tip === null ? (
              name
            ) : (
              <span title={tip} className={TERM_CLASS}>
                {name}
              </span>
            )}
          </span>
        )
      })}
    </div>
  )
}

// 빗금 무늬(집계 중 칸): 옅은 파랑 바탕 + 진한 파랑 줄, 45° 돌림
function Hatch({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="currentColor" className="text-st-h1" />
        <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeWidth="2.6" className="text-st-h3" />
      </pattern>
    </defs>
  )
}
const useHatchId = () => `sbhatch${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
const useGradId = () => `plot${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

// 시안 B 선 · 면 그라데이션(시안 plot() defs): 선 = accent → accent(.42) → tail, 면 = 위 accent .29 → tail .11(.72) → 아래 tail .02.
// 선(line, 선을 그리는 그림만 줌)은 그림 좌표(userSpaceOnUse)로 그 선의 첫 점 → 끝 점 x에 건다 — 기본 objectBoundingBox는 평평한 선(높이 0 상자)에
// 칠하지 않아(SVG 규격) 추이 선이 사라진다. 자리는 선 상자의 가로 범위와 같아 지금 모양 그대로다. 면은 높이가 늘 있어(선 → 바닥) 상자 그대로 둔다
function PlotGradients({ id, line }: { id: string; line?: { x1: number; x2: number } }) {
  return (
    <defs>
      {line ? (
        <linearGradient id={`${id}-stroke`} gradientUnits="userSpaceOnUse" x1={px(line.x1)} y1="0" x2={px(line.x2)} y2="0">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="0.42" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--tail)" />
        </linearGradient>
      ) : null}
      <linearGradient id={`${id}-fade`} x2="0" y2="1">
        <stop offset="0" stopColor="var(--accent)" stopOpacity="0.29" />
        <stop offset="0.72" stopColor="var(--tail)" stopOpacity="0.11" />
        <stop offset="1" stopColor="var(--tail)" stopOpacity="0.02" />
      </linearGradient>
    </defs>
  )
}

// 세로 막대 솟기(data-grow): 제 칸 바닥에서(transform-box fill-box)
const GROW = '[transform-box:fill-box]'

// ── 작은 선 ─────────────────────────────────────────────

export function SparkChart({ viz, size, scale }: ChartProps<Spark>) {
  const grad = useGradId()
  const W = WIDTH[size]
  const H = 48
  const n = viz.values.length
  const pts = viz.values.flatMap((v, i) => (fin(v) ? [{ i, v }] : []))
  if (pts.length === 0) return null
  const mx = scaled(scale?.max, Math.max(...pts.map((p) => p.v)))
  const mn = scaled(scale?.min, Math.min(...pts.map((p) => p.v)))
  const X = (i: number) => 2 + ((W - 8) * (n <= 1 ? 0.5 : i / (n - 1)))
  const Y = (v: number) => 4 + (H - 10) * (1 - (v - mn) / (mx - mn || 1))
  const xy = pts.map((p) => [X(p.i), Y(p.v)] as const)
  const last = pts[pts.length - 1]!
  const partial = viz.partialLast && last.i === n - 1 && xy.length > 1
  const solid = partial ? xy.slice(0, -1) : xy
  const d = `M${solid.map(([x, y]) => `${px(x)},${px(y)}`).join('L')}`
  const first = solid[0]!
  const end = solid[solid.length - 1]!
  const area = `${d}L${px(end[0])},${H}L${px(first[0])},${H}Z`
  const tail = xy[xy.length - 1]!
  return (
    <Svg w={W} h={H} none>
      <PlotGradients id={grad} />
      <g className="text-accent">
        <path className="gf" data-fill="" d={area} fill={`url(#${grad}-fade)`} />
        <path className="gf" d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {partial ? (
          <path
            data-partial="true"
            d={`M${px(end[0])},${px(end[1])}L${px(tail[0])},${px(tail[1])}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {xy.length === 1 ? <circle className="gf" cx={px(first[0])} cy={px(first[1])} r="2.5" fill="currentColor" /> : null}
      </g>
    </Svg>
  )
}

// ── 비교할 쪽과 나란히 선 막대(stats-compare REQ-12609, 시안 stats-compare의 bars) ─────────
// 칸 가운데를 사이로 왼쪽 회색(비교할 쪽) · 오른쪽 보는 쪽(막대 하나 또는 쌓은 막대). 눈금은 두 쪽을 함께 본다.
// 한쪽 값이 없으면(null) 그 막대만 없고 자리는 둔다. 작은 카드는 그림 자리가 48px이라 보이는 범례 · 글 없이 막대만이다.
// svg는 꾸밈이라, 칸마다 마우스 글(<title>)과 같은 말을 화면 읽기 글(sr-only 목록)로도 준다(AC-12609.6)

const PAIR_GAP = 3
const PAIR_FONT = 11
const PAIR_LINE = 13
/** 글 너비 어림(글자 크기 font). 이름표 어림(labelWidth)은 '%'를 쉼표만큼 좁게 보므로 비율 글은 그만큼 더한다 */
export const textWidth = (text: string, font: number) => (labelWidth(text) / NARROW_LABEL + (text.endsWith('%') ? 0.5 : 0)) * font

type PairColumn = {
  label: string
  prev: number | null
  /** 보는 쪽 합계(없으면 null)와 바닥부터 쌓을 조각 */
  now: number | null
  parts: readonly { value: number; tone: string }[]
  /** 마우스 글 · 화면 읽기 글의 줄 */
  lines: readonly string[]
}

/** 글 줄: 칸 이름 · 비교할 쪽 · 보는 쪽. 칸 이름이 없으면(하루끼리 한 쌍) 다른 그림처럼 '{이름} · {값}'으로 시작한다 */
const pairLines = (label: string, sides: readonly (readonly [name: string, said: string])[]) =>
  label === '' ? sides.map((side) => side.join(' · ')) : [label, ...sides.map((side) => side.join(' '))]

/** 값 글 자리: own = 저마다 제 막대 위, rows = 두 막대 위 두 줄(위 비교할 쪽 · 아래 보는 쪽), none = 안 씀(칸이 14개를 넘거나 글이 칸보다 김) */
function pairTextPlace(texts: readonly string[], n: number, cw: number): 'own' | 'rows' | 'none' {
  if (n > 14) return 'none'
  const widest = Math.max(0, ...texts.map((text) => textWidth(text, PAIR_FONT)))
  return widest <= cw / 2 ? 'own' : widest <= cw ? 'rows' : 'none'
}

function PairColumns({
  cols,
  lead,
  names,
  text,
  partialLast,
  size,
  scale,
  narrow = false,
}: Omit<ChartProps<Bars>, 'viz'> & { cols: readonly PairColumn[]; lead: readonly { name: string; bg: string }[]; names: readonly string[]; text: (v: number) => string; partialLast: boolean }) {
  const hatch = useHatchId()
  const { width: W, fitted, ref } = useChartWidth(size, narrow)
  const n = cols.length
  const H = BAR_H[size]
  const small = size === 'S'
  const pl = small ? 0 : 6
  const cw = (W - pl * 2) / n
  const place = small ? 'none' : pairTextPlace(cols.flatMap((col) => [col.prev, col.now].filter(fin).map(text)), n, cw)
  const pt = small ? 2 : place === 'rows' ? 28 : place === 'own' ? 20 : 8
  const pb = small ? 0 : 22
  const base = H - pb
  const max = scaled(scale?.max, Math.max(0, ...cols.flatMap((col) => [col.prev, col.now]).filter(fin))) * 1.06 || 1
  const heightOf = (v: number) => ((base - pt) * Math.max(0, v)) / max
  const gap = Math.min(PAIR_GAP, cw * 0.1)
  const bw = Math.max(3, Math.min(cw * 0.34, 34))
  const middle = (i: number) => pl + cw * (i + 0.5)
  const shows = labelsShown(cols.map((col) => col.label), n, labelStep(n, W - pl * 2), roomFont(narrow, fitted), middle)
  // 글이 칸 가운데에서 떨어지는 거리. 제 막대 위 글은 가운데를 넘지 않는다(옆의 더 높은 막대를 덮지 않게). 두 줄 쓰기는 가운데이고, 한쪽만 있으면 그 막대 위(칸 안에서)
  const away = (shown: string, alone: boolean) => {
    const half = textWidth(shown, PAIR_FONT) / 2
    if (place === 'own') return Math.max((gap + bw) / 2, half + 1)
    return alone ? Math.max(0, Math.min((gap + bw) / 2, cw / 2 - half)) : 0
  }
  return (
    <div>
      {small ? null : <Legend names={names} lead={lead} />}
      <Svg w={W} h={H} box={ref}>
        {partialLast ? <Hatch id={hatch} /> : null}
        {small ? null : <line x1={pl} x2={W - pl} y1={base + 0.5} y2={base + 0.5} stroke="currentColor" className="text-st-line-2" />}
        {cols.map((col, i) => {
          const mid = middle(i)
          const prevH = fin(col.prev) ? Math.max(1, heightOf(col.prev)) : 0
          const nowH = fin(col.now) ? Math.max(1, heightOf(col.now)) : 0
          const single = col.parts.length === 1
          const partial = partialLast && i === n - 1
          const prevText = place !== 'none' && fin(col.prev) ? text(col.prev) : null
          const nowText = place !== 'none' && fin(col.now) ? text(col.now) : null
          const top = base - Math.max(prevH, nowH) - 5
          let y0 = base
          return (
            <g key={i}>
              <title>{col.lines.join('\n')}</title>
              {prevH > 0 ? (
                <rect data-grow="" className={`gb text-chart-prev ${GROW}`} style={order(i)} x={px(mid - gap / 2 - bw)} y={px(base - prevH)} width={px(bw)} height={px(prevH)} rx="2" fill="currentColor" />
              ) : null}
              {nowH > 0
                ? col.parts.map((part, k) => {
                    const h = single ? nowH : heightOf(part.value)
                    if (h <= 0) return null
                    y0 -= h
                    return (
                      <rect
                        key={k}
                        data-grow=""
                        className={cx('gb', part.tone, GROW)}
                        style={order(i)}
                        x={px(mid + gap / 2)}
                        y={px(y0)}
                        width={px(bw)}
                        height={px(h)}
                        rx={single ? 2 : undefined}
                        fill={partial ? `url(#${hatch})` : 'currentColor'}
                        stroke={partial ? 'currentColor' : undefined}
                        strokeDasharray={partial ? '3 2' : undefined}
                        opacity={partial ? '0.7' : undefined}
                        data-partial={partial ? 'true' : undefined}
                      />
                    )
                  })
                : null}
              {prevText !== null ? (
                <text
                  className="gf text-st-muted"
                  style={order(i)}
                  x={px(mid - away(prevText, nowText === null))}
                  y={px(place === 'own' ? base - prevH - 5 : nowText === null ? top : top - PAIR_LINE)}
                  textAnchor="middle"
                  fontSize={PAIR_FONT}
                  fill="currentColor"
                >
                  {prevText}
                </text>
              ) : null}
              {nowText !== null ? (
                <text
                  className="gf font-semibold text-st-ink"
                  style={order(i)}
                  x={px(mid + away(nowText, prevText === null))}
                  y={px(place === 'own' ? base - nowH - 5 : top)}
                  textAnchor="middle"
                  fontSize={PAIR_FONT}
                  fill="currentColor"
                >
                  {nowText}
                </text>
              ) : null}
              {!small && shows(i) ? (
                <text x={px(mid)} y={H - 6} textAnchor="middle" fontSize="11" fill="currentColor" className="text-st-muted" {...narrowLabel(narrow)}>
                  {col.label}
                </text>
              ) : null}
            </g>
          )
        })}
      </Svg>
      <ul className="sr-only">
        {cols.map((col, i) => (
          <li key={i}>{col.lines.join(' · ')}</li>
        ))}
      </ul>
    </div>
  )
}

/** 막대 + 비교할 쪽. 이름이 한쪽에만 있어도(다른 쪽 null) 칸은 그대로 있다 */
function PairBarsChart({ viz, prev, ...rest }: ChartProps<Bars> & { prev: NonNullable<Bars['prev']> }) {
  const n = Math.max(viz.labels.length, viz.values.length, prev.values.length)
  if (n === 0) return null
  const tone = barColor(viz.color)
  const said = (v: number | null) => (v === null ? NONE : fmtValue(v, viz.unit))
  const cols = Array.from({ length: n }, (_, i): PairColumn => {
    const label = viz.labels[i] ?? ''
    const [was = null, now = null] = [prev.values[i], viz.values[i]].map((v) => (fin(v) ? v : null))
    return { label, prev: was, now, parts: [{ value: now ?? 0, tone }], lines: pairLines(label, [[prev.name, said(was)], [prev.nowName, said(now)]]) }
  })
  const lead = [
    { name: prev.name, bg: PREV_BG },
    { name: prev.nowName, bg: `${tone} bg-current` },
  ]
  return <PairColumns cols={cols} lead={lead} names={[]} text={(v) => shortValue(v, viz.unit)} partialLast={viz.partialLast} {...rest} />
}

/** 쌓은 막대 + 비교할 쪽 합계(회색 하나) */
function PairStackChart({ viz, prev, ...rest }: ChartProps<Stack> & { prev: NonNullable<Stack['prev']> }) {
  const cols = viz.labels.map((label, i): PairColumn => {
    const was = prev.values[i]
    const parts = viz.series.map((s, k) => ({ value: fin(s.values[i]) ? Math.max(0, s.values[i]!) : 0, tone: seriesAt(k).text }))
    const now = parts.reduce((sum, part) => sum + part.value, 0)
    return {
      label,
      prev: fin(was) ? was : null,
      now,
      parts,
      lines: [...pairLines(label, [[prev.name, fin(was) ? fmtNumber(was) : NONE]]), `합계 ${fmtNumber(now)}`, viz.series.map((s, k) => `${s.name} ${fmtNumber(parts[k]!.value)}`).join(' · ')],
    }
  })
  return <PairColumns cols={cols} lead={[{ name: prev.name, bg: PREV_BG }]} names={viz.series.map((s) => s.name)} text={(v) => fmtNumber(v)} partialLast={false} {...rest} />
}

// ── 막대 ────────────────────────────────────────────────

/** 막대 위 숫자가 막대 끝에서 떠 있는 높이 */
const LABEL_LIFT = 6

export function BarsChart({ viz, size, scale, narrow = false }: ChartProps<Bars>) {
  const hatch = useHatchId()
  const { width: W, fitted, ref } = useChartWidth(size, narrow)
  if (viz.prev !== undefined) return <PairBarsChart viz={viz} prev={viz.prev} size={size} scale={scale} narrow={narrow} />
  const n = Math.max(viz.values.length, viz.labels.length)
  if (n === 0) return null
  const H = BAR_H[size]
  const small = size === 'S'
  const top = !small && n <= 14
  const pl = small ? 0 : 6
  const pr = pl
  const pt = small ? 2 : top ? 20 : 8
  const pb = small ? 0 : 22
  const values = Array.from({ length: n }, (_, i) => viz.values[i])
  const max = scaled(scale?.max, Math.max(0, ...values.filter(fin))) * 1.06 || 1
  const cw = (W - pl - pr) / n
  const bw = Math.max(3, Math.min(cw * 0.62, 46))
  const shows = labelsShown(viz.labels, n, labelStep(n, W - pl - pr), roomFont(narrow, fitted), (i) => pl + cw * (i + 0.5))
  // 카드 폭에 맞춘 그림은 막대 위 숫자도 겹치지 않는 것만 쓴다(큰 값 먼저). 옆의 더 높은 막대에 덮일 숫자는 뺀다
  const tall = (v: number) => Math.max(1, ((H - pt - pb) * Math.max(0, v)) / max)
  const covered = (v: number, i: number, wide: number) => values.some((other, k) => k !== i && fin(other) && tall(other) > tall(v) + LABEL_LIFT && cw * Math.abs(k - i) < (wide + bw) / 2)
  const said = fitted
    ? roomyValues(
        values.map((v, i) => {
          if (!fin(v)) return null
          const wide = textWidth(shortValue(v, viz.unit), LABEL_FONT)
          return covered(v, i, wide) ? null : { v, at: pl + cw * (i + 0.5), wide }
        }),
      )
    : null
  const color = barColor(viz.color)
  return (
    <Svg w={W} h={H} box={ref}>
      {viz.partialLast ? <Hatch id={hatch} /> : null}
      {small ? null : <line x1={pl} x2={W - pr} y1={H - pb + 0.5} y2={H - pb + 0.5} stroke="currentColor" className="text-st-line-2" />}
      {values.map((v, i) => {
        const x = pl + cw * i + (cw - bw) / 2
        const label = viz.labels[i] ?? ''
        const showLabel = !small && shows(i)
        if (!fin(v)) {
          return showLabel ? (
            <text key={i} x={px(x + bw / 2)} y={H - 6} textAnchor="middle" fontSize="11" fill="currentColor" className="text-st-muted" {...narrowLabel(narrow)}>
              {label}
            </text>
          ) : null
        }
        const h = tall(v)
        const y = H - pb - h
        const partial = viz.partialLast && i === n - 1
        return (
          <g key={i}>
            <rect
              data-grow=""
              className={cx('gb', color, GROW)}
              style={order(i)}
              x={px(x)}
              y={px(y)}
              width={px(bw)}
              height={px(h)}
              rx="2"
              fill={partial ? `url(#${hatch})` : 'currentColor'}
              stroke={partial ? 'currentColor' : undefined}
              strokeDasharray={partial ? '3 2' : undefined}
              opacity={partial ? '0.7' : undefined}
              data-partial={partial ? 'true' : undefined}
            >
              <title>{`${label} · ${fmtValue(v, viz.unit)}`}</title>
            </rect>
            {top && (said === null || said.has(i)) ? (
              <text className="gf text-st-ink-2" style={order(i)} x={px(x + bw / 2)} y={px(y - LABEL_LIFT)} textAnchor="middle" fontSize="11" fill="currentColor">
                {shortValue(v, viz.unit)}
              </text>
            ) : null}
            {showLabel ? (
              <text x={px(x + bw / 2)} y={H - 6} textAnchor="middle" fontSize="11" fill="currentColor" className="text-st-muted" {...narrowLabel(narrow)}>
                {label}
              </text>
            ) : null}
          </g>
        )
      })}
    </Svg>
  )
}

// ── 여러 줄 선 ──────────────────────────────────────────

// 말풍선 자리(시안 .chart-tip): 점 위 14px, 가장자리 21% 안쪽이면 점에서 오른쪽(앞) · 왼쪽(끝)으로 붙여 카드 밖으로 나가지 않는다
const TIP_W = 260
const TIP_H = 48
const TIP_EDGE = 16
type TipSide = 'start' | 'middle' | 'end'
const TIP_JUSTIFY: Readonly<Record<TipSide, string>> = { start: 'justify-start', middle: 'justify-center', end: 'justify-end' }

export function LinesChart({ viz, size, scale, narrow = false }: ChartProps<Lines>) {
  const grad = useGradId()
  const { width: W, fitted, ref } = useChartWidth(size, narrow)
  const [hover, setHover] = useState<number | null>(null)
  const n = Math.max(viz.labels.length, ...viz.series.map((s) => s.values.length), 0)
  const all = viz.series.flatMap((s) => s.values.filter(fin))
  if (n === 0 || all.length === 0) return null
  const H = LINE_H[size]
  const small = size === 'S'
  const one = viz.series.length === 1
  const pl = small ? 2 : 46
  const pr = small ? 2 : 12
  const pt = small ? 4 : 10
  const pb = small ? 4 : 22
  const lo = scaled(scale?.min, Math.min(...all))
  const hi = scaled(scale?.max, Math.max(...all))
  const pad = (hi - lo) * 0.18 || Math.abs(hi) * 0.1 || 1
  const mn = lo >= 0 ? Math.max(0, lo - pad) : lo - pad
  // 비율 그림은 가장 큰 값이 100 이하이면 위 끝도 100을 넘지 않는다(AC-10037.8)
  const mx = viz.unit === '%' && hi <= 100 ? Math.min(100, hi + pad) : hi + pad
  // 위 · 아래 끝 차이가 3보다 작으면 눈금은 소수 첫째 자리까지(0, 0, 0이 되지 않게, AC-10037.8)
  const tickText = (v: number) => (mx - mn < 3 && viz.unit !== '%' && viz.unit !== '만원' ? fmtNumber(v, 1) : shortValue(v, viz.unit))
  const X = (i: number) => pl + (W - pl - pr) * (n === 1 ? 0.5 : i / (n - 1))
  const Y = (v: number) => pt + (H - pt - pb) * (1 - (v - mn) / (mx - mn))
  const shows = labelsShown(viz.labels, n, labelStep(n, W - pl - pr), roomFont(narrow, fitted), X, true)
  // x마다 보이지 않는 세로 칸: 이웃 점 사이 가운데에서 나눠 그림 폭 · 높이를 빈틈 없이 덮는다(0.1 단위로 맞춰 이웃 칸과 붙는다)
  const edge = (k: number) => Number(px(k <= 0 ? 0 : k >= n ? W : (X(k - 1) + X(k)) / 2))
  const valueAt = (values: readonly (number | null)[], i: number) => {
    const v = values[i]
    return fin(v) ? fmtValue(v, viz.unit) : NONE
  }
  const tipAt = (i: number) => [viz.labels[i] ?? '', ...viz.series.map((s) => `${s.name} ${valueAt(s.values, i)}`)].join('\n')
  // 말풍선 글(시안 `{이름}　{값}`): 한 줄은 값만, 여러 줄은 줄 이름 + 값
  const tipLine = (i: number) =>
    `${viz.labels[i] ?? ''}　${one ? valueAt(viz.series[0]!.values, i) : viz.series.map((s) => `${s.name} ${valueAt(s.values, i)}`).join(' · ')}`
  // 강조할 x: 마우스를 댄 x, 없으면 값이 있는 마지막 x(시안: 마지막 점 표시는 처음부터 보임)
  const has = (i: number) => viz.series.some((s) => fin(s.values[i]))
  const lastAt = Array.from({ length: n }, (_, i) => i).filter(has).at(-1) ?? n - 1
  const focus = hover !== null && has(hover) ? hover : lastAt
  const focusDots = viz.series.flatMap((s, si) => {
    const v = s.values[focus]
    return fin(v) ? [{ si, y: Y(v) }] : []
  })
  const topY = Math.min(...focusDots.map((dot) => dot.y))
  const fx = X(focus)
  const side: TipSide = n > 1 && (fx - pl) / (W - pl - pr) < 0.21 ? 'start' : n > 1 && (fx - pl) / (W - pl - pr) > 0.79 ? 'end' : 'middle'
  // 카드 폭에 맞춘 그림(폰 · 태블릿)은 말풍선을 그림 안에 두고 글 줄을 바꾼다. 화면 밖으로 나간 글은 볼 길이 없다
  const tipW = fitted ? Math.min(TIP_W, W) : TIP_W
  const tipAtX = side === 'start' ? fx - TIP_EDGE : side === 'end' ? fx - tipW + TIP_EDGE : fx - tipW / 2
  const tipX = fitted ? Math.min(W - tipW, Math.max(0, tipAtX)) : tipAtX
  // 한 줄 선의 x 범위(선 그라데이션 자리): 값 있는 첫 점 → 끝 점
  const oneXs = one ? viz.series[0]!.values.flatMap((v, i) => (fin(v) ? [X(i)] : [])) : []
  return (
    <div onMouseLeave={() => setHover(null)}>
      {viz.series.length > 1 ? <Legend names={viz.series.map((s) => s.name)} /> : null}
      <Svg w={W} h={H} box={ref}>
        {one ? <PlotGradients id={grad} line={oneXs.length > 0 ? { x1: oneXs[0]!, x2: oneXs.at(-1)! } : undefined} /> : null}
        {small
          ? null
          : [0, 1, 2].map((k) => {
              const v = mn + ((mx - mn) * k) / 2
              const y = Y(v)
              return (
                <g key={k}>
                  <line x1={pl} x2={W - pr} y1={px(y)} y2={px(y)} stroke="currentColor" strokeDasharray="3 4" className="text-st-line" />
                  <text data-part="ytick" x={pl - 6} y={px(y + 4)} textAnchor="end" fontSize="10.5" fill="currentColor" className="text-st-muted">
                    {tickText(v)}
                  </text>
                </g>
              )
            })}
        {viz.series.map((s, si) => {
          const pts = s.values.flatMap((v, i) => (fin(v) ? [[X(i), Y(v)] as const] : []))
          if (pts.length === 0) return null
          const end = pts[pts.length - 1]!
          const d = `M${pts.map(([x, y]) => `${px(x)},${px(y)}`).join('L')}`
          if (!one) {
            return (
              <g key={si} className={seriesAt(si).text}>
                <path className="gl" pathLength={1} data-draw="" d={d} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
                <circle className="gf fill-surface" cx={px(end[0])} cy={px(end[1])} r="3.5" stroke="currentColor" strokeWidth="2" />
              </g>
            )
          }
          const first = pts[0]!
          return (
            <g key={si} className="text-accent">
              {pts.length > 1 ? <path className="gf" data-fill="" d={`${d}L${px(end[0])},${px(H - pb)}L${px(first[0])},${px(H - pb)}Z`} fill={`url(#${grad}-fade)`} /> : null}
              <path
                className="gl"
                pathLength={1}
                data-draw=""
                data-line-grad=""
                d={d}
                fill="none"
                stroke={`url(#${grad}-stroke)`}
                strokeWidth="3.3"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {pts.length > 1 ? <path data-trace="" pathLength={1} d={d} fill="none" stroke="currentColor" strokeWidth="4.4" strokeLinecap="round" className="text-ink opacity-0" /> : null}
              <circle className="gf fill-surface" cx={px(end[0])} cy={px(end[1])} r="3.5" stroke="currentColor" strokeWidth="2" />
            </g>
          )
        })}
        {small || focusDots.length === 0 ? null : (
          // 세로 점선 + 강조 점(시안 .crosshair): 점에서 바닥 눈금까지, 점은 빛 고리 + 바탕색 테두리
          <g data-focus={focus} className="pointer-events-none">
            <line x1={px(fx)} x2={px(fx)} y1={px(topY)} y2={px(H - pb)} stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" className="text-accent" />
            {focusDots.map(({ si, y }) => (
              <g key={si} className={one ? 'text-accent' : seriesAt(si).text}>
                <circle cx={px(fx)} cy={px(y)} r="9" fill="currentColor" className="opacity-20" />
                <circle cx={px(fx)} cy={px(y)} r="5" fill="currentColor" strokeWidth="2" className="stroke-surface" />
              </g>
            ))}
          </g>
        )}
        {small
          ? null
          : Array.from({ length: n }, (_, i) =>
              shows(i) ? (
                // 맨 앞은 왼쪽 · 맨 끝은 오른쪽 맞춤이라 긴 이름도 카드 밖으로 나가지 않는다(AC-10037.10). 마지막 x 글자는 강조(시안 .x-mark:last-of-type)
                <text
                  key={i}
                  data-part="xlabel"
                  x={px(X(i))}
                  y={H - 6}
                  textAnchor={n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle'}
                  fontSize="11"
                  fill="currentColor"
                  className={i === n - 1 ? 'text-accent font-semibold' : 'text-st-muted'}
                  {...narrowLabel(narrow)}
                >
                  {viz.labels[i]}
                </text>
              ) : null,
            )}
        {Array.from({ length: n }, (_, i) => (
          <rect key={`x${i}`} x={edge(i).toFixed(1)} y="0" width={(edge(i + 1) - edge(i)).toFixed(1)} height={H} fill="transparent" onMouseEnter={() => setHover(i)}>
            <title>{tipAt(i)}</title>
          </rect>
        ))}
        {small || hover === null || focus !== hover || focusDots.length === 0 ? null : (
          // 말풍선(시안 .chart-tip, data-tip 그림자 · 떠오름): 마우스를 댄 x만
          <foreignObject x={px(tipX)} y={px(topY - TIP_H - 12)} width={tipW} height={TIP_H} className="pointer-events-none overflow-visible">
            <div className={`flex h-full items-end ${TIP_JUSTIFY[side]}`}>
              <div data-tip="" className={cx('rounded-control border border-accent-rim bg-tip-bg px-2.75 py-1.75 text-small font-semibold text-ink', fitted ? 'break-keep' : 'whitespace-nowrap')}>
                {tipLine(focus)}
              </div>
            </div>
          </foreignObject>
        )}
      </Svg>
    </div>
  )
}

// ── 쌓은 막대 ───────────────────────────────────────────

export function StackChart({ viz, size, scale, narrow = false }: ChartProps<Stack>) {
  const { width: W, fitted, ref } = useChartWidth(size, narrow)
  const n = viz.labels.length
  if (n === 0 || viz.series.length === 0) return null
  if (viz.prev !== undefined) return <PairStackChart viz={viz} prev={viz.prev} size={size} scale={scale} narrow={narrow} />
  const H = BAR_H[size]
  const small = size === 'S'
  const pl = small ? 0 : 6
  const pr = pl
  const pt = small ? 2 : 8
  const pb = small ? 0 : 22
  const at = (values: readonly number[], i: number) => {
    const v = values[i]
    return fin(v) && v > 0 ? v : 0
  }
  const totals = Array.from({ length: n }, (_, i) => viz.series.reduce((sum, s) => sum + at(s.values, i), 0))
  const max = scaled(scale?.max, Math.max(0, ...totals)) * 1.06 || 1
  const cw = (W - pl - pr) / n
  const bw = Math.max(3, Math.min(cw * 0.66, 40))
  const shows = labelsShown(viz.labels, n, labelStep(n, W - pl - pr), roomFont(narrow, fitted), (i) => pl + cw * (i + 0.5))
  let k = 0
  return (
    <div>
      <Legend names={viz.series.map((s) => s.name)} />
      <Svg w={W} h={H} box={ref}>
        {small ? null : <line x1={pl} x2={W - pr} y1={H - pb + 0.5} y2={H - pb + 0.5} stroke="currentColor" className="text-st-line-2" />}
        {viz.labels.map((label, i) => {
          const x = pl + cw * i + (cw - bw) / 2
          let y0 = H - pb
          return (
            <g key={i}>
              <title>{`${label} · 합계 ${fmtNumber(totals[i]!)}\n${viz.series.map((s) => `${s.name} ${fmtNumber(at(s.values, i))}`).join(' · ')}`}</title>
              {viz.series.map((s, si) => {
                const h = ((H - pt - pb) * at(s.values, i)) / max
                if (h <= 0) return null
                y0 -= h
                return <rect key={si} data-grow="" className={cx('gb', seriesAt(si).text, GROW)} style={order(k++ % 40)} x={px(x)} y={px(y0)} width={px(bw)} height={px(h)} fill="currentColor" />
              })}
              {!small && shows(i) ? (
                <text x={px(x + bw / 2)} y={H - 6} textAnchor="middle" fontSize="11" fill="currentColor" className="text-st-muted" {...narrowLabel(narrow)}>
                  {label}
                </text>
              ) : null}
            </g>
          )
        })}
      </Svg>
    </div>
  )
}

// ── 매출 증감 원인(가운데 줄 기준 가로 막대, REQ-10029 · design.md §14) ─────────
// 줄 = steps[1 … n−2](바뀐 값) + 합계(그 합). 처음 · 끝 단계(앞 · 이번 매출)는 그리지 않는다(카드 꼬리 글에 있음).
// 늘어난 값은 가운데 줄 오른쪽(positive) · 줄어든 값은 왼쪽(negative), 길이는 네 값 가운데 가장 큰 절댓값에 비례(0이 아니면 적어도 2px).
// 작은 카드는 글자 없이 막대만. 막대 .gw는 가운데 줄에서 바깥으로 자란다(오른쪽 막대 왼쪽 끝 · 왼쪽 막대 오른쪽 끝 기준, fill-box)

const WON_PER_MAN = 10_000

/** 원 값 → '+1억 2,000만 원' · '−3,542만 원'(만 원 아래 버림) · '−8,300원' · '0원'. 억이 딱 떨어지면 '1억 원' */
export function causeText(won: number): string {
  const sign = won > 0 ? '+' : won < 0 ? MINUS : ''
  const abs = Math.abs(won)
  if (abs < WON_PER_MAN) {
    const text = fmtNumber(abs)
    return text === '0' ? '0원' : `${sign}${text}원`
  }
  const man = fmtMan(abs / WON_PER_MAN)
  return `${sign}${man}${man.endsWith('억') ? ' 원' : '만 원'}`
}

const toneOf = (v: number) => (v > 0 ? 'text-positive' : v < 0 ? 'text-negative' : 'text-st-muted')

/** 이보다 좁으면 이름 · 값을 막대 위로 올린다 */
const STACKED = 260

export function WaterfallChart({ viz, size, scale, narrow = false }: ChartProps<Waterfall>) {
  const { width: W, ref } = useChartWidth(size, narrow)
  const n = viz.steps.length
  if (n < 3) return null
  const moves = viz.steps.slice(1, -1).map((step) => ({ label: step.label, value: fin(step.value) ? step.value : 0, total: false }))
  const rows = [...moves, { label: '합계', value: moves.reduce((sum, row) => sum + row.value, 0), total: true }]
  const small = size === 'S'
  // 아주 좁은 칸(발표 화면의 폰)은 이름 · 값 자리를 빼면 막대가 다 같은 길이가 된다: 이름 · 값을 막대 위로 올리고 막대가 온 폭을 쓴다
  const stacked = !small && W < STACKED
  const lw = small || stacked ? 0 : 84
  const vw = small || stacked ? 0 : 104
  const rh = small ? 10 : stacked ? 42 : 34
  const pt = small ? 2 : 8
  const gap = small ? 4 : 10
  const bh = small ? 7 : 16
  const body = pt + rh * rows.length + gap
  const H = small ? 48 : body + 12
  const mid = (lw + (W - vw)) / 2
  const half = (W - vw - lw) / 2 - 4
  const top = Math.max(1, scaled(scale?.max, Math.max(...rows.map((row) => Math.abs(row.value)))))
  return (
    <Svg w={W} h={H} box={ref}>
      <line x1={px(mid)} x2={px(mid)} y1={pt - 2} y2={body} stroke="currentColor" className="text-st-line-2" />
      {rows.map((row, i) => {
        const y = pt + rh * i + (row.total ? gap : 0)
        const cy = y + rh / 2
        const textY = stacked ? y + 14 : cy + 4
        const barY = stacked ? y + 20 : cy - bh / 2
        const v = row.value
        const w = v === 0 ? 0 : Math.max(2, (Math.abs(v) / top) * half)
        const tone = toneOf(v)
        const weight = row.total ? 'font-semibold' : 'font-medium'
        return (
          <g key={i}>
            {row.total ? <line x1="0" x2={W} y1={px(y - gap / 2)} y2={px(y - gap / 2)} stroke="currentColor" className="text-st-line" /> : null}
            {small ? null : (
              <text x="0" y={px(textY)} fontSize="12" fill="currentColor" className={cx(weight, row.total ? 'text-st-ink' : 'text-st-ink-2')}>
                {row.label}
              </text>
            )}
            {w > 0 ? (
              <rect
                data-stretch=""
                className={cx('gw', tone)}
                style={{ ...order(i), transformBox: 'fill-box', transformOrigin: v > 0 ? '0% 50%' : '100% 50%' }}
                x={px(v > 0 ? mid : mid - w)}
                y={px(barY)}
                width={px(w)}
                height={bh}
                rx={small ? 2 : 3}
                fill="currentColor"
                opacity={row.total ? undefined : '0.88'}
              />
            ) : null}
            {small ? null : (
              <text className={cx('gf', weight, tone)} style={order(i)} x={W} y={px(textY)} textAnchor="end" fontSize="12" fill="currentColor">
                {causeText(v)}
              </text>
            )}
          </g>
        )
      })}
      {small ? null : (
        <>
          <text x={px(mid - 6)} y={H - 6} textAnchor="end" fontSize="10.5" fill="currentColor" className="text-st-muted">
            ◀ 줄어듦
          </text>
          <text x={px(mid + 6)} y={H - 6} fontSize="10.5" fill="currentColor" className="text-st-muted">
            늘어남 ▶
          </text>
        </>
      )}
    </Svg>
  )
}

// ── 도넛 ────────────────────────────────────────────────

export function DonutChart({ viz }: { viz: Donut }) {
  const parts = viz.parts.map((p) => ({ name: p.name, value: fin(p.value) && p.value > 0 ? p.value : 0 }))
  const total = parts.reduce((sum, p) => sum + p.value, 0)
  if (!(total > 0)) return null
  let acc = 0
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <svg viewBox="0 0 120 120" width="150" height="150" aria-hidden="true" className="block shrink-0">
        {parts.map((p, i) => {
          const len = (p.value / total) * 100
          const offset = -acc
          acc += len
          return (
            <circle
              key={i}
              className={cx('gf', seriesAt(i).text)}
              style={order(i * 3)}
              cx="60"
              cy="60"
              r="46"
              fill="none"
              stroke="currentColor"
              strokeWidth="18"
              pathLength={100}
              strokeDasharray={`${Math.max(0, len - 0.6).toFixed(2)} ${(100 - len + 0.6).toFixed(2)}`}
              strokeDashoffset={offset.toFixed(2)}
              transform="rotate(-90 60 60)"
            >
              <title>{`${p.name} · ${fmtNumber(p.value)} · ${truncatedOne((p.value / total) * 100)}%`}</title>
            </circle>
          )
        })}
      </svg>
      <ul className="grid min-w-0 flex-1 basis-56 gap-1">
        {parts.map((p, i) => {
          const tip = termTip(p.name)
          return (
            <li key={`${i}:${p.name}`} className="grid grid-cols-[10px_minmax(56px,1fr)_auto_48px] items-center gap-2 not-print:max-lg:gap-1 text-small text-st-ink-2">
              <i aria-hidden="true" className={`size-2.5 ${seriesAt(i).bg}`} />
              <span title={tip ?? undefined} className={cx('truncate', tip !== null && TERM_CLASS)}>
                {p.name}
              </span>
              <b className="text-right font-semibold text-st-ink">{fmtNumber(p.value)}</b>
              <em className="text-right text-st-muted not-italic">{truncatedOne((p.value / total) * 100)}%</em>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
