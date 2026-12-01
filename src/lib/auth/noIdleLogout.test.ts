import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 자동 로그아웃 없앰 (specs/login-numbers REQ-9806, 2026-12-02 사용자 결정 "지금 10분인가 있으면 로그아웃돼잖아 그거 없애").
// 파일을 글자로 읽어 시계·부품·안내 글이 소스에 남지 않았는지, 문서가 바뀐 결정을 적었는지 본다.
// 직접 누르는 [로그아웃](SignOutButton)은 그대로다(이 시험은 보지 않는다)

const ROOT = process.cwd()
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8')

// 글자로 읽는 소스(그림·글꼴 파일은 뺀다)
const TEXT_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|css|json|md|html)$/
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/

// 시험 파일 밖 src/ 의 글자 파일 전부(상대 경로)
function sourceFiles(dir = 'src'): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) return sourceFiles(rel)
    return TEXT_FILE.test(entry.name) && !TEST_FILE.test(entry.name) ? [rel] : []
  })
}

const IDLE_CLOCK = 'src/lib/auth/idle.ts'
const IDLE_PART = 'src/components/shell/IdleLogout.tsx'
const GONE_WORDS = ['1분 뒤 자동으로 로그아웃돼요', 'startIdleLogout', 'IdleLogout']

const ADR_058 = '### ADR-058: 30분 자동 로그아웃을 없앤다'
// ADR-058 절(제목 줄부터 다음 ADR 제목 앞까지, 없으면 빈 글)
function adr058(): string {
  const doc = read('docs/ADR.md')
  const at = doc.indexOf(ADR_058)
  if (at === -1) return ''
  const rest = doc.slice(at + ADR_058.length)
  const next = rest.search(/^### ADR-/m)
  return next === -1 ? doc.slice(at) : doc.slice(at, at + ADR_058.length + next)
}

describe('AC-9806.2: 자동 로그아웃 시계·부품·안내 글이 소스에 없다', () => {
  it('AC-9806.2: 자동 로그아웃 시계(src/lib/auth/idle.ts)와 부품(src/components/shell/IdleLogout.tsx)이 없다', () => {
    expect(existsSync(join(ROOT, IDLE_CLOCK)), IDLE_CLOCK).toBe(false)
    expect(existsSync(join(ROOT, IDLE_PART)), IDLE_PART).toBe(false)
  })

  it('AC-9806.2: 검사 목록은 시험 밖 src/ 전체다(앱 틀·계정 메뉴·로그아웃 단추가 들고, 시험 파일은 빠진다)', () => {
    const files = sourceFiles()
    expect(files.length).toBeGreaterThan(100)
    expect(files).toEqual(
      expect.arrayContaining(['src/app/(app)/layout.tsx', 'src/components/shell/AppShell.tsx', 'src/components/auth/SignOutButton.tsx']),
    )
    expect(files.filter((f) => TEST_FILE.test(f))).toEqual([])
  })

  it('AC-9806.2: 시험 밖 src/ 어디에도 `1분 뒤 자동으로 로그아웃돼요`·`startIdleLogout`·`IdleLogout` 글자가 없다', () => {
    const found = sourceFiles().flatMap((rel) => {
      const text = read(rel)
      return GONE_WORDS.filter((word) => text.includes(word)).map((word) => `${rel}: ${word}`)
    })
    expect(found).toEqual([])
  })
})

describe('AC-9806.3: 문서가 자동 로그아웃 없앰을 적는다', () => {
  it('AC-9806.3: docs/ADR.md에 `### ADR-058: 30분 자동 로그아웃을 없앤다`가 있고 결정·이유(2026-12-02 사용자 결정)·트레이드오프를 적는다', () => {
    const section = adr058()
    expect(section, ADR_058).not.toBe('')
    for (const part of ['**결정**', '**이유**', '**트레이드오프**']) expect(section, part).toContain(part)
    expect(section).toContain('2026-12-02')
  })

  it('AC-9806.3: docs/ARCHITECTURE.md에 `30분 동안 움직임이 없으면 자동 로그아웃` 줄이 없고, 위쪽 띠 구글 계정 줄은 남는다(ADR-058)', () => {
    const doc = read('docs/ARCHITECTURE.md')
    expect(doc).not.toContain('30분 동안 움직임이 없으면 자동 로그아웃')
    expect(doc).toContain('화면 위쪽 띠에 로그인한 구글 계정을 보인다')
    expect(doc).toContain('ADR-058')
  })
})

describe('AC-9806.4: 맨 위 계획과 UI 기준도 자동 로그아웃 없앰에 맞춘다', () => {
  it('AC-9806.4: plan.md §6 보안에 `30분 동안 움직임이 없으면 자동 로그아웃`이 없고 ADR-058을 가리키며, 구글 계정 표시 줄은 남는다', () => {
    const plan = read('plan.md')
    const security = plan.slice(plan.indexOf('## 6. 보안'), plan.indexOf('## 7.'))
    expect(security).toContain('## 6. 보안')
    expect(plan).not.toContain('30분 동안 움직임이 없으면 자동 로그아웃')
    expect(security).toContain('ADR-058')
    expect(security).toContain('화면 위쪽 띠에 로그인한 구글 계정을 표시한다')
  })

  it("AC-9806.4: docs/UI_GUIDE.md에서 '떠 있는 층'을 적은 줄에 `1분 전 안내`가 없다", () => {
    const lines = read('docs/UI_GUIDE.md')
      .split('\n')
      .filter((line) => line.includes('떠 있는 층'))
    expect(lines.length).toBeGreaterThanOrEqual(3)
    expect(lines.filter((line) => line.includes('1분 전 안내'))).toEqual([])
  })
})
