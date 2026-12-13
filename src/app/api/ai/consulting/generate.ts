import 'server-only'
import { costMicroUsd } from '@/lib/ai/cost'
import { polishInput } from '@/lib/ai/consulting/input'
import { readPolish, type Polished } from '@/lib/ai/consulting/output'
import { polishSchema, polishUser, POLISH_SYSTEM } from '@/lib/ai/consulting/prompt'
import { buildReport, type ReportArgs } from '@/lib/consulting/report'
import type { AiErrorCode, AiUsage } from '@/types/aiReport'
import type { ReportAudience } from '@/types/consulting'
import type { callClaude } from '../claude'
import type { addUsage } from '../store'

// 컨설팅 보고서 다듬기 흐름(spec consulting REQ-13220, design.md §14): 읽기 → 화면과 같은 규칙 보고서 → 이름을 지운 자료 → Claude 한 번 → 답 검사.
// 저장하지 않는다(사람이 화면에서 [저장]을 누른다). 던지지 않고 번호로만 알리며 console을 쓰지 않는다(로그 한 줄은 route.ts)

const CALL_TIMEOUT_MS = 80_000 // maxDuration 120초에서 의원 모두의 숫자 읽기 · 사용량 몫을 남긴다

export type PolishDeps = {
  load: () => Promise<Pick<ReportArgs, 'input' | 'others' | 'tasks'> | null>
  callClaude: typeof callClaude
  addUsage: (usage: Parameters<typeof addUsage>[1]) => Promise<boolean>
}
export type PolishResult = ({ ok: true } & Polished) | { ok: false; code: AiErrorCode }

const fail = (code: AiErrorCode): PolishResult => ({ ok: false, code })

/** 이번 달 사용량에 더한다. 실패해도 다듬은 글은 돌려준다(서식 정리와 같다) */
async function record(add: PolishDeps['addUsage'], usage: AiUsage): Promise<void> {
  try {
    await add({ ...usage, costMicroUsd: costMicroUsd(usage) })
  } catch {
    // 사용량만 빠진다
  }
}

export async function polish({ month, audience }: { month: string; audience: ReportAudience }, deps: PolishDeps): Promise<PolishResult> {
  try {
    const args = await deps.load()
    if (args === null) return fail('E-AI-NO-DATA')
    const input = polishInput(buildReport({ ...args, month, audience }), [args.input, ...args.others])
    if (input === null) return fail('E-AI-NO-DATA')
    const answer = await deps.callClaude({ system: POLISH_SYSTEM, user: polishUser(input.data), schema: polishSchema(), effort: 'low' }, { timeoutMs: CALL_TIMEOUT_MS })
    if (answer.usage !== null) await record(deps.addUsage, answer.usage)
    if (!answer.ok) return fail(answer.code)
    const polished = readPolish(answer.text, input)
    return polished === null ? fail('E-AI-FAILED') : { ok: true, ...polished }
  } catch {
    return fail('E-AI-FAILED')
  }
}
