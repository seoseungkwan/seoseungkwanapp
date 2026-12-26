// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shortValue } from '@/components/stats/board/viz/Charts'
import { addDays } from '@/lib/analytics/dates'
import { makeFacts, makeSeries } from '@/lib/consulting/fixtures'
import { buildReport } from '@/lib/consulting/report'
import { reportPages, TooTall, type Mark } from '@/lib/consulting/reportPages'
import type { Clinic, ConsultNotes, ReportBody } from '@/types/consulting'
import { ConsultingProvider } from '../provider'
import type { ConsultingStore } from '../store'
import { fakeStore, makeTask, NO_NOTES } from '../testStore'
import { openPaper, saveFile } from './drawReport'
import { ReportPaper } from './ReportPaper'
import { ReportScreen } from './ReportScreen'

configure({ asyncUtilTimeout: 20_000 })

// 의원 보고서 한꺼번에 받기(spec consult-report-all). 숫자와 이름은 지어낸 것이다. jsdom에는 그림판이 없어 그리기(drawReport)는 가짜다

const papers: string[][] = []
const paint = vi.fn((marks: readonly Mark[]) => {
  papers.push(marks.flatMap((mark) => (mark.kind === 'text' ? [mark.text] : [])))
  return { width: 1, height: 1, data: Uint8Array.of(1) }
})
const measure = (text: string, size: number) => [...text].reduce((sum, c) => sum + (/[가-힣]/.test(c) ? size : size / 2), 0)
vi.mock('./drawReport', async (real) => ({ ...(await real<typeof import('./drawReport')>()), openPaper: vi.fn(), saveFile: vi.fn() }))

const TODAY = '2026-12-13'
const CLINICS: Clinic[] = ['가나정형외과', '다라의원', '마바의원', '사아의원', '자차의원'].map((name, i) => ({ id: 'abcde'[i]!, name, own: i === 0, region: '부산' }))
const series = (id: string, from: string) => {
  const size = { a: 1, b: 1.1, c: 0.9, d: 1.05, e: 0.95 }[id] ?? 1
  return makeSeries({ id, from, to: addDays(TODAY, -1), day: (d) => ({ visits: Math.round(100 * size * (id === 'a' && d >= '2026-11-01' ? 0.7 : 1)), fresh: 10, revenue: 5_000_000 * size * (id === 'a' && d >= '2026-11-01' ? 0.7 : 1), cohort: 10, back7: 3, back14: 4, back30: 6 }) })
}
const NOTES: ConsultNotes = { ...NO_NOTES, tasks: [makeTask({ title: '안내 문자 보내기', due: '2026-12-20' })] }
const draw = (over: Partial<ConsultingStore> = {}, more: Partial<Parameters<typeof fakeStore>[0]> = {}) =>
  render(
    <ConsultingProvider today={TODAY} store={fakeStore({ clinics: CLINICS, today: TODAY, series, facts: (id) => makeFacts({ id }), notes: NOTES, over, ...more })}>
      <ReportScreen today={TODAY} />
    </ConsultingProvider>,
  )
const open = async (month?: string) => {
  await screen.findByRole('article', { name: /경영 보고서/ })
  if (month) fireEvent.change(screen.getByLabelText('보고서 달'), { target: { value: month } })
  fireEvent.click(screen.getByRole('button', { name: '의원마다 한꺼번에' }))
  return screen.getByRole('dialog', { name: '의원 보고서 한꺼번에 받기' })
}
const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name })
const go = () => screen.getByRole<HTMLButtonElement>('button', { name: 'PDF로 받기' })
const ready = async () => waitFor(() => expect(go().disabled).toBe(false))
const only = (...names: string[]) => CLINICS.filter((c) => !names.includes(c.name)).forEach((c) => fireEvent.click(box(new RegExp(c.name))))
/** 의원 목록과 함께 밀려 숨지 않는 자리(단추 줄)인가 */
const inFooter = (el: HTMLElement) => el.closest('.overflow-y-auto') === null && el.closest('.border-t')?.querySelector('button') !== null
const tight = (text: string) => text.replace(/\s+/g, '')
/** 화면 종이에 보이는 글 조각들(화면 읽기에만 있는 글은 빼고) */
const wordsOf = (root: HTMLElement) => {
  const out: string[] = []
  const walk = (node: Node) => {
    if (node instanceof Element && (node.classList.contains('sr-only') || ['title', 'desc'].includes(node.tagName))) return
    if (node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '') out.push(tight(node.textContent!))
    node.childNodes.forEach(walk)
  }
  walk(root)
  return out
}
/** 지금 화면 보고서(고른 의원 = 가나정형외과)의 글 가운데 받은 종이에 없는 것 */
const lost = () => {
  const covers = papers.flatMap((words, i) => (words.includes('의원 경영 보고서') ? [i] : []))
  expect(papers[covers[0]!]).toContain('가나정형외과')
  const paper = tight(papers.slice(covers[0], covers[1]).flat().join(''))
  return wordsOf(screen.getByRole('article', { name: /경영 보고서/ })).filter((word) => !paper.includes(word))
}
const saved = () => vi.mocked(saveFile).mock.calls.map(([bytes, name, type]) => ({ bytes, name, type }))

beforeEach(() => {
  papers.length = 0
  vi.mocked(openPaper).mockResolvedValue({ measure, paint })
  vi.stubGlobal('fetch', vi.fn())
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  paint.mockImplementation((marks) => {
    papers.push(marks.flatMap((mark) => (mark.kind === 'text' ? [mark.text] : [])))
    return { width: 1, height: 1, data: Uint8Array.of(1) }
  })
})

describe('받을 의원 고르기', () => {
  it('AC-21601.1: 창에 보고서 달과, 다른 의원 이름 · 어림한 금액이 들어 있고 빼는 법이 있다', async () => {
    draw()
    const text = (await open()).textContent
    expect(text).toContain('2026년 11월 보고서를 의원마다 PDF 한 파일씩 만들어요. 두 곳부터는 압축 파일 하나로 받아요.')
    expect(text).toContain('다른 의원 이름과 어림한 금액, 예상 질문과 답도 들어 있어요. 원장님께 드릴 때 빼고 싶은 줄은 먼저 그 의원 보고서의 [글 고치기]에서 [빼기]를 눌러 주세요.')
    expect(text).not.toMatch(/부장용|원장님용/)
  })
  it('AC-21601.2: 숫자가 있는 의원은 모두 체크되어 있고, 못 읽은 의원 · 그 달 매출이 없는 의원은 까닭과 함께 잠긴다', async () => {
    const some = (id: string, from: string) =>
      id === 'c' ? makeSeries({ id, from, to: addDays(TODAY, -1), day: (d) => ({ visits: 10, revenue: d.startsWith('2026-11') ? null : 1_000_000 }) }) : series(id, from)
    draw({}, { broken: ['b'], series: some })
    await open()
    await ready()
    expect(box(/가나정형외과/).checked).toBe(true)
    expect(box(/다라의원/)).toMatchObject({ checked: false, disabled: true })
    expect(box(/다라의원/).closest('li')!.textContent).toContain('숫자를 읽지 못했어요')
    expect(box(/마바의원/)).toMatchObject({ checked: false, disabled: true })
    expect(box(/마바의원/).closest('li')!.textContent).toContain('11월 매출 숫자가 없어요')
    fireEvent.click(box('모두 고르기'))
    expect(CLINICS.map((c) => box(new RegExp(c.name)).checked)).toEqual([false, false, false, false, false])
    expect(go().disabled).toBe(true)
    fireEvent.click(box('모두 고르기'))
    expect(CLINICS.map((c) => box(new RegExp(c.name)).checked)).toEqual([true, false, false, true, true])
  })
  it('AC-21601.2: 숫자가 안 들어온 날과 고치던 글을 알려 준다', async () => {
    const holes = (id: string, from: string) => {
      const all = series(id, from)
      return id === 'd' ? { ...all, days: all.days.filter((d) => d.day !== '2026-11-10' && d.day !== '2026-11-11') } : all
    }
    draw({}, { series: holes })
    await screen.findByRole('article', { name: /경영 보고서/ })
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: '글 고치기' }).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '글 고치기' }))
    fireEvent.change(screen.getByLabelText('핵심 요약 1번째 글'), { target: { value: '부장이 고친 글이에요' } })
    await open()
    expect(box(/사아의원/).closest('li')!.textContent).toContain('숫자가 안 들어온 날 2일')
    expect(box(/가나정형외과/).closest('li')!.textContent).toContain('고치거나 다듬은 글로 만들어요')
    expect(box(/다라의원/).closest('li')!.textContent).not.toContain('고치거나')
  })
  it('AC-21601.2: 그 달에 저장해 둔 보고서만 있고 고치던 글이 없으면, 저장한 글이 아니라 새로 만든다고 적는다', async () => {
    const head = (clinicId: string, month: string) => ({ id: `${clinicId}${month}`, clinicId, month, audience: 'internal' as const, title: '저장한 것', ai: false, createdAt: '2026-12-01T00:00:00Z' })
    draw({}, { notes: { ...NOTES, reports: [head('a', '2026-11'), head('b', '2026-10')] } })
    await open()
    await ready()
    expect(box(/가나정형외과/).closest('li')!.textContent).toContain('저장해 둔 글이 아니라 지금 숫자로 새로 만들어요')
    expect(box(/다라의원/).closest('li')!.textContent).not.toContain('저장해 둔')
  })
  it('AC-21601.2: 이번 달은 보고서처럼 어제까지만 본다. 오늘 매출만 있으면 고를 수 없다', async () => {
    const fresh = (id: string) => makeSeries({ id, from: '2025-10-01', to: '2026-12-14', day: (d) => ({ visits: 10, revenue: id === 'b' && d.startsWith('2026-12') && d !== '2026-12-14' ? null : 1_000_000 }) })
    render(
      <ConsultingProvider today="2026-12-14" store={fakeStore({ clinics: CLINICS, today: '2026-12-14', series: fresh, facts: (id) => makeFacts({ id }), notes: NOTES })}>
        <ReportScreen today="2026-12-14" />
      </ConsultingProvider>,
    )
    await open('2026-12')
    await ready()
    expect(box(/다라의원/).disabled).toBe(true)
    expect(box(/다라의원/).closest('li')!.textContent).toContain('12월 매출 숫자가 없어요')
    expect(box(/마바의원/).checked).toBe(true)
  })
  it('AC-21601.2, AC-21602.1: 이름이 같은 의원은 목록 · 파일 · 못 만든 의원에서 같은 번호로 가른다', async () => {
    const twins = CLINICS.map((c) => (c.id === 'c' ? { ...c, name: '다라의원' } : c))
    paint.mockImplementationOnce(() => {
      throw new Error('그림판이 없음')
    })
    draw({}, { clinics: twins })
    const dialog = await open()
    await ready()
    for (const name of [/가나정형외과/, /사아의원/, /자차의원/]) fireEvent.click(box(name))
    expect([box('다라의원').checked, box('다라의원 (2)').checked]).toEqual([true, true])
    fireEvent.click(go())
    await waitFor(() => expect(saved()).toHaveLength(1))
    expect(saved()[0]!.name).toBe('다라의원 2026년 11월 경영 보고서 (2).pdf')
    expect((await within(dialog).findByText(/만들지 못한 의원/)).textContent).toContain('만들지 못한 의원: 다라의원(그림으로 바꾸다가 막혔어요).')
  })
  it('AC-21601.3: 과제나 달 저장본을 읽는 중이거나 과제를 못 읽었으면 잠그고 까닭을 보인다', async () => {
    draw({ notes: () => new Promise<ConsultNotes>(() => undefined) })
    expect((await open()).textContent).toContain('적어 둔 과제를 불러오는 중이에요. 다 읽으면 받을 수 있어요.')
    expect(go().disabled).toBe(true)
    cleanup()
    draw({ months: () => new Promise(() => undefined) })
    expect((await open()).textContent).toContain('달마다 저장한 통계를 불러오는 중이에요. 다 읽으면 받을 수 있어요.')
    expect(go().disabled).toBe(true)
    cleanup()
    draw({ notes: () => Promise.reject(new Error('x')) })
    const dialog = await open()
    await waitFor(() => expect(dialog.textContent).toContain('적어 둔 과제를 읽지 못했어요. 과제가 빠진 보고서가 나오지 않게 잠가 두었어요.'))
    expect(go().disabled).toBe(true)
    expect(inFooter(within(dialog).getByRole('button', { name: '다시 불러오기' }))).toBe(true)
  })
})

describe('파일 만들기', () => {
  it('AC-21602.1, AC-21604.1: 의원마다 PDF 하나씩 든 압축 파일 하나를 받고, 파일마다 그 의원 보고서만 있다', async () => {
    draw()
    await open()
    await ready()
    fireEvent.click(go())
    await waitFor(() => expect(saved()).toHaveLength(1))
    const [{ bytes, name, type }] = saved() as [ReturnType<typeof saved>[number]]
    expect([name, type]).toEqual(['2026년 11월 경영 보고서 5곳.zip', 'application/zip'])
    const files = unzipSync(bytes)
    expect(Object.keys(files)).toEqual(CLINICS.map((c) => `${c.name} 2026년 11월 경영 보고서.pdf`))
    for (const c of CLINICS) {
      const title = `${c.name} 2026년 11월 경영 보고서`
      const hex = [...title].map((ch) => ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join('')
      expect(strFromU8(files[`${title}.pdf`]!, true)).toContain(`/Title <FEFF${hex}>`)
    }
    // 표지(첫 쪽)마다 제목과 의원 이름이 같은 의원이다
    const covers = papers.filter((words) => words.includes('의원 경영 보고서'))
    expect(covers.map((words) => CLINICS.filter((c) => words.includes(c.name)).map((c) => c.name))).toEqual(CLINICS.map((c) => [c.name]))
    covers.forEach((words, i) => expect(words.join(' ')).toContain(`${CLINICS[i]!.name} 2026년 11월 경영 보고서`))
    expect((await screen.findByText(/파일을 받았어요/)).textContent).toBe('2026년 11월 경영 보고서 5곳.zip 파일을 받았어요.')
    expect(inFooter(screen.getByText(/파일을 받았어요/))).toBe(true)
  })
  it('AC-21602.1, AC-21604.1: 하나만 고르면 PDF 하나이고, 고치던 글은 그 의원 · 그 달 파일에만 들어간다', async () => {
    draw()
    await screen.findByRole('article', { name: /경영 보고서/ })
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: '글 고치기' }).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '글 고치기' }))
    fireEvent.change(screen.getByLabelText('핵심 요약 1번째 글'), { target: { value: '부장이 고친 글이에요' } })
    await open()
    await ready()
    only('가나정형외과')
    fireEvent.click(go())
    await waitFor(() => expect(saved()).toHaveLength(1))
    expect(saved()[0]).toMatchObject({ name: '가나정형외과 2026년 11월 경영 보고서.pdf', type: 'application/pdf' })
    expect(strFromU8(saved()[0]!.bytes.slice(0, 8), true)).toBe('%PDF-1.4')
    expect(papers.flat()).toContain('부장이 고친 글이에요')
    papers.length = 0
    await ready()
    fireEvent.click(box(/가나정형외과/))
    fireEvent.click(box(/다라의원/))
    fireEvent.click(go())
    await waitFor(() => expect(saved()).toHaveLength(2))
    expect(papers.flat()).not.toContain('부장이 고친 글이에요')
  })
  it('AC-21602.2: 몇 번째 어느 의원인지 보이고 닫히지 않으며, 멈추면 파일을 받지 않는다', async () => {
    let calls = 0
    draw({ series: async (ids, from, to) => (calls++ === 0 ? fakeStore({ clinics: CLINICS, today: TODAY, series }).series(ids, from, to) : new Promise(() => undefined)) })
    const dialog = await open('2026-10') // 작년 같은 달을 더 읽어야 하는 달: 그 읽기가 끝나지 않는다
    await ready()
    only('다라의원', '마바의원')
    fireEvent.click(go())
    expect((await within(dialog).findByText(/읽는 중/)).textContent).toBe('1 / 2 · 다라의원 작년 숫자를 읽는 중이에요')
    expect(inFooter(within(dialog).getByText(/읽는 중/))).toBe(true)
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: '닫기' }).disabled).toBe(true)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '멈추기' }))
    expect(inFooter(await within(dialog).findByText('멈췄어요. 파일은 받지 않았어요.'))).toBe(true)
    expect(saveFile).not.toHaveBeenCalled()
  })
  it('AC-21602.2: [PDF로 받기]를 두 번 눌러도 멈추지 않고 한 번만 받는다. 멈추기는 다른 자리의 단추다', async () => {
    draw()
    const dialog = await open()
    await ready()
    only('다라의원')
    const start = go()
    fireEvent.click(start)
    fireEvent.click(start)
    expect(start.isConnected).toBe(true)
    expect(dialog.textContent).toContain('1 / 1 · 다라의원 보고서를 만드는 중이에요')
    expect(start).toMatchObject({ disabled: true, textContent: 'PDF로 받기' })
    expect(within(dialog).getByRole('button', { name: '멈추기' })).not.toBe(start)
    await waitFor(() => expect(saved()).toHaveLength(1))
    expect(await within(dialog).findByText(/파일을 받았어요/)).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: '멈추기' })).toBeNull()
    expect(saved()).toHaveLength(1)
  })
  it('AC-21602.3, AC-21603.1: 받은 종이는 그때 화면의 보고서와 글이 같다. 작년까지 더 읽는 가장 옛 달도 어느 차례로 만들든 같다', async () => {
    for (const month of ['2026-11', '2026-10', '2025-12']) {
      papers.length = 0
      draw()
      await open(month)
      await ready()
      fireEvent.click(go())
      await waitFor(() => expect(saved()).toHaveLength(1))
      expect(await screen.findByText(/파일을 받았어요/)).toBeTruthy()
      expect(lost(), month).toEqual([])
      cleanup()
      vi.mocked(saveFile).mockClear()
    }
  })
  it('AC-21604.1: 다른 달에서 고친 글은 들어가지 않는다', async () => {
    draw()
    await screen.findByRole('article', { name: /경영 보고서/ })
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: '글 고치기' }).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '글 고치기' }))
    fireEvent.change(screen.getByLabelText('핵심 요약 1번째 글'), { target: { value: '부장이 고친 글이에요' } })
    await open('2026-09')
    await ready()
    only('가나정형외과')
    fireEvent.click(go())
    await waitFor(() => expect(saved()).toHaveLength(1))
    expect(saved()[0]!.name).toBe('가나정형외과 2026년 9월 경영 보고서.pdf')
    expect(papers.flat().join('')).not.toContain('부장이 고친 글이에요')
  })
  it('AC-21602.3: 작년 같은 달이 앞서면 긴 기간을 먼저 읽고, 못 읽은 의원은 견주지 못했다고 이름을 적는다', async () => {
    const base = fakeStore({ clinics: CLINICS, today: TODAY, series })
    const asked: string[][] = []
    let askedAtFirstPaint: string[][] | null = null
    paint.mockImplementation(() => {
      askedAtFirstPaint ??= asked.filter((ids) => ids.length === 1)
      return { width: 1, height: 1, data: Uint8Array.of(1) }
    })
    draw({
      series: async (ids, from, to) => {
        asked.push([...ids])
        return ids.length === 1 && ids[0] === 'c' ? { ok: {}, failed: ['c'], code: 'E-CONSULT-READ', missing: false } : base.series(ids, from, to)
      },
    })
    const dialog = await open('2026-10')
    await ready()
    only('다라의원', '마바의원')
    fireEvent.click(go())
    await waitFor(() => expect(saved()).toHaveLength(1))
    expect(asked).toEqual(expect.arrayContaining([['b'], ['c']]))
    expect(await within(dialog).findByText('작년 같은 달 숫자를 읽지 못해 견주지 못한 의원: 마바의원')).toBeTruthy()
    expect(Object.keys(unzipSync(saved()[0]!.bytes))).toHaveLength(2)
    // 긴 기간은 만들기 전에 모두 읽는다: 첫 종이를 그릴 때 두 곳 모두 물어본 뒤다
    expect(askedAtFirstPaint).toEqual(expect.arrayContaining([['b'], ['c']]))
  })
  it('AC-21602.4: 못 만든 의원은 이름과 까닭을 적고 나머지는 받는다. 하나도 못 만들거나 못 받으면 오류 카드다', async () => {
    paint.mockImplementation((marks) => {
      if (marks.some((mark) => mark.kind === 'text' && mark.text === '다라의원')) throw new Error('그림판이 없음')
      return { width: 1, height: 1, data: Uint8Array.of(1) }
    })
    draw()
    const dialog = await open()
    await ready()
    only('다라의원', '마바의원')
    fireEvent.click(go())
    await waitFor(() => expect(saved()).toHaveLength(1))
    expect(saved()[0]!.name).toBe('마바의원 2026년 11월 경영 보고서.pdf')
    expect(await within(dialog).findByText('만들지 못한 의원: 다라의원(그림으로 바꾸다가 막혔어요). 그 의원을 골라 [PDF로 저장]으로 받아 주세요.')).toBeTruthy()
    paint.mockImplementation((marks) => {
      if (marks.some((mark) => mark.kind === 'text' && mark.text === '다라의원')) throw new TooTall()
      return { width: 1, height: 1, data: Uint8Array.of(1) }
    })
    fireEvent.click(go())
    expect(await within(dialog).findByText(/다라의원\(한 줄에 적은 글이 종이 한 쪽보다 길어요\)/)).toBeTruthy()
    vi.mocked(saveFile).mockClear()
    fireEvent.click(box(/마바의원/))
    fireEvent.click(go())
    expect((await within(dialog).findByRole('alert')).textContent).toContain('E-CONSULT-DOWNLOAD')
    expect(inFooter(within(dialog).getByRole('alert'))).toBe(true)
    expect(saveFile).not.toHaveBeenCalled()
    paint.mockImplementation(() => ({ width: 1, height: 1, data: Uint8Array.of(1) }))
    vi.mocked(saveFile).mockImplementationOnce(() => {
      throw new Error('받기 막힘')
    })
    fireEvent.click(go())
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1))
    expect((await within(dialog).findByRole('alert')).textContent).toContain('E-CONSULT-DOWNLOAD')
  })
  it('AC-21604.2: 서버로 보내지 않고 저장된 자료를 바꾸지 않는다', async () => {
    const write = vi.fn(async () => Promise.reject(new Error('부르면 안 됨')))
    draw({ saveReport: write, saveTask: write, saveInfo: write } as Partial<ConsultingStore>)
    await open()
    await ready()
    fireEvent.click(go())
    await waitFor(() => expect(saved()).toHaveLength(1))
    expect(write).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('종이의 글', () => {
  it('AC-21603.1: 화면의 보고서에 보이는 글이 PDF에 하나도 빠지지 않는다', () => {
    const inputs = CLINICS.map((clinic) => ({ clinic, series: series(clinic.id, '2025-10-01'), facts: makeFacts({ id: clinic.id }), months: [], info: null, costs: [], today: TODAY }))
    for (const input of inputs) {
      const made = buildReport({ input, others: inputs, tasks: NOTES.tasks, month: '2026-11', audience: 'internal', clinics: CLINICS })
      const body: ReportBody = { ...made, evidence: made.evidence.map((e, i) => ({ ...e, basis: (['actual', 'adjusted', 'estimate'] as const)[i % 3]!, ...(i === 0 ? { note: '곁글이에요' } : {}) })) }
      const { container, unmount } = render(<ReportPaper report={body} />)
      const screenWords = wordsOf(container)
      expect(screenWords.length).toBeGreaterThan(80)
      const paper = tight(reportPages(body, measure, (n) => shortValue(n, '만원')).flat().flatMap((mark) => (mark.kind === 'text' ? [mark.text] : [])).join(''))
      expect(screenWords.filter((word) => !paper.includes(word)), input.clinic.name).toEqual([])
      unmount()
    }
  })
})
