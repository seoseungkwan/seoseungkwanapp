// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'
import { errorInfo } from '@/lib/errors'
import { bitAll, sampleDay, zeroDay } from '@/lib/erp/erp.test.data'
import type { ClosingDay, ClosingDayArgs } from '@/types/closing'
import type { BitErpSettings, HelperGate } from '@/types/erp'
import { BitListPanel, type BitListPanelProps } from './BitListPanel'
import { useBitList, type ClosingCall } from './useBitList'

// 비트 목록 칸(specs/erp-tab REQ-11410, 시안 bit-empty · bit-loading · bit-ready · bit-no-helper · error). 훅과 함께 그려 흐름까지 본다.
// 통로는 시험이 답하는 가짜이고 숫자는 지어낸 값뿐이다

// 131줄 표를 통째로 그려 바쁜 PC에서는 5초를 넘긴다
vi.setConfig({ testTimeout: 60_000 })

const TODAY = '2026-12-10'
const MAKE = '목록 만들기'
const REMAKE = '목록 다시 만들기'
const HELP = '오늘 뒤 날짜는 고를 수 없어요 · 하루에 2초쯤 걸려요(한 달이면 1분쯤)'
const FOOT = '비어 있는 칸과 직접 입력 줄(담당자 · 지출 · 특이사항 등)은 ERP에 채우지 않아요. 적어 둔 것이 그대로 남아요.'
const GUIDE = '기간을 고르고 [목록 만들기]를 눌러 주세요.'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 10, 5, 20) })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

type Waiting = { args: ClosingDayArgs; ok(day?: ClosingDay): Promise<void>; fail(code: string): Promise<void> }
type HostProps = Partial<Omit<BitListPanelProps, 'bit'>> & { settings?: BitErpSettings | null }
const SETTINGS = bitAll()

function setup(first: HostProps = {}) {
  const calls: Waiting[] = []
  const call: ClosingCall = (_cmd, args) =>
    new Promise<ClosingDay>((resolve, reject) => {
      calls.push({ args, ok: (day = sampleDay(args.date)) => act(async () => resolve(day)), fail: (code) => act(async () => reject(new BridgeError(code))) })
    })
  const onRecheck = vi.fn()
  const onOpenSettings = vi.fn()
  const onFill = vi.fn()
  function Host({ settings = SETTINGS, gate = 'ready', ...rest }: HostProps) {
    const bit = useBitList({ call, ready: gate === 'ready', settings })
    return <BitListPanel bit={bit} gate={gate} gateCode={null} firstTime={false} onRecheck={onRecheck} onOpenSettings={onOpenSettings} onFill={onFill} {...rest} />
  }
  const view = render(<Host {...first} />)
  return { calls, onRecheck, onOpenSettings, onFill, again: (next: HostProps) => view.rerender(<Host {...next} />) }
}

const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
const from = () => screen.getByLabelText('시작일') as HTMLInputElement
const to = () => screen.getByLabelText('끝일') as HTMLInputElement
const press = (el: HTMLElement) => act(async () => void fireEvent.click(el))
const pick = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } })
async function make(a: string, b: string) {
  pick(from(), a)
  pick(to(), b)
  await press(screen.getByRole('button', { name: /^목록 (다시 )?만들기$/ }))
}
const paragraph = (text: string) => screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === text)
const heads = () =>
  within(screen.getByRole('table'))
    .getAllByRole('columnheader')
    .filter((th) => th.closest('thead') !== null)
    .map((th) => th.textContent)

describe('처음 열기', () => {
  it('AC-11410.1: 오늘이 든 기간 칸 · 빠른 단추 셋 · [목록 만들기] · 막힌 [엑셀로 받기] · 파란 안내가 보인다', () => {
    const { calls } = setup()
    expect([from().value, to().value]).toEqual([TODAY, TODAY])
    expect([from().max, to().max]).toEqual([TODAY, TODAY])
    for (const name of ['어제', '이번 달', '지난달', MAKE]) expect(button(name).disabled, name).toBe(false)
    expect(button('엑셀로 받기').disabled).toBe(true)
    expect(screen.getByText(HELP)).toBeTruthy()
    expect(screen.getByText(GUIDE)).toBeTruthy()
    expect(screen.getByText('이 PC의 도우미가 날마다 비트 숫자를 세어 ERP 화면 차례대로 표를 만들어요. 줄은 ERP 칸, 열은 날짜예요.')).toBeTruthy()
    expect(screen.getByText('목록이 나오면 [ERP에 채우기]로 한 번에 넣거나, 숫자 칸을 눌러 복사해요.')).toBeTruthy()
    expect(screen.getByText(FOOT)).toBeTruthy()
    expect(screen.queryByText('처음 한 번 코드를 골라 주세요')).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('AC-11410.1: 코드를 저장한 적이 없으면 노란 띠와 [코드 설정 열기]가 보인다', async () => {
    const { onOpenSettings } = setup({ firstTime: true })
    expect(screen.getByText('처음 한 번 코드를 골라 주세요')).toBeTruthy()
    expect(screen.getByText('처방 코드는 병원마다 달라서 처음에는 비어 있어요. 고르지 않으면 치료별 줄이 비어 나와요.')).toBeTruthy()
    await press(button('코드 설정 열기'))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })

  it('AC-11410.1: 빠른 단추는 두 칸을 한 번에 바꾼다', async () => {
    setup()
    const range = () => [from().value, to().value]
    await press(button('어제'))
    expect(range()).toEqual(['2026-12-09', '2026-12-09'])
    await press(button('이번 달'))
    expect(range()).toEqual(['2026-12-01', '2026-12-10'])
    await press(button('지난달'))
    expect(range()).toEqual(['2026-11-01', '2026-11-30'])
  })
})

describe('막는 기간', () => {
  it('AC-11410.2: 뒤바뀐 날짜 · 오늘 뒤 · 빈 날짜면 [목록 만들기]가 막히고 까닭이 보인다', async () => {
    const { calls } = setup()
    for (const [a, b, why] of [
      ['2026-12-05', '2026-12-04', '시작일이 끝일보다 뒤예요.'],
      ['2026-12-05', '2026-12-11', '오늘 뒤 날짜는 고를 수 없어요.'],
      ['', '2026-12-04', '시작일과 끝일을 골라 주세요.'],
    ] as const) {
      pick(from(), a)
      pick(to(), b)
      expect(screen.getByText(why), why).toBeTruthy()
      expect(button(MAKE).disabled, why).toBe(true)
      await press(button(MAKE))
    }
    expect(calls).toHaveLength(0)
    pick(from(), '2026-12-04')
    expect(button(MAKE).disabled).toBe(false)
    expect(screen.getByText(HELP)).toBeTruthy()
  })
})

describe('세는 중', () => {
  it('AC-11410.3: {k}/{n}일 · 막대 · 세는 날과 남은 시간 · [그만두기]가 보이고 기간 칸이 막힌다', async () => {
    const { calls } = setup()
    await make('2026-11-01', '2026-11-30')
    expect(screen.getByText('비트에서 읽는 중이에요')).toBeTruthy()
    expect(screen.getByText('0/30일')).toBeTruthy()
    expect(screen.getByText('11/1 (일) 세는 중 · 남은 시간 약 1분 0초')).toBeTruthy()
    for (let i = 0; i < 12; i++) await calls[i]!.ok()
    expect(screen.getByText('12/30일')).toBeTruthy()
    expect(screen.getByText('11/13 (금) 세는 중 · 남은 시간 약 36초')).toBeTruthy()
    const bar = screen.getByRole('progressbar', { name: '비트에서 읽는 중이에요' })
    expect([bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuemax')]).toEqual(['12', '30'])

    expect([from().disabled, to().disabled]).toEqual([true, true])
    for (const name of ['어제', '이번 달', '지난달', MAKE, '엑셀로 받기']) expect(button(name).disabled, name).toBe(true)
    expect(screen.queryByText(GUIDE)).toBeNull()
    expect(screen.queryByText(FOOT)).toBeNull()
  })

  it('AC-11410.3: [그만두기]면 처음 상태로 돌아가고 고른 기간은 그대로다', async () => {
    const { calls } = setup()
    await make('2026-11-01', '2026-11-03')
    await press(button('그만두기'))
    expect(screen.getByText(GUIDE)).toBeTruthy()
    expect([from().value, to().value]).toEqual(['2026-11-01', '2026-11-03'])
    expect(button(MAKE).disabled).toBe(false)
    await calls[0]!.ok()
    expect(screen.queryByRole('table')).toBeNull()
  })
})

describe('목록', () => {
  it('AC-11410.3: 다 세면 목록이 나오고 단추가 [목록 다시 만들기]로 바뀌며 엑셀을 받을 수 있다', async () => {
    const { calls, onFill } = setup()
    await make('2026-11-07', '2026-11-08')
    await calls[0]!.ok()
    await calls[1]!.ok(zeroDay('2026-11-08'))
    expect(heads()).toEqual(['항목', '11/7 (토)', '11/8 (일)진료 0건'])
    expect(button(REMAKE).disabled).toBe(false)
    expect(button('엑셀로 받기').disabled).toBe(false)
    expect(screen.getByText('목록을 만든 때 2026-12-10 14:20')).toBeTruthy()
    await press(button('ERP에 채우기'))
    expect(onFill).toHaveBeenCalledTimes(1)
    expect(onFill.mock.calls[0]![0]).toMatchObject({ source: 'bit', days: [{ date: '2026-11-07', zero: false }, { date: '2026-11-08', zero: true }] })
  })

  it('AC-11410.6: 기간만 바꾸면 떠 있는 목록은 그대로다(그 목록의 기간은 요약에 있다)', async () => {
    const { calls } = setup()
    await make('2026-11-07', '2026-11-07')
    await calls[0]!.ok()
    pick(from(), '2026-11-01')
    expect(paragraph('2026-11-07 ~ 2026-11-07 · 1일 · 날마다 131칸')).toBeTruthy()
    expect(button('ERP에 채우기').disabled).toBe(false)
  })

  it('AC-11410.6: 코드 설정이 바뀌면 다시 만들라는 글이 보이고 옛 목록으로는 채울 수 없으며, 다시 만들면 풀린다', async () => {
    const { calls, again } = setup()
    const STALE = '코드 설정이 바뀌었어요. 목록을 다시 만들어 주세요.'
    const next = bitAll({ picks: {} })
    await make('2026-11-07', '2026-11-07')
    await calls[0]!.ok()
    again({ settings: next })
    expect(screen.getByText(STALE)).toBeTruthy()
    expect(button('ERP에 채우기').disabled).toBe(true)
    await press(button(REMAKE))
    await calls[1]!.ok()
    expect(calls[1]!.args.groups).toEqual([])
    expect(screen.queryByText(STALE)).toBeNull()
    expect(button('ERP에 채우기').disabled).toBe(false)
  })
})

describe('도우미 관문', () => {
  const closed = (): void => {
    expect(button(MAKE).disabled).toBe(true)
    expect(screen.queryByText(GUIDE)).toBeNull()
    expect(screen.queryByText(FOOT)).toBeNull()
  }
  const setupLink = () => screen.getByRole('link', { name: '비트 PC 연결' })

  it('AC-11410.4: 도우미가 없으면 시안 안내와 [비트 PC 연결]이고 [목록 만들기]가 막히며 명령을 부르지 않는다', async () => {
    const { calls } = setup({ gate: 'missing' })
    closed()
    expect(screen.getByText('비트 PC 연결을 마치면 숫자를 세어 와요')).toBeTruthy()
    expect(screen.getByText('ERP 마감 목록은 도우미가 깔린 비트 PC에서 만들 수 있어요. 코드 설정은 어느 PC에서나 할 수 있어요.')).toBeTruthy()
    expect(setupLink().getAttribute('href')).toBe('/claim/setup')
    await press(button(MAKE))
    expect(calls).toHaveLength(0)
  })

  it('AC-11410.4: 낮은 판이면 업데이트하라는 시안 안내와 [비트 PC 연결]이다', () => {
    setup({ gate: 'old' })
    closed()
    expect(screen.getByText('도우미를 업데이트하면 보여요')).toBeTruthy()
    expect(screen.getByText('새 도우미가 비트에서 ERP 마감 숫자를 세어 와요. 비트 PC 연결 화면에서 업데이트할 수 있어요.')).toBeTruthy()
    expect(setupLink().getAttribute('href')).toBe('/claim/setup')
  })

  it.each([
    ['wait', '도우미를 찾는 중이에요.', false],
    ['ask', '크롬이 물으면 [허용]을 눌러 주세요.', false],
    ['blocked', '크롬이 이 PC 도우미와 잇는 것을 막고 있어요. 주소 칸 왼쪽 단추에서 허용으로 바꿔 주세요.', true],
    ['busy', '다른 창이 도우미를 쓰는 중이에요. 그 창을 닫고 [다시 확인]을 눌러 주세요.', true],
  ] as [HelperGate, string, boolean][])('AC-11410.4: %s면 표의 글이 보이고 막힌다', async (gate, text, recheck) => {
    const { onRecheck } = setup({ gate })
    closed()
    expect(screen.getByText(text)).toBeTruthy()
    const again = screen.queryByRole('button', { name: '다시 확인' })
    expect(again !== null).toBe(recheck)
    if (again === null) return
    await press(again)
    expect(onRecheck).toHaveBeenCalledTimes(1)
  })

  it('AC-11410.4: 인사가 오류로 끝나면 그 번호의 글 · 번호와 [다시 확인]이다', async () => {
    const { onRecheck } = setup({ gate: 'error', gateCode: 'E-BIT-NOT-FOUND' })
    closed()
    const { what, fix } = errorInfo('E-BIT-NOT-FOUND')
    const card = screen.getByRole('alert')
    for (const text of [what, fix, '오류 번호 E-BIT-NOT-FOUND']) expect(within(card).getByText(text)).toBeTruthy()
    await press(within(card).getByRole('button', { name: '다시 확인' }))
    expect(onRecheck).toHaveBeenCalledTimes(1)
  })

  it('AC-11410.4: 설정을 아직 못 읽었으면 [목록 만들기]가 막힌다', () => {
    setup({ settings: null })
    expect(button(MAKE).disabled).toBe(true)
  })

  it('AC-11410.4: 목록을 만든 뒤 연결이 끊겨도 목록 · 엑셀은 남고 다시 만들기만 막힌다', async () => {
    const { calls, again } = setup()
    await make('2026-11-07', '2026-11-07')
    await calls[0]!.ok()
    again({ gate: 'missing' })
    expect(screen.getByRole('table')).toBeTruthy()
    expect(button('엑셀로 받기').disabled).toBe(false)
    expect(button(REMAKE).disabled).toBe(true)
    expect(setupLink()).toBeTruthy()
  })
})

describe('멈춤', () => {
  const lines = () => [...screen.getByRole('alert').querySelectorAll('p')].map((p) => p.textContent)

  it('AC-11410.5: 첫 날에 멈추면 무엇이 · 어떻게 · 멈춘 날 · 번호와 [다시 만들기]가 보이고 목록은 없다', async () => {
    const { calls } = setup()
    await make('2026-11-14', '2026-11-15')
    await calls[0]!.fail('E-BIT-READ-FAILED')
    const { what, fix } = errorInfo('E-BIT-READ-FAILED')
    expect(lines()).toEqual([what, fix, '11/14 (토)를 세다 멈췄어요. 목록은 만들지 않았어요.', '오류 번호 E-BIT-READ-FAILED'])
    expect(screen.queryByRole('table')).toBeNull()
    expect(button('엑셀로 받기').disabled).toBe(true)
    expect(screen.getByText(FOOT)).toBeTruthy()

    await press(button('다시 만들기'))
    expect(calls[1]!.args.date).toBe('2026-11-14')
  })

  it('AC-11410.5: 앞에서 센 날이 있으면 그날들 목록이 아래에 보이고 [다시 만들기]는 멈춘 날부터 이어 센다', async () => {
    const { calls } = setup()
    await make('2026-11-13', '2026-11-15')
    await calls[0]!.ok()
    await calls[1]!.fail('E-BIT-READ-FAILED')
    expect(screen.getByText('11/14 (토)를 세다 멈췄어요. 앞에서 센 1일은 아래 목록에 있어요.')).toBeTruthy()
    expect(screen.getByRole('alert').compareDocumentPosition(screen.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(heads()).toEqual(['항목', '11/13 (금)'])

    await press(button('다시 만들기'))
    expect(screen.getByText('1/3일')).toBeTruthy()
    await calls[2]!.ok()
    await calls[3]!.ok()
    expect(calls.map((c) => c.args.date)).toEqual(['2026-11-13', '2026-11-14', '2026-11-14', '2026-11-15'])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(heads()).toEqual(['항목', '11/13 (금)', '11/14 (토)', '11/15 (일)'])
  })

  it('AC-11410.5: 문구가 없는 번호면 멈춘 날과 번호만 보인다', async () => {
    const { calls } = setup()
    await make('2026-11-14', '2026-11-14')
    await calls[0]!.fail('E-NEW-THING')
    expect(lines()).toEqual(['11/14 (토)를 세다 멈췄어요. 목록은 만들지 않았어요.', '오류 번호 E-NEW-THING'])
  })

  it('AC-11410.4: 도우미가 모르는 명령이면 오류 대신 업데이트하라는 글이다', async () => {
    const { calls } = setup()
    await make('2026-11-14', '2026-11-14')
    await calls[0]!.fail('E-HELPER-UNKNOWN-COMMAND')
    expect(screen.getByText('도우미를 업데이트하면 보여요')).toBeTruthy()
    expect(screen.getByRole('link', { name: '비트 PC 연결' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-11410.5: 세다가 연결이 끊기면 [다시 확인]으로 잇고, 이어지면 멈춘 날부터 [다시 만들기]다', async () => {
    const { calls, again, onRecheck } = setup()
    await make('2026-11-13', '2026-11-14')
    await calls[0]!.ok()
    await calls[1]!.fail('E-BRIDGE-DISCONNECTED')
    again({ gate: 'missing' })
    expect(screen.queryByRole('button', { name: '다시 만들기' })).toBeNull()
    await press(button('다시 확인'))
    expect(onRecheck).toHaveBeenCalledTimes(1)
    again({ gate: 'ready' })
    await press(button('다시 만들기'))
    expect(calls[2]!.args.date).toBe('2026-11-14')
  })
})
