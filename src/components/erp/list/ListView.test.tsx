// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { read } from 'xlsx'
import { saveFile } from '@/components/patients/saveFile'
import { addDays } from '@/lib/analytics/dates'
import { buildBitList } from '@/lib/erp/bitList'
import { bitAll, rowsNamed, sampleDay, zeroDay } from '@/lib/erp/erp.test.data'
import * as excelFile from '@/lib/erp/excel'
import { emptyBitSettings } from '@/lib/erp/settings'
import { WHY_TEXT } from '@/lib/erp/text'
import { allPicked, dayOf } from '@/lib/erp/uis.test.data'
import { buildUisList } from '@/lib/erp/uisList'
import type { ErpList } from '@/types/erp'
import { ExcelButton } from './ExcelButton'
import { ListView, type ListViewProps } from './ListView'
import { useSaveExcel } from './saveExcel'

// 목록 화면(specs/erp-tab REQ-11408 · 11412 · 11414, 시안 bit-ready · uis-ready). 숫자는 지어낸 값뿐이다

// 131줄 표를 통째로 그려 바쁜 PC에서는 5초를 넘긴다
vi.setConfig({ testTimeout: 60_000 })

vi.mock('@/components/patients/saveFile', () => ({ saveFile: vi.fn() }))

const MADE = Date.UTC(2026, 11, 10, 5, 20) // 한국 시각 2026-12-10 14:20
const D1 = '2026-11-02'
const D2 = '2026-11-03'
const FILL = 'ERP에 채우기'
const GUIDE = '[ERP에 채우기]를 누르면 ERP 칸에 저절로 들어가요. 숫자 칸을 누르면 복사돼요. 빈 칸은 아래 까닭을 보고 직접 넣어 주세요.'
const FOOT = '비어 있는 칸과 직접 입력 줄(담당자 · 지출 · 특이사항 등)은 ERP에 채우지 않아요. 적어 둔 것이 그대로 남아요.'

let written: string[]
const clipboard = (write: (text: string) => Promise<void>) => Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
beforeEach(() => {
  written = []
  clipboard(async (text) => void written.push(text))
  vi.mocked(saveFile).mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** 부르는 쪽(비트 · 의사랑 칸)처럼 엑셀 훅 · 단추와 함께 그린다 */
function Screen({ list, ...rest }: Omit<ListViewProps, 'excel'>) {
  const excel = useSaveExcel(list)
  return (
    <>
      <ExcelButton excel={excel} />
      <ListView list={list} excel={excel} {...rest} />
    </>
  )
}
function show(list: ErpList, over: Partial<ListViewProps> = {}) {
  const onFill = vi.fn()
  const props = { madeAt: MADE, stale: false, onFill, ...over }
  const view = render(<Screen list={list} {...props} />)
  return { onFill, again: (next: ErpList, more: Partial<ListViewProps> = {}) => view.rerender(<Screen list={next} {...props} {...more} />) }
}

const twoDays = () => {
  const second = sampleDay(D2)
  return buildBitList([sampleDay(D1), { ...second, warnings: { ...second.warnings, noHistory: true, unpaidVisits: 3 } }], bitAll())
}
const fillButton = () => screen.getByRole('button', { name: FILL }) as HTMLButtonElement
const cell = (name: string, at: number) => {
  const head = screen.getAllByRole('rowheader').find((th) => th.textContent?.startsWith(name))!
  return within(head.closest('tr')!).getAllByRole('button')[at] as HTMLButtonElement
}
const press = (el: HTMLElement) => act(async () => void fireEvent.click(el))
// 쪽지 = 공용 알림 띠(ui-mockb AC-17208.2, data-toast): 뜰 때만 있다. 글은 '무엇 · 어디'(AC-11412.2)
const notice = () => ({ textContent: document.querySelector('[data-toast]')?.textContent ?? '' })

describe('요약 · 확인할 것 · 까닭', () => {
  it('AC-11412.1: 기간 · 날 수 · 칸 수 · 만든 때(한국 시각)와 안내가 보인다', () => {
    show(twoDays())
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === `${D1} ~ ${D2} · 2일 · 날마다 131칸`)).toBeTruthy()
    expect(screen.getByText(GUIDE)).toBeTruthy()
    expect(screen.getByText('목록을 만든 때 2026-12-10 14:20')).toBeTruthy()
    expect(screen.getByText(FOOT)).toBeTruthy()
  })

  it('AC-11412.1: 의사랑은 직접 입력 칸까지 센다', () => {
    show(buildUisList([dayOf({}, '2026-12-07')], allPicked()))
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === '2026-12-07 ~ 2026-12-07 · 1일 · 날마다 149칸(직접 입력 18칸 포함)')).toBeTruthy()
  })

  it('AC-11412.1: 확인할 것을 날짜와 함께 모두 적고, 없으면 상자가 없다', () => {
    const list = twoDays()
    const { again } = show(list)
    const box = screen.getByRole('region', { name: '확인할 것' })
    expect(within(box).getByText('확인할 것 2가지')).toBeTruthy()
    expect(within(box).getAllByRole('listitem').map((li) => li.textContent)).toEqual(list.warnings.map(({ text }) => `11/3 (화)${text}`))
    again(buildBitList([sampleDay(D1)], bitAll()))
    expect(screen.queryByRole('region', { name: '확인할 것' })).toBeNull()
  })

  it('AC-11412.1: 목록에 나온 까닭만 칩과 글로 적고 참고 글을 붙인다', () => {
    const list = buildUisList([dayOf({}, '2026-12-07')], allPicked())
    show(list)
    const box = screen.getByRole('region', { name: '빈 칸 까닭' })
    expect(within(box).getAllByRole('listitem').map((li) => li.textContent)).toEqual(list.whys.map((why) => `${WHY_TEXT[why].tag}${WHY_TEXT[why].help}`))
    for (const note of list.notes) expect(within(box).getByText(note)).toBeTruthy()
  })
})

describe('복사', () => {
  it('AC-11412.2: 숫자 칸을 누르면 쉼표 없는 숫자가 복사되고 쪽지가 1.8초 보인다', async () => {
    vi.useFakeTimers()
    const list = twoDays()
    show(list)
    const row = rowsNamed(list, '치료현황', '도수치료')[0]!
    const value = 'value' in row.cells[0]! ? row.cells[0].value : ''
    await press(cell('도수치료', 0))
    expect(written).toEqual([value])
    expect(notice().textContent).toBe(`복사했어요 · 11/2 · 치료현황 도수치료 · ${value}`)
    act(() => void vi.advanceTimersByTime(1_799))
    expect(notice().textContent).not.toBe('')
    act(() => void vi.advanceTimersByTime(1))
    expect(notice().textContent).toBe('')
  })

  it('AC-11412.2: 열이 있는 줄은 쪽지에 열 이름까지 적는다', async () => {
    const list = twoDays()
    show(list)
    const head = screen.getAllByRole('rowheader').find((th) => th.textContent === '씨암(주사) 90일초진')!
    await press(within(head.closest('tr')!).getAllByRole('button')[1]!)
    expect(notice().textContent).toBe('복사했어요 · 11/3 · 치료별 건수 씨암(주사) 90일초진 · 200')
  })

  it('AC-11412.2: 새로 누른 칸은 파란 테두리, 앞서 누른 칸은 초록 ✓로 바뀐다', async () => {
    show(twoDays())
    await press(cell('도수상담', 0))
    expect(cell('도수상담', 0).className).toContain('ring-accent')
    await press(cell('도수치료', 1))
    expect(cell('도수상담', 0).className).not.toContain('ring-accent')
    expect(cell('도수상담', 0).textContent).toContain('✓')
    expect(cell('도수치료', 1).className).toContain('ring-accent')
  })

  it('AC-11412.2: 빠르게 이어 누르면 쪽지는 마지막 것이고, 앞 쪽지의 시간이 새 쪽지를 지우지 않는다', async () => {
    vi.useFakeTimers()
    show(twoDays())
    await press(cell('도수상담', 0))
    act(() => void vi.advanceTimersByTime(1_500))
    await press(cell('도수치료', 0))
    act(() => void vi.advanceTimersByTime(1_000))
    expect(notice().textContent).toContain('치료현황 도수치료')
  })

  it('AC-11412.2: 복사가 안 되면 직접 적으라는 글과 그 숫자를 보이고, 복사했다는 표시를 남기지 않는다', async () => {
    clipboard(async () => Promise.reject(new Error('막힘')))
    const list = twoDays()
    show(list)
    await press(cell('도수치료', 0))
    const row = rowsNamed(list, '치료현황', '도수치료')[0]!
    const value = 'value' in row.cells[0]! ? row.cells[0].value : ''
    expect(notice().textContent).toBe(`복사하지 못했어요. 다시 누르거나 숫자를 보고 직접 적어 주세요. · 11/2 · 치료현황 도수치료 · ${value}`)
    expect(cell('도수치료', 0).className).not.toContain('ring-accent')
    expect(cell('도수치료', 0).textContent).not.toContain('✓')
  })

  it('AC-11412.2 · AC-17210.1: 복사가 안 된 쪽지는 공용 알림 띠가 되어도 옛 쪽지처럼 6초 남는다(읽고 적을 시간)', async () => {
    clipboard(async () => Promise.reject(new Error('막힘')))
    show(twoDays())
    vi.useFakeTimers()
    await press(cell('도수치료', 0))
    act(() => void vi.advanceTimersByTime(5_900))
    expect(notice().textContent).toContain('복사하지 못했어요')
    act(() => void vi.advanceTimersByTime(200))
    expect(notice().textContent).toBe('')
  })
})

describe('엑셀로 받기', () => {
  it('AC-11408.1: 누르면 이름이 맞는 xlsx 하나를 받고 쪽지에 파일 이름이 보인다', async () => {
    show(twoDays())
    await press(screen.getByRole('button', { name: '엑셀로 받기' }))
    await vi.waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1), 30_000)
    const [bytes, name] = vi.mocked(saveFile).mock.calls[0]!
    expect(name).toBe(`ERP마감일지_입력목록_${D1}_${D2}.xlsx`)
    const book = read(new Uint8Array(bytes), { type: 'array' })
    expect(book.SheetNames).toHaveLength(1)
    const sheet = book.Sheets[book.SheetNames[0]!]!
    expect([sheet.A1?.v, sheet.B1?.v, sheet.D1?.v]).toEqual(['항목', '11/2 (월)', '빈 칸 까닭'])
    await vi.waitFor(() => expect(notice().textContent).toBe(`엑셀 파일을 받았어요 · ${name}`))
  })

  it('AC-11408.1: 만드는 동안 다시 눌러도 파일은 하나다', async () => {
    let finish = () => {}
    vi.spyOn(excelFile, 'erpListWorkbook').mockImplementation(() => new Promise((resolve) => (finish = () => resolve({ name: 'a.xlsx', bytes: new Uint8Array([1]) }))))
    show(twoDays())
    const button = screen.getByRole('button', { name: '엑셀로 받기' })
    await press(button)
    await press(button)
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(excelFile.erpListWorkbook).toHaveBeenCalledTimes(1)
    await act(async () => finish())
    expect(saveFile).toHaveBeenCalledTimes(1)
    expect(button.getAttribute('aria-busy')).toBeNull()
  })

  it('AC-11408.1: 못 만들면 무엇이 · 할 일 · 번호가 남고, 다시 눌러 되면 사라진다', async () => {
    const make = vi.spyOn(excelFile, 'erpListWorkbook').mockRejectedValueOnce(new Error('안 됨'))
    const { again } = show(twoDays())
    await press(screen.getByRole('button', { name: '엑셀로 받기' }))
    expect(screen.getByRole('alert').textContent).toBe('엑셀 파일을 만들지 못했어요. 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.오류 번호 E-ANALYZE-FAILED')
    expect(saveFile).not.toHaveBeenCalled()
    make.mockResolvedValueOnce({ name: 'a.xlsx', bytes: new Uint8Array([1]) })
    await press(screen.getByRole('button', { name: '엑셀로 받기' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(saveFile).toHaveBeenCalledTimes(1)

    // 목록을 다시 만들면 앞 목록의 실패 글이 남지 않는다
    make.mockRejectedValueOnce(new Error('안 됨'))
    await press(screen.getByRole('button', { name: '엑셀로 받기' }))
    expect(screen.getByRole('alert')).toBeTruthy()
    again(twoDays())
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('ERP에 채우기 막기', () => {
  it('AC-11414.4: 채울 날이 있으면 그 목록으로 onFill을 부른다', async () => {
    const list = twoDays()
    const { onFill } = show(list)
    expect(fillButton().disabled).toBe(false)
    await press(fillButton())
    expect(onFill).toHaveBeenCalledTimes(1)
    expect(onFill).toHaveBeenCalledWith(list)
  })

  it('AC-11414.4: 모두 진료 0건이면 막히고 까닭이 보이며, 복사와 엑셀은 된다', async () => {
    const { onFill } = show(buildBitList([zeroDay(D1), zeroDay(D2)], bitAll()))
    expect(fillButton().disabled).toBe(true)
    const why = screen.getByText('채울 날이 없어요. 진료가 0건이거나 숫자가 하나도 없는 날뿐이에요.')
    expect(fillButton().getAttribute('aria-describedby')).toBe(why.id)
    await press(fillButton())
    expect(onFill).not.toHaveBeenCalled()
    await press(cell('도수치료', 0))
    expect(written).toEqual(['0'])
    expect((screen.getByRole('button', { name: '엑셀로 받기' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('AC-11414.4: 값이 하나도 없는 날뿐이어도 막힌다', () => {
    const bare = dayOf({ income: null, rx: null, visits: null, visitPatients: null, rsvPatients: null }, '2026-12-07')
    show(buildUisList([bare], allPicked()))
    expect(fillButton().disabled).toBe(true)
  })

  it('AC-11414.4: 366일까지는 되고 그보다 길면 막히며 나누라고 한다', () => {
    const LONG = '한 번에 366일까지 채울 수 있어요. 기간을 나눠 주세요.'
    // 줄은 하나만 두고 날만 길게(표 전체를 그리면 시험이 느리다)
    const long = (n: number): ErpList => {
      const list = buildBitList([sampleDay('2025-01-01')], emptyBitSettings())
      const row = rowsNamed(list, '환자현황', '신환')[0]!
      return {
        ...list,
        days: Array.from({ length: n }, (_, i) => ({ ...list.days[0]!, date: addDays('2025-01-01', i) })),
        lines: [{ ...row, cells: Array.from({ length: n }, () => row.cells[0]!) }],
      }
    }
    const { again } = show(long(366))
    expect(fillButton().disabled).toBe(false)
    expect(screen.queryByText(LONG)).toBeNull()
    again(long(367))
    expect(fillButton().disabled).toBe(true)
    expect(screen.getByText(LONG)).toBeTruthy()
  })

  it('AC-11410.6: 목록이 낡으면 다시 만들라는 글이 보이고 채울 수 없다(복사는 된다)', async () => {
    const { onFill } = show(twoDays(), { stale: true })
    expect(screen.getByText('코드 설정이 바뀌었어요. 목록을 다시 만들어 주세요.')).toBeTruthy()
    expect(fillButton().disabled).toBe(true)
    await press(fillButton())
    expect(onFill).not.toHaveBeenCalled()
    await press(cell('도수치료', 0))
    expect(written).toHaveLength(1)
  })
})
