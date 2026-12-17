import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'
import { REVISIT_COLUMNS, REVISIT_RRN } from '@/lib/patients/revisit'
import type { ExcelMessage, PatientsWorkerMessage, RecallRecord, RevisitGcalAppt, RevisitGcalRow, RevisitGcalView } from '@/types/patients'
import type { StoreFile, TargetsFile, TargetsReply } from '../../../fixtures/patients/make-fake-patients'
import { RECALL_DEFAULTS } from '@/lib/patients/recall'
import { createHandler } from './handler'
import { MAX_STORE_BYTES, mergeRecall } from './jobs'

// 계산이 번호 없는 오류를 던지는 사례(원본의 TypeError 같은 것)를 짚으려고 켤 수 있게 감싼다. 평소에는 진짜 계산이다
const boom = vi.hoisted(() => ({ followup: false, recall: false, gcal: false }))
// 구글 예약 명단 줄 만들기도 같은 까닭으로 감싼다(spec revisit-gcal AC-9007.1 '만들다 던지면')
vi.mock('@/lib/patients/revisitGcal', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/patients/revisitGcal')>()
  return {
    ...real,
    buildGcalView: (...args: Parameters<typeof real.buildGcalView>) => {
      if (boom.gcal) throw new TypeError('가상환자01 010-0000-0101')
      return real.buildGcalView(...args)
    },
  }
})
vi.mock('./jobs', async (importOriginal) => {
  const real = await importOriginal<typeof import('./jobs')>()
  return {
    ...real,
    buildFollowup: (...args: Parameters<typeof real.buildFollowup>) => {
      if (boom.followup) throw new TypeError('가상환자01 010-0000-0101')
      return real.buildFollowup(...args)
    },
    mergeRecall: (...args: Parameters<typeof real.mergeRecall>) => {
      if (boom.recall) throw new TypeError('가상환자01 010-0000-0101')
      return real.mergeRecall(...args)
    },
  }
})

// handler 안의 조각 모으기를 그대로 쓰되, 시험이 남은 요청 수(메모리)를 볼 수 있게 잡아 둔다
const assemblers = vi.hoisted(() => ({ last: null as { discardUntaken(): number } | null }))
vi.mock('./assemble', async (importOriginal) => {
  const real = await importOriginal<typeof import('./assemble')>()
  return {
    ...real,
    createAssembler: () => {
      const assembler = real.createAssembler()
      assemblers.last = assembler
      return assembler
    },
  }
})
const heldRequests = () => assemblers.last!.discardUntaken()

// Worker 메시지 전체 흐름(AC-604.3·604.4·604.6·604.8). 가짜 포트·가짜 post로 부른다. 시험은 진짜 시각을 기다리지 않는다

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const fake = <T>(name: string): T => JSON.parse(readFileSync(join(ROOT, 'fixtures/patients/fake', name), 'utf8')) as T

const FOLLOWUP = fake<TargetsFile>('targets-followup.json')
const INJECTION = fake<TargetsFile>('targets-injection.json')
const FIRST = fake<StoreFile>('store-first.json').contact
// 열쇠가 바뀐 F/U 표시는 92일보다 오래된 날로 둔다: 92일 안의 지난 예정은 예정 인원의 이름 명단 때문에 남는다(spec fu-missed AC-15503.2)
const MARKED = JSON.parse(JSON.stringify(fake<StoreFile>('store-marked.json').contact).replace('f|V0000|900101|2026-10-01', 'f|V0000|900101|2026-07-01')) as StoreFile['contact']
const TODAY = FOLLOWUP.today

const KEY_A = 'f|V0401|900101|2026-11-03'
const KEY_B = 'f|V0402|900102|2026-11-03'
const KEY_C = 'r|cartilage|900201|2026-11-02'

const CODE = /^E-[A-Z0-9]+(?:-[A-Z0-9]+)*$/

type Sent = { type: string; ticket: number | string; cmd: string; payload: string }
type Saved = { contact: { v: number; marks: Record<string, string>; recall: { from: string | null; readThrough: string | null; records: RecallRecord[] } } }

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))
// 정한 일이 올 때까지 기다린다. 큰 자료의 SHA-256은 스레드에서 돌아 틱으로 재지 못하므로, 틱으로 안 오면 쉬며 기다린다(가짜 시계와 상관없음)
async function until(ready: () => boolean, label: string) {
  for (let i = 0; i < 2000; i++) {
    if (ready()) return
    await tick()
  }
  for (let i = 0; i < 600; i++) {
    if (ready()) return
    await sleep(50)
  }
  throw new Error(`기다린 일이 오지 않음: ${label}`)
}
const settle = async () => {
  for (let i = 0; i < 20; i++) await tick()
}

function harness() {
  const posted: PatientsWorkerMessage[] = []
  const sent: Sent[] = []
  const handler = createHandler({ post: (message) => posted.push(message as PatientsWorkerMessage) })
  handler.setPort({ postMessage: (message) => sent.push(message as Sent) })
  let nextId = 0

  const all = <T extends PatientsWorkerMessage['type']>(type: T) =>
    posted.filter((message): message is Extract<PatientsWorkerMessage, { type: T }> => message.type === type)
  const last = <T extends PatientsWorkerMessage['type']>(type: T) => {
    const list = all(type)
    if (!list.length) throw new Error(`메시지 없음: ${type}`)
    return list[list.length - 1]
  }

  // 통로 포트로 답 하나를 보낸다(chunk … end)
  function deliver(id: string, value: unknown, chunks = 2) {
    const text = JSON.stringify(value)
    const step = Math.ceil(text.length / chunks)
    let seq = 0
    for (let at = 0; at < text.length; at += step) handler.onPort({ type: 'chunk', id, seq: seq++, data: text.slice(at, at + step) })
    handler.onPort({
      type: 'end',
      id,
      count: seq,
      bytes: Buffer.byteLength(text, 'utf8'),
      sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
    })
  }

  const newId = () => `req-${++nextId}`

  // store.load {contact: true}의 답을 그대로 보낸다(도우미 0.3.0은 {contact: {…}})
  async function storedReply(reply: unknown) {
    const id = newId()
    const before = all('stored').length
    deliver(id, reply)
    handler.onScreen({ type: 'stored', id })
    await until(() => all('stored').length > before, 'stored')
    return last('stored')
  }

  const stored = (contact: unknown) => storedReply({ contact })

  async function storedAbort(code: string) {
    const id = newId()
    const before = all('stored').length
    handler.onPort({ type: 'abort', id, code })
    handler.onScreen({ type: 'stored', id })
    await until(() => all('stored').length > before, 'stored')
    return last('stored')
  }

  async function piece(reply: TargetsReply | Record<string, unknown>, asked?: { kind: string; from: string; to: string }) {
    const id = newId()
    const r = reply as TargetsReply
    deliver(id, reply)
    handler.onScreen({ type: 'piece', id, kind: asked?.kind ?? r.kind, from: asked?.from ?? r.from, to: asked?.to ?? r.to })
    await until(() => all('piece').some((m) => m.id === id), 'piece')
    return all('piece').find((m) => m.id === id)!
  }

  async function pieces(replies: TargetsReply[]) {
    for (const reply of replies) await piece(reply)
  }

  const plan = () => {
    handler.onScreen({ type: 'plan', today: TODAY })
    return last('plan')
  }

  // 명단 뒤에 더 읽는 지난 조각 둘(진료가 없는 기간). 다 와야 F/U 표시를 지운다(spec plan-count AC-14905.4)
  async function readPast() {
    const [{ kind, chart, rx }] = FOLLOWUP.pieces
    for (const range of last('plan').past!) {
      const id = newId()
      deliver(id, { v: 1, kind, ...range, chart: [chart[0]], rx: [rx[0]] })
      handler.onScreen({ type: 'past', id, ...range })
      await until(() => all('past').some((m) => m.id === id), 'past')
    }
    expect(all('past').every((m) => m.ok)).toBe(true)
  }

  // build를 보내고 views가 오거나 store.save가 나갈 때까지 기다린다
  async function build() {
    const views = all('views').length
    const saves = sent.length
    handler.onScreen({ type: 'build', today: TODAY })
    await until(() => all('views').length > views || sent.length > saves, 'build')
  }

  const sentOk = (index: number) => handler.onPort({ type: 'sent', ticket: sent[index].ticket, ok: true })
  const sentFail = (index: number, code?: string) => handler.onPort({ type: 'sent', ticket: sent[index].ticket, ok: false, code })
  const saved = (index: number) => JSON.parse(sent[index].payload) as Saved

  // 탭 열기: plan → 저장 불러오기 → F/U 조각 → 그 달의 정기 주사 조각 → build → 저장 답
  async function open(contact: unknown = FIRST) {
    plan()
    const load = await stored(contact)
    await pieces(FOLLOWUP.pieces)
    await pieces(INJECTION.pieces.filter((p) => load.recall.some((r) => r.from === p.from && r.to === p.to)))
    const saves = sent.length
    await build()
    if (sent.length > saves) {
      sentOk(saves)
      await until(() => all('views').length > 0, 'views')
    }
  }

  return { handler, posted, sent, all, last, deliver, newId, stored, storedReply, storedAbort, piece, pieces, plan, readPast, build, sentOk, sentFail, saved, open }
}

// 화면으로 가는 메시지에 보낼 글자·조각이 없다
const FORBIDDEN_KEYS = new Set(['payload', 'data', 'chunk', 'sha256', 'ticket', 'marks', 'rx'])
function expectNoRawText(posted: PatientsWorkerMessage[]) {
  const walk = (value: unknown, index: number) => {
    if (Array.isArray(value)) value.forEach((v) => walk(v, index))
    else if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) {
        expect(FORBIDDEN_KEYS.has(key), `메시지 ${index}`).toBe(false)
        // 쌓인 기록은 건수(coverage.records)로만 나간다
        if (key === 'records') expect(typeof inner, `메시지 ${index}`).toBe('number')
        walk(inner, index)
      }
    }
  }
  posted.forEach((message, index) => {
    walk(message, index)
    const text = JSON.stringify(message)
    // 조각·저장 글자의 모양이 글자로도 없다
    expect(text.includes('"contact":') || text.includes('\\"contact\\"') || text.includes('"chart":[['), `메시지 ${index}`).toBe(false)
  })
}

// 실패로 가는 메시지에는 번호뿐이다(이름·전화·차트번호·증상 글이 없다)
function expectCodesOnly(message: unknown) {
  const text = JSON.stringify(message)
  expect(/가상환자|010-0000|9\d{5}/.test(text), '오류 메시지에 환자 값').toBe(false)
}

const rowOf = <T extends { key: string }>(rows: T[], key: string) => {
  const row = rows.find((r) => r.key === key)
  if (!row) throw new Error('줄 없음')
  return row
}

describe('전체 흐름', () => {
  it('AC-604.3 plan → stored → piece × n → build: 저장 전이면 정기 주사 조각 목록은 null이다', async () => {
    const h = harness()
    const plan = h.plan()
    expect(plan.followup).toEqual(FOLLOWUP.pieces.map((p) => ({ from: p.from, to: p.to })))
    expect(plan.recall).toBeNull()
    const load = await h.stored(FIRST)
    expect(load.ok).toBe(true)
    expect(load.code).toBeUndefined()
    expect(load.recall).toEqual(INJECTION.pieces.map((p) => ({ from: p.from, to: p.to })))
  })

  it('AC-2401.3 plan 답의 F/U 조각은 오늘 포함 30일 하나이고, 그 조각으로 만든 F/U 보기 모양이 나온다', async () => {
    const h = harness()
    expect(h.plan().followup).toEqual([{ from: '2026-10-04', to: TODAY }])
    await h.stored(FIRST)
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    const views = h.last('views')
    expect(views.codes).toEqual({})
    expect(views.followup?.read).toEqual({ from: '2026-10-04', to: TODAY })
    expect(views.followup?.rows.map((r) => r.chart)).toEqual(['900106', '900104', '900101', '900102', '900103', '900108', '900105'])
    expect(views.followup?.undecided.map((r) => r.chart)).toEqual(['900107'])
  })

  it('AC-604.3 store.load가 먼저 끝났으면 plan 답에 정기 주사 조각이 있다', async () => {
    const h = harness()
    const load = await h.stored(MARKED)
    expect(load).toMatchObject({ ok: true, recall: [] })
    expect(h.plan().recall).toEqual([
      { from: '2026-10-01', to: '2026-10-31' },
      { from: '2026-11-01', to: TODAY },
    ])
  })

  it('AC-604.3 조각 답은 id로 짝짓고 조각 글자가 없다', async () => {
    const h = harness()
    h.plan()
    const reply = await h.piece(FOLLOWUP.pieces[0])
    expect(Object.keys(reply).sort()).toEqual(['id', 'ok', 'type'])
    expect(reply.ok).toBe(true)
  })

  it('AC-604.3 end보다 piece 알림이 먼저 와도 기다렸다 답한다', async () => {
    const h = harness()
    h.plan()
    const p = FOLLOWUP.pieces[0]
    h.handler.onScreen({ type: 'piece', id: 'early', kind: p.kind, from: p.from, to: p.to })
    await settle()
    expect(h.all('piece')).toHaveLength(0)
    h.deliver('early', p)
    await until(() => h.all('piece').length === 1, 'piece')
    expect(h.last('piece')).toEqual({ type: 'piece', id: 'early', ok: true })
  })

  it('AC-604.3 build: 두 보기 모양과 건수를 보내고, 기록이 바뀌었으면 views 전에 store.save를 먼저 보낸다', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces)
    await h.build()
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]).toMatchObject({ type: 'send', cmd: 'store.save' })
    expect(Object.keys(h.sent[0]).sort()).toEqual(['cmd', 'payload', 'ticket', 'type'])
    await settle()
    expect(h.all('views')).toHaveLength(0)

    h.sentOk(0)
    const views = h.last('views')
    expect(views.followup?.rows).toHaveLength(7)
    expect(views.followup?.marksLoaded).toBe(true)
    expect(views.recall?.rows).toHaveLength(6)
    expect(views.recall?.coverage.trimmed).toBe(0)
    expect(views.counts).toEqual({ followup_left: 2, injection_left: 3 })
    expect(views.codes).toEqual({})
  })

  it('AC-604.6 저장 글자는 {contact: {v: 1, marks, recall}}이고 합친 기록이 들어 있다', async () => {
    const h = harness()
    await h.open()
    const { contact } = h.saved(0)
    expect(contact.v).toBe(1)
    expect(contact.marks).toEqual({})
    expect(contact.recall.readThrough).toBe(TODAY)
    expect(contact.recall.from).toBe('2026-04-01')
    expect(contact.recall.records.length).toBeGreaterThan(5)
  })

  it('AC-604.3 기록이 그대로면 다시 build해도 store.save를 보내지 않고 views만 보낸다', async () => {
    const h = harness()
    await h.open()
    const views = h.all('views').length
    await h.build()
    await settle()
    expect(h.sent).toHaveLength(1)
    expect(h.all('views')).toHaveLength(views + 1)
  })

  it('AC-604.6·AC-604.7 저장해 둔 표시: 열쇠가 그대로면 남고, 바뀌었으면 저장 때 빠진다', async () => {
    const h = harness()
    await h.open(MARKED)
    const views = h.last('views')
    expect(rowOf(views.followup!.rows, KEY_A).contacted).toBe(true)
    expect(rowOf(views.recall!.rows, 'r|vitamin-d|900301|2025-04-10').contacted).toBe(true)
    expect(views.counts).toEqual({ followup_left: 1, injection_left: 2 })
    // F/U 표시는 92일을 다 읽기 전에는 지우지 않는다(spec plan-count AC-14905.4)
    expect(h.saved(0).contact.marks).toEqual({ [KEY_A]: '2026-11-01', 'f|V0000|900101|2026-07-01': '2026-09-30', 'r|vitamin-d|900301|2025-04-10': '2025-04-11' })
    await h.readPast()
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    expect(h.saved(1).contact.marks).toEqual({ [KEY_A]: '2026-11-01', [KEY_B]: TODAY, 'r|vitamin-d|900301|2025-04-10': '2025-04-11' })
  })

  it('AC-604.6 정기 주사 기록을 합쳐 저장해도 내일 오실 F/U 줄의 연락함 표시가 남는다', async () => {
    const h = harness()
    await h.open(MARKED)
    expect(h.saved(0).contact.marks[KEY_A]).toBe('2026-11-01')
  })

  it('AC-604.3 화면 메시지에는 어느 단계에서도 보낼 글자·조각이 없다', async () => {
    const h = harness()
    await h.open()
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.sentOk(1)
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    h.sentFail(2, 'E-STORE-FAILED')
    h.handler.onScreen({ type: 'filter', tool: 'followup', filters: { kind: '', includeCond: false, includePast: false } })
    h.handler.onScreen({ type: 'filter', tool: 'recall', filters: { from: TODAY, to: '2026-12-02', overdue: true } })
    expect(h.posted.length).toBeGreaterThan(10)
    expect(h.sent.length).toBe(3)
    expectNoRawText(h.posted)
    // 보낸 글자가 화면 메시지 어디에도 없다
    const screen = JSON.stringify(h.posted)
    for (const save of h.sent) expect(screen.includes(save.payload)).toBe(false)
  })

  it('AC-604.3 문자로 온 답 하나가 잘못돼도(SHA 다름) 그 종류만 실패한다', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    const p = FOLLOWUP.pieces[0]
    const text = JSON.stringify(p)
    h.handler.onPort({ type: 'chunk', id: 'bad', seq: 0, data: text })
    h.handler.onPort({ type: 'end', id: 'bad', count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: '0'.repeat(64) })
    h.handler.onScreen({ type: 'piece', id: 'bad', kind: p.kind, from: p.from, to: p.to })
    await until(() => h.all('piece').length === 1, 'piece')
    expect(h.last('piece')).toEqual({ type: 'piece', id: 'bad', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
  })
})

describe('종류마다 따로', () => {
  async function loaded(h: ReturnType<typeof harness>) {
    h.plan()
    await h.stored(FIRST)
  }

  it('AC-604.3 F/U 조각 하나가 abort면 F/U만 null이고 정기 주사는 보인다', async () => {
    const h = harness()
    await loaded(h)
    await h.pieces(FOLLOWUP.pieces.slice(1))
    const first = FOLLOWUP.pieces[0]
    h.handler.onPort({ type: 'abort', id: 'gone', code: 'E-BIT-READ-FAILED' })
    h.handler.onScreen({ type: 'piece', id: 'gone', kind: first.kind, from: first.from, to: first.to })
    await until(() => h.all('piece').some((m) => m.id === 'gone'), 'piece')
    expect(h.all('piece').find((m) => m.id === 'gone')).toEqual({ type: 'piece', id: 'gone', ok: false, code: 'E-BIT-READ-FAILED' })
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    const views = h.last('views')
    expect(views.followup).toBeNull()
    expect(views.codes).toEqual({ followup: 'E-BIT-READ-FAILED' })
    expect(views.recall?.rows).toHaveLength(6)
    expect(views.counts).toBeNull()
    // F/U 47 표가 없으니 기록의 전화로 보인다
    expect(rowOf(views.recall!.rows, 'r|vitamin-d|900101|2026-09-10').phone).toBe('010-0000-9101')
  })

  it('AC-604.3 정기 주사 조각 하나가 실패하면 정기 주사만 null이고 F/U는 보이며 저장하지 않는다', async () => {
    const h = harness()
    await loaded(h)
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces.slice(1))
    const first = INJECTION.pieces[0]
    h.handler.onPort({ type: 'abort', id: 'gone', code: 'E-BIT-READ-FAILED' })
    h.handler.onScreen({ type: 'piece', id: 'gone', kind: first.kind, from: first.from, to: first.to })
    await until(() => h.all('piece').some((m) => m.id === 'gone'), 'piece')
    await h.build()
    await settle()
    const views = h.last('views')
    expect(views.recall).toBeNull()
    expect(views.codes).toEqual({ recall: 'E-BIT-READ-FAILED' })
    expect(views.followup?.rows).toHaveLength(7)
    expect(views.followup?.marksLoaded).toBe(true)
    expect(views.counts).toBeNull()
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.3 스트림이 거절돼 id가 없으면 화면이 번호를 알려 그 종류만 실패한다', async () => {
    const h = harness()
    await loaded(h)
    const first = FOLLOWUP.pieces[0]
    h.handler.onScreen({ type: 'piece', kind: first.kind, from: first.from, to: first.to, code: 'E-BRIDGE-DISCONNECTED' })
    expect(h.last('piece')).toEqual({ type: 'piece', id: null, ok: false, code: 'E-BRIDGE-DISCONNECTED' })
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    expect(h.last('views').codes).toEqual({ followup: 'E-BRIDGE-DISCONNECTED' })
    expect(h.last('views').followup).toBeNull()
  })

  it('AC-604.3 화면이 준 번호가 번호 모양이 아니면 그대로 넘기지 않는다', async () => {
    const h = harness()
    await loaded(h)
    const first = FOLLOWUP.pieces[0]
    h.handler.onScreen({ type: 'piece', kind: first.kind, from: first.from, to: first.to, code: '가상환자01' })
    expect(h.last('piece').code).toBe('E-BRIDGE-BAD-REPLY')
  })

  it('AC-604.3 F/U 조각을 다 안 부르고 build하면 F/U만 null(반쪽 자료를 쓰지 않는다)', async () => {
    const h = harness()
    await loaded(h)
    await h.pieces(FOLLOWUP.pieces.slice(0, -1)) // 마지막 F/U 조각을 부르지 않는다(조각이 하나면 하나도 안 부른다)
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    expect(h.last('views').followup).toBeNull()
    expect(h.last('views').codes).toEqual({ followup: 'E-BRIDGE-BAD-REPLY' })
    expect(h.last('views').recall).not.toBeNull()
  })

  it('AC-604.3 정기 주사 조각을 다 안 부르고 build하면 정기 주사만 null이고 저장하지 않는다', async () => {
    const h = harness()
    await loaded(h)
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces.slice(0, -1))
    await h.build()
    await settle()
    expect(h.last('views').recall).toBeNull()
    expect(h.last('views').codes).toEqual({ recall: 'E-BRIDGE-BAD-REPLY' })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.3 물어본 기간과 다른 답은 그 조각 실패(다른 달 자료를 쓰지 않는다)', async () => {
    const h = harness()
    await loaded(h)
    // 계획에 없는 기간(계획 바로 앞 30일)으로 물은 답
    const reply = await h.piece(FOLLOWUP.pieces[0], { kind: 'followup', from: '2026-09-04', to: '2026-10-03' })
    expect(reply).toMatchObject({ ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    await h.build()
    expect(h.last('views').codes.followup).toBe('E-BRIDGE-BAD-REPLY')
  })

  it.each([
    ['null 줄', (p: TargetsReply) => ({ ...p, chart: [p.chart[0], null] })],
    ['null 칸', (p: TargetsReply) => ({ ...p, rx: [p.rx[0], [null]] })],
    ['칸 이름 틀림', (p: TargetsReply) => ({ ...p, chart: [['이름']] })],
  ])('AC-604.3 F/U 조각 모양이 틀리면(%s) 그 종류만 번호로 끝나고 Worker가 산다', async (_id, broken) => {
    const h = harness()
    await loaded(h)
    const reply = await h.piece(broken(FOLLOWUP.pieces[FOLLOWUP.pieces.length - 1]))
    expect(reply).toMatchObject({ ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    const views = h.last('views')
    expect(views.followup).toBeNull()
    expect(views.recall).not.toBeNull()
    expect(views.codes).toEqual({ followup: 'E-BRIDGE-BAD-REPLY' })
  })

  it('AC-604.3 원본이 멈추는 F/U 자료면 E-PATIENTS-SOURCE이고 환자 값이 없다', async () => {
    const h = harness()
    await loaded(h)
    const head = FOLLOWUP.pieces[0]
    const conflict = {
      ...head,
      chart: [head.chart[0], ['V9', '900101', '가상환자01', '1주 뒤 f/u', '2026-07-10'], ['V9', '900102', '가상환자02', '1주 뒤 f/u', '2026-07-10']],
    }
    await h.piece(conflict)
    await h.pieces(FOLLOWUP.pieces.slice(1))
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    const views = h.last('views')
    expect(views.followup).toBeNull()
    expect(views.codes).toEqual({ followup: 'E-PATIENTS-SOURCE' })
    expect(views.recall?.rows).toHaveLength(6)
    expectCodesOnly(views.codes)
  })

  it('AC-604.3 원본이 멈추는 정기 주사 자료면 E-PATIENTS-SOURCE이고 F/U는 그대로다', async () => {
    const h = harness()
    await loaded(h)
    await h.pieces(FOLLOWUP.pieces)
    const april = INJECTION.pieces[0]
    const conflict = {
      ...april,
      chart: [april.chart[0], ['V9', '900201', '가상환자21', '아라간 1차', '2026-04-18'], ['V9', '900202', '가상환자22', '아라간 1차', '2026-04-18']],
    }
    await h.piece(conflict)
    await h.pieces(INJECTION.pieces.slice(1))
    await h.build()
    await settle()
    const views = h.last('views')
    expect(views.recall).toBeNull()
    expect(views.codes).toEqual({ recall: 'E-PATIENTS-SOURCE' })
    expect(views.followup?.rows).toHaveLength(7)
    expect(h.sent).toHaveLength(0)
  })

  it('AC-2201.5 F/U·정기 주사 조각마다 끝에 도우미 83 총계 줄이 있어도 오류 없이 총계 줄 없는 답과 같은 보기 모양이다', async () => {
    // 도우미가 보내는 총계 줄: 【 총 계 】 글자가 있던 No 칸은 빠지고 차트번호 칸에 건수만 남는다(patients-total-row)
    const withTotal = (p: TargetsReply): TargetsReply => ({ ...p, chart: [...p.chart, p.chart[0].map((name) => (name === '차트번호' ? '1,295건' : ''))] })
    const run = async (map: (p: TargetsReply) => TargetsReply) => {
      const h = harness()
      await loaded(h)
      await h.pieces(FOLLOWUP.pieces.map(map))
      await h.pieces(INJECTION.pieces.map(map))
      const saves = h.sent.length
      await h.build()
      // 정기 주사가 멈추면 저장하지 않는다(그때는 views가 바로 온다)
      if (h.sent.length > saves) h.sentOk(saves)
      await until(() => h.all('views').length > 0, 'views')
      return h.last('views')
    }
    const plain = await run((p) => p)
    const totaled = await run(withTotal)
    expect(totaled.codes).toEqual({})
    expect('reasons' in totaled).toBe(false)
    expect(totaled.followup?.rows).toHaveLength(7)
    expect(totaled.recall?.rows).toHaveLength(6)
    expect(totaled).toEqual(plain)
  })

  describe('E-PATIENTS-SOURCE의 이유 낱말(patients-source-reason)', () => {
    it.each([
      ['visit-conflict', [['V9', '900101', '가상환자01', '1주 뒤 f/u', '2026-07-10'], ['V9', '900102', '가상환자02', '1주 뒤 f/u', '2026-07-10']]],
      ['row-unreadable', [['V8', '900101', '', '1주 뒤 f/u', '2026-07-10']]],
    ])('AC-2101.1 F/U가 %s로 멈추면 codes는 그대로이고 reasons에 그 낱말만 있으며 환자 값이 없다', async (reason, rows) => {
      const h = harness()
      await loaded(h)
      const head = FOLLOWUP.pieces[0]
      await h.piece({ ...head, chart: [head.chart[0], ...rows] })
      await h.pieces(FOLLOWUP.pieces.slice(1))
      await h.pieces(INJECTION.pieces)
      await h.build()
      h.sentOk(0)
      const views = h.last('views')
      expect(views.followup).toBeNull()
      expect(views.codes).toEqual({ followup: 'E-PATIENTS-SOURCE' })
      expect(views.reasons).toEqual({ followup: reason })
      expectCodesOnly(views.reasons)
    })

    it('AC-2101.2 정기 주사가 E-PATIENTS-SOURCE로 멈추면 reasons는 {recall: 그 낱말}이다', async () => {
      const h = harness()
      await loaded(h)
      await h.pieces(FOLLOWUP.pieces)
      const april = INJECTION.pieces[0]
      await h.piece({
        ...april,
        chart: [april.chart[0], ['V9', '900201', '가상환자21', '아라간 1차', '2026-04-18'], ['V9', '900202', '가상환자22', '아라간 1차', '2026-04-18']],
      })
      await h.pieces(INJECTION.pieces.slice(1))
      await h.build()
      await settle()
      const views = h.last('views')
      expect(views.codes).toEqual({ recall: 'E-PATIENTS-SOURCE' })
      expect(views.reasons).toEqual({ recall: 'visit-conflict' })
      expectCodesOnly(views.reasons)
    })

    it('AC-2101.3 E-PATIENTS-SOURCE가 아닌 오류만 있으면 views에 reasons 칸이 없다', async () => {
      const h = harness()
      await loaded(h)
      const reply = await h.piece({ ...FOLLOWUP.pieces[FOLLOWUP.pieces.length - 1], chart: [['이름']] })
      expect(reply).toMatchObject({ ok: false, code: 'E-BRIDGE-BAD-REPLY' }) // 모양 틀린 조각으로 실패한다(조각이 안 온 것이 아니다)
      await h.pieces(INJECTION.pieces)
      await h.build()
      h.sentOk(0)
      const views = h.last('views')
      expect(views.codes).toEqual({ followup: 'E-BRIDGE-BAD-REPLY' })
      expect('reasons' in views).toBe(false)
    })

    it('AC-2101.3 이유가 있던 읽기 뒤 새 읽기가 잘 끝나면 reasons 칸이 없다', async () => {
      const h = harness()
      await loaded(h)
      const head = FOLLOWUP.pieces[0]
      await h.piece({ ...head, chart: [head.chart[0], ['V8', '900101', '', '1주 뒤 f/u', '2026-07-10']] })
      await h.pieces(FOLLOWUP.pieces.slice(1))
      await h.pieces(INJECTION.pieces)
      await h.build()
      h.sentOk(0)
      expect(h.last('views').reasons).toEqual({ followup: 'row-unreadable' })

      const again = h.plan()
      await h.pieces(FOLLOWUP.pieces)
      await h.pieces(INJECTION.pieces.filter((p) => again.recall?.some((r) => r.from === p.from && r.to === p.to)))
      const saves = h.sent.length
      const before = h.all('views').length
      await h.build()
      if (h.sent.length > saves) h.sentOk(saves)
      await until(() => h.all('views').length > before, 'views')
      const views = h.last('views')
      expect(views.codes).toEqual({})
      expect('reasons' in views).toBe(false)
    })
  })

  describe('번호 없는 오류(원본의 TypeError 같은 것)', () => {
    afterEach(() => {
      boom.followup = false
      boom.recall = false
    })

    it('AC-604.3 F/U를 만들다 던지면 F/U만 null + E-BRIDGE-BAD-REPLY, 오류 글은 어디에도 없다', async () => {
      const h = harness()
      await loaded(h)
      await h.pieces(FOLLOWUP.pieces)
      await h.pieces(INJECTION.pieces)
      boom.followup = true
      await h.build()
      h.sentOk(0)
      const views = h.last('views')
      expect(views.followup).toBeNull()
      expect(views.codes).toEqual({ followup: 'E-BRIDGE-BAD-REPLY' })
      expect(views.recall?.rows).toHaveLength(6)
      expect(views.counts).toBeNull()
      expect(JSON.stringify(h.posted).includes('TypeError')).toBe(false)
    })

    it('AC-604.3 정기 주사를 합치다 던지면 정기 주사만 null + E-BRIDGE-BAD-REPLY, F/U는 그대로이고 저장하지 않는다', async () => {
      const h = harness()
      await loaded(h)
      await h.pieces(FOLLOWUP.pieces)
      await h.pieces(INJECTION.pieces)
      boom.recall = true
      await h.build()
      await settle()
      const views = h.last('views')
      expect(views.recall).toBeNull()
      expect(views.codes).toEqual({ recall: 'E-BRIDGE-BAD-REPLY' })
      expect(views.followup?.rows).toHaveLength(7)
      expect(h.sent).toHaveLength(0)
      expect(JSON.stringify(h.posted).includes('TypeError')).toBe(false)
    })

    it('AC-604.3 던진 뒤에도 Worker가 산다: 다음 build는 된다', async () => {
      const h = harness()
      await loaded(h)
      await h.pieces(FOLLOWUP.pieces)
      await h.pieces(INJECTION.pieces)
      boom.followup = true
      boom.recall = true
      await h.build()
      expect(h.last('views').codes).toEqual({ followup: 'E-BRIDGE-BAD-REPLY', recall: 'E-BRIDGE-BAD-REPLY' })
      boom.followup = false
      boom.recall = false
      await h.build()
      h.sentOk(0)
      expect(h.last('views').followup).not.toBeNull()
      expect(h.last('views').recall).not.toBeNull()
      expect(h.last('views').codes).toEqual({})
    })
  })

  it('AC-604.3 정기 주사 조각이 모자란 build 뒤 조각이 다 오면 다음 build에서 정기 주사가 보인다', async () => {
    const h = harness()
    await loaded(h)
    await h.pieces(FOLLOWUP.pieces)
    await h.build()
    expect(h.last('views').codes).toEqual({ recall: 'E-BRIDGE-BAD-REPLY' })
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    expect(h.last('views').recall).not.toBeNull()
    expect(h.last('views').codes).toEqual({})
  })

  it('AC-604.5 건수 null은 handler가 정한다: 두 보기 모양이 다 있고 표시를 불러왔을 때만 숫자', async () => {
    const both = harness()
    await both.open()
    expect(both.last('views').counts).toEqual({ followup_left: 2, injection_left: 3 })

    const noFollowup = harness()
    await loaded(noFollowup)
    await noFollowup.pieces(INJECTION.pieces)
    await noFollowup.build()
    noFollowup.sentOk(0)
    expect(noFollowup.last('views').followup).toBeNull()
    expect(noFollowup.last('views').recall).not.toBeNull()
    expect(noFollowup.last('views').counts).toBeNull()

    const noRecall = harness()
    await loaded(noRecall)
    await noRecall.pieces(FOLLOWUP.pieces)
    await noRecall.build()
    expect(noRecall.last('views').followup?.marksLoaded).toBe(true)
    expect(noRecall.last('views').recall).toBeNull()
    expect(noRecall.last('views').counts).toBeNull()

    const noMarks = harness()
    noMarks.plan()
    await noMarks.storedAbort('E-STORE-FAILED')
    await noMarks.pieces(FOLLOWUP.pieces)
    await noMarks.build()
    expect(noMarks.last('views').followup?.marksLoaded).toBe(false)
    expect(noMarks.last('views').counts).toBeNull()
  })
})

describe('연락 표시를 못 불러옴 (AC-604.8)', () => {
  async function failedLoad(load: (h: ReturnType<typeof harness>) => Promise<unknown>) {
    const h = harness()
    h.plan()
    await load(h)
    await h.pieces(FOLLOWUP.pieces)
    await h.build()
    return h
  }

  it('AC-604.8 store.load abort → 정기 주사 null·F/U는 marksLoaded false·건수 null·store.save 없음', async () => {
    const h = await failedLoad((x) => x.storedAbort('E-STORE-FAILED'))
    const views = h.last('views')
    expect(h.last('stored')).toEqual({ type: 'stored', ok: false, code: 'E-STORE-FAILED', recall: [] })
    expect(views.recall).toBeNull()
    expect(views.codes).toEqual({ recall: 'E-STORE-FAILED' })
    expect(views.followup?.marksLoaded).toBe(false)
    expect(views.followup?.rows.every((r) => !r.contacted)).toBe(true)
    expect(views.counts).toBeNull()
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.8 깨진 파일이면 빈 것으로 시작하지 않고 E-STORE-BROKEN', async () => {
    const h = await failedLoad((x) => x.stored({ v: 2 }))
    expect(h.last('stored')).toMatchObject({ ok: false, code: 'E-STORE-BROKEN', recall: [] })
    expect(h.last('views').codes).toEqual({ recall: 'E-STORE-BROKEN' })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.8 contact 없이 안쪽 모양을 바로 준 옛 답 {}는 빈 것으로 시작하지 않고 E-STORE-BROKEN이며 [연락함]이 store.save를 보내지 않는다', async () => {
    const h = await failedLoad((x) => x.storedReply({}))
    expect(h.last('stored')).toEqual({ type: 'stored', ok: false, code: 'E-STORE-BROKEN', recall: [] })
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    await settle()
    expect(h.last('marked')).toEqual({ type: 'marked', key: KEY_A, ok: false, code: 'E-STORE-BROKEN', counts: null })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.8 스트림이 거절돼 id가 없으면 화면이 번호를 알린다', async () => {
    const h = harness()
    h.plan()
    h.handler.onScreen({ type: 'stored', code: 'E-BRIDGE-DISCONNECTED' })
    expect(h.last('stored')).toEqual({ type: 'stored', ok: false, code: 'E-BRIDGE-DISCONNECTED', recall: [] })
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ ok: false, code: 'E-BRIDGE-DISCONNECTED', counts: null })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.8 실패 뒤 [연락함]은 그 번호만 돌려주고 포트에 send가 없다', async () => {
    const h = await failedLoad((x) => x.storedAbort('E-BIT-NOT-REGISTERED'))
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    await settle()
    expect(h.last('marked')).toEqual({ type: 'marked', key: KEY_A, ok: false, code: 'E-BIT-NOT-REGISTERED', counts: null })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.8 처음(stored 전) [연락함]은 E-STORE-FAILED만 돌려주고 send가 없다', async () => {
    const h = harness()
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    await settle()
    expect(h.last('marked')).toEqual({ type: 'marked', key: KEY_A, ok: false, code: 'E-STORE-FAILED', counts: null })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.8 stored 없이 build하면 정기 주사 null·F/U 표시 없이·건수 null', async () => {
    const h = harness()
    h.plan()
    await h.pieces(FOLLOWUP.pieces)
    await h.build()
    const views = h.last('views')
    expect(views.recall).toBeNull()
    expect(views.codes.recall).toBe('E-STORE-FAILED')
    expect(views.followup?.marksLoaded).toBe(false)
    expect(views.counts).toBeNull()
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.8 다시 불러오는 중(reload 뒤 새 stored 전) 옛 줄로 [연락함]을 눌러도 send가 없다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'reload' })
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    await settle()
    expect(h.last('marked')).toEqual({ type: 'marked', key: KEY_A, ok: false, code: 'E-STORE-FAILED', counts: null })
    expect(h.sent).toHaveLength(saves)
  })

  it('AC-604.8 다시 불러오기가 실패한 뒤 옛 줄로 [연락함]을 눌러도 send가 없고 받은 번호를 준다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'reload' })
    await h.storedAbort('E-STORE-BROKEN')
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    await settle()
    expect(h.last('marked')).toMatchObject({ key: KEY_A, ok: false, code: 'E-STORE-BROKEN', counts: null })
    expect(h.sent).toHaveLength(saves)
  })

  it('AC-604.8 다시 불러오는 중 F/U 조각만으로 build하면 F/U는 표시 없이 보이고 정기 주사 null·건수 null·send 없음', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'reload' })
    await h.pieces(FOLLOWUP.pieces)
    h.handler.onScreen({ type: 'plan', today: TODAY })
    await h.pieces(FOLLOWUP.pieces)
    await h.build()
    await settle()
    expect(h.sent).toHaveLength(saves)
    expect(h.last('views').recall).toBeNull()
    expect(h.last('views').codes).toEqual({ recall: 'E-STORE-FAILED' })
    expect(h.last('views').followup?.marksLoaded).toBe(false)
    expect(h.last('views').counts).toBeNull()
  })

  it.each<[string, (h: ReturnType<typeof harness>) => Promise<unknown>, string]>([
    [
      '처음 불러오기가 실패',
      async (h) => {
        h.plan()
        await h.storedAbort('E-BIT-NOT-REGISTERED')
      },
      'E-BIT-NOT-REGISTERED',
    ],
    [
      '다시 불러오기가 실패',
      async (h) => {
        await h.open()
        h.handler.onScreen({ type: 'reload' })
        await h.storedAbort('E-STORE-BROKEN')
        h.plan()
      },
      'E-STORE-BROKEN',
    ],
    [
      '다시 불러오는 중',
      async (h) => {
        await h.open()
        h.handler.onScreen({ type: 'reload' })
        h.plan()
      },
      'E-STORE-FAILED',
    ],
  ])('AC-604.8 %s: 정기 주사 조각을 다 줘도 합치지 않고 send 없이 codes.recall에 그 번호만', async (_id, setup, code) => {
    const h = harness()
    await setup(h)
    const saves = h.sent.length
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces)
    await h.build()
    await settle()
    expect(h.sent).toHaveLength(saves)
    const views = h.last('views')
    expect(views.recall).toBeNull()
    expect(views.codes).toEqual({ recall: code })
    expect(views.followup?.marksLoaded).toBe(false)
    expect(views.followup?.rows.every((r) => !r.contacted)).toBe(true)
    expect(views.counts).toBeNull()
  })

  it('AC-604.8 다시 불러오기가 되면 다시 저장할 수 있다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'reload' })
    await h.stored(h.saved(0).contact)
    h.handler.onScreen({ type: 'plan', today: TODAY })
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces.slice(-1))
    await h.build()
    expect(h.last('views').counts).toEqual({ followup_left: 2, injection_left: 3 })
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.saved(saves).contact.marks).toEqual({ [KEY_A]: TODAY })
  })

  it('AC-604.8 reload 전에 시작한 stored가 늦게 끝나도 믿지 않는다(옛 store로 덮어쓰지 않음)', async () => {
    const h = harness()
    h.handler.onScreen({ type: 'stored', id: 'old' })
    h.handler.onScreen({ type: 'reload' })
    h.deliver('old', { contact: MARKED })
    await settle()
    expect(h.all('stored')).toHaveLength(0)
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ ok: false, code: 'E-STORE-FAILED' })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.8 다시 불러오기가 실패해도 옛 줄은 고를 수 있다(저장만 막는다)', async () => {
    const h = harness()
    await h.open()
    h.handler.onScreen({ type: 'reload' })
    await h.storedAbort('E-STORE-FAILED')
    h.handler.onScreen({ type: 'filter', tool: 'followup', filters: { kind: '', includeCond: false, includePast: false } })
    expect(h.last('filtered').rows.map((r) => r.key)).toContain(KEY_A)
  })

  it('AC-604.6 다시 불러온 뒤 build 전에는 옛 보기 모양으로 새 저장의 표시를 지우지 않는다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    const saved = h.saved(0).contact
    const other = 'r|vitamin-d|900999|2026-10-01'
    h.handler.onScreen({ type: 'reload' })
    await h.stored({ ...saved, marks: { [other]: '2026-10-02' } })
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.saved(saves).contact.marks).toEqual({ [other]: '2026-10-02', [KEY_A]: TODAY })
  })

  it('AC-604.8 build가 진행 중인 조각을 기다리는 사이 reload하면 옛 build는 답하지 않는다', async () => {
    const h = harness()
    await h.open()
    const views = h.all('views').length
    const p = FOLLOWUP.pieces[0]
    h.handler.onScreen({ type: 'piece', id: 'late', kind: p.kind, from: p.from, to: p.to })
    h.handler.onScreen({ type: 'build', today: TODAY })
    h.handler.onScreen({ type: 'reload' })
    h.deliver('late', p)
    await until(() => h.all('piece').some((m) => m.id === 'late'), 'piece')
    await settle()
    expect(h.all('views')).toHaveLength(views)
  })

  it('AC-604.8 stored가 잇따르면 마지막 것만 믿는다', async () => {
    const h = harness()
    h.handler.onScreen({ type: 'stored', id: 'a' })
    h.handler.onScreen({ type: 'stored', id: 'b' })
    h.deliver('b', { contact: FIRST })
    await until(() => h.all('stored').length === 1, 'stored')
    h.deliver('a', { contact: MARKED })
    await settle()
    expect(h.all('stored')).toHaveLength(1)
    expect(h.plan().recall).toEqual(INJECTION.pieces.map((p) => ({ from: p.from, to: p.to })))
  })

  it('AC-604.8 줄에 쌓인 [연락함]은 reload 뒤에 나가지 않고 실패로 답한다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    expect(h.sent).toHaveLength(saves + 1)
    h.handler.onScreen({ type: 'reload' })
    expect(h.all('marked').find((m) => m.key === KEY_B)).toMatchObject({ ok: false, code: 'E-STORE-FAILED' })
    // 앞서 나간 저장의 답은 와도 된다. 그 뒤에 나가는 것이 없다
    h.sentOk(saves)
    expect(h.all('marked').find((m) => m.key === KEY_A)).toMatchObject({ ok: true, counts: null })
    await settle()
    expect(h.sent).toHaveLength(saves + 1)
  })

  it('AC-604.8 reload 전에 나간 저장의 답이 새 stored 뒤에 와도 믿지 않는다: 다음 글자는 새로 불러온 표시 + 새 표시뿐', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    const saved = h.saved(0).contact
    const other = 'r|vitamin-d|900999|2026-10-01'
    const reloaded = { ...saved, marks: { [other]: '2026-10-02' }, recall: { ...saved.recall, records: saved.recall.records.slice(1) } }

    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.sent).toHaveLength(saves + 1)
    h.handler.onScreen({ type: 'reload' })
    await h.stored(reloaded)
    h.sentOk(saves)
    expect(h.sent).toHaveLength(saves + 1)

    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    expect(h.sent).toHaveLength(saves + 2)
    const next = h.saved(saves + 1).contact
    expect(next.marks).toEqual({ [other]: '2026-10-02', [KEY_B]: TODAY })
    expect(next.recall).toEqual(reloaded.recall)
  })

  it.each<[string, (h: ReturnType<typeof harness>) => Promise<unknown>]>([
    ['새 stored 전에 답이 와도', async () => {}],
    ['새 stored가 된 뒤에 답이 와도', (h) => h.stored(FIRST)],
  ])('AC-604.8 [연락함] 저장 뒤에 줄 선 기록 저장은 reload 뒤에 나가지 않는다: %s send가 늘지 않는다', async (_id, afterReload) => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    await h.pieces(FOLLOWUP.pieces)
    await h.build() // 정기 주사 조각이 모자라 F/U만
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.sent).toHaveLength(1)
    await h.pieces(INJECTION.pieces)
    h.handler.onScreen({ type: 'build', today: TODAY }) // 합친 기록의 저장이 앞 저장 뒤에 줄 선다
    await settle()
    expect(h.sent).toHaveLength(1)
    const views = h.all('views').length

    h.handler.onScreen({ type: 'reload' })
    await afterReload(h)
    expect(h.sent).toHaveLength(1)
    h.sentOk(0)
    await settle()
    expect(h.sent).toHaveLength(1)
    // 옛 build의 답도 나가지 않는다(새 읽기의 build가 답한다)
    expect(h.all('views')).toHaveLength(views)
  })
})

describe('저장 줄 세우기 (AC-604.4)', () => {
  it('AC-604.4 [연락함] → send, sent 됨 → 그 줄이 연락함인 보기 모양과 줄어든 건수', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    const views = h.all('views').length
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.saved(saves).contact.marks).toEqual({ [KEY_A]: TODAY })
    await settle()
    expect(h.all('marked')).toHaveLength(0)
    expect(h.all('views')).toHaveLength(views)

    h.sentOk(saves)
    expect(h.last('marked')).toEqual({ type: 'marked', key: KEY_A, ok: true, counts: { followup_left: 1, injection_left: 3 } })
    const next = h.last('views')
    expect(h.all('views')).toHaveLength(views + 1)
    expect(rowOf(next.followup!.rows, KEY_A).contacted).toBe(true)
    expect(rowOf(next.followup!.rows, KEY_B).contacted).toBe(false)
    expect(next.counts).toEqual({ followup_left: 1, injection_left: 3 })
  })

  it('AC-604.4 정기 주사 줄도 같다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_C, on: true, today: TODAY })
    h.sentOk(saves)
    expect(rowOf(h.last('views').recall!.rows, KEY_C).contacted).toBe(true)
    expect(h.last('views').counts).toEqual({ followup_left: 2, injection_left: 2 })
  })

  it('AC-604.4 sent 실패 → 바꾸지 않고 번호만(보기 모양을 다시 보내지 않는다)', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    const views = h.all('views').length
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.sentFail(saves, 'E-STORE-FAILED')
    expect(h.last('marked')).toEqual({ type: 'marked', key: KEY_A, ok: false, code: 'E-STORE-FAILED', counts: { followup_left: 2, injection_left: 3 } })
    expect(h.all('views')).toHaveLength(views)
    expectCodesOnly(h.last('marked').code)
  })

  it('AC-604.4 sent 실패에 번호가 없거나 번호 모양이 아니면 E-STORE-FAILED', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.sentFail(saves)
    expect(h.last('marked').code).toBe('E-STORE-FAILED')
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    h.sentFail(saves + 1, '가상환자01')
    expect(h.last('marked').code).toBe('E-STORE-FAILED')
  })

  it('AC-604.4 잇따라 두 줄: 두 번째 send는 첫 sent 전에 없고, 두 번째 글자에 첫 표시가 들어 있고, 둘 다 남는다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.saved(saves).contact.marks).toEqual({ [KEY_A]: TODAY })
    await settle()
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.all('marked')).toHaveLength(0)

    h.sentOk(saves)
    expect(h.sent).toHaveLength(saves + 2)
    expect(h.sent[saves + 1].ticket).not.toBe(h.sent[saves].ticket)
    expect(h.saved(saves + 1).contact.marks).toEqual({ [KEY_A]: TODAY, [KEY_B]: TODAY })
    expect(h.all('marked').map((m) => [m.key, m.ok])).toEqual([[KEY_A, true]])

    h.sentOk(saves + 1)
    expect(h.all('marked').map((m) => [m.key, m.ok])).toEqual([
      [KEY_A, true],
      [KEY_B, true],
    ])
    const rows = h.last('views').followup!.rows
    expect(rowOf(rows, KEY_A).contacted && rowOf(rows, KEY_B).contacted).toBe(true)
    expect(h.last('views').counts).toEqual({ followup_left: 0, injection_left: 3 })
    expect(h.sent).toHaveLength(saves + 2)
  })

  it('AC-604.4 첫 저장이 실패하면 첫 표시만 빠지고 두 번째는 남는다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    h.sentFail(saves, 'E-STORE-FAILED')
    expect(h.saved(saves + 1).contact.marks).toEqual({ [KEY_B]: TODAY })
    h.sentOk(saves + 1)
    expect(h.all('marked').map((m) => [m.key, m.ok])).toEqual([
      [KEY_A, false],
      [KEY_B, true],
    ])
    const rows = h.last('views').followup!.rows
    expect(rowOf(rows, KEY_A).contacted).toBe(false)
    expect(rowOf(rows, KEY_B).contacted).toBe(true)
  })

  it('AC-604.4 앞서 확정된 표시는 뒤 저장이 실패해도 그대로다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.sentOk(saves)
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    h.sentFail(saves + 1, 'E-STORE-FAILED')
    expect(h.last('marked')).toMatchObject({ key: KEY_B, ok: false, counts: { followup_left: 1, injection_left: 3 } })
    h.handler.onScreen({ type: 'mark', key: KEY_C, on: true, today: TODAY })
    expect(h.saved(saves + 2).contact.marks).toEqual({ [KEY_A]: TODAY, [KEY_C]: TODAY })
  })

  it('AC-604.4 줄에 여럿 쌓이면 차례가 왔을 때 함께 한 번에 저장하고 차례대로 답한다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    h.handler.onScreen({ type: 'mark', key: KEY_C, on: true, today: TODAY })
    h.sentOk(saves)
    expect(h.sent).toHaveLength(saves + 2)
    expect(h.saved(saves + 1).contact.marks).toEqual({ [KEY_A]: TODAY, [KEY_B]: TODAY, [KEY_C]: TODAY })
    h.sentOk(saves + 1)
    expect(h.all('marked').map((m) => m.key)).toEqual([KEY_A, KEY_B, KEY_C])
    expect(h.sent).toHaveLength(saves + 2)
  })

  it('AC-604.4 같은 줄을 켰다 끄면 끈 것이 남는다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.sentOk(saves)
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: false, today: TODAY })
    expect(h.saved(saves + 1).contact.marks).toEqual({})
    h.sentOk(saves + 1)
    expect(rowOf(h.last('views').followup!.rows, KEY_A).contacted).toBe(false)
    expect(h.last('views').counts).toEqual({ followup_left: 2, injection_left: 3 })
  })

  it('AC-604.4 모르는 표의 sent는 무시하고 줄을 넘기지 않는다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    h.handler.onPort({ type: 'sent', ticket: 'nope', ok: true })
    h.handler.onPort({ type: 'sent', ok: true })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.all('marked')).toHaveLength(0)
    h.sentOk(saves)
    // 같은 표가 두 번 와도 두 번째 저장의 답으로 치지 않는다
    h.sentOk(saves)
    expect(h.all('marked')).toHaveLength(1)
    expect(h.sent).toHaveLength(saves + 2)
  })

  it('AC-604.4 정기 주사 기록 저장도 같은 줄을 쓴다: 앞 [연락함]의 답 뒤에 나가고 그 표시가 들어 있다', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    await h.pieces(FOLLOWUP.pieces)
    await h.build() // 첫 build: 정기 주사 조각이 모자라 F/U만
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.sent).toHaveLength(1)
    await h.pieces(INJECTION.pieces)
    const views = h.all('views').length
    h.handler.onScreen({ type: 'build', today: TODAY })
    await settle()
    expect(h.sent).toHaveLength(1)
    expect(h.all('views')).toHaveLength(views)
    h.sentOk(0)
    expect(h.sent).toHaveLength(2)
    expect(h.saved(1).contact.marks).toEqual({ [KEY_A]: TODAY })
    expect(h.saved(1).contact.recall.readThrough).toBe(TODAY)
    h.sentOk(1)
    expect(h.last('views').recall).not.toBeNull()
    expect(rowOf(h.last('views').followup!.rows, KEY_A).contacted).toBe(true)
  })

  it('AC-604.3 기록 저장이 실패해도 명단은 보이고 codes.store를 함께 보낸다', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentFail(0, 'E-STORE-FAILED')
    const views = h.last('views')
    expect(views.codes).toEqual({ store: 'E-STORE-FAILED' })
    expect(views.recall?.rows).toHaveLength(6)
    expect(views.followup?.rows).toHaveLength(7)
    expect(views.counts).toEqual({ followup_left: 2, injection_left: 3 })
  })

  it('AC-604.3 기록 저장이 실패했으면 다시 build할 때 또 저장해 보고, 되면 번호가 사라진다', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentFail(0, 'E-STORE-FAILED')
    await h.build()
    expect(h.sent).toHaveLength(2)
    expect(h.saved(1).contact.recall.readThrough).toBe(TODAY)
    h.sentOk(1)
    expect(h.last('views').codes).toEqual({})
  })

  it('AC-604.3 기록 저장이 실패한 뒤 [연락함]이 되면 합친 기록도 함께 저장된다', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentFail(0, 'E-STORE-FAILED')
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.saved(1).contact.recall.readThrough).toBe(TODAY)
    h.sentOk(1)
    expect(h.last('views').codes).toEqual({})
  })

  it('AC-604.4 새 포트를 받으면 옛 포트의 답을 기다리지 않는다(줄이 멈추지 않는다)', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    const second: Sent[] = []
    h.handler.setPort({ postMessage: (message) => second.push(message as Sent) })
    expect(h.all('marked')[0]).toMatchObject({ key: KEY_A, ok: false, code: 'E-BRIDGE-DISCONNECTED' })
    expect(second).toHaveLength(1)
    expect(JSON.parse(second[0].payload).contact.marks).toEqual({ [KEY_B]: TODAY })
    // 옛 포트로 늦게 온 답은 무시한다
    h.sentOk(saves)
    expect(h.all('marked')).toHaveLength(1)
    h.handler.onPort({ type: 'sent', ticket: second[0].ticket, ok: true })
    expect(h.last('marked')).toMatchObject({ key: KEY_B, ok: true })
  })

  it('AC-604.4 포트가 없으면 저장하지 못했다고 번호만 돌려준다', async () => {
    const posted: PatientsWorkerMessage[] = []
    const handler = createHandler({ post: (message) => posted.push(message as PatientsWorkerMessage) })
    const text = '{"contact":{}}'
    handler.onPort({ type: 'chunk', id: 'a', seq: 0, data: text })
    handler.onPort({ type: 'end', id: 'a', count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text).digest('hex') })
    handler.onScreen({ type: 'stored', id: 'a' })
    await until(() => posted.some((m) => m.type === 'stored'), 'stored')
    handler.onScreen({ type: 'mark', key: 'f|V1|900001|2026-11-03', on: true, today: TODAY })
    expect(posted.filter((m) => m.type === 'marked')).toMatchObject([{ ok: false, code: 'E-BRIDGE-DISCONNECTED' }])
  })

  it('AC-604.4 포트가 던져도 번호로 답하고 줄이 멈추지 않는다', async () => {
    const h = harness()
    await h.open()
    h.handler.setPort({
      postMessage: () => {
        throw new Error('가상환자01')
      },
    })
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ key: KEY_A, ok: false, code: 'E-BRIDGE-DISCONNECTED' })
    expectCodesOnly(h.last('marked').code)
  })

  it('AC-604.4 그 종류의 보기 모양이 없으면(읽기 실패) 그 종류 표시는 받아 저장하고 다른 종류의 표시도 지우지 않는다', async () => {
    const h = harness()
    h.plan()
    await h.stored(MARKED)
    await h.pieces(FOLLOWUP.pieces)
    await h.build() // 정기 주사 조각이 없어 정기 주사 보기 모양은 null
    await h.readPast()
    expect(h.last('views').recall).toBeNull()
    h.handler.onScreen({ type: 'mark', key: 'r|vitamin-d|900202|2026-10-01', on: true, today: TODAY })
    expect(h.sent).toHaveLength(1)
    expect(h.saved(0).contact.marks).toEqual({
      'f|V0401|900101|2026-11-03': '2026-11-01',
      'r|vitamin-d|900301|2025-04-10': '2025-04-11',
      'r|vitamin-d|900302|2026-01-01': '2025-12-31',
      'r|vitamin-d|900202|2026-10-01': TODAY,
    })
  })

  it('AC-604.4 줄 열쇠가 아니거나 지금 보기 모양에 없는 줄은 저장하지 않고 거절한다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    for (const key of ['__proto__', 'constructor', 'f|V0|900101|2026-01-01', 'r|vitamin-d|900101|2020-01-01']) {
      h.handler.onScreen({ type: 'mark', key, on: true, today: TODAY })
      expect(h.last('marked')).toMatchObject({ key, ok: false, code: 'E-BRIDGE-REJECTED' })
    }
    expect(h.sent).toHaveLength(saves)
    expect(({} as Record<string, unknown>)[TODAY]).toBeUndefined()
  })
})

describe('크기 (AC-604.6)', () => {
  // 기록 한도(1,000자)대로 긴 글 × 많은 건의 10월 조각(파일로 두지 않는다). 합치면 30MB를 넘고, 뺄 기록이 모두 다시 읽는 기간(10월) 안에 있다
  const HUGE_COUNT = 10_500
  // asked: 앞 달까지 다 모은 저장이다(없으면 from이 늦어 처음부터 다시 읽는다, spec plan-count AC-14904.3)
  const HUGE_LOAD = { v: 1, marks: {}, recall: { from: '2026-10-01', readThrough: '2026-10-15', records: [], asked: { codes: ['A32', 'A49'], from: '2026-04-01' } } }
  function hugeOctober(): TargetsReply {
    const october = INJECTION.pieces[INJECTION.pieces.length - 2]
    const text = '가'.repeat(1000)
    const rows = Array.from({ length: HUGE_COUNT }, (_, i) => ({ chart: String(900000 + i), date: `2026-10-${String((i % 28) + 1).padStart(2, '0')}` }))
    return {
      ...october,
      chart: [october.chart[0], ...rows.map(({ chart, date }, i) => [`V${i + 1}`, chart, '가상환자01', text, date])],
      rx: [october.rx[0], ...rows.map(({ chart, date }) => ['A32', chart, date, '010-0000-0001'])],
    }
  }

  // 큰 10월 조각까지 읽고 첫 build의 저장이 나갈 때까지
  async function readHuge() {
    const h = harness()
    h.plan()
    const load = await h.stored(HUGE_LOAD)
    expect(load.recall).toEqual([
      { from: '2026-10-01', to: '2026-10-31' },
      { from: '2026-11-01', to: TODAY },
    ])
    await h.pieces(FOLLOWUP.pieces)
    await h.piece(hugeOctober())
    await h.pieces(INJECTION.pieces.slice(-1))
    await h.build()
    await until(() => h.sent.length === 1, 'send')
    return h
  }

  it('AC-604.6 뺀 기록이 다시 읽는 기간 안에 있어도 다시 build할 때 뺀 수가 늘지 않고 또 저장하지 않는다', { timeout: 120_000 }, async () => {
    const h = await readHuge()
    h.sentOk(0)
    const first = h.last('views').recall!.coverage
    expect(first.trimmed).toBeGreaterThan(0)
    expect(first.trimmed + first.records).toBe(HUGE_COUNT)
    expect(h.saved(0).contact.recall.records).toHaveLength(first.records)

    await h.build()
    await settle()
    expect(h.last('views').recall!.coverage).toEqual(first)
    await h.build()
    await settle()
    expect(h.last('views').recall!.coverage).toEqual(first)
    expect(h.sent).toHaveLength(1)
  })

  it('AC-604.6 기록 저장이 실패한 뒤 다시 build하면 또 저장해 보고 뺀 수는 그대로다', { timeout: 120_000 }, async () => {
    const h = await readHuge()
    h.sentFail(0, 'E-STORE-FAILED')
    const first = h.last('views').recall!.coverage
    expect(first.trimmed).toBeGreaterThan(0)
    expect(h.last('views').codes).toEqual({ store: 'E-STORE-FAILED' })

    await h.build()
    expect(h.sent).toHaveLength(2)
    expect(h.sent[1].payload === h.sent[0].payload).toBe(true)
    h.sentOk(1)
    expect(h.last('views').recall!.coverage).toEqual(first)
    expect(h.last('views').codes).toEqual({})
  })

  it('AC-604.6 같은 읽기에서 저장을 다시 불러오면 조각을 새 저장에 다시 합치고 뺀 수는 처음부터 센다', { timeout: 120_000 }, async () => {
    const h = await readHuge()
    h.sentOk(0)
    const first = h.last('views').recall!.coverage
    expect(first.trimmed).toBeGreaterThan(0)

    await h.stored(HUGE_LOAD)
    await h.build()
    await until(() => h.sent.length === 2, 'send')
    h.sentOk(1)
    expect(h.last('views').recall!.coverage).toEqual(first)
  })

  it('AC-604.3 같은 읽기에서 같은 달 조각을 다시 받으면 다음 build에 그 조각을 합쳐 저장한다', async () => {
    const h = harness()
    await h.open()
    const hasChart = (index: number, chart: string) => h.saved(index).contact.recall.records.some((r) => r.chart === chart)
    expect(hasChart(0, '900302')).toBe(true)

    const october = INJECTION.pieces[INJECTION.pieces.length - 2]
    await h.piece({ ...october, chart: october.chart.slice(0, 2), rx: october.rx.slice(0, 2) })
    await h.build()
    expect(h.sent).toHaveLength(2)
    expect(hasChart(1, '900204')).toBe(true)
    expect(hasChart(1, '900302')).toBe(false)
  })

  it('AC-604.6 30MB 넘는 기록을 합치면 coverage.trimmed > 0이고 records는 줄인 뒤 수, 저장 글자는 한도 안, 증상 글은 그대로', { timeout: 120_000 }, async () => {
    // 기록 한도(1,000자)대로 긴 글을 하나 만들어 나눠 쓴다. 파일로 두지 않는다
    const text = '가'.repeat(1000)
    const count = 10_500
    const records: RecallRecord[] = Array.from({ length: count }, (_, i) => ({
      chart: String(900000 + i),
      name: '가상환자01',
      date: `2025-${String(Math.floor(i / 1000) + 1).padStart(2, '0')}-${String(i % 28 + 1).padStart(2, '0')}`,
      codes: ['A32'],
      text,
      phone: '',
    }))
    const contact = { v: 1, marks: {}, recall: { from: '2025-01-01', readThrough: '2026-10-15', records } }
    const h = harness()
    h.plan()
    await h.stored(contact)
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces.slice(-2))
    await h.build()
    await until(() => h.sent.length === 1, 'send')

    const payload = h.sent[0].payload
    expect(Buffer.byteLength(payload, 'utf8')).toBeLessThanOrEqual(MAX_STORE_BYTES + Buffer.byteLength('{"contact":}'))
    const saved = JSON.parse(payload) as Saved
    h.sentOk(0)

    const coverage = h.last('views').recall!.coverage
    expect(coverage.trimmed).toBeGreaterThan(0)
    // 합치며 10월 조각의 기록 둘이 더해진다(900204·900302)
    expect(coverage.records).toBe(count + 2 - coverage.trimmed)
    expect(saved.contact.recall.records).toHaveLength(coverage.records)
    expect(coverage.from).toBe(saved.contact.recall.from)
    expect(saved.contact.recall.from! > '2025-01-01').toBe(true)
    expect(saved.contact.recall.records[0].date).toBe(saved.contact.recall.from)
    expect(saved.contact.recall.records.every((r) => r.date.startsWith('2026') || r.text.length === 1000)).toBe(true)
    expect(h.posted.some((m) => m.type === 'views' && m.recall === null)).toBe(false)

    // 같은 읽기에서 다시 build해도 뺀 수가 남고 또 저장하지 않는다
    await h.build()
    await settle()
    expect(h.last('views').recall!.coverage.trimmed).toBe(coverage.trimmed)
    expect(h.last('views').recall!.coverage.records).toBe(coverage.records)
    expect(h.sent).toHaveLength(1)
  })

  it('AC-604.6 [연락함] 저장도 fitStore를 거친다: 표시로 글자가 30MB를 넘으면 그 저장에서 오래된 기록을 빼고 안내도 바뀐다', { timeout: 120_000 }, async () => {
    const october = INJECTION.pieces.slice(-2)
    const ranged = october.map((p) => ({ range: { from: p.from, to: p.to }, chart: p.chart, rx: p.rx }))
    const long = '가'.repeat(1000)
    const row = (i: number, date: string, text: string): RecallRecord => ({ chart: String(900000 + i), name: '가상환자01', date, codes: ['A32'], text, phone: '' })
    const history = (records: RecallRecord[]) => ({ from: '2025-01-01', readThrough: '2026-10-15', records })
    // 합친 뒤의 저장 글자 크기
    const sized = (records: RecallRecord[]) =>
      Buffer.byteLength(JSON.stringify({ v: 1, marks: {}, recall: mergeRecall(history(records), ranged, RECALL_DEFAULTS, TODAY) }), 'utf8')

    // 합친 뒤 꼭 한도 10바이트 아래가 되게 맞춘다(표시 하나는 10바이트보다 크다). 맞추는 글은 기록 한도(1,000자) 안에서 나눠 넣는다
    const room = MAX_STORE_BYTES - 10
    const fillers = Array.from({ length: 4 }, (_, i) => row(90_000 + i, '2026-01-15', ''))
    const one = Buffer.byteLength(JSON.stringify(row(0, '2025-01-01', long)), 'utf8') + 1
    const count = Math.floor((room - sized(fillers)) / one)
    const records = Array.from({ length: count }, (_, i) => row(i, `2025-${String(Math.floor(i / 1000) + 1).padStart(2, '0')}-${String(i % 28 + 1).padStart(2, '0')}`, long))
    let rest = room - sized(fillers) - count * one
    for (const filler of fillers) {
      const part = Math.min(rest, 1000)
      filler.text = 'x'.repeat(part)
      rest -= part
    }
    expect(rest).toBe(0)
    const contact = { v: 1, marks: {}, recall: history([...records, ...fillers]) }
    expect(sized(contact.recall.records)).toBe(room)

    const h = harness()
    h.plan()
    await h.stored(contact)
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(october)
    await h.build()
    await until(() => h.sent.length === 1, 'send')
    h.sentOk(0)
    const first = h.last('views').recall!.coverage
    expect(first.trimmed).toBe(0)

    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.sent).toHaveLength(2)
    const saved = h.saved(1).contact
    expect(saved.marks).toEqual({ [KEY_A]: TODAY })
    expect(saved.recall.records).toHaveLength(first.records - 1)
    expect(saved.recall.from).toBe(saved.recall.records[0].date)
    expect(Buffer.byteLength(JSON.stringify(saved), 'utf8')).toBeLessThanOrEqual(MAX_STORE_BYTES)

    h.sentOk(1)
    const after = h.last('views').recall!.coverage
    expect(after.trimmed).toBe(1)
    expect(after.records).toBe(first.records - 1)
    expect(after.from).toBe(saved.recall.from)
  })
})

describe('보기 모양 거르기', () => {
  it('AC-604.3 filter: 원본 옮김으로 거른 줄과 복사 글', async () => {
    const h = harness()
    await h.open()
    h.handler.onScreen({ type: 'filter', tool: 'followup', filters: { kind: '', includeCond: false, includePast: false, from: '2026-11-03', to: '2026-11-03' } })
    const followup = h.last('filtered')
    expect(followup.tool).toBe('followup')
    expect(followup.rows.map((r) => r.key)).toEqual([KEY_A, KEY_B])
    expect(followup.copy.list).toContain('\tfu')

    h.handler.onScreen({ type: 'filter', tool: 'recall', filters: { from: TODAY, to: '2026-12-02', overdue: false } })
    const recall = h.last('filtered')
    expect(recall.tool).toBe('recall')
    expect(recall.rows.map((r) => r.key)).toEqual([KEY_C, 'r|vitamin-d|900203|2026-11-03'])
    expect(recall.copy.missingPhones).toBe(0)
  })

  it('AC-604.3 보기 모양이 없으면 빈 줄과 빈 복사 글(지어낸 줄 없음)', () => {
    const h = harness()
    h.handler.onScreen({ type: 'filter', tool: 'followup', filters: { kind: '', includeCond: false, includePast: false } })
    expect(h.last('filtered')).toEqual({ type: 'filtered', tool: 'followup', rows: [], undecided: [], copy: { list: '', listWithDate: '' } })
    h.handler.onScreen({ type: 'filter', tool: 'recall', filters: { from: null, to: null, overdue: true } })
    expect(h.last('filtered')).toEqual({ type: 'filtered', tool: 'recall', rows: [], copy: { list: '', phones: '', missingPhones: 0 } })
  })

  it('AC-604.3 고른 값 모양이 틀려도 죽지 않고 기본값으로 거른다', async () => {
    const h = harness()
    await h.open()
    h.handler.onScreen({ type: 'filter', tool: 'followup', filters: { kind: 3, from: 4, to: {} } })
    expect(h.last('filtered').rows.map((r) => r.key)).toContain(KEY_A)
    h.handler.onScreen({ type: 'filter', tool: 'followup' })
    expect(h.last('filtered').rows.map((r) => r.key)).toContain(KEY_A)
    h.handler.onScreen({ type: 'filter', tool: 'recall', filters: 'x' })
    expect(h.last('filtered').tool).toBe('recall')
  })
})

describe('이상한 값에도 멈추지 않는다', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  const shaOf = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')

  it('AC-604.1 시간이 지나 끝낸 조각은 메모리에서 지운다: 늦은 조각·end를 받지 않고 남은 요청이 없다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const digest = vi.spyOn(crypto.subtle, 'digest')
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    digest.mockClear()
    const p = FOLLOWUP.pieces[0]
    const text = JSON.stringify(p)
    const half = Math.ceil(text.length / 2)
    h.handler.onPort({ type: 'chunk', id: 'slow', seq: 0, data: text.slice(0, half) })
    h.handler.onScreen({ type: 'piece', id: 'slow', kind: p.kind, from: p.from, to: p.to })
    await vi.advanceTimersByTimeAsync(60_000)
    await until(() => h.all('piece').length === 1, 'piece')
    expect(h.last('piece')).toEqual({ type: 'piece', id: 'slow', ok: false, code: 'E-BRIDGE-BAD-REPLY' })

    // 나머지가 맞는 값으로 늦게 와도 모으지도 검사하지도 않는다
    h.handler.onPort({ type: 'chunk', id: 'slow', seq: 1, data: text.slice(half) })
    h.handler.onPort({ type: 'end', id: 'slow', count: 2, bytes: Buffer.byteLength(text, 'utf8'), sha256: shaOf(text) })
    await settle()
    expect(digest).not.toHaveBeenCalled()
    expect(heldRequests()).toBe(0)
    expect(h.all('piece')).toHaveLength(1)
  })

  it('AC-604.1 시간이 지나 끝낸 store.load도 메모리에서 지우고, 늦은 조각·end는 받지 않으며 정기 주사만 번호로 끝난다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const digest = vi.spyOn(crypto.subtle, 'digest')
    const h = harness()
    h.plan()
    const text = JSON.stringify({ contact: FIRST })
    h.handler.onPort({ type: 'chunk', id: 'slow', seq: 0, data: text })
    h.handler.onScreen({ type: 'stored', id: 'slow' })
    await vi.advanceTimersByTimeAsync(60_000)
    await until(() => h.all('stored').length === 1, 'stored')
    expect(h.last('stored')).toEqual({ type: 'stored', ok: false, code: 'E-BRIDGE-BAD-REPLY', recall: [] })

    h.handler.onPort({ type: 'end', id: 'slow', count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: shaOf(text) })
    await settle()
    expect(digest).not.toHaveBeenCalled()
    expect(heldRequests()).toBe(0)
    expect(h.all('stored')).toHaveLength(1)
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.3 end 뒤 검사가 끝나지 않아도 시간이 지나면 그 종류만 번호로 끝낸다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(() => new Promise<ArrayBuffer>(() => {}))
    const p = FOLLOWUP.pieces[0]
    h.deliver('stuck', p)
    h.handler.onScreen({ type: 'piece', id: 'stuck', kind: p.kind, from: p.from, to: p.to })
    await vi.advanceTimersByTimeAsync(60_000)
    await until(() => h.all('piece').length === 1, 'piece')
    expect(h.last('piece')).toEqual({ type: 'piece', id: 'stuck', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
  })

  it('AC-604.1 아무도 가져가지 않은 요청은 reload에서 지운다: 끝난 결과를 내주지 않고 오던 조각·end도 받지 않는다', async () => {
    const digest = vi.spyOn(crypto.subtle, 'digest')
    const h = harness()
    const p = FOLLOWUP.pieces[0]
    h.deliver('old-load', { contact: MARKED })
    h.deliver('old-piece', p)
    const text = JSON.stringify(p)
    h.handler.onPort({ type: 'chunk', id: 'old-open', seq: 0, data: text })
    await settle()
    digest.mockClear()

    h.handler.onScreen({ type: 'reload' })
    h.handler.onPort({ type: 'end', id: 'old-open', count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: shaOf(text) })
    await settle()
    expect(digest).not.toHaveBeenCalled()

    h.handler.onScreen({ type: 'stored', id: 'old-load' })
    await until(() => h.all('stored').length === 1, 'stored')
    expect(h.last('stored')).toEqual({ type: 'stored', ok: false, code: 'E-BRIDGE-BAD-REPLY', recall: [] })
    h.handler.onScreen({ type: 'piece', id: 'old-piece', kind: p.kind, from: p.from, to: p.to })
    await until(() => h.all('piece').length === 1, 'piece')
    expect(h.last('piece')).toEqual({ type: 'piece', id: 'old-piece', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(heldRequests()).toBe(0)
  })

  it('AC-604.1 reload 뒤에 새로 온 요청은 그대로 쓴다', async () => {
    const h = harness()
    h.deliver('old', { contact: MARKED })
    await settle()
    h.handler.onScreen({ type: 'reload' })
    expect(await h.stored(FIRST)).toMatchObject({ ok: true })
    h.plan()
    expect((await h.piece(FOLLOWUP.pieces[0])).ok).toBe(true)
  })

  it('AC-604.3 __proto__·constructor 열쇠가 든 저장도 읽고 그대로 저장하며 줄 표시는 그대로다', async () => {
    const h = harness()
    const contact = JSON.parse('{"v":1,"marks":{"__proto__":"2026-11-01","constructor":"2026-11-01"},"recall":{"from":null,"readThrough":null,"records":[]}}') as unknown
    await h.open(contact)
    expect(Object.keys(h.saved(0).contact.marks).sort()).toEqual(['__proto__', 'constructor'])
    expect(h.last('views').followup?.rows.every((r) => !r.contacted)).toBe(true)
    expect(h.last('views').counts).toEqual({ followup_left: 2, injection_left: 3 })
  })

  it('AC-604.3 차트번호 constructor 줄: 전화를 하나도 못 불렀어도 전화는 글자이고 건수가 정수다', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    const [p0, ...rest] = FOLLOWUP.pieces
    const odd = {
      ...p0,
      chart: [p0.chart[0], ['V9', 'constructor', '가상환자09', '내일 재내원', '2026-11-02']],
      rx: [['차트번호']],
    }
    // 머리 줄이 달라지지 않게 나머지도 전화 칸 없이 준다
    await h.piece(odd)
    await h.pieces(rest.map((p) => ({ ...p, rx: [['차트번호']] })))
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    const views = h.last('views')
    expect(views.followup?.phoneLoaded).toBe(false)
    expect(views.followup?.rows.every((r) => typeof r.phone === 'string')).toBe(true)
    expect(views.recall?.rows.every((r) => typeof r.phone === 'string')).toBe(true)
    expect(Number.isInteger(views.counts?.followup_left)).toBe(true)
  })

  it('AC-604.3 끝나지 않는 조각(end·abort가 안 옴)은 그 종류만 번호로 끝낸다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    const p = FOLLOWUP.pieces[0]
    h.handler.onScreen({ type: 'piece', id: 'never', kind: p.kind, from: p.from, to: p.to })
    await settle()
    expect(h.all('piece')).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(59_999)
    await settle()
    expect(h.all('piece')).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    await until(() => h.all('piece').length === 1, 'piece')
    expect(h.last('piece')).toEqual({ type: 'piece', id: 'never', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
  })

  it('AC-604.3 끝나지 않는 store.load도 정기 주사만 번호로 끝낸다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const h = harness()
    h.plan()
    h.handler.onScreen({ type: 'stored', id: 'never' })
    await vi.advanceTimersByTimeAsync(60_000)
    await until(() => h.all('stored').length === 1, 'stored')
    expect(h.last('stored')).toEqual({ type: 'stored', ok: false, code: 'E-BRIDGE-BAD-REPLY', recall: [] })
  })

  it('AC-604.3 build는 진행 중인 조각이 끝난 뒤에 만든다', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    await h.pieces(FOLLOWUP.pieces.slice(0, -1))
    const last = FOLLOWUP.pieces[FOLLOWUP.pieces.length - 1]
    h.handler.onScreen({ type: 'piece', id: 'late', kind: last.kind, from: last.from, to: last.to })
    h.handler.onScreen({ type: 'build', today: TODAY })
    await settle()
    expect(h.all('views')).toHaveLength(0)
    h.deliver('late', last)
    await until(() => h.all('views').length === 1, 'views')
    expect(h.last('views').followup?.rows).toHaveLength(7)
  })

  it('AC-604.3 새 plan 뒤에 끝난 옛 조각은 쓰지 않고 답만 한다', async () => {
    const h = harness()
    h.plan()
    const p = FOLLOWUP.pieces[0]
    h.handler.onScreen({ type: 'piece', id: 'old', kind: p.kind, from: p.from, to: p.to })
    h.plan()
    h.deliver('old', p)
    await until(() => h.all('piece').length === 1, 'piece')
    expect(h.last('piece')).toMatchObject({ id: 'old', ok: false })
    await h.pieces(FOLLOWUP.pieces.slice(1))
    await h.build()
    expect(h.last('views').followup).toBeNull()
    expect(h.last('views').codes.followup).toBe('E-BRIDGE-BAD-REPLY')
  })

  it('AC-604.3 새 plan은 앞 읽기의 실패 번호를 지운다', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    const first = FOLLOWUP.pieces[0]
    h.handler.onScreen({ type: 'piece', kind: first.kind, from: first.from, to: first.to, code: 'E-BIT-READ-FAILED' })
    h.plan()
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    expect(h.last('views').codes).toEqual({})
    expect(h.last('views').followup).not.toBeNull()
  })

  it('AC-604.3 오늘 값이 날짜가 아니면 번호로 답한다(plan·build)', async () => {
    const h = harness()
    h.handler.onScreen({ type: 'plan', today: '어제' })
    expect(h.last('plan')).toEqual({ type: 'plan', followup: [], recall: null, code: 'E-BRIDGE-BAD-REPLY' })
    h.handler.onScreen({ type: 'build', today: 3 })
    await until(() => h.all('views').length === 1, 'views')
    expect(h.last('views')).toEqual({
      type: 'views',
      followup: null,
      recall: null,
      counts: null,
      codes: { followup: 'E-BRIDGE-BAD-REPLY', recall: 'E-BRIDGE-BAD-REPLY' },
    })
  })

  it('AC-604.3 모양이 틀린 메시지는 던지지 않고 무시하거나 번호로 답한다', async () => {
    const h = harness()
    for (const message of [null, undefined, 3, 'x', [], {}, { type: 'nope' }]) {
      expect(() => h.handler.onScreen(message)).not.toThrow()
      expect(() => h.handler.onPort(message)).not.toThrow()
    }
    expect(() => h.handler.onPort({ type: 'chunk', id: 3, seq: 0, data: 'x' })).not.toThrow()
    expect(() => h.handler.onPort({ type: 'end' })).not.toThrow()
    expect(() => h.handler.onPort({ type: 'abort' })).not.toThrow()

    h.handler.onScreen({ type: 'mark', on: 'x' })
    expect(h.last('marked')).toMatchObject({ ok: false })

    await h.stored(FIRST)
    h.handler.onScreen({ type: 'mark', key: 3, on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ key: '', ok: false, code: 'E-BRIDGE-REJECTED' })
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: 'x', today: TODAY })
    expect(h.last('marked')).toMatchObject({ key: KEY_A, ok: false, code: 'E-BRIDGE-REJECTED' })
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: '어제' })
    expect(h.last('marked')).toMatchObject({ key: KEY_A, ok: false, code: 'E-BRIDGE-REJECTED' })

    h.handler.onScreen({ type: 'piece', id: 'k', kind: 'other', from: 'a', to: 'b' })
    expect(h.last('piece')).toEqual({ type: 'piece', id: 'k', ok: false, code: 'E-BRIDGE-REJECTED' })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-604.1 abort의 번호가 번호 모양이 아니면 그대로 넘기지 않는다', async () => {
    const h = harness()
    h.plan()
    const p = FOLLOWUP.pieces[0]
    h.handler.onPort({ type: 'abort', id: 'x', code: '가상환자01' })
    h.handler.onScreen({ type: 'piece', id: 'x', kind: p.kind, from: p.from, to: p.to })
    await until(() => h.all('piece').length === 1, 'piece')
    expect(h.last('piece')).toEqual({ type: 'piece', id: 'x', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(CODE.test(String(h.last('piece').code))).toBe(true)
  })

  it('AC-604.1 조각 칸 모양이 틀리면 그 요청을 끝내고 반쪽 자료를 쓰지 않는다', async () => {
    const h = harness()
    h.plan()
    const p = FOLLOWUP.pieces[0]
    h.handler.onPort({ type: 'chunk', id: 'x', seq: 0, data: 3 })
    h.handler.onScreen({ type: 'piece', id: 'x', kind: p.kind, from: p.from, to: p.to })
    await until(() => h.all('piece').length === 1, 'piece')
    expect(h.last('piece')).toEqual({ type: 'piece', id: 'x', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
  })
})

// ── 비트 명단: 예약 문자 명단 · 장기 미방문 명단(spec patients-bit-lists TASK-4) ─────
// 이름·전화·차트번호·날짜는 모두 지어낸 값이다. 오늘(TODAY)은 2026-11-02 월요일이다

type Harness = ReturnType<typeof harness>
type BitTool = 'reservations' | 'lapsed'

const RSV_RANGE = { from: '2026-10-03', to: '2026-11-16' } // 오늘−30일 ~ 오늘+14일
const LAPSED_RANGE = { from: '2024-11-03', to: '2026-10-02' } // 24달 전 다음 날 ~ 1달 전
const RSV_ROWS = [
  ['770001', '가상예약01', '010-0000-7701', '202611030900', 'WR', null, 0, null],
  ['770002', '가상예약02', '010-0000-7702', '202611031430', 'WR', null, 0, null],
  ['770003', '가상예약03', '', '202611031000', 'NR', null, 0, null],
  ['770004', '가상예약04', '010-0000-7704', '202611040930', 'WR', null, 0, null],
  ['770005', '가상예약05', '010-0000-7705', '202610301700', 'CR', null, 0, null],
  ['770006', '가상예약06', '010-0000-7706', '202610281000', 'WN', 'OS', 1, null],
  ['770007', '가상예약07', '010-0000-7707', '202610291100', 'CR', null, 0, '20261031'],
]
const LAPSED_ROWS = [
  ['880001', '가상미방01', '010-0000-8801', '20260915', 5, 0, [['MM042', '도수치료 30분']]],
  ['880002', '가상미방02', '010-0000-8802', '20260820', 2, 1, []],
  ['880003', '가상미방03', '010-0000-8803', '20260301', 3, 0, [['INJ1', null]]],
]
const RESERVATIONS = { v: 1, kind: 'reservation', ...RSV_RANGE, today: TODAY, rows: RSV_ROWS }
const LAPSED = { v: 1, kind: 'lapsed', ...LAPSED_RANGE, today: TODAY, rows: LAPSED_ROWS }
const BIT_CHARTS = [...RSV_ROWS, ...LAPSED_ROWS].map((row) => row[0] as string)

const KEY_S1 = 's|770001|202611030900'
const KEY_S2 = 's|770002|202611031430'
const KEY_S3 = 's|770003|202611031000'
const KEY_L1 = 'l|880001|20260915'
const KEY_L2 = 'l|880002|20260820'

const RSV_FILTERS = { day: '2026-11-03', withDate: true, unsentOnly: true, missedDays: 7, notYetOnly: true }
const LAPSED_FILTERS = { bucket: '1-3', rx: { kind: 'all' }, groups: [{ name: '도수치료', codes: ['MM042'] }] }
const EMPTY_STORE = { v: 1, marks: {}, recall: { from: null, readThrough: null, records: [] } }

// 도구를 처음 열 때: 화면이 스트림을 열고(조각은 포트로 온다) {type: 'list', tool, id, today}를 보낸다
async function list(h: Harness, tool: BitTool, reply: unknown, today = TODAY) {
  const id = h.newId()
  const before = h.all('list-view').length
  h.deliver(id, reply)
  h.handler.onScreen({ type: 'list', tool, id, today })
  await until(() => h.all('list-view').length > before, 'list-view')
  return h.last('list-view')
}

function filteredOf<T extends BitTool>(h: Harness, tool: T) {
  const found = h.all('filtered').filter((m): m is Extract<PatientsWorkerMessage, { type: 'filtered'; tool: T }> => m.tool === tool)
  if (!found.length) throw new Error(`filtered 없음: ${tool}`)
  return found[found.length - 1]
}
const filteredCount = (h: Harness, tool: BitTool) => h.all('filtered').filter((m) => m.tool === tool).length
const rsvView = (h: Harness) => filteredOf(h, 'reservations')
const lapsedView = (h: Harness) => filteredOf(h, 'lapsed')

// 차트번호는 줄 열쇠(key·keys) 안에만 있다. 열쇠와 읽은 시각(숫자)을 뺀 글자에는 차트번호가 없다(AC-2802.7)
function expectNoChartText(posted: readonly unknown[]) {
  posted.forEach((message, index) => {
    const text = JSON.stringify(message, (name, inner: unknown) => (name === 'key' || name === 'keys' || name === 'readAt' ? undefined : inner))
    for (const chart of BIT_CHARTS) expect(text.includes(chart), `메시지 ${index}`).toBe(false)
  })
}
// 화면에 간 줄 열쇠를 모은다
function keysIn(value: unknown, into: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((inner) => keysIn(inner, into))
  else if (value && typeof value === 'object') {
    for (const [name, inner] of Object.entries(value)) {
      if (name === 'key' && typeof inner === 'string') into.push(inner)
      else if (name === 'keys' && Array.isArray(inner)) into.push(...(inner as string[]))
      else keysIn(inner, into)
    }
  }
  return into
}

describe('비트 명단 읽기 (AC-2802.2·AC-2802.6)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('AC-2802.2 예약 list: 오늘로 정한 기간(오늘−30일 ~ 오늘+14일) 답을 읽어 처음 고를 날·내일·모레 인원수·읽은 시각·줄 수를 보낸다', async () => {
    const h = harness()
    const before = Date.now()
    const view = await list(h, 'reservations', RESERVATIONS)
    expect(view).toEqual({
      type: 'list-view',
      tool: 'reservations',
      ok: true,
      readAt: expect.any(Number),
      total: 7,
      pick: { preset: 'tomorrow', day: '2026-11-03', note: null },
      dayCounts: { tomorrow: 3, after: 1 },
    })
    const readAt = (view as { readAt: number }).readAt
    expect(readAt >= before && readAt <= Date.now()).toBe(true)
  })

  it('AC-2802.2 장기 미방문 list: 24달 전 다음 날 ~ 1달 전 답을 읽는다. 물어본 기간과 다른 답은 그 도구만 E-BRIDGE-BAD-REPLY', async () => {
    const h = harness()
    expect(await list(h, 'lapsed', LAPSED)).toEqual({ type: 'list-view', tool: 'lapsed', ok: true, readAt: expect.any(Number), total: 3 })
    expect(await list(h, 'reservations', { ...RESERVATIONS, from: '2026-10-04' })).toEqual({ type: 'list-view', tool: 'reservations', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(await list(h, 'lapsed', { ...LAPSED, to: '2026-10-01' })).toEqual({ type: 'list-view', tool: 'lapsed', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    // 다른 종류의 답(장기 미방문 자리에 예약 답)도 쓰지 않는다
    expect(await list(h, 'lapsed', RESERVATIONS)).toMatchObject({ ok: false, code: 'E-BRIDGE-BAD-REPLY' })
  })

  it('AC-2802.2 새 도구 읽기는 F/U·정기 주사 읽기와 따로다: plan·저장 전에도 읽고, 끝나지 않은 명단이 F/U build를 기다리게 하지 않는다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const h = harness()
    expect(await list(h, 'lapsed', LAPSED)).toMatchObject({ ok: true })
    h.handler.onScreen({ type: 'list', tool: 'reservations', id: 'slow-list', today: TODAY })
    await h.open()
    expect(h.last('views').followup).not.toBeNull()
    expect(h.last('views').recall).not.toBeNull()
    expect(h.all('list-view')).toHaveLength(1)
    // 오지 않는 명단은 그 도구만 번호로 끝낸다
    await vi.advanceTimersByTimeAsync(60_000)
    await until(() => h.all('list-view').length === 2, 'list-view')
    expect(h.last('list-view')).toEqual({ type: 'list-view', tool: 'reservations', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
  })

  it('AC-2802.2 F/U [다시 불러오기](reload)는 읽어 둔 새 도구 명단을 지우지 않는다', async () => {
    const h = harness()
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'reload' })
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    expect(rsvView(h).rows.map((r) => r.key)).toEqual([KEY_S1, KEY_S3, KEY_S2])
  })

  it('AC-2802.6 답 모양이 틀리면 그 도구만 실패한다: 다른 새 도구·F/U·정기 주사는 그대로이고 번호만 간다', async () => {
    const h = harness()
    await h.open()
    const views = h.all('views').length
    expect(await list(h, 'lapsed', LAPSED)).toMatchObject({ ok: true })
    const broken = { ...RESERVATIONS, rows: [['770001', '가상예약01', '010-0000-7701', '2026-11-03 09:00', 'WR', null, 0, null]] }
    const bad = await list(h, 'reservations', broken)
    expect(bad).toEqual({ type: 'list-view', tool: 'reservations', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expectCodesOnly(bad)
    expectNoChartText([bad])

    h.handler.onScreen({ type: 'filter', tool: 'lapsed', filters: LAPSED_FILTERS })
    expect(lapsedView(h).rows.map((r) => r.key)).toEqual([KEY_L1, KEY_L2])
    // 읽은 명단이 없으면 고르기 답이 없다(지어낸 줄 없음)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    expect(filteredCount(h, 'reservations')).toBe(0)
    expect(h.all('views')).toHaveLength(views)
    h.handler.onScreen({ type: 'filter', tool: 'followup', filters: { kind: '', includeCond: false, includePast: false, from: '2026-11-03', to: '2026-11-03' } })
    const followup = h.last('filtered')
    expect(followup.tool === 'followup' && followup.rows.map((r) => r.key)).toEqual([KEY_A, KEY_B])
  })

  it('AC-2802.6 스트림이 거절되면 화면이 알린 번호, 도우미 abort는 그 번호, 번호 모양이 아니면 E-BRIDGE-BAD-REPLY', async () => {
    const h = harness()
    h.handler.onScreen({ type: 'list', tool: 'lapsed', today: TODAY, code: 'E-BRIDGE-DISCONNECTED' })
    expect(h.last('list-view')).toEqual({ type: 'list-view', tool: 'lapsed', ok: false, code: 'E-BRIDGE-DISCONNECTED' })
    h.handler.onScreen({ type: 'list', tool: 'lapsed', today: TODAY, code: '가상미방01' })
    expect(h.last('list-view')).toEqual({ type: 'list-view', tool: 'lapsed', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    h.handler.onPort({ type: 'abort', id: 'helper-no', code: 'E-HELPER-BAD-MESSAGE' })
    h.handler.onScreen({ type: 'list', tool: 'reservations', id: 'helper-no', today: TODAY })
    await until(() => h.all('list-view').length === 3, 'list-view')
    expect(h.last('list-view')).toEqual({ type: 'list-view', tool: 'reservations', ok: false, code: 'E-HELPER-BAD-MESSAGE' })
  })

  it('AC-2802.6 읽기가 실패하면 그 도구의 앞 명단을 버린다: 고르기 답이 없고 그 줄 표시는 거절한다', async () => {
    const h = harness()
    await h.stored(FIRST)
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    expect(filteredCount(h, 'reservations')).toBe(1)
    expect(await list(h, 'reservations', { ...RESERVATIONS, v: 2 })).toMatchObject({ ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    expect(filteredCount(h, 'reservations')).toBe(1)
    h.handler.onScreen({ type: 'mark', key: KEY_S1, on: true, today: TODAY })
    expect(h.last('marked')).toEqual({ type: 'marked', key: KEY_S1, ok: false, code: 'E-BRIDGE-REJECTED', counts: null })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-2802.6 같은 도구를 잇따라 읽으면 마지막 읽기만 답한다(앞 읽기의 늦은 답은 쓰지 않는다)', async () => {
    const h = harness()
    h.handler.onScreen({ type: 'list', tool: 'reservations', id: 'first', today: TODAY })
    expect(await list(h, 'reservations', { ...RESERVATIONS, rows: RSV_ROWS.slice(0, 2) })).toMatchObject({ ok: true, total: 2 })
    h.deliver('first', RESERVATIONS)
    await settle()
    await sleep(50)
    expect(h.all('list-view')).toHaveLength(1)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    expect(rsvView(h).rows.map((r) => r.key)).toEqual([KEY_S1, KEY_S2])
  })

  it('AC-2802.6 모양이 틀린 list·filter·mark-many 메시지에도 던지지 않고, 오늘이 날짜가 아니면 번호로 답한다', async () => {
    const h = harness()
    for (const message of [
      { type: 'list' },
      { type: 'list', tool: 'other', id: 'q', today: TODAY },
      { type: 'list', tool: 'lapsed', id: 3, today: TODAY },
      { type: 'mark-many' },
      { type: 'mark-many', keys: 'x', on: true, today: TODAY },
      { type: 'filter', tool: 'lapsed', filters: 'x' },
      { type: 'filter', tool: 'reservations' },
    ]) {
      expect(() => h.handler.onScreen(message)).not.toThrow()
    }
    // 읽은 명단이 없으면 고르기 답이 없다
    expect(filteredCount(h, 'reservations')).toBe(0)
    expect(filteredCount(h, 'lapsed')).toBe(0)
    expect(await list(h, 'lapsed', LAPSED, '어제')).toEqual({ type: 'list-view', tool: 'lapsed', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(h.sent).toHaveLength(0)
  })
})

describe('비트 명단 고르기 (AC-2802.7)', () => {
  it('AC-2802.7 예약 filter: 고른 날 줄·복사 글과 그 글의 줄 열쇠·지난 예약 중 안 오신 분·표시를 불러왔는지', async () => {
    const h = harness()
    await h.stored(FIRST)
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    const view = rsvView(h)
    expect(view.day).toBe('2026-11-03')
    expect(view.rows).toEqual([
      { key: KEY_S1, time: '오전 9:00', name: '가상예약01', phone: '010-0000-7701', sent: false },
      { key: KEY_S3, time: '오전 10:00', name: '가상예약03', phone: '', sent: false },
      { key: KEY_S2, time: '오후 2:30', name: '가상예약02', phone: '010-0000-7702', sent: false },
    ])
    expect(view.copy).toEqual({
      list: '2026-11-03 (화) — 2명\t\t\t\n가상예약01\t010-0000-7701\t가상예약01\t오전 9:00\n가상예약02\t010-0000-7702\t가상예약02\t오후 2:30',
      keys: [KEY_S1, KEY_S2],
    })
    expect(view.missed.range).toEqual({ from: '2026-10-26', to: '2026-11-01' })
    expect(view.missed.summary).toEqual({ total: 3, missed: 2, percent: 67, notYet: 1 })
    expect(view.missed.rows.map((r) => r.key)).toEqual(['s|770005|202610301700'])
    expect(view.missed.copy).toEqual({ list: '가상예약05\t010-0000-7705\t가상예약05\t10월 30일', count: 1 })
    expect(view.marksLoaded).toBe(true)
  })

  it('AC-2802.7 장기 미방문 filter: 화면이 실어 보낸 처방 추세 묶음으로 고른 묶음·마지막 진료의 줄·건수·기간·복사 글', async () => {
    const h = harness()
    await h.stored(FIRST)
    await list(h, 'lapsed', LAPSED)
    h.handler.onScreen({ type: 'filter', tool: 'lapsed', filters: { ...LAPSED_FILTERS, rx: { kind: 'group', name: '도수치료' } } })
    const view = lapsedView(h)
    expect(view.rows.map((r) => [r.key, r.groups, r.daysAgo, r.visits, r.reserved, r.contacted])).toEqual([[KEY_L1, ['도수치료'], 48, 5, false, false]])
    expect(view.counts).toEqual({ '1-3': 1, '3-6': 0, '6-12': 0, '12-24': 0 })
    expect(view.range).toEqual({ from: '2026-08-03', to: '2026-10-02' })
    expect(view.groupNames).toEqual(['도수치료'])
    expect(view.copy).toEqual({ list: '가상미방01\t010-0000-8801\t가상미방01\t9월 15일', count: 1 })
    expect(view.marksLoaded).toBe(true)
    h.handler.onScreen({ type: 'filter', tool: 'lapsed', filters: { bucket: '6-12', rx: { kind: 'none' }, groups: null } })
    expect(lapsedView(h).rows.map((r) => [r.key, r.rxNames])).toEqual([['l|880003|20260301', ['INJ1']]])
  })

  it('AC-2802.7 고른 값 모양이 틀리면 기본값(처음 고를 날·지난 7일·켜짐·1~3달·전체·묶음 없음)으로 거른다', async () => {
    const h = harness()
    await list(h, 'reservations', RESERVATIONS)
    await list(h, 'lapsed', LAPSED)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: { day: '내일', missedDays: 3, withDate: 'x', unsentOnly: 1 } })
    const rsv = rsvView(h)
    expect(rsv.day).toBe('2026-11-03')
    expect(rsv.missed.range).toEqual({ from: '2026-10-26', to: '2026-11-01' })
    expect(rsv.missed.rows).toHaveLength(1)
    expect(rsv.copy.list.startsWith('2026-11-03 (화) — 2명')).toBe(true)
    h.handler.onScreen({ type: 'filter', tool: 'lapsed', filters: { bucket: '2-4', rx: { kind: 'group' }, groups: 'x' } })
    const lapsed = lapsedView(h)
    expect(lapsed.rows.map((r) => r.key)).toEqual([KEY_L1, KEY_L2])
    expect(lapsed.rows[0].groups).toEqual([])
    expect(lapsed.rows[0].rxNames).toEqual(['도수치료 30분'])
  })

  it('AC-2802.7 화면으로 가는 메시지(list-view·filtered·marked)에 차트번호 글자가 없다: 차트번호는 줄 열쇠 안에만 있다', async () => {
    const h = harness()
    await h.stored(FIRST)
    await list(h, 'reservations', RESERVATIONS)
    await list(h, 'lapsed', LAPSED)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: { ...RSV_FILTERS, missedDays: 30, notYetOnly: false } })
    h.handler.onScreen({ type: 'filter', tool: 'lapsed', filters: LAPSED_FILTERS })
    h.handler.onScreen({ type: 'filter', tool: 'lapsed', filters: { ...LAPSED_FILTERS, bucket: '6-12' } })
    h.handler.onScreen({ type: 'mark', key: KEY_S1, on: true, today: TODAY })
    h.sentOk(0)
    h.handler.onScreen({ type: 'mark-many', keys: [KEY_S2], on: true, today: TODAY })
    h.sentOk(1)
    h.handler.onScreen({ type: 'mark', key: KEY_L1, on: true, today: TODAY })
    h.sentFail(2, 'E-STORE-FAILED')
    const failed = await list(h, 'lapsed', { ...LAPSED, rows: [['880001', '가상미방01', '010-0000-8801', '20260915', 1, 0, []]] })
    expect(failed).toMatchObject({ ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expectCodesOnly(failed)

    expect([...new Set(h.posted.map((m) => m.type))].sort()).toEqual(['filtered', 'list-view', 'marked', 'stored'])
    expectNoChartText(h.posted)
    expectNoRawText(h.posted)
    // 화면에 간 열쇠는 읽은 줄의 열쇠뿐이다
    const known = new Set([...RSV_ROWS.map((row) => `s|${row[0]}|${row[3]}`), ...LAPSED_ROWS.map((row) => `l|${row[0]}|${row[3]}`)])
    const keys = keysIn(h.posted)
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) expect(known.has(key), key).toBe(true)
  })
})

describe('비트 명단 표시 (AC-2803.8·AC-2804.5·AC-2806.1·AC-2806.3·AC-2806.4)', () => {
  it('AC-2803.8 보냄 표시: s| 열쇠를 F/U와 같은 저장(contact.marks)에 표시한 날로 남기고, 저장되면 고른 날 줄이 보냄으로 다시 온다', async () => {
    const h = harness()
    await h.open()
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    const saves = h.sent.length
    const before = filteredCount(h, 'reservations')
    h.handler.onScreen({ type: 'mark', key: KEY_S1, on: true, today: TODAY })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.sent[saves].cmd).toBe('store.save')
    expect(h.saved(saves).contact.marks).toEqual({ [KEY_S1]: TODAY })
    await settle()
    expect(h.all('marked')).toHaveLength(0)
    expect(filteredCount(h, 'reservations')).toBe(before)

    h.sentOk(saves)
    expect(h.last('marked')).toEqual({ type: 'marked', key: KEY_S1, ok: true, counts: { followup_left: 2, injection_left: 3 } })
    expect(filteredCount(h, 'reservations')).toBe(before + 1)
    const view = rsvView(h)
    expect(rowOf(view.rows, KEY_S1).sent).toBe(true)
    expect(view.copy.keys).toEqual([KEY_S2])

    // 끄면 지운다
    h.handler.onScreen({ type: 'mark', key: KEY_S1, on: false, today: TODAY })
    expect(h.saved(saves + 1).contact.marks).toEqual({})
    h.sentOk(saves + 1)
    expect(rowOf(rsvView(h).rows, KEY_S1).sent).toBe(false)
  })

  it('AC-2803.8 다시 불러와도 남는다: 저장한 글자를 새로 불러오고 명단을 다시 읽어도 보냄이다', async () => {
    const h = harness()
    await h.stored(FIRST)
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'mark', key: KEY_S1, on: true, today: TODAY })
    h.sentOk(0)
    const saved = h.saved(0).contact
    h.handler.onScreen({ type: 'reload' })
    await h.stored(saved)
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    expect(rowOf(rsvView(h).rows, KEY_S1).sent).toBe(true)
  })

  it('AC-2803.8 [보냄으로 표시 (N명)]: mark-many는 방금 복사한 줄 열쇠를 저장 한 번에 표시하고 열쇠마다 marked로 답한다', async () => {
    const h = harness()
    await h.stored(FIRST)
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    const keys = rsvView(h).copy.keys
    expect(keys).toEqual([KEY_S1, KEY_S2])
    h.handler.onScreen({ type: 'mark-many', keys, on: true, today: TODAY })
    expect(h.sent).toHaveLength(1)
    expect(h.saved(0).contact.marks).toEqual({ [KEY_S1]: TODAY, [KEY_S2]: TODAY })
    await settle()
    expect(h.all('marked')).toHaveLength(0)
    h.sentOk(0)
    expect(h.all('marked').map((m) => [m.key, m.ok])).toEqual([
      [KEY_S1, true],
      [KEY_S2, true],
    ])
    expect(h.sent).toHaveLength(1)
    const view = rsvView(h)
    expect(view.rows.filter((r) => r.sent).map((r) => r.key)).toEqual([KEY_S1, KEY_S2])
    expect(view.copy).toEqual({ list: '', keys: [] })
  })

  it('AC-2803.8 mark-many 저장이 실패하면 열쇠마다 그 번호로 답하고 표시는 그대로다', async () => {
    const h = harness()
    await h.stored(FIRST)
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    const before = filteredCount(h, 'reservations')
    h.handler.onScreen({ type: 'mark-many', keys: [KEY_S1, KEY_S2], on: true, today: TODAY })
    h.sentFail(0, 'E-STORE-FAILED')
    expect(h.all('marked')).toEqual([
      { type: 'marked', key: KEY_S1, ok: false, code: 'E-STORE-FAILED', counts: null },
      { type: 'marked', key: KEY_S2, ok: false, code: 'E-STORE-FAILED', counts: null },
    ])
    expect(filteredCount(h, 'reservations')).toBe(before)
    h.handler.onScreen({ type: 'mark', key: KEY_S3, on: true, today: TODAY })
    expect(h.saved(1).contact.marks).toEqual({ [KEY_S3]: TODAY })
  })

  it('AC-2803.8 mark-many: 저장을 못 불러왔으면 그 번호, 모르는 열쇠·F/U 열쇠·on이 true가 아님·날짜 아님은 거절하고 저장하지 않는다', async () => {
    const h = harness()
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'mark-many', keys: [KEY_S1], on: true, today: TODAY })
    expect(h.last('marked')).toEqual({ type: 'marked', key: KEY_S1, ok: false, code: 'E-STORE-FAILED', counts: null })
    await h.stored(FIRST)
    for (const over of [
      { keys: [KEY_S1, 's|770001|202611039999'] },
      { keys: [KEY_S1, KEY_A] },
      { keys: [KEY_S1, '__proto__'] },
      { on: false },
      { today: '어제' },
    ]) {
      const replies = h.all('marked').length
      h.handler.onScreen({ type: 'mark-many', keys: [KEY_S1], on: true, today: TODAY, ...over })
      const answered = h.all('marked').slice(replies)
      expect(answered.map((m) => m.key)).toEqual('keys' in over ? over.keys : [KEY_S1])
      for (const m of answered) expect(m).toMatchObject({ ok: false, code: 'E-BRIDGE-REJECTED' })
    }
    h.handler.onScreen({ type: 'mark-many', keys: [], on: true, today: TODAY })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-2803.8 저장을 못 불러왔으면 고르기 답은 marksLoaded false이고 보냄은 모두 꺼져 있다. 저장을 불러오거나 못 불러오면 Worker가 고른 값으로 다시 보낸다', async () => {
    const h = harness()
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    expect(rsvView(h).marksLoaded).toBe(false)
    expect(rsvView(h).rows.some((r) => r.sent)).toBe(false)
    const before = filteredCount(h, 'reservations')
    await h.stored({ ...EMPTY_STORE, marks: { [KEY_S1]: '2026-11-01' } })
    expect(filteredCount(h, 'reservations')).toBe(before + 1)
    expect(rsvView(h).marksLoaded).toBe(true)
    expect(rowOf(rsvView(h).rows, KEY_S1).sent).toBe(true)
    await h.storedAbort('E-STORE-FAILED')
    expect(filteredCount(h, 'reservations')).toBe(before + 2)
    expect(rsvView(h).marksLoaded).toBe(false)
    expect(rowOf(rsvView(h).rows, KEY_S1).sent).toBe(false)
  })

  it('AC-2804.5 연락함 표시: l| 열쇠를 같은 저장에 표시한 날로 남기고 저장되면 그 줄이 연락함으로 다시 온다', async () => {
    const h = harness()
    await h.stored(FIRST)
    await list(h, 'lapsed', LAPSED)
    h.handler.onScreen({ type: 'filter', tool: 'lapsed', filters: LAPSED_FILTERS })
    expect(lapsedView(h).marksLoaded).toBe(true)
    h.handler.onScreen({ type: 'mark', key: KEY_L1, on: true, today: TODAY })
    expect(h.saved(0).contact.marks).toEqual({ [KEY_L1]: TODAY })
    h.sentOk(0)
    expect(h.last('marked')).toEqual({ type: 'marked', key: KEY_L1, ok: true, counts: null })
    const view = lapsedView(h)
    expect(rowOf(view.rows, KEY_L1).contacted).toBe(true)
    expect(rowOf(view.rows, KEY_L2).contacted).toBe(false)
    // 읽은 명단에 없는 l| 열쇠는 거절한다
    h.handler.onScreen({ type: 'mark', key: 'l|880001|20250101', on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ key: 'l|880001|20250101', ok: false, code: 'E-BRIDGE-REJECTED' })
    expect(h.sent).toHaveLength(1)
  })

  it('AC-2806.4 저장 글자를 만들 때 지난 예약(s|, 예약 날이 오늘−31일 앞)과 장기 미방문 명단에 없는 l| 표시를 지운다. 장기 미방문을 읽기 전에는 l| 표시를 그대로 둔다', async () => {
    const h = harness()
    await h.stored({
      ...EMPTY_STORE,
      marks: { 's|770009|202610010900': '2026-09-30', 's|770005|202610301700': '2026-10-29', 'l|880009|20250101': '2025-02-01', [KEY_L1]: '2026-10-20' },
    })
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'mark', key: KEY_S1, on: true, today: TODAY })
    expect(h.saved(0).contact.marks).toEqual({ 's|770005|202610301700': '2026-10-29', 'l|880009|20250101': '2025-02-01', [KEY_L1]: '2026-10-20', [KEY_S1]: TODAY })
    h.sentOk(0)
    await list(h, 'lapsed', LAPSED)
    h.handler.onScreen({ type: 'mark', key: KEY_S2, on: true, today: TODAY })
    expect(h.saved(1).contact.marks).toEqual({ 's|770005|202610301700': '2026-10-29', [KEY_L1]: '2026-10-20', [KEY_S1]: TODAY, [KEY_S2]: TODAY })
  })

  it('AC-2806.1 새 도구 표시는 휴대폰 남은 건수(contact_counts)를 바꾸지 않고 F/U·정기 주사 views를 다시 보내지 않는다', async () => {
    const h = harness()
    await h.open()
    const counts = h.last('views').counts
    expect(counts).toEqual({ followup_left: 2, injection_left: 3 })
    const views = h.all('views').length
    await list(h, 'reservations', RESERVATIONS)
    await list(h, 'lapsed', LAPSED)
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_S1, on: true, today: TODAY })
    h.sentOk(saves)
    h.handler.onScreen({ type: 'mark-many', keys: [KEY_S2], on: true, today: TODAY })
    h.sentOk(saves + 1)
    h.handler.onScreen({ type: 'mark', key: KEY_L1, on: true, today: TODAY })
    h.sentOk(saves + 2)
    expect(h.all('marked').map((m) => m.counts)).toEqual([counts, counts, counts])
    expect(h.all('views')).toHaveLength(views)
    // F/U 표시는 지금처럼 views와 줄어든 건수를 보낸다
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.sentOk(saves + 3)
    expect(h.all('views')).toHaveLength(views + 1)
    expect(h.last('marked')).toEqual({ type: 'marked', key: KEY_A, ok: true, counts: { followup_left: 1, injection_left: 3 } })
  })

  it('AC-2806.3 F/U·정기 주사 표시는 지금처럼 저장되고 s|·l| 표시를 지우지 않는다', async () => {
    const h = harness()
    await h.open()
    await list(h, 'reservations', RESERVATIONS)
    await list(h, 'lapsed', LAPSED)
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark', key: KEY_S1, on: true, today: TODAY })
    h.sentOk(saves)
    h.handler.onScreen({ type: 'mark', key: KEY_L1, on: true, today: TODAY })
    h.sentOk(saves + 1)
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.handler.onScreen({ type: 'mark', key: KEY_C, on: true, today: TODAY })
    h.sentOk(saves + 2)
    h.sentOk(saves + 3)
    expect(h.saved(saves + 3).contact.marks).toEqual({ [KEY_S1]: TODAY, [KEY_L1]: TODAY, [KEY_A]: TODAY, [KEY_C]: TODAY })
    expect(rowOf(h.last('views').followup!.rows, KEY_A).contacted).toBe(true)
    expect(rowOf(h.last('views').recall!.rows, KEY_C).contacted).toBe(true)
    expect(h.last('views').counts).toEqual({ followup_left: 1, injection_left: 2 })
  })
})

// ── 엑셀로 받기 · 리비짓 캘린더용 엑셀 · 리비짓에 넣음 표시(spec patients-excel TASK-4) ─────
// 이름·전화·차트번호·날짜는 모두 지어낸 값이다. 파일은 다시 읽어(XLSX.read) 줄을 본다

const KEY_U = 'f|V0201|900107|' // F/U 날짜 미정 줄
const revisitKey = (key: string) => `v|${key}`
const FU_FILTERS = { kind: '', from: TODAY, to: '2026-12-02', includeCond: true, includePast: true }
const RC_FILTERS = { from: TODAY, to: '2026-12-02', overdue: true }

// 화면이 excel·revisit-excel을 보내고 Worker 답(excel)을 기다린다
async function askExcel(h: Harness, message: Record<string, unknown>): Promise<ExcelMessage> {
  const before = h.all('excel').length
  h.handler.onScreen(message)
  await until(() => h.all('excel').length > before, 'excel')
  return h.last('excel')
}

function fileOf(reply: ExcelMessage) {
  if (!reply.ok) throw new Error(`파일 없음: ${reply.code}`)
  expect(reply.bytes).toBeInstanceOf(ArrayBuffer)
  const book = XLSX.read(reply.bytes, { type: 'array', cellNF: true })
  const sheet = book.Sheets[book.SheetNames[0]]
  return { names: book.SheetNames, sheet, rows: XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '' }) }
}

function filteredFollowup(h: Harness) {
  const found = h.all('filtered').filter((m): m is Extract<PatientsWorkerMessage, { type: 'filtered'; tool: 'followup' }> => m.tool === 'followup')
  return found[found.length - 1]
}
function filteredRecall(h: Harness) {
  const found = h.all('filtered').filter((m): m is Extract<PatientsWorkerMessage, { type: 'filtered'; tool: 'recall' }> => m.tool === 'recall')
  return found[found.length - 1]
}

describe('엑셀로 받기: 네 도구 (AC-9601.3·AC-9601.4·AC-9602.1)', () => {
  it('AC-9601.3 AC-9602.1 F/U: 실어 보낸 고르기로 만든 줄(filtered 줄) 그대로 같은 차례로 파일을 만들고 ask·tool·줄 수·파일 이름으로 답한다', async () => {
    const h = harness()
    await h.open({ ...EMPTY_STORE, marks: { [KEY_A]: '2026-11-01' } })
    const files: ReturnType<typeof fileOf>[] = []
    for (const filters of [FU_FILTERS, { ...FU_FILTERS, kind: '주사' }]) {
      h.handler.onScreen({ type: 'filter', tool: 'followup', filters })
      const shown = filteredFollowup(h).rows
      expect(shown.length).toBeGreaterThan(0)
      const reply = await askExcel(h, { type: 'excel', ask: 7, tool: 'followup', filters })
      expect(reply).toMatchObject({ type: 'excel', ask: 7, tool: 'followup', ok: true, fileName: 'F-U명단_2026-11-02_2026-12-02.xlsx', count: shown.length })
      const file = fileOf(reply)
      expect(file.names).toEqual(['F-U 명단'])
      expect(file.rows).toEqual([
        ['연락함', '이름', '차트번호', '전화', '마지막 진료', '다음 날짜', '구분', '근거 문구'],
        ...shown.map((r) => [r.contacted ? '○' : '', r.name, r.chart, r.phone, r.lastVisit, r.next, r.visitKind, r.evidence]),
      ])
      files.push(file)
    }
    // 고르기를 바꾸면 줄도 바뀌고, 연락함 표시가 파일에 ○로 들어간다
    expect(files[1].rows.length).toBeLessThan(files[0].rows.length)
    expect(files[0].rows.find((row) => row[2] === '900101')?.[0]).toBe('○')
  })

  it('AC-14803.4 한 분이 두 줄이면 파일은 두 줄이고 알리는 수는 한 명이다', async () => {
    const h = harness()
    h.plan()
    await h.stored(EMPTY_STORE)
    const [piece] = FOLLOWUP.pieces
    const head = piece.chart[0]
    const at = (key: string) => head.findIndex((cell) => cell.includes(key))
    const base = piece.chart.find((row) => row[at('차트번호')] === '900101')!
    const lines = ['내일 드레싱 f/u', '1주뒤 주사'].map((text) => base.map((cell, i) => (i === at('증상') ? text : cell)))
    await h.piece({ ...piece, chart: [head, ...lines] })
    await h.build()
    const filters = { kind: '', from: TODAY, to: '2026-12-02', includeCond: true, includePast: true }
    h.handler.onScreen({ type: 'filter', tool: 'followup', filters })
    expect(filteredFollowup(h).rows.map((row) => row.chart)).toEqual(['900101', '900101'])
    const reply = await askExcel(h, { type: 'excel', ask: 3, tool: 'followup', filters })
    expect(reply).toMatchObject({ ok: true, count: 1 })
    expect(fileOf(reply).rows).toHaveLength(3)
  })

  it('AC-9601.3 AC-9602.1 정기 주사: 실어 보낸 고르기로 만든 줄 그대로이고 종류는 표 글, 파일 이름은 다음 예정일 고른 기간', async () => {
    const h = harness()
    await h.open()
    h.handler.onScreen({ type: 'filter', tool: 'recall', filters: RC_FILTERS })
    const shown = filteredRecall(h).rows
    expect(shown.length).toBeGreaterThan(0)
    const reply = await askExcel(h, { type: 'excel', ask: 2, tool: 'recall', filters: RC_FILTERS })
    expect(reply).toMatchObject({ type: 'excel', ask: 2, tool: 'recall', ok: true, fileName: '정기주사명단_2026-11-02_2026-12-02.xlsx', count: shown.length })
    const file = fileOf(reply)
    expect(file.names).toEqual(['정기 주사 문자 명단'])
    expect(file.rows).toEqual([
      ['연락함', '종류', '이름', '차트번호', '전화', '마지막 주사', '다음 예정일', '상태', '근거 문구'],
      ...shown.map((r) => [r.contacted ? '○' : '', `${r.label} ${r.months}개월마다`, r.name, r.chart, r.phone, r.last, r.due, r.status, r.evidence]),
    ])
  })

  it('AC-9601.3 AC-9602.3 예약: 고른 날 줄 전부(안 보낸 분만과 상관없이)이고 차트번호는 Worker가 읽은 명단에서 줄 열쇠로 찾는다', async () => {
    const h = harness()
    await h.stored(FIRST)
    await list(h, 'reservations', RESERVATIONS)
    h.handler.onScreen({ type: 'mark', key: KEY_S1, on: true, today: TODAY })
    h.sentOk(0)
    h.handler.onScreen({ type: 'filter', tool: 'reservations', filters: RSV_FILTERS })
    const shown = rsvView(h).rows
    const reply = await askExcel(h, { type: 'excel', ask: 11, tool: 'reservations', filters: RSV_FILTERS })
    expect(reply).toMatchObject({ type: 'excel', ask: 11, tool: 'reservations', ok: true, fileName: '예약문자명단_2026-11-03.xlsx', count: 3 })
    const file = fileOf(reply)
    expect(file.names).toEqual(['예약 문자 명단'])
    expect(file.rows).toEqual([
      ['보냄', '예약 시각', '이름', '차트번호', '전화'],
      ...shown.map((r) => [r.sent ? '○' : '', r.time, r.name, r.key.split('|')[1], r.phone]),
    ])
    expect(file.rows.slice(1).map((row) => [row[0], row[3]])).toEqual([
      ['○', '770001'],
      ['', '770003'],
      ['', '770002'],
    ])
  })

  it('AC-9601.3 AC-9602.1 AC-9602.5 장기 미방문: 10명만 보기와 상관없이 고른 묶음 줄 전부, 차트번호는 읽은 명단에서, 숫자 칸은 숫자', async () => {
    const h = harness()
    await h.stored(FIRST)
    const many = Array.from({ length: 12 }, (_, i) => {
      const n = String(i + 1).padStart(2, '0')
      return [`0088${n}`, `가상미방${n}`, `010-0000-88${n}`, `202609${n}`, i + 2, i === 0 ? 1 : 0, i === 0 ? [['MM042', '도수치료 30분']] : [['X1', '물리치료']]]
    })
    await list(h, 'lapsed', { ...LAPSED, rows: many })
    h.handler.onScreen({ type: 'filter', tool: 'lapsed', filters: LAPSED_FILTERS })
    const shown = lapsedView(h).rows
    expect(shown).toHaveLength(12)
    const reply = await askExcel(h, { type: 'excel', ask: 5, tool: 'lapsed', filters: LAPSED_FILTERS })
    expect(reply).toMatchObject({ type: 'excel', ask: 5, tool: 'lapsed', ok: true, fileName: '장기미방문명단_2026-08-03_2026-10-02.xlsx', count: 12 })
    const file = fileOf(reply)
    expect(file.names).toEqual(['장기 미방문 명단'])
    expect(file.rows).toHaveLength(13)
    expect(file.rows.slice(1)).toEqual(
      shown.map((r) => [r.contacted ? '○' : '', r.name, r.key.split('|')[1], r.phone, r.last, r.daysAgo, (r.groups.length ? r.groups : r.rxNames).join(' · '), r.visits, r.reserved ? '예약 있음' : '']),
    )
    const first = file.rows.find((row) => row[1] === '가상미방01')
    expect(first).toEqual(['', '가상미방01', '008801', '010-0000-8801', '2026-09-01', 62, '도수치료', 2, '예약 있음'])
    expect(file.sheet.C2.t).toBe('s')
    expect(file.sheet.F2.t).toBe('n')
  })

  it('AC-9601.4 보기 모양·읽은 명단이 없으면 파일을 만들지 않고 E-PATIENTS-EXCEL, ask·tool은 그대로 답한다', async () => {
    const h = harness()
    const tools = [
      ['followup', FU_FILTERS],
      ['recall', RC_FILTERS],
      ['reservations', RSV_FILTERS],
      ['lapsed', LAPSED_FILTERS],
    ] as const
    for (const [index, [tool, filters]] of tools.entries()) {
      const reply = await askExcel(h, { type: 'excel', ask: index + 1, tool, filters })
      expect(reply).toEqual({ type: 'excel', ask: index + 1, tool, ok: false, code: 'E-PATIENTS-EXCEL' })
    }
    // 명단 읽기가 실패하면 앞 명단으로 만들지 않는다
    await list(h, 'reservations', RESERVATIONS)
    await list(h, 'reservations', { ...RESERVATIONS, from: '2026-10-04' })
    expect(await askExcel(h, { type: 'excel', ask: 9, tool: 'reservations', filters: RSV_FILTERS })).toEqual({
      type: 'excel',
      ask: 9,
      tool: 'reservations',
      ok: false,
      code: 'E-PATIENTS-EXCEL',
    })
    for (const m of h.all('excel')) expectCodesOnly(m)
  })

  it('AC-9601.4 F/U 읽기가 실패해 보기 모양이 null이어도 다른 도구 파일은 그대로 만든다', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    expect(h.last('views').followup).toBeNull()
    expect(await askExcel(h, { type: 'excel', ask: 1, tool: 'followup', filters: FU_FILTERS })).toMatchObject({ ok: false, code: 'E-PATIENTS-EXCEL' })
    expect(await askExcel(h, { type: 'excel', ask: 2, tool: 'recall', filters: RC_FILTERS })).toMatchObject({ ok: true, tool: 'recall' })
  })

  it('AC-9601.3 저장 줄(store.save 답)을 기다리지 않고 바로 답한다', async () => {
    const h = harness()
    await h.open()
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    expect(h.sent).toHaveLength(2)
    const reply = await askExcel(h, { type: 'excel', ask: 1, tool: 'followup', filters: FU_FILTERS })
    expect(reply.ok).toBe(true)
    expect(h.all('marked')).toHaveLength(0)
  })

  it('AC-9601.4 모양이 틀린 excel 메시지에도 던지지 않는다: ask가 숫자가 아니거나 모르는 도구면 답하지 않고, 고르기가 틀리면 기본값으로 만든다', async () => {
    const h = harness()
    await h.open()
    h.handler.onScreen({ type: 'excel', ask: '1', tool: 'followup', filters: FU_FILTERS })
    h.handler.onScreen({ type: 'excel', ask: 1, tool: 'claim', filters: FU_FILTERS })
    h.handler.onScreen({ type: 'excel', tool: 'followup' })
    await settle()
    expect(h.all('excel')).toHaveLength(0)
    expect(await askExcel(h, { type: 'excel', ask: 3, tool: 'followup', filters: null })).toMatchObject({ ask: 3, ok: true })
  })
})

describe('리비짓 양식 파일 (AC-8605.1·AC-8605.2·AC-9606.1·AC-9606.2)', () => {
  // 화면이 보낸 줄마다 7칸 글(REVISIT_COLUMNS 차례)과 넣을 날짜 하루(day). 값은 모두 지어낸 것이다
  const DAY = '2026-11-03'
  const ROW_1 = ['가상환자01', '010-0000-0101', '', '0900101', '14:30', '진료', '']
  const ROW_2 = [' 가상환자21 ', '010 0000 0201', '', '900201', '', '=1+1', '가상직원']
  const A_TO_G = (row: unknown[]) => row.slice(0, REVISIT_COLUMNS.length)

  it('AC-8605.1 AC-9606.1 화면이 보낸 7칸 글로 리비짓 양식(Sheet1·머리·예시 줄·환자 줄)을 만들고 ask·tool(revisit-followup)·줄 수·리비짓_FU_{넣을 날짜}.xlsx로 답한다', async () => {
    const h = harness()
    const reply = await askExcel(h, { type: 'revisit-excel', ask: 4, tool: 'followup', day: DAY, rows: [ROW_1, ROW_2] })
    expect(reply).toMatchObject({ type: 'excel', ask: 4, tool: 'revisit-followup', ok: true, fileName: '리비짓_FU_2026-11-03.xlsx', count: 2 })
    const file = fileOf(reply)
    expect(file.names).toEqual(['Sheet1'])
    // 예약시간(E)은 시간 칸이라 sheet_to_json이 날짜로 바꾼다 → E는 칸 값으로 따로 본다
    const E = REVISIT_COLUMNS.indexOf('예약시간')
    expect(file.rows.slice(0, 4).map((row) => A_TO_G(row).filter((_, c) => c !== E))).toEqual([
      REVISIT_COLUMNS.filter((_, c) => c !== E),
      ['홍길동', '000-0000-0000', '930710-1', '0001', '일반 진료, 건강검진', '홍길동'],
      ['가상환자01', '01000000101', '', '0900101', '진료', ''],
      ['가상환자21', '01000000201', '', '900201', '=1+1', '가상직원'],
    ])
    expect(file.sheet.E1).toMatchObject({ t: 's', v: '예약시간' })
    expect(file.sheet.E2).toMatchObject({ t: 'n', v: 0.625, z: 'h:mm' })
    expect(file.sheet.E3).toMatchObject({ t: 'n', v: 870 / 1440, z: 'h:mm' })
    expect(file.sheet.E4?.v).toBeUndefined()
    expect(file.sheet.D3).toMatchObject({ t: 's', v: '0900101', z: '@' })
    expect(file.sheet.F4.f).toBeUndefined()
    expect(file.sheet.H3.v).toBe('안내사항')
  })

  it('AC-8605.1 AC-9606.1 정기 주사는 tool revisit-recall · 리비짓_정기주사_{넣을 날짜}.xlsx', async () => {
    const h = harness()
    const reply = await askExcel(h, { type: 'revisit-excel', ask: 1, tool: 'recall', day: DAY, rows: [ROW_1] })
    expect(reply).toMatchObject({ type: 'excel', ask: 1, tool: 'revisit-recall', ok: true, fileName: '리비짓_정기주사_2026-11-03.xlsx', count: 1 })
    expect(fileOf(reply).names).toEqual(['Sheet1'])
  })

  it('AC-8605.1 AC-9606.2 칸은 100자까지, 줄은 1,000개까지 받는다', async () => {
    const h = harness()
    const long = ['가'.repeat(100), '', '', '', '', '', '']
    expect(await askExcel(h, { type: 'revisit-excel', ask: 1, tool: 'followup', day: DAY, rows: [long] })).toMatchObject({ ok: true, count: 1 })
    const reply = await askExcel(h, { type: 'revisit-excel', ask: 2, tool: 'followup', day: DAY, rows: Array.from({ length: 1000 }, () => ROW_1) })
    expect(reply).toMatchObject({ ok: true, count: 1000 })
  })

  it('AC-8605.2 AC-9606.2 줄이 없거나 1,000개를 넘거나 7칸 글이 아니거나(옛 10칸 포함) 칸이 100자를 넘거나 예약시간이 틀려 만들기가 던지면 파일을 만들지 않고 E-PATIENTS-EXCEL', async () => {
    const h = harness()
    const OLD_ROW = ['예약 예정', '가상환자01', '010-0000-0101', '', '0900101', '2026-11-03', '14:30', '진료', '', '']
    const bad: unknown[] = [
      [],
      Array.from({ length: 1001 }, () => ROW_1),
      [OLD_ROW],
      [ROW_1.slice(0, 6)],
      [[...ROW_1, '']],
      [[...ROW_1.slice(0, 6), 1]],
      [[...ROW_1.slice(0, 6), null]],
      [['가'.repeat(101), '', '', '', '', '', '']],
      [ROW_1, 'x'],
      'rows',
      null,
      // 줄 모양은 맞지만 예약시간이 빈칸·HH:MM이 아니다(buildRevisitExcel이 던짐)
      [['가상환자01', '', '', '', '25:00', '', '']],
      [ROW_1, ['가상환자21', '', '', '', '오후 2시', '', '']],
    ]
    for (const [index, rows] of bad.entries()) {
      const reply = await askExcel(h, { type: 'revisit-excel', ask: index, tool: 'followup', day: DAY, rows })
      expect(reply, `사례 ${index}`).toEqual({ type: 'excel', ask: index, tool: 'revisit-followup', ok: false, code: 'E-PATIENTS-EXCEL' })
    }
    for (const m of h.all('excel')) expectCodesOnly(m)
  })

  it('AC-8605.2 넣을 날짜(day)가 YYYY-MM-DD 날짜가 아니거나 없으면(옛 today만 보냄) 파일을 만들지 않고 E-PATIENTS-EXCEL', async () => {
    const h = harness()
    const days: Record<string, unknown>[] = [{ day: '내일' }, { day: '2026-13-01' }, { day: '2026-11-3' }, { day: 20261103 }, { day: null }, {}, { today: DAY }]
    for (const [index, day] of days.entries()) {
      const reply = await askExcel(h, { type: 'revisit-excel', ask: 50 + index, tool: 'recall', ...day, rows: [ROW_1] })
      expect(reply, `사례 ${index}`).toEqual({ type: 'excel', ask: 50 + index, tool: 'revisit-recall', ok: false, code: 'E-PATIENTS-EXCEL' })
    }
    for (const m of h.all('excel')) expectCodesOnly(m)
  })

  it('AC-8605.2 ask가 숫자가 아니거나 도구가 F/U·정기 주사가 아니면 답하지 않는다', async () => {
    const h = harness()
    h.handler.onScreen({ type: 'revisit-excel', ask: 'x', tool: 'followup', day: DAY, rows: [ROW_1] })
    h.handler.onScreen({ type: 'revisit-excel', ask: 1, tool: 'lapsed', day: DAY, rows: [ROW_1] })
    await settle()
    expect(h.all('excel')).toHaveLength(0)
  })
})

describe('정기 주사 [완료] 여러 줄 표시 recall-mark (spec kakao-alimtalk AC-11321.3)', () => {
  const LATER = '2026-11-03' // 명단을 연 날(TODAY)을 넘겨 누른 날
  /** 명단을 열고 예정일이 된(건수에 세는) 정기 주사 줄 열쇠 셋을 준다 */
  async function opened(marks: Record<string, string> = {}) {
    const h = harness()
    await h.open({ ...EMPTY_STORE, marks })
    const keys = h
      .last('views')
      .recall!.rows.filter((row) => row.due <= TODAY)
      .map((row) => row.key)
    expect(keys).toHaveLength(3)
    return { h, keys }
  }

  it('AC-11321.3 고른 줄을 저장 한 번에 누른 날로 표시하고 열쇠마다 marked로 답한다. 다시 온 보기 모양에 표시한 날이 있고 남은 건수가 준다', async () => {
    const { h, keys } = await opened()
    const [one, two, rest] = keys
    const saves = h.sent.length
    h.handler.onScreen({ type: 'recall-mark', keys: [one, two, one], on: true, today: LATER })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.saved(saves).contact.marks).toEqual({ [one]: LATER, [two]: LATER })
    h.sentOk(saves)
    expect(h.all('marked').map((m) => [m.key, m.ok, m.counts])).toEqual([one, two].map((key) => [key, true, { followup_left: 2, injection_left: 1 }]))
    const after = h.last('views').recall!.rows
    expect(after.filter((row) => row.contacted).map((row) => [row.key, row.contactedOn])).toEqual([one, two].map((key) => [key, LATER]))
    expect(rowOf(after, rest).contactedOn).toBeUndefined()
  })

  it('AC-11321.3 전에 표시한 줄은 그날이 보인다. [되돌리기](on 거짓)는 그 줄만 지운다', async () => {
    const { h: first, keys } = await opened()
    expect(first.last('views').recall!.rows.every((row) => row.contactedOn === undefined)).toBe(true)
    const [one, two] = keys
    const { h } = await opened({ [one]: '2026-10-30', [two]: '2026-10-31' })
    expect([one, two].map((key) => rowOf(h.last('views').recall!.rows, key).contactedOn)).toEqual(['2026-10-30', '2026-10-31'])
    const saves = h.sent.length
    h.handler.onScreen({ type: 'recall-mark', keys: [one], on: false, today: TODAY })
    expect(h.saved(saves).contact.marks).toEqual({ [two]: '2026-10-31' })
    h.sentOk(saves)
    const after = h.last('views').recall!.rows
    expect(rowOf(after, one)).toMatchObject({ contacted: false })
    expect(rowOf(after, one).contactedOn).toBeUndefined()
    expect(rowOf(after, two)).toMatchObject({ contacted: true, contactedOn: '2026-10-31' })
  })

  it('AC-11321.3 저장이 실패하면 열쇠마다 그 번호로 답하고 표시는 그대로다', async () => {
    const { h, keys } = await opened()
    const views = h.all('views').length
    h.handler.onScreen({ type: 'recall-mark', keys: keys.slice(0, 2), on: true, today: TODAY })
    h.sentFail(1, 'E-STORE-FAILED')
    expect(h.all('marked').map((m) => [m.key, m.ok, m.code])).toEqual(keys.slice(0, 2).map((key) => [key, false, 'E-STORE-FAILED']))
    expect(h.all('views')).toHaveLength(views)
  })

  it('AC-11321.3 정기 주사 줄이 아닌 열쇠가 하나라도 있거나, 1,000개를 넘거나, 값이 틀리면 모두 E-BRIDGE-REJECTED이고 저장하지 않는다', async () => {
    const { h, keys } = await opened()
    const saves = h.sent.length
    const rejected = (message: Record<string, unknown>, asked: string[]) => {
      const replies = h.all('marked').length
      h.handler.onScreen({ type: 'recall-mark', on: true, today: TODAY, ...message } as never)
      const answered = h.all('marked').slice(replies)
      expect(answered.map((m) => m.key)).toEqual(asked)
      for (const m of answered) expect(m).toMatchObject({ ok: false, code: 'E-BRIDGE-REJECTED' })
    }
    for (const bad of [KEY_A, revisitKey(KEY_C), 'r|cartilage|900201|2026-11-03', 's|770001|202611030900', 'r|', '__proto__']) rejected({ keys: [...keys, bad] }, [...keys, bad])
    rejected({ keys, on: 'yes' }, keys)
    rejected({ keys, today: '어제' }, keys)
    const many = Array.from({ length: 1001 }, (_, i) => `r|cartilage|${i}|2026-11-02`)
    rejected({ keys: many }, many)
    rejected({ keys: [] }, [])
    rejected({ keys: 'r|x' }, [])
    rejected({ keys: [1] }, [])
    await settle()
    expect(h.sent).toHaveLength(saves)
  })

  it('AC-11321.3 저장을 못 불러왔으면 그 번호로 실패한다', async () => {
    const h = harness()
    h.plan()
    await h.storedAbort('E-STORE-BROKEN')
    await h.pieces(FOLLOWUP.pieces)
    await h.build()
    h.handler.onScreen({ type: 'recall-mark', keys: [KEY_C], on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ key: KEY_C, ok: false, code: 'E-STORE-BROKEN' })
    expect(h.sent).toHaveLength(0)
  })
})

describe('리비짓에 넣음 표시 revisit-mark (AC-9606.3·AC-9606.4·AC-9606.5·AC-9608.3)', () => {
  const KEYS = [revisitKey(KEY_A), revisitKey(KEY_U), revisitKey(KEY_C)]

  it('AC-9606.3 AC-9608.3 F/U 줄·날짜 미정 줄·정기 주사 줄의 v| 열쇠를 같은 저장(contact.marks, 값 = 오늘)에 한 번에 남기고 열쇠마다 marked로 답한다. store.save 몸통 모양은 그대로다', async () => {
    const h = harness()
    await h.open()
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    h.sentOk(1)
    const counts = h.last('marked').counts
    const saves = h.sent.length
    h.handler.onScreen({ type: 'revisit-mark', keys: KEYS, on: true, today: TODAY })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.sent[saves]).toMatchObject({ type: 'send', cmd: 'store.save' })
    const saved = h.saved(saves)
    expect(Object.keys(saved)).toEqual(['contact'])
    expect(Object.keys(saved.contact).sort()).toEqual(['marks', 'recall', 'v'])
    expect(saved.contact.v).toBe(1)
    expect(saved.contact.marks).toEqual({ [KEY_B]: TODAY, [KEYS[0]]: TODAY, [KEYS[1]]: TODAY, [KEYS[2]]: TODAY })
    await settle()
    expect(h.all('marked')).toHaveLength(1)
    h.sentOk(saves)
    expect(h.all('marked').slice(1)).toEqual(KEYS.map((key) => ({ type: 'marked', key, ok: true, counts })))
  })

  it('AC-9606.5 저장되면 views를 다시 보내고 그 줄들의 revisit이 참이다(연락함·휴대폰 남은 건수는 그대로)', async () => {
    const h = harness()
    await h.open()
    const before = h.last('views')
    const views = h.all('views').length
    h.handler.onScreen({ type: 'revisit-mark', keys: KEYS, on: true, today: TODAY })
    h.sentOk(1)
    expect(h.all('views')).toHaveLength(views + 1)
    const after = h.last('views')
    expect(after.followup!.rows.filter((r) => r.revisit).map((r) => r.key)).toEqual([KEY_A])
    expect(after.followup!.undecided.map((r) => [r.key, r.revisit])).toEqual([[KEY_U, true]])
    expect(after.recall!.rows.filter((r) => r.revisit).map((r) => r.key)).toEqual([KEY_C])
    expect(after.followup!.rows.some((r) => r.contacted)).toBe(false)
    expect(after.counts).toEqual(before.counts)
    expect(after.counts).toEqual({ followup_left: 2, injection_left: 3 })
  })

  it('AC-9606.4 끄기(on false)도 같은 길: 저장에서 지우고 저장되면 revisit이 거짓으로 다시 온다', async () => {
    const h = harness()
    await h.open({ ...EMPTY_STORE, marks: { [KEYS[0]]: '2026-11-01', [KEYS[1]]: '2026-11-01', [KEYS[2]]: '2026-11-01', [KEY_B]: '2026-11-01' } })
    expect(rowOf(h.last('views').followup!.rows, KEY_A).revisit).toBe(true)
    const saves = h.sent.length
    h.handler.onScreen({ type: 'revisit-mark', keys: KEYS, on: false, today: TODAY })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.saved(saves).contact.marks).toEqual({ [KEY_B]: '2026-11-01' })
    h.sentOk(saves)
    expect(h.all('marked').map((m) => [m.key, m.ok])).toEqual(KEYS.map((key) => [key, true]))
    const after = h.last('views')
    expect(after.followup!.rows.some((r) => r.revisit)).toBe(false)
    expect(after.followup!.undecided.map((r) => r.revisit)).toEqual([false])
    expect(after.recall!.rows.some((r) => r.revisit)).toBe(false)
    expect(rowOf(after.followup!.rows, KEY_B).contacted).toBe(true)
  })

  it('AC-9606.4 하나라도 v| 열쇠가 아니거나 안쪽 열쇠가 지금 F/U 줄·날짜 미정 줄·정기 주사 줄이 아니면 모두 E-BRIDGE-REJECTED이고 저장하지 않는다', async () => {
    const h = harness()
    await h.open()
    await list(h, 'reservations', RESERVATIONS)
    const saves = h.sent.length
    for (const bad of [
      KEY_A, // v|가 없음
      revisitKey(KEY_S1), // 비트 명단 줄
      revisitKey('f|V0401|900101|2026-11-04'), // 지금 F/U 줄이 아님
      revisitKey('r|cartilage|900201|2026-11-03'), // 지금 정기 주사 줄이 아님
      `v|f|${KEY_C.slice(2)}`, // 정기 주사 열쇠를 F/U로
      revisitKey(revisitKey(KEY_A)),
      'v|',
      '__proto__',
    ]) {
      const replies = h.all('marked').length
      h.handler.onScreen({ type: 'revisit-mark', keys: [...KEYS, bad], on: true, today: TODAY })
      const answered = h.all('marked').slice(replies)
      expect(answered.map((m) => m.key)).toEqual([...KEYS, bad])
      for (const m of answered) expect(m).toMatchObject({ ok: false, code: 'E-BRIDGE-REJECTED' })
    }
    for (const over of [{ on: 'yes' }, { today: '어제' }]) {
      const replies = h.all('marked').length
      h.handler.onScreen({ type: 'revisit-mark', keys: KEYS, on: true, today: TODAY, ...over })
      const answered = h.all('marked').slice(replies)
      expect(answered.map((m) => m.key)).toEqual(KEYS)
      for (const m of answered) expect(m).toMatchObject({ ok: false, code: 'E-BRIDGE-REJECTED' })
    }
    // 1,000개를 넘으면 받지 않는다
    const replies = h.all('marked').length
    const tooMany = Array.from({ length: 1001 }, (_, i) => revisitKey(`f|X${i}|900101|2026-11-03`))
    h.handler.onScreen({ type: 'revisit-mark', keys: tooMany, on: true, today: TODAY })
    const answered = h.all('marked').slice(replies)
    expect(answered).toHaveLength(1001)
    expect(answered.every((m) => m.ok === false && m.code === 'E-BRIDGE-REJECTED')).toBe(true)
    h.handler.onScreen({ type: 'revisit-mark', keys: [], on: true, today: TODAY })
    h.handler.onScreen({ type: 'revisit-mark', keys: 'v|f|x', on: true, today: TODAY })
    h.handler.onScreen({ type: 'revisit-mark', keys: [1], on: true, today: TODAY })
    await settle()
    expect(h.sent).toHaveLength(saves)
  })

  it('AC-9606.4 그 종류의 보기 모양이 없으면(읽기 전·실패) 그 v| 열쇠는 거절한다', async () => {
    const h = harness()
    await h.stored(FIRST)
    h.handler.onScreen({ type: 'revisit-mark', keys: [revisitKey(KEY_A)], on: true, today: TODAY })
    expect(h.last('marked')).toEqual({ type: 'marked', key: revisitKey(KEY_A), ok: false, code: 'E-BRIDGE-REJECTED', counts: null })
    h.handler.onScreen({ type: 'revisit-mark', keys: [revisitKey(KEY_C)], on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ key: revisitKey(KEY_C), ok: false, code: 'E-BRIDGE-REJECTED' })
    expect(h.sent).toHaveLength(0)
  })

  it('AC-9606.4 저장을 못 불러왔으면 그 번호로 모두 실패하고 send가 없다', async () => {
    const h = harness()
    h.plan()
    await h.storedAbort('E-STORE-BROKEN')
    await h.pieces(FOLLOWUP.pieces)
    await h.build()
    expect(h.last('views').followup?.marksLoaded).toBe(false)
    h.handler.onScreen({ type: 'revisit-mark', keys: [revisitKey(KEY_A), revisitKey(KEY_U)], on: true, today: TODAY })
    expect(h.all('marked')).toEqual([
      { type: 'marked', key: revisitKey(KEY_A), ok: false, code: 'E-STORE-BROKEN', counts: null },
      { type: 'marked', key: revisitKey(KEY_U), ok: false, code: 'E-STORE-BROKEN', counts: null },
    ])
    expect(h.sent).toHaveLength(0)
  })

  it('AC-9606.7 저장이 실패하면 열쇠마다 그 번호로 답하고 views를 다시 보내지 않으며 표시는 그대로다', async () => {
    const h = harness()
    await h.open()
    const views = h.all('views').length
    h.handler.onScreen({ type: 'revisit-mark', keys: KEYS, on: true, today: TODAY })
    h.sentFail(1, 'E-STORE-FAILED')
    expect(h.all('marked').map((m) => [m.key, m.ok, m.code])).toEqual(KEYS.map((key) => [key, false, 'E-STORE-FAILED']))
    expect(h.all('views')).toHaveLength(views)
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    expect(h.saved(2).contact.marks).toEqual({ [KEY_B]: TODAY })
  })

  it('AC-9606.5 AC-9606.8 저장해 둔 표시: 지금 줄에 있는 v| 표시는 다시 열어도 revisit이고, 명단에 없는 v|f| 표시는 92일을 다 읽은 뒤의 저장 때 빠진다', async () => {
    const h = harness()
    const gone = revisitKey('f|V0999|900999|2026-11-05')
    await h.open({ ...EMPTY_STORE, marks: { [KEYS[0]]: '2026-11-01', [KEYS[1]]: '2026-11-01', [KEYS[2]]: '2026-11-01', [gone]: '2026-11-01' } })
    const views = h.last('views')
    expect(rowOf(views.followup!.rows, KEY_A)).toMatchObject({ revisit: true, contacted: false })
    expect(views.followup!.undecided[0].revisit).toBe(true)
    expect(rowOf(views.recall!.rows, KEY_C)).toMatchObject({ revisit: true, contacted: false })
    const kept = { [KEYS[0]]: '2026-11-01', [KEYS[1]]: '2026-11-01', [KEYS[2]]: '2026-11-01' }
    expect(h.saved(0).contact.marks).toEqual({ ...kept, [gone]: '2026-11-01' })
    await h.readPast()
    h.handler.onScreen({ type: 'mark', key: KEY_B, on: true, today: TODAY })
    expect(h.saved(1).contact.marks).toEqual({ ...kept, [KEY_B]: TODAY })
  })

  it('AC-9608.3 mark-many(보냄으로 표시)는 그대로 v| 열쇠를 받지 않는다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    h.handler.onScreen({ type: 'mark-many', keys: [revisitKey(KEY_A)], on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ key: revisitKey(KEY_A), ok: false, code: 'E-BRIDGE-REJECTED' })
    expect(h.sent).toHaveLength(saves)
  })

  it('AC-9606.3 AC-8605.1 화면으로 가는 메시지에는 보낼 글자·조각이 없다(엑셀 답은 바이트·파일 이름·줄 수뿐)', async () => {
    const h = harness()
    await h.open()
    h.handler.onScreen({ type: 'revisit-mark', keys: KEYS, on: true, today: TODAY })
    h.sentOk(1)
    await askExcel(h, { type: 'excel', ask: 1, tool: 'followup', filters: FU_FILTERS })
    await askExcel(h, { type: 'revisit-excel', ask: 2, tool: 'followup', day: '2026-11-03', rows: [['가상환자01', '', '', '', '', '', '']] })
    expectNoRawText(h.posted)
    for (const m of h.all('excel')) expect(Object.keys(m).sort()).toEqual(['ask', 'bytes', 'count', 'fileName', 'ok', 'tool', 'type'])
  })
})

// ── 구글 예약 명단(spec revisit-gcal TASK-2) ─────────────────────────────
// 예약 탭 하루 예약(8칸) → 한 분 한 줄 + 전화번호(Worker가 이미 가진 비트 자료) + F/U 겹침 + v|g| 표시.
// 이름·전화·차트번호·날짜·예약 id는 모두 지어낸 값이다. 오늘(TODAY)은 2026-11-02, 넣을 날짜는 다음 날 2026-11-03이다

const GCAL_DAY = '2026-11-03'
const gAppt = (over: Partial<RevisitGcalAppt> & Pick<RevisitGcalAppt, 'id'>): RevisitGcalAppt => ({
  start: 600,
  len: 30,
  name: '가상예약자',
  chart: null,
  kindName: '진료',
  staffMark: null,
  cancelled: false,
  ...over,
})
const APPTS: RevisitGcalAppt[] = [
  gAppt({ id: 'g-01', start: 540, name: '가상환자01', chart: '900101', kindName: '도수' }), // F/U 전화표 · 같은 날 F/U 예정
  gAppt({ id: 'g-02', start: 570, len: 20, name: '가상환자01', chart: '900101', kindName: '충격파', staffMark: '김' }), // 같은 분
  gAppt({ id: 'g-03', start: 600, name: '가상환자03', chart: '900103' }), // F/U 전화표 · F/U 조건부
  gAppt({ id: 'g-04', start: 630, name: '가상환자21', chart: '900201', kindName: '주사' }), // 정기 주사 기록에만 번호
  gAppt({ id: 'g-05', start: 660, name: '가상예약01', chart: '770001' }), // 예약 문자 명단에만 번호
  gAppt({ id: 'g-06', start: 690, name: '가상미방01', chart: '880001' }), // 장기 미방문 명단에만 번호
  gAppt({ id: 'g-07', start: 720, name: '가상신환', chart: null, kindName: '상담' }), // 차트번호 없음
  gAppt({ id: 'g-08', start: 750, name: '가상환자02', chart: '900102', kindName: '도수', cancelled: true }), // 취소
]
const G1 = 'v|g|20261103|900101'
const G7 = 'v|g|20261103|#g-07'
const GCAL_CHARTS = ['900101', '900103', '900201', '770001', '880001', '']

function gcalList(h: Harness, ask: unknown, appts: unknown = APPTS, day: unknown = GCAL_DAY) {
  h.handler.onScreen({ type: 'gcal-list', ask, day, appts })
}

// 마지막 gcal-view의 보기 모양(ok가 아니면 던진다)
function gcalView(h: Harness): RevisitGcalView {
  const reply = h.last('gcal-view')
  if (!reply.ok) throw new Error(`gcal-view 실패: ${reply.code}`)
  return reply.view
}
const gcalRowOf = (h: Harness, chart: string): RevisitGcalRow => {
  const row = gcalView(h).rows.find((r) => r.chart === chart)
  if (!row) throw new Error('줄 없음')
  return row
}
const gcalPhones = (h: Harness) => GCAL_CHARTS.map((chart) => gcalRowOf(h, chart).phone)
const tailTypes = (h: Harness, n: number) => h.posted.slice(-n).map((m) => m.type)

describe('구글 예약 명단 gcal-list → gcal-view (AC-9007.1·AC-9004.1·AC-9004.3·AC-9004.4)', () => {
  afterEach(() => {
    boom.gcal = false
  })

  it('AC-9007.1 AC-9004.1 AC-9004.3 AC-9004.4 ask·day·줄(한 분 한 줄·전화번호·fu·revisit)·취소 수·marksLoaded로 답한다', async () => {
    const h = harness()
    await h.open()
    await list(h, 'reservations', RESERVATIONS)
    await list(h, 'lapsed', LAPSED)
    gcalList(h, 3)
    expect(h.last('gcal-view')).toEqual({
      type: 'gcal-view',
      ask: 3,
      ok: true,
      view: {
        day: GCAL_DAY,
        cancelled: 1,
        marksLoaded: true,
        rows: [
          { key: 'g|20261103|900101', name: '가상환자01', chart: '900101', phone: '01000000101', time: '09:00', items: '도수, 충격파', note: '09:00 도수 30분 · 09:30 충격파 20분 (김)', fu: true, revisit: false },
          { key: 'g|20261103|900103', name: '가상환자03', chart: '900103', phone: '01000000103', time: '10:00', items: '진료', note: '10:00 진료 30분', fu: false, revisit: false },
          { key: 'g|20261103|900201', name: '가상환자21', chart: '900201', phone: '01000000201', time: '10:30', items: '주사', note: '10:30 주사 30분', fu: false, revisit: false },
          { key: 'g|20261103|770001', name: '가상예약01', chart: '770001', phone: '01000007701', time: '11:00', items: '진료', note: '11:00 진료 30분', fu: false, revisit: false },
          { key: 'g|20261103|880001', name: '가상미방01', chart: '880001', phone: '01000008801', time: '11:30', items: '진료', note: '11:30 진료 30분', fu: false, revisit: false },
          { key: 'g|20261103|#g-07', name: '가상신환', chart: '', phone: '', time: '12:00', items: '상담', note: '12:00 상담 30분', fu: false, revisit: false },
        ],
      },
    })
    // 화면으로 가는 메시지에 보낼 글자·조각이 없다
    expectNoRawText(h.posted)
  })

  it('AC-9004.1 네 자료 차례(F/U 전화표 → 예약 명단 → 장기 미방문 → 정기 주사 기록): 앞 자료가 먼저, 앞 자료에 휴대폰이 없으면 뒤 휴대폰, 휴대폰이 없으면 처음 번호', async () => {
    const h = harness()
    await h.open()
    await list(h, 'reservations', {
      ...RESERVATIONS,
      rows: [
        ['900101', '가상환자01', '010-0000-7799', '202611031100', 'WR', null, 0, null], // F/U 전화표가 먼저
        ['900201', '가상환자21', '010-0000-7721', '202611031000', 'WR', null, 0, null], // 정기 주사 기록보다 먼저
        ['880001', '가상미방01', '02-1234-0001', '202611030900', 'WR', null, 0, null], // 휴대폰 아님 → 장기 미방문 휴대폰
        ['990001', '가상예약99', '031-000-0099', '202611031200', 'WR', null, 0, null], // 어디에도 휴대폰이 없음
      ],
    })
    await list(h, 'lapsed', LAPSED)
    const appts = ['900101', '900201', '880001', '990001', '900105'].map((chart, i) => gAppt({ id: `p-${i}`, start: 540 + i * 30, name: `가상번호${i}`, chart }))
    gcalList(h, 1, appts)
    const phoneOf = (chart: string) => gcalRowOf(h, chart).phone
    expect(phoneOf('900101')).toBe('01000000101')
    expect(phoneOf('900201')).toBe('01000007721')
    expect(phoneOf('880001')).toBe('01000008801')
    expect(phoneOf('990001')).toBe('0310000099')
    // 네 자료 어디에도 번호가 없으면 빈 글(AC-9004.2)
    expect(phoneOf('900105')).toBe('')
  })

  it('AC-9004.3 넣을 날짜의 F/U 예정 줄과 차트번호가 같으면(앞자리 0도) fu 참, 조건부·다른 날·F/U 보기 모양 없음은 거짓', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    const appts = [
      gAppt({ id: 'f-1', start: 540, name: '가상환자01', chart: '900101' }),
      gAppt({ id: 'f-2', start: 570, name: '가상환자02', chart: '0900102' }),
      gAppt({ id: 'f-3', start: 600, name: '가상환자03', chart: '900103' }),
      gAppt({ id: 'f-4', start: 630, name: '가상환자08', chart: '900108' }),
    ]
    const fuOf = () => gcalView(h).rows.map((r) => [r.chart, r.fu])
    gcalList(h, 1, appts)
    expect(fuOf()).toEqual([
      ['900101', false],
      ['0900102', false],
      ['900103', false],
      ['900108', false],
    ])
    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    expect(fuOf()).toEqual([
      ['900101', true],
      ['0900102', true],
      ['900103', false],
      ['900108', false],
    ])
    gcalList(h, 2, appts, '2026-11-04')
    expect(fuOf()).toEqual([
      ['900101', false],
      ['0900102', false],
      ['900103', false],
      ['900108', true],
    ])
  })

  it('AC-9004.4 저장한 v|{줄 열쇠} 표시가 있으면 revisit 참(차트번호 없는 줄은 #예약 id 열쇠)', async () => {
    const h = harness()
    await h.open({ ...EMPTY_STORE, marks: { [G1]: '2026-11-02', [G7]: '2026-11-02', 'v|g|20261104|900103': '2026-11-02' } })
    gcalList(h, 1)
    const view = gcalView(h)
    expect(view.marksLoaded).toBe(true)
    expect(view.rows.filter((r) => r.revisit).map((r) => r.key)).toEqual(['g|20261103|900101', 'g|20261103|#g-07'])
  })

  it('AC-9004.4 저장을 못 불러왔으면 revisit은 모두 거짓이고 marksLoaded 거짓이다', async () => {
    const h = harness()
    h.plan()
    await h.storedAbort('E-STORE-BROKEN')
    gcalList(h, 1)
    const view = gcalView(h)
    expect(view.marksLoaded).toBe(false)
    expect(view.rows.some((r) => r.revisit)).toBe(false)
    expect(view.rows).toHaveLength(6)
  })

  it('AC-9007.1 ask가 정수가 아니면 답하지 않는다(day·appts가 틀려도)', async () => {
    const h = harness()
    for (const ask of ['1', 1.5, null, undefined, Number.NaN, Number.POSITIVE_INFINITY, { n: 1 }]) {
      gcalList(h, ask)
      gcalList(h, ask, 'x', '내일')
    }
    h.handler.onScreen({ type: 'gcal-list' })
    await settle()
    expect(h.all('gcal-view')).toHaveLength(0)
  })

  it('AC-9007.1 day가 YYYY-MM-DD가 아니거나 appts 모양이 틀리면 {ok:false, code:E-BRIDGE-REJECTED}로 답한다(2,000줄까지는 받는다)', () => {
    const h = harness()
    const first = APPTS[0]
    const bad: { day?: unknown; appts?: unknown }[] = [
      { day: '2026-11-3' },
      { day: '내일' },
      { day: 20261103 },
      { day: null },
      { day: '2026-02-30' },
      { day: undefined },
      { appts: 'x' },
      { appts: null },
      { appts: {} },
      { appts: undefined },
      { appts: Array.from({ length: 2001 }, (_, i) => gAppt({ id: `n-${i}`, chart: String(100000 + i) })) },
      { appts: [{ ...first, id: '' }] },
      { appts: [{ ...first, id: 'x'.repeat(65) }] },
      { appts: [{ ...first, start: 1440 }] },
      { appts: [{ ...first, start: -1 }] },
      { appts: [{ ...first, len: 1441 }] },
      { appts: [{ ...first, name: '가'.repeat(101) }] },
      { appts: [{ ...first, chart: '9'.repeat(21) }] },
      { appts: [{ ...first, staffMark: '김'.repeat(11) }] },
      { appts: [{ ...first, cancelled: 'no' }] },
      { appts: [first, 'x'] },
    ]
    for (const [index, over] of bad.entries()) {
      h.handler.onScreen({ type: 'gcal-list', ask: index, day: GCAL_DAY, appts: APPTS, ...over })
      expect(h.last('gcal-view'), `사례 ${index}`).toEqual({ type: 'gcal-view', ask: index, ok: false, code: 'E-BRIDGE-REJECTED' })
      expectCodesOnly(h.last('gcal-view'))
    }
    gcalList(h, 99, Array.from({ length: 2000 }, (_, i) => gAppt({ id: `n-${i}`, start: i % 1440, chart: String(100000 + i) })))
    expect(h.last('gcal-view')).toMatchObject({ ask: 99, ok: true })
    expect(gcalView(h).rows).toHaveLength(2000)
  })

  it('AC-9007.1 줄을 만들다 던지면 E-BRIDGE-BAD-REPLY(번호만)이고 Worker는 그대로 산다', async () => {
    const h = harness()
    await h.open()
    boom.gcal = true
    gcalList(h, 1)
    expect(h.last('gcal-view')).toEqual({ type: 'gcal-view', ask: 1, ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expectCodesOnly(h.last('gcal-view'))
    boom.gcal = false
    gcalList(h, 2)
    expect(h.last('gcal-view')).toMatchObject({ ask: 2, ok: true })
  })

  it('AC-9007.1 F/U build·저장 줄을 기다리지 않고 바로 답한다', async () => {
    const h = harness()
    await h.open()
    // 저장 답을 기다리는 표시 하나 + 아직 안 온 조각을 기다리는 build
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    const p = FOLLOWUP.pieces[0]
    h.handler.onScreen({ type: 'piece', id: 'slow', kind: p.kind, from: p.from, to: p.to })
    h.handler.onScreen({ type: 'build', today: TODAY })
    const views = h.all('views').length
    gcalList(h, 9)
    expect(h.all('gcal-view')).toHaveLength(1)
    expect(h.last('gcal-view')).toMatchObject({ type: 'gcal-view', ask: 9, ok: true })
    expect(h.all('views')).toHaveLength(views)
    expect(h.all('marked')).toHaveLength(0)
    // 조각이 오면 build가 끝나고 views 뒤에 같은 ask가 다시 온다
    h.deliver('slow', p)
    await until(() => h.all('views').length > views, 'views')
    expect(tailTypes(h, 2)).toEqual(['views', 'gcal-view'])
    expect(h.last('gcal-view')).toMatchObject({ ask: 9, ok: true })
  })
})

describe('구글 예약 명단 다시 보내기 (AC-9007.5)', () => {
  it('AC-9007.5 AC-9004.1 F/U build·비트 명단 읽기(list-view)가 끝날 때마다 마지막 gcal-list로 같은 ask의 새 줄을 뒤이어 보낸다', async () => {
    const h = harness()
    h.plan()
    await h.stored(FIRST)
    gcalList(h, 7)
    expect(gcalPhones(h)).toEqual(['', '', '', '', '', ''])
    expect(gcalRowOf(h, '900101').fu).toBe(false)

    await h.pieces(FOLLOWUP.pieces)
    await h.pieces(INJECTION.pieces)
    await h.build()
    h.sentOk(0)
    expect(tailTypes(h, 2)).toEqual(['views', 'gcal-view'])
    expect(h.last('gcal-view').ask).toBe(7)
    expect(gcalPhones(h)).toEqual(['01000000101', '01000000103', '01000000201', '', '', ''])
    expect(gcalRowOf(h, '900101').fu).toBe(true)

    await list(h, 'reservations', RESERVATIONS)
    expect(tailTypes(h, 2)).toEqual(['list-view', 'gcal-view'])
    expect(gcalPhones(h)).toEqual(['01000000101', '01000000103', '01000000201', '01000007701', '', ''])

    await list(h, 'lapsed', LAPSED)
    expect(tailTypes(h, 2)).toEqual(['list-view', 'gcal-view'])
    expect(gcalPhones(h)).toEqual(['01000000101', '01000000103', '01000000201', '01000007701', '01000008801', ''])

    // 다시 읽다 실패하면 그 명단을 버리므로 그 번호도 빠진다
    await list(h, 'lapsed', { ...LAPSED, v: 2 })
    expect(tailTypes(h, 2)).toEqual(['list-view', 'gcal-view'])
    expect(gcalRowOf(h, '880001').phone).toBe('')
    expect(h.all('gcal-view').every((m) => m.ask === 7)).toBe(true)
  })

  it('AC-9007.5 AC-9007.3 이 Worker가 만든 v|g| 열쇠를 저장하면 views 뒤이어 같은 ask의 줄이 revisit 참으로 온다', async () => {
    const h = harness()
    await h.open()
    gcalList(h, 4)
    const saves = h.sent.length
    h.handler.onScreen({ type: 'revisit-mark', keys: [G1, G7], on: true, today: TODAY })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.saved(saves).contact.marks).toEqual({ [G1]: TODAY, [G7]: TODAY })
    h.sentOk(saves)
    expect(h.all('marked').map((m) => [m.key, m.ok])).toEqual([
      [G1, true],
      [G7, true],
    ])
    expect(tailTypes(h, 2)).toEqual(['views', 'gcal-view'])
    expect(h.last('gcal-view').ask).toBe(4)
    expect(gcalView(h).rows.filter((r) => r.revisit).map((r) => r.key)).toEqual(['g|20261103|900101', 'g|20261103|#g-07'])
    expectNoRawText(h.posted)
    const screen = JSON.stringify(h.posted)
    for (const save of h.sent) expect(screen.includes(save.payload)).toBe(false)
  })

  it('AC-9007.5 AC-9004.4 저장을 다시 읽으면(못 읽음·읽음) 같은 ask의 줄이 새 marksLoaded·revisit으로 온다', async () => {
    const h = harness()
    await h.open({ ...EMPTY_STORE, marks: { [G1]: '2026-11-02' } })
    gcalList(h, 2)
    expect(gcalRowOf(h, '900101').revisit).toBe(true)

    h.handler.onScreen({ type: 'reload' })
    await h.storedAbort('E-STORE-BROKEN')
    expect(tailTypes(h, 2)).toEqual(['stored', 'gcal-view'])
    expect(h.last('gcal-view').ask).toBe(2)
    expect(gcalView(h).marksLoaded).toBe(false)
    expect(gcalView(h).rows.some((r) => r.revisit)).toBe(false)

    await h.stored({ ...EMPTY_STORE, marks: { [G7]: '2026-11-02' } })
    expect(tailTypes(h, 2)).toEqual(['stored', 'gcal-view'])
    expect(gcalView(h).marksLoaded).toBe(true)
    expect(gcalView(h).rows.filter((r) => r.revisit).map((r) => r.key)).toEqual(['g|20261103|#g-07'])
  })

  it('AC-9007.5 새 gcal-list가 오면 앞 것은 버린다: 다시 보낼 때는 마지막 ask뿐이고, gcal-list 전·거절된 gcal-list 뒤에는 보내지 않는다', async () => {
    const h = harness()
    await h.open()
    await list(h, 'lapsed', LAPSED)
    h.handler.onScreen({ type: 'mark', key: KEY_A, on: true, today: TODAY })
    h.sentOk(1)
    expect(h.all('gcal-view')).toHaveLength(0)

    gcalList(h, 1)
    gcalList(h, 2, APPTS, '2026-11-04')
    const before = h.all('gcal-view').length
    await h.build()
    const again = h.all('gcal-view').slice(before)
    expect(again.map((m) => m.ask)).toEqual([2])
    expect(gcalView(h).day).toBe('2026-11-04')

    gcalList(h, 3, 'x')
    expect(h.last('gcal-view')).toEqual({ type: 'gcal-view', ask: 3, ok: false, code: 'E-BRIDGE-REJECTED' })
    const count = h.all('gcal-view').length
    await h.build()
    await list(h, 'lapsed', LAPSED)
    await settle()
    expect(h.all('gcal-view')).toHaveLength(count)
  })
})

describe('구글 예약 명단 v|g| 표시 revisit-mark (AC-9007.3)', () => {
  it('AC-9007.3 넣을 날짜를 바꾼 뒤에도 앞 날짜 줄의 v|g| 표시를 끄고 켤 수 있다(켜기·끄기 같은 길)', async () => {
    const h = harness()
    await h.open({ ...EMPTY_STORE, marks: { [G1]: '2026-11-02' } })
    gcalList(h, 1)
    gcalList(h, 2, [gAppt({ id: 'g-31', start: 540, name: '가상환자08', chart: '900108' })], '2026-11-04')
    expect(gcalView(h).rows.map((r) => [r.key, r.fu])).toEqual([['g|20261104|900108', true]])

    let saves = h.sent.length
    h.handler.onScreen({ type: 'revisit-mark', keys: [G1], on: false, today: TODAY })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.saved(saves).contact.marks).toEqual({})
    h.sentOk(saves)
    expect(h.last('marked')).toMatchObject({ key: G1, ok: true })

    saves = h.sent.length
    h.handler.onScreen({ type: 'revisit-mark', keys: [G1, 'v|g|20261104|900108'], on: true, today: TODAY })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.saved(saves).contact.marks).toEqual({ [G1]: TODAY, 'v|g|20261104|900108': TODAY })
    h.sentOk(saves)
    expect(h.all('marked').slice(-2).map((m) => [m.key, m.ok])).toEqual([
      [G1, true],
      ['v|g|20261104|900108', true],
    ])
    // 다시 보낼 때는 마지막 gcal-list(11월 4일)다
    expect(h.last('gcal-view').ask).toBe(2)
    expect(gcalView(h).rows[0].revisit).toBe(true)
  })

  it('AC-9007.3 이 Worker가 만든 적 없는 v|g| 열쇠가 하나라도 있으면 모두 E-BRIDGE-REJECTED이고 저장하지 않는다', async () => {
    const h = harness()
    await h.open()
    const saves = h.sent.length
    // gcal-list 전에는 v|g|를 받지 않는다
    h.handler.onScreen({ type: 'revisit-mark', keys: [G1], on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ key: G1, ok: false, code: 'E-BRIDGE-REJECTED' })

    gcalList(h, 1)
    for (const bad of [
      'v|g|20261103|999999', // 없는 차트
      'v|g|20261104|900101', // 만들지 않은 날
      'v|g|20261103|900102', // 취소한 예약(줄 없음)
      'v|g|20261103|#g-08',
      'v|g|20261103|#g-01', // 차트번호가 있는 줄은 #예약 id 열쇠가 아니다
      'v|g|',
      'g|20261103|900101', // v|가 없음
      `v|${G1}`,
    ]) {
      for (const on of [true, false]) {
        const replies = h.all('marked').length
        h.handler.onScreen({ type: 'revisit-mark', keys: [G1, bad], on, today: TODAY })
        const answered = h.all('marked').slice(replies)
        expect(answered.map((m) => m.key), bad).toEqual([G1, bad])
        for (const m of answered) expect(m).toMatchObject({ ok: false, code: 'E-BRIDGE-REJECTED' })
      }
    }
    // 거절된 gcal-list의 줄 열쇠는 만들지 않는다
    gcalList(h, 2, [gAppt({ id: 'g-x', chart: '123456', start: 1440 })])
    h.handler.onScreen({ type: 'revisit-mark', keys: ['v|g|20261103|123456'], on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ key: 'v|g|20261103|123456', ok: false, code: 'E-BRIDGE-REJECTED' })
    expect(h.sent).toHaveLength(saves)
  })
})

describe('구글 예약 명단 리비짓 양식 파일 (AC-9007.2)', () => {
  const ROW_1 = ['가상환자01', '01000000101', REVISIT_RRN, '900101', '09:00', '도수, 충격파', '']
  const ROW_2 = ['가상신환', '010-0000-0999', REVISIT_RRN, '', '12:00', '상담', '가상직원']

  it('AC-9007.2 tool gcal: 7칸 글로 리비짓 양식(Sheet1)을 만들고 tool revisit-gcal · 리비짓_예약_{day}.xlsx · 줄 수로 답한다', async () => {
    const h = harness()
    const reply = await askExcel(h, { type: 'revisit-excel', ask: 6, tool: 'gcal', day: GCAL_DAY, rows: [ROW_1, ROW_2] })
    expect(reply).toMatchObject({ type: 'excel', ask: 6, tool: 'revisit-gcal', ok: true, fileName: '리비짓_예약_2026-11-03.xlsx', count: 2 })
    expect(Object.keys(reply).sort()).toEqual(['ask', 'bytes', 'count', 'fileName', 'ok', 'tool', 'type'])
    const file = fileOf(reply)
    expect(file.names).toEqual(['Sheet1'])
    const E = REVISIT_COLUMNS.indexOf('예약시간')
    expect(file.rows.slice(2, 4).map((row) => row.slice(0, REVISIT_COLUMNS.length).filter((_, c) => c !== E))).toEqual([
      ['가상환자01', '01000000101', '930710-1', '900101', '도수, 충격파', ''],
      ['가상신환', '01000000999', '930710-1', '', '상담', '가상직원'],
    ])
    expect(file.sheet.E3).toMatchObject({ t: 'n', v: 540 / 1440, z: 'h:mm' })
    expect(file.sheet.E4).toMatchObject({ t: 'n', v: 720 / 1440, z: 'h:mm' })
  })

  it('AC-9007.2 줄·칸·예약시간·날짜가 틀리면 파일을 만들지 않고 tool revisit-gcal · E-PATIENTS-EXCEL', async () => {
    const h = harness()
    const cases: Record<string, unknown>[] = [
      { rows: [] },
      { rows: Array.from({ length: 1001 }, () => ROW_1) },
      { rows: [ROW_1.slice(0, 6)] },
      { rows: [['가'.repeat(101), '', '', '', '', '', '']] },
      { rows: [['가상환자01', '', '', '', '25:00', '', '']] },
      { rows: 'rows' },
      { day: '2026-11-3' },
      { day: '내일' },
      { day: null },
    ]
    for (const [index, over] of cases.entries()) {
      const reply = await askExcel(h, { type: 'revisit-excel', ask: index, tool: 'gcal', day: GCAL_DAY, rows: [ROW_1], ...over })
      expect(reply, `사례 ${index}`).toEqual({ type: 'excel', ask: index, tool: 'revisit-gcal', ok: false, code: 'E-PATIENTS-EXCEL' })
      expectCodesOnly(reply)
    }
    // F/U·정기 주사 파일은 그대로다
    expect(await askExcel(h, { type: 'revisit-excel', ask: 20, tool: 'followup', day: GCAL_DAY, rows: [ROW_1] })).toMatchObject({ tool: 'revisit-followup', fileName: '리비짓_FU_2026-11-03.xlsx' })
    expect(await askExcel(h, { type: 'revisit-excel', ask: 21, tool: 'recall', day: GCAL_DAY, rows: [ROW_1] })).toMatchObject({ tool: 'revisit-recall', fileName: '리비짓_정기주사_2026-11-03.xlsx' })
  })
})

// 환자 탭 안의 카톡알림(spec kakao-alimtalk AC-11301.5). 통로가 하나라 환자 Worker가 kakao 답도 받는다. 답의 칸은 lib/kakao/reply.test.ts가 본다
describe('AC-11301.5 환자 Worker의 kakao 답(통로가 하나라 환자 Worker가 함께 받는다)', () => {
  const APPT_ID = '3f2b8c1a-6789-4012-8345-67890123abcd'
  const PEOPLE = { v: 1, kind: 'kakao', do: 'people', people: [['1101', '가상환자21', '010-****-1101', 'm']], kept: [[APPT_ID, '010-****-7777']] }
  const PEOPLE_VIEW = {
    do: 'people',
    people: [{ chart: '1101', name: '가상환자21', mask: '010-****-1101', kind: 'm' }],
    kept: [{ apptId: APPT_ID, mask: '010-****-7777' }],
  }
  async function ask(h: ReturnType<typeof harness>, message: Record<string, unknown>) {
    const before = h.all('kakao').length
    h.handler.onScreen({ type: 'kakao', ...message })
    await until(() => h.all('kakao').length > before, 'kakao 답')
    return h.last('kakao')
  }

  it('AC-11301.5: people · keep 답을 물은 표 번호 그대로 준다', async () => {
    const h = harness()
    const people = h.newId()
    h.deliver(people, PEOPLE)
    expect(await ask(h, { ticket: 11, do: 'people', targets: { id: people } })).toEqual({ type: 'kakao', ticket: 11, ok: true, reply: PEOPLE_VIEW })
    const keep = h.newId()
    h.deliver(keep, { v: 1, kind: 'kakao', do: 'keep', ok: true })
    expect(await ask(h, { ticket: 12, do: 'keep', targets: { id: keep } })).toEqual({ type: 'kakao', ticket: 12, ok: true, reply: { do: 'keep', ok: true } })
  })

  it('AC-11301.5·AC-11315.4: 전체 전화번호가 든 답 · 다른 일의 답 · 환자 명단 조각은 내용 없이 E-BRIDGE-BAD-REPLY, 거절된 스트림은 그 번호다', async () => {
    const h = harness()
    for (const reply of [{ ...PEOPLE, kept: [[APPT_ID, '010-1234-7777']] }, { v: 1, kind: 'kakao', do: 'keep', ok: true }, FOLLOWUP.pieces[0]]) {
      const id = h.newId()
      h.deliver(id, reply)
      expect(await ask(h, { ticket: 1, do: 'people', targets: { id } })).toEqual({ type: 'kakao', ticket: 1, ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    }
    expect(await ask(h, { ticket: 2, do: 'keep', targets: { code: 'E-HELPER-BAD-MESSAGE' } })).toEqual({ type: 'kakao', ticket: 2, ok: false, code: 'E-HELPER-BAD-MESSAGE' })
    expect(await ask(h, { ticket: 3, do: 'balance', targets: { code: 'E-BIT-IN-USE' } })).toEqual({ type: 'kakao', ticket: 3, ok: false, code: 'E-BRIDGE-REJECTED' })
  })

  it('AC-11301.5: 명단을 읽는 사이에 물어도 명단과 kakao가 서로의 답을 버리지 않고, 보기 모양도 그대로다', async () => {
    const alone = harness()
    await alone.open()
    const h = harness()
    const id = h.newId()
    h.handler.onScreen({ type: 'kakao', ticket: 7, do: 'people', targets: { id } })
    await h.open()
    h.deliver(id, PEOPLE)
    await until(() => h.all('kakao').length > 0, 'kakao 답')
    expect(h.all('kakao')).toEqual([{ type: 'kakao', ticket: 7, ok: true, reply: PEOPLE_VIEW }])
    expect(h.last('views')).toEqual(alone.last('views'))
  })
})
