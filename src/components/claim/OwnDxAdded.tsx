'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'

// 필요 상병을 한 번 눌러 넣은 뒤의 상자(specs/claim-easy AC-15303.3, 시안 2 '누른 뒤'). 넣으면 그 환자가 목록에서 빠질 수 있어 환자 자세히 위에 따로 둔다

export function OwnDxAdded({ state, name, dx, gone, onUndo, onClose }: {
  /** busy = 다시 점검하는 중, done = 끝남, stale = 저장했지만 다시 점검하지 못함 */
  state: 'busy' | 'done' | 'stale'
  name: string
  dx: string
  /** 이 줄 말고 함께 사라진 같은 경고 수 */
  gone: number
  onUndo(): Promise<string | null>
  onClose(): void
}) {
  const [error, setError] = useState<string | null>(null)
  const [undoing, setUndoing] = useState(false)
  const undo = async () => {
    if (undoing) return
    setUndoing(true)
    setError(await onUndo())
    setUndoing(false)
  }
  return (
    <div role="status" aria-label="필요 상병 넣기 결과" className="flex flex-col items-start gap-2 rounded-control border border-line bg-positive-soft px-4 py-3 text-small text-ink">
      <b className="font-semibold text-positive">{state === 'done' ? '넣고 다시 점검했어요' : state === 'busy' ? '넣었어요. 다시 점검하는 중이에요…' : '넣었어요. 다시 점검은 하지 못했어요'}</b>
      <p>
        {name} · <b className="font-semibold">{dx}</b>
      </p>
      {state === 'done' && gone > 0 && <p>같은 경고 {gone}건이 함께 사라졌어요.</p>}
      {error && <p role="alert" className={ds.fieldError}>{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={ds.button.secondarySmall} disabled={undoing || state === 'busy'} onClick={() => void undo()}>
          {undoing ? '되돌리는 중…' : '되돌리기'}
        </button>
        <button type="button" className={ds.button.ghostSmall} onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  )
}
