import { useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { isErrorCode } from '@/lib/errors'
import type { PhoneHostDo, PhoneHostState } from '@/types/bridge'
import { EMPTY_SAY, fromHostSay } from '../host/hostSay'
import { MEMO_WORDS, PcPhoneCard, PhoneButton, PhonePill, type PhoneWords } from './PcPhoneCard'

// 청구 탭 '폰으로 넣기' 카드의 늘 연결 모습(specs/phone-always REQ-19701 · AC-19704, 시안 PC ①~④).
// 이어 주는 쪽이 도우미에 알린 것만 그린다(기기 이름 · 때 · 날짜와 수 · 번호). 단추는 모두 도우미에게 시킨다

const NOTE = 'text-small text-ink-2'
const Code = ({ code }: { code: string | null }) => (code && isErrorCode(code) ? <ErrorCard code={code} /> : null)

/** 지금 카드 아래에 붙는 [늘 연결 켜기](시안 PC ①) */
export function AlwaysAsk({ disabled, code, onOn }: { disabled: boolean; code: string | null; onOn(): void }) {
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <p className="text-small text-ink">웹앱을 닫아도, 다른 화면을 보고 있어도 넣을 수 있게 할까요?</p>
      <Code code={code} />
      <button type="button" className={`${ds.button.primary} self-start`} disabled={disabled} onClick={onOn}>
        늘 연결 켜기
      </button>
    </div>
  )
}

/** [늘 연결 끄기]: 한 번 묻는다(AC-19701.5) */
function TurnOff({ onOff }: { onOff(): void }) {
  const [asking, setAsking] = useState(false)
  if (!asking)
    return (
      <button type="button" className={`${ds.button.ghost} self-start`} onClick={() => setAsking(true)}>
        늘 연결 끄기
      </button>
    )
  const ask = '늘 연결을 끌까요? 이은 폰 · 태블릿은 모두 끊겨요.'
  return (
    <div role="group" aria-label={ask} className="flex flex-col gap-2 border-t border-line pt-3">
      <p className="text-small text-ink">{ask}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={ds.button.danger}
          onClick={() => {
            setAsking(false)
            onOff()
          }}
        >
          늘 연결 끄기
        </button>
        <button type="button" className={ds.button.secondary} onClick={() => setAsking(false)}>
          취소
        </button>
      </div>
    </div>
  )
}

type HostCardProps = { host: PhoneHostState; now: number; code: string | null; words?: PhoneWords; onDo(what: PhoneHostDo, link?: string): void }

export function HostCard({ host, now, code, words = MEMO_WORDS, onDo }: HostCardProps) {
  const { phase } = host
  const off = <TurnOff onOff={() => onDo('close')} />
  if (phase === 'login' || phase === 'lost')
    return (
      <section className={`${ds.panel} flex flex-col gap-3 px-6 pt-5.5 pb-5 max-md:px-4`} aria-labelledby="pc-phone-title">
        <h2 id="pc-phone-title" className={`${ds.panelTitle} flex items-center gap-1.5`}>
          {words.title}
          {phase === 'lost' && <span className={ds.chip.warning}>멈춤</span>}
        </h2>
        {phase === 'login' ? (
          <>
            <p className={NOTE}>새로 뜬 창에서 로그인해 주세요. 끝나면 그 창은 저절로 닫혀요.</p>
            <Code code={code} />
            <button type="button" className={`${ds.button.secondary} self-start`} onClick={() => onDo('cancelLogin')}>
              취소
            </button>
          </>
        ) : (
          <>
            <p role="alert" className="rounded-control border border-warning-edge bg-warning-soft px-3.5 py-3 text-small text-warning">
              {words.lost}
              <br />
              [다시 로그인]을 누르면 작은 창이 떠요. 폰은 다시 연결하지 않아도 돼요.
            </p>
            <Code code={code ?? host.code} />
            <button type="button" className={`${ds.button.primary} self-start`} onClick={() => onDo('login')}>
              다시 로그인
            </button>
            {off}
          </>
        )}
      </section>
    )
  return (
    <PcPhoneCard
      view={fromHostSay(host.say ?? EMPTY_SAY)}
      now={now}
      always={{ ready: phase === 'up' }}
      words={words}
      onConnect={() => onDo('pair')}
      onCancel={() => onDo('cancelPair')}
      onDisconnect={(link) => onDo('unpair', link)}
      onStop={() => onDo('stop')}
    >
      <Code code={code ?? host.code} />
      {off}
    </PcPhoneCard>
  )
}

/** 결과 · 메모 칸의 작은 단추(AC-19704.1): 카드와 같은 알약 */
export function HostButton({ host, onOpen }: { host: PhoneHostState; onOpen(): void }) {
  const pill =
    host.phase === 'lost' ? <span className={ds.chip.warning}>멈춤</span> : host.phase === 'login' ? null : <PhonePill view={fromHostSay(host.say ?? EMPTY_SAY)} always={{ ready: host.phase === 'up' }} />
  return <PhoneButton onOpen={onOpen} pill={pill} />
}
