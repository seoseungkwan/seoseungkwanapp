// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { statsRange, type StatsInput } from '@/components/stats/view'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { nestedBoxes } from '@/testing/boxes'
import type { OnceDoctor, PickOnce } from '@/types/monthOnce'
import type { DayPayload } from '@/types/payload'
import type { RxPick } from '@/types/rxPicks'
import { pickKeyOf } from '../pickSet'
import { groupKey } from '../treatmentView'
import { RxMonthOnceSection } from './RxMonthOnceSection'

// '1회 신환 환자' 카드 (rx-month-once REQ-4307, design.md §3 RxMonthOnceSection, 시안 docs/mockups/rx-month-once 4판).
// 고른 처방 저장소는 가짜다. 처방 코드·이름·숫자는 이 파일에서 지어낸 값이다

vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn() }))

const TODAY = '2026-12-03' // 최근 90일 = 9월 4일 ~ 12월 2일(시안과 같은 기간)
const TITLE = '1회 신환 환자'
const DESC_RX = '첫 내원일에 이 처방을 받은 신환 가운데 그 달 말일까지 이 처방을 다시 안 받은 신환을 달마다 봐요. 다른 진료로 다시 온 것은 상관없어요'
const DESC_ALL =
  '첫 내원일에 고른 처방 중 하나라도 받은 신환 가운데 그 달 말일까지 고른 처방을 하나도 다시 안 받은 신환을 달마다 봐요. 다른 진료로 다시 온 것은 상관없고, 여러 처방을 받은 신환도 한 번만 세요'
const PICK_NOTE = '처방은 처방 탭 › 처방 골라 보기에서 고른 것이에요.'
const NO_PICK = '처방 탭 › 처방 골라 보기에서 처방을 고르면 여기서 볼 수 있어요.'
const NO_DATA = '이 기간에 불러온 자료가 없어요.'
const ALL = '고른 처방 합쳐서'
const FOOT = '집계 중 = 이번 달(말일이 지나야 숫자가 굳어요). 막대는 그 달 신환 중 1회 신환 환자 비율이에요.'
const MISSING = '이 기간 일부 날은 그 달 말일까지 다시 왔는지를 세기 전에 저장돼 비웠어요. 그 달을 다시 불러오면 보여요.'
const SET_CHANGED = '처방 고르기를 바꾼 뒤 아직 다시 불러오지 않은 날은 합쳐 본 숫자를 비웠어요. 이 기간을 다시 불러오면 보여요.'
const READING = '고른 처방을 읽는 중이에요'

const SW: RxPick = { code: 'SW01', name: '충격파' }
const MT: RxPick = { code: 'MT30', name: '도수치료' }
// 고른 처방 열쇠는 판 2(rx-once-doctor AC-2303.2) — 날 줄 열쇠도 같은 것이라야 합쳐서 숫자가 보인다
const KEY = pickKeyOf([SW.code, MT.code])

type Line = { code: string; name?: string; newPatients: number; monthOnce?: number; doctors?: OnceDoctor[] }
function day(ymd: string, lines: readonly Line[], extra: { to?: string; pick?: PickOnce } = {}): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients: 40, newPatients: 8, returning: 32, unknown: 0 },
    rx: lines.map(({ code, name, newPatients, monthOnce, doctors }) => ({
      code,
      name: name ?? `처방 ${code}`,
      type: '3',
      patients: newPatients + 3,
      newPatients,
      returning: 3,
      ...(monthOnce === undefined ? {} : { monthOnce }),
      ...(doctors === undefined ? {} : { onceDoctors: doctors }),
    })),
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
    ...(extra.to === undefined ? {} : { monthOnceTo: extra.to }),
    ...(extra.pick === undefined ? {} : { pickOnce: extra.pick }),
  }
}
const pick = (newPatients: number, once: number, key = KEY, doctors?: OnceDoctor[]): PickOnce => ({ key, newPatients, once, ...(doctors === undefined ? {} : { doctors }) })
const lines = (sw: [number, number], mt: [number, number]): Line[] => [
  { code: SW.code, newPatients: sw[0], monthOnce: sw[1] },
  { code: MT.code, newPatients: mt[0], monthOnce: mt[1] },
]
// 달마다 하루씩. 12월은 이번 달(셈 끝 날 = 어제)
const DAYS = [
  day('2026-09-10', lines([30, 14], [25, 6]), { to: '2026-09-30', pick: pick(55, 18) }),
  day('2026-10-15', lines([44, 19], [38, 9]), { to: '2026-10-31', pick: pick(79, 24) }),
  day('2026-11-20', lines([42, 17], [35, 8]), { to: '2026-11-30', pick: pick(76, 22) }),
  day('2026-12-01', lines([6, 6], [4, 4]), { to: '2026-12-02', pick: pick(10, 9) }),
]

const inputOf = (days: readonly DayPayload[] = DAYS): StatsInput => ({ days, covered: [{ from: '2026-09-01', to: '2026-12-02' }], range: statsRange(TODAY, '90d') })
const draw = (input: StatsInput = inputOf(), active = true) => render(<RxMonthOnceSection input={input} active={active} />)

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const cardEl = () => screen.getByRole('heading', { level: 2, name: TITLE }).closest('section')!
const inCard = () => within(cardEl())
const pickButtons = () => within(inCard().getByRole('group', { name: '처방' })).getAllByRole('button')
const buttonNames = () => pickButtons().map((b) => b.textContent)
const pressed = () => pickButtons().map((b) => b.getAttribute('aria-pressed'))
const tableRows = () => within(inCard().getByRole('table')).getAllByRole('row')
const cellsOf = (row: HTMLElement) => Array.from(row.children) as HTMLElement[]
const rowTexts = () => tableRows().map((row) => cellsOf(row).map((cell) => cell.textContent))
const rowNamed = (label: string) => tableRows().find((row) => cellsOf(row)[0]!.textContent!.startsWith(label))!
const valueCell = (label: string) => cellsOf(rowNamed(label))[2]!
const fillOf = (label: string) => valueCell(label).querySelector<HTMLElement>('[data-fill]')
const trackOf = (label: string) => valueCell(label).querySelector<HTMLElement>('[data-track]')
const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const tableShown = () => inCard().findByRole('table')
function inOrder(...els: Element[]) {
  for (let i = 1; i < els.length; i += 1) expect(els[i - 1]!.compareDocumentPosition(els[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
}

beforeEach(() => {
  vi.mocked(readRxPicks).mockReset()
  vi.mocked(readRxPicks).mockResolvedValue([SW, MT])
})

afterEach(cleanup)

describe('AC-4307.2·AC-2303.2: 차례 · 단추', () => {
  it('AC-4307.2: 처음 열면 [고른 처방 합쳐서]가 눌려 있고, 차례는 합쳐서 설명 · 처방 안내 · 단추 줄 · 머리 줄 · 달 줄 · 합계 · 아래 글이다', async () => {
    draw()
    await tableShown()
    expect(buttonNames()).toEqual([ALL, SW.name, MT.name])
    expect(pressed()).toEqual(['true', 'false', 'false'])
    expect(pickButtons().every((b) => b.getAttribute('type') === 'button')).toBe(true)
    const desc = inCard().getByText(DESC_ALL)
    const note = inCard().getByText(PICK_NOTE)
    const group = inCard().getByRole('group', { name: '처방' })
    const table = inCard().getByRole('table')
    const total = inCard().getByText(/^합계 · /)
    const foot = inCard().getByText(FOOT)
    inOrder(desc, note, group, table, total, foot)
    expect(rowTexts()[0]).toEqual(['달', '고른 처방 신환', '1회 신환 환자'])
    expect(inCard().queryByText(DESC_RX)).toBeNull()
    expect(inCard().queryByText(MISSING)).toBeNull()
    expect(inCard().queryByText(SET_CHANGED)).toBeNull()
    expect(nestedBoxes(cardEl())).toEqual([])
  })

  it('AC-4307.2: 처방 단추를 누르면 그 단추만 눌리고 설명·머리 줄·숫자가 그 처방으로 바뀐다. [고른 처방 합쳐서]를 누르면 돌아온다', async () => {
    draw()
    await tableShown()
    fireEvent.click(screen.getByRole('button', { name: SW.name }))
    expect(pressed()).toEqual(['false', 'true', 'false'])
    expect(inCard().getByText(DESC_RX)).toBeTruthy()
    expect(inCard().queryByText(DESC_ALL)).toBeNull()
    expect(rowTexts()[0]).toEqual(['달', '그 처방 신환', '1회 신환 환자'])
    expect(rowTexts()[1]).toEqual(['9월 4일~', '30명', '14명 · 46.6%'])
    fireEvent.click(screen.getByRole('button', { name: ALL }))
    expect(pressed()).toEqual(['true', 'false', 'false'])
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(rowTexts()[1]).toEqual(['9월 4일~', '55명', '18명 · 32.7%'])
  })

  it('AC-4307.2: 단추 이름은 고른 처방 이름이고, 이름이 비면 코드다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([MT, { code: 'XR10', name: ' ' }])
    draw()
    await tableShown()
    expect(buttonNames()).toEqual([ALL, MT.name, 'XR10'])
  })

  it('AC-4307.2·AC-4307.5: 누른 처방이 다시 읽은 고르기에서 빠지면 [고른 처방 합쳐서]로 돌아간다', async () => {
    const { rerender } = draw()
    await tableShown()
    fireEvent.click(screen.getByRole('button', { name: SW.name }))
    vi.mocked(readRxPicks).mockResolvedValueOnce([MT])
    rerender(<RxMonthOnceSection input={inputOf()} active={false} />)
    rerender(<RxMonthOnceSection input={inputOf()} active={true} />)
    await waitFor(() => expect(buttonNames()).toEqual([ALL, MT.name]))
    expect(pressed()).toEqual(['true', 'false'])
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
  })

  it('AC-4307.2: 못 센 날 글·고르기 바뀜 글은 그런 날이 있을 때만 아래 글 뒤에 이 차례로 있다', async () => {
    const days = [day('2026-09-10', lines([30, 14], [25, 6]), { pick: pick(55, 18) }), day('2026-10-15', lines([44, 19], [38, 9]), { to: '2026-10-31' }), DAYS[2]!]
    draw(inputOf(days))
    await tableShown()
    inOrder(inCard().getByText(FOOT), inCard().getByText(MISSING), inCard().getByText(SET_CHANGED))
  })
})

describe('AC-4307.3·AC-2303.2: 달 줄 · 막대 · 합계', () => {
  it('AC-4307.3: 달 줄은 "{n}명"과 "{a}명 · {p}%"(비율 버림 뒤 toFixed(1))이고, 이번 달 줄은 "집계 중" 표가 있다', async () => {
    draw()
    await tableShown()
    expect(rowTexts().slice(1)).toEqual([
      ['9월 4일~', '55명', '18명 · 32.7%'],
      ['10월', '79명', '24명 · 30.3%'],
      ['11월', '76명', '22명 · 28.9%'],
      ['12월 ~2일집계 중', '10명', '9명 · 90.0%'],
    ])
    const tag = within(cellsOf(rowNamed('12월'))[0]!).getByText('집계 중')
    expect(classes(tag)).toEqual(expect.arrayContaining(['rounded-full', 'text-caption', 'font-semibold']))
    expect(within(cellsOf(rowNamed('11월'))[0]!).queryByText('집계 중')).toBeNull()
    // "{a}명"은 굵게
    const strong = within(valueCell('9월')).getByText('18명')
    expect(classes(strong)).toEqual(expect.arrayContaining(['font-semibold', 'text-ink']))
    expect(inCard().getByText('합계 · 신환 220명 중 1회 신환 환자 73명(33.1%)')).toBeTruthy()
    expect(inCard().getByText(FOOT)).toBeTruthy()
  })

  it('AC-4307.3: 막대 길이 = 비율 %(트랙 전체 = 100%). 지난 달은 accent, 이번 달은 옅은 색(st-h2) + accent 테두리다', async () => {
    draw()
    await tableShown()
    expect(fillOf('9월')!.style.width).toBe('32.7%')
    expect(fillOf('10월')!.style.width).toBe('30.3%')
    expect(fillOf('12월')!.style.width).toBe('90%')
    expect(classes(fillOf('9월')!)).toContain('bg-accent')
    expect(classes(fillOf('9월')!)).not.toContain('bg-st-h2')
    expect(classes(fillOf('12월')!)).toEqual(expect.arrayContaining(['bg-st-h2', 'border', 'border-accent']))
    expect(classes(fillOf('12월')!)).not.toContain('bg-accent')
    expect(trackOf('9월')!.getAttribute('aria-hidden')).toBe('true')
  })

  it('AC-4307.3: 처방 하나 보기에서 비율 100이면 "100.0%"·막대 100%이고, 1회 0명이면 "0명 · 0.0%"에 빈 막대다', async () => {
    const days = [day('2026-10-15', lines([7, 0], [3, 3]), { to: '2026-10-31', pick: pick(10, 3) }), DAYS[3]!]
    draw(inputOf(days))
    await tableShown()
    fireEvent.click(screen.getByRole('button', { name: SW.name }))
    expect(cellsOf(rowNamed('10월')).map((c) => c.textContent)).toEqual(['10월', '7명', '0명 · 0.0%'])
    expect(trackOf('10월')).toBeTruthy()
    expect(fillOf('10월')).toBeNull()
    expect(cellsOf(rowNamed('12월')).map((c) => c.textContent)).toEqual(['12월 ~2일집계 중', '6명', '6명 · 100.0%'])
    expect(fillOf('12월')!.style.width).toBe('100%')
  })

  it('AC-4307.3: 신환 0인 달은 "신환 0명"·"–"이고 막대 자리가 없다', async () => {
    draw(inputOf([DAYS[1]!]))
    await tableShown()
    expect(cellsOf(rowNamed('9월')).map((c) => c.textContent)).toEqual(['9월 4일~', '신환 0명', '–'])
    expect(trackOf('9월')).toBeNull()
    expect(inCard().getByText('합계 · 신환 79명 중 1회 신환 환자 24명(30.3%)')).toBeTruthy()
  })

  it('AC-4307.3: 처방 하나 보기에서 1회를 모르는 달은 신환 수 + 빈 막대 + "–"이고 합계는 "합계 · 신환 {N}명 · 1회 신환 환자 –"다', async () => {
    const days = [DAYS[0]!, day('2026-10-15', [{ code: SW.code, newPatients: 7 }], { to: '2026-10-31', pick: pick(7, 2) })]
    draw(inputOf(days))
    await tableShown()
    fireEvent.click(screen.getByRole('button', { name: SW.name }))
    expect(cellsOf(rowNamed('10월')).map((c) => c.textContent)).toEqual(['10월', '7명', '–'])
    expect(trackOf('10월')).toBeTruthy()
    expect(fillOf('10월')).toBeNull()
    expect(inCard().getByText('합계 · 신환 37명 · 1회 신환 환자 –')).toBeTruthy()
    expect(inCard().getByText(MISSING)).toBeTruthy()
  })

  it('AC-4307.3: 합쳐서 보기에서 고르기 바뀐 달은 신환 "–" + 빈 막대 + "–"이고 합계는 "합계 · 신환 – · 1회 신환 환자 –"다', async () => {
    const days = [DAYS[0]!, day('2026-10-15', lines([44, 19], [38, 9]), { to: '2026-10-31', pick: pick(79, 24, groupKey([SW.code])) })]
    draw(inputOf(days))
    await tableShown()
    expect(cellsOf(rowNamed('10월')).map((c) => c.textContent)).toEqual(['10월', '–', '–'])
    expect(trackOf('10월')).toBeTruthy()
    expect(fillOf('10월')).toBeNull()
    expect(inCard().getByText('합계 · 신환 – · 1회 신환 환자 –')).toBeTruthy()
    expect(inCard().getByText(SET_CHANGED)).toBeTruthy()
    expect(inCard().queryByText(MISSING)).toBeNull()
  })

  it('AC-4307.3: 합계 신환이 0명이면 비율 자리는 "–"다', async () => {
    draw(inputOf([day('2026-10-15', [{ code: 'XR10', newPatients: 4, monthOnce: 1 }], { to: '2026-10-31' })]))
    await tableShown()
    expect(inCard().getByText('합계 · 신환 0명 중 1회 신환 환자 0명(–)')).toBeTruthy()
  })
})

describe('AC-4307.4: 빈 상태 · 읽는 중 · 읽기 실패', () => {
  it('AC-4307.4: 보는 범위에 날 줄이 없으면 합쳐서 설명과 자료 없음 상자만 있다(고른 처방을 읽는 중이어도)', () => {
    vi.mocked(readRxPicks).mockReturnValue(new Promise(() => undefined))
    draw(inputOf([day('2026-08-20', lines([3, 1], [2, 1]), { to: '2026-08-31', pick: pick(5, 2) })]))
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(inCard().getByText(NO_DATA)).toBeTruthy()
    expect(inCard().queryByRole('group')).toBeNull()
    expect(inCard().queryByRole('table')).toBeNull()
    expect(inCard().queryByText(PICK_NOTE)).toBeNull()
    expect(inCard().queryByText(READING)).toBeNull()
  })

  it('AC-4307.4: 날 줄은 있는데 고른 처방이 없으면 합쳐서 설명과 고른 처방 없음 상자만 있다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([])
    draw()
    expect(await inCard().findByText(NO_PICK)).toBeTruthy()
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(inCard().queryByRole('group')).toBeNull()
    expect(inCard().queryByRole('table')).toBeNull()
    expect(inCard().queryByText(PICK_NOTE)).toBeNull()
  })

  it('AC-4307.4: 고른 처방을 처음 읽는 중이면 합쳐서 설명과 "고른 처방을 읽는 중이에요"다', () => {
    vi.mocked(readRxPicks).mockReturnValue(new Promise(() => undefined))
    draw()
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(inCard().getByRole('status').textContent).toBe(READING)
    expect(inCard().queryByRole('table')).toBeNull()
    expect(inCard().queryByRole('group')).toBeNull()
  })

  it('AC-4307.4·AC-4307.5: 처음 읽기에 실패하면 E-STATS-PICK-READ-FAILED 안내와 [다시 읽기]이고, 누르면 다시 읽어 표를 그린다', async () => {
    vi.mocked(readRxPicks).mockRejectedValueOnce(new Error('가짜 실패'))
    draw()
    const alert = await inCard().findByRole('alert')
    expect(alert.textContent).toContain('오류 번호 E-STATS-PICK-READ-FAILED')
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(inCard().queryByRole('table')).toBeNull()
    fireEvent.click(inCard().getByRole('button', { name: '다시 읽기' }))
    expect(readRxPicks).toHaveBeenCalledTimes(2)
    await tableShown()
    expect(inCard().queryByRole('alert')).toBeNull()
  })
})

describe('AC-4307.5: 고르기 다시 읽기', () => {
  it('AC-4307.5: 처음 그릴 때 한 번 읽고, active가 거짓→참이 될 때만 다시 읽는다(참 그대로·참→거짓은 안 읽음)', async () => {
    const { rerender } = draw()
    await tableShown()
    expect(readRxPicks).toHaveBeenCalledTimes(1)
    expect(readRxPicks).toHaveBeenCalledWith()
    rerender(<RxMonthOnceSection input={inputOf()} active={true} />)
    rerender(<RxMonthOnceSection input={inputOf()} active={false} />)
    expect(readRxPicks).toHaveBeenCalledTimes(1)
    rerender(<RxMonthOnceSection input={inputOf()} active={true} />)
    expect(readRxPicks).toHaveBeenCalledTimes(2)
    await act(async () => {})
  })

  it('AC-4307.5: 숨은 채(active 거짓) 처음 그려도 한 번 읽는다', async () => {
    draw(inputOf(), false)
    await tableShown()
    expect(readRxPicks).toHaveBeenCalledTimes(1)
  })

  it('AC-4307.5: 다시 읽는 동안·다시 읽기 실패 때는 앞서 읽은 고르기로 그대로 보인다(읽는 중 글·오류 상자 없음)', async () => {
    const { rerender } = draw()
    await tableShown()
    const again = deferred<RxPick[]>()
    vi.mocked(readRxPicks).mockReturnValueOnce(again.promise)
    rerender(<RxMonthOnceSection input={inputOf()} active={false} />)
    rerender(<RxMonthOnceSection input={inputOf()} active={true} />)
    expect(buttonNames()).toEqual([ALL, SW.name, MT.name])
    expect(inCard().queryByText(READING)).toBeNull()
    await act(async () => again.reject(new Error('가짜 실패')))
    expect(buttonNames()).toEqual([ALL, SW.name, MT.name])
    expect(inCard().queryByRole('alert')).toBeNull()
    expect(inCard().getByRole('table')).toBeTruthy()
  })

  it('AC-4307.5: 앞 읽기의 늦은 답은 버리고 마지막 읽기 답만 쓴다', async () => {
    const first = deferred<RxPick[]>()
    const second = deferred<RxPick[]>()
    vi.mocked(readRxPicks).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { rerender } = draw()
    rerender(<RxMonthOnceSection input={inputOf()} active={false} />)
    rerender(<RxMonthOnceSection input={inputOf()} active={true} />)
    await act(async () => second.resolve([MT]))
    expect(buttonNames()).toEqual([ALL, MT.name])
    await act(async () => first.resolve([SW, MT]))
    expect(buttonNames()).toEqual([ALL, MT.name])
  })

  it('AC-4307.5: 카드가 내려간 뒤 온 답은 상태를 바꾸지 않는다', async () => {
    const late = deferred<RxPick[]>()
    vi.mocked(readRxPicks).mockReturnValueOnce(late.promise)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { unmount } = draw()
    unmount()
    await act(async () => late.resolve([SW]))
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })
})

// ── 원장님별 1회 신환 환자 (rx-once-doctor REQ-2305·REQ-2307, design.md §3 ①, 시안 docs/mockups/rx-once-doctor 1판 ?s=pt · 2판 ?s=admin) ──
// 원장님 이름·처방 코드·숫자는 이 파일에서 지어낸 값이다. 보는 중은 ViewingProvider로 그린다
const SUB_TITLE = '원장님별'
const SUB_DESC = '이 기간 합계예요. 신환은 첫 내원일에 진료한 원장님 몫으로 세요.'
const OLD = '원장님 몫을 세기 전에 저장한 날이 있는 달은 비웠어요. 그 달을 다시 불러오면 보여요.'
const OTHER = '다른 처방 보기'
const OTHER_EMPTY = '처방 고르기'
const OTHER_NOTE = '관리자 화면에서만 보여요. 그 병원의 처방 고르기는 바뀌지 않아요.'
const KIM = '김원장'
const PARK = '박원장'
const NONE = '진료의 미지정'
const XR = { code: 'XR10', name: '견인치료' }
const HP = { code: 'HP20', name: '핫팩' }
const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d7', name: '가짜샘플정형외과' }

type Doc = [name: string, newPatients: number, once: number]
const docs = (list: readonly Doc[]): OnceDoctor[] => list.map(([name, newPatients, once]) => ({ name, newPatients, once }))
// 달마다 하루씩: 고른 처방 둘(충격파·도수치료)과 고르지 않은 처방 둘(견인치료·핫팩). 원장님 몫 합 = 그 줄(합친) 숫자
const DOC_DAYS = [
  day(
    '2026-09-10',
    [
      { code: SW.code, newPatients: 30, monthOnce: 14, doctors: docs([[KIM, 18, 6], [PARK, 12, 8]]) },
      { code: MT.code, newPatients: 25, monthOnce: 6, doctors: docs([[KIM, 15, 4], [PARK, 10, 2]]) },
      { ...XR, newPatients: 9, monthOnce: 4, doctors: docs([[KIM, 5, 3], [PARK, 4, 1]]) },
      { ...HP, newPatients: 3, monthOnce: 1, doctors: docs([[KIM, 3, 1]]) },
    ],
    { to: '2026-09-30', pick: pick(55, 18, KEY, docs([[KIM, 30, 9], [PARK, 24, 9], [NONE, 1, 0]])) },
  ),
  day(
    '2026-10-15',
    [
      { code: SW.code, newPatients: 44, monthOnce: 19, doctors: docs([[KIM, 25, 8], [PARK, 19, 11]]) },
      { code: MT.code, newPatients: 38, monthOnce: 9, doctors: docs([[KIM, 20, 3], [PARK, 17, 6], [NONE, 1, 0]]) },
      { ...XR, newPatients: 12, monthOnce: 5, doctors: docs([[KIM, 7, 3], [PARK, 5, 2]]) },
      { ...HP, newPatients: 2, monthOnce: 0, doctors: docs([[PARK, 2, 0]]) },
    ],
    { to: '2026-10-31', pick: pick(79, 24, KEY, docs([[KIM, 45, 11], [PARK, 33, 13], [NONE, 1, 0]])) },
  ),
  day(
    '2026-11-20',
    [
      { code: SW.code, newPatients: 42, monthOnce: 17, doctors: docs([[KIM, 24, 7], [PARK, 18, 10]]) },
      { code: MT.code, newPatients: 35, monthOnce: 8, doctors: docs([[KIM, 20, 5], [PARK, 15, 3]]) },
      { ...XR, newPatients: 10, monthOnce: 4, doctors: docs([[KIM, 6, 2], [PARK, 4, 2]]) },
      { ...HP, newPatients: 4, monthOnce: 2, doctors: docs([[KIM, 2, 1], [PARK, 2, 1]]) },
    ],
    { to: '2026-11-30', pick: pick(76, 22, KEY, docs([[KIM, 44, 10], [PARK, 31, 12], [NONE, 1, 0]])) },
  ),
  day(
    '2026-12-01',
    [
      { code: SW.code, newPatients: 6, monthOnce: 6, doctors: docs([[KIM, 4, 4], [PARK, 2, 2]]) },
      { code: MT.code, newPatients: 4, monthOnce: 4, doctors: docs([[KIM, 2, 2], [PARK, 2, 2]]) },
      { ...XR, newPatients: 1, monthOnce: 1, doctors: docs([[PARK, 1, 1]]) },
    ],
    { to: '2026-12-02', pick: pick(10, 9, KEY, docs([[KIM, 6, 5], [PARK, 4, 4]])) },
  ),
]
const SUB_HEAD_ALL = ['원장님', '고른 처방 신환', '1회 신환 환자']
const SUB_ALL = [
  ['김원장', '125명', '35명 · 28.0%'],
  ['박원장', '92명', '38명 · 41.3%'],
  ['진료의 미지정', '3명', '0명 · 0.0%'],
]
const SUB_SW = [
  ['김원장', '71명', '25명 · 35.2%'],
  ['박원장', '51명', '31명 · 60.7%'],
]

const drawWith = (input: StatsInput = inputOf(DOC_DAYS), order: readonly string[] = []) => render(<RxMonthOnceSection input={input} active order={order} />)
const viewed = (input: StatsInput) => (
  <ViewingProvider viewing={VIEWING}>
    <RxMonthOnceSection input={input} active />
  </ViewingProvider>
)
const drawViewing = (input: StatsInput = inputOf(DOC_DAYS)) => render(viewed(input))
const subEl = () => inCard().queryByRole('heading', { level: 3, name: SUB_TITLE })?.closest('section') ?? null
const inSub = () => within(subEl()!)
const subShown = () => inCard().findByRole('heading', { level: 3, name: SUB_TITLE })
const subRowEls = () => within(inSub().getByRole('table')).getAllByRole('row')
const subRows = () => subRowEls().map((row) => cellsOf(row).map((cell) => cell.textContent))
const subRowNamed = (name: string) => subRowEls().find((row) => cellsOf(row)[0]!.textContent === name)!
const mainRows = () =>
  within(inCard().getAllByRole('table')[0]!)
    .getAllByRole('row')
    .map((row) => cellsOf(row).map((cell) => cell.textContent))
const otherSelect = () => inCard().queryByRole('combobox', { name: OTHER }) as HTMLSelectElement | null
const chooseOther = (value: string) => fireEvent.change(otherSelect()!, { target: { value } })
const withoutXr = DOC_DAYS.map((row) => ({ ...row, rx: row.rx.filter((line) => line.code !== XR.code) }))

describe('AC-2305: ① 카드 안 원장님별 칸 (rx-once-doctor)', () => {
  it('AC-2305.1: 원장님(진료의 미지정 뺌)이 둘 이상이면 아래 글 다음에 원장님별 칸(h3 · 설명 · 머리 줄 · 원장님 줄)이 있고 숫자는 기간 합계다', async () => {
    drawWith()
    await subShown()
    const heading = inCard().getByRole('heading', { level: 3, name: SUB_TITLE })
    inOrder(inCard().getByText(FOOT), heading, inSub().getByText(SUB_DESC), inSub().getByRole('table'))
    expect(subRows()).toEqual([SUB_HEAD_ALL, ...SUB_ALL])
    // 지금 달 표는 그대로다
    expect(mainRows()[1]).toEqual(['9월 4일~', '55명', '18명 · 32.7%'])
    // "{a}명"은 굵게, 막대 너비 = 비율 %(기간 합계라 진한 색)
    expect(classes(within(subRowNamed(KIM)).getByText('35명'))).toEqual(expect.arrayContaining(['font-semibold', 'text-ink']))
    const fill = subRowNamed(KIM).querySelector<HTMLElement>('[data-fill]')!
    expect(fill.style.width).toBe('28%')
    expect(classes(fill)).toContain('bg-accent')
    expect(classes(fill)).not.toContain('bg-st-h2')
    expect(subRowNamed(PARK).querySelector<HTMLElement>('[data-fill]')!.style.width).toBe('41.3%')
    expect(subRowNamed(NONE).querySelector('[data-track]')).toBeTruthy()
    expect(subRowNamed(NONE).querySelector('[data-fill]')).toBeNull()
    expect(inCard().queryByText(OLD)).toBeNull()
    expect(nestedBoxes(cardEl())).toEqual([])
  })

  it('AC-2305.1: 원장님 줄 차례는 넘겨받은 order(원장님별 환자·매출 표 차례)가 먼저다', async () => {
    drawWith(inputOf(DOC_DAYS), [PARK, NONE])
    await subShown()
    expect(subRows().slice(1).map((row) => row[0])).toEqual([PARK, NONE, KIM])
  })

  it('AC-2305.1·AC-2305.4: 못 센 날 글이 있으면 그 다음에 칸이 있고, 신환·1회를 셀 수 없는 원장님 칸은 "–"(1회는 빈 막대 + "–")다', async () => {
    const days = [{ ...DOC_DAYS[0]!, monthOnceTo: undefined }, ...DOC_DAYS.slice(1)]
    drawWith(inputOf(days))
    await subShown()
    inOrder(inCard().getByText(FOOT), inCard().getByText(MISSING), inCard().getByRole('heading', { level: 3, name: SUB_TITLE }))
    expect(cellsOf(subRowNamed(KIM)).map((c) => c.textContent)).toEqual([KIM, '–', '–'])
    expect(subRowNamed(KIM).querySelector('[data-track]')).toBeTruthy()
    expect(subRowNamed(KIM).querySelector('[data-fill]')).toBeNull()
  })

  it('AC-2305.2: 원장님이 한 분(+ 진료의 미지정)이면 칸이 없다', async () => {
    const one = DOC_DAYS.map((row) => ({
      ...row,
      rx: row.rx.map((line) => ({ ...line, onceDoctors: [{ name: KIM, newPatients: line.newPatients - 1, once: 0 }, { name: NONE, newPatients: 1, once: 0 }] })),
      pickOnce: { ...row.pickOnce!, doctors: docs([[KIM, row.pickOnce!.newPatients, row.pickOnce!.once]]) },
    }))
    drawWith(inputOf(one))
    await tableShown()
    expect(subEl()).toBeNull()
    expect(inCard().queryByText(SUB_DESC)).toBeNull()
  })

  it('AC-2305.2: 표를 그리지 않으면(자료 없음 · 고른 처방 없음 · 읽는 중 · 읽기 실패) 칸이 없다', async () => {
    drawWith(inputOf([]))
    expect(inCard().getByText(NO_DATA)).toBeTruthy()
    expect(subEl()).toBeNull()
    cleanup()
    vi.mocked(readRxPicks).mockResolvedValueOnce([])
    drawWith()
    expect(await inCard().findByText(NO_PICK)).toBeTruthy()
    expect(subEl()).toBeNull()
    cleanup()
    vi.mocked(readRxPicks).mockReturnValueOnce(new Promise(() => undefined))
    drawWith()
    expect(inCard().getByRole('status').textContent).toBe(READING)
    expect(subEl()).toBeNull()
    cleanup()
    vi.mocked(readRxPicks).mockRejectedValueOnce(new Error('가짜 실패'))
    drawWith()
    await inCard().findByRole('alert')
    expect(subEl()).toBeNull()
  })

  it('AC-2305.3: 처방 단추를 바꾸면 원장님 줄과 머리 줄 둘째 칸 글이 그 처방으로 바뀐다', async () => {
    drawWith()
    await subShown()
    fireEvent.click(screen.getByRole('button', { name: SW.name }))
    expect(subRows()).toEqual([['원장님', '그 처방 신환', '1회 신환 환자'], ...SUB_SW])
    fireEvent.click(screen.getByRole('button', { name: ALL }))
    expect(subRows()).toEqual([SUB_HEAD_ALL, ...SUB_ALL])
  })

  it('AC-2305.4: 원장님 몫을 세기 전 날이 든 달이 있으면 칸 아래 원장님 몫 전 글이 있다', async () => {
    const before = { ...DOC_DAYS[0]!, pickOnce: pick(55, 18) }
    drawWith(inputOf([before, ...DOC_DAYS.slice(1)]))
    await subShown()
    inOrder(inSub().getByRole('table'), inSub().getByText(OLD))
    expect(subRows().slice(1)).toEqual([
      [KIM, '–', '–'],
      [PARK, '–', '–'],
      [NONE, '–', '–'],
    ])
    // 지금 달 표는 그대로다(고른 처방 열쇠는 같다)
    expect(mainRows()[1]).toEqual(['9월 4일~', '55명', '18명 · 32.7%'])
    expect(inCard().queryByText(SET_CHANGED)).toBeNull()
  })
})

describe('AC-2307: 보는 중에만 [다른 처방 보기] — ① 카드 (rx-once-doctor)', () => {
  it('AC-2307.1: 그 병원 자기 화면(보는 중 아님)에는 [다른 처방 보기]와 안내 줄이 없다', async () => {
    drawWith()
    await subShown()
    expect(otherSelect()).toBeNull()
    expect(inCard().queryByText(OTHER)).toBeNull()
    expect(inCard().queryByText(OTHER_NOTE)).toBeNull()
  })

  it('AC-2307.2: 보는 중이면 처방 단추 바로 다음에 select(이름표·aria-label "다른 처방 보기")와 안내 한 줄이 있고, 고름은 "처방 고르기" + 신환 많은 차례 "{이름} · 신환 {n}명"이다', async () => {
    drawViewing()
    await subShown()
    const select = otherSelect()!
    expect(select.tagName).toBe('SELECT')
    expect(select.getAttribute('aria-label')).toBe(OTHER)
    expect(inCard().getByText(OTHER).tagName).not.toBe('OPTION')
    expect([...select.options].map((o) => o.textContent)).toEqual([OTHER_EMPTY, '견인치료 · 신환 32명', '핫팩 · 신환 9명'])
    expect([...select.options].map((o) => o.value)).toEqual(['', XR.code, HP.code])
    expect(select.value).toBe('')
    inOrder(inCard().getByRole('group', { name: '처방' }), select, inCard().getByText(OTHER_NOTE), inCard().getAllByRole('table')[0]!)
    expect(pressed()).toEqual(['true', 'false', 'false'])
    expect(nestedBoxes(cardEl())).toEqual([])
  })

  it('AC-2307.3: 처방 하나를 고르면 그 처방 보기가 되어 달 표·원장님 칸·설명·머리 줄이 바뀌고 처방 단추는 모두 눌리지 않는다', async () => {
    drawViewing()
    await subShown()
    chooseOther(XR.code)
    expect(otherSelect()!.value).toBe(XR.code)
    expect(pressed()).toEqual(['false', 'false', 'false'])
    expect(inCard().getByText(DESC_RX)).toBeTruthy()
    expect(inCard().queryByText(DESC_ALL)).toBeNull()
    expect(mainRows()).toEqual([
      ['달', '그 처방 신환', '1회 신환 환자'],
      ['9월 4일~', '9명', '4명 · 44.4%'],
      ['10월', '12명', '5명 · 41.6%'],
      ['11월', '10명', '4명 · 40.0%'],
      ['12월 ~2일집계 중', '1명', '1명 · 100.0%'],
    ])
    expect(inCard().getByText('합계 · 신환 32명 중 1회 신환 환자 14명(43.7%)')).toBeTruthy()
    expect(subRows()).toEqual([
      ['원장님', '그 처방 신환', '1회 신환 환자'],
      [KIM, '18명', '8명 · 44.4%'],
      [PARK, '14명', '6명 · 42.8%'],
    ])
  })

  it('AC-2307.4: 고른 채 처방 단추를 누르면 select는 "처방 고르기"로 돌아가고 그 단추 보기가 되며, "처방 고르기"를 고르면 [고른 처방 합쳐서]로 돌아간다', async () => {
    drawViewing()
    await subShown()
    chooseOther(XR.code)
    fireEvent.click(screen.getByRole('button', { name: SW.name }))
    expect(otherSelect()!.value).toBe('')
    expect(pressed()).toEqual(['false', 'true', 'false'])
    expect(subRows().slice(1)).toEqual(SUB_SW)
    chooseOther(HP.code)
    expect(pressed()).toEqual(['false', 'false', 'false'])
    chooseOther('')
    expect(otherSelect()!.value).toBe('')
    expect(pressed()).toEqual(['true', 'false', 'false'])
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(subRows().slice(1)).toEqual(SUB_ALL)
  })

  it('AC-2307.2·AC-2307.3·AC-2307.4: 그 의원이 고른 처방이 없으면 고른 처방 없음 상자 자리에 select·안내만 있고, 고르면 그 처방 표를 그린다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([])
    drawViewing()
    await waitFor(() => expect(otherSelect()).toBeTruthy())
    expect([...otherSelect()!.options].map((o) => o.textContent)).toEqual([OTHER_EMPTY, '처방 SW01 · 신환 122명', '처방 MT30 · 신환 102명', '견인치료 · 신환 32명', '핫팩 · 신환 9명'])
    expect(inCard().queryByText(NO_PICK)).toBeNull()
    expect(inCard().getByText(OTHER_NOTE)).toBeTruthy()
    expect(inCard().queryByRole('table')).toBeNull()
    expect(inCard().queryByRole('group')).toBeNull()
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    chooseOther(XR.code)
    expect(mainRows()[1]).toEqual(['9월 4일~', '9명', '4명 · 44.4%'])
    expect(subRows().slice(1)).toEqual([
      [KIM, '18명', '8명 · 44.4%'],
      [PARK, '14명', '6명 · 42.8%'],
    ])
    expect(inCard().getByText(DESC_RX)).toBeTruthy()
    expect(inCard().queryByRole('group')).toBeNull()
    expect(inCard().queryByText(PICK_NOTE)).toBeNull()
    chooseOther('')
    expect(inCard().queryByRole('table')).toBeNull()
    expect(otherSelect()).toBeTruthy()
    expect(inCard().queryByText(NO_PICK)).toBeNull()
  })

  it('AC-2307.2: 다른 처방 목록이 비면 select가 없다(고른 처방이 없으면 고른 처방 없음 상자 그대로)', async () => {
    drawViewing(inputOf(DAYS))
    await tableShown()
    expect(otherSelect()).toBeNull()
    expect(inCard().queryByText(OTHER_NOTE)).toBeNull()
    cleanup()
    vi.mocked(readRxPicks).mockResolvedValue([])
    drawViewing(inputOf([day('2026-10-15', [{ code: SW.code, newPatients: 0 }], { to: '2026-10-31' })]))
    expect(await inCard().findByText(NO_PICK)).toBeTruthy()
    expect(otherSelect()).toBeNull()
  })

  it('AC-2307.5: 고른 처방이 보는 기간 목록에서 빠지면 고름이 풀려 "처방 고르기"와 [고른 처방 합쳐서]로 그린다', async () => {
    const { rerender } = drawViewing()
    await subShown()
    chooseOther(XR.code)
    rerender(viewed(inputOf(withoutXr)))
    expect(otherSelect()!.value).toBe('')
    expect([...otherSelect()!.options].map((o) => o.value)).toEqual(['', HP.code])
    expect(pressed()).toEqual(['true', 'false', 'false'])
    expect(subRows().slice(1)).toEqual(SUB_ALL)
    // 다시 그 처방이 든 기간이 와도 풀린 채다
    rerender(viewed(inputOf(DOC_DAYS)))
    expect(otherSelect()!.value).toBe('')
    expect(pressed()).toEqual(['true', 'false', 'false'])
  })

  it('AC-2307.2: 고른 처방을 처음 읽는 중이거나 읽기에 실패하면 select가 없다', async () => {
    vi.mocked(readRxPicks).mockReturnValueOnce(new Promise(() => undefined))
    drawViewing()
    expect(inCard().getByRole('status').textContent).toBe(READING)
    expect(otherSelect()).toBeNull()
    cleanup()
    vi.mocked(readRxPicks).mockRejectedValueOnce(new Error('가짜 실패'))
    drawViewing()
    await inCard().findByRole('alert')
    expect(otherSelect()).toBeNull()
  })

  it('AC-2307.6: 고르고 바꿔도 고른 처방을 다시 읽거나 브라우저 저장소에 쓰지 않는다', async () => {
    drawViewing()
    await subShown()
    chooseOther(XR.code)
    fireEvent.click(screen.getByRole('button', { name: MT.name }))
    chooseOther(HP.code)
    chooseOther('')
    expect(readRxPicks).toHaveBeenCalledTimes(1)
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0)
  })
})
