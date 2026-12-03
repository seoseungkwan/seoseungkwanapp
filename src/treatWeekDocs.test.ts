import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 주차별 치료 현황 문서 시험 (specs/treat-week REQ-1909 AC-1909.1, tasks.md TASK-9, design.md 9절).
// 문서를 글자로 읽는다(src/revisitDocs.test.ts와 같은 틀). ADR-059·060 끝 '바뀜' 줄은 design.md 9절에서
// 그대로 읽어 견준다(옮겨 적기 실수를 잡으려고). ADR-062·063은 다른 갈래가 쓰므로(합치는 차례에 따라
// 자리가 달라짐) ADR-064는 'ADR-061 뒤에 한 번 있다'만 본다
const ROOT = process.cwd()
// 줄바꿈이 CRLF로 받아져도 같은 글로 본다
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
const DESIGN = 'specs/treat-week/design.md'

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

// design.md 9절의 'ADR-0nn 끝 `**바뀜(ADR-064)**: …`' 글(번호 → 줄)
function designNotes(): Map<string, string> {
  const body = sectionStarting(read(DESIGN), '9. 문서')
  const found = [...body.matchAll(/ADR-(059|060) 끝 `(\*\*바뀜\(ADR-064\)\*\*: [^`]+)`/g)]
  return new Map(found.map((m) => [m[1]!, m[2]!]))
}

const NOTE_HEAD = '**바뀜(ADR-064)**: '
// ADR-064 본문 머리(차례 그대로, 줄 앞) — ADR-058~061과 같은 굵은 머리 꼴
const ADR_LABELS = ['**맥락**: ', '**결정**:', '**이유**: ', '**대안**: ', '**트레이드오프**: '] as const
// AC-1909.1이 ADR-064에 적으라고 한 것(tasks.md TASK-9 비고 포함)
const KEY_WORDS = [
  'stats_inj_weeks',
  '(hospital_id, month, grp)',
  '처방이 든 묶음마다 최근 3달',
  '저장 묶음 하나',
  '13달',
  '저장본 카드',
  '아무 묶음',
  '서버에 쓰지 않는다',
  '처음 묶음',
  '맨 앞',
  '1회 신환',
  '`once`',
] as const

describe('AC-1909.1: docs/ADR.md ADR-064 (치료 현황 저장본은 묶음마다)', () => {
  const doc = () => read('docs/ADR.md')

  it('AC-1909.1: design 9절 찾기 자체가 맞다 — ADR-059·ADR-060 끝에 붙일 바뀜 줄이 하나씩 있다', () => {
    const notes = designNotes()
    expect([...notes.keys()]).toEqual(['059', '060'])
    for (const line of notes.values()) {
      expect(line.startsWith(NOTE_HEAD)).toBe(true)
      expect(line.length).toBeGreaterThan(NOTE_HEAD.length + 10)
    }
  })

  it('AC-1909.1: ADR-064 제목이 문서 전체에서 한 번 있고 ADR-061 뒤에 온다', () => {
    const numbers = titles(doc()).map(([no]) => no)
    expect(numbers.filter((no) => no === '064')).toHaveLength(1)
    expect(numbers.indexOf('064')).toBeGreaterThan(numbers.indexOf('061'))
    expect(numbers.indexOf('061')).toBeGreaterThan(-1)
  })

  it('AC-1909.1: ADR-064 제목은 묶음마다 저장과 열쇠 (hospital_id, month, grp)를 말한다', () => {
    const title = titles(doc()).find(([no]) => no === '064')?.[1] ?? ''
    expect(title).toContain('묶음마다')
    expect(title).toContain('(hospital_id, month, grp)')
  })

  it('AC-1909.1: ADR-064 절은 맥락·결정·이유·대안·트레이드오프 머리가 차례대로 한 번씩 있다', () => {
    const lines = adrSection(doc(), '064').split('\n')
    const heads = lines.map((line) => ADR_LABELS.find((label) => line.startsWith(label))).filter((l) => l !== undefined)
    expect(heads).toEqual([...ADR_LABELS])
  })

  it.each(KEY_WORDS)('AC-1909.1: ADR-064 글에 %s가 있다', (word) => {
    expect(adrSection(doc(), '064')).toContain(word)
  })

  it.each(['059', '060'] as const)(
    'AC-1909.1: ADR-%s 끝(트레이드오프 줄 바로 뒤)에 design 9절 바뀜(ADR-064) 줄이 글자 그대로 있다',
    (no) => {
      const want = designNotes().get(no)
      expect(want).toBeDefined()
      const lines = adrSection(doc(), no).split('\n')
      const at = lines.indexOf(want!)
      expect(at).toBeGreaterThan(0)
      expect(lines[at - 1]!.startsWith('**트레이드오프**: ')).toBe(true)
      // 그 뒤에는 빈 줄뿐이다(절 끝)
      expect(lines.slice(at + 1).every((line) => line === '')).toBe(true)
    },
  )

  it('AC-1909.1: 바뀜(ADR-064) 줄은 문서 전체에서 ADR-059·ADR-060 두 곳뿐이다', () => {
    const notes = designNotes()
    const found = doc()
      .split('\n')
      .filter((line) => line.startsWith(NOTE_HEAD))
    expect(found).toEqual([notes.get('059'), notes.get('060')])
  })
})

describe('AC-1909.1: docs/UI_GUIDE.md 종이 이름', () => {
  const guide = () => read('docs/UI_GUIDE.md')

  it("AC-1909.1: InjWeekPaper 종이 이름은 '주차별 치료 현황'이다", () => {
    expect(guide()).toContain("'주차별 치료 현황' 종이(InjWeekPaper)")
  })

  it("AC-1909.1: 옛 이름 '주사치료 현황'은 UI_GUIDE에 남지 않는다", () => {
    expect(guide()).not.toContain('주차별 주사치료 현황')
    expect(guide()).not.toContain('주사치료 현황')
  })
})
