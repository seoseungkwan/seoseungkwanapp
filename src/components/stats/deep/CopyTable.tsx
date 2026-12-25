'use client'

import { ds } from '@/components/ui/classes'
import { copyText } from '../uismerge/useUisMerge'

/** [표 복사]: 엑셀에 붙는 글을 복사하고 알린다(spec stats-deep-who AC-21208.2 · stats-deep-daily AC-21308.2) */
export function CopyTable({ text, onToast }: { text: () => string; onToast: (text: string) => void }) {
  const copy = async () => {
    try {
      await copyText(text())
      onToast('표를 복사했어요. 엑셀에 붙여 넣으세요')
    } catch {
      onToast('복사하지 못했어요. 다시 눌러 주세요')
    }
  }
  return (
    <button type="button" onClick={copy} className={ds.button.compact}>
      표 복사
    </button>
  )
}
