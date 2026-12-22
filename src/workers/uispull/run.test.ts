import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays, eachDay } from '@/lib/analytics/dates'
import { packBlob, unpackBlob } from '@/lib/uispull/blob'
import type { UisIndexBlob, UisMonthBlob, UisPeopleBlob, UisPullAsk, UisPullEnd, UisPullMessage, UisRsvBlob } from '@/types/uisPull'
import { createUisPullClient, type UisPullWorkerLike } from '../uisPullClient'
import { createDoor } from './door'
import { createPullHost } from './host'
import { loadBlob, saveBlob } from './store'
import {
  clinicOf,
  DRUGS,
  FAKE_ADDRESS,
  FAKE_AREA,
  fakeDoor,
  incomeUpper,
  peopleOn,
  RRNS,
  rxSlip,
  SECRETS,
  sheetText,
  visitsLower,
  visitsUpper,
  type FakeDoorOptions,
} from './testDoor'

// 불러오기 Worker(specs/uis-helper REQ-18108 · 18109). 가짜 통로 + 합성 엑셀만 쓴다(실제 환자 자료 아님)

const SLOW = { timeout: 60_000 }
const TODAY = '2026-12-18'
type Span = { from: string; to: string }
type Door = ReturnType<typeof fakeDoor>
type Host = ReturnType<typeof createPullHost>
const askOf = (span: Span, over: Partial<UisPullAsk> = {}): UisPullAsk => ({ type: 'pull', span, again: false, today: TODAY, nowHm: '09:30', codes: [], quiet: false, ...over })

async function pull(door: Door, ask: UisPullAsk, during?: (host: Host) => void) {
  const messages: UisPullMessage[] = []
  const host = createPullHost((message) => messages.push(structuredClone(message)), { wait: () => Promise.resolve() })
  host.port(door.port)
  during?.(host)
  await host.request(ask)
  const last = messages.at(-1)
  if (last?.type !== 'end') throw new Error('끝 말이 마지막이 아니다')
  return { messages, end: last.result as UisPullEnd }
}

const blob = async <T,>(door: Door, name: string): Promise<T> => (await unpackBlob(door.store.get(name) as string)) as T
const monthOf = (door: Door, month: string) => blob<UisMonthBlob>(door, `m-${month}`)
const has = (ranges: readonly Span[], day: string) => ranges.some((r) => r.from <= day && day <= r.to)

afterEach(() => vi.restoreAllMocks())

// 12-07(월) ~ 12-09(수): 사흘
const THREE = { from: '2026-12-07', to: '2026-12-09' }
const three = (over: Partial<FakeDoorOptions> = {}) => fakeDoor({ clinic: clinicOf(THREE.from, THREE.to), ...over })

describe('AC-18108.2 · .4 · .6 한 조각 받기', SLOW, () => {
  it('AC-18108.2 · .4 위쪽 표는 기간으로 한 번, 환자 목록 · 일일수입은 진료한 날마다 하루씩, 처방은 조각마다 한 번', async () => {
    const span = { from: '2026-12-05', to: '2026-12-08' } // 12-06은 일요일
    const door = fakeDoor({ clinic: clinicOf(span.from, span.to) })
    const { end } = await pull(door, askOf(span, { codes: ['PT01', 'MT30'] }))
    expect(end).toMatchObject({ end: 'done', code: null, days: ['2026-12-05', '2026-12-07', '2026-12-08'], left: null, gaps: { rx: [], sheets: [] } })
    expect(end.files).toBe(door.files())
    const texts = door.sheets().filter((a) => a.report !== 'rsv').map(sheetText)
    expect(texts.filter((t) => t.startsWith('visits.upper'))).toEqual(['visits.upper 2026-12-05~2026-12-08'])
    for (const kind of ['visits.lower', 'income.upper', 'income.lower']) {
      expect(texts.filter((t) => t.startsWith(kind))).toEqual(['2026-12-05', '2026-12-07', '2026-12-08'].map((d) => `${kind} ${d}`))
    }
    expect(door.rxs()).toEqual([expect.objectContaining({ ...span, codes: ['PT01', 'MT30'] })])
  })

  it('AC-18108.6 코드를 하나도 안 주면 모두 읽고, 온 달이면 처방 위쪽 표를 따로 더 받지 않는다', async () => {
    const span = { from: '2026-10-01', to: '2026-10-31' }
    const door = fakeDoor({ clinic: clinicOf('2026-10-05', '2026-10-07') })
    await pull(door, askOf(span))
    expect(door.rxs()).toEqual([expect.objectContaining({ ...span, codes: [] })])
    expect(door.sheets().filter((a) => a.report === 'rx')).toEqual([])
    const { parts } = await monthOf(door, '2026-10')
    expect(parts.rxqty.map(({ from, to }) => ({ from, to }))).toEqual([span])
    expect([...new Set(parts.rxlog.map((r) => r.code))].sort()).toEqual(['IN03', 'MT30', 'PT01'])
  })

  it('AC-18108.6 온 달 · 온 주가 아닌 조각의 처방량은 진료한 날마다 하루 단위로 둔다(기간 덩어리는 두지 않음)', async () => {
    const door = three()
    await pull(door, askOf(THREE))
    const { parts } = await monthOf(door, '2026-12')
    expect(parts.rxqty.map(({ from, to }) => `${from}|${to}`)).toEqual(eachDay(THREE).map((d) => `${d}|${d}`))
    expect(parts.rxqty[0].payload.rows.find((r) => r.code === 'IN03')).toMatchObject({ qty: 2, amount: 24_000 })
  })

  it('AC-18109.4 저장 덩이: 덮은 날 · 하루마다 환자 목록 덩어리 · 다 받은 날', async () => {
    const span = { from: '2026-12-05', to: '2026-12-08' }
    const door = fakeDoor({ clinic: clinicOf(span.from, span.to) })
    await pull(door, askOf(span))
    const saved = await monthOf(door, '2026-12')
    expect(saved).toMatchObject({ v: 1, month: '2026-12', made: `${TODAY} 09:30`, done: eachDay(span), gaps: { rx: [], sheets: [] } })
    for (const kind of ['rxlog', 'paid', 'daysum', 'paysum'] as const) expect(saved.parts.covered[kind]).toEqual([span])
    expect(saved.parts.dayppl.map((c) => c.span.from)).toEqual(['2026-12-05', '2026-12-07', '2026-12-08'])
    expect(saved.parts.daysum.map((d) => [d.day, d.patients, d.newPatients])).toEqual([['2026-12-05', 3, 1], ['2026-12-07', 3, 1], ['2026-12-08', 2, 0]])
    const index = await blob<UisIndexBlob>(door, 'index')
    expect(index.months['2026-12']).toEqual({ done: eachDay(span), worked: ['2026-12-05', '2026-12-07', '2026-12-08'] })
  })
})

describe('AC-18108.9 이번 달과 지난달 처방량은 진료한 날마다 하루씩', SLOW, () => {
  const TWO = { from: '2026-10-01', to: '2026-11-30' }
  const clinic = () => ({ ...clinicOf('2026-10-05', '2026-10-06'), days: { ...clinicOf('2026-10-05', '2026-10-06').days, ...clinicOf('2026-11-02', '2026-11-04').days } })
  const spans = async (door: Door, month: string) => (await monthOf(door, month)).parts.rxqty.map(({ from, to }) => `${from}~${to}`)
  const uppers = (door: Door) => door.sheets().filter((a) => a.report === 'rx').map(sheetText)

  it('AC-18108.9 지난달은 온 달을 받아도 하루씩이고, 그보다 앞 달은 달에 한 번이다', async () => {
    const door = fakeDoor({ clinic: clinic() })
    const { end } = await pull(door, askOf(TWO))
    expect(end).toMatchObject({ end: 'done', left: null, gaps: { rx: [], sheets: [] } })
    expect(uppers(door)).toEqual(['rx.upper 2026-11-02', 'rx.upper 2026-11-03', 'rx.upper 2026-11-04'])
    expect(await spans(door, '2026-10')).toEqual(['2026-10-01~2026-10-31'])
    expect(await spans(door, '2026-11')).toEqual(['2026-11-02~2026-11-02', '2026-11-03~2026-11-03', '2026-11-04~2026-11-04'])
    const { parts, done } = await monthOf(door, '2026-11')
    expect(done).toEqual(eachDay({ from: '2026-11-01', to: '2026-11-30' }))
    expect(parts.rxqty[0].payload.rows.find((row) => row.code === 'IN03')).toMatchObject({ qty: 2, amount: 24_000 })
  })

  it('AC-18108.9 · AC-18108.1 이미 하루씩 받은 날은 다시 받지 않는다', async () => {
    const door = fakeDoor({ clinic: clinic() })
    await pull(door, askOf({ from: '2026-11-01', to: '2026-11-03' }))
    door.clear()
    await pull(door, askOf(TWO))
    expect(uppers(door)).toEqual(['rx.upper 2026-11-04'])
    door.clear()
    const third = await pull(door, askOf(TWO))
    expect([uppers(door), door.rxs(), third.end.days]).toEqual([[], [], []])
  })

  it('AC-18108.9 · AC-18108.8 하루씩 받는 중에 멈추면 받은 날까지만 다 받은 날이고, 이어서는 남은 날만 받는다', async () => {
    let host: Host | null = null
    const door = fakeDoor({
      clinic: clinic(),
      sheet: (a) => {
        if (a.report === 'rx' && a.from === '2026-11-03') void host?.request({ type: 'stop' })
        return undefined
      },
    })
    const first = await pull(door, askOf({ from: '2026-11-01', to: '2026-11-30' }), (h) => {
      host = h
    })
    expect(first.end).toMatchObject({ end: 'stopped', days: ['2026-11-02'] })
    host = null
    door.clear()
    const second = await pull(door, askOf({ from: '2026-11-01', to: '2026-11-30' }))
    expect(second.end).toMatchObject({ end: 'done', days: ['2026-11-03', '2026-11-04'], left: null })
    expect(uppers(door)).toEqual(['rx.upper 2026-11-03', 'rx.upper 2026-11-04'])
    expect(door.rxs()).toEqual([])
  })

  it('AC-18108.9 · AC-18109.5 하루씩 더 받을 표까지 처음부터 세어, 처방을 받는 동안 받을 수가 늘지 않는다', async () => {
    const { messages, end } = await pull(fakeDoor({ clinic: clinic() }), askOf({ from: '2026-11-01', to: '2026-11-30' }, { codes: ['PT01', 'MT30', 'IN03'] }))
    const totals = messages.flatMap((m) => (m.type === 'progress' && m.progress.step === 'rx' ? [m.progress.total] : []))
    expect(end.end).toBe('done')
    expect(totals.at(-1)).toBe(1 + 3 + 3)
    expect(totals.every((total, i) => i === 0 || total <= totals[i - 1])).toBe(true)
  })
})

describe('AC-18119.3 처음 불러온 날', SLOW, () => {
  const sinceOf = async (door: Door) => (await blob<UisIndexBlob>(door, 'index')).since

  it('AC-18119.3 처음 불러온 날을 이 PC 자료에 적고, 다른 날 모두 다시 받아도 늦춰지지 않는다', async () => {
    const door = three()
    await pull(door, askOf(THREE))
    expect(await sinceOf(door)).toBe(TODAY)
    await pull(door, askOf(THREE, { again: true, today: '2026-12-21' }))
    expect((await monthOf(door, '2026-12')).made).toBe('2026-12-21 09:30')
    expect(await sinceOf(door)).toBe(TODAY)
  })

  it('AC-18119.3 적어 둔 날이 없는 옛 자료는 다시 받기 앞에 가진 달을 만든 날 가운데 가장 이른 날로 적는다(고르지 않은 달도)', async () => {
    const clinic = clinicOf('2026-11-26', THREE.to)
    const door = fakeDoor({ clinic })
    await pull(door, askOf({ from: '2026-11-26', to: '2026-11-27' }, { today: '2026-12-02' }))
    await pull(door, askOf(THREE))
    const old = await blob<UisIndexBlob>(door, 'index')
    delete old.since
    door.store.set('index', await packBlob(old))
    await pull(door, askOf(THREE, { again: true, today: '2026-12-21' }))
    expect(await sinceOf(door)).toBe('2026-12-02')
    // 목록이 깨져 달 파일에서 다시 셀 때도 같다
    door.store.set('index', 'AAAA')
    await pull(door, askOf(THREE, { again: true, today: '2026-12-22' }))
    expect(await sinceOf(door)).toBe('2026-12-02')
  })

  it('AC-18119.3 모양이 틀린 날이 적힌 목록은 쓰지 않는다', async () => {
    const door = three({ store: new Map([['index', await packBlob({ v: 1, at: '', since: '어제', months: {} })]]) })
    await pull(door, askOf(THREE))
    expect(await sinceOf(door)).toBe(TODAY)
  })
})

describe('AC-18108.3 기간으로 못 받으면 하루씩', SLOW, () => {
  const daily = eachDay(THREE).map((d) => `visits.upper ${d}`)
  it.each([
    ['번호로 실패', { fail: 'E-AUTO-UIS-READ' }],
    ['기간 검색이 너무 오래 걸림', { fail: 'E-AUTO-UIS-SLOW' }],
    ['다른 기간의 표가 옴', visitsUpper(clinicOf(THREE.from, THREE.to), '2026-12-07', '2026-12-08')],
  ])('AC-18108.3 %s → 하루씩 받아 끝까지 간다', async (_name, answer) => {
    const door = three({ sheet: (a) => (a.report === 'visits' && a.grid === 'upper' && a.from !== a.to ? answer : undefined) })
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'done', days: eachDay(THREE) })
    expect(door.sheets().map(sheetText).filter((t) => daily.includes(t))).toEqual(daily)
  })

  it('AC-18108.3 하루씩도 못 읽은 날은 쉰 날로 치지 않는다(다 받은 날 아님)', async () => {
    const door = three({ sheet: (a) => (a.report === 'visits' && a.grid === 'upper' && (a.from !== a.to || a.from === '2026-12-08') ? { fail: 'E-AUTO-UIS-READ' } : undefined) })
    const { end } = await pull(door, askOf(THREE))
    expect(end.days).toEqual(['2026-12-07', '2026-12-09'])
    // 못 받은 표 목록(gaps)에는 위쪽 표 칸이 없어 남은 날로 알린다
    expect(end).toMatchObject({ end: 'done', left: { from: '2026-12-08', to: '2026-12-08' } })
    const saved = await monthOf(door, '2026-12')
    expect(saved.done).toEqual(['2026-12-07', '2026-12-09'])
    expect(has(saved.parts.covered.daysum, '2026-12-08')).toBe(false)
  })
})

describe('AC-18108.5 아래쪽 표 맞추기', SLOW, () => {
  const day = '2026-12-07'
  const one = { from: day, to: day }
  const people = peopleOn(0)
  const lower = (list: typeof people) => visitsLower(list, day)
  const oneDay = (pick: (at: number | undefined) => ReturnType<typeof lower> | 'miss') =>
    fakeDoor({ clinic: { days: { [day]: people }, drugs: DRUGS }, sheet: (a) => (a.report === 'visits' && a.grid === 'lower' ? pick(a.pick) : undefined) })

  it('AC-18108.5 처음 표가 위 합과 안 맞으면 위 줄을 차례로 눌러 맞는 하나를 쓴다', async () => {
    const door = oneDay((at) => (at === undefined ? lower(people.slice(0, 1)) : at === 1 ? lower(people) : 'miss'))
    const { end } = await pull(door, askOf(one))
    expect(end.gaps.sheets).toEqual([])
    expect(door.sheets().map(sheetText).filter((t) => t.startsWith('visits.lower'))).toEqual([`visits.lower ${day}`, `visits.lower ${day}#0`, `visits.lower ${day}#1`])
    expect((await monthOf(door, '2026-12')).parts.dayppl[0].rows).toHaveLength(3)
  })

  it('AC-18108.5 겹치지 않는 줄들의 합이 맞으면 그 합', async () => {
    const door = oneDay((at) => (at === undefined ? lower(people.slice(0, 1)) : at < 3 ? lower([people[at]]) : 'miss'))
    await pull(door, askOf(one))
    expect((await monthOf(door, '2026-12')).parts.dayppl[0].rows.map((r) => r.chart).sort()).toEqual(['000881', '880078', '880079'])
  })

  it('AC-18108.5 그래도 안 맞으면 그 표만 못 받음: 0으로 채우지 않고 · 다 받은 날이 아니고 · 나머지는 받는다', async () => {
    const door = three({ sheet: (a) => (a.report === 'income' && a.grid === 'upper' && a.from === '2026-12-08' ? incomeUpper(peopleOn(1), '2026-12-08', 999_999) : undefined) })
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'done', days: ['2026-12-07', '2026-12-09'], gaps: { sheets: [{ day: '2026-12-08', kind: 'paid' }] } })
    const saved = await monthOf(door, '2026-12')
    expect(saved.done).toEqual(['2026-12-07', '2026-12-09'])
    expect(saved.gaps.sheets).toEqual([{ day: '2026-12-08', kind: 'paid' }])
    expect(has(saved.parts.covered.paid, '2026-12-08')).toBe(false)
    expect(saved.parts.paid.some((r) => r.day === '2026-12-08')).toBe(false)
    expect(saved.parts.paysum.find((r) => r.date === '2026-12-08')?.total).toBe(999_999)
  })

  it('AC-18108.5 매출 위쪽 표를 못 읽으면 매출 합계 · 환자별 수납 둘 다 못 받음', async () => {
    const door = three({ sheet: (a) => (a.report === 'income' && a.grid === 'upper' && a.from === '2026-12-08' ? { fail: 'E-AUTO-UIS-READ' } : undefined) })
    const { end } = await pull(door, askOf(THREE))
    expect(end.gaps.sheets).toEqual([{ day: '2026-12-08', kind: 'paid' }, { day: '2026-12-08', kind: 'paysum' }])
    expect(has((await monthOf(door, '2026-12')).parts.covered.paysum, '2026-12-08')).toBe(false)
  })

  it('AC-18108.1 다음에 받을 때는 못 받은 표만 다시 받는다', async () => {
    let broken = true
    const door = three({ sheet: (a) => (broken && a.report === 'visits' && a.grid === 'lower' && a.from === '2026-12-08' ? { fail: 'E-AUTO-UIS-READ' } : undefined) })
    await pull(door, askOf(THREE))
    broken = false
    door.clear()
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'done', days: ['2026-12-08'], gaps: { sheets: [] } })
    expect(door.sheets().filter((a) => a.report !== 'rsv').map(sheetText)).toEqual(['visits.upper 2026-12-08', 'visits.lower 2026-12-08'])
    expect(door.rxs()).toEqual([])
    const saved = await monthOf(door, '2026-12')
    expect(saved.done).toEqual(eachDay(THREE))
    // 원장님 칸은 늦게 온 환자 목록의 진료실로 채운다
    expect(saved.parts.rxlog.filter((r) => r.day === '2026-12-08').every((r) => r.doctor !== null)).toBe(true)
  })
})

describe('AC-18108.7 예약', SLOW, () => {
  const rsvDays = (from: string, n: number) =>
    Object.fromEntries(eachDay({ from, to: addDays(from, n - 1) }).map((d, i) => [d, [{ chart: '000881', came: i === 0 }, { chart: '991234', mobile: '010-0000-0008' }]]))
  const clinic = () => ({ ...clinicOf(THREE.from, THREE.to), rsv: { ...rsvDays('2026-12-07', 2), ...rsvDays('2026-12-20', 30) } })

  it('AC-18108.7 고른 기간 것은 달 덩이에, 앞날 60일은 rsv 덩이에. 예약만 있는 분 전화는 people에만', async () => {
    const door = fakeDoor({ clinic: clinic() })
    const { end } = await pull(door, askOf(THREE))
    expect(end.rsv).toBe(true)
    expect(door.sheets().filter((a) => a.report === 'rsv').map(sheetText)).toEqual(
      ['2026-12-07~2026-12-09', '2026-12-18~2026-12-31', '2027-01-01~2027-01-31', '2027-02-01~2027-02-16'].flatMap((s) => [`rsv.upper ${s}`, `rsv.lower ${s}`]),
    )
    const saved = await monthOf(door, '2026-12')
    expect(saved.rsv.days).toEqual([['2026-12-07', 2, 1], ['2026-12-08', 2, 0], ['2026-12-09', 0, 0]])
    expect(saved.rsv.rows).toHaveLength(4)
    const ahead = await blob<UisRsvBlob>(door, 'rsv')
    expect(ahead.span).toEqual({ from: TODAY, to: '2027-02-16' })
    expect(ahead.rows).toHaveLength(60)
    const people = await blob<UisPeopleBlob>(door, 'people')
    expect(people.rows.find(([chart]) => chart === '991234')).toEqual(['991234', '예약뿐', '010-0000-0008'])
    // 예약 표에도 있는 주민번호 · 주소는 어느 덩이에도 없다
    for (const [name, data] of door.store) {
      const text = JSON.stringify(await unpackBlob(data))
      for (const raw of [...RRNS, FAKE_ADDRESS]) expect(text.includes(raw), `${name} ${raw}`).toBe(false)
    }
  })

  it('AC-18108.7 아래 줄 수가 위 합과 안 맞으면 오늘부터 7일만 하루씩', async () => {
    const all = clinic()
    const door = fakeDoor({
      clinic: { ...all, rsv: { ...all.rsv, ...rsvDays(TODAY, 7) } },
      sheet: (a) => (a.report === 'rsv' && a.grid === 'lower' && a.from !== a.to ? { fail: 'E-AUTO-UIS-READ' } : undefined),
    })
    const { end } = await pull(door, askOf(THREE))
    expect(end.end).toBe('done')
    const daily = door.sheets().filter((a) => a.report === 'rsv' && a.grid === 'lower' && a.from === a.to).map((a) => a.from)
    expect(daily).toEqual(eachDay({ from: TODAY, to: addDays(TODAY, 6) }))
    const ahead = await blob<UisRsvBlob>(door, 'rsv')
    expect(ahead.span).toEqual({ from: TODAY, to: addDays(TODAY, 6) })
    expect(ahead.rows).toHaveLength(14)
    // 날 합계는 위쪽 표로 알지만 줄은 비워 둔다
    const saved = await monthOf(door, '2026-12')
    expect(saved.rsv.days[0]).toEqual(['2026-12-07', 2, 1])
    expect(saved.rsv.rows).toEqual([])
  })

  it('AC-18108.7 예약을 못 받아도 나머지는 끝까지 한다', async () => {
    const door = three({ sheet: (a) => (a.report === 'rsv' ? { fail: 'E-AUTO-UIS-SCREEN-MENU' } : undefined) })
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'done', days: eachDay(THREE), rsv: false })
    expect(door.store.has('rsv')).toBe(false)
    expect((await monthOf(door, '2026-12')).done).toEqual(eachDay(THREE))
  })
})

describe('AC-18108.8 멈춤 · 실패 · 이어서', SLOW, () => {
  const TWO_MONTHS = { from: '2026-11-26', to: '2026-12-04' }
  const clinic = clinicOf(TWO_MONTHS.from, TWO_MONTHS.to)

  it('AC-18108.8 둘째 달에서 멈추면 첫 달만 다 받은 날이고, 남은 날을 알려 주며, 이어서는 빠진 것만 받는다', async () => {
    let host: Host | null = null
    const door = fakeDoor({
      clinic,
      sheet: (a) => {
        if (a.report === 'income' && a.grid === 'upper' && a.from === '2026-12-02') void host?.request({ type: 'stop' })
        return undefined
      },
    })
    const first = await pull(door, askOf(TWO_MONTHS), (h) => {
      host = h
    })
    expect(first.end).toMatchObject({ end: 'stopped', code: null, left: { from: '2026-12-01', to: '2026-12-04' } })
    expect(first.end.days).toEqual(['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-30'])
    expect(door.asks.some((a) => a.cmd === 'uis.pull.stop')).toBe(true)
    expect(door.asks.at(-1)?.cmd).toBe('uis.pull.close')
    expect((await monthOf(door, '2026-11')).done).toEqual(eachDay({ from: '2026-11-26', to: '2026-11-30' }))
    const half = await monthOf(door, '2026-12')
    expect(half.done).toEqual([])
    expect(half.parts.covered.rxlog).toEqual([])
    expect((await blob<UisIndexBlob>(door, 'index')).months['2026-12']?.done ?? []).toEqual([])

    host = null
    door.clear()
    const second = await pull(door, askOf(TWO_MONTHS))
    expect(second.end).toMatchObject({ end: 'done', days: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], left: null })
    const texts = door.sheets().filter((a) => a.report !== 'rsv').map(sheetText)
    expect(texts.some((t) => t.includes('2026-11'))).toBe(false)
    // 멈추기 앞에 받은 하루 표는 다시 받지 않는다
    expect(texts.filter((t) => t.startsWith('visits.lower') || t.startsWith('income'))).toEqual([
      'income.upper 2026-12-02', 'income.lower 2026-12-02',
      'visits.lower 2026-12-03', 'income.upper 2026-12-03', 'income.lower 2026-12-03',
      'visits.lower 2026-12-04', 'income.upper 2026-12-04', 'income.lower 2026-12-04',
    ])
    expect((await monthOf(door, '2026-12')).done).toEqual(eachDay({ from: '2026-12-01', to: '2026-12-04' }))
  })

  it.each(['E-AUTO-UIS-LOGIN', 'E-AUTO-LOCKED', 'E-AUTO-UIS-BACKUP', 'E-AUTO-AGENT'])('AC-18108.8 도는 중 %s면 그 번호로 끝나고 받은 것은 남긴다', async (code) => {
    const door = fakeDoor({ clinic, rx: (a) => (a.from.startsWith('2026-12') ? { fail: code } : undefined) })
    const { end } = await pull(door, askOf(TWO_MONTHS))
    expect(end).toMatchObject({ end: 'failed', code, left: { from: '2026-12-01', to: '2026-12-04' } })
    expect((await monthOf(door, '2026-11')).done).toHaveLength(5)
    expect((await monthOf(door, '2026-12')).done).toEqual([])
    expect((await monthOf(door, '2026-12')).parts.dayppl).toHaveLength(4)
  })

  it('AC-18108.8 같은 표가 잇달아 셋 실패하면 그만두고 번호를 알린다', async () => {
    const door = fakeDoor({ clinic, sheet: (a) => (a.report === 'income' ? { fail: 'E-AUTO-UIS-SCREEN-TREE' } : undefined) })
    const { end } = await pull(door, askOf(TWO_MONTHS))
    expect(end).toMatchObject({ end: 'failed', code: 'E-AUTO-UIS-SCREEN-TREE', days: [] })
    // 쉰 날(11-29 일요일)은 위쪽 표만으로 다 받은 날이다. 진료한 날은 하나도 없다
    expect((await monthOf(door, '2026-11')).done).toEqual(['2026-11-29'])
  })

  it('AC-18108.8 열기부터 안 되면 아무것도 저장하지 않는다', async () => {
    const door = three({ on: (cmd) => (cmd === 'uis.pull.start' ? 'E-AUTO-BUSY' : undefined) })
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'failed', code: 'E-AUTO-BUSY', days: [], files: 0, left: THREE })
    expect(door.saves).toEqual([])
  })

  it('AC-18108.8 도는 중 통로가 끊기면 다시 이어진 뒤 받은 데까지 저장한다', async () => {
    let cut = 0
    const door = three({
      on: (cmd, args) => {
        if (cmd === 'uis.pull.sheet' && args.report === 'income' && args.from === '2026-12-08') cut = 3
        if (cut === 0) return undefined
        if (cmd === 'uis.store.save') cut -= 1
        return 'E-BRIDGE-DISCONNECTED'
      },
    })
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'failed', code: 'E-BRIDGE-DISCONNECTED', days: [], left: THREE })
    const saved = await monthOf(door, '2026-12')
    expect(saved.done).toEqual([])
    expect(saved.parts.dayppl.map((c) => c.span.from)).toEqual(['2026-12-07', '2026-12-08'])
  })

  it('AC-18108.8 저장이 안 되면 다 받은 것으로 말하지 않는다', async () => {
    const door = three({ on: (cmd) => (cmd === 'uis.store.save' ? 'E-UIS-STORE' : undefined) })
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'failed', code: 'E-UIS-STORE', days: [], left: THREE })
  })

  it('AC-18108.8 조각이 깨져 오면 쓰지 않고 E-BRIDGE-BAD-REPLY로 끝낸다', async () => {
    const door = three({ spoil: 'uis.pull.next' })
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'failed', code: 'E-BRIDGE-BAD-REPLY', days: [] })
  })

  it('AC-18108.8 도우미가 낸 이상한 번호는 그대로 옮기지 않는다', async () => {
    const door = three({ rx: () => ({ fail: '홍길동 900101' }) })
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'failed', code: 'E-UIS-PULL' })
  })
})

describe('AC-18108.1 오늘 · 다시 받기', SLOW, () => {
  const span = { from: '2026-12-17', to: TODAY }
  it('AC-18108.1 오늘 받은 것은 저장하되 다 받은 날로 두지 않고, 다음 날에는 처음부터 다시 받는다', async () => {
    const door = fakeDoor({ clinic: clinicOf(span.from, span.to) })
    const { end } = await pull(door, askOf(span))
    expect(end.days).toEqual([span.from, TODAY])
    const saved = await monthOf(door, '2026-12')
    expect(saved.done).toEqual([span.from])
    expect(saved.parts.dayppl.map((c) => c.span.from)).toEqual([span.from, TODAY])

    // 낮에 받은 뒤 한 분이 더 왔다
    const later = clinicOf(span.from, span.to)
    later.days[TODAY] = peopleOn(2)
    const next = fakeDoor({ clinic: later, store: door.store })
    const again = await pull(next, askOf(span, { today: '2026-12-19' }))
    expect(again.end.days).toEqual([TODAY])
    const fresh = await monthOf(next, '2026-12')
    expect(fresh.done).toEqual([span.from, TODAY])
    expect(fresh.parts.dayppl.find((c) => c.span.from === TODAY)?.rows).toHaveLength(3)
    expect(new Set(fresh.parts.rxlog.filter((r) => r.day === TODAY).map((r) => r.chart)).size).toBe(3)
  })

  it('AC-18108.1 다시 받기는 가진 날도 받고, 가운데서 멈춰도 앞서 다 받은 날을 잃지 않는다', async () => {
    const door = three()
    await pull(door, askOf(THREE))
    let host: Host | null = null
    const second = three({
      store: door.store,
      sheet: (a) => {
        if (a.report === 'visits' && a.grid === 'lower' && a.from === '2026-12-08') void host?.request({ type: 'stop' })
        return undefined
      },
    })
    const { end } = await pull(second, askOf(THREE, { again: true }), (h) => {
      host = h
    })
    expect(end).toMatchObject({ end: 'stopped', left: THREE })
    expect(second.sheets().map(sheetText)).toContain('visits.lower 2026-12-07')
    const saved = await monthOf(second, '2026-12')
    expect(saved.done).toEqual(eachDay(THREE))
    expect(saved.parts.rxlog.some((r) => r.day === '2026-12-09')).toBe(true)
  })

  it.each([
    ['없음', () => Promise.resolve(undefined)],
    ['깨짐', () => Promise.resolve('AAAA')],
    ['모르는 판', () => packBlob({ v: 9 })],
  ])('AC-18108.1 목록에는 다 받았다고 적혔는데 달 자료가 %s이면 다시 받는다', async (_name, make) => {
    const index: UisIndexBlob = { v: 1, at: '2026-12-10 09:00', months: { '2026-12': { done: eachDay(THREE), worked: eachDay(THREE) } } }
    const store = new Map([['index', await packBlob(index)]])
    const broken = await make()
    if (broken !== undefined) store.set('m-2026-12', broken)
    const { end } = await pull(three({ store }), askOf(THREE))
    expect(end).toMatchObject({ end: 'done', days: eachDay(THREE) })
  })
})

describe('AC-18108.1 · .8 이미 받아 둔 것을 잃지 않기', SLOW, () => {
  it('AC-18108.1 가진 날 목록이 깨졌으면 저장된 달 파일에서 다시 세고, 받아 둔 달을 다시 받지 않는다', async () => {
    const clinic = clinicOf('2026-11-26', THREE.to)
    const store = new Map<string, string>()
    await pull(fakeDoor({ clinic, store }), askOf({ from: '2026-11-26', to: '2026-11-27' }))
    store.set('index', 'AAAA')
    const { end } = await pull(fakeDoor({ clinic, store }), askOf(THREE))
    expect(end.days).toEqual(eachDay(THREE))
    const index = await blob<UisIndexBlob>(fakeDoor({ clinic, store }), 'index')
    expect(Object.keys(index.months)).toEqual(['2026-11', '2026-12'])
    expect(index.months['2026-11'].done).toEqual(['2026-11-26', '2026-11-27'])
    const third = fakeDoor({ clinic, store })
    expect((await pull(third, askOf({ from: '2026-11-26', to: THREE.to }))).end.days).not.toContain('2026-11-26')
  })

  it('AC-18108.8 읽히던 달 자료가 받는 도중 안 읽히면 멈추고, 빈 달로 덮어쓰지 않는다', async () => {
    const door = three()
    await pull(door, askOf(THREE))
    const before = door.store.get('m-2026-12')
    let loads = 0
    const second = three({
      store: door.store,
      on: (cmd, args) => (cmd === 'uis.store.load' && args.name === 'm-2026-12' && ++loads > 1 ? 'E-UIS-STORE' : undefined),
    })
    const { end } = await pull(second, askOf({ from: '2026-12-05', to: '2026-12-08' }))
    expect(end).toMatchObject({ end: 'failed', code: 'E-UIS-STORE', days: [] })
    expect(door.store.get('m-2026-12')).toBe(before)
  })

  it('AC-18109.1 이름 · 전화 파일이 한 번 안 읽혀도 앞에 모은 것을 지우지 않는다', async () => {
    const door = three()
    await pull(door, askOf({ from: '2026-12-07', to: '2026-12-07' }))
    let loads = 0
    const second = fakeDoor({
      clinic: { days: { '2026-12-08': peopleOn(1) }, drugs: DRUGS },
      store: door.store,
      on: (cmd, args) => (cmd === 'uis.store.load' && args.name === 'people' && ++loads === 1 ? 'E-UIS-STORE' : undefined),
    })
    await pull(second, askOf({ from: '2026-12-08', to: '2026-12-08' }))
    expect((await blob<UisPeopleBlob>(second, 'people')).rows.map(([chart]) => chart)).toEqual(['000881', '880078', '880079'])
  })

  it('AC-18108.6 온 달을 받아 둔 뒤 하루만 다시 받으면 처방량은 온 달로 다시 받는다(겹친 기간을 두지 않음)', async () => {
    const month = { from: '2026-10-01', to: '2026-10-31' }
    const door = fakeDoor({ clinic: clinicOf('2026-10-05', '2026-10-07') })
    await pull(door, askOf(month))
    door.clear()
    const { end } = await pull(door, askOf({ from: '2026-10-06', to: '2026-10-06' }, { again: true }))
    expect(end.days).toEqual(['2026-10-06'])
    expect(door.sheets().filter((a) => a.report === 'rx').map(sheetText)).toEqual(['rx.upper 2026-10-01~2026-10-31'])
    const saved = await monthOf(door, '2026-10')
    expect(saved.parts.rxqty.map(({ from, to }) => ({ from, to }))).toEqual([month])
    expect(saved.done).toEqual(eachDay(month))
    expect(saved.parts.rxlog.some((r) => r.day === '2026-10-05')).toBe(true)
  })

  it('AC-18108.8 통로가 아무 답도 없으면 끊긴 것으로 본다', async () => {
    const quiet = createDoor({ postMessage: () => {}, onmessage: null }, 5)
    await expect(quiet.ask('uis.pull.start', {})).rejects.toMatchObject({ code: 'E-BRIDGE-DISCONNECTED' })
  })
})

describe('AC-18109.1 · .2 줄여서 두기', SLOW, () => {
  it('AC-18109.1 환자 목록은 생년월일 · 성별 · 동네로 바뀌고, 이름 · 전화는 people에만, 주민번호 · 주소 원문은 어디에도 없다', async () => {
    const door = three()
    await pull(door, askOf(THREE))
    const saved = await monthOf(door, '2026-12')
    expect(saved.parts.dayppl[0].rows[0]).toEqual({ chart: '000881', day: '2026-12-07', birth: '1990-01-01', sex: 'M', area: FAKE_AREA, insurance: '건강보험', room: '원장 A', isNew: false })
    expect(saved.parts.paid[0]).toMatchObject({ chart: '000881', day: '2026-12-07', total: 30_000 })
    const people = await blob<UisPeopleBlob>(door, 'people')
    expect(people).toEqual({ v: 1, rows: [['000881', '홍길동', '010-0000-0001'], ['880078', '김가짜', '055-000-0002'], ['880079', '이가명', '010-0000-0003']] })
    for (const [name, data] of door.store) {
      const text = JSON.stringify(await unpackBlob(data))
      for (const raw of [...RRNS, ...RRNS.map((r) => r.replace('-', '')), FAKE_ADDRESS]) expect(text.includes(raw), `${name} ${raw}`).toBe(false)
      if (name !== 'people') for (const raw of ['홍길동', '김가짜', '이가명', '010-0000', '055-000']) expect(text.includes(raw), `${name} ${raw}`).toBe(false)
    }
  })

  it('AC-18109.2 하루의 모든 코드가 한 날에 모이고, 같은 차트 · 날의 진료실이 원장님 칸에 · 총투여량이 dose에 · patient는 늘 null', async () => {
    const door = three()
    await pull(door, askOf(THREE))
    const { rxlog } = (await monthOf(door, '2026-12')).parts
    expect(rxlog.filter((r) => r.day === '2026-12-07').map((r) => [r.chart, r.code, r.dose, r.doctor])).toEqual([
      ['000881', 'IN03', 2, '원장 A'],
      ['000881', 'PT01', 1, '원장 A'],
      ['880078', 'MT30', 1, '원장 B'],
      ['880079', 'PT01', 0.5, '원장 A'],
    ])
    expect(rxlog.every((r) => r.patient === null)).toBe(true)
    expect(rxlog[0].name).toBe('관절강내주사')
  })

  it('AC-18109.2 앞 0이 빠진 차트번호도 환자 목록의 차트번호로 맞추고, 같은 차트 · 날 · 코드는 양을 더한다', async () => {
    const clinic = clinicOf(THREE.from, THREE.to)
    const slip = rxSlip(clinic, 'PT01', THREE.from, THREE.to)
    const at = slip.findIndex((row) => row[1] === '000881')
    slip[at] = [slip[at][0], 881, slip[at][2], 0.25]
    slip.splice(at + 1, 0, [slip[at][0], '000881', '홍길동', 0.75])
    const door = fakeDoor({ clinic, rx: () => ({ swap: { PT01: slip } }) })
    const { end } = await pull(door, askOf(THREE))
    expect(end.gaps.rx).toEqual([])
    const rows = (await monthOf(door, '2026-12')).parts.rxlog.filter((r) => r.day === '2026-12-07' && r.code === 'PT01')
    expect(rows.map((r) => [r.chart, r.dose, r.doctor])).toEqual([['000881', 1, '원장 A'], ['880079', 0.5, '원장 A']])
  })
})

describe('AC-18109.3 못 읽은 처방', SLOW, () => {
  const MT30 = { code: 'MT30', name: '도수치료 30분' }
  it('AC-18109.3 셋 가운데 하나까지는 덮은 날로 치고 이름을 남긴다', async () => {
    const door = three({ rx: () => ({ skip: ['MT30'] }) })
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'done', days: eachDay(THREE), gaps: { rx: [MT30] } })
    const saved = await monthOf(door, '2026-12')
    expect(saved.done).toEqual(eachDay(THREE))
    expect(saved.gaps.rx).toEqual([MT30])
    expect(saved.parts.covered.rxlog).toEqual([THREE])
  })

  it('AC-18109.3 셋 가운데 하나보다 많이 빠지면 그 기간 처방은 덮은 날도 · 다 받은 날도 아니다', async () => {
    const door = three({ rx: () => ({ skip: ['MT30', 'IN03'] }) })
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'done', days: [] })
    expect(end.gaps.rx.map((g) => g.code)).toEqual(['IN03', 'MT30'])
    const saved = await monthOf(door, '2026-12')
    expect(saved.done).toEqual([])
    expect(saved.parts.covered.rxlog).toEqual([])
    expect(saved.parts.rxlog).toEqual([])
    expect(saved.parts.covered.paid).toEqual([THREE])
  })

  it('AC-18112.5 처방량을 못 받은 날도 못 받은 표로 남기고, 다시 받으면 지운다', async () => {
    let broken = true
    const door = three({ sheet: (a) => (broken && a.report === 'rx' && a.from === '2026-12-08' ? { fail: 'E-AUTO-UIS-READ' } : undefined) })
    const { end } = await pull(door, askOf(THREE))
    expect(end).toMatchObject({ end: 'done', days: ['2026-12-07', '2026-12-09'], left: null, gaps: { sheets: [{ day: '2026-12-08', kind: 'rxqty' }] } })
    expect((await monthOf(door, '2026-12')).gaps.sheets).toEqual([{ day: '2026-12-08', kind: 'rxqty' }])
    broken = false
    const again = await pull(door, askOf(THREE))
    expect(again.end.gaps.sheets).toEqual([])
    expect((await monthOf(door, '2026-12')).gaps.sheets).toEqual([])
    // 모두 다시 받다가 못 받으면 알리되, 앞서 받아 둔 처방량은 그대로라 저장본에는 빠진 날이 아니다
    broken = true
    const redo = await pull(door, askOf(THREE, { again: true }))
    expect(redo.end.gaps.sheets).toEqual([{ day: '2026-12-08', kind: 'rxqty' }])
    const saved = await monthOf(door, '2026-12')
    expect(saved.gaps.sheets).toEqual([])
    expect(saved.parts.rxqty.some((one) => one.from === '2026-12-08')).toBe(true)
  })

  it('AC-18109.3 환자 줄 합이 위 표 총투여량과 다른 처방도 빠진 처방이다', async () => {
    const clinic = clinicOf(THREE.from, THREE.to)
    const short = rxSlip(clinic, 'MT30', THREE.from, THREE.to).slice(0, -1)
    const door = fakeDoor({ clinic, rx: () => ({ swap: { MT30: short } }) })
    const { end } = await pull(door, askOf(THREE))
    expect(end.gaps.rx).toEqual([MT30])
    expect((await monthOf(door, '2026-12')).parts.rxlog.some((r) => r.code === 'MT30')).toBe(false)
  })
})

describe('AC-18109.5 화면으로 가는 말', SLOW, () => {
  it('AC-18109.5 진행 · 목록 · 끝 어디에도 차트번호 · 이름 · 전화 · 생년월일이 없고, 진행은 줄지 않으며 전체를 넘지 않는다', async () => {
    const clinic = { ...clinicOf(THREE.from, THREE.to), rsv: { [TODAY]: [{ chart: '000881' }] } }
    const runs = [
      fakeDoor({ clinic }),
      three({ rx: () => ({ fail: 'E-AUTO-UIS-READ' }) }),
      three({ rx: () => ({ fail: '홍길동 900101' }) }),
      three({ sheet: (a) => (a.grid === 'lower' ? { fail: 'E-AUTO-UIS-READ' } : undefined) }),
    ]
    for (const door of runs) {
      const { messages } = await pull(door, askOf(THREE))
      const text = JSON.stringify(messages)
      for (const secret of SECRETS) expect(text.includes(secret), secret).toBe(false)
      let files = 0
      for (const m of messages) {
        if (m.type !== 'progress') continue
        expect(m.progress.done).toBeLessThanOrEqual(m.progress.total)
        expect(m.progress.files).toBeLessThanOrEqual(m.progress.filesTotal)
        expect(m.progress.files).toBeGreaterThanOrEqual(files)
        files = m.progress.files
      }
    }
    const { messages } = await pull(three(), askOf(THREE))
    expect([...new Set(messages.flatMap((m) => (m.type === 'progress' ? [m.progress.step] : [])))]).toEqual(['visits', 'income', 'rx', 'rsv'])
  })

  // src/lib/uispull은 eslint 환자 자료 구역 목록에 아직 없어 여기서 함께 본다
  it('AC-18109.5 불러오기 코드에 로그 · 네트워크 · 브라우저 저장소 · 화면/서버 import가 없다', () => {
    const files = ['src/lib/uispull', 'src/workers/uispull'].flatMap((dir) =>
      readdirSync(dir).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'testDoor.ts').map((name) => `${dir}/${name}`),
    )
    expect(files.length).toBeGreaterThan(8)
    const banned = /\b(console|fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|caches|sendBeacon)\b|from '(react|next|@supabase|@\/lib\/(supabase|auth|bridge))/
    for (const file of files) expect(readFileSync(file, 'utf8'), file).not.toMatch(banned)
  })

  it('AC-18109.5 가진 날 목록만 물을 수 있다(없으면 빈 목록)', async () => {
    const messages: UisPullMessage[] = []
    const host = createPullHost((m) => messages.push(m), { wait: () => Promise.resolve() })
    const door = three()
    host.port(door.port)
    await host.request({ type: 'index' })
    expect(messages).toEqual([{ type: 'index', index: { v: 1, at: '', months: {} } }])
    await pull(door, askOf(THREE))
    host.port(door.port)
    await host.request({ type: 'index' })
    expect(messages[1]).toMatchObject({ type: 'index', index: { months: { '2026-12': { done: eachDay(THREE) } } } })
  })
})

describe('긴 기간 · 큰 덩이', SLOW, () => {
  it('AC-18108.1 · .8 달마다 저장하고 다음 달로 간다(열두 달)', async () => {
    const monthText = (n: number) => `2026-${String(n).padStart(2, '0')}`
    const days: Record<string, ReturnType<typeof peopleOn>> = {}
    for (let m = 1; m <= 12; m++) days[`${monthText(m)}-05`] = peopleOn(m)
    const door = fakeDoor({ clinic: { days, drugs: DRUGS } })
    const { end } = await pull(door, askOf({ from: '2026-01-01', to: '2026-12-10' }))
    expect(end).toMatchObject({ end: 'done', left: null })
    expect(end.days).toHaveLength(12)
    // 다음 달 처방을 부탁하기 전에 앞 달이 저장돼 있다
    const order = door.asks.flatMap((a) =>
      a.cmd === 'uis.store.save' && String(a.args.name).startsWith('m-') ? [`save ${String(a.args.name).slice(2)}`] : a.cmd === 'uis.pull.rx' ? [`rx ${String(a.args.from).slice(0, 7)}`] : [],
    )
    for (let m = 1; m < 12; m++) {
      const between = order.slice(order.indexOf(`rx ${monthText(m)}`) + 1, order.indexOf(`rx ${monthText(m + 1)}`))
      expect(between).toContain(`save ${monthText(m)}`)
    }
    expect(door.store.size).toBe(12 + 3) // 달 열둘 · people · index · rsv
  })

  it('AC-18109.1 큰 덩이는 700,000자까지 조각으로 나눠 저장하고 그대로 다시 읽힌다', async () => {
    const door = three()
    const link = createDoor(door.port)
    // 잘 안 줄어드는 글
    const noise = Array.from({ length: 120_000 }, (_, i) => Math.sin(i + 1).toString(36))
    await saveBlob(link, 'people', { v: 1, noise })
    const parts = door.asks.filter((a) => a.cmd === 'uis.store.save').map((a) => a.args)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts).toEqual(parts.map((_, i) => ({ name: 'people', part: i, parts: parts.length })))
    expect(await loadBlob(link, 'people')).toEqual({ v: 1, noise })
    expect(await loadBlob(link, 'marks')).toBeNull()
  })
})

describe('화면 입구 uisPullClient', () => {
  function worker() {
    const sent: unknown[] = []
    const w: UisPullWorkerLike = { postMessage: (m: unknown) => void sent.push(m), terminate: vi.fn(), onmessage: null, onerror: null, onmessageerror: null }
    return { w, sent }
  }

  it('AC-18109.5 시작 · 멈추기 · 목록 묻기를 보내고, 온 말을 그대로 넘긴다', () => {
    const { w, sent } = worker()
    const got: UisPullMessage[] = []
    const client = createUisPullClient({ onMessage: (m) => got.push(m), onLost: vi.fn(), make: () => w })
    expect(client.worker()).toBe(w)
    client.index()
    client.start(askOf(THREE))
    client.stop()
    expect(sent).toEqual([{ type: 'index' }, askOf(THREE), { type: 'stop' }])
    const message: UisPullMessage = { type: 'index', index: { v: 1, at: '', months: {} } }
    w.onmessage?.({ data: message } as MessageEvent<UisPullMessage>)
    expect(got).toEqual([message])
  })

  it('AC-18108.8 Worker가 죽으면 한 번 알리고, 닫은 뒤에는 다시 만들지 않는다', () => {
    const { w } = worker()
    const onLost = vi.fn()
    const make = vi.fn(() => w)
    const client = createUisPullClient({ onMessage: vi.fn(), onLost, make })
    client.worker()
    const preventDefault = vi.fn()
    w.onerror?.({ preventDefault } as unknown as ErrorEvent)
    expect(onLost).toHaveBeenCalledTimes(1)
    expect(preventDefault).toHaveBeenCalled()
    client.worker()
    expect(make).toHaveBeenCalledTimes(2)
    client.close()
    expect(w.terminate).toHaveBeenCalled()
    expect(() => client.worker()).toThrow()
  })
})
