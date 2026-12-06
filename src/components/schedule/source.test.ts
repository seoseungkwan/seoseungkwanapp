import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

// 일정 탭 화면 소스 검사 (spec schedule AC-10106.5, design.md 6절, 사용자 규칙 2026-11-21 '폰 전용 모양 없음').
// src/components/schedule/의 시험 밖 소스를 글자로 읽어 본다: 폭 접두사 클래스(sm:·md:·lg:·xl:·2xl:·max-*:)가 없고,
// 예약 탭 화면(components/calendar)은 import하지 않으며(모양만 시안대로 옮김), console·브라우저 저장소·쿠키를 쓰지 않는다

const ROOT = process.cwd()
const DIR = 'src/components/schedule'

/** 시험 밖 .ts·.tsx(아래 폴더까지, '/'로 맞춘 상대 경로) */
const SOURCES = readdirSync(join(ROOT, DIR), { recursive: true, encoding: 'utf8' })
  .map((rel) => rel.split(sep).join('/'))
  .filter((rel) => /\.tsx?$/.test(rel) && !/\.test\.tsx?$/.test(rel) && !/\.test\.data\.ts$/.test(rel))
  .sort()

const read = (rel: string) => readFileSync(join(ROOT, DIR, rel), 'utf8')
/** 주석을 뺀 코드(// 줄 끝 주석과 블록 주석) — 주석 속 글자로 잘못 잡지 않게 */
const code = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')

// 클래스 글자에서 폭 앞말: 앞이 빈칸·따옴표·백틱·{ 이고 뒤가 콜론
const WIDTH_PREFIX = /(^|[\s'"`{])(sm|md|lg|xl|2xl|max-[a-z0-9]+):/
const importsOf = (rel: string) => [...code(rel).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!)
const CALENDAR_SCREEN = /^(@\/components\/calendar|\.\.\/calendar)(\/|$)/
const CONSOLE = /\bconsole\s*\./
const STORAGE = /\b(localStorage|sessionStorage|indexedDB)\b|document\s*\.\s*cookie/

describe('AC-10106.5: 일정 탭 화면 소스', () => {
  it('AC-10106.5: 검사할 소스에 화면·읽기 훅과 Phase 2 부품이 모두 든다(빈 검사가 아니다)', () => {
    expect(SOURCES).toEqual(
      expect.arrayContaining([
        'ScheduleScreen.tsx',
        'useSchedule.ts',
        'ScheduleToolbar.tsx',
        'MonthView.tsx',
        'MorePopover.tsx',
        'TimeView.tsx',
        'items.tsx',
        'EventDrawer.tsx',
        'EventForm.tsx',
        'EventDetail.tsx',
        'RepeatDialog.tsx',
        'DeleteDialog.tsx',
        'icons.tsx',
      ]),
    )
  })

  it('AC-10106.5: 검사 규칙 자체가 잡아야 할 것을 잡는다', () => {
    for (const bad of ['className="md:flex"', "'max-md:hidden'", '`lg:grid-cols-2`', ' sm:px-4', '{xl:gap-2']) expect(WIDTH_PREFIX.test(bad), bad).toBe(true)
    for (const ok of ['focus-visible:outline-2', 'hover:bg-canvas', "startsWith('max-')", 'design.md 6절', 'max-w-115', 'group-has-[x]:max-w-none'])
      expect(WIDTH_PREFIX.test(ok), ok).toBe(false)
    expect(CALENDAR_SCREEN.test('@/components/calendar/rows/TimeGrid')).toBe(true)
    expect(CALENDAR_SCREEN.test('@/lib/calendar/layout')).toBe(false)
    expect(CONSOLE.test('console.log(1)')).toBe(true)
    expect(STORAGE.test('window.localStorage.getItem')).toBe(true)
    expect(STORAGE.test('document.cookie')).toBe(true)
  })

  it.each(SOURCES)('AC-10106.5: %s에 폭 접두사 클래스(sm:·md:·lg:·xl:·2xl:·max-*:)가 없다', (rel) => {
    const lines = code(rel)
      .split('\n')
      .filter((line) => WIDTH_PREFIX.test(line))
    expect(lines).toEqual([])
  })

  it.each(SOURCES)('AC-10106.5: %s는 예약 탭 화면(components/calendar)을 import하지 않는다', (rel) => {
    expect(importsOf(rel).filter((from) => CALENDAR_SCREEN.test(from))).toEqual([])
  })

  it.each(SOURCES)('AC-10106.5: %s는 console·브라우저 저장소(localStorage·sessionStorage·indexedDB)·쿠키를 쓰지 않는다', (rel) => {
    expect(code(rel)).not.toMatch(CONSOLE)
    expect(code(rel)).not.toMatch(STORAGE)
  })
})
