// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { monthPart, matchRange, toDeepDays } from '@/lib/revenue/deep/days'
import { madeYears } from '@/lib/revenue/deep/fixture'
import { uisRevenueRow } from '@/lib/parsers/uisarang/money'
import { sumDeep } from '@/lib/revenue/deep/sum'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import { DeepTab, type DeepTabProps } from './DeepTab'
import type { BitCheck, CheckView } from './useBitCheck'

// 깊이 보기 화면(specs/stats-deep TASK-2): 칸 아홉 · 글 · 복사 · 맞춰 보기 줄. 숫자는 모두 지어낸 값이다

const LAST = '2026-12-24'
const YEARS = madeYears()
const DAYS = toDeepDays(YEARS, [])
const TITLES = ['원장님께 보고할 내용', '매출이 달라진 까닭', '한눈에 성적표', '1년 달력', '언제부터 달라졌나', '계절을 뺀 흐름', '가장 많았던 날 · 적었던 날', '월초 · 중순 · 월말', '붐비는 날과 한산한 날']
const copied: string[] = []

function draw(over: Partial<DeepTabProps> = {}) {
  const onToast = vi.fn()
  const onRetry = vi.fn()
  const props: DeepTabProps = { state: 'ready', sales: YEARS, wide: [], lastDay: LAST, uis: false, hospitalName: '가짜정형외과', check: makeCheck(), can: 'no', busy: false, onRetry, onToast, ...over }
  const view = render(<DeepTab {...props} />)
  return { onToast, onRetry, rerender: (next: Partial<DeepTabProps>) => view.rerender(<DeepTab {...props} {...next} />) }
}
const card = (name: string) => screen.getByRole('region', { name })
const makeCheck = (view: CheckView | null = null) => ({ view, check: vi.fn<(range: DateRange) => Promise<void>>(async () => undefined) }) satisfies BitCheck
const won = (n: number) => `${n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}원`

beforeEach(() => {
  copied.length = 0
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => void copied.push(text) } })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AC-21901.1 저장된 하루 숫자가 없는 비트 병원', () => {
  const panes = { rx: <p>처방 안</p>, daily: <p>하루 안</p>, treated: <p>받은 분 안</p>, again: <p>재방문 안</p>, who: <p>환자 안</p>, course: <p>경과 안</p>, year: <p>신환 안</p> }
  it('AC-21901.1 비트에서 따로 세는 두 보기는 열린다. 하루 숫자로 세는 보기는 단추가 없다', () => {
    const onSide = vi.fn()
    const { rerender } = draw({ sales: [], ...panes, onSide })
    expect(within(screen.getByRole('group', { name: '깊이 볼 것' })).getAllByRole('button').map((one) => one.textContent)).toEqual(['내원 · 매출', '병마다 경과', '신환 1년'])
    expect(screen.getByText('아직 저장된 숫자가 없어요')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '신환 1년' }))
    expect(onSide).toHaveBeenCalledExactlyOnceWith('year')
    rerender({ sales: [], ...panes, onSide, side: 'year' })
    expect(screen.getByText('신환 안')).toBeTruthy()
    expect(screen.queryByText('아직 저장된 숫자가 없어요')).toBeNull()
    // 하루 숫자로 세는 보기를 보던 중에 숫자가 없어졌으면 첫 보기로 보인다
    rerender({ sales: [], ...panes, onSide, side: 'rx' })
    expect(screen.queryByText('처방 안')).toBeNull()
    expect(screen.getByRole('button', { name: '내원 · 매출' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('아직 저장된 숫자가 없어요')).toBeTruthy()
  })
})

describe('AC-20901.4 읽는 중 · 실패 · 없음', () => {
  it('AC-20901.4 저마다 정해 둔 글을 보인다', () => {
    const { rerender, onRetry } = draw({ state: 'reading', sales: [] })
    expect(screen.getByRole('status').textContent).toBe('읽는 중이에요')
    rerender({ state: 'failed', sales: [] })
    expect(screen.getByRole('alert').textContent).toContain('E-STATS-READ-FAILED')
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    rerender({ state: 'ready', sales: [] })
    expect(screen.getByText('아직 저장된 숫자가 없어요')).toBeTruthy()
    expect(screen.queryAllByRole('region')).toEqual([])
  })

  it('AC-20901.1 칸은 아홉이다', () => {
    draw()
    expect(screen.getAllByRole('region').map((one) => one.getAttribute('aria-labelledby')).map((id) => document.getElementById(id!)!.textContent)).toEqual(TITLES)
  })
})

describe('AC-21101.1 [내원 · 매출] · [처방]', () => {
  it('AC-21101.1 처방 칸을 주면 단추 둘이 맞춰 보기 줄 아래에 있고, 고른 쪽만 보인다', () => {
    const onSide = vi.fn()
    const { rerender } = draw({ rx: <p>처방 칸</p>, side: 'base', onSide })
    const buttons = within(screen.getByRole('group', { name: '깊이 볼 것' })).getAllByRole('button')
    expect(buttons.map((one) => [one.textContent, one.getAttribute('aria-pressed')])).toEqual([['내원 · 매출', 'true'], ['처방', 'false']])
    expect(screen.getAllByRole('region')).toHaveLength(9)
    expect(screen.queryByText('처방 칸')).toBeNull()
    fireEvent.click(buttons[1]!)
    expect(onSide).toHaveBeenCalledWith('rx')
    rerender({ side: 'rx' })
    expect(screen.getByText('처방 칸')).toBeTruthy()
    expect(screen.queryAllByRole('region')).toEqual([])
    expect(screen.getByText('비트 PC에서 열면 비트와 맞춰 볼 수 있어요')).toBeTruthy()
  })

  it('AC-21201.1 환자 칸을 주면 단추가 셋이고, 고른 쪽만 보인다', () => {
    const onSide = vi.fn()
    const { rerender } = draw({ rx: <p>처방 칸</p>, who: <p>환자 칸</p>, side: 'base', onSide })
    const buttons = within(screen.getByRole('group', { name: '깊이 볼 것' })).getAllByRole('button')
    expect(buttons.map((one) => one.textContent)).toEqual(['내원 · 매출', '처방', '환자'])
    fireEvent.click(buttons[2]!)
    expect(onSide).toHaveBeenCalledWith('who')
    rerender({ side: 'who' })
    expect(screen.getByText('환자 칸')).toBeTruthy()
    expect(screen.queryByText('처방 칸')).toBeNull()
    expect(screen.queryAllByRole('region')).toEqual([])
  })

  it('AC-21301.1 하루 치료량 칸을 주면 처방과 환자 사이에 단추가 있고, 고른 쪽만 보인다', () => {
    const onSide = vi.fn()
    const { rerender } = draw({ rx: <p>처방 칸</p>, daily: <p>하루 칸</p>, who: <p>환자 칸</p>, side: 'base', onSide })
    const buttons = within(screen.getByRole('group', { name: '깊이 볼 것' })).getAllByRole('button')
    expect(buttons.map((one) => one.textContent)).toEqual(['내원 · 매출', '처방', '하루 치료량', '환자'])
    fireEvent.click(buttons[2]!)
    expect(onSide).toHaveBeenCalledWith('daily')
    rerender({ side: 'daily' })
    expect(screen.getByText('하루 칸')).toBeTruthy()
    expect(screen.queryByText('환자 칸')).toBeNull()
    expect(screen.queryAllByRole('region')).toEqual([])
  })

  it('AC-21401.1 치료받은 분 칸을 주면 하루 치료량과 환자 사이에 단추가 있고, 고른 쪽만 보인다', () => {
    const onSide = vi.fn()
    const { rerender } = draw({ rx: <p>처방 칸</p>, daily: <p>하루 칸</p>, treated: <p>받은 분 칸</p>, who: <p>환자 칸</p>, side: 'base', onSide })
    const buttons = within(screen.getByRole('group', { name: '깊이 볼 것' })).getAllByRole('button')
    expect(buttons.map((one) => one.textContent)).toEqual(['내원 · 매출', '처방', '하루 치료량', '치료받은 분', '환자'])
    expect(buttons[0]!.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(buttons[3]!)
    expect(onSide).toHaveBeenCalledWith('treated')
    rerender({ side: 'treated' })
    expect(screen.getByText('받은 분 칸')).toBeTruthy()
    expect(screen.queryByText('하루 칸')).toBeNull()
    expect(screen.queryAllByRole('region')).toEqual([])
  })

  it('AC-21501.1 재방문 칸을 주면 치료받은 분과 환자 사이에 단추가 있고, 고른 쪽만 보인다', () => {
    const onSide = vi.fn()
    const { rerender } = draw({ rx: <p>처방 칸</p>, daily: <p>하루 칸</p>, treated: <p>받은 분 칸</p>, again: <p>재방문 칸</p>, who: <p>환자 칸</p>, side: 'base', onSide })
    const buttons = within(screen.getByRole('group', { name: '깊이 볼 것' })).getAllByRole('button')
    expect(buttons.map((one) => one.textContent)).toEqual(['내원 · 매출', '처방', '하루 치료량', '치료받은 분', '재방문', '환자'])
    expect(buttons[0]!.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(buttons[4]!)
    expect(onSide).toHaveBeenCalledWith('again')
    rerender({ side: 'again' })
    expect(screen.getByText('재방문 칸')).toBeTruthy()
    expect(screen.queryByText('받은 분 칸')).toBeNull()
    expect(screen.queryAllByRole('region')).toEqual([])
  })

  it('AC-21101.1 처방 칸이 없으면(의사랑) 단추가 없고 아홉 칸이다', () => {
    for (const side of ['rx', 'daily', 'treated', 'again', 'who'] as const) {
      draw({ side })
      expect(screen.queryByRole('group', { name: '깊이 볼 것' })).toBeNull()
      expect(screen.getAllByRole('region')).toHaveLength(9)
      cleanup()
    }
  })
})

describe('한눈에 성적표 (REQ-20903)', () => {
  const rows = () => within(card('한눈에 성적표')).getAllByRole('row')

  it('AC-20903.1 · AC-20903.3 새 달부터 13줄이고 덜 끝난 달에 꼬리표가 있다', () => {
    draw()
    expect(rows()).toHaveLength(14)
    expect(within(rows()[1]!).getByRole('rowheader').textContent).toBe('2026년 12월24일까지급여 · 비급여 모르는 날 1일')
    expect(within(rows()[2]!).getByRole('rowheader').textContent).toBe('2026년 11월')
    const visits = rows().slice(1).map((row) => within(row).getAllByRole('cell')[1]!.textContent!)
    expect(visits.filter((text) => text.includes('최고'))).toHaveLength(1)
    expect(visits.filter((text) => text.includes('최저'))).toHaveLength(1)
    expect(visits[0]).not.toMatch(/최고|최저/)
    const november = sumDeep(DAYS, monthPart('2026-11', LAST), true)
    expect(visits[1]).toContain(november.visits!.toLocaleString('ko-KR'))
    // 금액 칸은 만 원까지 보이고, 마우스를 대면 원 단위 그대로다
    expect(within(rows()[2]!).getAllByRole('cell')[8]!.getAttribute('title')).toBe(won(november.revenue!))
  })

  it('AC-20903.2 [돈 종류]를 누르면 칸이 바뀐다', () => {
    draw()
    fireEvent.click(within(card('한눈에 성적표')).getByRole('button', { name: '돈 종류' }))
    expect(within(rows()[0]!).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['달', '매출', '공단부담', '본인부담', '비급여', '기타', '카드', '계좌이체', '현금', '미수금 받은 돈'])
  })

  it('AC-20903.3 숫자를 모르는 날이 든 달은 꼬리표 하나가 붙고, 마우스를 대면 모두 나온다', () => {
    draw({
      sales: YEARS.filter((row) => row.date !== '2026-11-03').map((row) => (row.date === '2026-11-04' ? { ...row, newPatients: null, returnVisits: null } : row.date === '2026-10-06' ? { ...row, insurer: null, copay: null, noncovered: null, otherTotal: null, splitUnconfirmed: true } : row)),
    })
    const head = (i: number) => within(rows()[i]!).getByRole('rowheader')
    expect(head(2).textContent).toBe('2026년 11월빠진 날 1일')
    expect(within(head(2)).getByText('빠진 날 1일').getAttribute('title')).toBe('빠진 날 1일 · 신환 모르는 날 1일')
    expect(head(3).textContent).toMatch(/^2026년 10월급여 · 비급여 모르는 날 \d일$/)
  })

  it('AC-20903.4 [표 복사]는 보이는 칸 그대로 원 단위로 복사하고 알린다', async () => {
    const { onToast } = draw()
    await act(async () => void fireEvent.click(within(card('한눈에 성적표')).getByRole('button', { name: '표 복사' })))
    expect(copied[0]!.split('\n')).toHaveLength(14)
    expect(copied[0]!.split('\n')[2]!.split('\t')[9]).toBe(String(sumDeep(DAYS, monthPart('2026-11', LAST), true).revenue))
    expect(onToast).toHaveBeenCalledWith('성적표를 복사했어요. 엑셀에 붙여 넣으세요')
  })
})

describe('달력 · 볼 숫자 (REQ-20904)', () => {
  it('AC-20904.2 달력 칸에 마우스를 대면 그날 내원 · 신환 · 매출이 나온다', () => {
    draw()
    const day = DAYS.find((d) => d.day === '2026-12-22')!
    const cell = within(card('1년 달력')).getByTitle(/^2026년 12월 22일\(화\)/)
    expect(cell.getAttribute('title')).toBe(`2026년 12월 22일(화)\n내원 ${day.visits}건 · 신환 ${day.fresh}명\n매출 ${won(day.revenue!)}`)
    expect(within(card('1년 달력')).getByTitle(/^2026년 12월 20일\(일\)/).getAttribute('title')).toBe('2026년 12월 20일(일)\n쉰 날')
  })

  it('AC-20904.1 볼 숫자를 바꾸면 달력 · 달라진 때 · 흐름 · 순위가 함께 바뀐다', () => {
    draw()
    const seg = screen.getByRole('group', { name: '볼 숫자' })
    expect(within(seg).getAllByRole('button').map((b) => b.textContent)).toEqual(['내원', '신환', '매출', '한 번 평균 진료비'])
    const before = ['1년 달력', '언제부터 달라졌나', '계절을 뺀 흐름', '가장 많았던 날 · 적었던 날'].map((name) => card(name).textContent)
    fireEvent.click(within(seg).getByRole('button', { name: '매출' }))
    expect(within(seg).getByRole('button', { name: '매출' }).getAttribute('aria-pressed')).toBe('true')
    const after = ['1년 달력', '언제부터 달라졌나', '계절을 뺀 흐름', '가장 많았던 날 · 적었던 날'].map((name) => card(name).textContent)
    after.forEach((text, i) => expect(text).not.toBe(before[i]))
  })

  it('AC-20902.2 접수만 아는 달은 내원이 나오고 매출 칸은 0이 아니라 –이다', () => {
    const wide = YEARS.slice(-60).map((row) => ({ schemaVersion: 2, quality: 'valid', day: row.date, partial: false, totals: { patients: row.visits!, newPatients: row.newPatients!, returning: row.returnVisits!, unknown: 0 } }) as unknown as DayPayload)
    // 12월은 매출 줄이 있고 11월은 접수만 있다
    draw({ sales: YEARS.filter((row) => row.date >= '2026-12-01'), wide })
    const november = within(within(card('한눈에 성적표')).getAllByRole('row')[2]!).getAllByRole('cell')
    expect(november[1]!.textContent).toBe(`${sumDeep(DAYS, monthPart('2026-11', LAST), true).visits!.toLocaleString('ko-KR')}건`)
    expect(november[8]!.textContent).toBe('–')
  })
})

describe('달라진 때 · 까닭 · 보고할 내용', () => {
  it('AC-20905.1 달라진 주와 앞뒤 하루 평균을 글로 보인다', () => {
    draw()
    expect(card('언제부터 달라졌나').textContent).toMatch(/8월 3일 주부터 하루 평균 [\d.]+건 → [\d.]+건\(−[\d.]+%\)/)
  })

  it('AC-20905.2 · AC-20905.3 자료가 모자라면 모이면 보인다고 말한다', () => {
    draw({ sales: YEARS.filter((row) => row.date >= '2026-11-01') })
    expect(card('언제부터 달라졌나').textContent).toContain('12주가 모이면 보여요')
    expect(card('계절을 뺀 흐름').textContent).toContain('2년 치가 모이면 보여요')
  })

  it('AC-20906.1 까닭 네 몫과 합이 실제 차이와 1원까지 같다고 보인다', () => {
    draw()
    const box = card('매출이 달라진 까닭')
    const now = sumDeep(DAYS, monthPart('2026-12', LAST), true).revenue!
    const ago = sumDeep(DAYS, matchRange('2026-12', '2025-12', LAST), true).revenue!
    expect(within(box).getAllByRole('listitem')).toHaveLength(4)
    expect(box.textContent).toContain(`네 가지를 더하면 −${won(ago - now)}, 실제 차이와 같아요`)
    fireEvent.click(within(box).getByRole('button', { name: '지난달' }))
    const last = sumDeep(DAYS, matchRange('2026-12', '2026-11', LAST), true).revenue!
    expect(box.textContent).toContain(won(Math.abs(last - now)))
    fireEvent.change(within(box).getByRole('combobox', { name: '달' }), { target: { value: '2026-10' } })
    expect(box.textContent).toContain('2026년 9월')
  })

  it('AC-20906.2 저장 안 된 날이 있으면 까닭 한 줄이고, 머리에도 저장 안 된 날 수가 보인다', () => {
    draw({ sales: YEARS.filter((row) => row.date !== '2026-12-10') })
    expect(card('매출이 달라진 까닭').textContent).toContain('저장 안 된 날이 1일 있어 나누지 않았어요')
    expect(screen.getByText(/저장 안 된 날이 1일 있어요/)).toBeTruthy()
  })

  it('AC-20902.3 저장이 달 가운데 시작됐으면 성적표와 맨 위가 같은 수를 말한다', () => {
    draw({ sales: YEARS.filter((row) => row.date >= '2026-11-10') })
    expect(screen.getByText(/저장 안 된 날이 9일 있어요/)).toBeTruthy()
    expect(within(card('한눈에 성적표')).getByText('빠진 날 9일')).toBeTruthy()
  })

  it('AC-20902.2 의사랑은 통계 날 숫자의 신환을 쓰고, 계좌이체 · 미수금 칸이 없다', () => {
    const sales = YEARS.filter((row) => row.visits! > 0).map((row) => uisRevenueRow(row.date, { total: 1_000, covered: 700, insurer: 500, copay: 200, noncovered: 300, paid: 500, cash: 100, card: 400 }, row.visits))
    const wide = YEARS.filter((row) => row.visits! > 0).map((row) => ({ schemaVersion: 2, quality: 'valid', day: row.date, partial: false, totals: { patients: row.visits!, newPatients: row.newPatients!, returning: row.returnVisits!, unknown: 0 } }) as unknown as DayPayload)
    draw({ uis: true, sales, wide })
    const table = within(card('한눈에 성적표'))
    const november = within(table.getAllByRole('row')[2]!).getAllByRole('cell').map((td) => td.textContent)
    const real = sumDeep(DAYS, monthPart('2026-11', LAST), true)
    expect(november[4]).toContain(`${real.fresh}명`)
    expect(november[6]).toContain(`${real.back!.toLocaleString('ko-KR')}건`)
    fireEvent.click(table.getByRole('button', { name: '돈 종류' }))
    expect(within(table.getAllByRole('row')[0]!).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['달', '매출', '공단부담', '본인부담', '비급여', '기타', '카드', '현금'])
  })

  it('AC-20909.2 [글 복사]는 병원 이름 · 끝 날과 문장을 줄로 복사한다', async () => {
    const { onToast } = draw()
    const box = card('원장님께 보고할 내용')
    await act(async () => void fireEvent.click(within(box).getByRole('button', { name: '글 복사' })))
    const lines = copied[0]!.split('\n')
    expect(lines[0]).toBe('가짜정형외과 · 2026년 12월 24일까지')
    expect(lines.slice(1)).toEqual(within(box).getAllByRole('listitem').map((li) => `· ${li.textContent}`))
    expect(onToast).toHaveBeenCalledWith('글을 복사했어요')
  })
})

describe('비트와 맞춰 보기 줄 (REQ-20908)', () => {
  it('AC-20903.1 · AC-20907.1 매출을 하나도 모르는 의원은 매출 칸과 돈 종류를 보이지 않는다', () => {
    const wide = YEARS.map(({ date, visits, newPatients }) => ({ day: date, partial: false, totals: { patients: visits, newPatients } })) as unknown as DeepTabProps['wide']
    draw({ sales: [], wide, uis: true })
    const heads = (name: string) => within(card(name)).getAllByRole('columnheader').map((one) => one.textContent)
    expect(heads('한눈에 성적표')).toEqual(['달', '진료한 날', '내원', '작년보다 내원', '하루 평균 내원', '신환', '신환 비율', '재진', '신환 1명당 내원'])
    expect(heads('월초 · 중순 · 월말')).toEqual(['때', '진료한 날', '하루 평균 내원', '하루 평균 신환'])
    expect(heads('붐비는 날과 한산한 날')).toEqual(['묶음', '하루 내원', '날 수', '하루 평균 신환'])
    expect(screen.queryByRole('button', { name: '돈 종류' })).toBeNull()
    expect(within(screen.getByRole('group', { name: '볼 숫자' })).getAllByRole('button').map((one) => one.textContent)).toEqual(['내원', '신환'])
  })

  it('AC-20908.5 비트를 못 불러오는 곳은 안내 글이고, 의사랑은 줄이 없다', () => {
    const { rerender } = draw()
    expect(screen.getByText('비트 PC에서 열면 비트와 맞춰 볼 수 있어요')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '비트와 맞춰 보기' })).toBeNull()
    rerender({ uis: true })
    expect(screen.queryByText('비트 PC에서 열면 비트와 맞춰 볼 수 있어요')).toBeNull()
  })

  it('AC-20908.1 달이나 최근 13달 · 25달을 골라 누르고, 다른 일이 도는 중이면 막힌다', () => {
    const check = makeCheck()
    const { rerender } = draw({ can: 'yes', check })
    const button = () => screen.getByRole('button', { name: '비트와 맞춰 보기' })
    fireEvent.click(button())
    expect(check.check).toHaveBeenLastCalledWith({ from: '2026-12-01', to: LAST })
    const pick = screen.getByRole('combobox', { name: '맞춰 볼 기간' })
    fireEvent.change(pick, { target: { value: '13' } })
    fireEvent.click(button())
    expect(check.check).toHaveBeenLastCalledWith({ from: '2025-12-01', to: LAST })
    fireEvent.change(pick, { target: { value: '25' } })
    fireEvent.click(button())
    expect(check.check).toHaveBeenLastCalledWith({ from: '2024-12-01', to: LAST })
    fireEvent.change(pick, { target: { value: '2026-10' } })
    fireEvent.click(button())
    expect(check.check).toHaveBeenLastCalledWith({ from: '2026-10-01', to: '2026-10-31' })
    rerender({ can: 'yes', check, busy: true })
    expect((button() as HTMLButtonElement).disabled).toBe(true)
  })

  const done = (over: Partial<Extract<CheckView, { kind: 'done' }>>): CheckView => ({ kind: 'done', range: { from: '2026-12-01', to: LAST }, checkedFrom: '2026-12-01', at: '15:40', days: 24, diffs: [], left: 0, unread: [], unsure: [], stop: null, ...over })

  it('AC-20908.2 모두 같으면 똑같다고 말하고, 맞춰 본 기간과 시각을 적는다', () => {
    const { rerender } = draw({ can: 'yes', check: makeCheck(done({})) })
    expect(screen.getByRole('status').textContent).toBe('24일 모두 비트와 똑같아요 2026년 12월 1일부터 12월 24일까지 · 15:40에 맞춰 봄')
    rerender({ can: 'yes', check: makeCheck(done({ range: { from: '2025-12-01', to: LAST }, checkedFrom: '2025-12-01', days: 389 })) })
    expect(screen.getByRole('status').textContent).toContain('2025년 12월 1일부터 2026년 12월 24일까지 · 15:40에 맞춰 봄')
  })

  it('AC-20908.3 고친 날과 앞뒤 값을 보인다', () => {
    draw({ can: 'yes', check: makeCheck(done({ diffs: [{ day: '2026-12-02', missing: false, changes: [{ name: '매출', from: 1_000, to: 2_500 }, { name: '내원', from: null, to: 3 }] }, { day: '2026-12-03', missing: true, changes: [] }] })) })
    expect(screen.getByRole('status').textContent).toContain('24일 가운데 2일이 달라서 비트 값으로 고쳤어요')
    expect(screen.getByText('매출 1,000원 → 2,500원 · 내원 모름 → 3건')).toBeTruthy()
    expect(screen.getByText('저장된 적이 없어 새로 넣었어요')).toBeTruthy()
  })

  it('AC-21109.1 · AC-21109.2 처방이 달라 고친 날은 몇 가지인지, 채운 날은 모름에서 몇 가지가 됐는지 보인다', () => {
    const diffs = [
      { day: '2026-12-02', missing: false, changes: [{ name: '처방', from: null, to: 3, rx: 'differ' as const }] },
      { day: '2026-12-03', missing: false, changes: [{ name: '내원', from: 80, to: 81 }, { name: '처방', from: null, to: 41, rx: 'fill' as const }] },
    ]
    draw({ can: 'yes', check: makeCheck({ kind: 'done', range: { from: '2026-12-01', to: LAST }, checkedFrom: '2026-12-01', at: '19:00', days: 24, diffs, left: 0, unread: [], unsure: [], stop: null }) })
    const rows = within(screen.getByRole('list', { name: '고친 날' })).getAllByRole('listitem').map((one) => one.textContent)
    expect(rows[0]).toContain('처방 3가지')
    expect(rows[1]).toContain('내원 80건 → 81건 · 처방 모름 → 41가지')
  })

  it('AC-20908.4 · AC-20908.6 멈추면 오류 카드나 까닭을 보이고 똑같다고 말하지 않는다', () => {
    const { rerender } = draw({ can: 'yes', check: makeCheck(done({ checkedFrom: '2026-12-10', days: 15, stop: { code: 'E-BRIDGE-DISCONNECTED' } })) })
    expect(screen.getByRole('alert').textContent).toContain('E-BRIDGE-DISCONNECTED')
    expect(screen.getByRole('status').textContent).toContain('12월 10일부터 12월 24일까지 15일만 맞춰 봤어요')
    expect(document.body.textContent).not.toContain('모두 비트와 똑같아요')
    rerender({ can: 'yes', check: makeCheck(done({ checkedFrom: null, days: 0, stop: { stranger: 20 } })) })
    expect(screen.getByText('저장된 숫자와 20일이 달라서 고치지 않았어요. 이 PC의 비트가 이 의원 것인지 먼저 봐 주세요.')).toBeTruthy()
    rerender({ can: 'yes', check: makeCheck(done({ days: 23, unread: ['2026-12-05'] })) })
    expect(document.body.textContent).not.toContain('모두 비트와 똑같아요')
    expect(screen.getByRole('status').textContent).toContain('비트가 답하지 않은 날이 1일 있어요')
  })

  it('AC-20908.4 비트가 숫자를 정하지 못한 날 · 고친 것을 확인하지 못한 날을 따로 말한다', () => {
    const { rerender } = draw({ can: 'yes', check: makeCheck(done({ days: 22, unsure: ['2026-12-02', '2026-12-03'] })) })
    const text = () => screen.getByRole('status').textContent
    expect(text()).toContain('22일은 비트와 똑같아요. 비트에서 숫자를 확인하지 못한 날이 2일 있어 그날은 견주지 않았어요.')
    rerender({ can: 'yes', check: makeCheck(done({ days: 0, unsure: ['2026-12-02'] })) })
    expect(text()).toContain('맞춰 본 날이 아직 없어요. 비트에서 숫자를 확인하지 못한 날이 1일 있어')
    expect(text()).not.toContain('똑같아요')
    rerender({ can: 'yes', check: makeCheck(done({ left: 3, stop: { code: 'E-REVENUE-SAVE-FAILED' } })) })
    expect(text()).toContain('3일은 비트와 다른데 고친 것을 확인하지 못했어요. 다시 눌러 주세요.')
    expect(text()).not.toContain('똑같아요')
  })

  it('AC-20908.4 연결이 끊겨 단추가 사라져도 결과는 남고, 병원 정보를 읽기 전이면 누를 수 없다', () => {
    const check = makeCheck(done({ checkedFrom: '2026-12-10', days: 15, stop: { code: 'E-BRIDGE-DISCONNECTED' } }))
    const { rerender } = draw({ check, can: 'no' })
    expect(screen.queryByRole('button', { name: '비트와 맞춰 보기' })).toBeNull()
    expect(screen.getByText('비트 PC에서 열면 비트와 맞춰 볼 수 있어요')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('E-BRIDGE-DISCONNECTED')
    rerender({ check: makeCheck(), can: 'wait' })
    expect((screen.getByRole('button', { name: '비트와 맞춰 보기' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('병원 정보를 아직 읽지 못해 맞춰 볼 수 없어요.')).toBeTruthy()
  })

  it('AC-20908.1 도는 중에는 몇 번째인지 보인다', () => {
    draw({ can: 'yes', check: makeCheck({ kind: 'running', done: 2, total: 14 }), busy: true })
    expect(screen.getByRole('button', { name: '비트와 맞춰 보는 중 3/14' }).getAttribute('aria-busy')).toBe('true')
  })
})
