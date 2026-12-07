'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { GroupPicks, ItemId, OnGroupPick } from '@/types/statsBoard'

// 원장님 탭 묶음 고르기 기억(spec stats-board REQ-10053, design.md §33 '기억'). 카드 id → 고른 처방 묶음 이름 배열을
// 이 브라우저 저장소 한 열쇠(JSON 객체)에 둔다. 서버에는 보내지 않고 의원마다 열쇠를 나누지 않는다(이름으로 겹침을 구하므로
// 다른 의원 묶음 이름은 모델에서 빠진다). 읽기 · 쓰기가 막히거나 글이 깨졌으면 조용히 빈 객체다(원장님 체크 칸 doctorSkip.ts와 같은 방식).
// cleanPicks는 받은 HTML 꾸러미(viewer.tsx)도 쓴다 — 저장소를 쓰는 함수는 꾸러미에서 버려지게 모듈 맨 위에서 저장소를 만지지 않는다

export const GROUP_PICK_KEY = 'ssk-stats-group-pick'

const NO_PICKS: GroupPicks = {}

/** 아무 값 → 고르기 기억 모양: 객체(배열 · null 아님)가 아니면 {}, 값이 배열이 아닌 칸 버림, 배열 안 글자 아닌 칸 버림(새 객체 · 새 배열) */
export function cleanPicks(value: unknown): Record<ItemId, string[]> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  // fromEntries는 '__proto__' 같은 칸도 제 칸으로만 만든다(모양을 바꾸지 않음)
  return Object.fromEntries(
    Object.entries(value)
      .filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]))
      .map(([card, names]) => [card, names.filter((name): name is string => typeof name === 'string')]),
  )
}

/** 저장된 기억(JSON.parse → cleanPicks). 저장소가 막혔거나 글이 깨졌으면 {} */
export function readGroupPick(): Record<ItemId, string[]> {
  try {
    const raw = globalThis.localStorage?.getItem(GROUP_PICK_KEY) ?? null
    return raw === null ? {} : cleanPicks(JSON.parse(raw))
  } catch {
    return {}
  }
}

export function writeGroupPick(picks: GroupPicks): void {
  try {
    globalThis.localStorage?.setItem(GROUP_PICK_KEY, JSON.stringify(picks))
  } catch {
    // 저장소가 막히면 이 창에서만 바뀐다
  }
}

/**
 * 쓸 값: 그 카드 = (저장된 그 카드 이름 가운데 all(그 화면 목록의 고를 수 있는 이름)에 없는 것, 저장 차례) + chosen,
 * 다른 카드 칸 그대로(새 객체 · 새 배열). all 밖 이름(다른 의원 · 다른 기간 · 이 기간 없음 묶음)은 지우지 않는다
 */
export function nextPicks(stored: GroupPicks, card: ItemId, chosen: readonly string[], all: readonly string[]): Record<ItemId, string[]> {
  const kept = (stored[card] ?? []).filter((name) => !all.includes(name))
  const others = Object.entries(stored).flatMap(([id, names]): [ItemId, string[]][] =>
    id === card || names === undefined ? [] : [[id, [...names]]],
  )
  return Object.fromEntries([...others, [card, [...kept, ...chosen]]])
}

/**
 * 고르기 상태. 처음 그림은 빈 picks이고 그린 뒤 저장소를 읽는다(읽은 것이 비면 다시 그리지 않음 — 서버 그림과 처음 그림이 같게).
 * onPick = nextPicks → 상태 · 저장소. 같은 기억이면 picks는 같은 객체라 카드를 다시 세지 않는다
 */
export function useGroupPick(): { picks: GroupPicks; onPick: OnGroupPick } {
  const [picks, setPicks] = useState<GroupPicks>(NO_PICKS)
  useEffect(() => {
    const saved = readGroupPick()
    if (Object.keys(saved).length > 0) setPicks(saved)
  }, [])

  const onPick = useCallback<OnGroupPick>(
    (card, chosen, all) => {
      const next = nextPicks(picks, card, chosen, all)
      setPicks(next)
      writeGroupPick(next)
    },
    [picks],
  )

  return useMemo(() => ({ picks, onPick }), [picks, onPick])
}
