'use client'

import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { PlanCounts } from '@/types/patients'
import { AVG_SPANS, avgMonths, type AvgSpan } from './planAverage'
import { Segment } from './PlanSegment'
import { SMALL_TEXT_BUTTON } from './ReservationTool'
import { spreadOf, spreadTables } from './weekdaySpread'

// 다음 날짜 요일(spec fu-weekday REQ-15902). 지난달까지 꽉 찬 달의 날마다 수(next)로 표 셋을 그린다.
// 환자 값은 없다: 날마다의 수(원장님을 골랐으면 그 원장님 것)만 쓴다. 다 읽기 전에는 표 대신 읽는 중 · 오류 글이다

const LEAD = '진료 본 날 차트에 적은 다음 날짜가 어느 요일로 잡혔는지 세었어요. 한 분이 그날 날짜를 여럿 받았으면 가장 이른 날 하나만 세요. 치료만 받으러 오실 날은 세지 않아요.'
const READING = '요일을 세려고 비트에서 지난 기록을 읽는 중이에요'
const FAILED = '이 기간을 다 읽지 못했어요.'
const NOTE = '진료 본 분은 차트에 글이 있는 진료만 세고, 하루 평균은 그 요일에 진료가 있던 날로 나눴어요. 원장님을 고르면 그 원장님이 적은 다음 날짜만 세요.'
const TH_NUM = ds.table.th.replace('text-left', 'text-right')

/** % 칸 바탕 네 단계(ui-glow AC-17118.3): 옅음 → 진함. 옛 섞은 색(5~32%)에 가까운 단계를 고른다. Tailwind가 소스 글자에서 찾게 통째로 적는다 */
export const NEXT_SHADES = ['bg-accent/10', 'bg-accent/15', 'bg-accent/20', 'bg-accent/30'] as const

/** % 칸 바탕: 클수록 진하다(5% 아래 · % 칸이 아니면 없음) */
export const shadeOf = (text: string): (typeof NEXT_SHADES)[number] | null => {
  const hit = /^(\d+(?:\.\d+)?)%$/.exec(text)
  if (hit === null) return null
  const p = Number(hit[1])
  if (p < 5) return null
  return NEXT_SHADES[p < 20 ? 0 : p < 30 ? 1 : p < 45 ? 2 : 3]
}

function SpreadTable({ name, heads, rows, from }: { name: string; heads: string[]; rows: string[][]; from: number }) {
  return (
    <div className={`${ds.table.wrap} mt-2 max-w-240`}>
      <table aria-label={name} className={ds.table.table}>
        <thead>
          <tr>
            {heads.map((head, i) => (
              <th key={head} scope="col" className={`${i === 0 ? ds.table.th : TH_NUM} ${i === from ? 'border-l border-line-strong' : ''}`}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, ...cells]) => (
            <tr key={label} className={ds.table.row}>
              <th scope="row" className={`${ds.table.td} text-left font-semibold`}>
                {label}
              </th>
              {cells.map((text, i) => (
                <td key={heads[i + 1]} className={`${ds.table.tdNum} ${i + 1 === from ? 'border-l border-line-strong' : ''} ${(i + 1 >= from && shadeOf(text)) || ''}`}>
                  {text}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function NextDays({
  months,
  today,
  span,
  onSpan,
  reading,
  error,
  retry,
}: {
  months: PlanCounts['months']
  today: string
  span: AvgSpan
  onSpan(span: AvgSpan): void
  reading: PlanCounts['reading']
  /** 기간 달(과 그 뒤 달)을 못 읽은 번호 */
  error: string | null
  retry(): void
}) {
  const list = avgMonths(today, span)
  const spread = spreadOf(months, list)
  const tables = spread && spreadTables(spread)
  const title = `${Number(list[0]!.slice(0, 4))}년 ${Number(list[0]!.slice(5))}월 ~ ${list[0]!.slice(0, 4) === list.at(-1)!.slice(0, 4) ? '' : `${Number(list.at(-1)!.slice(0, 4))}년 `}${Number(list.at(-1)!.slice(5))}월 다음 날짜 요일`
  return (
    <section className="mt-4 min-w-0">
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
        <h3 className="text-subtitle font-semibold text-ink">{title}</h3>
        <Segment<AvgSpan> label="기간" options={AVG_SPANS} value={span} onPick={onSpan} />
      </div>
      <p className="mt-1.5 max-w-240 text-small text-muted">{LEAD}</p>
      {tables === null && error !== null && (
        <p role="alert" className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-2">
          <Icon name="stop" size={14} className="shrink-0 text-negative" />
          <span>{FAILED}</span>
          <span className="text-caption text-ink-2">오류 번호 {error}</span>
          <button type="button" className={SMALL_TEXT_BUTTON} onClick={retry}>
            다시 읽기
          </button>
        </p>
      )}
      {tables === null && error === null && (
        <p role="status" className="mt-3 text-small font-semibold text-ink">
          {READING}
          {reading !== null && reading.total > 0 && <span className="text-accent-strong">{` ${Math.min(reading.done + 1, reading.total)}/${reading.total}`}</span>}
        </p>
      )}
      {tables !== null && (
        <>
          <h4 className="mt-6 text-body font-semibold text-ink">진료 본 요일마다 다음 날짜 요일</h4>
          <p className="mt-0.5 text-small text-muted">가로 한 줄이 100%예요. 예: 토요일에 진료 본 분 가운데 다음 날짜가 월요일인 분이 몇 %인지.</p>
          <SpreadTable name="진료 본 요일마다 다음 날짜 요일" heads={tables.first.heads} rows={tables.first.rows} from={3} />
          <h4 className="mt-6 text-body font-semibold text-ink">요일마다 잡힌 분은 언제 진료 본 분인가</h4>
          <p className="mt-0.5 text-small text-muted">가로 한 줄이 100%예요. 예: 월요일로 잡힌 분 가운데 지난 월요일에 진료 본 분이 몇 %인지.</p>
          <SpreadTable name="요일마다 잡힌 분은 언제 진료 본 분인가" heads={tables.second.heads} rows={tables.second.rows} from={2} />
          {tables.say !== null && <p className="mt-2.5 max-w-240 rounded-control bg-canvas px-3.5 py-2.5 text-small text-ink-2">{tables.say}</p>}
          <h4 className="mt-6 text-body font-semibold text-ink">진료 본 요일마다 며칠 뒤로 잡았나</h4>
          <p className="mt-0.5 text-small text-muted">가로 한 줄이 100%예요.</p>
          <SpreadTable name="진료 본 요일마다 며칠 뒤로 잡았나" heads={tables.third.heads} rows={tables.third.rows} from={1} />
          <p className="mt-3 max-w-240 text-small text-muted">{NOTE}</p>
        </>
      )}
    </section>
  )
}
