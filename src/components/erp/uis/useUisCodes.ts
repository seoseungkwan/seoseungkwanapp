'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useUisLink } from '@/components/uispull/UisDoorContext'
import type { UisDoor } from '@/lib/bridge/uisDoor'
import { isEmptyUis, readUisCodes, withRules } from '@/lib/erp/settings'
import { ErpStorageError } from '@/lib/storage/erpSettings'
import type { UisErpSettings } from '@/types/erp'
import type { ErrorCode } from '@/types/errors'
import type { ErpUisCodesFile } from '@/types/uisPull'
import type { ErpSettings } from '../useErpSettings'

// 의사랑 코드 설정의 주인은 의사랑 도우미다(spec uis-helper AC-18114.5): 이어져 있으면 도우미 것을 보이고, 저장하면 도우미 → 서버 차례로 함께 저장한다.
// 도우미가 비었고 서버에 있으면 서버 것을 도우미에 넣는다. 도우미가 없는 PC는 지금처럼 서버 것만 쓴다.
// '같이 있으면 세지 않을 처방'은 도우미에만 있고, 되쓸 때 그대로 붙인다(서버로 보내지 않는다)

type Read = { door: UisDoor; codes: ErpUisCodesFile | null; failed: boolean }

export type UisCodes = {
  uis: UisErpSettings | null
  /** 고른 코드가 없는 '처음 한 번' */
  first: boolean
  code: ErrorCode | null
  loading: boolean
  /** helper = 도우미 것, web = 서버 것(도우미와 이어져 있지 않음) */
  where: 'helper' | 'web'
  /** 실패하면 ErpStorageError로 거절한다 */
  save(next: UisErpSettings): Promise<void>
  reload(): void
}

export function useUisCodes(settings: ErpSettings): UisCodes {
  const { state, door } = useUisLink()
  const { uis: web, uisFirst, saveUis } = settings
  const ready = state === 'ready' && door !== null
  const [read, setRead] = useState<Read | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!ready || web === null) return
    let live = true
    const load = async (): Promise<Read> => {
      const { codes } = await door.call('uis.erp.codes', {})
      const mine = codes === null ? null : readUisCodes(codes)
      if (mine !== null && !isEmptyUis(mine)) return { door, codes: mine, failed: false }
      const next = withRules(web, mine)
      // 넣지 못해도 화면은 서버 것을 보인다. 다음에 열 때 다시 넣는다
      if (!isEmptyUis(web)) await door.saveCodes(next).catch(() => null)
      return { door, codes: next, failed: false }
    }
    void load()
      .catch((): Read => ({ door, codes: null, failed: true }))
      .then((next) => {
        if (live) setRead(next)
      })
    return () => {
      live = false
    }
    // web은 처음 읽은 값만 본다: 저장 뒤 바뀐 서버 값으로 도우미를 다시 읽지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, door, web === null, attempt])

  const mine = ready && read?.door === door ? read : null
  const codes = mine?.codes ?? null
  const save = useCallback(
    async (next: UisErpSettings) => {
      if (!ready) return saveUis(next)
      if (codes === null) throw new ErpStorageError('E-ERP-SETTINGS-SAVE')
      const both = withRules(next, codes)
      try {
        await door.saveCodes(both)
      } catch (cause) {
        throw new ErpStorageError('E-ERP-SETTINGS-SAVE', { cause })
      }
      await saveUis(next)
      setRead({ door, codes: both, failed: false })
    },
    [ready, door, codes, saveUis],
  )
  const reload = useCallback(() => {
    setRead(null)
    setAttempt((n) => n + 1)
  }, [])

  return useMemo(() => {
    const waiting = state === 'connecting' || state === 'asking'
    if (!ready) return { uis: waiting ? null : web, first: uisFirst, code: null, loading: waiting, where: 'web', save, reload }
    return {
      uis: codes,
      first: codes !== null && isEmptyUis(codes),
      code: mine?.failed ? 'E-ERP-SETTINGS-READ' : null,
      loading: web !== null && mine === null,
      where: 'helper',
      save,
      reload,
    }
  }, [state, ready, web, uisFirst, codes, mine, save, reload])
}
