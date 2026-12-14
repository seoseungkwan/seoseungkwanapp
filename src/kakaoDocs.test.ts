import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 카톡알림 문서 시험 (specs/kakao-alimtalk REQ-11320 AC-11320.3, tasks.md TASK-1, design.md 8절).
// 문서를 글자로 읽는다(src/memoAutoDocs.test.ts와 같은 틀). ADR-075 글 · CLAUDE.md 예외 줄은 design.md 8절에서
// 그대로 읽어 견준다(옮겨 적기 실수를 잡으려고)
const ROOT = process.cwd()
// 줄바꿈이 CRLF로 받아져도 같은 글로 본다
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
const DESIGN = 'specs/kakao-alimtalk/design.md'

const adrNumbers = (doc: string) => [...doc.matchAll(/^### ADR-(\d{3})\b/gm)].map((m) => m[1]!)
// 제목 줄이 `## 앞글자`로 시작하는 절의 본문(다음 '## ' 앞까지). 없으면 ''
function sectionStarting(doc: string, start: string): string {
  const head = doc.indexOf(`\n## ${start}`)
  if (head === -1) return ''
  const body = doc.slice(doc.indexOf('\n', head + 1) + 1)
  const next = body.search(/^## /m)
  return next === -1 ? body : body.slice(0, next)
}

const ADR_START = '### ADR-075: '
const CLAUDE_071_START = '- 예외 (ADR-071): '
const CLAUDE_075_START = '- 예외 (ADR-075): '
// design.md 8절(문서 글)
const design8 = () => sectionStarting(read(DESIGN), '8. 문서 글')
// 8절의 ADR-075 글(제목부터 CLAUDE.md 줄 안내 앞까지)
const designAdr = () => {
  const body = design8()
  return body.slice(body.indexOf(ADR_START), body.indexOf('\nCLAUDE.md `- 예외 (ADR-071)`')).trim()
}
// 8절의 CLAUDE.md 예외 줄(줄 전체를 감싼 ` 만 뗀다 — 안쪽 ` 는 그대로)
const designClaudeLine = () => {
  const line = design8()
    .split('\n')
    .find((l) => l.startsWith(`\`${CLAUDE_075_START}`))
  return line === undefined ? '' : line.slice(1, -1)
}

const ADR_LABELS = ['**맥락**: ', '**결정**: ', '**대안**: ', '**결과**: '] as const
const ADR_KEY_WORDS = ['kakao_msgs', 'ADR-030', 'api.solapi.com', 'DPAPI', 'contact.targets', '하루 10건', '시험 번호', '2026-12-12'] as const
const CLAUDE_KEY_WORDS = ['specs/kakao-alimtalk', 'kakao_msgs', '서버에 두지 않고', 'api.solapi.com', 'DPAPI', '관리자 보기 없음', '1년 지난 줄'] as const

describe('AC-11320.3: design.md 8절 찾기', () => {
  it('AC-11320.3: 8절에서 ADR-075 글(제목 · 맥락 · 결정 · 대안 · 결과)과 CLAUDE.md 예외 줄을 찾는다', () => {
    const lines = designAdr().split('\n')
    expect(lines).toHaveLength(5)
    expect(lines[0]!.startsWith(ADR_START)).toBe(true)
    ADR_LABELS.forEach((label, i) => expect(lines[i + 1]!.startsWith(label), label).toBe(true))
    const line = designClaudeLine()
    expect(line.startsWith(CLAUDE_075_START)).toBe(true)
    expect(line.endsWith('1년 지난 줄은 DB가 지운다')).toBe(true)
  })
})

describe('AC-11320.3: docs/ADR.md 맨 끝 ADR-075', () => {
  const doc = () => read('docs/ADR.md')

  it('AC-11320.3: ADR-075 제목은 문서 전체에서 하나고 design 8절 글이 글자 그대로 들어 있다', () => {
    expect(adrNumbers(doc()).filter((no) => no === '075')).toHaveLength(1)
    expect(doc()).toContain(`\n\n${designAdr()}\n`)
  })

  it('AC-11320.3: ADR-075는 ADR-074 바로 다음 맨 끝이고(뒤에 오는 제목은 번호가 더 크다), 앞 ADR은 ADR-075를 적지 않는다', () => {
    const numbers = adrNumbers(doc())
    const at = numbers.indexOf('075')
    expect(numbers[at - 1]).toBe('074')
    for (const no of numbers.slice(at + 1)) expect(Number(no), no).toBeGreaterThan(75)
    expect(doc().slice(0, doc().indexOf(ADR_START))).not.toContain('ADR-075')
  })

  it.each(ADR_KEY_WORDS)('AC-11320.3: ADR-075 글에 %s가 있다', (word) => {
    expect(doc().slice(doc().indexOf(ADR_START))).toContain(word)
  })
})

describe('AC-11320.3: CLAUDE.md 아키텍처 규칙의 예외 (ADR-075) 줄', () => {
  const lines = () => read('CLAUDE.md').split('\n')

  it("AC-11320.3: '예외 (ADR-071)' 줄 바로 아래에 design 8절 예외 줄이 글자 그대로 있다", () => {
    const at071 = lines().findIndex((line) => line.startsWith(CLAUDE_071_START))
    expect(at071).toBeGreaterThan(-1)
    expect(lines()[at071 + 1]).toBe(designClaudeLine())
  })

  it('AC-11320.3: 새 줄은 아키텍처 규칙 절 안에 있고, ADR-075를 적은 줄은 CLAUDE.md 전체에서 그 하나뿐이다', () => {
    const line = designClaudeLine()
    expect(sectionStarting(read('CLAUDE.md'), '아키텍처 규칙').split('\n')).toContain(line)
    expect(lines().filter((l) => l.includes('ADR-075'))).toEqual([line])
  })

  it.each(CLAUDE_KEY_WORDS)('AC-11320.3: 새 줄에 %s가 있다', (word) => {
    expect(lines().find((l) => l.startsWith(CLAUDE_075_START))).toContain(word)
  })

  it('AC-11320.3: CRITICAL 줄은 열하나 그대로이고 새 줄은 CRITICAL이 아니다', () => {
    expect(lines().filter((line) => line.includes('CRITICAL'))).toHaveLength(11)
    expect(designClaudeLine()).not.toContain('CRITICAL')
  })
})

describe('AC-11320.3: docs/ADR.md ADR-080(4차 — 시험 알림톡)', () => {
  const ADR_080 = '### ADR-080: '
  const design = () => {
    const body = read(DESIGN)
    return body.slice(body.indexOf(ADR_080), body.indexOf('\n## 9. 기본값')).trim()
  }

  it('AC-11320.3: ADR-080 제목은 하나고 design.md 글이 글자 그대로 들어 있으며 ADR-075보다 뒤다', () => {
    const doc = read('docs/ADR.md')
    expect(design().startsWith(ADR_080)).toBe(true)
    expect(adrNumbers(doc).filter((no) => no === '080')).toHaveLength(1)
    expect(doc).toContain(`\n\n${design()}\n`)
    expect(doc.indexOf(ADR_080)).toBeGreaterThan(doc.indexOf(ADR_START))
  })

  it.each(['시험 번호뿐', '하루 10건', '문구 번호와 빈칸 값만', '환자에게 보내기는 여전히 없다'])('AC-11320.3: ADR-080 글에 %s가 있다', (word) => {
    expect(design()).toContain(word)
  })
})

// 환자에게 카톡 보내기(specs/kakao-fu-send design.md 6절 글자 그대로)
describe('AC-15006.2: docs/ADR.md ADR-089와 CLAUDE.md 예외 줄', () => {
  const ADR_089 = '### ADR-089: '
  const LINE_089 = '- 예외 (ADR-089): '
  const design = () => read('specs/kakao-fu-send/design.md')
  const adr = () => design().slice(design().indexOf(ADR_089), design().indexOf('\nCLAUDE.md의 ADR-075 줄 바로 다음 줄:')).trim()

  it('AC-15006.2: ADR-089 제목은 하나고 design.md 글이 글자 그대로 들어 있으며 ADR-088 다음이다', () => {
    const doc = read('docs/ADR.md')
    expect(adr().startsWith(ADR_089)).toBe(true)
    expect(doc).toContain(`\n\n${adr()}\n`)
    const numbers = adrNumbers(doc)
    expect(numbers.filter((no) => no === '089')).toHaveLength(1)
    expect(numbers[numbers.indexOf('089') - 1]).toBe('088')
  })

  it("AC-15006.2: CLAUDE.md '예외 (ADR-075)' 줄 바로 다음에 예외 줄이 글자 그대로 있고 CRITICAL이 아니다", () => {
    const line = design().split('\n').find((one) => one.startsWith(LINE_089))!
    const lines = read('CLAUDE.md').split('\n')
    const at = lines.findIndex((one) => one.startsWith(CLAUDE_075_START))
    expect(lines[at + 1]).toBe(line)
    expect(lines.filter((one) => one.includes('ADR-089'))).toEqual([line])
    expect(line).not.toContain('CRITICAL')
    for (const word of ['specs/kakao-fu-send', '확인 창', 'api.solapi.com', '첫날 5명', '밤 9시~아침 8시', '문자 대신 보내기는 없다']) expect(line, word).toContain(word)
  })
})
