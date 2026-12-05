import { BOARD_TOTALS_TABS, type BoardTotals, type BoardTotalsTab } from '@/lib/analytics/board'
import { checkOpsTotals } from './ops'
import { checkPatientsTotals } from './patients'
import { checkPeopleTotals } from './people'
import { checkRetentionTotals } from './retention'
import { checkRevenueTotals } from './revenue'
import { checkRxTotals } from './rx'
import { checkSummaryTotals } from './summary'

// 저장본 board 칸 몸 검사(spec stats-board AC-10007.2, 환자 자료 구역). 저장 전 · 읽은 뒤 validateSnapshotRow(lib/payload/validate.ts)가
// 몸 { v: 1, totals }의 totals를 이것으로 본다. 공통 검사가 먼저다 — 하나라도 걸리면 통째로 버린다(null):
// - 열쇠는 v(= 1)와 탭 일곱뿐
// - 어느 글이든(값 · 열쇠) 숫자만 5자리 이상이면 차트번호 모양이다. 9자리 약 코드 같은 처방 코드는 'code:' 앞말을 붙여 둔다
// - 배열 안의 'YYYY-MM-DD' 글 · 'YYYY-MM-DD' 열쇠는 날짜 줄 목록이다(합계의 날짜 글은 'YYYY-MM' · 'M/D'로 둔다)
// - 숫자는 유한한 수만, 값은 JSON 모양(글 · 수 · 참거짓 · null · 배열 · 객체)만, 12겹까지
// 그다음 탭마다 합계 모양은 payload/board/<탭>.ts가 본다(이 묶음 파일은 TASK-1만 고친다)

const CHART_LIKE = /^\d{5,}$/
const DAY_LIKE = /^\d{4}-\d{2}-\d{2}$/
const MAX_DEPTH = 12

const TAB_CHECKS: Readonly<Record<BoardTotalsTab, (value: unknown) => boolean>> = {
  summary: checkSummaryTotals,
  revenue: checkRevenueTotals,
  patients: checkPatientsTotals,
  retention: checkRetentionTotals,
  rx: checkRxTotals,
  people: checkPeopleTotals,
  ops: checkOpsTotals,
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** 합계로 둘 수 있는 값인지(환자 자료 모양이 아닌지) — depth는 지금 겹 수 */
function cleanValue(value: unknown, depth: number): boolean {
  if (depth > MAX_DEPTH) return false
  if (value === null || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value === 'string') return !CHART_LIKE.test(value)
  if (Array.isArray(value)) return value.every((item) => !(typeof item === 'string' && DAY_LIKE.test(item)) && cleanValue(item, depth + 1))
  if (isPlainObject(value)) {
    return Object.entries(value).every(([key, item]) => !CHART_LIKE.test(key) && !DAY_LIKE.test(key) && cleanValue(item, depth + 1))
  }
  return false // undefined · 함수 · Map 같은 것
}

export function validateBoardTotals(value: unknown): BoardTotals | null {
  if (!isPlainObject(value)) return null
  const keys = Object.keys(value)
  if (keys.length !== BOARD_TOTALS_TABS.length + 1 || value.v !== 1) return null
  if (!BOARD_TOTALS_TABS.every((tab) => Object.hasOwn(value, tab))) return null
  if (!cleanValue(value, 0)) return null
  if (!BOARD_TOTALS_TABS.every((tab) => TAB_CHECKS[tab](value[tab]))) return null
  return value as BoardTotals
}
