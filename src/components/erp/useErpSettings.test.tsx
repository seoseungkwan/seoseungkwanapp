// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bitAll } from '@/lib/erp/erp.test.data'
import { emptyBitSettings, emptyUisSettings } from '@/lib/erp/settings'
import { allPicked } from '@/lib/erp/uis.test.data'
import { ErpStorageError } from '@/lib/storage/erpSettings'
import { useErpSettings } from './useErpSettings'

// 코드 설정 읽기 · 저장 훅(specs/erp-tab AC-11420.3 · AC-11404.4, design.md 7절). 서버는 가짜다

const mocks = vi.hoisted(() => ({ load: vi.fn(), saveBit: vi.fn(), saveUis: vi.fn(), browser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: mocks.browser }))
vi.mock('@/lib/storage/erpSettings', async (original) => ({
  ...(await original<typeof import('@/lib/storage/erpSettings')>()),
  loadErpSettings: mocks.load,
  saveBitErpSettings: mocks.saveBit,
  saveUisErpSettings: mocks.saveUis,
}))

const CLIENT = { from: () => {} }
beforeEach(() => {
  mocks.browser.mockReturnValue(CLIENT)
  mocks.load.mockResolvedValue({ bit: bitAll(), uis: null })
  mocks.saveBit.mockResolvedValue(undefined)
  mocks.saveUis.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

async function open() {
  const view = renderHook(() => useErpSettings())
  expect(view.result.current).toMatchObject({ state: 'loading', bit: null, uis: null, code: null })
  await act(async () => {})
  return view.result
}

describe('AC-11420.3: 코드 설정 읽기', () => {
  it('AC-11420.3: 한 번 읽어 두 설정과 저장한 적이 있는지를 준다', async () => {
    const result = await open()
    expect(mocks.load).toHaveBeenCalledTimes(1)
    expect(mocks.load).toHaveBeenCalledWith(CLIENT)
    expect(result.current).toMatchObject({ state: 'ready', code: null, bit: bitAll(), bitFirst: false, uis: emptyUisSettings(), uisFirst: true })
  })

  it('AC-11420.3: 빈 설정이라도 저장했으면 처음 한 번이 아니다. 모양이 아닌 값은 다듬어 준다', async () => {
    mocks.load.mockResolvedValue({ bit: emptyBitSettings(), uis: { v: 1, counts: '틀림' } })
    const result = await open()
    expect(result.current).toMatchObject({ bitFirst: false, uisFirst: false, bit: emptyBitSettings(), uis: emptyUisSettings() })
  })

  it.each([
    ['저장 함수가 번호를 줌', () => mocks.load.mockRejectedValueOnce(new ErpStorageError('E-ERP-SETTINGS-READ'))],
    ['클라이언트를 못 만듦', () => mocks.browser.mockImplementationOnce(() => { throw new Error('no env') })],
  ])('AC-11420.3: 못 읽으면 실패이고 설정은 null이다(빈 설정으로 보지 않음) · 다시 읽을 수 있다 — %s', async (_name, fail) => {
    fail()
    const result = await open()
    expect(result.current).toMatchObject({ state: 'failed', code: 'E-ERP-SETTINGS-READ', bit: null, uis: null, bitFirst: false, uisFirst: false })
    await act(async () => result.current.reload())
    expect(result.current).toMatchObject({ state: 'ready', code: null, bit: bitAll() })
  })

  it('AC-11420.3: 못 읽었거나 읽는 중이면 저장하지 않는다(모르는 설정을 덮어쓰지 않게)', async () => {
    mocks.load.mockRejectedValueOnce(new ErpStorageError('E-ERP-SETTINGS-READ'))
    const result = await open()
    await expect(result.current.saveBit(bitAll())).rejects.toMatchObject({ code: 'E-ERP-SETTINGS-SAVE' })
    await expect(result.current.saveUis(allPicked())).rejects.toMatchObject({ code: 'E-ERP-SETTINGS-SAVE' })
    expect(mocks.saveBit).not.toHaveBeenCalled()
    expect(mocks.saveUis).not.toHaveBeenCalled()
  })
})

describe('AC-11419.3: 코드 설정 저장', () => {
  it('AC-11419.3: 비트 · 의사랑은 저마다의 저장 함수로만 보내고, 되면 새 값과 처음 한 번 아님으로 바뀐다', async () => {
    const result = await open()
    const next = bitAll({ overlap: 'sono' })
    await act(async () => result.current.saveBit(next))
    expect(mocks.saveBit).toHaveBeenCalledWith(CLIENT, next)
    expect(mocks.saveUis).not.toHaveBeenCalled()
    expect(result.current.bit).toEqual(next)
    await act(async () => result.current.saveUis(allPicked()))
    expect(mocks.saveUis).toHaveBeenCalledWith(CLIENT, allPicked())
    expect(result.current).toMatchObject({ uis: allPicked(), uisFirst: false, bit: next })
  })

  it('AC-11419.3: 저장이 실패하면 번호를 그대로 던지고 앞 설정을 둔다', async () => {
    const result = await open()
    mocks.saveBit.mockRejectedValueOnce(new ErpStorageError('E-ERP-SETTINGS-SAVE'))
    await act(async () => {
      await expect(result.current.saveBit(bitAll({ overlap: 'sono' }))).rejects.toMatchObject({ code: 'E-ERP-SETTINGS-SAVE' })
    })
    expect(result.current.bit).toEqual(bitAll())
  })
})
