import { isMonth } from '@/lib/analytics/dates'

// 이 브라우저의 달마다 통째 저장 방식 기억(spec snap-split REQ-10302, design.md '기억은 브라우저 저장소', cohortFill.ts 꼴).
// 달마다 일(2년 읽기)이 그 달에 너무 많았거나(E-STATS-TOO-BIG) 끝나지 못했으면 그 달은 달 열쇠마다 나눠 읽는다 — 그 달과 방식을 적어 둔다.
// 칸 = `${SNAP_MODE_KEY}:${사용자 id}`, 값 = {"month":"YYYY-MM","mode":"trying"|"split"}(환자 자료 없음).
// 저장소가 막혔거나 사용자 id를 모르면 이 쪽 메모리(사용자 id마다, null은 한 칸)로 기억한다. 어떤 실패도 던지지 않는다

export const SNAP_MODE_KEY = 'ssk-snap-month-mode'

/** trying = 2년 읽기를 시작함(끝나면 지움) · split = 이 달은 나눠 읽기 */
export type SnapMonthMode = 'trying' | 'split'
export type SnapMode = {
  /** 이 달의 방식. 다른 달·없음·모양이 틀리면 null */
  read(month: string): SnapMonthMode | null
  /** null = 지움 */
  write(month: string, mode: SnapMonthMode | null): void
}

type ModeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type Saved = { month: string; mode: SnapMonthMode }

/** 이 쪽 메모리(사용자 id → 기억). 사용자 id null은 빈 글 칸 */
const inPage = new Map<string, Saved>()

// globalThis.localStorage는 꺼내는 것부터 던질 수 있다(막힌 브라우저) — 그때는 저장소 없음
function pageStorage(): ModeStorage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function parse(text: string | null): Saved | null {
  if (text === null) return null
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
    const { month, mode } = value as Record<string, unknown>
    if (typeof month !== 'string' || !isMonth(month) || (mode !== 'trying' && mode !== 'split')) return null
    return { month, mode }
  } catch {
    return null
  }
}

/** 그 사용자의 기억. storage 기본 = globalThis.localStorage(막혔으면 null) */
export function snapModeOf(userId: string | null, storage?: ModeStorage | null): SnapMode {
  const store = userId === null ? null : storage === undefined ? pageStorage() : storage
  const key = `${SNAP_MODE_KEY}:${userId ?? ''}`
  const memoryKey = userId ?? ''
  const pick = (saved: Saved | null | undefined, month: string) => (saved !== null && saved !== undefined && saved.month === month ? saved.mode : null)
  return {
    read(month) {
      if (store !== null) {
        try {
          return pick(parse(store.getItem(key)), month)
        } catch {
          // 읽기 실패 = 메모리
        }
      }
      return pick(inPage.get(memoryKey), month)
    },
    write(month, mode) {
      if (mode === null) inPage.delete(memoryKey)
      else inPage.set(memoryKey, { month, mode })
      if (store === null) return
      try {
        if (mode === null) store.removeItem(key)
        else store.setItem(key, JSON.stringify({ month, mode }))
      } catch {
        // 쓰기 실패 = 메모리만
      }
    },
  }
}
