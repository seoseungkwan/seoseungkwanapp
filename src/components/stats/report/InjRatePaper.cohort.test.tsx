// @vitest-environment jsdom
import { cleanup, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { nestedBoxes } from '@/testing/boxes'
import type { InjCell, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import type { InjCohortRepeat, InjCohortRow, InjCohortTd, InjCohortView } from './injCohort'
import { COHORT_COMBINE_MAX, InjRatePaper, injSheetCount } from './InjWeekPaper'
import { injRates, type InjRateView } from './injRate'
import { INJ_BADGE, injBandRight, injPaper, type InjPaperView, type InjRoom } from './injWeekText'

// 신환 따라가기 절 그리기 · 함께 담기 · 장 수 (spec treat-cohort REQ-2575 AC-2575.1~2575.4, design.md §7, 시안 docs/mockups/treat-rate mock3 5쪽 · mock2 6쪽).
// 글자·숫자는 injCohort가 만든 보기(InjCohortView) 그대로 놓는지만 본다 — 보기는 시험 안에서 손으로 짓는다(글자 셈은 injCohort 시험).
// 이름·숫자는 모두 시험 안에서 지은 가짜다

const c = (fresh: number, freshInj: number, again: number, againInj: number): InjCell => ({ days: 20, fresh, freshInj, again, againInj, amount: 10_000_000, once: 1 })
const NAMES = ['가나', '다라', '마바', '사아', '자차', '카타', '파하', '거너', '더러']
const nameOf = (k: number) => `${NAMES[k]!} 원장`
function monthOf(n: number): InjWeekMonth {
  const doctors = Array.from({ length: n }, (_, k) => ({ name: nameOf(k), weeks: [], total: c(40 + k, 20 + k, 900, 450 + k) }))
  return { month: '2026-10', from: '2026-10-01', to: '2026-10-31', last: '2026-10-31', weeks: [], doctors, total: c(1_200, 600, 2_406, 1_015) }
}
const pageOf = (month: InjWeekMonth): InjWeekPage => ({ month, previous: null, fates: [], fees: [] })
const CTX = { hospitalName: '샘플정형외과', groupName: 'block', loadedOn: '2026-12-01', note: '' }

const COLUMNS = ['원장님', '신환', '다시 온 신환', '총 내원', '1명 평균', "'block' 받은 내원", '1명 평균', "'block' 전환율", '평균 F/U 주기']
const SUB = "10월 신환이 10월 31일까지 몇 번 왔고, 그중 'block' 묶음은 몇 번인지"
const NOTE =
  "신환 = 10월에 비트 신환 표시로 처음 온 환자(한 사람은 한 번), 원장님 = 그 첫날의 원장님 · 총 내원 = 첫날부터 10월 31일까지 온 날(하루 여러 번 접수해도 1번, 첫날 포함) · 'block' 받은 내원 = 그중 'block' 묶음 처방을 받은 날 · 'block' 전환율 = 그 기간에 'block' 묶음을 한 번이라도 받은 신환 ÷ 신환(첫날 = 첫날 받음, 나중 = 첫날엔 안 받고 나중에 받음) · 평균 F/U 주기 = 다시 온 날 사이 날수의 평균"
const PARTIAL = '10월 14일까지 센 숫자예요. 10월이 끝나면 굳어요.'
const MISSING = { title: '이 달은 신환 따라가기 숫자가 아직 없어요', text: '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.' }
// 전환율 칸 = 원장님 칸을 뺀 여덟 칸 가운데 일곱째
const CONVERT = 6

/** 칸 여덟(AC-2574.4 예). k번째 원장님은 신환 수만 다르다 */
const cellsOf = (fresh: number, bar: number): InjCohortTd[] => [
  { text: `${fresh}명` },
  { text: '61명 (72.6%)' },
  { text: '402번' },
  { text: '4.8번' },
  { text: '133번' },
  { text: '1.6번' },
  { text: '63명 (75.0%)', sub: '첫날 57 · 나중 6', bar },
  { text: '9.3일' },
]
/** 신환 0명 줄: 평균 둘 · F/U 주기 –, 전환율 칸은 둘째 줄 · 막대 없음 */
const ZERO: InjCohortTd[] = [{ text: '0명' }, { text: '0명' }, { text: '0번' }, { text: '–' }, { text: '0번' }, { text: '–' }, { text: '0명' }, { text: '–' }]

// 작은 표(cohort-repeat AC-2595.1) — 글은 시험 안에서 지은 가짜
const REPEAT_TITLE = "첫날 'block' 받은 신환 — 다시 'block' 하러 왔나"
const REPEAT_COLUMNS = ['원장님', "첫날 'block' 신환", "다시 'block' 받은 신환", "다시 받은 'block'", '1명 평균', "다음 'block'까지"]
const REPEAT_NOTE = "첫날 'block' 신환 = 첫날 'block' 묶음을 받은 신환 · 1명 평균 = 다시 받은 'block' ÷ 다시 'block' 받은 신환"
const REPEAT_MISSING = '이 표는 숫자가 아직 없어요. 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.'
const repeatCells = (first: number): InjCohortTd[] => [{ text: `${first}명` }, { text: '31명 (54.4%)' }, { text: '84번' }, { text: '2.7번' }, { text: '13.2일' }]
function repeatOf(n: number, missing: boolean): InjCohortRepeat {
  const doctors: InjCohortRow[] = Array.from({ length: n }, (_, k) => ({ name: nameOf(k), color: k, total: false, cells: repeatCells(50 + k) }))
  return {
    title: REPEAT_TITLE,
    columns: REPEAT_COLUMNS,
    rows: missing ? [] : [...doctors, { name: '병원 전체', color: n, total: true, cells: repeatCells(142) }],
    note: REPEAT_NOTE,
    missing: missing ? REPEAT_MISSING : null,
  }
}

/** 원장님 n명 보기. 마지막 원장님은 신환 0명(n ≥ 2), 병원 전체 막대 0.75. 작은 표는 기본 숫자 있음, missing이면 null */
function cohortOf(n: number, opts: { partial?: string | null; missing?: boolean; repeatMissing?: boolean } = {}): InjCohortView {
  const doctors: InjCohortRow[] = Array.from({ length: n }, (_, k) => ({
    name: nameOf(k),
    color: k,
    total: false,
    cells: n >= 2 && k === n - 1 ? ZERO : cellsOf(80 + k, 0.5 + k / 100),
  }))
  const missing = opts.missing === true
  return {
    band: { title: '2026년 10월 신환 따라가기', chips: ['샘플정형외과', '2026.10.01 ~ 2026.10.31', `원장님 ${n}명`, '치료 묶음: block'], right: injBandRight(CTX) },
    title: '신환 따라가기',
    sub: SUB,
    columns: COLUMNS,
    rows: missing ? [] : [...doctors, { name: '병원 전체', color: n, total: true, cells: cellsOf(326, 0.75) }],
    partial: missing ? null : (opts.partial ?? null),
    note: NOTE,
    missing: missing ? MISSING : null,
    repeat: missing ? null : repeatOf(n, opts.repeatMissing === true),
  }
}
function both(n: number) {
  const page = pageOf(monthOf(n))
  const view: InjPaperView = injPaper(page, CTX)
  const rate: InjRateView = injRates(page, [{ name: 'block', month: page.month }], CTX)
  return { view, rate }
}
const drawAll = (n: number, cohort: InjCohortView = cohortOf(n)) => {
  const { view, rate } = both(n)
  const sheets = [...render(<InjRatePaper view={view} rate={rate} cohort={cohort} />).container.querySelectorAll('article')] as HTMLElement[]
  return { view, rate, cohort, sheets }
}
/** 원장님 둘 · 함께 담기 한 장의 신환 따라가기 절 */
const sectionOf = (cohort: InjCohortView) => one(drawAll(2, cohort).sheets[0]!, 'cohort')
const parts = (root: Element, name: string) => [...root.querySelectorAll(`[data-part="${name}"]`)] as HTMLElement[]
const one = (root: Element, name: string) => parts(root, name)[0]!
const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)
const footNo = (sheet: Element) => one(sheet, 'foot').lastElementChild!.textContent
const bandTitle = (sheet: Element) => within(one(sheet, 'band')).getByRole('heading', { level: 4 }).textContent
// 원장님 색 열 가지(stats-board AC-10048.3) — 줄의 color k mod 10
const CAT = Array.from({ length: 10 }, (_, k) => `bg-st-doc-${k + 1}`)

afterEach(cleanup)

describe('AC-2575.1: 신환 따라가기 절 — 구조', () => {
  it('AC-2575.1: section(data-part cohort, aria-label 신환 따라가기) 안에 절 제목 h5 = 제목 + 작은 글 · 표 · 표 아래 옅은 글 차례', () => {
    const cohort = cohortOf(3)
    const section = sectionOf(cohort)
    expect(section.tagName.toLowerCase()).toBe('section')
    expect(section.getAttribute('aria-label')).toBe('신환 따라가기')
    const head = within(section).getByRole('heading', { level: 5 })
    expect(head.textContent).toBe(`신환 따라가기 ${SUB}`)
    expect(head.querySelector('small')!.textContent).toBe(SUB)
    expect([...section.children].map((el) => el.getAttribute('data-part') ?? el.tagName.toLowerCase())).toEqual(['h5', 'cohort-table', 'cohort-note', 'cohort-repeat'])
    const note = one(section, 'cohort-note')
    expect(note.tagName.toLowerCase()).toBe('p')
    expect(note.textContent).toBe(NOTE)
    expect(classes(note)).toEqual(expect.arrayContaining(['mt-2', 'text-st-muted']))
    expect(note.style.fontSize).toBe('9.5px')
    expect(parts(section, 'cohort-partial')).toHaveLength(0)
    expect(parts(section, 'cohort-missing')).toHaveLength(0)
  })

  it('AC-2575.1 · AC-2595.1: 집계 중이면 절 제목 바로 아래 data-part cohort-partial 한 줄(옅은 글 · 10px)', () => {
    const section = sectionOf(cohortOf(3, { partial: PARTIAL }))
    expect([...section.children].map((el) => el.getAttribute('data-part') ?? el.tagName.toLowerCase())).toEqual(['h5', 'cohort-partial', 'cohort-table', 'cohort-note', 'cohort-repeat'])
    const partial = one(section, 'cohort-partial')
    expect(partial.tagName.toLowerCase()).toBe('p')
    expect(partial.textContent).toBe(PARTIAL)
    expect(classes(partial)).toEqual(expect.arrayContaining(['mt-1', 'text-st-muted']))
    expect(partial.style.fontSize).toBe('10px')
  })

  it('AC-2575.1: 표(data-part cohort-table)는 칸 이름 아홉(머리 바탕 bg-accent-soft · 굵게), 몸 줄 = 보기 줄 차례', () => {
    const cohort = cohortOf(3)
    const table = one(sectionOf(cohort), 'cohort-table')
    expect(table.tagName.toLowerCase()).toBe('table')
    expect(classes(table)).toEqual(expect.arrayContaining(['w-full', 'border-collapse', 'tabular-nums']))
    expect(table.style.fontSize).toBe('12px')
    const ths = [...table.querySelectorAll('thead th')]
    expect(ths.map((th) => th.textContent)).toEqual(COLUMNS)
    for (const th of ths) {
      expect(th.getAttribute('scope')).toBe('col')
      expect(classes(th)).toEqual(expect.arrayContaining(['bg-accent-soft', 'font-semibold']))
    }
    const rows = [...table.querySelectorAll('tbody tr')] as HTMLElement[]
    expect(rows).toHaveLength(cohort.rows.length)
    rows.forEach((tr, r) => {
      const row = cohort.rows[r]!
      const tds = [...tr.querySelectorAll('td')]
      expect(tds).toHaveLength(9)
      expect(tds[0]!.textContent).toBe(row.name)
      row.cells.forEach((td, k) => expect(tds[k + 1]!.textContent).toBe(`${td.text}${td.sub ?? ''}`))
    })
    expect(rows.map((tr) => tr.querySelector('td')!.textContent)).toEqual(['가나 원장', '다라 원장', '마바 원장', '병원 전체'])
  })

  it('AC-2575.1: 원장님 줄 = 색 점(원장님 색) + 굵은 이름 · 줄무늬, 병원 전체 줄 = 굵고 옅은 남색 바탕에 위 선(색 점 없음)', () => {
    const cohort = cohortOf(7)
    const rows = [...one(sectionOf(cohort), 'cohort-table').querySelectorAll('tbody tr')] as HTMLElement[]
    cohort.rows.forEach((row, r) => {
      const tr = rows[r]!
      const name = tr.querySelector('td')!
      if (row.total) {
        expect(classes(tr)).not.toContain('even:bg-st-canvas')
        expect(parts(name, 'dot')).toHaveLength(0)
        for (const td of tr.querySelectorAll('td')) expect(classes(td)).toEqual(expect.arrayContaining(['font-semibold', 'bg-accent-soft', 'border-t']))
      } else {
        expect(classes(tr)).toContain('even:bg-st-canvas')
        expect(classes(name)).toContain('font-semibold')
        expect(classes(one(name, 'dot'))).toContain(CAT[row.color % CAT.length])
        for (const td of tr.querySelectorAll('td')) expect(classes(td)).not.toContain('border-t')
      }
    })
    // 여섯째 원장님(색 5)은 여섯째 색(원장님 색이 열 가지라 다시 돌지 않음, AC-10048.3) — 일곱 분 점이 모두 다르다
    expect(classes(one(rows[5]!.querySelector('td')!, 'dot'))).toContain('bg-st-doc-6')
    const dots = rows.slice(0, 7).map((tr) => classes(one(tr.querySelector('td')!, 'dot')).find((name) => name.startsWith('bg-st-doc-')))
    expect(new Set(dots).size).toBe(7)
  })

  it('AC-2575.1: 전환율 칸 = 글 + 옆 얇은 막대(원장님 줄 = 원장님 색, 병원 전체 = 진한 회색, 폭 = bar) + 아래 작은 글(옅은 · 9.5px). 다른 칸은 막대 · 작은 글 없음', () => {
    const cohort = cohortOf(3)
    const rows = [...one(sectionOf(cohort), 'cohort-table').querySelectorAll('tbody tr')] as HTMLElement[]
    cohort.rows.forEach((row, r) => {
      const tds = [...rows[r]!.querySelectorAll('td')].slice(1)
      tds.forEach((td, k) => {
        const cell = row.cells[k]!
        const bars = [...td.querySelectorAll('[data-bar]')] as HTMLElement[]
        if (cell.bar === undefined) {
          expect(bars).toHaveLength(0)
        } else {
          expect(k).toBe(CONVERT)
          expect(bars).toHaveLength(1)
          const bar = bars[0]!
          const track = bar.parentElement!
          expect(track.getAttribute('aria-hidden')).toBe('true')
          expect(classes(track)).toEqual(expect.arrayContaining(['ml-1.5', 'inline-block', 'h-1.5', 'w-13.5', 'rounded-full', 'bg-st-line']))
          expect(classes(bar)).toContain(row.total ? 'bg-st-ink-2' : CAT[row.color % CAT.length])
          expect(bar.style.width).toBe(`${Math.round(cell.bar * 10_000) / 100}%`)
        }
        const subs = [...td.querySelectorAll('span.block')].filter((el) => el.textContent === cell.sub) as HTMLElement[]
        if (cell.sub === undefined) {
          expect(td.textContent).toBe(cell.text)
        } else {
          expect(subs).toHaveLength(1)
          expect(classes(subs[0]!)).toContain('text-st-muted')
          expect(subs[0]!.style.fontSize).toBe('9.5px')
          expect(td.textContent).toBe(`${cell.text}${cell.sub}`)
        }
      })
    })
    // 병원 전체 막대 0.75 → 75%, 가나 원장 0.5 → 50%
    const totalBar = rows[3]!.querySelectorAll('td')[CONVERT + 1]!.querySelector('[data-bar]') as HTMLElement
    expect(totalBar.style.width).toBe('75%')
    expect(classes(totalBar)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^bg-(?:cat|st-doc)-/)]))
    expect((rows[0]!.querySelectorAll('td')[CONVERT + 1]!.querySelector('[data-bar]') as HTMLElement).style.width).toBe('50%')
  })

  it('AC-2575.1: 신환 0명 줄의 전환율 칸은 글 하나뿐(막대 · 작은 글 없음)', () => {
    const cohort = cohortOf(3)
    const rows = [...one(sectionOf(cohort), 'cohort-table').querySelectorAll('tbody tr')] as HTMLElement[]
    const zero = rows[2]!.querySelectorAll('td')[CONVERT + 1]!
    expect(zero.textContent).toBe('0명')
    expect(zero.querySelectorAll('[data-bar]')).toHaveLength(0)
    expect(zero.querySelectorAll('span')).toHaveLength(0)
  })

  it('AC-2575.1: missing이면 집계 중 줄 · 표 · 표 아래 글 대신 data-part cohort-missing 상자(h4 = 제목, 글)', () => {
    const section = sectionOf(cohortOf(2, { missing: true }))
    expect(within(section).getByRole('heading', { level: 5 }).textContent).toBe(`신환 따라가기 ${SUB}`)
    expect([...section.children].map((el) => el.getAttribute('data-part') ?? el.tagName.toLowerCase())).toEqual(['h5', 'cohort-missing'])
    const box = one(section, 'cohort-missing')
    const title = within(box).getByRole('heading', { level: 4 })
    expect(title.textContent).toBe(MISSING.title)
    expect(classes(title)).toContain('font-semibold')
    expect(box.querySelector('p')!.textContent).toBe(MISSING.text)
    expect(box.textContent).toBe(`${MISSING.title}${MISSING.text}`)
    for (const name of ['cohort-partial', 'cohort-table', 'cohort-note']) expect(parts(section, name)).toHaveLength(0)
    expect(section.querySelector('table')).toBeNull()
  })

  it.each([
    ['함께 담기 · 표', 2, {}],
    ['함께 담기 · 집계 중', 2, { partial: PARTIAL }],
    ['함께 담기 · missing', 2, { missing: true }],
    ['함께 담기 · 작은 표 missing', 1, { repeatMissing: true }],
    ['따로 한 장 · 표', 3, {}],
    ['따로 한 장 · 작은 표 missing', 4, { repeatMissing: true }],
    ['따로 한 장 · 표 여섯', 6, {}],
    ['따로 한 장 · missing', 9, { missing: true }],
  ] as const)('AC-2575.1 · AC-2595.1: 종이 안에 상자 안 상자가 없고 목록에 글머리 점이 없다 — %s', (_, n, opts) => {
    const { sheets } = drawAll(n, cohortOf(n, opts))
    for (const sheet of sheets) {
      expect(nestedBoxes(sheet)).toEqual([])
      for (const ul of sheet.querySelectorAll('ul')) expect(classes(ul)).toContain('list-none')
    }
  })
})

describe('AC-2575.2 · AC-2595.2: 원장님 둘 이하 — 원장님별 치료율 장에 함께 담기', () => {
  it('AC-2595.2: 함께 담기 기준 COHORT_COMBINE_MAX = 2(작은 표가 더해져 원장님 넷이면 한 쪽을 넘침, 시안 mock5)', () => {
    expect(COHORT_COMBINE_MAX).toBe(2)
  })

  it.each([0, 1, 2])('AC-2575.2 · AC-2595.2: 원장님 %i명이면 article 하나(data-sheet rates), 머리 띠 제목 = 원장님별 치료율 · 신환 따라가기, 꼬리표 · 오른쪽 두 줄은 원장님별 치료율 그대로', (n) => {
    const { rate, sheets } = drawAll(n)
    expect(sheets).toHaveLength(1)
    const sheet = sheets[0]!
    const title = '2026년 10월 원장님별 치료율 · 신환 따라가기'
    expect(sheet.getAttribute('data-print-inj')).toBe('')
    expect(sheet.getAttribute('data-sheet')).toBe('rates')
    expect(sheet.getAttribute('aria-label')).toBe(title)
    expect(sheet.style.fontSize).toBe('10.5px')
    expect(bandTitle(sheet)).toBe(title)
    expect(parts(one(sheet, 'band'), 'chip').map((chip) => chip.textContent)).toEqual(rate.band.chips)
    expect(one(sheet, 'band-right').textContent).toBe(`${INJ_BADGE}${rate.band.right[0]}${rate.band.right[1]}`)
  })

  it.each([1, 2])('AC-2575.2 · AC-2595.2: 원장님 %i명이면 몸 = 원장님별 치료율 절 → 20px 띄고 신환 따라가기 절(같은 몸 안 형제)', (n) => {
    const { sheets } = drawAll(n)
    const sheet = sheets[0]!
    const rates = one(sheet, 'rates')
    const cohort = one(sheet, 'cohort')
    const body = rates.parentElement!
    expect(cohort.parentElement).toBe(body)
    expect([...body.children]).toEqual([rates, cohort])
    expect(classes(body)).toEqual(expect.arrayContaining(['flex', 'flex-col', 'gap-5', 'px-6', 'pt-4', 'pb-3']))
    expect(one(rates, 'rate-note')).toBeDefined()
  })

  it.each([
    [0, '3 / 3'],
    [1, '3 / 3'],
    [2, '3 / 3'],
  ])('AC-2575.2 · AC-2595.2: 원장님 %i명이면 아래 띠 = 쪽 번호 %s만(계산 줄 없음)', (n, no) => {
    const { view, sheets } = drawAll(n)
    const foot = one(sheets[0]!, 'foot')
    expect(foot.children).toHaveLength(1)
    expect(foot.textContent).toBe(no)
    expect(sheets[0]!.textContent).not.toContain(view.foot)
    expect(sheets[0]!.textContent).not.toContain('계산:')
  })
})

describe('AC-2575.3 · AC-2595.2: 원장님 셋 이상 — 신환 따라가기 따로 한 장', () => {
  it.each([
    [3, 6],
    [4, 6],
    [5, 7],
    [6, 7],
    [9, 8],
  ])('AC-2575.3 · AC-2595.2: 원장님 %i명이면 원장님별 치료율 장(쪽 번호 N−1 / N) 다음 신환 따라가기 장(data-sheet cohort, 쪽 번호 N / N)', (n, total) => {
    const { view, rate, cohort, sheets } = drawAll(n)
    expect(injSheetCount(view)).toBe(total)
    expect(sheets).toHaveLength(2)
    const [rates, follow] = sheets as [HTMLElement, HTMLElement]
    // 원장님별 치료율 장은 treat-rate 그대로(제목에 신환 따라가기 없음, 신환 따라가기 절 없음)
    expect(rates.getAttribute('data-sheet')).toBe('rates')
    expect(rates.getAttribute('aria-label')).toBe(rate.band.title)
    expect(bandTitle(rates)).toBe(rate.band.title)
    expect(parts(rates, 'rates')).toHaveLength(1)
    expect(parts(rates, 'cohort')).toHaveLength(0)
    expect(footNo(rates)).toBe(`${total - 1} / ${total}`)
    // 신환 따라가기 장
    expect(follow.tagName.toLowerCase()).toBe('article')
    expect(follow.getAttribute('data-print-inj')).toBe('')
    expect(follow.getAttribute('data-sheet')).toBe('cohort')
    expect(follow.getAttribute('aria-label')).toBe(cohort.band.title)
    expect(follow.style.fontSize).toBe('10.5px')
    expect(bandTitle(follow)).toBe('2026년 10월 신환 따라가기')
    expect(parts(one(follow, 'band'), 'chip').map((chip) => chip.textContent)).toEqual(cohort.band.chips)
    expect(one(follow, 'band-right').textContent).toBe(`${INJ_BADGE}${cohort.band.right[0]}${cohort.band.right[1]}`)
    expect(parts(follow, 'rates')).toHaveLength(0)
    const section = one(follow, 'cohort')
    expect([...section.parentElement!.children]).toEqual([section])
    expect(parts(section, 'cohort-table')).toHaveLength(1)
    expect(parts(section, 'cohort-repeat-table')).toHaveLength(1)
    const foot = one(follow, 'foot')
    expect(foot.children).toHaveLength(1)
    expect(foot.textContent).toBe(`${total} / ${total}`)
    expect(follow.textContent).not.toContain(view.foot)
  })

  it('AC-2575.3: 따로 한 장도 집계 중 줄 · missing 상자를 같은 절 모양으로 그린다', () => {
    const partial = drawAll(6, cohortOf(6, { partial: PARTIAL })).sheets[1]!
    expect(one(partial, 'cohort-partial').textContent).toBe(PARTIAL)
    cleanup()
    const missing = drawAll(6, cohortOf(6, { missing: true })).sheets[1]!
    expect(one(missing, 'cohort-missing').textContent).toBe(`${MISSING.title}${MISSING.text}`)
    expect(parts(missing, 'cohort-table')).toHaveLength(0)
  })
})

describe('AC-2575.4 · AC-2595.2: 그 달 장 수 injSheetCount', () => {
  it.each([
    [0, 3],
    [1, 3],
    [2, 3],
    [3, 6],
    [4, 6],
    [5, 7],
    [6, 7],
    [9, 8],
  ])('AC-2575.4 · AC-2595.2: 원장님 %i명이면 %i장', (n, sheets) => {
    const rooms = Array.from({ length: n }, () => ({}) as InjRoom)
    expect(injSheetCount({ rooms })).toBe(sheets)
  })
})

describe('AC-2595.1: 작은 표 — 첫날 묶음 받은 신환이 다시 묶음 하러 왔나', () => {
  it('AC-2595.1: 큰 표 아래 글 뒤 div(data-part cohort-repeat) 안에 h4(제목 · 굵게 · 11.5px) · 표 · 표 아래 옅은 글 차례', () => {
    const cohort = cohortOf(2)
    const section = sectionOf(cohort)
    const repeat = one(section, 'cohort-repeat')
    expect(repeat.tagName.toLowerCase()).toBe('div')
    expect(repeat.parentElement).toBe(section)
    expect(classes(repeat)).toContain('mt-3')
    expect([...repeat.children].map((el) => el.getAttribute('data-part') ?? el.tagName.toLowerCase())).toEqual(['h4', 'cohort-repeat-table', 'cohort-repeat-note'])
    const title = within(repeat).getByRole('heading', { level: 4 })
    expect(title.textContent).toBe(REPEAT_TITLE)
    expect(classes(title)).toContain('font-semibold')
    expect(title.style.fontSize).toBe('11.5px')
    const note = one(repeat, 'cohort-repeat-note')
    expect(note.tagName.toLowerCase()).toBe('p')
    expect(note.textContent).toBe(REPEAT_NOTE)
    expect(classes(note)).toEqual(expect.arrayContaining(['mt-2', 'text-st-muted']))
    expect(note.style.fontSize).toBe('9.5px')
    expect(parts(repeat, 'cohort-repeat-missing')).toHaveLength(0)
  })

  it('AC-2595.1: 표 = 칸 이름 여섯(머리 바탕 bg-accent-soft · 굵게), 몸 줄 = 보기 줄 차례 · 칸 글 그대로', () => {
    const cohort = cohortOf(2)
    const table = one(sectionOf(cohort), 'cohort-repeat-table')
    expect(table.tagName.toLowerCase()).toBe('table')
    const heads = [...table.querySelectorAll('thead th')] as HTMLElement[]
    expect(heads.map((th) => th.textContent)).toEqual(REPEAT_COLUMNS)
    for (const th of heads) expect(classes(th)).toEqual(expect.arrayContaining(['bg-accent-soft', 'font-semibold']))
    const rows = [...table.querySelectorAll('tbody tr')] as HTMLElement[]
    expect(rows.map((tr) => tr.children[0]!.textContent)).toEqual(['가나 원장', '다라 원장', '병원 전체'])
    expect([...rows[0]!.children].slice(1).map((td) => td.textContent)).toEqual(['50명', '31명 (54.4%)', '84번', '2.7번', '13.2일'])
    expect([...rows[2]!.children].slice(1).map((td) => td.textContent)).toEqual(['142명', '31명 (54.4%)', '84번', '2.7번', '13.2일'])
  })

  it('AC-2595.1: 원장님 줄 = 색 점(원장님 색) + 이름 · 줄무늬, 병원 전체 줄 = 큰 표 병원 전체 줄과 같은 모양(색 점 없음)', () => {
    const section = sectionOf(cohortOf(2))
    const rows = [...one(section, 'cohort-repeat-table').querySelectorAll('tbody tr')] as HTMLElement[]
    const bigTotal = [...one(section, 'cohort-table').querySelectorAll('tbody tr')].at(-1) as HTMLElement
    for (const [k, tr] of rows.slice(0, 2).entries()) {
      expect(classes(tr)).toContain('even:bg-st-canvas')
      const dot = tr.children[0]!.querySelector('span[aria-hidden="true"]')!
      expect(classes(dot)).toContain(CAT[k])
    }
    const total = rows[2]!
    expect(total.children[0]!.querySelector('span[aria-hidden="true"]')).toBeNull()
    expect(total.getAttribute('class')).toBe(bigTotal.getAttribute('class'))
    expect([...total.children].map((td) => td.getAttribute('class'))).toEqual([...bigTotal.children].slice(0, 6).map((td) => td.getAttribute('class')))
  })

  it('AC-2595.1: 작은 표 missing이면 h4 뒤 옅은 글 한 줄(data-part cohort-repeat-missing)뿐 — 표 · 표 아래 글 없음, 큰 표는 그대로', () => {
    const section = sectionOf(cohortOf(2, { repeatMissing: true }))
    expect(parts(section, 'cohort-table')).toHaveLength(1)
    const repeat = one(section, 'cohort-repeat')
    expect([...repeat.children].map((el) => el.getAttribute('data-part') ?? el.tagName.toLowerCase())).toEqual(['h4', 'cohort-repeat-missing'])
    const line = one(repeat, 'cohort-repeat-missing')
    expect(line.tagName.toLowerCase()).toBe('p')
    expect(line.textContent).toBe(REPEAT_MISSING)
    expect(classes(line)).toContain('text-st-muted')
    expect(repeat.querySelector('table')).toBeNull()
    expect(parts(repeat, 'cohort-repeat-note')).toHaveLength(0)
  })

  it('AC-2595.1: repeat이 null이면(큰 표 missing) 작은 표를 그리지 않는다', () => {
    const section = sectionOf(cohortOf(2, { missing: true }))
    expect(parts(section, 'cohort-repeat')).toHaveLength(0)
  })

  it('AC-2595.1: 따로 한 장(원장님 셋)에도 같은 작은 표가 큰 표 아래에 있다', () => {
    const follow = drawAll(3).sheets[1]!
    const section = one(follow, 'cohort')
    expect([...section.children].map((el) => el.getAttribute('data-part') ?? el.tagName.toLowerCase())).toEqual(['h5', 'cohort-table', 'cohort-note', 'cohort-repeat'])
    expect([...one(section, 'cohort-repeat-table').querySelectorAll('tbody tr')]).toHaveLength(4)
  })
})
