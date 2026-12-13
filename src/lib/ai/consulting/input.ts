import { nameMask } from '@/lib/consulting/benchmark'
import type { Basis, ClinicInput, ReportAudience, ReportBody, ReportEvidence, ReportItem, ReportSection } from '@/types/consulting'
import { subKey } from './apply'

// 컨설팅 보고서에서 Claude로 보낼 글 만들기(spec consulting REQ-13220 AC-13220.2, design.md §14). 순수 함수만.
// 보내는 것은 규칙이 쓴 글과 그 근거 숫자뿐이다. 빼는 것:
//  · 과제에서 온 줄(사람이 적은 글) · 지난 과제 · 견준 의원 이름 줄 — 로드맵이 쓴 할 일(번호가 :check · :act · :review로 끝남)만 보낸다
//  · 의원 · 원장님 이름, 의원이 지은 치료 묶음 · 예약 종류 이름 — '[원장님 1]'처럼 번호로 바꾸고 답에서 되돌린다(output.ts). 화면 줄 id에도 이름이 있어 L1, L2…로 보낸다
// 바꾼 뒤에도 이름이 남은 줄은 보내지 않는다. 신호 기준 글(note)은 보내지 않는다 — 기준 숫자를 이 의원 숫자로 잘못 쓰지 않게

export type PolishLine = { id: string; part: string; under?: string; text: string; refs: string[] }
export type PolishData = {
  month: string
  audience: ReportAudience
  lines: PolishLine[]
  evidence: { id: string; label: string; value: string; basis: string }[]
}
/** 번호 → 되돌릴 글 */
export type Alias = { token: string; shown: string }
/** 보낸 줄 하나가 화면의 어느 칸인가. names = 그 줄에서 쓸 수 있는 번호 */
export type PolishTarget = { key: string; original: string; item: ReportItem; names: Alias[] }
export type PolishInput = { data: PolishData; lines: ReadonlyMap<string, PolishTarget>; evidence: readonly ReportEvidence[]; internal: boolean }

/** 다듬을 칸. 문제 제목은 다른 줄이 ‘제목’으로 가리켜 그대로 두고, 숫자 칸(kpi) · 담당과 기한 · 꼬리표 글은 다듬을 것이 없다 */
const FIELDS: Partial<Record<ReportSection['kind'], readonly ('text' | 'sub')[]>> = {
  summary: ['text', 'sub'], problems: ['sub'], causes: ['text'], checks: ['text', 'sub'], actions: ['text'], plan: ['text'], peers: ['text'], qna: ['sub'],
}
const SKIP: ReadonlySet<string> = new Set(['peer:who', 'cause:note'])
const ROAD_STEP = /^plan:[^]+:(?:check|act|review)$/
const SUBJECT = /^problem:(doctorRevisit|treatment|cancel|noshow):([^]+)$/
const BASIS: Record<Basis, string> = { actual: '실제', adjusted: '보정', estimate: '추정' }

type Swap = (text: string) => string

/** 이상 신호 제목에 든 이름(원장님 · 치료 · 예약 종류)을 번호로. 근거 이름표 앞에도 같은 이름이 붙는다 */
function aliasesOf(report: ReportBody): { names: Alias[]; swap: Swap; swapLabel: (evidence: ReportEvidence) => string } {
  const names: Alias[] = []
  const titles: [string, string][] = []
  const heads = new Map<string, [string, string]>() // 근거 번호 → [앞에 붙은 이름, 번호]
  const tokenOf = (kind: string, subject: string): Alias => {
    const doctor = kind === 'doctorRevisit'
    const label = doctor ? '원장님' : kind === 'treatment' ? '치료' : '예약 종류'
    const shown = doctor ? `${subject} 원장님` : subject
    const same = names.find((n) => n.shown === shown && n.token.startsWith(`[${label} `))
    if (same) return same
    const alias = { token: `[${label} ${names.filter((n) => n.token.startsWith(`[${label} `)).length + 1}]`, shown }
    names.push(alias)
    return alias
  }
  for (const item of report.sections.find((s) => s.kind === 'problems')?.items ?? []) {
    const [, kind, subject] = SUBJECT.exec(item.id) ?? []
    if (kind === undefined || subject === undefined) continue
    const { token, shown } = tokenOf(kind, subject)
    if (item.text.startsWith(shown)) titles.push([item.text, token + item.text.slice(shown.length)])
    for (const ref of item.refs) heads.set(ref, [subject, token])
  }
  titles.sort(([a], [b]) => b.length - a.length) // 긴 제목부터: '도수'를 먼저 바꾸면 '김실장 도수'의 앞부분이 남는다
  const swap: Swap = (text) => titles.reduce((out, [title, masked]) => out.split(title).join(masked), text)
  return {
    names,
    swap,
    swapLabel: ({ id, label }) => {
      const [subject, token] = heads.get(id) ?? []
      return swap(subject !== undefined && token !== undefined && label.startsWith(`${subject} `) ? token + label.slice(subject.length) : label)
    },
  }
}

/** report = 화면과 같은 규칙 보고서, inputs = 그것을 지은 의원 모두(이름을 찾으려고). 다듬을 것이 없으면 null */
export function polishInput(report: ReportBody, inputs: readonly ClinicInput[]): PolishInput | null {
  if (report.sections.some((s) => s.items.some((i) => i.id === 'sum:none'))) return null
  const { names, swap, swapLabel } = aliasesOf(report)
  const hide = nameMask(inputs, '의원')
  const clean = (text: string) => hide(text) === text
  const lines: PolishLine[] = []
  const targets = new Map<string, PolishTarget>()
  for (const section of report.sections) {
    for (const item of section.items) {
      if (SKIP.has(item.id) || (section.kind === 'plan' && !ROAD_STEP.test(item.id))) continue
      for (const field of FIELDS[section.kind] ?? []) {
        const original = item[field]
        if (original === undefined) continue
        const text = swap(original)
        const under = field === 'sub' ? swap(item.text) : undefined
        if (!clean(text) || (under !== undefined && !clean(under))) continue
        const id = `L${lines.length + 1}`
        lines.push({ id, part: section.title, ...(under === undefined ? {} : { under }), text, refs: [...item.refs] })
        targets.set(id, { key: field === 'text' ? item.id : subKey(item.id), original, item, names: names.filter((n) => text.includes(n.token) || under?.includes(n.token)) })
      }
    }
  }
  if (lines.length === 0) return null
  const used = new Set(lines.flatMap((l) => l.refs))
  const evidence = report.evidence.filter((e) => used.has(e.id)).map((e) => ({ id: e.id, label: hide(swapLabel(e)), value: hide(swap(e.value)), basis: BASIS[e.basis] }))
  return { data: { month: report.month, audience: report.audience, lines, evidence }, lines: targets, evidence: report.evidence, internal: report.audience === 'internal' }
}
