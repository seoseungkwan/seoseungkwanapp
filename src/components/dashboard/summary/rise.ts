import type { CSSProperties } from 'react'

// 대시보드 등장 차례(ui-mockb REQ-17204 AC-17204.5, design.md §5, 시안 docs/mockups/ui-glow/b ?p=1 dashboard()의 delay()).
// 칸마다 data-rise와 --rise-delay(ms)를 함께 단다(globals.css [data-rise]: 움직임 줄이기면 없음). 머리말은 PageHeadline의 data-rise="0"(바로)이다
// 오늘 하루 35 · 숫자 카드 160 + i·83 · Q 띠 540 · 보고 문장 590 · 기간별 흐름(환자 수 추이) 640 · 재고 690 · 무상 수리 740 · 나머지는 790 + i·50
export const RISE = {
  daily: 35,
  metric: (i: number) => 160 + i * 83,
  qBand: 540,
  report: 590,
  flow: 640,
  inventory: 690,
  warranty: 740,
  rest: (i: number) => 790 + i * 50,
} as const

// 나머지 칸 차례(rest의 i): 고시·공지 → AI 경영 리포트 → 신환 재방문율 → 요일별 환자 수 → 처방 상위 → 지금 바로(사전점검) → 기능 목차
export const REST = { notices: 0, ai: 1, revisit: 2, week: 3, rank: 4, readyNow: 5, features: 6 } as const

export type RiseAt = { 'data-rise': ''; style: CSSProperties }

/** 칸 하나의 등장 표시: <div {...riseAt(590)}>. ms가 없으면 표시가 없다(지금 그대로) */
export function riseAt(ms: number): RiseAt
export function riseAt(ms: number | undefined): RiseAt | Record<string, never>
export function riseAt(ms: number | undefined): RiseAt | Record<string, never> {
  return ms === undefined ? {} : { 'data-rise': '', style: { '--rise-delay': `${ms}ms` } as CSSProperties }
}
