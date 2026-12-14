'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useReadOnly } from '@/components/shell/viewing'
import { isErrorCode } from '@/lib/errors'
import { loadInjectionSettings, saveInjectionSettings } from '@/lib/storage/injectionSettings'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ErrorCode } from '@/types/errors'
import type { InjectionItem, InjectionsPlan } from '@/types/patients'

// 정기 주사 설정(specs/plan-count design.md 6절): 환자 탭에 들어올 때 한 번 읽어 React 상태에만 둔다.
// 답은 Worker의 plan에 싣는 모양(InjectionsPlan) 그대로다. 못 읽은 것을 기본값으로 바꾸지 않는다(AC-14903.4)

export type InjectionSettingsHook = {
  /** null = 읽는 중. 저장하면 새 값으로 바뀐다 */
  plan: InjectionsPlan | null
  /** 검사(checkInjections)를 지난 값만 넘긴다 */
  save(items: InjectionItem[]): Promise<'ok' | ErrorCode>
  /** 다시 읽기(못 읽었을 때) */
  reload(): void
}

/** 이 설정의 오류 글. 번호는 리비짓 설정과 같이 쓰지만 errors.ts의 글은 '리비짓 설정'이라 무엇이 안 됐는지는 여기 글로 보인다 */
export const INJECTION_READ_FAILED = '정기 주사 설정을 불러오지 못했어요'
export const INJECTION_SAVE_FAILED = '정기 주사 설정을 저장하지 못했어요'

const READ_ERROR: ErrorCode = 'E-PATIENTS-SETTINGS-READ'
const SAVE_ERROR: ErrorCode = 'E-PATIENTS-SETTINGS-SAVE'

const codeOf = (err: unknown, fallback: ErrorCode): ErrorCode => {
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === 'string' && isErrorCode(code) ? code : fallback
}

export function useInjectionSettings(): InjectionSettingsHook {
  // 관리자가 다른 의원을 보는 중에는 DB가 줄을 안 보여 준다. 빈 답을 '정한 것 없음'으로 읽지 않게 묻지 않고 못 읽음으로 둔다
  const readOnly = useReadOnly()
  const [plan, setPlan] = useState<InjectionsPlan | null>(null)
  const [turn, setTurn] = useState(0)

  useEffect(() => {
    let live = true
    const read = async () => {
      if (readOnly) throw new Error('viewing')
      return loadInjectionSettings(supabaseBrowser())
    }
    read().then(
      (items) => {
        if (live) setPlan({ ok: true, items })
      },
      (err: unknown) => {
        if (live) setPlan({ ok: false, code: codeOf(err, READ_ERROR) })
      },
    )
    return () => {
      live = false
    }
  }, [readOnly, turn])

  const reload = useCallback(() => {
    setPlan(null)
    setTurn((n) => n + 1)
  }, [])

  const save = useCallback(async (items: InjectionItem[]): Promise<'ok' | ErrorCode> => {
    try {
      await saveInjectionSettings(supabaseBrowser(), items)
    } catch (err) {
      return codeOf(err, SAVE_ERROR)
    }
    setPlan({ ok: true, items })
    return 'ok'
  }, [])

  return useMemo(() => ({ plan, save, reload }), [plan, save, reload])
}
