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
export type InjWeekPage = { month: InjWeekMonth; previous: InjWeekMonth | null }
export type InjWeekView =
  | { kind: 'none' }
  | { kind: 'old-helper' }
  | { kind: 'no-group' }
  | { kind: 'ready'; range: DateRange; available: string[]; pages: InjWeekPage[] }
export type StatsInjWeekRequest = { type: 'inj-week'; streamId: string; months: string[]; group: string }
