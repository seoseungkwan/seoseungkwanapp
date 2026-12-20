// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { PAPER_PARTS } from '@/components/ui/paperRoots'
import { errorInfo } from '@/lib/errors'
import { changeBandText, humanBandText } from '@/lib/notices/ruleView'
import { loadInventory } from '@/lib/storage/inventory'
import { listNotices, ruleAlerts, sourceStates, unreadCount } from '@/lib/storage/notices'
import { ruleChangeAlerts } from '@/lib/storage/ruleChanges'
import type { RuleAlert as RuleAlertRow } from '@/types/notices'
import type { DayPayload } from '@/types/payload'
import type { RuleChangeAlert } from '@/types/ruleAuto'
import { BitDashboard } from './live/BitDashboard'
import { readBitDays, type ReadResult } from './live/readBitDays'
import { StatusHeader } from './live/ReadStatus'
import { RuleAlert } from './notices/RuleAlert'

// 대시보드 머리말 · Q 띠 · 등장 (ui-glow REQ-17112 · AC-17118.2 · AC-17118.4, design.md §9 대시보드 · §10 새 글, 시안 docs/mockups/ui-glow/b ?p=1 dashboard()).
// 머리말 숫자는 그날 첫 숫자 칸('오늘 환자 수' · '환자 수')과 같은 값이고 새 셈은 없다. 숫자가 없으면 머리말 글은 지금 그대로다.
// 읽기 · 저장소는 모두 가짜이고 숫자 · 글 번호 · 제목은 지어낸 값이다(환자 자료 없음). 진짜 Supabase · 서버 · 비트에 붙지 않는다
vi.mock('./live/readBitDays', async (importOriginal) => {
  const real = await importOriginal<typeof import('./live/readBitDays')>()
  return { ...real, readBitDays: vi.fn() }
})
vi.mock('./live/saveBitDays', () => ({ saveBitDays: vi.fn(async () => undefined) }))
vi.mock('@/workers/statsClient', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/workers/statsClient')>()
  return { ...real, createStatsWorker: vi.fn() }
})
vi.mock('@/lib/storage/notices', () => ({
  NOTICES_CHANGED: 'notices:changed',
  ruleAlerts: vi.fn(),
  unreadCount: vi.fn(),
  listNotices: vi.fn(),
  sourceStates: vi.fn(),
}))
vi.mock('@/lib/storage/ruleChanges', () => ({ ruleChangeAlerts: vi.fn() }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn() }))
vi.mock('@/components/clinic/useClinicProfile', () => ({
  useClinicProfile: () => ({
    state: 'ready',
    profile: { displayName: null, phone: null, address: null, honorific: '원장님', hours: [], closedDates: [], staff: [], logoPath: null, emr: 'bit' },
    saved: true,
    signupName: '',
    signupPhone: null,
    name: '',
    logoDataUrl: null,
    reload: () => undefined,
  }),
}))

const TODAY = '2026-11-02' // 월요일
const never = <T,>() => new Promise<T>(() => {})
const day = (ymd: string, newPatients: number, returning: number, partial = false): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial,
  totals: { patients: newPatients + returning, newPatients, returning, unknown: 0 },
  rx: [],
  groups: [],
  revisit: { cohort: newPatients, within7: 0, within14: 0 },
})
// 오늘(덜 끝남) 64명 · 10월 26일(끝남) 67명
const DAYS = [day(TODAY, 9, 55, true), day('2026-10-26', 7, 60)]

type Read = { resolve(result: ReadResult): void }
const reads: Read[] = []
const answer = (result: ReadResult) =>
  act(async () => {
    reads[reads.length - 1]!.resolve(result)
  })
const AI_EMPTY = { report: null, stale: false, usage: { calls: 0, tokens: 0, costMicroUsd: 0 } }
const onBitPc = () => vi.stubGlobal('chrome', { runtime: { connect: vi.fn() } })
const drawBoard = () => render(<BitDashboard today={TODAY} initial={{ kind: 'none' }} />)

// 읽기 프로그램이 읽는 글: 꾸밈(aria-hidden, 세는 숫자의 보이는 쪽 등)을 뺀 글자
const spoken = (el: Element) => {
  const copy = el.cloneNode(true) as Element
  for (const hidden of Array.from(copy.querySelectorAll('[aria-hidden="true"]'))) hidden.remove()
  return copy.textContent ?? ''
}
const classesOf = (el: Element | null) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const hasAll = (el: Element | null, classes: string) => expect(classesOf(el)).toEqual(expect.arrayContaining(classes.split(/\s+/)))
const headline = () => screen.getByRole('heading', { level: 1 })
const headRoot = () => headline().closest('[data-rise="0"]') as HTMLElement
const pickDay = (value: string) => fireEvent.change(within(screen.getByRole('group', { name: '날짜 고르기' })).getByLabelText('날짜 고르기'), { target: { value } })
// 첫 숫자 칸의 읽기 프로그램 글(시안 B 숫자 카드, ui-mockb AC-17204.2: 이름 · 값 · 아래 글)
const firstCell = () => {
  const row = screen.getByRole('region', { name: /하루 분석$/ }).querySelector(':scope > div.grid')!
  return spoken(row.children[0]!)
}
const header = (props: Partial<Parameters<typeof StatusHeader>[0]> = {}) =>
  render(<StatusHeader readAt={null} savedAt={null} reading={false} failed={false} onReread={() => {}} bitReadable={false} savedRefresh={null} {...props} />)

beforeEach(() => {
  reads.length = 0
  vi.mocked(readBitDays).mockReset()
  vi.mocked(readBitDays).mockImplementation(
    () =>
      new Promise<ReadResult>((resolve) => {
        reads.push({ resolve })
      }),
  )
  vi.mocked(loadInventory).mockReset()
  vi.mocked(loadInventory).mockResolvedValue({ categories: [], items: [] })
  vi.mocked(ruleAlerts).mockReset()
  vi.mocked(ruleAlerts).mockImplementation(never)
  vi.mocked(ruleChangeAlerts).mockReset()
  vi.mocked(ruleChangeAlerts).mockImplementation(never)
  vi.mocked(unreadCount).mockReset()
  vi.mocked(unreadCount).mockImplementation(never)
  vi.mocked(listNotices).mockReset()
  vi.mocked(listNotices).mockImplementation(never)
  vi.mocked(sourceStates).mockReset()
  vi.mocked(sourceStates).mockImplementation(never)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-02T06:42:00Z')) // 한국 오후 3시 42분
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(AI_EMPTY), { status: 200, headers: { 'Content-Type': 'application/json' } })))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('대시보드 머리말 (AC-17112.1)', () => {
  it('AC-17112.1: 그날 숫자를 주면 PageHeadline hero — eyebrow "대시보드", 머리말 "오늘 환자는 N명이에요."이고 "N명"은 Accent + CountUp(천 단위 쉼표)이다', () => {
    header({ patients: { when: '오늘', count: 1284 } })
    const h1 = headline()
    expect(spoken(h1)).toBe('오늘 환자는 1,284명이에요.')
    expect(screen.getByRole('heading', { level: 1, name: '오늘 환자는 1,284명이에요.' })).toBe(h1)
    hasAll(h1, 'text-headline font-semibold text-ink')
    expect(classesOf(h1)).not.toContain('text-headline-page')
    // eyebrow "대시보드"는 h1 위 줄(강조색)이다
    const eyebrow = within(headRoot()).getByText('대시보드', { selector: 'p' })
    hasAll(eyebrow, 'text-body font-semibold text-accent')
    expect(eyebrow.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // "1,284명"은 Accent 한 칸: 보이는 세는 숫자(aria-hidden) + 읽기 프로그램용 마지막 값(sr-only) + "명"
    const accent = h1.querySelector('span.text-accent')!
    hasAll(accent, 'text-accent whitespace-nowrap tabular-nums')
    expect(spoken(accent)).toBe('1,284명')
    expect(accent.querySelector('[aria-hidden="true"]')?.textContent).toBe('1,284')
    expect(accent.querySelector('.sr-only')?.textContent).toBe('1,284')
  })

  it('AC-17112.1: 지난 날이면 머리말은 "M월 D일 환자는 N명이에요."다', () => {
    header({ patients: { when: '10월 26일', count: 67 } })
    expect(spoken(headline())).toBe('10월 26일 환자는 67명이에요.')
  })

  it('AC-17112.1: 대시보드에서 N은 그날 첫 숫자 칸("오늘 환자 수" · "환자 수")과 같은 값이고, 날짜를 바꾸면 그날 숫자 · "M월 D일"로 바뀐다. 원장님 보고 문장은 h1이 아닌 한 단락이다', async () => {
    onBitPc()
    drawBoard()
    await answer({ kind: 'days', days: [...DAYS] })
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(spoken(headline())).toBe('오늘 환자는 64명이에요.')
    expect(firstCell()).toBe('오늘 환자 수64명')
    const report = screen.getByText(/^오늘 지금까지 환자 64명이 왔습니다\./)
    expect(report.closest('h1')).toBeNull()

    pickDay('2026-10-26')
    expect(spoken(headline())).toBe('10월 26일 환자는 67명이에요.')
    expect(firstCell()).toBe('환자 수67명')
    expect(screen.getByText(/^10월 26일 환자 67명이 왔습니다\./).closest('h1')).toBeNull()
  })
})

describe('대시보드 머리말 오른쪽 도구 (AC-17112.2)', () => {
  it('AC-17112.2: 상태 칩 · 서버 저장 시각 · [저장된 숫자 새로고침] · [비트에서 다시 읽기]가 머리말 오른쪽(aside)에 그대로 있고, 누르면 지금과 같은 일을 한다', () => {
    const onRefresh = vi.fn()
    const onReread = vi.fn()
    header({ patients: { when: '오늘', count: 5 }, savedAt: '2026-11-02T03:05:00.000+00:00', bitReadable: true, onReread, savedRefresh: { refreshing: false, failed: false, onRefresh } })
    const root = headRoot()
    const h1 = headline()
    const aside = root.lastElementChild as HTMLElement
    expect(aside.contains(h1)).toBe(false)
    hasAll(within(aside).getByText('서버에 저장된 숫자'), ds.chip.neutral)
    expect(within(aside).getByText('서버에 마지막으로 저장된 시각 11월 2일 오후 12:05 · 날짜마다 저장된 때가 달라요')).toBeTruthy()
    fireEvent.click(within(aside).getByRole('button', { name: '저장된 숫자 새로고침' }))
    expect(onRefresh).toHaveBeenCalledTimes(1)
    fireEvent.click(within(aside).getByRole('button', { name: '비트에서 다시 읽기' }))
    expect(onReread).toHaveBeenCalledTimes(1)
    // 시안 B 다시 읽기 단추(ui-mockb AC-17204.3): 둘째 단추 36px + 다시 읽기 그림
    hasAll(within(aside).getByRole('button', { name: '비트에서 다시 읽기' }), ds.button.secondary)
  })

  it('AC-17112.2: 비트를 읽을 수 없는 브라우저는 [비트 PC 연결 안내](/claim/setup?next=dashboard)가 aside에 있고, 비트에서 읽었으면 칩 · 읽은 시각이 aside에 있다', () => {
    header({ patients: { when: '오늘', count: 5 } })
    const guide = within(headRoot().lastElementChild as HTMLElement).getByRole('link', { name: '비트 PC 연결 안내' })
    expect(guide.getAttribute('href')).toBe('/claim/setup?next=dashboard')
    cleanup()

    header({ patients: { when: '오늘', count: 5 }, readAt: new Date('2026-11-02T06:42:00Z').getTime(), bitReadable: true })
    const aside = headRoot().lastElementChild as HTMLElement
    hasAll(within(aside).getByText('비트에서 읽은 숫자'), ds.chip.positive)
    expect(within(aside).getByText('비트에서 읽은 시각 오늘 오후 3:42')).toBeTruthy()
    expect(within(aside).getByRole('button', { name: '비트에서 다시 읽기' })).toBeTruthy()
  })
})

describe('그날 숫자가 없으면 머리말 글 그대로 (AC-17112.3)', () => {
  it('AC-17112.3: 숫자를 주지 않으면 머리말은 "대시보드"이고 같은 글의 eyebrow 줄은 그리지 않는다', () => {
    header()
    expect(spoken(headline())).toBe('대시보드')
    expect(within(headRoot()).queryByText('대시보드', { selector: 'p' })).toBeNull()
  })

  it('AC-17112.3: 읽는 중 · 실패 · 연결 전은 지금 글 그대로이고, 숫자가 있어도 고른 날 줄이 없으면(자료 없음) "대시보드"다', async () => {
    onBitPc()
    drawBoard()
    expect(spoken(headline())).toBe('비트에서 오늘 숫자를 읽고 있어요')
    expect(screen.queryByText('대시보드', { selector: 'p' })).toBeNull()
    await answer({ kind: 'failed', code: 'E-BIT-READ-FAILED' })
    expect(spoken(headline())).toBe(errorInfo('E-BIT-READ-FAILED').what)
    cleanup()

    drawBoard()
    await answer({ kind: 'not-ready' })
    expect(spoken(headline())).toBe('비트 PC를 연결하면 오늘 숫자가 여기에 채워져요')
    cleanup()

    drawBoard()
    await answer({ kind: 'days', days: [day('2026-10-26', 7, 60)] })
    expect(spoken(headline())).toBe('대시보드')
    expect(firstCell()).toBe('오늘 환자 수–자료 없음')
  })
})

describe('점검 규칙 띠 → Q 띠 (AC-17112.4)', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const GOSI: RuleAlertRow = { id: id(218), noticeNo: '2026-218', title: '「요양급여의 적용기준 및 방법에 관한 세부사항」 일부개정', ruleCount: 2 }
  const OTHER: RuleAlertRow = { id: id(219), noticeNo: '2026-219', title: '「건강보험 행위 급여 목록표」 일부개정', ruleCount: 1 }
  const CHANGED: RuleChangeAlert = { id: id(251), noticeNo: '2026-251', title: '체외충격파 치료 인정기준 일부개정', changeCount: 2 }
  const QUESTION = '어떤 점검 규칙이 바뀌었나요?'

  it('AC-17112.4: 사람이 봐야 할 알림은 QBand — 질문 "어떤 점검 규칙이 바뀌었나요?", 칩 "직접 확인 필요"(ds.chip.warning + 경고 아이콘), 본문 humanBandText 그대로, [글 보기] 주소 그대로, role="status"다', async () => {
    vi.mocked(ruleAlerts).mockResolvedValue([GOSI])
    render(<RuleAlert />)
    await act(async () => {})
    const band = screen.getByText(QUESTION).closest('[data-qband]') as HTMLElement
    expect(band).not.toBeNull()
    expect(band.getAttribute('role')).toBe('status')
    expect(screen.getByText(QUESTION).tagName).toBe('STRONG')
    const chip = within(band).getByText('직접 확인 필요')
    hasAll(chip, ds.chip.warning)
    expect(chip.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    expect(within(band).getByText(humanBandText([GOSI]))).toBeTruthy()
    const link = within(band).getByRole('link', { name: '글 보기' })
    expect(link.getAttribute('href')).toBe(`/notices?id=${GOSI.id}`)
    // 읽기 프로그램은 질문 → 칩 → 본문 → 동작 차례로 읽는다("Q"는 꾸밈)
    expect(spoken(band)).toBe(`${QUESTION}직접 확인 필요${humanBandText([GOSI])}글 보기`)
    // 옛 굵은 글은 빠졌다(design.md §10 새 글)
    expect(screen.queryByText('점검 규칙 확인 필요')).toBeNull()
  })

  it('AC-17112.4: 둘 이상이면 [글 보기]는 지금처럼 목록(/notices)이다', async () => {
    vi.mocked(ruleAlerts).mockResolvedValue([GOSI, OTHER])
    render(<RuleAlert />)
    await act(async () => {})
    const band = screen.getByText(QUESTION).closest('[data-qband]') as HTMLElement
    expect(within(band).getByRole('link', { name: '글 보기' }).getAttribute('href')).toBe('/notices')
    expect(within(band).getByText(humanBandText([GOSI, OTHER]))).toBeTruthy()
  })

  it('AC-17112.4: 파랑 "점검 규칙이 바뀌었어요" 띠는 지금 글 · 링크 그대로이고 Q 띠가 아니다', async () => {
    vi.mocked(ruleChangeAlerts).mockResolvedValue([CHANGED])
    render(<RuleAlert />)
    await act(async () => {})
    const band = screen.getByText('점검 규칙이 바뀌었어요').closest('[role="status"]') as HTMLElement
    expect(band.textContent).toBe(`점검 규칙이 바뀌었어요 · ${changeBandText([CHANGED])}바뀐 내용 보기`)
    expect(band.hasAttribute('data-qband')).toBe(false)
    expect(within(band).getByRole('link', { name: '바뀐 내용 보기' }).getAttribute('href')).toBe(`/notices?id=${CHANGED.id}`)
    for (const cls of classesOf(band)) expect(darkBreaks(cls), cls).toEqual([])
  })
})

describe('큰 칸 등장 차례 (AC-17112.5 → ui-mockb AC-17204.5)', () => {
  // ui-mockb(AC-17204.5): 차례 번호(data-rise "1"~"5") 대신 시안 B 지연(--rise-delay)이다. 머리말은 그대로 data-rise="0"
  const delayOf = (el: Element) => (el as HTMLElement).style.getPropertyValue('--rise-delay')
  it('AC-17112.5·AC-17204.5: 숫자 화면은 머리말(data-rise="0") 다음 큰 칸들이 떠오르는 표시(data-rise)와 시안 B 지연을 갖는다 — 일별 현황 · 기간별 흐름 · 고시·공지 · AI 요약 · 지금 바로 · 기능 목차', async () => {
    vi.mocked(unreadCount).mockResolvedValue(0)
    vi.mocked(listNotices).mockResolvedValue({ total: 0, unread: 0, rows: [] })
    vi.mocked(sourceStates).mockResolvedValue([])
    onBitPc()
    const { container } = drawBoard()
    await answer({ kind: 'days', days: [...DAYS] })
    await act(async () => {})
    const risers = Array.from(container.querySelectorAll('[data-rise]'))
    expect(risers[0]!.getAttribute('data-rise')).toBe('0')
    expect(risers[0]!.contains(headline())).toBe(true)
    const riserOf = (el: Element) => risers.find((one) => one === el || one.contains(el)) ?? null
    const expectDelay = (el: Element, ms: number) => {
      const riser = el.hasAttribute('data-rise') ? el : riserOf(el)
      expect(riser, String(ms)).not.toBeNull()
      expect(delayOf(riser!)).toBe(`${ms}ms`)
    }
    expectDelay(screen.getByRole('region', { name: '오늘 하루 분석' }), 35)
    expectDelay(screen.getByRole('region', { name: '기간별 흐름' }), 640)
    expectDelay(screen.getByRole('region', { name: '고시·공지' }), 790)
    expectDelay(screen.getByRole('region', { name: /AI 경영 리포트/ }), 840)
    expectDelay(screen.getByRole('heading', { level: 2, name: '지금 바로 쓸 수 있어요' }), 1040)
    expectDelay(screen.getByRole('region', { name: '기능 목차' }), 1090)
  })
})

describe('대시보드 폴더 뒤집힘 규칙 (AC-17118.2 · AC-17118.4)', () => {
  const ROOT = process.cwd()
  const DIR = 'src/components/dashboard'
  const files = () =>
    readdirSync(join(ROOT, DIR), { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !/\.test\.data\.tsx?$/.test(f))
      .map((f) => `${DIR}/${f.split(sep).join('/')}`)

  it('AC-17118.2: 대시보드 폴더 소스(울타리 부품 PAPER_PARTS 빼고)에 뒤집힘 규칙에 걸리는 class 글이 없다', () => {
    const list = files()
    expect(list).toEqual(expect.arrayContaining([`${DIR}/live/ReadStatus.tsx`, `${DIR}/notices/RuleAlert.tsx`, `${DIR}/live/BitDashboard.tsx`]))
    const hits = list.flatMap((file) =>
      classTextsOf(readFileSync(join(ROOT, file), 'utf8'), file, PAPER_PARTS).flatMap((text) => darkBreaks(text).map((why) => `${file}: ${why}`)),
    )
    expect(hits).toEqual([])
  })

  it('AC-17118.4: 옛 bg-ink 자리(가림막 · 떠 있는 작은 칸 · 켜짐 · 글자 표지 · 표시 선)가 대시보드 폴더에 남지 않았다 — 어두운 데서는 ds.tone 모양만 쓴다', () => {
    const left = files().flatMap((file) =>
      classTextsOf(readFileSync(join(ROOT, file), 'utf8'), file, PAPER_PARTS)
        .filter((text) => text.split(/\s+/).some((word) => /(?:^|:)bg-ink(?:\/\S+)?$/.test(word)))
        .map((text) => `${file}: ${text}`),
    )
    expect(left).toEqual([])
    // ds.tone 여섯 모양은 bg-ink를 쓰지 않는다(갈음 모양 자체가 어두운 데서 맞다)
    for (const tone of Object.values(ds.tone)) expect(darkBreaks(tone), tone).toEqual([])
  })
})
