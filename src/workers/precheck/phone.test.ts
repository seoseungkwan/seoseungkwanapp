import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { CheckSettings, ClaimMemosJson, InputSelection, MemoScreenView, PrecheckFromScreen, PrecheckToPort, PrecheckToScreen, StoreLoadJson, StoreMonthJson } from '@/types/precheck'
import type { PcSay, PhoneAsk, PhoneItem, PhoneSealed } from '@/types/phoneMemo'
import { sayOf } from '@/components/erp/phone/phone.test.data'
import { sampleDay } from '@/lib/erp/erp.test.data'
import { ourClinicPhrases } from '@/lib/precheck/memo'
import { contentHash, deriveKey, itemId, makeEcdh, openSealed, publicOf, seal } from '@/lib/phoneMemo/crypto'
import { readPcSay } from '@/lib/phoneMemo/messages'
import { createPrecheckJobs } from './jobs'
import { loadTables } from './tables'
import { dxKey } from '@/lib/precheck/extras'
import type { PhoneSource } from '@/lib/phoneMemo/list'
import { privateSource, safeCodes } from './phone'

// 폰으로 청구메모 넣기(specs/phone-memo design.md 4-1 · 4-3): PC Worker가 폰 글을 풀고, 목록을 잠가 주고, 폰이 승인한 사람만 5명씩 넣는다.
// 자료는 저장소의 가짜 달이고 글 · 코드는 지어낸 값이다

const MONTH = readFileSync(fileURLToPath(new URL('../../../fixtures/precheck/fake/claim-month-memo.json', import.meta.url)), 'utf-8')
const DAY = '2026-10-12'
const RANGE = { from: DAY, to: DAY }
const SELECT: InputSelection = { mode: 'date', from: DAY, to: DAY, typed: '', chip: '', kind: 'day', day: DAY, rangeFrom: DAY, rangeTo: DAY }
const SETTINGS: CheckSettings = { rules: { schema: 1, off: [], on: [], grade: [] }, phrases: ourClinicPhrases(), dxLinks: [], pairs: [{ code: 'LA247', dx: ['M5456', 'S8350'], mode: 'need', grade: '확인필요' }] }
const CODES = [{ code: 'la247', name: '' }, { code: 'A15', name: '가상 주사' }]
const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
type Row = Record<string, string>
type MonthData = { s83: Row[]; s83d: Row[]; s47: Row[]; history: Row[]; counts: Record<string, number> }
/** 가짜 달. edit로 줄을 더하면 건수(counts)도 맞춘다 */
const monthText = (edit?: (data: MonthData) => void) => {
  const data = JSON.parse(MONTH) as MonthData
  if (edit) {
    edit(data)
    data.counts = { ...data.counts, s83: data.s83.length, s83d: data.s83d.length, s47: data.s47.length, history: data.history.length }
  }
  return JSON.stringify({ ...data, medicaid: [], lineNotes: [] })
}
/** 그 진료에 증상(차트) 줄 하나를 더한다 */
const chartLine = (key: string, text: string) => (data: MonthData) => {
  const row = data.s83.find((r) => r['내원번호'] === key)!
  data.s83.push({ ...row, 증상: text })
}

type Jobs = ReturnType<typeof createPrecheckJobs>
type Made = { jobs: Jobs; posts: PrecheckToScreen[]; sent: PrecheckToPort[]; asks: number; runs: number; ids: number; acked: Set<number> }
type Options = { store?: Partial<StoreMonthJson>; extras?: boolean; month?: (data: MonthData) => void; /** 비트에 있는 메모: 내원번호 → 글 */ bit?: Record<string, string>; /** 불러온 기간. 없으면 DAY 하루 */ period?: typeof RANGE; settings?: CheckSettings }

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
const memosJson = (bit: Record<string, string> = {}, period = RANGE) => {
  const visits = (JSON.parse(MONTH) as MonthData).s83
  const rows = Object.entries(bit).map(([key, m]) => ({ v: key, p: visits.find((r) => r['내원번호'] === key)!['차트번호'], d: DAY, m }))
  return JSON.stringify({ version: 1, period, truncated: false, invalidRows: 0, rows } satisfies ClaimMemosJson)
}
const storeJson = (work: Partial<StoreMonthJson>) => JSON.stringify({ months: { '2026-10': { drafts: {}, done: {}, journal: {}, ...work } } } satisfies StoreLoadJson)

/** [자료 불러오기] 한 번(폰이 부른 다시 읽기면 keepChoices) */
async function loadInto(made: Made, load: number, options: Options, start: { keepChoices?: true } = {}) {
  await tell(made, { type: 'loadStart', load, ...start })
  await stream(made.jobs, `month${load}`, monthText(options.month))
  await tell(made, { type: 'month', id: `month${load}`, load })
  await stream(made.jobs, `memos${load}`, memosJson(options.bit, options.period))
  await tell(made, { type: 'loadPart', part: 'memos', id: `memos${load}`, load })
  await stream(made.jobs, `store${load}`, storeJson(options.store ?? {}))
  await tell(made, { type: 'loadPart', part: 'store', id: `store${load}`, load })
  await tell(made, { type: 'check', check: load, load, visible: options.period ?? RANGE, settings: options.settings ?? SETTINGS })
}
/** 아직 아무것도 불러오지 않은 PC */
function blank(): Made {
  const posts: PrecheckToScreen[] = []
  const sent: PrecheckToPort[] = []
  return { jobs: createPrecheckJobs({ post: (m) => posts.push(m), loadTables, toPort: (m) => sent.push(m), today: () => '2026-12-23' }), posts, sent, asks: 0, runs: 0, ids: 0, acked: new Set() }
}
async function ready(options: Options = {}): Promise<Made> {
  const made = blank()
  await loadInto(made, 1, options)
  if (options.extras) await tell(made, { type: 'noteCodes', on: true, codes: CODES })
  made.posts.length = 0
  made.sent.length = 0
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

/** 폰이 잠가 PC Worker에 넘긴다 → 물음 번호 */
async function phoneSend(made: Made, msg: PhoneAsk | Record<string, unknown>, sealed?: PhoneSealed, link = LINK) {
  const ask = ++made.asks
  await tell(made, { type: 'phoneOpen', ask, key: pcKey, link, sealed: sealed ?? (await seal(phoneKey, link, 'phone', msg)) })
  return ask
}
const openAnswer = (made: Made, ask: number) => made.posts.filter((m) => m.type === 'phoneOpen' && m.ask === ask)
/** 폰이 잠가 PC Worker에 넘긴다 → 풀린 명령 */
async function phoneSays(made: Made, msg: PhoneAsk | Record<string, unknown>, sealed?: PhoneSealed, link = LINK) {
  const answer = openAnswer(made, await phoneSend(made, msg, sealed, link)).at(-1)
  if (answer?.type !== 'phoneOpen') throw new Error('phoneOpen 답이 없다')
  return answer
}
/** 아직 답하지 않은 저장(store.save)에 도우미처럼 답한다 */
async function ackSaves(made: Made, reply: { ok: true } | { ok: false; code: string } = { ok: true }) {
  for (const m of [...made.sent]) {
    if (m.cmd !== 'store.save' || made.acked.has(m.ticket)) continue
    made.acked.add(m.ticket)
    await made.jobs.fromPort({ type: 'sent', ticket: m.ticket, ...reply })
  }
}
/** 폰 고치기: 저장 답을 준 뒤의 답 */
async function phoneEdit(made: Made, msg: PhoneAsk, reply: { ok: true } | { ok: false; code: string } = { ok: true }) {
  const ask = await phoneSend(made, msg)
  await ackSaves(made, reply)
  const answer = openAnswer(made, ask).at(-1)
  if (answer?.type !== 'phoneOpen') throw new Error('phoneOpen 답이 없다')
  return answer
}
/** PC Worker가 잠가 준 글 → 폰이 푼 값 */
async function pcSays(made: Made, what: Extract<PrecheckFromScreen, { type: 'phoneSeal' }>['what'], link = LINK): Promise<PcSay | { code: string }> {
  const ask = ++made.asks
  await tell(made, { type: 'phoneSeal', ask, key: pcKey, link, what })
  const answer = made.posts.filter((m) => m.type === 'phoneSeal' && m.ask === ask).at(-1)
  if (answer?.type !== 'phoneSeal') throw new Error('phoneSeal 답이 없다')
  if (!answer.ok) return { code: answer.code }
  const say = readPcSay(await openSealed(phoneKey, link, 'pc', answer.sealed))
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
async function pressPhone(made: Made, link = LINK) {
  const run = ++made.runs
  await tell(made, { type: 'buildInputBatch', run, what: 'selection', selection: SELECT, phone: link })
  return run
}
async function answer(made: Made, ticket: number, results: { visitKey: string; result: string; reason: string; extras?: unknown[] }[], over: Record<string, unknown> = {}) {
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
    expect(await phoneSays(made, { k: 'list', day: DAY, auto: true })).toMatchObject({ ok: true, cmd: { k: 'list', day: DAY, auto: true } })
    expect(await phoneSays(made, { k: 'stop' })).toMatchObject({ ok: true, cmd: { k: 'stop' } })
    const input = await phoneSays(made, approve([{ id: 'a'.repeat(64), c: 'b'.repeat(64) }]))
    expect(input).toEqual({ type: 'phoneOpen', ask: made.asks, ok: true, cmd: { k: 'input', day: DAY, count: 1 } })
  })

  it('AC-19403.3 AC-19405.2 ERP 마감 글(상태 · 숫자 · 채우기 승인 · 멈추기)은 청구 자료를 불러오지 않았어도 그대로 화면에 넘긴다', async () => {
    const made = blank()
    const fill = { k: 'erpFill', h: 'a'.repeat(64), at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: 'A'.repeat(86) + '==' } as const
    for (const msg of [{ k: 'erp' }, { k: 'erpNums', from: '2026-12-18', to: '2026-12-22' }, fill, { k: 'erpStop', id: 'job-1' }] as PhoneAsk[])
      expect(await phoneSays(made, msg)).toEqual({ type: 'phoneOpen', ask: made.asks, ok: true, cmd: msg })
    expect(await phoneSays(made, { k: 'erpNums', from: '2026-12-22', to: '2026-12-18' })).toMatchObject({ ok: false, code: 'E-PHONE-BAD' })
  })

  it('AC-20007.2 의사랑 병원 글(받아 둔 숫자 치우기)이 비트 PC에 오면 답 없이 멈추지 않고 모르는 글로 버린다', async () => {
    expect(await phoneSays(blank(), { k: 'erpDrop', id: 'c'.repeat(32) })).toMatchObject({ ok: false, code: 'E-PHONE-BAD' })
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
  it('AC-19107.1 · AC-19107.6 그날 넣을 줄을 잠가 주고, c는 [비트에 입력]이 보낼 줄의 해시이며 차트번호가 없다. 이름 전체 · 상병 · 처방내역(처방코드까지, AC-19121.8)이 PC 줄과 같다(AC-19107.2)', async () => {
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
      expect(item.name).toBe(row.name)
      expect(item.rx).toEqual(row.rxRows.map((rx) => ({ code: rx.code, ...(rx.kind === 'proc' ? { proc: true } : {}), name: rx.short || rx.name, qty: rx.qty, benefit: rx.benefit })))
      expect(item.rx.length).toBeGreaterThan(0)
      expect(item.dx).toEqual((row.dxLines ?? []).map(({ c, n, m }) => ({ c, n, m })))
      expect('old' in item).toBe(false)
      expect(JSON.stringify(item)).not.toContain(row.chart)
      expect(item.date).toBe(DAY)
      expect(i).toBeLessThan(3)
    }
  })

  it('AC-19107.7 비트에 다른 메모가 있는 사람은 그 글(old)과 함께 오고, 그 글이 c에 든다. PC에서 [바꾸지 않기]를 누른 사람은 오지 않고 확인 필요로 센다', async () => {
    const { keys } = await readyWith(3)
    const bit = { [keys[0]]: '직원이 넣은 다른 메모', [keys[1]]: '바꾸지 않을 메모' }
    const { made } = await readyWith(3, { bit })
    const before = await listOf(made)
    await tell(made, { type: 'memoApprove', visitKey: keys[1], approved: false })
    const list = await listOf(made)
    const row = (await viewOf(made)).targets.batch.find((r) => r.key === keys[0])!
    const item = list.items.find((it) => it.id === createHash('sha256').update(keys[0]).digest('hex'))!
    expect(item.old).toEqual({ how: 'replace', text: '직원이 넣은 다른 메모' })
    expect(item.c).toBe(await contentHash({ only: false, memo: row.text, notes: [], dx: [], replaces: '직원이 넣은 다른 메모' }))
    expect(list.items).toHaveLength(2)
    expect(list.items.map((it) => it.id)).not.toContain(createHash('sha256').update(keys[1]).digest('hex'))
    expect(list.counts.check).toBe(before.counts.check + 1)
  })

  it('AC-20502.2 다른 컴퓨터가 학습이 쓰인 메모를 넣어 비트에 있으면 그 사람은 목록에 없다', async () => {
    const key = 'm41'
    const rule = { id: 'l0000a001', name: 'LA358 · 허리', kind: 'replace', from: '{좌우} MBB {레벨}', to: '{좌우} MBB {레벨} 시행 (C-arm guide 하에)', after: '', when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }, on: true, left: 3, made: '2026-11-01' }
    const settings: CheckSettings = { ...SETTINGS, phrases: { ...ourClinicPhrases(), learned: [rule] } }
    const id = createHash('sha256').update(key).digest('hex')
    const all = (await viewOf(await ready({ settings }))).targets.batch
    const text = all.find((row) => row.key === key)!.text
    expect(text).toContain('시행 (C-arm guide 하에)')
    // 두 사람과 이 사람만 남긴다
    const keep = new Set([key, ...all.map((row) => row.key).filter((other) => other !== key).slice(0, 2)])
    const store = { done: Object.fromEntries(all.filter((row) => !keep.has(row.key)).map((row) => [row.key, true as const])) }
    expect((await listOf(await ready({ settings, store }))).items.map((item) => item.id)).toContain(id)
    const month = (data: MonthData) => {
      for (const row of data.history) if (row.v === key) row.m = text
    }
    const list = await listOf(await ready({ settings, store, month, bit: { [key]: text } }))
    expect(list.items).toHaveLength(2)
    expect(list.items.map((item) => item.id)).not.toContain(id)
  })

  it('AC-19107.7 PC에서 [뒤에 붙이기]를 고른 사람은 old가 append다', async () => {
    const { keys } = await readyWith(2)
    const { made } = await readyWith(2, { bit: { [keys[0]]: '앞에 있던 메모' } })
    await tell(made, { type: 'memoApprove', visitKey: keys[0], approved: 'append' })
    const item = (await listOf(made)).items.find((it) => it.old)!
    expect(item.old).toEqual({ how: 'append', text: '앞에 있던 메모' })
  })

  it('AC-19107.1 폰이 부른 다시 읽기(keepChoices)는 PC에서 고른 [바꾸지 않기] · [뒤에 붙이기]를 저장되지 않았어도 지우지 않는다. PC [자료 불러오기]에서는 저장된 작업에 있는 것만 남는다(account-share AC-20904.1)', async () => {
    const { keys } = await readyWith(3)
    const bit = { [keys[0]]: '바꾸지 않을 메모', [keys[1]]: '앞에 있던 메모' }
    const view = await viewOf(await ready())
    const options: Options = { bit, store: { done: Object.fromEntries(view.targets.batch.map((r) => r.key).slice(3).map((key) => [key, true as const])) } }
    const made = await ready(options)
    await tell(made, { type: 'memoApprove', visitKey: keys[0], approved: false })
    await tell(made, { type: 'memoApprove', visitKey: keys[1], approved: 'append' })
    await loadInto(made, 2, options, { keepChoices: true })
    const kept = await listOf(made)
    expect(kept.items).toHaveLength(2)
    expect(kept.items.find((it) => it.old)?.old?.how).toBe('append')
    await loadInto(made, 3, options)
    const again = await listOf(made)
    expect(again.items.filter((it) => it.old).map((it) => it.old!.how)).toEqual(['replace', 'replace'])
  })

  it('AC-19107.1 폰이 다시 읽어도 앞 입력의 [이어서 하기] · [다시 하기]가 남는다. PC [자료 불러오기]는 지금처럼 지운다', async () => {
    const { made, keys } = await readyWith(3)
    const view = await viewOf(await ready())
    const options: Options = { store: { done: Object.fromEntries(view.targets.batch.map((r) => r.key).slice(3).map((key) => [key, true as const])) } }
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const [first] = inputs(made)
    await answer(made, first.ticket, [{ visitKey: keys[0], result: '완료', reason: '' }, { visitKey: keys[1], result: '건너뜀', reason: '내원일 없음' }], { status: 'stopped', code: 'E-INPUT-STOPPED' })
    const press = async (what: 'resume' | 'retry') => {
      const before = inputs(made).length
      const run = ++made.runs
      await tell(made, { type: 'buildInputBatch', run, what, selection: SELECT })
      const next = inputs(made)[before]
      if (next) await answer(made, next.ticket, [], { status: 'stopped', code: 'E-INPUT-STOPPED' })
      return next?.payload.items.map((item) => item.visitKey) ?? null
    }
    await loadInto(made, 2, options, { keepChoices: true })
    expect(await press('resume')).toEqual([keys[2]])
    await loadInto(made, 3, options)
    expect(await press('resume')).toBeNull()
    expect(await press('retry')).toBeNull()
  })

  it('AC-19107.2 보낼 글 어디든 전화 모양이나 그 사람 차트번호가 있으면 보내지 않는다. 이름이 든 글은 막지 않는다', () => {
    const source = (over: Partial<PhoneSource> = {}): PhoneSource => ({ visitKey: 'v1', name: '이상', date: DAY, rx: [], dx: [], send: { only: false, memo: '이상 없음', notes: [], dx: [] }, warns: [], today: false, manual: false, chart: [{ kind: 'subj', text: '이상 소견' }], ...over })
    const rx = (name: string, short = '') => ({ kind: 'other' as const, code: 'A', name, short, qty: 1, benefit: true })
    expect(privateSource(source(), '900001')).toBe(false)
    expect(privateSource(source({ rx: [rx('도수치료 30분')], dx: [{ c: 'M5456', n: '요통', m: true }] }), '30')).toBe(false)
    const phone = '010-1234-5678'
    for (const over of [
      { rx: [rx('예약 ' + phone)] }, { rx: [rx('치료', phone)] }, { dx: [{ c: 'M5456', n: phone, m: true as const }] },
      { chart: [{ kind: null, text: phone }] }, { warns: [phone] },
      { send: { only: false, memo: '메모', notes: [], dx: [], replaces: phone } }, { send: { only: false, memo: '메모', notes: [], dx: [], appends: phone } },
    ]) expect(privateSource(source(over), '900001'), JSON.stringify(over)).toBe(true)
    const old = (text: string) => source({ send: { only: false, memo: '메모', notes: [], dx: [], replaces: text } })
    // 짧은 차트번호(4 · 5자)는 숫자가 따로 떨어져 있을 때만
    for (const [text, chart, hit] of [['차트 12345 참고', '12345', true], ['차트 012345', '12345', true], ['112345 단위', '12345', false], ['차트900001번', '900001', true], ['차트 1234', '001234', true]] as const) expect(privateSource(old(text), chart), text).toBe(hit)
  })

  it('AC-19121.8 처방코드에 전화 모양이나 그 사람 차트번호가 있으면 코드만 빼고, 다른 코드는 그대로 둔다', () => {
    const rx = (code: string) => ({ kind: 'drug' as const, code, name: '가상 약', short: '', qty: 1, benefit: true })
    const codes = (list: string[], chart: string) => safeCodes(list.map(rx), chart).map((row) => row.code)
    expect(codes(['LA358', '900001', '01012345678', '642100570', '053200890'], '900001')).toEqual(['LA358', '', '', '642100570', '053200890'])
    expect(codes(['053200890', '642100570'], '053200890')).toEqual(['', '642100570'])
    expect(safeCodes([rx('900001')], '900001')).toEqual([{ ...rx('900001'), code: '' }])
  })

  it('AC-19121.8 차트번호가 처방코드 칸에 든 줄은 목록에 코드 없이 간다', async () => {
    const { made } = await readyWith(3, { month: (data) => { const row = data.s47.find((r) => r['차트번호'] === '900001' && r['처방일자'] === '20261012')!; data.s47.push({ ...row, 처방코드: '900001', 처방명칭: '가상 처방', 급여구분: '비급여' }) } })
    const list = await listOf(made)
    expect(list.items).toHaveLength(3)
    expect(list.items[0].rx.filter((line) => !line.code).map((line) => line.name)).toEqual(['가상 처방'])
    expect(JSON.stringify(list)).not.toContain('900001')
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
    const ok = await phoneEdit(made, { k: 'edit', day: DAY, id, memo: '폰에서 고친 글', ...(notes[0] ? { notes: [{ code: notes[0].code, text: '폰 특정내역' }] } : {}), ...(pick ? { picks: [{ code: pick.code, on: !pick.on }] } : {}) })
    expect(ok).toMatchObject({ ok: true, cmd: { k: 'edit', day: DAY, ok: true } })
    const row = (await viewOf(made)).targets.batch.find((r) => r.key === key)!
    expect(row.text).toBe('폰에서 고친 글')
    if (notes[0]) expect(row.extra?.notes.find((n) => n.code === notes[0].code)?.text).toBe('폰 특정내역')
    if (pick) expect(row.extra?.picks.find((p) => p.code === pick.code)?.on).toBe(!pick.on)
    const after = await listOf(made)
    expect(after.items.find((item) => item.id === id)!.c).not.toBe(target.c)
    expect(after.items.find((item) => item.id === id)!.memo).toBe('폰에서 고친 글')
  })

  it('AC-19108.2 목록에 없는 사람이면 고치지 않고 E-PHONE-GONE으로 답한다', async () => {
    const made = await ready()
    await listOf(made)
    expect(await phoneSays(made, { k: 'edit', day: DAY, id: 'c'.repeat(64), memo: 'x' })).toEqual({ type: 'phoneOpen', ask: made.asks, ok: true, cmd: { k: 'edit', day: DAY, ok: false, code: 'E-PHONE-GONE' } })
  })

  it('AC-19108.2 저장했다는 답이 온 뒤에만 성공으로 답한다', async () => {
    const { made, keys } = await readyWith(2)
    await listOf(made)
    const ask = await phoneSend(made, { k: 'edit', day: DAY, id: await itemId(keys[0]), memo: '폰에서 고친 글' })
    expect(openAnswer(made, ask)).toEqual([])
    expect(made.sent.some((m) => m.cmd === 'store.save')).toBe(true)
    await ackSaves(made)
    expect(openAnswer(made, ask)).toEqual([{ type: 'phoneOpen', ask, ok: true, cmd: { k: 'edit', day: DAY, ok: true } }])
  })

  it('AC-19108.2 저장이 실패하면 그 번호로 ok:false다', async () => {
    const { made, keys } = await readyWith(2)
    await listOf(made)
    const answer = await phoneEdit(made, { k: 'edit', day: DAY, id: await itemId(keys[0]), memo: '폰에서 고친 글' }, { ok: false, code: 'E-STORE-FAILED' })
    expect(answer).toMatchObject({ ok: true, cmd: { k: 'edit', day: DAY, ok: false, code: 'E-STORE-FAILED' } })
  })

  it('AC-19705.5 다른 쪽이 작업 파일을 쥐어 저장하지 못하면 원래 번호 E-BRIDGE-BUSY다: 고친 글이 PC에 남아, 아무것도 저장하지 않은 E-PHONE-BUSY와 가른다', async () => {
    const { made, keys } = await readyWith(2)
    await listOf(made)
    const answer = await phoneEdit(made, { k: 'edit', day: DAY, id: await itemId(keys[0]), memo: '폰에서 고친 글' }, { ok: false, code: 'E-BRIDGE-BUSY' })
    expect(answer).toMatchObject({ ok: true, cmd: { k: 'edit', day: DAY, ok: false, code: 'E-BRIDGE-BUSY' } })
    expect((await viewOf(made)).targets.batch.find((row) => row.key === keys[0])?.text).toBe('폰에서 고친 글')
  })

  it('AC-19705.6 진료 번호가 너무 길어 새 도우미에 저장할 수 없는 사람은 고치지 않고 E-STORE-FAILED', async () => {
    const long = 'm'.repeat(65)
    const first = (await readyWith(1)).keys[0]
    const month = (data: MonthData) => { for (const row of [...data.s83, ...data.s83d, ...data.s47]) if (row['내원번호'] === first) row['내원번호'] = long }
    const made = await ready({ month })
    await tell(made, { type: 'storeVisits', on: true })
    const list = await listOf(made)
    const id = await itemId(long)
    const memo = list.items.find((item) => item.id === id)!.memo
    expect(await phoneSays(made, { k: 'edit', day: DAY, id, memo: '폰에서 고친 글' })).toMatchObject({ cmd: { k: 'edit', ok: false, code: 'E-STORE-FAILED' } })
    expect((await viewOf(made)).targets.batch.find((row) => row.key === long)?.text).toBe(memo)
    expect(made.sent.some((m) => m.cmd === 'store.save')).toBe(false)
  })

  it('AC-19108.2 고친 것이 없으면(글이 그대로) 저장 없이 바로 성공이다', async () => {
    const { made, keys } = await readyWith(2)
    const list = await listOf(made)
    const id = await itemId(keys[0])
    const answer = await phoneSays(made, { k: 'edit', day: DAY, id, memo: list.items.find((item) => item.id === id)!.memo })
    expect(answer).toMatchObject({ ok: true, cmd: { k: 'edit', day: DAY, ok: true } })
    expect(made.sent.some((m) => m.cmd === 'store.save')).toBe(false)
  })

  it('AC-19108.2 저장이 막혔으면 고치지 않고 E-STORE-FAILED', async () => {
    const { made, keys } = await readyWith(2)
    const list = await listOf(made)
    const id = await itemId(keys[0])
    await tell(made, { type: 'storeBlock' })
    const answer = await phoneSays(made, { k: 'edit', day: DAY, id, memo: '폰에서 고친 글' })
    expect(answer).toMatchObject({ ok: true, cmd: { k: 'edit', day: DAY, ok: false, code: 'E-STORE-FAILED' } })
    expect((await viewOf(made)).targets.batch.find((row) => row.key === keys[0])?.text).toBe(list.items.find((item) => item.id === id)!.memo)
  })

  it('AC-19108.2 · AC-19117.6 저장 답을 기다리는 사이 PC가 새로 불러오면 E-STORE-FAILED다(고친 글이 PC에 남아, 아무것도 저장하지 않은 E-PHONE-BUSY와 가른다)', async () => {
    const { made, keys } = await readyWith(2)
    await listOf(made)
    const ask = await phoneSend(made, { k: 'edit', day: DAY, id: await itemId(keys[0]), memo: '폰에서 고친 글' })
    expect(openAnswer(made, ask)).toEqual([])
    await tell(made, { type: 'loadStart', load: 2, keepEdits: true })
    expect(openAnswer(made, ask)).toEqual([{ type: 'phoneOpen', ask, ok: true, cmd: { k: 'edit', day: DAY, ok: false, code: 'E-STORE-FAILED' } }])
  })

  it('AC-19108.2 넣는 중이면 고치지 않고 E-PHONE-BUSY', async () => {
    const { made, keys } = await readyWith(7)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const id = await itemId(keys[6])
    const answer = await phoneSays(made, { k: 'edit', day: DAY, id, memo: '넣는 중에 고친 글' })
    expect(answer).toMatchObject({ ok: true, cmd: { k: 'edit', day: DAY, ok: false, code: 'E-PHONE-BUSY' } })
    expect(made.sent.some((m) => m.cmd === 'store.save')).toBe(false)
  })
})

describe('AC-19120.5 넣기를 준비하는 동안', { timeout: 60_000 }, () => {
  it('AC-19120.5 묶음을 셈하는 사이 다른 기기가 고치면 E-PHONE-BUSY이고, 끝나면 다시 고칠 수 있다', async () => {
    const { made, keys } = await readyWith(2)
    const list = await listOf(made)
    const id = await itemId(keys[0])
    const edit = await seal(phoneKey, LINK, 'phone', { k: 'edit', day: DAY, id, memo: '다른 기기가 고친 글' })
    await phoneSays(made, approve(list.items))
    let go = () => {}
    const gate = new Promise<void>((resolve) => { go = resolve })
    const digest = crypto.subtle.digest.bind(crypto.subtle)
    const slow = vi.spyOn(crypto.subtle, 'digest').mockImplementationOnce(async (...args) => {
      await gate
      return digest(...args)
    })
    const pressing = pressPhone(made)
    try {
      expect(await phoneSays(made, {}, edit)).toMatchObject({ cmd: { k: 'edit', ok: false, code: 'E-PHONE-BUSY' } })
    } finally {
      go()
      await pressing
      slow.mockRestore()
    }
    expect(inputs(made)[0].payload.items.map((item) => item.visitKey)).toEqual(keys)
    expect(made.sent.some((m) => m.cmd === 'store.save')).toBe(false)
  })

  it('AC-19120.5 넣기를 시작하지 못했으면 잠금이 풀려 고칠 수 있다', async () => {
    const { made, keys } = await readyWith(2)
    await listOf(made)
    await pressPhone(made) // 승인이 없다
    expect(made.posts.find((m) => m.type === 'inputStart')).toMatchObject({ ok: false, code: 'E-PHONE-SIGN' })
    expect(await phoneEdit(made, { k: 'edit', day: DAY, id: await itemId(keys[0]), memo: '고친 글' })).toMatchObject({ cmd: { k: 'edit', ok: true } })
  })
})

describe('AC-19107 폰 목록 거르기', { timeout: 120_000 }, () => {
  it('AC-19107.2 · AC-19107.6 차트 글에 전화 모양이나 그 사람 차트번호가 있으면 그 사람은 보내지 않고 확인 필요로 센다', async () => {
    const base = await listOf((await readyWith(3)).made)
    const { made, keys } = await readyWith(3, { month: (data) => { chartLine('m01', '보호자 연락 010-1234-5678')(data); chartLine('m02', '차트 900002 다시 확인')(data) } })
    expect(keys.slice(0, 2)).toEqual(['m01', 'm02'])
    const list = await listOf(made)
    expect(list.items.map((item) => item.id)).toEqual([await itemId(keys[2])])
    expect(list.counts).toEqual({ go: 1, check: base.counts.check + 2, done: base.counts.done })
    expect(JSON.stringify(list)).not.toContain('010-1234-5678')
    expect(JSON.stringify(list)).not.toContain('900002')
  })

  it('AC-19107.2 메모가 폰 글 한도(4000자)를 넘는 사람만 빼고 그날 목록을 보낸다', async () => {
    const { made, keys } = await readyWith(2)
    const base = await listOf(made)
    await tell(made, { type: 'editMemo', visitKey: keys[0], text: '가'.repeat(4001) })
    const list = await listOf(made)
    expect(list.items.map((item) => item.id)).toEqual([await itemId(keys[1])])
    expect(list.counts.check).toBe(base.counts.check + 1)
  })

  it('AC-19107.4 특정내역 · 상병만 넣는 사람은 메모가 이미 들어간 사람뿐이고, 메모가 없거나 다른 까닭으로 빠진 사람은 확인 필요로 센다', async () => {
    const { made } = await readyWith(2, { extras: true })
    const base = await listOf(made)
    for (const key of ['m04', 'm36', 'k04']) await tell(made, { type: 'noteEdit', visitKey: key, code: 'la247', text: 'Rt SSNB' })
    const list = await listOf(made)
    const ids = list.items.map((item) => item.id)
    expect(ids).toContain(await itemId('m04'))
    expect(list.items.find((item) => item.id === createHash('sha256').update('m04').digest('hex'))?.only).toBe(true)
    expect(ids).not.toContain(await itemId('m36'))
    expect(ids).not.toContain(await itemId('k04'))
    expect(list.counts).toEqual({ go: base.counts.go + 1, check: base.counts.check + 1, done: base.counts.done - 1 })
  })

  it('AC-19107.1 넣을 메모가 500명을 넘는 날은 빈 목록 대신 E-PHONE-TOO-BIG', async () => {
    const clone = (data: MonthData) => {
      const s83 = data.s83.filter((r) => r['내원번호'] === 'm01')
      const s47 = data.s47.filter((r) => r['차트번호'] === '900001' && r['처방일자'] === '20261012')
      for (let i = 1; i <= 501; i++) {
        const chart = String(800000 + i)
        for (const r of s83) data.s83.push({ ...r, 내원번호: `z${i}`, 차트번호: chart, 환자명: `복제환자${i}` })
        for (const r of s47) data.s47.push({ ...r, 차트번호: chart })
      }
    }
    const made = await ready({ month: clone })
    expect(await pcSays(made, { k: 'list', day: DAY })).toEqual({ code: 'E-PHONE-TOO-BIG' })
    await phoneSays(made, approve([{ id: 'a'.repeat(64), c: 'b'.repeat(64) }]))
    await pressPhone(made)
    expect(made.posts.find((m) => m.type === 'inputStart')).toMatchObject({ ok: false, code: 'E-PHONE-TOO-BIG' })
  })
})

describe('AC-19109 폰에서 넣기', { timeout: 60_000 }, () => {
  it('AC-19109.3 · AC-19109.4 승인한 사람만 remote를 실어 5명씩 보낸다. 비트에 메모가 없으면 replaces · appends도 없다', async () => {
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

  it('AC-19109.3 비트에 다른 메모가 있는 사람은 PC [비트에 입력]처럼 그 글을 replaces로 싣는다. 본 뒤 비트 글이 바뀌었으면 보내지 않는다', async () => {
    const { keys } = await readyWith(2)
    const { made } = await readyWith(2, { bit: { [keys[0]]: '직원이 넣은 다른 메모' } })
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const sent = inputs(made)[0].payload.items
    expect(sent.find((item) => item.visitKey === keys[0])?.replaces).toBe('직원이 넣은 다른 메모')
    expect(sent.find((item) => item.visitKey === keys[1])?.replaces).toBeUndefined()

    const { made: other } = await readyWith(2, { bit: { [keys[0]]: '그새 바뀐 메모' } })
    await listOf(other)
    await phoneSays(other, approve(list.items))
    await pressPhone(other)
    expect(inputs(other)[0].payload.items.map((item) => item.visitKey)).toEqual([keys[1]])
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

  it('AC-19109.6 끝나면 폰에 이름 · 날짜 · 까닭으로 알린다', async () => {
    const { made } = await readyWith(2)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const [first] = inputs(made)
    // 도우미가 주는 까닭 '이미 있음'(InputRunner.AlreadyOther)은 시안 ⑦ 글로 바꿔 보낸다
    await answer(made, first.ticket, [{ visitKey: first.payload.items[0].visitKey, result: '완료', reason: '' }, { visitKey: first.payload.items[1].visitKey, result: '건너뜀', reason: '이미 있음' }])
    const done = await pcSays(made, { k: 'done' })
    expect(done).toEqual({ k: 'done', entered: 1, stopped: false, code: null, left: 0, lines: [{ id: await itemId(first.payload.items[1].visitKey), name: list.items.find((i) => i.id === createHash('sha256').update(first.payload.items[1].visitKey).digest('hex'))!.name, date: DAY, reason: '비트에 다른 메모가 있어 건너뜀' }] })
    expect(JSON.stringify(done)).toContain(first.payload.items[1].name)
    expect(JSON.stringify(done)).not.toContain(first.payload.items[1].chart)
  })

  it('AC-19109.6 메모는 넣었어도 특정내역 · 상병을 넣지 못한 사람은 PC 결과와 같은 말로 확인할 줄에 든다', async () => {
    const { made } = await readyWith(2)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const [first] = inputs(made)
    const [a, b] = first.payload.items
    await answer(made, first.ticket, [{ visitKey: a.visitKey, result: '완료', reason: '', extras: [{ kind: 'dx', code: 'M5456', state: 'skip', reason: '보호환자' }, { kind: 'note', code: 'LA247', state: 'check' }] }, { visitKey: b.visitKey, result: '완료', reason: '' }])
    const done = await pcSays(made, { k: 'done' })
    expect(done).toMatchObject({ k: 'done', entered: 2, stopped: false, code: null, left: 0, lines: [{ id: await itemId(a.visitKey), date: DAY, reason: '상병 M5456 넣지 않음: 보호환자 · 특정내역 LA247 확인 필요' }] })
  })

  it('AC-19109.7 도우미가 폰 묶음을 PC 확인이 필요해 멈추면(E-PHONE-NEED-PC) 그 번호와 남은 수를 폰에 알린다', async () => {
    const { made } = await readyWith(2)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const [first] = inputs(made)
    await answer(made, first.ticket, [], { status: 'stopped', code: 'E-PHONE-NEED-PC', reason: null })
    expect(lastDone(made)).toMatchObject({ status: 'stopped', code: 'E-PHONE-NEED-PC', entered: 0, left: 2 })
    expect(await pcSays(made, { k: 'done' })).toEqual({ k: 'done', entered: 0, lines: [], stopped: true, code: 'E-PHONE-NEED-PC', left: 2 })
  })

  it('AC-19109.7 도우미가 묶음 가운데서 멈춰 미처리로 돌려준 사람은 폰 줄에 한 번만 나오고 left에 다시 세지 않는다(확인 필요 = 줄 + left)', async () => {
    const { made } = await readyWith(7)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const [first] = inputs(made)
    const [a, b, ...rest] = first.payload.items
    expect(rest).toHaveLength(3)
    const lines = [
      { visitKey: a.visitKey, result: '완료', reason: '' },
      { visitKey: b.visitKey, result: '완료', reason: '' },
      ...rest.map((item) => ({ visitKey: item.visitKey, result: '확인 필요', reason: '미처리 · 멈춤' })),
    ]
    await answer(made, first.ticket, lines, { status: 'stopped', code: 'E-INPUT-STOPPED', reason: null })
    expect(lastDone(made)).toMatchObject({ status: 'stopped', entered: 2, left: 5 })
    const done = await pcSays(made, { k: 'done' })
    expect(done).toMatchObject({ k: 'done', entered: 2, stopped: true, code: 'E-INPUT-STOPPED' })
    if (!done || !('k' in done) || done.k !== 'done') throw new Error('끝 글 없음')
    expect(done.lines).toHaveLength(3)
    expect(done.left).toBe(2)
    expect(done.lines.length + done.left).toBe(5)
  })

  it('AC-19109.4 입력 기록 저장 실패(finished + E-STORE-FAILED)면 다음 묶음을 보내지 않고 그 번호를 지킨다', async () => {
    const { made } = await readyWith(7)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await pressPhone(made)
    const [first] = inputs(made)
    await answer(made, first.ticket, doneOf(first.payload.items), { code: 'E-STORE-FAILED' })
    expect(inputs(made)).toHaveLength(1)
    expect(lastDone(made)).toMatchObject({ status: 'stopped', code: 'E-STORE-FAILED', entered: 5, left: 2 })
    expect(await pcSays(made, { k: 'done' })).toMatchObject({ k: 'done', entered: 5, stopped: true, code: 'E-STORE-FAILED', left: 2 })
  })

  it('AC-19109.3 첫 묶음을 넣는 동안 PC에서 고친 사람은 다음 묶음에서 빼고 까닭을 남긴다', async () => {
    const { made, keys } = await readyWith(7)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    const run = await pressPhone(made)
    const [first] = inputs(made)
    const rest = keys.filter((key) => !first.payload.items.some((item) => item.visitKey === key))
    expect(rest).toHaveLength(2)
    await tell(made, { type: 'editMemo', visitKey: rest[0], text: '넣는 동안 PC에서 고친 글' })
    await answer(made, first.ticket, doneOf(first.payload.items))
    const second = inputs(made)[1]
    expect(second.payload.items.map((item) => item.visitKey)).toEqual([rest[1]])
    expect(second.payload.remote).toMatchObject({ from: 5, of: 6 })
    // 뺀 사람은 도우미가 셀 전체 수에서도 빠진다: 마지막 묶음은 from + 사람 수 = of라 도우미가 그 승인을 닫는다(AC-19111.3 · AC-19110.2)
    expect((second.payload.remote?.from ?? -1) + second.payload.items.length).toBe(second.payload.remote?.of)
    expect(made.posts.filter((m) => m.type === 'inputPart').at(-1)).toEqual({ type: 'inputPart', run, from: 5, total: 6 })
    await answer(made, second.ticket, doneOf(second.payload.items))
    const result = lastDone(made)
    expect(result).toMatchObject({ status: 'finished', entered: 6, left: 0 })
    expect(result.skipped.find((line) => line.key === rest[0])?.reason).toBe('폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요')
    const done = await pcSays(made, { k: 'done' })
    expect(done).toMatchObject({ k: 'done', entered: 6, stopped: false, code: null, left: 0, lines: [{ id: await itemId(rest[0]), reason: '폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요' }] })
  })

  it('AC-19109.3 승인한 사람이 다시 만든 묶음에 없으면(메모를 지움) 보내지 않고 바뀐 사람으로 남긴다', async () => {
    const { made, keys } = await readyWith(3)
    const list = await listOf(made)
    await phoneSays(made, approve(list.items))
    await tell(made, { type: 'editMemo', visitKey: keys[1], text: '' })
    await pressPhone(made)
    const [first] = inputs(made)
    expect(first.payload.items.map((item) => item.visitKey)).toEqual([keys[0], keys[2]])
    await answer(made, first.ticket, doneOf(first.payload.items))
    expect(lastDone(made).skipped.find((line) => line.key === keys[1])?.reason).toBe('폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요')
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
    expect(await pcSays(made, { k: 'done' })).toMatchObject({ k: 'done', entered: 5, stopped: true, code: 'E-PHONE-STOPPED', left: 2 })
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

describe('AC-19705.5 비트를 다른 쪽이 쓰는 중에 온 폰 [넣기]', { timeout: 60_000 }, () => {
  it('AC-19705.5 첫 묶음이 한 명도 시작하지 못했으면 E-PHONE-BUSY다(자동 승인이 켜진 채 다음 확인에 다시 보낸다)', async () => {
    const { made } = await readyWith(7)
    await phoneSays(made, approve((await listOf(made)).items))
    const run = await pressPhone(made)
    await made.jobs.fromPort({ type: 'sent', ticket: inputs(made)[0].ticket, ok: false, code: 'E-BRIDGE-BUSY' })
    expect(made.posts.filter((m) => m.type === 'inputDone')).toEqual([{ type: 'inputDone', run, ok: false, code: 'E-PHONE-BUSY' }])
    expect(inputs(made)).toHaveLength(1)
  })

  it('AC-19705.5 둘째 묶음부터의 바쁨은 지금처럼 멈춘 것으로 합친다', async () => {
    const { made } = await readyWith(7)
    await phoneSays(made, approve((await listOf(made)).items))
    await pressPhone(made)
    await answer(made, inputs(made)[0].ticket, doneOf(inputs(made)[0].payload.items))
    await made.jobs.fromPort({ type: 'sent', ticket: inputs(made)[1].ticket, ok: false, code: 'E-BRIDGE-BUSY' })
    expect(lastDone(made)).toMatchObject({ status: 'stopped', code: 'E-BRIDGE-BUSY', entered: 5, left: 2 })
  })
})

describe('AC-19705.2 늘 연결의 폰 넣기: 묶음마다 보내기 직전에 저장된 작업을 다시 읽는다', { timeout: 60_000 }, () => {
  const asks = (made: Made) => made.posts.filter((m) => m.type === 'phoneRefresh')
  /** 7명을 승인해 첫 묶음 5명을 넣은 뒤, 다시 읽어 달라고 한 데까지 */
  async function between() {
    const { made, keys } = await readyWith(7)
    await tell(made, { type: 'storeVisits', on: true })
    await phoneSays(made, approve((await listOf(made)).items))
    const run = ++made.runs
    await tell(made, { type: 'buildInputBatch', run, what: 'selection', selection: SELECT, phone: LINK, reread: true })
    const [first] = inputs(made)
    const sent = first.payload.items.map((item) => item.visitKey)
    const rest = keys.filter((key) => !sent.includes(key))
    // 앞 묶음이 도는 동안 온 답은 세지 않는다
    await tell(made, { type: 'phoneRefreshed', run, ok: true })
    expect(inputs(made)).toHaveLength(1)
    await answer(made, first.ticket, doneOf(first.payload.items))
    return { made, run, sent, rest }
  }
  /** 화면이 도우미 파일을 다시 읽어 넘긴다. 앞 묶음 사람은 도우미가 이미 기록에 적었다 */
  async function reread(made: Made, sent: string[], work: Partial<StoreMonthJson> = {}) {
    const done = Object.fromEntries((await viewOf(made)).targets.left.find((group) => group.reason === 'done')!.rows.map((row) => [row.key, true as const]))
    const id = `again${++made.ids}`
    await stream(made.jobs, id, storeJson({ done, journal: Object.fromEntries(sent.map((key) => [key, 'done'])), ...work }))
    await tell(made, { type: 'loadPart', part: 'store', id, load: 1 })
    expect(made.posts.at(-1)).toMatchObject({ type: 'loadPart', part: 'store', id, ok: true })
  }

  it('AC-19705.2 둘째 묶음은 다시 읽은 뒤에 보내고, 그새 청구 탭에서 고친 사람은 빼고 까닭을 남긴다', async () => {
    const { made, run, sent, rest } = await between()
    expect(asks(made)).toEqual([{ type: 'phoneRefresh', run }])
    expect(inputs(made)).toHaveLength(1)
    await reread(made, sent, { drafts: { [rest[0]]: '청구 탭에서 고친 글' } })
    await tell(made, { type: 'phoneRefreshed', run, ok: true })
    const second = inputs(made)[1]
    expect(second.payload.items.map((item) => item.visitKey)).toEqual([rest[1]])
    expect(second.payload.remote).toMatchObject({ from: 5, of: 6 })
    await answer(made, second.ticket, doneOf(second.payload.items))
    // 끝 결과를 적기 직전에도 다시 읽는다
    expect(asks(made)).toHaveLength(2)
    expect(made.posts.some((m) => m.type === 'inputDone')).toBe(false)
    await tell(made, { type: 'phoneRefreshed', run, ok: true })
    const result = lastDone(made)
    expect(result).toMatchObject({ status: 'finished', entered: 6, left: 0 })
    expect(result.skipped.find((line) => line.key === rest[0])?.reason).toBe('폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요')
    expect(result.done.map((line) => line.key).sort()).toEqual([...sent, rest[1]].sort())
  })

  it('AC-19705.2 다시 읽지 못하면 그 묶음을 보내지 않고 앞 묶음까지로 멈춘다', async () => {
    const { made, run } = await between()
    await tell(made, { type: 'phoneRefreshed', run, ok: false })
    expect(inputs(made)).toHaveLength(1)
    expect(lastDone(made)).toMatchObject({ status: 'stopped', code: 'E-CLAIM-PARTIAL', entered: 5, left: 2 })
    expect(await pcSays(made, { k: 'done' })).toMatchObject({ k: 'done', entered: 5, stopped: true, code: 'E-CLAIM-PARTIAL', left: 2 })
  })

  it.each([true, false])('AC-19705.2 · AC-19111.1 다시 읽는 사이 [멈추기]가 오면 멈춘 것이다(읽기 %s)', async (ok) => {
    const { made, run } = await between()
    await tell(made, { type: 'phoneStop' })
    await tell(made, { type: 'phoneRefreshed', run, ok })
    expect(inputs(made)).toHaveLength(1)
    expect(lastDone(made)).toMatchObject({ status: 'stopped', code: 'E-PHONE-STOPPED', entered: 5, left: 2 })
  })

  it('AC-19705.2 · AC-19705.6 다시 읽는 사이 통로가 바뀌면 더 보내지 않고 앞 묶음까지로 끝낸다. 넣은 표시는 새 도우미임을 다시 들은 뒤에 그 진료만 저장한다', async () => {
    const { made, run, sent } = await between()
    made.jobs.portChanged()
    await tell(made, { type: 'phoneRefreshed', run, ok: true })
    expect(inputs(made)).toHaveLength(1)
    expect(lastDone(made)).toMatchObject({ status: 'stopped', code: 'E-CLAIM-PARTIAL', entered: 5, left: 2 })
    expect(made.sent.some((m) => m.cmd === 'store.save')).toBe(false)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await tell(made, { type: 'storeVisits', on: true })
      await vi.advanceTimersByTimeAsync(3000)
    } finally {
      vi.useRealTimers()
    }
    const saves = made.sent.filter((m) => m.cmd === 'store.save').map((m) => JSON.parse(m.payload) as { visits?: string[] })
    expect(saves.map((save) => save.visits?.toSorted())).toEqual([sent.toSorted()])
    // 다음 넣기를 막지 않는다
    await phoneSays(made, approve((await listOf(made)).items))
    await pressPhone(made)
    expect(inputs(made)).toHaveLength(2)
  })

  it('AC-19705.2 · AC-9407.1 다시 읽어 앞 묶음 사람이 완료로 바뀌어도, 그 사람들이 쓴 학습은 끝난 것으로 알린다', async () => {
    const learned = { id: 'l0000a001', name: 'LA358 · 허리', kind: 'replace', from: '{좌우} MBB {레벨}', to: '{좌우} MBB {레벨} 시행 (가상)', after: '', when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }, on: true, left: 3, made: '2026-11-01' }
    const settings = { ...SETTINGS, phrases: { ...ourClinicPhrases(), learned: [learned] } } as CheckSettings
    const batch = (await viewOf(await ready())).targets.batch.map((row) => row.key)
    const USED = 'm41'
    const rest = batch.filter((key) => key !== USED)
    const others = [...rest.slice(0, 2), ...rest.slice(-4)]
    const done = Object.fromEntries(batch.filter((key) => key !== USED && !others.includes(key)).map((key) => [key, true as const]))
    const made = await ready({ settings, store: { done } })
    const items = (await listOf(made)).items
    await phoneSays(made, approve(items))
    const run = ++made.runs
    await tell(made, { type: 'buildInputBatch', run, what: 'selection', selection: SELECT, phone: LINK, reread: true })
    const [first] = inputs(made)
    const sent = first.payload.items.map((item) => item.visitKey)
    // 학습이 쓰인 사람은 첫 묶음에 있어야 한다(아니면 이 시험이 아무것도 보지 않는다)
    if (!sent.includes(USED)) throw new Error('학습이 쓰인 사람이 첫 묶음에 없다')
    await answer(made, first.ticket, doneOf(first.payload.items))
    await reread(made, sent)
    await tell(made, { type: 'phoneRefreshed', run, ok: true })
    const second = inputs(made)[1]
    await answer(made, second.ticket, second.payload.items.map((item) => ({ visitKey: item.visitKey, result: '건너뜀', reason: '가상 까닭' })))
    await tell(made, { type: 'phoneRefreshed', run, ok: true })
    expect(made.posts.filter((m) => m.type === 'learnUsed')).toEqual([{ type: 'learnUsed', ids: [learned.id] }])
  })

  describe('넣은 뒤 PC에서 고친 사람', () => {
    const EDITED = '청구 탭에서 고친 글'
    const saved = (made: Made) => made.sent.filter((m) => m.cmd === 'store.save').map((m) => JSON.parse(m.payload) as StoreMonthJson).at(-1)!
    const idOf = (key: string) => createHash('sha256').update(key).digest('hex')
    /** 마지막 묶음까지 넣고 끝 결과를 적기 앞(다시 읽어 달라고 한 데)까지 */
    async function last(work: Partial<StoreMonthJson>) {
      const { made, run, sent } = await between()
      await reread(made, sent, work)
      await tell(made, { type: 'phoneRefreshed', run, ok: true })
      const second = inputs(made)[1]
      await answer(made, second.ticket, doneOf(second.payload.items))
      return { made, run, sent, first: inputs(made)[0].payload.items, second: second.payload.items }
    }

    it('AC-19705.4 묶음 사이에 앞 묶음 사람을 고쳤으면 완료로 굳히지 않는다. 고친 글이 남아 다시 넣을 사람이 된다', async () => {
      const { made, run, sent, first } = await last({})
      const work = { drafts: { [sent[0]]: EDITED } }
      await reread(made, sent, work)
      await tell(made, { type: 'phoneRefreshed', run, ok: true })
      expect(lastDone(made)).toMatchObject({ status: 'finished', entered: 7 })
      const { drafts, done } = saved(made)
      expect(drafts[sent[0]]).toBe(EDITED)
      expect(done[sent[0]]).toBe(false)
      expect(done[sent[1]]).toBe(first[1].memo)
      const { items } = await listOf(made)
      expect(items.map((item) => [item.id, item.memo, item.old])).toEqual([[idOf(sent[0]), EDITED, { how: 'replace', text: first[0].memo }]])
    })

    it('AC-19705.4 첫 묶음 뒤 다시 읽을 때 이미 고친 글이 있어도 같다', async () => {
      const probe = await between()
      const { made, run, sent } = await last({ drafts: { [probe.sent[0]]: EDITED } })
      await tell(made, { type: 'phoneRefreshed', run, ok: true })
      expect(saved(made).drafts[sent[0]]).toBe(EDITED)
      expect(saved(made).done[sent[0]]).toBe(false)
      expect(typeof saved(made).done[sent[1]]).toBe('string')
    })

    it('AC-19705.4 마지막 묶음 사람을 넣는 동안 고친 글도 덮지 않는다', async () => {
      const { made, run, sent, second } = await last({})
      await reread(made, [...sent, ...second.map((item) => item.visitKey)], { drafts: { [second[0].visitKey]: EDITED } })
      await tell(made, { type: 'phoneRefreshed', run, ok: true })
      expect(saved(made).drafts[second[0].visitKey]).toBe(EDITED)
      expect(saved(made).done[second[0].visitKey]).toBe(false)
      expect(saved(made).done[second[1].visitKey]).toBe(second[1].memo)
    })

    it('AC-19705.4 고친 글이 넣은 글과 같으면 완료다', async () => {
      const { made, run, sent, first } = await last({})
      await reread(made, sent, { drafts: { [sent[0]]: first[0].memo! } })
      await tell(made, { type: 'phoneRefreshed', run, ok: true })
      expect(saved(made).done[sent[0]]).toBe(first[0].memo)
      expect((await listOf(made)).items).toEqual([])
    })

    it.each(['읽지 못함', '통로가 바뀜'])('AC-19705.2 끝에 다시 읽지 못해도(%s) 넣은 결과는 그대로 적는다', async (why) => {
      const { made, run } = await last({})
      if (why === '통로가 바뀜') made.jobs.portChanged()
      await tell(made, { type: 'phoneRefreshed', run, ok: false })
      expect(lastDone(made)).toMatchObject({ status: 'finished', code: null, entered: 7, left: 0 })
    })

    it('AC-19705.4 청구 탭으로 이은 폰도 같다: 넣는 동안 그 화면에서 고친 앞 묶음 사람은 완료로 굳히지 않는다', async () => {
      const { made } = await readyWith(7)
      await phoneSays(made, approve((await listOf(made)).items))
      await pressPhone(made)
      const [first] = inputs(made)
      const [target] = first.payload.items
      await answer(made, first.ticket, doneOf(first.payload.items))
      await tell(made, { type: 'editMemo', visitKey: target.visitKey, text: EDITED })
      const second = inputs(made)[1]
      await answer(made, second.ticket, doneOf(second.payload.items))
      expect(saved(made).done[target.visitKey]).toBe(false)
      expect((await viewOf(made)).targets.batch.map((row) => [row.key, row.text, row.replaces])).toEqual([[target.visitKey, EDITED, target.memo]])
    })
  })

  it('AC-19705.2 청구 탭으로 이은 폰은 지금처럼 다시 읽지 않고 이어서 보낸다', async () => {
    const { made } = await readyWith(7)
    await phoneSays(made, approve((await listOf(made)).items))
    await pressPhone(made)
    await answer(made, inputs(made)[0].ticket, doneOf(inputs(made)[0].payload.items))
    expect(asks(made)).toEqual([])
    expect(inputs(made)).toHaveLength(2)
  })
})

describe('AC-19112.5 PC 상태 글', { timeout: 60_000 }, () => {
  it('AC-19112.5 상태 · 오류 글은 받은 값 그대로 잠근다', async () => {
    const made = await ready()
    expect(await pcSays(made, { k: 'state', period: { from: '2026-12-01', to: '2026-12-23' }, institution: '12345678', ready: true })).toEqual({ k: 'state', period: { from: '2026-12-01', to: '2026-12-23' }, institution: '12345678', ready: true })
    expect(await pcSays(made, { k: 'error', code: 'E-PHONE-BUSY', about: 'list' })).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'list' })
  })
  it('AC-19402.6 ERP 마감 글(상태 · 숫자 · 진행 · 끝)도 청구 자료 없이 받은 값 그대로 잠그고, 폰이 못 읽을 모양이면 잠그지 않는다', async () => {
    const made = blank()
    const run = { id: 'job-1', from: '2026-12-23', to: '2026-12-23', days: 1, i: 1, of: 1, day: '2026-12-23', step: 'fill' } as const
    const end = { id: 'job-1', at: 1766400000000, from: '2026-12-23', to: '2026-12-23', days: 1, blank: 3, report: null }
    const nums = sayOf([sampleDay('2026-12-23')])
    for (const what of [{ k: 'erpState', institution: '12345678', hospital: '가상의원', code: null, run, end: null }, nums, { k: 'erpRun', run }, { k: 'erpEnd', end }, { k: 'error', code: 'E-PHONE-ERP-CHANGED', about: 'erpFill' }] as Parameters<typeof pcSays>[1][])
      expect(await pcSays(made, what)).toEqual(what)
    expect(await pcSays(made, { ...nums, job: '{}' })).toEqual({ code: 'E-PHONE-BAD' })
  })
})

describe('REQ-19118 폰 · 태블릿 함께', { timeout: 60_000 }, () => {
  /** 함께 이은 태블릿의 짝(같은 열쇠를 써도 짝 id가 잠긴 글에 든다) */
  const TAB = '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e'
  const startOf = (made: Made, run: number) => made.posts.find((m) => m.type === 'inputStart' && m.run === run)

  it('AC-19118.4 두 기기의 승인이 겹쳐 와도 넣기는 시킨 기기의 승인만 쓴다', async () => {
    const { made } = await readyWith(2)
    const { items } = await listOf(made)
    expect(items).toHaveLength(2)
    await phoneSays(made, approve([items[0]]))
    await phoneSays(made, approve([items[1]]), undefined, TAB)
    await pressPhone(made, LINK)
    const [sent] = inputs(made)
    expect(sent.payload.remote).toMatchObject({ link: LINK, all: [`${items[0].id}:${items[0].c}`], of: 1 })
    expect(sent.payload.items).toHaveLength(1)
    await answer(made, sent.ticket, doneOf(sent.payload.items))
    // 태블릿 승인은 그대로 남아 태블릿이 시킬 때만 쓰인다
    await pressPhone(made, TAB)
    expect(inputs(made).at(-1)?.payload.remote).toMatchObject({ link: TAB, all: [`${items[1].id}:${items[1].c}`] })
  })

  it('AC-19118.4 다른 기기의 승인으로는 넣지 않는다', async () => {
    const { made } = await readyWith(1)
    await phoneSays(made, approve((await listOf(made)).items), undefined, TAB)
    const run = await pressPhone(made, LINK)
    expect(startOf(made, run)).toMatchObject({ ok: false, code: 'E-PHONE-SIGN' })
    expect(inputs(made)).toHaveLength(0)
  })

  it('AC-19118.4 다른 기기의 [멈추기]는 이 넣기를 멈추지 않고, 시킨 기기의 [멈추기]는 멈춘다', async () => {
    const { made } = await readyWith(12)
    await phoneSays(made, approve((await listOf(made)).items))
    await pressPhone(made)
    await phoneSays(made, { k: 'stop' }, undefined, TAB)
    await answer(made, inputs(made)[0].ticket, doneOf(inputs(made)[0].payload.items))
    expect(inputs(made)).toHaveLength(2)
    await phoneSays(made, { k: 'stop' })
    await answer(made, inputs(made)[1].ticket, doneOf(inputs(made)[1].payload.items))
    expect(inputs(made)).toHaveLength(2)
    expect(lastDone(made)).toMatchObject({ status: 'stopped', entered: 10, left: 2 })
  })

  it('AC-19118.5 다른 기기가 다른 날 목록을 받아 가도, 앞 기기는 자기가 받은 목록의 사람을 고칠 수 있다', async () => {
    const { made } = await readyWith(1)
    // PC가 이틀을 불러 두었다: 폰은 첫날, 태블릿은 다음 날을 본다
    await tell(made, { type: 'check', check: 2, load: 1, visible: { from: DAY, to: '2026-10-13' }, settings: SETTINGS })
    const { items } = await listOf(made)
    const other = await pcSays(made, { k: 'list', day: '2026-10-13' }, TAB)
    if (!('k' in other) || other.k !== 'list') throw new Error('목록이 아니다')
    expect(other.items.some((item) => item.id === items[0].id)).toBe(false)
    expect(await phoneEdit(made, { k: 'edit', day: DAY, id: items[0].id, memo: '폰에서 고친 글' })).toMatchObject({ cmd: { k: 'edit', ok: true } })
    expect((await listOf(made)).items[0].memo).toBe('폰에서 고친 글')
    // 태블릿은 자기가 받은 목록에 없는 사람을 고칠 수 없다
    const ask = await phoneSend(made, { k: 'edit', day: DAY, id: items[0].id, memo: '태블릿' }, undefined, TAB)
    expect(openAnswer(made, ask).at(-1)).toMatchObject({ cmd: { ok: false, code: 'E-PHONE-GONE' } })
  })

  it('AC-19118.5 그날이 불러온 기간 밖이면(넓게 읽어 둔 자료에는 있어도) 저장하지 않고 E-PHONE-GONE이고, 그날을 다시 부르면 같은 고치기가 된다', async () => {
    const { made } = await readyWith(1)
    const { items } = await listOf(made)
    const edit = { k: 'edit' as const, day: DAY, id: items[0].id, memo: '폰에서 고친 글' }
    await tell(made, { type: 'check', check: 2, load: 1, visible: { from: '2026-10-13', to: '2026-10-13' }, settings: SETTINGS })
    const saves = () => made.sent.filter((m) => m.cmd === 'store.save').length
    const before = saves()
    expect(await phoneEdit(made, edit)).toMatchObject({ cmd: { k: 'edit', ok: false, code: 'E-PHONE-GONE' } })
    expect(saves()).toBe(before)
    await tell(made, { type: 'check', check: 3, load: 1, visible: RANGE, settings: SETTINGS })
    expect((await listOf(made)).items[0].memo).toBe(items[0].memo)
    expect(await phoneEdit(made, edit)).toMatchObject({ cmd: { k: 'edit', ok: true } })
    expect((await listOf(made)).items[0].memo).toBe('폰에서 고친 글')
  })
})

describe('REQ-19120 기간으로 부르기', { timeout: 120_000 }, () => {
  /** 가짜 달에 진료가 있는 날들: 5일 · 8일 · 9일 · 12일(DAY) · 17일 · 20일 · 24일 */
  const SPAN = { day: '2026-10-05', to: '2026-10-20' }
  const WIDE = { from: SPAN.day, to: SPAN.to }
  const PICK: InputSelection = { mode: 'date', from: SPAN.day, to: SPAN.to, typed: '', chip: '', kind: 'range', day: SPAN.day, rangeFrom: SPAN.day, rangeTo: SPAN.to }
  const targetsOf = async (made: Made, selection = PICK) => {
    const ask = ++made.asks
    await tell(made, { type: 'memoView', ask, selection })
    const answer = made.posts.filter((m) => m.type === 'memoView' && m.ask === ask).at(-1)
    if (answer?.type !== 'memoView' || !answer.ok) throw new Error('memoView 답이 없다')
    return answer.view.targets
  }
  const spanReady = (options: Options = {}, period = WIDE) => ready({ ...options, period })
  /** 그 기간에서 고른 사람만 남기고 나머지는 완료로 둔 PC */
  async function spanWith(pick: (dates: { key: string; date: string }[]) => string[], options: Options = {}) {
    const rows = (await targetsOf(await spanReady())).batch.map(({ key, date }) => ({ key, date }))
    const keys = pick(rows)
    const done = Object.fromEntries(rows.filter(({ key }) => !keys.includes(key)).map(({ key }) => [key, true as const]))
    return { made: await spanReady({ ...options, store: { done } }), keys }
  }
  /** 날마다 한 사람씩 */
  const oneADay = (rows: { key: string; date: string }[]) => rows.filter((row, i) => row.date !== rows[i - 1]?.date).map(({ key }) => key)
  const spanList = async (made: Made) => {
    const say = await pcSays(made, { k: 'list', ...SPAN })
    if (!('k' in say) || say.k !== 'list') throw new Error(`목록이 아니다: ${JSON.stringify(say)}`)
    return say
  }
  const spanApprove = (items: readonly Pick<PhoneItem, 'id' | 'c'>[]) => ({ ...approve(items), ...SPAN })
  async function press(made: Made, selection = PICK) {
    const run = ++made.runs
    await tell(made, { type: 'buildInputBatch', run, what: 'selection', selection, phone: LINK })
    return made.posts.find((m) => m.type === 'inputStart' && m.run === run)
  }

  it('AC-19120.3 AC-19120.4 [비트에 입력]의 기간 고르기가 보낼 줄 그대로를 날짜 차례로 보내고, 글에 기간이 실린다', async () => {
    const { made, keys } = await spanWith(oneADay)
    const list = await spanList(made)
    expect(list).toMatchObject(SPAN)
    expect(new Set(list.items.map((item) => item.date)).size).toBeGreaterThan(2)
    expect(list.items.map((item) => item.id)).toEqual(await Promise.all(keys.map(itemId)))
    expect(list.counts.go).toBe(keys.length)
    expect(list.items.map((item) => item.date)).toEqual(list.items.map((item) => item.date).sort())
    // 하루 목록에는 to가 없다
    expect('to' in (await listOf(made))).toBe(false)
  })

  it('AC-19120.4 특정내역 · 상병만 넣는 사람도 제 날짜 자리에 온다', async () => {
    const { made } = await spanWith(oneADay, { extras: true })
    const early = (await targetsOf(made)).left.find((group) => group.reason === 'done')!.rows.find((row) => row.date < DAY)!
    await tell(made, { type: 'dxPick', visitKey: early.key, code: 'M5456', on: true })
    const { items } = await spanList(made)
    expect(items.find((item) => item.only)?.id).toBe(await itemId(early.key))
    expect(items.map((item) => item.date)).toEqual(items.map((item) => item.date).sort())
  })

  it('AC-19120.3 기간의 한쪽이라도 불러온 기간 밖이면 목록을 만들지 않는다', async () => {
    const made = await spanReady({}, { from: SPAN.day, to: '2026-10-19' })
    expect(await pcSays(made, { k: 'list', ...SPAN })).toEqual({ code: 'E-CLAIM-PARTIAL' })
  })

  it('AC-19120.3 화면에는 날짜 · 종류 · 수만 돌려주고 기간이 함께 온다', async () => {
    const made = await ready()
    expect(await phoneSays(made, { k: 'list', ...SPAN })).toMatchObject({ cmd: { k: 'list', ...SPAN } })
    expect(await phoneSays(made, spanApprove([{ id: 'a'.repeat(64), c: 'b'.repeat(64) }]))).toMatchObject({ cmd: { k: 'input', ...SPAN, count: 1 } })
  })

  it('AC-19120.5 기간 안 다른 날의 사람도 고치고, 답에 같은 기간이 실린다. 하루 목록이면 다른 날 사람은 고치지 않는다', async () => {
    const { made, keys } = await spanWith(oneADay)
    const { items } = await spanList(made)
    const late = items.at(-1)!
    expect(late.date).not.toBe(SPAN.day)
    expect(await phoneEdit(made, { k: 'edit', ...SPAN, id: late.id, memo: '폰에서 고친 글' })).toMatchObject({ cmd: { k: 'edit', ...SPAN, ok: true } })
    expect((await targetsOf(made)).batch.find((row) => row.key === keys.at(-1))?.text).toBe('폰에서 고친 글')
    expect(await phoneSays(made, { k: 'edit', day: SPAN.day, id: late.id, memo: '또 고친 글' })).toMatchObject({ cmd: { k: 'edit', ok: false, code: 'E-PHONE-GONE' } })
    // 기간의 끝이 불러온 기간 밖이면 새 목록을 못 보내므로 저장하지 않는다
    await tell(made, { type: 'check', check: 2, load: 1, visible: { from: SPAN.day, to: '2026-10-19' }, settings: SETTINGS })
    expect(await phoneSays(made, { k: 'edit', ...SPAN, id: items[0].id, memo: '또 고친 글' })).toMatchObject({ cmd: { k: 'edit', ...SPAN, ok: false, code: 'E-PHONE-GONE' } })
  })

  it('AC-19120.5 승인한 기간의 여러 날 사람을 5명씩 넣고, 그새 PC에서 바뀐 사람은 어느 날이든 까닭을 남긴다', async () => {
    const { made, keys } = await spanWith((rows) => [...oneADay(rows), ...rows.filter(({ date }) => date === DAY).slice(1, 4).map(({ key }) => key)])
    expect(keys.length).toBeGreaterThan(6)
    const { items } = await spanList(made)
    await phoneSays(made, spanApprove(items))
    await tell(made, { type: 'editMemo', visitKey: keys[0], text: '' })
    expect(await press(made)).toMatchObject({ ok: true, count: keys.length - 1 })
    const [one] = inputs(made)
    await answer(made, one.ticket, doneOf(one.payload.items))
    const two = inputs(made)[1]
    await answer(made, two.ticket, doneOf(two.payload.items))
    const sent = [...one.payload.items, ...two.payload.items]
    expect(sent).toHaveLength(keys.length - 1)
    expect(new Set(sent.map((item) => item.date)).size).toBeGreaterThan(2)
    expect(lastDone(made)).toMatchObject({ status: 'finished', entered: keys.length - 1 })
    expect(await pcSays(made, { k: 'done' })).toMatchObject({ lines: [{ id: await itemId(keys[0]), reason: '폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요' }] })
  })

  it.each([
    ['하루 고르기', SELECT],
    ['끝이 다른 기간', { ...PICK, to: '2026-10-19', rangeTo: '2026-10-19' }],
    ['코드로 고르기(남은 기간 칸은 같음)', { ...PICK, mode: 'code', typed: 'LA358' }],
    ['시작이 다른 기간', { ...PICK, from: '2026-10-06', day: '2026-10-06', rangeFrom: '2026-10-06' }],
  ] as [string, InputSelection][])('AC-19120.5 승인한 기간과 넣으려는 고르기가 다르면(%s) E-PHONE-SIGN이다', async (_, selection) => {
    const { made } = await spanWith(oneADay)
    await phoneSays(made, spanApprove((await spanList(made)).items))
    expect(await press(made, selection)).toMatchObject({ ok: false, code: 'E-PHONE-SIGN' })
    expect(inputs(made)).toHaveLength(0)
  })

  it('AC-19120.5 하루 승인으로 기간을 넣지 않는다', async () => {
    const { made } = await spanWith(oneADay)
    await phoneSays(made, approve((await listOf(made)).items))
    expect(await press(made)).toMatchObject({ ok: false, code: 'E-PHONE-SIGN' })
  })

  it('AC-19120.3 메모와 특정내역 · 상병만 넣는 사람을 더해 500명을 넘으면 잘라 보내지 않고 E-PHONE-TOO-BIG', async () => {
    const extra = 501
    const clone = (data: MonthData) => {
      const s83 = data.s83.filter((r) => r['내원번호'] === 'm01')
      const s47 = data.s47.filter((r) => r['차트번호'] === '900001' && r['처방일자'] === '20261012')
      for (let i = 1; i <= extra; i++) {
        const chart = String(800000 + i)
        const date = i % 2 ? '20261008' : '20261012'
        for (const r of s83) data.s83.push({ ...r, 내원번호: `z${i}`, 차트번호: chart, 환자명: `복제환자${i}`, 기록날짜: date })
        for (const r of s47) data.s47.push({ ...r, 차트번호: chart, 처방일자: date })
      }
    }
    // 복제한 사람은 모두 메모가 들어갔고 상병만 남았다
    const done = Object.fromEntries(Array.from({ length: extra }, (_, i) => [`z${i + 1}`, true as const]))
    const drafts = Object.fromEntries(Array.from({ length: extra }, (_, i) => [dxKey(`z${i + 1}`), 'M5456']))
    const made = await spanReady({ month: clone, extras: true, store: { done, drafts } })
    expect((await targetsOf(made)).extras?.only.length).toBeGreaterThan(0)
    expect(await pcSays(made, { k: 'list', ...SPAN })).toEqual({ code: 'E-PHONE-TOO-BIG' })
  })
})
