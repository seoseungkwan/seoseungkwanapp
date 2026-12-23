'use client'

import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import { isErrorCode } from '@/lib/errors'
import type { RelayView } from './usePhoneRelay'

// PC 청구 탭 '폰으로 넣기' 카드(시안 PC ①~④, specs/phone-memo design.md 4-4 · '시안에 없는 글자').
// 날짜 · 수 · 폰 이름만 그린다(환자 글자 없음). 상태와 할 일은 usePhoneRelay가 갖는다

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

type CardProps = {
  view: RelayView
  now: number
  onConnect(): void
  onCancel(): void
  onDisconnect(): void
  onStop(): void
}

export function PcPhoneCard({ view, now, onConnect, onCancel, onDisconnect, onStop }: CardProps) {
  if (view.k === 'none') return null
  const run = view.k === 'on' ? view.run : null
  return (
    <section className={`${ds.panel} flex flex-col gap-3 px-6 pt-5.5 pb-5 max-md:px-4`} aria-labelledby="pc-phone-title">
      <h2 id="pc-phone-title" className={`${ds.panelTitle} flex items-center gap-1.5`}>
        폰으로 넣기
        {view.k === 'on' && (run ? <span className={ds.chip.accent}>넣는 중</span> : <span className={ds.chip.positive}>연결됨</span>)}
      </h2>
      {view.k === 'off' && (
        <>
          <p className={NOTE}>이 탭을 열어 두면 폰에서 메모를 보고 이 PC의 비트에 넣을 수 있어요. 처음 한 번 폰과 짝을 지어 주세요.</p>
          {view.code && isErrorCode(view.code) && <ErrorCard code={view.code} />}
          <button type="button" className={`${ds.button.primary} self-start`} onClick={onConnect}>
            폰 연결하기
          </button>
        </>
      )}
      {view.k === 'wait' && (
        <>
          <p className={NOTE}>폰에서 앱 › 청구 › [이 폰 연결]을 누르세요. 숫자가 나오면 아래 창에서 확인해요.</p>
          <button type="button" className={`${ds.button.secondary} self-start`} onClick={onCancel}>
            취소
          </button>
        </>
      )}
      {/* 폰으로 몇 번 다시 보내 봐도 못 보냈다(시안에 없는 글자라 그 번호의 오류 카드만, fix-round1 U4) */}
      {view.k === 'on' && view.code && isErrorCode(view.code) && <ErrorCard code={view.code} />}
      {view.k === 'on' && !run && (
        <>
          <dl className="flex flex-col gap-1.5">
            <div className={KV_ROW}>
              <dt className="text-muted">폰</dt>
              <dd className="text-ink">{`${view.label} · ${koreaDay(view.pairedAt)} 연결`}</dd>
            </div>
            <div className={KV_ROW}>
              <dt className="text-muted">마지막 연락</dt>
              <dd className="text-ink">{seenText(view.seen, now)}</dd>
            </div>
          </dl>
          <p className={NOTE}>이 탭을 닫거나 PC가 잠들면 폰에서 넣을 수 없어요. 다른 일은 다른 탭에서 해 주세요.</p>
          <button type="button" className={`${ds.button.secondary} self-start`} onClick={onDisconnect}>
            연결 끊기
          </button>
        </>
      )}
      {run && (
        <>
          <p className={NOTE}>{`폰에서 누른 ${dayName(run.day)} 메모 ${run.total}명을 넣고 있어요.`}</p>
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
    </section>
  )
}

/** 결과 · 메모 칸의 작은 단추 "폰" + 상태 알약(연결됨 · 넣는 중). 누르면 같은 카드가 떠 있는 층으로 열린다(design.md 4-4) */
export function PcPhoneButton({ view, onOpen }: { view: RelayView; onOpen(): void }) {
  if (view.k === 'none') return null
  const pill = view.k === 'on' ? (view.run ? <span className={ds.chip.accent}>넣는 중</span> : <span className={ds.chip.positive}>연결됨</span>) : null
  return (
    <button type="button" className={`${ds.button.secondarySmall} gap-1.5`} onClick={onOpen} aria-haspopup="dialog">
      폰
      {pill}
    </button>
  )
}
