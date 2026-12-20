'use client'

import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react'
import { Icon } from '@/components/common/Icon'
import { keepTabInside, useEscape, useReturnFocus } from '@/components/library/dialogBits'
import { look } from '@/components/library/look'
import type { SendConfirm } from '@/lib/patients/kakaoSend'

// 카톡 보내기 확인 창(spec kakao-fu-send AC-15005.1, 시안 .modal). 받는 분 이름을 그려 rows 울타리 안에 둔다.
// 이 창의 [n명에게 보내기]를 눌러야만 첫 차지가 일어난다. 되돌릴 수 없는 일이라 초점은 [취소]에서 시작하고, 바깥을 눌러도 닫히지 않는다([취소] · Esc)

export function KakaoSendConfirm({ text, warning, onSend, onClose }: { text: SendConfirm; warning: string; onSend(): void; onClose(): void }) {
  const cancel = useRef<HTMLButtonElement>(null)
  useReturnFocus()
  useEscape(onClose, false)
  useEffect(() => cancel.current?.focus(), [])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // 이 창을 연 Enter를 누르고 있으면 자동 반복이 단추를 누른다
    if (event.key === 'Enter' && event.repeat) event.preventDefault()
    keepTabInside(event)
  }
  // 앞 단추를 두 번 누른 것의 둘째 누름이 이 단추에 떨어지면 보내지 않는다
  const send = (event: MouseEvent) => {
    if (event.detail <= 1) onSend()
  }

  return (
    <div data-scrim="" className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-canvas/60 p-6">
      <div role="dialog" aria-modal="true" aria-label="카톡 보내기 확인" tabIndex={-1} onKeyDown={onKeyDown} className={`${look.layer} grid w-full max-w-130 gap-3.5 px-6 py-5.5 outline-hidden`}>
        <h2 className="text-subtitle font-semibold text-ink">{text.title}</h2>
        <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-small text-ink">
          <dt className="text-muted">받는 분</dt>
          <dd className="max-h-40 overflow-y-auto wrap-anywhere">
            <b className="font-semibold">{text.names}</b>
          </dd>
          <dt className="text-muted">문구</dt>
          <dd>{text.template}</dd>
          <dt className="text-muted">요금</dt>
          <dd>{text.price}</dd>
        </dl>
        <p className="rounded-control border border-warning/30 bg-warning-soft px-4 py-3 text-small text-ink-2">
          보낸 카톡은 되돌릴 수 없어요. <b className="font-semibold">{warning}</b>
        </p>
        <div className="flex justify-end gap-2">
          <button ref={cancel} type="button" className={look.button} onClick={onClose}>
            취소
          </button>
          <button type="button" className={look.primary} onClick={send}>
            <Icon name="talk" />
            {text.button}
          </button>
        </div>
      </div>
    </div>
  )
}
