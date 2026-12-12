import type { ReactNode } from 'react'
import type { KakaoSettings, KakaoTemplate } from '@/types/kakao'

// 안 탭 '문구'(spec kakao-alimtalk REQ-11305 · REQ-11306, 시안 ?s=tmpl, 원장만) — TASK-12가 채울 빈 틀. 제목 · 안 탭은 KakaoScreen이 그린다.
// 저장은 lib/storage/kakao(saveKakaoTemplate · saveKakaoSettings({kindMap}))를 바로 부르고, 그 답을 onTemplate · onSettings에 준다(다시 읽지 않아도 된다).
// '진료 종류마다 보낼 문구'의 종류 목록은 이 판이 예약 설정(lib/storage/calendar의 loadCalendarSettings)에서 읽는다
export type TemplatePaneProps = {
  /** sort 차례 */
  templates: KakaoTemplate[]
  /** 보낼 때 글(전날 20:00 · 당일 08:00)과 kindMap */
  settings: KakaoSettings
  /** '이렇게 보여요' 예시의 {병원명} · {병원전화} */
  clinic: { name: string; tel: string | null }
  now: Date
  onTemplate(next: KakaoTemplate): void
  onSettings(next: KakaoSettings): void
}

export const TemplatePane: (props: TemplatePaneProps) => ReactNode = () => <section aria-label="문구" />
