// @vitest-environment jsdom
import { cleanup, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { InjCell, InjFate, InjFee, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import type { InjCohortView } from './injCohort'
import { COHORT_COMBINE_MAX, InjComparePaper, InjRatePaper, InjWeekPaper, injSheetCount } from './InjWeekPaper'
import { injRates } from './injRate'
import { injBandRight, injPaper, type InjPaperView, type InjRoom } from './injWeekText'

// 주차별 치료 현황 종이 장 나누기 (spec treat-print REQ-2551~2553, design.md '공유 약속', 시안 docs/mockups/treat-print/notes.md).
// 원장님(1장 표)이 셋 이상이면 1장 = 요약 장 + 원장님 표 장(넷씩), 2장 = compare-a(나란히 · 신환 행방) + compare-b(1회 신환 · 진료비).
// 그 달 마지막 장 = 원장님별 치료율(treat-rate AC-2564.2), 첫 원장님 표 앞 '읽는 법' 한 줄(treat-rate AC-2562.2).
// 원장님 여섯 이상이면 그 뒤 신환 따라가기 한 장이 더 붙는다(treat-cohort AC-2575.3 · AC-2575.4).
// 이름·숫자는 모두 시험 안에서 지은 가짜다. 2026년 11월: 주차 11/1~7 · 8~14 · 15~21 · 22~28 · 29~30

const c = (days: number, fresh: number, freshInj: number, again: number, againInj: number, amount: number, once: number): InjCell => ({
  days,
  fresh,
  freshInj,
  again,
  againInj,
  amount,
  once,
})
const WEEKS = [
  { from: '2026-11-01', to: '2026-11-07', loaded: true },
  { from: '2026-11-08', to: '2026-11-14', loaded: true },
  { from: '2026-11-15', to: '2026-11-21', loaded: true },
  { from: '2026-11-22', to: '2026-11-28', loaded: true },
  { from: '2026-11-29', to: '2026-11-30', loaded: true },
]
const NAMES = ['가나', '다라', '마바', '사아', '자차', '카타', '파하', '거너', '더러']
const nameOf = (k: number) => `${NAMES[k]!} 원장`
const doctor = (k: number) => ({
  name: nameOf(k),
  weeks: WEEKS.map((_, w) => c(5, 10 + k + w, 7 + k, 100 + 10 * w, 70 + k, 5_000_000 + 100_000 * k, 2)),
  total: c(25, 60 + 5 * k, 35 + 5 * k, 600, 400, 25_000_000 + 500_000 * k, 10),
})
function monthOf(n: number): InjWeekMonth {
  const doctors = Array.from({ length: n }, (_, k) => doctor(k))
  return { month: '2026-11', from: '2026-11-01', to: '2026-11-30', last: '2026-11-30', weeks: WEEKS, doctors, total: c(26, 300, 200, 3000, 2000, 150_000_000, 50) }
}
const fates = (n: number): InjFate[] => Array.from({ length: n }, (_, k) => ({ name: nameOf(k), cohort: 30, same: 15, other: 3, none: 12, waiting: 0 }))
const fees = (n: number): InjFee[] =>
  Array.from({ length: n }, (_, k) => ({ name: nameOf(k), inj: { n: 300, amount: 45_000_000 + k }, plain: { n: 100, amount: 9_000_000 } }))
const CTX = { hospitalName: '샘플정형외과', groupName: '도수', loadedOn: '2026-12-03', note: '' }
const pageOf = (n: number): InjWeekPage => ({ month: monthOf(n), previous: null, fates: fates(n), fees: fees(n) })
const viewOf = (n: number): InjPaperView => injPaper(pageOf(n), CTX)

/** 신환 따라가기 보기(treat-cohort): 원장님 줄 없이 병원 전체 한 줄 — 이 시험은 장 차례 · 쪽 번호만 본다 */
const COHORT: InjCohortView = {
  band: { title: '2026년 11월 신환 따라가기', chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 0명', '치료 묶음: 도수'], right: injBandRight(CTX) },
  title: '신환 따라가기',
  sub: "11월 신환이 11월 30일까지 몇 번 왔고, 그중 '도수' 묶음은 몇 번인지",
  columns: ['원장님', '신환', '다시 온 신환', '총 내원', '1명 평균', "'도수' 받은 내원", '1명 평균', "'도수' 전환율", '평균 F/U 주기'],
  rows: [{ name: '병원 전체', color: 0, total: true, cells: ['0명', '0명', '0번', '–', '0번', '–', '0명', '–'].map((text) => ({ text })) }],
  partial: null,
  note: '신환 = 11월에 비트 신환 표시로 처음 온 환자',
  missing: null,
  repeat: null,
}
const sheetsOf = (container: Element) => [...container.querySelectorAll('article')] as HTMLElement[]
const drawWeek = (view: InjPaperView) => sheetsOf(render(<InjWeekPaper view={view} />).container)
const drawCompare = (view: InjPaperView) => sheetsOf(render(<InjComparePaper view={view} />).container)
/** 한 달 모든 장: 1장 · 2장 · 원장님별 치료율(고른 묶음 하나) + 신환 따라가기(다섯 이하면 같은 장, 여섯 이상이면 따로) */
const drawAll = (n: number) => {
  const page = pageOf(n)
  const view = injPaper(page, CTX)
  const rate = injRates(page, [{ name: CTX.groupName, month: page.month }], CTX)
  return sheetsOf(
    render(
      <>
        <InjWeekPaper view={view} />
        <InjComparePaper view={view} />
        <InjRatePaper view={view} rate={rate} cohort={COHORT} />
      </>,
    ).container,
  )
}
const parts = (root: Element, name: string) => [...root.querySelectorAll(`[data-part="${name}"]`)] as HTMLElement[]
const foot = (sheet: Element) => parts(sheet, 'foot')[0]!
const footNo = (sheet: Element) => foot(sheet).lastElementChild!.textContent
const footText = (sheet: Element) => foot(sheet).children[0]!.textContent
const bandTitle = (sheet: Element) => within(parts(sheet, 'band')[0]!).getByRole('heading', { level: 4 }).textContent
const roomTitles = (sheet: Element) => parts(sheet, 'room').map((room) => room.getAttribute('aria-label'))
const chartList = (sheet: Element) => parts(sheet, 'chart')[0]!.parentElement!
const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)
/** 장 안 큰 칸(다른 data-part 안에 있지 않은 data-part) 차례 — 나눔을 보는 데 쓰는 것만, 같은 칸이 잇달면 하나로 */
const BLOCKS = ['band', 'kpi', 'guide', 'room', 'review', 'chart', 'side', 'fate', 'once', 'fee', 'rates', 'foot']
const blocksOf = (sheet: Element) =>
  [...sheet.querySelectorAll('[data-part]')]
    .filter((el) => el.parentElement?.closest('[data-part]') === null)
    .map((el) => el.getAttribute('data-part')!)
    .filter((part, k, all) => BLOCKS.includes(part) && all[k - 1] !== part)

afterEach(cleanup)

describe('AC-2564.2 · AC-2553.1 · AC-2595.2: 그 달 장 수 injSheetCount(원장님별 치료율 한 장 · 셋 이상이면 신환 따라가기 한 장 더함)', () => {
  it.each([
    [0, 3],
    [1, 3],
    [2, 3],
    [3, 6],
    [4, 6],
    [5, 7],
    [6, 7],
    [8, 7],
    [9, 8],
  ])('AC-2564.2 · AC-2595.2: 원장님 %i명이면 %i장', (n, sheets) => {
    const rooms = Array.from({ length: n }, () => ({}) as InjRoom)
    expect(injSheetCount({ rooms })).toBe(sheets)
  })

  it.each([0, 1, 2, 3, 4, 5, 6, 9])(
    'AC-2564.2 · AC-2553.1 · AC-2595.2: 원장님 %i명 — 한 달 모든 장의 쪽 번호는 1부터 차례대로 · 오른쪽 수는 장 수, 마지막 장은 함께 담기면 원장님별 치료율 · 셋 이상이면 신환 따라가기 {N} / {N}',
    (n) => {
      const view = viewOf(n)
      const sheets = drawAll(n)
      const total = injSheetCount(view)
      expect(sheets).toHaveLength(total)
      expect(sheets.map(footNo)).toEqual(Array.from({ length: total }, (_, k) => `${k + 1} / ${total}`))
      for (const sheet of sheets) expect(sheet.hasAttribute('data-print-inj')).toBe(true)
      const apart = n > 2
      expect(n > COHORT_COMBINE_MAX).toBe(apart)
      expect(sheets.map((sheet) => sheet.getAttribute('data-sheet')).slice(apart ? -2 : -1)).toEqual(apart ? ['rates', 'cohort'] : ['rates'])
      expect(footNo(sheets[total - 1]!)).toBe(`${total} / ${total}`)
    },
  )
})

describe('AC-2551.1: 원장님 둘 이하 — 1장은 지금 그대로 한 장', () => {
  it.each([0, 1, 2])('AC-2551.1 · AC-2562.2: 원장님 %i명이면 장 하나(week)에 띠 · 요약 칸 일곱 · (읽는 법 · 표 전부) · 총평 · 그래프 넷 한 줄 · 계산 줄, 쪽 번호 1 / 3', (n) => {
    const view = viewOf(n)
    const sheets = drawWeek(view)
    expect(sheets).toHaveLength(1)
    const sheet = sheets[0]!
    expect(sheet.getAttribute('data-sheet')).toBe('week')
    expect(sheet.getAttribute('aria-label')).toBe(view.band.title)
    expect(blocksOf(sheet)).toEqual(['band', 'kpi', ...(n > 0 ? ['guide', 'room'] : []), 'review', 'chart', 'foot'])
    expect(parts(sheet, 'kpi')).toHaveLength(7)
    expect(roomTitles(sheet)).toEqual(view.rooms.map((room) => room.title))
    expect(parts(sheet, 'chart')).toHaveLength(4)
    expect(classes(chartList(sheet))).toEqual(expect.arrayContaining(['grid', 'grid-cols-4']))
    for (const svg of sheet.querySelectorAll('svg')) expect(svg.getAttribute('viewBox')).toBe('0 0 250 92')
    expect(footNo(sheet)).toBe('1 / 3')
  })
})

describe('AC-2551.2: 원장님 셋 이상 — 요약 장', () => {
  it.each([3, 4, 5])('AC-2551.2: 원장님 %i명이면 첫 장(summary)은 띠 · 요약 칸 일곱 · 총평 · 그래프 넷(2×2, 넓은 그림판) · 계산 줄이고 표가 없다', (n) => {
    const view = viewOf(n)
    const sheet = drawWeek(view)[0]!
    expect(sheet.getAttribute('data-sheet')).toBe('summary')
    expect(sheet.getAttribute('aria-label')).toBe(view.band.title)
    expect(bandTitle(sheet)).toBe(view.band.title)
    expect(blocksOf(sheet)).toEqual(['band', 'kpi', 'review', 'chart', 'foot'])
    expect(parts(sheet, 'kpi')).toHaveLength(7)
    expect(classes(parts(sheet, 'kpi')[0]!.parentElement!)).toEqual(expect.arrayContaining(['grid', 'grid-cols-7']))
    expect(parts(sheet, 'room')).toHaveLength(0)
    expect(parts(sheet, 'chart').map((chart) => within(chart).getByRole('heading', { level: 5 }).textContent)).toEqual(view.charts.map((chart) => chart.name))
    expect(classes(chartList(sheet))).toEqual(expect.arrayContaining(['grid', 'grid-cols-2']))
    expect(classes(chartList(sheet))).not.toContain('grid-cols-4')
    const svgs = [...sheet.querySelectorAll('svg')]
    expect(svgs).toHaveLength(4)
    for (const svg of svgs) {
      expect(svg.getAttribute('viewBox')).toBe('0 0 520 170')
      for (const text of svg.querySelectorAll('text')) expect(text.getAttribute('font-size')).toBe('8')
    }
    expect(footText(sheet)).toBe(view.foot)
    expect(footNo(sheet)).toBe(`1 / ${injSheetCount(view)}`)
  })

  it('AC-2551.2: 넓은 그림판도 선 굵기 · 점 크기 · 막대 폭 상한은 한 줄 넷과 같다', () => {
    const narrow = drawWeek(viewOf(2))[0]!
    const wide = drawWeek(viewOf(4))[0]!
    const look = (sheet: Element) => {
      const svgs = [...sheet.querySelectorAll('svg')]
      return {
        strokes: [...new Set(svgs.flatMap((svg) => [...svg.querySelectorAll('polyline, path')].map((el) => el.getAttribute('stroke-width'))))].sort(),
        dots: [...new Set(svgs.flatMap((svg) => [...svg.querySelectorAll('circle')].map((el) => el.getAttribute('r'))))].sort(),
        maxBar: Math.max(...svgs.flatMap((svg) => [...svg.querySelectorAll('rect')].map((el) => Number(el.getAttribute('width'))))),
      }
    }
    const a = look(narrow)
    const b = look(wide)
    expect(b.strokes).toEqual(a.strokes)
    expect(b.dots).toEqual(a.dots)
    expect(b.maxBar).toBeLessThanOrEqual(14)
  })
})

describe('AC-2551.3: 원장님 셋 이상 — 원장님 표 장(넷씩)', () => {
  it.each([
    [3, [3]],
    [4, [4]],
    [5, [4, 1]],
    [8, [4, 4]],
    [9, [4, 4, 1]],
  ])('AC-2551.3 · AC-2562.2: 원장님 %i명이면 요약 장 다음 표 장 크기가 %j, 읽는 법은 첫 표 장 맨 위에만', (n, sizes) => {
    const view = viewOf(n)
    const total = injSheetCount(view)
    const sheets = drawWeek(view)
    expect(sheets).toHaveLength(1 + sizes.length)
    const roomSheets = sheets.slice(1)
    expect(roomSheets.map((sheet) => parts(sheet, 'room').length)).toEqual(sizes)
    expect(roomSheets.flatMap(roomTitles)).toEqual(view.rooms.map((room) => room.title))
    roomSheets.forEach((sheet, k) => {
      expect(sheet.getAttribute('data-sheet')).toBe('rooms')
      expect(sheet.getAttribute('aria-label')).toBe(`${view.band.title} · 원장님 표`)
      expect(bandTitle(sheet)).toBe(view.band.title)
      expect(blocksOf(sheet)).toEqual(k === 0 ? ['band', 'guide', 'room', 'foot'] : ['band', 'room', 'foot'])
      expect(parts(sheet, 'kpi')).toHaveLength(0)
      expect(parts(sheet, 'chart')).toHaveLength(0)
      expect(footText(sheet)).toBe(view.foot)
      expect(footNo(sheet)).toBe(`${k + 2} / ${total}`)
    })
  })
})

describe('AC-2552.1: 원장님 둘 이하 — 2장은 지금 그대로 한 장', () => {
  it.each([0, 1, 2])('AC-2552.1 · AC-2564.2: 원장님 %i명이면 장 하나(compare)에 나란히? · 신환 행방 · 1회 신환 · 진료비 · 계산 줄, 쪽 번호 2 / 3', (n) => {
    const view = viewOf(n)
    const sheets = drawCompare(view)
    expect(sheets).toHaveLength(1)
    const sheet = sheets[0]!
    expect(sheet.getAttribute('data-sheet')).toBe('compare')
    expect(sheet.getAttribute('aria-label')).toBe(view.compare.band.title)
    const side = view.compare.side === null ? [] : ['side']
    expect(blocksOf(sheet)).toEqual(['band', ...side, 'fate', 'once', 'fee', 'foot'])
    expect(footText(sheet)).toBe(view.compare.foot)
    expect(footNo(sheet)).toBe('2 / 3')
  })
})

describe('AC-2552.2: 원장님 셋 이상 — 2장은 compare-a · compare-b 두 장', () => {
  it.each([3, 4, 5, 9])('AC-2552.2 · AC-2575.4: 원장님 %i명이면 앞 장 = 나란히? · 신환 행방, 뒤 장 = 1회 신환 · 진료비, 쪽 번호는 1장 장 수 다음(오른쪽 수 = 신환 따라가기 장까지 센 장 수)', (n) => {
    const view = viewOf(n)
    const total = injSheetCount(view)
    const weekCount = total - 3 - (n > COHORT_COMBINE_MAX ? 1 : 0)
    const sheets = drawCompare(view)
    expect(sheets).toHaveLength(2)
    const [a, b] = sheets as [HTMLElement, HTMLElement]
    const side = view.compare.side === null ? [] : ['side']
    expect(a.getAttribute('data-sheet')).toBe('compare-a')
    expect(a.getAttribute('aria-label')).toBe(view.compare.band.title)
    expect(blocksOf(a)).toEqual(['band', ...side, 'fate', 'foot'])
    expect(b.getAttribute('data-sheet')).toBe('compare-b')
    expect(b.getAttribute('aria-label')).toBe(`${view.compare.band.title} · 이어서`)
    expect(blocksOf(b)).toEqual(['band', 'once', 'fee', 'foot'])
    for (const sheet of sheets) {
      expect(bandTitle(sheet)).toBe(view.compare.band.title)
      expect(footText(sheet)).toBe(view.compare.foot)
    }
    expect([footNo(a), footNo(b)]).toEqual([`${weekCount + 1} / ${total}`, `${weekCount + 2} / ${total}`])
  })

  it('AC-2552.2 · AC-2564.2 · AC-2595.2: 원장님 4명이면 쪽 번호 3 / 6 · 4 / 6', () => {
    expect(drawCompare(viewOf(4)).map(footNo)).toEqual(['3 / 6', '4 / 6'])
  })
})

describe("AC-2562.2: 원장님 표 '읽는 법' 줄", () => {
  const guides = (sheets: readonly Element[]) => sheets.flatMap((sheet) => parts(sheet, 'guide'))

  it.each([1, 2])('AC-2562.2: 원장님 %i명(한 장)이면 1장 안 첫 원장님 표 바로 앞에 읽는 법 한 줄(글 = guide)', (n) => {
    const view = viewOf(n)
    const sheet = drawWeek(view)[0]!
    const found = parts(sheet, 'guide')
    expect(found).toHaveLength(1)
    const guide = found[0]!
    expect(guide.textContent).toBe(view.guide)
    expect(guide.nextElementSibling).toBe(parts(sheet, 'room')[0]!)
    expect(guide.previousElementSibling).toBe(parts(sheet, 'kpi')[0]!.parentElement!)
  })

  it.each([3, 4, 5, 9])('AC-2562.2: 원장님 %i명(나눔)이면 읽는 법은 첫 원장님 표 장 맨 위 하나뿐(요약 장 · 다른 표 장 · 2장에는 없음)', (n) => {
    const view = viewOf(n)
    const sheets = drawAll(n)
    expect(guides(sheets)).toHaveLength(1)
    const first = sheets[1]!
    expect(first.getAttribute('data-sheet')).toBe('rooms')
    const guide = parts(first, 'guide')[0]!
    expect(guide.textContent).toBe(view.guide)
    expect(guide.parentElement!.firstElementChild).toBe(guide)
    expect(guide.nextElementSibling).toBe(parts(first, 'room')[0]!)
  })

  it('AC-2562.2: 원장님이 없으면 읽는 법이 없다', () => {
    expect(guides(drawAll(0))).toHaveLength(0)
  })

  it('AC-2562.2: 읽는 법은 옅은 바탕(bg-st-canvas) 한 줄이고 왼쪽 accent 줄 · 테두리가 없다', () => {
    const guide = parts(drawWeek(viewOf(2))[0]!, 'guide')[0]!
    expect(guide.tagName.toLowerCase()).toBe('p')
    expect(classes(guide)).toEqual(expect.arrayContaining(['bg-st-canvas', 'text-st-ink-2']))
    for (const token of classes(guide)) {
      expect(token).not.toMatch(/^border/)
      expect(token).not.toMatch(/accent/)
    }
    expect(guide.querySelectorAll('[data-part="kpi-bar"]')).toHaveLength(0)
    expect(guide.style.fontSize).toBe('10px')
  })
})
