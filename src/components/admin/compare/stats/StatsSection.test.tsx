// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { BOARD_TABS, itemById, itemsOf } from '@/components/stats/board/registry'
import { errorInfo } from '@/lib/errors'
import { readAdminRows } from '@/lib/storage/adminRows'
import { CompareRowsError, readCompareRows, readSnapshotPart } from '@/lib/storage/compareRows'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { BoardTabId, ItemId } from '@/types/statsBoard'
import type { Span } from './period'
import { firstPick, type ComparePick } from './Picks'
import type { ReadStep } from './plan'
import { WHY_LONG } from './reasons'
import { StatsSection } from './StatsSection'
import { serve, testClinic, TEST_TODAY, type FakeClinic } from './testParts'
import { ADDED, emptyPeriod, emptyRegion, sideDesc, sortedText, TEXT } from './texts'
import type { CompareHospital } from './types'

// 의원 비교 '통계 나란히 보기' 구역(spec compare-all TASK-19, design.md §10~§12, 시안 docs/mockups/compare-all side()).
// 진짜 불러오기 훅 · 표 · 펼친 줄을 그대로 돌리고 저장소 읽기 셋만 지어낸 답으로 바꾼다 — 진짜 Supabase에 붙지 않는다. 오늘 2026-12-12.
// 의원 이름과 숫자는 모두 지어낸 값이다

vi.mock('@/lib/storage/adminRows', async (original) => ({ ...(await original<typeof import('@/lib/storage/adminRows')>()), readAdminRows: vi.fn() }))
vi.mock('@/lib/storage/compareRows', async (original) => ({
  ...(await original<typeof import('@/lib/storage/compareRows')>()),
  readCompareRows: vi.fn(),
  readSnapshotPart: vi.fn(),
}))

const SLOW = 300_000
const NOV: Span = { kind: 'month', month: '2026-11' }
const Q30: Span = { kind: 'q30d' }
const REVENUE = '매출'
const PEOPLE = '원장님'
const [C1, C2, C5, CRX] = (['c1', 'c2', 'c5', 'cRX'] as const).map((id) => itemById(id)!.title) as [string, string, string, string]

// ── 지어낸 의원 ──────────────────────────────────────────────

const many = testClinic('many')
const uis = testClinic('uis')
const late = testClinic('late')
const hospital = (id: string, name: string, own = false, region = '부산'): CompareHospital => ({ id, name: `지어낸 ${name}의원`, own, region })
/** 아무것도 저장하지 않은 비트 의원. perDay가 있으면 그 매출만 11월 날마다 저장했다(내원 · 묶음 · 저장본 없음) */
function clinicOf(one: CompareHospital, perDay: number | null = null): FakeClinic {
  const sales = perDay === null ? [] : many.sales.filter((row) => row.date.startsWith('2026-11')).map((row) => ({ ...row, total: perDay, insurer: null, noncovered: null, copay: null, otherTotal: null, unconfirmed: false, splitUnconfirmed: true, roughTotal: null }))
  return { ...many, hospital: one, days: [], snapshots: [], sales, dayCodes: [], monthCodes: [], appts: [], sunapDays: [], goals: [], adCosts: [], groupGoals: [], doctorGoals: [] }
}
// 내 의원이 이름으로는 맨 뒤다 — 내 의원 먼저 + 이름 차례인지 본다
const OWN = hospital('h-own', '하늘', true)
const GAON = hospital('h-gaon', '가온')
const NARU = hospital('h-naru', '나루', false, '경남')
const DASOM = hospital('h-dasom', '다솜')
/** 매출: 다솜 > 하늘 > 가온, 나루는 저장 안 됨 */
const FOUR = [clinicOf(OWN, 300_000), clinicOf(GAON, 100_000), clinicOf(NARU), clinicOf(DASOM, 500_000)]
const PLAIN = [OWN, GAON, NARU, DASOM].map((one) => one.name)

// ── 흉내 낸 서버 ─────────────────────────────────────────────

let clinics: Map<string, FakeClinic>
let calls: { id: string; step: string }[]
/** 답을 붙잡아 둔 의원 → 놓아 줄 때까지 */
let gates: Map<string, Promise<void>>
let broken: (id: string, step: string) => unknown

function hold(...ids: string[]): (id: string) => Promise<void> {
  const open = new Map<string, () => void>()
  for (const id of ids) gates.set(id, new Promise((resolve) => open.set(id, resolve)))
  return async (id) => {
    open.get(id)!()
    await settle()
  }
}
async function ask(id: string, step: ReadStep): Promise<unknown[]> {
  calls.push({ id, step: step.id })
  await gates.get(id)
  const error = broken(id, step.id)
  if (error) throw error
  return serve(clinics.get(id)!, step)
}
const settle = () =>
  act(async () => {
    for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
  })

beforeEach(() => {
  clinics = new Map()
  calls = []
  gates = new Map()
  broken = () => null
  vi.mocked(readAdminRows).mockImplementation(async (kind, ids, from, to) => {
    const fn = kind === 'clinic_emr' ? 'admin_uis_rows' : 'admin_rows'
    const rows = await ask(ids[0]!, { id: `${fn}|${kind}|${from}|${to}`, fn, kind, from, to } as ReadStep)
    return rows.map((row) => ({ hospitalId: ids[0]!, row: row as Record<string, unknown> }))
  })
  vi.mocked(readCompareRows).mockImplementation((kind, id, from, to) => ask(id, { id: `compare|${kind}|${from}|${to}`, fn: 'compare', kind, from, to }))
  vi.mocked(readSnapshotPart).mockImplementation(async (id, key, part) => (await ask(id, { id: `snapshot|${key}|${part}`, fn: 'snapshot', key, part })) as SavedSnapshotRow[])
})
afterEach(cleanup)

// ── 화면 ─────────────────────────────────────────────────────

async function draw(list: readonly FakeClinic[], over: Partial<ComparePick> = {}) {
  for (const clinic of list) clinics.set(clinic.hospital.id, clinic)
  const hospitals = list.map((clinic) => clinic.hospital)
  let pick: ComparePick = { ...firstPick(TEST_TODAY), ...over }
  const screenOf = () => <StatsSection hospitals={hospitals} pick={pick} today={TEST_TODAY} />
  const view = render(screenOf())
  await settle()
  const go = async (next: Partial<ComparePick>) => {
    pick = { ...pick, ...next }
    view.rerender(screenOf())
    await settle()
  }
  return { ...view, go, off: (...ones: CompareHospital[]) => go({ off: new Set(ones.map((one) => one.id)) }) }
}
const user = userEvent.setup()
const press = async (el: HTMLElement) => {
  await user.click(el)
  await settle()
}

const section = () => document.getElementById('cmp-side')!
const tabList = () => screen.getByRole('tablist', { name: '통계 탭' })
const tabs = () => within(tabList()).getAllByRole('tab')
const tab = (name: string) => tabs().find((one) => one.textContent!.startsWith(name))!
const picked = () => tabs().filter((one) => one.getAttribute('aria-selected') === 'true').map((one) => one.textContent)
const table = () => screen.queryByRole('table', { name: /^통계 나란히 보기 · / })
/** 본문 표의 의원 열 차례 */
const order = () => within(table()!).getAllByRole('columnheader').slice(2).map((th) => th.textContent)
/** 눈에 보이는 머리 표의 의원 칸 글 */
const heads = () => [...section().querySelectorAll('table[aria-hidden="true"] th')].slice(2).map((th) => th.textContent)
const namesOf = (...ones: CompareHospital[]) => ones.map((one) => one.name)
const rowOf = (title: string) => within(table()!).getByRole('button', { name: new RegExp(`^${title.replace(/[()?·]/g, '\\$&')} (펼치기|접기)$`) }).closest('tr')!
const cells = (title: string) => [...rowOf(title).querySelectorAll(':scope > td')].slice(1).map((td) => td.textContent)
const button = (name: string) => screen.queryByRole('button', { name })
const note = () => [...section().querySelectorAll('p')].find((one) => one.textContent!.startsWith(TEXT.midNote))
const cardsIn = (title: string) => within(rowOf(title).nextElementSibling as HTMLElement).getAllByRole('article').map((one) => one.getAttribute('aria-label'))
const opened = () => screen.queryAllByRole('article').length > 0

it('AC-17209.1 의원 비교의 통계 탭 일곱 개는 기존 이름과 카드 수를 보이고 요약을 먼저 강조한다', async () => {
  await draw(FOUR)
  expect(tabs().map((one) => one.textContent)).toEqual(['요약 8', '매출 16', '환자 15', '재방문·끊김 14', '진료·처방 9', '원장님 15', '운영·예약 12'])
  const pill = ds.tabs.pill
  expect([...tabList().classList]).toEqual(expect.arrayContaining(pill.row.split(' ')))
  for (const one of tabs()) {
    const active = one === tab('요약')
    const item = pill.item.split(' ').filter((c) => !c.startsWith('max-md:'))
    expect([...one.classList]).toEqual(expect.arrayContaining(active ? item.filter((c) => c !== 'text-ink-2') : item))
    for (const c of pill.on.split(' ')) expect(one.classList.contains(c), c).toBe(active)
    expect([...within(one).getByText(/^\d+$/).classList]).toEqual(expect.arrayContaining(pill.count.split(' ')))
  }
})

it('AC-17209.1 의원 비교 표는 화면에 보이는 머리 칸을 칠하고 의원 차례를 유지한다', async () => {
  await draw(FOUR)
  expect(order()).toEqual(PLAIN)
  const headers = section().querySelectorAll('table[aria-hidden="true"] thead th')
  expect(headers).toHaveLength(2 + FOUR.length)
  // 칠한 머리 모양은 그대로이고, 줄바꿈만 칸마다 다르다(안내 글 · 의원 이름 칸은 줄을 바꾼다 — StatsTable.test AC-17209.1)
  const header = ds.table.th.split(' ').filter((c) => c !== 'text-left' && c !== 'whitespace-nowrap')
  for (const th of headers) expect([...th.classList]).toEqual(expect.arrayContaining(header))
})

describe('AC-12513.1 탭 일곱', () => {
  it('AC-12513.1: 탭 이름 옆에 카드 개수가 있고 처음은 요약이다. 카드 제목 · 설명 · 표 이름은 시안 글자다', async () => {
    await draw(FOUR)
    expect(tabs().map((one) => one.textContent!.replace(/\s+/g, ' '))).toEqual(['요약 8', '매출 16', '환자 15', '재방문·끊김 14', '진료·처방 9', '원장님 15', '운영·예약 12'])
    expect(picked()).toEqual(['요약 8'])
    expect(section().getAttribute('aria-labelledby')).toBe(within(section()).getByRole('heading', { level: 2, name: '통계 나란히 보기' }).id)
    expect(section().textContent).toContain(sideDesc('2026년 11월'))
    expect(table()!.getAttribute('aria-label')).toBe('통계 나란히 보기 · 요약')
    expect(order()).toEqual(PLAIN)
  }, SLOW)

  it('AC-12513.1: 탭을 누르면 그 탭 카드만 통계 탭과 같은 차례로 줄이 된다', async () => {
    await draw([FOUR[0]!])
    for (const [i, { id, name }] of BOARD_TABS.entries()) {
      await press(tab(name))
      expect(table()!.getAttribute('aria-label')).toBe(`통계 나란히 보기 · ${name}`)
      const tail: ItemId[] = id === 'summary' ? ['c101', 'c92'] : []
      const ids = itemsOf(id as BoardTabId).map((item) => item.id)
      const rows = [...table()!.querySelectorAll('tbody > tr > th[scope="row"]')]
      const wanted = [...ids.filter((one) => !tail.includes(one)), ...tail].map((one) => itemById(one)!.title)
      expect(rows).toHaveLength([8, 16, 15, 14, 9, 15, 12][i]!)
      expect(rows.map((th, k) => th.textContent!.startsWith(wanted[k]!))).toEqual(wanted.map(() => true))
    }
  }, SLOW)

  it('AC-12513.1: 왼쪽 · 오른쪽 · Home · End 키로 탭을 옮기고 Tab 차례에는 고른 탭 하나만 든다. 탭은 표 자리와 이어져 있다', async () => {
    await draw([FOUR[0]!])
    tab('요약').focus()
    const keys: [string, string][] = [['{ArrowRight}', '매출 16'], ['{ArrowLeft}', '요약 8'], ['{ArrowLeft}', '운영·예약 12'], ['{ArrowRight}', '요약 8'], ['{End}', '운영·예약 12'], ['{Home}', '요약 8']]
    for (const [key, name] of keys) {
      await user.keyboard(key)
      await settle()
      expect([key, ...picked().map((one) => one!.replace(/\s+/g, ' '))]).toEqual([key, name])
      expect(document.activeElement).toBe(tabs().find((one) => one.getAttribute('aria-selected') === 'true'))
      expect(tabs().filter((one) => one.tabIndex === 0)).toEqual([document.activeElement])
    }
    const panel = screen.getByRole('tabpanel')
    expect(panel.getAttribute('aria-labelledby')).toBe(tab('요약').id)
    for (const one of tabs()) expect(one.getAttribute('aria-controls')).toBe(panel.id)
    expect(panel.contains(table())).toBe(true)
  }, SLOW)
})

describe('AC-12512.4 줄 세우기', () => {
  it('AC-12512.4: 이름을 누르면 높은 차례 글이 나오고 표 · 머리 · 펼친 카드가 같은 차례로 서며, 다시 누르면 낮은 차례다', async () => {
    await draw(FOUR)
    await press(tab(REVENUE))
    expect(order()).toEqual(PLAIN)
    expect(button(TEXT.bar.unsort)).toBeNull()
    await press(button(`${C1} 펼치기`)!)
    expect(cardsIn(C1)).toEqual(namesOf(OWN, GAON, DASOM))

    await press(button(C1)!)
    expect(section().textContent).toContain(sortedText(C1, 'desc'))
    expect(order()).toEqual(namesOf(DASOM, OWN, GAON, NARU))
    expect(heads().map((text) => text!.slice(4, 6))).toEqual(['다솜', '하늘', '가온', '나루'])
    expect(cardsIn(C1)).toEqual(namesOf(DASOM, OWN, GAON))
    expect(rowOf(C1).querySelector('th')!.getAttribute('aria-sort')).toBe('descending')

    await press(button(C1)!)
    expect(section().textContent).toContain(sortedText(C1, 'asc'))
    expect(order()).toEqual(namesOf(GAON, OWN, DASOM, NARU))
    expect(cardsIn(C1)).toEqual(namesOf(GAON, OWN, DASOM))
  }, SLOW)

  it('AC-12512.4: [원래대로]를 자판으로 누르면 내 의원 먼저 · 이름 차례로 돌아오고 초점은 고른 탭에 남는다', async () => {
    await draw(FOUR)
    await press(tab(REVENUE))
    button(C1)!.focus()
    await user.keyboard('{Enter}')
    expect(order()).toEqual(namesOf(DASOM, OWN, GAON, NARU))
    button(TEXT.bar.unsort)!.focus()
    await user.keyboard('{Enter}')
    expect(order()).toEqual(PLAIN)
    expect(button(TEXT.bar.unsort)).toBeNull()
    expect(section().textContent).not.toContain('차례원래대로')
    expect(document.activeElement).toBe(tab(REVENUE))
  }, SLOW)

  it('AC-12512.4: 다른 탭을 누르면 풀리고(돌아와도 처음 차례) 지금 탭을 다시 누르면 그대로다', async () => {
    await draw(FOUR)
    await press(tab(REVENUE))
    await press(button(C1)!)
    await press(tab(REVENUE))
    expect(order()).toEqual(namesOf(DASOM, OWN, GAON, NARU))
    await press(tab(PEOPLE))
    expect(order()).toEqual(PLAIN)
    expect(button(TEXT.bar.unsort)).toBeNull()
    await press(tab(REVENUE))
    expect(order()).toEqual(PLAIN)
  }, SLOW)

  it('AC-12512.4: 의원을 빼고 넣거나 기간을 바꿔도 줄 세우기는 남고 그때 숫자로 다시 선다', async () => {
    const view = await draw(FOUR)
    await press(tab(REVENUE))
    await press(button(C1)!)
    await view.off(OWN)
    expect(order()).toEqual(namesOf(DASOM, GAON, NARU))
    await view.off()
    expect(order()).toEqual(namesOf(DASOM, OWN, GAON, NARU))
    await view.go({ span: Q30 })
    expect(section().textContent).toContain(sortedText(C1, 'desc'))
    expect(order()).toEqual(namesOf(DASOM, OWN, GAON, NARU))
    await view.go({ region: '부산' })
    expect(order()).toEqual(namesOf(DASOM, OWN, GAON))
  }, SLOW)
})

describe('AC-12513.1 펼친 줄', () => {
  it('AC-12513.1: 펼친 줄은 다른 탭에 갔다 와도 남고, [모두 접기]는 지금 탭에 펼친 줄이 있을 때만 나온다', async () => {
    await draw(FOUR)
    await press(tab(REVENUE))
    expect(button(TEXT.bar.closeAll)).toBeNull()
    button(`${C1} 펼치기`)!.focus()
    await user.keyboard('{Enter}')
    await press(button(`${C5} 펼치기`)!)
    expect([C1, C5].map((title) => button(`${title} 접기`) !== null)).toEqual([true, true])
    expect(button(TEXT.bar.closeAll)).not.toBeNull()

    await press(tab(PEOPLE))
    expect(button(TEXT.bar.closeAll)).toBeNull()
    expect(opened()).toBe(false)
    await press(tab(REVENUE))
    expect(cardsIn(C1)).toEqual(namesOf(OWN, GAON, DASOM))

    button(TEXT.bar.closeAll)!.focus()
    await user.keyboard('{Enter}')
    expect(opened()).toBe(false)
    expect(button(TEXT.bar.closeAll)).toBeNull()
    expect(document.activeElement).toBe(tab(REVENUE))
  }, SLOW)

  it('AC-12513.1: 의원을 빼면 펼친 줄에서 그 의원 카드만 빠지고, 다시 넣으면 돌아온다. 다시 부르지 않는다', async () => {
    const view = await draw(FOUR)
    await press(tab(REVENUE))
    await press(button(`${C1} 펼치기`)!)
    const count = calls.length
    await view.off(GAON)
    expect(order()).toEqual(namesOf(OWN, NARU, DASOM))
    expect(cardsIn(C1)).toEqual(namesOf(OWN, DASOM))
    await view.off()
    expect(cardsIn(C1)).toEqual(namesOf(OWN, GAON, DASOM))
    expect(calls).toHaveLength(count)
  }, SLOW)

  it('AC-12513.1: 펼친 카드의 그림은 통계 탭 카드 모델이고 숫자 없는 의원은 아래에 까닭과 함께 모인다', async () => {
    await draw(FOUR)
    await press(tab(REVENUE))
    await press(button(`${C2} 펼치기`)!)
    const box = rowOf(C2).nextElementSibling as HTMLElement
    expect(box.querySelectorAll('article svg').length).toBeGreaterThanOrEqual(3)
    expect(box.textContent).toContain(`${NARU.name} ${WHY_LONG['저장 안 됨']}`)
    expect(box.textContent).toContain(itemById('c2')!.how + TEXT.sameScale)
  }, SLOW)
})

describe('AC-12513.1 줄 위 띠', () => {
  it('AC-12513.1: 띠는 안내 · 좋은 쪽 · 아쉬운 쪽 · 좋고 나쁨이 없는 숫자이고 색 점은 읽지 않는다', async () => {
    await draw([FOUR[0]!])
    const bar = screen.getByText(TEXT.bar.note).parentElement!
    expect(bar.textContent).toBe(TEXT.bar.note + TEXT.bar.good + TEXT.bar.bad + TEXT.bar.flat)
    const swatches = [...bar.querySelectorAll('i')]
    expect(swatches).toHaveLength(3)
    for (const one of swatches) expect(one.getAttribute('aria-hidden')).toBe('true')
    // 띠 → 표 차례
    expect(bar.compareDocumentPosition(table()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }, SLOW)
})

describe('AC-12510.6 · AC-12510.7 · AC-12515.5 머리 칩과 표 아래 글', () => {
  const bare: FakeClinic = { ...many, hospital: hospital('h-bare', '마루'), snapshots: [] }

  it('AC-12510.6: 의원 이름 아래에 상태 칩 하나와 날짜 칩이 붙는다', async () => {
    await draw([many, bare, uis, late], { span: Q30 })
    await press(tab(REVENUE))
    const [own, naon, raon, maru] = heads()
    expect(order()).toEqual([many, uis, late, bare].map((one) => one.hospital.name))
    expect(own).toBe(`${many.hospital.name}내 의원`)
    expect(naon).toBe(`${uis.hospital.name}경남의사랑`)
    expect(raon).toBe(`${late.hospital.name}경남12/8까지`)
    expect(maru).toBe(`${bare.hospital.name}부산저장 안 됨`)
  }, SLOW)

  it('AC-12510.7 · AC-12515.5: 표 아래는 가운데값 글 · 빈칸 글 · 흐린 숫자 풀이 · 나온 까닭만 한 번씩 차례대로다', async () => {
    const view = await draw([many, bare, uis, late], { span: Q30 })
    await press(tab(REVENUE))
    const whys = ['저장 안 됨', '의사랑'] as const
    expect(note()!.textContent).toBe(TEXT.midNote + TEXT.blankNote + ADDED.lateNote + whys.map((why) => `${why} ${WHY_LONG[why]}`).join(''))
    expect([...note()!.querySelectorAll('b')].map((one) => one.textContent)).toEqual([...whys])
    expect(note()!.querySelectorAll('br')).toHaveLength(whys.length)

    // 늦은 의원을 빼면 흐린 칸이 없어 풀이도 없다
    await view.off(late.hospital, uis.hospital)
    expect(note()!.textContent).toBe(`${TEXT.midNote}${TEXT.blankNote}저장 안 됨 ${WHY_LONG['저장 안 됨']}`)
    // 빈칸이 하나도 없으면 가운데값 글뿐이다
    await view.off(late.hospital, uis.hospital, bare.hospital)
    expect(note()!.textContent).toBe(TEXT.midNote)
  }, SLOW)

  it('AC-12515.5: 빈칸은 없고 흐린 칸만 있으면 가운데값 글 뒤에 풀이만 붙는다', async () => {
    await draw([late], { span: Q30 })
    await press(tab('환자'))
    expect(note()!.textContent).toBe(TEXT.midNote + ADDED.lateNote)
  }, SLOW)
})

describe('AC-12515.1 읽는 중', () => {
  it('AC-12515.1: 온 의원 칸은 차 있고 안 온 의원 칸은 …이며, 가운데값은 온 의원으로만 셈하고 다 오면 다시 셈한다', async () => {
    const open = hold(DASOM.id)
    const list = [FOUR[0]!, FOUR[1]!, FOUR[3]!]
    await draw(list)
    await press(tab(REVENUE))
    const mid = () => rowOf(C1).querySelector(':scope > td')!.textContent
    expect(cells(C1)[2]).toBe(`${ADDED.waiting}${ADDED.waitingSr}`)
    expect(cells(C1).slice(0, 2).map((text) => /만 원/.test(text!))).toEqual([true, true])
    const before = mid()
    expect(before).toMatch(/만 원$/)
    expect(section().textContent).not.toContain(emptyPeriod('2026년 11월')[1])

    await open(DASOM.id)
    expect(cells(C1)[2]).toMatch(/만 원/)
    expect(mid()).not.toBe(before)
  }, SLOW)

  it('AC-12515.1: 줄 세우는 중이면 안 온 의원은 맨 뒤이고 오면 제자리로 간다', async () => {
    const open = hold(DASOM.id)
    await draw([FOUR[0]!, FOUR[1]!, FOUR[3]!])
    await press(tab(REVENUE))
    await press(button(C1)!)
    expect(order()).toEqual(namesOf(OWN, GAON, DASOM))
    await open(DASOM.id)
    expect(order()).toEqual(namesOf(DASOM, OWN, GAON))
  }, SLOW)
})

describe('AC-12515.2 한 의원을 못 읽음', () => {
  const bad = (id: string, step: string) => (id === GAON.id && step.includes('|sales_days|2026-01-01') ? new Error('가짜 실패') : null)

  it('AC-12515.2: 다른 의원은 그대로이고 그 의원 열은 못 읽음, 표 위에 이름과 오류 카드 · [다시 불러오기]가 나온다', async () => {
    broken = bad
    await draw(FOUR)
    await press(tab(REVENUE))
    expect(heads()[1]).toBe(`${GAON.name}부산못 읽음`)
    expect(cells(C1)[1]).toBe(`${ADDED.failedCell}${ADDED.failedChip}`)
    expect(cells(C1)[0]).toMatch(/만 원/)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(errorInfo('E-COMPARE-READ').what)
    expect(alert.textContent).toContain('E-COMPARE-READ')
    expect(alert.previousElementSibling!.textContent).toBe(GAON.name)
    expect(alert.compareDocumentPosition(table()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }, SLOW)

  it('AC-12515.2: [다시 불러오기]를 자판으로 누르면 실패한 것만 다시 읽어 칸이 차고 알림이 사라진다', async () => {
    broken = bad
    await draw(FOUR)
    await press(tab(REVENUE))
    const before = calls.length
    broken = () => null
    button(ADDED.retry)!.focus()
    await user.keyboard('{Enter}')
    await settle()
    expect(calls.slice(before)).toEqual([{ id: GAON.id, step: `admin_rows|sales_days|2026-01-01|2026-12-11` }])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(button(ADDED.retry)).toBeNull()
    expect(cells(C1)[1]).toMatch(/만 원/)
    expect(document.activeElement).toBe(tab(REVENUE))
  }, SLOW)

  it('AC-12515.2: 여러 곳이면 이름을 ·로 잇고, 남은 의원에 숫자가 없어도 자료 없음이라 하지 않는다', async () => {
    broken = (id, step) => (id !== NARU.id && step.includes('|sales_days|') ? new Error('가짜 실패') : null)
    await draw(FOUR)
    expect(screen.getByRole('alert').previousElementSibling!.textContent).toBe(namesOf(OWN, GAON, DASOM).join(' · '))
    expect(section().textContent).not.toContain('자료 없음')
    expect(table()).not.toBeNull()
  }, SLOW)
})

describe('AC-12515.3 SQL을 아직 실행하지 않은 서버', () => {
  it('AC-12515.3: 새 표 자리에 준비 중 안내만 있고 표 · 탭 · 오류 카드 · [다시 불러오기]가 없다', async () => {
    broken = (_id, step) => (/^(compare|snapshot)\|/.test(step) ? new CompareRowsError({ missing: true }) : null)
    await draw(FOUR)
    expect(within(section()).getByRole('heading', { level: 2 }).textContent).toBe('통계 나란히 보기')
    expect(screen.getByText(ADDED.missing.title).parentElement!.textContent).toBe(`${ADDED.missing.title} · ${ADDED.missing.text}`)
    expect(table()).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(within(section()).queryAllByRole('button')).toHaveLength(0)
  }, SLOW)
})

describe('AC-12515.4 빈 화면', () => {
  const emptyText = () => [...section().querySelectorAll('p')].map((one) => one.textContent)
  const line = ([title, text]: readonly [string, string]) => `${title} · ${text}`

  it('AC-12515.4: 그 지역에 의원이 없으면 의원 없음, 하나도 안 골랐으면 고른 의원 없음이고 탭만 남는다(읽는 것도 없음)', async () => {
    const view = await draw(FOUR, { region: '대구' })
    expect(emptyText()).toEqual([line(emptyRegion('대구'))])
    expect([table(), button(TEXT.bar.closeAll)]).toEqual([null, null])
    expect(tabs()).toHaveLength(7)
    expect(screen.queryByText(TEXT.bar.note)).toBeNull()
    await view.go({ region: '전체', off: new Set(FOUR.map((one) => one.hospital.id)) })
    expect(emptyText()).toEqual([line([TEXT.emptyPick.title, TEXT.emptyPick.text])])
    expect(calls).toHaveLength(0)
  }, SLOW)

  it('AC-12515.4: 고른 의원 모두 그 기간에 저장된 숫자가 없으면 자료 없음(기간 이름)이고, 숫자 있는 의원이 하나라도 있으면 표다', async () => {
    const other: FakeClinic = { ...FOUR[1]!, sales: many.sales.filter((row) => row.date.startsWith('2026-10')) }
    const view = await draw([FOUR[2]!, other])
    expect(emptyText()).toEqual([line(emptyPeriod('2026년 11월'))])
    await press(tab(REVENUE))
    expect(emptyText()).toEqual([line(emptyPeriod('2026년 11월'))])
    expect(picked()[0]).toMatch(/^매출/)
    await view.go({ span: { kind: 'month', month: '2026-10' } })
    expect(table()).not.toBeNull()
    await view.go({ span: Q30 })
    expect(emptyText()).toEqual([line(emptyPeriod('최근 30일'))])
  }, SLOW)

  it('AC-12515.4: 저장본만 있는 의원 · 날 숫자만 있는 의원 · 의사랑 의원은 자료 없음이 아니다', async () => {
    const places: FakeClinic[] = [
      { ...clinicOf(hospital('h-snap', '저장본')), snapshots: many.snapshots },
      { ...clinicOf(hospital('h-days', '날숫자')), days: many.days },
      { ...uis, sales: [] },
      { ...clinicOf(hospital('h-sunap', '수납')), sunapDays: many.sunapDays },
      { ...clinicOf(hospital('h-appt', '예약')), appts: many.appts },
    ]
    const tabOf: Record<string, string> = { 'h-sunap': '환자', 'h-appt': '운영·예약' }
    for (const place of places) {
      await draw([place])
      const name = tabOf[place.hospital.id]
      if (name !== undefined) await press(tab(name)) // 그 탭에서만 읽는 자료
      expect([place.hospital.id, table() !== null]).toEqual([place.hospital.id, true])
      cleanup()
    }
  }, SLOW)

  it('AC-12515.4: 12달이 넘은 옛 달도 저장된 날이 없으면 자료 없음, 있으면 표다', async () => {
    const old: Span = { kind: 'month', month: '2025-10' }
    const kept: FakeClinic = { ...clinicOf(hospital('h-kept', '옛날')), days: many.days.slice(0, 5).map((row, i) => ({ ...row, day: `2025-10-0${i + 1}` })) }
    const view = await draw([FOUR[2]!, kept], { span: old, off: new Set([kept.hospital.id]) })
    expect(emptyText()).toEqual([line(emptyPeriod('2025년 10월'))])
    await view.off()
    expect(table()).not.toBeNull()
  }, SLOW)

  it('AC-12515.4: 비었다가 숫자 있는 기간으로 돌아오면 펼친 줄 · 줄 세우기가 그대로다', async () => {
    const view = await draw(FOUR)
    await press(tab(REVENUE))
    await press(button(`${C1} 펼치기`)!)
    await press(button(C1)!)
    await view.go({ span: { kind: 'month', month: '2026-03' } })
    expect(emptyText()).toEqual([line(emptyPeriod('2026년 3월'))])
    await view.go({ span: NOV })
    expect(order()).toEqual(namesOf(DASOM, OWN, GAON, NARU))
    expect(cardsIn(C1)).toEqual(namesOf(DASOM, OWN, GAON))
  }, SLOW)
})

describe('AC-12512.3 누르는 곳', () => {
  it('AC-12512.3: 글 카드 · 펼쳐 보기 카드는 이름을 자판으로 눌러도 펼치고 접기만 하고 줄 세우지 않는다', async () => {
    await draw([many])
    for (const [name, title] of [[REVENUE, C2], ['진료·처방', CRX]] as const) {
      await press(tab(name))
      button(title)!.focus()
      await user.keyboard(' ')
      expect(button(`${title} 접기`)).not.toBeNull()
      expect(cardsIn(title)).toEqual([many.hospital.name])
      expect(button(TEXT.bar.unsort)).toBeNull()
      await user.keyboard(' ')
      expect(button(`${title} 펼치기`)).not.toBeNull()
    }
  }, SLOW)
})

describe('AC-12513.6 모양', () => {
  it('AC-12513.6: 새 구역 파일에 색 값 · 폰 모양 · 새 움직임이 없고 저장소 · 서버를 바로 부르지 않는다', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/admin/compare/stats/StatsSection.tsx'), 'utf8')
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|max-md:|max-sm:|\bmd:|animate-|transition-\[|@keyframes/)
    expect(source).not.toMatch(/lib\/storage|supabase|localStorage|sessionStorage|fetch\(/)
  })
})
