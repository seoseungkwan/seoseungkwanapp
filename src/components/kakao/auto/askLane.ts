import { todayInKorea } from '@/lib/analytics/dates'
import { BridgeError } from '@/lib/bridge/protocol'
import { openHelper } from '@/lib/helperLink/connect'
import type { KakaoAsk, KakaoReplyOf } from '@/types/kakao'
import type { KakaoScreenMessage, KakaoWorkerMessage } from '@/workers/kakao/messages'
import type { KakaoAnswer } from '../useKakaoHelper'
import type { KakaoAutoLane } from './autoLoop'

// 저절로 보내기가 여는 통로 하나(spec kakao-alimtalk design.md 3-5, TASK-15): 새 kakao Worker + 그 Worker를 붙인 통로. 차례를 잡은 뒤에만 연다.
// 확장은 연결을 하나만 받으므로 둘을 함께 만들고 함께 닫는다. 크롬 묻는 창은 띄우지 않는다(allowPrompt 거짓).
// 화면의 useKakaoHelper와 같은 물음이다: 스트림을 열고 {id}만 Worker에 넘겨 검사를 지난 답을 받는다. 늘 답으로 끝난다(던지지 않음).
// Worker가 죽으면 기다리던 물음도 그 뒤의 물음도 실패다 — 보내기 전에 늘 status를 먼저 물어 죽은 Worker로는 줄을 차지하지 않는다

const FAILED = 'E-ANALYZE-FAILED'
const REJECTED = 'E-BRIDGE-REJECTED'

export function openAskLane(): KakaoAutoLane {
  const worker = new Worker(new URL('@/workers/kakao.worker.ts', import.meta.url), { type: 'module' })
  // 다른 창이 쥐었으면 다시 붙지 않고 다음 차례에 한다(specs/bridge-busy AC-16102.3)
  const bridge = openHelper({ allowPrompt: false, worker, retryBusy: false })
  const waiting = new Map<number, (message: KakaoWorkerMessage) => void>()
  let ticket = 0
  let broken = false

  const fail = (event: Event) => {
    event.preventDefault()
    broken = true
    const all = [...waiting]
    waiting.clear()
    for (const [number, end] of all) end({ type: 'kakao', ticket: number, ok: false, code: FAILED })
  }
  worker.addEventListener('message', (event: MessageEvent<KakaoWorkerMessage>) => {
    const end = waiting.get(event.data.ticket)
    waiting.delete(event.data.ticket)
    end?.(event.data)
  })
  worker.addEventListener('error', fail)
  worker.addEventListener('messageerror', fail)

  return {
    hello: () => bridge.hello(),
    async ask<A extends KakaoAsk>(ask: A): Promise<KakaoAnswer<A>> {
      const today = todayInKorea()
      const targets = await bridge.stream('contact.targets', { kind: 'kakao', from: today, to: today, ask }).then(
        ({ id }) => ({ id }),
        (error: unknown) => ({ code: error instanceof BridgeError ? error.code : REJECTED }),
      )
      if ('code' in targets) return { ok: false, code: targets.code }
      if (broken) return { ok: false, code: FAILED }
      const number = ++ticket
      const answer = new Promise<KakaoWorkerMessage>((resolve) => waiting.set(number, resolve))
      worker.postMessage({ type: 'kakao', ticket: number, do: ask.do, targets } satisfies KakaoScreenMessage)
      const message = await answer
      // 답의 do는 Worker가 물은 일과 맞춰 본 뒤에만 준다(workers/kakao/answer)
      return message.ok ? { ok: true, reply: message.reply as KakaoReplyOf<A['do']> } : { ok: false, code: message.code }
    },
    close() {
      bridge.close()
      worker.terminate()
    },
  }
}
