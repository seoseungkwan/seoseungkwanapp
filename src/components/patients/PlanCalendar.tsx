import { formatCount } from '@/components/charts/format'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import type { PlanCounts } from '@/types/patients'
import { calendarWeeks, countOf, isClosed, longName, markOf, monthTitle, restOf, stillMissed, within, type PlanPick, type PlanSide } from './planCount'
import { ChevLeft, ChevRight, NAV, SIDE_WORD, Swatch, UNIT_WORD, WEEK_HEAD } from './PlanPicker'

// 예정 인원 달력(spec plan-count AC-14907.4 · 14907.5, 시안 .cal). 칸에 진료 + 주사 수와 그 둘이 있고, 누르면 그 날로 간다.
// 쉬는 날(일요일 · 공휴일)은 이름만 있는 회색 칸이고, 예정이 있으면 보통 칸처럼 수를 보인다.
// 읽지 않은 달은 '–'다. 앞뒤 달 칸은 기다리지 않으므로 읽었을 때만 수를 보이고 아니면 날짜만 있다.
// 보는 쪽은 파란 바탕과 테두리, 비교할 쪽은 테두리만이고 화면 읽기에는 말로 붙는다(색만으로 나누지 않는다)

const CELL = 'flex h-19 w-full flex-col px-2 py-1 text-left'
const PRESS = 'cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const MARK: Record<PlanSide, string> = { a: 'bg-accent-soft inset-ring-2 inset-ring-accent', b: 'inset-ring-2 inset-ring-chart-prev' }

type Props = {
  pick: PlanPick
  today: string
  months: PlanCounts['months']
  onDay(day: string): void
  onTurn(month: string): void
}

export function PlanCalendar({ pick, today, months, onDay, onTurn }: Props) {
  const { cal } = pick
  const title = monthTitle(cal)
  const turn = (dir: -1 | 1) => {
    const to = addMonths(cal, dir)
    return (
      <button type="button" className={NAV} aria-label={`달력 ${dir < 0 ? '앞' : '다음'} 달`} disabled={!within('month', `${to}-01`, today)} onClick={() => onTurn(to)}>
        {dir < 0 ? <ChevLeft /> : <ChevRight />}
      </button>
    )
  }
  return (
    <section className="min-w-0">
      <div className="mb-2 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-subtitle font-semibold text-ink">{title}</h3>
        {turn(-1)}
        {turn(1)}
        <span className="flex-1" />
        <Legend />
      </div>
      {/* 폰에서는 하루 칸에 '안 오심'까지 다 들어가지 않는다: 줄이지 않고 달력만 옆으로 민다(phone-text AC-21704.11) */}
      <div className="not-print:max-md:relative not-print:max-md:overflow-x-auto">
        <table aria-label={title} className="w-full not-print:max-md:min-w-160 table-fixed border-collapse">
          <thead>
            <tr>
              {WEEK_HEAD.map((weekday) => (
                <th key={weekday} scope="col" className="h-7 px-2 text-left text-caption font-medium text-muted">
                  {weekday}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {calendarWeeks(cal).map((week) => (
              <tr key={week[0]}>
                {week.map((day) => (
                  <td key={day} className="border border-line p-0 align-top">
                    <DayCell day={day} pick={pick} today={today} months={months} onDay={onDay} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function DayCell({ day, pick, today, months, onDay }: Omit<Props, 'onTurn'> & { day: string }) {
  const { unit, cal } = pick
  const out = monthOf(day) !== cal
  const closed = isClosed(months, day)
  const rest = restOf(day)
  const count = countOf(months, day)
  // 한 달을 볼 때는 온 달이라 표시가 없다. 주를 볼 때 쉬는 날은 표시하지 않는다(시안). 하루로 고른 쉬는 날은 어디를 보는지 알게 표시한다
  const mark = unit === 'month' || (closed && unit === 'week') ? null : markOf(pick, day)
  const number = Number(day.slice(8))
  const date = (
    <span className="flex h-4.5 items-center gap-1 text-caption text-muted">
      {day === today ? (
        <>
          <b className={`inline-grid h-4.5 min-w-4.5 place-items-center rounded-float font-semibold ${ds.tone.badge}`}>{number}</b>오늘
        </>
      ) : (
        number
      )}
    </span>
  )
  if (closed || !within('day', day, today)) {
    return (
      <div className={`${CELL} text-caption text-muted ${mark !== null ? MARK[mark] : closed ? 'bg-canvas' : ''}`}>
        {date}
        {rest}
      </div>
    )
  }
  // 안 오심은 늦게 오신 분을 뺀 수다. 늦게 왔는지 모르면 보이지 않는다(spec fu-late AC-15802.2)
  const away = stillMissed(count) ?? 0
  const late = count?.late ?? 0
  const said = count === null ? '아직 세지 않았어요' : `진료 ${count.visit}명 주사 ${count.inject}명${away > 0 ? ` 안 오심 ${away}명` : ''}${late > 0 ? ` 늦게 오심 ${late}명` : ''}`
  return (
    <button
      type="button"
      className={`${CELL} ${PRESS} ${mark === null ? '' : MARK[mark]} ${mark === 'a' ? '' : 'hover:bg-canvas'}`}
      aria-label={`${longName('day', day, today)} ${rest ? `${rest} ` : ''}${said}${mark === null ? '' : `, ${SIDE_WORD[mark]} ${UNIT_WORD[unit]}`}`}
      onClick={() => onDay(day)}
    >
      {date}
      {count === null && !out && <span className="mt-px block text-lead font-semibold text-muted">–</span>}
      {count !== null && (
        <>
          <span className="mt-px flex items-baseline justify-between gap-1 whitespace-nowrap">
            <span className={`text-lead font-semibold ${out ? 'text-muted' : 'text-ink'}`}>{formatCount(count.visit + count.inject)}</span>
            {/* 그 뒤로도 안 오신 분(spec fu-late AC-15802.2) */}
            {away > 0 && <span className={`text-caption ${out ? 'text-muted' : 'text-negative'}`}>안 오심 {formatCount(away)}</span>}
          </span>
          <span className={`flex items-center gap-1 whitespace-nowrap text-caption ${out ? 'text-muted' : 'text-ink-2'}`}>
            <Swatch of="visit" small />
            <span className="mr-1">{formatCount(count.visit)}</span>
            <Swatch of="inject" small />
            {formatCount(count.inject)}
          </span>
        </>
      )}
    </button>
  )
}

/** 색 네모와 이름(시안 .lg): 진료 · 주사, 견주기에서는 비교할 쪽 이름까지 */
export function Legend({ base }: { base?: string }) {
  const item = 'inline-flex items-center gap-1.5'
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-1 text-caption text-muted">
      <span className={item}>
        <Swatch of="visit" />
        진료
      </span>
      <span className={item}>
        <Swatch of="inject" />
        주사
      </span>
      {base !== undefined && (
        <span className={item}>
          <Swatch of="b" />
          {base}
        </span>
      )}
    </p>
  )
}
