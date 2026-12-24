import { beforeAll, describe, expect, it, vi } from 'vitest'
import { deriveKey, makeEcdh, openSealed, publicOf, seal } from '@/lib/phoneMemo/crypto'
import { readPcSay } from '@/lib/phoneMemo/messages'
import type { PcSay, PhoneAsk, PhoneSealed } from '@/types/phoneMemo'
import { createUisPhoneClient } from '../uisPhoneClient'
import { uisPhoneJobs, type UisPhoneJob, type UisPhoneReply } from './jobs'

// 의사랑 이어 주는 쪽의 잠그기 · 풀기 Worker(specs/phone-erp-uis design.md 5절). 값은 지어낸 것이다

const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const ID = 'c'.repeat(32)
const PULL = { id: ID, from: '2026-12-20', to: '2026-12-21', i: 1, of: 2, day: '2026-12-20', step: 'income' } as const
const RUN = { id: 'job-1', from: '2026-12-20', to: '2026-12-21', days: 2, i: 1, of: 2, day: '2026-12-20', step: 'fill' } as const
const STATE: PcSay = { k: 'erpState', institution: 'a'.repeat(20), hospital: '샘플정형외과의원', code: null, run: null, end: null, uis: { pull: PULL, ready: null } }

let pcKey: CryptoKey
let phoneKey: CryptoKey
let otherKey: CryptoKey
beforeAll(async () => {
  const [pc, phone, other] = await Promise.all([makeEcdh(), makeEcdh(), makeEcdh()])
  pcKey = await deriveKey(pc.privateKey, await publicOf(phone.publicKey), LINK)
  phoneKey = await deriveKey(phone.privateKey, await publicOf(pc.publicKey), LINK)
  otherKey = await deriveKey(other.privateKey, await publicOf(pc.publicKey), LINK)
})

const phoneSays = async (msg: unknown, sealed?: PhoneSealed) => uisPhoneJobs({ type: 'phoneOpen', ask: 7, key: pcKey, link: LINK, sealed: sealed ?? (await seal(phoneKey, LINK, 'phone', msg)) })
const pcSeals = (what: unknown) => uisPhoneJobs({ type: 'phoneSeal', ask: 8, key: pcKey, link: LINK, what } as UisPhoneJob)

describe('AC-20007.3 의사랑 이어 주는 쪽의 Worker', () => {
  const FILL: PhoneAsk = { k: 'erpFill', h: 'a'.repeat(64), at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: 'A'.repeat(86) + '==' }

  it('AC-20007.3: 폰의 ERP 글을 풀어 그대로 준다(받아 둔 숫자 달라 · 치우기 포함)', async () => {
    for (const msg of [{ k: 'erp' }, { k: 'erpNums', from: '2026-12-20', to: '2026-12-21' }, { k: 'erpNums', from: '2026-12-20', to: '2026-12-21', kept: true }, FILL, { k: 'erpStop', id: ID }, { k: 'erpDrop', id: ID }] as PhoneAsk[])
      expect(await phoneSays(msg)).toEqual({ type: 'phoneOpen', ask: 7, ok: true, cmd: msg })
  })

  it('AC-20002.5: 청구메모 글은 종류와 날 · 수만 준다. 고친 글자 · 승인은 화면에 오지 않고, 고치기는 E-PHONE-UIS로 거절한다', async () => {
    expect(await phoneSays({ k: 'ask', q: 'state' })).toMatchObject({ ok: true, cmd: { k: 'ask' } })
    expect(await phoneSays({ k: 'list', day: '2026-12-20', auto: true })).toMatchObject({ ok: true, cmd: { k: 'list', day: '2026-12-20' } })
    expect(await phoneSays({ k: 'stop' })).toMatchObject({ ok: true, cmd: { k: 'stop' } })
    const edit = await phoneSays({ k: 'edit', day: '2026-12-20', id: 'b'.repeat(64), memo: '가상 메모 글자' })
    expect(edit).toEqual({ type: 'phoneOpen', ask: 7, ok: true, cmd: { k: 'edit', day: '2026-12-20', ok: false, code: 'E-PHONE-UIS' } })
    const input = await phoneSays({ k: 'input', day: '2026-12-20', at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: 'A'.repeat(86) + '==', all: [`${'b'.repeat(64)}:${'d'.repeat(64)}`] })
    expect(input).toEqual({ type: 'phoneOpen', ask: 7, ok: true, cmd: { k: 'input', day: '2026-12-20', count: 1 } })
  })

  it('AC-20007.3: 상태 · 받는 걸음 · 진행 · 오류 · 끊기 글을 잠그면 폰이 그대로 푼다', async () => {
    for (const what of [STATE, { k: 'erpPull', pull: PULL }, { k: 'erpRun', run: RUN }, { k: 'error', code: 'E-PHONE-UIS', about: 'list' }, { k: 'bye', always: true }] as PcSay[]) {
      const reply = await pcSeals(what)
      if (reply.type !== 'phoneSeal' || !reply.ok) throw new Error(`잠그지 못했다: ${JSON.stringify(reply)}`)
      expect(JSON.stringify(reply)).not.toContain('샘플정형외과의원')
      expect(readPcSay(await openSealed(phoneKey, LINK, 'pc', reply.sealed))).toEqual(what)
    }
  })

  it('AC-20007.3: 다른 짝 · 다른 쪽 · 모양이 틀린 글은 번호만이고 받은 글을 싣지 않는다', async () => {
    const BAD = { type: 'phoneOpen', ask: 7, ok: false, code: 'E-PHONE-BAD' }
    expect(await phoneSays(null, await seal(otherKey, LINK, 'phone', { k: 'erp' }))).toEqual(BAD)
    expect(await phoneSays(null, await seal(phoneKey, LINK, 'pc', { k: 'erp' }))).toEqual(BAD)
    expect(await phoneSays({ k: 'erpNums', from: '2026-12-21', to: '2026-12-20' })).toEqual(BAD)
    expect(await pcSeals({ k: 'erpState', hospital: '가상 글자' })).toEqual({ type: 'phoneSeal', ask: 8, ok: false, code: 'E-PHONE-BAD' })
    // 청구메모 목록 · 진행은 이 Worker가 잠그지 않는다
    expect(await pcSeals({ k: 'list', day: '2026-12-20' })).toEqual({ type: 'phoneSeal', ask: 8, ok: false, code: 'E-PHONE-BAD' })
    expect(await pcSeals({ k: 'run', done: 1 })).toEqual({ type: 'phoneSeal', ask: 8, ok: false, code: 'E-PHONE-BAD' })
    expect(await uisPhoneJobs({ type: 'phoneOpen', ask: 9, key: '열쇠 아님' as unknown as CryptoKey, link: LINK, sealed: { iv: '', body: '' } })).toEqual({ ...BAD, ask: 9 })
  })
})

describe('AC-20007.3 Worker 입구', () => {
  function fakeWorker(reply: (job: UisPhoneJob) => UisPhoneReply | null) {
    const jobs: UisPhoneJob[] = []
    const worker = {
      onmessage: null as ((event: MessageEvent<UisPhoneReply>) => void) | null,
      onerror: null as (() => void) | null,
      onmessageerror: null,
      terminate: vi.fn(),
      postMessage(job: UisPhoneJob) {
        jobs.push(job)
        const data = reply(job)
        if (data) queueMicrotask(() => worker.onmessage?.({ data } as MessageEvent<UisPhoneReply>))
      },
    }
    return { worker, jobs }
  }
  const KEY = {} as CryptoKey
  const open = (ask: number): UisPhoneJob => ({ type: 'phoneOpen', ask, key: KEY, link: LINK, sealed: { iv: 'iv', body: 'body' } })
  const OK = (job: UisPhoneJob): UisPhoneReply => ({ type: 'phoneOpen', ask: job.ask, ok: true, cmd: { k: 'erp' } })

  it('AC-20007.3: 부탁마다 제 답을 받는다', async () => {
    const { worker, jobs } = fakeWorker(OK)
    const client = createUisPhoneClient(() => worker as unknown as Worker)
    const [a, b] = [client.nextAsk(), client.nextAsk()]
    expect(await Promise.all([client.ask(open(a)), client.ask(open(b))])).toEqual([OK(open(a)), OK(open(b))])
    expect(jobs).toEqual([open(a), open(b)])
  })

  it('AC-20007.3: Worker가 멈추면 기다리던 부탁은 번호로 끝나고(던지지 않음) 다음에는 새로 만든다', async () => {
    const dead = fakeWorker(() => null)
    const alive = fakeWorker(OK)
    const made = [dead.worker, alive.worker]
    const client = createUisPhoneClient(() => made.shift() as unknown as Worker)
    const waiting = client.ask(open(1))
    dead.worker.onerror?.()
    expect(await waiting).toEqual({ type: 'phoneOpen', ask: 1, ok: false, code: 'E-PHONE-LINK' })
    expect(dead.worker.terminate).toHaveBeenCalled()
    expect(await client.ask(open(2))).toMatchObject({ ok: true })
  })
})
