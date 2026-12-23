import { ds } from '@/components/ui/classes'

// 시안 공통 모양. 줄 화면과 폰 탭이 함께 쓰는 글자와 모양만 둔다.
export const monthDay = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`
export const shortDay = (day: string) => day.slice(5).replace('-', '/')

const button = `inline-flex min-h-13 w-full cursor-pointer items-center justify-center rounded-float border px-4 text-lead font-semibold transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40 ${ds.focusRing}`
export const phoneUi = {
  heading: 'mt-0.5 text-heading-m font-semibold text-ink',
  note: 'text-small leading-relaxed text-muted',
  panel: `${ds.panel} flex flex-col gap-2 p-3.5 text-body`,
  // 폰 아래 고정 메뉴(phone-app --phone-bar) 위에 붙는다
  dock: 'sticky bottom-0 max-md:bottom-(--phone-bar) z-10 mt-auto flex flex-col gap-1.5 bg-canvas pt-3 pb-5.5',
  primary: `${button} border-transparent bg-action text-on-action enabled:hover:bg-action-hover`,
  secondary: `${button} border-line-strong bg-raised text-ink enabled:hover:bg-hover`,
  danger: `${button} border-negative-edge bg-negative-soft text-negative`,
  ghost: `${ds.button.ghost} w-full`,
  chip: `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-card border px-3 text-body disabled:cursor-not-allowed disabled:opacity-40 ${ds.focusRing}`,
  pill: 'rounded-float border px-2.5 py-1 text-small tabular-nums',
} as const
