// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nestedBoxes } from '@/testing/boxes'
import type { InjCell, InjFate, InjFee, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import { InjComparePaper, InjWeekPaper } from './InjWeekPaper'
import { INJ_BADGE, INJ_KPI_LEAD, injPaper, lineText, type InjPaperView, type InjTd } from './injWeekText'

// 주차별 치료 현황 종이 두 장 그림 (spec inj-week REQ-8403 · REQ-8405, treat-week REQ-1901 · REQ-1904 · REQ-1905, 시안 docs/mockups/treat-week 2판 .paper).
// 글자·숫자는 injPaper가 만든 보기 그대로인지, 색·막대·그래프·쪽 번호를 어떻게 입히는지만 본다(글자 셈은 injWeekText 시험).
// 이름·숫자는 모두 시험 안에서 지은 가짜다. 2026년 11월: 1일이 일요일 → 주차 11/1~7 · 8~14 · 15~21 · 22~28 · 29~30

/** once(1회 신환)는 줄 때만 칸에 싣는다(옛 저장본에는 없다) */
const c = (days: number, fresh: number, freshInj: number, again: number, againInj: number, amount: number, once?: number): InjCell => ({
  days,
  fresh,
  freshInj,
  again,
  againInj,
  amount,
  ...(once === undefined ? {} : { once }),
})
const bare = (cell: InjCell): InjCell => c(cell.days, cell.fresh, cell.freshInj, cell.again, cell.againInj, cell.amount)
/** 1회 신환을 세기 전 옛 장: 모든 칸에서 once를 뺀다 */
const oldMonth = (m: InjWeekMonth): InjWeekMonth => ({
  ...m,
  doctors: m.doctors.map((d) => ({ ...d, weeks: d.weeks.map((w) => (w === null ? null : bare(w))), total: bare(d.total) })),
  total: bare(m.total),
})
const NOV_WEEKS = [
  { from: '2026-11-01', to: '2026-11-07', loaded: true },
  { from: '2026-11-08', to: '2026-11-14', loaded: true },
  { from: '2026-11-15', to: '2026-11-21', loaded: true },
  { from: '2026-11-22', to: '2026-11-28', loaded: true },
  { from: '2026-11-29', to: '2026-11-30', loaded: true },
]
// 김하늘: 1주차 신환 12 중 9(75%) · 2주차 신환 8(흐림) · 4주차 재진 9(흐림) · 5주차 신환 0(분모 0). 1회 신환 3/9(흐림) · 2/8 · 6/12 · 5/7 · 0/0 → 16/36
const KIM = {
  name: '김하늘 원장',
  weeks: [
    c(5, 12, 9, 200, 160, 10_000_000, 3),
    c(6, 8, 8, 240, 180, 12_000_000, 2),
    c(6, 15, 12, 240, 180, 12_345_679, 6),
    c(6, 10, 7, 9, 3, 5_000_000, 5),
    c(2, 0, 0, 60, 30, 3_000_000, 0),
  ],
  total: c(25, 45, 36, 749, 553, 42_345_679, 16),
}
const PARK = {
  name: '박바다 원장',
  weeks: [c(5, 3, 2, 20, 10, 2_000_000, 1), c(6, 4, 3, 30, 15, 3_000_000, 3), c(6, 5, 4, 40, 30, 4_000_000, 2), c(6, 6, 5, 50, 40, 5_000_000, 0), c(2, 2, 1, 10, 5, 1_000_000, 1)],
  total: c(25, 20, 15, 150, 100, 15_000_000, 7),
}
const NOV: InjWeekMonth = { month: '2026-11', from: '2026-11-01', to: '2026-11-30', last: '2026-11-30', weeks: NOV_WEEKS, doctors: [KIM, PARK], total: c(26, 65, 51, 899, 653, 57_345_679, 23) }
const OCT: InjWeekMonth = {
  month: '2026-10',
  from: '2026-10-01',
  to: '2026-10-31',
  last: '2026-10-31',
  weeks: [],
  doctors: [
    { name: '박바다 원장', weeks: [], total: c(25, 20, 16, 150, 105, 10_000_000, 8) },
    { name: '김하늘 원장', weeks: [], total: c(25, 40, 28, 750, 525, 40_000_000, 10) },
  ],
  total: c(30, 60, 45, 900, 630, 50_000_000, 18),
}
// 앞 달이 더 높음: 신환치료율·재진치료율·1회 신환율·일평균 ▼, 하루 재진 ▲
const OCT_HIGH: InjWeekMonth = { ...OCT, total: c(30, 60, 55, 900, 800, 90_000_000, 30) }
// 11월 14일까지만 불러옴: 3~5주차는 불러오지 않음
const PARTIAL: InjWeekMonth = {
  ...NOV,
  to: '2026-11-14',
  weeks: NOV_WEEKS.map((w, k) => ({ ...w, loaded: k < 2 })),
  doctors: [KIM, PARK].map((d) => ({ ...d, weeks: d.weeks.map((w, k) => (k < 2 ? w : null)) })),
}
const ONE: InjWeekMonth = { ...NOV, doctors: [KIM], total: KIM.total }
const FATES: InjFate[] = [
  { name: '김하늘 원장', cohort: 40, same: 23, other: 3, none: 14, waiting: 5 },
  { name: '박바다 원장', cohort: 20, same: 5, other: 1, none: 14, waiting: 0 },
]
// 평균 80,000 · 45,002 · 60,000 · 65,000 → 김하늘 +34,998원(치료한 날이 더), 박바다 −5,000원(안 한 날이 더)
const FEES: InjFee[] = [
  { name: '김하늘 원장', inj: { n: 500, amount: 40_000_000 }, plain: { n: 200, amount: 9_000_500 } },
  { name: '박바다 원장', inj: { n: 100, amount: 6_000_000 }, plain: { n: 50, amount: 3_250_000 } },
]
const page = (month: InjWeekMonth, previous: InjWeekMonth | null, more: Partial<Pick<InjWeekPage, 'fates' | 'fees'>> = {}): InjWeekPage => ({ month, previous, fates: FATES, fees: FEES, ...more })
// 묶음 이름에 '주사'가 없다(AC-1901.4)
const CTX = { hospitalName: '샘플정형외과', groupName: '도수', loadedOn: '2026-12-03', note: '' }
const viewOf = (p: InjWeekPage = page(NOV, OCT), note = '') => injPaper(p, { ...CTX, note })

const drawFirst = (view: InjPaperView = viewOf()) => render(<InjWeekPaper view={view} />).container.querySelector('article')!
const drawSecond = (view: InjPaperView = viewOf()) => render(<InjComparePaper view={view} />).container.querySelector('article')!
const parts = (root: Element, name: string) => [...root.querySelectorAll(`[data-part="${name}"]`)] as HTMLElement[]
const one = (root: Element, name: string) => parts(root, name)[0]!
const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)
const percent = (width: number) => `${Math.round(width * 10_000) / 100}%`
const tdText = (td: InjTd) => `${td.lead ?? ''}${td.text}`
// 원장님 색 열 가지(stats-board AC-10048.3) — 장의 원장님 줄 차례 k mod 10
const CAT = Array.from({ length: 10 }, (_, k) => `bg-st-doc-${k + 1}`)

afterEach(cleanup)

describe('AC-8403.1: 1장 머리 띠 · 쪽 번호', () => {
  it('AC-1901.2 · AC-8403.1: 종이는 인쇄 표시 article이고 머리는 단색 남색 띠(흰 글, 그라데이션 없음)에 제목 h4 · 꼬리표 넷(흰색 옅은 바탕 둥근 끝)이다', () => {
    const view = viewOf()
    const paper = drawFirst(view)
    expect(paper.hasAttribute('data-print-inj')).toBe(true)
    expect(paper.getAttribute('aria-label')).toBe('2026년 11월 주차별 치료 현황')
    const band = one(paper, 'band')
    expect(classes(band)).toEqual(expect.arrayContaining(['bg-st-ink', 'text-surface']))
    expect(band.outerHTML).not.toMatch(/bg-linear|bg-gradient|from-|via-|gradient/)
    expect(within(band).getByRole('heading', { level: 4 }).textContent).toBe('2026년 11월 주차별 치료 현황')
    const chips = parts(band, 'chip')
    expect(chips.map((chip) => chip.textContent)).toEqual(['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 2명 통합', '치료 묶음: 도수'])
    for (const chip of chips) expect(classes(chip)).toEqual(expect.arrayContaining(['rounded-full', 'bg-surface/15']))
  })

  it('AC-8403.1: 오른쪽은 흰 테두리 MONTHLY REPORT 표 · 통계 보고서 글 · 불러온 날이고, 종이 아래 계산 글 오른쪽에 쪽 번호 1 / 3(AC-2564.2 원장님별 치료율 장까지 세 장)', () => {
    const view = viewOf()
    const paper = drawFirst(view)
    const right = one(paper, 'band-right')
    const badge = one(right, 'badge')
    expect(badge.textContent).toBe(INJ_BADGE)
    expect(classes(badge)).toEqual(expect.arrayContaining(['border', 'border-surface/60']))
    expect(right.textContent).toBe(`${INJ_BADGE}통계 보고서 · 비트 숫자로 저절로 계산2026-12-03 불러옴`)
    const foot = one(paper, 'foot')
    expect(foot.children[0]!.textContent).toBe(view.foot)
    expect(foot.children[1]!.textContent).toBe('1 / 3')
  })

  it('AC-8403.1: 종이 안에 상자 안 상자가 없고 글자는 10~11px 바탕이다', () => {
    const paper = drawFirst()
    expect(nestedBoxes(paper)).toEqual([])
    expect(paper.style.fontSize).toBe('10.5px')
  })

  it('AC-8403.1 · AC-8405.1: 두 장 모두 목록(ul)에 브라우저 글머리 점이 없다(list-none — 앱 기본 초기화는 글머리를 지우지 않음)', () => {
    for (const paper of [drawFirst(), drawSecond()]) {
      const lists = [...paper.querySelectorAll('ul')]
      expect(lists.length).toBeGreaterThan(0)
      for (const ul of lists) expect(classes(ul)).toContain('list-none')
    }
  })
})

describe('AC-8403.5: 총평 줄 점', () => {
  it('AC-8403.5: 총평 줄마다 앞에 accent 작은 점(시안 3판)이 있다', () => {
    const review = one(drawFirst(), 'review')
    const items = [...review.querySelectorAll('li')]
    expect(items.length).toBeGreaterThan(0)
    for (const li of items) expect(classes(li.querySelector('[data-part="review-dot"]')!)).toEqual(expect.arrayContaining(['bg-accent', 'rounded-full']))
  })
})

describe('AC-1904.5 · AC-8403.2: 요약 칸 일곱', () => {
  it('AC-1904.5 · AC-1904.1 · AC-8403.2: 칸 일곱이 한 줄(일곱 칸 격자)이고 칸마다 이름 · 값 · 전월 대비 글 + 둥근 꼬리표, 왼쪽에 accent 세로 줄이 있다(네 변 테두리 없음)', () => {
    const view = viewOf()
    const kpis = parts(drawFirst(view), 'kpi')
    expect(kpis).toHaveLength(7)
    const grid = kpis[0]!.parentElement!
    expect(classes(grid)).toEqual(expect.arrayContaining(['grid', 'grid-cols-7']))
    expect(classes(grid)).not.toContain('grid-cols-6')
    expect([...grid.children]).toEqual(kpis)
    kpis.forEach((kpi, i) => {
      const k = view.kpis[i]!
      expect(one(kpi, 'kpi-label').textContent).toBe(k.label)
      expect(one(kpi, 'kpi-value').textContent).toBe(k.value)
      expect(one(kpi, 'kpi-delta').textContent).toBe(`${INJ_KPI_LEAD}${k.delta.text}`)
      expect(classes(one(kpi, 'pill'))).toContain('rounded-full')
      expect(classes(one(kpi, 'kpi-bar'))).toContain('bg-accent')
      expect(classes(kpi)).not.toContain('border')
    })
    expect(kpis.map((kpi) => one(kpi, 'kpi-label').textContent)).toEqual(['병원 신환 도수 치료율', '병원 재진 도수 치료율', '병원 1회 신환율', '하루 재진', '일평균 진료비', '1회 진료비', '병원 총 진료비'])
    expect(one(kpis[2]!, 'kpi-value').textContent).toBe('45.1%')
    expect(one(kpis[2]!, 'kpi-delta').textContent).toBe('전월 대비 ▲ 5.1%p')
    expect(classes(one(kpis[2]!, 'pill'))).toEqual(expect.arrayContaining(['bg-st-up-soft', 'text-st-up']))
  })

  it('AC-1904.1 · AC-1904.5: 집계 중이면 셋째 칸 이름 병원 1회 신환율 (집계 중) · 대비 – (이번 달은 말일 뒤에 굳어요)(회색 꼬리표)', () => {
    const third = parts(drawFirst(viewOf(page(PARTIAL, OCT))), 'kpi')[2]!
    expect(one(third, 'kpi-label').textContent).toBe('병원 1회 신환율 (집계 중)')
    expect(one(third, 'kpi-delta').textContent).toBe('전월 대비 – (이번 달은 말일 뒤에 굳어요)')
    expect(classes(one(third, 'pill'))).toEqual(expect.arrayContaining(['bg-st-line', 'text-cat-5']))
  })

  it('AC-8403.2: ▲ = st-up-soft 바탕 · st-up 글(빨강), ▼ = accent-soft 바탕 · accent-strong 글(파랑), 그 밖(– · ＝) = st-line 바탕 · cat-5 글', () => {
    const view = viewOf(page(NOV, OCT_HIGH))
    const pills = parts(drawFirst(view), 'kpi').map((kpi) => one(kpi, 'pill'))
    expect(view.kpis.map((k) => k.delta.dir)).toEqual(['down', 'down', 'down', 'up', 'down', 'down', 'down'])
    expect(classes(pills[3]!)).toEqual(expect.arrayContaining(['bg-st-up-soft', 'text-st-up']))
    expect(classes(pills[2]!)).toEqual(expect.arrayContaining(['bg-accent-soft', 'text-accent-strong']))
    expect(classes(pills[0]!)).toEqual(expect.arrayContaining(['bg-accent-soft', 'text-accent-strong']))
    expect(classes(pills[0]!)).not.toContain('text-cat-3')
    cleanup()
    const none = parts(drawFirst(viewOf(page(NOV, null))), 'kpi').map((kpi) => one(kpi, 'pill'))
    for (const pill of none) {
      expect(pill.textContent).toBe('–')
      expect(classes(pill)).toEqual(expect.arrayContaining(['bg-st-line', 'text-cat-5']))
    }
  })
})

describe('AC-8403.3 · AC-8403.4: 원장님 표', () => {
  it('AC-1904.5 · AC-1904.2 · AC-8403.3: 원장님마다 머리 = 색 점(줄 차례 st-doc) + 굵은 이름 + · M월 글(h5)과 오른쪽 두 값(값 600), 표 머리 열넷(accent-soft 바탕)', () => {
    const view = viewOf()
    const rooms = parts(drawFirst(view), 'room')
    expect(rooms).toHaveLength(2)
    rooms.forEach((room, i) => {
      const r = view.rooms[i]!
      expect(within(room).getByRole('heading', { level: 5 }).textContent).toBe(r.title)
      expect(classes(one(room, 'dot'))).toContain(CAT[r.color])
      expect(parts(room, 'stat').map((s) => s.textContent)).toEqual(r.stats.map((s) => `${s.label} ${s.value}`))
      for (const stat of parts(room, 'stat')) expect(classes(stat.querySelector('em')!)).toContain('font-semibold')
      const heads = [...room.querySelectorAll('th')]
      expect(heads).toHaveLength(14)
      expect(heads.map((th) => th.textContent)).toEqual([...r.columns])
      expect(heads.map((th) => th.textContent)).toEqual(['구분', '진료일수', '신환', '신환 치료', '신환치료율', '신환 전주 대비', '1회 신환', '1회 신환율', '재진', '재진 치료', '재진치료율', '재진 전주 대비', '총 진료비', '일평균 진료비'])
      for (const th of heads) expect(classes(th)).toContain('bg-accent-soft')
    })
    expect(view.rooms.map((r) => r.color)).toEqual([0, 1])
  })

  it('AC-1904.5 · AC-8403.3: 주차 줄 · 총합 줄 칸 글(열넷)은 보기 그대로이고, 짝수 줄 st-canvas 줄무늬 · 총합 줄 accent-soft 바탕과 위 선 · 대비는 방향 색이다', () => {
    const view = viewOf()
    const room = parts(drawFirst(view), 'room')[0]!
    const rows = [...room.querySelectorAll('tbody tr')]
    const r = view.rooms[0]!
    expect(rows.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))).toEqual(r.rows.map((row) => (row.kind === 'wait' ? [row.label, row.text] : row.cells.map(tdText))))
    for (const tr of rows) expect(tr.querySelectorAll('td')).toHaveLength(14)
    for (const tr of rows.slice(0, -1)) expect(classes(tr)).toContain('even:bg-st-canvas')
    const total = rows.at(-1)!
    for (const td of total.querySelectorAll('td')) expect(classes(td)).toEqual(expect.arrayContaining(['bg-accent-soft', 'border-t', 'font-semibold']))
    // 총합 줄 신환 전월 대비: 전월 (▲ 5.0%p) — '전월 '은 색 밖, 대비 글만 색
    const lastMonth = total.querySelectorAll('td')[5]!
    expect(lastMonth.textContent).toBe('전월 (▲ 10.0%p)')
    expect(classes(lastMonth.querySelector('span')!)).toContain('text-st-up')
    expect(lastMonth.querySelector('span')!.textContent).toBe('(▲ 10.0%p)')
  })

  it('AC-1904.2 · AC-8403.3: 불러오지 않은 주차는 머리 칸 + 열세 칸을 잇는 아직 불러오지 않았어요 한 칸이다', () => {
    const room = parts(drawFirst(viewOf(page(PARTIAL, OCT))), 'room')[0]!
    const wait = [...room.querySelectorAll('tbody tr')][2]!
    const cells = [...wait.querySelectorAll('td')]
    expect(cells.map((td) => td.textContent)).toEqual(['3주차 (11/15~11/21)', '아직 불러오지 않았어요'])
    expect(cells[1]!.getAttribute('colspan')).toBe('13')
    expect(classes(cells[1]!)).toContain('text-left') // 시안 3판: 머리 칸 바로 옆에서 시작
  })

  it('AC-1904.5 · AC-8403.4: 치료율 칸 안 글 뒤에 원장님 색 막대(폭 = 치료율), 흐린 칸은 흐린 글씨 · 더 옅은 막대, – 이면 막대 없음', () => {
    const view = viewOf()
    const rooms = parts(drawFirst(view), 'room')
    const rowsOf = (i: number) => [...rooms[i]!.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')])
    const kim = rowsOf(0)
    // 1주차 신환치료율 9/12 = 75.0%
    const first = kim[0]![4]!
    const bar = first.querySelector('[data-bar]') as HTMLElement
    expect(bar.style.width).toBe('75%')
    expect(classes(bar)).toEqual(expect.arrayContaining(['bg-st-doc-1', 'opacity-15']))
    expect(first.textContent).toBe('75.0%')
    expect(classes(first)).toContain('font-semibold')
    // 2주차 신환 8(흐림): 흐린 글씨 · 더 옅은 막대
    const thin = kim[1]![4]!
    expect(classes(thin)).toEqual(expect.arrayContaining(['font-normal', 'text-st-muted']))
    expect(classes(thin.querySelector('[data-bar]')!)).toContain('opacity-5')
    // 5주차 신환 0: – · 막대 없음
    expect(kim[4]![4]!.textContent).toBe('–')
    expect(kim[4]![4]!.querySelector('[data-bar]')).toBeNull()
    // 박바다는 둘째 색(재진치료율 칸)
    expect(classes(rowsOf(1)[0]![10]!.querySelector('[data-bar]')!)).toContain('bg-st-doc-2')
    // 총합 줄은 막대 없음
    expect(kim.at(-1)!.some((td) => td.querySelector('[data-bar]') !== null)).toBe(false)
  })

  it('AC-1904.5 · AC-1904.2: 1회 신환율 칸도 치료율 칸과 같은 꼴 — 원장님 색 막대(폭 = 율), 신환 치료 10건보다 적으면 흐림, 총합 줄은 막대 없음', () => {
    const view = viewOf()
    const rooms = parts(drawFirst(view), 'room')
    const rowsOf = (i: number) => [...rooms[i]!.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')])
    const kim = rowsOf(0)
    // 1주차 1회 신환 3/9 = 33.3%(신환 치료 9 → 흐림)
    const thin = kim[0]![7]!
    expect(thin.textContent).toBe('33.3%')
    expect(kim[0]![6]!.textContent).toBe('3')
    expect((thin.querySelector('[data-bar]') as HTMLElement).style.width).toBe('33.33%')
    expect(classes(thin)).toEqual(expect.arrayContaining(['font-normal', 'text-st-muted']))
    expect(classes(thin.querySelector('[data-bar]')!)).toEqual(expect.arrayContaining(['bg-st-doc-1', 'opacity-5']))
    // 3주차 6/12 = 50.0%(굵게 · 옅은 막대 15)
    const bold = kim[2]![7]!
    expect(bold.textContent).toBe('50.0%')
    expect(classes(bold)).toContain('font-semibold')
    expect((bold.querySelector('[data-bar]') as HTMLElement).style.width).toBe('50%')
    expect(classes(bold.querySelector('[data-bar]')!)).toEqual(expect.arrayContaining(['bg-st-doc-1', 'opacity-15']))
    // 5주차 신환 치료 0: – · 막대 없음
    expect(kim[4]![7]!.textContent).toBe('–')
    expect(kim[4]![7]!.querySelector('[data-bar]')).toBeNull()
    // 박바다 막대는 둘째 색
    expect(classes(rowsOf(1)[0]![7]!.querySelector('[data-bar]')!)).toContain('bg-st-doc-2')
    // 총합 줄: 수 · 율 글만
    expect([kim.at(-1)![6]!.textContent, kim.at(-1)![7]!.textContent]).toEqual(['16', '44.4%'])
    // 한 주차 줄의 막대는 율 칸 셋
    expect(kim[0]!.filter((td) => td.querySelector('[data-bar]') !== null)).toHaveLength(3)
  })

  it('AC-1904.2: 옛 저장본(once 없음)은 1회 신환 두 칸 모두 – · 막대 없음', () => {
    const room = parts(drawFirst(viewOf(page(oldMonth(NOV), oldMonth(OCT)))), 'room')[0]!
    const rows = [...room.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')])
    for (const row of rows) {
      expect([row[6]!.textContent, row[7]!.textContent]).toEqual(['–', '–'])
      expect(row[7]!.querySelector('[data-bar]')).toBeNull()
    }
  })
})

describe('AC-8403.5: 총평', () => {
  it('AC-8403.5: 왼쪽 accent 줄 상자(옅은 파랑 바탕)에 제목 · 줄마다 보기 글 · 대비는 방향 색 · 직접 쓴 말', () => {
    const view = viewOf(page(PARTIAL, OCT), '재진 상담 문구 다시 정하기')
    const review = one(drawFirst(view), 'review')
    expect(classes(review)).toEqual(expect.arrayContaining(['border-l-3', 'border-accent', 'bg-accent-soft/50']))
    expect(classes(review)).not.toContain('border')
    expect(within(review).getByRole('heading', { level: 5 }).textContent).toBe('이달의 총평 · 11월')
    expect(within(review).getAllByRole('listitem').map((li) => li.textContent)).toEqual(view.review.lines.map(lineText))
    expect(view.review.lines).toHaveLength(3)
    const up = [...review.querySelectorAll('li span')].find((s) => s.textContent?.startsWith('(▲'))!
    expect(classes(up)).toContain('text-st-up')
    expect(one(review, 'mine').textContent).toBe('직접 쓴 말: 재진 상담 문구 다시 정하기')
  })

  it('AC-8403.5: 쓴 말이 비었으면 직접 쓴 말 줄이 없다', () => {
    expect(parts(drawFirst(viewOf()), 'mine')).toEqual([])
  })
})

describe('AC-8403.3 · AC-8403.7: 같은 이름 원장님 둘', () => {
  it('AC-8403.3 · AC-8403.7: 다른 코드가 같은 이름이어도 표 둘이 따로 그려지고(열쇠 겹침 경고 없음) 그래프 선·범례 색은 표 색 점과 같다', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const twin: InjWeekMonth = { ...NOV, doctors: [KIM, { ...PARK, name: KIM.name }] }
    const view = viewOf(page(twin, null, { fates: [], fees: [] }))
    const paper = drawFirst(view)
    expect(parts(paper, 'room')).toHaveLength(2)
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
    const rooms = view.rooms.map((room) => room.color)
    expect(rooms).toEqual([0, 0])
    const lines = [...parts(paper, 'chart')[0]!.querySelectorAll('polyline')]
    expect(lines.map((line) => classes(line).find((name) => name.startsWith('stroke-st-doc-')))).toEqual(['stroke-st-doc-1', 'stroke-st-doc-1'])
    const legendDots = parts(parts(paper, 'chart')[0]!, 'legend-item').map((item) => classes(item.querySelector('[data-part="dot"]')!).find((name) => name.startsWith('bg-st-doc-')))
    expect(legendDots).toEqual(['bg-st-doc-1', 'bg-st-doc-1'])
  })
})

describe('AC-8403.7: 그래프 넷', () => {
  it('AC-8403.7: SVG 넷(role img · aria-label = 그래프 이름) · 머리 오른쪽 범례(색 점 + 원 장 뺀 이름) · 가로축 N주 · 세로 눈금 셋', () => {
    const view = viewOf()
    const paper = drawFirst(view)
    const charts = parts(paper, 'chart')
    expect(charts).toHaveLength(4)
    charts.forEach((chart, i) => {
      const svg = within(chart).getByRole('img', { name: view.charts[i]!.name })
      expect(svg.tagName.toLowerCase()).toBe('svg')
      expect(within(chart).getByRole('heading', { level: 5 }).textContent).toBe(view.charts[i]!.name)
      const legend = parts(chart, 'legend-item')
      expect(legend.map((item) => item.textContent)).toEqual(['김하늘', '박바다'])
      expect(classes(one(legend[0]!, 'dot'))).toContain('bg-st-doc-1')
      expect(classes(one(legend[1]!, 'dot'))).toContain('bg-st-doc-2')
      const texts = [...svg.querySelectorAll('text')].map((t) => t.textContent)
      expect(texts).toEqual([...view.charts[i]!.ticks, '1주', '2주', '3주', '4주', '5주'])
    })
    expect(parts(paper, 'chart').map((chart) => chart.querySelector('svg')!.getAttribute('aria-label'))).toEqual(['신환 도수 치료율 추이', '재진 도수 치료율 추이', '일평균 진료비 추이', '주차별 총 진료비'])
  })

  it('AC-8403.7: 앞 셋은 원장님마다 선(원장님 색) + 흰 속 점, 값이 없는 주는 점이 없다', () => {
    const view = viewOf()
    const svg = parts(drawFirst(view), 'chart')[0]!.querySelector('svg')!
    const lines = [...svg.querySelectorAll('polyline')]
    expect(lines).toHaveLength(2)
    expect(classes(lines[0]!)).toContain('stroke-st-doc-1')
    expect(classes(lines[1]!)).toContain('stroke-st-doc-2')
    // 김하늘 신환치료율: 5주차 분모 0 → 점 넷, 박바다 점 다섯
    const dots = [...svg.querySelectorAll('circle')]
    expect(dots).toHaveLength(9)
    for (const dot of dots) expect(classes(dot)).toContain('fill-surface')
    expect(lines[0]!.getAttribute('points')!.trim().split(/\s+/)).toHaveLength(4)
  })

  it('AC-8403.7: 주차별 총 진료비는 주차마다 원장님 막대를 나란히 세우고, 불러오지 않은 주차는 점·막대가 없다', () => {
    const full = parts(drawFirst(viewOf()), 'chart')[3]!.querySelector('svg')!
    const bars = [...full.querySelectorAll('rect')]
    expect(bars).toHaveLength(10)
    expect(bars.filter((bar) => classes(bar).includes('fill-st-doc-1'))).toHaveLength(5)
    expect(bars.filter((bar) => classes(bar).includes('fill-st-doc-2'))).toHaveLength(5)
    expect(full.querySelectorAll('polyline')).toHaveLength(0)
    cleanup()
    const partial = parts(drawFirst(viewOf(page(PARTIAL, OCT))), 'chart')
    expect(partial[3]!.querySelectorAll('rect')).toHaveLength(4)
    expect(partial[0]!.querySelectorAll('circle')).toHaveLength(4)
  })

  it('AC-8403.7: 1장에는 원장님 나란히 표가 없다(2장으로 옮김)', () => {
    drawFirst()
    expect(screen.queryByRole('heading', { name: /원장님 나란히/ })).toBeNull()
  })
})

describe('AC-5703.3: 주차별 총 진료비 막대는 주차 칸 가운데에 나란히 — 모든 막대가 그림 영역 안(bar-scale)', () => {
  // 그림판 W 250 · 왼쪽 눈금 L 32 · 오른쪽 여백 10 → 그림 영역 x 32 ~ 240
  const W = 250
  const L = 32
  const span = W - L - 10
  const r1 = (v: number) => Math.round(v * 10) / 10
  const num = (el: Element, name: string) => Number(el.getAttribute(name))
  const svgOf = (view: InjPaperView, k: number) => parts(drawFirst(view), 'chart')[k]!.querySelector('svg')!
  const weekXs = (svg: Element) => [...svg.querySelectorAll('text')].filter((t) => /^\d+주$/.test(t.textContent ?? '')).map((t) => num(t, 'x'))
  // 막대 그래프 자료만 바꾼 보기(주 n개 · 원장님 docs명, 값은 눈금 안)
  const withBars = (n: number, docs: number): InjPaperView => {
    const view = viewOf()
    return {
      ...view,
      charts: view.charts.map((chart, k) =>
        k === 3
          ? {
              ...chart,
              weeks: Array.from({ length: n }, (_, w) => `${w + 1}주`),
              series: Array.from({ length: docs }, (_, d) => Array.from({ length: n }, (_, w) => (chart.top * (1 + ((w + d) % 4))) / 5)),
            }
          : chart,
      ),
    }
  }
  const expectInside = (rects: Element[], name: string) => {
    for (const rect of rects) {
      expect(num(rect, 'x'), name).toBeGreaterThanOrEqual(L)
      expect(num(rect, 'x') + num(rect, 'width'), name).toBeLessThanOrEqual(W - 10)
    }
  }

  it('AC-5703.3: 5주 · 원장님 둘 — 막대마다 x ≥ 32 · x + width ≤ 240, 폭 = min(14, 208 ÷ 5 ÷ 3) − 1.5', () => {
    const rects = [...svgOf(viewOf(), 3).querySelectorAll('rect')]
    expect(rects).toHaveLength(10)
    expectInside(rects, '5주 · 둘')
    for (const rect of rects) expect(num(rect, 'width')).toBe(r1(Math.min(14, span / 5 / 3) - 1.5))
  })

  it('AC-5703.3: 가로축 N주 글은 칸 가운데 xb(k) = 32 + 208·(k + 0.5)/n이고, 그 주 원장님 막대 묶음의 가운데다', () => {
    const svg = svgOf(viewOf(), 3)
    const xs = weekXs(svg)
    expect(xs).toEqual([0, 1, 2, 3, 4].map((k) => r1(L + (span * (k + 0.5)) / 5)))
    // 막대 차례: 원장님마다 주 다섯(김하늘 0~4 · 박바다 5~9)
    const rects = [...svg.querySelectorAll('rect')]
    xs.forEach((x, k) => {
      const group = [rects[k]!, rects[5 + k]!]
      const left = Math.min(...group.map((rect) => num(rect, 'x')))
      const right = Math.max(...group.map((rect) => num(rect, 'x') + num(rect, 'width')))
      expect(x, `${k + 1}주`).toBeGreaterThan(left)
      expect(x, `${k + 1}주`).toBeLessThan(right)
      expect(Math.abs((left + right) / 2 - x), `${k + 1}주`).toBeLessThanOrEqual(1)
    })
  })

  it.each([
    [1, 2],
    [6, 2],
    [6, 4],
    [4, 5],
  ])('AC-5703.3: 주 %i개 · 원장님 %i명이어도 모든 막대가 그림 영역(32 ~ 240) 안이다', (n, docs) => {
    const svg = svgOf(withBars(n, docs), 3)
    const rects = [...svg.querySelectorAll('rect')]
    expect(rects).toHaveLength(n * docs)
    expectInside(rects, `${n}주 · ${docs}명`)
    expect(weekXs(svg)).toEqual(Array.from({ length: n }, (_, k) => r1(L + (span * (k + 0.5)) / n)))
  })

  it('AC-5703.3: 선 그래프 셋은 그대로 — 첫 주가 x 32 · 마지막 주가 x 240(x(k) = 32 + 208·k/(n − 1)), 점도 같은 x', () => {
    const paper = drawFirst()
    const line = [0, 1, 2, 3, 4].map((k) => r1(L + (span * k) / 4))
    expect(line).toEqual([32, 84, 136, 188, 240])
    for (const chart of parts(paper, 'chart').slice(0, 3)) {
      const svg = chart.querySelector('svg')!
      expect(weekXs(svg)).toEqual(line)
      expect(svg.querySelectorAll('rect')).toHaveLength(0)
    }
    // 신환치료율: 김하늘 점 넷(5주차 분모 0) 뒤 박바다 점 다섯
    const dots = [...parts(paper, 'chart')[0]!.querySelectorAll('circle')]
    expect(dots.slice(4).map((dot) => num(dot, 'cx'))).toEqual(line)
  })
})

describe('AC-8405.1: 2장 머리 띠 · 쪽 번호', () => {
  it('AC-8405.1: 2장도 인쇄 표시 article이고 1장과 같은 단색 띠에 제목 원장님 비교 · 꼬리표 넷(통합 없음) · 오른쪽 같음, 계산 글 · 쪽 번호 2 / 3', () => {
    const view = viewOf()
    const paper = drawSecond(view)
    expect(paper.hasAttribute('data-print-inj')).toBe(true)
    expect(paper.getAttribute('aria-label')).toBe('2026년 11월 원장님 비교')
    const band = one(paper, 'band')
    expect(classes(band)).toEqual(expect.arrayContaining(['bg-st-ink', 'text-surface']))
    expect(within(band).getByRole('heading', { level: 4 }).textContent).toBe('2026년 11월 원장님 비교')
    expect(parts(band, 'chip').map((chip) => chip.textContent)).toEqual(['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 2명', '치료 묶음: 도수'])
    expect(one(paper, 'band-right').textContent).toBe(`${INJ_BADGE}통계 보고서 · 비트 숫자로 저절로 계산2026-12-03 불러옴`)
    const foot = one(paper, 'foot')
    expect(foot.children[0]!.textContent).toBe(view.compare.foot)
    expect(foot.children[1]!.textContent).toBe('2 / 3')
    expect(nestedBoxes(paper)).toEqual([])
  })
})

describe('AC-8405.2: 원장님 나란히', () => {
  it('AC-8405.2: 제목 + 작은 글 · 표 머리 · 원장님 칸 앞 색 점 · 몫 칸 글 뒤 작은 막대(폭 = 몫 %) · 전월 대비 방향 색', () => {
    const view = viewOf()
    const side = one(drawSecond(view), 'side')
    const s = view.compare.side!
    expect(within(side).getByRole('heading', { level: 5 }).textContent).toBe('원장님 나란히 · 11월')
    expect([...side.querySelectorAll('th')].map((th) => th.textContent)).toEqual([...s.columns])
    const rows = [...side.querySelectorAll('tbody tr')]
    rows.forEach((tr, i) => {
      const cells = [...tr.querySelectorAll('td')]
      expect(cells.map((td) => td.textContent)).toEqual(s.rows[i]!.cells.map(tdText))
      expect(classes(one(cells[0]!, 'dot'))).toContain(CAT[s.rows[i]!.color])
      for (const k of [1, 2, 5]) {
        const bar = cells[k]!.querySelector('[data-bar]') as HTMLElement
        expect(bar.style.width).toBe(percent(s.rows[i]!.cells[k]!.bar!))
        expect(classes(bar)).toContain(CAT[s.rows[i]!.color])
      }
    })
    // 김하늘 신환 45 / 65 = 69%
    expect((rows[0]!.querySelectorAll('td')[1]!.querySelector('[data-bar]') as HTMLElement).style.width).toBe('69%')
    expect(classes(rows[0]!.querySelectorAll('td')[6]!.querySelector('span')!)).toContain('text-st-up')
  })

  it('AC-8405.2: 원장님이 한 분이면 표가 없다', () => {
    const paper = drawSecond(viewOf(page(ONE, null, { fates: [FATES[0]!], fees: [FEES[0]!] })))
    expect(parts(paper, 'side')).toEqual([])
    expect(within(paper).queryByRole('heading', { name: /원장님 나란히/ })).toBeNull()
  })
})

describe('AC-8405.3: 신환이 다시 왔나', () => {
  it('AC-8405.3 · AC-5703.2: 원장님마다 색 점 + 이름 · 쌓은 막대(같은 원장님 cat-1 · 다른 원장님 map-other-ring · 안 옴 st-line-2, 8% 이상만 글) · 큰 재방문율 · 명수 줄', () => {
    const view = viewOf()
    const fate = one(drawSecond(view), 'fate')
    const f = view.compare.fate
    expect(within(fate).getByRole('heading', { level: 5 }).textContent).toBe('신환이 다시 왔나 · 11월 신환, 첫날 뒤 30일 안')
    const rows = parts(fate, 'fate-row')
    expect(rows).toHaveLength(2)
    rows.forEach((row, i) => {
      const r = f.rows[i]!
      expect(one(row, 'who').textContent).toBe(r.name)
      expect(classes(one(one(row, 'who'), 'dot'))).toContain(CAT[r.color])
      const segs = ['same', 'other', 'none'].map((kind) => one(row, kind))
      segs.forEach((seg, k) => {
        expect(seg.style.width).toBe(percent(r.parts[k]!.width))
        expect(seg.textContent).toBe(r.parts[k]!.label ?? '')
      })
      expect(classes(segs[0]!)).toContain('bg-cat-1')
      expect(classes(segs[1]!)).toContain('bg-map-other-ring')
      expect(classes(segs[2]!)).toContain('bg-st-line-2')
      expect(one(row, 'big').textContent).toBe(`${r.big}${r.bigLabel}`)
      expect(one(row, 'fate-note').textContent).toBe(r.note)
    })
    // AC-5703.2: 조각 폭은 반올림 없는 몫(23 ÷ 40 = 57.5%)이라 세 조각 폭 합이 100%다. 글은 반올림 % 그대로
    expect(one(rows[0]!, 'same').style.width).toBe('57.5%')
    expect(one(rows[0]!, 'same').textContent).toBe('같은 원장님 58%')
    for (const row of rows) expect(['same', 'other', 'none'].reduce((sum, kind) => sum + parseFloat(one(row, kind).style.width), 0)).toBe(100)
    expect(one(rows[0]!, 'other').textContent).toBe('다른 원장님 8%')
    expect(one(rows[1]!, 'other').textContent).toBe('')
    expect(one(rows[0]!, 'big').textContent).toBe('65%30일 안 재방문')
    expect(parts(fate, 'key').map((key) => key.textContent)).toEqual(['같은 원장님', '다른 원장님', '안 옴'])
    expect(parts(fate, 'key').map((key) => classes(key.querySelector('i')!).find((cls) => cls.startsWith('bg-')))).toEqual(['bg-cat-1', 'bg-map-other-ring', 'bg-st-line-2'])
    expect(within(fate).getByText('처음 다시 온 날의 원장님으로 나눠요. 30일이 안 지난 신환은 빼고 셌어요.')).toBeTruthy()
  })

  it('AC-8405.3: fates가 비면 줄 대신 이달 신환이 없어요.', () => {
    const fate = one(drawSecond(viewOf(page(NOV, OCT, { fates: [] }))), 'fate')
    expect(parts(fate, 'fate-row')).toEqual([])
    expect(within(fate).getByText('이달 신환이 없어요.')).toBeTruthy()
  })
})

describe('AC-1901.3 · AC-8405.4: 치료한 날 vs 안 한 날', () => {
  it('AC-1901.3 · AC-8405.4: 원장님마다 막대 두 줄(치료한 날 = 원장님 색 · 안 한 날 = 같은 색 옅게, 글 N,NNN원 · N건, 폭) · 오른쪽 차이 꼬리표(방향 색) · 안내', () => {
    const view = viewOf()
    const fee = one(drawSecond(view), 'fee')
    const f = view.compare.fee
    expect(within(fee).getByRole('heading', { level: 5 }).textContent).toBe('치료한 날 vs 안 한 날 · 11월 1회 진료비')
    const rows = parts(fee, 'fee-row')
    expect(rows).toHaveLength(2)
    rows.forEach((row, i) => {
      const r = f.rows[i]!
      expect(one(row, 'who').textContent).toBe(r.name)
      const bars = parts(row, 'fee-bar')
      expect(bars.map((bar) => bar.textContent)).toEqual(r.bars.map((b) => `${b.label}${b.text}`))
      bars.forEach((bar, k) => {
        const fill = bar.querySelector('[data-bar]') as HTMLElement
        expect(fill.style.width).toBe(percent(r.bars[k]!.width))
        expect(classes(fill)).toContain(CAT[r.color])
        expect(classes(fill).includes('opacity-35')).toBe(r.bars[k]!.soft)
      })
      expect(one(row, 'diff').textContent).toBe(`${r.diff.text}${r.diff.note ?? ''}`)
    })
    expect(classes(one(rows[0]!, 'pill'))).toEqual(expect.arrayContaining(['bg-st-up-soft', 'text-st-up']))
    expect(one(rows[0]!, 'diff').textContent).toBe('+34,998원치료한 날이 더')
    expect(one(rows[1]!, 'diff').textContent).toBe('−5,000원안 한 날이 더')
    expect(classes(one(rows[1]!, 'pill'))).toEqual(expect.arrayContaining(['bg-accent-soft', 'text-accent-strong']))
    expect(within(fee).getByText(f.note!)).toBeTruthy()
  })

  it('AC-8405.4: n이 0이면 글 – · 폭 0이고 차이 꼬리표는 회색 – (작은 글 없음)', () => {
    const fees: InjFee[] = [{ name: '김하늘 원장', inj: { n: 0, amount: 0 }, plain: { n: 10, amount: 500_000 } }]
    const row = one(drawSecond(viewOf(page(NOV, OCT, { fees }))), 'fee-row')
    const fill = parts(row, 'fee-bar')[0]!.querySelector('[data-bar]') as HTMLElement
    expect(fill.style.width).toBe('0%')
    expect(parts(row, 'fee-bar')[0]!.textContent).toBe('치료한 날–')
    expect(one(row, 'diff').textContent).toBe('–')
    expect(classes(one(row, 'pill'))).toEqual(expect.arrayContaining(['bg-st-line', 'text-cat-5']))
  })

  it.each<[string, InjFee[] | null, string]>([
    ['null(옛 도우미)', null, '도우미를 0.11.0으로 올리면 볼 수 있어요.'],
    ['빈 줄', [], '이달 셀 날이 없어요.'],
  ])('AC-8405.4: fees가 %s이면 줄 대신 그 글이다', (_name, fees, text) => {
    const fee = one(drawSecond(viewOf(page(NOV, OCT, { fees }))), 'fee')
    expect(parts(fee, 'fee-row')).toEqual([])
    expect(within(fee).getByText(text)).toBeTruthy()
  })
})

describe('AC-1905.1 · AC-1905.5: 2장 1회 신환 환자', () => {
  const NOTE = '1회 신환율이 높을수록 첫날 치료 뒤 그 치료로 다시 오지 않은 신환이 많아요. 다른 진료로 다시 온 것은 상관없어요.'

  it('AC-1905.1: 칸 차례는 원장님 나란히 → 신환이 다시 왔나 → 1회 신환 환자 → 치료한 날 vs 안 한 날이고, 제목 h5 = 1회 신환 환자 + 작은 글', () => {
    const paper = drawSecond()
    const sections = [...paper.querySelectorAll('section[data-part]')].map((el) => el.getAttribute('data-part'))
    expect(sections).toEqual(['side', 'fate', 'once', 'fee'])
    const once = one(paper, 'once')
    expect(once.tagName.toLowerCase()).toBe('section')
    expect(once.getAttribute('aria-label')).toBe('1회 신환 환자')
    expect(within(once).getByRole('heading', { level: 5 }).textContent).toBe("1회 신환 환자 · 11월 '도수' 받은 신환 중, 그 달 말일까지 다시 안 받음")
    cleanup()
    const partial = one(drawSecond(viewOf(page(PARTIAL, OCT))), 'once')
    expect(within(partial).getByRole('heading', { level: 5 }).textContent).toBe("1회 신환 환자 · 11월 '도수' 받은 신환 중, 그 달 말일까지 다시 안 받음 · 집계 중")
  })

  it('AC-1905.5 · AC-1905.2: 원장님마다 신환이 다시 왔나와 같은 줄 모양(이름 110px · 막대 · 큰 글 96px) — 1회 조각 = 원장님 색 흰 글, 다시 받음 조각 = 원장님 색 28% 진한 글, 큰 1회 신환율 · 명수 줄', () => {
    const view = viewOf()
    const once = one(drawSecond(view), 'once')
    const o = view.compare.once
    const rows = parts(once, 'once-row')
    expect(rows).toHaveLength(2)
    const soft = ['bg-st-doc-1/28', 'bg-st-doc-2/28']
    rows.forEach((row, i) => {
      const r = o.rows[i]!
      expect(classes(row)).toEqual(expect.arrayContaining(['grid', 'grid-cols-[110px_1fr_96px]']))
      expect(one(row, 'who').textContent).toBe(r.name)
      expect(classes(one(one(row, 'who'), 'dot'))).toContain(CAT[r.color])
      const [first, again] = [one(row, 'once'), one(row, 'again')]
      expect(first.style.width).toBe(percent(r.parts[0]!.width))
      expect(again.style.width).toBe(percent(r.parts[1]!.width))
      expect(first.textContent).toBe(r.parts[0]!.label ?? '')
      expect(again.textContent).toBe(r.parts[1]!.label ?? '')
      expect(classes(first)).toEqual(expect.arrayContaining([CAT[r.color], 'text-surface']))
      expect(classes(again)).toEqual(expect.arrayContaining([soft[i], 'text-st-ink-2']))
      expect(one(row, 'big').textContent).toBe(`${r.big}${r.bigLabel}`)
      expect(one(row, 'once-note').textContent).toBe(r.note)
    })
    expect(one(rows[0]!, 'once').textContent).toBe('1회 44%')
    expect(one(rows[0]!, 'again').textContent).toBe('다시 받음 56%')
    expect(one(rows[0]!, 'big').textContent).toBe('44.4%1회 신환율')
    expect(one(rows[0]!, 'once-note').textContent).toBe("'도수' 받은 신환 36명 · 1회 16명 · 그 달 안에 다시 받음 20명 · 병원 45.1%")
    // 두 조각 폭 합 = 100%
    for (const row of rows) expect(parseFloat(one(row, 'once').style.width) + parseFloat(one(row, 'again').style.width)).toBeCloseTo(100, 1)
  })

  it('AC-1905.5 · AC-1905.3: 칸 이름표(같은 원장님·다른 원장님·안 옴 같은 줄)는 없고, 줄 아래 작은 글이 늘 있다', () => {
    const once = one(drawSecond(), 'once')
    expect(parts(once, 'key')).toEqual([])
    expect(once.textContent).not.toContain('같은 원장님')
    expect(within(once).getByText(NOTE)).toBeTruthy()
  })

  it.each<[string, InjWeekPage, string]>([
    ['원장님 줄이 없음', page({ ...NOV, doctors: [], total: c(0, 0, 0, 0, 0, 0, 0) }, OCT, { fates: [], fees: [] }), '이달 신환이 없어요.'],
    ['옛 저장본(once 없음)', page(oldMonth(NOV), OCT), '이 종이를 저장할 때는 1회 신환을 세지 않았어요. 다음 저장부터 보여요.'],
  ])('AC-1905.3: %s이면 줄 대신 그 글이고 아래 작은 글은 그대로다', (_name, p, text) => {
    const once = one(drawSecond(viewOf(p)), 'once')
    expect(parts(once, 'once-row')).toEqual([])
    expect(within(once).getByText(text)).toBeTruthy()
    expect(within(once).getByText(NOTE)).toBeTruthy()
  })

  it('AC-1905.5: 2장 안에 상자 안 상자가 없고 목록에 글머리 점이 없다', () => {
    const paper = drawSecond()
    expect(nestedBoxes(paper)).toEqual([])
    for (const ul of one(paper, 'once').querySelectorAll('ul')) expect(classes(ul)).toContain('list-none')
  })

  it('AC-1905.4: 2장 아래 계산 글은 보기 그대로(묶음 이름 넣음)이고 쪽 번호 2 / 3', () => {
    const view = viewOf()
    const foot = one(drawSecond(view), 'foot')
    expect(foot.children[0]!.textContent).toBe(view.compare.foot)
    expect(foot.children[1]!.textContent).toBe('2 / 3')
    expect(view.compare.foot).toContain("1회 신환율 = 그 달 '도수' 묶음을 받은 신환 중 그 달 말일까지 그 묶음을 다시 안 받은 사람의 비율")
  })
})

describe("AC-1901.4: 묶음 이름에 '주사'가 없으면 그린 종이 두 장 어디에도 '주사'가 없다", () => {
  it.each<[string, InjWeekPage]>([
    ['다 불러온 달', page(NOV, OCT)],
    ['집계 중', page(PARTIAL, OCT)],
    ['원장님 한 분 · 앞 달 없음', page(ONE, null, { fates: [FATES[0]!], fees: [FEES[0]!] })],
    ['옛 저장본 · 옛 도우미', page(oldMonth(NOV), oldMonth(OCT), { fees: null })],
  ])('AC-1901.4: %s', (_name, p) => {
    const view = injPaper(p, { ...CTX, note: '메모', savedAt: '2026-11-15 07:52' })
    const first = drawFirst(view)
    const second = drawSecond(view)
    for (const paper of [first, second]) {
      expect(paper.textContent).not.toContain('주사')
      expect(paper.outerHTML).not.toContain('주사')
    }
  })
})

describe('AC-10048.3: 원장님 색 열 가지', () => {
  const TEN_NAMES = ['김하늘', '이바다', '박구름', '최노을', '정새벽', '한아침', '윤바람', '서이슬', '조달빛', '황보다온누리', '가람']
  const monthOfN = (n: number): InjWeekMonth => ({ ...NOV, doctors: TEN_NAMES.slice(0, n).map((name, k) => ({ ...(k % 2 === 0 ? KIM : PARK), name: `${name} 원장` })) })
  const pageOfN = (n: number) =>
    page(monthOfN(n), null, {
      fates: TEN_NAMES.slice(0, n).map((name) => ({ ...FATES[0]!, name: `${name} 원장` })),
      fees: TEN_NAMES.slice(0, n).map((name) => ({ ...FEES[0]!, name: `${name} 원장` })),
    })
  const drawAll = (view: InjPaperView) =>
    render(
      <>
        <InjWeekPaper view={view} />
        <InjComparePaper view={view} />
      </>,
    ).container
  const docOf = (el: Element | null | undefined, prefix: string) => classes(el ?? document.createElement('i')).find((name) => name.startsWith(prefix) && !name.endsWith('/28'))
  const TEN = (prefix: string) => Array.from({ length: 10 }, (_, k) => `${prefix}${k + 1}`)

  it('AC-10048.3: 원장님 열 분이면 원장님 표 점 · 그래프 선 · 막대 · 범례 점 · 나란히 점 · 행방 점 · 1회 조각 · 옅은 조각 · 진료비 막대가 차례대로 st-doc-1~10 열 가지로 모두 다르다', () => {
    const view = viewOf(pageOfN(10))
    expect(view.rooms.map((room) => room.color)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    const root = drawAll(view)
    const roomDots = parts(root, 'room').map((room) => docOf(one(room, 'dot'), 'bg-st-doc-'))
    expect(roomDots).toEqual(TEN('bg-st-doc-'))
    expect(new Set(roomDots).size).toBe(10)
    const charts = parts(root, 'chart')
    expect(charts).toHaveLength(4)
    for (const chart of charts.slice(0, 3)) expect([...chart.querySelectorAll('polyline')].map((line) => docOf(line, 'stroke-st-doc-'))).toEqual(TEN('stroke-st-doc-'))
    expect([...new Set([...charts[3]!.querySelectorAll('rect')].map((bar) => docOf(bar, 'fill-st-doc-')))]).toEqual(TEN('fill-st-doc-'))
    for (const chart of charts) expect(parts(chart, 'legend-item').map((item) => docOf(item.querySelector('[data-part="dot"]'), 'bg-st-doc-'))).toEqual(TEN('bg-st-doc-'))
    const sideDots = [...one(root, 'side').querySelectorAll('tbody tr')].map((tr) => docOf(tr.querySelector('[data-part="dot"]'), 'bg-st-doc-'))
    expect(sideDots).toEqual(TEN('bg-st-doc-'))
    expect(parts(root, 'fate-row').map((row) => docOf(one(one(row, 'who'), 'dot'), 'bg-st-doc-'))).toEqual(TEN('bg-st-doc-'))
    // 행방 막대 같은 원장님 조각은 원장님 색이 아니다(FATE_BG 그대로)
    for (const row of parts(root, 'fate-row')) expect(classes(one(row, 'same'))).toContain('bg-cat-1')
    const onceRows = parts(root, 'once-row')
    expect(onceRows.map((row) => docOf(one(row, 'once'), 'bg-st-doc-'))).toEqual(TEN('bg-st-doc-'))
    expect(onceRows.map((row) => classes(one(row, 'again')).find((name) => name.endsWith('/28')))).toEqual(TEN('bg-st-doc-').map((name) => `${name}/28`))
    expect(parts(root, 'fee-row').map((row) => docOf(parts(row, 'fee-bar')[0]!.querySelector('[data-bar]'), 'bg-st-doc-'))).toEqual(TEN('bg-st-doc-'))
    // 옛 cat 원장님 색은 남지 않는다(행방 막대 · 변화 알약 말고)
    expect(root.innerHTML).not.toMatch(/(?:stroke|fill)-cat-|bg-cat-[2-5]/)
  })

  it('AC-10048.3: 열한째 원장님(k = 10)은 k mod 10 → 다시 첫 색 st-doc-1', () => {
    const view = viewOf(pageOfN(11))
    expect(view.rooms.map((room) => room.color).at(-1)).toBe(10)
    const roomDots = parts(drawAll(view), 'room').map((room) => docOf(one(room, 'dot'), 'bg-st-doc-'))
    expect(roomDots).toEqual([...TEN('bg-st-doc-'), 'bg-st-doc-1'])
  })
})
