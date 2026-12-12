'use client'

import { useEffect, useMemo, useState } from 'react'
import { onSnapshotsSaved } from '@/lib/snapshot/savedSignal'
import { readSnapshots } from '@/lib/storage/snapshots'
import type { ComposedSnapshot, SavedSnapshotRow, SnapshotKey, SnapshotWant } from '@/types/snapshot'
import { composeSnapshot } from './snapshot/compose'

// 보는 의원 통째 저장본 읽기 (stats-snapshot REQ-4204 AC-4204.1, design.md §4 '읽기', useSavedInjWeek 꼴).
// 켜져 있으면(통계 화면: 비트 의원 · 병원 정보 다 읽음 · 연결 확인 끝) 고른 기간의 열쇠와 'all'의 줄을 읽는다(custom·old면 'all'만).
// 읽기 함수가 12달 그림용 m01~m12 board 줄도 함께 주어, 합친 답에 고른 열쇠 board(SnapshotReady.board)와 달마다 합계(months)가 든다(spec stats-board AC-10007.4).
// 열쇠 목록·오늘이 바뀌거나 꺼졌다 켜질 때 다시 읽고, 그 전에 물은 답이 늦게 오면 버린다. 열쇠가 같으면(custom ↔ old) 다시 읽지 않고 읽은 줄을 새 기간으로 합친다.
// 저절로 올리기가 끝난 신호(spec saved-first AC-12702.2)가 오면 앞 줄을 보인 채 한 번 더 읽는다(실패하면 앞 줄 그대로).
// RLS가 보는 의원 줄만 준다. 이 훅은 읽기만 하고 아무것도 쓰지 않는다. 받은 저장본(묶음·원장님 이름·처방 코드·수·금액)은 React 상태에만 둔다

export type SavedSnapshotState = { kind: 'off' } | { kind: 'reading' } | { kind: 'fail' } | ({ kind: 'done' } & ComposedSnapshot)

const OFF: SavedSnapshotState = { kind: 'off' }
const READING: SavedSnapshotState = { kind: 'reading' }
const FAIL: SavedSnapshotState = { kind: 'fail' }

// ask = 이 읽기를 가리키는 글(켜진 차례 | 오늘 | 열쇠들). rows null = 읽기 실패
type Held = { ask: string; rows: readonly SavedSnapshotRow[] | null }

const keysOf = (want: SnapshotWant): SnapshotKey[] => (want.kind === 'key' ? [want.key, 'all'] : ['all'])

/** want는 부르는 쪽이 고른 기간이 바뀔 때만 새 값을 준다(useMemo) — 같은 값이면 같은 답을 준다 */
export function useSavedSnapshot(enabled: boolean, want: SnapshotWant, today: string): SavedSnapshotState {
  // 켜진 차례: 그리는 중에 켜짐이 바뀐 것을 보고 켜질 때마다 차례를 올린다(그 차례의 답만 쓴다)
  const [turn, setTurn] = useState(() => ({ enabled, round: enabled ? 1 : 0 }))
  if (turn.enabled !== enabled) setTurn({ enabled, round: enabled ? turn.round + 1 : turn.round })
  const keys = keysOf(want).join(',')
  const ask = `${turn.round}|${today}|${keys}`
  const [held, setHeld] = useState<Held | null>(null)
  // 다시 읽기 신호 수. ask에 넣지 않아 새 답이 올 때까지 앞 줄이 그대로 보인다
  const [signals, setSignals] = useState(0)

  useEffect(() => {
    if (!enabled) return
    return onSnapshotsSaved(() => setSignals((n) => n + 1))
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    let current = true
    readSnapshots(keys.split(',') as SnapshotKey[]).then(
      (rows) => {
        if (current) setHeld({ ask, rows })
      },
      () => {
        if (current) setHeld((before) => (before !== null && before.ask === ask && before.rows !== null ? before : { ask, rows: null }))
      },
    )
    return () => {
      current = false
    }
  }, [enabled, ask, keys, signals])

  return useMemo((): SavedSnapshotState => {
    if (!enabled) return OFF
    if (held === null || held.ask !== ask) return READING
    if (held.rows === null) return FAIL
    return { kind: 'done', ...composeSnapshot(held.rows, want, today) }
  }, [enabled, held, ask, want, today])
}
