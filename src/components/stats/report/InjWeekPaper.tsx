import { Fragment, type CSSProperties } from 'react'
import {
  INJ_BADGE,
  INJ_KPI_LEAD,
  type InjBand,
  type InjChart,
  type InjComparePaper as InjCompareView,
  type InjDir,
  type InjFateRow,
  type InjFeeRow,
  type InjKpi,
  type InjLine,
  type InjOnceRow,
  type InjPaperView,
  type InjRoom,
  type InjRow,
  type InjTd,
} from './injWeekText'
import type { InjCohortRepeat, InjCohortRow, InjCohortView } from './injCohort'
import type { InjRateView } from './injRate'

// 주차별 치료 현황 종이 (spec inj-week REQ-8403 · REQ-8405, treat-week AC-1904.5 · AC-1905.5, design.md §4, 시안 docs/mockups/treat-week 2판 .paper).
// 글자·숫자·막대 폭은 injPaper가 만든 보기(InjPaperView) 그대로 놓고, 여기서는 색·막대·그래프만 입힌다.
// 1장 = InjWeekPaper(머리 띠 · 요약 칸 일곱 · 원장님 표 열넷 칸 · 총평 · 그래프 넷 · 계산 글 · 쪽 번호),
// 2장 = InjComparePaper(나란히 · 신환 행방 · 1회 신환 환자 · 치료한 날 진료비 · 쪽 번호). 원장님이 셋 이상이면 둘 다 여러 장으로 나뉜다(아래 장 나누기).
// 종이 글자는 시안 그대로 10~11px(인라인 fontSize, 토큰 글자 단계 밖), 그래프는 SVG fontSize. 색은 토큰 클래스만(hex 없음).
// 종이(article, 네 변 테두리) 안에는 네 변 테두리 상자를 두지 않는다 — 옅은 바탕과 한쪽 선(요약 칸 왼쪽 accent 줄, 그래프 위 선)만.

// 장 나누기(spec treat-print REQ-2551~2553, 시안 docs/mockups/treat-print): 원장님(1장 표)이 SPLIT_FROM명 이상이면
// 1장 = 요약 장(띠 · 요약 칸 · 총평 · 그래프 2×2) + 원장님 표 장(ROOMS_PER_SHEET개씩), 2장 = compare-a(나란히 · 신환 행방) + compare-b(1회 신환 · 진료비).
// 장마다 따로 article이라 인쇄 규칙(InjWeekSection PRINT_CSS)이 장마다 새 쪽 · 제 배율(fitPapers)을 준다. 둘 이하는 예전 그대로 두 장.
// 쪽 번호 = 그 달 장 가운데 몇째 / 그 달 장 수(injSheetCount). 그 달 마지막 장 = 원장님별 치료율(InjRatePaper, spec treat-rate REQ-2564) —
// 원장님 셋 이상이면 그 뒤 신환 따라가기 한 장(spec treat-cohort REQ-2575 · cohort-repeat AC-2595.2)
/** 나눔 기준: 원장님(1장 표) 수가 이만큼 이상이면 1장·2장을 나눈다 */
export const SPLIT_FROM = 3
/** 나눈 1장의 원장님 표 장 하나에 넣는 표 수 */
export const ROOMS_PER_SHEET = 4
/** 원장님(1장 원장님 표) 수가 이만큼 이하이면 신환 따라가기 절을 원장님별 치료율 장에 함께 담는다 */
// cohort-repeat AC-2595.2: 작은 표가 더해져 원장님 넷을 한 장에 담으면 한 쪽을 넘침(시안 mock5 배율 0.693) — 둘까지만 함께 담는다
export const COHORT_COMBINE_MAX = 2
const split = (view: Pick<InjPaperView, 'rooms'>) => view.rooms.length >= SPLIT_FROM
const combine = (view: Pick<InjPaperView, 'rooms'>) => view.rooms.length <= COHORT_COMBINE_MAX
const weekSheets = (view: Pick<InjPaperView, 'rooms'>) => (split(view) ? 1 + Math.ceil(view.rooms.length / ROOMS_PER_SHEET) : 1)
/** 그 달 장 수: 나눔 아니면 3, 나눔이면 1 + ⌈rooms ÷ 4⌉ + 3, rooms > COHORT_COMBINE_MAX(2)면 + 1 */
export function injSheetCount(view: Pick<InjPaperView, 'rooms'>): number {
  return weekSheets(view) + (split(view) ? 2 : 1) + 1 + (combine(view) ? 0 : 1)
}
const pageNo = (view: Pick<InjPaperView, 'rooms'>, n: number) => `${n} / ${injSheetCount(view)}`
const chunks = <T,>(list: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, k) => list.slice(k * size, (k + 1) * size))

// 화면은 A4 가로 비율(1120 × 792px, 내용이 길면 늘어남). 인쇄 색 그대로(띠·표 머리·막대)
const PAPER = 'flex w-280 min-h-198 flex-col border border-line-strong bg-surface text-st-ink'
const PAPER_STYLE: CSSProperties = { fontSize: 10.5, lineHeight: 1.4, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }
const BODY = 'flex flex-col gap-3 px-6 pt-3 pb-2'
const BODY_2 = 'flex flex-col gap-6 px-6 pt-4 pb-3'

// 원장님 색(장의 원장님 줄 차례 k mod 10, 원장님 색 12가지의 앞 열 st-doc-1~10 — stats-board AC-10048.3). Tailwind가 클래스를 만들도록 글자 그대로 둔다
const DOT = ['bg-st-doc-1', 'bg-st-doc-2', 'bg-st-doc-3', 'bg-st-doc-4', 'bg-st-doc-5', 'bg-st-doc-6', 'bg-st-doc-7', 'bg-st-doc-8', 'bg-st-doc-9', 'bg-st-doc-10'] as const
const LINE = ['stroke-st-doc-1', 'stroke-st-doc-2', 'stroke-st-doc-3', 'stroke-st-doc-4', 'stroke-st-doc-5', 'stroke-st-doc-6', 'stroke-st-doc-7', 'stroke-st-doc-8', 'stroke-st-doc-9', 'stroke-st-doc-10'] as const
const FILL = ['fill-st-doc-1', 'fill-st-doc-2', 'fill-st-doc-3', 'fill-st-doc-4', 'fill-st-doc-5', 'fill-st-doc-6', 'fill-st-doc-7', 'fill-st-doc-8', 'fill-st-doc-9', 'fill-st-doc-10'] as const
const pick = <T,>(list: readonly T[], k: number) => list[((k % list.length) + list.length) % list.length]!

// 대비 방향 색: 오름 빨강(st-up), 내림 파랑(accent-strong), 같음·견줄 수 없음 회색 — 2026-12-03 사용자 '상승 빨간'
type Tone = 'up' | 'down' | 'flat'
const toneOf = (dir: InjDir | undefined): Tone => (dir === 'up' ? 'up' : dir === 'down' ? 'down' : 'flat')
const TONE_TEXT: Record<Tone, string> = { up: 'text-st-up', down: 'text-accent-strong', flat: 'text-st-muted' }
const TONE_PILL: Record<Tone, string> = { up: 'bg-st-up-soft text-st-up', down: 'bg-accent-soft text-accent-strong', flat: 'bg-st-line text-cat-5' }
// 2장 신환 행방 쌓은 막대 세 칸(같은 원장님 · 다른 원장님 · 안 옴)
const FATE_BG = ['bg-cat-1', 'bg-map-other-ring', 'bg-st-line-2'] as const
const FATE_PART: Record<InjFateRow['parts'][number]['kind'], string> = {
  same: `${FATE_BG[0]} text-surface`,
  other: `${FATE_BG[1]} text-surface`,
  none: `${FATE_BG[2]} text-st-ink-2`,
}
// 2장 1회 신환 환자 쌓은 막대: 1회 = 원장님 색(흰 글), 다시 받음 = 원장님 색 28%(종이 흰 바탕 위 — 시안 color-mix 28% white, 진한 글)
const SOFT = ['bg-st-doc-1/28', 'bg-st-doc-2/28', 'bg-st-doc-3/28', 'bg-st-doc-4/28', 'bg-st-doc-5/28', 'bg-st-doc-6/28', 'bg-st-doc-7/28', 'bg-st-doc-8/28', 'bg-st-doc-9/28', 'bg-st-doc-10/28'] as const
const onceTone = (kind: InjOnceRow['parts'][number]['kind'], color: number) => (kind === 'once' ? `${pick(DOT, color)} text-surface` : `${pick(SOFT, color)} text-st-ink-2`)
// 짝 막대 글은 진한 막대가 이만큼 넘을 때만 막대 안 흰 글
const ON_BAR = 0.35

/** 막대 폭(0~1) → CSS % (0.01% 단위) */
const percent = (width: number) => `${Math.round(Math.min(1, Math.max(0, width)) * 10_000) / 100}%`
const size = (px: number, lineHeight?: number | string): CSSProperties => (lineHeight === undefined ? { fontSize: px } : { fontSize: px, lineHeight })

// ── 같이 쓰는 조각 ──────────────────────────────────────

// 머리 띠(AC-8403.1·8405.1): 단색 st-ink 바탕 흰 글, 꼬리표 넷, 오른쪽 MONTHLY REPORT 표 + 두 줄
function Band({ band }: { band: InjBand }) {
  return (
    <header data-part="band" className="flex items-start justify-between gap-6 bg-st-ink px-6 pt-3 pb-3 text-surface">
      <div className="min-w-0">
        <h4 className="font-semibold" style={size(21, 1.25)}>
          {band.title}
        </h4>
        <ul className="list-none mt-1.5 flex flex-wrap gap-1.5">
          {band.chips.map((chip, k) => (
            <li key={k} data-part="chip" className="rounded-full bg-surface/15 px-2" style={size(10, '16px')}>
              {chip}
            </li>
          ))}
        </ul>
      </div>
      <div data-part="band-right" className="shrink-0 text-right text-surface/80" style={size(10, '15px')}>
        <span data-part="badge" className="inline-block rounded-st-sm border border-surface/60 px-1.5 font-semibold tracking-wide text-surface" style={size(9, '14px')}>
          {INJ_BADGE}
        </span>
        <p className="mt-1">{band.right[0]}</p>
        <p>{band.right[1]}</p>
      </div>
    </header>
  )
}

// 종이 아래 계산 글 + 오른쪽 쪽 번호. text가 없으면 선과 쪽 번호만(원장님별 치료율 장, treat-rate AC-2564.1)
function Foot({ text, no }: { text?: string; no: string }) {
  return (
    <footer data-part="foot" className="mt-auto flex items-end justify-between gap-6 border-t border-st-line px-6 pt-1.5 pb-2 text-st-muted" style={size(9)}>
      {text !== undefined && <p>{text}</p>}
      <p className="ml-auto shrink-0 font-semibold text-st-ink-2">{no}</p>
    </footer>
  )
}

function Dot({ color }: { color: number }) {
  return <span data-part="dot" aria-hidden="true" className={`inline-block size-2.25 shrink-0 rounded-full ${pick(DOT, color)}`} />
}

// 대비 글(색). lead는 색 밖 앞 글
function Delta({ td }: { td: InjTd }) {
  return (
    <>
      {td.lead}
      <span className={TONE_TEXT[toneOf(td.dir)]}>{td.text}</span>
    </>
  )
}

// 2장 절 제목: 제목 + 작은 글
function Head({ title, sub }: { title: string; sub: string }) {
  return (
    <h5 className="font-semibold" style={size(14)}>
      {title} <small className="font-normal text-st-muted" style={size(10)}>{sub}</small>
    </h5>
  )
}

// ── 1장 ──────────────────────────────────────────────

// 요약 칸 하나(AC-8403.2 · AC-1904.1): 옅은 바탕 + 왼쪽 accent 세로 줄, 대비는 둥근 꼬리표
function Kpi({ kpi }: { kpi: InjKpi }) {
  return (
    <li data-part="kpi" className="relative rounded-st-sm bg-st-canvas py-1.5 pr-2 pl-3">
      <span data-part="kpi-bar" aria-hidden="true" className="absolute inset-y-1.5 left-0 w-0.75 rounded-full bg-accent" />
      <p data-part="kpi-label" className="text-st-muted" style={size(10)}>
        {kpi.label}
      </p>
      <p data-part="kpi-value" className="font-semibold tabular-nums" style={size(18, 1.3)}>
        {kpi.value}
      </p>
      <p data-part="kpi-delta" className="text-st-muted" style={size(9.5, '15px')}>
        {INJ_KPI_LEAD}
        <span data-part="pill" className={`rounded-full px-1.5 ${TONE_PILL[toneOf(kpi.delta.dir)]}`}>
          {kpi.delta.text}
        </span>
      </p>
    </li>
  )
}

const ROOM_CELL = 'px-1.5 py-0.5 text-right whitespace-nowrap first:text-left'

// 원장님 표 칸 하나(AC-8403.3·8403.4 · AC-1904.5). 치료율·1회 신환율 칸 = 글 뒤 원장님 색 막대(폭 = 율), 흐린 칸은 흐린 글·더 옅은 막대
function RoomCell({ td, color, total }: { td: InjTd; color: number; total: boolean }) {
  const weight = total ? 'border-t border-st-line-2 bg-accent-soft font-semibold' : td.thin ? 'font-normal text-st-muted' : td.rate ? 'font-semibold' : ''
  const hasBar = td.bar !== undefined
  return (
    <td className={`${ROOM_CELL} ${hasBar ? 'relative' : ''} ${weight}`}>
      {hasBar && (
        <span aria-hidden="true" className="absolute inset-x-1 inset-y-0.75">
          <span data-bar="" className={`block h-full ${pick(DOT, color)} ${td.thin ? 'opacity-5' : 'opacity-15'}`} style={{ width: percent(td.bar ?? 0) }} />
        </span>
      )}
      {hasBar ? <span className="relative">{td.text}</span> : td.dir !== undefined ? <Delta td={td} /> : td.text}
    </td>
  )
}

function RoomRow({ row, color, span }: { row: InjRow; color: number; span: number }) {
  if (row.kind === 'wait') {
    return (
      <tr className="even:bg-st-canvas">
        <td className={ROOM_CELL}>{row.label}</td>
        <td colSpan={span} className="px-1.5 py-0.5 text-left text-st-muted">
          {row.text}
        </td>
      </tr>
    )
  }
  const total = row.kind === 'total'
  return (
    <tr className={total ? undefined : 'even:bg-st-canvas'}>
      {row.cells.map((td, k) => (
        <RoomCell key={k} td={td} color={color} total={total} />
      ))}
    </tr>
  )
}

// 원장님 표 하나(AC-8403.3): 색 점 + 굵은 이름 + · M월 글, 오른쪽 하루 재진 · 1회 진료비
function Room({ room }: { room: InjRoom }) {
  return (
    <section data-part="room" aria-label={room.title}>
      <div className="flex items-center gap-2">
        <Dot color={room.color} />
        <h5 className="min-w-0" style={size(12)}>
          <span className="font-semibold">{room.name}</span> <span className="text-st-muted">{room.sub}</span>
        </h5>
        <p className="ml-auto flex items-center gap-2 text-st-muted" style={size(10)}>
          {room.stats.map((stat, k) => (
            <Fragment key={stat.label}>
              {k > 0 && (
                <span aria-hidden="true" className="text-st-line-2">
                  ·
                </span>
              )}
              <span data-part="stat">
                {stat.label} <em className="font-semibold text-st-ink not-italic">{stat.value}</em>
              </span>
            </Fragment>
          ))}
        </p>
      </div>
      <table className="mt-1 w-full border-collapse tabular-nums" style={size(10)}>
        <thead>
          <tr>
            {room.columns.map((column) => (
              <th key={column} scope="col" className="bg-accent-soft px-1.5 py-0.5 text-right font-semibold whitespace-nowrap first:text-left">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {room.rows.map((row, k) => (
            <RoomRow key={k} row={row} color={room.color} span={room.columns.length - 1} />
          ))}
        </tbody>
      </table>
    </section>
  )
}

// 총평(AC-8403.5): 왼쪽 accent 줄 · 옅은 파랑 바탕
function Review({ review }: { review: InjPaperView['review'] }) {
  const piece = (part: InjLine[number], k: number) =>
    typeof part === 'string' ? (
      <Fragment key={k}>{part}</Fragment>
    ) : (
      <span key={k} className={TONE_TEXT[toneOf(part.dir)]}>
        {part.text}
      </span>
    )
  return (
    <section data-part="review" aria-label={review.title} className="border-l-3 border-accent bg-accent-soft/50 px-3 py-2">
      <h5 className="font-semibold" style={size(11.5)}>
        {review.title}
      </h5>
      <ul className="list-none mt-1 flex flex-col gap-0.5">
        {review.lines.map((line, k) => (
          <li key={k} className="relative pl-3">
            <span data-part="review-dot" aria-hidden="true" className="absolute top-1.5 left-0.5 size-1 rounded-full bg-accent" />
            {line.map(piece)}
          </li>
        ))}
      </ul>
      {review.mine !== null && (
        <p data-part="mine" className="mt-1 text-st-ink-2">
          {review.mine}
        </p>
      )}
    </section>
  )
}

// 그래프 그림판(시안 W 250 × H 92, 왼쪽 눈금 32 · 아래 14 · 위 8). WIDE = 요약 장 2×2 칸용(treat-print AC-2551.2):
// 칸 폭과 거의 1:1이라 글자 8 · 선 굵기 · 점 · 막대 폭 상한이 한 줄 넷과 같은 크기로 찍힌다. 왼쪽은 '5,256만' 같은 눈금이 잘리지 않게 조금 넓게
const NARROW = { W: 250, H: 92, L: 32, B: 14, T: 8 } as const
const WIDE = { W: 520, H: 170, L: 36, B: 14, T: 8 } as const
const round = (v: number) => Math.round(v * 10) / 10

// 그래프 하나(AC-8403.7): 앞 셋은 선 + 흰 속 점, 주차별 총 진료비는 나란한 막대. 값이 없는 주는 점·막대 없음
// 선은 첫 주·마지막 주가 그림 영역 끝(x), 막대는 주마다 같은 폭 칸의 가운데(xb)에 원장님 막대를 나란히 둬 모두 영역 안이다(bar-scale AC-5703.3)
// colors = 원장님 줄마다 색 차례(1장 표 색 점과 같은 값 — 같은 이름 줄은 같은 색, 최종 검토)
function ChartSvg({ chart, bars, colors, wide = false }: { chart: InjChart; bars: boolean; colors: readonly number[]; wide?: boolean }) {
  const { W, H, L, B, T } = wide ? WIDE : NARROW
  const n = chart.weeks.length
  const x = (k: number) => L + (W - L - 10) * (n <= 1 ? 0.5 : k / (n - 1))
  const xb = (k: number) => L + ((W - L - 10) * (k + 0.5)) / Math.max(1, n)
  const weekX = bars ? xb : x
  const y = (v: number) => T + (H - T - B) * (1 - Math.min(1, Math.max(0, chart.top > 0 ? v / chart.top : 0)))
  const docs = chart.series.length
  const bw = Math.min(14, (W - L - 10) / Math.max(1, n) / (docs + 1))
  return (
    <svg role="img" aria-label={chart.name} viewBox={`0 0 ${W} ${H}`} className="mt-1 block h-auto w-full">
      {chart.ticks.map((tick, j) => {
        const ty = round(y((chart.top * j) / 2))
        return (
          <g key={j}>
            <line x1={L} x2={W - 4} y1={ty} y2={ty} stroke="currentColor" strokeWidth={0.6} className="text-st-line" />
            <text x={L - 4} y={ty + 3} fontSize={8} textAnchor="end" fill="currentColor" className="text-st-muted">
              {tick}
            </text>
          </g>
        )
      })}
      {chart.weeks.map((week, k) => (
        <text key={week} x={round(weekX(k))} y={H - 2} fontSize={8} textAnchor="middle" fill="currentColor" className="text-st-muted">
          {week}
        </text>
      ))}
      {chart.series.map((values, di) => {
        if (bars) {
          return (
            <g key={di}>
              {values.map((v, k) => {
                if (v === null) return null
                const top = round(y(v))
                return (
                  <rect key={k} x={round(xb(k) - (docs * bw) / 2 + di * bw)} y={top} width={round(bw - 1.5)} height={round(H - B - top)} rx={1.5} className={pick(FILL, colors[di] ?? di)} />
                )
              })}
            </g>
          )
        }
        const points = values.flatMap((v, k) => (v === null ? [] : [[round(x(k)), round(y(v))] as const]))
        return (
          <g key={di}>
            {points.length > 1 && <polyline points={points.map(([px, py]) => `${px},${py}`).join(' ')} fill="none" strokeWidth={2} strokeLinejoin="round" className={pick(LINE, colors[di] ?? di)} />}
            {points.map(([px, py], k) => (
              <circle key={k} cx={px} cy={py} r={2.4} strokeWidth={1.6} className={`fill-surface ${pick(LINE, colors[di] ?? di)}`} />
            ))}
          </g>
        )
      })}
    </svg>
  )
}

// 그래프 넷 가운데 막대 그래프(주차별 총 진료비) 차례
const BAR_CHART = 3

// square = 요약 장의 2×2(넓은 그림판 WIDE)
function Charts({ charts, doctors, colors, square = false }: { charts: InjChart[]; doctors: string[]; colors: readonly number[]; square?: boolean }) {
  return (
    <ul className={square ? 'list-none grid grid-cols-2 gap-x-6 gap-y-3' : 'list-none grid grid-cols-4 gap-2'}>
      {charts.map((chart, k) => (
        <li key={chart.name} data-part="chart" className="min-w-0 border-t border-st-line pt-1.5">
          <div className="flex items-center justify-between gap-2">
            <h5 className="font-semibold" style={size(10.5)}>
              {chart.name}
            </h5>
            <ul className="list-none flex flex-wrap justify-end gap-x-2 text-st-muted" style={size(9)}>
              {doctors.map((name, di) => (
                <li key={di} data-part="legend-item" className="flex items-center gap-1">
                  <span data-part="dot" aria-hidden="true" className={`inline-block size-2 rounded-full ${pick(DOT, colors[di] ?? di)}`} />
                  {name}
                </li>
              ))}
            </ul>
          </div>
          <ChartSvg chart={chart} bars={k === BAR_CHART} colors={colors} wide={square} />
        </li>
      ))}
    </ul>
  )
}

// 다른 코드가 같은 이름이면 이름이 겹친다 — 줄 차례를 열쇠로
const roomList = (rooms: readonly InjRoom[]) => rooms.map((room, k) => <Room key={k} room={room} />)

// 읽는 법 한 줄(treat-rate AC-2562.2, 시안 mock3): 옅은 바탕 · accent 줄 없음. 첫 원장님 표 바로 앞. 글 = guide 그대로, 앞 '읽는 법'만 굵게
const GUIDE_SEP = ' · '
function Guide({ text }: { text: string }) {
  const cut = text.indexOf(GUIDE_SEP)
  return (
    <p data-part="guide" className="rounded-st-sm bg-st-canvas px-3 py-1.5 text-st-ink-2" style={size(10)}>
      {cut < 0 ? (
        text
      ) : (
        <>
          <span className="font-semibold text-st-ink">{text.slice(0, cut)}</span>
          {text.slice(cut)}
        </>
      )}
    </p>
  )
}

/** 1장 주차별 현황(REQ-8403). 요약 칸 일곱은 한 줄(AC-1904.5). 원장님 셋 이상이면 요약 장 + 원장님 표 장(treat-print AC-2551.2·2551.3) */
export function InjWeekPaper({ view }: { view: InjPaperView }) {
  const kpis = (
    <ul className="list-none grid grid-cols-7 gap-2">
      {view.kpis.map((kpi) => (
        <Kpi key={kpi.label} kpi={kpi} />
      ))}
    </ul>
  )
  const colors = view.rooms.map((room) => room.color)
  if (!split(view)) {
    return (
      <article data-paper="" data-print-inj="" data-sheet="week" aria-label={view.band.title} className={PAPER} style={PAPER_STYLE}>
        <Band band={view.band} />
        <div className={BODY}>
          {kpis}
          {view.rooms.length > 0 && <Guide text={view.guide} />}
          {roomList(view.rooms)}
          <Review review={view.review} />
          <Charts charts={view.charts} doctors={view.doctors} colors={colors} />
        </div>
        <Foot text={view.foot} no={pageNo(view, 1)} />
      </article>
    )
  }
  return (
    <>
      <article data-paper="" data-print-inj="" data-sheet="summary" aria-label={view.band.title} className={PAPER} style={PAPER_STYLE}>
        <Band band={view.band} />
        <div className={BODY}>
          {kpis}
          <Review review={view.review} />
          <Charts charts={view.charts} doctors={view.doctors} colors={colors} square />
        </div>
        <Foot text={view.foot} no={pageNo(view, 1)} />
      </article>
      {chunks(view.rooms, ROOMS_PER_SHEET).map((rooms, s) => (
        <article key={s} data-paper="" data-print-inj="" data-sheet="rooms" aria-label={`${view.band.title} · 원장님 표`} className={PAPER} style={PAPER_STYLE}>
          <Band band={view.band} />
          <div className={BODY}>
            {s === 0 && <Guide text={view.guide} />}
            {roomList(rooms)}
          </div>
          <Foot text={view.foot} no={pageNo(view, 2 + s)} />
        </article>
      ))}
    </>
  )
}

// ── 2장 ──────────────────────────────────────────────

const SIDE_CELL = 'px-3 py-1.5 text-right whitespace-nowrap first:text-left'

// 원장님 나란히(AC-8405.2): 원장님 칸 앞 색 점, 몫 칸 글 뒤 작은 막대(폭 = 몫)
function Side({ side }: { side: NonNullable<InjCompareView['side']> }) {
  return (
    <section data-part="side" aria-label={side.title}>
      <Head title={side.title} sub={side.sub} />
      <table className="mt-2 w-full border-collapse tabular-nums" style={size(12)}>
        <thead>
          <tr>
            {side.columns.map((column) => (
              <th key={column} scope="col" className={`${SIDE_CELL} bg-accent-soft font-semibold`}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {side.rows.map((row, r) => (
            <tr key={r} className="even:bg-st-canvas">
              {row.cells.map((td, k) => (
                <td key={k} className={k === 0 ? `${SIDE_CELL} font-semibold` : SIDE_CELL}>
                  {k === 0 ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Dot color={row.color} />
                      {td.text}
                    </span>
                  ) : td.dir !== undefined ? (
                    <Delta td={td} />
                  ) : (
                    td.text
                  )}
                  {td.bar !== undefined && (
                    <span aria-hidden="true" className="ml-1.5 inline-block h-1.5 w-13.5 overflow-clip rounded-full bg-st-line align-middle">
                      <span data-bar="" className={`block h-full rounded-full ${pick(DOT, row.color)}`} style={{ width: percent(td.bar) }} />
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Who({ name, color }: { name: string; color: number }) {
  return (
    <p data-part="who" className="flex min-w-0 items-center gap-1.5 font-semibold" style={size(11)}>
      <Dot color={color} />
      {name}
    </p>
  )
}

// 신환이 다시 왔나(AC-8405.3): 쌓은 막대 세 칸(8% 이상 칸만 글) · 큰 재방문율 · 명수 줄 · 이름표
function Fate({ fate }: { fate: InjCompareView['fate'] }) {
  return (
    <section data-part="fate" aria-label={fate.title}>
      <Head title={fate.title} sub={fate.sub} />
      {fate.empty !== null ? (
        <p className="mt-2 text-st-muted">{fate.empty}</p>
      ) : (
        <>
          <ul className="list-none mt-2 flex flex-col gap-3">
            {fate.rows.map((row) => (
              <li key={row.name} data-part="fate-row" className="grid grid-cols-[110px_1fr_96px] items-center gap-4">
                <Who name={row.name} color={row.color} />
                <div className="min-w-0">
                  <div className="flex h-7.5 overflow-clip rounded-st-sm bg-st-canvas">
                    {row.parts.map((part) => (
                      <span
                        key={part.kind}
                        data-part={part.kind}
                        className={`flex items-center justify-center overflow-clip font-semibold whitespace-nowrap ${FATE_PART[part.kind]}`}
                        style={{ ...size(11), width: percent(part.width) }}
                      >
                        {part.label}
                      </span>
                    ))}
                  </div>
                  <p data-part="fate-note" className="mt-1 text-st-muted" style={size(9.5)}>
                    {row.note}
                  </p>
                </div>
                <p data-part="big" className="text-right">
                  <span className="block font-semibold tabular-nums" style={size(22, 1.1)}>
                    {row.big}
                  </span>
                  <small className="text-st-muted" style={size(9)}>
                    {row.bigLabel}
                  </small>
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-st-muted" style={size(9.5)}>
            {fate.keys.map((key, k) => (
              <span key={key} data-part="key" className="inline-flex items-center gap-1">
                <i aria-hidden="true" className={`inline-block size-2.5 rounded-st-sm ${FATE_BG[k]}`} />
                {key}
              </span>
            ))}
            <span>{fate.note}</span>
          </p>
        </>
      )}
    </section>
  )
}

// 1회 신환 환자(AC-1905.1~1905.5): 신환이 다시 왔나와 같은 줄 모양(이름 110px · 쌓은 막대 둘 · 큰 글 96px, 명수 줄), 칸 이름표 없음, 줄 아래 작은 글은 늘
function Once({ once }: { once: InjCompareView['once'] }) {
  return (
    <section data-part="once" aria-label={once.title}>
      <Head title={once.title} sub={once.sub} />
      {once.empty !== null ? (
        <p className="mt-2 text-st-muted">{once.empty}</p>
      ) : (
        <ul className="list-none mt-2 flex flex-col gap-3">
          {once.rows.map((row, k) => (
            // 다른 코드가 같은 이름이면 이름이 겹친다 — 줄 차례를 열쇠로
            <li key={k} data-part="once-row" className="grid grid-cols-[110px_1fr_96px] items-center gap-4">
              <Who name={row.name} color={row.color} />
              <div className="min-w-0">
                <div className="flex h-7.5 overflow-clip rounded-st-sm bg-st-canvas">
                  {row.parts.map((part) => (
                    <span
                      key={part.kind}
                      data-part={part.kind}
                      className={`flex items-center justify-center overflow-clip font-semibold whitespace-nowrap ${onceTone(part.kind, row.color)}`}
                      style={{ ...size(11), width: percent(part.width) }}
                    >
                      {part.label}
                    </span>
                  ))}
                </div>
                <p data-part="once-note" className="mt-1 text-st-muted" style={size(9.5)}>
                  {row.note}
                </p>
              </div>
              <p data-part="big" className="text-right">
                <span className="block font-semibold tabular-nums" style={size(22, 1.1)}>
                  {row.big}
                </span>
                <small className="text-st-muted" style={size(9)}>
                  {row.bigLabel}
                </small>
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-st-muted" style={size(9.5)}>
        {once.note}
      </p>
    </section>
  )
}

// 치료한 날 vs 안 한 날 한 줄(AC-8405.4 · AC-1901.3): 막대 둘(안 한 날 = 같은 색 옅게) · 오른쪽 차이 꼬리표
function FeeRow({ row }: { row: InjFeeRow }) {
  const tone = toneOf(row.diff.dir)
  return (
    <li data-part="fee-row" className="grid grid-cols-[110px_1fr_120px] items-center gap-4">
      <Who name={row.name} color={row.color} />
      <div className="flex min-w-0 flex-col gap-1">
        {row.bars.map((bar) => (
          <div key={bar.label} data-part="fee-bar" className="grid grid-cols-[60px_1fr] items-center gap-2" style={size(10.5)}>
            <span className="text-st-muted">{bar.label}</span>
            <div className="relative h-5.5 overflow-clip rounded-st-sm bg-st-canvas">
              <span data-bar="" aria-hidden="true" className={`absolute inset-y-0 left-0 ${pick(DOT, row.color)}${bar.soft ? ' opacity-35' : ''}`} style={{ width: percent(bar.width) }} />
              <span
                className={`relative flex h-full items-center px-2 font-semibold whitespace-nowrap tabular-nums ${!bar.soft && bar.width >= ON_BAR ? 'text-surface' : 'text-st-ink'}`}
                style={size(11)}
              >
                {bar.text}
              </span>
            </div>
          </div>
        ))}
      </div>
      <p data-part="diff" className="text-right">
        <span data-part="pill" className={`inline-block rounded-full px-3 py-0.5 font-semibold tabular-nums ${TONE_PILL[tone]}`} style={size(13)}>
          {row.diff.text}
        </span>
        {row.diff.note !== null && (
          <small className="mt-0.5 block text-st-muted" style={size(9)}>
            {row.diff.note}
          </small>
        )}
      </p>
    </li>
  )
}

function Fee({ fee }: { fee: InjCompareView['fee'] }) {
  return (
    <section data-part="fee" aria-label={fee.title}>
      <Head title={fee.title} sub={fee.sub} />
      {fee.empty !== null ? (
        <p className="mt-2 text-st-muted">{fee.empty}</p>
      ) : (
        <>
          <ul className="list-none mt-2 flex flex-col gap-3">
            {fee.rows.map((row) => (
              <FeeRow key={row.name} row={row} />
            ))}
          </ul>
          {fee.note !== null && (
            <p className="mt-1.5 text-st-muted" style={size(9.5)}>
              {fee.note}
            </p>
          )}
        </>
      )}
    </section>
  )
}

/** 2장 원장님 비교(REQ-8405). 1장과 같은 보기를 받아 compare를 그린다. 차례 = 나란히 → 신환 행방 → 1회 신환 환자 → 치료한 날(AC-1905.1) */
// 원장님 셋 이상이면 compare-a(나란히 · 신환 행방) + compare-b(1회 신환 · 진료비) 두 장(treat-print AC-2552.2)
export function InjComparePaper({ view }: { view: InjPaperView }) {
  const paper = view.compare
  const first = weekSheets(view) + 1
  const side = paper.side !== null && <Side side={paper.side} />
  if (!split(view)) {
    return (
      <article data-paper="" data-print-inj="" data-sheet="compare" aria-label={paper.band.title} className={PAPER} style={PAPER_STYLE}>
        <Band band={paper.band} />
        <div className={BODY_2}>
          {side}
          <Fate fate={paper.fate} />
          <Once once={paper.once} />
          <Fee fee={paper.fee} />
        </div>
        <Foot text={paper.foot} no={pageNo(view, first)} />
      </article>
    )
  }
  return (
    <>
      <article data-paper="" data-print-inj="" data-sheet="compare-a" aria-label={paper.band.title} className={PAPER} style={PAPER_STYLE}>
        <Band band={paper.band} />
        <div className={BODY_2}>
          {side}
          <Fate fate={paper.fate} />
        </div>
        <Foot text={paper.foot} no={pageNo(view, first)} />
      </article>
      <article data-paper="" data-print-inj="" data-sheet="compare-b" aria-label={`${paper.band.title} · 이어서`} className={PAPER} style={PAPER_STYLE}>
        <Band band={paper.band} />
        <div className={BODY_2}>
          <Once once={paper.once} />
          <Fee fee={paper.fee} />
        </div>
        <Foot text={paper.foot} no={pageNo(view, first + 1)} />
      </article>
    </>
  )
}

// ── 원장님별 치료율 ──────────────────────────────────────

// 병원 전체 줄: 원장님 표 총합 줄과 같은 모양(굵게 · 위 선 · 옅은 파랑)
const RATE_TOTAL = 'border-t border-st-line-2 bg-accent-soft font-semibold'
const RATE_KINDS = ['신환', '재진'] as const

// 이름 칸: 원장님은 색 점 + 굵은 이름, 병원 전체는 굵은 글만(색 점 없음)
function NameCell({ name, color, total }: { name: string; color: number; total: boolean }) {
  return (
    <td className={`${SIDE_CELL} font-semibold ${total ? RATE_TOTAL : ''}`}>
      {total ? (
        name
      ) : (
        <span className="inline-flex items-center gap-1.5">
          <Dot color={color} />
          {name}
        </span>
      )}
    </td>
  )
}

// 원장님별 치료율 절(treat-rate AC-2564.1): 절 제목 · 묶음마다 신환/재진 두 칸 표 · 표 아래 글
function RatesSection({ rate }: { rate: InjRateView }) {
  return (
    <section data-part="rates" aria-label={rate.title}>
      <Head title={rate.title} sub={rate.sub} />
      <table className="mt-2 w-full border-collapse tabular-nums" style={size(12)}>
        <thead>
          <tr>
            <th rowSpan={2} scope="col" className={`${SIDE_CELL} bg-accent-soft align-bottom font-semibold`}>
              원장님
            </th>
            {rate.groups.map((group, g) => (
              // 묶음 이름이 같을 수 있다 — 차례를 열쇠로
              <th key={g} colSpan={2} scope="colgroup" className="border-l border-surface bg-accent-soft px-3 pt-1.5 pb-0.5 text-center font-semibold">
                {group}
              </th>
            ))}
          </tr>
          <tr>
            {rate.groups.flatMap((_, g) =>
              RATE_KINDS.map((kind, k) => (
                <th
                  key={`${g}-${kind}`}
                  scope="col"
                  className={`bg-accent-soft px-3 pt-0.5 pb-1.5 text-right font-normal text-st-ink-2 ${k === 0 ? 'border-l border-surface' : ''}`}
                  style={size(11)}
                >
                  {kind}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {rate.rows.map((row, r) => (
            <tr key={r} className={row.total ? undefined : 'even:bg-st-canvas'}>
              <NameCell name={row.name} color={row.color} total={row.total} />
              {row.cells.map((cell, k) => (
                <td key={k} data-part="rate-cell" className={`px-3 py-1.5 text-right ${k % 2 === 0 ? 'border-l border-st-line' : ''} ${row.total ? RATE_TOTAL : ''}`}>
                  <span data-part="rate-value" className="block font-semibold" style={size(15, 1.25)}>
                    {cell.text}
                  </span>
                  {cell.sub !== null && (
                    <span data-part="rate-sub" className="block font-normal text-st-muted" style={size(9, 1.3)}>
                      {cell.sub}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p data-part="rate-note" className="mt-2 text-st-muted" style={size(9.5)}>
        {rate.note}
      </p>
    </section>
  )
}

// ── 신환 따라가기 ──────────────────────────────────────

// 신환 따라가기 줄 하나(treat-cohort AC-2575.1, 시안 mock3 FollowSection): 전환율 칸 = 글 + 옆 얇은 막대(원장님 색 · 병원 전체 진한 회색) + 아래 작은 글
function CohortRowView({ row }: { row: InjCohortRow }) {
  return (
    <tr className={row.total ? undefined : 'even:bg-st-canvas'}>
      <NameCell name={row.name} color={row.color} total={row.total} />
      {row.cells.map((td, k) => (
        <td key={k} className={`${SIDE_CELL} ${row.total ? RATE_TOTAL : ''}`}>
          {td.text}
          {td.bar !== undefined && (
            <span aria-hidden="true" className="ml-1.5 inline-block h-1.5 w-13.5 overflow-clip rounded-full bg-st-line align-middle">
              <span data-bar="" className={`block h-full rounded-full ${row.total ? 'bg-st-ink-2' : pick(DOT, row.color)}`} style={{ width: percent(td.bar) }} />
            </span>
          )}
          {td.sub !== undefined && (
            <span className="block font-normal text-st-muted" style={size(9.5, 1.3)}>
              {td.sub}
            </span>
          )}
        </td>
      ))}
    </tr>
  )
}

// 신환 따라가기 절(treat-cohort AC-2575.1 · cohort-repeat AC-2595.1): 절 제목 · (집계 중 한 줄) · 표 · 표 아래 글 · 작은 표. 숫자가 없는 장(missing)은 표 대신 옅은 바탕 글 상자
// 종이 안이라 네 변 테두리 없이 옅은 바탕만(상자 안 상자 금지, 이 파일 머리 규칙)
function CohortSection({ cohort }: { cohort: InjCohortView }) {
  return (
    <section data-part="cohort" aria-label={cohort.title}>
      <Head title={cohort.title} sub={cohort.sub} />
      {cohort.missing !== null ? (
        <div data-part="cohort-missing" className="mt-2 rounded-st-sm bg-st-canvas px-4 py-3">
          <h4 className="font-semibold" style={size(12)}>
            {cohort.missing.title}
          </h4>
          <p className="mt-0.5 text-st-ink-2" style={size(10.5)}>
            {cohort.missing.text}
          </p>
        </div>
      ) : (
        <>
          {cohort.partial !== null && (
            <p data-part="cohort-partial" className="mt-1 text-st-muted" style={size(10)}>
              {cohort.partial}
            </p>
          )}
          <CohortTable part="cohort-table" columns={cohort.columns} rows={cohort.rows} />
          <p data-part="cohort-note" className="mt-2 text-st-muted" style={size(9.5)}>
            {cohort.note}
          </p>
          {cohort.repeat !== null && <CohortRepeatPart repeat={cohort.repeat} />}
        </>
      )}
    </section>
  )
}

// 신환 따라가기 표(큰 표 · 작은 표 같은 모양): 머리 칸 옅은 남색 바탕 · 굵게, 몸 줄은 CohortRowView
function CohortTable({ part, columns, rows }: { part: string; columns: string[]; rows: InjCohortRow[] }) {
  return (
    <table data-part={part} className="mt-2 w-full border-collapse tabular-nums" style={size(12)}>
      <thead>
        <tr>
          {columns.map((column, k) => (
            // 칸 이름이 같을 수 있다 — 차례를 열쇠로
            <th key={k} scope="col" className={`${SIDE_CELL} bg-accent-soft font-semibold`}>
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <CohortRowView key={r} row={row} />
        ))}
      </tbody>
    </table>
  )
}

// 작은 표 '첫날 묶음 받은 신환 — 다시 묶음 하러 왔나'(cohort-repeat AC-2595.1, 시안 mock5): h4 · 표 · 표 아래 옅은 글.
// 숫자가 없는 장(이 기능 전 저장본)은 표 대신 옅은 글 한 줄 — 바탕 없이(상자 안 상자 금지)
function CohortRepeatPart({ repeat }: { repeat: InjCohortRepeat }) {
  return (
    <div data-part="cohort-repeat" className="mt-3">
      <h4 className="font-semibold" style={size(11.5)}>
        {repeat.title}
      </h4>
      {repeat.missing !== null ? (
        <p data-part="cohort-repeat-missing" className="mt-1 text-st-muted" style={size(10.5)}>
          {repeat.missing}
        </p>
      ) : (
        <>
          <CohortTable part="cohort-repeat-table" columns={repeat.columns} rows={repeat.rows} />
          <p data-part="cohort-repeat-note" className="mt-2 text-st-muted" style={size(9.5)}>
            {repeat.note}
          </p>
        </>
      )}
    </div>
  )
}

// 함께 담기 장 몸: 두 절 사이 20px(시안 mock3)
const BODY_PAIR = 'flex flex-col gap-5 px-6 pt-4 pb-3'

/**
 * 원장님별 치료율 장(+ 신환 따라가기). 함께 담기면 article 하나, 아니면 둘(rates · cohort)
 * treat-rate REQ-2564 · treat-cohort REQ-2575, 시안 mock3(함께 담기) · mock2(따로 한 장). 두 장 모두 아래 띠는 선과 쪽 번호만(계산 글 없음)
 */
export function InjRatePaper({ view, rate, cohort }: { view: InjPaperView; rate: InjRateView; cohort: InjCohortView }) {
  const last = injSheetCount(view)
  if (combine(view)) {
    // AC-2575.2: 머리 띠 제목만 ' · 신환 따라가기'를 더하고 꼬리표 · 오른쪽 두 줄은 원장님별 치료율 그대로
    const band: InjBand = { ...rate.band, title: `${rate.band.title} · ${cohort.title}` }
    return (
      <article data-paper="" data-print-inj="" data-sheet="rates" aria-label={band.title} className={PAPER} style={PAPER_STYLE}>
        <Band band={band} />
        <div className={BODY_PAIR}>
          <RatesSection rate={rate} />
          <CohortSection cohort={cohort} />
        </div>
        <Foot no={`${last} / ${last}`} />
      </article>
    )
  }
  // AC-2575.3 · AC-2595.2: 원장님 셋 이상 — 원장님별 치료율 장(treat-rate 그대로) 다음 신환 따라가기 한 장
  return (
    <>
      <article data-paper="" data-print-inj="" data-sheet="rates" aria-label={rate.band.title} className={PAPER} style={PAPER_STYLE}>
        <Band band={rate.band} />
        <div className={BODY}>
          <RatesSection rate={rate} />
        </div>
        <Foot no={`${last - 1} / ${last}`} />
      </article>
      <article data-paper="" data-print-inj="" data-sheet="cohort" aria-label={cohort.band.title} className={PAPER} style={PAPER_STYLE}>
        <Band band={cohort.band} />
        <div className={BODY_2}>
          <CohortSection cohort={cohort} />
        </div>
        <Foot no={`${last} / ${last}`} />
      </article>
    </>
  )
}
