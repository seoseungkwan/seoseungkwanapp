'use client'

import { useEffect } from 'react'
import { useViewing } from '@/components/shell/viewing'
import { checkMemoBook, saveMemoBook } from '@/lib/storage/memoBook'
import { supabaseBrowser } from '@/lib/supabase/browser'

// 지난 메모 올리기(specs/memo-book design.md 3절, AC-10502.2). Worker가 첫 점검 답 뒤 불러오기마다 한 번 memoBook을 보낸다(jobs.ts postMemoBook).
// 여기서 모양 검사(checkMemoBook)를 지난 장만 claim_memo_books에 올린다(saveMemoBook이 서버 장과 견준다). 실패는 화면에 알리지 않고 다음 불러오기에 다시 한다.
// 관리자 보기 중에는 아무것도 하지 않는다(쓰기는 DB · 브라우저 거르기도 막는다). Worker 하나에 듣는 곳 하나다(useCountsUpload와 같은 꼴):
// 화면을 다시 그려도 한 메시지는 한 번만 올리고, 청구 화면이 떠 있는 동안만 올린다(화면이 사라진 뒤 온 장은 다음 불러오기에 다시)

/** 메시지를 받는 쪽. ClaimWorker(components/claim/claimLoad)도 이 모양이다 */
type MessageSource = { addEventListener(type: 'message', listener: (event: Event) => void): void }

/** Worker마다 듣는 곳 하나와 지금 올려도 되는지 */
const listening = new WeakMap<MessageSource, { on: boolean }>()

/** memoBook 메시지면 검사를 지난 장을 올린다. 어떤 실패도 던지지 않는다 */
function upload(data: unknown) {
  if (typeof data !== 'object' || data === null || (data as { type?: unknown }).type !== 'memoBook') return
  const book = checkMemoBook((data as { book?: unknown }).book)
  if (!book) return
  try {
    saveMemoBook(supabaseBrowser(), book).catch(() => {})
  } catch {
    // 클라이언트를 만들지 못했다. 다음 불러오기에 다시 한다
  }
}

export function useMemoBookUpload(worker: MessageSource): void {
  const viewing = useViewing() !== null
  useEffect(() => {
    let state = listening.get(worker)
    if (!state) {
      const made = { on: false }
      worker.addEventListener('message', (event) => {
        if (made.on) upload((event as MessageEvent<unknown>).data)
      })
      listening.set(worker, made)
      state = made
    }
    const now = state
    now.on = !viewing
    return () => {
      now.on = false
    }
  }, [worker, viewing])
}
