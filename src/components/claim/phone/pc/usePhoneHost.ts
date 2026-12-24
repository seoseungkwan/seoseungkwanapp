'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { BridgeError } from '@/lib/bridge/protocol'
import type { PhoneHostDo, PhoneHostState } from '@/types/bridge'
import { wantsLane } from '../../bitLane'

// 늘 연결(specs/phone-always)이 켜졌는지 도우미에게 묻고 시킨다(phone.host). 켬 표시의 원본은 도우미다(AC-19701.6).
// 꺼져 있으면 붙을 때 한 번만, 켜져 있으면 카드가 살아 있게 3초마다 묻는다(AC-19704.1)

const ASK_MS = 3000
/** 이보다 오래된 소식(초)은 지금 모습이 아니다: 이어 주는 쪽이 새로 켜지는 중에는 앞 브라우저의 마지막 글이 남아 있다 */
const FRESH_S = 15

/** none = 쓸 수 없다(옛 도우미 · 체험판 · 보는 중 · 명령을 모름, AC-19701.7), asking = 아직 답을 못 받았다 */
export type PhoneAlways = {
  /** 시킨 일이 실패한 번호. 다음에 되면 거둔다 */
  code: string | null
  /** 도우미에게 시킨다. phones = 처음 켤 때 끊은 폰 수: 켜진 뒤 그 수만큼 이어질 때까지 폰을 기다리게 한다 */
  act(what: PhoneHostDo, link?: string, phones?: number): Promise<void>
} & ({ k: 'none' | 'asking'; host: null } | { k: 'known'; host: PhoneHostState })

/** 비트 창구와 의사랑 창구(specs/phone-erp-uis)가 같은 명령을 안다 */
type HostCall = (cmd: 'phone.host', args: { do: PhoneHostDo; link?: string }) => Promise<PhoneHostState>

export function usePhoneHost({ call, ready, offered }: { call: HostCall; ready: boolean; offered: boolean }): PhoneAlways {
  const [host, setHost] = useState<PhoneHostState | null>(null)
  const [unknown, setUnknown] = useState(false)
  const [code, setCode] = useState<string | null>(null)
  const latest = useRef(host)
  /** 다시 연결할 폰: 남은 수와, 마지막으로 기다리게 했을 때 이어져 있던 수(아직이면 -1) */
  const comeBack = useRef({ left: 0, seen: -1 })

  const take = useCallback((next: PhoneHostState) => {
    latest.current = next
    setHost(next)
  }, [])

  const run = useCallback(
    async (what: PhoneHostDo, link?: string) => {
      take(await call('phone.host', link === undefined ? { do: what } : { do: what, link }))
      setCode(null)
    },
    [call, take],
  )

  const act = useCallback(
    async (what: PhoneHostDo, link?: string, phones = 0) => {
      // 앞서 켜다 그만뒀으면 그때 끊은 폰이 아직 기다린다
      if (what === 'on') comeBack.current = { left: Math.max(phones, comeBack.current.left), seen: -1 }
      if (what === 'cancelPair' || what === 'close') comeBack.current.left = 0
      try {
        await run(what, link)
      } catch (error) {
        setCode(error instanceof BridgeError ? error.code : 'E-BRIDGE-REJECTED')
      }
    },
    [run],
  )

  /** 시안 ⑥의 두 단계에는 PC에서 [폰 연결하기]를 누르는 일이 없다: 켜자마자 폰을 기다린다(AC-19706.2) */
  const waitPhones = useCallback(() => {
    const now = latest.current
    const wanted = comeBack.current
    if (wanted.left <= 0 || now?.phase !== 'up' || !now.say || now.age === null || now.age > FRESH_S) return
    const { devices, wait, adding, run: entering } = now.say
    if (wait || adding || entering || devices.length <= wanted.seen) return
    comeBack.current = { left: wanted.left - 1, seen: devices.length }
    void act('pair')
  }, [act])

  useEffect(() => {
    if (!ready || !offered || unknown) return
    let live = true
    /** 답을 기다리는 중: 도우미는 일을 하나씩 해서 비트에 넣는 동안은 늦게 답한다 */
    let asking = false
    async function ask() {
      if (asking) return
      asking = true
      try {
        const next = await call('phone.host', { do: 'state' })
        if (!live) return
        take(next)
        waitPhones()
      } catch (error) {
        if (live && error instanceof BridgeError && error.code === 'E-HELPER-UNKNOWN-COMMAND') setUnknown(true)
      } finally {
        asking = false
      }
    }
    void ask()
    const timer = setInterval(() => {
      const quiet = latest.current !== null && !latest.current.on
      // 저절로 올리기가 통로를 바라면 쉰다: 계속 물으면 청구 탭이 통로를 놓지 못한다(quiet-upload)
      if (!quiet && document.visibilityState !== 'hidden' && !wantsLane()) void ask()
    }, ASK_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [ready, offered, unknown, call, take, waitPhones])

  if (!offered || unknown) return { k: 'none', host: null, code, act }
  return host ? { k: 'known', host, code, act } : { k: 'asking', host: null, code, act }
}
