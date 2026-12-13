'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { saveKakaoChannel } from '@/lib/storage/kakao'
import type { ErrorCode } from '@/types/errors'
import type { KakaoSettings, SolapiChannel, SolapiTemplate } from '@/types/kakao'
import { cardCode, isSender } from './panes/settings/model'
import type { KakaoHelper } from './useKakaoHelper'

// 솔라피에 이어 둔 채널 · 문구 읽기(spec kakao-alimtalk REQ-11323 · REQ-11324, design.md 3-8). 설정 · 문구 탭이 같이 쓴다(KakaoScreen이 한 번 만든다).
// 보내는 PC의 도우미(0.23.0 이상)만 열쇠가 있어 읽는다. 다른 기기 · 낮은 도우미는 아무것도 묻지 않는다.
// 탭을 처음 열 때 한 번, 그 뒤는 [다시 찾기](reload)로만 읽는다. 채널이 하나뿐이면 저절로 고른다. 서버에는 고른 채널 번호 · 이름만 남는다

/** me 보내는 PC라 읽을 수 있음 · old 보내는 PC지만 도우미가 낮음 · other 보내는 PC가 아님(열쇠를 아직 안 넣은 것도) */
export type SolapiWho = 'me' | 'old' | 'other'

export type Solapi = {
  who: SolapiWho
  /** idle = 아직 읽지 않음(탭을 안 열었거나 읽을 수 없는 기기) */
  status: 'idle' | 'reading' | 'ready' | 'failed'
  /** 읽기가 실패한 까닭(status 'failed'일 때) */
  code: ErrorCode | null
  channels: readonly SolapiChannel[]
  /** 고른 채널의 문구만. 채널을 안 골랐으면 빈 목록 */
  templates: readonly SolapiTemplate[]
  /** 채널 고르기를 저장하는 중 · 저장이 안 됨 */
  picking: boolean
  pickFailed: boolean
  /** 다시 읽는다([다시 찾기] · 열쇠를 바꾼 뒤) */
  reload(): void
  /** channels 안의 채널을 골라 저장한다 */
  pick(id: string): Promise<void>
}

type Read = Pick<Solapi, 'status' | 'code' | 'channels'> & { all: readonly SolapiTemplate[] }
const NONE: Read = { status: 'idle', code: null, channels: [], all: [] }

type Options = {
  helper: KakaoHelper
  settings: Pick<KakaoSettings, 'pcTag' | 'channelId'>
  /** 설정 · 문구 탭이 열려 있나 */
  open: boolean
  onSettings(next: KakaoSettings): void
}

export function useSolapi({ helper, settings, open, onSettings }: Options): Solapi {
  const { ask, talk } = helper
  const who: SolapiWho = !isSender(settings, helper) ? 'other' : talk ? 'me' : 'old'
  const [read, setRead] = useState<Read>(NONE)
  const [picking, setPicking] = useState(false)
  const [pickFailed, setPickFailed] = useState(false)
  const turn = useRef(0)
  const saving = useRef(false)
  // 읽는 동안 바뀐 값을 읽은 뒤에 본다
  const latest = useRef({ channelId: settings.channelId, onSettings })
  useEffect(() => {
    latest.current = { channelId: settings.channelId, onSettings }
  })

  const save = useCallback(async ({ id, name }: SolapiChannel) => {
    if (saving.current) return
    saving.current = true
    setPicking(true)
    setPickFailed(false)
    try {
      latest.current.onSettings(await saveKakaoChannel({ id, name }))
    } catch {
      setPickFailed(true)
    } finally {
      saving.current = false
      setPicking(false)
    }
  }, [])

  const load = useCallback(async () => {
    const mine = ++turn.current
    setRead({ ...NONE, status: 'reading' })
    const answer = await ask({ do: 'talks' })
    if (mine !== turn.current) return // 그 사이 다시 읽거나 읽을 수 없게 됐다
    const code = answer.ok ? answer.reply.code : answer.code
    if (!answer.ok || code !== null) return setRead({ ...NONE, status: 'failed', code: cardCode(code) })
    const { channels, templates } = answer.reply
    setRead({ status: 'ready', code: null, channels, all: templates })
    const only = channels.length === 1 ? channels[0]! : null
    if (only !== null && !channels.some(({ id }) => id === latest.current.channelId)) void save(only)
  }, [ask, save])

  // 탭을 처음 열 때 한 번
  useEffect(() => {
    if (who === 'me' && open && read.status === 'idle') void load()
  }, [load, open, read.status, who])
  // 도우미가 끊기거나 보내는 PC가 바뀌면 비운다(늦은 답도 버린다). 다시 이어지면 다시 읽는다
  useEffect(() => {
    if (who === 'me') return
    turn.current += 1
    setRead(NONE)
  }, [who])

  const reload = useCallback(() => {
    if (who === 'me') void load()
  }, [load, who])
  const pick = useCallback(
    async (id: string) => {
      const channel = read.channels.find((one) => one.id === id)
      if (channel !== undefined) await save(channel)
    },
    [read.channels, save],
  )

  return {
    who,
    status: read.status,
    code: read.code,
    channels: read.channels,
    templates: read.all.filter(({ channelId }) => channelId === settings.channelId),
    picking,
    pickFailed,
    reload,
    pick,
  }
}
