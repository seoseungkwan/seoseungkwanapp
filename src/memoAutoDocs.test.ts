import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 청구메모 설정 저절로 맞추기 문서 시험 (specs/memo-auto REQ-10710 AC-10710.1, tasks.md TASK-2, design.md 12절).
// 문서를 글자로 읽는다(src/memoBookDocs.test.ts와 같은 틀). ADR-071 제목 · CLAUDE.md 예외 줄 · plan.md 덧붙임 글은
// design.md 12절에서 그대로 읽어 견준다(옮겨 적기 실수를 잡으려고)
const ROOT = process.cwd()
// 줄바꿈이 CRLF로 받아져도 같은 글로 본다
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
const DESIGN = 'specs/memo-auto/design.md'

const ADR_TITLE = /^### ADR-(\d{3}): (.+)$/gm
const titles = (doc: string) => [...doc.matchAll(ADR_TITLE)].map((m) => [m[1]!, m[2]!] as const)
// 그 번호 ADR 절(제목 줄부터 다음 ADR 제목 앞까지). 없으면 ''
function adrSection(doc: string, no: string): string {
  const head = new RegExp(`^### ADR-${no}: `, 'm').exec(doc)
  if (head === null) return ''
  const rest = doc.slice(head.index + 1)
  const next = rest.search(/^### ADR-/m)
  return next === -1 ? doc.slice(head.index) : doc.slice(head.index, head.index + 1 + next)
}
// 제목 줄이 `## 앞글자`로 시작하는 절의 본문(다음 '## ' 앞까지). 없으면 ''
function sectionStarting(doc: string, start: string): string {
  const head = doc.indexOf(`\n## ${start}`)
  if (head === -1) return ''
  const body = doc.slice(doc.indexOf('\n', head + 1) + 1)
  const next = body.search(/^## /m)
  return next === -1 ? body : body.slice(0, next)
}
// 제목 줄이 `### 앞글자`로 시작하는 작은 절의 본문(다음 '#' 머리 앞까지). 없으면 ''
function subsectionStarting(doc: string, start: string): string {
  const head = doc.indexOf(`\n### ${start}`)
  if (head === -1) return ''
  const body = doc.slice(doc.indexOf('\n', head + 1) + 1)
  const next = body.search(/^#{2,3} /m)
  return next === -1 ? body : body.slice(0, next)
}
// 절의 빈 줄 아닌 마지막 줄
const lastLine = (body: string) =>
  body
    .split('\n')
    .filter((line) => line.trim() !== '')
    .at(-1) ?? ''

// design.md 12절(문서)
const design12 = () => sectionStarting(read(DESIGN), '12. 문서')
// 12절의 ADR-071 제목(`### ADR-071: …` 묶음 안 글)
const designTitle = () => /`### ADR-071: ([^`]+)`/.exec(design12())?.[1] ?? ''
// 12절의 CLAUDE.md 예외 줄(묶음 안 \` 는 ` 로)
const designClaudeLine = () =>
  (/ADR-070 줄 뒤\)에 한 줄: `(.+)`\.?$/m.exec(design12())?.[1] ?? '').replace(/\\`/g, '`')
// 12절의 plan.md 2-1 관리자 보기 줄 끝에 붙일 글
const designPlanTail = () => /관리자 보기 줄 끝에 '([^']+)'/.exec(design12())?.[1] ?? ''

const NOTE_HEAD = '**바뀜(ADR-071)**: '
// ADR-071 본문 머리(차례 그대로, 줄 앞) — ADR-070과 같은 굵은 머리 꼴
const ADR_LABELS = ['**맥락**: ', '**결정**:', '**이유**: ', '**대안**: ', '**트레이드오프**: '] as const
// design.md 12절이 ADR-071에 적으라고 한 것
const ADR_KEY_WORDS = [
  'specs/memo-auto',
  'claim_memo_auto',
  'admin_save_memo_auto',
  'admin_memo_auto_list',
  'admin_view_hospital_id',
  'phrases',
  'validatePhrases',
  'VIEW_READ_RPCS',
  '2명 이상',
  '3번 이상',
  'Worker',
  '옛 화면',
  '브라우저 저장소',
  '차트 원문',
  '지난 환자',
  'CAS',
  '2026-12-10',
] as const
const CLAUDE_070_START = '- 예외 (ADR-070): '
const CLAUDE_071_START = '- 예외 (ADR-071): '
const CLAUDE_KEY_WORDS = ['claim_memo_auto', 'admin_save_memo_auto', 'admin_memo_auto_list', 'specs/memo-auto'] as const
const BOOK_ROW_START = '| `claim_memo_books` | '
const AUTO_ROW_START = '| `claim_memo_auto` | '
const AUTO_ROW_KEY_WORDS = [
  'hospital_id',
  'auto_on',
  'origin',
  'changes',
  'blocked',
  'pending',
  'asks',
  'last_eval',
  'months',
  'updated_at',
  '1,000,000',
  '관리자 보는 의원 읽기',
  'admin_save_memo_auto',
  'admin_memo_auto_list',
  '주 관리자',
  '20261210100000_memo_auto.sql',
  'ADR-071',
  'specs/memo-auto',
] as const
const PLAN_ADMIN_VIEW_START = '- 관리자는 다른 승인된 의원 화면을 읽기만 하며 볼 수 있다'

describe('AC-10710.1: design.md 12절 찾기', () => {
  it('AC-10710.1: design 12절에서 ADR-071 제목 · CLAUDE.md 예외 줄 · plan.md 덧붙임 글을 찾는다', () => {
    expect(designTitle()).toContain('claim_memo_auto')
    expect(designTitle()).toContain('관리자 정의자 함수 둘')
    const line = designClaudeLine()
    expect(line.startsWith(CLAUDE_071_START)).toBe(true)
    expect(line).not.toContain('\\')
    expect(line).not.toContain('\n')
    expect(designPlanTail()).toContain('ADR-071')
  })
})

describe('AC-10710.1: docs/ADR.md ADR-071', () => {
  const doc = () => read('docs/ADR.md')

  it('AC-10710.1: ADR-071 제목이 문서 전체에서 한 번 있고 design 12절 제목 그대로다', () => {
    const found = titles(doc()).filter(([no]) => no === '071')
    expect(found).toHaveLength(1)
    expect(found[0]![1]).toBe(designTitle())
  })

  it('AC-10710.1: ADR-071은 ADR-070 절(빈 줄 하나로 끝남) 바로 뒤에 붙고, 뒤 제목은 번호가 더 크다', () => {
    const at070 = adrSection(doc(), '070')
    expect(at070).not.toBe('')
    expect(at070.endsWith('\n\n')).toBe(true)
    expect(at070.endsWith('\n\n\n')).toBe(false)
    expect(doc().slice(doc().indexOf(at070) + at070.length).startsWith('### ADR-071: ')).toBe(true)
    const numbers = titles(doc()).map(([no]) => no)
    for (const no of numbers.slice(numbers.indexOf('071') + 1)) expect(Number(no), no).toBeGreaterThan(71)
    // ADR-070은 지금 트레이드오프 줄로 끝난다(글 그대로)
    expect(lastLine(at070).startsWith('**트레이드오프**: ')).toBe(true)
  })

  it('AC-10710.1: ADR-071 절은 맥락 · 결정 · 이유 · 대안 · 트레이드오프 머리가 차례대로 한 번씩 있다', () => {
    const lines = adrSection(doc(), '071').split('\n')
    const heads = lines.map((line) => ADR_LABELS.find((label) => line.startsWith(label))).filter((l) => l !== undefined)
    expect(heads).toEqual([...ADR_LABELS])
  })

  it.each(ADR_KEY_WORDS)('AC-10710.1: ADR-071 글에 %s가 있다', (word) => {
    expect(adrSection(doc(), '071')).toContain(word)
  })

  it.each(['021', '046'] as const)("AC-10710.1: ADR-%s 끝(마지막 줄)이 '바뀜(ADR-071)' 줄이고, 바로 앞 줄은 '바뀜(ADR-070)' 줄이다", (no) => {
    const lines = adrSection(doc(), no)
      .split('\n')
      .filter((line) => line.trim() !== '')
    const last = lines.at(-1) ?? ''
    expect(last.startsWith(NOTE_HEAD)).toBe(true)
    expect(last.length).toBeGreaterThan(NOTE_HEAD.length + 10)
    expect(lines.at(-2)?.startsWith('**바뀜(ADR-070)**: ')).toBe(true)
  })

  it("AC-10710.1: '바뀜(ADR-071)' 줄은 문서 전체에서 ADR-021 · ADR-046 두 곳뿐이다", () => {
    const found = doc()
      .split('\n')
      .filter((line) => line.startsWith(NOTE_HEAD))
    expect(found).toEqual([lastLine(adrSection(doc(), '021')), lastLine(adrSection(doc(), '046'))])
  })

  it('AC-10710.1: ADR-021 바뀜 줄은 저절로 맞추기 기록을 서버에 둠을, ADR-046 바뀜 줄은 보는 중 읽기 · 쓰기 함수 · 목록 함수를 말한다', () => {
    const at021 = lastLine(adrSection(doc(), '021'))
    expect(at021).toContain('claim_memo_auto')
    expect(at021).toContain('2명 이상')
    const at046 = lastLine(adrSection(doc(), '046'))
    expect(at046).toContain('claim_memo_auto')
    expect(at046).toContain('admin_save_memo_auto')
    expect(at046).toContain('admin_memo_auto_list')
    expect(at046).toContain('VIEW_READ_RPCS')
  })

  it('AC-10710.1: 앞 ADR 글은 그대로다 — 바뀜(ADR-071) 줄 둘 말고 ADR-071 앞에서 ADR-071을 적은 줄이 없고, 바뀜 줄 둘은 ADR-070을 적지 않는다', () => {
    const before071 = doc().slice(0, doc().indexOf('### ADR-071: '))
    expect(before071.split('\n').filter((line) => line.includes('ADR-071') && !line.startsWith(NOTE_HEAD))).toEqual([])
    for (const no of ['021', '046']) expect(lastLine(adrSection(doc(), no)), no).not.toContain('ADR-070')
  })
})

describe('AC-10710.1: CLAUDE.md 아키텍처 규칙의 예외 (ADR-071) 줄', () => {
  const lines = () => read('CLAUDE.md').split('\n')

  it("AC-10710.1: '예외 (ADR-070)' 줄 바로 아래에 design 12절 예외 줄이 글자 그대로 있다", () => {
    const at070 = lines().findIndex((line) => line.startsWith(CLAUDE_070_START))
    expect(at070).toBeGreaterThan(-1)
    expect(lines()[at070 + 1]).toBe(designClaudeLine())
  })

  it('AC-10710.1: 새 줄은 아키텍처 규칙 절 안에 있고, ADR-071을 적은 줄은 CLAUDE.md 전체에서 그 하나뿐이다', () => {
    const line = designClaudeLine()
    const rules = sectionStarting(read('CLAUDE.md'), '아키텍처 규칙')
    expect(rules).not.toBe('')
    expect(rules.split('\n')).toContain(line)
    expect(lines().filter((l) => l.includes('ADR-071'))).toEqual([line])
  })

  it.each(CLAUDE_KEY_WORDS)('AC-10710.1: 새 줄에 %s가 있다', (word) => {
    expect(lines().find((l) => l.startsWith(CLAUDE_071_START))).toContain(word)
  })

  it('AC-10710.1: CRITICAL 줄은 열하나 그대로이고 새 줄은 CRITICAL이 아니다', () => {
    expect(lines().filter((line) => line.includes('CRITICAL'))).toHaveLength(11)
    expect(designClaudeLine()).not.toContain('CRITICAL')
  })
})

describe('AC-10710.1: docs/ARCHITECTURE.md DB 표의 claim_memo_auto 줄', () => {
  const table = () => sectionStarting(read('docs/ARCHITECTURE.md'), 'DB 표 (§5)').split('\n')

  it('AC-10710.1: DB 표 안 claim_memo_books 줄 바로 다음에 claim_memo_auto 표 줄이 있다', () => {
    const lines = table()
    const at = lines.findIndex((line) => line.startsWith(BOOK_ROW_START))
    expect(at).toBeGreaterThan(-1)
    const row = lines[at + 1] ?? ''
    expect(row.startsWith(AUTO_ROW_START)).toBe(true)
    expect(row.endsWith(' |')).toBe(true)
  })

  it('AC-10710.1: claim_memo_auto 줄은 ARCHITECTURE 전체에서 하나다', () => {
    const all = read('docs/ARCHITECTURE.md').split('\n')
    expect(all.filter((line) => line.startsWith(AUTO_ROW_START))).toHaveLength(1)
  })

  it.each(AUTO_ROW_KEY_WORDS)('AC-10710.1: claim_memo_auto 줄에 %s가 있다', (word) => {
    expect(table().find((line) => line.startsWith(AUTO_ROW_START))).toContain(word)
  })
})

describe('AC-10710.1: plan.md 2-1 관리자 보기 줄', () => {
  const section = () => subsectionStarting(read('plan.md'), '2-1. 로그인·승인')

  it('AC-10710.1: 2-1 관리자 보기 줄은 하나이고 design 12절 글로 끝난다(지난 메모 덧붙임 ADR-070은 그 앞에 그대로)', () => {
    const found = section()
      .split('\n')
      .filter((line) => line.startsWith(PLAN_ADMIN_VIEW_START))
    expect(found).toHaveLength(1)
    expect(found[0]!.endsWith(` ${designPlanTail()}`)).toBe(true)
    expect(found[0]).toContain('**(사용자, 2026-11-24, ADR-046·047)**')
    expect(found[0]).toContain('ADR-070)')
  })

  it('AC-10710.1: plan.md에서 ADR-071을 적은 줄은 그 관리자 보기 줄 하나뿐이다', () => {
    const lines = read('plan.md').split('\n')
    expect(lines.filter((line) => line.includes('ADR-071'))).toHaveLength(1)
    expect(lines.find((line) => line.includes('ADR-071'))?.startsWith(PLAN_ADMIN_VIEW_START)).toBe(true)
  })
})
