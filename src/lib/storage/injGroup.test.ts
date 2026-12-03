import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readInjGroupChoice, saveInjGroupChoice } from './injGroup'
import { StorageError } from './stats'

// 저장할 주사 묶음 읽기·고르기(spec inj-group REQ-8302 AC-8302.1·AC-8302.2). 실제 Supabase에 붙지 않는다 — 가짜 클라이언트가
// 어느 함수에 어떤 인자가 나갔는지 적어 두고 정한 답을 준다. 권한·읽을 병원은 supabase/autoUploadInjGroup.rls.test.ts가 증명한다.
// 병원·묶음 id는 모두 지어낸 값이다
const { supabaseBrowser } = vi.hoisted(() => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

beforeEach(() => {
  supabaseBrowser.mockReset()
})

const RAW = 'permission denied for function auto_upload_inj_group (secret detail)' // 서버 답에 섞여 온 글자. 옮겨지면 안 된다
const HOSPITAL = '11111111-2222-4333-8444-555555555555'
const GROUP = '0f8fad5b-d9cb-469f-a165-70867728950e'
const GROUP_UPPER = '0F8FAD5B-D9CB-469F-A165-70867728950E'

type Call = { fn: string; args: unknown; argc: number }
type How = 'error' | 'throw' | null

function fakeClient(data: unknown, how: How = null) {
  const calls: Call[] = []
  const rpc = (...rest: unknown[]) => {
    const [fn, args] = rest as [string, unknown]
    // 진짜 빌더처럼 await할 때 나간다
    return {
      then(ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) {
        return Promise.resolve()
          .then(() => {
            calls.push({ fn, args, argc: rest.length })
            if (how === 'throw') throw new Error(RAW)
            if (how === 'error') return { data: null, error: { message: RAW } }
            return { data, error: null }
          })
          .then(ok, no)
      },
    }
  }
  return { client: { rpc } as never, calls }
}

async function caught(work: Promise<unknown>): Promise<StorageError> {
  try {
    await work
  } catch (error) {
    expect(error).toBeInstanceOf(StorageError)
    const failure = error as StorageError
    expect(failure.message).not.toContain(RAW)
    expect(String(failure)).not.toContain('secret')
    expect(failure.cause).toBeUndefined()
    return failure
  }
  throw new Error('던지지 않았어요')
}

describe('AC-8302.1 readInjGroupChoice: 읽을 병원의 고른 묶음 id', () => {
  it('AC-8302.1: rpc(auto_upload_inj_group)를 인자 없이 한 번 부르고 uuid 모양 답을 그대로 준다', async () => {
    const { client, calls } = fakeClient(GROUP)
    await expect(readInjGroupChoice({ client })).resolves.toBe(GROUP)
    expect(calls).toEqual([{ fn: 'auto_upload_inj_group', args: undefined, argc: 1 }])
  })

  it('AC-8302.1: 큰 글자 uuid는 소문자로 준다', async () => {
    const { client } = fakeClient(GROUP_UPPER)
    await expect(readInjGroupChoice({ client })).resolves.toBe(GROUP)
  })

  it('AC-8302.1: 답이 null이면(고른 묶음 없음) null이다', async () => {
    const { client, calls } = fakeClient(null)
    await expect(readInjGroupChoice({ client })).resolves.toBeNull()
    expect(calls).toHaveLength(1)
  })

  it('AC-8302.1: client를 주지 않으면 supabaseBrowser()로 읽는다', async () => {
    const fake = fakeClient(GROUP)
    supabaseBrowser.mockReturnValue(fake.client)
    await expect(readInjGroupChoice()).resolves.toBe(GROUP)
    expect(supabaseBrowser).toHaveBeenCalledOnce()
    expect(fake.calls.map((call) => call.fn)).toEqual(['auto_upload_inj_group'])
  })

  it.each([
    ['uuid 아닌 글', 'g-block'],
    ['앞뒤 빈칸', ` ${GROUP}`],
    ['빈 글', ''],
    ['숫자', 7],
    ['목록', [GROUP]],
    ['객체', { inj_group: GROUP }],
    ['undefined', undefined],
    ['참거짓', true],
  ])('AC-8302.1(%s): 그 밖 답은 StorageError(E-STATS-READ-FAILED)다', async (_name, data) => {
    const { client } = fakeClient(data)
    const failure = await caught(readInjGroupChoice({ client }))
    expect(failure.code).toBe('E-STATS-READ-FAILED')
  })

  it.each(['error', 'throw'] as const)('AC-8302.1(%s): 실패는 StorageError(E-STATS-READ-FAILED)이고 서버 글을 옮기지 않는다', async (how) => {
    const { client } = fakeClient(GROUP, how)
    const failure = await caught(readInjGroupChoice({ client }))
    expect(failure.code).toBe('E-STATS-READ-FAILED')
  })

  it('AC-8302.1: 클라이언트를 만들지 못해도 StorageError(E-STATS-READ-FAILED)다(Promise로 던진다)', async () => {
    supabaseBrowser.mockImplementation(() => {
      throw new Error(RAW)
    })
    const work = readInjGroupChoice()
    expect(work).toBeInstanceOf(Promise)
    const failure = await caught(work)
    expect(failure.code).toBe('E-STATS-READ-FAILED')
  })
})

describe('AC-8302.2 saveInjGroupChoice: 관리자가 병원의 저장 묶음을 고른다', () => {
  it('AC-8302.2: rpc(set_auto_upload_inj_group, { p_hospital_id, p_group_id })를 한 번 부른다', async () => {
    const { client, calls } = fakeClient(null)
    await expect(saveInjGroupChoice(HOSPITAL, GROUP, { client })).resolves.toBeUndefined()
    expect(calls).toEqual([{ fn: 'set_auto_upload_inj_group', args: { p_hospital_id: HOSPITAL, p_group_id: GROUP }, argc: 2 }])
  })

  it('AC-8302.2: 묶음 null(고른 묶음 없음 = 기본 규칙)도 그대로 보낸다', async () => {
    const { client, calls } = fakeClient(null)
    await saveInjGroupChoice(HOSPITAL, null, { client })
    expect(calls).toEqual([{ fn: 'set_auto_upload_inj_group', args: { p_hospital_id: HOSPITAL, p_group_id: null }, argc: 2 }])
  })

  it('AC-8302.2: 답은 보지 않는다(오류가 없으면 무엇이 와도 성공)', async () => {
    const { client } = fakeClient({ anything: 1 })
    await expect(saveInjGroupChoice(HOSPITAL, GROUP, { client })).resolves.toBeUndefined()
  })

  it('AC-8302.2: client를 주지 않으면 supabaseBrowser()로 보낸다', async () => {
    const fake = fakeClient(null)
    supabaseBrowser.mockReturnValue(fake.client)
    await saveInjGroupChoice(HOSPITAL, GROUP)
    expect(supabaseBrowser).toHaveBeenCalledOnce()
    expect(fake.calls.map((call) => call.fn)).toEqual(['set_auto_upload_inj_group'])
  })

  it.each(['error', 'throw'] as const)('AC-8302.2(%s): 실패는 StorageError(E-INJ-GROUP-SAVE-FAILED)이고 서버 글을 옮기지 않는다', async (how) => {
    const { client } = fakeClient(null, how)
    const failure = await caught(saveInjGroupChoice(HOSPITAL, GROUP, { client }))
    expect(failure.code).toBe('E-INJ-GROUP-SAVE-FAILED')
  })

  it('AC-8302.2: 클라이언트를 만들지 못해도 StorageError(E-INJ-GROUP-SAVE-FAILED)다', async () => {
    supabaseBrowser.mockImplementation(() => {
      throw new Error(RAW)
    })
    const failure = await caught(saveInjGroupChoice(HOSPITAL, GROUP))
    expect(failure.code).toBe('E-INJ-GROUP-SAVE-FAILED')
  })
})
