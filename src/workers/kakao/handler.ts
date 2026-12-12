import { isErrorCode, isRecord } from '@/lib/bridge/protocol'
import { BAD_REPLY } from '../calendar/read'
import { createAssembler, type AssembleResult } from '../patients/assemble'
import { createKakaoAnswer } from './answer'

// 카톡알림 Worker 메시지(spec kakao-alimtalk design.md 3-4 · 3-5, AC-11315.4) [환자 자료 구역]. kakao.worker.ts가 잇기만 하고 시험은 이 함수를 바로 부른다.
// 화면으로 가는 것은 검사를 지난 답(가린 번호 · 이름 · 상태)과 오류 번호뿐이다. 조각 글자는 통로 포트로만 온다

// 포트의 end는 화면이 kakao를 보내기 전에 이미 떠났다. 이만큼 안 오면 오지 않는 것으로 친다(다른 Worker와 같다)
const TAKE_WAIT_MS = 60_000

export function createHandler(deps: { post(message: unknown): void }) {
  const assembler = createAssembler()

  function takeInTime(id: string): Promise<AssembleResult> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        // 모으던 글자를 지우고 늦은 조각·end를 받지 않는다
        assembler.abort(id, BAD_REPLY)
        resolve({ ok: false, code: BAD_REPLY })
      }, TAKE_WAIT_MS)
      void assembler.take(id).then((result) => {
        clearTimeout(timer)
        resolve(result)
      })
    })
  }

  const answer = createKakaoAnswer({ take: takeInTime, post: deps.post })

  function routePort(message: unknown) {
    if (!isRecord(message)) return
    const { type, id } = message
    if (typeof id !== 'string') return
    if (type === 'chunk') {
      if (typeof message.seq === 'number' && typeof message.data === 'string') assembler.chunk(id, message.seq, message.data)
      else assembler.abort(id, BAD_REPLY)
    } else if (type === 'end') {
      if (typeof message.count === 'number' && typeof message.bytes === 'number' && typeof message.sha256 === 'string') {
        assembler.end(id, message.count, message.bytes, message.sha256)
      } else assembler.abort(id, BAD_REPLY)
    } else if (type === 'abort') {
      assembler.abort(id, isErrorCode(message.code) ? message.code : BAD_REPLY)
    }
  }

  return {
    onScreen(message: unknown): void {
      try {
        if (isRecord(message) && message.type === 'kakao') answer(message)
      } catch {
        // 메시지 하나로 Worker가 멈추지 않는다. 오류 글에는 환자 값이 섞일 수 있어 어디에도 싣지 않는다
      }
    },

    onPort(message: unknown): void {
      try {
        routePort(message)
      } catch {
        // onScreen과 같다
      }
    },
  }
}
