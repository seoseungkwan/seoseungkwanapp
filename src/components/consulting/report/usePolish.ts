import { useEffect, useRef, useState } from 'react'
import { applyPolish } from '@/lib/ai/consulting/apply'
import type { AiErrorCode } from '@/types/aiReport'
import type { ReportBody } from '@/types/consulting'
import { polishReport, type PolishAsk } from './aiClient'

// 보고서 화면의 AI 다듬기 상태(spec consulting REQ-13220). 물어본 달 · 종류(key)를 기억해 두었다가 그 보고서에만 끼운다 —
// 기다리는 동안 다른 달로 옮기거나 글을 고쳐도 된다. before = AI가 끼운 글(사람이 다시 고쳤는지 가린다)

export type PolishNote = { code: AiErrorCode | null; changed: number; kept: number; questions: string[]; before: Record<string, string> }

export function usePolish({ key, made, edited, onApply }: { key: string; made: ReportBody; edited: Readonly<Record<string, ReportBody>>; onApply: (key: string, report: ReportBody) => void }) {
  const [running, setRunning] = useState<string | null>(null)
  const [noted, setNoted] = useState<Record<string, PolishNote>>({})
  // 답이 왔을 때의 글 위에 끼운다(누를 때의 글이 아니라)
  const latest = useRef({ key, made, edited })
  useEffect(() => {
    latest.current = { key, made, edited }
  })
  const start = async (ask: PolishAsk) => {
    if (running !== null) return
    const earlier = noted[key]
    setRunning(key)
    forget(key)
    const reply = await polishReport(ask)
    setRunning(null)
    const before = earlier?.before ?? {}
    if (reply.kind === 'error') return setNoted((all) => ({ ...all, [key]: { code: reply.code, changed: 0, kept: 0, questions: [], before } }))
    const now = latest.current
    const base = now.key === key ? now.made : made
    const { report, changed, kept } = applyPolish({ draft: now.edited[key] ?? base, base, before, items: reply.items })
    if (changed > 0) onApply(key, report)
    setNoted((all) => ({ ...all, [key]: { code: null, changed, kept, questions: reply.questions, before: { ...before, ...Object.fromEntries(reply.items.map((i) => [i.id, i.text])) } } }))
  }
  const forget = (old: string) => setNoted((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== old)))
  return { running, note: noted[key] ?? null, start, forget: () => forget(key) }
}
