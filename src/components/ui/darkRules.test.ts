import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ds } from './classes'
import { BRIGHT_FILLS, classTextsOf, darkBreaks } from './darkRules'

// 뒤집힘 규칙 (ui-glow REQ-17118 AC-17118.1, design.md §6). 어두운 앱에서 옛 밝은 모양이 그대로 남아 글자가 안 보이는 자리를 잡는다.
// 앱 화면을 훑는 시험(Phase 2~4)은 각 TASK가 쓴다. 여기서는 규칙 자체가 잡을 것을 잡고 둘 것을 두는지만 본다
const ROOT = process.cwd()
const caught = (classText: string) => darkBreaks(classText).join(' | ')

describe('AC-17118.1: 뒤집힘 규칙(darkBreaks)이 잡는 것', () => {
  it.each(['bg-ink', 'bg-ink/36', 'fixed inset-0 bg-ink/20', 'hover:bg-ink', 'max-md:bg-ink/18', 'not-disabled:aria-pressed:bg-ink'])(
    'AC-17118.1: bg-ink와 bg-ink/<n>(앞말 포함) — %s를 잡는다',
    (text) => {
      expect(darkBreaks(text).length, text).toBeGreaterThan(0)
      expect(caught(text)).toMatch(/bg-ink/)
    },
  )

  it.each(['bg-ink-2', 'h-px bg-ink-2', 'text-ink', 'border-ink', 'stroke-ink', 'fill-ink'])('AC-17118.1: %s는 bg-ink가 아니다(통과)', (text) => {
    expect(darkBreaks(text), text).toEqual([])
  })

  it.each(['text-surface', 'bg-action text-surface', 'bg-raised text-surface', 'hover:text-surface', 'bg-accent/10 text-surface', 'bg-accent-soft text-surface'])(
    'AC-17118.1: 밝은 채움 없이 쓴 text-surface — %s를 잡는다',
    (text) => {
      expect(caught(text), text).toMatch(/text-surface/)
    },
  )

  it.each([
    'bg-accent text-surface',
    'bg-negative text-surface',
    'checked:bg-accent peer-checked:text-surface',
    'aria-pressed:bg-accent aria-pressed:text-surface',
    'not-disabled:hover:bg-accent-strong text-surface',
    'bg-positive text-surface',
    'bg-warning text-surface',
    'bg-chart-5 text-surface',
    'bg-cat-4 text-surface',
    'bg-st-h5 text-surface',
    'bg-st-doc-3 text-surface',
    'bg-st-up text-surface',
    'bg-leave-annual text-surface',
    'bg-staff-dot text-surface',
  ])('AC-17118.1: 밝은 채움(앞말 포함) 위 text-surface — %s는 통과한다', (text) => {
    expect(darkBreaks(text), text).toEqual([])
  })

  it.each(['bg-warning text-ink', 'bg-accent text-ink-2', 'bg-st-f90 text-st-ink', 'checked:bg-accent text-ink', 'bg-leave-sick text-ink-2', 'hover:bg-positive text-ink'])(
    'AC-17118.1: 밝은 채움과 함께 쓴 text-ink · text-ink-2 · text-st-ink — %s를 잡는다',
    (text) => {
      expect(darkBreaks(text).length, text).toBeGreaterThan(0)
      expect(caught(text)).toMatch(/text-(?:st-)?ink/)
    },
  )

  it.each(['bg-raised text-ink', 'bg-accent-soft text-ink', 'bg-warning-soft text-ink-2', 'bg-st-h1 text-st-ink', 'bg-accent/10 text-ink', 'bg-q-bg text-q-ink'])(
    'AC-17118.1: 어두운 바탕 위 밝은 글자 — %s는 통과한다',
    (text) => {
      expect(darkBreaks(text), text).toEqual([])
    },
  )

  it.each(['bg-cal-banana text-cal-banana-on', 'bg-cal-graphite text-ink', 'bg-cal-default text-cal-default-on', 'hover:bg-cal-tomato text-muted', 'bg-cal-sage text-surface'])(
    'AC-17118.1: 글자 class와 함께 쓴 진한 bg-cal-<색> — %s를 잡는다',
    (text) => {
      expect(caught(text), text).toMatch(/bg-cal-/)
    },
  )

  it.each(['size-2 shrink-0 bg-cal-sage', 'bg-cal-default size-2', 'bg-cal-banana-soft text-muted', 'bg-cal-lavender-soft text-cal-lavender-on', 'bg-cal-peacock text-small text-center'])(
    'AC-17118.1: 글자 없는 색 점 · 옅은 칸(-soft) — %s는 통과한다',
    (text) => {
      expect(darkBreaks(text), text).toEqual([])
    },
  )

  it('AC-17118.1: fill-surface · stroke-surface · border-surface(오려 낸 모양)와 ds.checkboxMark · ds.checkbox는 통과한다', () => {
    for (const text of ['fill-surface', 'stroke-surface', 'border-surface', 'border-2 border-surface bg-accent', 'fill-surface stroke-surface', ds.checkboxMark, ds.checkbox]) {
      expect(darkBreaks(text), text).toEqual([])
    }
    // 빈 검사가 아니다: 같은 글자를 체크 그림 밖에서 쓰면 잡는다
    expect(darkBreaks(`${ds.checkboxMark} px-1`).length).toBeGreaterThan(0)
  })

  it('AC-17118.1·AC-17105.3: 밝은 채움 목록(BRIGHT_FILLS)은 design.md §6 그대로이고 bg-action · bg-action-hover · bg-cal-*는 없다', () => {
    const want = [
      'bg-accent',
      'bg-accent-strong',
      'bg-positive',
      'bg-negative',
      'bg-warning',
      'bg-chart-4',
      'bg-chart-5',
      ...[1, 2, 3, 4, 5].map((n) => `bg-cat-${n}`),
      'bg-st-h4',
      'bg-st-h5',
      'bg-st-f90',
      'bg-st-ret',
      'bg-st-ref',
      'bg-st-up',
      ...Array.from({ length: 12 }, (_, k) => `bg-st-doc-${k + 1}`),
      ...['annual', 'half', 'family', 'sick', 'maternity', 'unpaid'].map((kind) => `bg-leave-${kind}`),
      'bg-staff-dot',
    ]
    expect([...BRIGHT_FILLS].sort()).toEqual([...want].sort())
    expect(new Set(BRIGHT_FILLS).size).toBe(BRIGHT_FILLS.length)
    for (const gone of ['bg-action', 'bg-action-hover', 'bg-cal-banana', 'bg-cal-default', 'bg-ink', 'bg-raised']) expect(BRIGHT_FILLS, gone).not.toContain(gone)
  })
})

describe('AC-17118.1: classTextsOf — 소스의 class 글을 모으고 건너뛸 것만 건너뛴다', () => {
  const FILE = 'src/components/sample/Sample.tsx'
  const SOURCE = [
    "const TONE = 'bg-ink text-surface'",
    'export function Sample({ on }: { on: boolean }) {',
    '  return (',
    '    <div className="bg-raised text-ink">',
    '      <section data-paper="" className="bg-ink/36 h-8">',
    "        <button className={on ? 'bg-ink text-surface h-9' : 'bg-surface'}>켜짐</button>",
    "        <span className={`bg-ink px-2 ${on ? 'w-4' : 'w-2'}`} />",
    '      </section>',
    "      <p className={`bg-ink/20 ${on ? 'block' : 'hidden'} mt-2`}>글 bg-ink 글자</p>",
    '      <i data-paper className="bg-ink" />',
    '    </div>',
    '  )',
    '}',
  ].join('\n')

  it('AC-17118.1: 문자열 · 템플릿 글(조각을 이어 한 글)을 모으고, JSX 본문 글자는 모으지 않는다', () => {
    const texts = classTextsOf(SOURCE, FILE)
    expect(texts).toContain('bg-ink text-surface')
    expect(texts).toContain('bg-raised text-ink')
    expect(texts.some((text) => /bg-ink\/20/.test(text) && /mt-2/.test(text))).toBe(true)
    expect(texts.join(' | ')).not.toContain('글 bg-ink 글자')
  })

  it('AC-17118.1: data-paper 속성을 가진 JSX 요소와 그 아래 JSX의 글은 빼고, 같은 파일의 다른 JSX · 상수는 본다', () => {
    const texts = classTextsOf(SOURCE, FILE)
    for (const inside of ['bg-ink/36 h-8', 'bg-ink text-surface h-9', 'bg-surface', 'w-4', 'w-2']) expect(texts, inside).not.toContain(inside)
    expect(texts.some((text) => text.includes('bg-ink px-2'))).toBe(false)
    expect(texts).not.toContain('bg-ink')
    const breaks = texts.flatMap(darkBreaks)
    // 울타리 밖 둘(상수 TONE · bg-ink/20 템플릿)만 걸린다
    expect(breaks.join(' | ')).toMatch(/bg-ink\/20/)
    expect(texts.filter((text) => darkBreaks(text).length > 0).sort()).toEqual(['bg-ink text-surface', texts.find((text) => text.includes('bg-ink/20'))!].sort())
  })

  it('AC-17118.1: 부르는 쪽이 넘긴 건너뛸 파일(skipFiles)은 빈 목록이고, 기본은 빈 목록이라 아무 파일도 건너뛰지 않는다', () => {
    expect(classTextsOf(SOURCE, FILE, [FILE])).toEqual([])
    expect(classTextsOf(SOURCE, FILE, ['src/components/sample/Other.tsx']).length).toBeGreaterThan(0)
    expect(classTextsOf(SOURCE, FILE)).toEqual(classTextsOf(SOURCE, FILE, []))
    // .ts 파일도 읽는다
    expect(classTextsOf("export const C = 'bg-ink/36'", 'src/components/sample/c.ts')).toEqual(['bg-ink/36'])
  })

  it('AC-17118.1: darkRules.ts는 밝은 울타리 목록(paperRoots.ts)을 불러오지 않는다 — Phase 1 두 TASK가 서로 기대지 않는다', () => {
    const text = readFileSync(join(ROOT, 'src/components/ui/darkRules.ts'), 'utf8')
    expect(text).not.toMatch(/from\s+['"][^'"]*paperRoots['"]/)
    expect(text).not.toMatch(/import\(\s*['"][^'"]*paperRoots/)
  })
})
