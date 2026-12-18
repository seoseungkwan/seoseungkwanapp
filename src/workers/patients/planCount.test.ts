import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import { addDays, diffDays } from '@/lib/analytics/dates'
import { INJECTION_DEFAULTS } from '@/lib/patients/injections'
import type { DayExpect, InjectionItem, InjectionsPlan, PatientsRange, PatientsWorkerMessage, RecallHistory } from '@/types/patients'
import { createHandler } from './handler'
import { expectPieces, FOLLOWUP_DAYS, followupPlan, MAX_PIECE_DAYS, PAST_FOLLOWUP, pastPiece } from './plan'

// 정한 주사로 명단 만들기 · 지난 조각 이어 읽기 · 예정 인원 세기(specs/plan-count REQ-14902·14904·14905·14906).
// 가짜 포트와 가짜 비트로 Worker 메시지 전체를 부른다. 환자는 지어낸 값이다

const TODAY = '2026-12-14'
const RECENT: PatientsRange = { from: '2026-11-15', to: TODAY }
const PAST_1: PatientsRange = { from: '2026-10-15', to: '2026-11-14' }
const PAST_2: PatientsRange = { from: '2026-09-14', to: '2026-10-14' }
const PAST_3: PatientsRange = { from: '2026-08-14', to: '2026-09-13' }
const READ = 'E-PATIENTS-SETTINGS-READ'

type Visit = [date: string, ...lines: string[]]
type Patients = Record<string, Visit[]>
type Shot = [chart: string, date: string, code: string]
type Store = { v: 1; marks: Record<string, string>; recall: RecallHistory }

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

const inside = (date: string, { from, to }: PatientsRange) => date >= from && date <= to
const phone = (chart: string) => `010-0000-${chart.slice(-4)}`
const emptyStore = (over: Partial<RecallHistory> = {}, marks: Record<string, string> = {}): Store => ({
  v: 1,
  marks,
  recall: { from: '2026-05-01', readThrough: '2026-12-12', records: [], ...over },
})
const shot = (over: Partial<InjectionItem> = {}): InjectionItem => ({
  id: 'inj-1',
  enabled: true,
  label: '콘쥬란',
  codes: [{ code: 'CJ10', name: '콘쥬란주' }],
  words: ['콘쥬란'],
  times: 1,
  gapDays: 7,
  months: 3,
  ...over,
})
const settings = (...items: InjectionItem[]): InjectionsPlan => ({ ok: true, items })

/** 오실 분이 있는 날만, 다음 날짜 나눔(next) 없이(spec fu-weekday는 expectNext.test.ts가 본다) */
const counted = (days: readonly DayExpect[]) => days.filter((one) => one.visit + one.inject + one.therapy + one.due > 0).map(({ next: _next, ...rest }) => rest)

function harness(patients: Patients = {}, shots: Shot[] = []) {
  const posted: PatientsWorkerMessage[] = []
  const sent: { ticket: number; payload: string }[] = []
  const handler = createHandler({ post: (message) => posted.push(message as PatientsWorkerMessage) })
  handler.setPort({ postMessage: (message) => sent.push(message as { ticket: number; payload: string }) })
  let nextId = 0
  let nextAsk = 0

  type Type = PatientsWorkerMessage['type']
  const all = <T extends Type>(type: T) => posted.filter((m): m is Extract<PatientsWorkerMessage, { type: T }> => m.type === type)
  const last = <T extends Type>(type: T) => {
    const found = all(type).at(-1)
    if (!found) throw new Error(`메시지 없음: ${type}`)
    return found
  }

  // 가짜 비트: 그 기간의 내원 · 처방
  const bit = (kind: 'followup' | 'injection', { from, to }: PatientsRange) => {
    const visits = Object.entries(patients).flatMap(([chart, list]) =>
      list.flatMap(([date, ...lines], i) => (inside(date, { from, to }) ? lines.map((line) => [`${chart}-${i + 1}`, chart, `가상환자${chart}`, line, date]) : [])),
    )
    const given = shots.filter(([, date]) => inside(date, { from, to }))
    const injected = given.map(([chart, date]) => [`s-${chart}-${date}`, chart, `가상환자${chart}`, '3차', date])
    const charts = [...new Set(visits.map((row) => row[1]))]
    return {
      v: 1,
      kind,
      from,
      to,
      chart: [['내원번호', '차트번호', '환자명', '증상', '기록날짜'], ...(kind === 'followup' ? visits : injected)],
      rx:
        kind === 'followup'
          ? [['차트번호', '휴대폰'], ...charts.map((chart) => [chart, phone(chart)])]
          : [['처방코드', '차트번호', '처방일자', '휴대폰'], ...given.map(([chart, date, code]) => [code, chart, date, phone(chart)])],
    }
  }

  function deliver(id: string, value: unknown) {
    const text = JSON.stringify(value)
    handler.onPort({ type: 'chunk', id, seq: 0, data: text })
    handler.onPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') })
  }
  const newId = () => `req-${++nextId}`

  async function stored(contact: unknown) {
    const before = all('stored').length
    const id = newId()
    deliver(id, { contact })
    handler.onScreen({ type: 'stored', id })
    await until(() => all('stored').length > before, 'stored')
    return last('stored')
  }
  const plan = (injections?: unknown, today = TODAY) => {
    handler.onScreen({ type: 'plan', today, ...(injections === undefined ? {} : { injections }) })
    return last('plan')
  }
  async function piece(kind: 'followup' | 'injection', range: PatientsRange, reply: unknown = bit(kind, range)) {
    const id = newId()
    deliver(id, reply)
    handler.onScreen({ type: 'piece', id, kind, ...range })
    await until(() => all('piece').some((m) => m.id === id), 'piece')
  }
  const ok = (index: number) => handler.onPort({ type: 'sent', ticket: sent[index].ticket, ok: true })
  async function build() {
    const [views, saves] = [all('views').length, sent.length]
    handler.onScreen({ type: 'build', today: TODAY })
    await until(() => all('views').length > views || sent.length > saves, 'build')
    if (sent.length > saves) {
      ok(sent.length - 1)
      await until(() => all('views').length > views, 'views')
    }
    return last('views')
  }
  const saved = (index = sent.length - 1) => (JSON.parse(sent[index].payload) as { contact: Store }).contact

  // 지난 조각 하나: 스트림을 열고 알린 뒤 답을 기다린다
  async function past(range: PatientsRange, reply: unknown = bit('followup', range)) {
    const before = all('past').length
    const id = newId()
    deliver(id, reply)
    handler.onScreen({ type: 'past', id, ...range })
    await until(() => all('past').length > before, 'past')
    return last('past')
  }
  const ask = (...months: string[]) => {
    const number = ++nextAsk
    handler.onScreen({ type: 'expect', ask: number, months })
    const answer = last('expected')
    expect(answer.ask).toBe(number)
    return answer
  }
  const asked = (...months: string[]) => {
    const answer = ask(...months)
    if (!answer.ok) throw new Error(answer.code)
    return answer
  }
  // 모자란 조각을 다 읽고 다시 묻는다(화면이 하는 일)
  async function count(...months: string[]) {
    for (const range of asked(...months).need) await past(range)
    const answer = asked(...months)
    expect(answer.need).toEqual([])
    return answer.months
  }
  // 명단(저장 → plan → 조각 → build). 지난 조각은 읽지 않는다
  async function open({ store = emptyStore(), injections }: { store?: unknown; injections?: unknown } = {}) {
    await stored(store)
    const planned = plan(injections)
    for (const range of planned.followup) await piece('followup', range)
    for (const range of planned.recall ?? []) await piece('injection', range)
    return build()
  }
  const listed = (filters: object = {}) => {
    handler.onScreen({ type: 'filter', tool: 'followup', filters: { kind: '', includeCond: false, includePast: false, ...filters } })
    const answer = last('filtered')
    if (answer.tool !== 'followup') throw new Error('다른 도구')
    return answer
  }
  const mark = (key: string) => {
    handler.onScreen({ type: 'mark', key, on: true, today: TODAY })
    return saved()
  }
  return { handler, posted, sent, all, last, bit, deliver, newId, stored, plan, piece, build, ok, saved, past, ask, asked, count, open, listed, mark }
}

const rowsOf = (message: Extract<PatientsWorkerMessage, { type: 'views' }>) => message.followup!.rows.map((row) => [row.chart, row.next, row.plan])

describe('AC-14905.1 지난 조각 계획', () => {
  it('AC-14905.1 plan 답에 최근 30일 바로 앞 31일짜리 둘이 있고 모두 92일이다', () => {
    const { plan } = harness()
    expect(plan()).toEqual({ type: 'plan', followup: [RECENT], recall: null, past: [PAST_1, PAST_2] })
    expect(PAST_FOLLOWUP).toBe(2)
    expect(diffDays(PAST_2.from, TODAY) + 1).toBe(92)
    expect(pastPiece(TODAY, 3)).toEqual(PAST_3)
  })

  it.each(['2026-01-01', '2026-03-01', '2026-12-31', '2028-03-01'])('AC-14905.1 어느 날이든 빈틈 · 겹침이 없고 31일이다(%s)', (today) => {
    let next = followupPlan(today)[0]
    expect(diffDays(next.from, today) + 1).toBe(FOLLOWUP_DAYS)
    for (let k = 1; k <= 5; k++) {
      const piece = pastPiece(today, k)
      expect(piece.to).toBe(addDays(next.from, -1))
      expect(diffDays(piece.from, piece.to) + 1).toBe(MAX_PIECE_DAYS)
      next = piece
    }
  })
})

describe('AC-14905.2 31일 넘게 앞에 잡은 예정도 나온다', () => {
  const patients: Patients = {
    '900001': [['2026-12-08', '1주뒤 주사']], // 최근
    '900002': [['2026-10-20', '8주뒤 f/u'], ['2026-12-01', 'PT']], // 12-15, 최근에는 물리치료만
    '900003': [['2026-09-22', '12주뒤 주사']], // 12-15
    '900004': [['2026-10-20', '2주뒤 주사']], // 지난 예정
    '900005': [['2026-10-20', '9주뒤 아프면 재내원']], // 조건부
    '900006': [['2026-10-20', '추후 재내원']], // 날짜 미정
    '900007': [['2026-12-02', '추후 재내원']],
    '900008': [['2026-11-20', '1주뒤 f/u']], // 최근의 지난 예정
    '900009': [['2026-10-20', '8주뒤 f/u'], ['2026-12-01', '4주뒤 f/u']], // 새 날짜로 옮김
  }

  it('AC-14905.1 AC-14905.2 먼저 최근 30일로 보이고, 둘이 다 오면 92일로 다시 만들어 views를 또 보낸다', async () => {
    const h = harness(patients)
    const first = await h.open()
    expect(first.followup!.full).toBeUndefined()
    expect(rowsOf(first)).toEqual([['900008', '2026-11-27', '예정'], ['900001', '2026-12-15', '예정'], ['900009', '2026-12-29', '예정']])
    expect(first.followup!.undecided.map((row) => row.chart)).toEqual(['900007'])

    expect(await h.past(PAST_1)).toMatchObject({ type: 'past', ...PAST_1, ok: true })
    expect(h.all('views')).toHaveLength(1) // 하나만으로는 다시 만들지 않는다
    expect(await h.past(PAST_2)).toMatchObject({ type: 'past', ...PAST_2, ok: true })
    expect(h.all('views')).toHaveLength(2)

    const full = h.last('views')
    expect(full.followup!.full).toBe(true)
    expect(rowsOf(full)).toEqual([
      ['900008', '2026-11-27', '예정'],
      ['900001', '2026-12-15', '예정'],
      ['900002', '2026-12-15', '예정'],
      ['900003', '2026-12-15', '예정'],
      ['900009', '2026-12-29', '예정'],
    ])
    expect(full.followup!.undecided.map((row) => row.chart)).toEqual(['900007'])
    expect(full.followup!.rows.find((row) => row.chart === '900003')).toMatchObject({ lastVisit: '2026-09-22', phone: phone('900003'), visitKind: '주사' })
    expect(full.followup!.read).toEqual(RECENT)
    expect(full.recall).toEqual(first.recall)
    expect(full.counts!.followup_left).toBe(3) // 내일 오실 분
  })

  it('AC-14905.2 고르기 · 복사 · 엑셀 · 리비짓 · 구글 예약 명단이 모두 같은 명단을 본다', async () => {
    const h = harness(patients)
    await h.open()
    const tomorrow = { from: '2026-12-15', to: '2026-12-15' }
    const appt = { id: 'a1', start: 600, len: 30, name: '가상환자900003', chart: '900003', kindName: '도수', staffMark: null, cancelled: false }
    h.handler.onScreen({ type: 'gcal-list', ask: 1, day: '2026-12-15', appts: [appt] })
    expect(h.last('gcal-view')).toMatchObject({ ok: true, view: { rows: [{ fu: false, phone: '' }] } })
    expect(h.listed(tomorrow).rows).toHaveLength(1)
    await h.past(PAST_1)
    await h.past(PAST_2)
    const answer = h.listed(tomorrow)
    expect(answer.rows.map((row) => row.chart)).toEqual(['900001', '900002', '900003'])
    expect(answer.copy.list.split('\n')).toHaveLength(3)
    expect(h.last('gcal-view')).toMatchObject({ ok: true, view: { rows: [{ fu: true, phone: '01000000003' }] } })
    h.handler.onScreen({ type: 'excel', ask: 7, tool: 'followup', filters: { kind: '', includeCond: false, includePast: false, ...tomorrow } })
    await until(() => h.all('excel').length > 0, 'excel')
    expect(h.last('excel')).toMatchObject({ ok: true, count: 3 })
    const key = h.last('views').followup!.rows.find((row) => row.chart === '900003')!.key
    h.handler.onScreen({ type: 'revisit-mark', keys: [`v|${key}`], on: true, today: TODAY })
    expect(h.saved().marks).toHaveProperty([`v|${key}`], TODAY)
  })

  it('AC-14905.1 명단은 지난 조각을 기다리지 않는다', async () => {
    const h = harness(patients)
    await h.stored(emptyStore())
    h.plan()
    h.handler.onScreen({ type: 'past', id: 'never', ...PAST_1 }) // 답이 오지 않는 조각
    await h.piece('followup', RECENT)
    await h.piece('injection', { from: '2026-12-01', to: TODAY })
    expect((await h.build()).followup!.rows).toHaveLength(3)
  })

  it('AC-14905.2 명단보다 먼저 다 와 있으면 처음부터 92일 명단이다', async () => {
    const h = harness(patients)
    await h.stored(emptyStore())
    h.plan()
    await h.past(PAST_2)
    await h.past(PAST_1)
    expect(h.all('views')).toHaveLength(0)
    await h.piece('followup', RECENT)
    await h.piece('injection', { from: '2026-12-01', to: TODAY })
    const views = await h.build()
    expect(views.followup!.full).toBe(true)
    expect(views.followup!.rows).toHaveLength(5)
  })

  it('AC-14905.2 하나를 못 읽으면 번호로 답하고 명단은 그대로다. 다시 읽으면 이어진다', async () => {
    const h = harness(patients)
    await h.open()
    await h.past(PAST_1)
    h.handler.onScreen({ type: 'past', ...PAST_2, code: 'E-HELPER-DB' })
    expect(h.last('past')).toMatchObject({ type: 'past', ...PAST_2, ok: false, code: 'E-HELPER-DB' })
    expect(await h.past(PAST_2, { ...h.bit('followup', PAST_2), rx: [['없는칸']] })).toMatchObject({ ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    const broken = [['내원번호', '차트번호', '환자명', '증상', '기록날짜'], ['', '900003', '가상환자', 'PT', '2026-09-22']]
    expect(await h.past(PAST_2, { ...h.bit('followup', PAST_2), chart: broken })).toMatchObject({ ok: false, code: 'E-PATIENTS-SOURCE' })
    expect(h.all('views')).toHaveLength(1)
    expect(h.listed().rows).toHaveLength(2)
    expect(await h.past(PAST_2)).toMatchObject({ ok: true })
    expect(h.last('views').followup!.full).toBe(true)
  })

  it('AC-14905.2 이번 명단의 조각이 아닌 기간 · 틀린 기간은 받지 않는다', async () => {
    const h = harness(patients)
    h.handler.onScreen({ type: 'past', id: 'x', ...PAST_1 })
    expect(h.last('past')).toMatchObject({ ok: false, code: 'E-BRIDGE-REJECTED' })
    await h.open()
    for (const range of [{ from: '2026-10-01', to: '2026-10-31' }, { from: PAST_2.from, to: PAST_1.to }, { from: 'a', to: 'b' }, pastPiece(TODAY, 60)]) {
      h.handler.onScreen({ type: 'past', id: 'x', ...range })
      expect(h.last('past')).toMatchObject({ ...range, ok: false, code: 'E-BRIDGE-REJECTED' })
    }
    expect(() => h.handler.onScreen({ type: 'past', from: 1, to: null })).not.toThrow()
  })

  it('AC-14905.2 새 읽기(plan · reload)는 지난 조각을 비우고, 앞 읽기의 늦은 조각을 쓰지 않는다', async () => {
    const h = harness(patients)
    await h.open()
    await h.past(PAST_1)
    await h.past(PAST_2)
    await h.open() // plan부터 다시
    expect(h.last('views').followup!.full).toBeUndefined()
    await h.past(PAST_1)
    expect(h.last('views').followup!.full).toBeUndefined()

    const views = h.all('views').length
    h.handler.onScreen({ type: 'past', id: 'late', ...PAST_2 })
    h.handler.onScreen({ type: 'reload' })
    h.deliver('late', h.bit('followup', PAST_2))
    await settle()
    expect(h.last('past')).toMatchObject({ id: 'late', ok: false })
    expect(h.all('views')).toHaveLength(views)
    await h.open()
    expect(h.last('views').followup!.full).toBeUndefined()
    expect(h.asked('2026-12').need).toEqual([PAST_3, PAST_2, PAST_1])
  })

  it('AC-14905.2 최근 30일 조각을 다시 받으면 92일 명단과 예정 인원도 새 조각으로 만든다', async () => {
    const h = harness(patients)
    await h.open()
    await h.past(PAST_1)
    await h.past(PAST_2)
    expect(h.asked('2027-01').months[0].days).toEqual([])
    const again = harness({ ...patients, '900001': [['2026-12-08', '4주뒤 주사']] })
    await h.piece('followup', RECENT, again.bit('followup', RECENT))
    const views = await h.build()
    expect(views.followup!.full).toBe(true)
    expect(views.followup!.rows.find((row) => row.chart === '900001')!.next).toBe('2027-01-05')
    expect(h.asked('2027-01').months[0].days).toEqual([{ day: '2027-01-05', visit: 0, inject: 1, therapy: 0, due: 0, came: 0, missed: 0, late: 0 }])
  })

  it('AC-14905.2 기록 저장을 기다리는 사이 지난 조각이 다 와도 views는 저장 답 뒤에 한 번, 92일 명단으로 간다', async () => {
    const h = harness(patients, [['900010', '2026-12-05', 'A32']])
    await h.stored(emptyStore())
    h.plan()
    await h.piece('followup', RECENT)
    await h.piece('injection', { from: '2026-12-01', to: TODAY })
    h.handler.onScreen({ type: 'build', today: TODAY })
    await until(() => h.sent.length > 0, 'send')
    await h.past(PAST_1)
    await h.past(PAST_2)
    expect(h.all('views')).toHaveLength(0)
    h.ok(0)
    expect(h.all('views')).toHaveLength(1)
    expect(h.last('views').followup).toMatchObject({ full: true, marksLoaded: true })
    expect(h.last('views').followup!.rows).toHaveLength(5)
  })

  it('AC-14905.2 저장을 못 불러왔어도 92일 명단이 나온다(표시만 없다)', async () => {
    const h = harness(patients)
    h.plan()
    h.handler.onScreen({ type: 'stored', code: 'E-STORE-FAILED' })
    await h.piece('followup', RECENT)
    await h.build()
    await h.past(PAST_1)
    await h.past(PAST_2)
    expect(h.last('views')).toMatchObject({ codes: { recall: 'E-STORE-FAILED' }, counts: null, followup: { full: true, marksLoaded: false } })
    expect(h.last('views').followup!.rows).toHaveLength(5)
  })

  it('AC-14905.2 같은 분의 전화가 읽는 사이 바뀌었어도 멈추지 않고 최근 번호를 쓴다', async () => {
    const h = harness({ '900001': [['2026-10-20', '8주뒤 f/u'], ['2026-12-01', 'PT']] })
    await h.open()
    await h.past(PAST_1, { ...h.bit('followup', PAST_1), rx: [['차트번호', '휴대폰'], ['900001', '010-0000-9999']] })
    await h.past(PAST_2)
    expect(h.last('views').followup!.rows).toMatchObject([{ chart: '900001', next: '2026-12-15', phone: phone('900001') }])
  })
})

describe('AC-14905.4 다 읽기 전에는 F/U 표시를 지우지 않는다', () => {
  const patients: Patients = { '900001': [['2026-12-08', '1주뒤 주사']], '900003': [['2026-09-22', '12주뒤 주사']] }
  const NEAR = 'f|900001-1|900001|2026-12-15'
  const FAR = 'f|900003-1|900003|2026-12-15'
  const GONE = 'f|900099-1|900099|2026-08-01'
  const marks = { [FAR]: '2026-12-13', [`v|${FAR}`]: '2026-12-13', [GONE]: '2026-11-30', [`v|${GONE}`]: '2026-11-30' }

  it('AC-14905.4 멀리 잡힌 예정에 해 둔 연락함 · 리비짓에 넣음이 남고, 다 읽은 뒤에는 명단에 없는 것만 지운다', async () => {
    const h = harness(patients)
    await h.open({ store: emptyStore({}, marks) })
    expect(h.mark(NEAR).marks).toEqual({ ...marks, [NEAR]: TODAY })
    h.ok(h.sent.length - 1)
    await h.past(PAST_1)
    expect(h.mark(NEAR).marks).toEqual({ ...marks, [NEAR]: TODAY })
    h.ok(h.sent.length - 1)
    await h.past(PAST_2)
    expect(h.last('views').followup!.rows.map((row) => [row.key, row.contacted, row.revisit])).toEqual([[NEAR, true, false], [FAR, true, true]])
    expect(h.mark(NEAR).marks).toEqual({ [FAR]: '2026-12-13', [`v|${FAR}`]: '2026-12-13', [NEAR]: TODAY })
  })

  it('AC-14905.4 정기 주사 표시는 지금처럼 명단에 없으면 지운다', async () => {
    const h = harness(patients)
    await h.open({ store: emptyStore({}, { 'r|cartilage|900099|2026-01-01': '2026-01-01' }) })
    expect(h.mark(NEAR).marks).toEqual({ [NEAR]: TODAY })
  })
})

describe('AC-14904.1 화면이 실어 보낸 주사', () => {
  const patients: Patients = { '900001': [['2026-12-08', '1주뒤 콘쥬란']], '900002': [['2026-12-08', '콘쥬란 1차']], '900003': [['2026-12-08', '1주뒤 f/u']] }
  const shots: Shot[] = [['900004', '2026-12-05', 'A49'], ['900005', '2026-09-20', 'CJ10']]

  it('AC-14904.1 AC-14902.4 F/U와 정기 주사가 모두 그 값을 쓴다', async () => {
    const h = harness(patients, shots)
    const views = await h.open({ injections: settings(shot({ times: 3 })) })
    expect(views.followup!.rows.map((row) => [row.chart, row.next, row.visitKind])).toEqual([
      ['900001', '2026-12-15', '주사'],
      ['900002', '2026-12-15', '주사'],
      ['900003', '2026-12-15', 'F/U'],
    ])
    expect(views.recall!.rows.map((row) => [row.ruleId, row.label, row.chart, row.due])).toEqual([['inj-1', '콘쥬란', '900005', '2026-12-20']])
  })

  it('AC-14904.1 싣지 않으면 기본값이다', async () => {
    const h = harness(patients, shots)
    const views = await h.open()
    expect(views.followup!.rows.map((row) => [row.chart, row.visitKind])).toEqual([['900001', 'F/U'], ['900003', 'F/U']])
    expect(views.recall!.rows.map((row) => [row.ruleId, row.chart])).toEqual([['cartilage', '900004']])
  })

  it('AC-14902.4 병원 이름으로 주사가 된 줄은 [주사만] · 복사 글 · 엑셀에서도 주사다', async () => {
    const h = harness({ ...patients, '900006': [['2026-12-09', '추후 콘쥬란 재내원']] })
    await h.open({ injections: settings(shot({ times: 3 })) })
    const only = h.listed({ kind: '주사' })
    expect(only.rows.map((row) => row.chart)).toEqual(['900001', '900002'])
    expect(only.undecided.map((row) => row.chart)).toEqual(['900006'])
    expect(h.listed({ kind: 'F/U' }).rows.map((row) => row.chart)).toEqual(['900003'])
    expect(h.listed({ kind: 'F/U' }).undecided).toEqual([])
    // 복사 글: 그 날 안에서 주사가 먼저이고 F/U 줄만 'fu'다
    const lines = h.listed().copy.list.split('\n').map((line) => line.split('\t'))
    expect(lines.map((cells) => [cells[0], cells[3]])).toEqual([['가상환자900001', ''], ['가상환자900002', ''], ['가상환자900003', 'fu']])
    h.handler.onScreen({ type: 'excel', ask: 1, tool: 'followup', filters: { kind: '주사', includeCond: false, includePast: false } })
    await until(() => h.all('excel').length > 0, 'excel')
    expect(h.last('excel')).toMatchObject({ ok: true, count: 2 })
  })

  it('AC-14904.2 값을 못 읽으면 F/U는 기본 낱말로 나오고 정기 주사만 그 번호로 멈추며 PC 저장을 고치지 않는다', async () => {
    const records = [{ chart: '900007', name: '가상환자900007', date: '2026-12-02', codes: ['CJ10'], text: '3차', phone: '' }]
    const asked = { codes: ['CJ10'], from: '2026-08-01' }
    const marks = { 'r|inj-1|900007|2027-03-02': '2026-12-12' }
    const h = harness(patients, shots)
    await h.stored(emptyStore({ records, asked }, marks))
    expect(h.plan({ ok: false, code: READ })).toEqual({ type: 'plan', followup: [RECENT], recall: [], past: [PAST_1, PAST_2] })
    await h.piece('followup', RECENT)
    const views = await h.build()
    expect(views.followup!.rows.map((row) => [row.chart, row.visitKind])).toEqual([['900001', 'F/U'], ['900003', 'F/U']])
    expect([views.recall, views.codes, views.counts]).toEqual([null, { recall: READ }, null])
    expect(h.sent).toEqual([])
    const saved = h.mark('f|900001-1|900001|2026-12-15')
    expect(saved.recall).toEqual({ from: '2026-05-01', readThrough: '2026-12-12', records, asked })
    expect(saved.marks).toEqual({ ...marks, 'f|900001-1|900001|2026-12-15': TODAY })
  })

  it.each([
    ['번호 모양이 아님', { ok: false, code: '환자 이름' }],
    ['주사 모양이 틀림', { ok: true, items: [{ id: 'x' }] }],
    ['모양이 아님', 'items'],
    ['null', null],
  ])('AC-14904.2 틀린 값을 기본값으로 바꾸지 않는다: %s', async (_why, injections) => {
    const h = harness(patients, shots)
    const views = await h.open({ injections })
    expect(views.followup).not.toBeNull()
    expect([views.recall, views.codes.recall]).toEqual([null, 'E-BRIDGE-REJECTED'])
    expect(h.sent).toEqual([])
  })

  it('AC-14904.1 빈 목록이면 정기 주사 명단이 비고 모은 기록은 그대로다', async () => {
    const records = [{ chart: '900007', name: '가상환자900007', date: '2026-12-02', codes: ['A49'], text: '3차', phone: '' }]
    const h = harness(patients, shots)
    const views = await h.open({ store: emptyStore({ records }), injections: settings() })
    expect(views.recall!.rows).toEqual([])
    expect(h.mark('f|900001-1|900001|2026-12-15').recall.records).toEqual(records)
  })
})

describe('AC-14904.3 코드를 바꾸면 처음부터 다시 읽는다', () => {
  const shots: Shot[] = [['900004', '2026-06-05', 'A49'], ['900005', '2026-06-20', 'CJ10'], ['900006', '2026-12-05', 'A32']]
  const items = settings(...INJECTION_DEFAULTS, shot({ months: 6 }))
  const records = [
    { chart: '900003', name: '가상환자900003', date: '2025-02-03', codes: ['A49'], text: '3차', phone: '' },
    { chart: '900004', name: '가상환자900004', date: '2026-06-05', codes: ['A49'], text: '3차', phone: '' },
  ]
  const store = emptyStore({ from: '2025-01-01', records })

  it('AC-14904.3 처음부터 읽는 동안에도 실패해도 앞 기록이 저장에 그대로 있고, 다음에 또 처음부터다', async () => {
    const h = harness({ '900001': [['2026-12-08', '1주뒤 주사']] }, shots)
    await h.stored(store)
    const ranges = h.plan(items).recall!
    expect(ranges[0].from).toBe('2026-05-01')
    expect(ranges).toHaveLength(8)
    await h.piece('followup', RECENT)
    for (const range of ranges.slice(0, 4)) await h.piece('injection', range)
    h.handler.onScreen({ type: 'piece', kind: 'injection', ...ranges[4], code: 'E-HELPER-DB' })
    const views = await h.build()
    expect([views.recall, views.codes]).toEqual([null, { recall: 'E-HELPER-DB' }])
    expect(h.sent).toEqual([]) // 반쪽을 저장하지 않는다
    expect(h.mark('f|900001-1|900001|2026-12-15').recall).toEqual(store.recall)
    h.ok(0)
    expect(h.plan(items).recall).toEqual(ranges)
  })

  it('AC-14904.3 다 읽으면 새 코드의 기록이 모이고 다음부터는 이어 읽는다', async () => {
    const h = harness({ '900001': [['2026-12-08', '1주뒤 주사']] }, shots)
    const views = await h.open({ store, injections: items })
    const rows = views.recall!.rows.map((row) => [row.chart, row.label])
    expect(rows).toEqual([['900003', '연골주사'], ['900004', '연골주사'], ['900005', '콘쥬란'], ['900006', '비타민D']])
    const { recall } = h.saved()
    expect(recall.asked).toEqual({ codes: ['A32', 'A49', 'CJ10'], from: '2026-05-01' })
    expect(recall.records.map((r) => r.chart)).toEqual(['900003', '900004', '900005', '900006'])

    const again = harness({}, shots)
    await again.stored(h.saved())
    expect(again.plan(items).recall).toEqual([{ from: '2026-12-01', to: TODAY }])
  })
})

describe('AC-14906 예정 인원 묻기', () => {
  const patients: Patients = {
    '900001': [['2026-12-08', '1주뒤 주사']],
    '900002': [['2026-10-20', '8주뒤 f/u'], ['2026-12-01', 'PT']],
    '900003': [['2026-09-22', '12주뒤 주사', '16주뒤 f/u']],
    '900004': [['2026-09-10', '12주뒤 f/u']], // 12-03
    '900005': [['2026-11-02', '1주뒤 주사'], ['2026-11-09', 'TPI']],
    '900006': [['2026-12-08', '1주뒤 아프면 재내원']],
  }
  const shots: Shot[] = [['900001', '2026-09-20', 'A32'], ['900007', '2026-09-20', 'A32'], ['900008', '2026-09-13', 'A32']]

  it('AC-14906.5 모자란 기간을 오래된 것부터 알리고, 읽은 조각은 다시 부르지 않으며, 다 있는 달만 준다', async () => {
    const h = harness(patients)
    await h.open()
    expect(h.asked('2026-12')).toMatchObject({ today: TODAY, months: [], need: [PAST_3, PAST_2, PAST_1] })
    expect(h.asked('2027-01').need).toEqual([PAST_2, PAST_1])
    await h.past(PAST_1)
    await h.past(PAST_2)
    const both = h.asked('2026-12', '2027-01', '2026-12')
    expect(both.need).toEqual([PAST_3])
    expect(both.months).toEqual([{ month: '2027-01', days: [{ day: '2027-01-12', visit: 1, inject: 0, therapy: 0, due: 0, came: 0, missed: 0, late: 0 }] }])
    await h.past(PAST_3)
    expect(h.asked('2026-12', '2027-01').months.map((one) => one.month)).toEqual(['2026-12', '2027-01'])
    expect(h.asked('2026-11').need).toEqual([pastPiece(TODAY, 4)])
  })

  it('AC-14906.5 필요한 조각은 모두 31일 이하이고 이어져 있다. 오래된 달은 그 달까지만 읽는다', () => {
    expect(expectPieces(['2026-12'], TODAY)).toEqual([PAST_3, PAST_2, PAST_1, RECENT])
    for (const month of ['2023-12', '2025-03', '2026-11', '2027-12']) {
      const pieces = expectPieces([month], TODAY)
      expect(pieces.length).toBeLessThanOrEqual(6)
      pieces.forEach((piece, i) => {
        expect(diffDays(piece.from, piece.to) + 1).toBeLessThanOrEqual(MAX_PIECE_DAYS)
        if (i) expect(piece.from).toBe(addDays(pieces[i - 1].to, 1))
      })
    }
    expect(expectPieces(['2025-03'], TODAY).at(-1)!.to < '2025-05-02').toBe(true)
  })

  it('AC-14906.1 AC-14906.2 AC-14906.4 날마다의 수. 내일의 수는 F/U 명단의 사람 수와 같다', async () => {
    const h = harness(patients)
    await h.open()
    await h.past(PAST_1)
    await h.past(PAST_2)
    const [december, november] = await h.count('2026-12', '2026-11')
    // 진료만 본 날 · 다음 날짜 나눔(next)은 expectNext.test.ts가 본다(spec fu-weekday)
    expect(december.days.some((one) => one.next !== undefined)).toBe(true)
    expect(counted(december.days)).toEqual([
      { day: '2026-12-03', visit: 1, inject: 0, therapy: 0, due: 0, came: 0, missed: 1, late: 0 },
      { day: '2026-12-15', visit: 1, inject: 2, therapy: 0, due: 0, came: 0, missed: 0, late: 0 },
    ])
    expect(counted(november.days)).toEqual([{ day: '2026-11-09', visit: 0, inject: 1, therapy: 0, due: 0, came: 1, missed: 0, late: 0 }])
    expect(new Set(h.listed({ from: '2026-12-15', to: '2026-12-15' }).rows.map((row) => row.chart)).size).toBe(3)
  })

  it('AC-14906.5 어느 달과 함께 묻든, 조각을 더 읽은 뒤에도 같은 날은 같은 수다', async () => {
    const h = harness(patients)
    await h.open()
    const alone = await h.count('2026-12')
    await h.count('2026-08', '2026-11', '2027-01')
    expect(h.asked('2027-01', '2026-12', '2026-11').months.find((one) => one.month === '2026-12')).toEqual(alone[0])
  })

  it('AC-14906.6 정기 주사를 다시 맞을 때인 분은 명단과 같은 수다', async () => {
    const h = harness(patients, shots)
    const views = await h.open({ store: emptyStore({ from: null, readThrough: null }) })
    expect(views.recall!.rows.map((row) => [row.chart, row.due])).toEqual([['900008', '2026-12-13'], ['900001', '2026-12-20'], ['900007', '2026-12-20']])
    const [december] = await h.count('2026-12')
    expect(december.days.filter((one) => one.due > 0)).toEqual([{ day: '2026-12-20', visit: 0, inject: 0, therapy: 0, due: 2, came: 0, missed: 0, late: 0 }])
  })

  it('AC-14906.6 이미 센 달이어도 정기 주사 명단이 새로 나오면 그 수로 답한다', async () => {
    const h = harness(patients, shots)
    await h.stored(emptyStore({ from: null, readThrough: null }))
    const ranges = h.plan().recall!
    await h.piece('followup', RECENT)
    await h.build() // 정기 주사 조각이 없어 그 명단이 없다
    const due = (months: { days: { due: number }[] }[]) => months[0].days.reduce((sum, one) => sum + one.due, 0)
    expect(due(await h.count('2026-12'))).toBe(0)
    for (const range of ranges) await h.piece('injection', range)
    await h.build()
    expect(due(h.asked('2026-12').months)).toBe(2)
    expect(h.asked('2026-12').months).toEqual(h.asked('2026-12').months)
  })

  it('AC-14902.2 AC-14906.3 정한 이름의 주사로 세고, 새 읽기에서 바뀐 이름이 바로 쓰인다', async () => {
    const h = harness({ '900001': [['2026-12-08', '1주뒤 콘쥬란']] })
    await h.open()
    expect(counted((await h.count('2026-12'))[0].days)).toMatchObject([{ day: '2026-12-15', visit: 1, inject: 0 }])
    await h.open({ injections: settings(shot()) })
    expect(counted((await h.count('2026-12'))[0].days)).toMatchObject([{ day: '2026-12-15', visit: 0, inject: 1 }])
  })

  it('AC-14906.5 F/U 조각을 못 읽었으면 그 조각도 모자란 것으로 알리고, 읽으면 센다', async () => {
    const h = harness(patients)
    await h.stored(emptyStore())
    h.plan()
    h.handler.onScreen({ type: 'piece', kind: 'followup', ...RECENT, code: 'E-HELPER-DB' })
    await h.build()
    expect(h.asked('2027-01').need).toEqual([PAST_2, PAST_1, RECENT])
    expect((await h.count('2027-01'))[0].days).toMatchObject([{ day: '2027-01-12', visit: 1 }])
  })

  it('AC-14906.5 아직 읽기 전이거나 달이 틀리면 번호로 답하고, 물은 번호가 없으면 답하지 않는다', async () => {
    const h = harness(patients)
    expect(h.ask('2026-12')).toMatchObject({ ok: false, code: 'E-BRIDGE-REJECTED' })
    await h.open()
    for (const months of [['2026-13'], ['2026-12-01'], ['2023-11'], ['2028-01']]) expect(h.ask(...months), months[0]).toMatchObject({ ok: false, code: 'E-BRIDGE-REJECTED' })
    expect(h.ask('2023-12')).toMatchObject({ ok: true })
    expect(h.ask('2027-12')).toMatchObject({ ok: true })
    expect(h.asked()).toMatchObject({ months: [], need: [] })
    const answers = h.all('expected').length
    h.handler.onScreen({ type: 'expect', months: ['2026-12'] })
    h.handler.onScreen({ type: 'expect', ask: 'a', months: ['2026-12'] })
    expect(h.all('expected')).toHaveLength(answers)
    h.handler.onScreen({ type: 'expect', ask: 99, months: 'x' })
    expect(h.last('expected')).toMatchObject({ ask: 99, ok: false })
  })

  it('AC-14906.1 답에는 날짜와 수만 있다: 이름 · 차트번호 · 전화 · 차트 글이 없다', async () => {
    const h = harness(patients, shots)
    await h.open()
    await h.count('2026-12', '2026-11', '2027-01')
    const answers = [...h.all('expected'), ...h.all('past')]
    const allowed = /^(?:expected|past|req-\d+|\d{4}-\d{2}(?:-\d{2})?)$/
    const keys = new Set(['type', 'ask', 'ok', 'id', 'today', 'months', 'month', 'days', 'day', 'visit', 'inject', 'therapy', 'due', 'came', 'missed', 'late', 'next', 'seen', 'got', 'gap', 'need', 'from', 'to'])
    const walk = (value: unknown) => {
      if (typeof value === 'string') expect(value).toMatch(allowed)
      else if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
          expect(keys.has(key), key).toBe(true)
          walk(inner)
        }
      } else expect(['number', 'boolean']).toContain(typeof value)
    }
    answers.forEach(walk)
    const text = JSON.stringify(answers)
    for (const secret of ['가상환자', '9000', '010-', '주사', 'f/u']) expect(text).not.toContain(secret)
  })
})

// ── 이름 명단(specs/fu-missed REQ-15502 · 15503) ─────────────

describe('예정 인원의 이름 명단 (fu-missed)', () => {
  const people: Patients = {
    '900001': [['2026-11-26', '1주뒤 주사'], ['2026-12-03', '주사 시행']],
    '900002': [['2026-11-26', '1주뒤 f/u'], ['2026-12-10', '호전됨']],
    '900003': [['2026-11-26', '1주뒤 f/u']],
    '900004': [['2026-10-05', '10주뒤 주사']], // 12월 14일: F/U 30일 밖에서 적은 예정
    '900005': [['2026-10-01', '2주뒤 f/u'], ['2026-11-20', '호전됨']],
  }
  const askPeople = (h: ReturnType<typeof harness>, from: string, to = from, ask = 7) => {
    h.handler.onScreen({ type: 'people', ask, from, to })
    return h.last('people')
  }
  const rowsOf = (h: ReturnType<typeof harness>, from: string, to = from) => {
    const reply = askPeople(h, from, to)
    if (!reply.ok || !reply.rows) throw new Error('명단 없음')
    return reply.rows
  }
  const ready = async (marks: Record<string, string> = {}) => {
    const h = harness(people)
    await h.open({ store: emptyStore({}, marks) })
    for (const range of [PAST_1, PAST_2, PAST_3]) await h.past(range)
    return h
  }

  it('AC-15502.2 줄에 이름 · 전화 · 구분 · 왔는지 · 앞 진료 · 근거 · 연락함이 있다', async () => {
    const h = await ready()
    const rows = rowsOf(h, '2026-12-03')
    expect(rows.map((row) => [row.chart, row.state, row.cameOn])).toEqual([['900003', 'missed', null], ['900002', 'late', '2026-12-10'], ['900001', 'came', '2026-12-03']])
    expect(rows[0]).toEqual({
      key: 'f|900003-1|900003|2026-12-03',
      chart: '900003',
      name: '가상환자900003',
      phone: phone('900003'),
      day: '2026-12-03',
      kind: 'visit',
      state: 'missed',
      cameOn: null,
      lastVisit: '2026-11-26',
      evidence: '1주뒤 f/u',
      contacted: false,
    })
  })

  it('AC-15502.1 날마다의 줄 수가 expected의 수와 같다', async () => {
    const h = await ready()
    const [december] = await h.count('2026-12')
    const rows = rowsOf(h, '2026-12-01', '2026-12-31')
    for (const one of december.days) {
      const mine = rows.filter((row) => row.day === one.day)
      expect([mine.length, mine.filter((row) => row.state === 'came').length, mine.filter((row) => row.state === 'missed' || row.state === 'late').length], one.day).toEqual([one.visit + one.inject, one.came, one.missed])
    }
    expect(rows).toHaveLength(december.days.reduce((sum, one) => sum + one.visit + one.inject, 0))
  })

  it('AC-15502.4 기록을 다 안 읽었으면 rows가 null이고, 다 읽으면 명단이 온다. 틀린 기간은 번호로 답한다', async () => {
    const h = harness(people)
    expect(askPeople(h, '2026-12-03')).toMatchObject({ ok: false, code: 'E-BRIDGE-REJECTED' })
    await h.open()
    expect(askPeople(h, '2026-12-03')).toEqual({ type: 'people', ask: 7, ok: true, rows: null })
    for (const range of [PAST_1, PAST_2, PAST_3]) await h.past(range)
    expect(rowsOf(h, '2026-12-03')).toHaveLength(3)
    for (const [from, to] of [['2026-12-04', '2026-12-03'], ['2026-12', '2026-12-03'], ['2023-10-01', '2023-10-02'], ['2026-11-01', '2027-01-31']]) {
      expect(askPeople(h, from, to), `${from}~${to}`).toMatchObject({ ok: false, code: 'E-BRIDGE-REJECTED' })
    }
    const before = h.all('people').length
    h.handler.onScreen({ type: 'people', from: '2026-12-03', to: '2026-12-03' })
    expect(h.all('people')).toHaveLength(before)
  })

  it('AC-15503.1 연락함은 F/U 명단과 같은 열쇠로 저장되고 두 명단에 함께 보인다', async () => {
    const h = await ready()
    const key = 'f|900003-1|900003|2026-12-03'
    expect(h.last('views').followup!.rows.find((row) => row.key === key)).toMatchObject({ contacted: false })
    rowsOf(h, '2026-12-03')
    h.handler.onScreen({ type: 'mark', key, on: true, today: TODAY })
    h.ok(h.sent.length - 1)
    expect(h.last('marked')).toMatchObject({ key, ok: true })
    expect(h.last('views').followup!.rows.find((row) => row.key === key)).toMatchObject({ contacted: true })
    expect(rowsOf(h, '2026-12-03').find((row) => row.key === key)).toMatchObject({ contacted: true })
  })

  it('AC-15503.2 F/U 명단에 없는 줄도 표시할 수 있고, 보여 준 적 없는 열쇠는 거절한다', async () => {
    const h = await ready()
    const key = 'f|900005-1|900005|2026-10-15'
    h.handler.onScreen({ type: 'mark', key, on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ key, ok: false, code: 'E-BRIDGE-REJECTED' })
    expect(h.last('views').followup!.rows.some((row) => row.key === key)).toBe(false)
    for (const month of ['2026-10', '2026-11', '2026-12']) await h.count(month)
    expect(rowsOf(h, '2026-10-15')).toMatchObject([{ key, state: 'late', cameOn: '2026-11-20' }])
    h.handler.onScreen({ type: 'mark', key, on: true, today: TODAY })
    expect(h.saved().marks).toEqual({ [key]: TODAY })
    h.ok(h.sent.length - 1)
    expect(rowsOf(h, '2026-10-15')).toMatchObject([{ key, contacted: true }])
  })

  it('AC-15503.2 92일보다 앞선 예정은 표시를 받지 않는다(저장해도 지워질 것을 저장했다고 하지 않는다)', async () => {
    const h = harness({ '900001': [['2026-09-01', '1주뒤 주사']], '900002': [['2026-09-08', '1주뒤 주사']] })
    await h.open()
    for (const range of [PAST_1, PAST_2]) await h.past(range)
    for (const month of ['2026-09', '2026-10', '2026-11', '2026-12']) await h.count(month)
    const [old, kept] = rowsOf(h, '2026-09-01', '2026-09-30')
    expect([old.day, kept.day]).toEqual(['2026-09-08', '2026-09-15'])
    h.handler.onScreen({ type: 'mark', key: old.key, on: true, today: TODAY })
    expect(h.last('marked')).toMatchObject({ key: old.key, ok: false, code: 'E-BRIDGE-REJECTED' })
    expect(h.mark(kept.key).marks).toEqual({ [kept.key]: TODAY })
  })

  it('AC-15503.1 지어낸 환자 400명: 같은 분의 같은 날이면 F/U 명단과 열쇠가 같고, 오늘부터의 줄은 모두 F/U 명단에 있다', { timeout: 60_000 }, async () => {
    let state = 7
    const next = (n: number) => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
      return (state >> 8) % n
    }
    const LINES = ['1주뒤 2차주사', '2주뒤 재내원', '3주 뒤 f/u', '이틀뒤 드레싱', '한달뒤 xr f/u', '1주뒤 충격파', '2주뒤 PT', '6주뒤 주사', '아프면 1주뒤 재내원', '아라간 1차', 'PT', 'TPI', '호전됨']
    const h = harness(
      Object.fromEntries(
        Array.from({ length: 400 }, (_, i) => {
          const dates = [...new Set(Array.from({ length: 1 + next(5) }, () => addDays(TODAY, -next(90))))].sort()
          return [String(900000 + i), dates.map((date): [string, ...string[]] => [date, ...Array.from({ length: 1 + next(3) }, () => LINES[next(LINES.length)])])]
        }),
      ) as Patients,
    )
    await h.open()
    for (const month of ['2026-11', '2026-12', '2027-01']) await h.count(month)
    const listed = h.last('views').followup!.rows
    const keys = new Set(listed.map((row) => row.key))
    const days = new Set(listed.map((row) => `${row.chart}|${row.next}`))
    const rows = [...rowsOf(h, '2026-11-15', '2026-12-13'), ...rowsOf(h, TODAY, '2027-01-10')].filter((row) => row.state !== 'came')
    const both = rows.filter((row) => row.day >= TODAY || days.has(`${row.chart}|${row.day}`))
    expect([both.filter((row) => row.day < TODAY).length > 20, both.filter((row) => row.day >= TODAY).length > 20]).toEqual([true, true])
    expect(both.filter((row) => !keys.has(row.key))).toEqual([])
  })

  it('AC-15502.5 expected는 그대로 수만 준다: 이름 · 전화는 people 답에만 있다', async () => {
    const h = await ready()
    await h.count('2026-12')
    rowsOf(h, '2026-12-01', '2026-12-31')
    expect(JSON.stringify(h.all('expected'))).not.toMatch(/가상환자|9000|010-/)
  })
})
