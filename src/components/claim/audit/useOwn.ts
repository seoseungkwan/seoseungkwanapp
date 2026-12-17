'use client'

import { useState } from 'react'
import { readAuditOwn, saveAuditOwn } from '@/lib/storage/auditOwn'
import type { AuditOwn } from '@/types/auditOwn'
import { useSaved, type Saved, type SavedRow } from './useSaved'

// 원장이 더한 볼 것 · 실사 사례(specs/audit-own REQ-15601 · REQ-15605). 위험한 곳 · 실사 사례 칸과 살펴보기가 함께 쓴다

export type OwnState = Saved<AuditOwn>

const ROW: SavedRow<AuditOwn> = { read: readAuditOwn, save: saveAuditOwn, failed: 'E-AUDIT-OWN' }
export const useOwn = (): OwnState => useSaved(ROW)

export type OwnList<T> = {
  list: readonly T[]
  /** 방금 뺀 것. 다른 것을 넣거나 고치면 되돌릴 수 없다 */
  removed: T | null
  /** was를 next로 바꾼다. was가 없으면 새로 넣는다(볼 것은 맨 뒤, 사례는 맨 앞) */
  put(was: T | null, next: T): void
  remove(item: T): void
  restore(): void
}

/** 한 목록의 넣기 · 고치기 · 빼기 · 되돌리기. 바꿈은 다른 컴퓨터가 바꾼 목록에도 다시 적용된다(useSaved) */
export function useOwnList<K extends keyof AuditOwn>(own: OwnState, key: K): OwnList<AuditOwn[K][number]> {
  type Item = AuditOwn[K][number]
  const [gone, setGone] = useState<{ item: Item; at: number } | null>(null)
  const list: readonly Item[] = own.value?.[key] ?? []
  const edit = (next: (now: readonly Item[]) => readonly Item[]) => own.change((now) => ({ ...now, [key]: next(now[key]) }))
  return {
    list,
    removed: gone?.item ?? null,
    put(was, next) {
      setGone(null)
      edit((now) => (was && now.some(({ id }) => id === was.id) ? now.map((item) => (item.id === was.id ? next : item)) : key === 'cases' ? [next, ...now] : [...now, next]))
    },
    remove(item) {
      setGone({ item, at: list.findIndex(({ id }) => id === item.id) })
      edit((now) => now.filter(({ id }) => id !== item.id))
    },
    restore() {
      if (!gone) return
      setGone(null)
      edit((now) => (now.some(({ id }) => id === gone.item.id) ? now : [...now.slice(0, gone.at), gone.item, ...now.slice(gone.at)]))
    },
  }
}
