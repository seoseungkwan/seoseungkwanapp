// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GcalFrame } from '@/components/gcalSettings/frame/GcalFrame'
import { GcalNotice } from '@/components/gcalSettings/frame/notice'
import { DeleteDialog } from '@/components/schedule/DeleteDialog'
import { ScheduleToolbar } from '@/components/schedule/ScheduleToolbar'
import { ds } from '@/components/ui/classes'
import { classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { PAPER_PARTS } from '@/components/ui/paperRoots'
import { eventById, occOf, TODAY } from '@/lib/schedule/schedule.test.data'
import { periodLabel as schedulePeriod } from '@/lib/schedule/text'
import type { ScheduleView } from '@/types/schedule'
import { CalendarToolbar, periodLabel, type CalView } from './CalendarToolbar'

// 빛결 나이트 — 예약 · 내 일정 · 구글 캘린더 설정 머리말과 네 폴더 뒤집힘 (ui-glow REQ-17114 · REQ-17118, design.md §9 · §10 새 글).
// 머리말은 공통 조각 PageHeadline(뿌리 data-rise)이고, 글은 지금 기간 글 · 제목 그대로다. eyebrow 글은 design '새 글' 표 글자 그대로 적어 견준다
// (가운뎃점 묶음 = 전각 빈칸 U+3000 · 가운뎃점 U+00B7 · 전각 빈칸). 시험 자료는 지어낸 날짜뿐이다

afterEach(cleanup)

const DOT = '　·　'
const VIEW_WORD = { day: '일', week: '주', month: '월' } as const
const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

/** h1과 그 머리말 뿌리(data-rise) · 글 묶음(eyebrow + 제목) · eyebrow 줄.
 * PageHeadline은 h1을 든 칸이 글 묶음이고, 예약 · 내 일정(시안 B, ui-mockb AC-17206.1 · .5)은 eyebrow 아래 제목 줄(h1 + ‹ › [오늘])을 든 칸이 글 묶음이다 */
function headline() {
  const h1 = screen.getByRole('heading', { level: 1 })
  const root = h1.closest('[data-rise]')
  expect(root, '머리말 뿌리(data-rise)').not.toBeNull()
  const eyebrow = root!.querySelector('p')
  const block = eyebrow?.parentElement ?? h1.parentElement!
  return { h1, root: root as HTMLElement, block, eyebrow }
}

describe('AC-17114.1: 예약 화면 머리말 — 32px(ui-mockb AC-17206.1이 hero를 page로 바꿈) · eyebrow "예약 · {일|주|월} 보기" · 기간 글 그대로(기간이 Accent) · 도구는 머리 안', () => {
  const CASES: readonly [CalView, string, string, string][] = [
    ['day', '2026-11-17', '2026-11-17', '11월 17일 (화)'],
    ['week', '2026-11-16', '2026-11-21', '11월 16일 – 21일'],
    ['month', '2026-11-01', '2026-11-30', '11월'],
  ]

  it.each(CASES)('AC-17114.1: %s 보기(%s ~ %s)는 머리말 "2026년 " + Accent "%s"다', (view, from, to, rest) => {
    render(<CalendarToolbar view={view} from={from} to={to} onView={vi.fn()} onToday={vi.fn()} onPrev={vi.fn()} onNext={vi.fn()} onAdd={vi.fn()} />)
    const { h1, eyebrow } = headline()
    expect(h1.textContent).toBe(periodLabel(view, from, to))
    expect(classes(h1)).toContain('text-headline-page')
    expect(classes(h1)).not.toContain('text-headline')
    expect(eyebrow?.textContent).toBe(`예약${DOT}${VIEW_WORD[view]} 보기`)
    const accent = h1.querySelector('.text-accent')
    expect(accent, '기간 글 Accent').not.toBeNull()
    expect(accent!.textContent).toBe(rest)
    expect(h1.firstChild?.textContent).toBe('2026년 ')
  })

  it('AC-17114.1: [오늘] · [이전] · [다음] · 보기 고르기 · [예약 설정] · [예약 더하기]는 모두 머리말 뿌리 안에 그대로 있다 — ‹ › [오늘]은 제목 바로 옆, 나머지는 제목 묶음 밖 그 뒤(ui-mockb AC-17206.1)', () => {
    render(<CalendarToolbar view="week" from="2026-11-16" to="2026-11-21" onView={vi.fn()} onToday={vi.fn()} onPrev={vi.fn()} onNext={vi.fn()} onAdd={vi.fn()} />)
    const { h1, root, block } = headline()
    const nav = [screen.getByRole('button', { name: '이전 주' }), screen.getByRole('button', { name: '다음 주' }), screen.getByRole('button', { name: '오늘' })]
    for (const tool of nav) {
      expect(root.contains(tool), tool.textContent ?? '').toBe(true)
      expect(tool.parentElement, tool.textContent ?? '').toBe(h1.parentElement)
      expect(follows(h1, tool), tool.textContent ?? '').toBe(true)
    }
    const tools = [screen.getByRole('group', { name: '보기' }), screen.getByRole('link', { name: '예약 설정' }), screen.getByRole('button', { name: '예약 더하기' })]
    for (const tool of tools) {
      expect(root.contains(tool), tool.textContent ?? '').toBe(true)
      expect(block.contains(tool), tool.textContent ?? '').toBe(false)
      expect(follows(block, tool), tool.textContent ?? '').toBe(true)
    }
    expect(within(screen.getByRole('group', { name: '보기' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['일', '주', '월'])
  })
})

describe('AC-17114.2: 내 일정 화면 머리말 — page · eyebrow "내 일정 · {일|주|월} 보기" · 기간 글 그대로 · 도구 그대로(차례는 ui-mockb AC-17206.5 예약 머리와 같음)', () => {
  it.each(['day', 'week', 'month'] as const)('AC-17114.2: %s 보기', (view: ScheduleView) => {
    render(<ScheduleToolbar view={view} anchor={TODAY} onToday={vi.fn()} onStep={vi.fn()} onView={vi.fn()} onAdd={vi.fn()} />)
    const { h1, eyebrow } = headline()
    expect(h1.textContent).toBe(schedulePeriod(view, TODAY))
    expect(classes(h1)).toContain('text-headline-page')
    expect(eyebrow?.textContent).toBe(`내 일정${DOT}${VIEW_WORD[view]} 보기`)
    const unit = { day: '날', week: '주', month: '달' }[view]
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([`이전 ${unit}`, `다음 ${unit}`, '오늘', '일', '주', '월', '일정 추가'])
    // 도구 차례(시안 B 예약 머리와 같음): 기간 h1 [‹] [›] [오늘] | [일|주|월] [일정 추가]
    expect(follows(h1, buttons[0]!)).toBe(true)
    expect(follows(buttons[2]!, buttons[3]!)).toBe(true)
  })
})

describe('AC-17114.3: 구글 캘린더 설정 머리말 — PageHeadline page · 글 그대로', () => {
  it("AC-17114.3: h1 '설정'이 PageHeadline page이고(eyebrow는 같은 글이라 없음) 설정 안 메뉴 · 구글 캘린더 안 메뉴는 그대로다", () => {
    render(
      <GcalFrame tab="connect" firstRun={false} onTab={vi.fn()}>
        <p>안쪽 화면</p>
      </GcalFrame>,
    )
    const { h1, eyebrow } = headline()
    expect(h1.textContent).toBe('설정')
    expect(classes(h1)).toContain('text-headline-page')
    expect(eyebrow).toBeNull()
    expect(screen.getByRole('navigation', { name: '설정 안 메뉴' })).toBeTruthy()
    expect(within(screen.getByRole('group', { name: '구글 캘린더 안 메뉴' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['잇기', '시행자·종류', '맞춤 방법'])
    expect(screen.getByText('안쪽 화면')).toBeTruthy()
  })
})

// ── 뒤집힘(AC-17118.2 · AC-17118.4) ─────────────────────────────

const ROOT = process.cwd()
const FOLDERS = ['src/components/calendar', 'src/components/schedule', 'src/components/gcalSettings', 'src/components/gcal']

function sourcesIn(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory()) out.push(...sourcesIn(path))
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(path)
  }
  return out
}

describe('AC-17118.2: 예약 · 내 일정 · 구글 캘린더 설정 · 구글 맞춤 네 폴더의 뒤집힘 규칙 0건', () => {
  it('AC-17118.2: 네 폴더에 훑을 소스가 있다', () => {
    for (const dir of FOLDERS) expect(sourcesIn(dir).length, dir).toBeGreaterThan(0)
  })

  it.each(FOLDERS)('AC-17118.2: %s 소스의 class 글에 걸리는 것이 없다(울타리 부품 PAPER_PARTS는 건너뜀)', (dir) => {
    const hits: string[] = []
    for (const file of sourcesIn(dir)) {
      const rel = relative(ROOT, join(ROOT, file)).replace(/\\/g, '/')
      for (const text of classTextsOf(readFileSync(join(ROOT, file), 'utf8'), rel, PAPER_PARTS)) {
        for (const why of darkBreaks(text)) hits.push(`${rel}: "${text}" — ${why}`)
      }
    }
    expect(hits).toEqual([])
  })
})

describe('AC-17118.4: 옛 bg-ink 자리(가림막 · 짧은 알림 · 켜짐)는 ds.tone의 그 종류 모양이다', () => {
  it('AC-17118.4: 내 일정 확인 창 뒤 가림막은 ds.tone.scrim이다(옛 bg-ink/36)', () => {
    render(<DeleteDialog occ={occOf(eventById('e8'))} busy={false} error={null} onConfirm={vi.fn()} onCancel={vi.fn()} />)
    const scrim = document.querySelector('[data-scrim="dialog"]')!
    expect(classes(scrim)).toEqual(expect.arrayContaining(ds.tone.scrim.split(' ')))
    expect(classes(scrim).some((c) => c.startsWith('bg-ink'))).toBe(false)
  })

  it('AC-17118.4: 구글 캘린더 설정의 짧은 알림은 ds.tone.toast다(옛 bg-ink text-surface)', () => {
    render(<GcalNotice notice={{ text: '저장했어요', n: 1 }} />)
    const toast = screen.getByRole('status')
    expect(toast.textContent).toBe('저장했어요')
    expect(classes(toast)).toEqual(expect.arrayContaining(ds.tone.toast.split(' ')))
    expect(classes(toast)).not.toContain('bg-ink')
    expect(classes(toast)).not.toContain('text-surface')
  })

  it.each([
    ['src/components/calendar/AddPanel.tsx', 'scrimSoft'],
    ['src/components/calendar/gcal/FixPanel.tsx', 'scrim'],
    ['src/components/calendar/CalendarScreen.tsx', 'toast'],
    ['src/components/schedule/EventDrawer.tsx', 'scrimSoft'],
    ['src/components/schedule/EventForm.tsx', 'scrim'],
    ['src/components/gcalSettings/frame/notice.tsx', 'toast'],
    ['src/components/gcalSettings/import/ImportPreview.tsx', 'on'],
  ] as const)('AC-17118.4: %s는 ds.tone.%s를 쓴다', (file, key) => {
    const source = readFileSync(join(ROOT, file), 'utf8')
    expect(source).toMatch(new RegExp(`ds\\.tone\\.${key}(?![A-Za-z])`))
  })
})
