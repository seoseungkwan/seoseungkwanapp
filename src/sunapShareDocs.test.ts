import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 수납일지 고친 칸 함께 보기 문서 시험 (specs/sunap-share REQ-1108 AC-1108.1~3, tasks.md TASK-1, design.md 11·12절).
// 문서를 글자로 읽는다(src/revisitDocs.test.ts와 같은 틀). ADR-062 글·CLAUDE.md 예외 줄·ARCHITECTURE 두 줄은 design.md에서
// 그대로 읽어 견준다(옮겨 적기 실수를 잡으려고). 운영 갈래에는 ADR-059·060·061이 있으므로 '앞 번호 목록'을 고정하지 않고
// '062 앞 제목은 번호가 작고(오름차순) 뒤 제목은 크다'로 본다
const ROOT = process.cwd()
// 줄바꿈이 CRLF로 받아져도 같은 글로 본다
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
const DESIGN = 'specs/sunap-share/design.md'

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

// design.md 11절(ADR-062 글 · CLAUDE.md 예외 줄)
const design11 = () => sectionStarting(read(DESIGN), '11. ADR-062 글')
// 11절 첫 묶음 = docs/ADR.md 맨 끝에 붙는 ADR-062 글
const designAdr = () => codeBlock(design11(), 0)
// 11절 둘째 묶음 = CLAUDE.md 예외 줄 하나
const designClaudeLine = () => codeBlock(design11(), 1)
// design.md 12절 묶음 = ARCHITECTURE DB 표 두 줄
const designDbRows = () => codeBlock(sectionStarting(read(DESIGN), '12. ARCHITECTURE DB 표'), 0).split('\n')

// design.md 11절 제목 그대로
const TITLE_062 =
  '수납일지 고친 칸 함께 보기 — 장부에서 고친 칸을 차트번호와 함께 서버에 둬 그 의원의 다른 비트 PC가 합쳐 본다 (환자 개인정보 예외 · 이름은 두지 않음)'
// ADR-062 본문 머리(차례 그대로, 줄 앞)
const ADR_LABELS = ['- 맥락: ', '- 결정: ', '- 대안: ', '- 결과: '] as const
// tasks.md TASK-1·requirements 핵심 낱말
const KEY_WORDS = ['sunap_edits', 'sunap_fixed', '차트번호', '90일', 'Worker'] as const

// 이 TASK 전(이 갈래) docs/ADR.md 제목 번호(023·027·050은 원래 없다). 운영 갈래의 059·060·061이 끼어도 차례는 그대로다
const ADR_NUMBERS_BEFORE = [
  '001', '002', '003', '004', '005', '006', '007', '008', '009', '010',
  '011', '012', '013', '014', '015', '016', '017', '018', '019', '020',
  '021', '022', '024', '025', '026', '028', '029', '030', '031', '032',
  '033', '034', '035', '036', '037', '038', '039', '040', '041', '042',
  '043', '044', '045', '046', '047', '048', '049', '051', '052', '053',
  '054', '055', '056', '057', '058',
]
// 이 TASK 전 ADR-058(이 갈래의 끝) 마지막 문장
const ADR058_LAST =
  '**트레이드오프**: 켜 둔 PC 앞에 누가 앉으면 웹앱 화면(예약 이름·차트번호, 주소록 비밀번호·계좌 등)을 볼 수 있다. 막는 것은 구글 로그인·관리자 승인·직접 [로그아웃]·윈도 화면 잠금(Win+L)에 맡긴다'

const CLAUDE_062_START = '- 예외 (ADR-062): 수납일지 고친 칸 함께 보기(`specs/sunap-share`)만 — '
const CLAUDE_057_START = '- 예외 (ADR-057): '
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
  '- 예외 (ADR-057)',
]

const SETTINGS_ROW_START = '| `sunap_settings` | '
const EDITS_ROW_START = '| `sunap_edits` | '
const FIXED_ROW_START = '| `sunap_fixed` | '

describe('AC-1108.1: docs/ADR.md ADR-062', () => {
  const doc = () => read('docs/ADR.md')

  it('AC-1108.1: design 11절 찾기 자체가 맞다 — 첫 묶음은 ADR-062 제목 하나와 맥락·결정·대안·결과 네 줄이고, 둘째 묶음은 예외 줄 하나다', () => {
    const body = designAdr()
    expect(body).not.toBe('')
    const lines = body.split('\n')
    expect(lines[0]).toBe(`### ADR-062: ${TITLE_062}`)
    expect(titles(body)).toHaveLength(1)
    expect(lines.slice(1).map((line) => ADR_LABELS.find((label) => line.startsWith(label)))).toEqual([...ADR_LABELS])
    const claude = designClaudeLine()
    expect(claude.split('\n')).toHaveLength(1)
    expect(claude.startsWith(CLAUDE_062_START)).toBe(true)
  })

  it('AC-1108.1: ADR-062 제목이 문서 전체에서 한 번 있고 design 11절 제목 그대로다', () => {
    const found = titles(doc()).filter(([no]) => no === '062')
    expect(found).toHaveLength(1)
    expect(found[0]![1]).toBe(TITLE_062)
  })

  it('AC-1108.1: ADR-062 절(제목·맥락·결정·대안·결과)은 design 11절 글 그대로다', () => {
    const body = adrSection(doc(), '062')
    expect(body).not.toBe('')
    expect(body.trimEnd()).toBe(designAdr())
  })

  it('AC-1108.1: ADR-062 앞 제목은 모두 번호가 더 작고(오름차순, 이 갈래의 앞 번호가 차례 그대로 다 있음) 뒤 제목은 모두 더 크다', () => {
    const numbers = titles(doc()).map(([no]) => no)
    const at062 = numbers.indexOf('062')
    expect(at062).toBeGreaterThan(-1)
    const earlier = numbers.slice(0, at062)
    for (const no of earlier) expect(Number(no), no).toBeLessThan(62)
    expect([...earlier].sort()).toEqual(earlier)
    // 059·060·061(운영 갈래)이 끼어도 이 갈래의 앞 번호는 빠짐없이 차례 그대로다
    expect(earlier.filter((no) => ADR_NUMBERS_BEFORE.includes(no))).toEqual(ADR_NUMBERS_BEFORE)
    for (const no of numbers.slice(at062 + 1)) expect(Number(no), no).toBeGreaterThan(62)
  })

  it('AC-1108.1: ADR-062은 바로 앞 ADR 절(빈 줄 하나로 끝남) 바로 뒤에 붙고, 맨 끝이면 문서 끝이 그 절 끝이다', () => {
    const numbers = titles(doc()).map(([no]) => no)
    const at062 = numbers.indexOf('062')
    expect(at062).toBeGreaterThan(0)
    const prev = adrSection(doc(), numbers[at062 - 1]!)
    expect(prev.endsWith('\n\n')).toBe(true)
    expect(doc().slice(doc().indexOf(prev) + prev.length).startsWith('### ADR-062: ')).toBe(true)
    if (at062 === numbers.length - 1) expect(doc().endsWith(adrSection(doc(), '062'))).toBe(true)
  })

  it('AC-1108.1: 앞 ADR 글은 그대로다 — ADR-058은 지금 마지막 문장으로 끝나고 ADR-062 글을 담지 않는다', () => {
    const at058 = adrSection(doc(), '058')
    expect(at058).not.toBe('')
    expect(at058.trimEnd().endsWith(ADR058_LAST)).toBe(true)
    expect(at058).not.toContain('ADR-062')
    // ADR-062을 적은 제목은 062 하나뿐이다(앞 ADR이 062을 가리키지 않는다)
    const before062 = doc().slice(0, doc().indexOf('### ADR-062: '))
    expect(before062).not.toContain('ADR-062')
  })

  it.each(KEY_WORDS)('AC-1108.1: ADR-062 글에 핵심 낱말 %s가 있다', (word) => {
    expect(adrSection(doc(), '062')).toContain(word)
  })
})

describe('AC-1108.2: CLAUDE.md 아키텍처 규칙의 예외 (ADR-062) 줄', () => {
  const lines = () => read('CLAUDE.md').split('\n')

  it("AC-1108.2: '예외 (ADR-057)' 줄 바로 아래에 design 11절 예외 줄이 글자 그대로 있다", () => {
    const at057 = lines().findIndex((line) => line.startsWith(CLAUDE_057_START))
    expect(at057).toBeGreaterThan(-1)
    expect(lines()[at057 + 1]).toBe(designClaudeLine())
  })

  it('AC-1108.2: 새 줄은 아키텍처 규칙 절 안에 있고, ADR-062을 적은 줄은 CLAUDE.md 전체에서 그 하나뿐이다', () => {
    const line = designClaudeLine()
    const rules = sectionStarting(read('CLAUDE.md'), '아키텍처 규칙')
    expect(rules).not.toBe('')
    expect(rules.split('\n')).toContain(line)
    expect(lines().filter((l) => l.includes('ADR-062'))).toEqual([line])
  })

  it.each(['sunap_edits', 'sunap_fixed', '차트번호', '90일', 'Worker'])('AC-1108.2: 새 줄에 핵심 낱말 %s가 있다', (word) => {
    expect(lines().find((l) => l.startsWith('- 예외 (ADR-062): '))).toContain(word)
  })

  it('AC-1108.2: 예외 줄은 지금 열한 줄 그대로(차례 그대로)에 새 줄 하나만 맨 끝에 더해진다', () => {
    const heads = lines()
      .filter((line) => line.startsWith('- 예외 ('))
      .map((line) => line.slice(0, line.indexOf(':')))
    expect(heads).toEqual([...EXCEPTIONS_BEFORE, '- 예외 (ADR-062)', '- 예외 (ADR-070)', '- 예외 (ADR-071)', '- 예외 (ADR-075)', '- 예외 (ADR-089)', '- 예외 (ADR-076)', '- 예외 (ADR-095)', '- 예외 (ADR-096~099)', '- 예외 (ADR-079)', '- 예외 (ADR-083)', '- 예외 (ADR-086)', '- 예외 (ADR-100)', '- 예외 (ADR-106)', '- 예외 (ADR-107)', '- 예외 (ADR-110)', '- 예외 (ADR-111)', '- 예외 (ADR-113)'])
  })

  it('AC-1108.2: CRITICAL 줄은 열하나 그대로이고 새 줄은 CRITICAL이 아니다', () => {
    expect(lines().filter((line) => line.includes('CRITICAL'))).toHaveLength(11)
    expect(designClaudeLine()).not.toContain('CRITICAL')
  })
})

describe('AC-1108.3: docs/ARCHITECTURE.md DB 표의 sunap_edits·sunap_fixed 두 줄', () => {
  const table = () => sectionStarting(read('docs/ARCHITECTURE.md'), 'DB 표 (§5)').split('\n')

  it('AC-1108.3: design 12절 찾기 자체가 맞다 — 묶음은 sunap_edits·sunap_fixed 표 줄 둘이다', () => {
    const rows = designDbRows()
    expect(rows).toHaveLength(2)
    expect(rows[0]!.startsWith(EDITS_ROW_START)).toBe(true)
    expect(rows[1]!.startsWith(FIXED_ROW_START)).toBe(true)
    for (const row of rows) expect(row.endsWith(' |'), row.slice(0, 20)).toBe(true)
  })

  it('AC-1108.3: sunap_settings 줄 바로 다음에 design 12절 두 줄이 글자 그대로 차례대로 있다', () => {
    const lines = table()
    const at = lines.findIndex((line) => line.startsWith(SETTINGS_ROW_START))
    expect(at).toBeGreaterThan(-1)
    expect(lines.slice(at + 1, at + 3)).toEqual(designDbRows())
  })

  it('AC-1108.3: 두 줄은 ARCHITECTURE 전체에서 한 번씩이고, sunap_settings 줄도 하나 그대로다', () => {
    const all = read('docs/ARCHITECTURE.md').split('\n')
    for (const row of designDbRows()) expect(all.filter((line) => line === row), row.slice(0, 20)).toHaveLength(1)
    expect(all.filter((line) => line.startsWith(EDITS_ROW_START))).toHaveLength(1)
    expect(all.filter((line) => line.startsWith(FIXED_ROW_START))).toHaveLength(1)
    expect(all.filter((line) => line.startsWith(SETTINGS_ROW_START))).toHaveLength(1)
  })
})
