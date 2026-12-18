import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { PatientsWorkerMessage } from '@/types/patients'
import { createHandler } from './handler'

// 늦게 오신 분은 그 뒤 달까지 읽은 뒤에 센다(specs/fu-late AC-15801.2 · 15801.3). 이름 · 전화는 모두 지어낸 값이다

const TODAY = '2026-12-14'
const HEAD = ['내원번호', '차트번호', '환자명', '증상', '기록날짜']
// 8월 10일(월)이 오실 날인 분들
const ROWS = [
  ['V1', '900001', '가상환자01', '1주뒤 f/u', '2026-08-03'],
  ['V2', '900001', '가상환자01', '호전됨', '2026-10-05'], // 늦게 오심(두 달 뒤)
  ['V3', '900002', '가상환자02', '1주뒤 f/u', '2026-08-03'], // 안 오심
  ['V4', '900003', '가상환자03', '1주뒤 주사', '2026-08-03'],
  ['V5', '900003', '가상환자03', '주사 시행', '2026-08-10'], // 그날 오심
]
const RX = [['차트번호', '휴대폰'], ...[1, 2, 3].map((n) => [`90000${n}`, `010-0000-000${n}`])]
type Range = { from: string; to: string }
type Expected = Extract<PatientsWorkerMessage, { type: 'expected'; ok: true }>

function harness() {
  const posted: PatientsWorkerMessage[] = []
  const handler = createHandler({ post: (message) => void posted.push(message as PatientsWorkerMessage) })
  handler.setPort({ postMessage: () => {} })
  const last = <T extends PatientsWorkerMessage['type']>(type: T) => posted.filter((m): m is Extract<PatientsWorkerMessage, { type: T }> => m.type === type).at(-1)
  let ids = 0
  const piece = ({ from, to }: Range) => ({ v: 1, kind: 'followup', from, to, chart: [HEAD, ...ROWS.filter((row) => row[4] >= from && row[4] <= to)], rx: RX })
  const take = async (json: unknown, send: (id: string) => void, done: () => boolean) => {
    const id = `req-${++ids}`
    const text = JSON.stringify(json)
    handler.onPort({ type: 'chunk', id, seq: 0, data: text })
    handler.onPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') })
    send(id)
    await vi.waitFor(() => expect(done()).toBe(true))
  }
  const past = (range: Range) =>
    take(
      piece(range),
      (id) => handler.onScreen({ type: 'past', id, ...range }),
      () => posted.some((m) => m.type === 'past' && m.from === range.from && m.ok),
    )
  let asks = 0
  const asked = (month: string) => {
    handler.onScreen({ type: 'expect', ask: ++asks, months: [month] })
    return last('expected') as Expected
  }
  async function open() {
    handler.onScreen({ type: 'plan', today: TODAY })
    const recent = { from: '2026-11-15', to: TODAY }
    await take(piece(recent), (id) => handler.onScreen({ type: 'piece', id, kind: 'followup', ...recent }), () => last('piece')?.ok === true)
  }
  return { handler, open, past, asked, last }
}

describe('AC-15801 일꾼: 늦게 오신 분', () => {
  it('AC-15801.3 그 달 조각만 읽었으면 숫자는 주되 늦게 오신 분은 없고, need는 그 뒤 석 달 조각이다. 다 읽으면 센다', async () => {
    const h = harness()
    await h.open()
    const first = h.asked('2026-08')
    expect(first.months).toEqual([])
    const base = first.need
    for (const range of base) await h.past(range)

    const counted = h.asked('2026-08')
    const tenth = counted.months[0]!.days.find(({ day }) => day === '2026-08-10')!
    expect(tenth).toEqual({ day: '2026-08-10', visit: 2, inject: 1, therapy: 0, due: 0, came: 1, missed: 2 })
    // 숫자를 먼저 주고, 늦게 왔는지 볼 조각(그 뒤 9 ~ 11월)만 더 바란다
    expect(counted.need.length).toBeGreaterThan(0)
    expect(counted.need.every((range) => range.to > '2026-08-31' && !base.some((one) => one.from === range.from))).toBe(true)

    for (const range of counted.need) await h.past(range)
    const settled = h.asked('2026-08')
    expect(settled.need).toEqual([])
    const { next: _next, ...settledTenth } = settled.months[0]!.days.find(({ day }) => day === '2026-08-10')!
    expect(settledTenth).toEqual({ ...tenth, late: 1 })
    expect(settled.months[0]!.days.every((one) => one.late !== undefined)).toBe(true)
  })

  it('AC-15801.2 다 읽은 달의 늦게 · 안 오신 분 수가 이름 명단의 늦게 오심 · 안 오심 줄 수와 같다', async () => {
    const h = harness()
    await h.open()
    for (let round = 0; round < 4; round++) for (const range of h.asked('2026-08').need) await h.past(range)
    const day = h.asked('2026-08').months[0]!.days.find((one) => one.day === '2026-08-10')!
    h.handler.onScreen({ type: 'people', ask: 1, from: '2026-08-10', to: '2026-08-10' })
    const { rows } = h.last('people') as { rows: { state: string }[] }
    expect([day.late, day.missed - day.late!]).toEqual([rows.filter(({ state }) => state === 'late').length, rows.filter(({ state }) => state === 'missed').length])
    expect([day.late, day.missed - day.late!]).toEqual([1, 1])
  })
})
