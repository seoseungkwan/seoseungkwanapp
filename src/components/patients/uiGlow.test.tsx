// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ShortNotice as ContactsNotice } from '@/components/contacts/parts/ShortNotice'
import { ShortNotice as LibraryNotice } from '@/components/library/ShortNotice'
import { ANNOUNCE_TAB, LIBRARY_TAB, MENU, type MenuPath } from '@/components/shell/menu'
import { ds } from '@/components/ui/classes'
import { classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { PAPER_PARTS } from '@/components/ui/paperRoots'
import { eachDay, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { DayExpect, PlanCounts } from '@/types/patients'
import { NEXT_SHADES, NextDays, shadeOf } from './NextDays'

// ui-glow TASK-13(다른 탭 묶음 1): 머리말(AC-17117.1 · AC-17117.2) · 어두운 데서 뒤집히는 색 0건(AC-17118.2) · 갈음 모양(AC-17118.4) ·
// 환자 예정 칸 인라인 섞은 색 → 단계 class(AC-17118.3). 수 · 이름은 모두 지어낸 값이다

const ROOT = process.cwd()
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')

/** 이 TASK가 맡은 열네 폴더(tasks.md TASK-13 Files) */
const FOLDERS = ['patients', 'inventory', 'contacts', 'forms', 'library', 'notices', 'announce', 'sunap', 'worklog', 'gsheet', 'revisit', 'kakao', 'uisarang', 'autoUpload']

/** 폴더 안 시험 밖 소스(.ts · .tsx), 저장소 기준 경로 */
function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`
    if (statSync(join(ROOT, rel)).isDirectory()) return sources(rel)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [rel] : []
  })
}

const tabName = (path: MenuPath) => [...MENU, LIBRARY_TAB, ANNOUNCE_TAB].find((item) => item.path === path)!.label

/** design.md §9 '머리말 바꾸는 화면' 묶음 1: 파일 · 그 탭 · 지금 머리 글 */
const HEADLINES: readonly { file: string; tab: MenuPath; title: string }[] = [
  { file: 'src/components/patients/PatientsEntry.tsx', tab: '/patients', title: '환자' },
  { file: 'src/components/inventory/InventoryScreen.tsx', tab: '/inventory', title: '재고' },
  { file: 'src/components/contacts/parts/ContactsHeader.tsx', tab: '/contacts', title: '주소록' },
  { file: 'src/components/contacts/import/ImportPreview.tsx', tab: '/contacts', title: '엑셀 미리 보기' },
  { file: 'src/components/forms/FormsScreen.tsx', tab: '/forms', title: '서식' },
  { file: 'src/components/library/LibraryScreen.tsx', tab: '/library', title: '자료실' },
  { file: 'src/components/notices/list/NoticesScreen.tsx', tab: '/notices', title: '고시·공지' },
  { file: 'src/components/notices/week/WeekScreen.tsx', tab: '/notices', title: '고시·공지' },
  { file: 'src/components/announce/AnnounceScreen.tsx', tab: '/announce', title: '공지사항' },
]

type Jsx = ts.JsxElement | ts.JsxSelfClosingElement
const openingOf = (node: Jsx) => (ts.isJsxElement(node) ? node.openingElement : node)

/** 소스 안 JSX 요소(태그 이름 · 속성 · 안 글) */
function jsxOf(file: string) {
  const tree = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: { tag: string; attrs: Map<string, string | true>; text: string }[] = []
  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const open = openingOf(node)
      const attrs = new Map<string, string | true>()
      for (const attr of open.attributes.properties) {
        if (!ts.isJsxAttribute(attr)) continue
        const value = attr.initializer
        attrs.set(attr.name.getText(tree), value && ts.isStringLiteral(value) ? value.text : value ? value.getText(tree) : true)
      }
      const text = ts.isJsxElement(node) ? node.children.map((child) => (ts.isJsxText(child) ? child.text : child.getText(tree))).join('').trim() : ''
      found.push({ tag: open.tagName.getText(tree), attrs, text })
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return found
}

// ui-mockb(design.md §1 · §6, AC-17208.1): 다른 탭 묶음 1 화면(환자 · 고시·공지 · 공지사항)의 머리말은 큰 머리말(hero = --text-headline)로 바뀌었다.
// 재고 · 주소록 · 서식 · 자료실은 다른 탭 묶음 2(TASK-9)가 정한다 — 여기서는 크기를 묻지 않는다
const MOCKB_TABS1 = ['src/components/patients/', 'src/components/notices/', 'src/components/announce/']

describe('AC-17117.1: 묶음 1 화면 머리말은 PageHeadline · 글 그대로 · eyebrow는 탭 이름', () => {
  it.each(HEADLINES)('AC-17117.1 · AC-17208.1: $file — 맨 h1 없이 PageHeadline 하나, 머리 글 "$title" 그대로, eyebrow는 탭 이름, 다른 탭 묶음 1은 hero 크기', ({ file, tab, title }) => {
    const elements = jsxOf(file)
    expect(elements.filter((one) => one.tag === 'h1'), '맨 h1이 남았다').toEqual([])
    const heads = elements.filter((one) => one.tag === 'PageHeadline')
    expect(heads).toHaveLength(1)
    const [head] = heads
    expect(head!.text).toBe(title)
    expect(head!.attrs.get('eyebrow')).toBe(tabName(tab))
    // 다른 탭 묶음 1은 시안 B 큰 머리말(hero), 나머지는 page(기본) 또는 그 묶음이 고른 크기
    if (MOCKB_TABS1.some((dir) => file.startsWith(dir))) expect(head!.attrs.get('size')).toBe('hero')
    else expect([undefined, 'page', 'hero']).toContain(head!.attrs.get('size'))
    expect(read(file)).toMatch(/import \{[^}]*\bPageHeadline\b[^}]*\} from '@\/components\/ui\/PageHeadline'/)
  })

  it('AC-17117.1: 머리 글이 탭 이름과 다른 화면은 엑셀 미리 보기 하나뿐이다(그 화면만 eyebrow "주소록"이 보인다)', () => {
    expect(HEADLINES.filter(({ tab, title }) => tabName(tab) !== title).map(({ title, tab }) => [title, tabName(tab)])).toEqual([['엑셀 미리 보기', '주소록']])
  })
})

describe('AC-17117.2: 보이는 h1이 없는 화면 · 글 내용 제목은 머리말을 만들거나 바꾸지 않는다', () => {
  const NO_HEADLINE = [
    ...sources('src/components/worklog'),
    ...sources('src/components/sunap'),
    ...sources('src/components/gsheet'),
    ...sources('src/components/kakao'),
    ...sources('src/components/revisit'),
    'src/components/announce/Article.tsx',
    'src/components/notices/detail/NoticeDetail.tsx',
  ]

  it('AC-17117.2: 업무일지 · 수납일지 · 시트 수납일지 · 카톡알림 · 리비짓 · 공지 글 · 고시 글은 PageHeadline을 쓰지 않는다', () => {
    expect(NO_HEADLINE.length).toBeGreaterThan(20)
    expect(NO_HEADLINE.filter((file) => read(file).includes('PageHeadline'))).toEqual([])
  })

  it('AC-17117.2: 수납일지 · 시트 수납일지의 숨은 h1과 글 제목 h1은 글자 · class 그대로다', () => {
    expect(read('src/components/sunap/SunapScreen.tsx')).toContain('<h1 className="sr-only">수납일지</h1>')
    expect(read('src/components/gsheet/SunapTab.tsx')).toContain('<h1 className="sr-only">{TITLE}</h1>')
    expect(read('src/components/announce/Article.tsx')).toContain('<h1 className="text-title font-semibold wrap-anywhere text-ink">{item.title}</h1>')
    expect(read('src/components/notices/detail/NoticeDetail.tsx')).toContain('<h1 className="whitespace-pre-wrap break-words text-title font-semibold text-ink">{notice.title}</h1>')
    expect(read('src/components/kakao/KakaoScreen.tsx')).toContain("const TITLE: Record<Heading, string> = { h1: 'text-title font-semibold text-ink', h2: 'text-subtitle font-semibold text-ink' }")
  })
})

describe('AC-17118.2: 열네 폴더 뒤집힘 규칙 0건(data-paper 아래 · PAPER_PARTS 빼고)', () => {
  it.each(FOLDERS)('AC-17118.2: src/components/%s', (folder) => {
    const files = sources(`src/components/${folder}`)
    expect(files.length, '빈 검사가 아니다').toBeGreaterThan(0)
    const breaks = files.flatMap((file) => classTextsOf(read(file), file, PAPER_PARTS).flatMap((text) => darkBreaks(text).map((why) => `${file}: ${why}`)))
    expect(breaks).toEqual([])
  })

  it('AC-17118.2: 훑기가 울타리 밖 글을 정말 본다 — 옛 class를 넣으면 잡힌다', () => {
    const file = 'src/components/library/ShortNotice.tsx'
    // ui-mockb: 알림이 공용 Toast로 옮겨 가 갈아 끼울 글이 없어졌다 — 옛 class 줄을 파일 끝에 더해 본다
    const old = `${read(file)}\nexport const OldNotice = () => <div className="bg-ink text-surface shadow-float" />\n`
    expect(classTextsOf(read(file), file, PAPER_PARTS).flatMap(darkBreaks)).toEqual([])
    expect(classTextsOf(old, file, PAPER_PARTS).flatMap(darkBreaks).length).toBeGreaterThan(0)
  })
})

/** 옛 bg-ink 자리마다 쓸 ds.tone 모양(design.md '어두운 갈음 표') */
const TONE_SPOTS: readonly [file: string, tone: keyof typeof ds.tone][] = [
  ['src/components/patients/PlanCalendar.tsx', 'badge'],
  ['src/components/patients/rows/KakaoSendConfirm.tsx', 'scrim'],
  ['src/components/inventory/BitCodePicker.tsx', 'scrimSoft'],
  ['src/components/inventory/ItemForm.tsx', 'scrimSoft'],
  ['src/components/inventory/PhotoDialog.tsx', 'scrim'],
  ['src/components/contacts/import/FileProblemDialog.tsx', 'scrim'],
  ['src/components/contacts/parts/CompanyPanel.tsx', 'scrimSoft'],
  ['src/components/contacts/parts/DeleteDialog.tsx', 'scrim'],
  ['src/components/contacts/parts/ShortNotice.tsx', 'toast'],
  ['src/components/library/DeleteDialog.tsx', 'scrim'],
  ['src/components/library/ShortNotice.tsx', 'toast'],
  ['src/components/library/UploadDialog.tsx', 'scrim'],
  ['src/components/announce/DeleteDialog.tsx', 'scrim'],
  ['src/components/announce/live/AnnouncePopup.tsx', 'scrim'],
  ['src/components/announce/WriteDialog.tsx', 'scrim'],
  // sunap/rows/Pop.tsx는 장부 울타리 안 부품(PAPER_PARTS, TASK-15)이라 옛 bg-ink/20 그대로다(app/uiGlowSweep.test.ts)
  ['src/components/sunap/SunapSettings.tsx', 'scrimSoft'],
  ['src/components/gsheet/settings/parts.tsx', 'scrimSoft'],
  ['src/components/gsheet/view/OverwriteDialog.tsx', 'scrimSoft'],
]

describe('AC-17118.4: 옛 bg-ink 자리는 ds.tone의 그 종류 모양', () => {
  it.each(TONE_SPOTS)('AC-17118.4: %s → ds.tone.%s', (file, tone) => {
    const source = read(file)
    if (file.includes('/rows/')) {
      // 환자 줄 화면 폴더는 import를 더하지 않는다 — 같은 class 글을 그대로 적는다
      const words = ds.tone[tone].split(' ')
      expect(classTextsOf(source, file).some((text) => words.every((word) => text.split(' ').includes(word)))).toBe(true)
    } else {
      expect(source).toContain(`ds.tone.${tone}`)
    }
  })

  it.each([
    ['주소록', ContactsNotice],
    ['자료실', LibraryNotice],
  ] as const)('AC-17118.4: %s 짧은 알림은 떠 있는 작은 칸(ds.tone.toast)이고 글 · 자리 그대로다', (_name, Notice) => {
    render(<Notice notice={{ text: '저장했어요.', n: 1 }} />)
    const box = screen.getByRole('status')
    expect(box.textContent).toBe('저장했어요.')
    expect([...box.classList]).toEqual(expect.arrayContaining([...ds.tone.toast.split(' '), 'fixed', 'bottom-6', 'left-1/2', 'z-60', 'rounded-float']))
    expect(darkBreaks(box.className)).toEqual([])
  })
})

// 다음 날짜 요일 칸(fu-weekday): 9 ~ 11월 월 ~ 토에 날마다 10분 진료, 5분이 받음 — 같은 요일 3 · 다음 진료 요일 2, 6일 안 2 · 1주 뒤 3
const TODAY = '2026-12-14'
const NEXT = (w: number) => {
  const to = [0, 0, 0, 0, 0, 0, 0]
  to[w] = 3
  to[(w + 1) % 6] = 2
  return { seen: 10, got: 5, to, gap: [2, 3, 0, 0, 0, 0] }
}
const day = (ymd: string, over: Partial<DayExpect> = {}): DayExpect => ({ day: ymd, visit: 0, inject: 0, therapy: 0, due: 0, came: 0, missed: 0, late: 0, ...over })
const fullMonth = (month: string) =>
  eachDay(monthRange(month))
    .filter((one) => weekdayOf(one) !== 7)
    .map((one) => day(one, { next: NEXT(weekdayOf(one) - 1) }))
const AUTUMN: PlanCounts['months'] = new Map([
  ['2026-09', fullMonth('2026-09')],
  ['2026-10', fullMonth('2026-10')],
  ['2026-11', fullMonth('2026-11')],
  ['2026-12', [day(TODAY, { visit: 5, came: 3 })]],
])

afterEach(cleanup)

describe('AC-17118.3: 환자 예정 칸(NextDays) 섞은 색 → 단계 class bg-accent/10 · 15 · 20 · 30', () => {
  it('AC-17118.3: 소스에 인라인 style · color-mix가 없다', () => {
    const source = read('src/components/patients/NextDays.tsx')
    expect(source).not.toMatch(/color-mix\(|rgba?\(|#[0-9a-f]{3,8}\b/i)
    expect(source).not.toMatch(/\bstyle=/)
    expect(NEXT_SHADES).toEqual(['bg-accent/10', 'bg-accent/15', 'bg-accent/20', 'bg-accent/30'])
  })

  it.each([
    ['4%', null],
    ['0%', null],
    ['5%', 'bg-accent/10'],
    ['19%', 'bg-accent/10'],
    ['20%', 'bg-accent/15'],
    ['29%', 'bg-accent/15'],
    ['30%', 'bg-accent/20'],
    ['44%', 'bg-accent/20'],
    ['45%', 'bg-accent/30'],
    ['100%', 'bg-accent/30'],
    ['10명', null],
    ['5명 · 50%', null],
  ] as const)('AC-17118.3: %s 칸 바탕은 %s(5% 아래 · % 아닌 칸은 바탕 없음, 클수록 진함)', (text, want) => {
    expect(shadeOf(text)).toBe(want)
  })

  it('AC-17118.3: 그린 표 셋은 칸 · 글 · 숫자가 그대로이고 % 칸에만 단계 바탕이 붙으며 style 속성은 없다', () => {
    render(<NextDays months={AUTUMN} today={TODAY} span="3" onSpan={vi.fn()} reading={null} error={null} retry={vi.fn()} />)
    const rows = (name: string) => within(screen.getByRole('table', { name })).getAllByRole('row')
    const texts = (name: string) => rows(name).map((row) => [...row.children].map((cell) => cell.textContent))
    expect(texts('진료 본 요일마다 다음 날짜 요일')[1]).toEqual(['월요일', '10명', '5명 · 50%', '60%', '40%', '0%', '0%', '0%', '0%'])
    expect(texts('요일마다 잡힌 분은 언제 진료 본 분인가')[1]).toEqual(['월요일', '5명', '60%', '0%', '0%', '0%', '0%', '40%'])
    expect(texts('진료 본 요일마다 며칠 뒤로 잡았나')[1]).toEqual(['월요일', '40%', '60%', '0%', '0%', '0%', '0%'])
    const cells = [...document.querySelectorAll('td')]
    expect(cells.length).toBeGreaterThan(40)
    for (const cell of cells) expect(cell.hasAttribute('style'), cell.textContent ?? '').toBe(false)
    const first = rows('진료 본 요일마다 다음 날짜 요일')[1]!.querySelectorAll('td')
    // 진료 본 분 · 받은 분 칸은 바탕이 없고, 60% · 40%는 /30 · /20, 0%는 없다
    const shades = [...first].map((cell) => NEXT_SHADES.filter((shade) => cell.classList.contains(shade)))
    expect(shades).toEqual([[], [], ['bg-accent/30'], ['bg-accent/20'], [], [], [], []])
  })
})
