'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { copyText } from '@/components/claim/memo/copyMemo'
import { shortDay } from '@/lib/erp/text'
import type { ErpRow } from '@/types/erp'
import type { ToastNote } from './Toast'

// 숫자 칸 누르기 → 클립보드(specs/erp-tab AC-11412.2). 무엇을 복사했는지는 이 화면에만 있고 저장하지 않는다.
// 표시는 '줄 · 날 → 복사한 글자'로 기억한다: 목록이 바뀌어 숫자가 달라지면 그 칸 표시는 저절로 사라진다

/** 쪽지가 보이는 시간(AC-11412.2) */
export const TOAST_MS = 1_800
/** 실패 글은 읽고 적을 동안 더 둔다 */
export const FAILED_MS = 6_000

/** 줄 열쇠 → 날 → 그때 복사한 글자 */
export type Copied = Readonly<Record<string, Readonly<Record<string, string>>>>
export type NowCell = { key: string; date: string } | null

/** '11/2 · 치료현황 도수치료 · 15' */
const tailOf = ({ section, name, col }: ErpRow, date: string, value: string) => `${shortDay(date)} · ${section} ${name}${col === null ? '' : ` ${col}`} · ${value}`

export function useCopyCell(): { copied: Copied; now: NowCell; note: ToastNote | null; copy(row: ErpRow, date: string, value: string): void } {
  const [copied, setCopied] = useState<Copied>({})
  const [now, setNow] = useState<NowCell>(null)
  const [note, setNote] = useState<ToastNote | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const turn = useRef(0)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      clearTimeout(timer.current)
    }
  }, [])

  const copy = useCallback(async (row: ErpRow, date: string, value: string) => {
    const mine = ++turn.current
    const ok = await copyText(value)
    if (!alive.current) return
    if (ok) setCopied((before) => ({ ...before, [row.key]: { ...before[row.key], [date]: value } }))
    if (turn.current !== mine) return // 더 뒤에 누른 칸이 있음: 지금 칸 표시와 쪽지는 그 칸 것이다
    if (ok) setNow({ key: row.key, date })
    const tail = tailOf(row, date, value)
    setNote(ok ? { ok, head: '복사했어요', tail } : { ok, head: '복사하지 못했어요. 다시 누르거나 숫자를 보고 직접 적어 주세요.', tail })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setNote(null), ok ? TOAST_MS : FAILED_MS)
  }, [])

  return { copied, now, note, copy }
}
