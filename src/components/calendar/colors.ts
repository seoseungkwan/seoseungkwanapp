import type { CalAppt, CalColor, CalSettings, CalStaff, KindColor } from '@/types/calendar'

// 예약 색(spec clinic-calendar design.md '화면' colors.ts · google-link design.md 10-1, ADR-055).
// 구글 일정 11색 + 캘린더 기본 색. 칸은 옅은 바탕과 전용 글자색을 쓰고 테두리와 점만 원색이다.
// 값은 globals.css :root의 --cal-* 토큰 한 곳이고(UI_GUIDE '예약 색판'), 여기에는 Tailwind 클래스 이름만 둔다.
// Tailwind는 소스 글자에서 클래스를 찾으므로 이름을 늘 통째로 적는다(조각을 이어 붙이지 않는다)

/** 칠하는 색: 11색 또는 캘린더 기본 색('default', 구글 colorId 없음) */
export type CalPaint = CalColor | 'default'

/** 한 색의 클래스 묶음: 옅은 바탕 · 글자 · 테두리 · 글자 없는 점 */
export type CalTone = { fill: string; on: string; edge: string; dot: string }

export const CAL_TONES: Record<CalPaint, CalTone> = {
  lavender: { fill: 'bg-cal-lavender-soft', on: 'text-cal-lavender-on', edge: 'border-cal-lavender', dot: 'bg-cal-lavender' },
  sage: { fill: 'bg-cal-sage-soft', on: 'text-cal-sage-on', edge: 'border-cal-sage', dot: 'bg-cal-sage' },
  grape: { fill: 'bg-cal-grape-soft', on: 'text-cal-grape-on', edge: 'border-cal-grape', dot: 'bg-cal-grape' },
  flamingo: { fill: 'bg-cal-flamingo-soft', on: 'text-cal-flamingo-on', edge: 'border-cal-flamingo', dot: 'bg-cal-flamingo' },
  banana: { fill: 'bg-cal-banana-soft', on: 'text-cal-banana-on', edge: 'border-cal-banana', dot: 'bg-cal-banana' },
  tangerine: { fill: 'bg-cal-tangerine-soft', on: 'text-cal-tangerine-on', edge: 'border-cal-tangerine', dot: 'bg-cal-tangerine' },
  peacock: { fill: 'bg-cal-peacock-soft', on: 'text-cal-peacock-on', edge: 'border-cal-peacock', dot: 'bg-cal-peacock' },
  graphite: { fill: 'bg-cal-graphite-soft', on: 'text-cal-graphite-on', edge: 'border-cal-graphite', dot: 'bg-cal-graphite' },
  blueberry: { fill: 'bg-cal-blueberry-soft', on: 'text-cal-blueberry-on', edge: 'border-cal-blueberry', dot: 'bg-cal-blueberry' },
  basil: { fill: 'bg-cal-basil-soft', on: 'text-cal-basil-on', edge: 'border-cal-basil', dot: 'bg-cal-basil' },
  tomato: { fill: 'bg-cal-tomato-soft', on: 'text-cal-tomato-on', edge: 'border-cal-tomato', dot: 'bg-cal-tomato' },
  default: { fill: 'bg-cal-default-soft', on: 'text-cal-default-on', edge: 'border-cal-default', dot: 'bg-cal-default' },
}

/** 색판 이름(시안 이름, 구글 colorId 1~11 차례) */
export const CAL_COLOR_LABEL: Record<CalColor, string> = {
  lavender: '라벤더',
  sage: '세이지',
  grape: '포도',
  flamingo: '플라밍고',
  banana: '바나나',
  tangerine: '귤',
  peacock: '공작',
  graphite: '흑연',
  blueberry: '블루베리',
  basil: '바질',
  tomato: '토마토',
}
export const CAL_DEFAULT_LABEL = '캘린더 기본 색'
export const CAL_FOLLOW_LABEL = '시행자 색 따름'

/** 종류 색 글: null = 시행자 색 따름, 'default' = 캘린더 기본 색 */
export function kindColorLabel(color: KindColor): string {
  if (color === null) return CAL_FOLLOW_LABEL
  return color === 'default' ? CAL_DEFAULT_LABEL : CAL_COLOR_LABEL[color]
}

/** 목록에 없는(지운) 종류·시행자의 색 = 캘린더 기본 색(옛 회색 대신, AC-8503.5) */
export const CAL_FALLBACK: CalPaint = 'default'

/** 시행자 색. 목록에 없으면(지운 시행자·id 없음) 캘린더 기본 색 */
export function staffColor(staffId: string | null, staff: readonly CalStaff[]): CalPaint {
  return staff.find((s) => s.id === staffId)?.color ?? CAL_FALLBACK
}

/**
 * 예약 칸 색: 종류 색 → 종류가 '시행자 색 따름'(null)이면 시행자 색. 지운 종류·시행자의 예약은 캘린더 기본 색(저장된 이름은 그대로 그린다).
 * 시행자 없는 예약(시행자 null, AC-8503.3)은 고정 색 종류면 그 색, 시행자 색 따름이면 캘린더 기본 색.
 * (취소·변경·구글 색 차례는 lib/calendar gpaint — TASK-20)
 */
export function apptColor(appt: Pick<CalAppt, 'kindId' | 'staffId'>, settings: Pick<CalSettings, 'kinds' | 'staff'>): CalPaint {
  const kind = settings.kinds.find((k) => k.id === appt.kindId)
  if (!kind) return CAL_FALLBACK
  if (appt.staffId === null) return kind.color ?? CAL_FALLBACK
  const staff = settings.staff.find((s) => s.id === appt.staffId)
  if (!staff) return CAL_FALLBACK
  return kind.color ?? staff.color
}
