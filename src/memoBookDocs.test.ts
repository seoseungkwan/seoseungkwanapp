import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 그 의원 지난 메모 보기 · 관리자 병원 문구 저장 문서 시험 (specs/memo-book REQ-10506 AC-10506.1, tasks.md TASK-6, design.md 7절).
// 문서를 글자로 읽는다(src/sunapShareDocs.test.ts · src/treatWeekDocs.test.ts와 같은 틀). ADR-070 제목 · CLAUDE.md 예외 줄 ·
// plan.md 덧붙임 글은 design.md 7절에서 그대로 읽어 견준다(옮겨 적기 실수를 잡으려고)
const ROOT = process.cwd()
// 줄바꿈이 CRLF로 받아져도 같은 글로 본다
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
const DESIGN = 'specs/memo-book/design.md'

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

// design.md 7절(문서)
const design7 = () => sectionStarting(read(DESIGN), '7. 문서')
// 7절의 ADR-070 제목(`### ADR-070: …` 묶음 안 글)
const designTitle = () => /`### ADR-070: ([^`]+)`/.exec(design7())?.[1] ?? ''
// 7절의 CLAUDE.md 예외 줄(묶음 안 \` 는 ` 로)
const designClaudeLine = () =>
  (/ADR-062 줄 뒤\)에 한 줄: `(.+)`\.?$/m.exec(design7())?.[1] ?? '').replace(/\\`/g, '`')
// 7절의 plan.md 2-1 관리자 보기 줄 끝에 붙일 글
const designPlanTail = () => /관리자 보기 줄 끝에 '([^']+)'/.exec(design7())?.[1] ?? ''

const NOTE_HEAD = '**바뀜(ADR-070)**: '
// 뒤 기능(memo-auto, ADR-071)이 ADR-021 · ADR-046 끝과 plan.md 관리자 보기 줄 끝에 한 덩이씩 더 붙인다
const LATER_NOTE_HEAD = '**바뀜(ADR-071)**: '
const LATER_PLAN_TAIL = / \([^()]*ADR-071\)$/
// 절의 '바뀜(ADR-070)' 줄 — 절 끝 줄이거나, 그 뒤에 뒤 기능의 '바뀜(ADR-071)' 줄만 있을 때. 아니면 ''
function noteLine(body: string): string {
  const lines = body.split('\n').filter((line) => line.trim() !== '')
  const at = lines.findIndex((line) => line.startsWith(NOTE_HEAD))
  if (at === -1) return ''
  return lines.slice(at + 1).every((line) => line.startsWith(LATER_NOTE_HEAD)) ? lines[at]! : ''
}
// ADR-070 본문 머리(차례 그대로, 줄 앞) — ADR-060 · ADR-069와 같은 굵은 머리 꼴
const ADR_LABELS = ['**맥락**: ', '**결정**:', '**이유**: ', '**대안**: ', '**트레이드오프**: '] as const
// design.md 7절 · requirements 배경이 ADR-070에 적으라고 한 것
const ADR_KEY_WORDS = [
  'specs/memo-book',
  'claim_memo_books',
  'admin_save_hospital_phrases',
  'admin_view_hospital_id',
  'claim_hospital_settings',
  'phrases',
  'VIEW_READ_RPCS',
  '2명 이상',
  '{날짜}',
  '500자',
  'Worker',
  '원격',
  '차트 원문',
  '동의',
  '저장 기록 표',
  '지난 환자',
] as const
const CLAUDE_062_START = '- 예외 (ADR-062): '
const CLAUDE_070_START = '- 예외 (ADR-070): '
const CLAUDE_KEY_WORDS = ['claim_memo_books', 'admin_save_hospital_phrases', 'specs/memo-book'] as const
const BOOK_ROW_START = '| `claim_memo_books` | '
const SCHEDULE_ROW_START = '| `schedule_events` | '
const BOOK_ROW_KEY_WORDS = [
  'hospital_id',
  'book',
  'memo_visits',
  'period_from',
  'period_to',
  'updated_at',
  '1,000,000',
  '관리자 보는 의원 읽기',
  'admin_save_hospital_phrases',
  '20261208100000_memo_book.sql',
  'ADR-070',
  'specs/memo-book',
] as const
const PLAN_ADMIN_VIEW_START = '- 관리자는 다른 승인된 의원 화면을 읽기만 하며 볼 수 있다'

describe('AC-10506.1: design.md 7절 찾기', () => {
  it('AC-10506.1: design 7절에서 ADR-070 제목 · CLAUDE.md 예외 줄 · plan.md 덧붙임 글을 찾는다', () => {
    expect(designTitle()).toContain('지난 메모')
    expect(designTitle()).toContain('병원 문구 저장')
    const line = designClaudeLine()
    expect(line.startsWith(CLAUDE_070_START)).toBe(true)
    expect(line).not.toContain('\\')
    expect(line).not.toContain('\n')
    expect(designPlanTail()).toContain('ADR-070')
  })
})

describe('AC-10506.1: docs/ADR.md ADR-070', () => {
  const doc = () => read('docs/ADR.md')

  it('AC-10506.1: ADR-070 제목이 문서 전체에서 한 번 있고 design 7절 제목 그대로다', () => {
    const found = titles(doc()).filter(([no]) => no === '070')
    expect(found).toHaveLength(1)
    expect(found[0]![1]).toBe(designTitle())
  })

  it('AC-10506.1: ADR-070은 ADR-069 절(빈 줄 하나로 끝남) 바로 뒤에 붙는다', () => {
    const at069 = adrSection(doc(), '069')
    expect(at069).not.toBe('')
    expect(at069.endsWith('\n\n')).toBe(true)
    expect(doc().slice(doc().indexOf(at069) + at069.length).startsWith('### ADR-070: ')).toBe(true)
    // ADR-070 뒤 제목은 번호가 더 크다
    const numbers = titles(doc()).map(([no]) => no)
    for (const no of numbers.slice(numbers.indexOf('070') + 1)) expect(Number(no), no).toBeGreaterThan(70)
  })

  it('AC-10506.1: ADR-070 절은 맥락 · 결정 · 이유 · 대안 · 트레이드오프 머리가 차례대로 한 번씩 있다', () => {
    const lines = adrSection(doc(), '070').split('\n')
    const heads = lines.map((line) => ADR_LABELS.find((label) => line.startsWith(label))).filter((l) => l !== undefined)
    expect(heads).toEqual([...ADR_LABELS])
  })

  it.each(ADR_KEY_WORDS)('AC-10506.1: ADR-070 글에 %s가 있다', (word) => {
    expect(adrSection(doc(), '070')).toContain(word)
  })

  it.each(['021', '046'] as const)("AC-10506.1: ADR-%s 끝(마지막 줄, 뒤 기능의 '바뀜(ADR-071)' 줄 앞)이 '바뀜(ADR-070)' 줄이다", (no) => {
    const last = noteLine(adrSection(doc(), no))
    expect(last.startsWith(NOTE_HEAD)).toBe(true)
    expect(last.length).toBeGreaterThan(NOTE_HEAD.length + 10)
  })

  it("AC-10506.1: '바뀜(ADR-070)' 줄은 문서 전체에서 ADR-021 · ADR-046 두 곳뿐이다", () => {
    const found = doc()
      .split('\n')
      .filter((line) => line.startsWith(NOTE_HEAD))
    expect(found).toEqual([noteLine(adrSection(doc(), '021')), noteLine(adrSection(doc(), '046'))])
  })

  it("AC-10506.1: ADR-021 바뀜 줄은 지난 메모를 서버에 둠을, ADR-046 바뀜 줄은 보는 중 읽기 · 병원 문구 저장을 말한다", () => {
    const at021 = noteLine(adrSection(doc(), '021'))
    expect(at021).toContain('claim_memo_books')
    expect(at021).toContain('12개월 이력')
    const at046 = noteLine(adrSection(doc(), '046'))
    expect(at046).toContain('claim_memo_books')
    expect(at046).toContain('admin_save_hospital_phrases')
  })

  it('AC-10506.1: 앞 ADR 글은 그대로다 — 바뀜(ADR-070) 줄 둘 말고 ADR-070 앞에서 ADR-070을 적은 줄이 없다', () => {
    const before070 = doc().slice(0, doc().indexOf('### ADR-070: '))
    expect(before070.split('\n').filter((line) => line.includes('ADR-070') && !line.startsWith(NOTE_HEAD))).toEqual([])
    // ADR-069은 지금 트레이드오프 줄로 끝난다
    expect(lastLine(adrSection(doc(), '069')).startsWith('**트레이드오프**: ')).toBe(true)
  })
})

describe('AC-10506.1: CLAUDE.md 아키텍처 규칙의 예외 (ADR-070) 줄', () => {
  const lines = () => read('CLAUDE.md').split('\n')

  it("AC-10506.1: '예외 (ADR-062)' 줄 바로 아래에 design 7절 예외 줄이 글자 그대로 있다", () => {
    const at062 = lines().findIndex((line) => line.startsWith(CLAUDE_062_START))
    expect(at062).toBeGreaterThan(-1)
    expect(lines()[at062 + 1]).toBe(designClaudeLine())
  })

  it('AC-10506.1: 새 줄은 아키텍처 규칙 절 안에 있고, ADR-070을 적은 줄은 CLAUDE.md 전체에서 그 하나뿐이다', () => {
    const line = designClaudeLine()
    const rules = sectionStarting(read('CLAUDE.md'), '아키텍처 규칙')
    expect(rules).not.toBe('')
    expect(rules.split('\n')).toContain(line)
    expect(lines().filter((l) => l.includes('ADR-070'))).toEqual([line])
  })

  it.each(CLAUDE_KEY_WORDS)('AC-10506.1: 새 줄에 %s가 있다', (word) => {
    expect(lines().find((l) => l.startsWith(CLAUDE_070_START))).toContain(word)
  })

  it('AC-10506.1: CRITICAL 줄은 열하나 그대로이고 새 줄은 CRITICAL이 아니다', () => {
    expect(lines().filter((line) => line.includes('CRITICAL'))).toHaveLength(11)
    expect(designClaudeLine()).not.toContain('CRITICAL')
  })
})

describe('AC-10506.1: docs/ARCHITECTURE.md DB 표의 claim_memo_books 줄', () => {
  const table = () => sectionStarting(read('docs/ARCHITECTURE.md'), 'DB 표 (§5)').split('\n')

  it('AC-10506.1: DB 표 안 schedule_events 줄 바로 다음에 claim_memo_books 표 줄이 있다', () => {
    const lines = table()
    const at = lines.findIndex((line) => line.startsWith(SCHEDULE_ROW_START))
    expect(at).toBeGreaterThan(-1)
    const row = lines[at + 1] ?? ''
    expect(row.startsWith(BOOK_ROW_START)).toBe(true)
    expect(row.endsWith(' |')).toBe(true)
  })

  it('AC-10506.1: claim_memo_books 줄은 ARCHITECTURE 전체에서 하나다', () => {
    const all = read('docs/ARCHITECTURE.md').split('\n')
    expect(all.filter((line) => line.startsWith(BOOK_ROW_START))).toHaveLength(1)
  })

  it.each(BOOK_ROW_KEY_WORDS)('AC-10506.1: claim_memo_books 줄에 %s가 있다', (word) => {
    expect(table().find((line) => line.startsWith(BOOK_ROW_START))).toContain(word)
  })
})

describe('AC-10506.1: plan.md 2-1 관리자 보기 줄', () => {
  const section = () => subsectionStarting(read('plan.md'), '2-1. 로그인·승인')

  it('AC-10506.1: 2-1 관리자 보기 줄은 하나이고 design 7절 글로 끝난다(뒤 기능의 ADR-071 덧붙임 한 덩이만 그 뒤에 올 수 있다)', () => {
    const found = section()
      .split('\n')
      .filter((line) => line.startsWith(PLAN_ADMIN_VIEW_START))
    expect(found).toHaveLength(1)
    const tail = ` ${designPlanTail()}`
    const at = found[0]!.indexOf(tail)
    expect(at).toBeGreaterThan(-1)
    const rest = found[0]!.slice(at + tail.length)
    expect(rest === '' || LATER_PLAN_TAIL.test(rest), rest).toBe(true)
    // 지금 글(ADR-046·047 표시)은 그대로 남는다
    expect(found[0]).toContain('**(사용자, 2026-11-24, ADR-046·047)**')
  })

  it('AC-10506.1: plan.md에서 ADR-070을 적은 줄은 그 관리자 보기 줄 하나뿐이다', () => {
    const lines = read('plan.md').split('\n')
    expect(lines.filter((line) => line.includes('ADR-070'))).toHaveLength(1)
    expect(lines.find((line) => line.includes('ADR-070'))?.startsWith(PLAN_ADMIN_VIEW_START)).toBe(true)
  })
})
