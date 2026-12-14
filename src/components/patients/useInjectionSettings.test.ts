// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import { INJECTION_DEFAULTS } from '@/lib/patients/injections'
import { loadInjectionSettings, saveInjectionSettings } from '@/lib/storage/injectionSettings'
import { PatientsStorageError } from '@/lib/storage/messageTemplates'
import { useInjectionSettings } from './useInjectionSettings'

// 정기 주사 설정 훅(specs/plan-count design.md 6절): 환자 탭에 들어올 때 한 번 읽어 Worker의 plan에 실을 값 그대로 준다.
// 못 읽은 것을 기본값으로 바꾸지 않는다. 값은 모두 지어낸 것이다

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/injectionSettings', () => ({ loadInjectionSettings: vi.fn(), saveInjectionSettings: vi.fn() }))
const load = vi.mocked(loadInjectionSettings)
const save = vi.mocked(saveInjectionSettings)

const MINE = [{ ...INJECTION_DEFAULTS[0]!, codes: [{ code: 'FAKE1', name: '가짜주' }] }]
const READ = 'E-PATIENTS-SETTINGS-READ'
const SAVE = 'E-PATIENTS-SETTINGS-SAVE'

beforeEach(() => {
  load.mockReset().mockResolvedValue(MINE)
  save.mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

async function opened() {
  const view = renderHook(() => useInjectionSettings())
  await waitFor(() => expect(view.result.current.plan).not.toBeNull())
  return view
}

describe('AC-14903.4: useInjectionSettings 읽기', () => {
  it('AC-14903.4: 읽는 동안은 null이고, 읽으면 plan에 실을 값 그대로다. 다시 그려도 한 번만 읽고 같은 물건이다', async () => {
    const { result, rerender } = renderHook(() => useInjectionSettings())
    expect(result.current.plan).toBeNull()
    await waitFor(() => expect(result.current.plan).toEqual({ ok: true, items: MINE }))
    const first = result.current
    rerender()
    expect(result.current).toBe(first)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('AC-14903.4: 못 읽으면 기본값이 아니라 오류 번호이고, 다시 읽으면 낫는다', async () => {
    load.mockRejectedValueOnce(new PatientsStorageError(READ))
    const { result } = await opened()
    expect(result.current.plan).toEqual({ ok: false, code: READ })
    act(() => result.current.reload())
    expect(result.current.plan).toBeNull()
    await waitFor(() => expect(result.current.plan).toEqual({ ok: true, items: MINE }))
  })

  it('AC-14903.2 · AC-14903.4: 관리자가 다른 의원을 보는 중이면 빈 답을 기본값으로 읽지 않고 못 읽음이다', async () => {
    load.mockResolvedValue([...INJECTION_DEFAULTS])
    const wrapper = ({ children }: { children: ReactNode }) => ViewingProvider({ viewing: { hospitalId: 'h-1', name: '가짜의원' }, children })
    const { result } = renderHook(() => useInjectionSettings(), { wrapper })
    await waitFor(() => expect(result.current.plan).toEqual({ ok: false, code: READ }))
    expect(load).not.toHaveBeenCalled()
  })
})

describe('AC-14903.4 · AC-14908.4: useInjectionSettings 저장', () => {
  it('AC-14908.4: 저장되면 ok이고 plan이 새 값이 된다(다시 읽지 않는다)', async () => {
    const { result } = await opened()
    const next = [{ ...MINE[0]!, months: 4 }]
    await act(async () => expect(await result.current.save(next)).toBe('ok'))
    expect(save.mock.calls[0]![1]).toBe(next)
    expect(result.current.plan).toEqual({ ok: true, items: next })
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('AC-14903.4: 저장에 실패하면 오류 번호이고 plan은 그대로다', async () => {
    save.mockRejectedValue(new PatientsStorageError(SAVE))
    const { result } = await opened()
    const before = result.current.plan
    await act(async () => expect(await result.current.save([])).toBe(SAVE))
    expect(result.current.plan).toBe(before)
  })
})
