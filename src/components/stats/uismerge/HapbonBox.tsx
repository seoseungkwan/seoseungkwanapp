'use client'

import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { ErrorCode } from '@/types/errors'
import { UM_HAP_BUTTON, UM_HAP_LINE, UM_HAP_NONE, umHapDone } from './texts'

// [의사랑 합본 받기] 상자와 받은 줄(spec uis-merge AC-11113.1 · 2 · 6, 시안 hapBox() · .hapbox · .okline).
// 펼친 모양은 끌어 놓기 칸 오른쪽 칸, 접힌 모양은 한 줄(line). 합친 자료가 없으면 못 누르고 `엑셀을 넣어 합치면 눌려요.`,
// 있으면 주 단추. 읽고 합치는 중에는 못 누른다. 받은 뒤 줄은 `의사랑 합본을 이 PC에 저장했어요 · {파일 이름}`, 실패면 그 자리에 오류 카드(다시 누를 수 있음).
// 바이트 · 저장은 부르는 쪽(TASK-16)이 맡고 여기는 파일 이름과 번호만 받는다

/** 합본 받기 상태: 받은 파일 이름(받았으면) · 실패 번호 */
export type UisHapbonView = { saved: string | null; error: ErrorCode | null }

export function HapbonBox({ merged, busy, line, onGet }: { merged: boolean; busy: boolean; line: boolean; onGet: () => void }) {
  return (
    <div
      className={
        line
          ? 'flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-control bg-canvas px-3.5 py-2.5'
          : 'grid content-center gap-2 rounded-control bg-canvas px-4 py-3.5'
      }
    >
      <div>
        <button type="button" className={merged ? ds.button.primary : ds.button.secondary} disabled={!merged || busy} onClick={onGet}>
          <Icon name="download" size={16} className="shrink-0" />
          {UM_HAP_BUTTON}
        </button>
      </div>
      <p className="text-small text-ink-2">{UM_HAP_LINE}</p>
      {!merged && <p className="text-small text-muted">{UM_HAP_NONE}</p>}
    </div>
  )
}

export function HapbonDone({ hapbon }: { hapbon: UisHapbonView }) {
  if (hapbon.error !== null) return <ErrorCard code={hapbon.error} />
  if (hapbon.saved === null) return null
  return (
    <p className="flex items-center gap-1.5 text-body font-medium text-positive">
      <Icon name="check" size={16} className="shrink-0" />
      <span>{umHapDone(hapbon.saved)}</span>
    </p>
  )
}
