import { strayNumbers } from '@/lib/consulting/report'
import type { ReportBody } from '@/types/consulting'

// 다듬은 글을 화면 보고서에 바꿔 끼우기(spec consulting REQ-13220, design.md §14). 글 두 칸(text · sub)만 바뀌고 숫자 줄 · 근거 · 흐름은 그대로다.
// 사람이 손으로 고친 칸은 덮지 않고, 뺀 줄 · 모르는 줄은 무시한다. 화면 근거에 없는 숫자가 든 글도 끼우지 않는다(화면을 연 뒤 숫자가 바뀌었을 때)

/** 덧붙인 글(sub) 칸의 번호. 본문(text)은 줄 id 그대로다 */
export const subKey = (itemId: string) => `${itemId}#sub`

export type PolishedText = { id: string; text: string }
export type Applied = { report: ReportBody; changed: number; kept: number }

/** draft = 지금 보고 있는 글, base = 규칙이 쓴 처음 글, before = 앞서 AI가 끼운 글(칸 번호 → 글) */
export function applyPolish({ draft, base, before, items }: { draft: ReportBody; base: ReportBody; before: Readonly<Record<string, string>>; items: readonly PolishedText[] }): Applied {
  const texts = new Map(items.map((one) => [one.id, one.text]))
  const first = new Map(base.sections.flatMap((s) => s.items.map((i) => [i.id, i] as const)))
  const earlier = new Map(Object.entries(before))
  let changed = 0
  let kept = 0
  const sections = draft.sections.map((section) => ({
    ...section,
    items: section.items.map((item) => {
      const origin = first.get(item.id)
      const pick = (field: 'text' | 'sub'): string | undefined => {
        const key = field === 'text' ? item.id : subKey(item.id)
        const [next, now] = [texts.get(key), item[field]]
        if (next === undefined || now === undefined || origin === undefined || next === now) return now
        if (now !== origin[field] && now !== earlier.get(key)) {
          kept++
          return now
        }
        if (strayNumbers({ text: next, refs: item.refs }, draft.evidence).length > 0) return now
        changed++
        return next
      }
      const [text, sub] = [pick('text') ?? item.text, pick('sub')]
      return sub === undefined ? { ...item, text } : { ...item, text, sub }
    }),
  }))
  return changed === 0 ? { report: draft, changed, kept } : { report: { ...draft, sections, ai: true }, changed, kept }
}
