import { addMonths, monthOf, todayInKorea } from '@/lib/analytics/dates'
import type { HeadRead } from '@/lib/storage/claimShare'
import type { ShareHead } from '@/types/claimShare'
import type { DateRange } from '@/types/dates'

// 병원 열쇠를 얻는 차례의 화면 쪽(specs/claim-share REQ-20601). 청구 맞추기(lane.ts)와 연락 표시 맞추기(components/patients/share)가 같이 쓴다.
// 열쇠는 Worker에만 있다: 여기서는 잠근 머리와 '다음에 할 일'만 나른다

/** 답이 없는 서버를 실패로 보는 시간 */
export const DB_MS = 20_000
/** 도우미에 물어도 열쇠를 못 얻었으면 저절로 맞추기가 쉬는 시간: 20초마다 물으면 통로를 다른 창(저절로 올리기)에 비켜 주지 못한다 */
export const KEY_REST_MS = 5 * 60_000
/** 풀리는 머리를 새로 고쳐 두는 날 수 · 아무도 못 푸는 머리를 새로 시작하는 날 수(서버의 시작 함수와 같다) */
const REFRESH_DAYS = 20
const RESTART_DAYS = 45
/** 열쇠를 얻는 물음의 한도: 달 넷 읽기 · 새로 시작 · 마지막 답 */
const KEY_STEPS = 8
const DAY_MS = 86_400_000

/** 답 또는 시간 넘음(null) */
export async function within<A>(answer: Promise<A>, waitMs: number): Promise<A | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs)
  })
  try {
    return await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Worker의 답(lib/precheck/share/keyring.ts의 KeyReply와 같은 모양) */
export type KeyAnswer = { ok: boolean; kid?: string; need?: string; start?: ShareHead; add?: ShareHead; why?: 'few' | 'key' | 'bad' }
export type KeyDeps = {
  readHead(): Promise<HeadRead>
  start(head: ShareHead, mark: string): Promise<ShareHead | null>
  putWraps(head: ShareHead): Promise<boolean>
  ask(m: { head: ShareHead | null; target: string; id: string | null; month: string | null }): Promise<KeyAnswer>
  /** 그 기간의 claim.memos 묶음 번호(도우미 → Worker로 바로 간다) */
  memos(range: DateRange): Promise<string>
  /** 이 PC 비트의 표시(없으면 null) */
  mark(): Promise<string | null>
  now(): number
  /** 도우미에 묻기 바로 앞: 이번에 못 얻으면 저절로 맞추기는 KEY_REST_MS 쉰다 */
  rest(): void
}

/** 머리 → Worker가 달라는 달의 청구메모 → 새로 만들기 · 자리 더하기. 'off' = 맞출 수 없는 병원(지난 메모가 거의 없음) */
export async function openShareKey(deps: KeyDeps): Promise<{ kid: string } | 'off' | 'failed'> {
  const read = await within(deps.readHead(), DB_MS)
  if (!read?.ok) return 'failed'
  let { head, at } = read
  const target = addMonths(monthOf(todayInKorea(new Date(deps.now()))), -2)
  let id: string | null = null
  let month: string | null = null
  for (let step = 0; step < KEY_STEPS; step++) {
    const answer = await deps.ask({ head, target, id, month })
    id = null
    if (answer.ok) {
      const old = at !== null && at < deps.now() - REFRESH_DAYS * DAY_MS
      const next = answer.add ?? (old ? head : null)
      if (next) await within(deps.putWraps(next), DB_MS)
      return answer.kid === undefined ? 'failed' : { kid: answer.kid }
    }
    if (answer.need) {
      month = answer.need
      deps.rest()
      id = await deps.memos({ from: `${month}-01`, to: `${month}-28` })
    } else if (answer.start) {
      deps.rest()
      const mark = await deps.mark()
      if (mark === null) return 'failed'
      head = await within(deps.start(answer.start, mark), DB_MS)
      at = deps.now()
      if (!head) return 'failed'
    } else if (answer.why === 'key' && at !== null && at < deps.now() - RESTART_DAYS * DAY_MS) {
      head = null
      at = null
    } else return answer.why === 'few' ? 'off' : 'failed'
  }
  return 'failed'
}
