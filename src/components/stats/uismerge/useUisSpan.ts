'use client'

import { useEffect, useMemo, useState } from 'react'
import { composeSnapshot } from '@/components/stats/snapshot/compose'
import { listUisSpans, loadUisSpans, type UisSavedSpan, type UisSpanRow } from '@/lib/storage/uisSpans'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { SavedSnapshotRow, SnapshotReady } from '@/types/snapshot'

// 의사랑 병원의 고른 기간 저장본(spec uis-helper AC-18113.1 · .2). 의사랑 PC가 올린 기간이면 통째 저장본과 같은 모양으로 그리고,
// 없으면 볼 수 있는 기간 목록만 준다. 읽기만 한다. 합계 · 날짜만 있다

/** ready = 그 기간의 저장본(없으면 null) · spans = 볼 수 있는 기간(최근에 올린 것부터) */
export type UisSpanView = { state: 'off' | 'reading' | 'fail' | 'done'; ready: SnapshotReady | null; spans: readonly UisSavedSpan[] }

const NO_SPANS: readonly UisSavedSpan[] = []
const OFF: UisSpanView = { state: 'off', ready: null, spans: NO_SPANS }

// 저장본 맞추기(composeSnapshot)를 그대로 쓰려고 빠른 기간 열쇠 하나를 빌린다. 화면에는 나가지 않는다
const KEY = 'q30d'

function readyOf(rows: readonly UisSpanRow[], savedAt: string, today: string): SnapshotReady | null {
  const saved = rows.map(({ span, part, asOf, sig, body }) => ({ key: KEY, part, asOf, sig, body, span: { ...span, prevFrom: null, prevTo: null }, updatedAt: savedAt }) as SavedSnapshotRow)
  const { key } = composeSnapshot(saved, { kind: 'key', key: KEY, month: null }, today)
  // 고른 기간은 끝 날이 정해져 있어 오래됐다고 하지 않는다
  return key.kind === 'ready' ? { ...key, stale: false } : null
}

type Held<T> = { ask: string; value: T | null }

/** span null = 고른 기간이 저장본 열쇠(빠른 기간)라 목록만 읽는다. turn이 오르면 앞 답을 보인 채 다시 읽는다 */
export function useUisSpan({ on, span, hospitalId, today, turn }: { on: boolean; span: DateRange | null; hospitalId: string | undefined; today: string; turn: number }): UisSpanView {
  const [list, setList] = useState<Held<readonly UisSavedSpan[]> | null>(null)
  const [rows, setRows] = useState<Held<readonly UisSpanRow[]> | null>(null)
  const from = span?.from ?? null
  const to = span?.to ?? null
  const listAsk = hospitalId ?? ''
  const rowsAsk = `${listAsk}|${from}|${to}`

  useEffect(() => {
    if (!on) return
    let current = true
    const client = supabaseBrowser()
    ;(hospitalId === undefined ? listUisSpans(client) : listUisSpans(client, hospitalId)).then(
      (value) => current && setList({ ask: listAsk, value }),
      () => current && setList({ ask: listAsk, value: null }),
    )
    return () => {
      current = false
    }
  }, [on, hospitalId, listAsk, turn])

  useEffect(() => {
    if (!on || from === null || to === null) return
    let current = true
    const client = supabaseBrowser()
    ;(hospitalId === undefined ? loadUisSpans(client, { from, to }) : loadUisSpans(client, { from, to }, hospitalId)).then(
      (value) => current && setRows({ ask: rowsAsk, value }),
      () => current && setRows({ ask: rowsAsk, value: null }),
    )
    return () => {
      current = false
    }
  }, [on, hospitalId, from, to, rowsAsk, turn])

  return useMemo((): UisSpanView => {
    if (!on) return OFF
    const spans = list !== null && list.ask === listAsk ? list : null
    const own = from === null ? { ask: rowsAsk, value: [] } : rows !== null && rows.ask === rowsAsk ? rows : null
    if (spans === null || own === null) return { state: 'reading', ready: null, spans: spans?.value ?? NO_SPANS }
    if (spans.value === null || own.value === null) return { state: 'fail', ready: null, spans: spans.value ?? NO_SPANS }
    const savedAt = spans.value.find((one) => one.span.from === from && one.span.to === to)?.savedAt
    return { state: 'done', ready: savedAt === undefined ? null : readyOf(own.value, savedAt, today), spans: spans.value }
  }, [on, list, rows, listAsk, rowsAsk, from, to, today])
}
