import { addMonths, isMonth, monthOf, todayInKorea } from '@/lib/analytics/dates'
import { supabaseServer } from '@/lib/supabase/server'
import type { AiErrorCode } from '@/types/aiReport'
import type { ReportAudience } from '@/types/consulting'
import { callClaude } from '../claude'
import { emptyReply, guardAdmin } from '../location/guard'
import { addUsage } from '../store'
import { polish } from './generate'
import { loadArgs } from './load'

// POST /api/ai/consulting (spec consulting REQ-13220, design.md §14). 컨설팅 › AI 보고서의 글 다듬기. 관리자만 쓴다.
// 받는 것은 { hospitalId, month, audience } 셋뿐이다 — 숫자와 글은 서버가 로그인 세션으로 다시 읽는다(다른 열쇠가 있으면 400).
// 400·401·403·500은 상태만. { code }로 답하는 모든 경우에 console.error('[api/ai/consulting]', code) 한 줄만 — 의원 · 글 · 숫자 · 답은 남기지 않는다.
// 이 파일은 Next가 아는 이름(POST·runtime·maxDuration)만 export한다
export const runtime = 'nodejs'
export const maxDuration = 120

const BODY_MAX = 500
const MONTHS_BACK = 12 // 화면이 고르게 하는 달(ReportScreen)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const KEYS = ['audience', 'hospitalId', 'month']
const STATUS: Record<AiErrorCode, number> = { 'E-AI-NO-DATA': 404, 'E-AI-LIMIT': 402, 'E-AI-BUSY': 503, 'E-AI-FAILED': 502 }

type Ask = { hospitalId: string; month: string; audience: ReportAudience }

function fail(code: AiErrorCode): Response {
  console.error('[api/ai/consulting]', code)
  return Response.json({ code }, { status: STATUS[code], headers: { 'Cache-Control': 'no-store' } })
}

async function readAsk(request: Request, today: string): Promise<Ask | null> {
  let body: unknown
  try {
    const text = await request.text()
    if (text.length > BODY_MAX) return null
    body = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body) || Object.keys(body).sort().join() !== KEYS.join()) return null
  const { hospitalId, month, audience } = body as Record<string, unknown>
  if (typeof hospitalId !== 'string' || !UUID.test(hospitalId) || typeof month !== 'string' || !isMonth(month)) return null
  const now = monthOf(today)
  if (month > now || month < addMonths(now, -MONTHS_BACK) || (audience !== 'internal' && audience !== 'owner')) return null
  return { hospitalId, month, audience }
}

export async function POST(request: Request): Promise<Response> {
  const today = todayInKorea()
  const ask = await readAsk(request, today)
  if (ask === null) return emptyReply(400)
  const refused = await guardAdmin()
  if (refused !== null) return refused
  try {
    const sb = await supabaseServer()
    const { hospitalId, month, audience } = ask
    const result = await polish({ month, audience }, { load: () => loadArgs(sb, { hospitalId, month }, today), callClaude, addUsage: (usage) => addUsage(sb, usage) })
    if (!result.ok) return fail(result.code)
    return Response.json({ items: result.items, questions: result.questions }, { status: 200, headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return fail('E-AI-FAILED')
  }
}
