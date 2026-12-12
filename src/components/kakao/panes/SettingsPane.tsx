import type { ReactNode } from 'react'
import type { KakaoSettings } from '@/types/kakao'
import type { KakaoHelper } from '../useKakaoHelper'

// 안 탭 '설정'(spec kakao-alimtalk REQ-11307 · REQ-11308, 시안 ?s=set, 원장만) — TASK-12가 채울 빈 틀. 제목 · 안 탭은 KakaoScreen이 그린다.
// 저장은 lib/storage/kakao(saveKakaoSettings · linkPc · claim(pc, true) · report)를 바로 부르고 새 설정을 onSettings에 준다
export type SettingsPaneProps = {
  settings: KakaoSettings
  /** 시험 문자 글의 {병원명} · {병원전화} */
  clinic: { name: string; tel: string | null }
  /** helper.bit 아니면 '비트 PC에서 도우미 0.21.0 이상이면 쓸 수 있어요'. 이 PC가 보내는 PC = helper.link?.pcTag === settings.pcTag(둘 다 있을 때) */
  helper: KakaoHelper
  onSettings(next: KakaoSettings): void
  /** 시험 문자를 보낸 뒤 오늘 기록을 다시 읽는다 */
  refresh(): Promise<void>
}

export const SettingsPane: (props: SettingsPaneProps) => ReactNode = () => <section aria-label="설정" />
