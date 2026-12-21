// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OFF_LINK, UisDoorContext, type UisLink } from '@/components/uispull/UisDoorContext'
import { BridgeError } from '@/lib/bridge/protocol'
import { emptyUisSettings } from '@/lib/erp/settings'
import { ErpStorageError } from '@/lib/storage/erpSettings'
import type { UisErpSettings } from '@/types/erp'
import type { ErpUisCodesFile } from '@/types/uisPull'
import type { ErpSettings } from '../useErpSettings'
import { useUisCodes } from './useUisCodes'

// 의사랑 코드 설정의 주인은 도우미다(spec uis-helper AC-18114.5). 코드는 지어낸 값

afterEach(cleanup)

const uis = (over: Partial<UisErpSettings> = {}): UisErpSettings => ({ ...emptyUisSettings(), ...over })
const RULES = { manual: [{ code: 'MX122', with: ['PT1'], all: false }] }
const HELPER: ErpUisCodesFile = { ...uis({ counts: { manual: ['MX122'] } }), excludes: RULES }
const WEB = uis({ counts: { manual: ['OLD1'] } })

async function open({ state = 'ready' as UisLink['state'], codes = HELPER as ErpUisCodesFile | null, web = WEB as UisErpSettings | null, read = null as Error | null } = {}) {
  const call = vi.fn().mockImplementation(() => (read ? Promise.reject(read) : Promise.resolve({ codes })))
  const saveCodes = vi.fn().mockResolvedValue({ saved: true })
  const saveUis = vi.fn().mockResolvedValue(undefined)
  const link = { ...OFF_LINK, state, door: { call, saveCodes } } as unknown as UisLink
  const settings = { state: web === null ? 'loading' : 'ready', code: null, uis: web, uisFirst: false, saveUis } as unknown as ErpSettings
  const wrapper = ({ children }: { children: ReactNode }) => <UisDoorContext.Provider value={link}>{children}</UisDoorContext.Provider>
  const view = renderHook(() => useUisCodes(settings), { wrapper })
  await act(async () => {})
  return { call, saveCodes, saveUis, result: view.result }
}

describe('AC-18114.5 코드 설정 잇기', () => {
  it('AC-18114.5: 도우미에 있으면 도우미 것을 보인다(서버 것은 쓰지 않는다)', async () => {
    const { call, result, saveCodes, saveUis } = await open()
    expect(call).toHaveBeenCalledWith('uis.erp.codes', {})
    expect(result.current.uis?.counts).toEqual({ manual: ['MX122'] })
    expect(result.current.where).toBe('helper')
    expect(saveCodes).not.toHaveBeenCalled()
    expect(saveUis).not.toHaveBeenCalled()
  })

  it('AC-18114.5: 저장하면 도우미와 서버에 함께 저장하고, 규칙은 사라지지 않는다. 서버에는 규칙을 보내지 않는다', async () => {
    const { result, saveCodes, saveUis } = await open()
    const next = uis({ counts: { manual: ['MX122', 'MX9'] } })
    await act(() => result.current.save(next))
    expect(saveCodes).toHaveBeenCalledWith({ ...next, excludes: RULES })
    expect(saveUis).toHaveBeenCalledWith(next)
    expect(result.current.uis).toEqual({ ...next, excludes: RULES })
  })

  it('AC-18114.5: 도우미가 비었고 웹에 있으면 웹 것을 도우미에 넣는다', async () => {
    for (const codes of [null, uis()]) {
      const { result, saveCodes } = await open({ codes })
      expect(saveCodes).toHaveBeenCalledTimes(1)
      expect(saveCodes).toHaveBeenCalledWith(WEB)
      expect(result.current.uis?.counts).toEqual({ manual: ['OLD1'] })
      cleanup()
    }
  })

  it('AC-18114.5: 둘 다 비었으면 아무것도 넣지 않고 처음 한 번이다', async () => {
    const { result, saveCodes } = await open({ codes: null, web: uis() })
    expect(saveCodes).not.toHaveBeenCalled()
    expect(result.current.first).toBe(true)
  })

  it('AC-18114.5: 도우미가 없는 PC면 서버 것을 보이고 서버에만 저장한다', async () => {
    const { call, result, saveCodes, saveUis } = await open({ state: 'no-helper' })
    expect(call).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ where: 'web', uis: WEB })
    await act(() => result.current.save(uis()))
    expect(saveCodes).not.toHaveBeenCalled()
    expect(saveUis).toHaveBeenCalledWith(uis())
  })

  it('AC-18114.5: 도우미에서 못 읽으면 저장을 막는다(빈 설정으로 덮지 않게)', async () => {
    const { result, saveCodes, saveUis } = await open({ read: new BridgeError('E-BRIDGE-DISCONNECTED') })
    expect(result.current).toMatchObject({ uis: null, code: 'E-ERP-SETTINGS-READ' })
    await expect(result.current.save(uis())).rejects.toBeInstanceOf(ErpStorageError)
    expect(saveCodes).not.toHaveBeenCalled()
    expect(saveUis).not.toHaveBeenCalled()
  })

  it('AC-18114.5: 도우미에 저장이 안 되면 서버에도 저장하지 않고 저장 실패로 알린다', async () => {
    const { result, saveCodes, saveUis } = await open()
    saveCodes.mockRejectedValue(new BridgeError('E-AUTO-BUSY'))
    await expect(result.current.save(uis())).rejects.toMatchObject({ code: 'E-ERP-SETTINGS-SAVE' })
    expect(saveUis).not.toHaveBeenCalled()
  })
})
