// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UseBridge } from '@/components/claim/useBridge'
import { DemoContext } from '@/components/demo/useDemo'
import { OFF_LINK, UisDoorContext, type UisLink } from '@/components/uispull/UisDoorContext'
import { BridgeError } from '@/lib/bridge/protocol'
import { ERP_HELPER } from '@/lib/bridge/versions'
import { bitAll, sampleDay } from '@/lib/erp/erp.test.data'
import { readFillJob } from '@/lib/erp/fillJob'
import { allPicked, dayOf } from '@/lib/erp/uis.test.data'
import { errorInfo } from '@/lib/errors'
import { ErpStorageError } from '@/lib/storage/erpSettings'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import type { ClosingDayArgs } from '@/types/closing'
import type { EmrKind } from '@/types/clinicProfile'
import { ErpScreen } from './ErpScreen'

// ERP 마감 탭 묶음(specs/erp-tab REQ-11420 · AC-11410.4 · AC-11410.6 · AC-11411.3 · AC-11413.4, design.md 7절).
// 부품 하나하나는 저마다의 시험이 본다. 여기서는 병원 프로그램 갈래 · 도우미를 언제 여나 · 안 메뉴를 오가도 남는 것 · 설정 읽기 실패만 본다. 숫자 · 이름은 지어낸 값

// 131줄 표를 통째로 그려 바쁜 PC에서는 5초를 넘긴다
vi.setConfig({ testTimeout: 60_000 })

const mocks = vi.hoisted(() => ({
  useBridge: vi.fn(),
  useClinicProfile: vi.fn(),
  load: vi.fn(),
  saveBit: vi.fn(),
  saveUis: vi.fn(),
  runErpUis: vi.fn(),
  client: { from: () => {} },
}))
vi.mock('@/components/claim/useBridge', () => ({ useBridge: mocks.useBridge }))
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: mocks.useClinicProfile }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => mocks.client }))
vi.mock('@/lib/storage/erpSettings', async (original) => ({
  ...(await original<typeof import('@/lib/storage/erpSettings')>()),
  loadErpSettings: mocks.load,
  saveBitErpSettings: mocks.saveBit,
  saveUisErpSettings: mocks.saveUis,
}))
vi.mock('@/workers/runErpUis', () => ({ runErpUis: mocks.runErpUis }))
vi.mock('./phone/PhoneErp', () => ({
  PhoneErp: ({ emr = 'bit' }: { emr?: EmrKind }) => <p data-emr={emr}>폰 ERP 화면</p>,
}))

const HOSPITAL = '샘플정형외과의원'
const reload = vi.fn()
const retry = vi.fn()
const call = vi.fn()
let bridge: Partial<UseBridge>

const clinic = (emr: EmrKind, over: object = {}) =>
  mocks.useClinicProfile.mockReturnValue({ state: 'ready', profile: { ...defaultProfile(), emr }, saved: true, name: HOSPITAL, signupName: HOSPITAL, signupPhone: null, logoDataUrl: null, reload, ...over })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 10, 5, 20) })
  bridge = { state: 'ready', hello: { state: 'ready', helperVersion: ERP_HELPER, helperUpdateAvailable: false }, helloError: null }
  mocks.useBridge.mockImplementation(() => ({ ...bridge, call, retry }))
  mocks.load.mockResolvedValue({ bit: bitAll(), uis: allPicked() })
  mocks.saveBit.mockResolvedValue(undefined)
  mocks.saveUis.mockResolvedValue(undefined)
  call.mockImplementation((cmd: string, args: ClosingDayArgs) => {
    if (cmd === 'closing.day') return Promise.resolve(sampleDay(args.date))
    if (cmd === 'closing.codes') return Promise.resolve({ codes: [{ code: 'CA999', name: '가짜 처방', visits: 12 }], kinds: [] })
    if (cmd === 'erp.open') return Promise.resolve({ v: 1, opened: true, browser: 'chrome' })
    return Promise.reject(new BridgeError('E-HELPER-UNKNOWN-COMMAND'))
  })
  clinic('bit')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
  delete (globalThis as { chrome?: unknown }).chrome
  Reflect.deleteProperty(navigator, 'maxTouchPoints')
  Reflect.deleteProperty(navigator, 'platform')
})

const open = async () => {
  render(<ErpScreen />)
  await act(async () => {})
}
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const press = (el: HTMLElement) => act(async () => void fireEvent.click(el))
const nav = () => screen.getByRole('navigation', { name: 'ERP 마감 안 메뉴' })
const go = (name: '입력 목록' | '코드 설정' | '엑셀 직접 넣기') => press(within(nav()).getByRole('button', { name }))
const currentOf = () =>
  within(nav())
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-current') === 'page')
    .map((b) => b.textContent)
const commands = () => call.mock.calls.map(([cmd]) => cmd as string)
const makeToday = async () => {
  await press(button('목록 만들기'))
  await screen.findByRole('table')
}
/** 비트 설정에서 씨암 · SONO 고르기를 바꾼다(바뀜 하나) */
const changeOverlap = () => press(screen.getByRole('radio', { name: /씨암에만/ }))

describe('AC-11420.1: 머리 · 안 메뉴 · 병원 프로그램', () => {
  it('AC-11420.1: 제목 ERP 마감 · 설명 · 안 메뉴 둘이 있고 [입력 목록]이 켜져 있다. 넓은 화면을 쓴다', async () => {
    await open()
    expect(screen.getByRole('heading', { level: 1, name: 'ERP 마감' })).toBeTruthy()
    expect(screen.getByText('ERP 마감일지에 넣을 숫자를 날짜별 표로 만들어요. 한 번에 ERP에 채우거나, 숫자 칸을 눌러 복사해요.')).toBeTruthy()
    expect(within(nav()).getAllByRole('button').map((b) => b.textContent)).toEqual(['입력 목록', '코드 설정'])
    expect(currentOf()).toEqual(['입력 목록'])
    expect(document.querySelector('[data-wide-page]')).not.toBeNull()
  })

  it('AC-11420.1: 비트 의원은 기간 칸이 나오고, 도우미를 늘 바로 잇기로 연다(확장이 없는 크롬이면 허용을 묻지 않는다)', async () => {
    await open()
    expect(screen.getByLabelText('시작일')).toBeTruthy()
    expect(screen.getByText('숫자는 이 PC의 도우미가 비트에서 세요. 환자 이름 · 차트번호는 이 PC 밖으로 나가지 않아요.')).toBeTruthy()
    expect(mocks.useBridge).toHaveBeenCalledWith({ route: 'direct', allowPrompt: false })
  })

  it('AC-11410.4: 청구 확장이 깔린 크롬(비트 PC)이면 이 탭이 크롬 허용을 물을 수 있다', async () => {
    ;(globalThis as { chrome?: unknown }).chrome = { runtime: {} }
    await open()
    expect(mocks.useBridge).toHaveBeenCalledWith({ route: 'direct', allowPrompt: true })
  })

  it('AC-18114.1: 의사랑 의원은 [마감하기] · [코드 설정] · [엑셀 직접 넣기]가 있고 [마감하기]로 열린다. 비트 도우미는 찾지 않는다', async () => {
    clinic('uisarang')
    await open()
    expect(within(nav()).getAllByRole('button').map((el) => el.textContent)).toEqual(['마감하기', '코드 설정', '엑셀 직접 넣기'])
    expect(currentOf()).toEqual(['마감하기'])
    expect(button('ERP에 채우기')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '의사랑 엑셀 넣기' })).toBeNull()
    expect(mocks.useBridge).not.toHaveBeenCalled()
  })

  it('AC-18114.1: 비트 의원 안 메뉴는 그대로 둘이다', async () => {
    await open()
    expect(within(nav()).getAllByRole('button').map((el) => el.textContent)).toEqual(['입력 목록', '코드 설정'])
  })

  it('AC-18114.5: 의사랑 도우미가 이어져 있으면 [코드 설정]은 도우미의 코드다', async () => {
    clinic('uisarang')
    const helper = { ...allPicked(), counts: { manual: ['HELPER1'] }, excludes: { manual: [{ code: 'HELPER1', with: ['PT1'], all: false }] } }
    const door = { call: vi.fn((cmd: string) => Promise.resolve(cmd === 'uis.erp.codes' ? { codes: helper } : {})), saveCodes: vi.fn() }
    render(
      <UisDoorContext.Provider value={{ ...OFF_LINK, state: 'ready', door: door as unknown as UisLink['door'] }}>
        <ErpScreen />
      </UisDoorContext.Provider>,
    )
    await act(async () => {})
    await go('코드 설정')
    expect(screen.getAllByText('HELPER1').length).toBeGreaterThan(0)
    expect(screen.queryByText(/엑셀 직접 넣기\]에만 쓰여요/)).toBeNull()
  })

  it('AC-18114.5: 도우미가 없는 PC의 [코드 설정]은 어디에 쓰이는지 한 줄로 알린다', async () => {
    clinic('uisarang')
    await open()
    await go('코드 설정')
    expect(screen.getByText(/이 PC에는 의사랑 도우미가 없어서, 여기서 바꾼 코드는 \[엑셀 직접 넣기\]에만 쓰여요/)).toBeTruthy()
  })

  it('AC-11420.1: 의사랑 의원 [엑셀 직접 넣기]는 엑셀 놓는 칸이 나오고 비트 도우미를 찾지 않는다', async () => {
    clinic('uisarang')
    await open()
    await go('엑셀 직접 넣기')
    expect(screen.getByRole('region', { name: '의사랑 엑셀 넣기' })).toBeTruthy()
    expect(screen.getByText('넣은 의사랑 통계 엑셀을 이 PC 브라우저 안에서 읽어요. 엑셀은 서버로 보내지 않아요.')).toBeTruthy()
    expect(screen.queryByLabelText('시작일')).toBeNull()
    expect(mocks.useBridge).not.toHaveBeenCalled()
  })

  it.each(['egis', 'other'] as const)('AC-11411.3: 프로그램이 %s면 비트와 의사랑만 된다는 안내만 보인다', async (emr) => {
    clinic(emr)
    await open()
    expect(screen.getByText('지금은 비트와 의사랑만 돼요')).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'ERP 마감 안 메뉴' })).toBeNull()
    expect(screen.queryByRole('button', { name: '목록 만들기' })).toBeNull()
    expect(mocks.useBridge).not.toHaveBeenCalled()
    expect(mocks.load).not.toHaveBeenCalled()
  })

  it('AC-11420.1: 병원 프로그램을 아직 모르면 화면도 도우미도 열지 않고, 못 읽으면 오류 카드와 [다시 불러오기]다', async () => {
    clinic('bit', { state: 'loading' })
    const view = render(<ErpScreen />)
    expect(screen.getByRole('status').textContent).toContain('불러오는 중이에요')
    expect(mocks.useBridge).not.toHaveBeenCalled()
    clinic('bit', { state: 'failed', name: '' })
    view.rerender(<ErpScreen />)
    expect(screen.getByRole('alert').textContent).toContain('E-CLINIC-READ-FAILED')
    expect(mocks.useBridge).not.toHaveBeenCalled()
    await press(button('다시 불러오기'))
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('AC-19401.1 · AC-20003.1: 병원 프로그램과 기기로 폰 화면을 고른다', () => {
  /** 윈도우가 아닌 터치 기기 = 폰 · 태블릿. 터치 되는 윈도우 노트북은 컴퓨터다 */
  const device = (points: number, platform: string) => {
    Object.defineProperty(navigator, 'maxTouchPoints', { value: points, configurable: true })
    Object.defineProperty(navigator, 'platform', { value: platform, configurable: true })
  }
  const phone = () => screen.queryByText('폰 ERP 화면') !== null

  it('AC-19401.1: 비트 병원을 폰에서 열면 폰 화면이고, 이 기기에서 도우미를 찾지 않는다', async () => {
    device(5, 'Linux armv8l')
    await open()
    expect(phone()).toBe(true)
    expect(screen.getByText('폰 ERP 화면').dataset.emr).toBe('bit')
    expect(mocks.useBridge).not.toHaveBeenCalled()
    expect(mocks.load).not.toHaveBeenCalled()
  })

  it.each([['컴퓨터', 0, 'Win32'], ['터치 되는 윈도우 노트북', 10, 'Win32'], ['맥', 0, 'MacIntel']] as const)('AC-19401.1: %s는 지금 화면 그대로다', async (_, points, platform) => {
    device(points, platform)
    await open()
    expect(phone()).toBe(false)
    expect(currentOf()).toEqual(['입력 목록'])
  })

  it.each([['폰', 5, 'Linux armv8l'], ['아이패드', 5, 'MacIntel']] as const)('AC-20003.1: 의사랑 %s에서는 병원 종류를 폰 화면에 넘기고 PC 설정과 도우미를 찾지 않는다', async (_, points, platform) => {
    device(points, platform)
    clinic('uisarang')
    await open()
    expect(phone()).toBe(true)
    expect(screen.getByText('폰 ERP 화면').dataset.emr).toBe('uisarang')
    expect(screen.queryByRole('navigation', { name: 'ERP 마감 안 메뉴' })).toBeNull()
    expect(mocks.useBridge).not.toHaveBeenCalled()
    expect(mocks.load).not.toHaveBeenCalled()
  })

  it.each([['컴퓨터', 0, 'Win32'], ['터치 되는 윈도우 노트북', 10, 'Win32'], ['맥', 0, 'MacIntel']] as const)('AC-20003.1: 의사랑 %s에서는 마감하기가 먼저 열린다', async (_, points, platform) => {
    device(points, platform)
    clinic('uisarang')
    await open()
    expect(phone()).toBe(false)
    expect(currentOf()).toEqual(['마감하기'])
    expect(within(nav()).getAllByRole('button').map((el) => el.textContent)).toEqual(['마감하기', '코드 설정', '엑셀 직접 넣기'])
  })

  it('AC-20003.1: 의사랑 체험판은 폰이어도 마감하기로 열린다', async () => {
    device(5, 'Linux armv8l')
    clinic('uisarang')
    render(<DemoContext.Provider value={true}><ErpScreen /></DemoContext.Provider>)
    await act(async () => {})
    expect(phone()).toBe(false)
    expect(currentOf()).toEqual(['마감하기'])
  })

  it('AC-19401.1: 폰이어도 그 밖의 병원과 비트 체험판은 지금 화면 그대로다', async () => {
    device(5, 'Linux armv8l')
    clinic('egis')
    await open()
    expect(phone()).toBe(false)
    cleanup()
    clinic('bit')
    render(<DemoContext.Provider value={true}><ErpScreen /></DemoContext.Provider>)
    await act(async () => {})
    expect(phone()).toBe(false)
    expect(currentOf()).toEqual(['입력 목록'])
  })
})

describe('AC-11420.1: 안 메뉴를 오가도 남는다', () => {
  it('AC-11420.1: 비트 목록은 [코드 설정]에 갔다 와도 그대로고 다시 세지 않는다. 코드 목록은 설정을 열 때 처음 받는다', async () => {
    await open()
    await makeToday()
    expect(commands()).toEqual(['closing.day'])
    await go('코드 설정')
    expect(currentOf()).toEqual(['코드 설정'])
    expect(screen.queryByRole('table')).toBeNull()
    expect(commands()).toEqual(['closing.day', 'closing.codes'])
    await go('입력 목록')
    expect(screen.getByRole('table')).toBeTruthy()
    await go('코드 설정')
    expect(commands()).toEqual(['closing.day', 'closing.codes'])
  })

  it('AC-11420.1: 의사랑도 읽은 엑셀이 남고, 그 처방 코드로 코드 설정에서 찾는다', async () => {
    clinic('uisarang')
    const reads = Object.values(dayOf({}, '2026-12-07').reads)
    mocks.runErpUis.mockResolvedValue(reads.map((read) => ({ status: 'read', read })))
    await open()
    await go('엑셀 직접 넣기')
    await act(async () => void fireEvent.drop(screen.getByRole('region', { name: '의사랑 엑셀 넣기' }), { dataTransfer: { files: reads.map((_, i) => new File(['x'], `가짜${i}.xls`)) } }))
    await screen.findByRole('table')
    await go('코드 설정')
    expect(screen.getByText(/코드 찾기는 넣은 기간별처방통계 엑셀의 처방 코드\([1-9][0-9,]*개\)에서 찾아요/)).toBeTruthy()
    await go('엑셀 직접 넣기')
    expect(screen.getByRole('table')).toBeTruthy()
    expect(mocks.runErpUis).toHaveBeenCalledTimes(1)
  })
})

describe('AC-11413.4: 저장하지 않은 바뀜', () => {
  it('AC-11413.4: 바꾼 채 [입력 목록]을 누르면 버릴지 묻고, 취소면 그대로 · [버리기]면 버리고 간다', async () => {
    await open()
    await go('코드 설정')
    await changeOverlap()
    await go('입력 목록')
    const ask = () => screen.getByRole('dialog', { name: '저장하지 않은 바뀜을 버릴까요?' })
    expect(ask()).toBeTruthy()
    await press(within(ask()).getByRole('button', { name: '취소' }))
    expect(currentOf()).toEqual(['코드 설정'])
    expect((screen.getByRole('radio', { name: /씨암에만/ }) as HTMLInputElement).checked).toBe(true)
    await go('입력 목록')
    await press(within(ask()).getByRole('button', { name: '버리기' }))
    expect(currentOf()).toEqual(['입력 목록'])
    expect(mocks.saveBit).not.toHaveBeenCalled()
    // 버린 뒤에는 다시 묻지 않고, 설정은 저장된 값 그대로다
    await go('코드 설정')
    expect((screen.getByRole('radio', { name: /씨암에만/ }) as HTMLInputElement).checked).toBe(false)
    await go('입력 목록')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(currentOf()).toEqual(['입력 목록'])
  })

  it('AC-11413.4: 바꾼 것이 없으면 묻지 않는다', async () => {
    await open()
    await go('코드 설정')
    await go('입력 목록')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(currentOf()).toEqual(['입력 목록'])
  })
})

describe('AC-11410.6: 코드 설정이 바뀌면 옛 목록으로 채우지 않는다', () => {
  it('AC-11410.6: 설정을 저장하면 목록에 다시 만들라는 글이 보이고 [ERP에 채우기]가 막힌다', async () => {
    await open()
    await makeToday()
    expect(button('ERP에 채우기').disabled).toBe(false)
    await go('코드 설정')
    await changeOverlap()
    await press(button('저장'))
    await waitFor(() => expect(mocks.saveBit).toHaveBeenCalledTimes(1))
    expect(mocks.saveBit.mock.calls[0]![0]).toBe(mocks.client)
    expect(mocks.saveBit.mock.calls[0]![1]).toEqual({ ...bitAll(), overlap: 'carm' })
    await go('입력 목록')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('코드 설정이 바뀌었어요. 목록을 다시 만들어 주세요.')).toBeTruthy()
    expect(button('ERP에 채우기').disabled).toBe(true)
  })
})

describe('AC-11420.3: 설정을 읽지 못함', () => {
  it('AC-11420.3: 오류 카드와 [다시 시도]가 보이고 [목록 만들기]가 막힌다. 코드 설정에는 [저장]이 없다. 다시 읽으면 풀린다', async () => {
    mocks.load.mockRejectedValueOnce(new ErpStorageError('E-ERP-SETTINGS-READ'))
    await open()
    expect(screen.getByRole('alert').textContent).toContain(errorInfo('E-ERP-SETTINGS-READ').what)
    expect(button('목록 만들기').disabled).toBe(true)
    expect(screen.queryByText('처음 한 번 코드를 골라 주세요')).toBeNull()
    await go('코드 설정')
    expect(screen.getByRole('alert').textContent).toContain('E-ERP-SETTINGS-READ')
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    await press(button('다시 시도'))
    expect(mocks.load).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(button('저장')).toBeTruthy()
    await go('입력 목록')
    expect(button('목록 만들기').disabled).toBe(false)
    expect(mocks.saveBit).not.toHaveBeenCalled()
  })

  it('AC-11420.3: 저장한 적이 없으면(읽기는 됨) 처음 한 번 띠가 보이고 [코드 설정 열기]가 설정을 연다', async () => {
    mocks.load.mockResolvedValue({ bit: null, uis: null })
    await open()
    expect(screen.getByText('처음 한 번 코드를 골라 주세요')).toBeTruthy()
    await press(button('코드 설정 열기'))
    expect(currentOf()).toEqual(['코드 설정'])
  })
})

describe('AC-11410.4: 도우미 관문', () => {
  it('AC-11410.4: 도우미가 없으면 [비트 PC 연결] 안내가 보이고 [목록 만들기]가 막히며 명령을 부르지 않는다', async () => {
    bridge = { state: 'no-helper', hello: null, helloError: null }
    await open()
    expect(screen.getByText('비트 PC 연결을 마치면 숫자를 세어 와요')).toBeTruthy()
    expect(screen.getByRole('link', { name: '비트 PC 연결' }).getAttribute('href')).toBe('/claim/setup')
    expect(button('목록 만들기').disabled).toBe(true)
    await go('코드 설정')
    expect(call).not.toHaveBeenCalled()
  })

  it('AC-11410.4: 인사(hello)가 오류로 끝나면 그 번호와 [다시 확인]이 보이고, 누르면 다시 찾는다', async () => {
    bridge = { state: 'connecting', hello: null, helloError: 'E-BRIDGE-DISCONNECTED' }
    await open()
    expect(screen.getByRole('alert').textContent).toContain('E-BRIDGE-DISCONNECTED')
    await press(button('다시 확인'))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})

describe('AC-11414.1: [ERP에 채우기] 창을 연다', () => {
  it('AC-11414.1: 비트는 지금 이어진 도우미로 창을 열고, [ERP 열기]가 앱 머리 병원 이름이 든 쪽지를 넘긴다', async () => {
    await open()
    await makeToday()
    await press(button('ERP에 채우기'))
    const dialog = screen.getByRole('dialog', { name: 'ERP에 채우기' })
    expect(dialog.textContent).toContain(HOSPITAL)
    await press(within(dialog).getByRole('button', { name: 'ERP 열기' }))
    const sent = call.mock.calls.find(([cmd]) => cmd === 'erp.open')![1] as { job: unknown }
    expect(readFillJob(sent.job)).toMatchObject({ hospital: HOSPITAL, source: 'bit' })
    await press(within(screen.getByRole('dialog')).getByRole('button', { name: '닫기' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('table')).toBeTruthy()
  })

  it('AC-11414.1: 의사랑은 [ERP에 채우기]를 누를 때 처음 도우미를 찾고(허용을 물을 수 있음), 닫으면 놓는다', async () => {
    clinic('uisarang')
    const reads = Object.values(dayOf({}, '2026-12-07').reads)
    mocks.runErpUis.mockResolvedValue(reads.map((read) => ({ status: 'read', read })))
    await open()
    await go('엑셀 직접 넣기')
    await act(async () => void fireEvent.drop(screen.getByRole('region', { name: '의사랑 엑셀 넣기' }), { dataTransfer: { files: reads.map((_, i) => new File(['x'], `가짜${i}.xls`)) } }))
    await screen.findByRole('table')
    expect(mocks.useBridge).not.toHaveBeenCalled()
    await press(button('ERP에 채우기'))
    expect(mocks.useBridge).toHaveBeenCalledWith({ route: 'direct', allowPrompt: true })
    const dialog = screen.getByRole('dialog', { name: 'ERP에 채우기' })
    await press(within(dialog).getByRole('button', { name: 'ERP 열기' }))
    const sent = call.mock.calls.find(([cmd]) => cmd === 'erp.open')![1] as { job: unknown }
    expect(readFillJob(sent.job)).toMatchObject({ hospital: HOSPITAL, source: 'uisarang' })
    const before = mocks.useBridge.mock.calls.length
    await press(within(screen.getByRole('dialog')).getByRole('button', { name: '닫기' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.useBridge.mock.calls.length).toBe(before)
  })
})
