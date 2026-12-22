// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardCtx, BoardPeriod, BoardTemplate, CardModel, ItemId } from '@/types/statsBoard'
import type { BoardData } from '../collect'
import { collectPeople } from '../collect/people'
import { collectRevenue } from '../collect/revenue'
import { collectSummary } from '../collect/summary'
import { opsData } from '../fixtures/ops'
import { ptData, ptPeriod } from '../fixtures/patients'
import { peopleSources } from '../fixtures/people'
import { Q30 as RETENTION_Q30, retentionBoard } from '../fixtures/retention'
import { FIXTURE_DOCTORS, revenuePeriod, revenueSources } from '../fixtures/revenue'
import { RX_CODE_NAMES, rxData } from '../fixtures/rx'
import { summarySources } from '../fixtures/summary'
import { deltaView, isZeroRow, numParts } from '../format'
import { cardModel } from '../models'
import { BOARD_ITEMS, BOARD_TABS, BOARD_TEMPLATES, itemById, itemsOf } from '../registry'
import type { ExportPayload } from './html'
import { ReportView } from './ReportView'
import { summaryLines } from './summaryLines'

// 카드 · 핵심 요약에 넘기는 ctx를 엿보려고 모델 · 요약 함수를 진짜를 부르는 가짜로 감싼다(결과는 진짜 그대로 — AC-10053.15 시험)
vi.mock('../models', async (importOriginal) => {
  const real = await importOriginal<typeof import('../models')>()
  return { ...real, cardModel: vi.fn(real.cardModel) }
})
vi.mock('./summaryLines', async (importOriginal) => {
  const real = await importOriginal<typeof import('./summaryLines')>()
  return { ...real, summaryLines: vi.fn(real.summaryLines) }
})

// 받는 HTML 화면(spec stats-board AC-10022.3 ~ AC-10022.7 · AC-10024.1, 시안 docs/mockups/stats-board/report.html).
// 받은 파일 안에서 그 자리에서 그린다: 머리 · 핵심 요약 4줄 · 거르기 줄 · 보기 줄 · 본문 · 맨 아래 세 줄. 카드는 앱과 같은 BoardCard(report 모드)다.
// 카드 수는 BOARD_ITEMS · BOARD_TABS에서 읽는다(TASK-22가 같은 때 90 · 95를 지움). 숫자 · 이름은 모두 지어낸 시험 자료다. 2026-12-05는 토요일이다

const SAVED_AT = '2026-12-05T08:55:00+09:00'
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const MONTHLY = BOARD_TEMPLATES.find((tpl) => tpl.id === 'monthly')!

/** 탭 일곱 시험 자료를 한 BoardData로(원장님 둘 · 처방 묶음 여덟) */
function fullData(period: BoardPeriod, revenueKey: 'q30d' | 'last'): BoardData {
  const base = rxData()
  return {
    ...base,
    period,
    clinic: { ...base.clinic, name: '샘플정형외과의원', doctors: FIXTURE_DOCTORS.map((one) => ({ ...one })) },
    slices: {
      summary: collectSummary(summarySources()),
      revenue: collectRevenue(revenueSources(revenueKey)),
      patients: ptData(ptPeriod('q30d')).slices.patients,
      retention: retentionBoard(RETENTION_Q30).slices.retention,
      rx: base.slices.rx,
      people: collectPeople(peopleSources()),
      ops: opsData().slices.ops,
    },
  }
}
const Q30_PERIOD: BoardPeriod = { ...revenuePeriod('q30d'), savedAt: SAVED_AT }
const LAST_PERIOD: BoardPeriod = { ...revenuePeriod('last'), key: 'm2026-11', name: '2026년 11월', savedAt: SAVED_AT }
const Q30_DATA = fullData(Q30_PERIOD, 'q30d')
const LAST_DATA = fullData(LAST_PERIOD, 'last')

function payload(over: Partial<ExportPayload> = {}): ExportPayload {
  return {
    v: 1,
    template: { id: MONTHLY.id, name: MONTHLY.name, items: [...MONTHLY.items] },
    start: 'q30d',
    periods: [Q30_DATA, LAST_DATA],
    codeNames: { ...RX_CODE_NAMES },
    keep: null,
    skip: [],
    ...over,
  }
}

const part = (container: HTMLElement, name: string) => container.querySelector<HTMLElement>(`[data-part="${name}"]`)!
const cardIds = (container: HTMLElement) => [...container.querySelectorAll('article[data-id]')].map((el) => el.getAttribute('data-id'))
const card = (container: HTMLElement, id: ItemId) => container.querySelector<HTMLElement>(`article[data-id="${id}"]`)
const known = (ids: readonly ItemId[]) => ids.filter((id) => itemById(id) !== undefined)
function bigNumber(model: CardModel): string {
  if (model.kind !== 'ok' || model.num === null) throw new Error('큰 숫자가 없는 카드예요')
  return numParts(model.num).text
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('AC-10022.3: 받은 파일 머리 · 핵심 요약 · 거르기 줄 · 보기 줄 · 맨 아래', () => {
  it('AC-10022.3: 머리는 병원 이름 · 틀 이름 · 기간 · 비교 {이름} · ● 저장본 기준 {M/D HH:MM} · {M/D (요일)} 만듦', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const cover = part(container, 'cover')
    expect(cover).toHaveProperty('textContent', expect.stringContaining('샘플정형외과의원'))
    expect(within(cover).getByRole('heading', { level: 1 }).textContent).toBe(MONTHLY.name)
    const text = cover.textContent ?? ''
    expect(text).toContain('최근 30일')
    expect(text).toContain(`비교 ${Q30_PERIOD.prevName}`)
    expect(text).toContain('저장본 기준 12/5 08:55')
    expect(text).toContain('12/5 (토) 만듦')
  })

  it('AC-10022.3 · AC-10034.7: 핵심 요약은 제목과 네 줄이다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const box = part(container, 'summary')
    expect(within(box).getByRole('heading').textContent).toBe('핵심 요약')
    const lines = within(box).getAllByRole('listitem').map((li) => li.textContent)
    expect(lines).toHaveLength(4)
    expect(lines[0]).toMatch(/^총매출 /)
    expect(lines[1]).toMatch(/^신환 /)
    expect(lines[3]).toMatch(/^살펴볼 것: 한 번만 온 신환 /)
  })

  it('AC-10022.3: 거르기 줄은 달 · 비교 · 원장님 · 처방 · 코드 찾기 · [다시 재생]이고, 거르기가 켜지면 [거르기 풀기]가 생긴다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const ctl = part(container, 'ctl')
    const labels = [...ctl.querySelectorAll('.bv-lab')].map((el) => el.textContent)
    expect(labels).toEqual(['달', '비교', '원장님', '처방'])
    expect(within(ctl).getByRole('combobox', { name: '달 고르기' })).toBeTruthy()
    expect(within(ctl).getByRole('group', { name: '비교 기준' })).toBeTruthy()
    expect(within(ctl).getByRole('group', { name: '원장님' })).toBeTruthy()
    expect(within(ctl).getByRole('combobox', { name: '처방' })).toBeTruthy()
    expect(within(ctl).getByPlaceholderText('코드 찾기')).toBeTruthy()
    expect(within(ctl).getByRole('button', { name: '다시 재생' })).toBeTruthy()
    expect(within(ctl).queryByRole('button', { name: '거르기 풀기' })).toBeNull()
    fireEvent.click(within(ctl).getByRole('button', { name: '원장 A' }))
    expect(within(part(container, 'ctl')).getByRole('button', { name: '거르기 풀기' })).toBeTruthy()
  })

  it('AC-10022.3: 달 고르기는 최근 · 저장된 달(새 달부터) · 올해 누적 · 직접 차례이고 달은 YYYY년 M월이다', () => {
    const ytd: BoardPeriod = { ...Q30_PERIOD, key: 'ytd', name: '올해 누적', range: { from: '2026-01-01', to: '2026-12-04' }, prevName: '작년 같은 때' }
    const oct: BoardPeriod = { ...LAST_PERIOD, key: 'm2026-10', name: '2026년 10월', range: { from: '2026-10-01', to: '2026-10-31' }, prevName: '9월' }
    const custom: BoardPeriod = { ...Q30_PERIOD, key: 'custom', name: '직접 고른 기간', range: { from: '2026-11-10', to: '2026-11-20' } }
    const periods = [{ ...LAST_DATA, period: custom }, { ...LAST_DATA, period: ytd }, { ...LAST_DATA, period: oct }, LAST_DATA, Q30_DATA]
    render(<ReportView payload={payload({ periods })} />)
    const options = [...screen.getByRole<HTMLSelectElement>('combobox', { name: '달 고르기' }).options].map((one) => one.textContent)
    expect(options).toEqual(['최근 30일 (11/5–12/4)', '2026년 11월', '2026년 10월', '올해 누적 (1/1–12/4)', '직접 고른 기간 (11/10–11/20)'])
  })

  it('AC-10022.3: 보기 줄은 관점 칩(틀 이름 · 전체 보기 {BOARD_ITEMS 수} · 탭 일곱)과 [보이는 카드 {n} / {BOARD_ITEMS 수}]이다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const views = part(container, 'views')
    const chips = within(within(views).getByRole('group', { name: '관점' })).getAllByRole('button')
    const tpl = known(MONTHLY.items)
    expect(chips.map((chip) => chip.textContent)).toEqual([
      `${MONTHLY.name}${tpl.length}`,
      `전체 보기${BOARD_ITEMS.length}`,
      ...BOARD_TABS.map((tab) => `${tab.name}${itemsOf(tab.id).length}`),
    ])
    expect(chips[0]!.getAttribute('aria-pressed')).toBe('true')
    expect(within(views).getByRole('button', { name: /보이는 카드/ }).textContent).toBe(`보이는 카드 ${tpl.length} / ${BOARD_ITEMS.length}`)
  })

  it('AC-10022.3: 처음엔 틀 카드만 통계 탭 차례로 펼쳐져 있고, 탭 제목에 카드 수가 있다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const tpl = new Set(known(MONTHLY.items))
    expect(cardIds(container)).toEqual(BOARD_ITEMS.filter((item) => tpl.has(item.id)).map((item) => item.id))
    const firstTab = BOARD_TABS.find((tab) => itemsOf(tab.id).some((item) => tpl.has(item.id)))!
    const heading = within(part(container, 'body')).getByRole('heading', { level: 2, name: firstTab.name })
    expect(heading.parentElement?.textContent).toContain(`${itemsOf(firstTab.id).filter((item) => tpl.has(item.id)).length}개 카드`)
  })

  it('AC-10022.3: 틀에 목록에 없는 항목이 있으면 건너뛰고, 보일 카드가 없으면 빈 자리 글을 보인다', () => {
    const odd = render(<ReportView payload={payload({ template: { id: 'monthly', name: '월말 원장님 보고', items: ['c1', 'zz1'] } })} />)
    expect(cardIds(odd.container)).toEqual(['c1'])
    cleanup()
    const empty = render(<ReportView payload={payload({ template: { id: 'monthly', name: '월말 원장님 보고', items: [] } })} />)
    expect(part(empty.container, 'body').textContent).toBe('보일 카드가 없어요 · 위 [카드 고르기]나 관점을 눌러 주세요')
  })

  it('AC-10022.3: 맨 아래는 notes.md 세 줄이고 셋째 줄은 인쇄하지 않는다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const lines = [...part(container, 'foot').querySelectorAll('p')]
    expect(lines.map((p) => p.textContent)).toEqual([
      '이 파일은 비트 PC 저장본(12/5 08:55)의 합계 숫자만 담아요. 환자 한 명 한 명의 이름·차트번호·내원 줄은 들어 있지 않아요.',
      "숫자 옆 ?를 누르면 어떻게 셌는지 보여요. 내원은 '건'(한 사람이 두 번 오면 2건), 환자·신환은 '명'(사람 수)이에요.",
      '인쇄하거나 PDF로 저장하면 지금 보이는 카드만, 움직임 없이 담겨요.',
    ])
    expect(lines[2]!.classList.contains('bv-noprint')).toBe(true)
  })
})

describe('AC-10022.4: 달 · 비교 · 원장님 · 처방 거르기', () => {
  it('AC-10022.4: 원장님을 고르면 카드가 그 원장님 숫자로 다시 그려지고, 나눌 수 없는 카드는 흐리게 + 꼬리표다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    fireEvent.click(screen.getByRole('button', { name: '원장 A' }))
    const doc: BoardCtx = { ...ALL, doc: 'D1' }
    expect(card(container, 'c1')!.querySelector('.cnt')!.textContent).toBe(bigNumber(cardModel(itemById('c1')!, Q30_DATA, doc)))
    const noDoc = known(MONTHLY.items).find((id) => !itemById(id)!.doc)!
    expect(card(container, noDoc)!.getAttribute('data-dim')).toBe('doc')
    expect(card(container, noDoc)!.textContent).toContain('원장님별로 나눌 수 없는 항목')
    expect(within(part(container, 'summary')).getByRole('heading').textContent).toBe('핵심 요약 · 원장 A')
  })

  it('AC-10022.4: 처방(묶음)을 고르면 나눌 수 있는 카드에 처방 꼬리표, 없는 카드는 흐리게이고, 원장님과 함께 쓴다(원장 A × 도수치료)', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const group = Q30_DATA.clinic.groups.find((one) => one.name === '도수치료')!
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: '처방' })
    expect([...select.querySelectorAll('optgroup')].map((one) => one.label)).toEqual(['묶음', '코드'])
    fireEvent.change(select, { target: { value: `g:${group.key}` } })
    expect(card(container, 'c18')!.querySelector('[data-tag="rx"]')?.textContent).toBe('도수치료')
    const noRx = known(MONTHLY.items).find((id) => !itemById(id)!.rx)!
    expect(card(container, noRx)!.getAttribute('data-dim')).toBe('rx')
    expect(card(container, noRx)!.textContent).toContain('처방별로 나눌 수 없는 항목')
    fireEvent.click(screen.getByRole('button', { name: '원장 A' }))
    const both: BoardCtx = { doc: 'D1', rx: { kind: 'group', key: group.key }, cmp: 'prev' }
    const model = cardModel(itemById('c18')!, Q30_DATA, both)
    expect(card(container, 'c18')!.getAttribute('data-dim')).toBeNull()
    if (model.kind === 'ok' && model.num !== null) expect(card(container, 'c18')!.querySelector('.cnt')!.textContent).toBe(bigNumber(model))
    else if (model.kind === 'empty') expect(card(container, 'c18')!.textContent).toContain(model.note.text)
    expect(within(part(container, 'summary')).getByRole('heading').textContent).toBe('핵심 요약 · 원장 A × 도수치료')
    fireEvent.click(screen.getByRole('button', { name: '거르기 풀기' }))
    expect(select.value).toBe('all')
    expect(card(container, noRx)!.getAttribute('data-dim')).toBeNull()
  })

  it('AC-10022.4: 코드 찾기에 DS060을 치면(작은 글자도) 그 코드로 거르고 알림을 띄운다', () => {
    render(<ReportView payload={payload()} />)
    fireEvent.change(screen.getByPlaceholderText('코드 찾기'), { target: { value: 'ds060' } })
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: '처방' }).value).toBe('c:DS060')
    expect(screen.getByRole('status').textContent).toContain(`DS060 ${RX_CODE_NAMES.DS060}`)
    const options = [...document.querySelectorAll('datalist option')].map((one) => one.getAttribute('value'))
    expect(options).toContain('DS060')
  })

  it('AC-10022.4: 코드를 줄인 파일(keep)은 남긴 코드만 고를 수 있다', () => {
    render(<ReportView payload={payload({ keep: ['DS060'] })} />)
    const codes = [...screen.getByRole('combobox', { name: '처방' }).querySelectorAll('optgroup[label="코드"] option')].map((one) => one.getAttribute('value'))
    expect(codes).toEqual(['c:DS060'])
  })

  it('AC-10022.4: 달을 바꾸면 머리 · 카드 숫자가 그 달 자료로 다시 그려진다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const before = card(container, 'c1')!.querySelector('.cnt')!.textContent
    fireEvent.change(screen.getByRole('combobox', { name: '달 고르기' }), { target: { value: 'm2026-11' } })
    expect(part(container, 'cover').textContent).toContain('2026년 11월')
    const after = bigNumber(cardModel(itemById('c1')!, LAST_DATA, ALL))
    expect(card(container, 'c1')!.querySelector('.cnt')!.textContent).toBe(after)
    expect(after).not.toBe(before)
  })

  it('AC-10022.4: 비교를 작년 같은 달로 바꾸면 머리 비교 이름 · 카드 변화가 그 비교로 바뀐다', () => {
    const { container } = render(<ReportView payload={payload({ start: 'm2026-11' })} />)
    const seg = screen.getByRole('group', { name: '비교 기준' })
    expect(within(seg).getAllByRole('button').map((one) => one.textContent)).toEqual(['지난달', '작년 같은 달'])
    fireEvent.click(within(seg).getByRole('button', { name: '작년 같은 달' }))
    expect(within(seg).getByRole('button', { name: '작년 같은 달' }).getAttribute('aria-pressed')).toBe('true')
    expect(part(container, 'cover').textContent).toContain('비교 작년 같은 달')
    const model = cardModel(itemById('c1')!, LAST_DATA, { ...ALL, cmp: 'yoy' })
    const delta = model.kind === 'ok' ? (deltaView(model.delta)?.text ?? null) : null
    const shown = card(container, 'c1')!.querySelector('[data-part="headline"]')!.textContent ?? ''
    if (delta !== null) expect(shown).toContain(delta)
  })

  it('AC-10037.5: 아직 끝나지 않은 달은 달 이름 · 머리 기간에 집계 중 대신 아직 세는 중을 쓴다', () => {
    const thisMonth: BoardPeriod = { ...LAST_PERIOD, key: 'this', name: '이번 달', range: { from: '2026-12-01', to: '2026-12-04' }, partial: true }
    const { container } = render(<ReportView payload={payload({ periods: [{ ...LAST_DATA, period: thisMonth }], start: 'this' })} />)
    const text = container.textContent ?? ''
    expect(text).toContain('2026년 12월 · 12/1–12/4 (아직 세는 중)')
    expect(text).not.toContain('집계 중')
  })

  it('AC-10022.4: 올해 누적은 비교가 작년 같은 때 하나뿐이다', () => {
    const ytd: BoardPeriod = { ...Q30_PERIOD, key: 'ytd', name: '올해 누적', range: { from: '2026-01-01', to: '2026-12-04' }, prevName: '작년 같은 때' }
    render(<ReportView payload={payload({ periods: [{ ...Q30_DATA, period: ytd }], start: 'ytd' })} />)
    const buttons = within(screen.getByRole('group', { name: '비교 기준' })).getAllByRole('button')
    expect(buttons.map((one) => [one.textContent, one.getAttribute('aria-pressed')])).toEqual([['작년 같은 때', 'true']])
  })

  it('AC-12901.5: 최근 12달도 비교가 작년 같은 때 하나뿐이고, 앞서 다른 기간에서 작년을 골랐어도 앞 기간 견주기가 보인다', () => {
    const span = { from: '2025-01-01', to: '2025-11-30' }
    const year: BoardPeriod = { ...Q30_PERIOD, key: 'q12m', name: '최근 12달', range: { from: '2026-01-01', to: '2026-11-30' }, prev: span, prevName: '작년 같은 때', yoy: span }
    const { container } = render(<ReportView payload={payload({ periods: [{ ...Q30_DATA, period: year }, LAST_DATA], start: 'm2026-11' })} />)
    fireEvent.click(screen.getByRole('button', { name: '작년 같은 달' }))
    fireEvent.change(screen.getByRole('combobox', { name: '달 고르기' }), { target: { value: 'q12m' } })
    const buttons = within(screen.getByRole('group', { name: '비교 기준' })).getAllByRole('button')
    expect(buttons.map((one) => [one.textContent, one.getAttribute('aria-pressed')])).toEqual([['작년 같은 때', 'true']])
    expect(container.textContent).not.toContain('작년 같은 달과는 견줄 수 없어요')
  })

  // 독립 검토(stats-compare): 비교할 쪽을 고르고 받으면 숫자는 고른 상대 것인데 단추 글은 '지난달' · '작년 같은 달'이었다
  it('AC-12611.4: 비교할 달을 고르고 받은 파일은 비교 단추가 그 달 하나이고, 다른 달로 바꾸면 지금처럼 둘이다', () => {
    const picked: BoardPeriod = { ...LAST_DATA.period, key: 'm2026-10', name: '10월', range: { from: '2026-10-01', to: '2026-10-31' }, prev: { from: '2026-03-01', to: '2026-03-31' }, prevName: '3월', yoy: null, span: 'month' }
    const { container } = render(<ReportView payload={payload({ periods: [{ ...LAST_DATA, period: picked }, LAST_DATA], start: 'm2026-11' })} />)
    const names = () => within(screen.getByRole('group', { name: '비교 기준' })).getAllByRole('button').map((one) => [one.textContent, one.getAttribute('aria-pressed')])
    fireEvent.click(screen.getByRole('button', { name: '작년 같은 달' }))
    fireEvent.change(screen.getByRole('combobox', { name: '달 고르기' }), { target: { value: 'm2026-10' } })
    expect(names()).toEqual([['3월', 'true']])
    expect(container.textContent).toContain('비교 3월')
    expect(container.textContent).not.toContain('작년 같은 달')
    fireEvent.change(screen.getByRole('combobox', { name: '달 고르기' }), { target: { value: 'm2026-11' } })
    expect(names()).toEqual([['지난달', 'false'], ['작년 같은 달', 'true']])
  })

  it('AC-12611.4: 여러 날을 작년 같은 때와 견주고 받아도 단추는 하나다', () => {
    const year: BoardPeriod = { ...Q30_PERIOD, prevName: '작년 같은 때', vs: 'year' }
    render(<ReportView payload={payload({ periods: [{ ...Q30_DATA, period: year }], start: 'q30d' })} />)
    const buttons = within(screen.getByRole('group', { name: '비교 기준' })).getAllByRole('button')
    expect(buttons.map((one) => one.textContent)).toEqual(['작년 같은 때'])
  })

  it('AC-12611.4: 하루는 기간 이름에 날짜를 두 번 적지 않는다', () => {
    const one = { from: '2026-12-03', to: '2026-12-03' }
    const day: BoardPeriod = { ...Q30_PERIOD, key: 'custom', name: '12/3 (목)', range: one, prev: { from: '2026-12-02', to: '2026-12-02' }, prevName: '12/2 (수)', span: 'day' }
    const { container } = render(<ReportView payload={payload({ periods: [{ ...Q30_DATA, period: day }], start: 'custom' })} />)
    const option = within(screen.getByRole('combobox', { name: '달 고르기' })).getByRole('option')
    expect(option.textContent).toBe('12/3 (목)')
    expect(container.textContent).not.toMatch(/12\/3 \(목\)[ ·(]+12\/3/)
  })

  it('AC-10022.4: 표 줄을 누르면 그 처방으로 거르고, 다시 누르면 푼다', () => {
    const { container } = render(<ReportView payload={payload({ template: { id: 'sentence', name: '보고 문장', items: ['cRX', 'c18'] } })} />)
    const firstRow = () => card(container, 'cRX')!.querySelector<HTMLElement>('tbody tr[tabindex]')!
    fireEvent.click(firstRow())
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: '처방' })
    expect(Q30_DATA.clinic.groups.some((group) => select.value === `g:${group.key}`)).toBe(true)
    expect(screen.getByRole('status').textContent).toContain('봐요')
    fireEvent.click(firstRow())
    expect(select.value).toBe('all')
    expect(screen.getByRole('status').textContent).toBe('처방 거르기를 풀었어요')
  })
})

describe('AC-10022.5: 카드 단추 · 보이는 카드 고르기', () => {
  it('AC-10022.5: 표로 보기 ↔ 그래프로 보기, 선으로 보기 ↔ 막대로 보기, [?]는 셈 설명', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const c1 = card(container, 'c1')!
    fireEvent.click(within(c1).getByRole('button', { name: '표로 보기' }))
    expect(c1.querySelector('table')).not.toBeNull()
    fireEvent.click(within(c1).getByRole('button', { name: '그래프로 보기' }))
    expect(within(c1).getByRole('button', { name: '표로 보기' })).toBeTruthy()
    fireEvent.click(within(c1).getByRole('button', { name: '선으로 보기' }))
    expect(within(c1).getByRole('button', { name: '막대로 보기' })).toBeTruthy()
    fireEvent.click(within(c1).getByRole('button', { name: '어떻게 세나요?' }))
    expect(c1.textContent).toContain(itemById('c1')!.how)
  })

  it('AC-18119.6: 받는 HTML의 [?]도 의사랑 예약으로 센 병원이면 의사랑 예약환자통계 글이다(비트 병원은 그대로)', () => {
    const uisCaps = { time: false, dx: false, dose: true, stay: false, receivable: false, nextRsv: true, pay: true, rxAmount: true, payNote: '', rxMonths: [], rsvGap: 0 } as const
    const howIn = (periods: BoardData[]) => {
      const { container, unmount } = render(<ReportView payload={payload({ template: { id: MONTHLY.id, name: MONTHLY.name, items: ['c93'] }, periods })} />)
      const c93 = card(container, 'c93')!
      fireEvent.click(within(c93).getByRole('button', { name: '어떻게 세나요?' }))
      const text = c93.textContent!
      unmount()
      return text
    }
    expect(howIn([Q30_DATA, LAST_DATA])).toContain(itemById('c93')!.how)
    const uis = [Q30_DATA, LAST_DATA].map((data): BoardData => ({ ...data, notes: { helperOld: false, uisarang: false, uisCaps: { ...uisCaps, rxMonths: [] } } }))
    expect(howIn(uis)).toContain('의사랑 예약환자통계')
    expect(howIn(uis)).not.toContain('예약 탭')
  })

  it('AC-10022.5: 관점 칩을 누르면 전체 보기 · 탭 하나 카드가 보인다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const views = within(screen.getByRole('group', { name: '관점' }))
    fireEvent.click(views.getByRole('button', { name: new RegExp(`^전체 보기`) }))
    expect(cardIds(container)).toHaveLength(BOARD_ITEMS.length)
    const tab = BOARD_TABS[2]!
    fireEvent.click(views.getByRole('button', { name: new RegExp(`^${tab.name}`) }))
    expect(cardIds(container)).toEqual(itemsOf(tab.id).map((item) => item.id))
    expect(views.queryByRole('button', { name: /^직접 고름/ })).toBeNull()
  })

  it('AC-10022.5: [보이는 카드 ▾]로 카드를 숨기면 직접 고름 칩이 생기고 수가 줄며, Esc로 닫힌다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const tpl = known(MONTHLY.items)
    const counter = screen.getByRole('button', { name: /보이는 카드/ })
    fireEvent.click(counter)
    expect(counter.getAttribute('aria-expanded')).toBe('true')
    const dialog = screen.getByRole('dialog', { name: '보일 카드 고르기' })
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(BOARD_ITEMS.length)
    expect([...dialog.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(BOARD_TABS.map((tab) => tab.name))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: itemById('c1')!.title }))
    const chip = within(screen.getByRole('group', { name: '관점' })).getByRole('button', { name: /^직접 고름/ })
    expect(chip.getAttribute('aria-pressed')).toBe('true')
    expect(chip.textContent).toBe(`직접 고름${tpl.length - 1}`)
    expect(cardIds(container)).not.toContain('c1')
    expect(screen.getByRole('button', { name: /보이는 카드/ }).textContent).toBe(`보이는 카드 ${tpl.length - 1} / ${BOARD_ITEMS.length}`)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '보일 카드 고르기' })).toBeNull()
  })

  it('AC-10022.5: Supabase를 부르는 특수 부품 카드(custom)는 받은 파일에서 fallback 표로 그린다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    fireEvent.click(within(screen.getByRole('group', { name: '관점' })).getByRole('button', { name: /^전체 보기/ }))
    const customs = BOARD_ITEMS.flatMap((item) => {
      const model = cardModel(item, Q30_DATA, ALL)
      return model.kind === 'ok' && model.viz?.kind === 'custom' ? [{ item, model, fallback: model.viz.fallback }] : []
    })
    // 줄이 모두 0 · –인 fallback 표는 0 줄 접기(AC-10004.6)로 표가 없고 큰 줄 글만 남는다(지어낸 최근 30일의 53a: 30일이 다 지난 날이 없음, stats-restore AC-17708.5)
    const drawn = customs.filter(({ fallback }) => fallback.rows.some((row) => !isZeroRow(row, fallback.lefts)))
    expect(drawn.length).toBeGreaterThan(0)
    for (const { item } of drawn) expect(card(container, item.id)!.querySelector('table'), item.id).not.toBeNull()
    for (const { item, model } of customs.filter((one) => !drawn.includes(one))) {
      expect(card(container, item.id)!.querySelector('table'), item.id).toBeNull()
      expect(card(container, item.id)!.textContent, item.id).toContain(model.kind === 'ok' ? (model.phrase ?? '') : '')
    }
  })
})

describe('AC-10022.6: 움직임 · [다시 재생]', () => {
  type Seen = { observe: Element[]; unobserve: Element[]; fire: (els: Element[]) => void }
  let seen: Seen
  beforeEach(() => {
    const observed: Element[] = []
    const removed: Element[] = []
    let callback: IntersectionObserverCallback | null = null
    class FakeObserver {
      constructor(cb: IntersectionObserverCallback) {
        callback = cb
      }
      observe(el: Element) {
        observed.push(el)
      }
      unobserve(el: Element) {
        removed.push(el)
      }
      disconnect() {}
      takeRecords() {
        return []
      }
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }))
    seen = {
      observe: observed,
      unobserve: removed,
      fire: (els) => callback?.(els.map((target) => ({ target, isIntersecting: true }) as unknown as IntersectionObserverEntry), {} as IntersectionObserver),
    }
  })

  it('AC-10022.6: 카드마다 움직임 자리(data-anim-card)가 있고, 화면에 들어오면 in이 붙으며, [다시 재생]은 in을 떼고 다시 지켜본다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    const cards = [...container.querySelectorAll<HTMLElement>('[data-anim-card]')]
    expect(cards).toHaveLength(known(MONTHLY.items).length)
    expect(document.body.classList.contains('anim')).toBe(true)
    expect(cards.every((el) => !el.classList.contains('in'))).toBe(true)
    act(() => seen.fire(cards))
    expect(cards.every((el) => el.classList.contains('in'))).toBe(true)
    const before = seen.observe.length
    fireEvent.click(screen.getByRole('button', { name: '다시 재생' }))
    expect(cards.every((el) => !el.classList.contains('in'))).toBe(true)
    expect(seen.observe.length - before).toBe(cards.length)
  })

  it('AC-10022.6: 관점을 바꿔 새로 보이는 카드도 지켜본다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    fireEvent.click(within(screen.getByRole('group', { name: '관점' })).getByRole('button', { name: /^전체 보기/ }))
    const cards = [...container.querySelectorAll('[data-anim-card]')]
    expect(cards.every((el) => seen.observe.includes(el))).toBe(true)
  })
})

describe('AC-10022.7 · AC-10024.1: 인쇄 표시 · 네트워크 · 저장소 없음', () => {
  it('AC-10022.7: 거르기 줄 · 보기 줄은 인쇄에서 빠지는 표시(bv-ctl)를 달고, 숨긴 카드는 본문에 그리지 않는다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    expect(part(container, 'ctl').closest('.bv-ctl')).not.toBeNull()
    expect(part(container, 'views').closest('.bv-ctl')).not.toBeNull()
    const visible = new Set(known(MONTHLY.items))
    expect(cardIds(container).every((id) => visible.has(id!))).toBe(true)
  })

  it('AC-10024.1: 그리기 · 거르기 · 관점 바꾸기 동안 fetch · XMLHttpRequest · 저장소를 부르지 않는다', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    render(<ReportView payload={payload()} />)
    fireEvent.click(screen.getByRole('button', { name: '원장 B' }))
    fireEvent.change(screen.getByRole('combobox', { name: '달 고르기' }), { target: { value: 'm2026-11' } })
    fireEvent.click(within(screen.getByRole('group', { name: '관점' })).getByRole('button', { name: /^전체 보기/ }))
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(getItem).not.toHaveBeenCalled()
  })

  it('AC-10022.3: 틀이 여러 개여도 시작 기간(start)이 없으면 첫 기간으로 연다', () => {
    const template: BoardTemplate = { ...MONTHLY, items: ['c1'] }
    const { container } = render(<ReportView payload={payload({ template: { id: template.id, name: template.name, items: [...template.items] }, start: 'q90d' })} />)
    expect(part(container, 'cover').textContent).toContain('최근 30일')
  })
})

// 원장님 체크 칸(spec stats-board AC-10044.7, design.md §28 화면 잇기, 시안 docs/mockups/board-doctor-check?s=html).
// 받은 화면은 ctx.skip = payload.skip으로 카드 · 핵심 요약을 그리고, 원장님 단추 줄에서 그 이름을 빼며, 머리에 같은 꼬리표를 둔다.
// 시안에만 있던 것(맨 아래 안내 줄 · 단추 흐리게 보이기)은 넣지 않는다(범위 밖)
describe('AC-10044.7: 받은 때의 뺀 원장님', () => {
  const doctorButtons = (container: HTMLElement) => within(within(part(container, 'ctl')).getByRole('group', { name: '원장님' })).getAllByRole('button').map((button) => button.textContent)
  const summary = (container: HTMLElement) => within(part(container, 'summary')).getAllByRole('listitem').map((li) => li.textContent)

  it('AC-10044.7: skip이 없으면(빈 목록) 지금 그대로 — 원장님 단추 모두 · 꼬리표 없음 · 원장님 카드에 두 분 다 있다', () => {
    const { container } = render(<ReportView payload={payload()} />)
    expect(doctorButtons(container)).toEqual(['전체', '원장 A', '원장 B'])
    expect(part(container, 'cover').textContent).not.toContain('빼고 보기')
    expect(container.querySelector('.bv-tag')).toBeNull()
    expect(card(container, 'c50')!.textContent).toContain('원장 A')
    expect(card(container, 'c50')!.textContent).toContain('원장 B')
  })

  it('AC-10044.7: skip이 있으면 카드는 ctx.skip으로(뺀 이름 없음 · 병원 숫자 그대로), 원장님 단추에서 그 이름을 빼고, 머리에 꼬리표(bv-tag)를 둔다', () => {
    const plain = render(<ReportView payload={payload()} />)
    const plainC1 = card(plain.container, 'c1')!.querySelector('.cnt')!.textContent
    const plainLines = summary(plain.container)
    plain.unmount()
    const { container } = render(<ReportView payload={payload({ skip: ['원장 B'] })} />)
    expect(doctorButtons(container)).toEqual(['전체', '원장 A'])
    const tag = part(container, 'cover').querySelector('.bv-tag')!
    expect(tag.textContent).toBe('원장 B 빼고 보기')
    expect(tag.closest('.bv-meta')).not.toBeNull()
    // 원장님 카드(c50)에서 뺀 이름이 빠지고 남은 원장님은 그대로, 본문 어디에도 뺀 이름이 없다
    expect(card(container, 'c50')!.textContent).toContain('원장 A')
    expect(card(container, 'c50')!.textContent).not.toContain('원장 B')
    expect(part(container, 'body').textContent).not.toContain('원장 B')
    // 병원 숫자(총매출) · 핵심 요약은 그대로
    expect(card(container, 'c1')!.querySelector('.cnt')!.textContent).toBe(plainC1)
    expect(summary(container)).toEqual(plainLines)
    // 두 분 이상 빼면 이름 목록 차례 · ' · '
    cleanup()
    const many = render(<ReportView payload={payload({ skip: ['원장 B', '원장 A'] })} />)
    expect(part(many.container, 'cover').querySelector('.bv-tag')!.textContent).toBe('원장 B · 원장 A 빼고 보기')
  })

  it('AC-10044.7: skip이 있어도 한 분 보기(원장님 단추) 규칙은 그대로다', () => {
    const { container } = render(<ReportView payload={payload({ skip: ['원장 B'] })} />)
    fireEvent.click(within(part(container, 'ctl')).getByRole('button', { name: '원장 A' }))
    const doc: BoardCtx = { ...ALL, doc: 'D1', skip: ['원장 B'] }
    expect(card(container, 'c1')!.querySelector('.cnt')!.textContent).toBe(bigNumber(cardModel(itemById('c1')!, Q30_DATA, doc)))
    expect(within(part(container, 'summary')).getByRole('heading').textContent).toBe('핵심 요약 · 원장 A')
    fireEvent.click(within(part(container, 'ctl')).getByRole('button', { name: '전체' }))
    expect(within(part(container, 'summary')).getByRole('heading').textContent).toBe('핵심 요약')
  })
})

// 원장님 탭 묶음 고르기(spec stats-board AC-10053.15, design.md §33 '보고 · 받은 HTML'). 받은 화면은 payload.picks에 칸이 있으면 ctx.picks로 카드 · 핵심 요약을
// 그린다(원장님 체크 skip과 같은 방식 — 칸이 없으면 ctx에 picks 칸을 넣지 않음). 고르기 단추는 없다(onPick 안 넘김).
// c55 · c54 탭 이름이 고른 묶음인지는 모델(TASK-63)이 함께 있어야 하므로 TASK-66 groupPickWiring.test.tsx가 본다 — 여기서는 넘기는 ctx만 엿본다
describe('AC-10053.15: 받은 때의 묶음 고르기', () => {
  const INJWEEK = BOARD_TEMPLATES.find((tpl) => tpl.id === 'injweek')!
  const tpl = { id: INJWEEK.id, name: INJWEEK.name, items: [...INJWEEK.items] }
  const modelCtxs = () => vi.mocked(cardModel).mock.calls.map(([, , ctx]) => ctx)
  const summaryCtxs = () => vi.mocked(summaryLines).mock.calls.map(([, ctx]) => ctx)
  const pickButtons = (container: HTMLElement) => [...container.querySelectorAll('button')].filter((button) => button.textContent?.includes('묶음 고르기'))
  beforeEach(() => {
    vi.mocked(cardModel).mockClear()
    vi.mocked(summaryLines).mockClear()
  })

  it('AC-10053.15: picks에 칸이 있으면 카드 · 핵심 요약에 넘기는 ctx에 payload의 picks가 있고(skip과 함께), 묶음 고르기 단추는 없다', () => {
    const picks = { c55: ['체외충격파', '주사'], c54: ['도수치료'] }
    const { container } = render(<ReportView payload={payload({ template: tpl, picks, skip: ['원장 B'] })} />)
    expect(card(container, 'c55')).not.toBeNull()
    expect(card(container, 'c54')).not.toBeNull()
    const ids = vi.mocked(cardModel).mock.calls.map(([item]) => item.id)
    expect(ids).toEqual(expect.arrayContaining(['c55', 'c54']))
    expect(modelCtxs().length).toBeGreaterThan(0)
    for (const ctx of modelCtxs()) {
      expect(ctx.picks).toEqual({ c55: ['체외충격파', '주사'], c54: ['도수치료'] })
      expect(ctx.skip).toEqual(['원장 B'])
    }
    expect(summaryCtxs().length).toBeGreaterThan(0)
    for (const ctx of summaryCtxs()) expect(ctx.picks).toEqual({ c55: ['체외충격파', '주사'], c54: ['도수치료'] })
    expect(pickButtons(container)).toEqual([])
  })

  it('AC-10053.15: 빈 picks · picks 칸이 없는 자료면 카드 · 핵심 요약 ctx에 picks 칸이 없다(지금 ctx 모양 그대로)', () => {
    for (const over of [{ picks: {} }, {}] as Partial<ExportPayload>[]) {
      vi.mocked(cardModel).mockClear()
      vi.mocked(summaryLines).mockClear()
      const { container, unmount } = render(<ReportView payload={payload({ template: tpl, ...over })} />)
      expect(modelCtxs().length).toBeGreaterThan(0)
      for (const ctx of modelCtxs()) expect('picks' in ctx).toBe(false)
      expect(summaryCtxs().length).toBeGreaterThan(0)
      for (const ctx of summaryCtxs()) expect(ctx).toEqual(ALL)
      expect(pickButtons(container)).toEqual([])
      unmount()
    }
  })
})
