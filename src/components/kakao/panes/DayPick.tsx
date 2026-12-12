import Link from 'next/link'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { addDays, isYmd } from '@/lib/analytics/dates'
import { apptLabel, dayWord } from '@/lib/kakao/when'

// 보낼 카톡의 오실 날 고르기(spec kakao-alimtalk AC-11302.7, 시안 ?s=wait|waitday|waitnone). 모양은 대시보드 날짜 고르기(dashboard/live/DateControl)와 같다:
// [이전 날] · 날짜 글자 위에 투명하게 겹친 입력 · [다음 날] · 처음 날이 아닐 때 [내일로]. 지난 날은 없다(보낸 기록이 맡는다)

/** 예약 탭이 받는 1년 */
const MAX_DAYS = 366

const STEP = `grid size-8 cursor-pointer place-items-center rounded-control text-ink-2 ${ds.focusRing} not-disabled:hover:bg-canvas disabled:cursor-default disabled:text-line-strong`
const DATE =
  'relative inline-flex h-8 cursor-pointer items-center gap-1 rounded-control border border-line-strong px-2 text-body font-semibold text-ink transition hover:bg-canvas focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent'
// 달력 표시를 칸 전체로 넓혀 어디를 눌러도 달력이 열린다
const INPUT =
  'absolute inset-0 size-full cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:m-0 [&::-webkit-calendar-picker-indicator]:size-full [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:p-0'

export type DayPickProps = {
  today: string
  /** 보고 있는 오실 날 */
  day: string
  /** 처음 날(고르지 않았을 때 보이는 날) */
  home: string
  /** null = 고르기를 풀고 처음 날로 */
  onPick(day: string | null): void
  /** 보낸 기록 주소 */
  logHref: string
}

export function DayPick({ today, day, home, onPick, logHref }: DayPickProps) {
  const last = addDays(today, MAX_DAYS)
  // 지운 칸 · 치는 중의 없는 날 · 범위 밖은 고른 날을 바꾸지 않는다
  const pick = (next: string) => {
    if (isYmd(next) && next >= today && next <= last) onPick(next)
  }
  const near = day <= addDays(today, 1)

  return (
    <div role="group" aria-label="오실 날 고르기" className="flex flex-wrap items-center gap-1">
      <span className="mr-1.5 text-small font-semibold text-ink">오실 날</span>
      <button type="button" aria-label="이전 날" className={STEP} disabled={day <= today} onClick={() => pick(addDays(day, -1))}>
        <Icon name="chev" size={16} className="rotate-90" />
      </button>
      <label className={DATE}>
        <span>{apptLabel(day, null)}</span>
        {near && <span className="text-small font-medium text-muted">{dayWord(day, today)}</span>}
        <Icon name="chev" size={14} className="text-muted" />
        <input type="date" aria-label="오실 날" className={INPUT} min={today} max={last} value={day} onChange={(event) => pick(event.target.value)} />
      </label>
      <button type="button" aria-label="다음 날" className={STEP} disabled={day >= last} onClick={() => pick(addDays(day, 1))}>
        <Icon name="chev" size={16} className="-rotate-90" />
      </button>
      {day !== home && (
        <button type="button" className={`${ds.button.secondarySmall} ml-1`} onClick={() => onPick(null)}>
          {dayWord(home, today)}로
        </button>
      )}
      <Link href={logHref} className={`${ds.textButton.replace('text-body', 'text-small')} ml-auto no-underline`}>
        지난 카톡은 보낸 기록에서 보기
      </Link>
    </div>
  )
}
