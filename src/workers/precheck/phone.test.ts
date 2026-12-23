import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import type { CheckSettings, ClaimMemosJson, InputSelection, MemoScreenView, PrecheckFromScreen, PrecheckToPort, PrecheckToScreen, StoreLoadJson, StoreMonthJson } from '@/types/precheck'
import type { PcSay, PhoneAsk, PhoneItem, PhoneSealed } from '@/types/phoneMemo'
import { ourClinicPhrases } from '@/lib/precheck/memo'
import { contentHash, deriveKey, itemId, makeEcdh, openSealed, publicOf, seal } from '@/lib/phoneMemo/crypto'
import { readPcSay } from '@/lib/phoneMemo/messages'
import { createPrecheckJobs } from './jobs'
import { loadTables } from './tables'

// 폰으로 청구메모 넣기(specs/phone-memo design.md 4-1 · 4-3): PC Worker가 폰 글을 풀고, 목록을 잠가 주고, 폰이 승인한 사람만 5명씩 넣는다.
// 자료는 저장소의 가짜 달이고 글 · 코드는 지어낸 값이다

const MONTH = readFileSync(fileURLToPath(new URL('../../../fixtures/precheck/fake/claim-month-memo.json', import.meta.url)), 'utf-8')
const DAY = '2026-10-12'
const RANGE = { from: DAY, to: DAY }
const SELECT: InputSelection = { mode: 'date', from: DAY, to: DAY, typed: '', chip: '', kind: 'day', day: DAY, rangeFrom: DAY, rangeTo: DAY }
const SETTINGS: CheckSettings = { rules: { schema: 1, off: [], on: [], grade: [] }, phrases: ourClinicPhrases(), dxLinks: [], pairs: [{ code: 'LA247', dx: ['M5456', 'S8350'], mode: 'need', grade: '확인필요' }] }
const CODES = [{ code: 'la247', name: '' }, { code: 'A15', name: '가상 주사' }]
const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const monthText = () => JSON.stringify({ ...(JSON.parse(MONTH) as object), medicaid: [], lineNotes: [] })

type Jobs = ReturnType<typeof createPrecheckJobs>
type Made = { jobs: Jobs; posts: PrecheckToScreen[]; sent: PrecheckToPort[]; asks: number; runs: number; ids: number }
type Options = { store?: Partial<StoreMonthJson>; extras?: boolean }

let pcKey: CryptoKey
let phoneKey: CryptoKey
beforeAll(async () => {
  const pc = await makeEcdh()
  const phone = await makeEcdh()
  pcKey = await deriveKey(pc.privateKey, await publicOf(phone.publicKey), LINK)
  phoneKey = await deriveKey(phone.privateKey, await publicOf(pc.publicKey), LINK)
})

async function stream(jobs: Jobs, id: string, text: string) {
  await jobs.fromPort({ type: 'chunk', id, seq: 0, data: text })
  await jobs.fromPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') })
}
const tell = (made: Made, message: PrecheckFromScreen) => made.jobs.fromScreen(message)
const memosJson = () => JSON.stringify({ version: 1, period: RANGE, truncated: false, invalidRows: 0, rows: [] } satisfies ClaimMemosJson)
const storeJson = (work: Partial<StoreMonthJson>) => JSON.stringify({ months: { '2026-10': { drafts: {}, done: {}, journal: {}, ...work } } } satisfies StoreLoadJson)

async function ready(options: Options = {}): Promise<Made> {
  const posts: PrecheckToScreen[] = []
  const sent: PrecheckToPort[] = []
  const made: Made = { jobs: createPrecheckJobs({ post: (m) => posts.push(m), loadTables, toPort: (m) => sent.push(m), today: () => '2026-12-23' }), posts, sent, asks: 0, runs: 0, ids: 0 }
  await tell(made, { type: 'loadStart', load: 1 })
  await stream(made.jobs, 'month1', monthText())
  await tell(made, { type: 'month', id: 'month1', load: 1 })
  await stream(made.jobs, 'memos1', memosJson())
  await tell(made, { type: 'loadPart', part: 'memos', id: 'memos1', load: 1 })
  await stream(made.jobs, 'store1', storeJson(options.store ?? {}))
  await tell(made, { type: 'loadPart', part: 'store', id: 'store1', load: 1 })
  await tell(made, { type: 'check', check: 1, load: 1, visible: RANGE, settings: SETTINGS })
  if (options.extras) await tell(made, { type: 'noteCodes', on: true, codes: CODES })
  posts.length = 0
  sent.length = 0
  return made
}
async function viewOf(made: Made): Promise<MemoScreenView> {
  const ask = ++made.asks
  await tell(made, { type: 'memoView', ask, selection: SELECT })
  const answer = made.posts.filter((m) => m.type === 'memoView' && m.ask === ask).at(-1)
  if (answer?.type !== 'memoView' || !answer.ok) throw new Error('memoView 답이 없다')
  return answer.view
}
/** 고른 날의 메모 넣을 사람 가운데 keep명만 남기고 나머지는 완료로 둔 PC */
async function readyWith(keep: number, options: Options = {}) {
  const view = await viewOf(await ready())
  const keys = view.targets.batch.map((row) => row.key)
  const done = Object.fromEntries(keys.slice(keep).map((key) => [key, true as const]))
  return { made: await ready({ ...options, store: { done } }), keys: keys.slice(0, keep) }
}

/** 폰이 잠가 PC Worker에 넘긴다 → 풀린 명령 */
async function phoneSays(made: Made, msg: PhoneAsk | Record<string, unknown>, sealed?: PhoneSealed) {
  const ask = ++made.asks
  await tell(made, { type: 'phoneOpen', ask, key: pcKey, link: LINK, sealed: sealed ?? (await seal(phoneKey, LINK, 'phone', msg)) })
  const answer = made.posts.filter((m) => m.type === 'phoneOpen' && m.ask === ask).at(-1)
  if (answer?.type !== 'phoneOpen') throw new Error('phoneOpen 답이 없다')
  return answer
}
/** PC Worker가 잠가 준 글 → 폰이 푼 값 */
async function pcSays(made: Made, what: Extract<PrecheckFromScreen, { type: 'phoneSeal' }>['what']): Promise<PcSay | { code: string }> {
  const ask = ++made.asks
  await tell(made, { type: 'phoneSeal', ask, key: pcKey, link: LINK, what })
  const answer = made.posts.filter((m) => m.type === 'phoneSeal' && m.ask === ask).at(-1)
  if (answer?.type !== 'phoneSeal') throw new Error('phoneSeal 답이 없다')
  if (!answer.ok) return { code: answer.code }
  const say = readPcSay(await openSealed(phoneKey, LINK, 'pc', answer.sealed))
  if (!say) throw new Error('폰이 풀지 못했다')
  return say
}
async function listOf(made: Made): Promise<Extract<PcSay, { k: 'list' }>> {
  const say = await pcSays(made, { k: 'list', day: DAY })
  if (!('k' in say) || say.k !== 'list') throw new Error(`목록이 아니다: ${JSON.stringify(say)}`)
  return say
}
const approve = (items: readonly Pick<PhoneItem, 'id' | 'c'>[]): PhoneAsk => ({ k: 'input', day: DAY, at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: 'A'.repeat(86) + '==', all: items.map((item) => `${item.id}:${item.c}`) })

type Item = { visitKey: string; chart: string; name: string; date: string; memo?: string; replaces?: string; appends?: string; notes?: { code: string; text: string; ifEmpty?: true }[]; dx?: string[]; extraOnly?: true }
type Payload = { items: Item[]; remote?: { link: string; at: string; nonce: string; sig: string; all: string[]; from: number; of: number } }
const inputs = (made: Made) => made.sent.filter((m) => m.cmd === 'bit.input').map((m) => ({ ticket: m.ticket, payload: JSON.parse(m.payload) as Payload }))
async function pressPhone(made: Made) {
  const run = ++made.runs
  await tell(made, { type: 'buildInputBatch', run, what: 'selection', selection: SELECT, phone: true })
  return run
}
async function answer(made: Made, ticket: number, results: { visitKey: string; result: string; reason: string }[], over: Record<string, unknown> = {}) {
  const id = `input${++made.ids}`
  await stream(made.jobs, id, JSON.stringify({ status: 'finished', code: null, reason: null, fields: [], noAsk: false, results, ...over }))
  await made.jobs.fromPort({ type: 'sent', ticket, ok: true, id, count: 1 })
}
const doneOf = (items: Item[]) => items.map((item) => ({ visitKey: item.visitKey, result: '완료', reason: '' }))
const lastDone = (made: Made) => {
  const done = made.posts.filter((m) => m.type === 'inputDone').at(-1)
  if (done?.type !== 'inputDone' || !done.ok) throw new Error('inputDone 답이 없다')
  return done.result
}

describe('AC-19112.5 폰 글 풀기', { timeout: 60_000 }, () => {
  it('AC-19112.5 화면에는 날짜 · 종류 · 수만 돌려준다', async () => {
    const made = await ready()
    expect(await phoneSays(made, { k: 'ask', q: 'state' })).toMatchObject({ ok: true, cmd: { k: 'ask' } })
    expect(await phoneSays(made, { k: 'list', day: DAY })).toMatchObject({ ok: true, cmd: { k: 'list', day: DAY } })
    expect(await phoneSays(made, { k: 'stop' })).toMatchObject({ ok: true, cmd: { k: 'stop' } })
    const input = await phoneSays(made, approve([{ id: 'a'.repeat(64), c: 'b'.repeat(64) }]))
    expect(input).toEqual({ type: 'phoneOpen', ask: made.asks, ok: true, cmd: { k: 'input', day: DAY, count: 1 } })
  })

  it('AC-19102.2 · AC-19114.4 풀리지 않거나 모양이 틀리면 번호만 돌려준다', async () => {
    const made = await ready()
    const other = await seal(pcKey, LINK, 'pc', { k: 'stop' }) // PC 쪽 이름으로 잠근 글은 폰 글이 아니다
    expect(await phoneSays(made, {}, other)).toMatchObject({ ok: false, code: 'E-PHONE-BAD' })
    expect(await phoneSays(made, { k: 'list', day: '2026-13-40' })).toMatchObject({ ok: false, code: 'E-PHONE-BAD' })
    const bad = made.posts.filter((m) => m.type === 'phoneOpen')
    expect(JSON.stringify(bad)).not.toContain('2026-13-40')
  })
})

describe('AC-19107 폰 목록', { timeout: 60_000 }, () => {
  it('AC-19107.1 · AC-19107.6 그날 넣을 줄을 잠가 주고, c는 [비트에 입력]이 보낼 줄의 해시이며 차트번호 · 실명이 없다', async () => {
    const { made, keys } = await readyWith(3)
    const list = await listOf(made)
    expect(list.items).toHaveLength(3)
    expect(list.counts.go).toBe(3)
    expect(list.counts.done).toBeGreaterThan(0)
    const view = await viewOf(made)
    for (const [i, key] of keys.entries()) {
      const row = view.targets.batch.find((r) => r.key === key)!
      const item = list.items.find((it) => it.id === createHash('sha256').update(key).digest('hex'))!
      expect(item.c).toBe(await contentHash({ only: false, memo: row.text, notes: [], dx: [] }))
      expect(item.name).not.toBe(row.name)
      expect(item.name[0]).toBe(row.name[0])
      expect(JSON.stringify(item)).not.toContain(row.chart)
      expect(item.date).toBe(DAY)
      expect(i).toBeLessThan(3)
    }
  })

  it('AC-19107.3 규칙 경고가 있는 사람은 꺼진 채로 경고 글과 함께 온다', async () => {
    const made = await ready()
    const list = await listOf(made)
    const warned = (await viewOf(made)).targets.batch.filter((row) => row.warned)
    expect(warned.length).toBeGreaterThan(0)
    for (const row of warned) {
      const item = list.items.find((it) => it.id === createHash('sha256').update(row.key).digest('hex'))!
      expect(item.on).toBe(false)
      expect(item.warns.length).toBeGreaterThan(0)
    }
    expect(list.items.some((item) => item.on)).toBe(true)
  })

  it('AC-19107.1 불러온 기간 밖 날은 목록을 만들지 않고 번호만 준다', async () => {
    const made = await ready()
    expect(await pcSays(made, { k: 'list', day: '2026-10-13' })).toEqual({ code: 'E-CLAIM-PARTIAL' })
  })

  it('AC-19109.7 쓰다 멈춘 사람이 있으면 목록 대신 E-PHONE-NEED-PC', async () => {
    const key = (await viewOf(await ready())).targets.batch[0].key
    const made = await ready({ store: { journal: { [key]: 'writing' } } })
    expect(await pcSays(made, { k: 'list', day: DAY })).toEqual({ code: 'E-PHONE-NEED-PC' })
  })
})

describe('AC-19108.2 폰에서 고치기', { timeout: 60_000 }, () => {
  it('AC-19108.2 고친 메모 · 특정내역 · 상병이 PC에서 고친 것과 같이 저장되고 새 목록의 c가 바뀐다', async () => {
    const { made, keys } = await readyWith(2, { extras: true })
    const before = await listOf(made)
    const key = keys[0]
    const id = await itemId(key)
    const target = before.items.find((item) => item.id === id)!
    const notes = target.extra?.notes ?? []
    const pick = target.extra?.picks[0]
    const ok = await phoneSays(made, { k: 'edit', day: DAY, id, memo: '폰에서 고친 글', ...(notes[0] ? { notes: [{ code: notes[0].code, text: '폰 특정내역' }] } : {}), ...(pick ? { picks: [{ code: pick.code, on: !pick.on }] } : {}) })
    expect(ok).toMatchObject({ ok: true, cmd: { k: 'edit', day: DAY, ok: true } })
    const row = (await viewOf(made)).targets.batch.find((r) => r.key === key)!
    expect(row.text).toBe('폰에서 고친 글')
    if (notes[0]) expect(row.extra?.notes.find((n) => n.code === notes[0].code)?.text).toBe('폰 특정내역')
    if (pick) expect(row.extra?.picks.find((p) => p.code === pick.code)?.on).toBe(!pick.on)
    const after = await listOf(made)
    expect(after.items.find((item) => item.id === id)!.c).not.toBe(target.c)
    expect(after.items.find((item) => item.id === id)!.memo).toBe('폰에서 고친 글')
  })

  it('AC-19108.2 목록에 없는 사람이면 고치지 않는다', async () => {
    const made = await ready()
    await listOf(made)
    expect(await phoneSays(made, { k: 'edit', day: DAY, id: 'c'.repeat(64), memo: 'x' })).toMatchObject({ ok: true, cmd: { k: 'edit', day: DAY, ok: false } })
  })
})

describe('AC-19109 폰에서 넣기', { timeout: 60_000 }, () => {
  it('AC-19109.3 · AC-19109.4 승인한 사람만, replaces · appends 없이, remote를 실어 5명씩 보낸다', async () => {
    const { made } = await readyWith(7)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    const run = await pressPhone(made)
    expect(made.posts.find((m) => m.type === 'inputStart')).toEqual({ type: 'inputStart', run, ok: true, count: 7, askPc: false })
    const [first] = inputs(made)
    expect(first.payload.items).toHaveLength(5)
    expect(first.payload.remote).toEqual({ link: LINK, at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: 'A'.repeat(86) + '==', all: list.items.map((i) => `${i.id}:${i.c}`), from: 0, of: 7 })
    expect(first.payload.items.every((item) => item.replaces === undefined && item.appends === undefined)).toBe(true)
    expect(made.posts.filter((m) => m.type === 'inputPart')).toEqual([{ type: 'inputPart', run, from: 0, total: 7 }])
    await answer(made, first.ticket, doneOf(first.payload.items))
    const second = inputs(made)[1]
    expect(second.payload.items).toHaveLength(2)
    expect(second.payload.remote?.from).toBe(5)
    expect(made.posts.filter((m) => m.type === 'inputPart').at(-1)).toEqual({ type: 'inputPart', run, from: 5, total: 7 })
    expect(made.posts.some((m) => m.type === 'inputDone')).toBe(false)
    await answer(made, second.ticket, doneOf(second.payload.items))
    const result = lastDone(made)
    expect(result).toMatchObject({ status: 'finished', entered: 7 })
    expect(made.posts.filter((m) => m.type === 'inputDone')).toHaveLength(1)
  })

  it('AC-19109.3 폰에서 본 뒤 PC에서 바뀐 사람은 보내지 않고 까닭을 남긴다', async () => {
    const { made, keys } = await readyWith(3)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await tell(made, { type: 'editMemo', visitKey: keys[1], text: 'PC에서 고친 글' })
    await pressPhone(made)
    const [first] = inputs(made)
    expect(first.payload.items.map((item) => item.visitKey)).not.toContain(keys[1])
    expect(first.payload.items).toHaveLength(2)
    await answer(made, first.ticket, doneOf(first.payload.items))
    const result = lastDone(made)
    expect(result.skipped.find((line) => line.key === keys[1])?.reason).toBe('폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요')
  })

  it('AC-19109.3 승인 목록에서 끈 사람(목록에 없음)은 보내지도 남기지도 않는다', async () => {
    const { made } = await readyWith(3)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items.slice(0, 1)))
    await pressPhone(made)
    const [first] = inputs(made)
    expect(first.payload.items).toHaveLength(1)
    expect(first.payload.remote?.of).toBe(1)
  })

  it('AC-19109.6 끝나면 폰에 가린 이름 · 날짜 · 까닭으로 알린다', async () => {
    const { made } = await readyWith(2)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const [first] = inputs(made)
    await answer(made, first.ticket, [{ visitKey: first.payload.items[0].visitKey, result: '완료', reason: '' }, { visitKey: first.payload.items[1].visitKey, result: '건너뜀', reason: '이미 있음: 비트에 다른 메모가 있어요' }])
    const done = await pcSays(made, { k: 'done' })
    expect(done).toEqual({ k: 'done', entered: 1, stopped: false, code: null, left: 0, lines: [{ id: await itemId(first.payload.items[1].visitKey), name: list.items.find((i) => i.id === createHash('sha256').update(first.payload.items[1].visitKey).digest('hex'))!.name, date: DAY, reason: '이미 있음: 비트에 다른 메모가 있어요' }] })
    expect(JSON.stringify(done)).not.toContain(first.payload.items[1].chart)
  })

  it('AC-19109.5 진행 글은 차례 id · 넣은 수 · 모두 수다', async () => {
    const { made } = await readyWith(2)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const order = inputs(made)[0].payload.items.map((item) => createHash('sha256').update(item.visitKey).digest('hex'))
    expect(await pcSays(made, { k: 'run', done: 1 })).toEqual({ k: 'run', order, done: 1, total: 2 })
    expect(await pcSays(made, { k: 'run', done: 9 })).toEqual({ k: 'run', order, done: 2, total: 2 })
  })

  it('AC-19109.7 승인이 없거나 다른 날이면 넣지 않는다', async () => {
    const { made } = await readyWith(2)
    await pressPhone(made)
    expect(made.posts.find((m) => m.type === 'inputStart')).toMatchObject({ ok: false, code: 'E-PHONE-SIGN' })
    expect(inputs(made)).toHaveLength(0)
  })

  it('AC-19109.7 승인한 사람이 모두 바뀌었으면 E-PHONE-CHANGED', async () => {
    const { made, keys } = await readyWith(1)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await tell(made, { type: 'editMemo', visitKey: keys[0], text: 'PC에서 고친 글' })
    await pressPhone(made)
    expect(made.posts.find((m) => m.type === 'inputStart')).toMatchObject({ ok: false, code: 'E-PHONE-CHANGED' })
  })
})

describe('AC-19111 멈추기', { timeout: 60_000 }, () => {
  it('AC-19111.1 폰 멈추기면 다음 묶음을 보내지 않고, 보내지 않은 사람은 [이어서 하기]에 든다', async () => {
    const { made } = await readyWith(7)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const [first] = inputs(made)
    await tell(made, { type: 'phoneStop' })
    await answer(made, first.ticket, doneOf(first.payload.items))
    expect(inputs(made)).toHaveLength(1)
    const result = lastDone(made)
    expect(result).toMatchObject({ status: 'stopped', code: 'E-PHONE-STOPPED', reason: '폰에서 [멈추기]를 눌러 멈췄어요.', entered: 5, left: 2 })
    expect(await pcSays(made, { k: 'done' })).toMatchObject({ k: 'done', entered: 5, stopped: true })
  })

  it('AC-19111.3 도우미 창에서 멈춘 묶음 뒤에는 다음 묶음을 보내지 않는다', async () => {
    const { made } = await readyWith(7)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const [first] = inputs(made)
    await answer(made, first.ticket, doneOf(first.payload.items.slice(0, 2)), { status: 'stopped', code: 'E-INPUT-STOPPED', reason: '멈춤' })
    expect(inputs(made)).toHaveLength(1)
    expect(lastDone(made)).toMatchObject({ status: 'stopped', code: 'E-INPUT-STOPPED', entered: 2 })
  })

  it('AC-19111.1 둘째 묶음이 통로에서 실패해도 첫 묶음 결과는 남긴다', async () => {
    const { made } = await readyWith(7)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    await answer(made, inputs(made)[0].ticket, doneOf(inputs(made)[0].payload.items))
    await made.jobs.fromPort({ type: 'sent', ticket: inputs(made)[1].ticket, ok: false, code: 'E-BRIDGE-DISCONNECTED' })
    expect(lastDone(made)).toMatchObject({ status: 'stopped', code: 'E-BRIDGE-DISCONNECTED', entered: 5 })
  })
})

describe('AC-19112.5 PC 상태 글', { timeout: 60_000 }, () => {
  it('AC-19112.5 상태 · 오류 글은 받은 값 그대로 잠근다', async () => {
    const made = await ready()
    expect(await pcSays(made, { k: 'state', period: { from: '2026-12-01', to: '2026-12-23' }, institution: '12345678', ready: true })).toEqual({ k: 'state', period: { from: '2026-12-01', to: '2026-12-23' }, institution: '12345678', ready: true })
    expect(await pcSays(made, { k: 'error', code: 'E-PHONE-BUSY', about: 'list' })).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'list' })
  })
})
