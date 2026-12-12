import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { KakaoDo, KakaoReply } from '@/types/kakao'
import { createHandler } from './handler'
import type { KakaoWorkerMessage } from './messages'

// 카톡알림 Worker 흐름(spec kakao-alimtalk REQ-11315, design.md 3-5). 가짜 포트(통로)·가짜 post(화면)로 handler를 바로 부른다.
// 답의 칸 하나하나는 lib/kakao/reply.test.ts가 본다. 여기서는 조각 모으기 → 검사 → 화면 메시지(표 번호마다 답 하나)만. 시험 자료는 모두 지어낸 값이다

const TAG = '0123456789abcdef'
const APPT = '3f2b8c1a-6789-4012-8345-67890123abcd'
const head = (what: KakaoDo) => ({ v: 1, kind: 'kakao', do: what })
const LINKED = { linked: true, pcTag: TAG, sender: '010-****-0000', test: '010-****-9999', sentToday: 3 }
const PEOPLE = {
  ...head('people'),
  people: [
    ['1042', '가상환자01', '010-****-1101', 'm'],
    ['76', '가상환자02', '', 'n'],
  ],
  kept: [[APPT, '010-****-7777']],
}
const PEOPLE_VIEW: KakaoReply = {
  do: 'people',
  people: [
    { chart: '1042', name: '가상환자01', mask: '010-****-1101', kind: 'm' },
    { chart: '76', name: '가상환자02', mask: '', kind: 'n' },
  ],
  kept: [{ apptId: APPT, mask: '010-****-7777' }],
}

const BAD = 'E-BRIDGE-BAD-REPLY'
const REJECTED = 'E-BRIDGE-REJECTED'

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))
// SHA-256은 스레드에서 돌아 틱만으로 재지 못하므로, 틱으로 안 오면 쉬며 기다린다
async function until(ready: () => boolean, label: string) {
  for (let i = 0; i < 2000; i++) {
    if (ready()) return
    await tick()
  }
  for (let i = 0; i < 80; i++) {
    if (ready()) return
    await sleep(25)
  }
  throw new Error(`기다린 일이 오지 않음: ${label}`)
}
const settle = async () => {
  for (let i = 0; i < 30; i++) await tick()
  await sleep(30)
}

type Port = { onPort(message: unknown): void }
// 통로 포트로 답 하나(chunk … end)
function deliver(to: Port, id: string, value: unknown, options: { chunks?: number; sha?: string; skipSeq?: boolean } = {}) {
  const text = JSON.stringify(value)
  const step = Math.max(1, Math.ceil(text.length / (options.chunks ?? 3)))
  let seq = 0
  for (let at = 0; at < text.length; at += step) {
    if (options.skipSeq && seq === 1) seq++
    to.onPort({ type: 'chunk', id, seq: seq++, data: text.slice(at, at + step) })
  }
  to.onPort({
    type: 'end',
    id,
    count: seq,
    bytes: Buffer.byteLength(text, 'utf8'),
    sha256: options.sha ?? createHash('sha256').update(text, 'utf8').digest('hex'),
  })
}

function harness() {
  const posted: KakaoWorkerMessage[] = []
  const handler = createHandler({ post: (message) => posted.push(message as KakaoWorkerMessage) })
  let tickets = 0

  async function ask(message: Record<string, unknown>) {
    const before = posted.length
    handler.onScreen(message)
    await until(() => posted.length > before, 'kakao 답')
    return posted[posted.length - 1]
  }
  // 화면 흐름: 스트림이 끝난 뒤 그 id를 실어 보낸다
  async function get(what: KakaoDo, reply: unknown, options?: Parameters<typeof deliver>[3]) {
    const ticket = ++tickets
    deliver(handler, `req-${ticket}`, reply, options)
    return ask({ type: 'kakao', ticket, do: what, targets: { id: `req-${ticket}` } })
  }
  return { handler, posted, ask, get }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('AC-11315.4 조각 → readKakaoReply → 화면 메시지', () => {
  it('AC-11315.4 · AC-11302.6: people 조각을 모아 사람 · 넣어 둔 번호(가린 글)를 표 번호와 함께 준다', async () => {
    const h = harness()
    expect(await h.get('people', PEOPLE, { chunks: 7 })).toEqual({ type: 'kakao', ticket: 1, ok: true, reply: PEOPLE_VIEW })
  })

  it.each<[KakaoDo, Record<string, unknown>]>([
    ['status', LINKED],
    ['link', { saved: true, ...LINKED }],
    ['ping', { ok: false, code: 'E-KAKAO-NET' }],
    ['keep', { ok: true }],
    ['send', { sent: false, arrived: false, type: null, code: 'E-KAKAO-LIMIT' }],
    ['talks', { code: 'E-KAKAO-NOKEY', channels: [], templates: [] }], // AC-11325.1
    ['talk', { sent: true, arrived: true, type: 'ATA', code: null }], // AC-11325.5
  ])('AC-11315.4: %s 답은 정한 칸만 준다(거절 번호는 답 안의 code 그대로)', async (what, fields) => {
    const h = harness()
    expect(await h.get(what, { ...head(what), ...fields })).toEqual({ type: 'kakao', ticket: 1, ok: true, reply: { do: what, ...fields } })
  })

  it('AC-11315.4: 화면 메시지가 조각보다 먼저 와도 기다려 답한다', async () => {
    const h = harness()
    h.handler.onScreen({ type: 'kakao', ticket: 5, do: 'people', targets: { id: 'req-late' } })
    await settle()
    expect(h.posted).toEqual([])
    deliver(h.handler, 'req-late', PEOPLE)
    await until(() => h.posted.length > 0, 'people 답')
    expect(h.posted).toEqual([{ type: 'kakao', ticket: 5, ok: true, reply: PEOPLE_VIEW }])
  })

  it('AC-11315.4: 여러 물음이 겹쳐도 하나도 버리지 않고 표 번호마다 답이 하나씩이다(차트 100개씩 나눠 묻기 · 보낸 결과)', async () => {
    const h = harness()
    const sent = { sent: true, arrived: true, type: 'LMS', code: null }
    h.handler.onScreen({ type: 'kakao', ticket: 1, do: 'people', targets: { id: 'req-a' } })
    h.handler.onScreen({ type: 'kakao', ticket: 2, do: 'people', targets: { id: 'req-b' } })
    h.handler.onScreen({ type: 'kakao', ticket: 3, do: 'send', targets: { id: 'req-c' } })
    deliver(h.handler, 'req-c', { ...head('send'), ...sent })
    deliver(h.handler, 'req-b', { ...head('people'), people: [], kept: [] })
    deliver(h.handler, 'req-a', PEOPLE)
    await until(() => h.posted.length >= 3, '세 답')
    await settle()
    expect([...h.posted].sort((a, b) => a.ticket - b.ticket)).toEqual([
      { type: 'kakao', ticket: 1, ok: true, reply: PEOPLE_VIEW },
      { type: 'kakao', ticket: 2, ok: true, reply: { do: 'people', people: [], kept: [] } },
      { type: 'kakao', ticket: 3, ok: true, reply: { do: 'send', ...sent } },
    ])
  })
})

describe('AC-11315.4 틀린 답은 내용 없이 번호만', () => {
  it.each<[string, KakaoDo, unknown]>([
    ['이름에 전체 전화번호', 'people', { ...PEOPLE, people: [...PEOPLE.people, ['587', '가상환자03 010-1234-1103', '010-****-1103', 'm']] }],
    ['가린 번호 자리에 전체 번호', 'people', { ...PEOPLE, kept: [[APPT, '01012347777']] }],
    ['시험 번호가 전체 번호', 'status', { ...head('status'), ...LINKED, test: '010-1234-9999' }],
    ['모르는 칸', 'keep', { ...head('keep'), ok: true, phone: '01012347777' }],
    ['물은 일과 다른 답', 'status', PEOPLE],
    ['다른 kind', 'people', { ...PEOPLE, kind: 'calfind' }],
    ['배열', 'people', []],
  ])('AC-11315.4: %s → E-BRIDGE-BAD-REPLY이고 다른 줄도 안 준다', async (_label, what, reply) => {
    const h = harness()
    expect(await h.get(what, reply)).toEqual({ type: 'kakao', ticket: 1, ok: false, code: BAD })
    expect(h.posted).toHaveLength(1)
  })

  it.each([{ skipSeq: true }, { sha: '0'.repeat(64) }])('AC-11315.4: 조각이 빠지거나 지문이 다르면(%j) E-BRIDGE-BAD-REPLY', async (options) => {
    const h = harness()
    expect(await h.get('people', PEOPLE, options)).toEqual({ type: 'kakao', ticket: 1, ok: false, code: BAD })
  })

  it('AC-11315.4: 조각이 60초 안에 끝나지 않으면 E-BRIDGE-BAD-REPLY', async () => {
    vi.useFakeTimers()
    const h = harness()
    h.handler.onScreen({ type: 'kakao', ticket: 1, do: 'people', targets: { id: 'req-slow' } })
    await vi.advanceTimersByTimeAsync(59_000)
    expect(h.posted).toEqual([])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(h.posted).toEqual([{ type: 'kakao', ticket: 1, ok: false, code: BAD }])
  })

  it('AC-11302.6: 이어지지 않았거나 거절된 스트림({code})이면 사람 없이 그 번호만 준다(화면은 비트 PC에서 보여요)', async () => {
    const h = harness()
    for (const code of ['E-BRIDGE-DISCONNECTED', 'E-HELPER-BAD-MESSAGE', 'E-BIT-IN-USE']) {
      expect(await h.ask({ type: 'kakao', ticket: 9, do: 'people', targets: { code } })).toEqual({ type: 'kakao', ticket: 9, ok: false, code })
    }
  })

  it('AC-11315.4: 통로 abort는 그 번호, 번호 모양이 아닌 글(환자 값이 섞일 수 있음)은 E-BRIDGE-BAD-REPLY', async () => {
    const h = harness()
    h.handler.onPort({ type: 'abort', id: 'req-x', code: 'E-BIT-IN-USE' })
    expect(await h.ask({ type: 'kakao', ticket: 1, do: 'people', targets: { id: 'req-x' } })).toEqual({ type: 'kakao', ticket: 1, ok: false, code: 'E-BIT-IN-USE' })
    h.handler.onPort({ type: 'abort', id: 'req-y', code: '가상환자01 1042 읽기 실패' })
    expect(await h.ask({ type: 'kakao', ticket: 2, do: 'people', targets: { id: 'req-y' } })).toEqual({ type: 'kakao', ticket: 2, ok: false, code: BAD })
    expect(JSON.stringify(h.posted)).not.toMatch(/가상환자|1042/)
  })

  it.each([
    ['do 없음', { type: 'kakao', ticket: 1, targets: { id: 'req-x' } }],
    ['모르는 do', { type: 'kakao', ticket: 1, do: 'balance', targets: { id: 'req-x' } }],
    ['물려받은 이름의 do', { type: 'kakao', ticket: 1, do: 'toString', targets: { id: 'req-x' } }],
    ['targets 없음', { type: 'kakao', ticket: 1, do: 'status' }],
    ['targets id 빈 글', { type: 'kakao', ticket: 1, do: 'status', targets: { id: '' } }],
    ['targets 번호 모양 아님', { type: 'kakao', ticket: 1, do: 'status', targets: { code: '읽기 실패' } }],
  ])('AC-11315.4: 화면 메시지가 틀리면(%s) E-BRIDGE-REJECTED', async (_label, message) => {
    const h = harness()
    expect(await h.ask(message)).toEqual({ type: 'kakao', ticket: 1, ok: false, code: REJECTED })
  })

  it('AC-11315.4: 모르는 메시지 · 표 번호 없는 물음에는 답하지 않고 Worker가 멈추지 않는다', async () => {
    const h = harness()
    for (const message of [null, 'kakao', 7, { type: 'nope' }, { type: 'bridge-port' }]) h.handler.onScreen(message)
    for (const ticket of [undefined, '1', 1.5, Number.NaN]) h.handler.onScreen({ type: 'kakao', ticket, do: 'status', targets: { code: 'E-BIT-IN-USE' } })
    for (const message of [null, { type: 'chunk' }, { type: 'end', id: 'req-z' }, { type: 'sent', ticket: 1, ok: true }]) h.handler.onPort(message)
    await settle()
    expect(h.posted).toEqual([])
    expect(await h.get('people', PEOPLE)).toEqual({ type: 'kakao', ticket: 1, ok: true, reply: PEOPLE_VIEW })
  })
})

describe('AC-11315.4 Worker 입구(kakao.worker.ts)', () => {
  it('AC-11315.4: bridge-port로 받은 포트의 조각과 화면 물음을 handler에 잇는다', async () => {
    const posted: unknown[] = []
    const scope: { onmessage: ((event: unknown) => void) | null; postMessage(message: unknown): void } = {
      onmessage: null,
      postMessage: (message) => posted.push(message),
    }
    vi.stubGlobal('self', scope)
    await import('../kakao.worker')
    const port: { onmessage: ((event: unknown) => void) | null } = { onmessage: null }
    scope.onmessage!({ data: { type: 'bridge-port' }, ports: [] }) // 포트 없는 것은 넘어간다
    scope.onmessage!({ data: { type: 'bridge-port' }, ports: [port] })
    deliver({ onPort: (data) => port.onmessage!({ data }) }, 'req-1', PEOPLE)
    scope.onmessage!({ data: { type: 'kakao', ticket: 1, do: 'people', targets: { id: 'req-1' } }, ports: [] })
    await until(() => posted.length > 0, 'Worker 답')
    expect(posted).toEqual([{ type: 'kakao', ticket: 1, ok: true, reply: PEOPLE_VIEW }])
  })
})
