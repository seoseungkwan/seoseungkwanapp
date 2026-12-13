import type { PolishedText } from '@/lib/ai/consulting/apply'
import type { AiErrorCode } from '@/types/aiReport'
import type { ReportAudience } from '@/types/consulting'

// 보고서의 [AI로 다듬기]가 부르는 유일한 자리(spec consulting REQ-13220, design.md §14). 의원 · 달 · 종류만 POST한다 — 화면의 숫자 · 글은 보내지 않는다.
// 던지지 않고 결과를 값으로 돌려준다. 서버가 검사한 답이라도 모양을 다시 보고, 모르는 답은 모두 E-AI-FAILED다.
// redirect: 'manual' — 로그인이 끊겨 돌려보내는 답을 따라가지 않는다

const PATH = '/api/ai/consulting'
const WAIT_MS = 125_000 // 경로 maxDuration 120초보다 조금 길게
const TEXT_MAX = 300
const QUESTIONS_MAX = 3
const CODES: readonly unknown[] = ['E-AI-BUSY', 'E-AI-LIMIT', 'E-AI-FAILED', 'E-AI-NO-DATA'] satisfies AiErrorCode[]

export type PolishAsk = { hospitalId: string; month: string; audience: ReportAudience }
export type PolishReply = { kind: 'ok'; items: PolishedText[]; questions: string[] } | { kind: 'error'; code: AiErrorCode }

const FAILED: PolishReply = { kind: 'error', code: 'E-AI-FAILED' }
const isLine = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && [...value].length <= TEXT_MAX && !/[<>]/.test(value)

function replyOf(status: number, body: unknown): PolishReply {
  if (typeof body !== 'object' || body === null) return FAILED
  const { code, items, questions } = body as Record<string, unknown>
  if (status !== 200) return CODES.includes(code) ? { kind: 'error', code: code as AiErrorCode } : FAILED
  if (!Array.isArray(items) || !Array.isArray(questions) || questions.length > QUESTIONS_MAX || !questions.every(isLine)) return FAILED
  const lines = items.map((item: unknown): PolishedText | null => {
    const { id, text } = (item ?? {}) as Record<string, unknown>
    return typeof id === 'string' && id !== '' && isLine(text) ? { id, text } : null
  })
  return lines.every((line) => line !== null) ? { kind: 'ok', items: lines, questions } : FAILED
}

export async function polishReport({ hospitalId, month, audience }: PolishAsk): Promise<PolishReply> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), WAIT_MS)
  try {
    const answer = await fetch(PATH, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hospitalId, month, audience }),
      redirect: 'manual', cache: 'no-store', signal: stop.signal,
    })
    return replyOf(answer.status, await answer.json().catch(() => null))
  } catch {
    return { kind: 'error', code: 'E-AI-BUSY' }
  } finally {
    clearTimeout(timer)
  }
}
