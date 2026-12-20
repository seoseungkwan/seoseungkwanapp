import type { CSSProperties } from 'react'
import { ds } from '@/components/ui/classes'
import type { BlockPlace } from '@/lib/calendar/shapes'
import { barRange, blockTime, colorVars, hm, itemLabel, repeatText } from '@/lib/schedule/text'
import type { Occurrence } from '@/types/schedule'
import { PlusIcon } from './icons'

// 일정 탭 보기 조각(spec schedule design.md 6절 items.tsx, 승인 시안 docs/mockups/schedule/index.html의 .mi·.mi.bar·.ev·.emptycard·.btn·.ibtn·.gbtn·.tbtn·.segg 값).
// 월 일정 줄(MonthItem)·하루 종일 막대(AllDayBar, 주 밖으로 이어진 쪽은 모서리를 각지게)·시간 칸(TimeBlock) — 모두 itemLabel을 말풍선(title)·화면 읽기 이름으로 쓴다.
// 일정 색은 예약 색판 토큰을 인라인 색 변수(colorVars)로만 쓴다(예약 탭 CAL_TONES 클래스·components/calendar는 쓰지 않는다).
// 폰 전용 모양 없음(사용자 규칙 2026-11-21): ds 묶음에서 768px 미만에서만 바뀌는 클래스(앞말 max-…)를 빼고 쓴다

/** ds 묶음에서 폭 앞말(max-…) 클래스를 뺀다. 남는 이름은 classes.ts에 통째로 적혀 있다 */
function pcOnly(classes: string): string {
  return classes
    .split(/\s+/)
    .filter((name) => name !== '' && !name.slice(0, name.indexOf(':') + 1).startsWith('max-'))
    .join(' ')
}

/** 보기 판의 반복 모양(시안 .btn·.btn.primary·.ibtn·.gbtn·.tbtn·.segg, 머리는 시안 B .icon-btn·.compact·.seg) */
export const look = {
  button: pcOnly(ds.button.secondary),
  primary: pcOnly(ds.button.primary),
  // 그림 단추(시안 B .icon-btn 33×33 투명, 올림 hover · 강조 글자) — 머리 ‹ ›
  iconButton: pcOnly(ds.iconButton),
  // 작은 보조 단추(시안 B .compact 30px) — 머리 [오늘]
  compact: pcOnly(ds.button.compact),
  // 글자 없는 작은 단추 32px(판의 [닫기])
  closeButton: `inline-flex h-8 shrink-0 cursor-pointer items-center justify-center rounded-control border border-transparent px-2 text-muted transition hover:bg-canvas ${ds.focusRing}`,
  // 글자 단추 28px(판 아래 [이날 크게 보기]·[이날 일정 추가])
  textButton: `inline-flex h-7 cursor-pointer items-center gap-1 whitespace-nowrap rounded-control px-1 text-small font-medium text-accent underline-offset-3 hover:underline ${ds.focusRing}`,
  // 나눔 단추(시안 B .seg): 홈 안 알약
  segmentGroup: pcOnly(ds.seg.track),
  segmentButton: pcOnly(ds.seg.item),
  segmentOn: ds.seg.on,
  segmentOff: ds.seg.off,
} as const

type Open = (occ: Occurrence) => void
type BarSize = 'cell' | 'pop' | 'row'

// 왼쪽 여백 3px을 테두리로 바꿔 제목 폭을 유지한다. 바깥 여백은 끊긴 쪽만 0
const BAR_SIZE: Record<BarSize, string> = {
  cell: 'h-5 pr-1.5 pl-[3px] text-caption',
  pop: 'h-7 pr-2 pl-[5px] text-small',
  row: 'pointer-events-auto h-5.5 pr-1.5 pl-[3px] text-caption',
}

function barCorners(size: BarSize, cutLeft: boolean, cutRight: boolean): string {
  if (size === 'pop') return 'rounded-control'
  const margin = `${cutLeft ? 'ml-0' : 'ml-1'} ${cutRight ? 'mr-0' : 'mr-1'}`
  const radius = cutLeft && cutRight ? 'rounded-none' : cutLeft ? 'rounded-r-control' : cutRight ? 'rounded-l-control' : 'rounded-control'
  return `${margin} ${radius}`
}

type BarProps = {
  occ: Occurrence
  size: BarSize
  style?: CSSProperties
  cutLeft?: boolean
  cutRight?: boolean
  /** 여러 날 막대 끝에 날짜 범위 글(주·일 보기 하루 종일 줄) */
  range?: boolean
  onOpen: Open
}

/** 하루 종일 일정: 색으로 채운 막대 + 제목(+ 여러 날이면 `{D}~{D}일`) */
export function AllDayBar({ occ, size, style, cutLeft = false, cutRight = false, range = false, onOpen }: BarProps) {
  const label = itemLabel(occ)
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      data-block="allday"
      data-cut-left={cutLeft ? 'true' : undefined}
      data-cut-right={cutRight ? 'true' : undefined}
      style={{ ...style, ...colorVars(occ.event.color) }}
      onClick={(event) => {
        event.stopPropagation()
        onOpen(occ)
      }}
      className={`z-1 flex min-w-0 cursor-pointer items-center gap-1 self-start overflow-clip border-l-3 text-left font-semibold whitespace-nowrap hover:shadow-float ${BAR_SIZE[size]} ${barCorners(size, cutLeft, cutRight)} ${ds.focusRing}`}
    >
      <span className="min-w-0 truncate">{occ.event.title}</span>
      {range && occ.span > 1 ? <span className="shrink-0 font-medium opacity-82">{barRange(occ.day, occ.endDay)}</span> : null}
    </button>
  )
}

/** 월 칸·+N개 더 판의 일정 한 줄: 시간 일정은 색 네모 + `{HH:MM}` + 제목, 하루 종일은 막대 */
export function MonthItem({ occ, size, style, cutLeft = false, cutRight = false, onOpen }: Omit<BarProps, 'size' | 'range'> & { size: 'cell' | 'pop' }) {
  if (occ.event.allDay) return <AllDayBar occ={occ} size={size} style={style} cutLeft={cutLeft} cutRight={cutRight} onOpen={onOpen} />
  const label = itemLabel(occ)
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      data-block="time"
      style={style}
      onClick={(event) => {
        event.stopPropagation()
        onOpen(occ)
      }}
      className={`z-1 flex min-w-0 cursor-pointer items-center gap-1 self-start overflow-clip rounded-control text-left whitespace-nowrap text-ink hover:bg-line ${
        size === 'pop' ? 'h-7 px-2 text-small' : 'mx-1 h-5 px-1 text-caption'
      } ${ds.focusRing}`}
    >
      <span aria-hidden="true" data-square className="size-2 shrink-0 rounded-[2px]" style={{ background: colorVars(occ.event.color).borderLeftColor }} />
      <span className="shrink-0 text-ink-2">{hm(occ.event.startMin ?? 0)}</span>
      <span className="min-w-0 truncate font-medium">{occ.event.title}</span>
    </button>
  )
}

// 시간 칸: 1분 = 1px, 줄 높이 주 14px·일 16px, 오른쪽 12px은 늘 비워 둔다(겹치는 시간에도 빈 곳을 눌러 추가)
const LINE_PX = { week: 14, day: 16 } as const
const GUTTER_PX = 12
const MIN_BLOCK_PX = 16

/** 주·일 시간 표의 일정 칸. 주는 제목(굵게)·시각, 일은 반복 글·메모까지 */
export function TimeBlock({ occ, place, mode, onOpen }: { occ: Occurrence; place: BlockPlace; mode: 'week' | 'day'; onOpen: Open }) {
  const { title, memo, repeat, startDay, startMin, endMin, color } = occ.event
  const start = startMin ?? 0
  const height = Math.max((endMin ?? start) - start - 1, MIN_BLOCK_PX)
  const lines = Math.max(1, Math.floor((height - 2) / LINE_PX[mode]))
  const part = (n: number) => (n / place.cols).toFixed(4)
  const label = itemLabel(occ)
  const extra = mode === 'day' ? `${repeat === 'none' ? '' : ` · ${repeatText(repeat, startDay)}`}${memo === '' ? '' : ` · ${memo}`}` : ''
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      data-block="time"
      onClick={(event) => {
        event.stopPropagation()
        onOpen(occ)
      }}
      style={{
        top: start,
        height,
        left: `calc((100% - ${GUTTER_PX}px) * ${part(place.col)} + 1px)`,
        width: `calc((100% - ${GUTTER_PX}px) * ${part(place.span)} - 2px)`,
        ...colorVars(color),
      }}
      className={`absolute z-1 flex cursor-pointer flex-col overflow-clip rounded-control border-l-3 text-left text-caption hover:z-4 hover:shadow-float focus-visible:z-4 focus-visible:shadow-float ${
        mode === 'day' ? 'py-0.5 pr-1.5 pl-[3px] leading-4' : 'py-px pr-0.5 pl-px leading-3.5'
      } ${ds.focusRing}`}
    >
      <span className="line-clamp-1 break-keep" style={{ WebkitLineClamp: lines }}>
        <b className="font-semibold">{title}</b>
        {lines >= 2 ? <br /> : ' '}
        <span className="whitespace-nowrap opacity-82">{blockTime(occ)}</span>
        {extra === '' ? null : <span className="opacity-82">{extra}</span>}
      </span>
    </button>
  )
}

/** 빈 달·빈 주 안내 카드(판 위 가운데, 시안 .emptycard 폭 420px). top은 월 150px · 주 180px */
export function EmptyCard({ title, help, at, onAdd }: { title: string; help: string; at: 'month' | 'week'; onAdd: () => void }) {
  return (
    <div className={`absolute inset-x-4 z-7 mx-auto grid max-w-105 justify-items-start gap-2 p-5 ${at === 'month' ? 'top-37.5' : 'top-45'} ${ds.layer}`}>
      <h2 className="text-subtitle font-semibold text-ink">{title}</h2>
      <p className="text-small text-ink-2">{help}</p>
      <button type="button" className={`mt-1 ${look.primary}`} onClick={onAdd}>
        <PlusIcon />
        일정 추가
      </button>
    </div>
  )
}
