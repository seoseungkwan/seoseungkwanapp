import type { ReactNode } from 'react'
import type { KakaoMsg, KakaoSettings, KakaoTemplate } from '@/types/kakao'
import type { KakaoHelper } from '../useKakaoHelper'

// 안 탭 '보낼 카톡'(spec kakao-alimtalk REQ-11302 · AC-11303.2 · AC-11303.3, 시안 ?s=wait|pcoff|limit) — TASK-11이 채울 빈 틀.
// 제목 · 안 탭 · 시험 중 띠는 KakaoScreen이 그린다. 환자 줄은 ../rows/**(울타리 안)에 두고, 저장은 lib/storage/kakao를 바로 부른 뒤 refresh()
export type WaitPaneProps = {
  desk: boolean
  settings: KakaoSettings
  templates: KakaoTemplate[]
  /** 대기 · 보내는 중 · 보내지 않기 줄. lib/kakao/view의 waitGroups · waitTiles에 그대로 넘긴다 */
  due: KakaoMsg[]
  /** 오늘 기록한 수 */
  done: number
  /** '평소에는 하루 {n}건쯤이에요'의 수. 오늘 한도로 멈췄을 때만 있다 */
  usual: number | null
  now: Date
  /** 미리 보기 {병원명} · {병원전화}. 병원 정보에 전화가 없으면 tel은 null */
  clinic: { name: string; tel: string | null }
  /** 휴대폰 칸은 helper.phones, [번호 넣기]는 helper.bit일 때 helper.ask({do:'keep'}). due의 가린 번호 찾기(look)는 KakaoScreen이 이미 부른다 */
  helper: KakaoHelper
  /** 저장한 뒤 다시 읽는다(실패해도 던지지 않음) */
  refresh(): Promise<void>
  /** [오늘 목록 보기]가 가는 곳 — 보낸 기록을 오늘로 연다 */
  todayLogHref: string
}

export const WaitPane: (props: WaitPaneProps) => ReactNode = () => <section aria-label="보낼 카톡" />
