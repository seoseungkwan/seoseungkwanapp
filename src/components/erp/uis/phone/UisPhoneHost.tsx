'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { browserPorts, HostFrame, HostUnread, type HostLine, type HostPorts, type HostSeat, type KnownDoor } from '@/components/claim/phone/host/HostFrame'
import { phoneParts } from '@/components/claim/phone/pc/parts'
import { usePhoneRelay, type RelayDeps } from '@/components/claim/phone/pc/usePhoneRelay'
import { readClinicEmr } from '@/components/erp/phone/erpPc'
import { BACK_UIS_PHONE } from '@/lib/auth/backWay'
import type { PhoneHostDoor } from '@/lib/auth/phoneHostDoor.server'
import { BridgeError } from '@/lib/bridge/protocol'
import { openUisDoor, uisPairOf, type UisDoor, type UisDoorState } from '@/lib/bridge/uisDoor'
import { queryLoopback } from '@/lib/helperLink/loopback'
import { keepUisNoted } from '@/lib/storage/helperSeen'
import type { BridgeState } from '@/types/bridge'
import { createUisPhoneClient } from '@/workers/uisPhoneClient'
import { createUisErpRelay } from './uisErpRelay'

// 의사랑 폰을 이어 주는 쪽 /uis-phone(specs/phone-erp-uis REQ-20002, design.md 5절). 뼈대는 비트용(/phone-host)과 같고 여기서 꽂는 것은 셋이다:
// - 통로: 의사랑 창구(47614)에 hello만 하고 붙는다. 도우미가 연 자리임을 안 뒤 로그인한 병원으로 짝을 맞춘다(uis.pair). 다른 병원이면 그 번호를 카드에 알린다
// - 이어 주기: 같은 createPhoneRelay에 의사랑 ERP 이어 주기를 끼운다. 청구메모 글은 하지 않는다(E-PHONE-UIS)
// - 잠그기 · 풀기: 의사랑용 Worker(uisPhone.worker). 청구 화면 · 비트 도우미에는 손대지 않는다

const PORTS = browserPorts('/uis-phone')

export function UisPhoneHost({ door, failed = false, ports = PORTS }: { door: PhoneHostDoor; failed?: boolean; ports?: HostPorts }) {
  return door.k === 'unread' ? <HostUnread ports={ports} /> : <Host door={door} failed={failed} ports={ports} />
}

function Host({ door, failed, ports }: { door: KnownDoor; failed: boolean; ports: HostPorts }) {
  const { line, check } = useUisLine(door.k === 'ok' ? door.hospitalId : undefined)
  return (
    <HostFrame door={door} failed={failed} ports={ports} line={line} check={check} back={BACK_UIS_PHONE}>
      {(seat) => <Relay call={line.call as unknown as RelayDeps['call']} {...seat} />}
    </HostFrame>
  )
}

/** 의사랑 창구의 상태 → 뼈대가 아는 상태. 크롬이 허용을 묻는 중은 아직 붙는 중이다 */
const LINE_STATE: Readonly<Record<UisDoorState, BridgeState>> = {
  connecting: 'connecting',
  asking: 'connecting',
  ready: 'ready',
  'no-helper': 'no-helper',
  'not-allowed': 'not-allowed',
  'old-helper': 'update-helper',
  'other-clinic': 'disconnected',
  busy: 'busy',
  disconnected: 'disconnected',
}

/** 의사랑 창구를 뼈대의 통로로. 소식(phone.hostSay) 말고는 이 연결이 병원 짝을 맞춘 뒤에만 보낸다. 끊기면 통로가 스스로 다시 붙는다 */
function useUisLine(hospitalId: string | undefined): { line: HostLine; check(): Promise<string | null> } {
  const [state, setState] = useState<BridgeState>('connecting')
  const [version, setVersion] = useState<string>()
  const [turn, setTurn] = useState(0)
  /** 병원 확인이 된 연결의 도우미 판. 끊기면 null */
  const [mine, setMine] = useState<string | null>(null)
  const door = useRef<UisDoor | null>(null)
  /** 이 연결의 병원 확인. 실패하면 다음에 다시 한다 */
  const pairing = useRef<Promise<void> | null>(null)

  useEffect(() => {
    let gone = false
    void queryLoopback()
      .catch(() => null)
      .then((direct) => {
        if (gone) return
        const opened = openUisDoor({ clinic: null, direct, allowPrompt: true })
        door.current = opened
        const take = (next: UisDoorState) => {
          if (gone) return
          pairing.current = null
          setMine(null)
          if (next === 'ready') {
            setVersion(opened.version() ?? undefined)
            setTurn((n) => n + 1)
          }
          setState(LINE_STATE[next])
        }
        opened.onState(take)
        take(opened.state())
      })
    return () => {
      gone = true
      door.current?.close()
      door.current = null
    }
  }, [])

  const paired = useCallback((): Promise<void> => {
    const now = door.current
    if (now === null || hospitalId === undefined) return Promise.reject(new BridgeError('E-UIS-OTHER-CLINIC'))
    if (pairing.current === null) {
      const asked = readUisClinic().then(() => uisPairOf(hospitalId)).then((clinic) => now.pair(clinic))
      pairing.current = asked
      asked.then(
        () => {
          if (pairing.current === asked) setMine(now.version())
        },
        () => {
          if (pairing.current === asked) pairing.current = null
        },
      )
    }
    return pairing.current
  }, [hospitalId])
  const call = useCallback<UisDoor['call']>(
    async (cmd, args) => {
      if (cmd !== 'phone.hostSay') await paired()
      if (door.current === null) throw new BridgeError('E-BRIDGE-DISCONNECTED')
      return door.current.call(cmd, args)
    },
    [paired],
  )
  const check = useCallback(
    () =>
      paired().then(
        () => null,
        (error: unknown) => (error instanceof BridgeError ? error.code : 'E-BRIDGE-REJECTED'),
      ),
    [paired],
  )
  // 관리자 › 가입 승인의 '도우미' 칸이 읽을 판(spec uis-helper-status AC-20502.2)
  useEffect(() => {
    const now = door.current
    if (now === null || mine === null || hospitalId === undefined) return
    return keepUisNoted(mine, hospitalId, () => now.call('uis.phone.state', {}))
  }, [mine, hospitalId])
  const close = useCallback(() => door.current?.close(), [])
  return { line: { state, helloError: null, version, turn, call, close, retry: NOTHING }, check }
}
const NOTHING = () => {}

/** 병원이 비트로 바꿔도 병원 번호와 이 PC의 짝은 남는다: 지금 의사랑을 쓰는 병원일 때만 잇는다(AC-20002.3) */
async function readUisClinic(): Promise<void> {
  const emr = await readClinicEmr().catch(() => null)
  if (emr !== 'uisarang') throw new BridgeError(emr === null ? 'E-PAGE-FAILED' : 'E-UIS-OTHER-CLINIC')
}

/** 이어 주기: 화면은 없고 모습만 뼈대에 알린다 */
function Relay({ call, onLink, heard }: { call: RelayDeps['call'] } & HostSeat) {
  const [client] = useState(() => createUisPhoneClient())
  const { relay, view } = usePhoneRelay(() => ({ ...phoneParts(), ...NO_CLAIM, call, channel: { ...NO_INPUT, ask: client.ask as RelayDeps['channel']['ask'], nextAsk: client.nextAsk }, erp: createUisErpRelay, always: true, heard }))
  useEffect(() => () => client.close(), [client])
  useEffect(() => {
    // working은 이어 주기의 하던 일(relay.idle)로 안다. 환자 자료를 들고 있지 않다
    if (relay) onLink({ relay, view, working: false, loaded: false })
  }, [relay, view, onLink])
  return null
}

// 청구 화면이 없는 자리: 비트에서 읽거나 넣는 일은 부르는 곳이 없다(memo: false)
const NO_CLAIM = {
  memo: false,
  busy: () => false,
  reading: () => false,
  has: () => false,
  load: async () => false,
  opensBit: () => false,
  erpReady: () => true,
} as const satisfies Partial<RelayDeps>
const NO_INPUT: Omit<RelayDeps['channel'], 'ask' | 'nextAsk'> = {
  nextRun: () => 0,
  startInput: () => {
    throw new BridgeError('E-PHONE-UIS')
  },
  onPart: () => NOTHING,
  onRefresh: () => NOTHING,
  tell: NOTHING,
  keptMemo: () => null,
  keepMemo: NOTHING,
  inputBusy: () => false,
  setInputBusy: NOTHING,
}
