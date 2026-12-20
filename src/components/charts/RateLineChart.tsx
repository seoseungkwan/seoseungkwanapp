import type { CSSProperties } from 'react'
import { percentOf, truncatedOne } from './format'
import { niceScale } from './scale'
import { plotY, SIZE, STATE_TEXT, tickText, TrendLine, type ChartTrend } from './StackedBarChart'

// 총환자 대비 꺾은선 (group-exclude REQ-3709 AC-3709.4·AC-3709.8, design.md '그래프 부품'). 모양은 승인 시안 docs/mockups/group-exclude/index.html의 polyline·.dot이다.
// 틀은 StackedBarChart compact와 같다: '(%)' 단위 줄, niceScale 눈금(짝수 번째만), 가로 눈금선, 아래 기간 글자(thinLabels면 휴대폰에서 하나 걸러).
// 선: 값 있는 점을 차례로 잇는 accent 2px polyline(값 없는 칸은 건너 이음). 그림 칸을 채우는 svg(viewBox 0 0 {칸 수} 100, 늘려 맞춤, 굵기는 그대로).
// 점: 칸마다 HTML 자리(bottom %) 안 8px 원(accent 면 + 2px surface 테두리). 원 모양은 svg circle이 준다(모서리 클래스는 토큰 둘뿐이라 둥근 클래스를 쓰지 않는다).
// dense가 아니면 점 위에 'x.x%'(소수 첫째 자리까지 버림). 추세선은 막대 그림과 같은 TrendLine이고 눈금은 점 값으로만 잡는다.
// 그림 전체는 꾸밈(aria-hidden)이고 숫자는 sr-only 표 '기간 | 총환자 대비 | 상태'가 준다(값 없으면 '–'). 서버에서 그대로 그린다(훅·움직임 없음). 색은 토큰 클래스로만 준다
// 시안 B 그래프(ui-mockb AC-17205.4 · design.md §5 '그래프'): 늘려 맞춘 그림(viewBox + non-scaling-stroke)을 그만두고, 값 있는 점끼리 잇는 선분(<line>)을
// 끝점 %로 그린다(브라우저가 실제 px로 풀어 그리므로 pathLength 대시가 화면 길이와 같아 선 긋기가 토막 나지 않는다). 선분마다 3.3 굵기 · 둥근 끝 · data-draw(pathLength 1),
// 시작은 앞 선분부터 차례로(--draw-at), 빛은 svg의 data-line-grad. 그라데이션 · 흰 빛 꼬리는 그리지 않는다(이 폴더는 id · url(#) · 훅을 쓰지 않음).
// 말풍선(CSS만, 훅 없음): 점 칸에 마우스를 대면 세로 점선 + 강조 점 + 말풍선(data-tip, '기간　값'). 마지막 점의 세로 점선 · 강조 점은 처음부터 보이고 다른 칸에 대면 숨는다

// value: 총환자 대비 %(0~100). null = 총환자 0인 칸(점 없음)
export type RatePoint = { key: string; label: string; rangeLabel: string; value: number | null; partial: boolean }

type Props = {
  title: string
  points: RatePoint[]
  trend?: ChartTrend | null
  dense?: boolean
  thinLabels?: boolean
}

const size = SIZE.sm
const rateText = (value: number) => `${truncatedOne(value)}%`
const pct = (v: number) => `${Number(v.toFixed(2))}%`
const DRAW_AT = 380
const DRAW_SPAN = 680
// 말풍선 · 강조 점(시안 .chart-tip · .crosshair)
const TIP =
  'pointer-events-none absolute bottom-full left-0 z-10 mb-3.5 hidden whitespace-nowrap rounded-control border border-accent-rim bg-tip-bg px-2.75 py-1.75 text-small font-semibold text-ink group-hover/hit:block'
const CROSS = 'pointer-events-none absolute bottom-0 left-1/2 w-0 border-l border-dashed border-accent'
const CROSS_LAST = `${CROSS} block group-has-[[data-hit]:hover]/plot:hidden group-hover/hit:block!`
const CROSS_REST = `${CROSS} hidden group-hover/hit:block`

export function RateLineChart({ title, points, trend = null, dense = false, thinLabels = false }: Props) {
  const valued = points.flatMap((point, at) => (point.value === null ? [] : [{ at, value: point.value }]))
  const scale = niceScale(Math.max(0, ...valued.map((p) => p.value)))
  const ticks = scale.ticks.filter((_, i) => i % 2 === 0)
  // 선분: 값 있는 점 사이(값 없는 칸은 건너 이음), 끝점 = 칸 가운데 x % · plotY %
  const x = (at: number) => pct(((at + 0.5) / points.length) * 100)
  const segments = valued.slice(1).map((to, i) => ({ from: valued[i]!, to }))
  const step = segments.length > 0 ? DRAW_SPAN / segments.length : 0
  const lastAt = valued.at(-1)?.at ?? -1
  const tipSide = (at: number) => (points.length > 1 && at === 0 ? '-translate-x-[12%]' : points.length > 1 && at === points.length - 1 ? '-translate-x-[88%]' : '-translate-x-1/2')

  return (
    <div>
      <div aria-hidden="true" className="tabular-nums">
        <p className="text-caption text-muted">(%)</p>
        <div className={`flex ${size.gap}`}>
          <div className={`relative shrink-0 ${size.axis}`}>
            {ticks.map((t) => (
              <span
                key={t}
                className="absolute right-2 translate-y-1/2 whitespace-nowrap text-caption text-muted"
                style={{ bottom: `${percentOf(t, scale.max)}%` }}
              >
                {tickText(t)}
              </span>
            ))}
          </div>
          <div className={`relative min-w-0 flex-1 ${size.plot}`}>
            {ticks.map((t) => (
              <div
                key={t}
                className={`absolute inset-x-0 h-px ${t === 0 ? 'bg-line-strong' : 'bg-line'}`}
                style={{ bottom: `${percentOf(t, scale.max)}%` }}
              />
            ))}
            {segments.length > 0 && (
              <svg aria-hidden="true" data-line-grad="" className="absolute inset-0 size-full overflow-visible">
                {segments.map(({ from, to }, i) => (
                  <line
                    key={`${from.at}-${to.at}`}
                    data-draw=""
                    pathLength={1}
                    x1={x(from.at)}
                    y1={pct(plotY(from.value, scale.max))}
                    x2={x(to.at)}
                    y2={pct(plotY(to.value, scale.max))}
                    strokeWidth="3.3"
                    strokeLinecap="round"
                    className="stroke-accent"
                    style={{ '--draw-at': `${Math.round(DRAW_AT + i * step)}ms` } as CSSProperties}
                  />
                ))}
              </svg>
            )}
            {trend && <TrendLine trend={trend} cells={points.length} max={scale.max} />}
            <div className="group/plot absolute inset-0 flex">
              {points.map((point, at) => (
                <div key={point.key} data-hit="" className="group/hit relative h-full min-w-0 flex-1">
                  {point.value !== null && (
                    <div className="absolute inset-x-0 h-0" style={{ bottom: `${percentOf(point.value, scale.max)}%` }}>
                      <svg
                        aria-hidden="true"
                        width="8"
                        height="8"
                        viewBox="0 0 8 8"
                        className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2"
                      >
                        <circle cx="4" cy="4" r="3" strokeWidth="2" className="fill-accent stroke-surface" />
                      </svg>
                      {!dense && (
                        <span className="absolute bottom-0 left-1/2 mb-1.5 -translate-x-1/2 whitespace-nowrap text-caption text-ink-2">
                          {rateText(point.value)}
                        </span>
                      )}
                    </div>
                  )}
                  {/* 세로 점선 + 강조 점 + 말풍선: 점 위에 덮어 그린다 */}
                  {point.value !== null && (
                    <span data-cross="" className={at === lastAt ? CROSS_LAST : CROSS_REST} style={{ height: `${percentOf(point.value, scale.max)}%` }}>
                      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" className="absolute top-0 left-0 -translate-x-1/2 -translate-y-1/2">
                        <circle cx="9" cy="9" r="8.5" className="fill-accent opacity-20" />
                        <circle cx="9" cy="9" r="5" strokeWidth="2" className="fill-accent stroke-surface" />
                      </svg>
                      <span data-tip="" className={`${TIP} ${tipSide(at)}`}>
                        {`${point.rangeLabel}　${rateText(point.value)}`}
                      </span>
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className={`flex ${size.labels}`}>
          {points.map((point, i) => (
            <div key={point.key} className="min-w-0 flex-1 text-center text-caption text-muted">
              <p className={thinLabels && i % 2 === 1 ? 'mt-2 max-md:invisible' : 'mt-2'}>{point.label}</p>
            </div>
          ))}
        </div>
      </div>
      {/* 표의 sr-only만으로는 1px 제한이 안 먹어 줄 수만큼 길어진다. 감싼 칸이 잘라 준다(StackedBarChart와 같다, AC-601.18) */}
      <div className="sr-only">
        <table className="sr-only">
          <caption>{`${title} (%)`}</caption>
          <thead>
            <tr>
              <th scope="col">기간</th>
              <th scope="col">총환자 대비</th>
              <th scope="col">상태</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.key}>
                <th scope="row">{point.rangeLabel}</th>
                <td>{point.value === null ? '–' : rateText(point.value)}</td>
                <td>{STATE_TEXT[point.partial ? 'partial' : 'complete']}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
