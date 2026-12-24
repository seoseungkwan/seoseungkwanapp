'use client'

import { useEffect, useState } from 'react'
import { HostCard } from '@/components/claim/phone/pc/HostCard'
import { PcPhoneCard, type PhoneWords } from '@/components/claim/phone/pc/PcPhoneCard'
import { usePhoneHost } from '@/components/claim/phone/pc/usePhoneHost'
import { ds } from '@/components/ui/classes'
import { useUisLink } from '@/components/uispull/UisDoorContext'
import { compareVersions } from '@/lib/bridge/handshake'
import type { UisDoor } from '@/lib/bridge/uisDoor'

// 의사랑 병원 ERP 마감 › 마감하기 맨 위의 '폰으로 채우기' 카드(specs/phone-erp-uis REQ-20001). 청구 탭의 늘 연결 카드와 같은 모양에 말만 다르다.
// 폰은 늘 연결(의사랑 도우미가 켜 두는 /uis-phone)로만 잇는다: 꺼져 있을 때 [폰 연결하기]는 켜기이고, 켜지면 저절로 폰을 기다린다(usePhoneHost)

/** 폰 명령을 아는 첫 의사랑 도우미 판 */
export const PHONE_UIS_HELPER = '1.2.0'
/** 마지막 연락 글자를 다시 그리는 사이 */
const CLOCK_MS = 30_000

const START = '폰을 한 번 연결해 두면, 밖에서도 숫자를 보고 마감일지를 채울 수 있어요.'
const OPEN = '웹앱을 닫아도 폰 · 태블릿에서 채울 수 있어요. PC는 켜져 있고 윈도우에 로그인돼 있어야 해요.'
const WORDS: PhoneWords = {
  title: '폰으로 채우기',
  start: START,
  startAlways: START,
  wait: '폰에서 앱 › 전체 › ERP 마감 › [이 폰 연결]을 누르세요. 숫자가 나오면 아래 창에서 확인해요.',
  open: OPEN,
  openAlways: OPEN,
  lost: '로그인이 풀려 폰에서 채울 수 없어요.',
}

export function UisPhoneCard() {
  const { state, door, version } = useUisLink()
  // 비트 병원 · 체험판 · 다른 의원 보는 중에는 통로가 꺼져 있다
  if (state !== 'ready' || door === null || version === null) return null
  return compareVersions(version, PHONE_UIS_HELPER) < 0 ? <OldHelper /> : <Card door={door} />
}

function OldHelper() {
  return (
    <section className={`${ds.panel} flex flex-col gap-3 px-6 pt-5.5 pb-5`} aria-labelledby="uis-phone-title">
      <h2 id="uis-phone-title" className={ds.panelTitle}>
        {WORDS.title}
      </h2>
      <p className="text-small text-ink-2">의사랑 도우미가 새 판으로 바뀌면 쓸 수 있어요. 이 PC를 켜 두면 저절로 바뀌어요.</p>
    </section>
  )
}

function Card({ door }: { door: UisDoor }) {
  const { host, code, act } = usePhoneHost({ call: door.call, ready: true, offered: true })
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS)
    return () => clearInterval(timer)
  }, [])
  if (host === null) return null
  if (host.on) return <HostCard host={host} now={now} code={code} words={WORDS} onDo={(what, link) => void act(what, link)} />
  // 켠 뒤 폰 하나를 저절로 기다린다(AC-20001.2). 꺼져 있으면 이은 기기가 없어 나머지 단추는 나오지 않는다
  return <PcPhoneCard view={{ k: 'off', code: code ?? host.code }} now={now} words={WORDS} onConnect={() => void act('on', undefined, 1)} onCancel={NOTHING} onDisconnect={NOTHING} onStop={NOTHING} />
}
const NOTHING = () => {}
