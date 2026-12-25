'use client'

import { useCallback, useState } from 'react'
import { BACK_PHONE_HOST } from '@/lib/auth/backWay'
import type { PhoneHostDoor } from '@/lib/auth/phoneHostDoor.server'
import { openClaimChannel, type ClaimChannel } from '../../claimLoad'
import { ClaimScreen, type PhoneParts } from '../../ClaimScreen'
import { useBridge, type UseBridge } from '../../useBridge'
import { useStoreVisits } from '../../useStoreVisits'
import { phoneParts } from '../pc/parts'
import { checkHost } from './hostCheck'
import { browserPorts, HostFrame, HostUnread, type HostPorts, type HostSeat, type KnownDoor } from './HostFrame'

// 비트 폰을 이어 주는 쪽 /phone-host(specs/phone-always REQ-19702, design.md 5절). 붙기 · 알리기 · 시킨 일 · 로그인 · 다시 열기는 뼈대(HostFrame)가 한다.
// 이어 주기는 청구 화면(ClaimScreen)에 묶여 있어 그대로 그리되 보이지 않게 둔다

const PORTS = browserPorts('/phone-host')

export function PhoneHost({ door, failed = false, ports = PORTS }: { door: PhoneHostDoor; failed?: boolean; ports?: HostPorts }) {
  return door.k === 'unread' ? <HostUnread ports={ports} /> : <Host door={door} failed={failed} ports={ports} />
}

function Host({ door, failed, ports }: { door: KnownDoor; failed: boolean; ports: HostPorts }) {
  // 쓸 수 없는 계정이면 Worker를 만들지 않는다. 서버에는 Worker가 없어 null이고, 첫 그림은 어느 쪽이든 비어 있다
  const [channel] = useState(() => (door.k === 'ok' ? openClaimChannel({ reachable: true }) : null))
  const bridge = useBridge({ worker: channel?.worker, route: 'direct', allowPrompt: true })
  const { state, helloError, call, close, retry } = bridge
  const version = bridge.hello?.helperVersion
  useStoreVisits(channel, state, version)
  const check = useCallback(() => checkHost(call), [call])
  return (
    <HostFrame door={door} failed={failed} ports={ports} line={{ state, helloError, version, call, close, retry }} check={check} broken={channel === null ? 'E-RULES-LOAD-FAILED' : null} back={BACK_PHONE_HOST}>
      {(seat) => channel && <Claim bridge={bridge} channel={channel} {...seat} />}
    </HostFrame>
  )
}

function Claim({ bridge, channel, version, onLink, heard }: { bridge: UseBridge; channel: ClaimChannel } & HostSeat) {
  const [phone] = useState<PhoneParts>(() => () => ({ ...phoneParts(), always: true, heard }))
  return <ClaimScreen channel={channel} call={bridge.call} stream={bridge.stream} onProgress={bridge.onProgress} helperVersion={version} phone={phone} share="once" onPhone={onLink} />
}
