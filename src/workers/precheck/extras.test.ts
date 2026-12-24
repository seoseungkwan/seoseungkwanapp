import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { CheckSettings, ClaimMemosJson, InputSelection, MemoRowRaw, MemoScreenView, PrecheckFromScreen, PrecheckToPort, PrecheckToScreen, StoreLoadJson, StoreMonthJson, TargetRow } from '@/types/precheck'
import { ourClinicPhrases } from '@/lib/precheck/memo'
import { createPrecheckJobs, loadStore, readInputEnd } from './jobs'
import { loadTables } from './tables'

// 청구메모와 함께 넣을 특정내역 · 상병(specs/dx-input)을 Worker가 다루는 법. 자료는 저장소의 가짜 달이고 글 · 코드는 지어낸 값이다

const MONTH = readFileSync(fileURLToPath(new URL('../../../fixtures/precheck/fake/claim-month-memo.json', import.meta.url)), 'utf-8')
const DAY = { from: '2026-10-12', to: '2026-10-12' }
const [A, B, C, NO_MEMO] = ['m04', 'm05', 'm06', 'm36']
const CHART: Record<string, string> = { m04: '900019', m05: '900020', m06: '900021', m36: '900064' }
const SELECT: InputSelection = { mode: 'date', from: DAY.from, to: DAY.to, typed: '', chip: '', kind: 'range', day: DAY.from, rangeFrom: DAY.from, rangeTo: DAY.to }
/** LA247이 있는 진료마다 넣을 상병 M5456 · S8350을 추천하게 한다(병원이 정한 처방별 필요 상병) */
const SETTINGS: CheckSettings = { rules: { schema: 1, off: [], on: [], grade: [] }, phrases: ourClinicPhrases(), dxLinks: [], pairs: [{ code: 'LA247', dx: ['M5456', 'S8350'], mode: 'need', grade: '확인필요' }] }
const CODES = [{ code: 'la247', name: '' }, { code: 'A15', name: '가상 주사' }]
type Extra = { medicaid?: unknown; lineNotes?: unknown }
const NEW_FIELDS: Extra = { medicaid: [], lineNotes: [] }
const monthText = (extra: Extra = NEW_FIELDS, change?: (raw: Record<string, Record<string, string>[]>) => void) => {
  const raw = JSON.parse(MONTH) as Record<string, Record<string, string>[]>
  change?.(raw)
  return JSON.stringify({ ...raw, ...extra })
}

type Jobs = ReturnType<typeof createPrecheckJobs>
type Made = { jobs: Jobs; posts: PrecheckToScreen[]; sent: PrecheckToPort[]; asks: number; runs: number; ids: number }
type Options = { month?: string; bit?: MemoRowRaw[]; store?: Partial<StoreMonthJson>; on?: boolean; settings?: CheckSettings; tell?: false }

async function stream(jobs: Jobs, id: string, text: string) {
  await jobs.fromPort({ type: 'chunk', id, seq: 0, data: text })
  await jobs.fromPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') })
}
const tell = (made: { jobs: Jobs }, message: PrecheckFromScreen) => made.jobs.fromScreen(message)
const memosJson = (rows: MemoRowRaw[]) => JSON.stringify({ version: 1, period: DAY, truncated: false, invalidRows: 0, rows } satisfies ClaimMemosJson)
const storeJson = (work: Partial<StoreMonthJson>) => JSON.stringify({ months: { '2026-10': { drafts: {}, done: {}, journal: {}, ...work } } } satisfies StoreLoadJson)

async function load(made: Made, load: number, options: Options, keepEdits = false) {
  await tell(made, { type: 'loadStart', load, ...(keepEdits ? { keepEdits: true as const } : {}) })
  await stream(made.jobs, `month${load}`, options.month ?? monthText())
  await tell(made, { type: 'month', id: `month${load}`, load })
  await stream(made.jobs, `memos${load}`, memosJson(options.bit ?? []))
  await tell(made, { type: 'loadPart', part: 'memos', id: `memos${load}`, load })
  await stream(made.jobs, `store${load}`, storeJson(options.store ?? {}))
  await tell(made, { type: 'loadPart', part: 'store', id: `store${load}`, load })
  await tell(made, { type: 'check', check: load, load, visible: DAY, settings: options.settings ?? SETTINGS })
  expect(made.posts.some((m) => m.type === 'check' && m.ok && m.load === load)).toBe(true)
}
async function ready(options: Options = {}): Promise<Made> {
  const posts: PrecheckToScreen[] = []
  const sent: PrecheckToPort[] = []
  const made: Made = { jobs: createPrecheckJobs({ post: (m) => posts.push(m), loadTables, toPort: (m) => sent.push(m) }), posts, sent, asks: 0, runs: 0, ids: 0 }
  await load(made, 1, options)
  if (options.tell !== false) await tell(made, { type: 'noteCodes', on: options.on ?? true, codes: CODES })
  posts.length = 0
  sent.length = 0
  return made
}
async function viewOf(made: Made, selection = SELECT): Promise<MemoScreenView> {
  const ask = ++made.asks
  await tell(made, { type: 'memoView', ask, selection })
  const answer = made.posts.filter((m) => m.type === 'memoView' && m.ask === ask).at(-1)
  if (answer?.type !== 'memoView' || !answer.ok) throw new Error('memoView 답이 없다')
  return answer.view
}
const rowsOf = (view: MemoScreenView) => [...view.targets.batch, ...view.targets.left.flatMap((group) => group.rows)]
const rowIn = (view: MemoScreenView, key: string): TargetRow => rowsOf(view).find((row) => row.key === key)!
const extraOf = async (made: Made, key: string) => rowIn(await viewOf(made), key).extra
type Item = { visitKey: string; chart: string; name: string; date: string; memo?: string; notes?: { code: string; text: string }[]; dx?: string[]; extraOnly?: true; checkedByHand?: true }
const lastSend = (made: Made, cmd: string) => made.sent.filter((m) => m.cmd === cmd).at(-1)
async function press(made: Made, what: Extract<PrecheckFromScreen, { type: 'buildInputBatch' }>['what'] = 'selection') {
  const run = ++made.runs
  made.sent.length = 0
  await tell(made, { type: 'buildInputBatch', run, what, selection: SELECT })
  const send = lastSend(made, 'bit.input')
  return { ticket: send?.ticket ?? -1, items: send ? (JSON.parse(send.payload) as { items: Item[] }).items : null }
}
type EndRow = { visitKey: string; result: string; reason: string; extras?: unknown }
async function finish(made: Made, ticket: number, results: EndRow[], over: Record<string, unknown> = {}) {
  const id = `input${++made.ids}`
  await stream(made.jobs, id, JSON.stringify({ status: 'finished', code: null, reason: null, fields: [], noAsk: false, results, ...over }))
  await made.jobs.fromPort({ type: 'sent', ticket, ok: true, id, count: 1 })
  const done = made.posts.filter((m) => m.type === 'inputDone').at(-1)
  if (done?.type !== 'inputDone' || !done.ok) throw new Error('inputDone 답이 없다')
  return done.result
}
const note = (made: Made, visitKey: string, code: string, text: string) => tell(made, { type: 'noteEdit', visitKey, code, text })
const choose = (made: Made, visitKey: string, code: string, on = true) => tell(made, { type: 'dxPick', visitKey, code, on })
const savedMonth = (made: Made) => {
  const send = lastSend(made, 'store.save')
  return send ? (JSON.parse(send.payload) as { drafts: Record<string, string>; done: Record<string, string | boolean> }) : null
}
const inItems = (items: Item[] | null, key: string) => items?.find((item) => item.visitKey === key)
/** 고른 날에 메모 넣을 사람 모두(except만 빼고)의 완료 표시 */
async function allDone(except: string[] = []): Promise<Record<string, true>> {
  const view = await viewOf(await ready())
  return Object.fromEntries(view.targets.batch.map((row) => row.key).filter((key) => !except.includes(key)).map((key) => [key, true as const]))
}
const othersDone = () => allDone([A, B, C])
const NOTE = (code: string, state = 'done', reason?: string) => ({ kind: 'note', code, state, ...(reason ? { reason } : {}) })
const DX = (code: string, state = 'done', reason?: string) => ({ kind: 'dx', code, state, ...(reason ? { reason } : {}) })
const EXTRA_REASON = '특정내역 · 상병 입력'
const UNSURE = '특정내역을 넣었는지 확인하지 못했습니다. 비트 화면을 확인해 주세요.'

describe('REQ-18501~18504 메모 보기 줄의 특정내역 · 상병', { timeout: 60_000 }, () => {
  it('AC-18501.5 · AC-18502.1: 정한 코드를 받으면 다시 점검하지 않아도 그 처방이 있는 사람에게만 칸이 생기고, 바꾸면 바로 바뀐다', async () => {
    const made = await ready()
    expect((await extraOf(made, A))?.notes).toEqual([{ code: 'la247', name: 'LA247', text: '' }, { code: 'A15', name: '가상 주사', text: '' }])
    expect((await extraOf(made, C))?.notes.map((row) => row.code)).toEqual(['la247'])
    await tell(made, { type: 'noteCodes', on: true, codes: [{ code: 'A15', name: '' }] })
    expect((await extraOf(made, A))?.notes.map((row) => row.code)).toEqual(['A15'])
    expect((await extraOf(made, C))?.notes).toEqual([])
    expect(made.posts.some((m) => m.type === 'check')).toBe(false)
  })

  it('AC-18501.4: 목록에 없는 비트 특정내역 처방을 코드와 건수로 많은 차례로 준다', async () => {
    const made = await ready({ month: monthText({ medicaid: [], lineNotes: [[A, 'LA247', '가'], [A, 'LA346', '가'], [B, 'ZZ422', '가'], [C, 'zz422', '나'], [C, '틀린 코드', '가']] }) })
    expect((await viewOf(made)).noteSuggest).toEqual([{ code: 'ZZ422', name: '', count: 2 }, { code: 'LA346', name: 'LA346', count: 1 }])
  })

  it('AC-18502.2: 적은 글은 그 달 작업 파일로만 가고, 다시 불러와도 남으며, 우리 메모 · 고친 메모 수 · 완료는 그대로다', async () => {
    const made = await ready()
    const before = await viewOf(made)
    await note(made, A, 'la247', ' 첫 줄\r\n둘째 ')
    const saved = savedMonth(made)
    expect(saved).toEqual({ month: '2026-10', drafts: { [` note:${A}|LA247`]: '첫 줄\n둘째' }, done: {} })
    expect(JSON.stringify(made.posts)).not.toContain('첫 줄')
    const after = await viewOf(made)
    expect(rowIn(after, A).extra?.notes[0]).toEqual({ code: 'la247', name: 'LA247', text: '첫 줄\n둘째' })
    expect(after.handStats).toEqual(before.handStats)
    const plain = (view: MemoScreenView) => view.table.map(({ key, text, edited, done }) => ({ key, text, edited, done }))
    expect(plain(after)).toEqual(plain(before))
    const again = await ready({ store: { drafts: saved!.drafts } })
    const back = await viewOf(again)
    expect(rowIn(back, A).extra?.notes[0].text).toBe('첫 줄\n둘째')
    expect(back.handStats).toEqual(before.handStats)
    await note(again, A, 'LA247', '')
    expect(savedMonth(again)?.drafts).toEqual({})
  })

  it('AC-18502.2: 저장 답을 못 받은 글과 고른 상병은 새로 불러와도 남고, 저장되면 놓는다', async () => {
    const made = await ready()
    await note(made, A, 'la247', '가상 글')
    await choose(made, A, 'M5456')
    expect((await viewOf(made)).table.find((row) => row.key === A)?.unsaved).toBe(true)
    await load(made, 2, {}, true)
    const extra = await extraOf(made, A)
    expect(extra?.notes[0].text).toBe('가상 글')
    expect(extra?.picks.filter((row) => row.on).map((row) => row.code)).toEqual(['M5456'])
    await made.jobs.fromPort({ type: 'sent', ticket: lastSend(made, 'store.save')!.ticket, ok: true })
    expect((await viewOf(made)).table.find((row) => row.key === A)?.unsaved).toBe(false)
  })

  it('AC-18502.3: 비트에 이미 있는 글을 함께 준다', async () => {
    const made = await ready({ month: monthText({ medicaid: [], lineNotes: [[A, 'LA247', '비트 글']] }) })
    expect((await extraOf(made, A))?.notes[0]).toEqual({ code: 'la247', name: 'LA247', text: '', inBit: '비트 글' })
  })

  it('AC-18503.1: 점검이 추천한 상병이 모두 꺼진 채 나오고, 감춘 규칙의 추천은 빠져 비어 있다', async () => {
    const made = await ready()
    expect((await extraOf(made, C))?.picks.map(({ code, on }) => ({ code, on }))).toEqual([{ code: 'M5456', on: false }, { code: 'S8350', on: false }])
    await tell(made, { type: 'noteCodes', on: true, codes: CODES, hide: ['직접:LA247'] })
    expect((await extraOf(made, C))?.picks).toEqual([])
  })

  it('AC-18503.4: 그 진료에 이미 있는 상병은 고를 것에 없다', async () => {
    const month = monthText(NEW_FIELDS, (raw) => {
      raw.s83d.push({ ...raw.s83d[0], 내원번호: C, 차트번호: CHART[C], 상병청구코드: 'M5456', 주상병여부: '주상병', 진단일자: '20261012' })
      ;(raw.counts as unknown as Record<string, number>).s83d++
    })
    const made = await ready({ month })
    expect((await extraOf(made, C))?.picks.some((row) => row.code === 'M5456')).toBe(false)
    await choose(made, C, 'M5456')
    expect(made.sent).toEqual([])
  })

  it('AC-18503.2 · AC-18503.3: 고르기와 빼기는 같은 작업 파일에 두고, 틀린 코드와 9개째는 받지 않는다', async () => {
    const made = await ready()
    await choose(made, A, 'M5456')
    await choose(made, A, 's83.50')
    expect(savedMonth(made)?.drafts).toEqual({ [` dx:${A}`]: 'M5456,S8350' })
    await choose(made, A, 'M5456', false)
    expect(savedMonth(made)?.drafts).toEqual({ [` dx:${A}`]: 'S8350' })
    made.sent.length = 0
    await choose(made, A, '요통')
    await choose(made, A, 'M5')
    expect(made.sent).toEqual([])
    for (let i = 0; i < 9; i++) await choose(made, A, `M17${i}`)
    const codes = savedMonth(made)!.drafts[` dx:${A}`].split(',')
    expect(codes).toHaveLength(8)
    for (const code of codes) await choose(made, A, code, false)
    expect(savedMonth(made)?.drafts).toEqual({})
  })

  it('AC-18504.1: 의료급여 진료는 특정내역만 적고 보내며, 앞서 고른 상병은 보내지 않고 새로 고를 수도 없다', async () => {
    const made = await ready({ month: monthText({ medicaid: [A], lineNotes: [] }), store: { drafts: { [` note:${A}|LA247`]: '가상 글', [` dx:${A}`]: 'M5456' } } })
    const extra = await extraOf(made, A)
    expect(extra).toMatchObject({ medicaid: true, picks: [] })
    expect(extra!.notes.find((row) => row.code.toUpperCase() === 'LA247')?.text).toBe('가상 글')
    made.sent.length = 0
    await choose(made, A, 'S8350')
    expect(made.sent).toEqual([])
    await note(made, A, 'la247', '새 글')
    const { items } = await press(made)
    expect(Object.keys(inItems(items, A)!).sort()).toEqual(['chart', 'date', 'memo', 'name', 'notes', 'visitKey'])
    expect(JSON.stringify(inItems(items, A))).toContain('새 글')
  })

  const OLD: [string, Options][] = [
    ['옛 도우미 자료(새 칸 없음)', { month: monthText({}) }],
    ['화면이 옛 도우미라고 알림', { on: false }],
    ['화면이 아무 말도 하지 않음', { tell: false }],
  ]
  it.each(OLD)('AC-18504.2: %s이면 줄에 칸이 없고 묶음은 지금과 한 글자도 다르지 않다', async (_, options) => {
    const store = { drafts: { [` note:${A}|LA247`]: '가상 글', [` dx:${A}`]: 'M5456' } }
    const plain = await ready({ month: monthText({}), tell: false })
    const made = await ready({ ...options, store })
    const view = await viewOf(made)
    expect(rowsOf(view).every((row) => !('extra' in row))).toBe(true)
    expect('extras' in view.targets || 'noteSuggest' in view).toBe(false)
    await press(plain)
    await press(made)
    expect(lastSend(made, 'bit.input')?.payload).toBe(lastSend(plain, 'bit.input')?.payload)
  })
})

describe('REQ-18505 함께 보내기', { timeout: 60_000 }, () => {
  it('AC-18505.1 · AC-18505.3: 메모 넣을 사람 줄에 특정내역과 상병을 싣고 수를 센다. 없는 사람 줄은 그대로다', async () => {
    const made = await ready()
    await note(made, A, 'la247', '가상 글')
    await note(made, A, 'a15', '둘째 글')
    await choose(made, A, 'M5456')
    await choose(made, B, 'S8350')
    const view = await viewOf(made)
    expect(view.targets.extras).toEqual({ notes: 1, dx: 2, only: [] })
    const { items } = await press(made)
    expect(items).toHaveLength(view.targets.batch.length)
    const row = rowIn(view, A)
    expect(inItems(items, A)).toEqual({ visitKey: A, chart: CHART[A], name: row.name, date: DAY.from, memo: row.text, notes: [{ code: 'la247', text: '가상 글' }, { code: 'A15', text: '둘째 글' }], dx: ['M5456'] })
    expect(inItems(items, B)?.dx).toEqual(['S8350'])
    expect(inItems(items, B)).not.toHaveProperty('notes')
    expect(Object.keys(inItems(items, C)!)).toEqual(['visitKey', 'chart', 'name', 'date', 'memo'])
  })

  it('AC-18505.1: 비트에 이미 있는 같은 글 · 넣은 글 · 길이를 넘은 글은 싣지 않는다', async () => {
    const made = await ready({ month: monthText({ medicaid: [], lineNotes: [[A, 'LA247', '비트 글']] }), store: { done: { [` note:${B}|LA247`]: '넣은 글' }, drafts: { [` note:${B}|LA247`]: '넣은 글' } } })
    await note(made, A, 'la247', '비트 글')
    await note(made, C, 'la247', '가'.repeat(351))
    const { items } = await press(made)
    expect(items!.some((item) => item.notes)).toBe(false)
    expect((await extraOf(made, C))?.notes[0].text).toHaveLength(351)
  })

  it('AC-18505.1: 비트에 다른 글이 있어도 우리가 쓴 글을 싣는다(2026-12-22 사용자 "비트에 다른글 있어도 넣게해")', async () => {
    const made = await ready({ month: monthText({ medicaid: [], lineNotes: [[A, 'LA247', '비트 글']] }) })
    await note(made, A, 'la247', '다른 글')
    expect(inItems((await press(made)).items, A)?.notes).toEqual([{ code: 'la247', text: '다른 글' }])
  })

  it('AC-18505.2: 완료 · 메모 없음인 사람은 메모 글 없이 extraOnly로 보낸다. 메모 넣을 사람이 없어도 보낸다', async () => {
    const made = await ready({ store: { done: await allDone() } })
    expect((await press(made)).items).toBeNull()
    await note(made, A, 'la247', '가상 글')
    await choose(made, NO_MEMO, 'M5456')
    const view = await viewOf(made)
    expect(view.targets.problem).toBeNull()
    expect(view.targets.extras).toEqual({ notes: 1, dx: 1, only: [A, NO_MEMO] })
    expect((await press(made)).items).toEqual([
      { visitKey: A, chart: CHART[A], name: rowIn(view, A).name, date: DAY.from, extraOnly: true, notes: [{ code: 'la247', text: '가상 글' }] },
      { visitKey: NO_MEMO, chart: CHART[NO_MEMO], name: rowIn(view, NO_MEMO).name, date: DAY.from, extraOnly: true, dx: ['M5456'] },
    ])
  })

  it('AC-18504.1 AC-18505.2: 메모가 끝난 보호환자도 특정내역만 extraOnly로 보내고 그 수에 센다. 앞서 고른 상병은 세지도 보내지도 않는다', async () => {
    const made = await ready({ month: monthText({ medicaid: [A], lineNotes: [] }), store: { done: await allDone(), drafts: { [` dx:${A}`]: 'M5456' } } })
    expect((await viewOf(made)).targets.extras).toEqual({ notes: 0, dx: 0, only: [] })
    await note(made, A, 'la247', '가상 글')
    const view = await viewOf(made)
    expect(view.targets.extras).toEqual({ notes: 1, dx: 0, only: [A] })
    expect((await press(made)).items).toEqual([{ visitKey: A, chart: CHART[A], name: rowIn(view, A).name, date: DAY.from, extraOnly: true, notes: [{ code: 'la247', text: '가상 글' }] }])
  })

  it('AC-18505.2: 같은 날 내원이 여럿인 사람은 보내지 않는다', async () => {
    const month = monthText(NEW_FIELDS, (raw) => {
      for (const row of raw.s83) if (row['내원번호'] === B) row['차트번호'] = CHART[A]
      for (const row of raw.history) if (row.v === B) row.p = CHART[A]
    })
    const made = await ready({ month })
    await note(made, A, 'la247', '가상 글')
    await choose(made, B, 'M5456')
    expect((await viewOf(made)).targets.extras).toEqual({ notes: 0, dx: 0, only: [] })
    const { items } = await press(made)
    expect(inItems(items, A)).toBeUndefined()
    expect(inItems(items, B)).toBeUndefined()
  })

  it('AC-18505.2: 쓰다 멈춘 사람에게는 싣지 않는다([이어서 입력] · [직접 확인했어요]도)', async () => {
    const store = { journal: { [A]: 'writing' }, drafts: { [` note:${A}|LA247`]: '가상 글' } }
    const made = await ready({ store })
    expect((await viewOf(made)).targets.extras).toEqual({ notes: 0, dx: 0, only: [] })
    expect((await press(made)).items).toBeNull()
    for (const what of ['continueStuck', 'byHand'] as const) {
      const { items } = await press(await ready({ store }), what)
      expect(items).toHaveLength(1)
      expect(items![0]).not.toHaveProperty('notes')
      expect(items![0]).not.toHaveProperty('extraOnly')
    }
  })
})

describe('REQ-18509 결과', { timeout: 60_000 }, () => {
  it('AC-18509.3: 넣음과 이미 있음은 끝난 것으로 적어 다시 보내지 않고, 넣지 않은 것은 남아 다음에 다시 보낸다', async () => {
    const made = await ready({ store: { done: await othersDone() } })
    await note(made, A, 'la247', '가상 글')
    await note(made, A, 'A15', '둘째 글')
    await choose(made, A, 'M5456')
    await choose(made, A, 'S8350')
    const { ticket } = await press(made)
    made.sent.length = 0
    const extras = [NOTE('la247'), NOTE('A15', 'skip', '이 진료에 그 처방이 없습니다'), DX('M5456', 'already'), DX('S8350', 'skip', '비트에 없는 상병코드입니다')]
    const result = await finish(made, ticket, [
      { visitKey: A, result: '완료', reason: '입력', extras },
      { visitKey: B, result: '완료', reason: '입력' },
      { visitKey: C, result: '완료', reason: '입력' },
    ])
    expect(result.done.find((line) => line.key === A)?.extras).toEqual(extras)
    expect(result.done.find((line) => line.key === B)).not.toHaveProperty('extras')
    const saved = savedMonth(made)!
    expect(saved.done[` note:${A}|LA247`]).toBe('가상 글')
    expect(saved.done[` dx:${A}`]).toBe('M5456')
    expect(saved.done).not.toHaveProperty([` note:${A}|A15`])
    const view = await viewOf(made)
    expect(rowIn(view, A).extra?.notes[0]).toEqual({ code: 'la247', name: 'LA247', text: '가상 글', inBit: '가상 글', sent: true })
    expect(rowIn(view, A).extra?.picks.find((row) => row.code === 'M5456')).toMatchObject({ on: true, sent: true })
    expect((await press(made)).items).toEqual([{ visitKey: A, chart: CHART[A], name: rowIn(view, A).name, date: DAY.from, extraOnly: true, notes: [{ code: 'A15', text: '둘째 글' }], dx: ['S8350'] }])
  })

  it('AC-18509.3: 다시 불러와도 끝난 것으로 읽고, 메모 완료 수는 특정내역 · 상병 표시로 늘지 않는다', async () => {
    const both = { [` note:${A}|LA247`]: '가상 글', [` dx:${A}`]: 'M5456' }
    const made = await ready({ store: { done: both, drafts: both } })
    const view = await viewOf(made)
    expect(view.table.filter((row) => row.done || row.edited)).toEqual([])
    expect(view.targets.extras).toEqual({ notes: 0, dx: 0, only: [] })
    const plain = await viewOf(await ready())
    expect(view.targets.batch.map((row) => [row.key, row.text])).toEqual(plain.targets.batch.map((row) => [row.key, row.text]))
  })

  it('AC-18509.2: extraOnly의 완료는 메모 완료 · 고친 글 · 날짜별 건수 · 쓰다 멈춤을 바꾸지 않는다', async () => {
    const store = { done: await othersDone() }
    const skipped = [A, C].map((visitKey) => ({ visitKey, result: '건너뜀', reason: '이미 있음: 비트에 다른 메모가 있습니다' }))
    /** 같은 입력을 특정내역 · 상병 없이(지금 모습) 한 번, 있게 한 번 한다 */
    const runOnce = async (withExtras: boolean) => {
      const made = await ready({ store, bit: [{ v: B, p: CHART[B], d: DAY.from, m: '비트의 다른 메모' }] })
      await tell(made, { type: 'memoApprove', visitKey: B, approved: false })
      if (withExtras) {
        await note(made, B, 'la247', '가상 글')
        await choose(made, NO_MEMO, 'M5456')
        await made.jobs.fromPort({ type: 'sent', ticket: lastSend(made, 'store.save')!.ticket, ok: true })
      }
      const { ticket, items } = await press(made)
      expect(items!.filter((item) => item.extraOnly).map((item) => item.visitKey)).toEqual(withExtras ? [B, NO_MEMO] : [])
      made.posts.length = 0
      made.sent.length = 0
      const only = [
        { visitKey: B, result: '완료', reason: EXTRA_REASON, extras: [NOTE('la247')] },
        { visitKey: NO_MEMO, result: '완료', reason: EXTRA_REASON, extras: [DX('M5456')] },
      ]
      const result = await finish(made, ticket, [...skipped, ...(withExtras ? only : [])])
      const view = await viewOf(made)
      return { made, result, view, counts: made.posts.find((m) => m.type === 'dayCounts') }
    }
    const plain = await runOnce(false)
    const mine = await runOnce(true)
    expect(mine.result.done.map((line) => line.key)).toEqual([B, NO_MEMO])
    expect(mine.result.done.every((line) => line.memo === undefined && !line.retry)).toBe(true)
    // 메모를 넣지 않은 사람의 줄 · 다시 할 사람 · 건수 · 메모 표는 지금과 똑같다
    expect(mine.result.skipped).toEqual(plain.result.skipped)
    expect(mine.result.retry).toBe(plain.result.retry)
    expect(mine.counts).toEqual(plain.counts)
    expect(mine.view.table).toEqual(plain.view.table)
    expect(mine.view.handStats).toEqual(plain.view.handStats)
    expect(mine.view.stuck).toBeNull()
    expect(savedMonth(mine.made)!.done).toEqual({ ...store.done, [` note:${B}|LA247`]: '가상 글', [` dx:${NO_MEMO}`]: 'M5456' })
    expect(mine.made.posts.some((m) => m.type === 'learnUsed')).toBe(false)
  })

  it('AC-18509.2: extraOnly가 멈춰 확인 필요여도 쓰다 멈춘 사람이 되지 않고, 차례가 오지 않은 사람은 이어서 하기에 다시 extraOnly로 든다', async () => {
    const made = await ready({ store: { done: await allDone() } })
    await note(made, A, 'la247', '가상 글')
    await note(made, B, 'la247', '가상 글')
    await choose(made, NO_MEMO, 'M5456')
    const { ticket, items } = await press(made)
    expect(items).toHaveLength(3)
    const result = await finish(
      made,
      ticket,
      [
        { visitKey: A, result: '확인 필요', reason: UNSURE, extras: [NOTE('la247', 'check', UNSURE)] },
        { visitKey: B, result: '확인 필요', reason: '미처리' },
      ],
      { status: 'stopped', reason: UNSURE },
    )
    expect(result.check.map((line) => line.key)).toEqual([A, B])
    expect(result.left).toBe(2) // B와 답이 없는 사람
    expect((await viewOf(made)).stuck).toBeNull()
    await choose(made, NO_MEMO, 'M5456', false) // 그새 뺀 것은 이어서 하기에도 없다
    expect((await press(made, 'resume')).items).toEqual([{ visitKey: B, chart: CHART[B], name: inItems(items, B)!.name, date: DAY.from, extraOnly: true, notes: [{ code: 'la247', text: '가상 글' }] }])
  })

  it('AC-18505.1 · AC-18509.3: 이어서 하기와 다시 하기에도 남은 특정내역 · 상병을 같이 싣는다', async () => {
    const made = await ready({ store: { done: await othersDone() } })
    for (const key of [A, B, C]) await note(made, key, 'la247', `글 ${key}`)
    const first = await press(made)
    const stopped = await finish(made, first.ticket, [{ visitKey: A, result: '완료', reason: '입력', extras: [NOTE('la247', 'check', UNSURE)] }, { visitKey: B, result: '확인 필요', reason: '미처리' }], { status: 'stopped' })
    expect(stopped.left).toBe(2)
    const resumed = await press(made, 'resume')
    const shape = (item: Item) => [item.visitKey, item.notes?.[0].text, 'extraOnly' in item, typeof item.memo]
    expect(resumed.items!.map(shape).sort()).toEqual([[B, `글 ${B}`, false, 'string'], [C, `글 ${C}`, false, 'string']])
    const skipped = await finish(made, resumed.ticket, [{ visitKey: B, result: '건너뜀', reason: '내원일 없음' }, { visitKey: C, result: '완료', reason: '입력', extras: [NOTE('la247')] }])
    expect(skipped.retry).toBe(1)
    expect((await press(made, 'retry')).items!.map(shape)).toEqual([[B, `글 ${B}`, false, 'string']])
  })

  it('AC-18509.3: 끝 답의 extras를 읽고, 없으면 칸이 없으며, 모양이 틀리면 결과를 지어내지 않는다', () => {
    const end = (extras?: unknown) => JSON.stringify({ status: 'finished', code: null, reason: null, fields: [], noAsk: false, results: [{ visitKey: 'v', result: '완료', reason: '입력', ...(extras === undefined ? {} : { extras }) }] })
    expect(readInputEnd(end())?.results[0]).not.toHaveProperty('extras')
    expect(readInputEnd(end([{ kind: 'note', code: '도수', state: 'done', reason: null }]))?.results[0].extras).toEqual([{ kind: 'note', code: '도수', state: 'done' }])
    for (const wrong of ['x', [{ kind: 'memo', code: 'a', state: 'done' }], [{ kind: 'dx', code: 'a', state: 'ok' }], [{ kind: 'dx', state: 'done' }], [{ kind: 'dx', code: 'a', state: 'skip', reason: 3 }]]) expect(readInputEnd(end(wrong))).toBeNull()
  })

  it('AC-18505.1: 다른 달 작업 파일에 있는 같은 내원번호의 글 · 상병 · 넣은 표시는 이 진료의 것이 아니다', async () => {
    const other = { drafts: { [` note:${A}|LA247`]: '지난달 글', [` dx:${A}`]: 'M5456' }, done: { [` dx:${A}`]: 'S8350' }, journal: {} }
    const made = await ready()
    await tell(made, { type: 'loadStart', load: 2 })
    await stream(made.jobs, 'month2', monthText())
    await tell(made, { type: 'month', id: 'month2', load: 2 })
    await stream(made.jobs, 'store2', JSON.stringify({ months: { '2026-09': other, '2026-10': { drafts: {}, done: {}, journal: {} } } } satisfies StoreLoadJson))
    await tell(made, { type: 'loadPart', part: 'store', id: 'store2', load: 2 })
    await tell(made, { type: 'check', check: 2, load: 2, visible: DAY, settings: SETTINGS })
    const extra = await extraOf(made, A)
    expect(extra?.notes.map((row) => row.text)).toEqual(['', ''])
    expect(extra?.picks.some((row) => row.on || row.sent)).toBe(false)
  })

  it('AC-18509.2: store.load의 특정내역 · 상병 열쇠는 고친 메모 · 완료 표시로 읽지 않고 달 칸에는 그대로 남는다', () => {
    const work = { drafts: { ' note:v|A1': '글', ' dx:v': 'M5456', w: '고친 글' }, done: { ' note:v|A1': '글', ' dx:v': 'M5456', w: '넣은 글' }, journal: {} }
    const loaded = loadStore(JSON.stringify({ months: { '2026-10': work } }))
    if (!loaded.ok || !loaded.value.work) throw new Error('못 읽음')
    expect([...loaded.value.work.saved.keys()]).toEqual(['w'])
    expect([...loaded.value.work.done]).toEqual(['w'])
    expect(Object.fromEntries(loaded.value.work.months.get('2026-10')!.drafts)).toEqual(work.drafts)
    expect(Object.fromEntries(loaded.value.work.months.get('2026-10')!.done)).toEqual(work.done)
  })
})

describe('REQ-18511 특정내역 문구', { timeout: 60_000 }, () => {
  const TPL = '통증 조절 위해 {처방명} 시행함.'
  const MADE = '통증 조절 위해 LA247 시행함.'
  const withTpl = async (options: Options = {}, tpl = TPL) => {
    const made = await ready({ ...options, tell: false })
    await tell(made, { type: 'noteCodes', on: true, codes: [{ code: 'la247', name: '', tpl }] })
    made.sent.length = 0
    return made
  }
  const first = async (made: Made, key: string) => (await extraOf(made, key))!.notes[0]
  const remake = (made: Made, visitKey: string) => tell(made, { type: 'noteRemake', visitKey, code: 'LA247' })

  it('AC-18511.3 AC-18511.4: 문구가 있는 처방을 한 사람마다 글이 만들어지고, 만든 글은 작업 파일에도 화면 밖에도 적지 않는다', async () => {
    const made = await withTpl()
    for (const key of [A, B, C]) expect(await first(made, key), key).toEqual({ code: 'la247', name: 'LA247', text: MADE, made: MADE, auto: true })
    expect(savedMonth(made)).toBeNull()
  })

  it('AC-18511.5: 만든 글도 메모와 함께 보내고, 못 채운 칸이 있으면 보내지 않는다. 넣은 뒤에는 다시 보내지 않는다', async () => {
    const made = await withTpl()
    const { ticket, items } = await press(made)
    // 만든 글은 '비트가 비어 있을 때만'이라고 함께 알린다(AC-18506.7)
    for (const key of [A, B, C]) expect(inItems(items, key)?.notes, key).toEqual([{ code: 'la247', text: MADE, ifEmpty: true }])
    await finish(made, ticket, items!.map((item) => ({ visitKey: item.visitKey, result: '완료', reason: '입력', ...(item.notes ? { extras: [NOTE('la247')] } : {}) })))
    expect(await first(made, A)).toMatchObject({ text: MADE, inBit: MADE, sent: true })
    expect((await viewOf(made)).targets.extras).toEqual({ notes: 0, dx: 0, only: [] })

    const held = await withTpl({}, '{처방명} {회차}회차')
    expect((await first(held, A)).text).toBe('LA247 [회차 확인]')
    expect((await press(held)).items!.some((item) => item.notes)).toBe(false)
  })

  it('AC-18511.5: 보호환자도 만든 글을 보낸다', async () => {
    const made = await withTpl({ month: monthText({ medicaid: [A], lineNotes: [] }) })
    expect(inItems((await press(made)).items, A)?.notes).toEqual([{ code: 'la247', text: MADE, ifEmpty: true }])
  })

  it('AC-18511.4: 고친 글만 작업 파일에 두고, [문구로 다시 만들기]나 만든 글과 같은 글은 고친 글을 지운다', async () => {
    const made = await withTpl()
    await note(made, A, 'la247', '고친 글')
    expect(savedMonth(made)?.drafts).toEqual({ [` note:${A}|LA247`]: '고친 글' })
    expect(await first(made, A)).toEqual({ code: 'la247', name: 'LA247', text: '고친 글', made: MADE })
    await remake(made, A)
    expect(savedMonth(made)?.drafts).toEqual({})
    expect(await first(made, A)).toMatchObject({ text: MADE, auto: true })
    made.sent.length = 0
    await note(made, A, 'la247', MADE) // 만든 글 그대로면 바뀐 것이 없다
    expect(savedMonth(made)).toBeNull()
    await note(made, A, 'la247', '고친 글')
    await note(made, A, 'la247', MADE)
    expect(savedMonth(made)?.drafts).toEqual({})
  })

  it('AC-18511.4: 만든 글을 모두 지우면 그 환자는 빈칸으로 남고(다시 불러와도) 보내지 않는다', async () => {
    const made = await withTpl()
    await note(made, A, 'la247', '  ')
    const saved = savedMonth(made)!
    expect(await first(made, A)).toEqual({ code: 'la247', name: 'LA247', text: '', made: MADE })
    expect(inItems((await press(made)).items, A)).not.toHaveProperty('notes')
    const again = await withTpl({ store: { drafts: saved.drafts } })
    expect((await first(again, A)).text).toBe('')
    await remake(again, A)
    expect(await first(again, A)).toMatchObject({ text: MADE, auto: true })
  })

  it('AC-18511.4 AC-18511.5: 비트에 이미 다른 글이 있으면 만들지도 보내지도 않고, [문구로 바꾸기]를 누르면 만든 글을 보낸다', async () => {
    const made = await withTpl({ month: monthText({ medicaid: [], lineNotes: [[A, 'LA247', '비트 글']] }) })
    expect(await first(made, A)).toEqual({ code: 'la247', name: 'LA247', text: '', inBit: '비트 글', made: MADE })
    const before = (await viewOf(made)).targets.extras!.notes
    await remake(made, A)
    expect(savedMonth(made)?.drafts).toEqual({ [` note:${A}|LA247`]: MADE })
    expect((await viewOf(made)).targets.extras!.notes).toBe(before + 1)
    expect(await first(made, A)).toEqual({ code: 'la247', name: 'LA247', text: MADE, inBit: '비트 글', made: MADE })
    expect(inItems((await press(made)).items, A)?.notes).toEqual([{ code: 'la247', text: MADE }])
  })

  it('AC-18511.4: 문구가 없는 처방의 [문구로 다시 만들기]는 아무것도 바꾸지 않는다', async () => {
    const made = await ready({ store: { drafts: { [` note:${A}|LA247`]: '쓴 글' } } })
    await remake(made, A)
    expect(made.sent).toEqual([])
    expect((await first(made, A)).text).toBe('쓴 글')
  })

  it('AC-18511.6: 고치는 중인 문구를 고른 환자로 채워 답하고, 그 처방이 없으면 다른 환자, 아무도 없으면 없다고 한다. 이름은 싣지 않는다', async () => {
    const month = monthText(NEW_FIELDS, (raw) => {
      for (const row of raw.s47) if (row['차트번호'] === CHART[NO_MEMO] && row['처방코드'] === 'LA247') row['처방코드'] = 'ZZ000'
    })
    const made = await withTpl({ month })
    let ask = 900
    const preview = async (visitKey: string | null, code: string) => {
      await tell(made, { type: 'notePreview', ask: ++ask, visitKey, code, name: '', tpl: '{처방명} 시행' })
      return made.posts.filter((m) => m.type === 'notePreview').at(-1)
    }
    expect(await preview(A, 'LA247')).toEqual({ type: 'notePreview', ask, who: 'this', text: 'LA247 시행' })
    expect(await preview(NO_MEMO, 'LA247')).toEqual({ type: 'notePreview', ask, who: 'other', text: 'LA247 시행' })
    expect(await preview(null, 'LA247')).toMatchObject({ who: 'other' })
    expect(await preview(A, 'ZZ999')).toEqual({ type: 'notePreview', ask, who: 'none', text: '' })
    expect(made.sent).toEqual([])
  })
})

describe('AC-19705.1 진료마다 저장(specs/phone-always)', { timeout: 60_000 }, () => {
  it('AC-19705.1: 특정내역을 쓰거나 상병을 고르면 그 진료의 내원번호를 visits로 싣는다(딸린 칸 열쇠가 아니다)', async () => {
    const made = await ready()
    await tell(made, { type: 'storeVisits', on: true })
    const visits = () => (savedMonth(made) as unknown as { visits?: string[] }).visits
    await note(made, A, 'LA247', '쓴 글')
    expect(visits()).toEqual([A])
    await made.jobs.fromPort({ type: 'sent', ticket: lastSend(made, 'store.save')!.ticket, ok: true })
    await choose(made, B, 'M5456')
    expect(visits()).toEqual([B])
  })
})
