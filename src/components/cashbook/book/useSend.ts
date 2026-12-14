'use client'

import { useRef, useState } from 'react'
import type { CashSay, SaveResult } from '@/types/cashbook'

// 저장 하나의 차례(specs/cashbook design.md §6): 보내는 동안 다시 눌러도 한 번만 보내고, 결과를 아래 가운데 쪽지로 알린다

export const SAVED = '저장했어요'
export const DELETED = '지웠어요'
const FAILED = '저장하지 못했어요. 다시 눌러 주세요'
const BLOCKED = '전화번호나 주민번호처럼 보이는 글은 저장하지 않아요'

export function useSend(say: CashSay) {
  const sending = useRef(false) // 다시 그리기 전에 또 눌러도 막는다
  const [busy, setBusy] = useState(false)

  /** 되면 done을 알리고 true. 안 되면 까닭을 알리고 false — 부르는 쪽은 적은 것을 그대로 둔다 */
  async function send(run: () => Promise<SaveResult>, done: string): Promise<boolean> {
    if (sending.current) return false
    sending.current = true
    setBusy(true)
    const result = await run().catch((): SaveResult => 'failed')
    sending.current = false
    setBusy(false)
    if (result === 'ok') say(done)
    else say(result === 'blocked' ? BLOCKED : FAILED, 'bad')
    return result === 'ok'
  }
  return { busy, send }
}
