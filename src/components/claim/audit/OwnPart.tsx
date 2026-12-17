'use client'

import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { MAX_ITEMS } from '@/lib/audit/own'
import type { OwnItem } from '@/types/auditOwn'

// '내가 더한 항목' 묶음의 틀(specs/audit-own REQ-15601 · REQ-15603): 머리 줄의 [볼 것 더하기]와 [되돌리기]. 줄은 부르는 쪽이 넣는다

export function OwnPart({ count, off, removed, note, onAdd, onRestore, children }: { count: number; off: boolean; removed: OwnItem | null; note: string; onAdd(): void; onRestore(): void; children?: ReactNode }) {
  const full = count >= MAX_ITEMS
  return (
    <section aria-label="내가 더한 항목">
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <h2 className="text-small font-semibold text-ink-2">내가 더한 항목</h2>
        <button type="button" className={ds.button.secondarySmall} disabled={off || full} onClick={onAdd}>
          볼 것 더하기
        </button>
      </div>
      {full && <p className="px-5 pt-1 text-small text-warning">{MAX_ITEMS}개까지 더할 수 있어요. 더 넣으려면 안 쓰는 것을 빼 주세요.</p>}
      {removed && <Removed text={`'${removed.name}' 항목을 뺐어요.`} onRestore={onRestore} />}
      {note && <p className="px-5 pt-1 text-small text-muted">{note}</p>}
      {children && <ul className="list-none mt-1">{children}</ul>}
    </section>
  )
}

/** 방금 뺀 것과 [되돌리기]. 실사 사례 칸도 쓴다 */
export const Removed = ({ text, onRestore }: { text: string; onRestore(): void }) => (
  <p role="status" className="flex flex-wrap items-center gap-x-2 px-5 pt-1 text-small text-ink-2">
    {text}
    <button type="button" className={`cursor-pointer rounded-control font-medium text-accent underline-offset-3 hover:underline ${ds.focusRing}`} onClick={onRestore}>
      되돌리기
    </button>
  </p>
)
