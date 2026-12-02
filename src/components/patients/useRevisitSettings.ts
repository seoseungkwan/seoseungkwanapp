'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { isErrorCode } from '@/lib/errors'
import { readRevisitDefaults, REVISIT_DEFAULTS, type RevisitDefaults } from '@/lib/patients/revisit'
import { loadRevisitSettings, saveRevisitDefaults } from '@/lib/storage/revisitSettings'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ErrorCode } from '@/types/errors'

// 리비짓 설정(spec patients-excel design.md 3-5): 환자 탭에 들어올 때 revisit_settings 한 줄을 한 번 읽어 React 상태에만 둔다(브라우저 저장소 없음).
// 읽는 중·못 읽음이면 enabled 거짓이다(실패를 켜짐으로 보지 않는다, AC-9603.2). defaults는 칸마다 읽어 틀린 칸만 기본값이다(AC-9607.2).
// 처음 넣는 값 저장은 defaults 칸 하나만 보낸다(리비짓 사용 값은 설정 탭이 따로 저장한다, AC-9603.7). 환자 값은 여기 오지 않는다.
// 처음 넣는 값은 여섯 칸이다(spec revisit-day AC-8604.2): 읽기·저장 모두 readRevisitDefaults로 걸러 옛 칸(status·memo)을 버리고 여섯 칸 + v만 보낸다

export type RevisitSettingsState = 'loading' | 'ready' | 'failed'

export type RevisitSettings = {
  state: RevisitSettingsState
  /** '리비짓 사용'. 읽는 중·못 읽음·줄 없음은 거짓 */
  enabled: boolean
  /** 처음 넣는 값. 줄 없음·읽는 중·못 읽음은 기본값 */
  defaults: RevisitDefaults
  /** 처음 넣는 값 저장(여섯 칸만, 앞뒤 빈칸을 빼고 리비짓 주소에 https://를 붙인다). 검사(checkRevisitDefaults)는 부르는 쪽이 먼저 한다 */
  saveDefaults(d: RevisitDefaults): Promise<'ok' | ErrorCode>
}

type Read = { state: RevisitSettingsState; enabled: boolean; defaults: RevisitDefaults }

const SAVE_ERROR: ErrorCode = 'E-PATIENTS-SETTINGS-SAVE'
const LOADING: Read = { state: 'loading', enabled: false, defaults: REVISIT_DEFAULTS }
const FAILED: Read = { state: 'failed', enabled: false, defaults: REVISIT_DEFAULTS }

const codeOf = (err: unknown): ErrorCode => {
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === 'string' && isErrorCode(code) ? code : SAVE_ERROR
}

export function useRevisitSettings(): RevisitSettings {
  const [read, setRead] = useState<Read>(LOADING)

  useEffect(() => {
    let live = true
    // 클라이언트를 못 만들어도(설정 없는 환경) 같은 읽기 실패다
    Promise.resolve()
      .then(() => loadRevisitSettings(supabaseBrowser()))
      .then(
        (row) => {
          if (live) setRead({ state: 'ready', enabled: row.enabled, defaults: readRevisitDefaults(row.defaults) })
        },
        () => {
          if (live) setRead(FAILED)
        },
      )
    return () => {
      live = false
    }
  }, [])

  const saveDefaults = useCallback(async (d: RevisitDefaults): Promise<'ok' | ErrorCode> => {
    const clean = readRevisitDefaults(d)
    try {
      await saveRevisitDefaults(supabaseBrowser(), { ...clean })
    } catch (err) {
      return codeOf(err)
    }
    setRead((prev) => ({ ...prev, defaults: clean }))
    return 'ok'
  }, [])

  return useMemo(() => ({ ...read, saveDefaults }), [read, saveDefaults])
}
