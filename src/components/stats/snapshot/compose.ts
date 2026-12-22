import type { BoardTotals } from '@/lib/analytics/board'
import { monthOf } from '@/lib/analytics/dates'
import { formatRxVisitSplit, rxVisitHeadline } from '@/lib/analytics/rxVisitSplit'
import { isStale, yearAgoEnd } from '@/lib/snapshot/keys'
import type { ComposedSnapshot, SavedReport, SavedSnapshotRow, SnapshotBodies, SnapshotKey, SnapshotKeyState, SnapshotPart, SnapshotWant } from '@/types/snapshot'
import type { BitSectionsView } from '@/types/stats'

// 읽은 저장본 줄 합치기(spec stats-snapshot AC-4202.8). 관리자 보는 의원 화면이 고른 열쇠의 줄과 all 줄을 섹션 값·처방별 신환·재진·
// 만든 줄·보고 숫자로 묶는다. 같은 열쇠의 split·rx 줄은 bit 줄과 asOf·span·sig가 모두 같을 때만 쓴다 — 앞 저장에서 남은 줄(예: rx가
// 1MB를 넘어 그날 저장하지 못함)을 섞지 않으려고. all wide 줄(2년 메모리 값)은 sig가 같을 때만 쓴다. 보고 숫자는 저장한 그대로 둔다.
// 통계 카드(spec stats-board AC-10007.4): 같은 열쇠 board 줄도 bit 줄과 같은 저장일 때만 SnapshotReady.board로 쓰고, m 열쇠 board 줄은
// 고른 기간과 상관없이 그 달('YYYY-MM' = span 첫날의 달) 합계로 months에 모은다(12달 그림용)

type RowOf<P extends SnapshotPart> = Extract<SavedSnapshotRow, { part: P }>

function rowOf<P extends SnapshotPart>(rows: readonly SavedSnapshotRow[], key: SnapshotKey, part: P): RowOf<P> | null {
  return (rows.find((row) => row.key === key && row.part === part) as RowOf<P> | undefined) ?? null
}

const sameSave = (a: SavedSnapshotRow, b: SavedSnapshotRow) =>
  a.asOf === b.asOf &&
  a.sig === b.sig &&
  a.span.from === b.span.from &&
  a.span.to === b.span.to &&
  a.span.prevFrom === b.span.prevFrom &&
  a.span.prevTo === b.span.prevTo

function reportOf(rows: readonly SavedSnapshotRow[], today: string): SavedReport | null {
  const row = rowOf(rows, 'all', 'report')
  if (row === null) return null
  const { daily, monthly } = row.body
  return { numbers: { daily: [...daily], monthly: [...monthly] }, updatedAt: row.updatedAt, asOf: row.asOf, stale: isStale('all', 'report', row.asOf, today) }
}

// bit 몸 + 쓸 수 있는 rx·wide 몸 → 섹션 ready 모양(null 칸은 열쇠를 두지 않는다)
function sectionsOf(bit: SnapshotBodies['bit'], rx: SnapshotBodies['rx'] | null, wide: SnapshotBodies['wide'] | null): Extract<BitSectionsView, { kind: 'ready' }> {
  return {
    kind: 'ready',
    mix: bit.mix,
    hours: bit.hours,
    doctors: bit.doctors,
    ...(bit.sunap === null ? {} : { sunap: bit.sunap }),
    ...(bit.sunapDoctors === null ? {} : { sunapDoctors: bit.sunapDoctors }),
    ...(bit.period === null ? {} : { period: bit.period }),
    ...(rx === null ? {} : { doctorRx: rx.doctorRx }),
    ...(wide?.dropoff == null ? {} : { dropoff: wide.dropoff }),
    ...(wide?.values == null ? {} : { values: wide.values }),
  }
}

// 고치기 전에 저장한 최근 12달(spec year-compare AC-12901.4)은 올해 11달을 작년 12달과 견줬다 → 다시 저장할 때까지 앞 기간 칸
// (prev · prevVisits · prevMix …)을 비운다. 앞 기간을 다 읽지 못했을 때와 같은 모양이라 카드는 견주지 않고 지금 값만 그린다
const PREV_KEY = /^prev([A-Z]|$)/
function withoutPrev(totals: BoardTotals): BoardTotals {
  return JSON.parse(JSON.stringify(totals, (key, value: unknown) => (PREV_KEY.test(key) ? null : value))) as BoardTotals
}

function keyOf(rows: readonly SavedSnapshotRow[], want: SnapshotWant, today: string): SnapshotKeyState {
  if (want.kind !== 'key') return { kind: want.kind }
  const bit = rowOf(rows, want.key, 'bit')
  if (bit === null || (want.month !== null && monthOf(bit.span.from) !== want.month)) return { kind: 'none' }
  const usable = <P extends SnapshotPart>(row: RowOf<P> | null) => (row !== null && sameSave(row, bit) ? row : null)
  const split = usable(rowOf(rows, want.key, 'split'))?.body.split ?? null
  const rx = usable(rowOf(rows, want.key, 'rx'))?.body ?? null
  const boardBody = usable(rowOf(rows, want.key, 'board'))?.body ?? null
  const board = boardBody?.totals ?? null
  const oldYear = want.key === 'q12m' && bit.span.prevTo !== yearAgoEnd(bit.span.to)
  const wideRow = rowOf(rows, 'all', 'wide')
  const wide = wideRow !== null && wideRow.sig === bit.sig ? wideRow.body : null
  return {
    kind: 'ready',
    key: want.key,
    bit: sectionsOf(bit.body, rx, wide),
    split: split === null ? null : { kind: 'split', split, days: [], text: formatRxVisitSplit('', split), headline: rxVisitHeadline(split) },
    lines: rx?.lines ?? null,
    checks: bit.body.checks,
    updatedAt: bit.updatedAt,
    asOf: bit.asOf,
    stale: isStale(bit.key, 'bit', bit.asOf, today),
    board: board !== null && oldYear ? withoutPrev(board) : board,
    ...(boardBody?.uis === undefined ? {} : { uis: boardBody.uis }),
  }
}

// m 열쇠 board 줄 → 'YYYY-MM' → 합계
function monthsOf(rows: readonly SavedSnapshotRow[]): Partial<Record<string, BoardTotals>> {
  const boards = rows.filter((row): row is RowOf<'board'> => row.part === 'board' && /^m\d{2}$/.test(row.key))
  return Object.fromEntries(boards.map((row) => [monthOf(row.span.from), row.body.totals]))
}

/** 고른 기간의 열쇠 상태(custom·old·none·ready)와 all 보고 숫자 · m 열쇠 board 합계(둘 다 기간 고르기와 상관없음) */
export function composeSnapshot(rows: readonly SavedSnapshotRow[], want: SnapshotWant, today: string): ComposedSnapshot {
  return { key: keyOf(rows, want, today), report: reportOf(rows, today), months: monthsOf(rows) }
}
