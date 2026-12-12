// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { errorInfo } from '@/lib/errors'
import { allPicked, dayOf, nonePicked } from '@/lib/erp/uis.test.data'
import type { ErpUisFile, ErpUisRead, UisErpSettings } from '@/types/erp'
import { runErpUis } from '@/workers/runErpUis'
import { UisRunError } from '@/workers/runUisarang'
import { UisListPanel, type UisListPanelProps } from './UisListPanel'
import { useUisFiles } from './useUisFiles'

// 의사랑 목록 칸(specs/erp-tab REQ-11411, 시안 uis-empty · uis-ready). 읽기(Web Worker)는 시험이 답하는 가짜이고, 파일은 이름뿐인 빈 파일이다

// 131줄 표를 통째로 그려 바쁜 PC에서는 5초를 넘긴다
vi.setConfig({ testTimeout: 60_000 })

vi.mock('@/workers/runErpUis', () => ({ runErpUis: vi.fn() }))

const REGION = '의사랑 엑셀 넣기'
const FOOT = '비어 있는 칸과 직접 입력 줄(담당자 · 지출 · 특이사항 등)은 ERP에 채우지 않아요. 적어 둔 것이 그대로 남아요.'
const DROP = '파일을 여기에 끌어다 놓으세요'
const DROPPING = '놓으면 이 PC 안에서 읽어요'

type Reading = { files: File[]; ok(results: ErpUisFile[]): Promise<void>; fail(error: unknown): Promise<void> }
let readings: Reading[]
beforeEach(() => {
  readings = []
  vi.mocked(runErpUis).mockImplementation(
    (files) =>
      new Promise((resolve, reject) => {
        readings.push({ files, ok: (results) => act(async () => resolve(results)), fail: (error) => act(async () => reject(error)) })
      }),
  )
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 10, 5, 20) })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

type HostProps = Partial<Omit<UisListPanelProps, 'files'>>
const SETTINGS: UisErpSettings = allPicked()

function setup(first: HostProps = {}) {
  const onFill = vi.fn()
  const onOpenSettings = vi.fn()
  function Host(props: HostProps) {
    return <UisListPanel files={useUisFiles()} settings={SETTINGS} firstTime={false} onOpenSettings={onOpenSettings} onFill={onFill} {...props} />
  }
  const view = render(<Host {...first} />)
  return { onFill, onOpenSettings, again: (next: HostProps) => view.rerender(<Host {...next} />) }
}

const region = () => screen.getByRole('region', { name: REGION })
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
const file = (name: string) => new File(['x'], name)
const drop = (names: string[]) => act(async () => void fireEvent.drop(region(), { dataTransfer: { files: names.map(file) } }))
const readsOf = (date: string, over: Parameters<typeof dayOf>[0] = {}): ErpUisRead[] => Object.values(dayOf(over, date).reads)
const asRead = (reads: ErpUisRead[]): ErpUisFile[] => reads.map((read) => ({ status: 'read', read }))
/** 시안 uis-ready: 12/7 ~ 12/9 엑셀 17개(12/9 예약환자통계 아래쪽 표 빠짐) */
const seventeen = () => asRead([...readsOf('2026-12-07'), ...readsOf('2026-12-08'), ...readsOf('2026-12-09', { rsvPatients: null })])
async function load(results = seventeen()) {
  await drop(results.map((_, i) => `엑셀${i}.xls`))
  await readings.at(-1)!.ok(results)
}
const heads = () =>
  within(screen.getByRole('table'))
    .getAllByRole('columnheader')
    .filter((th) => th.closest('thead') !== null)
    .map((th) => th.textContent)
const barText = (text: string) => within(region()).getByText((_, el) => el?.tagName === 'P' && el.textContent === text)

describe('처음 열기', () => {
  it('AC-11411.1: 넣을 엑셀 여섯 개 표 · 저장법 · 놓는 칸 · [파일 고르기] · 개인정보 줄이 보인다', () => {
    setup()
    const box = region()
    expect(within(box).getByRole('heading', { name: REGION })).toBeTruthy()
    expect(within(box).getByText('ERP 마감할 날의 의사랑 통계 엑셀을 여기에 끌어다 놓거나 [파일 고르기]를 눌러요. 여러 날을 한 번에 넣어도 돼요(날마다 한 열).')).toBeTruthy()
    const rows = within(box)
      .getAllByRole('row')
      .map((tr) => [...tr.children].map((cell) => cell.textContent))
    expect(rows).toEqual([
      ['', '의사랑 통계 메뉴 › 보고서', '표', '꼭?', ''],
      ['1', '수입통계 › 일일수입통계', '표 하나', '꼭', ''],
      ['2', '진료통계 › 기간별처방통계', '위쪽 표', '꼭', ''],
      ['3', '인원통계 › 내원일별환자현황', '위쪽 표', '있으면 좋음', ''],
      ['4', '인원통계 › 내원일별환자현황', '아래쪽 표', '꼭', '환자 정보 있음'],
      ['5', '인원통계 › 예약환자통계', '위쪽 표', '있으면 좋음', ''],
      ['6', '인원통계 › 예약환자통계', '아래쪽 표', '꼭', '환자 정보 있음'],
    ])
    expect(
      within(box).getByText(
        "날마다 위 엑셀을 저장해요. 조회일은 하루, 외/입 구분은 '전체'로 두고 [검색]한 뒤 표 오른쪽 위 초록 엑셀 단추로 저장해 주세요. 아래쪽 표는 그날 줄을 누른 뒤 저장해요.",
      ),
    ).toBeTruthy()
    expect(within(box).getByText(DROP)).toBeTruthy()
    expect(button('파일 고르기').disabled).toBe(false)
    expect(within(box).getByText('엑셀은 이 PC 브라우저 안에서만 읽고 서버로 보내지 않아요. 4 · 6번에는 환자 정보가 있으니 다 쓴 뒤 직접 지워 주세요.')).toBeTruthy()
    expect(screen.getByText(FOOT)).toBeTruthy()
    expect(screen.queryByText('처음 한 번 코드를 골라 주세요')).toBeNull()
  })

  it('AC-11411.1: 코드를 저장한 적이 없으면 노란 띠와 [코드 설정 열기]가 보인다', async () => {
    const { onOpenSettings } = setup({ firstTime: true })
    expect(screen.getByText('처음 한 번 코드를 골라 주세요')).toBeTruthy()
    await act(async () => void fireEvent.click(button('코드 설정 열기')))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })

  it('AC-11411.1: 파일을 끌고 오면 놓으면 읽는다고 알리고, 밖으로 나가면 되돌아온다', () => {
    setup()
    fireEvent.dragOver(region())
    expect(screen.getByText(DROPPING)).toBeTruthy()
    fireEvent.dragLeave(region(), { relatedTarget: document.body })
    expect(screen.getByText(DROP)).toBeTruthy()
  })

  it('AC-11411.1: 설정을 아직 못 읽었으면 놓은 파일을 읽지 않는다', async () => {
    setup({ settings: null })
    expect(button('파일 고르기').disabled).toBe(true)
    await drop(['a.xls'])
    expect(readings).toHaveLength(0)
  })
})

describe('엑셀 읽기', () => {
  it('AC-11411.2: [파일 고르기]는 엑셀 여러 개를 고르게 하고, 고른 파일을 이 PC 안에서 읽는다', async () => {
    setup()
    const inputs: HTMLInputElement[] = []
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      inputs.push(this)
    })
    fireEvent.click(button('파일 고르기'))
    click.mockRestore()
    const input = inputs[0]!
    expect([input.type, input.multiple, input.accept]).toEqual(['file', true, '.xls,.xlsx,.csv'])
    Object.defineProperty(input, 'files', { value: [file('a.xls'), file('b.xls')] })
    await act(async () => void input.dispatchEvent(new Event('change')))
    expect(readings[0]!.files.map((f) => f.name)).toEqual(['a.xls', 'b.xls'])
    expect(screen.getByRole('status', { name: '엑셀 읽기' }).textContent).toBe('파일 2개를 이 PC 안에서 읽는 중이에요.')
    expect(button('파일 고르기').disabled).toBe(true)
  })

  it('AC-11411.2: 읽는 동안 놓은 파일은 받지 않는다', async () => {
    setup()
    await drop(['a.xls'])
    await drop(['b.xls'])
    expect(readings).toHaveLength(1)
  })

  it('AC-11411.2: 다 읽으면 몇 개 · 날짜 · 빠진 엑셀 · 단추 둘과 목록이 보인다', async () => {
    const { onFill } = setup()
    await load()
    expect(within(region()).getByRole('heading', { name: '의사랑 엑셀' })).toBeTruthy()
    expect(barText('17개를 읽었어요 · 12/7 (월) ~ 12/9 (수) · 3일 · 12/9 1개 없음')).toBeTruthy()
    expect(within(region()).getByText('12/9 1개 없음').className).toContain('text-warning')
    expect(within(region()).getByRole('button', { name: '엑셀 더 넣기' })).toBeTruthy()
    expect((within(region()).getByRole('button', { name: '엑셀로 받기' }) as HTMLButtonElement).disabled).toBe(false)
    expect(heads()).toEqual(['항목', '12/7 (월)엑셀 6/6', '12/8 (화)엑셀 6/6', '12/9 (수)엑셀 5/6'])
    expect(screen.getByText('목록을 만든 때 2026-12-10 14:20')).toBeTruthy()
    expect(screen.queryByText(DROP)).toBeNull()
    await act(async () => void fireEvent.click(button('ERP에 채우기')))
    expect(onFill.mock.calls[0]![0]).toMatchObject({ source: 'uisarang', days: [{ date: '2026-12-07' }, { date: '2026-12-08' }, { date: '2026-12-09' }] })
  })

  it('AC-11411.2: 빠진 엑셀이 없으면 그 글이 없다', async () => {
    setup()
    await load(asRead(readsOf('2026-12-07')))
    expect(barText('6개를 읽었어요 · 12/7 (월) ~ 12/7 (월) · 1일')).toBeTruthy()
  })

  it('AC-11411.2: [엑셀 더 넣기]는 앞 목록에 더하고, 같은 날 같은 종류는 새것으로 바꾼다', async () => {
    setup()
    await load(asRead(readsOf('2026-12-07', { rsvPatients: null })))
    const fresh = readsOf('2026-12-07', { rsvPatients: { people: 12 } }).filter((read) => read.kind === 'rsvPatients' || read.kind === 'income')
    await load(asRead([...fresh, ...readsOf('2026-12-08')]))
    expect(heads()).toEqual(['항목', '12/7 (월)엑셀 6/6', '12/8 (화)엑셀 6/6'])
    expect(barText('12개를 읽었어요 · 12/7 (월) ~ 12/8 (화) · 2일')).toBeTruthy()
    const row = screen
      .getAllByRole('rowheader')
      .find((th) => th.textContent === '실예약환자수')!
      .closest('tr')!
    expect(
      within(row)
        .getAllByRole('button')
        .map((el) => el.textContent),
    ).toEqual(['12', '41'])
  })

  it('AC-11410.6: 의사랑은 코드 설정이 바뀌면 읽어 둔 숫자에 바로 다시 입힌다(낡지 않음)', async () => {
    const { again } = setup({ settings: nonePicked() })
    await load(asRead(readsOf('2026-12-07')))
    const manual = () =>
      screen
        .getAllByRole('rowheader')
        .find((th) => th.textContent?.startsWith('도수치료'))!
        .closest('tr')!
    expect(within(manual()).queryByRole('button')).toBeNull()
    again({ settings: SETTINGS })
    expect(within(manual()).getByRole('button').textContent).toBe('15')
    expect(screen.queryByText('코드 설정이 바뀌었어요. 목록을 다시 만들어 주세요.')).toBeNull()
    expect(readings).toHaveLength(1)
  })
})

describe('받지 않은 파일', () => {
  const REFUSED: ErpUisFile = { status: 'refused', code: 'E-UIS-KIND', kind: null, span: null }

  it('AC-11411.2: 받지 않은 파일은 이름과 까닭 · 번호를 줄로 보이고, 읽은 것은 목록으로 쓴다', async () => {
    setup()
    const reads = asRead(readsOf('2026-12-07'))
    await drop(['직원명단.xls', ...reads.map((_, i) => `엑셀${i}.xls`)])
    await readings[0]!.ok([REFUSED, ...reads])
    const rows = within(screen.getByRole('list', { name: '받지 않은 파일' })).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    const { what, fix } = errorInfo('E-UIS-KIND')
    for (const text of ['직원명단.xls', '받지 않음', what, fix, '오류 번호 E-UIS-KIND']) expect(within(rows[0]!).getByText(text), text).toBeTruthy()
    expect(heads()).toHaveLength(2)
    // 읽은 파일의 이름은 화면에 남기지 않는다
    expect(document.body.textContent).not.toContain('엑셀0.xls')
  })

  it('AC-11411.2: 하나도 못 읽으면 처음 화면에 그 줄이 보인다', async () => {
    setup()
    await drop(['직원명단.xls'])
    await readings[0]!.ok([REFUSED])
    expect(screen.getByText('직원명단.xls')).toBeTruthy()
    expect(screen.getByText(DROP)).toBeTruthy()
    expect(screen.queryByText(/^목록을 만든 때/)).toBeNull()
  })

  it('AC-11411.2: 같은 엑셀이 한 번 더 들어오면 건너뛰었다고 알린다', async () => {
    setup()
    await drop(['하나.xls', '하나(1).xls'])
    const income = readsOf('2026-12-07').find((read) => read.kind === 'income')!
    await readings[0]!.ok([{ status: 'read', read: income }, { status: 'same', kind: 'income', date: '2026-12-07' }])
    const [row] = within(screen.getByRole('list', { name: '받지 않은 파일' })).getAllByRole('listitem')
    for (const text of ['하나(1).xls', '건너뜀', '같은 엑셀이 한 번 더 들어와 하나만 썼어요.']) expect(within(row!).getByText(text), text).toBeTruthy()
  })

  it('AC-11411.2: 다음에 새로 넣으면 앞의 받지 않은 줄(파일 이름)은 지운다', async () => {
    setup()
    await drop(['직원명단.xls'])
    await readings[0]!.ok([REFUSED])
    await drop(['새것.xls'])
    expect(document.body.textContent).not.toContain('직원명단.xls')
  })

  it('AC-11411.2: 읽기가 통째로 실패하면 번호에 맞는 글을 보이고 앞 목록은 그대로다', async () => {
    setup()
    await load(asRead(readsOf('2026-12-07')))
    await drop(['a.xls'])
    await readings[1]!.fail(new UisRunError('E-UIS-TOO-MANY'))
    const { what } = errorInfo('E-UIS-TOO-MANY')
    expect(within(screen.getByRole('alert')).getByText(what)).toBeTruthy()
    expect(heads()).toEqual(['항목', '12/7 (월)엑셀 6/6'])
    expect(button('엑셀 더 넣기').disabled).toBe(false)
  })

  it('AC-11411.2: 화면을 떠난 뒤 다 읽은 것은 버린다', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    setup()
    await drop(['a.xls'])
    cleanup()
    await readings[0]!.ok(asRead(readsOf('2026-12-07').slice(0, 1)))
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })
})
