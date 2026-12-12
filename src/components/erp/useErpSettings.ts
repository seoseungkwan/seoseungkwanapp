'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { isFirstTime, readBitSettings, readUisSettings } from '@/lib/erp/settings'
import { ErpStorageError, loadErpSettings, saveBitErpSettings, saveUisErpSettings } from '@/lib/storage/erpSettings'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { BitErpSettings, UisErpSettings } from '@/types/erp'
import type { ErrorCode } from '@/types/errors'

// 코드 설정 한 줄 읽기 · 저장(specs/erp-tab design.md 7절, AC-11419.3 · AC-11420.3). 이 탭에서 서버에 닿는 곳은 여기뿐이다.
// 탭을 열 때 한 번 읽어 React 상태에만 둔다. 못 읽으면 설정은 null이다 — 빈 설정으로 보면 [저장]이 있던 코드를 지운다.
// 그래서 읽은 뒤에만 저장한다. 비트와 의사랑은 저마다의 칸만 보낸다

type Loaded = { bit: BitErpSettings; bitFirst: boolean; uis: UisErpSettings; uisFirst: boolean }
type Read = { state: 'loading' } | ({ state: 'ready' } & Loaded) | { state: 'failed'; code: ErrorCode }

export type ErpSettings = {
  state: Read['state']
  /** 못 읽은 번호(state가 failed일 때) */
  code: ErrorCode | null
  /** 읽는 중이거나 못 읽었으면 null */
  bit: BitErpSettings | null
  uis: UisErpSettings | null
  /** 읽었는데 저장한 적이 없음 = '처음 한 번' */
  bitFirst: boolean
  uisFirst: boolean
  /** 실패하면 ErpStorageError로 거절한다 */
  saveBit(next: BitErpSettings): Promise<void>
  saveUis(next: UisErpSettings): Promise<void>
  reload(): void
}

const codeOf = (cause: unknown): ErrorCode => (cause instanceof ErpStorageError ? cause.code : 'E-ERP-SETTINGS-READ')

export function useErpSettings(): ErpSettings {
  const [read, setRead] = useState<Read>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    // 클라이언트를 못 만들어도(설정 없는 환경) 같은 읽기 실패다
    Promise.resolve()
      .then(() => loadErpSettings(supabaseBrowser()))
      .then(
        ({ bit, uis }) => {
          if (live) setRead({ state: 'ready', bit: readBitSettings(bit), bitFirst: isFirstTime(bit), uis: readUisSettings(uis), uisFirst: isFirstTime(uis) })
        },
        (cause: unknown) => {
          if (live) setRead({ state: 'failed', code: codeOf(cause) })
        },
      )
    return () => {
      live = false
    }
  }, [attempt])

  const ready = read.state === 'ready'
  const saveBit = useCallback(
    async (next: BitErpSettings) => {
      if (!ready) throw new ErpStorageError('E-ERP-SETTINGS-SAVE')
      await saveBitErpSettings(supabaseBrowser(), next)
      setRead((now) => (now.state === 'ready' ? { ...now, bit: next, bitFirst: false } : now))
    },
    [ready],
  )
  const saveUis = useCallback(
    async (next: UisErpSettings) => {
      if (!ready) throw new ErpStorageError('E-ERP-SETTINGS-SAVE')
      await saveUisErpSettings(supabaseBrowser(), next)
      setRead((now) => (now.state === 'ready' ? { ...now, uis: next, uisFirst: false } : now))
    },
    [ready],
  )
  const reload = useCallback(() => {
    setRead({ state: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  return useMemo(() => {
    const loaded = read.state === 'ready' ? read : null
    return {
      state: read.state,
      code: read.state === 'failed' ? read.code : null,
      bit: loaded?.bit ?? null,
      uis: loaded?.uis ?? null,
      bitFirst: loaded?.bitFirst ?? false,
      uisFirst: loaded?.uisFirst ?? false,
      saveBit,
      saveUis,
      reload,
    }
  }, [read, saveBit, saveUis, reload])
}
