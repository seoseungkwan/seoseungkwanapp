import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { READ_MS, readManual, type ReadReply } from './client'
import { ReadError } from './types'

// 메뉴얼 파일 읽기를 따로 도는 일꾼(Web Worker)에 맡기기(specs/mediai AC-13002.4, design.md 4절).
// 진짜 Worker가 없는 자리라 일꾼은 흉내고, worker.ts는 가짜 통로를 끼워 바로 돌린다. 파일은 지어낸 것이다

const MANUAL = '먼저 인사한다.\n1. 진료 시간\n평일은 오전 9시부터다.'
const textFile = (name: string, text = MANUAL) => new File([text], name, { type: 'text/plain' })

class FakeWorker extends EventTarget {
  static made: FakeWorker[] = []
  readonly sent: unknown[] = []
  readonly terminate = vi.fn()
  constructor(readonly url: URL) {
    super()
    FakeWorker.made.push(this)
  }
  postMessage(data: unknown) {
    this.sent.push(data)
  }
  reply(data: ReadReply) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
  fail(type: 'error' | 'messageerror' = 'error') {
    this.dispatchEvent(new Event(type, { cancelable: true }))
  }
}
const last = () => FakeWorker.made.at(-1)!
/** 끝나면 까닭(ReadError) · '다른 오류' · 꼭지 수, 아직이면 '기다림' */
async function state(done: Promise<unknown[]>): Promise<string | number> {
  const end = done.then(
    (list) => list.length,
    (e: unknown) => (e instanceof ReadError ? e.problem : '다른 오류'),
  )
  await Promise.resolve()
  return Promise.race([end, new Promise<string>((r) => setImmediate(() => r('기다림')))])
}

beforeEach(() => {
  FakeWorker.made = []
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('AC-13002.4 readManual: 화면과 따로 읽기', () => {
  it('AC-13002.4: 파일을 일꾼에게 넘기고 나눈 꼭지를 받으면 일꾼을 끝낸다', async () => {
    const file = textFile('접수 안내.txt')
    const { done } = readManual(file)
    expect(last().url.pathname).toMatch(/\/worker\.ts$/)
    expect(last().sent).toEqual([file])
    last().reply({ step: 'ready' })
    expect(await state(done)).toBe('기다림')
    last().reply({ step: 'done', sections: [{ title: '가', body: '나' }] })
    expect(await done).toEqual([{ title: '가', body: '나' }])
    expect(last().terminate).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('AC-13002.4: 20MB를 넘으면 일꾼을 띄우지 않고 big이다', async () => {
    const big = textFile('큰 파일.txt')
    Object.defineProperty(big, 'size', { value: 20 * 1024 * 1024 + 1 })
    expect(await state(readManual(big).done)).toBe('big')
    expect(FakeWorker.made).toEqual([])
  })

  it('AC-13002.4: 깨진 파일이 끝없이 돌면 60초에 일꾼을 끊고 kind로 멈춘다', async () => {
    const { done } = readManual(textFile('깨진 파일.hwp'))
    last().reply({ step: 'ready' })
    vi.advanceTimersByTime(READ_MS - 1)
    expect(await state(done)).toBe('기다림')
    expect(last().terminate).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(READ_MS).toBe(60_000)
    expect(await state(done)).toBe('kind')
    expect(last().terminate).toHaveBeenCalledTimes(1)
  })

  it.each(['error', 'messageerror'] as const)('AC-13002.4: 읽다가 일꾼이 죽으면(%s) kind다', async (type) => {
    const { done } = readManual(textFile('깨진 파일.xls'))
    last().reply({ step: 'ready' })
    last().fail(type)
    expect(await state(done)).toBe('kind')
    expect(last().terminate).toHaveBeenCalledTimes(1)
  })

  it('AC-13002.4: 부품을 못 받은 것은 파일 탓이 아니다(ReadError가 아닌 오류)', async () => {
    const lost = readManual(textFile('안내.txt'))
    last().fail()
    expect(await state(lost.done)).toBe('다른 오류')
    const slow = readManual(textFile('안내.txt'))
    vi.advanceTimersByTime(READ_MS)
    expect(await state(slow.done)).toBe('다른 오류')
    const part = readManual(textFile('안내.pdf'))
    last().reply({ step: 'ready' })
    last().reply({ step: 'failed', problem: null })
    expect(await state(part.done)).toBe('다른 오류')
    vi.stubGlobal('Worker', function () {
      throw new Error('막힘')
    })
    expect(await state(readManual(textFile('안내.txt')).done)).toBe('다른 오류')
  })

  it('AC-13002.4: PDF 부품(pdf.js)이 일꾼 자리에서 스스로 보내는 인사말은 흘려듣는다', async () => {
    const { done } = readManual(textFile('안내.pdf'))
    last().reply({ step: 'ready' })
    last().reply({ sourceName: 'worker', targetName: 'main', action: 'ready', data: {} } as unknown as ReadReply)
    expect(await state(done)).toBe('기다림')
    last().reply({ step: 'done', sections: [{ title: '가', body: '나' }] })
    expect(await state(done)).toBe(1)
  })

  it('AC-13002.4: 까닭을 받으면 그 까닭으로 멈춘다', async () => {
    const { done } = readManual(textFile('안내.hwp'))
    last().reply({ step: 'ready' })
    last().reply({ step: 'failed', problem: 'locked' })
    expect(await state(done)).toBe('locked')
  })

  it('AC-13002.4: stop은 일꾼을 끊고, 그 뒤로는 끝나지 않는다', async () => {
    const { done, stop } = readManual(textFile('안내.txt'))
    last().reply({ step: 'ready' })
    stop()
    expect(last().terminate).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    last().reply({ step: 'done', sections: [] })
    last().fail()
    stop()
    expect(await state(done)).toBe('기다림')
    expect(last().terminate).toHaveBeenCalledTimes(1)
  })
})

describe('AC-13002.4 worker.ts', () => {
  async function load() {
    vi.resetModules()
    const replies: ReadReply[] = []
    const port = { onmessage: null as ((event: { data: File }) => Promise<void>) | null, postMessage: (reply: ReadReply) => replies.push(reply) }
    vi.stubGlobal('self', port)
    await import('./worker')
    return { replies, read: (file: File) => port.onmessage!({ data: file }) }
  }

  it('AC-13002.4: 뜨면 ready를, 읽으면 꼭지를 준다. 첫 제목 앞 글의 제목은 파일 이름에서 꼬리를 뺀 것이다', async () => {
    const { replies, read } = await load()
    expect(replies).toEqual([{ step: 'ready' }])
    await read(textFile('접수 안내.txt'))
    expect(replies.slice(1)).toEqual([
      {
        step: 'done',
        sections: [
          { title: '접수 안내', body: '먼저 인사한다.' },
          { title: '1. 진료 시간', body: '평일은 오전 9시부터다.' },
        ],
      },
    ])
  })

  it('AC-13002.4: 읽지 못하면 까닭만 준다(오류 글 · 파일 글은 주지 않는다)', async () => {
    const { replies, read } = await load()
    await read(textFile('안내.zzz'))
    await read(textFile('빈 파일.txt', ''))
    const broken = textFile('안내.txt')
    Object.defineProperty(broken, 'arrayBuffer', { value: () => Promise.reject(new Error('비밀 글')) })
    await read(broken)
    expect(replies.slice(1)).toEqual([
      { step: 'failed', problem: 'kind' },
      { step: 'failed', problem: 'empty' },
      { step: 'failed', problem: null },
    ])
  })
})
