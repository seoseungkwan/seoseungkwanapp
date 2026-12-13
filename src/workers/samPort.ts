import { isRecord } from '@/lib/bridge/protocol'
import { createAssembler } from './patients/assemble'

// SAM점검 Worker로 온 통로 조각 모으기(specs/sam-check REQ-13007) [환자 자료 구역]. 다 모여 검사를 지난 답만 내준다

// 화면은 도우미가 다 보낸 뒤에 Worker를 부른다. 이만큼 안 오면 오지 않는 것이다(samClient의 60초보다 짧게)
const WAIT_MS = 30_000

export function createSamPort() {
  const assembler = createAssembler()
  const abort = (id: string) => assembler.abort(id, 'E-BRIDGE-BAD-REPLY')
  const takeOne = (id: string) => {
    const timer = setTimeout(() => abort(id), WAIT_MS)
    return assembler.take(id).finally(() => clearTimeout(timer))
  }

  return {
    onPort(message: unknown): void {
      if (!isRecord(message) || typeof message.id !== 'string') return
      const { type, id, seq, data, count, bytes, sha256 } = message
      if (type === 'chunk' && typeof seq === 'number' && typeof data === 'string') assembler.chunk(id, seq, data)
      else if (type === 'end' && typeof count === 'number' && typeof bytes === 'number' && typeof sha256 === 'string') assembler.end(id, count, bytes, sha256)
      else abort(id)
    },

    /** 답 여럿을 물은 차례대로. 하나라도 못 받으면 null. 아무도 안 찾는 답은 지운다(앞에서 하다 만 점검의 파일) */
    async take(ids: string[]): Promise<unknown[] | null> {
      const replies = await Promise.all(ids.map(takeOne))
      assembler.discardUntaken()
      return replies.every((reply) => reply.ok) ? replies.map((reply) => reply.json) : null
    },
  }
}
