'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadMonths } from '@/lib/cashbook/month'
import { createCashbookStore, type CashbookStore } from '@/lib/storage/cashbook'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { CareCodes, Cashbook, CashCode, CashData, SaveResult } from '@/types/cashbook'

// 수입지출 자료와 저장(specs/cashbook AC-13508.1 · AC-13508.6, design.md §6). 이 탭에서 서버에 닿는 곳은 여기뿐이다.
// 고른 달에 쓸 범위(loadMonths)를 한 번에 읽어 React 상태에만 둔다. 읽은 범위 안에서 달을 바꾸면 다시 읽지 않고, 더 앞 달이면 넓혀 읽는다.
// 범위 밖이면 읽는 동안 data는 null이다 — 앞 달 숫자를 새 달 이름으로 보이지 않는다. 못 읽어도 빈 자료로 바꾸지 않는다.
// 저장이 되면 그 줄만 바꾼다(Patch). 겹친 저장이 서로를 덮지 않고, 읽는 동안 끝난 저장이 그보다 먼저 읽은 자료에 묻히지 않는다

type Patch = (data: CashData) => CashData

// 클라이언트를 못 만들어 던져도(설정 없는 환경) 같은 실패가 되도록 늘 async 함수 안에서 부른다
const store = (): CashbookStore => createCashbookStore(supabaseBrowser())

/** 같은 줄이 있으면 제자리에서 바꾸고 없으면 뒤에 붙인다 */
function put<T>(list: readonly T[], one: T, same: (row: T) => boolean): T[] {
  return list.some(same) ? list.map((row) => (same(row) ? one : row)) : [...list, one]
}

export function useCashbook(selected: string, today: string): Cashbook {
  const { from, to } = loadMonths(selected, today)
  const [held, setHeld] = useState<CashData | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const patches = useRef<Patch[]>([])
  const covered = held !== null && held.from <= from && held.to >= to

  useEffect(() => {
    if (covered) return
    let live = true
    const since = patches.current.length
    const read = async () => store().load(from, to)
    read().then(
      (data) => {
        if (live) setHeld(patches.current.slice(since).reduce((now, patch) => patch(now), data))
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
      setFailed(false)
    }
  }, [covered, from, to, attempt])

  const reload = useCallback(() => {
    setHeld(null)
    setAttempt((n) => n + 1)
  }, [])

  const saves = useMemo(() => {
    async function save<T>(work: (to: CashbookStore) => Promise<T | 'blocked'>, patch: (saved: T) => Patch): Promise<SaveResult> {
      let saved: T | 'blocked'
      try {
        saved = await work(store())
      } catch {
        return 'failed'
      }
      if (saved === 'blocked') return 'blocked'
      const change = patch(saved)
      patches.current.push(change)
      setHeld((now) => (now === null ? null : change(now)))
      return 'ok'
    }
    const made: Omit<Cashbook, 'state' | 'data' | 'reload'> = {
      saveLine: (input, id) => save((to) => to.saveLine(input, id), (line) => (data) => ({ ...data, lines: put(data.lines, line, (l) => l.id === line.id) })),
      deleteLine: (id) => save((to) => to.deleteLine(id), () => (data) => ({ ...data, lines: data.lines.filter((l) => l.id !== id) })),
      saveFixed: (input, id) => save((to) => to.saveFixed(input, id), (fixed) => (data) => ({ ...data, fixed: put(data.fixed, fixed, (f) => f.id === fixed.id) })),
      deleteFixed: (id) => save((to) => to.deleteFixed(id), () => (data) => ({ ...data, fixed: data.fixed.filter((f) => f.id !== id) })),
      toggleSkip: (skip, on) =>
        save(
          (to) => to.setSkip(skip, on),
          () => (data) => {
            const others = data.skips.filter((s) => s.month !== skip.month || s.key !== skip.key)
            return { ...data, skips: on ? [...others, skip] : others }
          },
        ),
      saveRecipe: (recipe) => save((to) => to.saveRecipe(recipe), (saved) => (data) => ({ ...data, recipes: put(data.recipes, saved, (r) => r.groupId === saved.groupId) })),
      saveCares: (cares) => save((to) => to.saveCares(cares), (saved) => (data) => ({ ...data, cares: saved.reduce((list, one) => put(list, one, (c) => c.id === one.id), data.cares) })),
      saveGoal: (goal) => save((to) => to.saveGoal(goal), (saved) => (data) => ({ ...data, goal: saved })),
    }
    return made
  }, [])

  return useMemo(
    () => ({ state: covered ? 'ready' : failed ? 'failed' : 'loading', data: covered ? held : null, reload, ...saves }),
    [covered, failed, held, reload, saves],
  )
}

const NO_CODES: CashCode[] = []

/** 그달 처방 코드 합. 달마다 따로 담아 늦게 온 답이 다른 달을 덮지 않고, 본 달로 돌아오면 다시 읽지 않는다 */
export function useCareCodes(month: string): CareCodes {
  const [held, setHeld] = useState<Readonly<Record<string, CashCode[] | 'failed'>>>({})
  const mine = held[month]
  const needed = mine === undefined

  useEffect(() => {
    if (!needed) return
    const keep = (value: CashCode[] | 'failed') => setHeld((now) => ({ ...now, [month]: value }))
    const read = async () => store().loadCodes(month)
    read().then(keep, () => keep('failed'))
  }, [month, needed])

  const reload = useCallback(() => {
    setHeld((now) => Object.fromEntries(Object.entries(now).filter(([key]) => key !== month)))
  }, [month])

  return useMemo(() => {
    if (mine === undefined) return { state: 'loading', codes: NO_CODES, reload }
    return mine === 'failed' ? { state: 'failed', codes: NO_CODES, reload } : { state: 'ready', codes: mine, reload }
  }, [mine, reload])
}
