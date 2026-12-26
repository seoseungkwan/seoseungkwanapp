'use client'

import { useState, type SyntheticEvent } from 'react'
import { Tip } from '@/components/cashbook/parts/Tip'
import { ds } from '@/components/ui/classes'
import { monthName, monthShort, ratioText, shortWon } from '@/lib/cashbook/format'
import type { MonthSum } from '@/types/cashbook'
import { moneyText, Section, SIDE, spentOf, UNKNOWN } from './bits'

// 여섯 달 막대와 재료비 비율 선(specs/cashbook AC-13508.2 · AC-13508.5, design.md §6, 시안 .plot · .line).
// 막대 · 점은 단추라 키보드로도 가고, 이름에 그 달 숫자가 있다(축 글자는 화면 읽기에서 뺀다). 모르는 달은 0으로 그리지 않고 막대 · 점을 비우고 선을 끊는다

const STEPS = [1, 2, 2.5, 5, 10]

/** 0에서 시작하는 눈금. 간격은 1 · 2 · 2.5 · 5 × 10ⁿ 정수, 다섯 칸 안에 max가 들어간다 */
function axisTicks(max: number): number[] {
  const need = Math.max(1, max / 5)
  const power = 10 ** Math.floor(Math.log10(need))
  const step = STEPS.map((s) => s * power).find((s) => s >= need && Number.isInteger(s)) ?? 10 * power
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, i) => i * step)
}

/** 올리거나 초점이 간 달과 말풍선 자리(그림 왼쪽에서 px) */
function useTip() {
  const [tip, setTip] = useState<{ month: string; x: number } | null>(null)
  const hide = () => setTip(null)
  const showAt = (month: string, place: (el: HTMLElement) => number) => {
    const show = (event: SyntheticEvent<HTMLElement>) => setTip({ month, x: place(event.currentTarget) })
    return { onMouseEnter: show, onFocus: show, onMouseLeave: hide, onBlur: hide }
  }
  return { tip, hide, showAt }
}

function Grid({ ticks, text }: { ticks: readonly number[]; text(tick: number): string }) {
  const top = ticks[ticks.length - 1]
  return (
    <div aria-hidden="true">
      {ticks.map((tick) => (
        <div key={tick} className={`absolute inset-x-0 h-px ${tick === 0 ? 'bg-line-strong' : 'bg-line'}`} style={{ bottom: `${(tick / top) * 100}%` }}>
          <span data-tick className="absolute -top-2 right-full mr-2 text-caption whitespace-nowrap text-muted">
            {text(tick)}
          </span>
        </div>
      ))}
    </div>
  )
}

type ChartProps = { months: readonly MonthSum[]; selected: string }

const LEGEND = [
  { name: '들어온 돈', mark: 'bg-accent' },
  { name: '나간 돈', mark: 'bg-warning' },
]
const Legend = () => (
  <ul className="flex list-none gap-4 text-caption text-ink-2">
    {LEGEND.map(({ name, mark }) => (
      <li key={name} className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className={`size-2.5 ${mark}`} />
        {name}
      </li>
    ))}
  </ul>
)

export function MoneyBars({ months, selected, onMonth }: ChartProps & { onMonth(month: string): void }) {
  const { tip, hide, showAt } = useTip()
  const max = Math.max(0, ...months.flatMap((m) => [m.income ?? 0, m.out]))
  const ticks = axisTicks(max)
  const top = ticks[ticks.length - 1]
  const over = months.find((m) => m.month === tip?.month)
  return (
    <Section title="달마다 들어온 돈과 나간 돈" side={<Legend />}>
      {max === 0 ? (
        <p className="py-2 text-body text-muted">아직 보여 줄 달이 없어요.</p>
      ) : (
        <>
          <div className="relative mt-3 ml-16 h-55">
            <Grid ticks={ticks} text={(tick) => (tick === 0 ? '0' : shortWon(tick))} />
            <div className="absolute inset-0 flex">
              {months.map((m) => {
                const out = spentOf(m)
                return (
                  <button
                    key={m.month}
                    type="button"
                    aria-pressed={m.month === selected}
                    aria-label={`${monthShort(m.month)} 들어온 돈 ${moneyText(m.income)}, 나간 돈 ${moneyText(out)}, 남은 돈 ${moneyText(m.left)}`}
                    {...showAt(m.month, (el) => el.offsetLeft + el.offsetWidth / 2)}
                    onClick={() => {
                      hide() // 더 앞 달이면 여섯 달이 옮겨 가 말풍선 자리가 어긋난다
                      onMonth(m.month)
                    }}
                    className={`flex min-w-0 flex-1 cursor-pointer items-end justify-center gap-0.5 hover:bg-accent/5 focus-visible:bg-accent/5 ${ds.focusRing}`}
                  >
                    {m.income === null ? null : <span data-bar className="w-1/4 max-w-6 bg-accent" style={{ height: `${(m.income / top) * 100}%` }} />}
                    {out === null ? null : <span data-bar className="w-1/4 max-w-6 bg-warning" style={{ height: `${(out / top) * 100}%` }} />}
                  </button>
                )
              })}
            </div>
            {tip && over ? (
              <Tip
                x={tip.x}
                title={monthName(over.month)}
                rows={[
                  { name: '들어온 돈', value: moneyText(over.income), tone: 'in' },
                  { name: '나간 돈', value: moneyText(spentOf(over)), tone: 'out' },
                  { name: '남은 돈', value: moneyText(over.left) },
                ]}
              />
            ) : null}
          </div>
          <div aria-hidden="true" className="mt-1.5 ml-16 flex text-center text-caption text-muted">
            {months.map((m, i) => (
              <p key={m.month} data-month className="min-w-0 flex-1">
                <span className={m.month === selected ? 'text-ink' : ''}>{monthShort(m.month)}</span>{' '}
                {/* 폰은 칸이 좁아 옆 숫자와 붙는다 → 한 칸씩 걸러 한 줄 아래에 */}
                <b className={`mt-1 ${i % 2 === 1 ? 'not-print:max-md:mt-5' : ''} block font-semibold ${m.month === selected ? 'text-ink' : 'text-ink-2'}`}>{m.left === null ? UNKNOWN : shortWon(m.left)}</b>
              </p>
            ))}
          </div>
          <p className="mt-1.5 text-caption text-muted">달 아래 숫자는 남은 돈(원)이에요.</p>
        </>
      )}
    </Section>
  )
}

export function RatioLine({ months, selected }: ChartProps) {
  const { tip, showAt } = useTip()
  const known = months.flatMap(({ ratio }) => ratio ?? [])
  const ticks = axisTicks(Math.max(0, ...known))
  const top = ticks[ticks.length - 1]
  const left = (i: number) => ((i + 0.5) / months.length) * 100
  const up = (ratio: number) => 100 - (ratio / top) * 100
  // 모르는 달에서 끊는다
  const runs = months.reduce<string[][]>(
    (all, { ratio }, i) => {
      if (ratio === null) all.push([])
      else all[all.length - 1].push(`${left(i)},${up(ratio)}`)
      return all
    },
    [[]],
  )
  const over = months.find((m) => m.month === tip?.month)
  return (
    <Section title="재료비 비율" side={<p className={SIDE}>재료비 ÷ 매출. 100원 벌 때 재료에 쓴 돈이에요.</p>}>
      {known.length === 0 ? (
        <p className="py-2 text-body text-muted">매출과 재료비가 들어온 달부터 보여요.</p>
      ) : (
        <>
          <div className="relative mt-6 ml-12 h-45">
            <Grid ticks={ticks} text={(tick) => (tick % 10 === 0 ? `${tick / 10}%` : ratioText(tick))} />
            <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full">
              {runs
                .filter((run) => run.length > 1)
                .map((run) => (
                  <polyline key={run[0]} points={run.join(' ')} fill="none" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" className="stroke-accent" />
                ))}
            </svg>
            {months.map(({ month, ratio }, i) =>
              ratio === null ? null : (
                <button
                  key={month}
                  type="button"
                  aria-label={`${monthShort(month)} 재료비 비율 ${ratioText(ratio)}`}
                  {...showAt(month, (el) => el.offsetLeft)}
                  className={`absolute grid size-7 -translate-1/2 place-items-center rounded-control ${ds.focusRing}`}
                  style={{ left: `${left(i)}%`, top: `${up(ratio)}%` }}
                >
                  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
                    <circle cx="7" cy="7" r="6" strokeWidth="2" className="fill-accent stroke-surface" />
                  </svg>
                  <span className={`absolute bottom-6 left-1/2 -translate-x-1/2 bg-surface px-0.5 text-caption ${month === selected ? 'font-semibold text-ink' : 'text-ink-2'}`}>
                    {ratioText(ratio)}
                  </span>
                </button>
              ),
            )}
            {tip && over ? (
              <Tip
                x={tip.x}
                title={monthName(over.month)}
                rows={[
                  { name: '재료비', value: moneyText(over.material) },
                  { name: '매출', value: moneyText(over.sales) },
                  { name: '비율', value: ratioText(over.ratio) },
                ]}
              />
            ) : null}
          </div>
          <div aria-hidden="true" className="mt-1.5 ml-12 flex text-center text-caption text-muted">
            {months.map(({ month }) => (
              <p key={month} className={`min-w-0 flex-1 ${month === selected ? 'text-ink' : ''}`}>
                {monthShort(month)}
              </p>
            ))}
          </div>
        </>
      )}
    </Section>
  )
}
