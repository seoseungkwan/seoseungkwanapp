import { isDocKey } from '@/lib/analytics/board/docKey'
import { PEER_METRICS, type SummaryTotals } from '@/lib/analytics/board/summary'

// 요약 탭 board 합계 모양 검사(spec stats-board AC-10007.2 · AC-10010.6, 환자 자료 구역). 공통 검사(열쇠 · 차트번호 모양 글 · 날짜 줄)는
// index.ts가 먼저 한다. null = 그 탭을 세지 못함(늘 받는다). 받는 모양은 정확히 { peer, week, docs }:
// - peer: 지표 여섯(stats_peer_medians가 읽는 칸 이름) 모두, 값은 0 이상 유한한 수 또는 null
// - week: null 또는 { from, to: 'M/D', groups: 묶음 열쇠 → 0 이상 정수 }
// - docs: { key: 원장님 열쇠('d:' + 코드, AC-10026.1), now: 건수, prev: 건수 | null } 목록. 건수 = { visits · newPatients: 0 이상 정수, revenue: 정수(환불이 크면 음수) | null }

const MD = /^(1[0-2]|[1-9])\/([1-9]|[12]\d|3[01])$/
const WEEK_KEYS = ['from', 'to', 'groups']
const DOC_KEYS = ['key', 'now', 'prev']
const COUNT_KEYS = ['newPatients', 'revenue', 'visits']
const TOP_KEYS = ['docs', 'peer', 'week']

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const sameKeys = (value: Record<string, unknown>, keys: readonly string[]) => {
  const own = Object.keys(value).sort()
  return own.length === keys.length && [...keys].sort().every((key, i) => own[i] === key)
}
const isCount = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0

function checkPeer(value: unknown): boolean {
  if (!isRecord(value) || !sameKeys(value, PEER_METRICS)) return false
  return PEER_METRICS.every((key) => {
    const item = value[key]
    return item === null || (typeof item === 'number' && Number.isFinite(item) && item >= 0)
  })
}

function checkWeek(value: unknown): boolean {
  if (value === null) return true
  if (!isRecord(value) || !sameKeys(value, WEEK_KEYS)) return false
  if (typeof value.from !== 'string' || !MD.test(value.from) || typeof value.to !== 'string' || !MD.test(value.to)) return false
  return isRecord(value.groups) && Object.values(value.groups).every(isCount)
}

function checkCount(value: unknown): boolean {
  if (!isRecord(value) || !sameKeys(value, COUNT_KEYS)) return false
  return isCount(value.visits) && isCount(value.newPatients) && (value.revenue === null || Number.isSafeInteger(value.revenue))
}

function checkDoc(value: unknown): boolean {
  if (!isRecord(value) || !sameKeys(value, DOC_KEYS)) return false
  if (typeof value.key !== 'string' || !isDocKey(value.key)) return false
  return checkCount(value.now) && (value.prev === null || checkCount(value.prev))
}

export function checkSummaryTotals(value: unknown): value is SummaryTotals | null {
  if (value === null) return true
  if (!isRecord(value) || !sameKeys(value, TOP_KEYS)) return false
  return checkPeer(value.peer) && checkWeek(value.week) && Array.isArray(value.docs) && value.docs.every(checkDoc)
}
