'use client'

import { useState, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { Dialog } from '../parts/Dialog'
import { useSave } from '../parts/fields'

// 지우기 확인 창(spec consulting AC-13217.5). 다른 창 위에도 뜬다: 부르는 쪽이 {ask, asking, confirm}을 쥐고
// 자기 창 옆에 confirm을 그리며, asking인 동안 자기 창을 busy로 둬 Esc가 확인 창만 닫게 한다. 실패하면 번호를 보이고 남는다

type Ask = { title: string; text: ReactNode; run: () => Promise<unknown>; /** 지운 뒤 */ after?: () => void }

export function useConfirm(): { ask: (ask: Ask) => void; asking: boolean; confirm: ReactNode } {
  const [now, setNow] = useState<Ask | null>(null)
  return { ask: setNow, asking: now !== null, confirm: now === null ? null : <Confirm {...now} onClose={() => setNow(null)} /> }
}

function Confirm({ title, text, run, after, onClose }: Ask & { onClose: () => void }) {
  const { busy, error, save } = useSave('E-CONSULT-DELETE')
  const go = async () => {
    if (!(await save(run))) return
    onClose()
    after?.()
  }
  return (
    <div className="relative z-60">
      <Dialog
        title={title}
        width="md"
        busy={busy}
        onClose={onClose}
        footer={
          <>
            <button type="button" disabled={busy} onClick={onClose} className={ds.button.secondary}>
              그대로 두기
            </button>
            <button type="button" aria-busy={busy || undefined} onClick={() => void go()} className={ds.button.danger}>
              지우기
            </button>
          </>
        }
      >
        <div className="text-body text-ink-2">{text}</div>
        {error}
      </Dialog>
    </div>
  )
}
