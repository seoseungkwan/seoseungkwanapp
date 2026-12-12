'use client'

import { useEffect, useRef, useState } from 'react'
import { saveFile } from '@/components/patients/saveFile'
import { erpListWorkbook } from '@/lib/erp/excel'
import type { ErpList } from '@/types/erp'
import type { ErrorCode } from '@/types/errors'
import type { ToastNote } from './Toast'
import { TOAST_MS } from './useCopyCell'

// [엑셀로 받기](specs/erp-tab AC-11408.1). 파일은 이 화면 메모리에서 만들어 그 PC에 내려받기만 한다.
// 단추(ExcelButton)는 기간 줄 · 의사랑 줄에 있고 받았다는 쪽지와 실패 글은 ListView가 그린다 — 둘이 이 훅 결과 하나를 함께 쓴다

const FAILED: ErrorCode = 'E-ANALYZE-FAILED'

export type SaveExcel = {
  /** 받을 목록이 있음 */
  ready: boolean
  busy: boolean
  /** '엑셀 파일을 받았어요' 쪽지 */
  note: ToastNote | null
  /** 이 목록으로 만들지 못한 번호. 다시 눌러 되면 사라진다 */
  code: ErrorCode | null
  save(): void
}

export function useSaveExcel(list: ErpList | null): SaveExcel {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<ToastNote | null>(null)
  // 실패는 그 목록의 일이다: 목록을 다시 만들면 앞 실패 글은 보이지 않는다
  const [failed, setFailed] = useState<ErpList | null>(null)
  const working = useRef(false)
  const alive = useRef(true)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      clearTimeout(timer.current)
    }
  }, [])

  const save = async () => {
    if (list === null || working.current) return
    working.current = true
    setBusy(true)
    setFailed(null)
    try {
      const { name, bytes } = await erpListWorkbook(list)
      if (!alive.current) return
      saveFile(bytes.buffer, name)
      setNote({ ok: true, head: '엑셀 파일을 받았어요', tail: name })
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setNote(null), TOAST_MS)
    } catch {
      if (alive.current) setFailed(list)
    } finally {
      working.current = false
      if (alive.current) setBusy(false)
    }
  }

  return { ready: list !== null, busy, note, code: failed !== null && failed === list ? FAILED : null, save: () => void save() }
}
