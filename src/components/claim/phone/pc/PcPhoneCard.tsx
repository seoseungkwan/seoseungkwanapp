'use client'

import type { ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import { isErrorCode } from '@/lib/errors'
import { spanText } from '../mobile/phoneUi'
import type { RelayView } from './usePhoneRelay'

// PC 청구 탭 '폰으로 넣기' 카드(시안 PC ①~④, specs/phone-memo design.md 4-4 · '시안에 없는 글자').
// 날짜 · 수 · 폰 이름만 그린다(환자 글자 없음). 상태와 할 일은 usePhoneRelay가 갖는다.
// 이은 기기마다 시안 PC ③의 줄과 [연결 끊기]를 되풀이하고 아래에 [폰 · 태블릿 더 연결하기]를 둔다(AC-19118.2)

const dayName = (ymd: string) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`
const koreaDay = (iso: string) => {
  const at = Date.parse(iso)
  return Number.isNaN(at) ? '' : dayName(todayInKorea(new Date(at)))
}
/** 마지막 연락: 1분 안이거나 모르면 "방금", 아니면 "{n}분 전" */
export function seenText(seen: string | null, now: number): string {
  const at = seen === null ? Number.NaN : Date.parse(seen)
  if (Number.isNaN(at)) return '방금'
  const minutes = Math.floor((now - at) / 60_000)
  return minutes < 1 ? '방금' : `${minutes}분 전`
}

const NOTE = 'text-small text-ink-2'
const KV_ROW = 'flex items-center justify-between gap-3 text-small'

/** 카드의 말. 의사랑 병원의 폰 ERP 카드(components/erp/uis/UisPhoneCard, specs/phone-erp-uis)는 같은 모양에 말만 바꿔 끼운다 */
export type PhoneWords = {
  title: string
  /** 짝짓기 전. always = 늘 연결이 켜져 있을 때 */
  start: string
  startAlways: string
  /** 폰을 기다리는 동안 */
  wait: string
  /** 이은 기기 아래. always = 늘 연결 */
  open: string
  openAlways: string
  /** 로그인이 풀림 */
  lost: string
}
const ALWAYS = '웹앱을 닫아도 폰 · 태블릿에서 넣을 수 있어요. PC는 켜져 있고 윈도우에 로그인돼 있어야 해요.'
export const MEMO_WORDS: PhoneWords = {
  title: '폰으로 넣기',
  start: '이 탭을 열어 두면 폰에서 메모를 보고 이 PC의 비트에 넣을 수 있어요. 처음 한 번 폰과 짝을 지어 주세요.',
  startAlways: ALWAYS,
  wait: '폰에서 앱 › 청구 › [이 폰 연결]을 누르세요. 숫자가 나오면 아래 창에서 확인해요.',
  open: '이 탭을 닫거나 PC가 잠들면 폰에서 넣을 수 없어요. 다른 일은 다른 탭에서 해 주세요.',
  openAlways: ALWAYS,
  lost: '로그인이 풀려 폰에서 넣을 수 없어요.',
}

type CardProps = {
  view: RelayView
  now: number
  onConnect(): void
  onCancel(): void
  onDisconnect(link: string): void
  onStop(): void
  /** 늘 연결(specs/phone-always 시안 ③): 이어 주는 쪽이 돌린다. ready = 아직 켜는 중이면 거짓(기기 단추를 막는다) */
  always?: { ready: boolean }
  words?: PhoneWords
  /** 카드 아래에 더 그릴 것(늘 연결 켜기 · 끄기) */
  children?: ReactNode
}

/** 짝을 기다리는 동안의 안내 글과 [취소](시안 PC ②) */
function Waiting({ text, onCancel }: { text: string; onCancel(): void }) {
  return (
    <>
      <p className={NOTE}>{text}</p>
      <button type="button" className={`${ds.button.secondary} self-start`} onClick={onCancel}>
        취소
      </button>
    </>
  )
}

/** 제목 옆 알약. 늘 연결이면 이은 기기가 없어도 켜져 있다고 알린다 */
export function PhonePill({ view, always }: Pick<CardProps, 'view' | 'always'>) {
  if (view.k === 'on' && view.run) return <span className={ds.chip.accent}>넣는 중</span>
  if (always) return always.ready ? <span className={ds.chip.positive}>늘 연결됨</span> : <span className={ds.chip.neutral}>켜는 중</span>
  return view.k === 'on' ? <span className={ds.chip.positive}>연결됨</span> : null
}

export function PcPhoneCard({ view, now, onConnect, onCancel, onDisconnect, onStop, always, words = MEMO_WORDS, children }: CardProps) {
  if (view.k === 'none') return null
  const run = view.k === 'on' ? view.run : null
  const blocked = always?.ready === false
  return (
    <section className={`${ds.panel} flex flex-col gap-3 px-6 pt-5.5 pb-5 max-md:px-4`} aria-labelledby="pc-phone-title">
      <h2 id="pc-phone-title" className={`${ds.panelTitle} flex items-center gap-1.5`}>
        {words.title}
        <PhonePill view={view} always={always} />
      </h2>
      {view.k === 'off' && (
        <>
          <p className={NOTE}>{always ? words.startAlways : words.start}</p>
          {view.code && isErrorCode(view.code) && <ErrorCard code={view.code} />}
          <button type="button" className={`${ds.button.primary} self-start`} disabled={blocked} onClick={onConnect}>
            폰 연결하기
          </button>
        </>
      )}
      {view.k === 'wait' && <Waiting text={words.wait} onCancel={onCancel} />}
      {/* 폰으로 몇 번 다시 보내 봐도 못 보냈다(시안에 없는 글자라 그 번호의 오류 카드만, fix-round1 U4) */}
      {view.k === 'on' && view.code && isErrorCode(view.code) && <ErrorCard code={view.code} />}
      {view.k === 'on' && view.erp && (
        <p className={NOTE}>{`폰에서 누른 ${view.erp.from === view.erp.to ? dayName(view.erp.from) : `${dayName(view.erp.from)} ~ ${dayName(view.erp.to)}`} ERP 마감일지를 채우고 있어요.`}</p>
      )}
      {view.k === 'on' && !run && (
        <>
          <ul className="flex flex-col gap-3">
            {view.devices.map((device) => (
              <li key={device.link} className="flex flex-col gap-2 not-first:border-t not-first:border-line not-first:pt-3">
                <dl className="flex flex-col gap-1.5">
                  <div className={KV_ROW}>
                    <dt className="text-muted">{/태블릿|iPad/.test(device.label) ? '태블릿' : '폰'}</dt>
                    <dd className="text-ink">{`${device.label} · ${koreaDay(device.pairedAt)} 연결`}</dd>
                  </div>
                  <div className={KV_ROW}>
                    <dt className="text-muted">마지막 연락</dt>
                    <dd className="text-ink">{seenText(device.seen, now)}</dd>
                  </div>
                </dl>
                <button type="button" className={`${ds.button.secondary} self-start`} aria-label={`${device.label} 연결 끊기`} disabled={blocked} onClick={() => onDisconnect(device.link)}>
                  연결 끊기
                </button>
              </li>
            ))}
          </ul>
          <p className={NOTE}>{always ? words.openAlways : words.open}</p>
          {view.adding ? (
            <Waiting text={words.wait} onCancel={onCancel} />
          ) : (
            <button type="button" className={`${ds.button.secondary} self-start`} disabled={blocked} onClick={onConnect}>
              폰 · 태블릿 더 연결하기
            </button>
          )}
        </>
      )}
      {run && (
        <>
          <p className={NOTE}>{`폰에서 누른 ${spanText(run)} 메모 ${run.total}명을 넣고 있어요.`}</p>
          {run.stopping ? (
            <button type="button" className={`${ds.button.danger} self-start`} disabled>
              멈추는 중…
            </button>
          ) : (
            <button type="button" className={`${ds.button.danger} self-start`} onClick={onStop}>
              멈추기
            </button>
          )}
        </>
      )}
      {children}
    </section>
  )
}

/** 결과 · 메모 칸의 작은 단추 "폰" + 상태 알약(연결됨 · 넣는 중, 늘 연결이면 그 상태). 누르면 같은 카드가 떠 있는 층으로 열린다(design.md 4-4) */
export function PcPhoneButton({ view, onOpen }: { view: RelayView; onOpen(): void }) {
  return view.k === 'none' ? null : <PhoneButton onOpen={onOpen} pill={<PhonePill view={view} />} />
}

export function PhoneButton({ pill, onOpen }: { pill: ReactNode; onOpen(): void }) {
  return (
    <button type="button" className={`${ds.button.secondarySmall} gap-1.5`} onClick={onOpen} aria-haspopup="dialog">
      폰
      {pill}
    </button>
  )
}
