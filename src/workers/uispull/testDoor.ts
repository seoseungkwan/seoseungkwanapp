import { createHash } from 'node:crypto'
import { eachDay } from '@/lib/analytics/dates'
import { erpRsvRows } from '@/lib/parsers/uisarang/erp/testErpBooks'
import {
  bookBytes,
  incomeRows,
  lineOf,
  paidRows,
  patientRows,
  RSV_PATIENTS_HEADER,
  rxRows,
  visitsRows,
  type Row,
} from '@/lib/parsers/uisarang/testBooks'
import type { PullEvent, PullNext, UisArgs } from '@/types/uisDoor'

// 시험 전용 가짜 통로 + 가짜 의사랑(specs/uis-helper TASK-6). 앱 코드는 이 파일을 부르지 않는다.
// 통로 포트 말(lib/bridge/uisClient)과 도우미 답(design.md 2절)을 그대로 흉내 내고, 엑셀은 합성 자료로 만든다. 환자 글자는 모두 지어낸 것이다

export type FakePerson = {
  chart: string
  name: string
  rrn: string
  address?: string
  phone?: string
  mobile?: string | null
  insurance?: string
  room?: string
  isNew?: boolean
  total: number
  /** 받은 처방: 코드 → 총투여량 */
  rx?: Record<string, number>
}
export type FakeRsv = { chart: string; name?: string; mobile?: string; came?: boolean }
export type FakeClinic = {
  days: Record<string, FakePerson[]>
  rsv?: Record<string, FakeRsv[]>
  drugs: Record<string, { name: string; price: number }>
}

/** 밖(저장 덩이 · 화면 말)에 있으면 안 되는 원문 */
export const RRNS = ['900101-1234567', '850505-2123456', '161104-4123456']
export const FAKE_ADDRESS = '경상남도 가짜시 가상동 12-3'
export const FAKE_AREA = '경상남도 가짜시 가상동'

const PEOPLE: FakePerson[] = [
  { chart: '000881', name: '홍길동', rrn: RRNS[0], address: FAKE_ADDRESS, mobile: '010-0000-0001', room: '원장 A', total: 30_000, rx: { PT01: 1, IN03: 2 } },
  { chart: '880078', name: '김가짜', rrn: RRNS[1], address: FAKE_ADDRESS, mobile: null, phone: '055-000-0002', room: '원장 B', total: 70_000, rx: { MT30: 1 } },
  { chart: '880079', name: '이가명', rrn: RRNS[2], address: FAKE_ADDRESS, mobile: '010-0000-0003', room: '원장 A', total: 12_000, rx: { PT01: 0.5 } },
]
export const DRUGS: FakeClinic['drugs'] = {
  PT01: { name: '물리치료 표층열', price: 1_000 },
  IN03: { name: '관절강내주사', price: 12_000 },
  MT30: { name: '도수치료 30분', price: 70_000 },
}
/** 화면 말 · 오류 글에 나오면 안 되는 환자 글자 */
export const SECRETS = [...PEOPLE.flatMap((p) => [p.chart, p.name, p.rrn, p.rrn.slice(0, 6)]), FAKE_ADDRESS, '가상동', '010-0000', '055-000', '1990-01-01', '예약뿐']

/** 그날 두세 사람. seed가 짝수면 세 사람(셋째는 신규) */
export function peopleOn(seed: number): FakePerson[] {
  const people = seed % 2 === 0 ? PEOPLE : PEOPLE.slice(0, 2)
  return people.map((p, i) => ({ ...p, isNew: i === 2, total: p.total + seed * 10 }))
}

/** 일요일(12-06 · 12-13)은 쉬는 가짜 의원 */
export function clinicOf(from: string, to: string, closed: readonly string[] = []): FakeClinic {
  const days: FakeClinic['days'] = {}
  eachDay({ from, to }).forEach((day, i) => {
    if (new Date(`${day}T00:00:00Z`).getUTCDay() !== 0 && !closed.includes(day)) days[day] = peopleOn(i)
  })
  return { days, drugs: DRUGS }
}

// ── 엑셀 만들기 ─────────────────────────────────────────

const spanText = (from: string, to: string) => (from === to ? from : `${from} ~ ${to}`)
const inSpan = (clinic: FakeClinic, from: string, to: string) =>
  eachDay({ from, to }).flatMap((day) => (clinic.days[day] ?? []).map((p) => ({ day, p })))

export const visitsUpper = (clinic: FakeClinic, from: string, to: string): Row[] =>
  visitsRows({
    span: spanText(from, to),
    lines: eachDay({ from, to }).flatMap((day) => {
      const list = clinic.days[day] ?? []
      return list.length === 0 ? [] : [[day, list.length, list.filter((p) => p.isNew).length] as [string, number, number]]
    }),
  })

export const visitsLower = (people: readonly FakePerson[], day: string): Row[] =>
  patientRows({
    span: day,
    lines: people.map((p) => ({
      chart: p.chart, name: p.name, rrn: p.rrn, isNew: p.isNew, address: p.address ?? null, insurance: p.insurance ?? '건강보험',
      room: p.room ?? null, phone: p.phone ?? null, mobile: p.mobile ?? null,
    })),
  })

const sumOf = (people: readonly FakePerson[]) => people.reduce((s, p) => s + p.total, 0)
export function incomeUpper(people: readonly FakePerson[], day: string, total = sumOf(people)): Row[] {
  const money = { 총진료비: total, 급여총액: total, 청구액: 0, 진료수납액: total, 본인부담금: total, 비급여: 0, 초진수: 0, 재진수: people.length, 인원계: people.length, 현금수납액: total, 카드수납액: 0, 현금영수증수납액: 0 }
  return incomeRows({ span: day, insurance: [{ 보험구분: '건강보험', ...money }], total: money })
}
export const incomeLower = (people: readonly FakePerson[], day: string): Row[] =>
  paidRows({
    span: day,
    dated: false,
    lines: people.map((p) => ({ chart: p.chart, patient: p.name, insurance: p.insurance ?? '건강보험', total: p.total, covered: p.total, insurer: 0, copay: p.total, noncovered: 0, paid: p.total, cash: p.total, card: 0, cashReceipt: 0 })),
  })

function doses(clinic: FakeClinic, code: string, from: string, to: string) {
  return inSpan(clinic, from, to).flatMap(({ day, p }) => (p.rx?.[code] === undefined ? [] : [{ day, p, qty: p.rx[code] }]))
}
const usedCodes = (clinic: FakeClinic, from: string, to: string) => Object.keys(clinic.drugs).filter((code) => doses(clinic, code, from, to).length > 0)
const qtyOf = (clinic: FakeClinic, code: string, from: string, to: string) => doses(clinic, code, from, to).reduce((s, d) => s + d.qty, 0)

export const rxUpper = (clinic: FakeClinic, from: string, to: string): Row[] =>
  rxRows({
    span: spanText(from, to),
    lines: usedCodes(clinic, from, to).map((code) => {
      const qty = qtyOf(clinic, code, from, to)
      return { code, name: clinic.drugs[code].name, qty, amount: qty * clinic.drugs[code].price }
    }),
  })

/** 기간별처방통계 아래 오른쪽 표(환자 줄). 합계 줄이 없다 */
export function rxSlip(clinic: FakeClinic, code: string, from: string, to: string): Row[] {
  const header = ['내원일', '차트번호', '수진자명', '총투여량']
  return [
    ['기간별처방통계'],
    [`[조 회 일] ${spanText(from, to)}`],
    [`[처방] ${clinic.drugs[code].name}`],
    [],
    header,
    ...doses(clinic, code, from, to).map(({ day, p, qty }) => lineOf(header, { 내원일: day, 차트번호: p.chart, 수진자명: p.name, 총투여량: qty })),
  ]
}

export function rsvUpper(clinic: FakeClinic, from: string, to: string): Row[] {
  const lines = eachDay({ from, to }).flatMap((day) => {
    const list = clinic.rsv?.[day] ?? []
    return list.length === 0 ? [] : [[day, list.length, list.filter((r) => r.came).length] as [string, number, number]]
  })
  const sum = (at: 1 | 2) => lines.reduce((s, line) => s + line[at], 0)
  return erpRsvRows({ span: spanText(from, to), lines: [...lines, ['합계', sum(1), sum(2)]] })
}
export function rsvLower(clinic: FakeClinic, from: string, to: string): Row[] {
  return [
    ['예약환자통계'],
    [`[조 회 일] ${spanText(from, to)}`],
    [...RSV_PATIENTS_HEADER],
    ...eachDay({ from, to }).flatMap((day) =>
      (clinic.rsv?.[day] ?? []).map((r) =>
        lineOf(RSV_PATIENTS_HEADER, {
          예약일: day, 차트번호: r.chart, 수진자명: r.name ?? '예약뿐', 보험구분: '건강보험', 진료실: '원장 A', 주민등록번호: RRNS[0],
          전화번호: r.mobile ?? '010-0000-0009', 주소: FAKE_ADDRESS, 방문여부: r.came ? '방문' : '미방문',
        }),
      ),
    ),
  ]
}

// ── 가짜 통로 ───────────────────────────────────────────

export type SheetArgs = Omit<UisArgs['uis.pull.sheet'], 'pull'>
export type RxArgs = Omit<UisArgs['uis.pull.rx'], 'pull'>
/** 표 하나의 답 바꾸기: 줄 = 그 엑셀, {fail} = 실패 번호, 'miss' = 못 누름, undefined = 원래대로 */
export type SheetAnswer = Row[] | { fail: string } | 'miss' | undefined
type RxAnswer = { fail: string } | { skip?: string[]; swap?: Record<string, Row[]>; upper?: Row[] } | undefined

export type FakeDoorOptions = {
  clinic: FakeClinic
  sheet?: (args: SheetArgs) => SheetAnswer
  rx?: (args: RxArgs) => RxAnswer
  /** 명령마다 부르는 갈고리. 번호를 주면 그 명령은 그 번호로 실패한다 */
  on?: (cmd: string, args: Record<string, unknown>) => string | undefined
  /** 조각 답을 일부러 망가뜨릴 명령 */
  spoil?: string
  store?: Map<string, string>
}

type PortMessage = { data: Record<string, unknown> }
export type FakePort = { postMessage(message: unknown): void; onmessage: ((event: PortMessage) => void) | null; close(): void }

const base64 = (rows: Row[]) => Buffer.from(bookBytes(rows)).toString('base64')
export const PULL_ID = 'a'.repeat(32)

export function fakeDoor(o: FakeDoorOptions) {
  const store = o.store ?? new Map<string, string>()
  const parts = new Map<string, string[]>()
  const asks: Array<{ cmd: string; args: Record<string, unknown> }> = []
  const saves: string[] = []
  let events: PullEvent[] = []
  let count = 0
  let files = 0

  const file = (ask: number, rows: Row[], more: Partial<Extract<PullEvent, { type: 'file' }>> = {}): PullEvent => {
    files += 1
    return { type: 'file', ask, ...more, data: base64(rows) }
  }

  function sheetEvents(ask: number, args: SheetArgs): PullEvent[] {
    const answer = o.sheet?.(args)
    if (answer === 'miss') return [{ type: 'miss', ask, why: 'E-AUTO-PULL-ROW' }, { type: 'done', ask }]
    if (answer !== undefined && !Array.isArray(answer)) return [{ type: 'fail', ask, code: answer.fail }]
    const { report, grid, from, to } = args
    const people = o.clinic.days[from] ?? []
    const make = (): Row[] => {
      if (report === 'visits') return grid === 'upper' ? visitsUpper(o.clinic, from, to) : visitsLower(people, from)
      if (report === 'income') return grid === 'upper' ? incomeUpper(people, from) : incomeLower(people, from)
      if (report === 'rx') return rxUpper(o.clinic, from, to)
      return grid === 'upper' ? rsvUpper(o.clinic, from, to) : rsvLower(o.clinic, from, to)
    }
    return [file(ask, answer ?? make()), { type: 'done', ask }]
  }

  function rxEvents(ask: number, args: RxArgs): PullEvent[] {
    const answer = o.rx?.(args)
    if (answer !== undefined && 'fail' in answer) return [{ type: 'fail', ask, code: answer.fail }]
    const { from, to, codes = [] } = args
    const used = usedCodes(o.clinic, from, to).filter((code) => codes.length === 0 || codes.includes(code))
    return [
      file(ask, answer?.upper ?? rxUpper(o.clinic, from, to)),
      ...used.map((code): PullEvent => {
        const { name } = o.clinic.drugs[code]
        if (answer?.skip?.includes(code)) return { type: 'miss', ask, code, name, why: 'E-AUTO-PULL-TWIN' }
        return file(ask, answer?.swap?.[code] ?? rxSlip(o.clinic, code, from, to), { code, name, qty: qtyOf(o.clinic, code, from, to) })
      }),
      { type: 'done', ask },
    ]
  }

  /** 명령의 답. stream은 조각으로 간다 */
  function answer(cmd: string, args: Record<string, unknown>): { result: unknown } | { stream: unknown } | { error: string } {
    const code = o.on?.(cmd, args)
    if (code !== undefined) return { error: code }
    switch (cmd) {
      case 'uis.pull.start':
        events = []
        return { result: { pull: PULL_ID } }
      case 'uis.pull.sheet': {
        const ask = ++count
        events.push(...sheetEvents(ask, args as unknown as SheetArgs))
        return { result: { ask } }
      }
      case 'uis.pull.rx': {
        const ask = ++count
        events.push(...rxEvents(ask, args as unknown as RxArgs))
        return { result: { ask } }
      }
      case 'uis.pull.next': {
        const event = events.shift() ?? null
        return { stream: { state: event === null ? 'idle' : 'busy', done: 0, total: events.length, event } satisfies PullNext }
      }
      case 'uis.pull.stop':
        events = [{ type: 'fail', ask: count, code: 'E-AUTO-CANCELLED' }]
        return { result: {} }
      case 'uis.pull.close':
        return { result: {} }
      case 'uis.store.list':
        return { result: { items: [...store].map(([name, data]) => ({ name, bytes: data.length, at: '2026-12-18 09:00' })) } }
      case 'uis.store.load':
        return { stream: { data: store.get(args.name as string) ?? null } }
      default:
        return { error: 'E-BRIDGE-REJECTED' }
    }
  }

  function save(payload: string) {
    const { name, part, parts: total, data } = JSON.parse(payload) as { name: string; part: number; parts: number; data: string }
    const list = part === 0 ? [] : (parts.get(name) ?? [])
    list[part] = data
    parts.set(name, list)
    if (part !== total - 1) return
    store.set(name, list.join(''))
    saves.push(name)
  }

  const port: FakePort = {
    onmessage: null,
    close() {},
    postMessage(message) {
      const ask = structuredClone(message) as { type: string; ticket: string | number; cmd: string; args?: Record<string, unknown>; payload?: string }
      if (ask.type !== 'ask') throw new Error('통로가 모르는 말')
      const tell = (reply: Record<string, unknown>) => port.onmessage?.({ data: { ...reply, ticket: ask.ticket } })
      setImmediate(() => {
        if (ask.cmd === 'uis.store.save') {
          const meta = JSON.parse(ask.payload as string) as Record<string, unknown>
          asks.push({ cmd: ask.cmd, args: { name: meta.name, part: meta.part, parts: meta.parts } })
          const code = o.on?.(ask.cmd, meta)
          if (code !== undefined) return tell({ type: 'error', code })
          save(ask.payload as string)
          return tell({ type: 'result', data: { saved: true } })
        }
        const args = ask.args as Record<string, unknown>
        asks.push({ cmd: ask.cmd, args })
        const reply = answer(ask.cmd, args)
        if ('error' in reply) return tell({ type: 'error', code: reply.error })
        if ('result' in reply) return tell({ type: 'result', data: reply.result })
        const text = JSON.stringify(reply.stream)
        const cut = Math.ceil(text.length / 2)
        tell({ type: 'chunk', seq: 0, data: text.slice(0, cut) })
        tell({ type: 'chunk', seq: 1, data: o.spoil === ask.cmd ? 'x' : text.slice(cut) })
        tell({ type: 'end', count: 2, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') })
      })
    },
  }

  return {
    port,
    store,
    asks,
    /** 끝까지 저장된 덩이 이름(차례대로) */
    saves,
    files: () => files,
    sheets: () => asks.filter((a) => a.cmd === 'uis.pull.sheet').map(({ args }) => args as unknown as SheetArgs),
    rxs: () => asks.filter((a) => a.cmd === 'uis.pull.rx').map(({ args }) => args as unknown as RxArgs),
    clear() {
      asks.length = 0
      saves.length = 0
      files = 0
    },
  }
}

/** `visits.lower 2026-12-01` 꼴(하루) · `visits.upper 2026-12-01~2026-12-10` · 끝에 `#0`은 pick */
export const sheetText = (a: SheetArgs) => `${a.report}.${a.grid} ${a.from === a.to ? a.from : `${a.from}~${a.to}`}${a.pick === undefined ? '' : `#${a.pick}`}`
