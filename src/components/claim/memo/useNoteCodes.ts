'use client'

import { useCallback, useEffect, useState } from 'react'
import { dropNoteCode, MAX_NOTE_BYTES, MAX_NOTE_CHARS, MAX_NOTE_CODES, MAX_NOTE_NAME, noteCodeProblem, putNoteCode, type NoteCodeProblem } from '@/lib/precheck/extras'
import { readClaimNoteCodes, saveClaimNoteCodes } from '@/lib/storage/claimNoteCodes'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { NoteCode } from '@/types/precheck'

// 특정내역을 넣을 처방코드(specs/dx-input REQ-18501): 화면이 열릴 때 읽고, 더하기 · 고치기 · 지우기를 서버에 저장한다. 코드 · 이름 · 문구 틀뿐이다(환자 정보 없음)

export const NOTE_CODE_PROBLEM: Record<NoteCodeProblem, string> = {
  shape: '코드는 1~10자로 적어 주세요. 한글 · 영문 · 숫자와 _ . - 만 되고 빈칸은 안 돼요.',
  name: `이름은 ${MAX_NOTE_NAME}자까지예요.`,
  same: '이미 있는 코드예요. 대문자와 소문자는 같은 코드로 봐요.',
  many: `${MAX_NOTE_CODES}개까지 정할 수 있어요. 쓰지 않는 처방을 지운 뒤 다시 해 주세요.`,
  tplLong: `문구는 ${MAX_NOTE_CHARS}자(한글 2바이트로 ${MAX_NOTE_BYTES}바이트)까지예요.`,
  tplToken: '자동 채움에 없는 {…}가 있어요. 아래 단추로 넣어 주세요.',
  private: '문구에 전화번호 · 주민번호 · 메일처럼 보이는 글이 있어요. 빼고 저장해 주세요.',
}
const SAVE_FAILED = '저장하지 못했어요. 잠시 뒤 다시 해 주세요.'

export type NoteCodes = {
  /** 아직 못 읽었으면 null */
  codes: readonly NoteCode[] | null
  failed: boolean
  /** 더하기(was 없음) · 고치기. 저장되면 null, 아니면 보일 글 */
  put(next: NoteCode, was?: string): Promise<string | null>
  drop(code: string): Promise<string | null>
  retry(): void
}

export function useNoteCodes(): NoteCodes {
  const [codes, setCodes] = useState<readonly NoteCode[] | null>(null)
  const [failed, setFailed] = useState(false)

  const read = useCallback(async () => {
    try {
      const list = await readClaimNoteCodes(supabaseBrowser())
      setCodes((now) => now ?? list) // 읽는 사이 저장했으면 저장한 목록이 새것이다
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => {
    void read()
  }, [read])

  const save = useCallback(async (change: (now: readonly NoteCode[]) => readonly NoteCode[] | NoteCodeProblem): Promise<string | null> => {
    const wrong: { why: NoteCodeProblem | null } = { why: null }
    try {
      const saved = await saveClaimNoteCodes(supabaseBrowser(), (now) => {
        const next = change(now)
        if (typeof next !== 'string') return next
        wrong.why = next
        throw new Error('claim: note code') // 다른 창이 그사이 바꿔 더할 수 없다: 저장하지 않는다(AC-18501.2)
      })
      setCodes(saved)
      setFailed(false)
      return null
    } catch {
      return wrong.why ? NOTE_CODE_PROBLEM[wrong.why] : SAVE_FAILED
    }
  }, [])
  const put = useCallback((next: NoteCode, was?: string) => save((now) => noteCodeProblem(now, next, was) ?? putNoteCode(now, next, was)), [save])
  const drop = useCallback((code: string) => save((now) => dropNoteCode(now, code)), [save])
  const retry = useCallback(() => void read(), [read])

  return { codes, failed, put, drop, retry }
}
