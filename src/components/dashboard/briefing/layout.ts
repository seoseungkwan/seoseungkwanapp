import type { CSSProperties } from 'react'

// 대시보드 섹션 나눔·머리 줄·짧은 반응 클래스 (tab-frame design.md '대시보드 짜임', 메모 §3 '본문'·§7, UI_GUIDE '움직임').
// 갈래 라(dashboard/summary)는 같은 값을 자기 파일에 따로 둔다(서로 불러오지 않는다, design.md '브리핑(다)과 분석(라)을 나누는 자리')

// 덩어리 사이: 위 48 + 위 1px line-strong + 선 아래 20 (폰 32 + 선 + 16)
export const SECTION = 'mt-12 border-t border-line-strong pt-5 max-md:mt-8 max-md:pt-4'
// 섹션 머리 줄: 제목 옆에 보조 글, 사이 12, 넘치면 줄바꿈, 아래 16
export const SECTION_HEAD = 'mb-4 flex flex-wrap items-center gap-3'
// 섹션 제목(h2): title 600 모든 폭
export const SECTION_TITLE = 'text-title font-semibold text-ink'
// 보조 글(안내 줄·섹션 옆 글, ui-90 AC-414.6): small(13px) muted + 시안 최대 40em(13px × 40 = 520px)에 가장 가까운 4px 단위 폭 단계
export const NOTE = 'text-small text-muted max-w-130'

// 짧은 반응(ds 뒤에 붙인다): 색 150ms + 누름 아래 1px / 단추 안 오른쪽 화살표는 올림에 오른쪽 2px(단추에 group)
export const PRESS = 'transition not-disabled:active:translate-y-px'
export const ARROW_MOVE = 'transition group-hover:translate-x-0.5'

// 큰 칸 등장 차례(ui-glow AC-17112.5): 머리말(data-rise="0") 다음 큰 칸들이 "1"~"5"이고 다섯을 넘으면 "5"다(globals.css [data-rise], 움직임 줄이기면 없음)
export type RiseStep = '1' | '2' | '3' | '4' | '5'

// 시안 B 대시보드 등장 늦춤(ui-mockb AC-17204.5, design.md §5): 나머지 칸은 790 + i·50ms — 사전점검 카드 다섯째(1040) · 기능 목차 여섯째(1090).
// 갈래 라(summary/rise.ts REST)와 같은 값이다(서로 불러오지 않는다, AC-306.8)
export const RISE_READY_NOW = 1040
export const RISE_FEATURES = 1090
/** data-rise + --rise-delay(ms). ms가 없으면 표시가 없다 */
export const riseAt = (ms: number | undefined): { 'data-rise'?: ''; style?: CSSProperties } =>
  ms === undefined ? {} : { 'data-rise': '', style: { '--rise-delay': `${ms}ms` } as CSSProperties }
