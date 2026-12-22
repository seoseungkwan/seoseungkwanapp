import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createBitLane, type BitLane } from '@/components/claim/bitLane'
import { BridgeError } from '@/lib/bridge/protocol'
import { giveUploadKey, KEY_CHECK } from './keyIssue'

// 올리기 열쇠를 조용히 만들어 도우미에 맡기기 (specs/quiet-upload REQ-18204). 진짜 서버 · 도우미에 붙지 않고 번호 · 열쇠는 지어낸 값이다
const { issueUploadKey, uploadKeyAlive } = vi.hoisted(() => ({ issueUploadKey: vi.fn(), uploadKeyAlive: vi.fn() }))
const { noteHelperSeen } = vi.hoisted(() => ({ noteHelperSeen: vi.fn() }))
vi.mock('@/lib/storage/helperSeen', () => ({ noteHelperSeen }))
vi.mock('@/lib/storage/uploadKey', async (original) => ({ ...(await original<typeof import('@/lib/storage/uploadKey')>()), issueUploadKey, uploadKeyAlive }))

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const CODE = '19990001'
const TODAY = '2026-12-22'
const USER = 'user-1'

function pc(over: { version?: string | null; state?: string; held?: string; registered?: boolean; busyLane?: boolean; forget?: boolean } = {}) {
  let held = over.held ?? ''
  const asked: unknown[] = []
  const free = vi.fn()
  let onScreen = () => {}
  const bridge = {
    hello: vi.fn(async () => ({ state: over.state ?? 'ready', helperVersion: over.version === undefined ? '0.30.0' : over.version })),
    call: vi.fn(async (_cmd: string, { uploadKey }: { uploadKey?: string }) => {
      asked.push(uploadKey)
      if (uploadKey !== undefined && uploadKey !== 'state' && !over.forget) held = uploadKey
      return { steps: [{ name: 'find', ok: over.registered !== false }], registered: over.registered !== false, institutionCode: CODE, uploadKey: held === '' ? '' : sha(held) }
    }),
    stream: vi.fn(),
    close: vi.fn(),
  }
  const store = new Map<string, string>()
  const open = vi.fn(() => bridge)
  const run = (day = TODAY, user = USER, lane?: Pick<BitLane, 'enterBackground'>) =>
    giveUploadKey({
      userId: user,
      today: day,
      open: open as never,
      lane: lane ?? { enterBackground: (interrupt) => ((onScreen = interrupt), over.busyLane ? null : free) },
      store: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => void store.set(key, value) },
    })
  return { run, bridge, asked, open, free, store, held: () => held, screen: () => onScreen() }
}

beforeEach(() => {
  issueUploadKey.mockReset().mockResolvedValue(true)
  uploadKeyAlive.mockReset().mockResolvedValue(false)
  noteHelperSeen.mockReset().mockResolvedValue(undefined)
})

describe('giveUploadKey', () => {
  it('AC-18204.1: 도우미에 열쇠가 없으면 새 열쇠를 만들어 서버에는 SHA-256과 비트 표시만, 도우미에는 원문을 맡긴다', async () => {
    const it_ = pc()
    await it_.run()
    const key = it_.held()
    expect(key).toMatch(/^[0-9a-f]{64}$/)
    expect(it_.asked).toEqual(['state', key])
    expect(issueUploadKey.mock.calls).toEqual([['bit', sha(key), sha(CODE)]])
    expect(uploadKeyAlive).not.toHaveBeenCalled()
    expect(JSON.stringify([...it_.store])).not.toContain(key)
    expect(it_.bridge.close).toHaveBeenCalledTimes(1)
    expect(it_.free).toHaveBeenCalledTimes(1)
  })

  it('AC-18204.1: 서버에서 죽은 열쇠면 새로 만들어 바꾸고, AC-18204.2 살아 있으면 그대로 둔다', async () => {
    const dead = pc({ held: 'a'.repeat(64) })
    await dead.run()
    expect(uploadKeyAlive.mock.calls).toEqual([['bit', sha('a'.repeat(64))]])
    expect(dead.held()).not.toBe('a'.repeat(64))

    uploadKeyAlive.mockResolvedValue(true)
    issueUploadKey.mockClear()
    const live = pc({ held: 'a'.repeat(64) })
    await live.run()
    expect(issueUploadKey).not.toHaveBeenCalled()
    expect(live.asked).toEqual(['state'])
  })

  it('AC-18204.2: 옛 도우미 · 판 모름 · 도우미에 닿지 못함이면 열쇠 칸을 보내지 않고, 등록 안 된 비트면 발급하지 않는다', async () => {
    // 옛 도우미에는 비트가 맞나만 묻고(열쇠 칸 없음, helper-status AC-18402.2) 나머지에는 아무것도 묻지 않는다
    for (const [over, asked] of [[{ version: '0.28.0' }, [undefined]], [{ version: null }, []], [{ state: 'no-helper' }, []], [{ state: 'busy' }, []]] as const) {
      const it_ = pc(over)
      await it_.run()
      expect([over, it_.asked]).toEqual([over, asked])
      expect(it_.bridge.close).toHaveBeenCalledTimes(1)
    }
    await pc({ registered: false }).run()
    expect(issueUploadKey).not.toHaveBeenCalled()
  })

  it('AC-18204.2: 서버가 거절하거나(관리자 계정 등) 이 병원 비트가 아니면(false) 도우미에 맡기지 않는다', async () => {
    issueUploadKey.mockRejectedValueOnce(new Error('거절'))
    const refused = pc()
    await refused.run()
    issueUploadKey.mockResolvedValueOnce(false)
    const other = pc()
    await other.run()
    uploadKeyAlive.mockRejectedValueOnce(new Error('거절'))
    const admin = pc({ held: 'a'.repeat(64) })
    await admin.run()
    expect([refused.asked, other.asked, admin.asked]).toEqual([['state'], ['state'], ['state']])
    expect(admin.held()).toBe('a'.repeat(64))
  })

  it('AC-18204.3: 같은 사용자 · 같은 날에는 한 번 끝나면 다시 묻지 않고, 날이 바뀌거나 맡기지 못했으면 다시 한다', async () => {
    const it_ = pc()
    await it_.run()
    expect([...it_.store]).toEqual([[`${KEY_CHECK}:${USER}`, TODAY]])
    uploadKeyAlive.mockResolvedValue(true)
    await it_.run()
    expect(it_.open).toHaveBeenCalledTimes(1)
    await it_.run(TODAY, 'user-2')
    await it_.run('2026-12-23')
    expect(it_.open).toHaveBeenCalledTimes(3)

    const lost = pc({ forget: true })
    await lost.run()
    await lost.run()
    expect(lost.open).toHaveBeenCalledTimes(2)
  })

  it('AC-18204.3: 비트 화면이 통로를 쓰는 중이면 붙지 않고, 도는 중 화면이 오면 바로 닫고 비킨다. 무엇이 실패해도 던지지 않는다', async () => {
    const busy = pc({ busyLane: true })
    await busy.run()
    expect(busy.open).not.toHaveBeenCalled()

    const cut = pc()
    cut.bridge.call.mockImplementationOnce(() => {
      cut.screen()
      return Promise.reject(new BridgeError('E-BRIDGE-DISCONNECTED'))
    })
    await cut.run()
    expect(cut.bridge.close).toHaveBeenCalled()
    expect(cut.free).toHaveBeenCalledTimes(1)
    expect(issueUploadKey).not.toHaveBeenCalled()
  })

  it.each<[string, () => (value: boolean) => void]>([
    [
      '살아 있나 묻는 중',
      () => {
        let answer: (value: boolean) => void = () => {}
        uploadKeyAlive.mockImplementationOnce(() => new Promise<boolean>((resolve) => (answer = resolve)))
        return (value) => answer(value)
      },
    ],
    [
      '발급 중',
      () => {
        let answer: (value: boolean) => void = () => {}
        issueUploadKey.mockImplementationOnce(() => new Promise<boolean>((resolve) => (answer = resolve)))
        return (value) => answer(value)
      },
    ],
  ])('AC-18204.3: 서버 답을 기다리는 중(%s)에 비트 화면이 오면 통로를 닫고 차례를 바로 한 번만 넘기며, 뒤늦은 답으로 맡기지 않는다', async (_name, holdServer) => {
    const answerServer = holdServer()
    const lane = createBitLane()
    const it_ = pc({ held: 'a'.repeat(64) })
    const freed = vi.fn()
    const giving = it_.run(TODAY, USER, {
      enterBackground: (stop) => {
        const free = lane.enterBackground(stop)
        return free === null ? null : () => (freed(), free())
      },
    })
    await vi.waitFor(() => expect(uploadKeyAlive.mock.calls.length + issueUploadKey.mock.calls.length).toBe(_name === '발급 중' ? 2 : 1))

    const onFree = vi.fn()
    expect(lane.enterScreen(onFree)).toBe(false)
    expect(it_.bridge.close).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    await Promise.resolve()
    expect(onFree).toHaveBeenCalledTimes(1)

    answerServer(true)
    await giving
    expect(freed).toHaveBeenCalledTimes(1)
    expect(it_.asked).toEqual(['state'])
    expect(it_.store.size).toBe(0)
  })
})

describe('도우미 판 적기 (specs/helper-status REQ-18402)', () => {
  it('AC-18402.2: 0.30.0 이상이면 판과 비트 표시를 한 번 적고 열쇠도 맡긴다. 그날 확인을 마쳤으면 다시 붙지 않는다', async () => {
    const it_ = pc()
    await it_.run()
    expect(noteHelperSeen.mock.calls).toEqual([['0.30.0', sha(CODE)]])
    expect(it_.asked).toEqual(['state', it_.held()])
    await it_.run()
    expect(noteHelperSeen).toHaveBeenCalledTimes(1)
  })

  it('AC-18402.2: 옛 판은 열쇠 칸 없이 비트만 확인해 적고, 웹앱을 열 때마다 적는다', async () => {
    const it_ = pc({ version: '0.28.0' })
    await it_.run()
    await it_.run()
    expect(noteHelperSeen.mock.calls).toEqual([['0.28.0', sha(CODE)], ['0.28.0', sha(CODE)]])
    expect(it_.bridge.call.mock.calls).toEqual([['bit.check', {}], ['bit.check', {}]])
    expect(issueUploadKey).not.toHaveBeenCalled()
    expect(it_.bridge.close).toHaveBeenCalledTimes(2)
    expect(it_.free).toHaveBeenCalledTimes(2)
  })

  it('AC-18402.3: 웹이 쓰지 않을 만큼 낮은 판은 비트에 묻지 않고 표시 없이 적는다', async () => {
    const it_ = pc({ version: '0.2.0', state: 'update-helper' })
    await it_.run()
    expect(noteHelperSeen.mock.calls).toEqual([['0.2.0', null]])
    expect(it_.asked).toEqual([])
  })

  it('AC-18402.3: 닿지 못함 · 바쁨 · 판 모름 · 비트 등록 안 됨 · 비트 화면이 차례를 가져감이면 적지 않는다', async () => {
    for (const over of [{ state: 'no-helper' }, { state: 'busy' }, { version: null }, { registered: false }, { version: '0.28.0', registered: false }, { busyLane: true }]) await pc(over).run()
    const cut = pc({ version: '0.28.0' })
    const answer = cut.bridge.call.getMockImplementation()!
    cut.bridge.call.mockImplementationOnce((cmd, args) => {
      cut.screen()
      return answer(cmd, args)
    })
    await cut.run()
    expect(noteHelperSeen).not.toHaveBeenCalled()
    expect(cut.free).toHaveBeenCalledTimes(1)
  })

  it('AC-18402.3: 비트 표시를 셈하는 사이 비트 화면이 차례를 가져가도 적지 않고, 적는 사이면 그 뒤로 아무것도 하지 않는다', async () => {
    const digest = crypto.subtle.digest.bind(crypto.subtle)
    const cut = pc()
    const spy = vi.spyOn(crypto.subtle, 'digest').mockImplementationOnce((...args) => {
      cut.screen()
      return digest(...args)
    })
    await cut.run()
    spy.mockRestore()
    expect(noteHelperSeen).not.toHaveBeenCalled()

    const late = pc({ held: 'a'.repeat(64) })
    noteHelperSeen.mockImplementationOnce(async () => late.screen())
    await late.run()
    expect(noteHelperSeen).toHaveBeenCalledTimes(1)
    expect([uploadKeyAlive, issueUploadKey].map((fn) => fn.mock.calls.length)).toEqual([0, 0])
    expect([cut.asked, late.asked]).toEqual([['state'], ['state']])
  })
})
