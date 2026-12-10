// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import type { StayTotals } from '@/lib/analytics/board/stays'
import type { BoardCtx, CardModel, TableModel } from '@/types/statsBoard'
import type { OpsSlice } from '../collect/ops'
import { OPS_STAYS, opsData } from '../fixtures/ops'
import { MODELS } from '../models/ops'
import { StayCodesContext } from '../stay/context'
import type { StayCodesView } from '../stay/useStayCodes'
import type { CustomProps } from './index'
import { CUSTOM } from './ops'

// 102 환자가 머문 시간 부품(spec new-stay REQ-10905, 시안 docs/mockups/new-stay/index.html): 코드 띠 · 한 줄 · 종류 네 칸 · 고르기 ·
// 1시간 넘게 · 그림 둘. 자료는 모델(models/ops c102)이 만든 것을 그대로 쓰고, 고른 코드는 문맥(StayCodesContext, 가짜)에서 읽는다.
// 코드 · 이름 · 숫자는 모두 지어낸 값이다

afterEach(cleanup)

const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
type Custom = Extract<NonNullable<Extract<CardModel, { kind: 'ok' }>['viz']>, { kind: 'custom' }>

function vizOf(over: Partial<OpsSlice> = {}): Custom {
  const model = MODELS.c102!(opsData(over), CTX)
  if (model.kind !== 'ok' || model.viz?.kind !== 'custom') throw new Error(JSON.stringify(model))
  return model.viz
}
function codes(over: Partial<StayCodesView> = {}): StayCodesView {
  return {
    state: 'ready',
    view: [],
    skip: [],
    error: null,
    busy: false,
    add: vi.fn(async () => true),
    remove: vi.fn(async () => true),
    retry: vi.fn(),
    ...over,
  }
}
type Draw = { value?: StayCodesView | null; props?: Partial<CustomProps>; viz?: Custom; viewing?: boolean }
function draw({ value = codes(), props = {}, viz = vizOf(), viewing = false }: Draw = {}) {
  const onToast = vi.fn()
  const Part = CUSTOM.c102!
  render(
    <ViewingProvider viewing={viewing ? { hospitalId: 'h1', name: '보는 의원' } : null}>
      <StayCodesContext.Provider value={value}>{Part({ data: viz.data, fallback: viz.fallback, ctx: CTX, mode: 'stats', readOnly: false, onToast, ...props })}</StayCodesContext.Provider>
    </ViewingProvider>,
  )
  return { onToast }
}
const strip = () => screen.getByRole('group', { name: '처방 코드 고르기' })
const find = () => screen.getByRole('searchbox', { name: '코드 찾기' }) as HTMLInputElement
const SAVE_LINE = '고른 코드는 병원 설정으로 저장돼요. 비트 PC에서 다음에 불러올 때부터 모든 PC에 똑같이 보여요.'
const HINT = '물리치료 받는 재진은 먼저 수납해서 짧게 나와요. 물리치료 코드를 빼고 보면 더 정확해요.'

describe('AC-10905.3 코드 띠', () => {
  it('AC-10905.3: 늘 펼친 띠 — 볼 처방 코드 · 뺄 처방 코드 · 코드 찾기 줄(칸 안내) · 저장 한 줄, 빈 쪽은 빈 글', () => {
    draw()
    const box = strip()
    expect(within(box).getByText('볼 처방 코드')).toBeTruthy()
    expect(within(box).getByText('뺄 처방 코드')).toBeTruthy()
    expect(within(box).getByText('고르지 않았어요 · 모든 내원을 봐요')).toBeTruthy()
    expect(within(box).getByText('고르지 않았어요')).toBeTruthy()
    expect(find().placeholder).toBe('코드나 이름으로 찾기 (예: 물리치료, PT101)')
    expect(find().type).toBe('search')
    expect(within(box).getByText(SAVE_LINE)).toBeTruthy()
  })

  it('AC-10905.3: 칩은 코드 + 이름(모르면 코드만), 볼 코드는 파랑 · 뺄 코드는 주황, × 단추 풍선 빼기 · 읽는 이름 {code} {name} 볼/뺄 코드에서 지우기', () => {
    draw({ value: codes({ view: ['MM042'], skip: ['DS060', 'ZZ999'] }) })
    const box = strip()
    const view = within(box).getByRole('button', { name: 'MM042 표층열 치료 볼 코드에서 지우기' })
    expect(view.getAttribute('title')).toBe('빼기')
    const viewChip = view.closest('[data-chip]')!
    expect(viewChip.textContent).toBe('MM042표층열 치료')
    expect(viewChip.className).toContain('bg-accent-soft')
    const skipChip = within(box).getByRole('button', { name: 'DS060 도수치료 60분 뺄 코드에서 지우기' }).closest('[data-chip]')!
    expect(skipChip.className).toContain('bg-negative-soft')
    expect(within(box).getByRole('button', { name: 'ZZ999 뺄 코드에서 지우기' }).closest('[data-chip]')!.textContent).toBe('ZZ999')
    expect(within(box).queryByText('고르지 않았어요')).toBeNull()
  })

  it('AC-10905.3: 뺄 코드가 하나도 없을 때만 띠 아래 알림 줄이 있다', () => {
    draw({ value: codes({ view: ['MM042'] }) })
    expect(screen.getByText(HINT)).toBeTruthy()
    expect(strip().contains(screen.getByText(HINT))).toBe(false)
    cleanup()
    draw({ value: codes({ skip: ['MM042'] }) })
    expect(screen.queryByText(HINT)).toBeNull()
  })
})

describe('AC-10905.4 코드 찾기', () => {
  it('AC-10905.4: 글을 쓰면 코드 · 이름 · 묶음 이름에 그 글이 든 줄(코드 · 이름 · 묶음)과 [볼 코드에 넣기] [뺄 코드에 넣기], 빈 글이면 목록 없음', () => {
    draw()
    expect(screen.queryByRole('button', { name: /코드에 넣기$/ })).toBeNull()
    fireEvent.change(find(), { target: { value: '물리' } })
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.textContent).toContain('MM042')
    expect(rows[0]!.textContent).toContain('표층열 치료')
    expect(rows[0]!.textContent).toContain('물리치료')
    expect(within(rows[0]!).getByRole('button', { name: '볼 코드에 넣기' })).toBeTruthy()
    expect(within(rows[0]!).getByRole('button', { name: '뺄 코드에 넣기' })).toBeTruthy()
    fireEvent.change(find(), { target: { value: 'ij2' } })
    expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual([expect.stringContaining('IJ201')])
    fireEvent.change(find(), { target: { value: '' } })
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  it('AC-10905.4: 맞는 줄은 6개까지, 없으면 맞는 코드가 없어요', () => {
    const catalog = Array.from({ length: 8 }, (_, i) => ({ code: `PT10${i}`, name: `물리 ${i}` }))
    draw({ viz: vizOf({ catalog }) })
    fireEvent.change(find(), { target: { value: 'pt' } })
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
    fireEvent.change(find(), { target: { value: '없는 글' } })
    expect(screen.getByText('맞는 코드가 없어요')).toBeTruthy()
  })

  it('AC-10905.4: 이미 그쪽에 있으면 그 단추는 누를 수 없고 글이 볼 코드에 있어요 | 뺄 코드에 있어요다', () => {
    draw({ value: codes({ view: ['MM042'], skip: ['DS060'] }) })
    fireEvent.change(find(), { target: { value: '치료' } })
    const rows = screen.getAllByRole('listitem')
    const mm = rows.find((row) => row.textContent!.includes('MM042'))!
    const ds = rows.find((row) => row.textContent!.includes('DS060'))!
    expect((within(mm).getByRole('button', { name: '볼 코드에 있어요' }) as HTMLButtonElement).disabled).toBe(true)
    expect((within(mm).getByRole('button', { name: '뺄 코드에 넣기' }) as HTMLButtonElement).disabled).toBe(false)
    expect((within(ds).getByRole('button', { name: '뺄 코드에 있어요' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('AC-10905.5 넣기 · 지우기 · 오류', () => {
  it('AC-10905.5: 넣기가 저장되면 찾기 칸이 비고 알림 {code} {name}을(를) 볼/뺄 코드에 넣었어요 · 병원 설정에 저장했어요(조사는 이름 받침)', async () => {
    const value = codes()
    const { onToast } = draw({ value })
    fireEvent.change(find(), { target: { value: '물리' } })
    fireEvent.click(screen.getByRole('button', { name: '뺄 코드에 넣기' }))
    expect(value.add).toHaveBeenCalledWith('skip', 'MM042')
    await waitFor(() => expect(onToast).toHaveBeenCalledWith('MM042 표층열 치료를 뺄 코드에 넣었어요 · 병원 설정에 저장했어요'))
    expect(find().value).toBe('')
    fireEvent.change(find(), { target: { value: '60분' } })
    fireEvent.click(screen.getByRole('button', { name: '볼 코드에 넣기' }))
    await waitFor(() => expect(onToast).toHaveBeenLastCalledWith('DS060 도수치료 60분을 볼 코드에 넣었어요 · 병원 설정에 저장했어요'))
  })

  it('AC-10905.5: 저장이 실패하면(false) 알림이 없고 찾기 칸도 그대로다', async () => {
    const value = codes({ add: vi.fn(async () => false) })
    const { onToast } = draw({ value })
    fireEvent.change(find(), { target: { value: '물리' } })
    fireEvent.click(screen.getByRole('button', { name: '볼 코드에 넣기' }))
    await waitFor(() => expect(value.add).toHaveBeenCalledTimes(1))
    await Promise.resolve()
    expect(onToast).not.toHaveBeenCalled()
    expect(find().value).toBe('물리')
  })

  it('AC-10905.5: 칩 × 를 누르면 그 코드를 지운다', () => {
    const value = codes({ skip: ['DS060'] })
    draw({ value })
    fireEvent.click(screen.getByRole('button', { name: 'DS060 도수치료 60분 뺄 코드에서 지우기' }))
    expect(value.remove).toHaveBeenCalledWith('DS060')
  })

  it('AC-10905.5: 저장 실패 글(E-STATS-STAY-SAVE-FAILED)은 띠 안에 보인다', () => {
    draw({ value: codes({ error: 'E-STATS-STAY-SAVE-FAILED' }) })
    expect(within(strip()).getByRole('alert').textContent).toBe(
      '고른 코드를 저장하지 못했어요 · 다시 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요. · 오류 번호 E-STATS-STAY-SAVE-FAILED',
    )
    expect(within(strip()).queryByRole('button', { name: '다시 읽기' })).toBeNull()
  })

  it('AC-10905.5: 읽기 실패면 띠에 E-STATS-STAY-READ-FAILED 글과 [다시 읽기](retry)가 있고 찾기 줄은 없다', () => {
    const value = codes({ state: 'failed', error: 'E-STATS-STAY-READ-FAILED' })
    draw({ value })
    expect(within(strip()).getByRole('alert').textContent).toBe(
      '고른 코드를 읽지 못했어요 · [다시 읽기]를 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요. · 오류 번호 E-STATS-STAY-READ-FAILED',
    )
    fireEvent.click(within(strip()).getByRole('button', { name: '다시 읽기' }))
    expect(value.retry).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('searchbox', { name: '코드 찾기' })).toBeNull()
    expect(screen.queryByText(HINT)).toBeNull()
  })
})

describe('AC-10905.6 쓰기를 못 하는 때', () => {
  const cases: [string, Draw][] = [
    ['읽기만 자리(readOnly)', { props: { readOnly: true } }],
    ['관리자 보는 중', { viewing: true }],
    ['보고 미리 보기', { props: { mode: 'preview' } }],
  ]
  it.each(cases)('AC-10905.6: %s — 칩과 빈 글만, 찾기 줄 · × · 저장 한 줄 · 알림 줄이 없다', (_name, over) => {
    const value = codes({ view: ['MM042'] })
    draw({ ...over, value })
    const box = strip()
    expect(within(box).getByText('표층열 치료')).toBeTruthy()
    expect(within(box).getByText('고르지 않았어요')).toBeTruthy()
    expect(within(box).queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByText('코드 찾기')).toBeNull()
    expect(screen.queryByText(SAVE_LINE)).toBeNull()
    expect(screen.queryByText(HINT)).toBeNull()
  })

  it('AC-10905.6: 고른 코드 문맥이 없으면 띠를 그리지 않고 숫자만 그린다', () => {
    draw({ value: null })
    expect(screen.queryByRole('group', { name: '처방 코드 고르기' })).toBeNull()
    expect(screen.getByRole('group', { name: '환자 종류별 가운데값' })).toBeTruthy()
  })
})

describe('AC-10905.7 ~ AC-10905.10 숫자 · 고르기 · 그림', () => {
  it('AC-10905.7: 띠 아래 한 줄은 모델 글이다', () => {
    draw()
    expect(screen.getByText('큰 숫자는 가운데값이에요(절반은 이보다 빨리 갔어요) · 전체는 지난 30일보다 3분 줄었어요')).toBeTruthy()
  })

  it('AC-10905.8: 네 칸(무리 환자 종류별 가운데값) — 이름 · {med}분(0건이면 –) · 평균 줄, 변화 표시는 전체 칸에만(줄면 초록)', () => {
    draw()
    const cells = within(screen.getByRole('group', { name: '환자 종류별 가운데값' })).getAllByRole('button')
    expect(cells).toHaveLength(4)
    expect(cells.map((cell) => cell.querySelector('[data-cell="name"]')!.textContent)).toEqual(['전체', '신환', '90일초진', '재진'])
    expect(cells.map((cell) => cell.querySelector('[data-cell="value"]')!.textContent)).toEqual(['43분', '67분', '–', '41분'])
    expect(cells.map((cell) => cell.querySelector('[data-cell="foot"]')!.textContent)).toEqual(['평균 47분 · 110건', '평균 71분 · 12건', '0건', '평균 44분 · 98건'])
    const good = cells[0]!.querySelector('.text-positive')
    expect(good?.textContent).toContain('3분')
    expect(cells.slice(1).every((cell) => cell.querySelector('.text-positive, .text-negative') === null)).toBe(true)
  })

  it('AC-10905.9: 아래 그림은 [전체][신환][90일초진][재진](처음 전체) — 고르면 1시간 넘게 줄 · 풍선이 그 종류로, 네 칸을 눌러도 고른다', () => {
    draw()
    expect(screen.getByText('아래 그림은')).toBeTruthy()
    const seg = screen.getByRole('group', { name: '환자 종류' })
    const segButtons = within(seg).getAllByRole('button')
    expect(segButtons.map((one) => one.textContent)).toEqual(['전체', '신환', '90일초진', '재진'])
    expect(segButtons.map((one) => one.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false'])
    const over = () => document.querySelector('[data-part="over"]') as HTMLElement
    expect(over().textContent).toContain('1시간 넘게 있었던 환자')
    expect(over().textContent).toContain('20.0%')
    expect(over().textContent).toContain('22건')
    expect(over().getAttribute('title')).toBe('1시간 넘게 있었던 환자 · 22건 / 110건')
    fireEvent.click(within(seg).getByRole('button', { name: '신환' }))
    expect(over().getAttribute('title')).toBe('1시간 넘게 있었던 신환 · 7건 / 12건')
    expect(over().textContent).toContain('58.3%')
    const cells = within(screen.getByRole('group', { name: '환자 종류별 가운데값' })).getAllByRole('button')
    expect(cells.map((cell) => cell.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false'])
    fireEvent.click(cells[3]!)
    expect(over().getAttribute('title')).toBe('1시간 넘게 있었던 재진 환자 · 15건 / 98건')
    expect(within(seg).getByRole('button', { name: '재진' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-10905.10: 요일별 가운데값(곁글 {종류}) · 시간대별 가운데값(곁글 {종류} · 접수한 시각) 막대가 나란히(1280px보다 좁으면 위아래), 몇 칸만 비면 그림 아래 한 줄', () => {
    draw()
    const two = document.querySelector('[data-part="charts"]') as HTMLElement
    expect(two.className).toContain('min-[1280px]:grid-cols-2')
    const heads = within(two).getAllByRole('heading', { level: 4 })
    expect(heads.map((head) => head.textContent)).toEqual(['요일별 가운데값전체', '시간대별 가운데값전체 · 접수한 시각'])
    expect(two.querySelectorAll('svg')).toHaveLength(2)
    expect([...two.querySelectorAll('svg')[0]!.querySelectorAll('text')].map((one) => one.textContent)).toContain('토')
    expect(screen.getByText('내원이 5건이 안 되는 칸은 막대 없이 비워 뒀어요')).toBeTruthy()
    expect(screen.queryByText('칸마다 내원이 5건이 안 돼서 막대를 그리지 않았어요')).toBeNull()
  })

  it('AC-10905.10: 한 그림의 모든 칸이 5건이 안 되면 그 그림 대신 한 줄(신환: 둘 다), 몇 칸만 빈 그림이 없으면 아래 한 줄도 없다', () => {
    draw()
    fireEvent.click(within(screen.getByRole('group', { name: '환자 종류' })).getByRole('button', { name: '신환' }))
    const two = document.querySelector('[data-part="charts"]') as HTMLElement
    expect(within(two).getAllByText('칸마다 내원이 5건이 안 돼서 막대를 그리지 않았어요')).toHaveLength(2)
    expect(two.querySelectorAll('svg')).toHaveLength(0)
    expect(screen.queryByText('내원이 5건이 안 되는 칸은 막대 없이 비워 뒀어요')).toBeNull()
    expect(within(two).getAllByRole('heading', { level: 4 }).map((head) => head.textContent)).toEqual(['요일별 가운데값신환', '시간대별 가운데값신환 · 접수한 시각'])
  })
})

describe('AC-10905.12 고른 코드에 맞는 내원이 없음 · 깨진 자료', () => {
  it('AC-10905.12: 센 내원 0건 + 코드로 뺀 내원이 있으면 띠는 그대로 두고 그 아래 고른 코드에 맞는 내원이 없어요만(네 칸 · 그림 없음)', () => {
    const none: StayTotals = { ...OPS_STAYS, noView: 110, types: OPS_STAYS.types.map(() => ({ n: 0, med: null, sum: 0, over: 0 })) }
    draw({ value: codes({ view: ['IJ201'] }), viz: vizOf({ stay: { now: none, prev: null, known: true } }) })
    expect(strip()).toBeTruthy()
    expect(screen.getByText('고른 코드에 맞는 내원이 없어요')).toBeTruthy()
    expect(screen.queryByRole('group', { name: '환자 종류별 가운데값' })).toBeNull()
    expect(document.querySelector('[data-part="charts"]')).toBeNull()
  })

  it('AC-10004.7: 자료 모양이 틀리면 대체 표를 그린다', () => {
    const fallback: TableModel = { head: ['환자', '가운데값(분)'], rows: [['전체', 43]], lefts: [0] }
    draw({ viz: { kind: 'custom', key: 'c102', data: { nope: true }, fallback } })
    expect(screen.getByRole('table')).toBeTruthy()
    expect(screen.queryByRole('group', { name: '처방 코드 고르기' })).toBeNull()
  })
})
