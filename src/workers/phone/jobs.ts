import { isYmd } from '@/lib/analytics/dates'
import { openSealed, seal, sha256Hex, signApproval, signErpApproval, toB64 } from '@/lib/phoneMemo/crypto'
import { MAX_ITEMS, readErpJob, readPcSay, readPhoneAsk } from '@/lib/phoneMemo/messages'
import type { PcSay, PhoneSealed } from '@/types/phoneMemo'

// 폰 Worker가 하는 일(specs/phone-memo design.md 5-3) [환자 자료 구역]. 네트워크 · console · 저장소 없음.
// 풀기(PC 글, AAD 쪽 pc) · 잠그기(폰 글, 쪽 phone) · 승인 서명(2-5). 열쇠는 화면이 IndexedDB에서 꺼낸 CryptoKey 손잡이를 그대로 받는다.
// 답은 모양 검사를 지난 값만, 오류는 번호만이다: 풀린 글 · 잠긴 글 · 받은 글을 오류에 싣지 않는다(AC-19114.4)

/** 이 Worker가 내는 오류 번호. 글은 lib/errors.ts(design.md 9절) */
export type PhoneWorkerCode = 'E-PHONE-BAD' | 'E-PHONE-LINK'
/** 승인할 한 사람: id = 내원 열쇠 해시, c = 내용 해시(design.md 2-4) */
export type ApproveItem = { id: string; c: string }

export type PhoneJob =
  | { type: 'open'; ask: number; key: CryptoKey; link: string; iv: string; body: string }
  | { type: 'seal'; ask: number; key: CryptoKey; link: string; msg: unknown }
  | { type: 'approve'; ask: number; key: CryptoKey; sign: CryptoKey; link: string; institution: string; day: string; items: ApproveItem[] }
  /** ERP 채우고 저장(specs/phone-erp 3절): job = 폰이 본 쪽지 글 그대로 */
  | { type: 'erpApprove'; ask: number; key: CryptoKey; sign: CryptoKey; link: string; institution: string; job: string }

export type PhoneJobReply = { ask: number; ok: true; say: PcSay } | { ask: number; ok: true; sealed: PhoneSealed } | { ask: number; ok: false; code: PhoneWorkerCode }

export type PhoneJobDeps = {
  /** 승인 때(밀리초). 시험은 고정한다 */
  now?: () => number
  /** 한 번 쓰는 값의 무작위 바이트 */
  random?: (size: number) => Uint8Array
}

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const LINK = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const HEX64 = /^[0-9a-f]{64}$/
// 기관기호: 서명 글의 한 줄이라 줄바꿈 · 빈칸 없는 글자만
const INSTITUTION = /^[0-9A-Za-z]{1,20}$/
const isLink = (x: unknown): x is string => typeof x === 'string' && LINK.test(x)
const isKey = (x: unknown): x is CryptoKey => typeof CryptoKey !== 'undefined' && x instanceof CryptoKey
/** 서수(UTF-16 단위) 비교: 도우미 string.CompareOrdinal과 같다 */
const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

class JobFail extends Error {}
function need(ok: boolean): void {
  if (!ok) throw new JobFail()
}

/** 켠 사람 목록 → 승인 목록 all("id:c", 서수 순). 1~500명, 같은 사람 두 번 없음 */
function allOf(items: unknown): string[] {
  need(Array.isArray(items) && items.length >= 1 && items.length <= MAX_ITEMS)
  const seen = new Set<string>()
  const all = (items as unknown[]).map((item) => {
    need(isObj(item) && Object.keys(item).every((key) => key === 'id' || key === 'c'))
    const { id, c } = item as Obj
    need(typeof id === 'string' && HEX64.test(id) && typeof c === 'string' && HEX64.test(c) && !seen.has(id))
    seen.add(id as string)
    return `${id}:${c}`
  })
  return all.sort(ordinal)
}

export function createPhoneJobs(deps: PhoneJobDeps = {}) {
  const now = deps.now ?? Date.now
  const random = deps.random ?? ((size: number) => crypto.getRandomValues(new Uint8Array(size)))

  async function run(job: PhoneJob): Promise<PhoneJobReply> {
    need(isKey(job.key) && isLink(job.link))
    switch (job.type) {
      case 'open': {
        need(typeof job.iv === 'string' && typeof job.body === 'string')
        const say = readPcSay(await openSealed(job.key, job.link, 'pc', { iv: job.iv, body: job.body }))
        need(say !== null)
        return { ask: job.ask, ok: true, say: say as PcSay }
      }
      case 'seal': {
        const msg = readPhoneAsk(job.msg)
        need(msg !== null)
        return { ask: job.ask, ok: true, sealed: await seal(job.key, job.link, 'phone', msg) }
      }
      case 'approve': {
        need(isKey(job.sign) && typeof job.day === 'string' && isYmd(job.day) && typeof job.institution === 'string' && INSTITUTION.test(job.institution))
        const all = allOf(job.items)
        const at = String(now())
        const nonce = toB64(random(16))
        const sig = await signApproval(job.sign, { link: job.link, institution: job.institution, at, nonce, all })
        // 보내기 전에 PC가 받는 모양과 같은지 한 번 더 본다
        const input = readPhoneAsk({ k: 'input', day: job.day, at, nonce, sig, all })
        need(input !== null)
        return { ask: job.ask, ok: true, sealed: await seal(job.key, job.link, 'phone', input) }
      }
      case 'erpApprove': {
        need(isKey(job.sign) && typeof job.institution === 'string' && INSTITUTION.test(job.institution) && readErpJob(job.job) !== null)
        const at = String(now())
        const nonce = toB64(random(16))
        const sig = await signErpApproval(job.sign, { link: job.link, institution: job.institution, at, nonce, job: job.job })
        // 쪽지 글은 다시 보내지 않는다: PC가 제가 보낸 글에서 같은 해시를 찾는다(AC-19403.3)
        const fill = readPhoneAsk({ k: 'erpFill', h: await sha256Hex(job.job), at, nonce, sig })
        need(fill !== null)
        return { ask: job.ask, ok: true, sealed: await seal(job.key, job.link, 'phone', fill) }
      }
      default:
        throw new JobFail()
    }
  }

  return async function phoneJobs(job: PhoneJob): Promise<PhoneJobReply> {
    const ask = isObj(job) && Number.isSafeInteger(job.ask) ? job.ask : 0
    try {
      need(isObj(job))
      return await run(job)
    } catch {
      // 틀린 열쇠 · 다른 짝 · 고친 글 · 모양이 틀린 글 · 서명 실패: 번호만
      return { ask, ok: false, code: 'E-PHONE-BAD' }
    }
  }
}
