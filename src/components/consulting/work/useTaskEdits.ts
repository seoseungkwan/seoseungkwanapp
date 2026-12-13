'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ConsultStoreError } from '@/lib/storage/consulting'
import type { ConsultTask, TaskDraft } from '@/types/consulting'
import type { ErrorCode } from '@/types/errors'
import { useConsulting } from '../provider'
import { draftOf } from './drafts'

// 표 · 칸반에서 바로 고치기(spec consulting AC-13217.2). 바꾼 값은 바로 보이고, 과제마다 차례로 하나씩 저장한다.
// 저장하는 사이에 또 바꾸면 모아 두었다가 방금 저장된 줄 위에 이어서 저장한다(먼저 바꾼 칸이 되돌아가지 않게).
// 실패하면 바꾼 값을 그대로 쥐고 있다가 [다시 저장]이나 [되돌리기]를 기다린다

export type TaskPatch = Partial<Omit<TaskDraft, 'id' | 'clinicId'>>
type Edits = Readonly<Record<string, TaskPatch>>
const without = (edits: Edits, ids: readonly string[]): Edits => Object.fromEntries(Object.entries(edits).filter(([id]) => !ids.includes(id)))
type Failed = { code: ErrorCode; ids: string[] }

export function useTaskEdits() {
  const { notes, save } = useConsulting()
  const [edits, setEdits] = useState<Edits>({})
  const [failed, setFailed] = useState<Failed | null>(null)
  const rows = useRef(notes.tasks)
  useEffect(() => {
    rows.current = notes.tasks
  })
  const waiting = useRef(new Map<string, TaskPatch>()) // 아직 안 보낸 것
  const sending = useRef(new Set<string>())
  const last = useRef(new Map<string, ConsultTask>()) // 여기서 마지막으로 저장된 줄(목록이 다시 그려지기 전에도 최신)

  const send = useCallback(
    async (id: string) => {
      if (sending.current.has(id)) return
      sending.current.add(id)
      let code: ErrorCode | null = null
      for (let patch = waiting.current.get(id); patch !== undefined && code === null; patch = waiting.current.get(id)) {
        waiting.current.delete(id)
        const [listed, mine] = [rows.current.find((t) => t.id === id), last.current.get(id)]
        const base = mine && (!listed || mine.updatedAt >= listed.updatedAt) ? mine : listed
        if (base === undefined) break // 그 사이 지워진 과제
        try {
          last.current.set(id, await save.task({ ...draftOf(base), ...patch }))
        } catch (error) {
          code = error instanceof ConsultStoreError ? error.code : 'E-CONSULT-SAVE'
          waiting.current.set(id, { ...patch, ...waiting.current.get(id) })
        }
      }
      sending.current.delete(id)
      const left = code
      setFailed((now) => {
        const ids = (now?.ids ?? []).filter((one) => one !== id)
        if (left !== null) return { code: left, ids: [...ids, id] }
        return now === null || ids.length === 0 ? null : { ...now, ids }
      })
      if (left === null) setEdits((now) => without(now, [id]))
    },
    [save],
  )
  const edit = useCallback(
    (id: string, patch: TaskPatch) => {
      waiting.current.set(id, { ...waiting.current.get(id), ...patch })
      setEdits((now) => ({ ...now, [id]: { ...now[id], ...patch } }))
      void send(id)
    },
    [send],
  )
  const again = () => failed?.ids.forEach((id) => void send(id))
  const undo = () => {
    const ids = failed?.ids ?? []
    ids.forEach((id) => waiting.current.delete(id))
    setEdits((now) => without(now, ids))
    setFailed(null)
  }
  return { tasks: notes.tasks.map((t) => (edits[t.id] ? { ...t, ...edits[t.id] } : t)), edit, saving: Object.keys(edits).length > 0, failed, again, undo }
}
