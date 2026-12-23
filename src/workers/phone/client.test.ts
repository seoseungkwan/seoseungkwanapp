import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { deriveKey, makeEcdh, makeSigner, openSealed, publicOf, seal } from '@/lib/phoneMemo/crypto'
import { readPhoneAsk } from '@/lib/phoneMemo/messages'
import type { PcSay } from '@/types/phoneMemo'
import { createPhoneClient, PhoneWorkerError } from '../phoneClient'
import { createPhoneJobs, type PhoneJob, type PhoneJobReply } from './jobs'

const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const ID = 'c94cf6648825448323b8aa7cd59c91837143f8b3e90a3612c65ab6f9634b4eda'
const C = '0f529cc1c78dccfc2b756f7fb1e562603686589b2dbe18e59fd0b3c26e8ec945'
let pcKey: CryptoKey
let phoneKey: CryptoKey
let sign: CryptoKeyPair

beforeAll(async () => {
  const pc = await makeEcdh()
  const phone = await makeEcdh()
  pcKey = await deriveKey(pc.privateKey, await publicOf(phone.publicKey), LINK)
  phoneKey = await deriveKey(phone.privateKey, await publicOf(pc.publicKey), LINK)
  sign = await makeSigner()
})
afterEach(() => vi.useRealTimers())

/** 가짜 Worker: 받은 것을 적고, answer가 준 답을 비동기로 돌려준다(null이면 답하지 않는다) */
function fakeWorker(answer: (job: PhoneJob) => Promise<PhoneJobReply | null> | PhoneJobReply | null) {
  const sent: PhoneJob[] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<PhoneJobReply>) => void) | null,
    onerror: null as ((event: unknown) => void) | null,
    onmessageerror: null as ((event: unknown) => void) | null,
    terminate: vi.fn(),
    postMessage(job: PhoneJob) {
      sent.push(job)
      void Promise.resolve(answer(job)).then((reply) => {
        if (reply) worker.onmessage?.({ data: reply } as MessageEvent<PhoneJobReply>)
      })
    },
  }
  return { worker, sent, make: () => worker as unknown as Worker }
}
const codeOf = (run: Promise<unknown>) => run.then(() => 'ok', (error: unknown) => (error instanceof PhoneWorkerError ? error.code : 'other'))

describe('폰 Worker 입구', () => {
  it('AC-19112.5: 풀기 · 잠그기 · 승인을 진짜 Worker 일로 돌린다. 열쇠는 CryptoKey 그대로 건넨다', async () => {
    const jobs = createPhoneJobs()
    const { sent, make } = fakeWorker((job) => jobs(job))
    const client = createPhoneClient(make)
    const say: PcSay = { k: 'state', period: null, institution: '12345678', ready: true }
    expect(await client.open(phoneKey, LINK, await seal(pcKey, LINK, 'pc', say))).toEqual(say)

    const sealed = await client.seal(phoneKey, LINK, { k: 'list', day: '2026-12-22' })
    expect(readPhoneAsk(await openSealed(pcKey, LINK, 'phone', sealed))).toEqual({ k: 'list', day: '2026-12-22' })

    const input = await client.approve({ key: phoneKey, sign: sign.privateKey, link: LINK, institution: '12345678', day: '2026-12-22', items: [{ id: ID, c: C }] })
    expect(readPhoneAsk(await openSealed(pcKey, LINK, 'phone', input))).toMatchObject({ k: 'input', day: '2026-12-22', all: [`${ID}:${C}`] })

    expect(sent.map((job) => [job.type, job.ask])).toEqual([
      ['open', 1],
      ['seal', 2],
      ['approve', 3],
    ])
    expect(sent.every((job) => job.key instanceof CryptoKey)).toBe(true)
  })

  it('AC-19114.4: 실패는 번호만이고, 겹쳐 불러도 제 답을 받는다', async () => {
    const jobs = createPhoneJobs()
    const { make } = fakeWorker((job) => jobs(job))
    const client = createPhoneClient(make)
    const good = await seal(pcKey, LINK, 'pc', { k: 'run', order: [ID], done: 0, total: 1 })
    const [bad, fine] = await Promise.all([codeOf(client.open(phoneKey, LINK, { iv: 'AAECAwQFBgcICQoL', body: 'Ym9keQ==' })), client.open(phoneKey, LINK, good)])
    expect(bad).toBe('E-PHONE-BAD')
    expect(fine).toEqual({ k: 'run', order: [ID], done: 0, total: 1 })
    const error = await client.seal(phoneKey, LINK, { k: 'list', day: '김○수' } as never).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PhoneWorkerError)
    expect(String(error) + JSON.stringify(error)).not.toContain('김○수')
  })

  it('AC-19114.4: 답 모양이 맞지 않으면(풀기에 잠긴 글 답 등) E-PHONE-BAD다', async () => {
    const { make } = fakeWorker((job) => ({ ask: job.ask, ok: true, sealed: { iv: 'AAECAwQFBgcICQoL', body: 'Ym9keQ==' } }))
    expect(await codeOf(createPhoneClient(make).open(phoneKey, LINK, { iv: 'AAECAwQFBgcICQoL', body: 'Ym9keQ==' }))).toBe('E-PHONE-BAD')
  })

  it('AC-19114.4: 30초 안에 답이 없거나 Worker가 멈추면 E-PHONE-LINK로 끝내고, 다음에는 새로 만든다. 닫은 뒤에는 만들지 않는다', async () => {
    vi.useFakeTimers()
    const { worker, make } = fakeWorker(() => null)
    const create = vi.fn(make)
    const client = createPhoneClient(create)
    const waiting = codeOf(client.seal(phoneKey, LINK, { k: 'stop' }))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await waiting).toBe('E-PHONE-LINK')
    expect(worker.terminate).toHaveBeenCalledTimes(1)

    const again = codeOf(client.seal(phoneKey, LINK, { k: 'stop' }))
    expect(create).toHaveBeenCalledTimes(2)
    worker.onerror?.({})
    expect(await again).toBe('E-PHONE-LINK')

    client.close()
    expect(await codeOf(client.seal(phoneKey, LINK, { k: 'stop' }))).toBe('E-PHONE-LINK')
    expect(create).toHaveBeenCalledTimes(2)
  })
})
