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
import { OnceDoctorsSection } from './OnceDoctorsSection'
import { RxMonthOnceSection } from './RxMonthOnceSection'

// 원장님별 탭 '원장님별 1회 신환 환자' 카드 (rx-once-doctor REQ-2306·REQ-2307, design.md §3 ②, 시안 docs/mockups/rx-once-doctor 1판 ?s=dr · 2판 ?s=admin-dr).
// 고른 처방 저장소는 가짜다. 원장님 이름·처방 코드·숫자는 이 파일에서 지어낸 값이다. 보는 중은 ViewingProvider로 그린다

vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn() }))

const TODAY = '2026-12-03' // 최근 90일 = 9월 4일 ~ 12월 2일(시안과 같은 기간)
const TITLE = '원장님별 1회 신환 환자'
const DESC_RX = '첫 내원일에 이 처방을 받은 신환 가운데 그 달 말일까지 이 처방을 다시 안 받은 신환을 달마다 봐요. 다른 진료로 다시 온 것은 상관없어요'
const DESC_ALL =
  '첫 내원일에 고른 처방 중 하나라도 받은 신환 가운데 그 달 말일까지 고른 처방을 하나도 다시 안 받은 신환을 달마다 봐요. 다른 진료로 다시 온 것은 상관없고, 여러 처방을 받은 신환도 한 번만 세요'
const DR_NOTE = '신환은 첫 내원일에 진료한 원장님 몫으로 세요.'
const PICK_NOTE = '처방은 처방 탭 › 처방 골라 보기에서 고른 것이에요.'
const NO_PICK = '처방 탭 › 처방 골라 보기에서 처방을 고르면 여기서 볼 수 있어요.'
const NO_DATA = '이 기간에 불러온 자료가 없어요.'
const NO_DOCTORS = '이 기간에 원장님별로 나눌 신환이 없어요.'
const READING = '고른 처방을 읽는 중이에요'
const ALL = '고른 처방 합쳐서'
const FOOT = '집계 중 = 이번 달(말일이 지나야 숫자가 굳어요). 막대는 그 원장님 신환 중 1회 신환 환자 비율이에요.'
const MISSING = '이 기간 일부 날은 그 달 말일까지 다시 왔는지를 세기 전에 저장돼 비웠어요. 그 달을 다시 불러오면 보여요.'
const OLD = '원장님 몫을 세기 전에 저장한 날이 있는 달은 비웠어요. 그 달을 다시 불러오면 보여요.'
const OTHER = '다른 처방 보기'
const OTHER_EMPTY = '처방 고르기'
const OTHER_NOTE = '관리자 화면에서만 보여요. 그 병원의 처방 고르기는 바뀌지 않아요.'
const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d8', name: '가짜샘플정형외과' }

const SW: RxPick = { code: 'SW01', name: '충격파' }
const MT: RxPick = { code: 'MT30', name: '도수치료' }
const XR = { code: 'XR10', name: '견인치료' }
const KEY = pickKeyOf([SW.code, MT.code])
const KIM = '김원장'
const PARK = '박원장'
const NONE = '진료의 미지정'

type Doc = [name: string, newPatients: number, once: number]
const docs = (list: readonly Doc[]): OnceDoctor[] => list.map(([name, newPatients, once]) => ({ name, newPatients, once }))
type Line = { code: string; name?: string; newPatients: number; monthOnce?: number; doctors?: readonly Doc[] }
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
      ...(doctors === undefined ? {} : { onceDoctors: docs(doctors) }),
    })),
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
    ...(extra.to === undefined ? {} : { monthOnceTo: extra.to }),
    ...(extra.pick === undefined ? {} : { pickOnce: extra.pick }),
  }
}
// 고른 처방 합친 숫자 = 원장님 몫 합. doctors가 null이면 원장님 몫 전 줄(합친 숫자는 sum으로)
function pick(doctors: readonly Doc[] | null, sum: readonly Doc[] = []): PickOnce {
  const list = doctors ?? sum
  return {
    key: KEY,
    newPatients: list.reduce((total, [, n]) => total + n, 0),
    once: list.reduce((total, [, , a]) => total + a, 0),
    ...(doctors === null ? {} : { doctors: docs(doctors) }),
  }
}

// 달마다 하루씩(12월은 이번 달 — 셈 끝 날 = 어제). 고른 처방 둘 + 고르지 않은 견인치료
const SEP_DOCS: Doc[] = [
  [KIM, 30, 9],
  [PARK, 24, 9],
  [NONE, 1, 0],
]
const SEP_LINES: Line[] = [
  { code: SW.code, newPatients: 30, monthOnce: 14, doctors: [[KIM, 18, 6], [PARK, 12, 8]] },
  { code: MT.code, newPatients: 25, monthOnce: 6, doctors: [[KIM, 15, 4], [PARK, 10, 2]] },
  { ...XR, newPatients: 9, monthOnce: 4, doctors: [[KIM, 5, 3], [PARK, 4, 1]] },
]
const NOV_DOCS: Doc[] = [
  [KIM, 44, 10],
  [PARK, 31, 12],
  [NONE, 1, 0],
]
const NOV_LINES: Line[] = [
  { code: SW.code, newPatients: 42, monthOnce: 17, doctors: [[KIM, 24, 7], [PARK, 18, 10]] },
  { code: MT.code, newPatients: 35, monthOnce: 8, doctors: [[KIM, 20, 5], [PARK, 15, 3]] },
  { ...XR, newPatients: 10, monthOnce: 4, doctors: [[KIM, 6, 2], [PARK, 4, 2]] },
]
const DAYS = [
  day('2026-09-10', SEP_LINES, { to: '2026-09-30', pick: pick(SEP_DOCS) }),
  day(
    '2026-10-15',
    [
      { code: SW.code, newPatients: 44, monthOnce: 19, doctors: [[KIM, 25, 8], [PARK, 19, 11]] },
      { code: MT.code, newPatients: 38, monthOnce: 9, doctors: [[KIM, 20, 3], [PARK, 17, 6], [NONE, 1, 0]] },
      { ...XR, newPatients: 12, monthOnce: 5, doctors: [[KIM, 7, 3], [PARK, 5, 2]] },
    ],
    { to: '2026-10-31', pick: pick([[KIM, 45, 11], [PARK, 33, 13], [NONE, 1, 0]]) },
  ),
  day('2026-11-20', NOV_LINES, { to: '2026-11-30', pick: pick(NOV_DOCS) }),
  day(
    '2026-12-01',
    [
      { code: SW.code, newPatients: 6, monthOnce: 6, doctors: [[KIM, 4, 4], [PARK, 2, 2]] },
      { code: MT.code, newPatients: 4, monthOnce: 4, doctors: [[KIM, 2, 2], [PARK, 2, 2]] },
      { ...XR, newPatients: 1, monthOnce: 1, doctors: [[PARK, 1, 1]] },
    ],
    { to: '2026-12-02', pick: pick([[KIM, 6, 5], [PARK, 4, 4]]) },
  ),
]

const inputOf = (days: readonly DayPayload[] = DAYS): StatsInput => ({ days, covered: [{ from: '2026-09-01', to: '2026-12-02' }], range: statsRange(TODAY, '90d') })
const card = (input: StatsInput = inputOf(), active = true, order: readonly string[] = []) => <OnceDoctorsSection input={input} order={order} active={active} />
const draw = (input?: StatsInput, active = true, order: readonly string[] = []) => render(card(input, active, order))
const viewed = (input: StatsInput = inputOf()) => <ViewingProvider viewing={VIEWING}>{card(input)}</ViewingProvider>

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
const rowEls = () => within(inCard().getByRole('table')).getAllByRole('row')
const cellsOf = (row: HTMLElement) => Array.from(row.children) as HTMLElement[]
const rowTexts = () => rowEls().map((row) => cellsOf(row).map((cell) => cell.textContent))
const rowNamed = (label: string) => rowEls().find((row) => cellsOf(row)[0]!.textContent!.startsWith(label))!
const cellAt = (label: string, doctor: number) => cellsOf(rowNamed(label))[doctor + 1]!
const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const tableShown = () => inCard().findByRole('table')
const otherSelect = () => inCard().queryByRole('combobox', { name: OTHER }) as HTMLSelectElement | null
function inOrder(...els: Element[]) {
  for (let i = 1; i < els.length; i += 1) expect(els[i - 1]!.compareDocumentPosition(els[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
}

beforeEach(() => {
  vi.mocked(readRxPicks).mockReset()
  vi.mocked(readRxPicks).mockResolvedValue([SW, MT])
})

afterEach(cleanup)

describe('AC-2306.2: 글 차례 · 설명 · 단추', () => {
  it('AC-2306.2: 카드 제목은 h2이고, 차례는 설명 → 원장님 몫 줄 → 처방 안내 → 단추 → 표 → 아래 글이다(처음은 [고른 처방 합쳐서])', async () => {
    draw()
    await tableShown()
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(TITLE)
    expect(buttonNames()).toEqual([ALL, SW.name, MT.name])
    expect(pressed()).toEqual(['true', 'false', 'false'])
    inOrder(
      inCard().getByText(DESC_ALL),
      inCard().getByText(DR_NOTE),
      inCard().getByText(PICK_NOTE),
      inCard().getByRole('group', { name: '처방' }),
      inCard().getByRole('table'),
      inCard().getByText(FOOT),
    )
    expect(inCard().queryByText(MISSING)).toBeNull()
    expect(inCard().queryByText(OLD)).toBeNull()
    expect(inCard().queryByText(DESC_RX)).toBeNull()
    expect(nestedBoxes(cardEl())).toEqual([])
  })

  it('AC-2306.2: 못 센 날 글 → 원장님 몫 전 글은 그런 날이 있을 때만 아래 글 뒤에 이 차례로 있다', async () => {
    const days = [
      { ...DAYS[0]!, pickOnce: pick(null, SEP_DOCS) }, // 원장님 몫 전
      DAYS[1]!,
      { ...DAYS[2]!, monthOnceTo: '2026-11-25' }, // 말일까지 세기 전
      DAYS[3]!,
    ]
    draw(inputOf(days))
    await tableShown()
    inOrder(inCard().getByText(FOOT), inCard().getByText(MISSING), inCard().getByText(OLD))
  })

  it('AC-2306.2: 처방 단추를 누르면 그 단추만 눌리고 처방 하나 설명·원장님 칸이 그 처방으로 바뀐다. 단추 이름은 처방 이름(비면 코드)이다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([SW, { code: MT.code, name: ' ' }])
    draw()
    await tableShown()
    expect(buttonNames()).toEqual([ALL, SW.name, MT.code])
    fireEvent.click(screen.getByRole('button', { name: SW.name }))
    expect(pressed()).toEqual(['false', 'true', 'false'])
    expect(inCard().getByText(DESC_RX)).toBeTruthy()
    expect(inCard().queryByText(DESC_ALL)).toBeNull()
    expect(rowTexts()[0]).toEqual(['달', KIM, PARK])
    expect(rowTexts().at(-1)).toEqual(['합계', '25명 · 35.2%신환 71명 중', '31명 · 60.7%신환 51명 중'])
    fireEvent.click(screen.getByRole('button', { name: ALL }))
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(rowTexts()[0]).toEqual(['달', KIM, PARK, NONE])
  })

  it('AC-2306.2: 누른 처방이 다시 읽은 고르기에서 빠지면 [고른 처방 합쳐서]로 돌아간다', async () => {
    const { rerender } = draw()
    await tableShown()
    fireEvent.click(screen.getByRole('button', { name: SW.name }))
    vi.mocked(readRxPicks).mockResolvedValueOnce([MT])
    rerender(card(inputOf(), false))
    rerender(card(inputOf(), true))
    await waitFor(() => expect(buttonNames()).toEqual([ALL, MT.name]))
    expect(pressed()).toEqual(['true', 'false'])
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
  })
})

describe('AC-2306.3: 달 × 원장님 표', () => {
  it('AC-2306.3: 머리 줄은 "달" + 원장님(신환 많은 차례), 줄은 기간 안 모든 달 + "합계"이고 칸은 막대 + "{a}명 · {p}%" + "신환 {n}명 중"이다', async () => {
    draw()
    await tableShown()
    expect(rowTexts()).toEqual([
      ['달', KIM, PARK, NONE],
      ['9월 4일~', '9명 · 30.0%신환 30명 중', '9명 · 37.5%신환 24명 중', '0명 · 0.0%신환 1명 중'],
      ['10월', '11명 · 24.4%신환 45명 중', '13명 · 39.3%신환 33명 중', '0명 · 0.0%신환 1명 중'],
      ['11월', '10명 · 22.7%신환 44명 중', '12명 · 38.7%신환 31명 중', '0명 · 0.0%신환 1명 중'],
      ['12월 ~2일집계 중', '5명 · 83.3%신환 6명 중', '4명 · 100.0%신환 4명 중', '–신환 0명'],
      ['합계', '35명 · 28.0%신환 125명 중', '38명 · 41.3%신환 92명 중', '0명 · 0.0%신환 3명 중'],
    ])
    // "{a}명"은 굵게, 막대 = 그 원장님 그 달 신환 중 1회 신환 환자 비율
    expect(classes(within(cellAt('9월', 0)).getByText('9명'))).toEqual(expect.arrayContaining(['font-semibold', 'text-ink']))
    const fill = cellAt('9월', 0).querySelector<HTMLElement>('[data-fill]')!
    expect(fill.style.width).toBe('30%')
    expect(classes(fill)).toContain('bg-accent')
    expect(cellAt('9월', 0).querySelector('[data-track]')!.getAttribute('aria-hidden')).toBe('true')
    expect(cellAt('9월', 2).querySelector('[data-track]')).toBeTruthy()
    expect(cellAt('9월', 2).querySelector('[data-fill]')).toBeNull()
  })

  it('AC-2306.3: 이번 달 줄은 "집계 중" 표와 옅은 막대(st-h2 + accent 테두리)이고, 신환 0명 칸은 "–" + "신환 0명"에 막대 자리가 없다', async () => {
    draw()
    await tableShown()
    const tag = within(cellsOf(rowNamed('12월'))[0]!).getByText('집계 중')
    expect(classes(tag)).toEqual(expect.arrayContaining(['rounded-full', 'text-caption', 'font-semibold']))
    const fill = cellAt('12월', 0).querySelector<HTMLElement>('[data-fill]')!
    expect(fill.style.width).toBe('83.3%')
    expect(classes(fill)).toEqual(expect.arrayContaining(['bg-st-h2', 'border', 'border-accent']))
    expect(classes(fill)).not.toContain('bg-accent')
    expect(cellAt('12월', 2).textContent).toBe('–신환 0명')
    expect(cellAt('12월', 2).querySelector('[data-track]')).toBeNull()
  })

  it('AC-2306.3: 신환을 셀 수 없는 칸은 빈 막대 + "–" + "신환 –", 신환은 세었는데 1회를 셀 수 없는 칸은 빈 막대 + "–" + "신환 {n}명 중"이다', async () => {
    const days = [{ ...DAYS[0]!, pickOnce: pick(null, SEP_DOCS) }, DAYS[1]!, { ...DAYS[2]!, monthOnceTo: '2026-11-25' }, DAYS[3]!]
    draw(inputOf(days))
    await tableShown()
    expect(cellAt('9월', 0).textContent).toBe('–신환 –')
    expect(cellAt('9월', 0).querySelector('[data-track]')).toBeTruthy()
    expect(cellAt('9월', 0).querySelector('[data-fill]')).toBeNull()
    expect(cellAt('11월', 1).textContent).toBe('–신환 31명 중')
    expect(cellAt('11월', 1).querySelector('[data-track]')).toBeTruthy()
    expect(cellAt('11월', 1).querySelector('[data-fill]')).toBeNull()
    // 합계: 신환을 모르면 "–" + "신환 –"(막대 없음)
    expect(cellsOf(rowNamed('합계')).map((c) => c.textContent)).toEqual(['합계', '–신환 –', '–신환 –', '–신환 –'])
    expect(rowNamed('합계').querySelector('[data-track]')).toBeNull()
  })

  it('AC-2306.3: 합계는 1회를 모르는 달이 있으면 "–" + "신환 {n}명 중"이다', async () => {
    draw(inputOf([DAYS[1]!, { ...DAYS[2]!, monthOnceTo: '2026-11-25' }]))
    await tableShown()
    expect(cellsOf(rowNamed('합계')).map((c) => c.textContent)).toEqual(['합계', '–신환 89명 중', '–신환 64명 중', '–신환 2명 중'])
  })

  it('AC-2306.3: 원장님 칸 차례는 넘겨받은 order(원장님별 환자·매출 표 차례)가 먼저다', async () => {
    draw(inputOf(), true, [PARK, NONE])
    await tableShown()
    expect(rowTexts()[0]).toEqual(['달', PARK, NONE, KIM])
  })
})

describe('AC-2306.4: 원장님 칸이 하나도 없을 때', () => {
  it('AC-2306.4: 못 센 날·원장님 몫 전이 아니면 표 대신 "이 기간에 원장님별로 나눌 신환이 없어요." 상자다(설명·원장님 몫 줄·처방 안내·단추는 있다)', async () => {
    draw(inputOf([day('2026-10-15', [{ ...XR, newPatients: 4, monthOnce: 1, doctors: [[KIM, 4, 1]] }], { to: '2026-10-31' })]))
    expect(await inCard().findByText(NO_DOCTORS)).toBeTruthy()
    expect(inCard().queryByRole('table')).toBeNull()
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(inCard().getByText(DR_NOTE)).toBeTruthy()
    expect(inCard().getByText(PICK_NOTE)).toBeTruthy()
    expect(inCard().getByRole('group', { name: '처방' })).toBeTruthy()
    expect(inCard().queryByText(FOOT)).toBeNull()
  })

  it('AC-2306.4: 원장님 몫 전·못 센 날뿐이면 상자 없이 그 글만 둔다', async () => {
    draw(inputOf([{ ...DAYS[1]!, pickOnce: pick(null, SEP_DOCS) }]))
    expect(await inCard().findByText(OLD)).toBeTruthy()
    expect(inCard().queryByText(NO_DOCTORS)).toBeNull()
    expect(inCard().queryByRole('table')).toBeNull()
    cleanup()
    draw(inputOf([{ ...DAYS[1]!, monthOnceTo: undefined }]))
    expect(await inCard().findByText(MISSING)).toBeTruthy()
    expect(inCard().queryByText(NO_DOCTORS)).toBeNull()
    expect(inCard().queryByText(OLD)).toBeNull()
  })
})

describe('AC-2306.5: 자료 없음 · 고른 처방 없음 · 읽는 중 · 읽기 실패', () => {
  it('AC-2306.5: 보는 범위에 날 줄이 없으면 합쳐서 설명 · 원장님 몫 줄 · 자료 없음 상자다', () => {
    vi.mocked(readRxPicks).mockReturnValue(new Promise(() => undefined))
    draw(inputOf([day('2026-08-20', SEP_LINES, { to: '2026-08-31', pick: pick(SEP_DOCS) })]))
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(inCard().getByText(DR_NOTE)).toBeTruthy()
    expect(inCard().getByText(NO_DATA)).toBeTruthy()
    expect(inCard().queryByRole('group')).toBeNull()
    expect(inCard().queryByRole('table')).toBeNull()
    expect(inCard().queryByText(READING)).toBeNull()
  })

  it('AC-2306.5: 고른 처방이 없으면 합쳐서 설명 · 원장님 몫 줄 · 고른 처방 없음 상자다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([])
    draw()
    expect(await inCard().findByText(NO_PICK)).toBeTruthy()
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(inCard().getByText(DR_NOTE)).toBeTruthy()
    expect(inCard().queryByRole('table')).toBeNull()
    expect(inCard().queryByText(PICK_NOTE)).toBeNull()
  })

  it('AC-2306.5: 처음 읽는 중이면 합쳐서 설명 · 원장님 몫 줄 · "고른 처방을 읽는 중이에요"다', () => {
    vi.mocked(readRxPicks).mockReturnValueOnce(new Promise(() => undefined))
    draw()
    expect(inCard().getByRole('status').textContent).toBe(READING)
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(inCard().getByText(DR_NOTE)).toBeTruthy()
    expect(inCard().queryByRole('table')).toBeNull()
  })

  it('AC-2306.5: 처음 읽기에 실패하면 E-STATS-PICK-READ-FAILED와 [다시 읽기]이고, 누르면 다시 읽어 표를 그린다', async () => {
    vi.mocked(readRxPicks).mockRejectedValueOnce(new Error('가짜 실패'))
    draw()
    const alert = await inCard().findByRole('alert')
    expect(alert.textContent).toContain('오류 번호 E-STATS-PICK-READ-FAILED')
    expect(inCard().getByText(DESC_ALL)).toBeTruthy()
    expect(inCard().getByText(DR_NOTE)).toBeTruthy()
    fireEvent.click(inCard().getByRole('button', { name: '다시 읽기' }))
    expect(readRxPicks).toHaveBeenCalledTimes(2)
    await tableShown()
    expect(inCard().queryByRole('alert')).toBeNull()
  })
})

describe('AC-2306.6: 고른 처방 읽기 때', () => {
  it('AC-2306.6: active 거짓으로 처음 그리면 읽지 않고, 참이 될 때 한 번 · 거짓→참마다 한 번 읽는다(참 그대로·참→거짓은 안 읽음)', async () => {
    const { rerender } = draw(inputOf(), false)
    expect(readRxPicks).not.toHaveBeenCalled()
    rerender(card(inputOf(), false))
    expect(readRxPicks).not.toHaveBeenCalled()
    rerender(card(inputOf(), true))
    expect(readRxPicks).toHaveBeenCalledTimes(1)
    expect(readRxPicks).toHaveBeenCalledWith()
    await tableShown()
    rerender(card(inputOf(), true))
    rerender(card(inputOf(), false))
    expect(readRxPicks).toHaveBeenCalledTimes(1)
    rerender(card(inputOf(), true))
    expect(readRxPicks).toHaveBeenCalledTimes(2)
    await act(async () => {})
  })

  it('AC-2306.6: active 참으로 처음 그리면 그때 한 번 읽는다', async () => {
    draw()
    await tableShown()
    expect(readRxPicks).toHaveBeenCalledTimes(1)
  })

  it('AC-2306.6: 다시 읽는 동안·다시 읽기 실패 때는 앞서 읽은 고르기로 그대로 그린다', async () => {
    const { rerender } = draw()
    await tableShown()
    const again = deferred<RxPick[]>()
    vi.mocked(readRxPicks).mockReturnValueOnce(again.promise)
    rerender(card(inputOf(), false))
    rerender(card(inputOf(), true))
    expect(buttonNames()).toEqual([ALL, SW.name, MT.name])
    expect(inCard().queryByText(READING)).toBeNull()
    await act(async () => again.reject(new Error('가짜 실패')))
    expect(buttonNames()).toEqual([ALL, SW.name, MT.name])
    expect(inCard().queryByRole('alert')).toBeNull()
    expect(inCard().getByRole('table')).toBeTruthy()
  })

  it('AC-2306.6: 앞 읽기의 늦은 답은 버리고 마지막 읽기 답만 쓴다', async () => {
    const first = deferred<RxPick[]>()
    const second = deferred<RxPick[]>()
    vi.mocked(readRxPicks).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { rerender } = draw()
    rerender(card(inputOf(), false))
    rerender(card(inputOf(), true))
    await act(async () => second.resolve([MT]))
    expect(buttonNames()).toEqual([ALL, MT.name])
    await act(async () => first.resolve([SW, MT]))
    expect(buttonNames()).toEqual([ALL, MT.name])
  })

  it('AC-2306.6: 카드가 내려간 뒤 온 답은 상태를 바꾸지 않는다', async () => {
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

describe('AC-2307: 보는 중에만 [다른 처방 보기] — ② 카드 (rx-once-doctor)', () => {
  it('AC-2307.1: 그 병원 자기 화면(보는 중 아님)에는 [다른 처방 보기]가 없다', async () => {
    draw()
    await tableShown()
    expect(otherSelect()).toBeNull()
    expect(inCard().queryByText(OTHER_NOTE)).toBeNull()
  })

  it('AC-2307.2·AC-2307.3: 보는 중이면 단추 바로 다음 select·안내 줄이 있고, 고르면 설명·원장님 칸이 그 처방으로 바뀌고 단추는 모두 눌리지 않는다', async () => {
    render(viewed())
    await tableShown()
    const select = otherSelect()!
    expect([...select.options].map((o) => o.textContent)).toEqual([OTHER_EMPTY, '견인치료 · 신환 32명'])
    inOrder(inCard().getByRole('group', { name: '처방' }), select, inCard().getByText(OTHER_NOTE), inCard().getByRole('table'))
    fireEvent.change(select, { target: { value: XR.code } })
    expect(pressed()).toEqual(['false', 'false', 'false'])
    expect(inCard().getByText(DESC_RX)).toBeTruthy()
    expect(rowTexts()[0]).toEqual(['달', KIM, PARK])
    expect(rowTexts().at(-1)).toEqual(['합계', '8명 · 44.4%신환 18명 중', '6명 · 42.8%신환 14명 중'])
    fireEvent.click(screen.getByRole('button', { name: MT.name }))
    expect(otherSelect()!.value).toBe('')
    expect(pressed()).toEqual(['false', 'false', 'true'])
    fireEvent.change(otherSelect()!, { target: { value: XR.code } })
    fireEvent.change(otherSelect()!, { target: { value: '' } })
    expect(pressed()).toEqual(['true', 'false', 'false'])
    expect(nestedBoxes(cardEl())).toEqual([])
  })

  it('AC-2307.2·AC-2307.3: 그 의원이 고른 처방이 없으면 고른 처방 없음 상자 자리에 select·안내만 있고, 고르면 그 처방 표다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([])
    render(viewed())
    await waitFor(() => expect(otherSelect()).toBeTruthy())
    expect(inCard().queryByText(NO_PICK)).toBeNull()
    expect(inCard().queryByRole('table')).toBeNull()
    expect(inCard().getByText(DR_NOTE)).toBeTruthy()
    fireEvent.change(otherSelect()!, { target: { value: XR.code } })
    expect(rowTexts()[0]).toEqual(['달', KIM, PARK])
    expect(inCard().queryByRole('group')).toBeNull()
  })

  it('AC-2307.5: 고른 처방이 보는 기간 목록에서 빠지면 고름이 풀려 [고른 처방 합쳐서]로 그린다', async () => {
    const { rerender } = render(viewed())
    await tableShown()
    fireEvent.change(otherSelect()!, { target: { value: XR.code } })
    rerender(viewed(inputOf(DAYS.slice(0, 2).map((row) => ({ ...row, rx: row.rx.filter((line) => line.code !== XR.code) })))))
    expect(otherSelect()).toBeNull() // 다른 처방이 없어 select도 없다
    expect(pressed()).toEqual(['true', 'false', 'false'])
    rerender(viewed())
    expect(otherSelect()!.value).toBe('')
    expect(pressed()).toEqual(['true', 'false', 'false'])
  })

  it('AC-2307.6: ①·② 카드의 [다른 처방 보기]는 서로 따로이고, 고르고 바꿔도 고른 처방을 다시 읽거나 브라우저 저장소에 쓰지 않는다', async () => {
    render(
      <ViewingProvider viewing={VIEWING}>
        <RxMonthOnceSection input={inputOf()} active />
        <OnceDoctorsSection input={inputOf()} order={[]} active />
      </ViewingProvider>,
    )
    await waitFor(() => expect(screen.getAllByRole('combobox', { name: OTHER })).toHaveLength(2))
    const [first, second] = screen.getAllByRole('combobox', { name: OTHER }) as HTMLSelectElement[]
    fireEvent.change(first!, { target: { value: XR.code } })
    expect(first!.value).toBe(XR.code)
    expect(second!.value).toBe('')
    expect(pressed()).toEqual(['true', 'false', 'false'])
    expect(readRxPicks).toHaveBeenCalledTimes(2) // 카드마다 한 번
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0)
  })
})
