// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REVISIT_DEFAULTS, type RevisitDefaults } from '@/lib/patients/revisit'
import { useRevisitSettings } from './useRevisitSettings'

// 리비짓 설정 훅(spec patients-excel design.md 3-5, revisit-day AC-8604.2). 환자 탭에 들어올 때 revisit_settings 한 줄을 한 번 읽어 React 상태에만 둔다.
// 가짜 Supabase는 받은 요청을 모두 적어 둔다: 처음 넣는 값 저장은 defaults 칸 하나(여섯 칸 + v)만 보내고 병원 id·환자 값은 보내지 않는다

const sb = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  readError: null as unknown,
  saveError: null as unknown,
  throwOnCreate: false,
  reads: 0,
  upserts: [] as { body: unknown; options: unknown }[],
  gate: null as Promise<void> | null,
}))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => {
    if (sb.throwOnCreate) throw new Error('no env')
    return {
      from: (table: string) => {
        if (table !== 'revisit_settings') throw new Error(`unexpected table ${table}`)
        return {
          select: () => ({
            maybeSingle: async () => {
              sb.reads += 1
              return sb.readError ? { data: null, error: sb.readError } : { data: sb.row, error: null }
            },
          }),
          upsert: async (body: unknown, options: unknown) => {
            if (sb.gate) await sb.gate
            sb.upserts.push({ body, options })
            return { error: sb.saveError }
          },
        }
      },
    }
  },
}))

beforeEach(() => {
  sb.row = null
  sb.readError = null
  sb.saveError = null
  sb.throwOnCreate = false
  sb.reads = 0
  sb.upserts = []
  sb.gate = null
})
afterEach(cleanup)

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

const MINE: RevisitDefaults = { itemInjection: '주사 치료', itemFollowup: '재진', itemRecall: '', time: '09:30', staff: '김원장', url: 'https://re-visit.kr/x/hospital/calendar' }
const SIX = ['itemFollowup', 'itemInjection', 'itemRecall', 'staff', 'time', 'url']

describe('useRevisitSettings 읽기 (AC-9603.2·AC-9607.2·AC-8604.2)', () => {
  it('AC-9603.2: 처음에는 loading이고 꺼짐·기본값이다. 들어올 때 한 번 읽는다', async () => {
    const { result, rerender } = renderHook(() => useRevisitSettings())
    expect(result.current.state).toBe('loading')
    expect(result.current.enabled).toBe(false)
    expect(result.current.defaults).toEqual(REVISIT_DEFAULTS)
    await flush()
    rerender()
    await flush()
    expect(sb.reads).toBe(1)
  })

  it('AC-9603.2: 줄이 없으면 ready · 꺼짐 · 기본값이다', async () => {
    const { result } = renderHook(() => useRevisitSettings())
    await flush()
    expect(result.current.state).toBe('ready')
    expect(result.current.enabled).toBe(false)
    expect(result.current.defaults).toEqual(REVISIT_DEFAULTS)
  })

  it('AC-9603.2·AC-9607.2: 줄이 있으면 enabled 그대로, defaults는 칸마다 읽어 틀린 칸만 기본값이다', async () => {
    sb.row = { enabled: true, defaults: { v: 1, ...MINE, itemRecall: 3, url: 'https://evil.example.com' } }
    const { result } = renderHook(() => useRevisitSettings())
    await flush()
    expect(result.current.state).toBe('ready')
    expect(result.current.enabled).toBe(true)
    expect(result.current.defaults).toEqual({ ...MINE, itemRecall: '', url: '' })
  })

  it('AC-8604.2: 저장된 값에 옛 칸(status·memo)이 있으면 버리고 나머지 여섯 칸만 읽는다', async () => {
    sb.row = { enabled: true, defaults: { v: 1, ...MINE, status: '예약 확정', memo: '옛 메모' } }
    const { result } = renderHook(() => useRevisitSettings())
    await flush()
    expect(result.current.defaults).toEqual(MINE)
    expect(Object.keys(result.current.defaults).sort()).toEqual(SIX)
  })

  it('AC-9603.2: 읽기 실패면 failed · 꺼짐 · 기본값이다(실패를 켜짐으로 보지 않는다)', async () => {
    sb.readError = { message: 'down' }
    const { result } = renderHook(() => useRevisitSettings())
    await flush()
    expect(result.current.state).toBe('failed')
    expect(result.current.enabled).toBe(false)
    expect(result.current.defaults).toEqual(REVISIT_DEFAULTS)
  })

  it('AC-9603.2: 클라이언트를 못 만들어도 같은 읽기 실패다(그리다 던지지 않는다)', async () => {
    sb.throwOnCreate = true
    const { result } = renderHook(() => useRevisitSettings())
    expect(result.current.state).toBe('loading')
    await flush()
    expect(result.current.state).toBe('failed')
    expect(result.current.enabled).toBe(false)
  })

  it('AC-9603.2: 다시 그려도 같은 값이면 같은 물건을 준다(쓰는 쪽 effect가 그릴 때마다 돌지 않게)', async () => {
    sb.row = { enabled: true, defaults: { v: 1 } }
    const { result, rerender } = renderHook(() => useRevisitSettings())
    await flush()
    const first = result.current
    rerender()
    expect(result.current).toBe(first)
  })
})

describe('useRevisitSettings 처음 넣는 값 저장 (AC-9607.3·AC-9607.4·AC-9608.1·AC-8604.2)', () => {
  it('AC-9607.3·AC-9608.1·AC-8604.2: defaults 칸 하나만 upsert하고(v 1 + 여섯 칸, hospital_id·updated_at·enabled 없음) 됐으면 ok, 새 값이 defaults가 된다', async () => {
    sb.row = { enabled: true, defaults: { v: 1 } }
    const { result } = renderHook(() => useRevisitSettings())
    await flush()
    let answer: string | undefined
    await act(async () => {
      answer = await result.current.saveDefaults(MINE)
    })
    expect(answer).toBe('ok')
    expect(sb.upserts).toEqual([{ body: { defaults: { v: 1, ...MINE } }, options: { onConflict: 'hospital_id' } }])
    expect(result.current.defaults).toEqual(MINE)
    expect(result.current.enabled).toBe(true)
    expect(sb.reads).toBe(1)
  })

  it('AC-8604.2: 넘긴 값에 옛 칸(status·memo)이 섞여 있어도 [저장]은 여섯 칸 + v만 보낸다', async () => {
    const { result } = renderHook(() => useRevisitSettings())
    await flush()
    const old = { ...MINE, status: '예약 확정', memo: '옛 메모' } as RevisitDefaults
    await act(async () => {
      await result.current.saveDefaults(old)
    })
    const sent = (sb.upserts[0]?.body as { defaults: Record<string, unknown> }).defaults
    expect(sent).toEqual({ v: 1, ...MINE })
    expect(Object.keys(sent).sort()).toEqual([...SIX, 'v'].sort())
    expect(Object.keys(result.current.defaults).sort()).toEqual(SIX)
  })

  it('AC-9607.3: 앞뒤 빈칸은 빼고, 리비짓 주소에 https://가 없으면 붙여 저장한다', async () => {
    const { result } = renderHook(() => useRevisitSettings())
    await flush()
    await act(async () => {
      await result.current.saveDefaults({ ...REVISIT_DEFAULTS, itemFollowup: '  재진 ', staff: ' 김원장', url: 're-visit.kr/abc/hospital/calendar' })
    })
    const sent = (sb.upserts[0]?.body as { defaults: Record<string, unknown> }).defaults
    expect(sent).toMatchObject({ itemFollowup: '재진', staff: '김원장', url: 'https://re-visit.kr/abc/hospital/calendar' })
    expect(result.current.defaults.url).toBe('https://re-visit.kr/abc/hospital/calendar')
  })

  it('AC-9607.3: 저장 실패면 E-PATIENTS-SETTINGS-SAVE이고 defaults는 그대로다', async () => {
    sb.saveError = { message: 'down' }
    const { result } = renderHook(() => useRevisitSettings())
    await flush()
    let answer: string | undefined
    await act(async () => {
      answer = await result.current.saveDefaults(MINE)
    })
    expect(answer).toBe('E-PATIENTS-SETTINGS-SAVE')
    expect(result.current.defaults).toEqual(REVISIT_DEFAULTS)
  })

  it('AC-9608.1: 브라우저 저장소에 아무것도 두지 않는다', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    sb.row = { enabled: true, defaults: { v: 1 } }
    const { result } = renderHook(() => useRevisitSettings())
    await flush()
    await act(async () => {
      await result.current.saveDefaults(MINE)
    })
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })
})
