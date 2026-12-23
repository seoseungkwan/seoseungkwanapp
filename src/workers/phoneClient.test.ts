import { describe, expect, it } from 'vitest'
import type { PhoneJob, PhoneJobReply } from './phone/jobs'
import { createPhoneClient } from './phoneClient'

// 폰 Worker 입구(specs/phone-erp TASK-1): 새 부탁 하나가 알맞은 모양으로 가고 잠긴 글만 돌아온다
function fakeWorker(reply: (job: PhoneJob) => PhoneJobReply) {
  const jobs: PhoneJob[] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<PhoneJobReply>) => void) | null,
    onerror: null,
    onmessageerror: null,
    terminate() {},
    postMessage(job: PhoneJob) {
      jobs.push(job)
      queueMicrotask(() => worker.onmessage?.({ data: reply(job) } as MessageEvent<PhoneJobReply>))
    },
  }
  return { worker: worker as unknown as Worker, jobs }
}
const KEY = {} as CryptoKey

describe('AC-19403.2 폰 Worker 입구: ERP 채우기 승인', () => {
  it('AC-19403.2 approveErp는 본 쪽지 글을 그대로 건네고 잠긴 글을 돌려준다', async () => {
    const { worker, jobs } = fakeWorker((job) => ({ ask: job.ask, ok: true, sealed: { iv: 'iv', body: 'body' } }))
    const client = createPhoneClient(() => worker)
    expect(await client.approveErp({ key: KEY, sign: KEY, link: 'link', institution: '12345678', job: '{"v":1}' })).toEqual({ iv: 'iv', body: 'body' })
    expect(jobs).toEqual([{ type: 'erpApprove', ask: 1, key: KEY, sign: KEY, link: 'link', institution: '12345678', job: '{"v":1}' }])
    client.close()
  })

  it('AC-19403.2 Worker가 거절하면 번호만 던진다', async () => {
    const { worker } = fakeWorker((job) => ({ ask: job.ask, ok: false, code: 'E-PHONE-BAD' }))
    await expect(createPhoneClient(() => worker).approveErp({ key: KEY, sign: KEY, link: 'l', institution: '1', job: '{}' })).rejects.toThrow('E-PHONE-BAD')
  })
})
