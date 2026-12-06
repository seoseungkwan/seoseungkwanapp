// @vitest-environment jsdom
import { cleanup, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { nestedBoxes } from '@/testing/boxes'
import type { InjCell, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import type { InjCohortView } from './injCohort'
import { InjRatePaper, injSheetCount } from './InjWeekPaper'
import { injRates, type InjRateGroup, type InjRateView } from './injRate'
import { INJ_BADGE, injBandRight, injPaper, type InjPaperView } from './injWeekText'

// 원장님별 치료율 장 그림 (spec treat-rate REQ-2564 AC-2564.1 · AC-2564.2, design.md 'InjWeekPaper.tsx', 시안 docs/mockups/treat-rate mock3 원장님별 치료율).
// 글자·숫자는 injRates가 만든 보기 그대로인지, 머리 띠 · 표 머리 두 줄 · 색 점 · 칸 두 줄 · 표 아래 글 · 쪽 번호를 어떻게 입히는지만 본다(글자 셈은 injRate 시험).
// treat-cohort AC-2575.2 · 2575.3: 신환 따라가기 보기(cohort)를 늘 받고, 원장님 다섯 이하면 같은 장(제목 ' · 신환 따라가기'), 여섯 이상이면 뒤에 따로 한 장(절 그리기는 InjRatePaper.cohort 시험).
// 이름·숫자는 모두 시험 안에서 지은 가짜다

const c = (fresh: number, freshInj: number, again: number, againInj: number): InjCell => ({ days: 20, fresh, freshInj, again, againInj, amount: 10_000_000, once: 1 })
const NAMES = ['가나', '다라', '마바', '사아', '자차', '카타', '파하', '거너', '더러']
const nameOf = (k: number) => `${NAMES[k]!} 원장`
function monthOf(n: number, cell: (k: number) => InjCell = (k) => c(40 + k, 20 + k, 900, 450 + k)): InjWeekMonth {
  const doctors = Array.from({ length: n }, (_, k) => ({ name: nameOf(k), weeks: [], total: cell(k) }))
  return { month: '2026-10', from: '2026-10-01', to: '2026-10-31', last: '2026-10-31', weeks: [], doctors, total: c(1_200, 600, 2_406, 1_015) }
}
const pageOf = (month: InjWeekMonth): InjWeekPage => ({ month, previous: null, fates: [], fees: [] })
const CTX = { hospitalName: '샘플정형외과', groupName: 'block', loadedOn: '2026-12-01', note: '' }

/** 원장님 n명 · 고른 묶음 block + 함께 볼 묶음(도수 = 같은 원장님, 충격파 = 그 달 없음) */
function both(n: number, extra: InjRateGroup[] = [{ name: '도수', month: monthOf(n, (k) => c(78, 63 - k, 985, 827)) }, { name: '충격파', month: null }]) {
  const page = pageOf(monthOf(n))
  const view: InjPaperView = injPaper(page, CTX)
  const rate: InjRateView = injRates(page, [{ name: 'block', month: page.month }, ...extra], CTX)
  return { view, rate }
}
/** 신환 따라가기 보기(treat-cohort): 원장님 줄 없이 병원 전체 한 줄만 — 이 시험은 원장님별 치료율 장만 본다 */
const COHORT: InjCohortView = {
  band: { title: '2026년 10월 신환 따라가기', chips: ['샘플정형외과', '2026.10.01 ~ 2026.10.31', '원장님 0명', '치료 묶음: block'], right: injBandRight(CTX) },
  title: '신환 따라가기',
  sub: "10월 신환이 10월 31일까지 몇 번 왔고, 그중 'block' 묶음은 몇 번인지",
  columns: ['원장님', '신환', '다시 온 신환', '총 내원', '1명 평균', "'block' 받은 내원", '1명 평균', "'block' 전환율", '평균 F/U 주기'],
  rows: [{ name: '병원 전체', color: 0, total: true, cells: ['0명', '0명', '0번', '–', '0번', '–', '0명', '–'].map((text) => ({ text })) }],
  partial: null,
  note: '신환 = 10월에 비트 신환 표시로 처음 온 환자',
  missing: null,
  repeat: null,
}
/** 원장님별 치료율 장(그 달 첫 article — 함께 담기면 신환 따라가기도 같은 장) */
const draw = (view: InjPaperView, rate: InjRateView) => render(<InjRatePaper view={view} rate={rate} cohort={COHORT} />).container.querySelector('article')!
const parts = (root: Element, name: string) => [...root.querySelectorAll(`[data-part="${name}"]`)] as HTMLElement[]
const one = (root: Element, name: string) => parts(root, name)[0]!
const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)
// 원장님 색 열 가지(stats-board AC-10048.3) — 줄의 color k mod 10
const CAT = Array.from({ length: 10 }, (_, k) => `bg-st-doc-${k + 1}`)

afterEach(cleanup)

describe('AC-2564.1: 원장님별 치료율 장 — 종이 · 머리 띠', () => {
  it('AC-2564.1 · AC-2575.2: 인쇄 표시 article 하나(data-sheet rates, aria-label = 머리 띠 제목 · 신환 따라가기)이고 1장과 같은 단색 띠에 제목 h4 · 꼬리표 넷 · 오른쪽 MONTHLY REPORT 두 줄', () => {
    const { view, rate } = both(2)
    const { container } = render(<InjRatePaper view={view} rate={rate} cohort={COHORT} />)
    const papers = [...container.querySelectorAll('article')]
    expect(papers).toHaveLength(1)
    const paper = papers[0]!
    expect(paper.getAttribute('data-print-inj')).toBe('')
    expect(paper.getAttribute('data-sheet')).toBe('rates')
    expect(paper.getAttribute('aria-label')).toBe('2026년 10월 원장님별 치료율 · 신환 따라가기')
    expect(paper.style.fontSize).toBe('10.5px')
    const band = one(paper, 'band')
    expect(classes(band)).toEqual(expect.arrayContaining(['bg-st-ink', 'text-surface']))
    expect(within(band).getByRole('heading', { level: 4 }).textContent).toBe(`${rate.band.title} · 신환 따라가기`)
    expect(parts(band, 'chip').map((chip) => chip.textContent)).toEqual(rate.band.chips)
    expect(rate.band.chips).toEqual(['샘플정형외과', '2026.10.01 ~ 2026.10.31', '원장님 2명', '묶음: block · 도수 · 충격파'])
    expect(one(paper, 'band-right').textContent).toBe(`${INJ_BADGE}통계 보고서 · 비트 숫자로 저절로 계산2026-12-01 불러옴`)
  })

  it('AC-2564.1: 종이 안에 상자 안 상자가 없고 목록에 글머리 점이 없다', () => {
    const { view, rate } = both(4)
    const paper = draw(view, rate)
    expect(nestedBoxes(paper)).toEqual([])
    for (const ul of paper.querySelectorAll('ul')) expect(classes(ul)).toContain('list-none')
  })
})

describe('AC-2564.1: 원장님별 치료율 장 — 절 제목 · 표', () => {
  it('AC-2564.1: 절 제목 h5 = 원장님별 치료율 + 작은 글, 표는 머리 두 줄(원장님 rowSpan 2 + 묶음 이름 colSpan 2 / 묶음마다 신환 · 재진, 바탕 bg-accent-soft)', () => {
    const { view, rate } = both(2)
    const paper = draw(view, rate)
    const section = one(paper, 'rates')
    expect(section.getAttribute('aria-label')).toBe('원장님별 치료율')
    const head = within(section).getByRole('heading', { level: 5 })
    expect(head.textContent).toBe('원장님별 치료율 신환·재진 가운데 그날 그 묶음을 받은 비율')
    expect(head.querySelector('small')!.textContent).toBe(rate.sub)
    const table = section.querySelector('table')!
    expect(classes(table)).toContain('tabular-nums')
    const [top, second] = [...table.querySelectorAll('thead tr')] as [HTMLElement, HTMLElement]
    const topCells = [...top.querySelectorAll('th')]
    expect(topCells.map((th) => th.textContent)).toEqual(['원장님', 'block', '도수', '충격파'])
    expect(topCells[0]!.getAttribute('rowspan')).toBe('2')
    for (const th of topCells.slice(1)) expect(th.getAttribute('colspan')).toBe('2')
    const subCells = [...second.querySelectorAll('th')]
    expect(subCells.map((th) => th.textContent)).toEqual(['신환', '재진', '신환', '재진', '신환', '재진'])
    for (const th of [...topCells, ...subCells]) expect(classes(th)).toContain('bg-accent-soft')
  })

  it('AC-2564.1: 몸 줄 = 보기 줄 차례. 원장님 줄마다 색 점(원장님 색) + 이름, 마지막 병원 전체 줄은 굵고 위 선(색 점 없음)', () => {
    const { view, rate } = both(3)
    const paper = draw(view, rate)
    const rows = [...one(paper, 'rates').querySelectorAll('tbody tr')] as HTMLElement[]
    expect(rows).toHaveLength(rate.rows.length)
    expect(rows.map((tr) => tr.querySelector('td')!.textContent)).toEqual(['가나 원장', '다라 원장', '마바 원장', '병원 전체'])
    rate.rows.forEach((row, r) => {
      const name = rows[r]!.querySelector('td')!
      if (row.total) {
        expect(parts(name, 'dot')).toHaveLength(0)
        for (const td of rows[r]!.querySelectorAll('td')) expect(classes(td)).toEqual(expect.arrayContaining(['font-semibold', 'border-t']))
      } else {
        expect(classes(one(name, 'dot'))).toContain(CAT[row.color % CAT.length])
      }
    })
    expect(rate.rows.map((row) => row.color).slice(0, 3)).toEqual([0, 1, 2])
  })

  it('AC-2564.1: 칸마다 비율(굵게) 아래 작은 글(분자/분모, text-st-muted · 9px), 칸이 없으면 – 하나뿐(작은 글 없음)', () => {
    const { view, rate } = both(2)
    const paper = draw(view, rate)
    const rows = [...one(paper, 'rates').querySelectorAll('tbody tr')] as HTMLElement[]
    rate.rows.forEach((row, r) => {
      const cells = parts(rows[r]!, 'rate-cell')
      expect(cells).toHaveLength(row.cells.length)
      expect(cells).toHaveLength(6)
      row.cells.forEach((cell, k) => {
        const td = cells[k]!
        const value = one(td, 'rate-value')
        expect(value.textContent).toBe(cell.text)
        expect(classes(value)).toContain('font-semibold')
        const sub = parts(td, 'rate-sub')
        if (cell.sub === null) {
          expect(sub).toHaveLength(0)
          expect(td.textContent).toBe('–')
        } else {
          expect(sub).toHaveLength(1)
          expect(sub[0]!.textContent).toBe(cell.sub)
          expect(classes(sub[0]!)).toContain('text-st-muted')
          expect(sub[0]!.style.fontSize).toBe('9px')
          expect(td.textContent).toBe(`${cell.text}${cell.sub}`)
        }
      })
    })
    // 가나 원장 block 신환 = 20/40, 충격파(그 달 없음)는 –
    const first = parts(rows[0]!, 'rate-cell')
    expect(first[0]!.textContent).toBe('50.0%20/40')
    expect(first[4]!.textContent).toBe('–')
    expect(first[5]!.textContent).toBe('–')
    // 병원 전체 재진 = 1,015/2,406(천 단위 쉼표)
    expect(parts(rows[2]!, 'rate-cell')[1]!.textContent).toBe('42.2%1,015/2,406')
  })

  it('AC-2564.1: 표 아래 글 = 보기 note(text-st-muted · 9.5px), 아래 선과 쪽 번호만 있고 계산 글은 없다', () => {
    const { view, rate } = both(2)
    const paper = draw(view, rate)
    const note = one(paper, 'rate-note')
    expect(note.textContent).toBe(rate.note)
    expect(classes(note)).toContain('text-st-muted')
    expect(note.style.fontSize).toBe('9.5px')
    const foot = one(paper, 'foot')
    expect(classes(foot)).toEqual(expect.arrayContaining(['border-t', 'border-st-line']))
    expect(foot.textContent).toBe(`${injSheetCount(view)} / ${injSheetCount(view)}`)
    expect(paper.textContent).not.toContain('계산:')
    expect(paper.textContent).not.toContain(view.foot)
  })
})

describe('AC-2564.2 · AC-2595.2: 원장님별 치료율 장의 쪽 번호 = 함께 담기(원장님 둘 이하)면 그 달 마지막 {N} / {N}, 셋 이상이면 {N−1} / {N}', () => {
  it.each([
    [0, '3 / 3'],
    [1, '3 / 3'],
    [2, '3 / 3'],
    [3, '5 / 6'],
    [4, '5 / 6'],
    [5, '6 / 7'],
    [6, '6 / 7'],
    [9, '7 / 8'],
  ])('AC-2564.2 · AC-2595.2: 원장님 %i명이면 %s', (n, no) => {
    const { view, rate } = both(n)
    expect(one(draw(view, rate), 'foot').lastElementChild!.textContent).toBe(no)
  })
})
