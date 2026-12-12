import type { ReactNode } from 'react'
import type { KakaoHelper } from '../useKakaoHelper'

// 안 탭 '보낸 기록'(spec kakao-alimtalk REQ-11304, 시안 ?s=log) — TASK-11이 채울 빈 틀. 제목 · 안 탭 · 시험 중 띠는 KakaoScreen이 그린다.
// 고른 기간의 기록은 이 판이 lib/storage/kakao의 listKakaoLog(from, to)로 바로 읽고, 줄은 ../rows/**(울타리 안)에 그린다
export type LogPaneProps = {
  /** 주소 ?s=log&p=today([오늘 목록 보기])로 왔으면 처음 기간이 '오늘', 아니면 '이번 주' */
  startToday: boolean
  now: Date
  /** 보낼 줄 · 오늘 기록이 바뀌면 오른다 → 고른 기간을 다시 읽는다 */
  version: number
  /** 읽은 줄의 가린 번호는 helper.look(줄들) 뒤 helper.phones에서, 가린 시험 번호는 helper.link?.test에서 */
  helper: KakaoHelper
}

export const LogPane: (props: LogPaneProps) => ReactNode = () => <section aria-label="보낸 기록" />
