import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 빛결 나이트 결정 기록 (ui-glow REQ-17103 AC-17103.4 · AC-17103.5). 문서가 새 규칙과 옛 규칙을 어떻게 이기는지 적었는지 글자로 본다
const ROOT = process.cwd()
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')

// '#… 제목' 줄부터 같은 깊이 이상의 다음 제목 앞까지
function section(doc: string, title: string): string {
  const start = doc.indexOf(`\n${title}`)
  if (start < 0) return ''
  const depth = /^#+/.exec(title)![0].length
  const next = new RegExp(`\\n#{1,${depth}} `, 'g')
  next.lastIndex = start + title.length + 1
  const end = next.exec(doc)?.index ?? -1
  return doc.slice(start + 1, end < 0 ? undefined : end)
}

const DECORATIONS = ['`[data-loadbar]`', '`[data-qband]`', '`[data-login-glow]`', '`[data-drift]`', '`[data-app-header]`', '`shadow-glow`']
const MOTIONS = ['`ui-rise`', '`ui-draw`', '`ui-reveal`', '`ui-drift`', '`ui-breathe`', '`ui-leave`', '`[data-tab-runner]`']

describe('AC-17103.4: docs/ADR.md의 ADR-093', () => {
  const adr = () => {
    const doc = read('docs/ADR.md')
    const heads = doc.split('\n').filter((line) => line.startsWith('### ADR-093'))
    expect(heads, 'ADR-093 제목은 하나다').toHaveLength(1)
    return section(doc, heads[0]!)
  }

  it('AC-17103.4: ADR-093은 ADR-092 다음에 결정 · 이유 · 트레이드오프로 적혀 있고, 그 뒤에는 이 결정을 바꾼 ADR-094(ui-mockb)만 있다', () => {
    const doc = read('docs/ADR.md')
    expect(doc.indexOf('### ADR-093')).toBeGreaterThan(doc.indexOf('### ADR-092'))
    expect([...doc.slice(doc.indexOf('### ADR-093') + 1).matchAll(/\n### (ADR-\d+)/g)].map((m) => m[1])).toEqual(['ADR-094'])
    for (const word of ['**결정**', '**이유**', '**트레이드오프**']) expect(adr(), word).toContain(word)
  })

  it('AC-17103.4: 어두운 앱 하나 · 밝은 울타리(data-paper · 인쇄) · 대비 4.5:1을 적는다', () => {
    const text = adr()
    for (const word of ['어두운', '밝은 울타리', '`data-paper`', '인쇄', '`:root`', '4.5:1', 'color-scheme']) expect(text, word).toContain(word)
  })

  it('AC-17103.4: 허용 장식 여섯과 허용 움직임 이름(ui-* 여섯 + 탭 밑줄)을 이름 그대로 적는다', () => {
    const text = adr()
    for (const word of [...DECORATIONS, ...MOTIONS]) expect(text, word).toContain(word)
    expect(text).toContain('prefers-reduced-motion')
  })

  it('AC-17103.4: 옛 규칙(ADR-019 단일 토큰 블록, UI_GUIDE 원칙 1 · 하지 마라의 제목 반쪽 색칠 · 숫자 순환)을 어떻게 이기는지 적는다', () => {
    const text = adr()
    for (const word of ['ADR-019', 'UI_GUIDE', '원칙 1', '제목 반쪽', '숫자 순환', '이긴다']) expect(text, word).toContain(word)
  })
})

describe('AC-17103.5: docs/UI_GUIDE.md가 ADR-093과 같은 말을 한다', () => {
  const guide = () => read('docs/UI_GUIDE.md')

  it('AC-17103.5: 원칙 1은 "앱은 어두운 화면 하나, 기존 양식 · 종이 · 인쇄는 밝은 울타리(`data-paper`) 안에서 지금 모양 그대로"이고, 옛 원칙 글은 ADR-093이 이긴다고 남긴다', () => {
    const principles = section(guide(), '## 원칙')
    const first = principles.split('\n').find((line) => line.startsWith('1. '))
    expect(first).toBeDefined()
    expect(first!).toMatch(/^1\. 앱은 어두운 화면 하나, 기존 양식 · 종이 · 인쇄는 밝은 울타리\(`data-paper`\) 안에서 지금 모양 그대로/)
    const old = principles.split('\n').filter((line) => line.includes('밝은 화면만 쓴다'))
    expect(old.length).toBeGreaterThan(0)
    for (const line of old) expect(line).toContain('ADR-093이 이긴다')
  })

  it("AC-17103.5: '하지 마라' 표는 옛 줄을 지우지 않고 ADR-093이 이기는 곳(그라데이션 · 유리 효과 · 그림자 · 둥글기 · 움직임 · 제목 반쪽 색칠 · 숫자 순환)을 적는다", () => {
    const dont = section(guide(), '## 하지 마라')
    // 옛 줄은 그대로 있다
    for (const word of ['그라데이션(바탕·글자·선)', '제목 반쪽만 색칠', '숫자 순환']) expect(dont, word).toContain(word)
    const notes = dont.split('\n').filter((line) => line.includes('ADR-093'))
    expect(notes.length).toBeGreaterThan(0)
    const note = notes.join('\n')
    for (const word of ['이긴다', ...DECORATIONS, '제목 반쪽', '숫자 순환', '`text-accent`']) expect(note, word).toContain(word)
  })

  it('AC-17103.5: 토큰 절은 :root(어두운 값) · [data-paper] · 인쇄 블록 셋과 ADR-093을 적는다', () => {
    const tokens = section(guide(), '## 토큰')
    for (const word of ['ADR-093', '`[data-paper]`', '`:root`', '`@media print`', '`[data-cal-root]`', '어두운 값', '밝은 값']) expect(tokens, word).toContain(word)
  })

  it('AC-17103.5: 대비 절은 어두운 바탕 4.5:1 · 대비 짝 · 밝은 채움(BRIGHT_FILLS)과 ADR-093을 적는다', () => {
    const contrast = section(guide(), '### 대비')
    for (const word of ['ADR-093', '4.5:1', '`BRIGHT_FILLS`', '`src/app/contrast.test.ts`']) expect(contrast, word).toContain(word)
  })

  it('AC-17103.5: 앱 틀 절은 위쪽 띠 흐림(data-app-header ::before) · 탭 밑줄(data-tab-runner) · 불러오기 줄(data-loadbar)과 ADR-093을 적는다', () => {
    const shell = section(guide(), '## 앱 틀')
    for (const word of ['ADR-093', '`data-app-header`', '`data-tab-runner`', '`data-loadbar`']) expect(shell, word).toContain(word)
  })

  it('AC-17103.5: 움직임 절은 새 움직임 이름과 모션 줄이기, ADR-093을 적고 옛 줄은 ADR-093이 이긴다고 남긴다', () => {
    const motion = section(guide(), '## 움직임')
    for (const word of ['ADR-093', ...MOTIONS, 'prefers-reduced-motion: no-preference', '이긴다']) expect(motion, word).toContain(word)
  })
})
