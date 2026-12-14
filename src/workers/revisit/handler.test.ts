import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { INJECTION_DEFAULTS } from '@/lib/patients/injections'
import { RECALL_DEFAULTS } from '@/lib/patients/recall'
import { countRule, readLastVisits, revisitTags } from '@/lib/patients/revisitTags'
import { readPushReply } from '@/lib/revisit/reply'
import type { InjectionItem, RecallHistory } from '@/types/patients'
import type { RevisitRxGroup, RevisitTagDraft, RevisitTagRule, RevisitWorkerMessage } from '@/types/revisit'
import type { StoreFile, TargetsFile, TargetsReply } from '../../../fixtures/patients/make-fake-patients'
import { buildFollowup, buildRecall, mergeRecall, readStoreReply } from '../patients/jobs'
import { followupPlan, recallPlan } from '../patients/plan'
import { createHandler } from './handler'

// 리비짓 Worker 메시지 흐름(spec revisit-sync TASK-11, design.md 3-1·3-4) [환자 자료 구역].
// 가짜 포트·가짜 post로 부른다. 이름·전화·차트번호·처방 코드·날짜·꼬리표 id는 모두 지어낸 값이다(fixtures/patients/fake + 아래 줄)

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const fake = <T>(name: string): T => JSON.parse(readFileSync(join(ROOT, 'fixtures/patients/fake', name), 'utf8')) as T

const FOLLOWUP = fake<TargetsFile>('targets-followup.json')
const INJECTION = fake<TargetsFile>('targets-injection.json')
const FIRST = fake<StoreFile>('store-first.json').contact
const MARKED = fake<StoreFile>('store-marked.json').contact
const TODAY = FOLLOWUP.today // 2026-11-02

const ID = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
const GROUP: RevisitRxGroup = { id: ID(50), name: '도수', codes: ['MM001'] }

const RULES: RevisitTagRule[] = [
  { id: ID(1), name: 'FU', enabled: true, sort: 0, kind: 'fu', params: { split: 'all', days: 3, cond: false } },
  { id: ID(2), name: '정기주사', enabled: true, sort: 1, kind: 'recall', params: { rule: 'all', days: 30, past: false } },
  { id: ID(3), name: '장기미방문', enabled: true, sort: 2, kind: 'lapsed', params: { months: 3 } },
  { id: ID(4), name: '마지막진료', enabled: true, sort: 3, kind: 'rx', params: { group: GROUP.id } },
  { id: ID(5), name: '꺼짐', enabled: false, sort: 4, kind: 'fu', params: { split: 'all', days: 90, cond: true } },
]
const TAG_NAMES = ['FU', '정기주사', '장기미방문', '마지막진료']

// 마지막 내원 줄(도우미 contact.targets {kind:'lastvisit'}): 24달 전 다음 날 ~ 오늘
const LV_FROM = '2024-11-03'
const LASTVISIT = {
  v: 1,
  kind: 'lastvisit',
  from: LV_FROM,
  to: TODAY,
  today: TODAY,
  rows: [
    ['900101', '20260801', 5, [['MM001', '도수치료']]],
    ['900301', '20250110', 3, []],
    ['900401', '20261101', 1, [['mm001', null]]],
    // 숫자 아닌 차트번호(다른 의원 꼴). 장기 미방문에 맞지만 도우미가 받지 않는 열쇠라 payload에서 빠진다
    ['A-77', '20260101', 4, []],
  ],
}

// 처음 저장(기록 없음)으로 판정한 표. 손으로 센 값(F/U 3일 · 정기 주사 30일 · 장기 미방문 3달 · 마지막 진료 MM001)
const FIRST_TAGS: Record<string, number[]> = {
  '900101': [0, 2, 3],
  '900102': [0],
  '900104': [0],
  '900108': [0],
  '900201': [1],
  '900203': [1],
  '900301': [2],
  '900401': [3],
}
const FIRST_COUNTS = { [ID(1)]: 4, [ID(2)]: 2, [ID(3)]: 3, [ID(4)]: 2 }

const DRY_REPLY = { v: 1, dry: true, picked: 12, visit: 9, tagOnly: 3, batches: 1 }
const PUSH_REPLY = { v: 1, dry: false, picked: 12, visit: 9, tagOnly: 3, sent: 12, created: 4, updated: 5, same: 1, noPhone: 1, rejected: 1, duplicate: 0, left: 0, more: false }

type Sent = { type: string; ticket: number | string; cmd: string; payload: string }
type Payload = { v: number; run: string; from?: string; to?: string; dry: boolean; tagNames: string[]; tags: Record<string, number[]> }
type Port = { postMessage(message: unknown): void }

const noop = () => {}
const tick = () => new Promise<void>((resolve) => setImmediate(resolve))
async function until(ready: () => boolean, label: string) {
  for (let i = 0; i < 2000; i++) {
    if (ready()) return
    await tick()
  }
  for (let i = 0; i < 400; i++) {
    if (ready()) return
    await sleep(25)
  }
  throw new Error(`기다린 일이 오지 않음: ${label}`)
}
const settle = async () => {
  for (let i = 0; i < 30; i++) await tick()
}

function frames(id: string, value: unknown, chunks = 2) {
  const text = JSON.stringify(value)
  const step = Math.max(1, Math.ceil(text.length / chunks))
  const out: unknown[] = []
  let seq = 0
  for (let at = 0; at < text.length; at += step) out.push({ type: 'chunk', id, seq: seq++, data: text.slice(at, at + step) })
  out.push({ type: 'end', id, count: seq, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') })
  return out
}

function harness() {
  const posted: RevisitWorkerMessage[] = []
  const sent: Sent[] = []
  const handler = createHandler({ post: (message) => posted.push(message as RevisitWorkerMessage) })
  const port: Port = { postMessage: (message) => sent.push(message as Sent) }
  handler.setPort(port)
  let nextId = 0
  const newId = () => `req-${++nextId}`

  const all = <T extends RevisitWorkerMessage['type']>(type: T) =>
    posted.filter((message): message is Extract<RevisitWorkerMessage, { type: T }> => message.type === type)
  const last = <T extends RevisitWorkerMessage['type']>(type: T) => {
    const list = all(type)
    if (!list.length) throw new Error(`메시지 없음: ${type}`)
    return list[list.length - 1]
  }
  // 화면 메시지 하나를 보내고 그 종류의 답 하나를 기다린다
  async function ask<T extends RevisitWorkerMessage['type']>(type: T, message: unknown) {
    const before = all(type).length
    handler.onScreen(message)
    await until(() => all(type).length > before, type)
    return last(type)
  }

  const deliver = (id: string, value: unknown) => frames(id, value).forEach((frame) => handler.onPort(frame))

  async function stored(contact: unknown) {
    const id = newId()
    deliver(id, { contact })
    return ask('stored', { type: 'stored', id })
  }
  async function storedAbort(code: string) {
    const id = newId()
    handler.onPort({ type: 'abort', id, code })
    return ask('stored', { type: 'stored', id })
  }
  const plan = (injections?: unknown) => ask('plan', { type: 'plan', today: TODAY, ...(injections === undefined ? {} : { injections }) })

  async function piece(reply: TargetsReply | Record<string, unknown>, asked?: { kind: string; from: string; to: string }) {
    const id = newId()
    const r = reply as TargetsReply
    deliver(id, reply)
    return ask('piece', { type: 'piece', id, kind: asked?.kind ?? r.kind, from: asked?.from ?? r.from, to: asked?.to ?? r.to })
  }
  async function lastvisit(reply: unknown = LASTVISIT, asked = { from: LV_FROM, to: TODAY }) {
    const id = newId()
    deliver(id, reply)
    return ask('lastvisit', { type: 'lastvisit', id, ...asked })
  }
  const tags = (rules: unknown = RULES, groups: unknown = [GROUP], today = TODAY) => ask('tags', { type: 'tags', today, rules, groups })
  const count = (rule: unknown, groups: unknown = [GROUP], today = TODAY) => ask('count', { type: 'count', today, rule, groups })

  // 화면 열기: stored → plan → 계획한 조각 모두 → lastvisit
  async function load(contact: unknown = FIRST, injections?: unknown, followup: readonly TargetsReply[] = FOLLOWUP.pieces) {
    if (contact === 'abort') await storedAbort('E-STORE-BROKEN')
    else await stored(contact)
    const p = await plan(injections)
    if (p.type !== 'plan') throw new Error('plan 아님')
    for (const r of p.followup) await piece(followup.find((x) => x.from === r.from && x.to === r.to)!)
    for (const r of p.recall) await piece(INJECTION.pieces.find((x) => x.from === r.from && x.to === r.to)!)
    await lastvisit()
    return p
  }

  // push를 보내고 포트로 send가 나갈 때까지 기다린다
  async function push(req: { run?: string; from?: string | null; to?: string | null; dry?: boolean } = {}) {
    const before = sent.length
    handler.onScreen({ type: 'push', run: 'manual', from: '2026-11-01', to: TODAY, dry: true, ...req })
    await until(() => sent.length > before, 'send')
    return sent[sent.length - 1]
  }
  const payloadOf = (send: Sent) => JSON.parse(send.payload) as Payload

  return { handler, posted, sent, port, all, last, ask, newId, deliver, stored, storedAbort, plan, piece, lastvisit, tags, count, load, push, payloadOf }
}

// 통로 답: 조각 … end 뒤 포트로 sent {ok:true, id, count}
async function reply(h: ReturnType<typeof harness>, send: Sent, value: unknown) {
  const id = h.newId()
  const out = frames(id, value)
  out.forEach((frame) => h.handler.onPort(frame))
  const before = h.all('pushed').length
  h.handler.onPort({ type: 'sent', ticket: send.ticket, ok: true, id, count: out.length - 1 })
  await until(() => h.all('pushed').length > before, 'pushed')
  return h.last('pushed')
}
async function replyFail(h: ReturnType<typeof harness>, send: Sent, code: unknown) {
  const before = h.all('pushed').length
  h.handler.onPort({ type: 'sent', ticket: send.ticket, ok: false, code })
  await until(() => h.all('pushed').length > before, 'pushed')
  return h.last('pushed')
}

// 환자 탭 보기 모양 → revisitTags로 만든 기대 표(같은 함수를 바로 불러 견준다)
function oracle(history: RecallHistory, recallRanges: { from: string; to: string }[], rules: readonly RevisitTagRule[] = RULES) {
  const fuView = buildFollowup(FOLLOWUP.pieces, Object.create(null), TODAY)
  const pieces = recallRanges.map((r) => {
    const p = INJECTION.pieces.find((x) => x.from === r.from && x.to === r.to)!
    return { range: r, chart: p.chart, rx: p.rx }
  })
  const merged = mergeRecall(history, pieces, RECALL_DEFAULTS, TODAY)
  const recall = buildRecall(merged, RECALL_DEFAULTS, Object.create(null), Object.create(null), TODAY, 0)
  const lastVisits = readLastVisits(LASTVISIT, { from: LV_FROM, to: TODAY })
  const facts = { today: TODAY, groups: [GROUP], followup: fuView.rows, recall: recall.rows, lastVisits }
  return { result: revisitTags({ ...facts, rules }), facts }
}
const numericOnly = (tags: Record<string, number[]>) => Object.fromEntries(Object.entries(tags).filter(([chart]) => /^[0-9]{1,20}$/.test(chart)))

const CODE = /^E-[A-Z0-9]+(?:-[A-Z0-9]+)*$/

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AC-14904.4 병원이 정한 정기 주사로 꼬리표를 붙인다', () => {
  const CARTILAGE = INJECTION_DEFAULTS[0]
  const VITAMIN = INJECTION_DEFAULTS[1]
  const SHOT_TAG: RevisitTagRule = { ...RULES[1], params: { rule: 'all', days: 180, past: true } } as RevisitTagRule
  const chartsOf = async (items: InjectionItem[]) => {
    const h = harness()
    await h.load(FIRST, { ok: true, items })
    await h.tags([SHOT_TAG])
    return Object.keys(h.payloadOf(await h.push()).tags)
  }

  it('AC-14904.4: 실은 값이 기본값이면 싣지 않은 것과 같다', async () => {
    const h = harness()
    await h.load(FIRST, { ok: true, items: INJECTION_DEFAULTS })
    expect(await h.tags()).toEqual({ type: 'tags', ok: true, counts: FIRST_COUNTS, charts: 8 })
    expect(h.payloadOf(await h.push()).tags).toEqual(FIRST_TAGS)
  })

  it('AC-14904.4: 코드를 바꾸면 그 코드로 맞은 분만이다', async () => {
    const both = await chartsOf([CARTILAGE, VITAMIN])
    expect(both).toContain('900201') // A49를 세 번 맞은 분
    expect(await chartsOf([CARTILAGE])).toEqual(['900201'])
    expect(await chartsOf([{ ...CARTILAGE, codes: [{ code: 'FAKE1', name: '' }] }, VITAMIN])).toEqual(both.filter((chart) => chart !== '900201'))
  })

  it('AC-14904.4: 차트에 적는 이름으로 주사 예정을 가른다', async () => {
    const piece = FOLLOWUP.pieces[0]
    const chart = [piece.chart[0], ['V9001', '900901', '가상환자91', '1주뒤 콘쥬란', '2026-10-28']]
    const reply = { ...piece, chart, rx: [piece.rx[0], ['900901', '010-0000-0901']] } as TargetsReply
    const tag = { ...RULES[0], params: { split: '주사', days: 7, cond: false } } as RevisitTagRule
    const count = async (words: string[]) => {
      const h = harness()
      await h.load(FIRST, { ok: true, items: [{ ...CARTILAGE, words }, VITAMIN] }, [reply])
      const answer = await h.tags([tag])
      return answer.type === 'tags' && answer.ok ? answer.counts[tag.id] : null
    }
    expect(await count(['콘쥬란'])).toBe(1)
    expect(await count(['아라간'])).toBe(0)
  })

  it.each([
    ['못 읽음', { ok: false, code: 'E-PATIENTS-SETTINGS-READ' }],
    ['모양이 틀림', { ok: true, items: [{ id: 'x' }] }],
    ['글자', '기본값'],
  ])('AC-14904.4: %s이면 기본값으로 바꾸지 않고 꼬리표를 만들지 않는다', async (_why, injections) => {
    const h = harness()
    await h.stored(FIRST)
    expect(await h.plan(injections)).toEqual({ type: 'plan', followup: [], recall: [] })
    await h.lastvisit()
    expect(await h.tags()).toEqual({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' })
  })

  it('AC-14904.4: 주사를 모두 지운 병원도 나머지 꼬리표는 붙는다', async () => {
    const h = harness()
    const p = await h.load(FIRST, { ok: true, items: [] })
    expect(p).toMatchObject({ recall: [] })
    expect(await h.tags()).toMatchObject({ type: 'tags', ok: true, counts: { [ID(1)]: FIRST_COUNTS[ID(1)], [ID(2)]: 0, [ID(3)]: FIRST_COUNTS[ID(3)] } })
  })
})

describe('AC-9709.1 메시지 차례 stored → plan → piece → lastvisit → tags', () => {
  it('AC-9709.1 처음 저장으로 판정: tags 답은 counts·charts 숫자만이고 push payload의 표는 켜진 규칙 차례 번호(오름차순)다', async () => {
    const h = harness()
    await h.load(FIRST)
    const t = await h.tags()
    expect(t).toEqual({ type: 'tags', ok: true, counts: FIRST_COUNTS, charts: 8 })
    const send = await h.push()
    const payload = h.payloadOf(send)
    expect(payload.tagNames).toEqual(TAG_NAMES)
    expect(payload.tags).toEqual(FIRST_TAGS)
    // 같은 함수로 만든 기대 표와 같다
    const { result } = oracle(readStoreReply({ contact: FIRST }).recall, recallPlan(readStoreReply({ contact: FIRST }).recall, RECALL_DEFAULTS, TODAY))
    expect(payload.tags).toEqual(numericOnly(result.tags))
    expect(t.type === 'tags' && t.ok && t.counts).toEqual(result.counts)
  })

  it('AC-9709.1 plan 범위는 환자 탭과 같다(followupPlan · 저장 기록으로 recallPlan)', async () => {
    const first = harness()
    await first.stored(FIRST)
    expect(await first.plan()).toEqual({
      type: 'plan',
      followup: followupPlan(TODAY),
      recall: INJECTION.pieces.map((p) => ({ from: p.from, to: p.to })),
    })
    const marked = harness()
    await marked.stored(MARKED)
    expect(await marked.plan()).toEqual({
      type: 'plan',
      followup: [{ from: '2026-10-04', to: TODAY }],
      recall: [
        { from: '2026-10-01', to: '2026-10-31' },
        { from: '2026-11-01', to: TODAY },
      ],
    })
  })

  it('AC-9709.1 plan은 앞서 보낸 stored 읽기가 끝난 뒤 답한다(저장 기록으로 범위를 정함)', async () => {
    const h = harness()
    const id = h.newId()
    h.handler.onScreen({ type: 'stored', id })
    h.handler.onScreen({ type: 'plan', today: TODAY })
    await settle()
    expect(h.all('plan')).toHaveLength(0)
    h.deliver(id, { contact: MARKED })
    await until(() => h.all('plan').length > 0, 'plan')
    expect(h.last('plan')).toMatchObject({ recall: [{ from: '2026-10-01', to: '2026-10-31' }, { from: '2026-11-01', to: TODAY }] })
    expect(h.all('stored')).toEqual([{ type: 'stored', ok: true }])
  })

  it('AC-9709.1 저장 기록(정기 주사)을 합쳐 판정한다', async () => {
    const h = harness()
    const p = await h.load(MARKED)
    await h.tags()
    const payload = h.payloadOf(await h.push())
    const history = readStoreReply({ contact: MARKED }).recall
    const { result } = oracle(history, p.type === 'plan' ? p.recall : [])
    expect(payload.tags).toEqual(numericOnly(result.tags))
    // 저장 기록 없이 두 달 조각만으로는 다른 표가 된다(기록을 정말 썼다)
    const without = oracle({ from: null, readThrough: null, records: [] }, p.type === 'plan' ? p.recall : [])
    expect(numericOnly(without.result.tags)).not.toEqual(payload.tags)
  })

  it('AC-9709.1 stored 읽기가 실패해도(abort · 스트림 거절 · 틀린 저장) 답은 ok이고 기록 없이 계속한다', async () => {
    const aborted = harness()
    expect(await aborted.storedAbort('E-STORE-BROKEN')).toEqual({ type: 'stored', ok: true })
    expect(await aborted.plan()).toMatchObject({ recall: INJECTION.pieces.map((p) => ({ from: p.from, to: p.to })) })

    const refused = harness()
    expect(await refused.ask('stored', { type: 'stored', code: 'E-BRIDGE-DISCONNECTED' })).toEqual({ type: 'stored', ok: true })

    const broken = harness()
    expect(await broken.stored({ v: 2, marks: 'x' })).toEqual({ type: 'stored', ok: true })

    // 기록 없이 끝까지 간다
    const h = harness()
    await h.load('abort')
    expect(await h.tags()).toEqual({ type: 'tags', ok: true, counts: FIRST_COUNTS, charts: 8 })
  })

  it('AC-9709.1 piece: 물어본 것과 다른 답은 E-BRIDGE-BAD-REPLY, abort·스트림 거절은 그 번호 그대로', async () => {
    const h = harness()
    await h.plan()
    expect(await h.piece(FOLLOWUP.pieces[0])).toEqual({ type: 'piece', ok: true })
    expect(await h.piece(FOLLOWUP.pieces[0], { kind: 'injection', from: FOLLOWUP.pieces[0].from, to: FOLLOWUP.pieces[0].to })).toEqual({
      type: 'piece',
      ok: false,
      code: 'E-BRIDGE-BAD-REPLY',
    })
    const id = h.newId()
    h.handler.onPort({ type: 'abort', id, code: 'E-BIT-READ-FAILED' })
    expect(await h.ask('piece', { type: 'piece', id, kind: 'followup', from: '2026-10-04', to: TODAY })).toEqual({ type: 'piece', ok: false, code: 'E-BIT-READ-FAILED' })
    expect(await h.ask('piece', { type: 'piece', kind: 'followup', from: '2026-10-04', to: TODAY, code: 'E-HELPER-BAD-MESSAGE' })).toEqual({
      type: 'piece',
      ok: false,
      code: 'E-HELPER-BAD-MESSAGE',
    })
    expect(await h.ask('piece', { type: 'piece', kind: 'lapsed', from: '2026-10-04', to: TODAY, id: 'x' })).toEqual({ type: 'piece', ok: false, code: 'E-BRIDGE-REJECTED' })
  })

  it('AC-9709.1 lastvisit: 기간이 다르거나 모양이 틀리면 E-BRIDGE-BAD-REPLY, abort면 그 번호 그대로', async () => {
    const h = harness()
    await h.plan()
    expect(await h.lastvisit()).toEqual({ type: 'lastvisit', ok: true })
    expect(await h.lastvisit(LASTVISIT, { from: '2024-11-04', to: TODAY })).toEqual({ type: 'lastvisit', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(await h.lastvisit({ ...LASTVISIT, rows: [['900101', '20260801', 0, []]] })).toEqual({ type: 'lastvisit', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    const id = h.newId()
    h.handler.onPort({ type: 'abort', id, code: 'E-BIT-READ-FAILED' })
    expect(await h.ask('lastvisit', { type: 'lastvisit', id, from: LV_FROM, to: TODAY })).toEqual({ type: 'lastvisit', ok: false, code: 'E-BIT-READ-FAILED' })
  })

  it('AC-9709.1 조각 하나라도 없거나 lastvisit가 없거나 plan과 날짜가 다르면 tags는 E-REVISIT-TAGS이고 push도 보내지 않는다', async () => {
    const missingPiece = harness()
    await missingPiece.stored(FIRST)
    await missingPiece.plan()
    await missingPiece.piece(FOLLOWUP.pieces[0])
    await missingPiece.lastvisit()
    expect(await missingPiece.tags()).toEqual({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' })

    const failedPiece = harness()
    await failedPiece.stored(FIRST)
    const fp = await failedPiece.plan()
    // F/U 조각 자리에 다른 답(정기 주사 조각)이 왔다 → 그 조각은 실패
    const fuRange = FOLLOWUP.pieces[0]
    expect(await failedPiece.piece(INJECTION.pieces[0], { kind: 'followup', from: fuRange.from, to: fuRange.to })).toMatchObject({ ok: false })
    for (const r of fp.type === 'plan' ? fp.recall : []) await failedPiece.piece(INJECTION.pieces.find((x) => x.from === r.from)!)
    await failedPiece.lastvisit()
    expect(await failedPiece.tags()).toEqual({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' })
    // 이번 읽기에서 한 번 실패했으면 같은 기간을 다시 받아도 판정하지 않는다(반쪽 자료를 쓰지 않음)
    await failedPiece.piece(fuRange)
    expect(await failedPiece.tags()).toEqual({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' })

    const failedLastvisit = harness()
    await failedLastvisit.load(FIRST)
    await failedLastvisit.lastvisit({ ...LASTVISIT, v: 2 })
    expect(await failedLastvisit.tags()).toEqual({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' })

    const noLastvisit = harness()
    await noLastvisit.stored(FIRST)
    const p = await noLastvisit.plan()
    for (const r of p.type === 'plan' ? p.followup : []) await noLastvisit.piece(FOLLOWUP.pieces.find((x) => x.from === r.from)!)
    for (const r of p.type === 'plan' ? p.recall : []) await noLastvisit.piece(INJECTION.pieces.find((x) => x.from === r.from)!)
    expect(await noLastvisit.tags()).toEqual({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' })

    const otherDay = harness()
    await otherDay.load(FIRST)
    expect(await otherDay.tags(RULES, [GROUP], '2026-11-03')).toEqual({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' })

    const noPlan = harness()
    expect(await noPlan.tags()).toEqual({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' })
    expect(await noPlan.ask('plan', { type: 'plan', today: '2026-13-40' })).toEqual({ type: 'plan', followup: [], recall: [] })
    expect(await noPlan.tags(RULES, [GROUP], '2026-13-40')).toEqual({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' })

    for (const h of [missingPiece, failedPiece, failedLastvisit, noLastvisit, otherDay, noPlan]) {
      expect(await h.ask('pushed', { type: 'push', run: 'manual', from: null, to: null, dry: true })).toEqual({ type: 'pushed', ok: false, code: 'E-REVISIT-TAGS' })
      expect(h.sent).toHaveLength(0)
    }
  })

  it('AC-9709.1 새 plan은 앞 조각·lastvisit·표를 버린다', async () => {
    const h = harness()
    await h.load(FIRST)
    await h.tags()
    await h.plan()
    expect(await h.ask('pushed', { type: 'push', run: 'manual', from: null, to: null, dry: true })).toEqual({ type: 'pushed', ok: false, code: 'E-REVISIT-TAGS' })
    expect(await h.tags()).toEqual({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' })
  })

  it('AC-9709.1 tags를 다시 보내면 새 규칙의 표로 바뀌고, 실패하면 앞 표를 버린다', async () => {
    const h = harness()
    await h.load(FIRST)
    await h.tags()
    expect(await h.tags([RULES[2]])).toEqual({ type: 'tags', ok: true, counts: { [ID(3)]: 3 }, charts: 2 })
    const send = await h.push()
    expect(h.payloadOf(send)).toMatchObject({ tagNames: ['장기미방문'], tags: { '900101': [0], '900301': [0] } })
    await reply(h, send, DRY_REPLY)
    expect(await h.tags('규칙 아님')).toEqual({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' })
    expect(await h.ask('pushed', { type: 'push', run: 'manual', from: null, to: null, dry: true })).toEqual({ type: 'pushed', ok: false, code: 'E-REVISIT-TAGS' })
  })

  it('AC-9709.1 숫자 아닌 차트번호는 payload에서 빼고(도우미가 통째로 거절하지 않게) 넣기는 멈추지 않는다', async () => {
    const h = harness()
    await h.load(FIRST)
    const t = await h.tags([RULES[2]])
    // 판정 수(counts)는 revisitTags 그대로(A-77 포함 3), 표 차트 수(charts)는 보내는 차트만
    expect(t).toEqual({ type: 'tags', ok: true, counts: { [ID(3)]: 3 }, charts: 2 })
    const payload = h.payloadOf(await h.push())
    expect(Object.keys(payload.tags)).toEqual(['900101', '900301'])
    expect(Object.keys(payload.tags).every((chart) => /^[0-9]{1,20}$/.test(chart))).toBe(true)
  })

  it('AC-9709.1 count: 같은 보기 모양으로 규칙 하나의 수만 답한다(countRule)', async () => {
    const h = harness()
    await h.load(FIRST)
    const draft: RevisitTagDraft = { id: null, name: '', enabled: true, kind: 'lapsed', params: { months: 3 } }
    const { facts } = oracle(readStoreReply({ contact: FIRST }).recall, recallPlan(readStoreReply({ contact: FIRST }).recall, RECALL_DEFAULTS, TODAY))
    expect(await h.count(draft)).toEqual({ type: 'count', ok: true, n: countRule({ ...facts, rule: draft }) })
    expect(h.last('count')).toEqual({ type: 'count', ok: true, n: 3 })
    const fu: RevisitTagDraft = { id: null, name: 'x', enabled: true, kind: 'fu', params: { split: 'F/U', days: 3, cond: true } }
    expect(await h.count(fu)).toEqual({ type: 'count', ok: true, n: countRule({ ...facts, rule: fu }) })
    // count는 push 표를 바꾸지 않는다
    expect(await h.ask('pushed', { type: 'push', run: 'manual', from: null, to: null, dry: true })).toEqual({ type: 'pushed', ok: false, code: 'E-REVISIT-TAGS' })
    // 조각이 모자라거나 날짜가 다르면 E-REVISIT-TAGS
    expect(await h.count(draft, [GROUP], '2026-11-03')).toEqual({ type: 'count', ok: false, code: 'E-REVISIT-TAGS' })
    const empty = harness()
    await empty.plan()
    expect(await empty.count(draft)).toEqual({ type: 'count', ok: false, code: 'E-REVISIT-TAGS' })
  })
})

describe('AC-9709.6 꺼진 규칙 · 모르는 모양 규칙', () => {
  it('AC-9709.6 꺼진 규칙·모르는 kind·틀린 params는 tagNames·counts·표에 없다', async () => {
    const h = harness()
    await h.load(FIRST)
    const odd = [
      { id: ID(7), name: '모름', enabled: true, sort: 0, kind: 'zzz', params: {} },
      { id: ID(8), name: '틀림', enabled: true, sort: 0, kind: 'fu', params: { split: 'all', days: 0, cond: false } },
    ]
    const t = await h.tags([...odd, ...RULES])
    expect(t).toEqual({ type: 'tags', ok: true, counts: FIRST_COUNTS, charts: 8 })
    const payload = h.payloadOf(await h.push())
    expect(payload.tagNames).toEqual(TAG_NAMES)
    expect(payload.tags).toEqual(FIRST_TAGS)
  })

  it('AC-9709.6 규칙이 모두 꺼졌으면 빈 표를 보낸다', async () => {
    const h = harness()
    await h.load(FIRST)
    expect(await h.tags(RULES.map((r) => ({ ...r, enabled: false })))).toEqual({ type: 'tags', ok: true, counts: {}, charts: 0 })
    const payload = h.payloadOf(await h.push())
    expect(payload.tagNames).toEqual([])
    expect(payload.tags).toEqual({})
  })
})

describe('AC-9711.2 · AC-9711.3 push → 도우미 revisit.push', () => {
  it('AC-9711.2 dry push: payload 글자는 {v, run, from, to, dry, tagNames, tags} 차례이고 cmd는 revisit.push, 답은 readPushReply 그대로', async () => {
    const h = harness()
    await h.load(FIRST)
    await h.tags()
    const send = await h.push({ run: 'evening', from: '2026-11-01', to: TODAY, dry: true })
    expect(send).toEqual({ type: 'send', ticket: send.ticket, cmd: 'revisit.push', payload: send.payload })
    expect(typeof send.payload).toBe('string')
    const payload = h.payloadOf(send)
    expect(Object.keys(payload)).toEqual(['v', 'run', 'from', 'to', 'dry', 'tagNames', 'tags'])
    expect(payload).toMatchObject({ v: 1, run: 'evening', from: '2026-11-01', to: TODAY, dry: true })
    const pushed = await reply(h, send, DRY_REPLY)
    expect(pushed).toEqual({ type: 'pushed', ok: true, reply: readPushReply(DRY_REPLY) })
  })

  it('AC-9711.3 dry:false push: from·to가 없으면 칸이 없고, 답은 more까지 숫자만', async () => {
    const h = harness()
    await h.load(FIRST)
    await h.tags()
    const send = await h.push({ run: 'open', from: null, to: null, dry: false })
    const payload = h.payloadOf(send)
    expect(Object.keys(payload)).toEqual(['v', 'run', 'dry', 'tagNames', 'tags'])
    expect(payload).toMatchObject({ v: 1, run: 'open', dry: false })
    expect(await reply(h, send, PUSH_REPLY)).toEqual({ type: 'pushed', ok: true, reply: readPushReply(PUSH_REPLY) })
    // 같은 표로 다음 묶음을 또 보낸다
    const again = await h.push({ run: 'open', from: null, to: null, dry: false })
    expect(again.ticket).not.toBe(send.ticket)
    expect(h.payloadOf(again)).toEqual(payload)
    expect(await reply(h, again, { ...PUSH_REPLY, left: 500, more: true })).toEqual({ type: 'pushed', ok: true, reply: { ...PUSH_REPLY, left: 500, more: true } })
  })

  it('AC-9711.3 틀린 답(모르는 칸 · 숫자 아님 · JSON 깨짐)은 E-BRIDGE-BAD-REPLY', async () => {
    const h = harness()
    await h.load(FIRST)
    await h.tags()
    for (const bad of [{ ...PUSH_REPLY, name: '가상환자01' }, { ...DRY_REPLY, picked: -1 }, { v: 1, dry: 'yes' }, []]) {
      const send = await h.push()
      expect(await reply(h, send, bad)).toEqual({ type: 'pushed', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    }
    // 조각 검사가 틀림(sha256이 다름)
    const send = await h.push()
    const id = h.newId()
    const out = frames(id, DRY_REPLY) as { type: string; sha256?: string }[]
    out[out.length - 1].sha256 = '0'.repeat(64)
    out.forEach((frame) => h.handler.onPort(frame))
    const before = h.all('pushed').length
    h.handler.onPort({ type: 'sent', ticket: send.ticket, ok: true, id, count: out.length - 1 })
    await until(() => h.all('pushed').length > before, 'pushed')
    expect(h.last('pushed')).toEqual({ type: 'pushed', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
  })

  it('AC-9711.3 포트 실패 번호는 그대로(번호 모양이 아니면 E-BRIDGE-BAD-REPLY)', async () => {
    const h = harness()
    await h.load(FIRST)
    await h.tags()
    for (const code of ['E-REVISIT-KEY', 'E-HELPER-BAD-MESSAGE', 'E-BIT-READ-FAILED', 'E-BRIDGE-DISCONNECTED']) {
      expect(await replyFail(h, await h.push(), code)).toEqual({ type: 'pushed', ok: false, code })
    }
    expect(await replyFail(h, await h.push(), '가상환자01 010-0000-0101')).toEqual({ type: 'pushed', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    // 모르는 표의 sent는 듣지 않는다
    const send = await h.push()
    h.handler.onPort({ type: 'sent', ticket: 'other', ok: false, code: 'E-REVISIT-KEY' })
    await settle()
    expect(h.all('pushed')).toHaveLength(5)
    expect(await reply(h, send, DRY_REPLY)).toMatchObject({ ok: true })
  })

  it('AC-9711.3 포트가 없으면 E-BRIDGE-DISCONNECTED, 답을 기다리는 중 새 포트를 받으면 E-BRIDGE-DISCONNECTED', async () => {
    const posted: RevisitWorkerMessage[] = []
    const lonely = createHandler({ post: (m) => posted.push(m as RevisitWorkerMessage) })
    lonely.onScreen({ type: 'push', run: 'manual', from: null, to: null, dry: true })
    await until(() => posted.length > 0, 'pushed')
    // 표가 없으면 E-REVISIT-TAGS가 먼저다
    expect(posted[0]).toEqual({ type: 'pushed', ok: false, code: 'E-REVISIT-TAGS' })

    const h = harness()
    await h.load(FIRST)
    await h.tags()
    await h.push()
    const sent2: Sent[] = []
    h.handler.setPort({ postMessage: (m) => sent2.push(m as Sent) })
    await until(() => h.all('pushed').length > 0, 'pushed')
    expect(h.last('pushed')).toEqual({ type: 'pushed', ok: false, code: 'E-BRIDGE-DISCONNECTED' })
    // 새 포트로 다음 push가 나간다
    h.handler.onScreen({ type: 'push', run: 'manual', from: null, to: null, dry: true })
    await until(() => sent2.length > 0, 'send')
    expect(sent2[0]).toMatchObject({ type: 'send', cmd: 'revisit.push' })
  })

  it('AC-9711.3 push는 한 번에 하나씩 차례로 보낸다(앞 답이 온 뒤 다음 send)', async () => {
    const h = harness()
    await h.load(FIRST)
    await h.tags()
    h.handler.onScreen({ type: 'push', run: 'manual', from: null, to: null, dry: true })
    h.handler.onScreen({ type: 'push', run: 'manual', from: null, to: null, dry: false })
    await until(() => h.sent.length > 0, 'send')
    await settle()
    expect(h.sent).toHaveLength(1)
    expect(h.payloadOf(h.sent[0]).dry).toBe(true)
    await reply(h, h.sent[0], DRY_REPLY)
    await until(() => h.sent.length > 1, 'send 2')
    expect(h.payloadOf(h.sent[1]).dry).toBe(false)
    expect(await reply(h, h.sent[1], PUSH_REPLY)).toEqual({ type: 'pushed', ok: true, reply: PUSH_REPLY })
    expect(h.all('pushed').map((m) => m.ok)).toEqual([true, true])
  })

  it('AC-9711.3 틀린 push 요청(run · dry · from/to 하나만 · 날짜 아님 · from > to)은 보내지 않고 E-BRIDGE-REJECTED', async () => {
    const h = harness()
    await h.load(FIRST)
    await h.tags()
    const bad = [
      { run: 'later', from: null, to: null, dry: true },
      { run: 'manual', from: null, to: null, dry: 'yes' },
      { run: 'manual', from: '2026-11-01', to: null, dry: true },
      { run: 'manual', from: '2026-11-01', to: '20261102', dry: true },
      { run: 'manual', from: TODAY, to: '2026-11-01', dry: true },
    ]
    for (const m of bad) expect(await h.ask('pushed', { type: 'push', ...m })).toEqual({ type: 'pushed', ok: false, code: 'E-BRIDGE-REJECTED' })
    expect(h.sent).toHaveLength(0)
  })
})

describe('AC-9719.2 화면 쪽은 숫자만 받는다', () => {
  // 화면으로 가는 메시지에 차트 표·보낼 글자·조각 글자가 없다
  const FORBIDDEN_KEYS = new Set(['tags', 'tagNames', 'payload', 'data', 'chunk', 'rows', 'chart', 'name', 'phone', 'rx', 'records', 'marks'])
  function expectNumbersOnly(posted: RevisitWorkerMessage[]) {
    const walk = (value: unknown, index: number) => {
      if (Array.isArray(value)) value.forEach((v) => walk(v, index))
      else if (value && typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
          expect(FORBIDDEN_KEYS.has(key), `메시지 ${index} 칸 ${key}`).toBe(false)
          walk(inner, index)
        }
      }
    }
    posted.forEach((message, index) => {
      walk(message, index)
      const text = JSON.stringify(message)
      expect(/9\d{5}|A-77|가상환자|010-0000|MM001|도수|FU|정기주사|장기미방문|마지막진료/i.test(text), `메시지 ${index}: ${text}`).toBe(false)
      if ('code' in message) expect(message.code).toMatch(CODE)
    })
  }

  it('AC-9719.2 화면 답에 차트번호·이름·전화·꼬리표 표·tagNames·payload가 없다(성공·실패 모두)', async () => {
    const h = harness()
    await h.load(FIRST)
    await h.tags()
    await h.count({ id: null, name: 'x', enabled: true, kind: 'lapsed', params: { months: 1 } })
    await reply(h, await h.push(), DRY_REPLY)
    await reply(h, await h.push({ dry: false }), PUSH_REPLY)
    await reply(h, await h.push(), { ...PUSH_REPLY, name: '가상환자01' })
    await replyFail(h, await h.push(), '900101 가상환자01')
    await h.piece(FOLLOWUP.pieces[0], { kind: 'followup', from: '2026-10-05', to: TODAY })
    await h.lastvisit({ ...LASTVISIT, rows: [['900101', 'x', 1, []]] })
    await h.tags('x')
    expect(h.posted.length).toBeGreaterThan(10)
    expectNumbersOnly(h.posted)
  })

  it('AC-9719.2 포트로는 revisit.push 보내기만 나가고 저장 명령은 보내지 않는다(정기 주사 기록은 읽기만)', async () => {
    const h = harness()
    await h.load(MARKED)
    await h.tags()
    await reply(h, await h.push(), DRY_REPLY)
    await reply(h, await h.push({ dry: false }), PUSH_REPLY)
    await h.count({ id: null, name: 'x', enabled: true, kind: 'recall', params: { rule: 'all', days: 30, past: true } })
    expect(h.sent.length).toBe(2)
    expect(h.sent.every((m) => m.type === 'send' && m.cmd === 'revisit.push')).toBe(true)
  })

  it('AC-9719.2 이상한 메시지(null · 배열 · 모르는 type · 포트의 틀린 조각)로 Worker가 멈추지 않는다', async () => {
    const h = harness()
    for (const m of [null, 1, 'plan', [], { type: 'zzz' }, { type: 'tags' }, { type: 'count' }]) h.handler.onScreen(m)
    for (const m of [null, { type: 'chunk' }, { type: 'end', id: 'x' }, { type: 'sent' }, { type: 'abort', id: 'x', code: 1 }]) h.handler.onPort(m)
    await settle()
    await h.load(FIRST)
    expect(await h.tags()).toMatchObject({ type: 'tags', ok: true })
  })

  it('AC-9719.2 환자 탭 Worker 부품을 가져다 쓰기만 하고 울타리(네트워크·저장소·console·React·supabase) 밖 것을 쓰지 않는다', () => {
    const handler = readFileSync(join(ROOT, 'src/workers/revisit/handler.ts'), 'utf8')
    const entry = readFileSync(join(ROOT, 'src/workers/revisit.worker.ts'), 'utf8')
    expect(handler).toMatch(/from '(@\/workers\/patients|\.\.\/patients)\/jobs'/)
    expect(handler).toMatch(/from '(@\/workers\/patients|\.\.\/patients)\/plan'/)
    expect(handler).toMatch(/from '(@\/workers\/patients|\.\.\/patients)\/assemble'/)
    expect(handler).toMatch(/from '@\/lib\/patients\/revisitTags'/)
    expect(handler).toMatch(/from '@\/lib\/revisit\/reply'/)
    for (const text of [handler, entry]) {
      expect(text).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|console\.|from 'react|supabase|store\.save/)
    }
    expect(entry).toMatch(/from '\.\/revisit\/handler'/)
  })
})

describe('AC-9719.2 입구 revisit.worker.ts (patients.worker.ts와 같은 모양)', () => {
  it('AC-9719.2 bridge-port의 포트를 handler에 잇고, 나머지 메시지는 handler.onScreen으로 넘긴다', async () => {
    type Scope = { onmessage: ((event: { data: unknown; ports: unknown[] }) => void) | null; postMessage(message: unknown): void }
    const posted: RevisitWorkerMessage[] = []
    const scope: Scope = { onmessage: null, postMessage: (m) => posted.push(m as RevisitWorkerMessage) }
    vi.stubGlobal('self', scope)
    vi.resetModules()
    await import('../revisit.worker')
    expect(typeof scope.onmessage).toBe('function')

    const port = { onmessage: null as ((event: { data: unknown }) => void) | null, postMessage: noop }
    scope.onmessage!({ data: { type: 'bridge-port' }, ports: [port] })
    expect(typeof port.onmessage).toBe('function')
    // 포트가 없는 bridge-port는 그냥 지나간다
    scope.onmessage!({ data: { type: 'bridge-port' }, ports: [] })

    scope.onmessage!({ data: { type: 'plan', today: TODAY }, ports: [] })
    await until(() => posted.some((m) => m.type === 'plan'), 'plan')
    // 포트로 온 조각이 handler에 닿는다
    const piece = FOLLOWUP.pieces[0]
    frames('w-1', piece).forEach((frame) => port.onmessage!({ data: frame }))
    scope.onmessage!({ data: { type: 'piece', id: 'w-1', kind: piece.kind, from: piece.from, to: piece.to }, ports: [] })
    await until(() => posted.some((m) => m.type === 'piece'), 'piece')
    expect(posted.find((m) => m.type === 'piece')).toEqual({ type: 'piece', ok: true })
  })
})
