import type { DateRange } from './dates'
import type { ErrorCode } from './errors'
import type { StatsRxGroup } from './rxGroups'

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

// 주사치료 현황 저장본(spec inj-save design.md '공유 약속'). 서버(stats_inj_weeks)에는 장(원장님 이름·숫자) + 판 번호 + 묶음 이름만 간다

/** 묻기 함수: Worker 묻기(useStatsWorker.injWeek)와 저장본 묻기(savedAsk)가 같은 모양. InjWeekSection의 InjWeekAsk와 같다 */
export type InjWeekAskFn = (request: { months: readonly string[]; group: string }) => Promise<InjWeekView>
/** 기본 주사 묶음: key = groupKey(codes, 묶음), name = 묶음 이름 */
export type InjGroup = { key: string; name: string }
/** 저장본 몸 = stats_inj_weeks.page (장 + 판 번호 + 저장할 때 쓴 묶음 이름) */
export type InjWeekSaveBody = InjWeekPage & { v: 1; group: string }
/** 보내는 줄. hospital_id·updated_at은 DB가 정한다 */
export type InjWeekSaveRow = { month: string; grp: string; loaded_to: string; page: InjWeekSaveBody }
/** 읽은 저장본 한 달. grp = 그 줄의 묶음 열쇠(inj-group AC-8302.4로 더함), savedAt = updated_at(ISO 글자 그대로) */
export type InjWeekSaved = { month: string; grp: string; group: string; savedAt: string; page: InjWeekPage }
/** 저장 표시(값 없음): 달 · 묶음 열쇠 · 그 달 안 불러온 끝 날(YYYY-MM-DD) */
export type InjWeekMark = { month: string; grp: string; loadedTo: string }
/** 관리자 보는 의원 카드의 저장 묶음 고르기(inj-group REQ-8304). 그 병원 화면에는 없다 */
export type InjWeekPick = {
  groups: readonly StatsRxGroup[] // 보는 의원 처방 묶음(useStatsRxGroups.groups 그대로 — 카드가 id 있고 처방 든 것만 고른다)
  chosen: string | null // 고른 묶음 id(auto_upload_plans.inj_group), 없으면 null
  choose(id: string): Promise<boolean> // 성공 true · 실패 false(던지지 않음)
}
/** 저장본 카드 입력. who: 보는 중 = 'admin', 아니면 'clinic'. pick은 who === 'admin'일 때만 */
export type InjWeekSavedView = {
  who: 'admin' | 'clinic'
  state: { kind: 'ready'; rows: InjWeekSaved[] } | { kind: 'failed'; code: ErrorCode }
  pick?: InjWeekPick
}
/** [보고] 탭 카드 입력(StatsScreen → StatsSections → InjWeekSection). saved가 있으면 저장본 카드이고 ask·loads·loadedOn은 쓰지 않는다 */
export type InjWeekCardInput = { ask: InjWeekAskFn; loads: number; loadedOn: string; saved?: InjWeekSavedView }
