import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 리비짓 넣기 문서 시험 (specs/revisit-sync REQ-9718 AC-9718.1·2, tasks.md TASK-1, design.md 7절).
// 문서를 글자로 읽는다(src/googleLinkDocs.test.ts와 같은 틀). ADR-057 글·CLAUDE.md 예외 줄은 design.md 7절에서
// 그대로 읽어 견준다(옮겨 적기 실수를 잡으려고). 뒤에 ADR-058 같은 새 글이 붙어도 깨지지 않게
// '맨 끝'은 'ADR-056 바로 뒤이고 그 뒤 제목은 번호가 더 크다'로 본다
const ROOT = process.cwd()
// 줄바꿈이 CRLF로 받아져도 같은 글로 본다
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
const DESIGN = 'specs/revisit-sync/design.md'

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
// 절 안 n번째(0부터) ``` 묶음의 글(앞뒤 줄바꿈 뺌). 없으면 ''
const codeBlock = (body: string, n: number) => (body.split('```')[2 * n + 1] ?? '').replace(/^\n/, '').trimEnd()

// design.md 7절(ADR-057 글 · CLAUDE.md 예외 줄)
const design7 = () => sectionStarting(read(DESIGN), '7. ADR-057 글')
// 7절 첫 묶음 = docs/ADR.md 맨 끝에 붙는 ADR-057 글
const designAdr = () => codeBlock(design7(), 0)
// 7절 둘째 묶음 = CLAUDE.md 예외 줄 하나
const designClaudeLine = () => codeBlock(design7(), 1)

// design.md 7절 제목 그대로
const TITLE_057 =
  '리비짓 넣기 — 비트 PC 도우미가 비트 환자 줄을 그 의원 리비짓(api.re-visit.kr)으로 바로 보낸다 (열쇠는 그 PC 도우미 창 + DPAPI만 · 브라우저·서버에는 숫자만 · 꼬리표 판정은 Worker)'
// ADR-057 본문 머리(차례 그대로, 줄 앞)
const ADR_LABELS = ['- 맥락: ', '- 결정: ', '- 대안: ', '- 결과: '] as const
// tasks.md TASK-1 핵심 낱말
const KEY_WORDS = ['api.re-visit.kr', '앞 7자리', 'DPAPI', 'Worker', '숫자'] as const

// 이 TASK 전 docs/ADR.md 제목 번호(023·027·050은 원래 없다)
const ADR_NUMBERS_BEFORE = [
  '001', '002', '003', '004', '005', '006', '007', '008', '009', '010',
  '011', '012', '013', '014', '015', '016', '017', '018', '019', '020',
  '021', '022', '024', '025', '026', '028', '029', '030', '031', '032',
  '033', '034', '035', '036', '037', '038', '039', '040', '041', '042',
  '043', '044', '045', '046', '047', '048', '049', '051', '052', '053',
  '054', '055', '056',
]
// 이 TASK 전 ADR-056(지금 끝) 마지막 문장
const ADR056_LAST = "실제 엑셀 모양은 의사랑 PC에서 확인한다(명세 '실제 PC에서 볼 것')."

const CLAUDE_057_START = '- 예외 (ADR-057): 리비짓 넣기(`specs/revisit-sync`)만 — '
const CLAUDE_053_START = '- 예외 (ADR-053): '
// 이 TASK 전 CLAUDE.md 예외 줄(':' 앞까지, 차례 그대로)
const EXCEPTIONS_BEFORE = [
  '- 예외 (ADR-028)',
  '- 예외 (ADR-029)',
  '- 예외 (ADR-030)',
  '- 예외 (ADR-034)',
  '- 예외 (ADR-036~038)',
  '- 예외 (ADR-040)',
  '- 예외 (ADR-043~045)',
  '- 예외 (ADR-046·047)',
  '- 예외 (ADR-052)',
  '- 예외 (ADR-053)',
]

describe('AC-9718.1: docs/ADR.md 맨 끝 ADR-057', () => {
  const doc = () => read('docs/ADR.md')

  it('AC-9718.1: design 7절 찾기 자체가 맞다 — 첫 묶음은 ADR-057 제목 하나와 맥락·결정·대안·결과 네 줄이고, 둘째 묶음은 예외 줄 하나다', () => {
    const body = designAdr()
    expect(body).not.toBe('')
    const lines = body.split('\n')
    expect(lines[0]).toBe(`### ADR-057: ${TITLE_057}`)
    expect(titles(body)).toHaveLength(1)
    expect(lines.slice(1).map((line) => ADR_LABELS.find((label) => line.startsWith(label)))).toEqual([...ADR_LABELS])
    const claude = designClaudeLine()
    expect(claude.split('\n')).toHaveLength(1)
    expect(claude.startsWith(CLAUDE_057_START)).toBe(true)
  })

  it('AC-9718.1: ADR-057 제목이 문서 전체에서 한 번 있고 design 7절 제목 그대로다', () => {
    const found = titles(doc()).filter(([no]) => no === '057')
    expect(found).toHaveLength(1)
    expect(found[0]![1]).toBe(TITLE_057)
  })

  it('AC-9718.1: ADR-057 절(제목·맥락·결정·대안·결과)은 design 7절 글 그대로다', () => {
    const body = adrSection(doc(), '057')
    expect(body).not.toBe('')
    expect(body.trimEnd()).toBe(designAdr())
  })

  it('AC-9718.1: ADR-057은 지금 끝(ADR-056) 바로 뒤에 붙고, 앞 번호는 그대로이며 뒤에 오는 제목은 번호가 더 크다(맨 끝)', () => {
    const numbers = titles(doc()).map(([no]) => no)
    const at057 = numbers.indexOf('057')
    expect(at057).toBeGreaterThan(-1)
    expect(numbers.slice(0, at057)).toEqual(ADR_NUMBERS_BEFORE)
    for (const no of numbers.slice(at057 + 1)) expect(Number(no), no).toBeGreaterThan(57)
    // ADR-056은 그대로 끝나고(빈 줄 하나) 바로 다음 제목이 ADR-057이다
    const at056 = adrSection(doc(), '056')
    expect(at056).not.toBe('')
    expect(at056.endsWith(`${ADR056_LAST}\n\n`)).toBe(true)
    expect(doc().slice(doc().indexOf(at056) + at056.length).startsWith('### ADR-057: ')).toBe(true)
    // 이 TASK 때는 ADR-057 뒤에 아무 글도 없다(문서 끝 = 절 끝)
    if (at057 === numbers.length - 1) expect(doc().endsWith(adrSection(doc(), '057'))).toBe(true)
  })

  it.each(KEY_WORDS)('AC-9718.1: ADR-057 글에 핵심 낱말 %s가 있다', (word) => {
    expect(adrSection(doc(), '057')).toContain(word)
  })
})

describe('AC-9718.2: CLAUDE.md 아키텍처 규칙의 예외 (ADR-057) 줄', () => {
  const lines = () => read('CLAUDE.md').split('\n')

  it("AC-9718.2: '예외 (ADR-053)' 줄 바로 아래에 design 7절 예외 줄이 글자 그대로 있다", () => {
    const at053 = lines().findIndex((line) => line.startsWith(CLAUDE_053_START))
    expect(at053).toBeGreaterThan(-1)
    expect(lines()[at053 + 1]).toBe(designClaudeLine())
  })

  it('AC-9718.2: 새 줄은 아키텍처 규칙 절 안에 있고, ADR-057을 적은 줄은 CLAUDE.md 전체에서 그 하나뿐이다', () => {
    const line = designClaudeLine()
    const rules = sectionStarting(read('CLAUDE.md'), '아키텍처 규칙')
    expect(rules).not.toBe('')
    expect(rules.split('\n')).toContain(line)
    expect(lines().filter((l) => l.includes('ADR-057'))).toEqual([line])
  })

  it('AC-9718.2: 새 줄에는 ADR-052·ADR-053 글자가 없다', () => {
    const line = lines().find((l) => l.startsWith('- 예외 (ADR-057): '))
    expect(line).toBeDefined()
    expect(line).not.toContain('ADR-052')
    expect(line).not.toContain('ADR-053')
  })

  it.each(KEY_WORDS)('AC-9718.2: 새 줄에 핵심 낱말 %s가 있다', (word) => {
    expect(lines().find((l) => l.startsWith('- 예외 (ADR-057): '))).toContain(word)
  })

  it('AC-9718.2: 예외 줄은 지금 열 줄 그대로(차례 그대로)에 새 줄 하나만 맨 끝에 더해진다', () => {
    const heads = lines()
      .filter((line) => line.startsWith('- 예외 ('))
      .map((line) => line.slice(0, line.indexOf(':')))
    expect(heads).toEqual([...EXCEPTIONS_BEFORE, '- 예외 (ADR-057)', '- 예외 (ADR-062)', '- 예외 (ADR-070)', '- 예외 (ADR-071)', '- 예외 (ADR-075)', '- 예외 (ADR-089)', '- 예외 (ADR-076)', '- 예외 (ADR-095)', '- 예외 (ADR-096~099)', '- 예외 (ADR-079)', '- 예외 (ADR-083)', '- 예외 (ADR-086)', '- 예외 (ADR-100)', '- 예외 (ADR-106)', '- 예외 (ADR-107)', '- 예외 (ADR-110)', '- 예외 (ADR-111)', '- 예외 (ADR-113)'])
  })
})
