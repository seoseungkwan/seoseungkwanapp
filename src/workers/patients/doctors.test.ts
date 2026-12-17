import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { CHART_WORDS_DEFAULT } from '@/lib/patients/injections'
import type { FollowupFilters, PatientsWorkerMessage } from '@/types/patients'
import { createHandler } from './handler'
import { doctorsIn, filterFollowup, followupExcel, followupView, readTargets, readVisits } from './jobs'

// F/U 명단을 원장님별로(specs/fu-doctor REQ-15702). 이름 · 전화 · 원장님은 모두 지어낸 값이다

const TODAY = '2026-12-14'
const ASKED = { kind: 'followup', from: '2026-11-15', to: TODAY } as const
const HEAD = ['내원번호', '차트번호', '환자명', '증상', '기록날짜']
const CHART = [
  HEAD,
  ['V1', '900001', '가상환자01', '1주뒤 f/u', '2026-12-10'],
  ['V2', '900002', '가상환자02', '1주뒤 주사', '2026-12-10'],
  ['V3', '900003', '가상환자03', '1주뒤 f/u', '2026-12-10'],
  ['V4', '900004', '가상환자04', '다음 예약 f/u', '2026-12-10'],
  ['V5', '900005', '가상환자05', '1주뒤 f/u', '2026-12-10'],
]
const RX = [['차트번호', '휴대폰'], ...[1, 2, 3, 4, 5].map((n) => [`90000${n}`, `010-0000-000${n}`])]
const DOCTORS = [['D1', '가○상'], ['D2', null]]
const VISITS = [
  ['V1', '900001', '2026-12-10', 'D1'],
  ['X2', '900002', '2026-12-10', 'D2'], // 내원번호가 안 맞아도 그날 한 분뿐이면 붙는다
  ['X3', '900003', '2026-12-10', 'D1'],
  ['X4', '900003', '2026-12-10', 'D2'], // 그날 두 분이면 모름
  ['V4', '900004', '2026-12-10', 'D2'],
  ['V5', '900005', '2026-12-10', null],
]
const reply = (over: Record<string, unknown> = {}) => ({ v: 1, ...ASKED, chart: CHART, rx: RX, visitDoctors: VISITS, doctors: DOCTORS, ...over })
const viewOf = (json: unknown) => followupView(readVisits([readTargets(json, ASKED)]), Object.create(null), TODAY, CHART_WORDS_DEFAULT)
const ALL: FollowupFilters = { kind: '', includeCond: true, includePast: true }

describe('AC-15702 F/U 명단의 원장님', () => {
  it('AC-15702.1 내원번호로 붙이고, 안 맞으면 같은 차트번호 · 같은 날의 원장님이 한 분일 때만 붙인다. 그 밖은 모름(빈 글)이다', () => {
    const view = viewOf(reply())
    expect(view.rows.map(({ chart, doctor }) => [chart, doctor])).toEqual([['900001', 'D1'], ['900002', 'D2'], ['900003', ''], ['900005', '']])
    expect(view.undecided.map(({ chart, doctor }) => [chart, doctor])).toEqual([['900004', 'D2']])
    expect(view.doctors).toEqual([{ code: 'D1', name: '가○상' }, { code: 'D2', name: null }])
  })

  it('AC-15702.1 비트가 진료의 없음(null)으로 준 내원은 같은 날 다른 내원의 원장님을 붙이지 않는다', () => {
    const view = viewOf(reply({ visitDoctors: [...VISITS, ['X5', '900005', '2026-12-10', 'D1']] }))
    expect(view.rows.find(({ chart }) => chart === '900005')?.doctor).toBe('')
  })

  it('AC-15702.1 예정일 전에 다른 원장님께 먼저 다녀가셨어도 그 예정을 적은 원장님의 줄이다', () => {
    const view = viewOf(
      reply({
        chart: [HEAD, ['V1', '900001', '가상환자01', '2주뒤 주사', '2026-12-04'], ['V2', '900001', '가상환자01', '감기', '2026-12-10']],
        visitDoctors: [['V1', '900001', '2026-12-04', 'D1'], ['V2', '900001', '2026-12-10', 'D2']],
      }),
    )
    expect(view.undecided.map(({ evidence, lastVisit, doctor }) => [evidence.includes('먼저 오심'), lastVisit, doctor])).toEqual([[true, '2026-12-10', 'D1']])
  })

  it('AC-15702.2 두 칸이 없는 옛 도우미의 답이면 명단이 지금과 똑같고 원장님 칸이 없다', () => {
    const { visitDoctors: _visits, doctors: _doctors, ...old } = reply()
    const view = viewOf(old)
    expect('doctors' in view).toBe(false)
    expect([...view.rows, ...view.undecided].some((row) => 'doctor' in row)).toBe(false)
    const now = viewOf(reply())
    expect(now.rows.map(({ doctor: _doctor, ...row }) => row)).toEqual(view.rows)
  })

  it('AC-15702.2 한 조각만 원장님을 못 줬으면 그 조각의 줄은 모름이다', () => {
    const { visitDoctors: _visits, doctors: _doctors, ...old } = reply({ chart: [HEAD, ['V9', '900009', '가상환자09', '3주뒤 f/u', '2026-11-30']] })
    const view = followupView(readVisits([readTargets(reply(), ASKED)]), Object.create(null), TODAY, CHART_WORDS_DEFAULT, [readVisits([readTargets(old, ASKED)])])
    expect(view.rows.find(({ chart }) => chart === '900009')?.doctor).toBe('')
    expect(doctorsIn([readVisits([readTargets(old, ASKED)])])).toBeUndefined()
  })

  it.each([
    ['한 칸만 있음', { doctors: undefined }],
    ['배열이 아님', { visitDoctors: {} }],
    ['줄 칸 수가 틀림', { visitDoctors: [['V1', '900001', '2026-12-10']] }],
    ['날짜 모양이 틀림', { visitDoctors: [['V1', '900001', '20261210', 'D1']] }],
    ['이름표에 없는 코드', { visitDoctors: [['V1', '900001', '2026-12-10', 'D9']] }],
    ['이름이 글자가 아님', { doctors: [['D1', 3], ['D2', null]] }],
    ['빈 코드', { doctors: [['', '가○상'], ...DOCTORS] }],
  ])('AC-15702.2 두 칸의 모양이 틀리면 쓰지 않는다: %s', (_name, over) => {
    expect(() => readTargets(reply(over), ASKED)).toThrow('E-BRIDGE-BAD-REPLY')
  })

  it('AC-15702.4 원장님으로 거르면 그 원장님의 줄 · 날짜 미정 · 복사 글 · 엑셀만 남는다. 빈 글은 모르는 줄이다', () => {
    const view = viewOf(reply())
    const of = (doctor?: string) => filterFollowup(view, { ...ALL, doctor })
    expect(of().rows).toHaveLength(4)
    expect(of('D1').rows.map(({ chart }) => chart)).toEqual(['900001'])
    expect(of('D1').undecided).toEqual([])
    expect(of('D1').copy.list).toContain('가상환자01')
    expect(of('D1').copy.list).not.toContain('가상환자02')
    expect(of('D2').undecided.map(({ chart }) => chart)).toEqual(['900004'])
    expect(of('').rows.map(({ chart }) => chart)).toEqual(['900003', '900005'])
    expect(followupExcel(view, { ...ALL, doctor: 'D2' })).toMatchObject({ tool: 'followup', rows: [{ chart: '900002' }] })
  })
})

describe('AC-15702 일꾼 메시지', () => {
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

  it('AC-15702.3 AC-15702.4 expected 답에 읽은 원장님과 날마다 나눈 수가 있고, filter의 원장님으로 거른다', async () => {
    const posted: PatientsWorkerMessage[] = []
    const handler = createHandler({ post: (message) => void posted.push(message as PatientsWorkerMessage) })
    handler.setPort({ postMessage: () => {} })
    const last = <T extends PatientsWorkerMessage['type']>(type: T) => posted.filter((m): m is Extract<PatientsWorkerMessage, { type: T }> => m.type === type).at(-1)
    let ids = 0
    const take = async (json: unknown, send: (id: string) => void, done: () => boolean) => {
      const id = `req-${++ids}`
      const text = JSON.stringify(json)
      handler.onPort({ type: 'chunk', id, seq: 0, data: text })
      handler.onPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') })
      send(id)
      await vi.waitFor(() => expect(done()).toBe(true))
    }
    handler.onScreen({ type: 'plan', today: TODAY })
    await take(reply(), (id) => handler.onScreen({ type: 'piece', id, kind: 'followup', from: ASKED.from, to: ASKED.to }), () => last('piece')?.ok === true)
    for (const range of last('plan')!.past!) {
      await take(
        { v: 1, kind: 'followup', ...range, chart: [HEAD], rx: [RX[0]] },
        (id) => handler.onScreen({ type: 'past', id, ...range }),
        () => posted.some((m) => m.type === 'past' && m.from === range.from && m.ok),
      )
    }
    for (let ask = 1; ask < 9; ask++) {
      handler.onScreen({ type: 'expect', ask, months: ['2026-12'] })
      const { need } = last('expected') as { need: { from: string; to: string }[] }
      if (!need.length) break
      const range = need[0]!
      await take(
        { v: 1, kind: 'followup', ...range, chart: [HEAD], rx: [RX[0]] },
        (id) => handler.onScreen({ type: 'past', id, ...range }),
        () => posted.some((m) => m.type === 'past' && m.from === range.from && m.ok),
      )
    }
    const answer = last('expected') as Extract<PatientsWorkerMessage, { type: 'expected'; ok: true }>
    expect(answer.doctors).toEqual([{ code: 'D1', name: '가○상' }, { code: 'D2', name: null }])
    const seventeenth = answer.months[0]!.days.find(({ day }) => day === '2026-12-17')!
    expect(Object.fromEntries(Object.entries(seventeenth.by!).map(([code, { visit, inject }]) => [code, visit + inject]))).toEqual({ D1: 1, D2: 1, '': 2 })

    handler.onScreen({ type: 'build', today: TODAY })
    await vi.waitFor(() => expect(last('views')).toBeTruthy())
    await tick()
    handler.onScreen({ type: 'filter', tool: 'followup', filters: { ...ALL, doctor: 'D2' } })
    const filtered = last('filtered') as { rows: { chart: string }[] }
    expect(filtered.rows.map(({ chart }) => chart)).toEqual(['900002'])
  })
})
