import { afterEach, describe, expect, it, vi } from 'vitest'
import { todayInKorea } from '@/lib/analytics/dates'
import { MAX_BYTES } from '@/lib/parsers/common'
import { DAY, dayPatientRows, dayRxRows, dayVisitsRows, erpRsvPatientRows, erpRsvRows } from '@/lib/parsers/uisarang/erp/testErpBooks'
import { bookBytes, FAKE_TEXTS, incomeRows, TODAY } from '@/lib/parsers/uisarang/testBooks'
import type { ErpUisFile } from '@/types/erp'
import { readErpUis, type ErpUisWorkerMessage } from './readErpUis'
import type { UisWorkerRequest } from './readUisFiles'
import { runErpUis } from './runErpUis'
import { UIS_MAX_FILES, UisRunError } from './runUisarang'

// 화면이 부르는 입구(specs/erp-tab design.md 4절). Worker로는 바이트와 오늘 날짜만 — 파일 이름은 가지 않는다

const FILE_NAME = '홍길동_예약통계.xls' // 파일 이름에 환자 이름이 있을 수 있다
const SLOW = { timeout: 30_000 }
const RESULTS: ErpUisFile[] = [{ status: 'refused', code: 'E-UIS-KIND', kind: null, span: null }]

function fakeWorker() {
  const sent: Array<{ message: UisWorkerRequest; transfer: Transferable[] }> = []
  const posted = Promise.withResolvers<void>()
  const worker = {
    onmessage: null as ((event: MessageEvent<ErpUisWorkerMessage>) => void) | null,
    onerror: null as ((event: Event) => void) | null,
    onmessageerror: null as ((event: MessageEvent) => void) | null,
    postMessage: vi.fn((message: UisWorkerRequest, transfer: Transferable[]) => {
      sent.push({ message, transfer })
      posted.resolve()
    }),
    terminate: vi.fn(),
  }
  return {
    worker,
    sent,
    posted: posted.promise,
    reply: (data: ErpUisWorkerMessage) => worker.onmessage?.({ data } as MessageEvent<ErpUisWorkerMessage>),
    create: vi.fn(() => worker as unknown as Worker),
  }
}

const fileOf = (bytes: Uint8Array<ArrayBuffer>, name = FILE_NAME) => new File([bytes], name)
const lockedFile = () => ({ name: FILE_NAME, size: 10, arrayBuffer: () => Promise.reject(new Error(`잠김: ${FILE_NAME}`)) }) as unknown as File
const incomeFile = () => fileOf(bookBytes(incomeRows({ span: DAY })))

async function codeOf(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(UisRunError)
  return (error as UisRunError).code
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('AC-11406.6 runErpUis — 바이트와 오늘 날짜만 Worker로', () => {
  it('AC-11406.6: 보낸 값에 파일 이름이 없다 — ArrayBuffer와 today뿐, 바이트는 transfer로', async () => {
    const fake = fakeWorker()
    const running = runErpUis([incomeFile(), fileOf(bookBytes(dayRxRows()), '김가짜.xls')], { createWorker: fake.create, today: TODAY })
    await fake.posted
    const { message, transfer } = fake.sent[0]
    expect(Object.keys(message).sort()).toEqual(['files', 'today'])
    expect(message.today).toBe(TODAY)
    for (const buffer of message.files) expect(buffer).toBeInstanceOf(ArrayBuffer)
    expect(transfer).toEqual(message.files)
    fake.reply({ type: 'done', results: [RESULTS[0], RESULTS[0]] })
    await expect(running).resolves.toEqual([RESULTS[0], RESULTS[0]])
    expect(fake.worker.terminate).toHaveBeenCalledTimes(1)
  })

  it('AC-11406.6: 50MB를 넘는 파일 · 꺼내지 못한 파일은 그 자리에 번호만', async () => {
    const fake = fakeWorker()
    const tooBig = { name: FILE_NAME, size: MAX_BYTES + 1, arrayBuffer: vi.fn() }
    const running = runErpUis([tooBig as unknown as File, lockedFile()], { createWorker: fake.create, today: TODAY })
    await fake.posted
    expect(tooBig.arrayBuffer).not.toHaveBeenCalled()
    expect(fake.sent[0].message.files).toEqual(['E-UIS-TOO-BIG', 'E-UIS-UNREADABLE'])
    fake.reply({ type: 'done', results: [RESULTS[0], RESULTS[0]] })
    await running
  })

  it('AC-11406.1: today를 주지 않으면 한국 오늘 · 파일이 없으면 Worker를 만들지 않는다', async () => {
    const fake = fakeWorker()
    await expect(runErpUis([], { createWorker: fake.create })).resolves.toEqual([])
    expect(fake.create).not.toHaveBeenCalled()
    const before = todayInKorea()
    const running = runErpUis([incomeFile()], { createWorker: fake.create })
    await fake.posted
    expect([before, todayInKorea()]).toContain(fake.sent[0].message.today)
    fake.reply({ type: 'done', results: RESULTS })
    await running
  })
})

describe('AC-11406.1 한도와 실패 번호(지금 올리기와 같음)', () => {
  it('AC-11406.1: 101개면 읽지 않고 E-UIS-TOO-MANY', async () => {
    const fake = fakeWorker()
    const files = Array.from({ length: UIS_MAX_FILES + 1 }, incomeFile)
    expect(await codeOf(runErpUis(files, { createWorker: fake.create, today: TODAY }))).toBe('E-UIS-TOO-MANY')
    expect(fake.create).not.toHaveBeenCalled()
  })

  it('AC-11406.1: 30초 + 파일마다 3초가 지나면 E-ANALYZE-TIMEOUT, Worker를 끝낸다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const fake = fakeWorker()
    const running = runErpUis([incomeFile(), incomeFile()], { createWorker: fake.create, today: TODAY })
    const settled = vi.fn()
    running.then(settled, settled)
    await fake.posted
    await vi.advanceTimersByTimeAsync(35_999)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await codeOf(running)).toBe('E-ANALYZE-TIMEOUT')
    expect(fake.worker.terminate).toHaveBeenCalledTimes(1)
  })

  it('AC-11406.1: Worker 오류 · 실패 답 · 결과 수가 다름 · Worker를 못 만듦 → E-ANALYZE-FAILED', async () => {
    const ends: Array<(fake: ReturnType<typeof fakeWorker>) => void> = [
      (fake) => fake.worker.onerror?.(new Event('error', { cancelable: true })),
      (fake) => fake.reply({ type: 'failed', code: 'E-ANALYZE-FAILED' }),
      (fake) => fake.reply({ type: 'done', results: [] }),
    ]
    for (const end of ends) {
      const fake = fakeWorker()
      const running = runErpUis([incomeFile()], { createWorker: fake.create, today: TODAY })
      await fake.posted
      end(fake)
      expect(await codeOf(running)).toBe('E-ANALYZE-FAILED')
    }
    const createWorker = () => {
      throw new Error('Worker 없음')
    }
    expect(await codeOf(runErpUis([incomeFile()], { createWorker, today: TODAY }))).toBe('E-ANALYZE-FAILED')
  })

  it('AC-11406.1: 진짜 Worker는 erpUis.worker를 쓴다', async () => {
    const urls: string[] = []
    vi.stubGlobal('Worker', class {
      constructor(url: URL) {
        urls.push(url.href)
        throw new Error('시험에는 Worker가 없다')
      }
    })
    expect(await codeOf(runErpUis([incomeFile()], { today: TODAY }))).toBe('E-ANALYZE-FAILED')
    expect(urls).toHaveLength(1)
    expect(urls[0]).toMatch(/\/erpUis\.worker\.ts$/)
  })
})

// ── 진짜 erpUis.worker 모듈을 가짜 Worker 안에서 ─────────────────

type WorkerScope = { onmessage: ((event: { data: unknown }) => void) | null; postMessage(message: ErpUisWorkerMessage): void }

async function loadWorker() {
  const posted: ErpUisWorkerMessage[] = []
  const scope: WorkerScope = { onmessage: null, postMessage: (message) => posted.push(structuredClone(message)) }
  vi.stubGlobal('self', scope)
  vi.resetModules()
  await import('./erpUis.worker')
  if (scope.onmessage === null) throw new Error('erpUis.worker가 onmessage를 걸지 않았다')
  return { scope, posted, receive: scope.onmessage }
}

async function realWorker() {
  const { scope, receive } = await loadWorker()
  const worker = {
    onmessage: null as ((event: MessageEvent<ErpUisWorkerMessage>) => void) | null,
    onerror: null,
    onmessageerror: null,
    postMessage: (message: UisWorkerRequest, transfer: Transferable[]) => {
      const data = structuredClone(message, { transfer })
      setTimeout(() => receive({ data }))
    },
    terminate: vi.fn(),
  }
  scope.postMessage = (message) => worker.onmessage?.({ data: structuredClone(message) } as MessageEvent<ErpUisWorkerMessage>)
  return () => worker as unknown as Worker
}

describe('AC-11406.6 erpUis.worker — 가짜 Worker 안에서 진짜로', () => {
  it('AC-11406.6: runErpUis → worker → readErpUis를 바로 부른 것과 같고, 답에 환자 글자 · 파일 이름이 없다', SLOW, async () => {
    const createWorker = await realWorker()
    const books = [incomeRows({ span: DAY }), dayRxRows(), dayVisitsRows(), dayPatientRows(), erpRsvRows(), erpRsvPatientRows()].map((rows) => bookBytes(rows))
    const results = await runErpUis([...books.map((bytes) => fileOf(bytes.slice())), lockedFile()], { createWorker, today: TODAY })
    expect(results).toEqual(readErpUis([...books, 'E-UIS-UNREADABLE'], TODAY))
    expect(results.map((r) => r.status)).toEqual(['read', 'read', 'read', 'read', 'read', 'read', 'refused'])
    const json = JSON.stringify(results)
    for (const text of [...FAKE_TEXTS, FILE_NAME, '예약통계', '잠김']) expect(json).not.toContain(text)
  })

  it('AC-11406.6: 예상 못 한 예외 · 틀린 요청 → failed와 번호만(예외 내용은 보내지 않는다)', async () => {
    const { posted, receive } = await loadWorker()
    receive({ data: { files: [bookBytes(incomeRows()).buffer], today: '비밀-글자' } })
    receive({ data: null })
    expect(posted).toStrictEqual([
      { type: 'failed', code: 'E-ANALYZE-FAILED' },
      { type: 'failed', code: 'E-ANALYZE-FAILED' },
    ])
  })
})
