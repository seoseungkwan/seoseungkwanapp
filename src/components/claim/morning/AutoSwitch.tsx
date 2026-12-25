'use client'

import { useId, useRef, useState } from 'react'
import { ds } from '@/components/ui/classes'

// [저절로 점검] 켜고 끄기(specs/claim-morning AC-20706.2). 저장은 부르는 쪽이 하고, 저장된 뒤에만 on이 바뀐다: 못 하면 그대로 두고 알린다

const KNOB = `inline-flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-control border border-line-strong bg-surface pr-2.5 pl-1.5 text-small font-semibold text-ink ${ds.focusRing}`

export function AutoSwitch({ on, onToggle }: { on: boolean; onToggle(on: boolean): Promise<void> }) {
  const titleId = useId()
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const toggle = async () => {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setFailed(false)
    try {
      await onToggle(!on)
    } catch {
      setFailed(true)
    }
    sending.current = false
    setBusy(false)
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <b id={titleId} className="text-body font-semibold text-ink">
            저절로 점검
          </b>
          <p className="text-small text-muted">
            {on
              ? '비트 PC에서 웹앱을 그날 처음 열면, 어제까지 덜 끝난 날을 불러와 점검해 둬요. 비트에는 아무것도 넣지 않아요.'
              : '꺼 두면 지금처럼 날짜를 고르고 [자료 불러오기]를 눌러야 점검해요.'}
          </p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-labelledby={titleId} aria-busy={busy || undefined} className={KNOB} onClick={() => void toggle()}>
          <span aria-hidden="true" className={`relative inline-flex h-4.5 w-8 shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-line-strong'}`}>
            <span className={`absolute top-0.5 size-3.5 rounded-full bg-surface ${on ? 'left-4' : 'left-0.5'}`} />
          </span>
          {on ? '켜짐' : '꺼짐'}
        </button>
      </div>
      {failed && (
        <p role="alert" className={ds.fieldError}>
          저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.
        </p>
      )}
    </div>
  )
}
