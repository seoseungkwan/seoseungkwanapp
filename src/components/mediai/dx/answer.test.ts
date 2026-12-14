import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { SamReply, SamRequest } from '@/types/sam'
import { createSamJobs } from '@/workers/samJobs'
import { createDxBook } from './answer'

// 찾을 말 → 점검 Worker → 답 글(spec mediai-dx REQ-13604, design.md 2절 · 5절). Worker는 가짜고, 그 안의 일(samJobs)과 표는 진짜다

const STUCK_MS = 30_000
const jobs = createSamJobs()
beforeAll(async () => void (await jobs({ id: 0, kind: 'needs', query: '' })), 60_000)

type Answer = (request: SamRequest) => Promise<SamReply> | SamReply | null
/** 만든 Worker를 차례로 모은다. answer가 null이면 답하지 않는다 */
function fakeWorkers(answer: Answer = jobs) {
  const made: { asked: SamRequest[]; terminate: ReturnType<typeof vi.fn>; crash(): void; say(reply: SamReply): void }[] = []
  const create = () => {
    const asked: SamRequest[] = []
    const worker = {
      onmessage: null as ((event: MessageEvent<SamReply>) => void) | null,
      onerror: null as ((event: unknown) => void) | null,
      onmessageerror: null,
      terminate: vi.fn(),
      postMessage(request: SamRequest) {
        asked.push(request)
        void Promise.resolve(answer(request)).then((reply) => reply && say(reply))
      },
    }
    const say = (reply: SamReply) => worker.onmessage?.({ data: reply } as MessageEvent<SamReply>)
    made.push({ asked, terminate: worker.terminate, crash: () => worker.onerror?.({}), say })
    return worker as unknown as Worker
  }
  return { made, create }
}
/** 처음 n번은 답하지 않는다 */
const silentFor = (n: number): Answer => {
  let count = 0
  return (request) => (++count > n ? jobs(request) : null)
}
const outcome = (run: Promise<string>) => run.then((text) => text.split('\n')[0], () => '실패')
const TPI = '통증유발점 주사(TPI)에 맞는 상병이에요. 이 가운데 하나는 있어야 해요.'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('AC-13604.1 이 브라우저에서 답한다', () => {
  it('AC-13604.1: 서버로 보내지 않고 점검 Worker의 표로 답한다', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { made, create } = fakeWorkers()
    const text = await createDxBook(create).find('허리 TPI')
    expect(text).toContain(`${TPI}\n· M791 근통(근막통증)\n`)
    expect(fetch).not.toHaveBeenCalled()
    // 이름은 Worker에도 보내지 않고 모든 줄을 받아 여기서 고른다
    expect(made.map((one) => one.asked)).toEqual([[{ id: 1, kind: 'needs', query: '' }]])
  })

  it('AC-13604.1: 처방 코드면 토씨를 뗀 그 코드로 묻는다', async () => {
    const { made, create } = fakeWorkers()
    expect(await outcome(createDxBook(create).find('mm131은'))).toBe(TPI)
    expect(made[0]!.asked).toEqual([{ id: 1, kind: 'needs', query: 'MM131' }])
  })

  it('AC-13604.1: 표에 없으면 없을 때의 글이다(실패가 아니다)', async () => {
    const { create } = fakeWorkers()
    expect(await createDxBook(create).find('타이레놀')).toMatch(/^‘타이레놀’: 처방별 상병 표에 없어요\./)
  })
})

describe('AC-13604.3 실패하거나 멈추면 그 Worker를 닫고 다음에 새로 만든다', () => {
  it('AC-13604.3: 30초가 넘으면 실패고, 다시 물으면 새 Worker가 답한다', async () => {
    vi.useFakeTimers()
    const { made, create } = fakeWorkers(silentFor(1))
    const book = createDxBook(create)
    const done = vi.fn()
    const late = outcome(book.find('TPI')).then((back) => (done(), back))
    await vi.advanceTimersByTimeAsync(STUCK_MS - 1)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await late).toBe('실패')
    expect(made[0]!.terminate).toHaveBeenCalledTimes(1)
    expect(await outcome(book.find('TPI'))).toBe(TPI)
    expect(made).toHaveLength(2)
    expect(made[1]!.terminate).not.toHaveBeenCalled()
  })

  it.each(['TPI', 'MM131'])('AC-13604.3: 표를 못 불러오거나 Worker가 멈춰도 실패고, 다음에는 새로 만든다 — %s', async (word) => {
    let bad = true
    const { made, create } = fakeWorkers((request) => (bad ? { id: request.id, ok: false, code: 'E-SAM-FAILED' } : jobs(request)))
    const book = createDxBook(create)
    expect(await outcome(book.find(word))).toBe('실패')
    expect(made[0]!.terminate).toHaveBeenCalledTimes(1)
    bad = false
    const crashed = outcome(book.find(word))
    made[1]!.crash()
    expect(await crashed).toBe('실패')
    expect(await outcome(book.find(word))).toBe(TPI)
    expect(made).toHaveLength(3)
  })

  it('AC-13604.3: 답이 온 뒤에는 30초가 지나도 닫지 않는다', async () => {
    vi.useFakeTimers()
    const { made, create } = fakeWorkers()
    const book = createDxBook(create)
    await book.find('TPI')
    await vi.advanceTimersByTimeAsync(STUCK_MS * 3)
    expect(made[0]!.terminate).not.toHaveBeenCalled()
    expect(await outcome(book.find('MM131'))).toBe(TPI)
    expect(made).toHaveLength(1)
  })
})

describe('AC-13604.4 처음 물을 때만 만들고 떠나면 닫는다', () => {
  it('AC-13604.4: 묻기 전에는 만들지 않고, 여러 번 물어도 Worker 하나에 모든 줄은 한 번만 받는다', async () => {
    const { made, create } = fakeWorkers()
    const book = createDxBook(create)
    expect(made).toHaveLength(0)
    expect(await Promise.all([outcome(book.find('TPI')), outcome(book.find('통증유발점'))])).toEqual([TPI, TPI])
    await book.find('도수')
    await book.find('MM131')
    expect(made).toHaveLength(1)
    expect(made[0]!.asked.map((request) => request.kind === 'needs' && request.query)).toEqual(['', 'MM131'])
  })

  it('AC-13604.4: 떠나면 닫고, 기다리던 물음에 늦게 온 답은 버린다', async () => {
    const { made, create } = fakeWorkers(() => null)
    const book = createDxBook(create)
    const waiting = outcome(book.find('TPI'))
    book.close()
    made[0]!.say(await jobs({ id: 1, kind: 'needs', query: '' }))
    expect(await waiting).toBe('실패')
    expect(made[0]!.terminate).toHaveBeenCalled()
  })

  it('AC-13604.4: 답이 막 온 때 떠나도 버린다', async () => {
    const { made, create } = fakeWorkers(() => null)
    const book = createDxBook(create)
    const waiting = outcome(book.find('TPI'))
    made[0]!.say(await jobs({ id: 1, kind: 'needs', query: '' }))
    book.close()
    expect(await waiting).toBe('실패')
  })

  it('AC-13604.4: 떠난 뒤에는 물어도 Worker를 만들지 않는다', async () => {
    const { made, create } = fakeWorkers()
    const unused = createDxBook(create)
    unused.close()
    expect(await outcome(unused.find('TPI'))).toBe('실패')
    expect(made).toHaveLength(0)
    const used = createDxBook(create)
    await used.find('TPI')
    used.close()
    expect(await outcome(used.find('도수'))).toBe('실패')
    expect(await outcome(used.find('MM131'))).toBe('실패')
    expect(made).toHaveLength(1)
  })
})
