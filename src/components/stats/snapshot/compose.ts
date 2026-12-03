import { monthOf } from '@/lib/analytics/dates'
import { formatRxVisitSplit, rxVisitHeadline } from '@/lib/analytics/rxVisitSplit'
import { isStale } from '@/lib/snapshot/keys'
import type { ComposedSnapshot, SavedReport, SavedSnapshotRow, SnapshotBodies, SnapshotKey, SnapshotKeyState, SnapshotPart, SnapshotWant } from '@/types/snapshot'
import type { BitSectionsView } from '@/types/stats'

// 읽은 저장본 줄 합치기(spec stats-snapshot AC-4202.8). 관리자 보는 의원 화면이 고른 열쇠의 줄과 all 줄을 섹션 값·처방별 신환·재진·
// 만든 줄·보고 숫자로 묶는다. 같은 열쇠의 split·rx 줄은 bit 줄과 asOf·span·sig가 모두 같을 때만 쓴다 — 앞 저장에서 남은 줄(예: rx가
// 1MB를 넘어 그날 저장하지 못함)을 섞지 않으려고. all wide 줄(2년 메모리 값)은 sig가 같을 때만 쓴다. 보고 숫자는 저장한 그대로 둔다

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

function keyOf(rows: readonly SavedSnapshotRow[], want: SnapshotWant, today: string): SnapshotKeyState {
  if (want.kind !== 'key') return { kind: want.kind }
  const bit = rowOf(rows, want.key, 'bit')
  if (bit === null || (want.month !== null && monthOf(bit.span.from) !== want.month)) return { kind: 'none' }
  const usable = <P extends SnapshotPart>(row: RowOf<P> | null) => (row !== null && sameSave(row, bit) ? row : null)
  const split = usable(rowOf(rows, want.key, 'split'))?.body.split ?? null
  const rx = usable(rowOf(rows, want.key, 'rx'))?.body ?? null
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
  }
}

/** 고른 기간의 열쇠 상태(custom·old·none·ready)와 all 보고 숫자(기간 고르기와 상관없음) */
export function composeSnapshot(rows: readonly SavedSnapshotRow[], want: SnapshotWant, today: string): ComposedSnapshot {
  return { key: keyOf(rows, want, today), report: reportOf(rows, today) }
}
