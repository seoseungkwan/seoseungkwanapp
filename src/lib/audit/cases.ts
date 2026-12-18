import data from './cases.json'

// 의원급 실사 사례(specs/audit-ready REQ-15308). 글 · 출처 · 쪽 · 이어진 점검 규칙은 cases.json에 있다

export const CASE_GROUPS = [
  { id: 'block', name: '신경차단' },
  { id: 'pt', name: '물리치료' },
  { id: 'staff', name: '직원과 시설' },
  { id: 'xray', name: '엑스레이' },
  { id: 'drug', name: '주사약' },
  { id: 'visit', name: '진찰료' },
  { id: 'news', name: '소식과 판결' },
] as const
export type CaseGroup = (typeof CASE_GROUPS)[number]['id']
export type AuditCase = { id: string; group: CaseGroup; title: string; text: string; check: string; source: keyof typeof data.sources; page?: number; rules?: string[] }

export const CASES = data.cases as readonly AuditCase[]

export function sourceOf(item: AuditCase): { text: string; url: string } {
  const { name, url } = data.sources[item.source]
  return { text: item.page ? `${name} ${item.page}쪽` : name, url }
}
