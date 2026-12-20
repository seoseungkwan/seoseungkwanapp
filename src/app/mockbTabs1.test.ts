// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { Kpis } from '@/components/cashbook/parts/Kpis'
import { Toast as ErpToast } from '@/components/erp/list/Toast'
import { ToolRow } from '@/components/patients/ToolRow'
import { RunTiles } from '@/components/revisit/settings/push/RunTiles'
import { ds } from '@/components/ui/classes'
import { classTextsOf } from '@/components/ui/darkRules'

// 다른 탭 묶음 1 — 시안 B 틀 입히기 (ui-mockb REQ-17208, design.md §6, notes/gap.md §4 표).
// 탭 안 나눔 = 작은 탭(ds.tabs.pill), 숫자 줄 = 숫자 카드(ds.metric), 목록 = 목록 줄(ds.listLine), 넓은 표 = 칠한 머리(bg-field), 알림 띠 = 공용 Toast.
// 모든 단추 · 칸이 그대로인지는 각 폴더의 화면 시험이 본다. 여기 숫자 · 이름은 모두 지어낸 값이다
afterEach(cleanup)

const ROOT = process.cwd()
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')
const words = (text: string) => text.split(/\s+/).filter(Boolean)
const classesOf = (el: Element) => [...el.classList]
const hasAll = (el: Element, text: string) => expect(classesOf(el)).toEqual(expect.arrayContaining(words(text)))

/** 이 TASK가 맡은 열세 폴더(tasks.md TASK-8 Files) */
const FOLDERS = ['patients', 'kakao', 'sunap', 'cashbook', 'erp', 'worklog', 'mediai', 'announce', 'notices', 'revisit', 'gsheet', 'uisarang', 'revenue'] as const

/** 폴더 안 시험 밖 소스(.ts · .tsx), 저장소 기준 경로 */
function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`
    if (statSync(join(ROOT, rel)).isDirectory()) return sources(rel)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [rel] : []
  })
}

/** 화면 아래 가운데에 고정한 상자 모양인가(fixed + bottom-* + 가운데 맞춤) */
function bottomCenterBox(text: string): boolean {
  const list = words(text)
  if (!list.includes('fixed') || !list.some((word) => /^bottom-/.test(word))) return false
  const translated = list.includes('left-1/2') && list.includes('-translate-x-1/2')
  const stretched = list.includes('inset-x-0') && list.includes('mx-auto')
  return translated || stretched
}

describe('AC-17208.2: 화면마다 만든 알림 띠 상자가 없다', () => {
  it.each(FOLDERS)('AC-17208.2: src/components/%s — 아래 가운데 고정 상자 0곳', (folder) => {
    const files = sources(`src/components/${folder}`)
    expect(files.length, '빈 검사가 아니다').toBeGreaterThan(0)
    const found = files.flatMap((file) => classTextsOf(read(file), file).filter(bottomCenterBox).map((text) => `${file}: ${text}`))
    expect(found).toEqual([])
  })

  it('AC-17208.2: 훑기가 정말 잡는다 — 옛 알림 띠 글을 넣으면 걸린다', () => {
    const old = "const BOX = `fixed bottom-6 left-1/2 z-60 w-max -translate-x-1/2 rounded-float ${tone}`"
    expect(classTextsOf(old, 'old.tsx').filter(bottomCenterBox)).toHaveLength(1)
    // 옆 판(위 · 오른쪽 · 아래 0)이나 화면 가운데 창(top-1/2)은 알림 띠가 아니다
    expect(bottomCenterBox('fixed top-0 right-0 bottom-0 z-50 w-120')).toBe(false)
    expect(bottomCenterBox('fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2')).toBe(false)
  })

  /** 알림 띠를 띄우는 화면(옛 상자 · 다른 폴더 ShortNotice를 쓰던 곳) */
  const TOAST_SPOTS = [
    'src/components/cashbook/CashbookScreen.tsx',
    'src/components/erp/list/Toast.tsx',
    'src/components/erp/settings/SettingsPanel.tsx',
    'src/components/announce/AnnounceScreen.tsx',
    'src/components/announce/live/AnnounceLive.tsx',
    'src/components/sunap/SunapScreen.tsx',
  ]

  it.each(TOAST_SPOTS)('AC-17208.2: %s — 알림 띠는 공용 Toast다', (file) => {
    expect(read(file)).toMatch(/import \{[^}]*\bToast\b[^}]*\} from '@\/components\/ui\/Toast'/)
  })

  it('AC-17208.2: 이 폴더들은 다른 화면의 알림 띠 부품(ShortNotice)을 그리지 않는다', () => {
    const files = FOLDERS.flatMap((folder) => sources(`src/components/${folder}`))
    expect(files.filter((file) => /<ShortNotice\b/.test(read(file)))).toEqual([])
  })

  it('AC-17208.2: ERP 쪽지는 공용 Toast로 뜨고 글은 "무엇 · 어디"로 잇는다(erp-tab AC-11412.2 글 그대로)', () => {
    const { rerender } = render(createElement(ErpToast, { note: { ok: true, head: '복사했어요', tail: '11/2 · 치료현황 도수치료 · 15' } }))
    const toast = screen.getByRole('status')
    expect(toast.hasAttribute('data-toast')).toBe(true)
    expect(toast.textContent).toBe('복사했어요 · 11/2 · 치료현황 도수치료 · 15')
    expect(toast.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('check')
    rerender(createElement(ErpToast, { note: { ok: false, head: '복사하지 못했어요.', tail: '11/2 · 치료현황 도수치료 · 15' } }))
    expect(screen.getByRole('status').querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('info')
    rerender(createElement(ErpToast, { note: null }))
    expect(screen.queryByRole('status')).toBeNull()
  })
})

/** 탭 안 나눔이 있는 화면(지금 밑줄 탭 · 테두리 단추 줄 · 붙은 단추) */
const PILL_SPOTS = [
  'src/components/patients/ToolRow.tsx',
  'src/components/kakao/KakaoScreen.tsx',
  'src/components/cashbook/CashbookScreen.tsx',
  'src/components/erp/ErpScreen.tsx',
  'src/components/mediai/MediaiScreen.tsx',
  'src/components/notices/list/NoticesScreen.tsx',
  'src/components/notices/week/WeekScreen.tsx',
  'src/components/gsheet/SunapTab.tsx',
]

describe('AC-17208.1: 탭 안 나눔은 시안 작은 탭(알약)', () => {
  it.each(PILL_SPOTS)('AC-17208.1: %s — ds.tabs.pill 알약 · 켜짐, 옛 밑줄 탭 없음', (file) => {
    const source = read(file)
    for (const name of ['ds.tabs.pill.item', 'ds.tabs.pill.on']) expect(source, name).toContain(name)
    // 줄(아래 선)은 탭 줄이 따로 있는 화면만 — MediAi는 머리 줄 아래 화면 끝까지 잇는 선이 그 자리다
    if (!file.includes('/mediai/')) expect(source, 'ds.tabs.pill.row').toContain('ds.tabs.pill.row')
    // 옛 밑줄 탭(밑줄 after 막대 · MediAi 2px 밑줄 단추). 주간 모음 종이 머리의 border-b-2는 밝은 울타리라 본다 밖이다
    expect(source).not.toMatch(/after:h-0\.5 after:bg-accent|border-b-2 px-0\.5/)
  })

  it('AC-17208.1: 환자 도구 줄 — 이름 붙은 nav · 링크 그대로, 알약 모양이고 고른 것만 켜짐', () => {
    const items = [
      { id: 'a', label: 'F/U 명단', href: '/patients?tool=a' },
      { id: 'b', label: '예정 인원', href: '/patients?tool=b' },
    ] as const
    render(createElement(ToolRow<'a' | 'b'>, { label: '환자 도구', items, current: 'b' }))
    const nav = screen.getByRole('navigation', { name: '환자 도구' })
    hasAll(nav, ds.tabs.pill.row)
    const [off, on] = within(nav).getAllByRole('link')
    expect([off!.getAttribute('href'), on!.getAttribute('href')]).toEqual(['/patients?tool=a', '/patients?tool=b'])
    hasAll(on!, `${ds.tabs.pill.item.replace(' text-ink-2', '').replace(' hover:bg-field', '')} ${ds.tabs.pill.on}`)
    expect(on!.getAttribute('aria-current')).toBe('page')
    hasAll(off!, ds.tabs.pill.item)
    expect(classesOf(off!)).not.toContain('bg-accent-soft')
  })
})

describe('AC-17208.1: 숫자 줄은 숫자 카드', () => {
  /** 카드 하나하나가 시안 숫자 카드(ds.metric) · 마우스 빛 · 차례 등장이고, 첫 칸만 대표(featured) */
  function expectCards(cards: Element[]) {
    expect(cards.length).toBeGreaterThan(1)
    cards.forEach((card, i) => {
      hasAll(card, ds.metric.card)
      expect(card.hasAttribute('data-track'), `${i} data-track`).toBe(true)
      expect(card.hasAttribute('data-rise'), `${i} data-rise`).toBe(true)
      expect(card.hasAttribute('data-featured'), `${i} data-featured`).toBe(i === 0)
    })
    hasAll(cards[0]!, ds.metric.featured)
  }

  it('AC-17208.1: 수입지출 위 칸 넷 — 이름 · 값 · 밑 글 그대로, 떨어진 숫자 카드', () => {
    const items = [
      { name: '들어온 돈', value: '1억 5,320만', unit: '원', note: '▲ 320만원' },
      { name: '나간 돈', value: '1억 2,000만', unit: '원', note: '10월과 같아요' },
      { name: '남은 돈', value: '–', note: '급여를 적으면 보여요' },
      { name: '재료비 비율', value: '12.3', unit: '%', note: '12월 13일까지' },
    ]
    render(createElement(Kpis, { label: '11월 숫자', items }))
    const cards = [...screen.getByRole('region', { name: '11월 숫자' }).querySelectorAll('[data-kpi]')]
    expect(cards.map((card) => [...card.children].map((line) => line.textContent))).toEqual([
      ['들어온 돈', '1억 5,320만원', '▲ 320만원'],
      ['나간 돈', '1억 2,000만원', '10월과 같아요'],
      ['남은 돈', '–', '급여를 적으면 보여요'],
      ['재료비 비율', '12.3%', '12월 13일까지'],
    ])
    expectCards(cards)
  })

  it('AC-17208.1: 리비짓 넣기 네 칸 — 숫자 카드, 뺀 분은 주황 테두리', () => {
    const counts = { picked: 12, created: 3, updated: 8, same: 0, noPhone: 1, rejected: 0, duplicate: 0, tagOnly: 2 }
    const { container } = render(createElement(RunTiles, { counts }))
    const cards = [...container.firstElementChild!.children]
    expect(cards.map((card) => card.querySelector('p')?.textContent)).toEqual(['보낸 분', '넣은 분 (새로)', '고친 분', '뺀 분'])
    expectCards(cards)
    hasAll(cards[3]!, ds.edge.attention)
  })

  it('AC-17208.1: 카톡알림 보낼 카톡 요약 칸도 숫자 카드 모양이다', () => {
    const source = read('src/components/kakao/panes/WaitPane.tsx')
    for (const name of ['ds.metric.card', 'ds.metric.featured', 'data-track', 'data-rise']) expect(source, name).toContain(name)
  })
})

describe('AC-17208.1: 목록은 목록 줄, 넓은 표는 칠한 머리, 안내 상자는 생각 상자', () => {
  it('AC-17208.1: MediAi 자주 묻는 것은 목록 줄(ds.listLine)', () => {
    expect(read('src/components/mediai/AskView.tsx')).toContain('ds.listLine.row')
  })

  /** 넓은 표 머리 칸 묶음(파일 · 이름) */
  const HEADS: readonly [file: string, name: string][] = [
    ['src/components/cashbook/home/bits.tsx', 'TH'],
    ['src/components/cashbook/care/bits.ts', 'TH'],
    ['src/components/cashbook/care/bits.ts', 'TH_NUM'],
    ['src/components/cashbook/book/BookTable.tsx', 'HEAD'],
    ['src/components/cashbook/fixed/FixedView.tsx', 'HEAD'],
    ['src/components/erp/uis/UisListPanel.tsx', 'TH'],
    ['src/components/revisit/settings/tags/RevisitTags.tsx', 'TH'],
    ['src/components/patients/rows/LapsedRows.tsx', 'TH_NUM'],
  ]

  it.each(HEADS)('AC-17208.1: %s %s — 머리 칸은 field 바탕을 칠하고 ink-2 글자다(ds.table.th와 같다)', (file, name) => {
    const found = new RegExp(`const ${name} = ['\`]([^'\`]+)['\`]`).exec(read(file))
    expect(found, `${name} 찾기`).not.toBeNull()
    expect(words(found![1]!)).toEqual(expect.arrayContaining(['bg-field', 'text-ink-2']))
    expect(words(found![1]!)).not.toContain('text-muted')
  })

  it('AC-17208.1: ERP 파란 안내 상자는 생각 상자(ds.insight)', () => {
    expect(read('src/components/erp/list/parts.tsx')).toContain('ds.insight')
  })
})

describe('AC-17208.1: 머리말은 글 그대로 큰 머리말(§1 --text-headline)', () => {
  const HEROES = [
    'src/components/patients/PatientsEntry.tsx',
    'src/components/cashbook/CashbookScreen.tsx',
    'src/components/erp/ErpScreen.tsx',
    'src/components/announce/AnnounceScreen.tsx',
    'src/components/notices/list/NoticesScreen.tsx',
    'src/components/notices/week/WeekScreen.tsx',
  ]
  it.each(HEROES)('AC-17208.1: %s — PageHeadline size="hero"', (file) => {
    const heads = read(file).match(/<PageHeadline\b[^>]*>/g) ?? []
    expect(heads).toHaveLength(1)
    expect(heads[0]).toContain('size="hero"')
  })
})
