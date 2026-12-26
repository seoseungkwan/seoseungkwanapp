import type { CSSProperties } from 'react'
import { truncatedOne } from '@/components/charts/format'
import type { Viz } from '@/types/statsBoard'
import { Delta } from '../Delta'
import { NONE, cellText, fmtNumber, fmtValue, numParts, pctChange } from '../format'
import { TERM_CLASS, termTip } from '../glossary'
import { Legend, PREV_BG, textWidth } from './Charts'
import { scaled, type VizScale } from './scale'

// HTML 그림 다섯(stats-board TASK-6, 시안 index.html rank · heat · progress · stat4 · alerts): 가로 막대 · 칸 그림 · 목표 막대 · 네 칸 숫자 · 목록.
// 글자는 format 한 곳을 지나 NaN이 없다(AC-10004.7). 움직임 자리 클래스: 가로 막대 채움 .gw · 칸 · 줄 .gf · 숫자 .cnt, 차례는 style --i(CSS는 TASK-20).
// 앱 화면에서 가로 막대 채움은 왼쪽에서 늘어난다(data-stretch, ui-mockb AC-17205.4)
// 마우스를 대면 숫자 · 뜻(REQ-10031, design.md §16): 가로 막대 줄 · 칸 그림 칸 · 목표 막대 줄에 title(그림 자료의 이름 · 값만),
// 가로 막대 이름 · 네 칸 이름이 낱말 목록에 있으면 점선 밑줄 + 뜻(title). 네 칸 숫자 · 목록에는 숫자 글 상자가 없다
// 가로 막대 · 칸 그림의 선택 칸 scale(의원 비교의 같은 눈금, compare-all REQ-12514): 있으면 자기 자료의 가장 큰 값 대신 쓴다. 통계 탭은 주지 않는다

type HBars = Extract<Viz, { kind: 'hbars' }>
type Heat = Extract<Viz, { kind: 'heat' }>
type Progress = Extract<Viz, { kind: 'progress' }>
type Stat4 = Extract<Viz, { kind: 'stat4' }>
type List = Extract<Viz, { kind: 'list' }>

const fin = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
const order = (i: number, extra?: CSSProperties) => ({ '--i': i, ...extra }) as CSSProperties
const widthOf = (v: number, max: number) => (fin(v) && max > 0 ? `${Math.min(100, Math.max(0, (v / max) * 100)).toFixed(1)}%` : '0%')

// ── 가로 막대 ───────────────────────────────────────────
// 그림 자리 폭으로 한 줄 · 두 줄(TASK-54, REQ-10046, design.md §30): 뿌리가 컨테이너, @2xs = 18rem(288px).
// 288px 이상은 한 줄(이름 104px | 막대 | 값), 미만은 두 줄(윗줄 이름 ↔ 값, 아랫줄 막대 전체 폭).
// 화면 읽기 차례는 이름 → 값 → 막대이고, 넓을 때 값 칸을 맨 뒤(order-last)로 보내 이름 | 막대 | 값으로 보인다

const HBAR_ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 text-small @2xs:grid-cols-[104px_minmax(0,1fr)_auto] @2xs:gap-x-3 @2xs:gap-y-0'
// 이름 안 끊는 막대(keepNames, AC-10049.6, 시안 board-many-doctors .hb.kw): 좁을 때는 flex 줄바꿈 — 이름은 한 줄로 남은 폭을 채우고,
// 값은 같은 줄 오른쪽 끝(안 들어가면 다음 줄 오른쪽), 막대는 맨 뒤 전체 폭. 넓을 때(@2xs)는 위 세 칸 격자 그대로
const KEEP = {
  row: 'flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-small @2xs:grid @2xs:grid-cols-[104px_minmax(0,1fr)_auto] @2xs:items-center @2xs:gap-x-3 @2xs:gap-y-0',
  label: ' flex-[1_0_auto] whitespace-nowrap @2xs:whitespace-normal',
  value: ' ml-auto',
  bar: 'basis-full h-3 overflow-clip bg-st-h0',
}
// 비교할 쪽(pairNames, stats-compare REQ-12609): 줄마다 파란 막대 바로 아래에 얇은 회색 막대와 그쪽 값 글. 눈금은 두 쪽을 함께 본다(줄 기준 max가 있으면 그것).
// 좁을 때는 이름 ↔ 값 · 파란 막대 · 회색 막대 · 비교 값이 차례로 내려가고, 넓을 때는 위 세 칸의 둘째 줄에 회색 막대 | 비교 값이 선다(두 막대의 왼쪽 끝 · 폭이 같음)
const PAIR_AT = {
  label: ' @2xs:col-start-1 @2xs:row-start-1 @2xs:row-span-2 @2xs:self-start',
  value: ' @2xs:col-start-3 @2xs:row-start-1',
  bar: ' @2xs:col-start-2 @2xs:row-start-1',
  prevBar: 'h-1.5 overflow-clip bg-st-h0 @2xs:col-start-2 @2xs:row-start-2 @2xs:self-start',
  prevText: 'text-right text-caption whitespace-nowrap text-st-muted @2xs:col-start-3 @2xs:row-start-2',
}

export function HBarsBlock({ viz, scale }: { viz: HBars; scale?: VizScale | null }) {
  if (viz.rows.length === 0) return null
  const pair = viz.pairNames
  const all = pair === undefined ? viz.rows.map((row) => row.value) : viz.rows.flatMap((row) => [row.value, row.prev?.value ?? 0])
  const top = scaled(scale?.max, Math.max(0, ...all.map((value) => (fin(value) ? value : 0))))
  const keep = viz.keepNames === true
  const rows = (
    <div className={`@container grid ${pair === undefined ? 'gap-2' : 'gap-3'}`}>
      {viz.rows.map((row, i) => {
        const max = fin(row.max) && row.max > 0 ? row.max : top
        const tip = termTip(row.label)
        const at = pair === undefined ? { label: '', value: '', bar: '' } : PAIR_AT
        const prevText = row.prev?.text ?? NONE
        return (
          <div
            key={`${i}:${row.label}`}
            title={pair === undefined ? `${row.label} · ${row.text}` : `${row.label}\n${pair[0]} ${prevText}\n${pair[1]} ${row.text}`}
            className={keep ? KEEP.row : HBAR_ROW}
          >
            <span
              title={tip ?? undefined}
              className={`min-w-0 break-keep text-st-ink-2 [overflow-wrap:anywhere]${keep ? KEEP.label : ''}${tip === null ? '' : ` ${TERM_CLASS}`}${at.label}`}
            >
              {row.label}
            </span>
            <span className={`text-right font-semibold whitespace-nowrap text-st-ink @2xs:order-last @2xs:min-w-16${keep ? KEEP.value : ''}${at.value}`}>
              {pair === undefined ? null : <span className="sr-only">{pair[1]} </span>}
              {row.text}
            </span>
            <span className={`${keep ? KEEP.bar : 'col-span-2 h-3 overflow-clip bg-st-h0 @2xs:col-span-1'}${at.bar}`}>
              <span data-stretch="" className="gw block h-full bg-accent" style={order(i, { width: widthOf(row.value, max) })} />
            </span>
            {pair === undefined ? null : (
              <>
                <span className={`${keep ? 'basis-full' : 'col-span-2 @2xs:col-span-1'} ${PAIR_AT.prevBar}`}>
                  <span data-stretch="" className={`gw block h-full ${PREV_BG}`} style={order(i, { width: widthOf(row.prev?.value ?? 0, max) })} />
                </span>
                <span className={`${keep ? 'basis-full' : 'col-span-2 @2xs:col-span-1'} ${PAIR_AT.prevText}`}>
                  <span className="sr-only">{pair[0]} </span>
                  {prevText}
                </span>
              </>
            )}
          </div>
        )
      })}
    </div>
  )
  if (pair === undefined) return rows
  return (
    <div>
      <Legend
        names={[]}
        lead={[
          { name: pair[0], bg: PREV_BG },
          { name: pair[1], bg: 'bg-accent' },
        ]}
      />
      {rows}
    </div>
  )
}

// ── 칸 그림(진할수록 큰 값, 여섯 단계) ───────────────────
// 비율 칸 그림(unit %)은 칸 글을 늘 소수 첫째 자리(버림)로 — '29.0' · '16.6'이 한 그림에서 같은 모양
// 원장님 칸 색표(docRows, AC-10049.5, 시안 board-many-doctors .heat.dh): 이름 칸 92px · 한 줄 말줄임 + 이름 title,
// 칸 머리는 낱말 단위 줄바꿈, 칸 글은 늘 소수 첫째 자리(버림) + 단위 %일 때만 '%', 칸 title = '{이름} · {칸} · {칸 글}'

const LEVEL = ['bg-st-h0 text-st-ink', 'bg-st-h1 text-st-ink', 'bg-st-h2 text-st-ink', 'bg-st-h3 text-st-ink', 'bg-st-h4 text-surface', 'bg-st-h5 text-surface'] as const

const HEAT_FONT = 12
/** 폰에서 이보다 좁아지면 숫자 · 이름이 옆 칸을 덮는 폭: 줄 이름 칸 + 칸마다 가장 긴 글(원장님 칸 색표의 머리는 낱말마다 줄이 바뀐다) */
function heatLeast(viz: Heat, texts: readonly string[], docs: boolean): number {
  const heads = docs ? viz.cols.flatMap((col) => col.split(' ')) : viz.cols
  const widest = Math.max(...[...heads, ...texts].map((text) => textWidth(text, HEAT_FONT)))
  return Math.ceil((docs ? 92 : 32) + viz.cols.length * (widest + 7))
}

export function HeatBlock({ viz, scale }: { viz: Heat; scale?: VizScale | null }) {
  if (viz.rows.length === 0 || viz.cols.length === 0) return null
  const values = viz.cells.flat().filter(fin)
  const max = scaled(scale?.max, Math.max(0, ...values)) || 1
  const docs = viz.docRows === true
  const textOf = (v: number) => (docs ? `${fmtNumber(v, 1)}${viz.unit === '%' ? '%' : ''}` : viz.unit === '%' ? fmtNumber(v, 1) : cellText(v))
  const least = { '--heat': `${heatLeast(viz, values.map(textOf), docs)}px` } as CSSProperties
  let k = 0
  return (
    // 폰에서 칸이 숫자 · 이름보다 좁아지면 줄이지 않고 표만 옆으로 민다(phone-text AC-21704.11)
    <div className="not-print:max-md:relative not-print:max-md:overflow-x-auto">
      <table style={least} className="w-full not-print:max-md:min-w-(--heat) table-fixed border-separate border-spacing-0.75 text-caption">
        <thead>
          <tr>
            <th scope="col" className={docs ? 'w-23' : 'w-16 not-print:max-md:w-8'} />
            {viz.cols.map((col, ci) => (
              <th key={ci} scope="col" className={`px-0.5 text-center font-medium text-st-muted ${docs ? 'whitespace-normal break-keep' : 'whitespace-nowrap'}`}>
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {viz.rows.map((row, ri) => (
            <tr key={ri}>
              <th scope="row" title={docs ? row : undefined} className={`px-0.5 text-left font-medium text-st-ink-2 ${docs ? 'truncate' : 'whitespace-nowrap'}`}>
                {row}
              </th>
              {viz.cols.map((col, ci) => {
                const v = viz.cells[ri]?.[ci]
                if (!fin(v)) {
                  return (
                    <td key={ci} title={`${row} · ${col} · 없음`} className="h-6.5 text-center text-st-muted">
                      {NONE}
                    </td>
                  )
                }
                const level = Math.min(5, Math.max(0, Math.floor((v / max) * 5.999)))
                const text = textOf(v)
                return (
                  <td
                    key={ci}
                    title={docs ? `${row} · ${col} · ${text}` : `${row} · ${col} · ${text}${viz.unit}`}
                    className={`gf h-6.5 text-center whitespace-nowrap ${LEVEL[level]}`}
                    style={order(k++ % 60)}
                  >
                    {text}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── 목표 막대 ───────────────────────────────────────────

export function ProgressBlock({ viz }: { viz: Progress }) {
  if (viz.rows.length === 0) return null
  return (
    <div className="grid gap-3">
      {viz.rows.map((row, i) => {
        const pct = fin(row.value) && fin(row.goal) && row.goal > 0 ? (row.value / row.goal) * 100 : null
        return (
          <div key={`${i}:${row.label}`} title={`${row.label} · ${fmtValue(row.value, row.unit)} / 목표 ${fmtValue(row.goal, row.unit)}`}>
            <div className="flex items-baseline gap-2 text-small">
              <span className="text-st-ink-2">{row.label}</span>
              <b className="ml-auto font-semibold text-st-ink">
                {fmtValue(row.value, row.unit)} <small className="text-small font-normal text-st-muted">/ {fmtValue(row.goal, row.unit)}</small>
              </b>
              <em className={`w-13 text-right font-semibold not-italic ${pct !== null && pct >= 100 ? 'text-positive' : 'text-st-ink-2'}`}>
                {pct === null ? NONE : `${truncatedOne(pct)}%`}
              </em>
            </div>
            <div className="relative mt-1 h-2.5 overflow-clip bg-st-h0">
              <span data-stretch="" className="gw absolute inset-y-0 left-0 bg-accent" style={order(i, { width: pct === null ? '0%' : widthOf(pct, 100) })} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ── 네 칸 숫자 ──────────────────────────────────────────
// 한 줄에 두 칸까지(칸은 적어도 반 폭). 칸은 글(숫자 · 원 · 변화) 폭만큼 넓어지고, 두 칸이 안 들어가면 줄을 바꿔 한 칸이 한 줄을 쓴다
// — 좁은 카드에서 숫자가 옆 칸 밑으로 넘쳐 잘리지 않게(1024px 작은 카드 · 보고 미리 보기)

export function Stat4Block({ viz }: { viz: Stat4 }) {
  if (viz.cells.length === 0) return null
  return (
    <div className="flex flex-wrap gap-3">
      {viz.cells.map((cell, i) => {
        const parts = numParts(cell.num)
        const tip = termTip(cell.label)
        return (
          <div key={`${i}:${cell.label}`} className="min-w-[calc(50%_-_6px)] flex-[1_1_auto] rounded-st-sm bg-st-canvas px-3 py-2">
            <span title={tip ?? undefined} className={`block text-caption text-st-ink-2${tip === null ? '' : ` ${TERM_CLASS}`}`}>
              {cell.label}
            </span>
            <b className="mt-0.5 block text-st-22 leading-7.5 font-semibold text-st-ink [overflow-wrap:anywhere]">
              <span className="cnt" data-to={fin(cell.num.value) ? String(cell.num.value) : undefined} data-digits={cell.num.digits} data-unit={cell.num.unit}>
                {parts.text}
              </span>
              {parts.unit !== '' ? <small className="ml-0.5 text-small font-semibold text-st-ink-2">{parts.unit}</small> : null}
            </b>
            <Delta delta={cell.delta} now={cell.num.value} className="text-caption font-semibold" />
          </div>
        )
      })}
    </div>
  )
}

// ── 목록(▲/▼ · 글 · 비율) ───────────────────────────────
// 변화가 버려서 0이면(또는 dir 'flat') 화살표 · 화면 읽기 글 없이 '– 0'(AC-10004.3). 앞 값이 0이라 비율이 없으면(null) 화살표 + '–'

export function ListBlock({ viz }: { viz: List }) {
  if (viz.rows.length === 0) return viz.foot !== '' ? <p className="text-caption text-st-muted">{viz.foot}</p> : null
  return (
    <div>
      <div className="grid gap-1.5">
        {viz.rows.map((row, i) => {
          const change = pctChange(row.pct)
          const dir = row.dir === 'flat' || change?.dir === 'flat' ? 'flat' : row.dir
          return (
            <div key={`${i}:${row.text}`} className="gf flex items-baseline gap-3 rounded-st-sm border border-st-line px-3 py-2 text-body text-st-ink-2" style={order(i * 4)}>
              <i aria-hidden="true" className={`w-3.5 flex-none font-semibold not-italic ${dir === 'up' ? 'text-positive' : 'text-negative'}`}>
                {dir === 'up' ? '▲' : dir === 'down' ? '▼' : ''}
              </i>
              {dir !== 'flat' ? <span className="sr-only">{dir === 'up' ? '늘어남' : '줄어듦'}</span> : null}
              <span className="min-w-0">{row.text}</span>
              <em className="ml-auto flex-none text-caption text-st-muted not-italic">{dir === 'flat' ? `${NONE} 0` : (change?.text ?? NONE)}</em>
            </div>
          )
        })}
      </div>
      {viz.foot !== '' ? <p className="mt-2 text-caption text-st-muted">{viz.foot}</p> : null}
    </div>
  )
}
