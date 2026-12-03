import type { DateRange } from './dates'

// 주차별 주사치료 현황 (spec inj-week REQ-8401, design.md §2). 화면 ↔ 통계 Worker가 주고받는 모양.
// 답에는 원장님 이름(이름표가 없을 때만 진료의 코드)·달·날짜 칸·숫자만 있다(환자 번호·차트번호·환자별 날짜 없음, AC-8401.5)

// 칸 하나: 진료일수·신환·신환 주사·재진·재진 주사(모두 환자·날 수)·진료비(원, 수납한 날·수납 진료의)
export type InjCell = { days: number; fresh: number; freshInj: number; again: number; againInj: number; amount: number }
// 그 달 안을 일~토로 자른 주차. loaded = 불러온 범위와 겹침(겹치지 않으면 그 주차 칸은 null)
export type InjWeekSpan = { from: string; to: string; loaded: boolean }
export type InjWeekMonth = {
  month: string // 'YYYY-MM'
  from: string // 그 달 안 불러온 첫 날
  to: string // 그 달 안 불러온 끝 날
  last: string // 그 달 말일
  weeks: InjWeekSpan[]
  doctors: { name: string; weeks: (InjCell | null)[]; total: InjCell }[]
  total: InjCell // 병원 합(days = 병원 진료일수)
}
// 2장 신환 행방(AC-8401.9): 원장님(이름) 줄마다 그 달 신환 환자·날 — d + 30일이 불러온 끝 날 안이면 cohort(= same + other + none),
// 아니면 waiting. same·other = 처음 다시 온 날(30일 안) 원장님 이름이 같음·다름, none = 30일 안에 안 옴
export type InjFate = { name: string; cohort: number; same: number; other: number; none: number; waiting: number }
// 2장 주사한 날 진료비(AC-8401.10): 원장님(이름) 줄마다 금액 줄이 있는 환자·날을 주사한 날(inj)·안 한 날(plain)로 나눈 날 수·금액 합(원)
export type InjFee = { name: string; inj: { n: number; amount: number }; plain: { n: number; amount: number } }
// 장 = 그 달 + 앞 달(1장) + 신환 행방·주사한 날 진료비(2장). fees는 금액 줄이 없는 답(옛 도우미)이면 null
export type InjWeekPage = { month: InjWeekMonth; previous: InjWeekMonth | null; fates: InjFate[]; fees: InjFee[] | null }
export type InjWeekView =
  | { kind: 'none' }
  | { kind: 'old-helper' }
  | { kind: 'no-group' }
  | { kind: 'ready'; range: DateRange; available: string[]; pages: InjWeekPage[] }
export type StatsInjWeekRequest = { type: 'inj-week'; streamId: string; months: string[]; group: string }
