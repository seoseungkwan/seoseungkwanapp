import { readKakaoReply } from '@/lib/kakao/reply'
import type { KakaoDo } from '@/types/kakao'
import { BAD_REPLY, readStreamRef, REJECTED } from '../calendar/read'
import type { AssembleResult } from '../patients/assemble'
import type { KakaoWorkerMessage } from './messages'

// kakao 물음 하나에 답 하나(spec kakao-alimtalk AC-11315.4, design.md 3-5) [환자 자료 구역]. 카톡알림 Worker와 예약 Worker가 함께 쓴다.
// 모아 푼 답은 반드시 readKakaoReply를 거친다. 틀린 답 · 전체 전화번호 꼴이 든 답은 내용 없이 E-BRIDGE-BAD-REPLY만 보낸다

const DOES = { status: true, link: true, ping: true, people: true, keep: true, send: true, talks: true, talk: true, patient: true, direct: true, lookup: true, token: true } satisfies Record<KakaoDo, true>
const isDo = (x: unknown): x is KakaoDo => typeof x === 'string' && Object.hasOwn(DOES, x)

/** take = 그 Worker의 조각 모으기(시간 한도까지 기다림) */
export function createKakaoAnswer(deps: { take(id: string): Promise<AssembleResult>; post(message: KakaoWorkerMessage): void }) {
  return (message: Record<string, unknown>): void => {
    const { ticket, do: what } = message
    const ref = readStreamRef(message.targets)
    // 스트림 표가 맞으면 나머지가 틀려도 그 답을 가져가 메모리에서 지운다
    const take = ref && 'id' in ref ? deps.take(ref.id) : Promise.resolve<AssembleResult>({ ok: false, code: ref?.code ?? REJECTED })
    if (!Number.isSafeInteger(ticket)) return // 어느 물음인지 모르면 답할 곳이 없다
    const fail = (code: string) => deps.post({ type: 'kakao', ticket: ticket as number, ok: false, code })
    if (!isDo(what)) return fail(REJECTED)
    void take.then((result) => {
      if (!result.ok) return fail(result.code)
      const reply = readKakaoReply(what, result.json)
      if (reply === null) return fail(BAD_REPLY)
      deps.post({ type: 'kakao', ticket: ticket as number, ok: true, reply })
    })
  }
}
