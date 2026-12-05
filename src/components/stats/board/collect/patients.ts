import type { BoardSources } from './index'

// 환자 탭 모으기(spec stats-board design.md §2): 화면 자료(BoardSources) → 이 탭 카드 모델이 읽는 합계 조각(slice).
// slice는 합계만이다(받는 HTML이 그대로 담는다). Phase 1 빈 자리 — TASK-13가 채운다
export type PatientsSlice = Record<string, never>

export const collectPatients: (src: BoardSources) => PatientsSlice = () => ({})
