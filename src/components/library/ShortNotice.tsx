'use client'

import { useCallback, useState } from 'react'
import { Toast, TOAST_MS } from '@/components/ui/Toast'

export const NOTICE_MS = TOAST_MS
export type Notice = { text: string; n: number }

// 같은 글도 다시 알리도록 번호를 붙인다. 사라지는 시간은 Toast가 맡는다.
export function useShortNotice() {
  const [notice, setNotice] = useState<Notice | null>(null)
  const say = useCallback((text: string) => setNotice((prev) => ({ text, n: (prev?.n ?? 0) + 1 })), [])
  return { notice, say, clear: () => setNotice(null) }
}

export function ShortNotice({ notice, onDone }: { notice: Notice | null; onDone?: () => void }) {
  return notice && <Toast key={notice.n} text={notice.text} tone={notice.text.startsWith('올리기를 멈췄어요') ? 'info' : 'ok'} onDone={onDone} />
}
