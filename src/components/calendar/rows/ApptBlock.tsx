import type { CSSProperties, ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { shownStatus } from '@/lib/calendar/rules'
import type { BlockPlace } from '@/lib/calendar/shapes'
import type { CalAppt } from '@/types/calendar'
import { CAL_TONES, type CalPaint } from '../colors'
import { apptLabel, Hatch, hm, isMoved, kindBits, linkedApptLabel, MovedMark, SLOT_PX, StatusMark, WaitMark } from './parts'

// 예약 칸 하나(spec clinic-calendar AC-5905.1·AC-5906.2 · google-link AC-8503.2 · ui-mockb AC-17206.3). 옅은 바탕과 왼쪽 3px 색 줄(종류 색 또는 시행자 색)에
// 그 색의 글자색(--cal-<이름>-on), 차트번호·시간·길이·메모는 같은 글자색을 조금 흐리게(시안 .tk opacity .82).
// 글은 첫 줄 `이름 차트번호`, 둘째 줄 `종류 (표시)` + 길이(일 보기는 시간·길이·메모)(시안 B eventCard). 한 줄만 들어가는 칸은 줄을 바꾸지 않고 잇는다.
// 처음 그릴 때 위에서 떨어진다(data-slot + --row, 열 --col은 날 칸이 준다 — 움직임은 globals.css). 시행자 없는 예약은 (표시) 없이. 칸이 좁으면 낱말 사이에서 줄을 바꾸고,
// 다 안 들어가면 끝을 자른다(전체 글은 마우스 올림·화면 읽기). 취소 = 흰 바탕·흐린 글·가운데 줄, 안 옴 = 옅은 빗금.
// 구글과 이은 병원(google 있음, spec google-link AC-8532.2·AC-8545.1·AC-8549.1, 시안 evHTML·week 2차): 색은 부르는 쪽이 apptPaint로 고른 색(취소 > 변경 > 구글 일정 색 > 설정 색),
// 취소 = 취소 색 칸 + 가운데 줄 + '취소' 표시, '변경' 꼬리표는 g_moved만, 못 보냄 = 주황 시계.
// 칸 글은 종류 이름에 든 시행자 표시·길이를 겹쳐 적지 않는다(parts kindBits, AC-8548.2 — 잇지 않은 병원도 같다)

export type BlockMode = 'week' | 'day'

// 줄 높이(px): 주 보기 14, 일 보기 16 — 아래 leading-3.5·leading-4와 같다
const LINE = { week: 14, day: 16 } as const
// 왼쪽 테두리 3px만큼 여백을 줄여 좁은 칸에도 글이 전과 같은 폭으로 들어간다.
const PAD = { week: 'py-px pr-0.5 pl-px leading-3.5', day: 'py-0.5 pr-1.5 pl-[3px] leading-4' } as const

/** 날 칸 오른쪽에 늘 비워 두는 줄 폭(px). 그 줄을 누르면 예약이 있는 시간에도 더하기(spec calendar-colors AC-6003.1·AC-6003.2) */
export const BLOCK_GUTTER_PX = 20

/** 열 자리 → 왼쪽·폭. 오른쪽 빈 줄을 뺀 (100% - 20px) 안에서 나누고, 이웃 칸과 2px 띄운다 */
export function placeStyle(place: BlockPlace, top: number, height: number) {
  const part = (n: number) => (n / place.cols).toFixed(4)
  return {
    top,
    height,
    left: `calc((100% - ${BLOCK_GUTTER_PX}px) * ${part(place.col)} + 1px)`,
    width: `calc((100% - ${BLOCK_GUTTER_PX}px) * ${part(place.span)} - 2px)`,
  }
}
/** 자리 + 떨어짐 차례(ui-mockb AC-17206.4): --row = 보이는 첫 시각부터 10분 칸 수(20까지). 열 차례 --col은 날 칸(TimeGrid)이 준다 */
export function slotStyle(place: BlockPlace, top: number, height: number): CSSProperties {
  return { ...placeStyle(place, top, height), '--row': Math.min(Math.round(top / SLOT_PX), 20) } as CSSProperties
}
/** 칸 높이에 들어가는 줄 수(1 이상) */
export const linesFor = (height: number, mode: BlockMode) => Math.max(1, Math.floor((height - 2) / LINE[mode]))

export function ApptBlock({
  appt,
  place,
  top,
  height,
  mode,
  color,
  google = null,
  onOpen,
}: {
  appt: CalAppt
  place: BlockPlace
  top: number
  height: number
  mode: BlockMode
  color: CalPaint
  /** 구글과 이은 병원만. waiting = 구글에 아직 못 보낸 예약 */
  google?: { waiting: boolean } | null
  onOpen: (id: string) => void
}) {
  const shown = shownStatus(appt)
  const cancel = shown === 'cancel'
  const tone = CAL_TONES[color]
  const lines = linesFor(height, mode)
  const label = google ? linkedApptLabel(appt, shown, google.waiting) : apptLabel(appt, shown)
  const look = !cancel || google ? `${tone.fill} ${tone.on} ${tone.edge}` : 'border-transparent bg-surface text-muted ring-1 ring-line-strong ring-inset'
  const bits = kindBits(appt)
  const tk = (extra = '') => `whitespace-nowrap ${!cancel ? extra : google ? `line-through ${extra}` : 'text-muted line-through'}`
  const end = appt.start + appt.len
  // 첫 줄 이름 · 차트번호, 둘째 줄 종류 (표시) · 길이(일 보기는 시간 · 길이 · 메모). 한 줄 칸이면 줄을 바꾸지 않고 잇는다
  const turn: ReactNode = lines < 2 ? ' ' : (
    <>
      {' '}
      <br />
    </>
  )
  const tail: ReactNode =
    mode === 'week' ? (
      bits.len ? (
        <>
          {' '}
          <span className={tk('opacity-82')}>{appt.len}분</span>
        </>
      ) : null
    ) : (
      <>
        {' '}
        <span className={tk('opacity-82')}>
          {hm(appt.start)}–{hm(end)}
        </span>
        {bits.len ? (
          <>
            {' '}
            <span className={tk('opacity-82')}>· {appt.len}분</span>
          </>
        ) : null}
        {appt.memo ? (
          <>
            {' '}
            <span className={tk('opacity-82')}>· {appt.memo}</span>
          </>
        ) : null}
      </>
    )
  return (
    <button
      type="button"
      data-block="appt"
      data-col={place.col}
      data-cols={place.cols}
      data-span={place.span}
      aria-label={label}
      title={label}
      data-slot=""
      onClick={() => onOpen(appt.id)}
      style={slotStyle(place, top, height)}
      className={`absolute z-1 flex cursor-pointer flex-col overflow-clip rounded-control border-l-3 text-left text-caption hover:z-4 hover:shadow-float focus-visible:z-4 ${PAD[mode]} ${look} ${ds.focusRing}`}
    >
      {shown === 'noshow' ? <Hatch kind="noshow" className="text-ink opacity-10" /> : null}
      <span className="relative line-clamp-1" style={{ WebkitLineClamp: lines }}>
        <StatusMark status={shown} filled={google !== null} />
        {google?.waiting ? <WaitMark /> : null}
        {isMoved(appt, google !== null) ? <MovedMark /> : null}
        <span className={`font-semibold ${tk()}`}>{appt.name}</span>
        {appt.chart ? (
          <>
            {' '}
            <span className={tk('opacity-82 tabular-nums')}>{appt.chart}</span>
          </>
        ) : null}
        {turn}
        <span className={tk()}>
          {appt.kindName}
          {bits.mark === null ? null : ` (${bits.mark})`}
        </span>
        {tail}
      </span>
    </button>
  )
}
