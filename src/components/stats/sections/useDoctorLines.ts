'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isErrorCode } from '@/lib/errors'
import type { NewDoctorLine, SavedDoctorLine } from '@/types/db'
import type { ErrorCode } from '@/types/errors'
import type { DoctorLines } from '@/types/stats'

// 원장님별 진료 만든 줄 읽기·더하기·빼기 (spec room-rx AC-9905.10, 저장은 REQ-9904 lib/storage/doctorLines.ts).
// 통계 화면이 한 번 부르고 저장 함수 셋(lib/storage/doctorLines)을 넘긴다 — 섹션 폴더는 저장소를 직접 부르지 않는다(AC-513.9).
// 더하기·빼기는 바로 저장하고 늘 다시 읽는다(서버 차례 line_order가 줄 차례다).
// asked = 세 칸 묻기에 실을 줄(이름·코드만). 내용이 같으면 같은 값이라, 묻기 effect는 줄이 정말 바뀔 때만 다시 묻는다.
// 실패는 번호 하나다. 저장 실패는 누른 종류 상자에만, 읽기 실패는 두 상자 모두에 보인다(kind null)

export type DoctorLineKind = SavedDoctorLine['kind']
export type DoctorLinesError = { code: ErrorCode; kind: DoctorLineKind | null }

// 저장 함수 셋. 실패는 오류 번호(code)를 가진 값으로 던진다(DoctorLineStoreError)
export type DoctorLineStore = {
  read(): Promise<SavedDoctorLine[]>
  add(line: NewDoctorLine): Promise<void>
  remove(id: string): Promise<void>
}

export type DoctorLinesView = {
  state: 'reading' | 'ready' | 'read-failed'
  fresh: readonly SavedDoctorLine[]
  dose: readonly SavedDoctorLine[]
  asked: DoctorLines
  error: DoctorLinesError | null
  busy: boolean
  // 줄마다 차례로 저장한 뒤 다시 읽는다. 저장했으면 true(상자가 고른 코드를 비운다)
  add(lines: readonly NewDoctorLine[]): Promise<boolean>
  remove(line: SavedDoctorLine): void
  reread(): void
}

const READ_FAILED: ErrorCode = 'E-STATS-LINE-READ-FAILED'
const SAVE_FAILED: ErrorCode = 'E-STATS-LINE-SAVE-FAILED'
const NO_LINES: readonly SavedDoctorLine[] = []

const codeOf = (error: unknown, fallback: ErrorCode): ErrorCode => {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null
  return typeof code === 'string' && isErrorCode(code) ? code : fallback
}
const plain = (lines: readonly SavedDoctorLine[]) => lines.map(({ name, codes }) => ({ name, codes: [...codes] }))

export function useDoctorLines(store: DoctorLineStore): DoctorLinesView {
  const [saved, setSaved] = useState<readonly SavedDoctorLine[]>(NO_LINES)
  const [state, setState] = useState<DoctorLinesView['state']>('reading')
  const [error, setError] = useState<DoctorLinesError | null>(null)
  const [busy, setBusy] = useState(false)
  const mounted = useRef(false)
  const working = useRef(false) // 한 번에 한 일만. 일하는 동안 누름은 버린다

  // 일(없으면 읽기만) → 다시 읽기. 일이 실패해도 다시 읽는다(무엇이 저장됐는지 보이려고)
  const run = useCallback(async (kind: DoctorLineKind | null, work: () => Promise<void>): Promise<boolean> => {
    if (working.current) return false
    working.current = true
    setBusy(true)
    setError(null)
    let failed: DoctorLinesError | null = null
    let worked = false // 일(저장·지우기)이 됐나. 다시 읽기만 실패해도 true — 고른 코드를 비워 같은 줄을 두 번 넣지 않게
    try {
      await work()
      worked = true
    } catch (problem) {
      failed = { code: codeOf(problem, SAVE_FAILED), kind }
    }
    try {
      const lines = await store.read()
      if (mounted.current) {
        setSaved(lines)
        setState('ready')
      }
    } catch (problem) {
      failed ??= { code: codeOf(problem, READ_FAILED), kind: null }
      if (mounted.current) setState('read-failed')
    }
    working.current = false
    if (mounted.current) {
      setBusy(false)
      setError(failed)
    }
    return worked
  }, [store])

  useEffect(() => {
    mounted.current = true
    void run(null, async () => undefined)
    return () => {
      mounted.current = false
    }
  }, [run])

  const fresh = useMemo(() => saved.filter((line) => line.kind === 'fresh'), [saved])
  const dose = useMemo(() => saved.filter((line) => line.kind === 'dose'), [saved])
  const askedKey = JSON.stringify({ fresh: plain(fresh), dose: plain(dose) })
  const asked = useMemo(() => JSON.parse(askedKey) as DoctorLines, [askedKey])

  const add = useCallback(
    (lines: readonly NewDoctorLine[]) =>
      run(lines[0]?.kind ?? null, async () => {
        for (const line of lines) await store.add(line)
      }),
    [run, store],
  )
  const remove = useCallback((line: SavedDoctorLine) => void run(line.kind, () => store.remove(line.id)), [run, store])
  const reread = useCallback(() => void run(null, async () => undefined), [run])

  return { state, fresh, dose, asked, error, busy, add, remove, reread }
}
