'use client'

import { useCallback, useEffect, useState } from 'react'
import { openUisDoor, uisPairOf, type UisDoor, type UisDoorState } from '@/lib/bridge/uisDoor'
import { queryLoopback } from '@/lib/helperLink/loopback'
import { keepUisNoted } from '@/lib/storage/helperSeen'
import type { UisState } from '@/types/uisDoor'

// 의사랑 도우미에 붙는 단 하나의 갈고리(spec uis-helper AC-18107.1 · .4 · .5). 앱 틀의 UisPullProvider 한 곳만 부른다.
// on이 거짓(비트 병원 · 체험판 · 다른 의원 보는 중 · 데스크)이면 허용을 묻지도 붙지도 않는다. 저절로 붙을 때는 크롬 묻는 창을 띄우지 않고,
// 사용자가 단추를 눌렀을 때(connect)만 묻는다. 상태(uis.state)는 이어지면 바로, 그 뒤 도우미가 일하는 중이면 5초 · 아니면 30초마다 읽는다

const FAST_MS = 5_000
const SLOW_MS = 30_000

export type UisDoorHook = {
  state: 'off' | UisDoorState
  door: UisDoor | null
  /** 이어진 도우미의 판 */
  version: string | null
  /** 도우미 상태(환자 값 없음). 아직 못 읽었으면 null */
  status: UisState | null
  /** 크롬이 아직 허용을 묻지 않은 PC: 눌러야 물을 수 있다 */
  canAsk: boolean
  /** 사용자가 눌러 (다시) 잇기. 크롬이 허용을 물을 수 있다 */
  connect(): void
  /** 상태를 지금 다시 읽기 */
  refresh(): void
}

export function useUisDoor({ on, hospitalId }: { on: boolean; hospitalId: string | null }): UisDoorHook {
  /** 누른 수. 0이면 저절로 붙는 중 */
  const [asked, setAsked] = useState(0)
  const [door, setDoor] = useState<UisDoor | null>(null)
  const [state, setState] = useState<UisDoorState>('connecting')
  const [status, setStatus] = useState<UisState | null>(null)
  const [reads, setReads] = useState(0)
  const [prompt, setPrompt] = useState(false)

  useEffect(() => {
    if (!on || hospitalId === null) return
    let gone = false
    let opened: UisDoor | null = null
    void Promise.all([uisPairOf(hospitalId), queryLoopback().catch(() => null)]).then(([clinic, direct]) => {
      if (gone) return
      setPrompt(direct === 'prompt')
      const next = openUisDoor({ clinic, direct, allowPrompt: asked > 0 })
      opened = next
      next.onState((now) => {
        if (!gone) setState(now)
      })
      setDoor(next)
      setState(next.state())
    })
    return () => {
      gone = true
      opened?.close()
      setDoor(null)
      setState('connecting')
      setStatus(null)
    }
  }, [on, hospitalId, asked])

  useEffect(() => {
    if (door === null || state !== 'ready') return
    let gone = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      const next = await door.call('uis.state', {}).catch(() => null)
      if (gone) return
      if (next !== null) setStatus(next)
      timer = setTimeout(() => void read(), next?.busy ? FAST_MS : SLOW_MS)
    }
    void read()
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [door, state, reads])

  // 관리자 › 가입 승인의 '도우미' 칸이 읽을 판(spec uis-helper-status AC-20502.1). 짝까지 맞은 뒤(ready)에만 적는다
  const version = state === 'ready' ? (door?.version() ?? null) : null
  useEffect(() => {
    if (door === null || version === null || hospitalId === null) return
    return keepUisNoted(version, hospitalId, () => door.call('uis.state', {}))
  }, [door, version, hospitalId])

  return {
    state: on && hospitalId !== null ? state : 'off',
    door,
    version,
    status,
    canAsk: on && prompt && asked === 0,
    connect: useCallback(() => setAsked((n) => n + 1), []),
    refresh: useCallback(() => setReads((n) => n + 1), []),
  }
}
