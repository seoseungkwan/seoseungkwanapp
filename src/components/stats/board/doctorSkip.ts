'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import type { BoardData } from './collect'

// 원장님 체크 칸 상태(spec stats-board REQ-10044, design.md §28). 뺀 원장님 이름 목록을 이 브라우저 저장소 한 열쇠(이름 글자 배열 JSON)에 둔다.
// 서버에는 보내지 않고 의원마다 열쇠를 나누지 않는다(다른 의원 이름은 ∩에서 빠진다). 실제 뺀 목록 = 저장된 이름 ∩ 지금 이름 목록(이름 목록 차례),
// 그것이 이름 목록 모두면 아무도 빼지 않는다. 읽기 · 쓰기가 막히거나 글이 깨졌으면 조용히 빈 목록이다(접기 기억 fold.ts와 같은 방식)

export const DOC_SKIP_KEY = 'ssk-stats-doc-skip'

/** 저장된 뺀 이름(글자만). 읽을 수 없으면 빈 목록 */
export function readDocSkip(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(DOC_SKIP_KEY) ?? null
    if (raw === null) return []
    const list: unknown = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list.filter((name): name is string => typeof name === 'string')
  } catch {
    return []
  }
}

export function writeDocSkip(names: readonly string[]): void {
  try {
    globalThis.localStorage?.setItem(DOC_SKIP_KEY, JSON.stringify(names))
  } catch {
    // 저장소가 막히면 이 창에서만 뺀다
  }
}

/** 실제 뺀 목록: 저장된 이름 ∩ 지금 이름 목록(이름 목록 차례). 이름 목록 모두면(이름이 하나 이하일 때 포함) 빈 목록 */
export function actualSkip(stored: readonly string[], names: readonly string[]): string[] {
  const skip = names.filter((name) => stored.includes(name))
  return skip.length === names.length ? [] : skip
}

/** 꼬리표 '{뺀 이름들} 빼고 보기'(' · '로 이음, 주사치료 보고 AC-2742.4와 같음). 뺀 이름이 없으면 null */
export function skipTag(skip: readonly string[]): string | null {
  return skip.length === 0 ? null : `${skip.join(' · ')} 빼고 보기`
}

/** 통계 화면 원장님 이름 목록: clinic.doctors 이름(차례 그대로), 같은 이름은 하나, 진료의 미지정은 뺀다 */
export function doctorNames(data: Pick<BoardData, 'clinic'>): string[] {
  return [...new Set(data.clinic.doctors.map((doctor) => doctor.name))].filter((name) => name !== NO_DOCTOR)
}

/**
 * 보고 탭 체크 줄 이름(stats-board REQ-10054 AC-10054.1, design.md §34): 보는 기간 이름(차례 그대로) 뒤에 주차별 치료 현황 종이 이름 가운데
 * 기간에 없고 진료의 미지정 · 빈 글(앞뒤 빈칸만 포함)이 아닌 것을 받은 차례로 한 번씩 붙인다
 */
export function withPaperNames(base: readonly string[], paper: readonly string[]): string[] {
  const names = [...base]
  for (const name of paper) {
    if (name !== NO_DOCTOR && name.trim() !== '' && !names.includes(name)) names.push(name)
  }
  return names
}

const SEP = '\u0000'

/**
 * 체크 칸 상태. 처음 그림은 모두 체크이고 그린 뒤 저장소를 읽는다. toggle은 저장된 목록에 그 이름을 더하거나 빼서 쓴다
 * (지금 이름 목록에 없는 이름은 지우지 않는다). 체크가 하나만 남으면 그 이름의 toggle은 아무것도 하지 않는다
 */
export function useDocSkip(names: readonly string[]): { names: readonly string[]; skip: string[]; toggle: (name: string) => void } {
  const [stored, setStored] = useState<readonly string[]>([])
  useEffect(() => {
    const saved = readDocSkip()
    if (saved.length > 0) setStored(saved)
  }, [])

  // 같은 이름 목록을 새 배열로 받아도 뺀 목록 배열은 그대로(카드를 다시 셈하지 않게) — 글자 열쇠가 같으면 같은 배열
  const skipKey = actualSkip(stored, names).join(SEP)
  const skip = useMemo(() => (skipKey === '' ? [] : skipKey.split(SEP)), [skipKey])

  const toggle = useCallback(
    (name: string) => {
      if (!names.includes(name)) return
      let next: string[]
      if (skip.includes(name)) next = skip.filter((one) => one !== name)
      else if (names.length - skip.length <= 1) return
      else next = [...skip, name]
      // 지금 이름은 새 뺀 목록으로 바꾸고 다른 이름(다른 기간 · 다른 의원)은 그대로 둔다
      const written = [...stored.filter((one) => !names.includes(one)), ...next]
      setStored(written)
      writeDocSkip(written)
    },
    [names, skip, stored],
  )

  return { names, skip, toggle }
}
